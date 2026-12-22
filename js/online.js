// LUMA TUNE v4.2.0 — online catalog. YouTube Music is the PRIMARY source (official Data API v3 + official IFrame Player only);
// Audius is the secondary source for full songs that may be downloaded.
// • Audius public API: full-length, free and legal streams from independent artists (https://api.audius.co). Offline downloads allowed
//   only for tracks the API marks streamable and not gated.
// • YouTube (official route only): YouTube Data API v3 search + the official IFrame Player in a VISIBLE player (≥200×200).
//   No audio extraction, no downloads, no background playback for YouTube tracks. Needs window.LUMA_CONFIG.YT_API_KEY; empty = hidden.
// • LRCLIB lyrics lookup helpers.
export const AUDIUS_API = 'https://api.audius.co';
export const APP_NAME = 'LUMATUNE';
const W = typeof window !== 'undefined' ? window : globalThis;

/* ---------------- shared helpers ---------------- */
export const decodeEntities = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
export function parseISODuration(s) { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(s || '')); if (!m) return 0; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); }
const NOISE = /\s*[(\[【][^)\]】]*\b(official|video|audio|lyrics?|lyric video|mv|m\/v|visuali[sz]er|hd|hq|4k|remaster(?:ed)?|music video|performance video|color coded|eng sub|explicit|clean|live)\b[^)\]】]*[)\]】]/gi;
// "BLACKPINK - 'Shut Down' M/V" / "ROSÉ & Bruno Mars - APT. (Official Music Video)" -> { title: 'APT.', artist: 'ROSÉ & Bruno Mars' }
export function cleanTitle(rawTitle, channel = '') {
  let t = decodeEntities(rawTitle).replace(NOISE, '').replace(/\s*\|.*$/, '').replace(/\s+(?:M\/?V|MV|Official (?:Music )?Video|Lyric Video|Visualizer)\s*$/i, '');
  let artist = decodeEntities(channel).replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*(?:Official(?: Channel)?)$/i, '').trim();
  const dash = t.match(/^(.+?)\s+[-–—]\s+(.+)$/); if (dash) { artist = dash[1].trim(); t = dash[2].trim(); }
  t = t.replace(/\s*[(\[]?\s*\b(?:ft|feat|featuring)\.?\s+[^)\]]*[)\]]?\s*$/i, '').replace(/^['"‘“]|['"’”]$/g, '').replace(/\s{2,}/g, ' ').trim();
  artist = artist.replace(/\s*[(\[]?\s*\b(?:ft|feat|featuring)\.?\s+.*$/i, '').trim();
  return { title: t || decodeEntities(rawTitle).trim(), artist: artist || 'YouTube' };
}

/* ---------------- Audius ---------------- */
let host = null;
export async function audiusHost(f = fetch) { if (host) return host; try { const j = await (await f(AUDIUS_API)).json(); const l = (j.data || []).filter(x => /^https:\/\//.test(x)); host = l[Math.floor(Math.random() * l.length)] || AUDIUS_API; } catch { host = AUDIUS_API; } return host; }
export const resetAudiusHost = () => { host = null; };
async function au(path, params = {}, f = fetch) {
  const h = await audiusHost(f); const u = new URL(h + '/v1' + path); for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v); u.searchParams.set('app_name', APP_NAME);
  const r = await f(u.toString()); if (!r.ok) { if (h !== AUDIUS_API) host = null; throw new Error('Audius ' + r.status); } return (await r.json()).data || [];
}
export const auStreamUrl = id => `${AUDIUS_API}/v1/tracks/${encodeURIComponent(id)}/stream?app_name=${APP_NAME}`;
export const auPlayable = x => !!x && x.is_streamable !== false && !x.is_delete && !x.is_stream_gated && x.access?.stream !== false && x.is_available !== false;
export function auTrack(x) {
  if (!auPlayable(x)) return null; const a = x.artwork || {};
  return { id: 'au' + x.id, key: 'au' + x.id, auId: x.id, source: 'audius', title: String(x.title || 'Untitled').trim(), artist: String(x.user?.name || 'Audius artist').trim(), album: 'Audius', genre: x.genre || '', mood: x.mood || '',
    duration: +x.duration || 0, artwork: a['480x480'] || a['150x150'] || a['1000x1000'] || '', url: auStreamUrl(x.id), dlOk: true, link: x.permalink ? 'https://audius.co' + x.permalink : '', added: Date.now() };
}
export const auTracks = l => (l || []).map(auTrack).filter(Boolean);
export const auTrending = (genre, opts = {}, f) => au('/tracks/trending', { genre, time: opts.time || 'week', limit: opts.limit || 30 }, f).then(auTracks);
export const auSearch = (q, f) => au('/tracks/search', { query: q, limit: 30 }, f).then(auTracks);
export const auUsers = (q, f) => au('/users/search', { query: q, limit: 10 }, f).then(l => l.map(u => ({ id: u.id, name: u.name, handle: u.handle, art: u.profile_picture?.['150x150'] || '', followers: u.follower_count || 0, tracks: u.track_count || 0 })));
export const auPlaylists = (q, f) => au('/playlists/search', { query: q, limit: 12 }, f).then(l => l.filter(p => p.track_count > 0).map(auPl));
export const auPl = p => ({ id: p.id, name: decodeEntities(p.playlist_name), by: p.user?.name || '', art: p.artwork?.['480x480'] || p.artwork?.['150x150'] || '', count: p.track_count || 0, source: 'audius' });
export const auPlaylistTracks = (id, f) => au(`/playlists/${encodeURIComponent(id)}/tracks`, {}, f).then(auTracks);
export const auUserTracks = (id, f) => au(`/users/${encodeURIComponent(id)}/tracks`, { limit: 50, sort: 'plays' }, f).then(auTracks);

// Genre + mood chips (v4.2: 14). `au` = exact Audius genre name (verified against /v1/tracks/trending); `auQuery` = Audius search when no genre fits.
// `yt` = the YouTube shelves built for this chip (by scripts/yt-shelves.mjs at deploy time, or live as a fallback): [title, query].
const HOT = { order: 'viewCount', days: 365 }; // most-viewed in the last year
export const GENRES = [
  { id: 'pop', label: 'Pop', kind: 'genre', au: 'Pop', yt: [['Pop right now', '', { ...HOT, topic: '/m/064t9' }], ['Pop hits', 'pop songs official music video']] },
  { id: 'rnb', label: 'R&B/Soul', kind: 'genre', au: 'R&B/Soul', yt: [['R&B right now', '', { ...HOT, topic: '/m/06j6l' }], ['Smooth R&B & Soul', 'r&b soul songs official music video']] },
  { id: 'rock', label: 'Rock', kind: 'genre', au: 'Rock', yt: [['Rock right now', '', { ...HOT, topic: '/m/06by7' }], ['Rock anthems', 'rock songs official music video']] },
  { id: 'hiphop', label: 'Hip-Hop', kind: 'genre', au: 'Hip-Hop/Rap', yt: [['Hip-Hop right now', '', { ...HOT, topic: '/m/0glt670' }], ['Rap hits', 'hip hop rap songs official music video']] },
  { id: 'electronic', label: 'Electronic', kind: 'genre', au: 'Electronic', yt: [['Electronic right now', '', { ...HOT, topic: '/m/02lkt' }], ['Dance & EDM', 'edm dance songs official music video']] },
  { id: 'lofi', label: 'Lo-Fi', kind: 'genre', au: 'Lo-Fi', yt: [['Lo-Fi beats', 'lofi hip hop beat song'], ['Lo-Fi covers', 'lofi cover song']] },
  { id: 'acoustic', label: 'Acoustic', kind: 'genre', au: 'Acoustic', yt: [['Acoustic covers', 'acoustic cover song', HOT], ['Live & unplugged', 'acoustic live session song']] },
  { id: 'opm', label: 'OPM', kind: 'genre', auQuery: 'opm', yt: [['OPM right now', 'OPM', HOT], ['OPM favorites', 'OPM official music video']] },
  { id: 'christmas', label: 'Christmas', kind: 'mood', auQuery: 'christmas', yt: [['Christmas hits', 'christmas song official'], ['Paskong Pinoy', 'paskong pinoy christmas song tagalog']] },
  { id: 'chill', label: 'Chill', kind: 'mood', au: 'Ambient', yt: [['Chill hits', 'chill songs official music video', { ...HOT, lang: 'en' }], ['Chill vibes', 'chill vibes song']] },
  { id: 'workout', label: 'Workout', kind: 'mood', auQuery: 'workout', yt: [['Workout energy', 'workout motivation song official'], ['Pump-up hits', 'pump up song official music video']] },
  { id: 'party', label: 'Party', kind: 'mood', au: 'House', yt: [['Party hits', 'party song official music video', { ...HOT, lang: 'en' }], ['Dance floor', 'dance song official music video']] },
  { id: 'sad', label: 'Sad', kind: 'mood', auQuery: 'sad', yt: [['Sad songs', 'sad song official music video', { ...HOT, lang: 'en' }], ['Hugot OPM', 'hugot OPM song']] },
  { id: 'focus', label: 'Focus', kind: 'mood', au: 'Downtempo', yt: [['Focus instrumentals', 'instrumental music for focus'], ['Calm piano', 'calm piano instrumental']] }];
export const genreById = id => GENRES.find(g => g.id === id) || null;
// Moods filter online content through genres (Audius has no mood filter on trending).
export const MOOD_GENRES = { energize: ['Electronic', 'Pop'], relax: ['Lo-Fi', 'Ambient'], feelgood: ['Pop', 'R&B/Soul'], party: ['Electronic', 'Hip-Hop/Rap'], focus: ['Lo-Fi', 'Ambient'], workout: ['Hip-Hop/Rap', 'Electronic'], sleep: ['Ambient', 'Lo-Fi'] };
// Home shelves taken from the official mostPopular chart (1 quota unit each).
export const YT_REGIONS = [['PH', 'Philippines'], ['US', 'United States'], ['GB', 'United Kingdom'], ['KR', 'South Korea'], ['JP', 'Japan'], ['ID', 'Indonesia'], ['IN', 'India'], ['AU', 'Australia'], ['CA', 'Canada'], ['SG', 'Singapore']];
export const PAGES_ORIGIN = 'https://jomarjohn00-collab.github.io/luma-tune/';

/* ---------------- YouTube (official Data API v3 + IFrame Player) ---------------- */
export const ytKey = () => String(W.LUMA_CONFIG?.YT_API_KEY || '').trim();
export const ytEnabled = () => !!ytKey();
export function ytTrack(v) {
  const sn = v.snippet || {}; const { title, artist } = cleanTitle(sn.title, sn.channelTitle); const th = sn.thumbnails || {};
  return { id: 'yt' + v.id, key: 'yt' + v.id, ytId: v.id, source: 'youtube', title, artist, rawTitle: decodeEntities(sn.title), channel: decodeEntities(sn.channelTitle || ''), album: 'YouTube', genre: '', duration: parseISODuration(v.contentDetails?.duration),
    artwork: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, link: 'https://music.youtube.com/watch?v=' + v.id, dlOk: false, added: Date.now() };
}
// Quota: the key's daily quota is shared by everyone. A 403 quotaExceeded pauses live YouTube calls until the quota resets
// (midnight Pacific time); shelves keep working from the deploy-time cache (yt-shelves.json).
let quotaUntil = 0; export const ytQuotaHit = () => Date.now() < quotaUntil; export const resetYTQuota = () => { quotaUntil = 0; };
export function nextPacificMidnight(now = Date.now()) { const d = new Date(now); const pt = new Date(d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })); const diff = d - pt; const m = new Date(pt); m.setHours(24, 0, 30, 0); return m.getTime() + diff; }
async function ytGet(path, f = fetch) {
  const key = ytKey(); if (!key) throw new Error('YouTube is not configured'); if (ytQuotaHit()) { const e = new Error('YouTube daily limit reached'); e.quota = true; throw e; }
  const r = await f(`https://youtube.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(key)}`);
  if (!r.ok) { let reason = ''; try { reason = (await r.json())?.error?.errors?.[0]?.reason || ''; } catch { } const e = new Error('YouTube ' + r.status + (reason ? ' ' + reason : '')); if (r.status === 403 && /quota/i.test(reason)) { quotaUntil = nextPacificMidnight(); e.quota = true; } throw e; }
  return r.json();
}
const okDur = (v, max = 900) => { const d = parseISODuration(v.contentDetails?.duration); return d >= 45 && d <= max; };
async function ytVideos(ids, f, max) { if (!ids.length) return []; const d = await ytGet(`videos?part=snippet,contentDetails,status&id=${ids.slice(0, 50).join(',')}`, f); const items = d.items || []; const by = new Map(items.map(v => [v.id, v])); return ids.map(i => by.get(i)).filter(v => v && v.status?.embeddable !== false && okDur(v, max)).map(ytTrack); }
// search = 100 units + videos = 1 unit. Callers cache results (24 h) to stay inside the daily quota.
// Compilations / hour-long mixes / slowed edits make poor song rows: drop them from shelves.
export const isCompilation = t => /\b(top\s*\d+|\d+\s*(hours?|hrs?)|playlist|nonstop|non-stop|compilation|full album|mix(tape)?\b|mashup|slowed|reverb|8d audio|best of|songs of (the )?(year|20\d\d)|radio\b|live stream|24\/7)/i.test(t || '');
export async function ytSearch(q, n = 20, f = fetch, o = {}) {
  if (!ytKey()) return [];
  let u = `search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&videoSyndicated=true&maxResults=${n}&regionCode=${encodeURIComponent(o.region || 'PH')}`;
  if (q) u += '&q=' + encodeURIComponent(q); if (o.order) u += '&order=' + o.order; if (o.topic) u += '&topicId=' + encodeURIComponent(o.topic); if (o.lang) u += '&relevanceLanguage=' + o.lang;
  if (o.days) u += '&publishedAfter=' + new Date(Date.now() - o.days * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
  const s = await ytGet(u, f); let items = s.items || []; if (o.shelf) items = items.filter(x => !isCompilation(decodeEntities(x.snippet?.title)));
  const ids = items.map(x => x.id?.videoId).filter(Boolean); return ytVideos(ids, f, o.shelf ? 600 : 1200);
}
// official "most popular" music chart for a region: 1 unit.
export async function ytChart(region = 'PH', n = 30, f = fetch) { if (!ytKey()) return []; const d = await ytGet(`videos?part=snippet,contentDetails,status&chart=mostPopular&videoCategoryId=10&regionCode=${encodeURIComponent(region)}&maxResults=${n}`, f); return (d.items || []).filter(v => v.status?.embeddable !== false && okDur(v)).map(ytTrack); }
// a public playlist: playlistItems (1 unit) + videos (1 unit).
export async function ytPlaylist(id, n = 30, f = fetch) { if (!ytKey()) return []; const d = await ytGet(`playlistItems?part=contentDetails&maxResults=${n}&playlistId=${encodeURIComponent(id)}`, f); return ytVideos((d.items || []).map(i => i.contentDetails?.videoId).filter(Boolean), f); }
// Compact form used by yt-shelves.json (built at deploy time) -> full track objects.
export const ytLite = t => ({ i: t.ytId, t: t.rawTitle || t.title, c: t.channel || '', d: t.duration || 0 });
export function ytFromLite(x) { if (!x || !/^[\w-]{6,20}$/.test(x.i || '')) return null; const tr = ytTrack({ id: x.i, snippet: { title: x.t, channelTitle: x.c, thumbnails: {} }, contentDetails: { duration: 'PT' + (+x.d || 0) + 'S' } }); return tr; }
export function shelvesFrom(json) { const o = { built: 0, charts: {}, genres: {} }; if (!json || typeof json !== 'object') return o; o.built = +json.built || 0;
  for (const [k, l] of Object.entries(json.charts || {})) o.charts[k] = (l || []).map(ytFromLite).filter(Boolean);
  for (const [g, shelves] of Object.entries(json.genres || {})) o.genres[g] = (shelves || []).map(s => ({ title: String(s.title || ''), tracks: (s.tracks || []).map(ytFromLite).filter(Boolean) })).filter(s => s.tracks.length);
  return o; }

// A media-element-like wrapper around the official YouTube IFrame Player, so the audio engine can treat it like a deck.
export class YTDeck extends EventTarget {
  constructor(host) { super(); this.host = host; this.player = null; this._paused = true; this._vol = 1; this.vid = null; this._t = 0; }
  static api() {
    if (W.YT?.Player) return Promise.resolve(); if (YTDeck._p) return YTDeck._p;
    return YTDeck._p = new Promise((res, rej) => { const prev = W.onYouTubeIframeAPIReady; W.onYouTubeIframeAPIReady = () => { try { prev?.(); } catch { } res(); };
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { YTDeck._p = null; rej(new Error('The YouTube player could not load (offline or blocked)')); }; document.head.appendChild(s);
      setTimeout(() => { if (!W.YT?.Player) { YTDeck._p = null; rej(new Error('The YouTube player did not load in time')); } }, 20000); });
  }
  _emit(n, d) { this.dispatchEvent(new CustomEvent(n, { detail: d })); }
  async load(vid, autoplay = true) {
    await YTDeck.api(); this.vid = vid;
    if (!this.player) {
      const el = document.createElement('div'); this.host.innerHTML = ''; this.host.appendChild(el);
      await new Promise(res => { this.player = new W.YT.Player(el, { width: '100%', height: '100%', videoId: vid, playerVars: { autoplay: autoplay ? 1 : 0, playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
        events: { onReady: () => { this.player.setVolume(Math.round(this._vol * 100)); res(); }, onStateChange: e => this._state(e.data), onError: e => this._error(e.data) } }); setTimeout(res, 15000); });
      if (autoplay) this.player.playVideo?.();
    } else if (autoplay) this.player.loadVideoById(vid); else this.player.cueVideoById(vid);
    // Mobile browsers may refuse to start a video without a tap inside the player: tell the app so it can ask for one.
    if (autoplay) setTimeout(() => { if (this.vid === vid && this._paused) this._emit('blocked'); }, 4000);
  }
  _state(s) { // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
    if (s === 1) { this._paused = false; this._emit('play'); clearInterval(this._iv); this._iv = setInterval(() => this._emit('timeupdate'), 250); }
    if (s === 2 || s === 0 || s === 5) { const was = this._paused; this._paused = true; clearInterval(this._iv); if (!was) this._emit('pause'); }
    if (s === 0) this._emit('ended');
  }
  _error(code) { const m = { 2: 'Invalid YouTube video', 5: 'This video cannot play in this player', 100: 'This video was removed or is private', 101: 'The owner does not allow this video to play outside YouTube', 150: 'The owner does not allow this video to play outside YouTube', 153: 'YouTube needs the page address to play (embed blocked)' }[code] || 'YouTube playback error';
    this._paused = true; clearInterval(this._iv); this._emit('error', { code, message: m }); }
  get paused() { return this._paused; } get currentTime() { try { return this.player?.getCurrentTime?.() || 0; } catch { return 0; } }
  set currentTime(t) { try { this.player?.seekTo?.(t, true); } catch { } this._emit('timeupdate'); }
  get duration() { try { return this.player?.getDuration?.() || 0; } catch { return 0; } } get readyState() { return this.player ? 4 : 0; }
  get volume() { return this._vol; } set volume(v) { this._vol = v; try { this.player?.setVolume?.(Math.round(v * 100)); } catch { } }
  getAttribute(n) { return n === 'src' && this.vid ? 'yt:' + this.vid : null; }
  play() { try { this.player?.playVideo?.(); } catch { } return Promise.resolve(); } pause() { try { this.player?.pauseVideo?.(); } catch { } }
  stop() { try { this.player?.stopVideo?.(); } catch { } this._paused = true; clearInterval(this._iv); this.vid = null; }
}

/* ---------------- LRCLIB ---------------- */
export const lrcQuery = tr => ({ track: tr.source === 'youtube' ? cleanTitle(tr.rawTitle || tr.title, tr.artist).title : tr.title, artist: tr.artist === 'Unknown artist' || tr.artist === 'YouTube' ? '' : tr.artist, duration: Math.round(tr.fullDuration || tr.duration || 0) });
// prefer synced lyrics whose duration is within ~3 s, then any synced, then plain.
export function pickLyrics(list, dur) {
  const l = (Array.isArray(list) ? list : [list]).filter(x => x && !x.instrumental && (x.syncedLyrics || x.plainLyrics)); if (!l.length) return null;
  const near = x => dur && x.duration && Math.abs(x.duration - dur) <= 3; const synced = l.filter(x => x.syncedLyrics);
  const best = (dur && synced.find(near)) || synced[0] || l.find(x => x.plainLyrics); if (!best) return null;
  return best.syncedLyrics ? { text: best.syncedLyrics, synced: true, exact: !!near(best) } : { text: best.plainLyrics, synced: false, exact: false };
}
export async function lrclibLookup(tr, f = fetch) {
  const q = lrcQuery(tr); if (!q.track) return null; const enc = encodeURIComponent;
  if (q.artist && q.duration) { try { const r = await f(`https://lrclib.net/api/get?track_name=${enc(q.track)}&artist_name=${enc(q.artist)}&duration=${q.duration}`); if (r.ok) { const p = pickLyrics([await r.json()], q.duration); if (p) return p; } } catch { } }
  const r = await f(`https://lrclib.net/api/search?track_name=${enc(q.track)}${q.artist ? '&artist_name=' + enc(q.artist) : ''}`); if (!r.ok) throw new Error('LRCLIB ' + r.status);
  let list = await r.json(); if (!list.length && q.artist) { const r2 = await f(`https://lrclib.net/api/search?q=${enc(q.track + ' ' + q.artist)}`); if (r2.ok) list = await r2.json(); }
  return pickLyrics(list, q.duration);
}

/* ---------------- sync of online track metadata ---------------- */
export const ONLINE_SOURCES = new Set(['audius', 'youtube']);
export const onlineMeta = x => ({ id: x.id, key: x.key, source: x.source, ...(x.auId ? { auId: x.auId } : {}), ...(x.ytId ? { ytId: x.ytId } : {}), title: String(x.title || '').slice(0, 300), artist: String(x.artist || '').slice(0, 200), album: x.album || '', genre: x.genre || '', duration: +x.duration || 0, artwork: /^https:\/\//.test(x.artwork || '') ? x.artwork : '', url: /^https:\/\//.test(x.url || '') ? x.url : '', dlOk: !!x.dlOk, link: x.link || '', added: +x.added || 0 });
export function validOnline(x) { return !!x && ONLINE_SOURCES.has(x.source) && typeof x.key === 'string' && /^(au|yt)[\w-]{1,40}$/.test(x.key) && (x.source !== 'audius' || /^https:\/\/api\.audius\.co\//.test(x.url || '')); }
export function mergeOnline(a = [], b = [], cap = 600) { const m = new Map(); for (const x of [...a, ...b]) if (validOnline(x)) { const o = m.get(x.key); if (!o || (x.added || 0) > (o.added || 0)) m.set(x.key, onlineMeta(x)); } return [...m.values()].sort((x, y) => (y.added || 0) - (x.added || 0)).slice(0, cap); }
