#!/usr/bin/env python3
"""LUMA TUNE V4.1 end-to-end tests (Playwright + Chromium).

Setup:   pip install playwright && python3 -m playwright install --with-deps chromium
         bash tests/make_media.sh tests/media          (needs ffmpeg; generates the sample audio)
Run:     python3 tests/e2e.py                          (starts its own static server)

The app is served from a SUB-PATH (http://127.0.0.1:<port>/luma-tune/) exactly like GitHub Pages serves
https://<user>.github.io/<repo>/, so relative paths, the service-worker scope and the manifest are tested too.
The admin dashboard is exercised against an in-page FAKE cloud (window.LUMA_TEST_CLOUD); the real database rules are
tested separately by tests/sql/run_sql_tests.py. Nothing here talks to a live Supabase project.
"""
import os, sys, json, time, socket, tempfile, threading, subprocess, functools, http.server
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MEDIA = Path(os.environ.get('LUMA_MEDIA', ROOT / 'tests' / 'media'))
SHOTS = Path(os.environ.get('LUMA_SHOTS', ROOT / 'shots')); SHOTS.mkdir(parents=True, exist_ok=True)
if not (MEDIA / 'a.mp3').exists():
    subprocess.run(['bash', str(ROOT / 'tests' / 'make_media.sh'), str(MEDIA)], check=True)
M = str(MEDIA) + '/'
res, errs = [], []

def check(name, cond, extra=''):
    res.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name, '' if cond else extra, flush=True)

# --- static server with the project mounted at /luma-tune/ (GitHub Pages style) ---
site = Path(tempfile.mkdtemp()); (site / 'luma-tune').symlink_to(ROOT)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache'); super().end_headers()
Quiet.extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json'}
s = socket.socket(); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close()
httpd = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=str(site)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/luma-tune/'

MOCK = r"""
window.__calls = [];
const rec = (n, ...a) => { window.__calls.push([n, ...a]); };
const OWNER = { id: '11111111-1111-1111-1111-111111111111', email: 'jomarjohn00@gmail.com' };
const users = [ { id: OWNER.id, email: OWNER.email, role: 'owner', suspended: false, created_at: new Date().toISOString(), display_name: 'Jomar' },
  { id: '22222222-2222-2222-2222-222222222222', email: 'alice@example.com', role: 'user', suspended: false, created_at: new Date().toISOString() } ];
let remote = { data: {}, updated_at: null };
const flags = [{ key: 'ai_assistant', enabled: true }, { key: 'maintenance_mode', enabled: false }, { key: 'signups', enabled: true }, { key: 'voice_commands', enabled: true }];
window.LUMA_TEST_CLOUD = {
  session: async () => ({ user: OWNER }), onAuth: () => ({}), signOut: async () => rec('signOut'),
  reauth: async (e, p) => { rec('reauth', e); if (p !== 'correct-horse') throw new Error('Invalid login credentials'); return {}; },
  profile: async () => ({ ...users[0] }), saveProfile: async (id, p) => rec('saveProfile', p),
  recordDevice: async d => { rec('recordDevice', d.id); return { new_device: false, revoked: false }; }, perms: async () => [], notifications: async () => [{ id: 'n1', title: 'New administrator application', body: 'alice applied', kind: 'admin_application', created_at: new Date().toISOString(), read_at: null }],
  markRead: async () => rec('markRead'), pull: async () => remote, pushSafe: async (d, base) => { rec('pushSafe', base); remote = { data: d, updated_at: new Date().toISOString() }; return { conflict: false, updated_at: remote.updated_at }; },
  settings: async () => ({ app_name: 'LUMA TUNE', tagline: 'PLAY. DISCOVER. FEEL.', app_version: '4.0.0', default_accent: '#8b5cf6', release_notes: 'V4 is here', require_owner_mfa: 'false' }),
  flags: async () => flags.map(f => ({ ...f })),
  announcements: async () => [], curated: async () => [{ id: 'c1', title: 'Curated Song', artist: 'Artist', link_url: 'https://music.youtube.com/', featured: true }],
  setupStatus: async () => ({ email_configured: true, owner_email_masked: 'jo*********@gmail.com', registered: true, verified: true, role_assigned: true, owner_exists: true, you_are_owner: true, schema_version: '4.0.0' }),
  mfaFactors: async () => ({ totp: [] }), aal: async () => ({ currentLevel: 'aal1', nextLevel: 'aal1' }), myDevices: async () => [{ device_id: 'dev-a', label: 'Chrome on Linux', platform: 'web', last_seen: new Date().toISOString() }],
  overview: async () => ({ total_users: 2, active_users_7d: 2, new_users_30d: 2, pending_applications: 1, active_admins: 1, open_reports: 0, synced_plays: 5, app_version: '4.0.0', security_events_24h: 1, errors_24h: 0, denied_actions_24h: 0, maintenance: false, server_time: new Date().toISOString() }),
  audit: async () => [{ at: new Date().toISOString(), action: 'owner_provisioned', result: 'ok', target: OWNER.id }], clientErrors: async () => [],
  users: async q => { rec('users', q); return users.filter(u => !q || u.email.includes(q)); }, rolePerms: async () => ({ system_admin: ['users.view'], music_admin: [], community_admin: [], support_admin: ['users.view'], moderator: [], analytics_viewer: [] }),
  permissionsCatalog: async () => [{ key: 'users.view', description: 'View users' }, { key: 'users.suspend', description: 'Suspend' }],
  apps: async () => [{ id: 'app1', user_id: users[1].id, status: 'pending', message: 'I want to help', created_at: new Date().toISOString(), profiles: { email: 'alice@example.com' } }],
  review: async (id, ok, role, note) => rec('review', id, ok, role), setRole: async (t, r) => rec('setRole', t, r), suspend: async (t, f, r) => rec('suspend', t, f, r), setRolePerm: async (r, p, o) => rec('setRolePerm', r, p, o),
  sharedPlaylists: async () => [], reports: async () => [{ id: 'r1', target_type: 'app', reason: 'Bug report text', status: 'open', created_at: new Date().toISOString() }], handleReport: async (...a) => rec('handleReport', ...a),
  securityEvents: async () => [{ at: new Date().toISOString(), kind: 'new_device_login', user_id: users[1].id, detail: {} }], devicesAll: async () => [{ user_id: users[1].id, device_id: 'dev-b', label: 'Firefox', platform: 'web', last_seen: new Date().toISOString(), profiles: { email: 'alice@example.com' } }],
  revokeDevice: async (...a) => rec('revokeDevice', ...a), systemStatus: async () => ({ database_size: '9 MB', postgres: '15.6', schema_version: '4.0.0', auth_users: 2, rls_enabled_all: true, tables: { profiles: 2 } }),
  releases: async () => [{ version: '4.0.0', channel: 'stable', published_at: new Date().toISOString(), notes: 'V4' }], publishRelease: async (...a) => rec('publishRelease', ...a),
  exportBackup: async () => { rec('exportBackup'); return { format: 'luma-tune-admin-backup', version: 1 }; }, saveSetting: async (k, v) => rec('saveSetting', k, v), setFlag: async (k, v) => { rec('setFlag', k, v); const f = flags.find(x => x.key === k); if (f) f.enabled = v; },
  sendNotification: async (...a) => { rec('sendNotification', ...a); return 2; }, reportAuthEvent: async k => rec('authEvent', k), logError: async () => {}, saveCurated: async t => rec('saveCurated', t), claimOwnership: async () => false,
};
"""

def ev(pg, js): return pg.evaluate(js)

# ---------------- v4.2.0 network mock: Audius, YouTube Data API + IFrame API, LRCLIB (no real network in tests) ----------------
AUD = 'https://api.audius.co'
def au_track(i, genre='Pop', title=None):
    return {'id': f'T{i}', 'title': title or f'Audius Song {i}', 'user': {'name': f'Indie Artist {i % 3}'}, 'duration': 3, 'genre': genre, 'artwork': {'480x480': 'https://img.mock/a.png'},
            'is_streamable': True, 'access': {'stream': True}, 'permalink': f'/indie/song-{i}', 'play_count': 10}
FAKE_YT = r"""
window.YT = { Player: function (el, o) { const host = typeof el === 'string' ? document.getElementById(el) : el; const f = document.createElement('iframe'); f.title = 'YouTube video player (test)'; f.src = 'about:blank'; host.replaceWith(f);
  let t = 0, iv = null, dur = 200; const set = s => o.events.onStateChange && o.events.onStateChange({ data: s }); window.__ytVid = o.videoId;
  this.playVideo = () => { clearInterval(iv); iv = setInterval(() => { t += .25; }, 250); set(1); }; this.pauseVideo = () => { clearInterval(iv); set(2); }; this.stopVideo = () => { clearInterval(iv); set(5); };
  this.seekTo = s => { t = s; }; this.getCurrentTime = () => t; this.getDuration = () => dur; this.setVolume = v => { window.__ytVol = v; };
  this.loadVideoById = v => { window.__ytVid = v; t = 0; this.playVideo(); }; this.cueVideoById = v => { window.__ytVid = v; t = 0; set(5); }; window.__ytEnd = () => { clearInterval(iv); set(0); };
  setTimeout(() => { o.events.onReady && o.events.onReady(); if (o.playerVars && o.playerVars.autoplay) this.playVideo(); }, 30); } };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
"""
NET = {'calls': [], 'shelves': []}
def install_net(ctx, yt_key='test-yt-key'):
    mp3 = (MEDIA / 'a.mp3').read_bytes(); png = (MEDIA / 'cover.png').read_bytes()
    cors = {'Access-Control-Allow-Origin': '*'}
    def j(route, obj, status=200): route.fulfill(status=status, content_type='application/json', headers=cors, body=json.dumps(obj))
    def audius(route):
        u = route.request.url; NET['calls'].append(u); path = u.split('?')[0][len(AUD):]; q = dict(x.split('=', 1) for x in (u.split('?', 1)[1].split('&') if '?' in u else []) if '=' in x)
        from urllib.parse import unquote_plus as uq
        if path in ('', '/'): return j(route, {'data': [AUD]})
        if path.endswith('/stream'): return route.fulfill(status=200, content_type='audio/mpeg', headers=cors, body=mp3)
        if path == '/v1/tracks/trending': g = uq(q.get('genre', '')) or 'Pop'; return j(route, {'data': [au_track(i + abs(hash(g)) % 50 * 10, g) for i in range(8)]})
        if path == '/v1/tracks/search': qq = uq(q.get('query', '')); return j(route, {'data': [au_track(900 + i, 'Holiday' if 'christmas' in qq else 'Pop', f'{qq.title()} Song {i}') for i in range(5)] + [dict(au_track(990), is_stream_gated=True)]})
        if path == '/v1/playlists/search': return j(route, {'data': [{'id': 'PL1', 'playlist_name': 'Indie Christmas', 'track_count': 3, 'user': {'name': 'DJ Snow'}, 'artwork': {'480x480': 'https://img.mock/p.png'}}, {'id': 'PL0', 'playlist_name': 'Empty', 'track_count': 0, 'user': {'name': 'x'}}]})
        if path.startswith('/v1/playlists/'): return j(route, {'data': [au_track(700 + i, 'Holiday', f'Carol {i}') for i in range(3)]})
        if path == '/v1/users/search': return j(route, {'data': [{'id': 'U1', 'name': 'Indie Artist 1', 'handle': 'indie1', 'track_count': 2, 'follower_count': 5, 'profile_picture': {'150x150': 'https://img.mock/u.png'}}]})
        if path.startswith('/v1/users/'): return j(route, {'data': [au_track(800 + i) for i in range(2)]})
        return j(route, {'data': []})
    def ytapi(route):
        u = route.request.url; NET['calls'].append(u)
        if NET.get('quota'): return j(route, {'error': {'code': 403, 'errors': [{'reason': 'quotaExceeded'}]}}, 403)
        if '/search' in u: return j(route, {'items': [{'id': {'videoId': 'vid1'}}, {'id': {'videoId': 'vid2'}}]})
        return j(route, {'items': [{'id': 'vid1', 'snippet': {'title': 'ROSÉ &amp; Bruno Mars - APT. (Official Music Video)', 'channelTitle': 'ROSÉ', 'thumbnails': {'high': {'url': 'https://img.mock/y.png'}}}, 'contentDetails': {'duration': 'PT3M20S'}, 'status': {'embeddable': True}},
                                   {'id': 'vid2', 'snippet': {'title': 'Mariah Carey - All I Want for Christmas Is You (Official Video)', 'channelTitle': 'MariahCareyVEVO', 'thumbnails': {}}, 'contentDetails': {'duration': 'PT4M1S'}, 'status': {'embeddable': True}}]})
    def shelves(route):
        NET['shelves'].append(route.request.url)
        lite = lambda i, t, c='Artist', d=200: {'i': i, 't': t, 'c': c, 'd': d}
        two = [lite('vid1', 'ROSÉ & Bruno Mars - APT. (Official Music Video)', 'ROSÉ'), lite('vid2', 'Mariah Carey - All I Want for Christmas Is You (Official Video)', 'MariahCareyVEVO', 241)]
        g = {x: [{'title': x.title() + ' right now', 'tracks': two}] for x in ['pop', 'rnb', 'rock', 'hiphop', 'electronic', 'lofi', 'acoustic', 'opm', 'christmas', 'chill', 'workout', 'party', 'sad', 'focus']}
        return j(route, {'built': int(time.time() * 1000), 'charts': {'PH': two, 'KR': [lite('vidKR1', 'KR song one', 'K-Artist')]}, 'genres': g})
    def lrclib(route):
        u = route.request.url; NET['calls'].append(u)
        if '/api/get' in u: return j(route, {'code': 404}, 404)
        if 'APT' in u: return j(route, [{'duration': 200, 'syncedLyrics': '[00:00.10]Kissy face kissy face\n[00:01.00]Sent to your phone', 'plainLyrics': 'Kissy face'}])
        return j(route, [])
    ctx.route(AUD + '/**', audius); ctx.route(AUD, audius); ctx.route('https://youtube.googleapis.com/**', ytapi); ctx.route('https://lrclib.net/**', lrclib)
    ctx.route('**/luma-tune/yt-shelves.json', shelves)
    ctx.route('https://www.youtube.com/iframe_api', lambda r: r.fulfill(status=200, content_type='text/javascript', body=FAKE_YT))
    ctx.route('https://img.mock/**', lambda r: r.fulfill(status=200, content_type='image/png', headers=cors, body=png))
    ctx.route('https://i.ytimg.com/**', lambda r: r.fulfill(status=200, content_type='image/png', headers=cors, body=png))
    ctx.route('**/luma-tune/config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body='window.LUMA_CONFIG={SUPABASE_URL:"",SUPABASE_ANON_KEY:"",AI_FUNCTION:"ai-assistant",YT_API_KEY:%s};' % json.dumps(yt_key)))


with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    _nc = b.new_context; b.new_context = lambda **kw: (lambda c: (install_net(c), c)[1])(_nc(**kw))  # every context gets the network mock
    ctx = b.new_context(viewport={'width': 412, 'height': 915}, accept_downloads=True); pg = ctx.new_page()
    shot = lambda n: (pg.wait_for_timeout(450), pg.evaluate("document.querySelector('#toast').classList.remove('show')"), pg.wait_for_timeout(300), pg.screenshot(path=str(SHOTS / f'{n}.png')))
    notfound = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    NF = []; pg.on('response', lambda r: r.status == 404 and NF.append(r.url))
    pg.on('response', lambda r: r.status == 404 and notfound.append(r.url))
    pg.goto(BASE); pg.wait_for_selector('#app:not([hidden])'); pg.wait_for_timeout(900)
    # ---------------- V3 regression suite (kept) ----------------
    check('onboarding shows', pg.locator('#modal .box').count() == 1)
    pg.click('[data-a=onb2]'); pg.wait_for_timeout(200)
    pg.set_input_files('#file', [M + 'a.mp3', M + 'b.mp3', M + 'c.wav', M + 'bad.mp3', M + 'a.mp3', M + 'fake.wav', M + 'notes.txt']); pg.wait_for_timeout(3000)
    n = ev(pg, '__luma.S.tracks.length'); check('import 3 valid; skip random-bytes mp3, PNG-as-WAV, text file and duplicate', n == 3, n)
    check('import reports skipped damaged files', ev(pg, '__luma.S.lastImport.bad') == 3 and ev(pg, '__luma.S.lastImport.dup') == 1, ev(pg, '__luma.S.lastImport'))
    tr = ev(pg, '__luma.S.tracks.map(t=>[t.title,t.artist,!!t.cover])'); check('ID3 title/artist/cover parsed', ['Like That', 'Doja Cat', True] in tr, tr)
    shot('home'); pg.click('#tabbar [data-v=library]'); pg.wait_for_timeout(300); lt = pg.inner_text('#view .chips[role=tablist]'); check('library tabs: Library / Playlists / Downloads / Liked / History (+ Local files when imported)', all(x in lt for x in ['Library', 'Liked', 'Playlists', 'Downloads', 'History', 'Local files']) and pg.locator('#view [data-a=lview][data-v=songs]').count() == 1, lt); shot('library')
    ev(pg, "__luma.go('library','songs')"); pg.wait_for_timeout(200); check('library lists songs', pg.locator('#view .t').count() == 3)
    pg.locator('#view .t').first.click(); pg.wait_for_timeout(1200)
    st = ev(pg, '({p:!__luma.eng.deck.paused,t:__luma.eng.deck.currentTime})'); check('playback starts', st['p'] and st['t'] > 0.3, st)
    check('mini player visible', pg.locator('#mini').is_visible())
    pg.click('#mini-meta b'); pg.wait_for_timeout(400); check('full-screen player opens', pg.locator('#player').is_visible())
    check('Now Playing screen: header + source, share/like/more, thick seek, queue/sleep/lyrics row', 'Now Playing' in pg.inner_text('#player .ptitle') and 'Songs' in pg.inner_text('#player .ptitle') and pg.locator('#player .pacts .sq').count() == 3 and pg.locator('#player .seek.xp #seek').count() == 1 and pg.locator('#player .pbottom > *').count() == 3, pg.inner_text('#player .ptitle')); shot('player')
    pg.click('#pp'); pg.wait_for_timeout(200); check('pause works', ev(pg, '__luma.eng.deck.paused')); pg.click('#pp'); pg.wait_for_timeout(300)
    pg.click('#player [data-a=next]'); pg.wait_for_timeout(700); check('next changes track', ev(pg, '__luma.S.qi') == 1)
    pg.click('#player [data-a=shuffle]'); check('shuffle toggles', ev(pg, '__luma.S.shuffle')); pg.click('#player [data-a=shuffle]')
    # volume + mute (V4) — volume lives in the lyrics view and the song sheet in v4.1
    pg.click('#player [data-a=ptab][data-v=lyrics]'); pg.wait_for_timeout(200)
    pg.evaluate("const v=document.querySelector('#player [data-set=vol]');v.value=.4;v.dispatchEvent(new Event('input',{bubbles:true}))")
    check('player volume slider sets audio volume', abs(ev(pg, '__luma.eng.deck.volume') - .4) < .01)
    pg.click('#player [data-a=mute]'); check('mute', ev(pg, '__luma.eng.deck.volume') == 0); pg.click('#player [data-a=mute]'); check('unmute restores volume', abs(ev(pg, '__luma.eng.deck.volume') - .4) < .01)
    # ---------------- lyrics ----------------
    pg.click('#player [data-a=editlyrics]'); pg.fill('#lyrta', '[00:00.50]First line\n[00:03.00]Second line\n[00:06.00]Third'); pg.click('[data-a=savelyr]'); pg.wait_for_timeout(300)
    check('lyrics render 3 lines', pg.locator('#lyr p').count() == 3); check('Apple-style lyrics view: blurred artwork background, artist chip, -remaining time, volume row', ev(pg, "document.querySelector('#player').classList.contains('lyrmode')") and pg.locator('#player .pbg.lyrbg').count() == 1 and pg.locator('#lyr .achip').count() == 1 and pg.inner_text('#tdur').startswith('-') and pg.locator('#player .vrow [data-set=vol]').count() == 1)
    ev(pg, '__luma.eng.seek(3.2)'); pg.wait_for_timeout(900); shot('lyrics')
    pg.locator('#lyr p').nth(2).click(); pg.wait_for_timeout(300); check('tap a lyric line to seek', abs(ev(pg, '__luma.eng.deck.currentTime') - 6) < .8, ev(pg, '__luma.eng.deck.currentTime')); ev(pg, '__luma.eng.seek(3.2)'); pg.wait_for_timeout(700)
    check('current line highlighted', pg.locator('#lyr p.on').count() == 1 and 'Second' in pg.locator('#lyr p.on').inner_text(), pg.locator('#lyr p.on').all_inner_texts())
    check('line-synced lyrics are NOT labelled word-by-word', 'Line-synced' in pg.inner_text('#player') and 'Word-by-word synced' not in pg.inner_text('#player'))
    # word-by-word (Enhanced LRC)
    pg.click('#player [data-a=editlyrics]'); pg.fill('#lyrta', '[00:00.00]<00:00.00>Word <00:01.00>by <00:02.00>word <00:03.00>sync\n[00:05.00]<00:05.00>Next <00:05.50>line'); pg.click('[data-a=savelyr]'); pg.wait_for_timeout(200)
    ev(pg, '__luma.eng.seek(1.3)'); pg.wait_for_timeout(500); sung1 = pg.locator('#lyr p.on .w.sung, #lyr p.on .w.cur').count()
    ev(pg, '__luma.eng.seek(3.2)'); pg.wait_for_timeout(500); sung2 = pg.locator('#lyr p.on .w.sung, #lyr p.on .w.cur').count()
    check('word-by-word highlighting follows word timestamps', sung1 == 2 and sung2 == 4, (sung1, sung2))
    check('word-synced lyrics labelled as such', 'Word-by-word synced' in pg.inner_text('#player'))
    # manual correction: offset shift
    pg.click('#player [data-a=editlyrics]'); pg.click('[data-a=lyrshift][data-v="0.5"]'); check('lyrics timing shift (+0.5 s) applied in editor', pg.input_value('#lyrta').startswith('[00:00.50]<00:00.50>Word'), pg.input_value('#lyrta')[:40])
    # tap-to-sync
    pg.fill('#lyrta', 'Alpha\nBeta\nGamma'); pg.click('[data-a=tapsync]'); pg.wait_for_timeout(300); pg.click('#tapstamp'); pg.wait_for_timeout(600); pg.click('#tapstamp'); pg.click('[data-a=tapdone]'); pg.wait_for_timeout(300)
    lyr = ev(pg, '__luma.S.queue[__luma.S.qi].lyrics'); check('tap-to-sync creates timestamps for stamped lines', lyr.count('[') == 2 and 'Gamma' in lyr, lyr)
    # lyrics display + full screen
    pg.click('#player [data-a=lyropts]'); pg.evaluate("const r=document.querySelector('[data-lyr=size]');r.value=34;r.dispatchEvent(new Event('input',{bubbles:true}))")
    check('lyrics text size customisation', ev(pg, "document.querySelector('#lyr').style.getPropertyValue('--lyr')") == '34px'); pg.click('#modal [data-a=closemodal]')
    pg.click('#player [data-a=lyrfs]'); pg.wait_for_timeout(200); check('full-screen lyrics mode', ev(pg, "document.querySelector('#player').classList.contains('lyrfs')")); pg.click('#player [data-a=lyrfs]')
    # ---------------- queue editing ----------------
    ev(pg, '__luma.eng.pause()'); pg.click('#player [data-a=ptab][data-v=queue]'); pg.wait_for_timeout(400)
    check('queue sheet: title, count + total duration, toggles, Continue Playing chips, current song card', 'Queue' in pg.inner_text('#sheet .qtop') and 'songs ·' in pg.inner_text('#qcount') and pg.locator('#sheet .qtog .tp').count() == 3 and pg.locator('#sheet .contp .chip').count() == 4 and pg.locator('#qlist .qnow').count() == 1); shot('queue')
    before = ev(pg, '__luma.S.queue.map(t=>t.title)'); playing = ev(pg, '__luma.S.queue[__luma.S.qi].title')
    pg.click('#qlist [data-a=qrowmenu][data-i="0"]'); pg.click('#modal [data-a=qmove][data-v="1"]'); pg.wait_for_timeout(150)
    after = ev(pg, '__luma.S.queue.map(t=>t.title)'); check('queue move down button reorders', after[0] == before[1] and after[1] == before[0], (before, after))
    check('current track stays selected after reorder', ev(pg, '__luma.S.queue[__luma.S.qi].title') == playing)
    i0 = ev(pg, '__luma.S.qi === 0 ? 1 : 0'); h0 = pg.locator(f'#qlist [data-qh="{i0}"]').bounding_box(); r2 = pg.locator('#qlist .qrow[data-qi="2"]').bounding_box(); first = ev(pg, f'__luma.S.queue[{i0}].title')
    pg.mouse.move(h0['x'] + 10, h0['y'] + 10); pg.mouse.down(); pg.mouse.move(r2['x'] + 60, r2['y'] + r2['height'] / 2, steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
    check('drag-and-drop moves a queue item', ev(pg, '__luma.S.queue[2].title') == first, ev(pg, '__luma.S.queue.map(t=>t.title)'))
    check('current track still selected after drag', ev(pg, '__luma.S.queue[__luma.S.qi].title') == playing)
    # v4.1 queue lock: no drag, no swipe, no remove while locked
    order = ev(pg, '__luma.S.queue.map(t=>t.id)'); pg.click('#sheet [data-a=qlock]'); pg.wait_for_timeout(200)
    check('queue lock turns on and disables drag handles', ev(pg, '__luma.S.qlock') and pg.locator('#qlist.locked').count() == 1 and pg.locator('#qlist .qh[disabled]').count() == len(order) - 1)
    pg.click('#qlist [data-a=qrowmenu][data-i="0"]' if ev(pg, '__luma.S.qi') != 0 else '#qlist [data-a=qrowmenu][data-i="1"]'); check('locked queue: move/remove are disabled in the row menu', pg.locator('#modal [data-a=qmove][disabled]').count() >= 1 and pg.locator('#modal [data-a=qract][data-v=remove][disabled]').count() == 1); pg.click('#modal [data-a=closemodal]')
    ev(pg, "(()=>{const r=document.querySelector('#qlist .qrow:not(.qnow) .qtxt');const b=r.getBoundingClientRect();const o={bubbles:true,clientX:b.x+20,clientY:b.y+10,pointerId:1};r.dispatchEvent(new PointerEvent('pointerdown',o));document.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:b.x+220}));document.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:b.x+220}));})()"); pg.wait_for_timeout(200)
    check('locked queue ignores swipe-to-remove', ev(pg, '__luma.S.queue.map(t=>t.id)') == order)
    pg.click('#sheet [data-a=qlock]'); pg.wait_for_timeout(200)
    ev(pg, "(()=>{const r=document.querySelector('#qlist .qrow:not(.qnow) .qtxt');const b=r.getBoundingClientRect();const o={bubbles:true,clientX:b.x+20,clientY:b.y+10,pointerId:1};r.dispatchEvent(new PointerEvent('pointerdown',o));document.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:b.x+220}));document.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:b.x+220}));})()"); pg.wait_for_timeout(300)
    check('unlocked queue: swipe removes a song', len(ev(pg, '__luma.S.queue')) == len(order) - 1, ev(pg, '__luma.S.queue.length'))
    pg.click('#sheet [data-a=infinite]'); check('infinite autoplay toggle', ev(pg, '__luma.S.set.infinite') is True); pg.click('#sheet [data-a=infinite]')
    pg.click('#sheet .spanel .handle'); pg.wait_for_timeout(300); check('queue sheet closes from its handle', pg.locator('#sheet').is_hidden())
    if pg.locator('#player.lyrmode').count(): pg.click('#player .lyfoot [data-a=ptab][data-v=song]'); pg.wait_for_timeout(200)
    pg.click('#player [data-a=closeplayer]'); pg.wait_for_timeout(200)
    # ---------------- studio ----------------
    ev(pg, "__luma.go('studio')"); pg.wait_for_timeout(200)
    pg.evaluate("const s=document.querySelector('[data-eq=\"2\"]');s.value=6;s.dispatchEvent(new Event('input',{bubbles:true}))"); check('EQ band changes audio node', ev(pg, '__luma.eng.eq[2].gain.value') == 6)
    pg.evaluate("const s=document.querySelector('[data-set=speed]');s.value=1.5;s.dispatchEvent(new Event('input',{bubbles:true}))"); check('speed applies', ev(pg, '__luma.eng.deck.playbackRate') == 1.5)
    pg.click('[data-a=speed][data-v=".85"]'); check('slowed preset', abs(ev(pg, '__luma.eng.deck.playbackRate') - .85) < .01)
    pg.click('[data-a=speed][data-v="1"]')
    pg.select_option('#preset', 'Rock'); check('preset applies', ev(pg, '__luma.eng.eq[0].gain.value') == 5)
    pg.click('[data-a=vocal][data-v=instrumental]'); pg.wait_for_timeout(300); check('instrumental (approximate) routes', ev(pg, '__luma.eng.instG.gain.value') > 1 and 'Approximate' in pg.inner_text('#view'))
    pg.click('[data-a=vocal][data-v=off]')
    ev(pg, '__luma.eng.seek(0)'); ev(pg, '__luma.eng.play()'); pg.wait_for_timeout(300)
    pg.evaluate("const s=document.querySelector('[data-set=pitch]');s.value=7;s.dispatchEvent(new Event('input',{bubbles:true}))"); pg.wait_for_timeout(900)
    pst = ev(pg, '({p:__luma.eng.pitch,node:!!__luma.eng.pitchNode,rate:__luma.eng.deck.playbackRate,playing:!__luma.eng.deck.paused,t:__luma.eng.deck.currentTime})')
    check('pitch shift worklet active (+7 st) while speed stays 1.0x and playback continues', pst['p'] == 7 and pst['node'] and pst['rate'] == 1 and pst['playing'], pst)
    # numerical check of the worklet inside the real browser audio engine (OfflineAudioContext)
    freq = pg.evaluate("""async () => { const sr = 48000, c = new OfflineAudioContext(2, sr * 1.5, sr); await c.audioWorklet.addModule('js/pitch-worklet.js');
      const o = c.createOscillator(); o.frequency.value = 440; const n = new AudioWorkletNode(c, 'luma-pitch', { outputChannelCount: [2] }); n.parameters.get('semitones').value = 12; o.connect(n).connect(c.destination); o.start();
      const buf = await c.startRendering(); const x = buf.getChannelData(0).slice(sr * .5); let best = 0, bf = 0;
      for (let f = 300; f < 1400; f += 1) { let re = 0, im = 0; for (let i = 0; i < x.length; i += 2) { re += x[i] * Math.cos(2 * Math.PI * f * i / sr); im += x[i] * Math.sin(2 * Math.PI * f * i / sr); } const m = re * re + im * im; if (m > best) { best = m; bf = f; } }
      return { f: bf, len: buf.length / sr }; }""")
    check('in-browser AudioWorklet: 440 Hz shifted +12 st renders at 880 Hz, same duration', abs(freq['f'] - 880) <= 2 and freq['len'] == 1.5, freq)
    pg.click('[data-a=pitchstep][data-v="0"]'); pg.wait_for_timeout(200); check('pitch reset bypasses the worklet', ev(pg, '__luma.eng.pitch') == 0)
    # ---------------- corrupted file at playback time ----------------
    ok_skip = pg.evaluate("""async () => { const S = __luma.S; const bad = { id: 'badx', key: 'bad|x|1', title: 'Broken', artist: 'X', album: 'Y', duration: 5, blob: new Blob([new Uint8Array(4000).fill(7)], { type: 'audio/mpeg' }), source: 'local', added: Date.now() };
      S.tracks.push(bad); __luma.go('library'); await new Promise(r => setTimeout(r, 100)); S.lists.t = [bad, S.tracks[0]]; document.body.insertAdjacentHTML('beforeend', '<div data-a="play" data-c="t" data-i="0" id="tmpplay"></div>'); document.getElementById('tmpplay').click(); document.getElementById('tmpplay').remove();
      await new Promise(r => setTimeout(r, 2500)); const res = { broken: !!bad.broken, now: S.queue[S.qi]?.title, playing: !__luma.eng.deck.paused }; await __luma.removeTrack('badx', true); return res; }""")
    check('unplayable file is marked damaged and skipped to the next song', ok_skip['broken'] and ok_skip['now'] != 'Broken' and ok_skip['playing'], ok_skip)
    errs[:] = [e for e in errs if 'Failed to load because no supported source' not in e and 'NotSupportedError' not in e and 'MEDIA_ERR' not in e]
    # ---------------- assistant / voice ----------------
    ev(pg, "__luma.go('assistant')"); pg.wait_for_timeout(100)
    def say(t, wait=300):
        pg.fill('#chati', t); pg.press('#chati', 'Enter'); pg.wait_for_timeout(wait); return ev(pg, '__luma.S.chat[__luma.S.chat.length-1].t')
    say('create playlist of doja'); check('assistant creates playlist', ev(pg, "__luma.S.playlists.some(p=>p.name==='Doja'&&p.keys.length===1)"))
    say('play APT', 900); check('assistant plays song', ev(pg, '__luma.S.queue[__luma.S.qi].title') == 'APT')
    say('pause'); check('assistant pause', ev(pg, '__luma.eng.deck.paused'))
    say('volume 30'); check('assistant changes volume', abs(ev(pg, '__luma.S.set.vol') - .3) < .01)
    r = say('what is playing'); check('assistant explains the current song', 'APT' in r and 'Rosé' in r, r)
    ev(pg, "__luma.go('assistant')"); say('play playlist doja', 900); check('assistant plays a playlist', ev(pg, '__luma.S.queue[__luma.S.qi].title') == 'Like That')
    ev(pg, "__luma.go('assistant')"); r = say('organize my library'); check('assistant organizes the library (smart playlists)', ev(pg, "__luma.S.playlists.some(p=>p.name==='Recently added'&&p.auto)") and 'Organized' in r, r)
    ev(pg, "__luma.go('assistant')"); say('ihinto'); check('Filipino voice command (ihinto = pause)', ev(pg, '__luma.eng.deck.paused'))
    ev(pg, "__luma.go('assistant')"); say('show my favorites'); check('assistant opens favorites', ev(pg, '__luma.S.page') == 'library' and ev(pg, '__luma.S.ltab') == 'favorites')
    ev(pg, "__luma.go('assistant')"); pg.wait_for_timeout(100); check('assistant has button alternatives to voice', pg.locator('.quick button').count() >= 8)
    pg.click('#mic'); pg.wait_for_timeout(200)
    mic_modal = pg.locator('#modal .box').count() == 1 and 'microphone' in pg.inner_text('#modal').lower()
    check('mic asks clearly before using the microphone (or explains it is unsupported)', mic_modal or 'not supported' in pg.inner_text('#toast'), pg.inner_text('#toast'))
    if mic_modal: pg.click('[data-a=micbuttons]'); pg.wait_for_timeout(200); check('“use buttons instead” leads to the assistant', ev(pg, '__luma.S.page') == 'assistant')
    # ---------------- favorites, search, stats ----------------
    ev(pg, "__luma.go('library','songs')"); pg.wait_for_timeout(200); pg.locator('[data-a=fav]').first.click(); pg.wait_for_timeout(200); check('favorite toggles', ev(pg, '__luma.S.tracks.filter(t=>t.favorite).length') == 1)
    ev(pg, "__luma.go('explore')"); pg.wait_for_timeout(200); check('Search: Explore tab shows online Genres and Moods', 'Genres' in pg.inner_text('#view') and pg.locator('.mgrid .mcard').count() >= 8); shot('search')
    pg.fill('#q', 'doja'); pg.wait_for_timeout(300); check('library search finds the test song', pg.locator('#lib-res .t').count() == 1 and 'Like That' in pg.inner_text('#lib-res')); pg.press('#q', 'Enter'); pg.fill('#q', ''); pg.wait_for_timeout(200)
    pg.click('[data-a=stab][data-v=suggest]'); check('Suggestions tab lists recent searches', 'doja' in pg.inner_text('#view'))
    ev(pg, "__luma.go('stats')"); pg.wait_for_timeout(200); check('stats: hourly + weekday charts and extra tiles', pg.locator('.hist i').count() == 31 and 'Day streak' in pg.inner_text('#view'))
    check('stats from play history: plays-per-day chart (30 days), listening time, top songs', pg.locator('.daychart rect').count() == 30 and 'Listening time' in pg.inner_text('#view') and pg.locator('#view .t.rank').count() >= 1 and ev(pg, '__luma.S.history.length') > 0); shot('stats')
    # ---------------- storage manager / offline playlists ----------------
    ev(pg, "__luma.go('downloads')"); pg.wait_for_timeout(300)
    check('storage manager lists files with size and source', pg.locator('[data-dsel]').count() == 3 and 'Imported file' in pg.inner_text('#view') and 'no provider downloads' in pg.inner_text('#view'))
    pg.click('[data-a=ploffline]'); check('playlist can be marked offline', ev(pg, '__luma.S.playlists[0].offline') is True)
    # ---------------- settings: theme, accent, language, accessibility ----------------
    ev(pg, "__luma.go('settings')"); pg.wait_for_timeout(200); shot('settings')
    check('Settings: profile card + ArchiveTune-style categories (Appearance, Player and audio, Lyrics, Content, Storage, Privacy, Integration, Performance, Backup, About)', pg.locator('.pcard2').count() == 1 and all(pg.locator(f'.orow[data-v={v}]').count() == 1 for v in ['appearance', 'player', 'lyrics', 'content', 'storage', 'privacy', 'integration', 'performance', 'backup', 'about']) and 'Local Mode' in pg.inner_text('#view') and pg.locator('.orow .oic').count() >= 10)
    ev(pg, "__luma.go('settings','appearance')"); pg.wait_for_timeout(200)
    pg.click('[data-a=theme][data-v=light]'); check('light theme', ev(pg, 'document.documentElement.dataset.theme') == 'light'); pg.click('[data-a=theme][data-v=dark]'); check('dark theme', ev(pg, 'document.documentElement.dataset.theme') == 'dark')
    pg.click('[data-a=theme][data-v=amoled]')
    pg.click('[data-a=accent][data-v="#ef4444"]'); check('accent applies', ev(pg, "getComputedStyle(document.documentElement).getPropertyValue('--ac').trim()") == '#ef4444')
    pg.evaluate("const s=document.querySelector('[data-set=glass]');s.value=40;s.dispatchEvent(new Event('input',{bubbles:true}))"); check('glass transparency setting', ev(pg, "document.documentElement.style.getPropertyValue('--glass-a')") == '0.40')
    ev(pg, "__luma.go('settings','content')"); pg.wait_for_timeout(200); pg.select_option('#langsel', 'fil'); pg.wait_for_timeout(200); check('Filipino UI language', 'Maghanap' in pg.inner_text('#tabbar') and ev(pg, 'document.documentElement.lang') == 'fil')
    ev(pg, "__luma.go('settings')"); pg.wait_for_timeout(200); check('Filipino covers the new v4.2 settings', 'Player at audio' in pg.inner_text('#view') and 'Storage at privacy' in pg.inner_text('#view') and 'Content, wika at rehiyon' in pg.inner_text('#view'))
    ev(pg, "__luma.go('settings','content')"); pg.wait_for_timeout(200); pg.select_option('#langsel', 'en'); pg.wait_for_timeout(200); check('back to English', 'Search' in pg.inner_text('#tabbar'))
    ev(pg, "__luma.go('settings','appearance')"); pg.wait_for_timeout(200)
    pg.check('[data-tog=largeText]'); check('accessibility: larger text', ev(pg, "document.documentElement.classList.contains('large-text')")); pg.uncheck('[data-tog=largeText]')
    ev(pg, "__luma.go('home')"); pg.wait_for_timeout(150); check('accessibility: skip link, aria-current nav, live region', pg.locator('a.skip').count() == 1 and pg.locator('#tabbar [aria-current=page]').count() == 1 and pg.locator('#sr-live').count() == 1)
    pg.click('#more'); pg.wait_for_timeout(200); check('⋯ menu: profile row (Local Mode), New releases, News, History, Settings', 'Local Mode' in pg.inner_text('#menu') and all(x in pg.inner_text('#menu') for x in ['New releases', 'News', 'History', 'Settings'])); shot('menu')
    pg.click('#menu [data-v=history]'); pg.wait_for_timeout(200); check('History page lists plays from the menu', ev(pg, '__luma.S.page') == 'history' and pg.locator('#view .t').count() >= 1)
    # ---------------- v4.1: navigation ----------------
    pg.click('#tabbar [data-v=home]'); a = ev(pg, '__luma.S.page'); pg.click('#tabbar [data-v=search]'); b2 = ev(pg, '__luma.S.page'); pg.click('#tabbar [data-v=library]'); c2 = ev(pg, '__luma.S.page'); pg.click('#more'); pg.click('#menu [data-v=settings]'); d2 = ev(pg, '__luma.S.page')
    check('navigation Home → Search → Library → Settings (via ⋯ menu)', [a, b2, c2, d2] == ['home', 'search', 'library', 'settings'], [a, b2, c2, d2])
    # ---------------- v4.1: performance mode ----------------
    pg.click('.orow[data-v=performance]'); pg.wait_for_timeout(200); cls = lambda: ev(pg, 'document.documentElement.className')
    pg.click('[data-a=perfpreset][data-v=battery]'); pg.wait_for_timeout(200); c_b = cls(); bf = ev(pg, "getComputedStyle(document.querySelector('#tabbar')).backdropFilter"); an = ev(pg, "getComputedStyle(document.querySelector('#bgfx .b1')).animationName")
    check('Battery saver: <html> gets no-glass + reduce-motion + no-anim-bg, blur removed, background still', all(x in c_b for x in ['perf-battery', 'no-glass', 'reduce-motion', 'no-anim-bg']) and bf in ('none', '') and an == 'none', (c_b, bf, an))
    check('Battery saver flips the individual toggles too', not ev(pg, "document.querySelector('[data-opt=\"perf.glass\"]').checked") and ev(pg, "document.querySelector('[data-opt=\"perf.reduceAnim\"]').checked") and ev(pg, '__luma.eng.unloadPitch') is True)
    shot('performance')
    pg.click('[data-a=perfpreset][data-v=high]'); pg.wait_for_timeout(200); c_h = cls(); bf2 = ev(pg, "getComputedStyle(document.querySelector('#tabbar')).backdropFilter")
    check('High quality: glass + animations back, 60 fps visualizer', 'perf-high' in c_h and 'no-glass' not in c_h and 'reduce-motion' not in c_h and 'blur' in bf2 and ev(pg, '__luma.S.set.perf.vizFps') == 60, (c_h, bf2))
    pg.uncheck('[data-opt="perf.glass"]'); pg.wait_for_timeout(200); check('changing one toggle makes the preset Custom and removes glass', 'perf-custom' in cls() and 'no-glass' in cls())
    pg.click('[data-a=perfpreset][data-v=balanced]'); pg.wait_for_timeout(200); check('Balanced preset restores 30 fps + glass', 'perf-balanced' in cls() and ev(pg, '__luma.S.set.perf.vizFps') == 30)
    # ---------------- v4.1: crossfade persists ----------------
    ev(pg, "__luma.go('settings','playback')"); pg.wait_for_timeout(200)
    pg.evaluate("const r=document.querySelector('[data-opt=crossfade]');r.value=2;r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}))"); pg.wait_for_timeout(500)
    check('crossfade setting applies to the engine', ev(pg, '__luma.eng.crossfade') == 2 and '2 s' in pg.inner_text('[data-out=crossfade]'))
    # ---------------- v4.1: like a song -> Liked count ----------------
    n0 = ev(pg, '__luma.S.tracks.filter(t=>t.favorite).length')
    ev(pg, "__luma.go('library','songs')"); pg.wait_for_timeout(200); pg.locator('#view .t:has([data-a=fav][aria-pressed=false]) [data-a=fav]').first.click(); pg.wait_for_timeout(300)
    ev(pg, "__luma.go('library')"); pg.wait_for_timeout(200); pg.click('#view [data-a=ltab][data-v=liked]'); pg.wait_for_timeout(200); check('liking a song raises the Liked songs count (Liked tab lists it)', ev(pg, '__luma.S.tracks.filter(t=>t.favorite).length') == n0 + 1 and pg.locator('#view .list .t').count() == n0 + 1, n0)
    # ---------------- v4.1: song sheet, speed dial, AOD, deep link ----------------
    pg.click('#mini-meta b'); pg.wait_for_timeout(400); pg.click('#player .pacts [data-a=songsheet]'); pg.wait_for_timeout(400)
    check('song sheet: now playing card, volume card, action grid, Go to rows', pg.locator('#sheet .npcard').count() == 1 and pg.locator('#sheet .volcard [data-set=vol]').count() == 1 and all(pg.locator(f'#sheet [data-a=sact][data-v={v}]').count() == 1 for v in ['radio', 'pl', 'pin', 'link', 'aod', 'artist', 'album', 'info'])); shot('songsheet')
    key = ev(pg, '__luma.S.queue[__luma.S.qi].key'); pg.click('#sheet [data-a=sact][data-v=pin]'); pg.wait_for_timeout(300)
    check('pin to speed dial stores the song', key in ev(pg, '__luma.S.set.pins') and pg.locator('#sheet [data-a=sact][data-v=pin][aria-pressed=true]').count() == 1)
    pg.click('#sheet [data-a=sact][data-v=link]'); pg.wait_for_timeout(300); link = ev(pg, '__luma.S.lastCopied || ""'); check('copy link makes an in-app deep link', '#song=' in link, link)
    pg.click('#sheet [data-a=sact][data-v=aod]'); pg.wait_for_timeout(400); check('AOD mode opens (dim clock + now playing) and closes the sheet', pg.locator('#aod').is_visible() and ev(pg, '__luma.S.aod') and pg.locator('#aod .clock').count() == 1 and pg.locator('#sheet').is_hidden()); shot('aod')
    pg.click('#aod'); pg.wait_for_timeout(200); check('tap exits AOD mode', pg.locator('#aod').is_hidden() and not ev(pg, '__luma.S.aod'))
    pg.click('#player [data-a=songsheet] >> nth=0'); pg.wait_for_timeout(300); check('Android back: closes the sheet first', ev(pg, '__luma.onBack()') == 'sheet' and pg.locator('#sheet').is_hidden())
    check('Android back: then the player', ev(pg, '__luma.onBack()') == 'player' and pg.locator('#player').is_hidden())
    ev(pg, "__luma.go('home')"); pg.wait_for_timeout(300); check('pinned song shows in Speed dial on Home', pg.locator('.dial .dtile').count() >= 1 and 'Speed dial' in pg.inner_text('#view'))
    check('Home: 14 genre + mood chips, Quick picks and Recently played', pg.locator('#view .gchips .chip').count() == 14 and 'Quick picks' in pg.inner_text('#view') and 'Recently played' in pg.inner_text('#view'), pg.locator('#view .gchips .chip').count())
    other = ev(pg, "__luma.S.tracks.find(t=>t.id!==__luma.S.queue[__luma.S.qi].id).id"); ev(pg, f"location.hash='#song={other}'"); pg.wait_for_timeout(1000)
    check('opening a #song= deep link plays that song', ev(pg, '__luma.S.queue[__luma.S.qi].id') == other and pg.locator('#player').is_visible()); ev(pg, '__luma.onBack()')
    pg.click('.gchip[data-v=focus]'); pg.wait_for_timeout(300); check('mood chip opens its own page of shelves (genre page)', ev(pg, '__luma.S.page') == 'genre' and ev(pg, '__luma.S.gid') == 'focus' and 'Focus' in pg.inner_text('#view') and pg.locator('#view .ghero').count() == 1)
    check('Android back from a genre page goes Home', ev(pg, '__luma.onBack()') == 'genre' and ev(pg, '__luma.S.page') == 'home')
    # ---------------- v4.1: behaviour / storage / updates / developer ----------------
    ev(pg, "__luma.go('settings','behavior')"); pg.wait_for_timeout(200); pg.check('#incog'); h0 = ev(pg, '__luma.S.history.length'); ev(pg, "__luma.go('library','songs')"); pg.locator('#view .t').first.click(); pg.wait_for_timeout(600)
    check('incognito session records no history', ev(pg, '__luma.S.history.length') == h0 and ev(pg, '__luma.S.incognito')); ev(pg, '__luma.S.incognito=false')
    ev(pg, "__luma.go('settings','storage')"); pg.wait_for_timeout(1200); check('storage page shows usage (navigator.storage.estimate) and cache size', 'used of' in pg.inner_text('#stor') and 'MB' in pg.inner_text('#cache-used'), pg.inner_text('#cache-used'))
    pg.click('[data-a=clearcache]'); pg.wait_for_timeout(300); check('clear cache empties the analysis/artwork cache', ev(pg, '__luma.S.cacheKeys.size') == 0)
    ev(pg, "__luma.go('settings','updates')"); pg.wait_for_timeout(200); check('Updates shows the 4.5.0 badge', '4.5.0' in pg.inner_text('#view')); pg.click('[data-a=checkupdate]'); pg.wait_for_timeout(1500); check('check for update reads version.json via the service worker', 'latest version (4.5.0)' in pg.inner_text('#upd-msg'), pg.inner_text('#upd-msg'))
    ev(pg, "__luma.go('settings','developer')"); pg.wait_for_timeout(200); pg.check('[data-opt="dev.fps"]'); pg.wait_for_timeout(800); check('developer FPS meter + audio context state', pg.locator('#fps').is_visible() and 'fps' in pg.inner_text('#fps') and pg.inner_text('#dev-ctx') in ('running', 'suspended')); pg.uncheck('[data-opt="dev.fps"]')
    with pg.expect_download() as dd: pg.click('[data-a=debuglog]')
    dlog = json.loads(Path(dd.value.path()).read_text()); check('debug log export (no ListenBrainz token)', dlog['version'] == '4.5.0' and 'lb' not in dlog['settings'])
    ev(pg, "__luma.go('settings','integration')"); pg.wait_for_timeout(200); check('ListenBrainz settings present with token field', pg.locator('#lbtoken').count() == 1 and 'ListenBrainz' in pg.inner_text('#view'))
    ev(pg, "__luma.go('settings','appearance')"); pg.wait_for_timeout(200)
    # ---------------- backup / restore ----------------
    ev(pg, "__luma.go('settings','backup')"); pg.wait_for_timeout(200)
    with pg.expect_download() as d: pg.click('#view [data-a=backup]')
    bkpath = d.value.path(); bk = json.loads(Path(bkpath).read_text()); check('backup export (v4 format, no audio, no token)', bk.get('v') == 4 and 'playlists' in bk and 'blob' not in json.dumps(bk) and 'lb' not in bk['settings'] and bk.get('version') == '4.5.0')
    snap = ev(pg, '({pl: __luma.S.playlists.length, likes: __luma.S.tracks.filter(t=>t.favorite).length, h: __luma.S.history.length, pins: __luma.S.set.pins.length})')
    ev(pg, "(()=>{const S=__luma.S; S.playlists=[]; S.tracks.forEach(t=>{t.favorite=false;t.favTs=1}); S.history=[]; S.set.pins=[];})()")
    bad = Path(tempfile.mkdtemp()) / 'bad.json'; bad.write_text('{"hello": 1}'); pg.set_input_files('#restore', str(bad)); pg.wait_for_timeout(400)
    check('import rejects an invalid backup with a reason', ev(pg, '__luma.S.lastRestore.ok') is False and 'LUMA TUNE' in pg.inner_text('#restore-msg'))
    good = Path(tempfile.mkdtemp()) / 'b.json'; good.write_text(Path(bkpath).read_text()); pg.set_input_files('#restore', str(good)); pg.wait_for_timeout(800)
    after = ev(pg, '({pl: __luma.S.playlists.length, likes: __luma.S.tracks.filter(t=>t.favorite).length, h: __luma.S.history.length, pins: __luma.S.set.pins.length})')
    check('backup round trip restores playlists, likes, history and speed dial', after == snap, (snap, after))
    # ---------------- reload: persistence + session restore ----------------
    ev(pg, "__luma.go('library','songs')"); pg.wait_for_timeout(200); pg.locator('#view .t').nth(1).click(); pg.wait_for_timeout(900); ev(pg, '__luma.eng.seek(3)'); pg.wait_for_timeout(300); ev(pg, '__luma.eng.pause()'); pg.wait_for_timeout(700)
    playing_title = ev(pg, '__luma.S.queue[__luma.S.qi].title')
    pg.reload(); pg.wait_for_selector('#app:not([hidden])'); pg.wait_for_timeout(1200)
    check('settings persist after reload', ev(pg, '__luma.S.set.accent') == '#ef4444' and ev(pg, '__luma.S.set.theme') == 'amoled')
    check('crossfade setting persists after reload', ev(pg, '__luma.S.set.crossfade') == 2 and ev(pg, '__luma.eng.crossfade') == 2)
    check('library persists after reload (offline storage)', ev(pg, '__luma.S.tracks.length') == 3)
    sess = ev(pg, '({t:__luma.S.queue[__luma.S.qi]?.title, pos:__luma.eng.deck.currentTime, mini:!document.querySelector("#mini").hidden})')
    check('queue, current song and position restored after reload', sess['t'] == playing_title and 2.5 <= sess['pos'] <= 7 and sess['mini'], sess)  # v4.3 resumes playing from 3 s
    resumed = ev(pg, '!__luma.eng.deck.paused') or ev(pg, '__luma.eng.deck.currentTime') > 3.5
    if not resumed: pg.click('#m-play'); pg.wait_for_timeout(800); resumed = not ev(pg, '__luma.eng.deck.paused') and ev(pg, '__luma.eng.deck.currentTime') > 3  # autoplay blocked -> one tap
    check('restored song resumes', resumed)
    # ---------------- PWA + offline ----------------
    sw = pg.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)"); check('service worker active with GitHub-Pages sub-path scope', sw == BASE, sw)
    man = pg.evaluate("fetch('manifest.webmanifest').then(r=>r.json())"); check('manifest start_url/scope relative', man['start_url'] == './' and man['scope'] == './')
    icons_ok = pg.evaluate("Promise.all(['assets/icon-192.png','assets/icon-512.png','assets/icon-maskable-512.png'].map(u=>fetch(u).then(r=>r.ok))).then(a=>a.every(Boolean))"); check('PWA icons reachable', icons_ok)
    pg.reload(); pg.wait_for_timeout(800)  # let the SW control the page and cache everything
    ctx.set_offline(True); pg.reload(); pg.wait_for_selector('#app:not([hidden])', timeout=8000); pg.wait_for_timeout(800)
    check('app loads with NO network (service-worker cache)', ev(pg, '__luma.S.tracks.length') == 3)
    check('offline banner shown', 'Offline' in pg.inner_text('#banner'))
    ev(pg, "__luma.go('library','songs')"); pg.wait_for_timeout(200); pg.locator('#view .t').first.click(); pg.wait_for_timeout(1000); check('plays while OFFLINE', not ev(pg, '__luma.eng.deck.paused'))
    ctx.set_offline(False); pg.wait_for_timeout(300)
    # ---------------- storage delete ----------------
    ev(pg, "__luma.go('downloads')"); pg.wait_for_timeout(200); pg.locator('[data-dsel]').first.check(); pg.once('dialog', lambda d: d.accept()); pg.click('[data-a=delsel]'); pg.wait_for_timeout(500)
    check('storage manager deletes selected files', ev(pg, '__luma.S.tracks.length') == 2)
    pg.set_viewport_size({'width': 1280, 'height': 800}); ev(pg, "__luma.go('home')"); pg.wait_for_timeout(400); pg.screenshot(path=str(SHOTS / 'v4-desktop.png'))
    # accessibility scan (axe-core from CDN; skipped when unreachable)
    axe = next((x for x in [os.environ.get('LUMA_AXE', ''), str(ROOT / 'node_modules/axe-core/axe.min.js')] if x and Path(x).exists()), None)
    try:
        if not axe: raise RuntimeError('axe-core not installed (npm i axe-core, or set LUMA_AXE)')
        bad_a11y = []
        for page in ['home', 'search', 'library', 'studio', 'stats', 'assistant', 'settings', 'settings/performance', 'downloads']:
            ev(pg, f"__luma.go('{page}')"); pg.wait_for_timeout(300); ev(pg, "document.querySelector('#toast').classList.remove('show')"); pg.wait_for_timeout(300); pg.add_script_tag(path=axe)
            vio = pg.evaluate("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes.slice(0,2).map(n=>n.target.join(' ')+' '+(n.any[0]?.message||'').slice(0,120))]))")
            bad_a11y += [[page] + v for v in vio if v[1] in ('critical', 'serious')]
        check('axe-core: no serious/critical accessibility violations on 9 main pages', not bad_a11y, bad_a11y)
    except Exception as e:
        print('   axe-core scan skipped:', str(e)[:80])
    bad404 = [u for u in notfound if 'favicon' not in u and u.startswith(BASE)]; check('no 404s for app files from the sub-path', not bad404, bad404)
    ctx.close()

    # ---------------- v4.2.0 online-first suite (mocked Audius / YouTube / LRCLIB) ----------------
    octx = b.new_context(viewport={'width': 412, 'height': 915}); op = octx.new_page(); oerr = []
    op.on('pageerror', lambda e: oerr.append(str(e)))
    op.goto(BASE); op.wait_for_selector('#app:not([hidden])'); op.wait_for_timeout(600)
    check('onboarding is online-first (no import button)', op.locator('#modal [data-a=onb]').count() == 0 and op.locator('#modal [data-a=onb2]').count() == 1)
    op.click('[data-a=onb2]'); op.wait_for_timeout(1500)
    home = op.inner_text('#view')
    check('Home has no "Add your music" / "Import a folder"', 'Import a folder' not in home and 'Add your music' not in home, home[:200])
    SEASON = time.localtime().tm_mon in (10, 11, 12, 1)
    NET['calls'].clear()  # count only this suite's network calls
    check('Home (YouTube first): Quick picks, Trending, genre shelves and the Audius download shelf', op.locator('#h-quick .t').count() > 0 and op.locator('#h-trend .tile').count() > 0 and op.locator('#h-g-rnb .tile').count() > 0 and op.locator('#h-au .tile').count() > 0 and (not SEASON or op.locator('#h-xmas .tile').count() > 0), home[:300])
    check('Home order: Quick picks before Trending before the Audius shelf', ev(op, "(()=>{const ids=[...document.querySelectorAll('#view section.sec')].map(s=>s.id);return ids.indexOf('h-quick')<ids.indexOf('h-trend')&&ids.indexOf('h-trend')<ids.indexOf('h-au')})()"))
    check('Home shelves come from yt-shelves.json: 0 YouTube search calls on Home', not any('/youtube/v3/search' in u for u in NET['calls']) and any('yt-shelves.json' in u for u in NET['shelves']))
    check('Quick picks are YouTube songs, the download shelf is Audius', op.locator('#h-quick .srct.yt').count() > 0 and op.locator('#h-au .srct.au').count() > 0)
    check('14 genre + mood chips on Home', op.locator('#view .gchips .gchip').count() == 14 and all(x in op.inner_text('#view .gchips') for x in ['Pop', 'R&B/Soul', 'Rock', 'Hip-Hop', 'Electronic', 'Lo-Fi', 'Acoustic', 'OPM', 'Christmas', 'Chill', 'Workout', 'Party', 'Sad', 'Focus']))
    op.screenshot(path=str(SHOTS / 'v42-home.png'))
    op.click('#view .gchips [data-v=rnb]'); op.wait_for_timeout(1500)
    check('genre chip opens a page of shelves: YouTube shelves + Audius full songs', ev(op, '__luma.S.page') == 'genre' and op.locator('#g-yt .t, #g-yt .tile').count() > 0 and op.locator('#g-au .t').count() >= 8 and op.locator('#g-au [data-a=dl]').count() >= 8, op.inner_text('#view')[:300])
    check('genre page asks Audius with the exact genre name', any('genre=R%26B%2FSoul' in u for u in NET['calls']))
    op.click('#g-au [data-a=playctx]'); op.wait_for_timeout(1500)
    st = ev(op, '({p:!__luma.eng.deck.paused,src:__luma.eng.deck.getAttribute("src"),t:__luma.eng.deck.currentTime,yt:__luma.eng.isYT})')
    check('Audius track streams full length through the audio engine', st['p'] and '/v1/tracks/' in st['src'] and 'app_name=LUMATUNE' in st['src'] and not st['yt'], st)
    check('played online song joins the library (metadata persisted)', ev(op, "__luma.S.tracks.some(t=>t.source==='audius')"))
    op.click('#view .gchips [data-v=opm]'); op.wait_for_timeout(1200)
    check('OPM (no Audius genre) searches Audius for "opm"', ev(op, '__luma.S.gid') == 'opm' and any('/v1/tracks/search' in u and 'query=opm' in u for u in NET['calls']))
    # search: YouTube first, run on Enter, cached
    op.click('#tabbar [data-v=search]'); op.wait_for_timeout(300)
    check('Explore lists 7 genres + 7 moods', op.locator('#sidle .mcard').count() == 14)
    op.fill('#q', 'apt'); op.wait_for_timeout(1400)
    check('typing does not spend YouTube quota (search runs on Enter)', not any('/youtube/v3/search' in u for u in NET['calls']) and op.locator('#s-yt [data-a=ytsearch]').count() == 1)
    op.press('#q', 'Enter'); op.wait_for_timeout(1500)
    order = ev(op, "[...document.querySelectorAll('#on-res > section')].map(s=>s.id)")
    check('Search: YouTube Music first (Top result card), then Audius full songs, artists, playlists', order[:2] == ['s-yt', 's-au'] and op.locator('#s-yt .topres').count() == 1 and 'Artists' in op.inner_text('#on-res') and 'Playlists' in op.inner_text('#on-res'), order)
    n_search = sum('/youtube/v3/search' in u for u in NET['calls'])
    op.fill('#q', 'ap'); op.wait_for_timeout(300); op.fill('#q', 'apt'); op.press('#q', 'Enter'); op.wait_for_timeout(1200)
    check('the same YouTube search is served from the 24 h cache', sum('/youtube/v3/search' in u for u in NET['calls']) == n_search == 1 and op.locator('#s-yt .topres').count() == 1, n_search)
    check('no iTunes previews anywhere', 'iTunes' not in op.inner_text('#view') and '30 s' not in op.inner_text('#view'))
    check('gated Audius tracks are filtered out', op.locator('[data-c=sau].t').count() == 5)
    check('YouTube titles are cleaned', 'APT.' in op.inner_text('#s-yt') and 'Official Music Video' not in op.inner_text('#s-yt'))
    check('YouTube rows: download disabled; Audius rows: download button', op.locator('#s-yt [data-a=dl]').count() == 0 and op.locator('#s-yt .dloff[disabled]').count() >= 1 and op.locator('#s-au [data-a=dl]').count() == 5)
    op.click('#s-yt .topres [data-a=play]'); op.wait_for_timeout(1500)
    st = ev(op, '({yt:__luma.eng.isYT,p:!__luma.eng.deck.paused,vid:window.__ytVid,box:!document.querySelector("#ytbox").hidden,r:(b=>[b.width,b.height])(document.querySelector("#ytbox").getBoundingClientRect())})')
    check('YouTube song plays in the official IFrame player (visible, >=200x200)', st['yt'] and st['p'] and st['vid'] == 'vid1' and st['box'] and st['r'][0] >= 200 and st['r'][1] >= 200, st)
    op.wait_for_timeout(800)
    check('YouTube lyrics load automatically from LRCLIB with the cleaned title + duration and are synced', ev(op, "(__luma.S.queue[__luma.S.qi].lyrics||'').startsWith('[00:00.10]')") and any('lrclib.net/api/get?track_name=APT.' in u and 'duration=200' in u for u in NET['calls']))
    op.click('#mini-meta b'); op.wait_for_timeout(600)
    r = ev(op, '(b=>[b.width,b.height,document.querySelector("#ytbox").className])(document.querySelector("#ytbox").getBoundingClientRect())')
    check('Now Playing shows square artwork as the hero and the official YouTube player in a >=200px card', 'inplayer' in r[2] and r[0] >= 200 and r[1] >= 200 and op.locator('#player .cover-wrap .cover').count() == 1 and op.locator('#player .ytcard .ytslot').count() == 1, r)
    op.screenshot(path=str(SHOTS / 'v42-nowplaying-yt.png'))
    op.click('#player [data-a=ptab][data-v=lyrics]'); op.wait_for_timeout(900)
    check('lyrics view: synced line highlighted while the YouTube player runs, other lines blurred', op.locator('#lyr p.on').count() == 1 and op.locator('#player .ytslot').count() == 1 and op.locator('#lyr.blur').count() == 1)
    op.click('#player [data-a=pause], #pp'); op.wait_for_timeout(300); check('pause controls the YouTube player', ev(op, '__luma.eng.deck.paused'))
    ev(op, '__luma.eng.seek(42)'); check('seek controls the YouTube player', abs(ev(op, '__luma.eng.deck.currentTime') - 42) < 1)
    # mixed queue: YouTube -> Audius
    ev(op, "__luma.S.queue.splice(__luma.S.qi+1,0,__luma.S.tracks.find(t=>t.source==='audius'))"); ev(op, 'window.__ytEnd()'); op.wait_for_timeout(1500)
    st = ev(op, '({yt:__luma.eng.isYT,p:!__luma.eng.deck.paused,src:__luma.eng.deck.getAttribute("src")})')
    check('mixed queue: when the YouTube song ends, the next Audius song plays in the audio engine', not st['yt'] and st['p'] and '/v1/tracks/' in (st['src'] or ''), st)
    check('YouTube player hides (and stops) when an Audius song plays', ev(op, "document.querySelector('#ytbox').hidden") and ev(op, '__luma.eng.yt.vid') is None)
    op.keyboard.press('Escape'); op.wait_for_timeout(300)
    # downloads (Local Mode deployment = no accounts, downloads allowed)
    op.locator('#s-au [data-a=dl]').first.click(); op.wait_for_timeout(1500)
    d = ev(op, "__luma.S.tracks.filter(t=>t.source==='audius'&&t.blob).map(t=>[t.title,t.size])")
    check('Download saves the full Audius audio into IndexedDB', len(d) == 1 and d[0][1] > 10000, d)
    check('Downloaded badge shown', op.locator('#s-au .dlb').count() == 1)
    ev(op, "__luma.go('library','downloads')"); op.wait_for_timeout(300); check('Library > Downloads lists it', op.locator('#view .t').count() == 1)
    octx.set_offline(True); op.wait_for_timeout(300); op.locator('#view .t').first.click(); op.wait_for_timeout(1200)
    check('downloaded song plays OFFLINE from a blob', not ev(op, '__luma.eng.deck.paused') and ev(op, "__luma.eng.deck.getAttribute('src')").startswith('blob:'))
    ev(op, "__luma.go('home')"); op.wait_for_timeout(300); check('offline Home shows a graceful message + Downloads', 'You are offline' in op.inner_text('#view') and 'Downloads' in op.inner_text('#view'))
    octx.set_offline(False); op.wait_for_timeout(300)
    ev(op, "__luma.openSongSheet(__luma.S.tracks.find(t=>t.blob))"); op.wait_for_timeout(300); check('song sheet offers Remove download (prominent)', op.locator('#sheet .dlbig.done[data-v=undl]').count() == 1)
    op.click('#sheet [data-v=undl]'); op.wait_for_timeout(400); check('remove download frees the audio', ev(op, "!__luma.S.tracks.some(t=>t.blob)"))
    ev(op, "__luma.openSongSheet(__luma.S.tracks.find(t=>t.source==='audius'))"); op.wait_for_timeout(300); check('Audius song sheet: big Download button first', op.locator('#sheet .dlbig[data-v=dl]').count() == 1)
    op.keyboard.press('Escape'); op.wait_for_timeout(200)
    ev(op, "__luma.openSongSheet(__luma.S.tracks.find(t=>t.source==='youtube'))"); op.wait_for_timeout(300)
    check('YouTube song sheet: download disabled with a clear note + Find it on Audius', op.locator('#sheet .dlbig.off').count() == 1 and 'saved offline' in op.inner_text('#sheet') and op.locator('#sheet [data-a=aufind]').count() == 1)
    op.keyboard.press('Escape'); ev(op, "__luma.go('library')"); op.wait_for_timeout(300)
    lt = op.inner_text('#view .chips[role=tablist]'); check('Library tabs: Library, Playlists, Downloads, Liked, History', all(x in lt for x in ['Library', 'Liked', 'Playlists', 'Downloads', 'History']), lt)
    ev(op, "__luma.go('settings','player')"); op.wait_for_timeout(300)
    check('Player and audio: queue, audio, misc and sleep timer options with icons', all(pg_ in op.inner_text('#view') for pg_ in ['Persistent queue', 'Permanent shuffle mode', 'Auto skip to next song when error occurs', 'Crossfade', 'Audio normalization', 'Skip silence', 'Pause when device volume is 0', 'Auto download on like', 'Finish current song', 'Fade out']) and op.locator('#view .orow .oic').count() >= 15)
    check('no dead toggles (Discord, Spotify, Last.fm, USB DAC, audio offload)', not any(x in op.inner_text('#view') for x in ['Discord', 'Spotify', 'USB DAC', 'Audio offload']))
    op.uncheck('[data-opt=skipOnErr]'); check('auto-skip-on-error toggle saves', ev(op, '__luma.S.set.skipOnErr') is False); op.check('[data-opt=skipOnErr]')
    ev(op, "__luma.go('settings','content')"); op.wait_for_timeout(300); op.select_option('[data-opt=region]', 'KR'); op.wait_for_timeout(200)
    ev(op, "__luma.go('home')"); op.wait_for_timeout(1200); check('region setting changes the Trending shelf', 'South Korea' in op.inner_text('#h-trend') and 'KR song' in op.inner_text('#h-trend'), op.inner_text('#h-trend')[:120])
    ev(op, "__luma.S.set.region='PH'")
    # sleep timer: sheet with chips + fade-out / finish-song toggles
    ev(op, "__luma.go('home')"); op.wait_for_timeout(200); op.locator('#h-au .tile').first.click(); op.wait_for_timeout(900); op.click('#mini-meta b'); op.wait_for_timeout(400)
    op.click('#player [data-a=sleepmenu]'); op.wait_for_timeout(300)
    check('sleep timer sheet: minutes dial, chips, finish-song + fade-out toggles, Start', op.locator('#sheet .sdial').count() == 1 and op.locator('#sheet [data-a=sleepsel]').count() >= 8 and op.locator('#sheet [data-opt=sleepFinish]').count() == 1 and op.locator('#sheet [data-opt=sleepFade]').count() == 1)
    op.click('#sheet [data-a=sleepsel][data-v="15"]'); op.click('#sheet [data-a=sleepstart]'); op.wait_for_timeout(200)
    check('sleep timer starts (15 min)', isinstance(ev(op, '__luma.S.sleep'), (int, float)) and abs(ev(op, '(__luma.S.sleep-Date.now())/60000') - 15) < 0.2)
    op.click('#player [data-a=sleepmenu]'); op.wait_for_timeout(200); op.click('#sheet [data-a=sleepcancel]'); op.wait_for_timeout(200); check('sleep timer can be turned off', ev(op, '__luma.S.sleep') is None)
    op.keyboard.press('Escape'); op.wait_for_timeout(200)
    # quota: a 403 quotaExceeded is handled kindly and stops further calls
    NET['quota'] = True; ev(op, "__luma.go('search')"); op.wait_for_timeout(200); op.fill('#q', 'new song'); op.press('#q', 'Enter'); op.wait_for_timeout(1200)
    check('YouTube quota exhausted: friendly message, Audius results still shown', 'daily limit' in op.inner_text('#s-yt') and op.locator('[data-c=sau].t').count() >= 1, op.inner_text('#on-res')[:200])
    NET['quota'] = False
    check('online suite: no page errors', not oerr, oerr[:3])
    octx.close()
    # signed-out cloud deployment: download asks to sign in; auth errors are friendly; Google disabled is handled
    sctx = b.new_context(viewport={'width': 412, 'height': 915})
    sctx.add_init_script("""window.__calls=[];window.LUMA_TEST_CLOUD={session:async()=>null,onAuth:()=>({}),settings:async()=>({}),flags:async()=>[],announcements:async()=>[{id:'a1',title:'Merry Christmas from LUMA TUNE',body:'Enjoy the new Christmas shelf',kind:'info',pinned:false,publish_at:new Date(Date.now()-1000).toISOString()}],curated:async()=>[],
      providers:async()=>({google:false,email:true}),google:async()=>{window.__calls.push('google')},signIn:async()=>{const e=new Error('Invalid login credentials');e.code='invalid_credentials';throw e},
      signUp:async(e,p)=>({user:{id:'u1',email:e,identities:[{}]},session:{user:{id:'u1',email:e}}}),resend:async()=>{const e=new Error('email rate limit exceeded');e.code='over_email_send_rate_limit';throw e},reportAuthEvent:async()=>{},profile:async()=>({role:'user'}),recordDevice:async()=>({}),perms:async()=>[],notifications:async()=>[],pull:async()=>({data:{}}),pushSafe:async()=>({conflict:false})};""")
    sp = sctx.new_page(); sp.goto(BASE); sp.wait_for_selector('#app:not([hidden])'); sp.wait_for_timeout(1200)
    if sp.locator('[data-a=onb2]').count(): sp.click('[data-a=onb2]')
    sp.wait_for_timeout(600); check('announcements appear on Home', 'Merry Christmas from LUMA TUNE' in sp.inner_text('#view'))
    sp.locator('#h-g-pop [data-a=play]').first.wait_for(timeout=5000); ev(sp, "__luma.go('search')"); sp.fill('#q', 'christmas'); sp.wait_for_timeout(1500)
    sp.locator('#s-au [data-a=dl]').first.click(); sp.wait_for_timeout(300)
    check('signed-out download shows a sign-in prompt (no download)', 'Sign in to download' in sp.inner_text('#modal') and ev(sp, "!__luma.S.tracks.some(t=>t.blob)"))
    sp.click('#modal [data-a=auth]'); sp.wait_for_timeout(300); sp.click('#modal [data-a=google]'); sp.wait_for_timeout(400)
    check('Google disabled: friendly message, no redirect to raw JSON', 'isn’t available yet' in sp.inner_text('#auth-msg') and ev(sp, "!window.__calls.includes('google')"))
    sp.fill('#em', 'someone@example.com'); sp.fill('#pw', 'wrongpassword'); sp.click('#modal [data-a=signin]'); sp.wait_for_timeout(400)
    check('invalid credentials: helpful message with Resend + Forgot buttons', 'Wrong email or password' in sp.inner_text('#auth-msg') and sp.locator('#auth-msg [data-a=resend]').count() == 1 and sp.locator('#auth-msg [data-a=forgot]').count() == 1)
    sp.click('#auth-msg [data-a=resend]'); sp.wait_for_timeout(400)
    check('email rate limit: friendly message + cooldown on mail buttons', 'Too many emails sent' in sp.inner_text('#auth-msg') and sp.locator('[data-mail][disabled]').count() >= 1)
    sp.click('#modal [data-a=authmode][data-v=up]'); sp.wait_for_timeout(300); sp.fill('#em', 'new@example.com'); sp.fill('#pw', 'longenough1'); sp.click('#modal [data-a=signup]'); sp.wait_for_timeout(600)
    check('sign-up with auto-confirm signs you straight in', ev(sp, '__luma.S.user?.email') == 'new@example.com' and sp.locator('#modal').is_hidden())
    sctx.close()

    # ---------------- Master Admin Dashboard (fake cloud; DB rules tested in tests/sql) ----------------
    actx = b.new_context(viewport={'width': 1280, 'height': 900}); actx.add_init_script(MOCK); ap = actx.new_page(); aerr = []
    ap.on('pageerror', lambda e: aerr.append(str(e)))
    ap.goto(BASE); ap.wait_for_selector('#app:not([hidden])'); ap.wait_for_timeout(1200)
    if ap.locator('[data-a=onb2]').count(): ap.click('[data-a=onb2]')
    ap.click('#more'); ap.wait_for_timeout(200); check('owner sees Master Admin in the ⋯ menu', 'Master Admin' in ap.inner_text('#menu')); ap.click('#more')
    check('device registered on sign-in', ev(ap, "__calls.some(c=>c[0]==='recordDevice')"))
    check('cloud sync ran with conflict-safe push', ev(ap, "__calls.some(c=>c[0]==='pushSafe')"))
    ev(ap, "__luma.go('admin')"); ap.wait_for_timeout(800)
    secs = ap.locator('.admin-nav button').all_inner_texts(); check('dashboard shows all 21 sections to the owner', len(secs) == 21, secs)
    failed = []
    for i in range(21):
        ap.locator('.admin-nav button').nth(i).click(); ap.wait_for_timeout(250); body = ap.inner_text('.admin-body')
        if 'Loading' in body or 'may not have access' in body: failed.append(secs[i])
    check('every dashboard section renders', not failed, failed)
    ap.click('.admin-nav button:has-text("Admin Applications")'); ap.wait_for_timeout(300); ap.select_option('#gr-app1', 'moderator'); ap.click('[data-a=adm-review][data-v="1"]'); ap.wait_for_timeout(200)
    check('approving asks for the password again (re-auth)', ap.locator('#reauth-pw').count() == 1)
    ap.fill('#reauth-pw', 'wrong'); ap.click('[data-a=reauth-ok]'); ap.wait_for_timeout(200); check('wrong password blocks the action', not ev(ap, "__calls.some(c=>c[0]==='review')"))
    ap.fill('#reauth-pw', 'correct-horse'); ap.click('[data-a=reauth-ok]'); ap.wait_for_timeout(400)
    check('after re-auth the approve RPC is called with the chosen role', ev(ap, "JSON.stringify(__calls.find(c=>c[0]==='review'))") == json.dumps(['review', 'app1', True, 'moderator']).replace(' ', ''))
    ap.click('.admin-nav button:has-text("Branding")'); ap.wait_for_timeout(300); ap.fill('#s-default_accent', 'purple'); ap.click('[data-a=adm-savebrand]'); ap.wait_for_timeout(200)
    check('branding validates the accent colour client-side', not ev(ap, "__calls.some(c=>c[0]==='saveSetting'&&c[1]==='default_accent')"))
    ap.fill('#s-default_accent', '#7c3aed'); ap.click('[data-a=adm-savebrand]'); ap.wait_for_timeout(300); check('branding saved through save_setting RPC', ev(ap, "__calls.some(c=>c[0]==='saveSetting'&&c[1]==='default_accent'&&c[2]==='#7c3aed')"))
    ap.click('.admin-nav button:has-text("Feature Flags")'); ap.wait_for_timeout(300); ap.locator('[data-flag=voice_commands]').uncheck(); ap.wait_for_timeout(300)
    check('feature flag toggled through set_flag RPC and applied in the UI', ev(ap, "__calls.some(c=>c[0]==='setFlag'&&c[1]==='voice_commands'&&c[2]===false)") and ap.locator('#mic').is_hidden())
    ap.click('.admin-nav button:has-text("General Settings")'); ap.wait_for_timeout(400); check('owner setup status screen shows the 4 checks', ap.locator('.checklist li').count() == 4 and 'Owner role assigned' in ap.inner_text('.admin-body'))
    ap.click('.admin-nav button:has-text("Backups")'); ap.wait_for_timeout(200)
    with ap.expect_download() as d2: ap.click('[data-a=adm-export]')
    check('backup export (re-auth cached for 5 min)', json.loads(Path(d2.value.path()).read_text())['format'] == 'luma-tune-admin-backup')
    ap.click('.admin-nav button:has-text("Notifications")'); ap.wait_for_timeout(300); ap.fill('#nt-title', 'Hello'); ap.fill('#nt-body', 'V4 is live'); ap.click('[data-a=adm-notify]'); ap.wait_for_timeout(200)
    check('in-app notification sent via RPC', ev(ap, "__calls.some(c=>c[0]==='sendNotification'&&c[2]==='Hello')"))
    ap.screenshot(path=str(SHOTS / 'v4-admin.png'))
    ev(ap, "__luma.go('settings','account')"); ap.wait_for_timeout(800); check('v4.5: owner setup is not on Profile once an owner exists; 2FA and devices panels show', ap.locator('#owner-setup .checklist').count() == 0 and 'two-factor' in ap.inner_text('#sec-panel').lower() and 'Chrome on Linux' in ap.inner_text('#dev-panel'))
    check('admin pages: no page errors', not aerr, aerr[:3])
    actx.close()
    nctx = b.new_context(viewport={'width': 412, 'height': 915}); nctx.add_init_script("window.Capacitor={isNativePlatform:()=>true,Plugins:{App:{addListener:(n,f)=>{if(n==='backButton'){window.__backEv=n;window.__back=f;}else{(window.__ls=window.__ls||{})[n]=f;}},exitApp:()=>{window.__exited=1}},StatusBar:{setOverlaysWebView:async()=>{},setBackgroundColor:async o=>{window.__sb=o.color},setStyle:async o=>{window.__sbs=o.style}}}};")
    npg = nctx.new_page(); npg.goto(BASE); npg.wait_for_selector('#app:not([hidden])'); npg.wait_for_timeout(800)
    if npg.locator('[data-a=onb2]').count(): npg.click('[data-a=onb2]')
    check('Android: Google sign-in deep link listener registered', ev(npg, "typeof (window.__ls||{}).appUrlOpen") == 'function')
    check('Android app shell: back-button listener + status bar colour registered', ev(npg, 'window.__backEv') == 'backButton' and ev(npg, 'window.__sb') and ev(npg, "document.documentElement.classList.contains('native')"))
    ev(npg, "__luma.go('stats')"); npg.wait_for_timeout(150); ev(npg, 'window.__back()'); check('Android back from a page goes Home, then exits', ev(npg, '__luma.S.page') == 'home' and (ev(npg, 'window.__back()') or True) and ev(npg, 'window.__exited') == 1)
    nctx.close(); b.close()

nf_ok = all('lrclib.net/api/get' in u for u in NF)  # LRCLIB answers 404 when it has no exact match (expected; the app then searches)
bad = [e for e in errs if 'favicon' not in e and 'axe' not in e.lower() and 'cdnjs' not in e and not (nf_ok and 'status of 404' in e)]
check('no console/page errors (main session)', not bad, (bad[:5], NF[:6]))
httpd.shutdown()
print(f"\n{sum(ok for _, ok in res)}/{len(res)} passed"); sys.exit(0 if all(ok for _, ok in res) else 1)
