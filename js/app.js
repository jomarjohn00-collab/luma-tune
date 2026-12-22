// LUMA TUNE V4.7 — main application (vanilla JS, offline-first PWA). Local Mode needs no server at all.
// Music comes from the Luma Music Hub (js/hub.js): Audius + Internet Archive audio, MusicBrainz / Cover Art Archive album metadata.
import { fmt, esc, uid, clamp, parseLRC, toLRC, activeLine, activeWord, hasWordTiming, shiftLRC, plainLines, parseID3, titleFromFile, parseCommand, searchTracks, topBy, recommend, shuffleOrder, queueMove, sniffAudio, statsSummary, mergeSync, normalizePayload, isHexColor, EQ_FREQS, EQ_PRESETS, ACCENTS, audioInfo } from './core.js';
import * as store from './db.js';
import { Engine } from './engine.js';
import { cloud, cloudEnabled, initCloud } from './cloud.js';
import { applyPreset } from './features.js';
import { t, setLang, getLang, LANGS } from './i18n.js';
import { createAdmin } from './admin.js';
import { APP_VERSION, PERF_PRESETS, ART_PX, presetOf, perfClasses, analyzeSamples, MOODS, MOOD_LABEL, moodsOf, tracksForMood, playCounts, topTracks, topArtists, quickPicks, forgottenFavorites, dailyPlays, totalListening, fmtLong, similarTracks, dominantColor, onColor, virtualWindow, validateBackup, LB_API, shouldScrobble, lbListen, lbBody, parseDeepLink } from './features.js';
import { ic } from './icons.js';
import * as OL from './online.js';
import * as HUB from './hub.js';
import { isNative, NATIVE_CALLBACK } from './cloud.js'; // isNative() is a function
import { tr as tt } from './i18n.js';
import * as LY from './lyrics.js';

export { APP_VERSION };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const DEFAULTS = { theme: 'amoled', accent: '#d4d4d8', blur: 18, glass: 62, wall: null, eq: Array(10).fill(0), bass: 0, treble: 0, speed: 1, keepPitch: true, pitch: 0, pitchLite: false, balance: 0, vol: .8, muted: false, crossfade: 0, normalize: false, mono: false, vocal: 'off', customEq: {}, onboarded: false,
  lang: null, artStyle: 'rounded', artBg: true, lyr: { size: 30, align: 'left', autoScroll: true, words: true, offset: 0, lookup: true, embedded: true, auto: true, blur: true, tapSeek: true, trans: true, autoTrans: true, transLang: '', transBy: 'free', roman: true, ctl: 'auto', src: { bl: true, ne: true, lrclib: true } }, largeText: false, reduceMotion: false, highContrast: false, micOk: false, setTs: {},
  perf: { preset: 'balanced', ...PERF_PRESETS.balanced }, dynColor: false, resumePlay: true, corners: 'round', fontSize: 100, navLabels: true, miniStyle: 'float', vizOn: true, gapless: true, skipSilence: false, resume: true, autoNext: true, infinite: false, defShuffle: false, defRepeat: 'off',
  priv: { pauseHistory: false, keepSearches: true }, lb: { on: false, token: '', user: '', nowPlaying: true }, media: { seekButtons: true, seekStep: 10, artwork: true }, net: { offlineOnly: false, audius: true, archive: true, musicbrainz: true, prefer: 'audius', autoMatch: false, dlMaxMB: 0, dlConc: 3, dlWifi: false, dlRetry: true }, pins: [], moods: {}, maxCache: 200, dev: { fps: false }, startPage: 'home', searchLyrics: true, skipOnErr: true, pauseZero: false, autoDlLike: false, sleepFinish: false, sleepFade: true,
  vlevel: 0, look: { refract: true, tint: true, haptics: false, noShots: false, nerd: false, hiFps: false }, ai: { provider: 'openrouter', base: 'https://openrouter.ai/api/v1', key: '', model: 'openai/gpt-4o-mini' } };
const LEGACY_ACCENT = '#8b5cf6'; // v4.2 default accent
const NOSYNC = new Set(['ai', 'perfAuto44', 'v43look', 'mig46', 'wall', 'micOk', 'setTs', 'onboarded', 'lb', 'perf', 'dev', 'maxCache']); // device-local settings
const S = { tracks: [], playlists: [], plDeleted: {}, history: [], set: structuredClone(DEFAULTS), queue: [], orig: [], qi: -1, shuffle: false, repeat: 'off', page: 'home', ptab: 'song', user: null, profile: null, perms: [], flags: {}, anns: [], notifs: [], chat: [], lists: {}, sleep: null, app: {},
  online: navigator.onLine, sync: { state: 'idle', at: null, base: null }, shared: [], errs: 0, lyrFs: false,
  srcName: '', qlock: false, cfilter: 'all', incognito: false, aod: false, sub: '', lview: null, ltab: 'library', stab: 'explore', mood: null, searches: [], lbQueue: [], cacheKeys: new Set(), sheet: null, genre: null, oc: {}, ov: null, dlProg: {}, lyrTried: new Set(), lyrBusy: null, alb: null };
const eng = new Engine(); const urls = new Map(), turls = new Map();
const flag = k => S.flags[k] !== false; // unknown flags default ON (Local Mode)
const toast = (m, o) => { const el = $('#toast'); el.textContent = m; el.classList.toggle('act', !!o?.action); if (o?.action) { const b = document.createElement('button'); b.className = 'tbtn'; b.textContent = o.action; b.onclick = e => { e.stopPropagation(); el.classList.remove('show'); o.fn?.(); }; el.append(' ', b); } el.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('show'), o?.action ? 6000 : 2600); };
const announce = m => { const el = $('#sr-live'); if (el) { el.textContent = ''; setTimeout(() => el.textContent = m, 30); } };
const coverUrl = (tr, full = false) => { if (!tr) return ''; if (tr.artData && (full || !S.online || isDl(tr))) return tr.artData; if (tr.artwork) return tr.artwork; if (!full && tr.thumb) { if (!turls.has(tr.id)) turls.set(tr.id, URL.createObjectURL(tr.thumb)); return turls.get(tr.id); } if (!tr.cover) return ''; if (!urls.has(tr.id)) urls.set(tr.id, URL.createObjectURL(tr.cover)); return urls.get(tr.id); };
const art = (tr, cls = '', full = false) => { const u = coverUrl(tr, full); return `<div class="art ${cls}" ${u ? `style="background-image:url('${u}')"` : ''} aria-hidden="true">${u ? '' : '♫'}</div>`; };
const byId = id => S.tracks.find(x => x.id === id) || (S.queue.find(x => x.id === id));
let saveT, lastSet = JSON.stringify(DEFAULTS);
function stampSettings() { // per-key timestamps for conflict-free cloud merge
  const prev = JSON.parse(lastSet), now = Date.now(); for (const k of Object.keys(S.set)) if (!NOSYNC.has(k) && JSON.stringify(prev[k]) !== JSON.stringify(S.set[k])) S.set.setTs[k] = now; lastSet = JSON.stringify(S.set);
}
const saveAll = () => { stampSettings(); clearTimeout(saveT); saveT = setTimeout(async () => { try { await store.kvSet('settings', S.set); await store.kvSet('playlists', S.playlists); await store.kvSet('plDeleted', S.plDeleted); await store.kvSet('history', S.history.slice(-1000)); } catch (e) { console.warn(e); } queueSync(); }, 300); };

/* ---------- theme / appearance (applyTheme lives in the v4.1 runtime section) ---------- */
function applyBranding() {
  const a = S.app || {}; const name = a.app_name || 'LUMA TUNE', tag = a.tagline || 'PLAY. DISCOVER. FEEL.';
  $$('.brand-name').forEach(e => e.textContent = name); $$('.brand-tag').forEach(e => e.textContent = tag); if (a.logo_url && /^https:\/\//.test(a.logo_url)) $$('.brand-logo').forEach(e => e.src = a.logo_url);
  document.title = name; // server defaults apply only to settings the user never changed on any device
  const legacy = String(a.default_accent || '').toLowerCase() === LEGACY_ACCENT; // v4.3: the old seeded purple/dark pair is not an admin choice
  if (isHexColor(a.default_accent) && !legacy && !S.set.setTs.accent) S.set.accent = a.default_accent; if (['dark', 'amoled', 'light', 'system'].includes(a.default_theme) && !(legacy && a.default_theme === 'dark') && !S.set.setTs.theme) S.set.theme = a.default_theme;
  if (!S.set.lang && ['en', 'fil'].includes(a.default_language)) setLang(a.default_language); applyTheme();
}
function applyAudioSettings() {
  const s = S.set; eng.setVolume(s.muted ? 0 : s.vol); eng.crossfade = s.crossfade; eng.setSpeed(s.speed, s.keepPitch);
  s.eq.forEach((g, i) => eng.setEq(i, g)); eng.setBass(s.bass); eng.setTreble(s.treble); eng.setNormalize(s.normalize); eng.setMono(s.mono); eng.setVocalMode(s.vocal, s.vlevel); eng.setBalance(s.balance);
  if (s.pitch && flag('pitch_shift')) eng.setPitch(s.pitch, s.pitchLite); eng.setBass(s.bass); applyTrackAnalysis();
}

/* ---------- library / import ---------- */
async function readMeta(file) {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer()); let n = 2 * 1024 * 1024;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) n = Math.min(10 + ((head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9]), 12 * 1024 * 1024);
  let tags = {}; try { tags = parseID3(new Uint8Array(await file.slice(0, n).arrayBuffer())); } catch { }
  if (!tags.title && file.size > 128) { try { tags = { ...parseID3(new Uint8Array(await file.slice(file.size - 128).arrayBuffer())), ...tags }; } catch { } }
  return tags;
}
const duration = file => new Promise(res => { const a = new Audio(), u = URL.createObjectURL(file); let done = false; const fin = d => { if (done) return; done = true; URL.revokeObjectURL(u); a.removeAttribute('src'); res(d); }; a.preload = 'metadata'; a.onloadedmetadata = () => fin(isFinite(a.duration) && a.duration > 0 ? a.duration : (a.duration === Infinity ? 0 : null)); a.onerror = () => fin(null); setTimeout(() => fin(null), 8000); a.src = u; });
async function importFiles(files) {
  let ok = 0, bad = 0, dup = 0, quota = false; toast(`Importing ${files.length} file(s)…`); const badNames = [];
  for (const f of files) {
    try {
      if (!f.type.startsWith('audio/') && !/\.(mp3|wav|flac|m4a|ogg|oga|aac|opus|weba|webm)$/i.test(f.name)) { bad++; badNames.push(f.name); continue; }
      const kind = sniffAudio(new Uint8Array(await f.slice(0, 16).arrayBuffer())); if (!kind) { bad++; badNames.push(f.name); continue; } // corrupted or mislabelled
      const d = await duration(f); if (d === null) { bad++; badNames.push(f.name); continue; }
      const tags = await readMeta(f); const title = tags.title || titleFromFile(f.name), artist = tags.artist || 'Unknown artist';
      const key = `${title}|${artist}|${f.size}`.toLowerCase(); if (S.tracks.some(x => x.key === key)) { dup++; continue; }
      const tr = { id: uid(), key, title, artist, album: tags.album || 'Unknown album', year: tags.year || '', genre: tags.genre || '', folder: (f.webkitRelativePath || '').split('/').slice(0, -1).join('/') || '', duration: d, blob: f, size: f.size, mime: f.type || 'audio/' + kind, format: kind, name: f.name, added: Date.now(), favorite: false, lyrics: S.set.lyr.embedded && tags.lyrics ? tags.lyrics : '', source: 'local', cover: tags.cover ? new Blob([tags.cover.data], { type: tags.cover.mime }) : null };
      try { await store.putTrack(tr); } catch (e) { if (/quota/i.test(e?.name + e?.message)) { quota = true; break; } throw e; }
      S.tracks.push(tr); ok++; if (ok % 5 === 1) toast(tt('Importing… {n} added', { n: ok }));
    } catch (e) { console.warn(e); bad++; badNames.push(f.name); }
  }
  store.persist(); S.lastImport = { ok, bad, dup, badNames };
  toast(quota ? `Storage is full — ${ok} added. Free space in Storage.` : `${ok} added${dup ? `, ${dup} already in library` : ''}${bad ? `, ${bad} unsupported/damaged skipped` : ''}`); render(); scheduleAnalysis();
}
async function removeTrack(id, quiet) { await store.delTrack(id); const tr = S.tracks.find(x => x.id === id); if (tr?.file) LN()?.remove?.({ path: tr.file })?.catch?.(() => { }); S.tracks = S.tracks.filter(x => x.id !== id); if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } if (turls.has(id)) { URL.revokeObjectURL(turls.get(id)); turls.delete(id); } if (tr) store.cacheDel(tr.key).catch(() => { }); S.cacheKeys.delete(tr?.key); S.set.pins = (S.set.pins || []).filter(k => k !== tr?.key); if (cur()?.id === id) { eng.pause(); } S.queue = S.queue.filter((x, i) => x.id !== id || i === S.qi); if (!quiet) { toast('Removed from this device'); render(); } return tr; }
const patchTrack = async (tr, p) => { Object.assign(tr, p); if (tr.source === 'local' || S.tracks.includes(tr)) await store.putTrack(tr); };
const isOnline = x => !!x && OL.ONLINE_SOURCES.has(x.source);
// v4.6: songs saved by older versions from a source LUMA TUNE no longer supports keep their likes / playlists but are marked
// unavailable; playing one offers matching versions from the Luma Music Hub instead of crashing.
const KNOWN_SRC = new Set(['local', 'audius', 'archive']); const isRetired = x => !!x && !!x.source && !KNOWN_SRC.has(x.source);
// Downloads: only what the provider's API marks as downloadable (Audius: artist-enabled downloads; Internet Archive: CC/PD MP3s).
const DL_SRC = new Set(['audius', 'archive']); const canDl = x => DL_SRC.has(x?.source) && HUB.canDownload(x); const isDl = x => DL_SRC.has(x?.source) && (!!x.blob || !!x.file);
// Android app: files saved by the native download worker live in the app's private storage and play through the WebView's file URL.
const LN = () => (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.LumaNative) || null;
const fileSrc = tr => (tr?.file && window.Capacitor?.convertFileSrc ? window.Capacitor.convertFileSrc(tr.file) : null);
// Online songs join the on-device library (metadata only) when played, liked, added to a playlist or downloaded.
async function ensureSaved(x) { if (!x) return x; const have = S.tracks.find(y => y.id === x.id); if (have) { if (x.dlUrl && x.dlOk && !have.dlUrl) { have.dlUrl = x.dlUrl; have.dlOk = true; store.putTrack(have).catch(() => { }); } return have; } if (!isOnline(x)) return x; const o = { ...x, added: x.added || Date.now() }; S.tracks.push(o); try { await store.putTrack(o); } catch (e) { console.warn(e); } return o; }
const canon = x => S.tracks.find(y => y.id === x.id) || x;

/* ---------- playback ---------- */
const cur = () => S.queue[S.qi];
const src = tr => tr.blob || fileSrc(tr) || tr.url;
let playStart = 0, consecutiveErrors = 0;
function closeHistory() { const h = S.history[S.history.length - 1]; if (h && h.p == null && h.id === cur()?.id) { const p = Math.round(eng.deck.currentTime || (Date.now() - playStart) / 1000); h.p = p; const d = cur()?.duration || 0; if (d > 60 && p < 30) h.skip = 1; } }
async function playList(list, i, opts = {}) {
  if (!list.length) return; list = list.map(canon); closeHistory(); S.orig = [...list]; S.queue = [...list]; S.qi = i; S.srcName = opts.source || S.srcName || t('library');
  if (S.shuffle) { const o = shuffleOrder(list.length, i); S.queue = o.map(k => list[k]); S.qi = 0; } await startCurrent(opts);
}
async function startCurrent({ cross = false, at = 0, autoplay = true, preloaded = false } = {}) {
  let tr = cur(); if (!tr) return;
  if (isRetired(tr)) { toast(tt('This song is from a source LUMA TUNE no longer supports. Pick a version from Luma Music Hub.')); const k = S.queue.findIndex((x, i) => i > S.qi && !isRetired(x)); if (autoplay && k > 0) { S.qi = k; startCurrent({ autoplay }); } if (autoplay) openAlts(tr); return; }
  if (isOnline(tr) && !isDl(tr)) { if (!S.online || S.set.net.offlineOnly) { toast(S.set.net.offlineOnly ? tt('Offline-only mode is on') : tt('You are offline. Downloaded songs still play.')); const k = S.queue.findIndex((x, i) => i > S.qi && (!isOnline(x) || isDl(x))); if (k > 0 && autoplay) { S.qi = k; return startCurrent({ autoplay }); } return; } }
  if (isOnline(tr) && autoplay) { const sv = await ensureSaved(tr); if (sv !== tr) { S.queue[S.qi] = sv; tr = sv; } }
  if (tr.broken && autoplay && S.queue.some(x => !x.broken)) { return next(true); }
  try { if (preloaded) await eng.playPreloaded(); else if (cross && autoplay) await eng.crossTo(src(tr)); else await eng.load(src(tr), autoplay); if (at) eng.seek(at); applyAudioSettings(); } catch (e) { onPlayError({ message: e.message }); }
  if (autoplay) { if (!S.incognito && !S.set.priv.pauseHistory) S.history.push({ id: tr.id, key: tr.key, t: Date.now() }); playStart = Date.now(); S.playing = { tr, t0: Date.now(), acc: 0, last: eng.deck.currentTime || 0, sent: false }; announce(`${tt('Now Playing')}: ${tr.title} — ${tr.artist}`);
    if (S.set.lb.on && S.set.lb.token && S.set.lb.nowPlaying && !S.incognito && S.online) lbSend('playing_now', [lbListen(tr)]).catch(e => log('lb now playing', e.message)); }
  media(); render(false); saveAll(); saveSession(); S.lyr = null; lastLine = -1; if (!$('#player').hidden) renderPlayer(); refreshQueue(); if (S.aod) drawAod();
  if (tr.an) applyTrackAnalysis(); else analyzeTrack(tr); updateDynColor(); autoLyrics(tr); playbackLock();
}
async function onPlayError(detail) {
  const tr = cur(); if (!tr) return; consecutiveErrors++;
  if (tr.source === 'local' && !tr.broken) await patchTrack(tr, { broken: true }).catch(() => { });
  toast(t('skipped', { t: tr.title })); S.errs++;
  if (S.set.skipOnErr !== false && consecutiveErrors < Math.min(S.queue.length, 5) && nextIdx(false) >= 0) setTimeout(() => next(false), 500); else { eng.pause(); consecutiveErrors = 0; }
  reportError('playback: ' + (detail?.message || detail?.code || 'error'), { format: tr.format || tr.mime });
}
function nextIdx(auto) { if (S.repeat === 'one' && auto) return S.qi; if (S.qi + 1 < S.queue.length) return S.qi + 1; return S.repeat === 'all' ? 0 : -1; }
async function next(auto = false, cross = false) { let n = nextIdx(auto);
  if (n < 0 && S.set.infinite && cur()) { let add = similarTracks(cur(), S.tracks, S.history, { n: 10, exclude: S.queue.map(x => x.id), filter: S.cfilter, userMoods: S.set.moods }); if (!add.length) add = similarTracks(cur(), S.tracks, S.history, { n: 10, exclude: S.queue.map(x => x.id), userMoods: S.set.moods }); if (add.length) { S.queue.push(...add); S.orig.push(...add); n = S.qi + 1; } }
  if (n < 0) { eng.pause(); return; } closeHistory(); const pre = !cross && eng.preloaded && eng.preloaded === S.queue[n]?.id && n !== S.qi; S.qi = n; await startCurrent({ cross, preloaded: pre }); }
async function prev() { if (eng.deck.currentTime > 3 || S.qi <= 0) { eng.seek(0); return; } closeHistory(); S.qi--; await startCurrent(); }
const toggle = () => { if (!cur()) { if (S.tracks.length) playList(S.tracks, 0); else toast('Import music first'); return; } if (eng.deck.paused) { if (!eng.deck.getAttribute('src')) return startCurrent(); eng.play(); } else eng.pause(); };
function setShuffle(on) { S.shuffle = on; const c = cur(); if (on) { const rest = S.queue.filter((_, i) => i !== S.qi); S.queue = [c, ...shuffleOrder(rest.length, -1).map(i => rest[i])].filter(Boolean); S.qi = 0; } else { S.queue = [...S.orig]; S.qi = Math.max(0, S.queue.findIndex(x => x.id === c?.id)); } saveSession(); renderPlayer(); refreshQueue(); }
function enqueue(tr, playNext = false) { if (!S.queue.length) { playList([tr], 0); return; } playNext ? S.queue.splice(S.qi + 1, 0, tr) : S.queue.push(tr); S.orig.push(tr); toast(playNext ? tt('Playing next') : tt('Added to queue')); saveSession(); renderPlayer(); refreshQueue(); }
function moveQueue(from, to) { if (from === to) return; const r = queueMove(S.queue, S.qi, from, to); S.queue = r.queue; S.qi = r.qi; saveSession(); refreshQueue(); announce(tt('Moved to position {n}', { n: to + 1 })); }
function zeroVol(v) { if (!S.set.pauseZero) return; if (v <= 0.001 && !eng.deck.paused) { S.zeroPaused = true; eng.pause(); toast(tt('Paused: volume is 0')); } else if (v > 0.001 && S.zeroPaused) { S.zeroPaused = false; eng.play(); } }
function setVolume(v) { S.set.vol = clamp(v, 0, 1); S.set.muted = false; eng.setVolume(S.set.vol); zeroVol(S.set.vol); saveAll(); $$('[data-set=vol]').forEach(r => { r.value = S.set.vol; r.style.setProperty('--p', S.set.vol * 100 + '%'); }); const vp = $('#volpct'); if (vp) vp.textContent = Math.round(S.set.vol * 100) + '%'; }
function setMuted(m) { S.set.muted = m; eng.setVolume(m ? 0 : S.set.vol); saveAll(); renderPlayer(); const v = $('#sheet [data-set=vol]'); if (v) v.value = m ? 0 : S.set.vol; }
/* v4.3 media session: Android WebView has no navigator.mediaSession, so the native MediaSession plugin (@jofr/capacitor-media-session)
   shows the media notification + lock-screen controls and runs a foreground "mediaPlayback" service that keeps audio playing with the
   screen off or the app in the background. The web build keeps using navigator.mediaSession. Artwork is always a square crop. */
const NMS = () => (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.MediaSession) || null;
const loadCors = u => new Promise((res, rej) => { const i = new Image(); if (!/^(data|blob):/.test(u)) i.crossOrigin = 'anonymous'; i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = u; });
function cropSquare(img, px = 512, q = .86) { const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height; const s = Math.min(w, h); if (!s) return ''; const c = document.createElement('canvas'); c.width = c.height = Math.min(px, s); c.getContext('2d').drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q); }
// Square artwork as a data URL (works offline and on the lock screen; non-square covers are centre-cropped).
const sqCache = new Map();
async function squareArt(tr, px = 512) {
  if (!tr) return ''; const k = tr.id + ':' + px; if (sqCache.has(k)) return sqCache.get(k);
  const cands = tr.artData ? [tr.artData] : [coverUrl(tr, true)].filter(Boolean);
  for (const u of cands) { try { const img = await loadCors(u); const d = cropSquare(img, px); if (d) { if (sqCache.size > 40) sqCache.delete(sqCache.keys().next().value); sqCache.set(k, d); return d; } } catch { } }
  return '';
}
function media() {
  const tr = cur(); if (!tr) return; const m = S.set.media; const st = +m.seekStep || 10;
  const H = { play: () => eng.play(), pause: () => eng.pause(), previoustrack: () => prev(), nexttrack: () => next(), seekto: e => eng.seek(+e?.seekTime || 0), stop: () => eng.pause(),
    seekbackward: m.seekButtons ? () => eng.seek(eng.deck.currentTime - st) : null, seekforward: m.seekButtons ? () => eng.seek(eng.deck.currentTime + st) : null };
  media.h = H; const meta = { title: tr.title || '', artist: tr.artist || '', album: tr.album || '' }; const n = NMS();
  if (n) {
    if (!media.wired) { media.wired = true; for (const a of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'stop']) { try { n.setActionHandler({ action: a }, d => { try { media.h?.[a]?.(d); } catch (e) { log('media action', a, e.message); } }); } catch { } } }
    n.setMetadata({ ...meta, artwork: [] })?.catch?.(() => { });
    if (m.artwork) squareArt(tr).then(d => { if (d && cur()?.id === tr.id) n.setMetadata({ ...meta, artwork: [{ src: d, sizes: '512x512', type: 'image/jpeg' }] })?.catch?.(() => { }); });
    mediaState(); return;
  }
  if (!('mediaSession' in navigator)) return; const u = coverUrl(tr, true);
  try { navigator.mediaSession.metadata = new MediaMetadata({ ...meta, artwork: m.artwork ? (u ? [{ src: u, sizes: '512x512' }] : [{ src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png' }]) : [] }); } catch { }
  if (m.artwork) squareArt(tr).then(d => { if (d && cur()?.id === tr.id) try { navigator.mediaSession.metadata = new MediaMetadata({ ...meta, artwork: [{ src: d, sizes: '512x512', type: 'image/jpeg' }] }); } catch { } });
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { } }; for (const [a, f] of Object.entries(H)) h(a, f);
}
function mediaState() { const n = NMS(); const st = cur() ? (eng.deck.paused ? 'paused' : 'playing') : 'none'; if (n) n.setPlaybackState({ playbackState: st })?.catch?.(() => { }); else if ('mediaSession' in navigator) try { navigator.mediaSession.playbackState = st; } catch { } }
function mediaPosition() { const d = eng.deck; if (!d.duration || !isFinite(d.duration)) return; const o = { duration: d.duration, playbackRate: d.playbackRate || 1, position: Math.min(d.currentTime || 0, d.duration) }; const n = NMS();
  try { if (n) n.setPositionState(o)?.catch?.(() => { }); else navigator.mediaSession?.setPositionState?.(o); } catch { } }
eng.addEventListener('ended', () => { if (S.sleep === 'end of track') { eng.pause(); S.sleep = null; toast(tt('Sleep timer: paused')); return; } if (!S.set.autoNext && S.repeat !== 'one') { closeHistory(); syncMini(); return; } next(true); });
eng.addEventListener('blocked', () => { toast(tt('Tap play to start')); syncMini(); });
eng.addEventListener('near-end', () => { if (S.set.autoNext && (nextIdx(true) >= 0 || S.set.infinite) && S.repeat !== 'one' && S.sleep !== 'end of track') next(true, true); });
eng.addEventListener('error', e => onPlayError(e.detail));
eng.addEventListener('devicechange', () => { if (!eng.deck.paused) toast('Audio output changed'); });
eng.addEventListener('pitch-unsupported', () => { toast('Pitch shifting is not supported in this browser'); S.set.pitch = 0; saveAll(); if (S.page === 'studio') render(); });
eng.addEventListener('state', () => { if (!eng.deck.paused) consecutiveErrors = 0; syncMini(); const b = $('#pp'); if (b) { b.innerHTML = ppIcon(); b.setAttribute('aria-label', eng.deck.paused ? t('play') : tt('Pause')); } $('#player .cover-wrap')?.classList.toggle('spin', !eng.deck.paused); const qs = $('#qlist .qnow .state'); if (qs) qs.innerHTML = `${ic(eng.deck.paused ? 'pause' : 'play')} ${eng.deck.paused ? tt('Paused') : tt('Playing')}`; if (S.aod) drawAod(); mediaState(); if (!eng.deck.paused) mediaPosition(); saveSession(); });
eng.addEventListener('time', () => { const d = eng.deck; const pct = d.duration ? d.currentTime / d.duration : 0; $('#mini-bar').style.width = pct * 100 + '%'; $('#mini-ring').style.strokeDashoffset = (RING * (1 - pct)).toFixed(2); trackListen();
  if (S.set.gapless && !eng.crossfade && S.set.autoNext && d.duration && eng.effEnd - d.currentTime < 6 && !eng.preloaded && !eng.fading) { const n = nextIdx(true); const nx = S.queue[n]; if (n >= 0 && n !== S.qi && nx && !nx.broken) eng.preload(src(nx), nx.id); }
  if ($('#player').hidden) return; const sk = $('#seek'); if (sk && !sk.dragging) { sk.max = d.duration || 0; sk.value = d.currentTime; sk.style.setProperty('--p', pct * 100 + '%'); sk.setAttribute('aria-valuetext', `${fmt(d.currentTime)} / ${fmt(d.duration)}`); $('#tcur').textContent = fmt(d.currentTime); $('#tdur').textContent = S.ptab === 'lyrics' ? '-' + fmt(Math.max(0, d.duration - d.currentTime)) : fmt(d.duration); } syncLyrics(); });
setInterval(mediaPosition, 5000);
function sleepPause() { clearInterval(S.fadeT); S.fadeT = null; eng.pause(); S.sleep = null; eng.setVolume(S.set.muted ? 0 : S.set.vol); toast(tt('Sleep timer: paused')); }
function sleepFade() { if (S.set.sleepFinish || S.set.sleepFade === false || eng.deck.paused) return; const v0 = S.set.muted ? 0 : S.set.vol; let k = 0; clearInterval(S.fadeT); S.fadeT = setInterval(() => { k++; eng.setVolume(v0 * Math.max(0, 1 - k / 20)); if (k >= 20) { clearInterval(S.fadeT); S.fadeT = null; } }, 500); }
function setSleep(min) { clearTimeout(S.sleepT); clearTimeout(S.sleepFT); if (S.fadeT) { clearInterval(S.fadeT); S.fadeT = null; eng.setVolume(S.set.muted ? 0 : S.set.vol); } S.sleep = null; if (!min) { toast(tt('Sleep timer off')); return; }
  if (min === 'end') { S.sleep = 'end of track'; toast(tt('Pausing after this song')); return; } S.sleep = Date.now() + min * 60000;
  if (min * 60 > 15) S.sleepFT = setTimeout(sleepFade, min * 60000 - 10000);
  S.sleepT = setTimeout(() => { if (S.set.sleepFinish && !eng.deck.paused) { S.sleep = 'end of track'; toast(tt('Sleep timer: pausing after this song')); return; } sleepPause(); }, min * 60000); toast(tt('Sleep timer: {n} min', { n: min })); }

/* ---------- session restore (reload keeps queue + position) ---------- */
const sessData = () => { const q = S.queue.filter(x => S.tracks.includes(x)); const c = cur(); return { q: q.map(x => x.id), qi: Math.max(0, q.indexOf(c)), cid: c?.id || null, at: Date.now(), playing: !!c && !eng.deck.paused, t: eng.deck.currentTime || 0, shuffle: S.shuffle, repeat: S.repeat, src: S.srcName, lock: S.qlock }; };
let sessT; function saveSession() { clearTimeout(sessT); sessT = setTimeout(() => store.kvSet('session', sessData()).catch(() => { }), 400); }
setInterval(() => { if (!eng.deck.paused) saveSession(); }, 5000);
// v4.3: reopening LUMA TUNE continues where you left off — same queue, same song, same second — and keeps playing
// (Settings > Player > "Resume last song on open"). If the WebView blocks autoplay, the song waits at that position and starts on the first tap.
async function restoreSession() {
  if (!S.set.resume) return; const s = await store.kvGet('session', null).catch(() => null); if (!s?.q?.length) return; const q = s.q.map(id => S.tracks.find(x => x.id === id)).filter(Boolean); if (!q.length) return;
  const ci = s.cid ? q.findIndex(x => x.id === s.cid) : -1;
  S.queue = q; S.orig = [...q]; S.qi = ci >= 0 ? ci : clamp(s.qi, 0, q.length - 1); S.shuffle = !!s.shuffle; S.repeat = s.repeat || 'off'; S.srcName = s.src || ''; S.qlock = !!s.lock;
  const tr = cur(); if (isRetired(tr)) return; const at = Math.max(0, s.t || 0); const play = S.set.resumePlay !== false && (!isOnline(tr) || isDl(tr) || netOk());
  try { await eng.load(src(tr), false); const seekWhenReady = () => eng.seek(at); if (eng.deck.readyState >= 1) seekWhenReady(); else eng.deck.addEventListener('loadedmetadata', seekWhenReady, { once: true }); } catch { }
  media(); syncMini(); applyTrackAnalysis(); updateDynColor();
  if (!play) return;
  const armTap = () => { if (armTap.on) return; armTap.on = true; toast(tt('Tap anywhere to continue {t}', { t: tr.title })); const go1 = e => { document.removeEventListener('pointerdown', go1, true); if (eng.deck.paused && cur()?.id === tr.id && !e.target.closest?.('#m-play,#pp,[data-a=toggle]')) eng.play(); }; document.addEventListener('pointerdown', go1, true); };
  setTimeout(async () => { if (cur()?.id !== tr.id) return; try { if (eng.deck.readyState >= 1 && Math.abs((eng.deck.currentTime || 0) - at) > 2) eng.seek(at); await eng.play(); } catch { } setTimeout(() => { if (cur()?.id === tr.id && eng.deck.paused) armTap(); }, 1800); }, 300);
}
window.addEventListener('pagehide', () => { closeHistory(); store.kvSet('session', sessData()).catch(() => { }); });
document.addEventListener('visibilitychange', () => { if (document.hidden && cur()) store.kvSet('session', sessData()).catch(() => { }); });
setInterval(() => { if (cur() && !eng.deck.paused) store.kvSet('session', sessData()).catch(() => { }); }, 5000);

/* ---------- UI helpers ---------- */
let lastFocus = null;
const openModal = (h, opts = {}) => { const m = $('#modal'); if (m.hidden) lastFocus = document.activeElement; m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${esc(opts.label || 'Dialog')}">${h}</div>`; m.hidden = false; if (!opts.noHistory) pushLayer('modal'); m.querySelector('input:not([type=hidden]),textarea,select,button')?.focus(); };
const closeModal = () => { const m = $('#modal'); if (m.hidden) return; m.hidden = true; m.innerHTML = ''; if (S.askCb) { const cb = S.askCb; S.askCb = null; cb(null); } lastFocus?.focus?.(); };
const ask = (q, def = '') => new Promise(res => { openModal(`<label class="fld"><span>${esc(q)}</span><input type="text" id="ask-in" value="${esc(def)}" maxlength="300"></label><div class="row"><button class="btn pri" data-a="ask-ok">OK</button><button class="btn sm" data-a="closemodal">Cancel</button></div>`, { label: q }); S.askCb = res; });
const findAny = id => byId(id) || Object.values(S.lists).flat().flatMap(x => x?.alts?.length ? [x, ...x.alts] : [x]).find(x => x?.id === id);
const empty = (msg, btn) => `<div class="empty glass"><div class="eicon" aria-hidden="true">${ic('note')}</div><p>${msg}</p>${btn || ''}</div>`;
const importBtn = () => ''; // v4.1.1: online-first. Importing local files lives in Settings > Storage only.
const cards = (items, act) => `<div class="grid">${items.map(x => `<button class="card press" data-a="${act}" data-v="${esc(x.v)}">${x.art}<b>${esc(x.v)}</b><small>${esc(x.sub)}</small></button>`).join('')}</div>`;
const uniqRecent = n => { const seen = new Set(), o = []; for (let i = S.history.length - 1; i >= 0 && o.length < n; i--) { const x = byId(S.history[i].id) || S.tracks.find(y => y.key === S.history[i].key); if (x && !seen.has(x.id)) { seen.add(x.id); o.push(x); } } return o; };
const plTracks = p => p.keys.map(k => S.tracks.find(x => x.key === k)).filter(Boolean);
const touchPl = p => { p.updated = Date.now(); };
const role = () => S.profile?.role || null; const isOwner = () => role() === 'owner'; const isAdmin = () => !!role() && role() !== 'user';
const tabsHtml = (items, cur, act, label) => `<div class="tabs" role="tablist" aria-label="${esc(label || '')}">${items.map(([v, n]) => `<button role="tab" aria-selected="${cur === v}" class="${cur === v ? 'on' : ''}" data-a="${act}" data-v="${v}">${esc(n)}</button>`).join('')}</div>`;

/* ---------- pages (v4.1 layout: Home / Search / Library + Settings via the ⋯ menu) ---------- */
const P = {};
const chip = (v, label, on, act, extra = '') => `<button class="chip press ${on ? 'on' : ''}" data-a="${act}" data-v="${esc(v)}" aria-pressed="${!!on}" ${extra}>${label}</button>`;
const tile = (x, ctx, i, sub) => `<button class="tile press" data-a="play" data-c="${ctx}" data-i="${i}" aria-label="${esc(x.title)} — ${esc(x.artist)}">${art(x, 'sq')}<b>${esc(x.title)}</b><small>${srcTag(x)}${esc(sub ?? x.artist)}${isDl(canon(x)) ? ' · ⤓' : ''}</small></button>`;
const shelf = (list, ctx) => { S.lists[ctx] = list; return `<div class="shelf">${list.map((x, i) => tile(x, ctx, i)).join('')}</div>`; };
const sec = (title, body, more = '') => `<section class="sec"><h2>${title}${more}</h2>${body}</section>`;
const userMoods = () => S.set.moods || {};
const counts = () => playCounts(S.history);
const greeting = () => { const h = new Date().getHours(); return h < 12 ? t('morning') : h < 18 ? t('afternoon') : t('evening'); };
/* v4.6 Home: Luma Music Hub — Audius full songs, Internet Archive Creative Commons music, genre + mood chips, Christmas shelf. */
const auOn = () => S.set.net.audius !== false && flag('discover'); const iaOn = () => S.set.net.archive !== false && flag('discover'); const mbOn = () => S.set.net.musicbrainz !== false && flag('discover');
const hubEnabled = () => ({ audius: auOn(), archive: iaOn(), musicbrainz: mbOn() });
const netOk = () => S.online && !S.set.net.offlineOnly;
async function cached(key, ttlMin, fn) { const fresh = e => e && Date.now() - e.t < ttlMin * 60000; let e = S.oc[key];
  if (!fresh(e)) { try { const kv = await store.kvGet('oc:' + key, null); if (kv) e = S.oc[key] = kv; } catch { } }
  if (fresh(e)) return e.v; try { const v = await fn(); S.oc[key] = { t: Date.now(), v }; store.kvSet('oc:' + key, S.oc[key]).catch(() => { }); return v; } catch (err) { if (e) return e.v; throw err; } }
const mixLists = (...ls) => { const out = [], seen = new Set(); for (let i = 0; i < Math.max(0, ...ls.map(l => l.length)); i++) for (const l of ls) { const x = l[i]; if (x && !seen.has(x.key)) { seen.add(x.key); out.push(x); } } return out; };
const srcTag = x => x.source === 'musicbrainz' ? '<i class="srct mb" title="MusicBrainz (album info)">MB</i>' : x.source === 'audius' ? '<i class="srct au" title="Audius">A</i>' : x.source === 'archive' ? '<i class="srct ia" title="Internet Archive (Creative Commons)">IA</i>' : '';
const skel = n => `<div class="shelf skel" aria-busy="true" aria-label="${tt('Loading…')}">${'<div class="tile"><div class="art sq"></div><b></b><small></small></div>'.repeat(n)}</div>`;
const slot = (id, title, more = '') => `<section class="sec" id="${id}"><h2>${title}${more}</h2>${skel(6)}</section>`;
const plCards = (pls, ctx) => { S.lists[ctx + ':pl'] = pls; return `<div class="shelf">${pls.map((p, i) => `<button class="tile press" data-a="openopl" data-c="${ctx}" data-i="${i}" aria-label="${esc(p.name)}">${p.art ? `<div class="art sq" style="background-image:url('${esc(p.art)}')"></div>` : '<div class="art sq">♫</div>'}<b>${esc(p.name)}</b><small>${srcTag(p)}${esc(p.by)}${p.count ? ' · ' + tt('{n} songs', { n: p.count }) : p.year ? ' · ' + esc(p.year) : ''}</small></button>`).join('')}</div>`; };
/* Genre + mood chips open a page of shelves from every connected provider. */
const GCOL = { pop: '#ec4899', rnb: '#a855f7', rock: '#ef4444', hiphop: '#f59e0b', electronic: '#06b6d4', lofi: '#8b5cf6', acoustic: '#84cc16', opm: '#3b82f6', christmas: '#22c55e', chill: '#14b8a6', workout: '#f97316', party: '#e11d48', sad: '#6366f1', focus: '#0ea5e9' };
const GICON = { pop: 'spark', rnb: 'mood', rock: 'artist', hiphop: 'radio', electronic: 'perf', lofi: 'moon', acoustic: 'note', opm: 'globe', christmas: 'spark', chill: 'moon', workout: 'perf', party: 'radio', sad: 'heart', focus: 'lyrics' };
const seasonal = () => { const m = new Date().getMonth(); return m >= 9 || m === 0; }; // Oct–Jan: Christmas shelf on Home (the Philippines starts early)
const gchipsHtml = (cur = '') => `<div class="chips gchips" role="group" aria-label="${tt('Genres and moods')}">${OL.GENRES.map(g => `<button class="chip gchip press ${cur === g.id ? 'on' : ''}" style="--gc:${GCOL[g.id]}" data-a="genre" data-v="${g.id}" aria-pressed="${cur === g.id}">${esc(tt(g.label))}</button>`).join('')}</div>`;
const playAllBtn = ctx => `<button class="btn xs pri press" data-a="playctx" data-c="${ctx}">${ic('play')} ${t('playAll')}</button>`;
P.home = () => {
  const cur8 = S.curated?.length && flag('discover') ? sec(tt('Featured by LUMA TUNE'), `<div class="list">${S.curated.slice(0, 6).map(c => `<a class="t" href="${esc(c.link_url || '#')}" target="_blank" rel="noopener">${c.artwork_url ? `<div class="art" style="background-image:url('${esc(c.artwork_url)}')"></div>` : '<div class="art">♫</div>'}<div><b>${esc(c.title)}</b><small>${esc(c.artist || '')}${c.note ? ' · ' + esc(c.note) : ''}</small></div><span class="tag">↗</span></a>`).join('')}</div>`) : '';
  const anns = S.anns.slice(0, 3).map(a => `<div class="ann glass ${a.kind === 'maintenance' ? 'warn' : ''}" role="note"><b>${esc(a.title)}</b>${a.body ? `<p>${esc(a.body)}</p>` : ''}</div>`).join('');
  const hero = `<div class="hello"><h2>${greeting()}${S.profile?.display_name ? ', ' + esc(S.profile.display_name) : ''}</h2><p class="mut">${S.app.welcome_text && cloudEnabled ? esc(S.app.welcome_text) : tt('Full songs, free. Pick a genre or search for any song, album or artist.')}</p></div>`;
  const rec = uniqRecent(12), pins = (S.set.pins || []).map(k => S.tracks.find(x => x.key === k)).filter(Boolean); S.lists.pins = pins; const dls = S.tracks.filter(isDl);
  const mine = `${pins.length ? sec(tt('Speed dial'), `<div class="dial">${pins.map((x, i) => `<button class="dtile press" data-a="play" data-c="pins" data-i="${i}" aria-label="${esc(x.title)}">${art(x, 'sq')}<b>${esc(x.title)}</b></button>`).join('')}</div>`) : ''}${rec.length ? sec(t('recentlyPlayed'), shelf(rec, 'recent'), `<a data-a="lview" data-v="history" href="#library">${t('seeAll')}</a>`) : ''}`;
  if (!netOk()) return `${anns}${hero}<div class="empty glass">${ic('offline')}<p>${S.set.net.offlineOnly ? tt('Offline-only mode is on.') : tt('You are offline.')} ${tt('Downloaded songs still play.')}</p></div>${dls.length ? sec(tt('Downloads'), shelf(dls, 'dlh')) : ''}${mine}`;
  const see = id => `<button class="link" data-a="genre" data-v="${id}">${t('seeAll')}</button>`;
  const body = slot('h-picks', tt('Picks for you')) + homeSlots47() + (seasonal() ? slot('h-xmas', '🎄 ' + tt('Christmas songs'), see('christmas')) : '') + mine + (iaOn() ? slot('h-ia', `${ic('download')} ${tt('Free to download')}`, '<small class="tag">Internet Archive · CC</small>') : '') + OL.GENRES.map(g => slot('h-g-' + g.id, esc(tt(g.label)), see(g.id))).join('');
  setTimeout(loadHome, 0);
  return `${anns}${hero}${gchipsHtml()}${body}${cur8}`;
};
let homeTok = 0;
async function picksList() { // Audius trending, mixed with the genre you play most
  const played = S.history.slice(-300).map(h => byId(h.id)).filter(isOnline); const cnt = (k, l) => { const m = new Map(); l.forEach(x => x[k] && m.set(x[k], (m.get(x[k]) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };
  const topGenre = cnt('genre', played.filter(x => x.source === 'audius'));
  const r = await Promise.allSettled([auOn() ? cached('au:trend', 30, () => OL.auTrending('', { limit: 30 })) : [], auOn() && topGenre ? cached('au:g:' + topGenre, 30, () => OL.auTrending(topGenre)) : []]);
  const [tr, g] = r.map(x => x.status === 'fulfilled' ? x.value : []); if (r.every(x => x.status === 'rejected')) throw r[0].reason;
  const heard = new Set(played.map(x => x.key)); return mixLists(g.filter(x => !heard.has(x.key)), tr).slice(0, 24);
}
const genreAu = g => g.au ? cached('au:g:' + g.au, 30, () => OL.auTrending(g.au)) : cached('au:q:' + g.auQuery, 60, () => OL.auSearch(g.auQuery));
async function loadHome() {
  const tok = ++homeTok; if (S.page !== 'home' || !netOk()) return;
  const fill = async (id, fn) => { if (!$('#' + id)) return; let html = ''; try { html = await fn(); } catch (e) { log('home ' + id, e.message); html = `<p class="mut sm">${tt('Could not load this right now.')} <button class="link" data-a="homeretry">${tt('Retry')}</button></p>`; }
    if (tok !== homeTok) return; const box = $('#' + id); if (!box) return; if (html === null) { box.remove(); return; } const sk = box.querySelector('.skel'); if (sk) sk.outerHTML = html; fillVirtual(); };
  fill('h-picks', async () => { const l = await picksList(); return l.length ? shelf(l, 'hpicks') : null; });
  homeFill47(fill);
  if (seasonal()) fill('h-xmas', async () => { const r = await Promise.allSettled([auOn() ? cached('au:pl:christmas', 120, () => OL.auPlaylists('christmas')) : [], auOn() ? cached('au:q:christmas', 120, () => OL.auSearch('christmas')) : []]);
    const [pl, at] = r.map(x => x.status === 'fulfilled' ? x.value : []); if (!pl.length && !at.length) return null; return `${pl.length ? plCards(pl.slice(0, 10), 'hxmaspl') : ''}${at.length ? shelf(at, 'hxmas') : ''}`; });
  if (iaOn()) fill('h-ia', async () => { const l = await cached('ia:home', 720, () => OL.iaSearch('netlabel', fetch, { items: 8, perItem: 3, limit: 24 })); return l.length ? shelf(l, 'hia') : null; });
  for (const g of OL.GENRES) await fill('h-g-' + g.id, async () => { if (!auOn()) return null; const l = await genreAu(g); return l.length ? shelf(l.slice(0, 15), 'hg' + g.id) : null; });
}
/* genre / mood page: Audius full songs, then Internet Archive Creative Commons recordings (downloadable) */
P.genre = () => { const g = OL.genreById(S.gid); if (!g) return P.home();
  setTimeout(loadGenre, 0);
  return `<div class="ghero glass" style="--gc:${GCOL[g.id]}"><button class="ib glass press gback" data-a="nav" data-v="home" aria-label="${t('back')}">${ic('back')}</button><span class="gic">${ic(GICON[g.id] || 'note')}</span><small class="kicker">${g.kind === 'mood' ? tt('Mood') : tt('Genre')}</small><h1 class="ttl">${esc(tt(g.label))}</h1><p class="mut sm">${[auOn() ? 'Audius' : '', iaOn() ? 'Internet Archive' : ''].filter(Boolean).join(' · ') || tt('Sources are off')}</p>
<div class="row"><button class="btn pri press" data-a="playctx" data-c="gall">${ic('play')} ${t('playAll')}</button><button class="btn press" data-a="shufflectx" data-c="gall">${ic('shuffle')} ${t('shuffle')}</button></div></div>
${gchipsHtml(g.id)}${!netOk() ? `<div class="empty glass">${ic('offline')}<p>${tt('You are offline.')} ${tt('Downloaded songs still play.')}</p></div>` : `${auOn() ? slot('g-au', `${ic('note')} ${tt('Full songs')}`, '<small class="tag">Audius</small>') : ''}${iaOn() ? slot('g-ia', `${ic('download')} ${tt('Free to download')}`, '<small class="tag">Internet Archive · CC</small>') : ''}`}`; };
let genreTok = 0;
async function loadGenre() { const g = OL.genreById(S.gid); if (!g || S.page !== 'genre' || !netOk()) return; const tok = ++genreTok; S.lists.gall = [];
  const addAll = l => { S.lists.gall = mixLists(S.lists.gall, l); };
  const au = auOn() ? genreAu(g).catch(e => { log('genre au', e.message); return { err: e }; }) : Promise.resolve([]);
  const ia = iaOn() ? cached('ia:g:' + g.id, 720, () => OL.iaSearch(g.ia || g.label)).catch(e => { log('genre ia', e.message); return { err: e }; }) : Promise.resolve([]);
  const l = await au; if (tok !== genreTok) return; const ab = $('#g-au');
  if (ab) { const sk = ab.querySelector('.skel'); const html = l.err ? `<p class="mut sm">${tt('Audius is unavailable right now.')}</p>` : l.length ? `<div class="row"><button class="btn xs press" data-a="playctx" data-c="gau">${ic('play')} ${t('playAll')}</button>${l.some(canDl) ? `<button class="btn xs press" data-a="dlall" data-c="gau">${ic('download')} ${tt('Download all')}</button>` : ''}</div>${rows(l.slice(0, 25), 'gau')}` : `<p class="mut sm">${tt('Nothing here yet.')}</p>`; if (sk) sk.outerHTML = html; else ab.innerHTML = html; if (!l.err) addAll(l); }
  const li = await ia; if (tok !== genreTok) return; const ib = $('#g-ia');
  if (ib) { const sk = ib.querySelector('.skel'); const html = li.err ? `<p class="mut sm">${tt('Internet Archive search is unavailable right now.')}</p>` : li.length ? `<div class="row"><button class="btn xs press" data-a="playctx" data-c="gia">${ic('play')} ${t('playAll')}</button><button class="btn xs press" data-a="dlall" data-c="gia">${ic('download')} ${tt('Download all')}</button></div>${rows(li.slice(0, 25), 'gia')}` : `<p class="mut sm">${tt('Nothing here yet.')}</p>`; if (sk) sk.outerHTML = html; else ib.innerHTML = html; if (!li.err) addAll(li); }
  fillVirtual();
}
async function openOnline(v) { S.ov = v; S.ovList = null; S.ovBack = S.page; go('online'); try { const l = v.kind === 'pl' ? await OL.auPlaylistTracks(v.id) : v.kind === 'artist' ? await OL.auUserTracks(v.id) : v.kind === 'ia' ? await cached('ia:item:' + v.id, 1440, () => OL.iaItemTracks(v.id, fetch, 200)) : []; if (S.ov !== v) return; S.ovList = l; } catch (e) { if (S.ov !== v) return; S.ovList = []; S.ovErr = e.message; } if (S.page === 'online') render(); }
P.online = () => { const v = S.ov; if (!v) return P.home(); const l = S.ovList;
  return `<div class="lhead2"><button class="ib press" data-a="ovback" aria-label="${t('back')}">${ic('back')}</button><h2 class="ttl">${esc(v.name)}</h2><span class="tag">${v.kind === 'pl' ? (v.album ? tt('Audius album') : tt('Audius playlist')) : v.kind === 'ia' ? tt('Internet Archive album') : tt('Artist')}</span></div>${v.by ? `<p class="mut">${esc(v.by)}</p>` : ''}
${l ? (l.length ? `<div class="row"><button class="btn pri press" data-a="playctx" data-c="ov">${ic('play')} ${t('playAll')}</button><button class="btn press" data-a="shufflectx" data-c="ov">${ic('shuffle')} ${t('shuffle')}</button>${l.some(canDl) ? `<button class="btn press" data-a="dlall" data-c="ov">${ic('download')} ${tt('Download all')}</button>` : ''}</div>${rows(l, 'ov')}` : `<p class="empty">${S.ovErr ? tt('Could not load this right now.') : tt('No playable songs here.')}</p>`) : skel(4)}`; };
/* ---------- Artist page (Audius profile + MusicBrainz discography; library songs as fallback) ---------- */
const artistCtx = 'art';
P.artist = () => { const A0 = S.art; if (!A0) return P.home(); const d = A0.data; const lib = S.tracks.filter(x => (x.artist || '').toLowerCase() === A0.name.toLowerCase());
  const top = d?.top?.length ? d.top : lib; S.lists[artistCtx] = top; S.lists.artlib = lib;
  const stats = d ? [d.followers ? tt('{n} followers', { n: OL.fmtCount(d.followers) }) : ''].filter(Boolean).join(' • ') : '';
  const counts = d ? [d.songs ? tt('{n} songs', { n: d.songs > 50 ? '50+' : d.songs }) : top.length ? tt('{n} songs', { n: top.length >= 20 ? top.length + '+' : top.length }) : '', d.albumCount ? tt('{n} albums', { n: d.albumCount }) : d.albums?.length ? tt('{n} albums', { n: d.albums.length }) : ''].filter(Boolean).join(' • ') : lib.length ? tt('{n} songs in your library', { n: lib.length }) : '';
  const photo = d?.photo || (top[0] && coverUrl(top[0], true)) || ''; const followed = (S.set.follows || []).includes(A0.name);
  const latest = d?.latest; S.lists.artlatest = latest ? [latest] : [];
  return `<div class="arthero">${photo ? `<div class="artimg" style="background-image:url('${esc(photo)}')"></div>` : '<div class="artimg none"></div>'}<div class="artfade"></div>
<div class="artbar"><button class="ib glass press" data-a="artback" aria-label="${t('back')}">${ic('back')}</button><button class="ib glass press" data-a="artmenu" aria-label="${t('more')}">${ic('more')}</button></div>
<div class="artmeta"><h2 class="artname">${esc(d?.name || A0.name)}</h2>${stats ? `<p>${stats}</p>` : ''}${counts ? `<p>${counts}</p>` : ''}${A0.loading ? `<p class="mut">${tt('Loading…')}</p>` : ''}</div></div>
<div class="artacts"><button class="btn pri press artplay" data-a="playctx" data-c="${artistCtx}" ${top.length ? '' : 'disabled'}>${ic('play')} ${t('play')}</button><button class="ib glass press" data-a="shufflectx" data-c="${artistCtx}" aria-label="${t('shuffle')}" ${top.length ? '' : 'disabled'}>${ic('shuffle')}</button><button class="ib glass press" data-a="artradio" aria-label="${tt('Start radio')}" ${top.length ? '' : 'disabled'}>${ic('radio')}</button><button class="ib glass press ${followed ? 'on' : ''}" data-a="artfollow" aria-pressed="${followed}" aria-label="${followed ? tt('Following') : tt('Follow')}">${ic(followed ? 'check' : 'plus')}</button></div>
${d?.bio ? `<div class="artbio ${S.artMore ? 'open' : ''}"><p>${esc(d.bio).replace(/\n+/g, '<br>')}</p>${d.bio.length > 160 ? `<button class="link" data-a="artmore">${S.artMore ? tt('LESS') : tt('MORE')}</button>` : ''}</div>` : ''}
${latest ? `<button class="latest glass press" data-a="play" data-c="artlatest" data-i="0">${art(latest, 'sq', true)}<span><small>${tt('LATEST RELEASE')}</small><b>${esc(latest.title)}</b><i>${esc(tt('Track'))}${latest.duration ? ' • ' + fmt(latest.duration) : ''}</i></span></button>` : ''}
${top.length ? sec(tt('Top songs'), rows(top.slice(0, 10), artistCtx) + (top.length > 10 ? `<button class="btn sm press" data-a="artall">${tt('Show all')} (${top.length})</button>` : '')) : A0.loading ? skel(4) : `<div class="empty glass"><p>${A0.err ? esc(A0.err) : tt('No songs found for this artist.')}</p></div>`}
${d?.albums?.length ? sec(tt('Albums'), plCards(d.albums, 'artal')) : ''}
${A0.mb?.length ? sec(tt('Discography'), plCards(A0.mb, 'artmb'), '<small class="tag">MusicBrainz</small>') : ''}
${lib.length && d?.top?.length ? sec(tt('In your library'), shelf(lib.slice(0, 20), 'artlib')) : ''}
${d?.related?.length ? sec(tt('Fans also like'), `<div class="shelf">${d.related.map((r, i) => `<button class="tile artist press" data-a="artrel" data-i="${i}">${r.art ? `<div class="art sq round" style="background-image:url('${esc(r.art)}')"></div>` : '<div class="art sq round">♫</div>'}<b>${esc(r.name)}</b><small>${r.followers ? tt('{n} followers', { n: OL.fmtCount(r.followers) }) : ''}</small></button>`).join('')}</div>`) : ''}
${d?.link ? `<p class="mut sm artsrc">${tt('From Audius')}</p>` : ''}`; };
async function openArtist(name, from) {
  name = String(name || '').trim(); if (!name || /^(Unknown artist|Audius artist|Internet Archive)$/.test(name)) return toast(tt('Artist info is not available for this song'));
  closeSheet(); if (!$('#player').hidden) closePlayer(); S.artBack = S.page === 'artist' ? S.artBack : S.page; S.artMore = false; S.art = { name, loading: netOk(), data: null }; go('artist'); $('#main').scrollTop = 0;
  if (!netOk()) return; const me = S.art;
  if (mbOn()) cached('artist:mb:' + name.toLowerCase(), 7 * 24 * 60, () => HUB.mbAlbums(`artist:"${name.replace(/"/g, '')}" AND (primarytype:album OR primarytype:ep)`, fetch, 25)).then(l => { if (S.art !== me) return; me.mb = l; if (S.page === 'artist') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; } }).catch(e => log('artist mb', e.message));
  try { let d = null;
    if (!d && auOn()) d = await cached('artist:au:' + (from?.auUser || name.toLowerCase()), 24 * 60, () => OL.auArtist(from?.auUser || name, !!from?.auUser)).catch(e => { log('artist au', e.message); return null; });
    if (S.art !== me) return; me.data = d; me.loading = false; if (!d) me.err = '';
  } catch (e) { if (S.art !== me) return; me.loading = false; me.err = tt('Could not load this right now.'); }
  if (S.page === 'artist' && S.art === me) { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; } }
/* ---------- Album page (MusicBrainz metadata + Cover Art Archive; each track matched on Audius / Internet Archive) ---------- */
function openCollection(p) { if (!p) return; if (p.source === 'musicbrainz' || p.source === 'archive' || p.album || p.kind === 'album') return openAlbum(p); openOnline({ kind: 'pl', id: p.id, name: p.name, by: p.by }); }
async function openAlbum(a) {
  if (!a) return; closeSheet(); if (!$('#player').hidden) closePlayer();
  if (a.source === 'audius') return openOnline({ kind: 'pl', id: a.id, name: a.name, by: a.by, album: true });
  if (a.source === 'archive') return openOnline({ kind: 'ia', id: a.id, name: a.name, by: a.by });
  S.albBack = S.page === 'album' ? S.albBack : S.page; const me = S.alb = { a, d: null, tracks: null, loading: netOk(), err: '' }; go('album'); $('#main').scrollTop = 0;
  if (!netOk()) { me.err = tt('You are offline.'); return render(); }
  try { me.d = await cached('mb:alb:' + a.id, 7 * 1440, () => HUB.mbAlbum(a.id)); me.tracks = me.d.tracks.map(t => ({ ...t, state: 'wait' })); } catch (e) { me.err = tt('Could not load this right now.'); log('album', e.message); }
  me.loading = false; if (S.alb !== me) return; albRefresh(); if (!me.tracks?.length) return;
  const res = await cached('mb:res:' + a.id + ':' + Object.values(hubEnabled()).join(''), 720, () => HUB.resolveAlbum(me.d, { enabled: hubEnabled(), onTrack: (k, t) => { if (S.alb !== me) return; me.tracks[k] = { ...t, state: t.match ? 'ok' : 'none' }; albRow(k); } })).catch(e => { log('album resolve', e.message); return null; });
  if (S.alb !== me) return; if (res) me.tracks = res.map(t => ({ ...t, state: t.match ? 'ok' : 'none' })); else me.tracks = me.tracks.map(t => ({ ...t, state: t.state === 'wait' ? 'none' : t.state })); me.done = true; albRefresh(); }
const albMatch = (t, d) => t.match ? { ...t.match, album: !t.match.album || /^(Audius)$/.test(t.match.album) ? d.name : t.match.album } : null;
function albLists() { const me = S.alb; if (!me?.tracks) return []; const l = me.tracks.map(t => albMatch(t, me.d)).filter(Boolean); S.lists.album = l; return l; }
function albRowHtml(tk, k) { const me = S.alb; const m = albMatch(tk, me.d); const idx = m ? S.lists.album?.findIndex(x => x.id === m.id) ?? -1 : -1;
  const status = tk.state === 'wait' ? tt('Finding a source…') : m ? `${srcTag(m)}${canDl(m) ? tt('Downloadable') : tt('Stream only')}` : tt('Not available on the connected providers');
  return `<div class="t albt ${m ? 'press' : 'na'} ${m && cur()?.id === m.id ? 'now' : ''}" data-albrow="${k}" ${m && idx >= 0 ? `role="button" tabindex="0" data-a="play" data-c="album" data-i="${idx}"` : ''}><b class="rk">${esc(tk.pos || tk.n)}</b><div><b>${esc(tk.title)}</b><small>${tk.artist && tk.artist !== me.d.by ? esc(tk.artist) + ' · ' : ''}${fmt(tk.duration)} · ${status}</small></div><div class="acts">${m ? `${dlBtn(m)}<button class="ib flat" data-a="menu" data-id="${esc(m.id)}" aria-label="${t('more')}">${ic('vmore')}</button>` : tk.state === 'wait' ? '' : `<button class="btn xs press" data-a="albalts" data-i="${k}">${tt('Find')}</button>`}</div></div>`; }
function albRow(k) { const me = S.alb; if (S.page !== 'album' || !me?.tracks) return; albLists(); const el = $(`[data-albrow="${k}"]`); if (el) el.outerHTML = albRowHtml(me.tracks[k], k); const h = $('#albsum'); if (h) h.innerHTML = albSum(); }
function albSum() { const me = S.alb; const l = albLists(); const n = me.tracks?.length || 0; const dl = l.filter(canDl).length; return me.tracks ? `${tt('{a} of {b} tracks playable', { a: l.length, b: n })} · ${tt('{n} downloadable', { n: dl })}${me.done ? '' : ' · ' + tt('Finding sources…')}` : ''; }
function albRefresh() { if (S.page === 'album') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; } }
P.album = () => { const me = S.alb; if (!me) return P.home(); const a = me.a, d = me.d || {}; const l = albLists(); const dl = l.filter(x => canDl(x) && !isDl(canon(x))).length; const saved = S.playlists.some(p => p.mbid === a.id);
  return `<div class="albhero"><div class="art sq albart" style="background-image:url('${esc(d.art || a.art || '')}')" aria-hidden="true"></div><div class="albmeta"><small class="kicker">${esc(d.type || a.type || tt('Album'))}</small><h1 class="ttl">${esc(d.name || a.name)}</h1><p><button class="alink" data-a="artist" data-v="${esc(d.by || a.by)}">${esc(d.by || a.by)}</button></p><p class="mut sm">${[d.year || a.year, d.tracks ? tt('{n} songs', { n: d.tracks.length }) : '', d.tracks ? fmtLong(d.tracks.reduce((s, x) => s + (x.duration || 0), 0)) : ''].filter(Boolean).map(esc).join(' · ')}</p><p class="mut sm" id="albsum">${albSum()}</p></div></div>
<div class="row albacts"><button class="btn pri press" data-a="playctx" data-c="album" ${l.length ? '' : 'disabled'}>${ic('play')} ${t('play')}</button><button class="btn press" data-a="shufflectx" data-c="album" ${l.length ? '' : 'disabled'}>${ic('shuffle')} ${t('shuffle')}</button><button class="btn press" data-a="dlall" data-c="album" ${dl ? '' : 'disabled'}>${ic('download')} ${dl ? tt('Download {n}', { n: dl }) : tt('Nothing to download')}</button><button class="btn press ${saved ? 'on' : ''}" data-a="albsave" ${l.length ? '' : 'disabled'}>${ic(saved ? 'check' : 'plus')} ${saved ? tt('In your library') : tt('Add to library')}</button></div>
${me.loading ? skel(4) : me.err ? `<div class="empty glass"><p>${esc(me.err)}</p><button class="btn sm press" data-a="albretry">${tt('Retry')}</button></div>` : `<div class="list albl" role="list">${(me.tracks || []).map((t2, k) => albRowHtml(t2, k)).join('') || `<p class="mut">${tt('No track list for this album.')}</p>`}</div>`}
<p class="mut sm artsrc">${tt('Album info: MusicBrainz · Cover: Cover Art Archive. Tracks play from Audius or the Internet Archive when the same recording is found there.')}</p>`; };
P.search = () => { const q = S.q || ''; const tab = S.stab || 'explore'; const f = S.sfilt || 'all';
  return `<div class="sfield glass"><span aria-hidden="true">${ic('search')}</span><input type="search" id="q" placeholder="${tt('Songs, artists, albums, playlists')}" value="${esc(q)}" aria-label="${t('search')}" autocomplete="off" enterkeyhint="search">${q ? `<button class="ib flat" data-a="clearq" aria-label="${tt('Clear search')}">${ic('close')}</button>` : ''}</div>
<div id="sres" ${q ? '' : 'hidden'}><div class="chips sfilt" role="group" aria-label="${tt('Filter results')}">${[['all', tt('All')], ['songs', t('songs')], ['dl', tt('Downloadable')], ['albums', t('albums')], ['artists', t('artists')], ['lib', t('library')]].map(([v, n]) => chip(v, n, f === v, 'sfilt')).join('')}</div><div id="on-res" data-f="${f}"></div><div id="lib-res" ${f === 'all' || f === 'lib' || f === 'songs' ? '' : 'hidden'}></div></div>
<div id="sidle" ${q ? 'hidden' : ''}><div class="stabs" role="tablist">${[['explore', 'spark', tt('Explore')], ['suggest', 'history', tt('Suggestions')]].map(([v, i, n]) => `<button role="tab" class="press ${tab === v ? 'on' : ''}" aria-selected="${tab === v}" data-a="stab" data-v="${v}">${ic(i)}<span>${n}</span></button>`).join('')}</div>${tab === 'explore' ? exploreCards() : suggestions()}</div>`; };
P.explore = P.search;
function exploreCards() {
  const card = g => `<button class="mcard press" style="--mc:${GCOL[g.id]}" data-a="genre" data-v="${g.id}"><b>${esc(tt(g.label))}</b><span class="mci">${ic(GICON[g.id] || 'note')}</span></button>`;
  return `<h2>${tt('Genres')}</h2><div class="mgrid">${OL.GENRES.filter(g => g.kind === 'genre').map(card).join('')}</div>
<h2>${tt('Moods & moments')}</h2><div class="mgrid">${OL.GENRES.filter(g => g.kind === 'mood').map(card).join('')}</div>`;
}
function suggestions() { const s = S.searches || [];
  return `<h2>${tt('Recent searches')}${s.length ? `<button class="link" data-a="clearsearches">${tt('Clear')}</button>` : ''}</h2>${s.length ? `<div class="list">${s.map(q => `<button class="t press srow2" data-a="dosearch" data-v="${esc(q)}">${ic('history')}<b>${esc(q)}</b>${ic('chev')}</button>`).join('')}</div>` : `<p class="mut">${S.set.priv.keepSearches ? tt('Your recent searches will appear here.') : tt('Search history is turned off (Settings → Behavior).')}</p>`}
${S.tracks.length ? `<h2>${tt('Try')}</h2><div class="chips wrap">${topArtists(S.tracks, S.history, 6).map(a => chip(a.artist, esc(a.artist), false, 'dosearch')).join('') || [...new Set(S.tracks.map(x => x.artist))].slice(0, 6).map(a => chip(a, esc(a), false, 'dosearch')).join('')}</div>` : ''}`; }
function searchLib() {
  const q = $('#q')?.value || ''; S.q = q; const has = !!q.trim(); const r1 = $('#sres'), r2 = $('#sidle'); if (r1) r1.hidden = !has; if (r2) r2.hidden = has; if (!has || !$('#lib-res')) return;
  const ql = q.toLowerCase(); let r = searchTracks(S.tracks, q); if (S.set.searchLyrics) { const ids = new Set(r.map(x => x.id)); r = r.concat(S.tracks.filter(x => !ids.has(x.id) && x.lyrics && x.lyrics.toLowerCase().includes(ql))); }
  const albums = [...new Set(S.tracks.filter(x => (x.album || '').toLowerCase().includes(ql)).map(x => x.album))].slice(0, 8);
  $('#lib-res').innerHTML = S.tracks.length ? (r.length || albums.length ? `${r.length ? `<h2>${tt('In your library')} <small class="tag">${r.length}</small></h2>${rows(r.slice(0, 60), 'search')}` : ''}${albums.length ? `<h2>${t('albums')}</h2><div class="chips wrap">${albums.map(a => chip(a, esc(a), false, 'filter-album')).join('')}</div>` : ''}` : '') : '';
}
function rememberSearch(q) { q = String(q || '').trim(); if (q.length < 2 || !S.set.priv.keepSearches || S.incognito) return; S.searches = [q, ...(S.searches || []).filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 20); store.kvSet('searches', S.searches).catch(() => { }); }

/* ---------- library ---------- */
const LTABS = ['library', 'playlists', 'downloads', 'liked', 'history', 'folders'];
const LTIC = { library: 'wave', liked: 'heartFill', playlists: 'queue', downloads: 'download', history: 'history', most: 'stats', folders: 'folder' };
const ltabLabel = k => ({ library: t('library'), liked: tt('Liked'), playlists: t('playlists'), downloads: tt('Downloads'), history: t('history'), most: tt('Most played'), artists: t('artists'), albums: t('albums'), folders: tt('Local files') })[k];
function libList(kind) { const c = counts();
  if (kind === 'favorites') return [tt('Liked songs'), S.tracks.filter(x => x.favorite)];
  if (kind === 'downloads' || kind === 'offline') return [tt('Downloads'), S.tracks.filter(isDl).sort((a, b) => (b.downloaded || 0) - (a.downloaded || 0))];
  if (kind === 'songs') return [t('songs'), [...S.tracks].sort((a, b) => S.sortBy === 'added' ? b.added - a.added : S.sortBy === 'artist' ? a.artist.localeCompare(b.artist) : a.title.localeCompare(b.title))];
  if (kind === 'cached') return [tt('Cached'), S.tracks.filter(x => S.cacheKeys?.has(x.key)).sort((a, b) => (c.get(b.key)?.last || 0) - (c.get(a.key)?.last || 0))];
  if (kind === 'top50') return [tt('My top 50'), topTracks(S.tracks, S.history, 50)];
  if (kind === 'most') return [tt('Most played'), topTracks(S.tracks, S.history, 25)];
  if (kind === 'recent') return [t('recentlyAdded'), [...S.tracks].sort((a, b) => b.added - a.added)];
  if (kind === 'history') return [t('history'), uniqRecent(60)];
  if (kind === 'forgot') return [tt('Forgotten favorites'), forgottenFavorites(S.tracks, S.history, Date.now(), 50)];
  return [t('songs'), S.tracks];
}
P.library = () => {
  const L = S.ltab || 'library', f = S.filter; let body = '';
  const head = (title, ctx, extra = '') => `<div class="lhead2"><button class="ib press" data-a="closepl" aria-label="${t('back')}">${ic('back')}</button><h2 class="ttl">${title}</h2>${extra}</div><div class="row"><button class="btn pri press" data-a="playctx" data-c="${ctx}">${ic('play')} ${t('playAll')}</button><button class="btn press" data-a="shufflectx" data-c="${ctx}">${ic('shuffle')} ${t('shuffle')}</button><button class="btn press" data-a="dlall" data-c="${ctx}">${ic('download')} ${tt('Download all')}</button></div>`;
  if (f) { const l = S.tracks.filter(x => (x[f.type] || '') === f.value); body = head(esc(f.value), 'filter', `<span class="tag">${tt('{n} songs', { n: l.length })}</span>`) + rows(l, 'filter'); }
  else if (S.openShared) { const p = S.shared.find(x => x.id === S.openShared); if (p) { const items = p.items || []; const local = items.map(i => S.tracks.find(x => x.key === i.key)).filter(Boolean); S.lists.shared = local;
    body = `<div class="row"><button class="btn sm" data-a="closepl">← ${t('back')}</button><b>${esc(p.name)}</b> <span class="tag">shared · v${p.version}</span><button class="btn sm pri" data-a="playctx" data-c="shared">▶ ${t('play')} (${local.length})</button><button class="btn sm" data-a="sharedcopy" data-id="${p.id}">${tt('Save a local copy')}</button>${p.owner_id === S.user?.id ? `<button class="btn sm" data-a="shareinvite" data-id="${p.id}">${tt('Invite…')}</button><button class="btn sm danger" data-a="shareddel" data-id="${p.id}">${t('delete')}</button>` : ''}</div>
    <div class="list">${items.map(i => { const lt = S.tracks.find(x => x.key === i.key); return `<div class="t ${lt ? '' : 'missing'}">${art(lt)}<div><b>${esc(i.title)}</b><small>${esc(i.artist || '')}${lt ? '' : ' · ' + tt('not on this device')}</small></div></div>`; }).join('') || empty('Empty shared playlist.')}</div>`; } }
  else if (S.openPl) { const p = S.playlists.find(x => x.id === S.openPl); if (p) { const l = plTracks(p); body = head(esc(p.name), 'pl', p.offline ? `<span class="tag">${tt('offline')} ✔</span>` : '') + `<div class="row">${S.user && flag('collab_playlists') ? `<button class="btn sm" data-a="sharepl" data-id="${p.id}">${tt('Share…')}</button>` : ''}<button class="btn sm" data-a="renpl" data-id="${p.id}">${tt('Rename')}</button><button class="btn sm danger" data-a="delpl" data-id="${p.id}">${t('delete')}</button></div>${l.length ? rows(l, 'pl') : empty(tt('This playlist is empty. Use ⋯ on any song to add it.'))}`; } }
  else if (S.lview) { const kind = S.lview; const [title, l] = libList(kind); const ctx = 'lv';
    body = head(title, ctx, `<span class="tag">${tt('{n} songs', { n: l.length })}</span>`) + (kind === 'songs' || kind === 'offline' ? `<div class="chips">${[['title', tt('Title')], ['artist', t('artists')], ['added', tt('Date added')]].map(([v, n]) => chip(v, n, (S.sortBy || 'title') === v, 'sortby')).join('')}</div>` : '') + (kind === 'history' ? `<div class="row"><button class="btn sm press" data-a="sub" data-v="history">${tt('Full play history')}</button></div>` : '')
      + (l.length ? rows(l, ctx) : empty(kind === 'favorites' ? tt('Tap ♡ on a song to add it to Liked songs.') : kind === 'cached' ? tt('Songs you play are analysed and their artwork cached for instant start.') : kind === 'top50' ? tt('Play some songs to build your top 50.') : kind === 'downloads' || kind === 'offline' ? (S.user || !cloudEnabled ? tt('Tap the download button on an Audius song to keep it for offline listening.') : tt('Sign in to download songs for offline listening.')) : tt('Songs you play, like or download appear here.'), '')); }
  else if (L === 'downloads' && !S.lview) body = dlPage();
  else if (['liked', 'downloads', 'history', 'most'].includes(L)) { const kind = L === 'liked' ? 'favorites' : L; const [, l] = libList(kind); const ctx = 'lt'; S.lists.lt = l;
    const dlMB = (S.tracks.filter(isDl).reduce((a, x) => a + (x.size || 0), 0) / 1048576).toFixed(0);
    body = `<div class="lhead3"><div class="grow"><b>${ltabLabel(L)}</b><small class="mut">${tt('{n} songs', { n: l.length })}${kind === 'downloads' ? ' · ' + dlMB + ' MB' : ''}</small></div>${l.length ? `<button class="ib acc press" data-a="shufflectx" data-c="${ctx}" aria-label="${t('shuffle')}">${ic('shuffle')}</button><button class="btn pri press" data-a="playctx" data-c="${ctx}">${ic('play')} ${t('playAll')}</button>` : ''}</div>`
      + (kind === 'history' ? `<div class="row"><button class="btn xs press" data-a="sub" data-v="history">${tt('Full play history')}</button></div>` : '') + (kind === 'downloads' ? `<p class="onote ${S.online ? '' : 'off'}">${ic(S.online ? 'check' : 'offline')} ${S.online ? tt('Downloaded songs are saved inside LUMA TUNE on this phone and play without internet.') : tt('You are offline — these songs play from your phone.')}</p>` : '') + (kind === 'downloads' && !S.user && cloudEnabled ? `<p class="onote">${ic('info')} ${tt('Sign in to download songs for offline listening.')}</p>` : '')
      + (l.length ? rows(l, ctx) : empty(kind === 'favorites' ? tt('Tap ♡ on a song to add it to Liked songs.') : kind === 'downloads' ? tt('Tap the download button on an Audius song to keep it for offline listening.') : kind === 'most' ? tt('Play some songs to see your most played.') : tt('Songs you play appear here.'), `<button class="btn pri press" data-a="nav" data-v="home">${ic('home')} ${tt('Find music')}</button>`))
      + (kind === 'favorites' ? `<div class="chips wrap lmore"><button class="chip press" data-a="lview" data-v="songs">${tt('All songs')} (${S.tracks.length})</button><button class="chip press" data-a="lview" data-v="top50">${tt('My top 50')}</button><button class="chip press" data-a="lview" data-v="cached">${tt('Cached')}</button><button class="chip press" data-a="lview" data-v="recent">${t('recentlyAdded')}</button></div>` : ''); }
  else if (L === 'library') { const liked = S.tracks.filter(x => x.favorite).length, total = S.tracks.reduce((a, x) => a + (x.size || 0), 0); const folders = new Set(S.tracks.filter(x => x.source === 'local').map(x => x.folder || tt('Imported files')));
    const most = topTracks(S.tracks, S.history, 25); const mp = most[0]; S.lists.most = most; const rec = uniqRecent(12);
    body = `<div class="ltiles"><button class="ltile big press" data-a="lview" data-v="favorites">${ic('heartFill')}<b class="num" id="liked-count">${liked}</b><span>${tt('Liked songs')}</span></button>
<button class="ltile press" data-a="ltab" data-v="downloads">${ic('offline')}<span><b>${tt('Offline')}</b><small>${tt('Downloaded')} · ${S.tracks.filter(isDl).length}</small></span></button>
<button class="ltile press" data-a="lview" data-v="history">${ic('history')}<span><b>${t('recentlyPlayed')}</b><small>${tt('{n} songs', { n: uniqRecent(60).length })}</small></span></button>
<button class="ltile press" data-a="lview" data-v="most">${ic('stats')}<span><b>${tt('Most played')}</b><small>${tt('All time')}</small></span></button>
<button class="ltile press" data-a="lview" data-v="cached">${ic('cache')}<span><b>${tt('Cached')}</b><small>${tt('Instant play')} · ${S.tracks.filter(x => S.cacheKeys?.has(x.key)).length}</small></span></button>
${S.tracks.some(x => x.source === 'local') ? `<button class="ltile press" data-a="ltab" data-v="folders">${ic('device')}<span><b>${tt('Local files')}</b><small>${tt('{n} folders', { n: folders.size })}</small></span></button>` : ''}
<button class="ltile press" data-a="lview" data-v="top50">${ic('trend')}<span><b>${tt('My top 50')}</b><small>${tt('All time')}</small></span></button></div>
${mp ? `<div class="mpcard glass">${art(mp, 'sq')}<div><span class="badge">${ic('newrel')} ${tt('MOST PLAYED')}</span><b>${esc(mp.title)}</b><small>${tt('{n} songs', { n: most.length })}</small><div class="row"><button class="btn pri press" data-a="playctx" data-c="most">${ic('play')} ${t('playAll')}</button><button class="ib acc press" data-a="shufflectx" data-c="most" aria-label="${t('shuffle')}">${ic('shuffle')}</button></div></div></div>` : ''}
${rec.length ? sec(t('recentlyPlayed'), shelf(rec, 'recent')) : ''}
${sec(t('songs'), S.tracks.length ? `<div class="row"><button class="btn sm press" data-a="lview" data-v="songs">${tt('All songs')} (${S.tracks.length})</button></div>` : empty(tt('Songs you play, like or download appear here.'), `<button class="btn pri press" data-a="nav" data-v="home">${ic('home')} ${tt('Find music')}</button>`))}`; }
  else if (L === 'playlists') body = `<div class="row"><button class="btn pri press" data-a="newpl">${ic('plus')} ${t('newPlaylist')}</button></div>` + (S.playlists.length ? cards(S.playlists.map(p => ({ v: p.name, sub: tt('{n} songs', { n: p.keys.length }) + (p.offline ? ' · ' + tt('offline') : ''), art: art(plTracks(p)[0]) })), 'openpl') : empty(tt('Create a playlist to organize your music.')))
    + (S.user && flag('collab_playlists') ? `<h2>${tt('Shared playlists')} <button class="btn sm" data-a="loadshared">${tt('Refresh')}</button></h2>${S.shared.length ? `<div class="list">${S.shared.map(p => `<button class="t" data-a="openshared" data-id="${p.id}"><div class="art">⇄</div><div><b>${esc(p.name)}</b><small>${(p.items || []).length} · ${p.owner_id === S.user.id ? tt('yours') : tt('shared with you')}</small></div></button>`).join('')}</div>` : `<p class="mut">${tt('Nothing shared yet.')}</p>`}` : '');
  else if (L === 'albums' || L === 'artists' || L === 'folders') { const k = L === 'albums' ? 'album' : L === 'artists' ? 'artist' : 'folder'; const g = {}; S.tracks.forEach(x => (g[x[k] || (k === 'folder' ? tt('Imported files') : '—')] ||= []).push(x));
    body = (k === 'folder' ? `<p class="mut">${tt('Folders come from “Import a folder”. Single files are grouped under Imported files.')}</p>` : '') + (Object.keys(g).length ? cards(Object.entries(g).sort((a, b) => a[0].localeCompare(b[0])).map(([v, l]) => ({ v, sub: tt('{n} songs', { n: l.length }), art: art(l[0]) })), 'filter-' + k) : empty(t('libraryEmpty'), importBtn())); }
  const showTabs = !(f || S.openPl || S.openShared || S.lview); const hasLocal = S.tracks.some(x => x.source === 'local');
  return `${showTabs ? `<div class="chips" role="tablist" aria-label="${t('library')}">${LTABS.filter(x => x !== 'folders' || hasLocal || L === 'folders').map(x => `<button role="tab" class="chip press ${L === x ? 'on' : ''}" aria-selected="${L === x}" data-a="ltab" data-v="${x}">${ic(LTIC[x])}${ltabLabel(x)}</button>`).join('')}</div>` : ''}${body}`;
};

/* ---------- stats & history ---------- */
P.stats = () => { const st = statsSummary(S.history, S.tracks), topT = topTracks(S.tracks, S.history, 10), ta = topArtists(S.tracks, S.history, 10), c = counts(); const maxH = Math.max(1, ...st.hourly), maxW = Math.max(1, ...st.weekday); const W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = dailyPlays(S.history, 30); const mx = Math.max(1, ...days.map(d => d.plays)); const bw = 300 / days.length;
  const svg = `<svg class="daychart" viewBox="0 0 300 110" role="img" aria-label="${tt('Plays per day, last 30 days')}">${days.map((d, i) => `<rect x="${(i * bw + 1).toFixed(1)}" y="${(100 - d.plays / mx * 92).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${(d.plays / mx * 92 + (d.plays ? 0 : 1)).toFixed(1)}" rx="2"><title>${new Date(d.day).toLocaleDateString()} — ${d.plays}</title></rect>`).join('')}<line x1="0" y1="100.5" x2="300" y2="100.5"/></svg>`;
  const stile = (l, v) => `<div class="stile glass"><small>${l}</small><b>${v}</b></div>`;
  return `<div class="sgrid">${stile(tt('Listening time'), fmtLong(totalListening(S.history)))}${stile(tt('Plays'), st.plays)}${stile(tt('Top artist'), esc(ta[0]?.artist || '—'))}${stile(tt('Day streak'), st.streak)}${stile(tt('Last 7 days'), st.minutes7 + ' min')}${stile(tt('Active days'), st.activeDays)}${stile(tt('Liked'), S.tracks.filter(x => x.favorite).length)}${stile(t('songs'), S.tracks.length)}</div>
${sec(tt('Plays per day'), `<div class="glass pad">${svg}<div class="row sp"><small class="mut">${new Date(days[0].day).toLocaleDateString()}</small><small class="mut">${tt('Today')}</small></div></div>`)}
${sec(tt('When you listen'), `<div class="glass pad"><div class="hist" role="img" aria-label="${tt('Plays by hour of day')}">${st.hourly.map((n, h) => `<i style="height:${4 + n / maxH * 60}px" title="${h}:00 — ${n}"></i>`).join('')}</div><div class="row sp"><small class="mut">0:00</small><small class="mut">${st.peakHour != null ? tt('Peak') + ' ' + st.peakHour + ':00' : ''}</small><small class="mut">23:00</small></div><div class="hist wk" role="img" aria-label="${tt('Plays by weekday')}">${st.weekday.map((n, d) => `<i style="height:${4 + n / maxW * 50}px" title="${W[d]} — ${n}"><span>${W[d][0]}</span></i>`).join('')}</div></div>`)}
${sec(tt('Top songs'), topT.length ? `<div class="list">${topT.map((x, i) => `<div class="t rank"><b class="rk">${i + 1}</b>${art(x)}<div><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></div><small>${tt('{n} plays', { n: c.get(x.key).n })}</small></div>`).join('')}</div>` : empty(tt('Play some songs to see your stats.')), topT.length ? `<a data-a="lview" data-v="top50" href="#library">${tt('My top 50')}</a>` : '')}
${ta.length ? sec(tt('Top artists'), `<div class="list">${ta.map((x, i) => `<button class="t rank press" data-a="filter-artist" data-v="${esc(x.artist)}"><b class="rk">${i + 1}</b><div class="art">${ic('artist')}</div><div><b>${esc(x.artist)}</b></div><small>${tt('{n} plays', { n: x.plays })}</small></button>`).join('')}</div>`) : ''}
${st.topAlbums.length ? sec(tt('Top albums'), `<div class="list">${st.topAlbums.map((x, i) => `<div class="t rank"><b class="rk">${i + 1}</b><div class="art">${ic('album')}</div><div><b>${esc(x.album)}</b><small>${esc(x.artist)}</small></div><small>${tt('{n} plays', { n: x.plays })}</small></div>`).join('')}</div>`) : ''}`; };
P.history = () => { const h = [...S.history].reverse().slice(0, 300); const byKey = new Map(S.tracks.map(x => [x.key, x]));
  return `<div class="row"><button class="btn sm danger press" data-a="clearhistory" ${S.history.length ? '' : 'disabled'}>${ic('trash')} ${tt('Clear history')}</button>${sw('priv.pauseHistory', S.set.priv.pauseHistory, tt('Pause history'))}</div>${S.incognito ? `<p class="tag">${ic('eye')} ${tt('Incognito session: nothing is being recorded')}</p>` : ''}
${h.length ? `<div class="list">${h.map((e, i) => { const x = byKey.get(e.key) || byId(e.id); return x ? `<div class="t press" data-a="playone" data-id="${x.id}" role="button" tabindex="0">${art(x)}<div><b>${esc(x.title)}</b><small>${esc(x.artist)} · ${new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${e.p != null ? ' · ' + fmt(e.p) : ''}${e.skip ? ' · ' + tt('skipped') : ''}</small></div><span></span></div>` : ''; }).join('')}</div>` : empty(tt('Songs you play will show up here.'))}`; };

/* ---------- settings (profile card, essentials, grouped rows, sub-pages) ---------- */
const lrow = (sub, icon, title, hint, badge = '') => `<button class="lrow press" data-a="sub" data-v="${sub}"><span class="isq">${ic(icon)}</span><span class="lt"><b>${title}</b><small>${hint}</small></span>${badge}${ic('chev', 'chev')}</button>`;
const grp = (title, body) => `<h3 class="grp">${title}</h3><div class="lgroup">${body}</div>`;
function sw(path, on, label, hint = '') { return `<label class="srow"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input class="sw" type="checkbox" data-opt="${path}" ${on ? 'checked' : ''}></label>`; }
function rng(path, val, min, max, step, label, out, hint = '') { return `<label class="srow col"><span><b>${label}</b> <output data-out="${path}">${out}</output>${hint ? `<small>${hint}</small>` : ''}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-opt="${path}" aria-label="${esc(label)}"></label>`; }
function sel(path, val, opts, label, hint = '', num = false) { return `<label class="srow"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><select data-opt="${path}" ${num ? 'data-num="1"' : ''} aria-label="${esc(label)}">${opts.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`; }
const card = body => `<div class="glass pad set">${body}</div>`;
const SUBS = { account: ['user', () => tt('Account')], appearance: ['palette', () => t('appearance')], player: ['note', () => tt('Player and audio')], playback: ['note', () => tt('Player and audio')], lyrics: ['lyrics', () => t('lyrics')], stats: ['stats', () => tt('Listening Stats')],
  canvas: ['canvas', () => tt('Canvas & visualizer')], content: ['globe', () => tt('Content, language & region')], notify: ['bell', () => tt('Notification & media controls')], behavior: ['shield', () => tt('Privacy')], privacy: ['shield', () => tt('Privacy')],
  integration: ['scrobble', () => tt('Integration')], internet: ['globe', () => tt('Sources')], performance: ['perf', () => tt('Performance mode')], storage: ['storage', () => tt('Storage & downloads')], backup: ['backup', () => tt('Backup and restore')],
  developer: ['dev', () => tt('Developer options')], updates: ['update', () => tt('Updates')], about: ['info', () => tt('About')], history: ['history', () => t('history')], studio: ['studio', () => t('studio')], storagemgr: ['storage', () => tt('Manage songs')] };
// v4.2 settings row: rounded glass card, circular tinted icon, title + hint, then a switch / value / chevron (ArchiveTune / Metrolist layout).
const oicon = i => `<span class="oic" aria-hidden="true">${ic(i)}</span>`;
const otog = (i, path, on, label, hint = '') => `<label class="orow">${oicon(i)}<span class="ot"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input class="sw" type="checkbox" data-opt="${path}" ${on ? 'checked' : ''}></label>`;
const osel = (i, path, val, opts, label, hint = '', num = false) => `<label class="orow">${oicon(i)}<span class="ot"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}<select class="opill" data-opt="${path}" ${num ? 'data-num="1"' : ''} aria-label="${esc(label)}">${opts.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${n}</option>`).join('')}</select></span></label>`;
const orng = (i, path, val, min, max, step, label, out, hint = '') => `<label class="orow col">${oicon(i)}<span class="ot"><b>${label} <output data-out="${path}">${out}</output></b>${hint ? `<small>${hint}</small>` : ''}<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-opt="${path}" aria-label="${esc(label)}"></span></label>`;
const olink = (i, a, v, label, hint = '', extra = '') => `<button class="orow press" data-a="${a}" data-v="${v}">${oicon(i)}<span class="ot"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${extra}${ic('chev', 'chev')}</button>`;
const ogroup = (title, body) => `${title ? `<h3 class="ogh">${title}</h3>` : ''}<div class="ogroup">${body}</div>`;
P.settings = () => { const sub = S.sub; if (sub && SUB[sub]) return `<div class="lhead2"><button class="ib press" data-a="sub" data-v="" aria-label="${t('back')}">${ic('back')}</button><h1 class="ttl">${SUBS[sub][1]()}</h1></div>${SUB[sub]()}`;
  const name = S.profile?.display_name || (S.user ? S.user.email.split('@')[0] : tt('Local Mode')); const handle = S.user ? S.user.email : cloudEnabled ? tt('Sign in to sync and download') : tt('Everything stays on this device');
  return `<h1 class="ttl big">${t('settings')}</h1>
<button class="pcard2 glass press" data-a="${S.user || !cloudEnabled ? 'sub' : 'auth'}" data-v="account"><span class="scallop av" aria-hidden="true">${esc((name || 'L')[0].toUpperCase())}</span><span class="grow"><b>${esc(name)}</b><small>${esc(handle)}</small></span><span class="btn xs ${S.user ? '' : 'pri'}">${S.user ? tt('Account') : cloudEnabled ? tt('Sign in') : tt('Account')}</span></button>
${ogroup(tt('Interface'), olink('palette', 'sub', 'appearance', t('appearance'), tt('Theme, liquid glass, colours, mini player')) + olink('note', 'sub', 'player', tt('Player and audio'), tt('Queue, crossfade, normalization, sleep timer')) + olink('lyrics', 'sub', 'lyrics', t('lyrics'), tt('Auto lyrics, size, sync, blur')) + olink('canvas', 'sub', 'canvas', tt('Canvas & visualizer'), tt('Artwork style, glow and visualizer')))}
${ogroup(tt('Content'), olink('globe', 'sub', 'content', tt('Content, language & region'), tt('Luma Music Hub sources, auto-match, language')) + olink('bell', 'sub', 'notify', tt('Notification & media controls'), tt('Lock-screen controls and seek buttons')) + olink('stats', 'sub', 'stats', tt('Listening Stats'), tt('Your top songs, artists and playback')))}
${ogroup(tt('Storage & privacy'), olink('storage', 'sub', 'storage', tt('Storage & downloads'), tt('Downloads, cache, storage limit')) + olink('shield', 'sub', 'privacy', tt('Privacy'), tt('History, incognito, search history')) + olink('backup', 'sub', 'backup', tt('Backup and restore'), tt('Export and recover your app data')))}
${ogroup(tt('Integration'), olink('scrobble', 'sub', 'integration', tt('Integration'), tt('ListenBrainz scrobbling and the assistant'), S.set.lb.on ? `<span class="tag">${tt('On')}</span>` : '') + olink('perf', 'sub', 'performance', tt('Performance mode'), tt('Turn blur and animations down for speed'), `<span class="tag">${perfName(presetOf(S.set.perf))}</span>`))}
${ogroup(tt('About'), olink('update', 'sub', 'updates', tt('Updates'), tt('Version and release notes'), `<span class="tag ver">${APP_VERSION}</span>`) + olink('info', 'sub', 'about', tt('About'), tt('App info, licences and what works')) + olink('dev', 'sub', 'developer', tt('Developer options'), tt('FPS meter, audio engine and debug log')))}
${isAdmin() ? ogroup(tt('Admin'), olink('admin', 'nav', 'admin', isOwner() ? 'Master Admin Dashboard' : 'Admin dashboard', tt('Users, roles, announcements, features'))) : ''}<p class="mut foot">${esc(S.app.app_name || 'LUMA TUNE')} ${APP_VERSION} · ${tt('Free forever')}</p>`; };
const perfName = n => ({ battery: tt('Battery saver'), balanced: tt('Balanced'), high: tt('High quality'), custom: tt('Custom') })[n];
const SUB = {};
SUB.account = () => { const syncTxt = syncLabel();
  return `<div class="glass pad set">${S.user ? `<p>${esc(S.user.email)} <span class="tag">${esc(role() || 'user')}</span></p><p class="mut sm">${tt('You stay signed in on this device. Playlists, favorites, history, lyrics, EQ profiles and settings sync automatically.')} <span class="tag" id="sync-state">${esc(syncTxt)}</span></p>
  <label class="fld"><span>${tt('Display name')}</span><input type="text" id="dname" maxlength="60" value="${esc(S.profile?.display_name || '')}"></label><div class="row"><button class="btn sm" data-a="saveprofile">${tt('Save profile')}</button><button class="btn sm" data-a="syncnow">${tt('Sync now')}</button><button class="btn sm" data-a="signout">${tt('Sign out')}</button><button class="btn sm" data-a="signoutall">${tt('Sign out everywhere')}</button>${isAdmin() ? `<button class="btn sm pri" data-a="nav" data-v="admin">${isOwner() ? 'Master Admin Dashboard' : 'Admin dashboard'}</button>` : flag('admin_applications') ? `<button class="btn sm" data-a="applyadmin">${tt('Apply to be admin')}</button>` : ''}</div>`
    : `<p><b>${tt('Local Mode')}</b></p><p class="mut">${cloudEnabled ? tt('Create a free LUMA TUNE account or use Google to sync everything across your devices.') : tt('Cloud sync is not configured on this deployment (Local Mode). Everything still works on this device.')}</p>${cloudEnabled ? `<div class="row"><button class="btn pri" data-a="auth">${tt('Sign in / Create account')}</button></div>` : ''}`}</div>
${S.user ? `<h2>${t('security')}</h2><div class="glass pad set" id="sec-panel"><p class="mut">…</p></div><h2>${t('devices')}</h2><div class="glass pad set" id="dev-panel"><p class="mut">…</p></div>` : ''}
${cloudEnabled ? `<div id="owner-setup" hidden></div>` : ''}
<h2>${t('yourData')}</h2><div class="glass pad set"><div class="row">${S.user ? `<button class="btn sm danger" data-a="delacct">${tt('Delete account')}</button>` : ''}${S.user && flag('reports') ? `<button class="btn sm" data-a="report">${tt('Report a problem')}</button>` : ''}<button class="btn sm press" data-a="sub" data-v="backup">${tt('Backup and restore')}</button></div></div>`; };
SUB.appearance = () => { const s = S.set;
  return card(`<b>${tt('Theme')}</b>${tabsHtml(['dark', 'amoled', 'light', 'system'].map(x => [x, x === 'amoled' ? 'AMOLED' : tt(x[0].toUpperCase() + x.slice(1))]), s.theme, 'theme', tt('Theme'))}
${sw('dynColor', s.dynColor, tt('Dynamic color'), tt('Accent and background follow the current artwork'))}
<div><b>${tt('Accent color')}</b><div class="row" role="group" aria-label="${tt('Accent color')}">${ACCENTS.concat(['#eab308', '#ffffff']).map(c => `<button class="swatch press ${!s.dynColor && s.accent === c ? 'on' : ''}" style="background:${c}" data-a="accent" data-v="${c}" aria-label="${tt('Accent')} ${c}" aria-pressed="${!s.dynColor && s.accent === c}"></button>`).join('')}<input type="color" value="${s.accent}" data-a="accent-pick" aria-label="${tt('Custom accent')}" class="cpick"></div></div>
<label class="srow col"><span><b>${tt('Glass intensity')}</b></span><input type="range" min="20" max="95" value="${s.glass}" data-set="glass" aria-label="${tt('Glass intensity')}"></label>
${sel('corners', s.corners, [['round', tt('Round (expressive)')], ['soft', tt('Soft')], ['square', tt('Square')]], tt('Corner style'))}
${rng('fontSize', s.fontSize, 85, 130, 5, tt('Font size'), s.fontSize + '%')}
${sw('navLabels', s.navLabels, tt('Navigation labels'), tt('Show text under the bottom bar icons'))}
${sel('miniStyle', s.miniStyle, [['float', tt('Floating with progress ring')], ['compact', tt('Compact (play button only)')], ['bar', tt('Flat bar')]], tt('Mini player style'))}
<div class="row"><button class="btn sm press" data-a="wall">${tt('Set wallpaper')}</button>${s.wall ? `<button class="btn sm press" data-a="nowall">${tt('Remove wallpaper')}</button>` : ''}</div>`)
+ `<h2>${t('accessibility')}</h2>` + card(`<label class="srow"><span><b>${tt('Larger text')}</b></span><input class="sw" type="checkbox" data-tog="largeText" ${s.largeText ? 'checked' : ''}></label><label class="srow"><span><b>${tt('Reduce motion')}</b><small>${tt('Also follows your system setting')}</small></span><input class="sw" type="checkbox" data-tog="reduceMotion" ${s.reduceMotion ? 'checked' : ''}></label><label class="srow"><span><b>${tt('High contrast')}</b></span><input class="sw" type="checkbox" data-tog="highContrast" ${s.highContrast ? 'checked' : ''}></label><small class="mut">${tt('Keyboard: Space play/pause · Alt+←/→ previous/next · Alt+↑/↓ volume · M mute · L lyrics · Esc close.')}</small>`); };
SUB.playback = () => { const s = S.set;
  return card(`${rng('crossfade', s.crossfade, 0, 12, 1, tt('Crossfade'), s.crossfade ? s.crossfade + ' s' : t('off'), tt('Real overlap: two audio decks fade out/in together'))}
${sw('gapless', s.gapless, tt('Gapless playback'), tt('Preloads the next song and starts it the instant the current one ends (when crossfade is off)'))}
${rng('speed', s.speed, .5, 2, .05, t('speed'), s.speed.toFixed(2) + '×')}
${sw('normalize', s.normalize, tt('Normalize volume'), tt('Per-song loudness measured on this device plus a gentle limiter'))}
${sw('skipSilence', s.skipSilence, tt('Skip silence'), tt('Skips silent intros and outros found by analysis'))}
${sw('resume', s.resume, tt('Resume where you left off'), tt('Restores the queue and position on launch'))}
${sw('autoNext', s.autoNext, tt('Auto-play next song'))}
${sw('infinite', s.infinite, tt('Infinite autoplay'), tt('When the queue ends, keep playing similar songs from your library'))}
${sw('defShuffle', s.defShuffle, tt('Shuffle by default'))}
${sel('defRepeat', s.defRepeat, [['off', t('off')], ['all', tt('Repeat all')], ['one', tt('Repeat one')]], tt('Default repeat'))}
${rng('bass', s.bass, 0, 12, 1, tt('Bass boost'), s.bass + ' dB')}
${sel('eqPreset', '', [['', tt('Choose…')], ...Object.keys(EQ_PRESETS).map(n => [n, n])], tt('Equalizer preset'))}`)
+ `<h2>${t('sleepTimer')}</h2>` + card(`<div class="chips wrap">${[[t('off'), 0], ['5m', 5], ['15m', 15], ['30m', 30], ['45m', 45], ['60m', 60], [t('endOfTrack'), 'end']].map(([n, v]) => `<button class="chip press" data-a="sleep" data-v="${v}">${n}</button>`).join('')}</div>${S.sleep ? `<small class="mut">${tt('Active')}: ${typeof S.sleep === 'number' ? tt('pauses at') + ' ' + new Date(S.sleep).toLocaleTimeString() : t('endOfTrack')}</small>` : ''}`)
+ `<div class="lgroup" style="margin-top:14px">${lrow('studio', 'studio', t('studio'), tt('10-band EQ, pitch, vocal tools, balance'))}</div>`; };
SUB.studio = () => P.studio();
SUB.lyrics = () => { const L = S.set.lyr;
  return card(`<b>${tt('Providers')}</b>${sw('lyr.embedded', L.embedded, tt('Embedded lyrics'), tt('Read unsynced lyrics (ID3 USLT) from files when importing'))}${sw('lyr.auto', L.auto !== false, tt('Load lyrics automatically'), tt('Finds synced lyrics on LRCLIB when a song starts'))}${sw('lyr.lookup', L.lookup, tt('LRCLIB online lookup'), tt('Find synced lyrics on lrclib.net from the lyrics view'))}<p class="mut sm">${tt('You can also import .lrc files or write and tap-sync lyrics yourself from the lyrics view.')}</p>`)
  + `<h2>${tt('Display')}</h2>` + card(`${rng('lyr.size', L.size, 16, 44, 1, tt('Font size'), L.size + 'px')}${rng('lyr.offset', L.offset, -5, 5, .1, tt('Sync offset'), (L.offset > 0 ? '+' : '') + (+L.offset).toFixed(1) + ' s', tt('Positive shows lines earlier'))}${sel('lyr.align', L.align, [['center', tt('Centre')], ['left', tt('Left')]], tt('Alignment'))}${sw('lyr.autoScroll', L.autoScroll, t('autoScroll'))}${sw('lyr.words', L.words, tt('Word-by-word highlighting'), tt('Only when the lyrics contain word timestamps'))}`); };
SUB.stats = () => P.stats();
SUB.history = () => P.history();
SUB.canvas = () => { const s = S.set;
  return card(`<label class="srow"><span><b>${tt('Player artwork')}</b></span><select id="artstyle">${[['rounded', tt('Rounded')], ['square', tt('Square')], ['circle', tt('Circle')], ['vinyl', tt('Spinning vinyl')]].map(([v, n]) => `<option value="${v}" ${s.artStyle === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
<label class="srow"><span><b>${tt('Artwork glow background in player')}</b></span><input class="sw" type="checkbox" data-tog="artBg" ${s.artBg ? 'checked' : ''}></label>${sw('vizOn', s.vizOn, tt('Visualizer'), tt('Frame rate is set in Performance mode'))}${sw('perf.animBg', s.perf.animBg, tt('Animated background'), tt('Soft moving colour blobs taken from the artwork'))}`); };
SUB.content = () => card(`<label class="srow"><span><b>${t('language')}</b><small>${tt('Filipino covers the whole player; some admin screens stay in English.')}</small></span><select id="langsel" aria-label="${t('language')}">${Object.entries(LANGS).map(([k, n]) => `<option value="${k}" ${getLang() === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
${sel('startPage', S.set.startPage, [['home', t('home')], ['search', t('search')], ['library', t('library')]], tt('Start page'))}${sw('searchLyrics', S.set.searchLyrics, tt('Search inside lyrics'))}`);
SUB.notify = () => { const m = S.set.media; const ok = 'mediaSession' in navigator;
  return card(`<p class="mut sm">${ok ? tt('Title, artist and artwork appear on the lock screen, notification shade and headset controls (Media Session API).') : tt('This browser does not support lock-screen media controls.')}</p>${sw('media.seekButtons', m.seekButtons, tt('Seek buttons'), tt('Show ± skip buttons on the lock screen / notification'))}${sel('media.seekStep', m.seekStep, [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], tt('Seek step'), '', true)}${sw('media.artwork', m.artwork, tt('Show artwork'))}`); };
SUB.behavior = () => { const p = S.set.priv;
  return card(`${sw('priv.pauseHistory', p.pauseHistory, tt('Pause history'), tt('Plays are not added to history or stats'))}<label class="srow"><span><b>${tt('Incognito session')}</b><small>${tt('Until you close the app: no history, no search history, no scrobbles')}</small></span><input class="sw" type="checkbox" id="incog" ${S.incognito ? 'checked' : ''}></label>${sw('priv.keepSearches', p.keepSearches, tt('Remember searches'))}
<div class="row"><button class="btn sm danger press" data-a="clearhistory">${tt('Clear history')}</button><button class="btn sm danger press" data-a="clearsearches">${tt('Clear search history')}</button><button class="btn sm press" data-a="sub" data-v="history">${tt('View history')}</button></div>`); };
SUB.integration = () => { const lb = S.set.lb;
  return card(`<b>ListenBrainz</b><p class="mut sm">${tt('Free, open scrobbling. Paste your user token from listenbrainz.org/settings. Plays count after half the song or 4 minutes. The token stays on this device and is never synced or put in backups.')}</p>
<label class="fld"><span>${tt('User token')}</span><input type="password" id="lbtoken" value="${esc(lb.token)}" autocomplete="off" spellcheck="false" placeholder="xxxxxxxx-xxxx-…"></label><div class="row"><button class="btn sm pri press" data-a="lbsave">${tt('Save & check token')}</button>${lb.user ? `<span class="tag">${ic('check')} ${esc(lb.user)}</span>` : ''}</div>
${sw('lb.on', lb.on, tt('Scrobble plays'))}${sw('lb.nowPlaying', lb.nowPlaying, tt('Send “now playing”'))}<small class="mut">${tt('Waiting to send')}: ${(S.lbQueue || []).length}${S.lbLast ? ' · ' + tt('last sent') + ' ' + new Date(S.lbLast).toLocaleTimeString() : ''}</small>`)
  + `<h2>${tt('Assistant')}</h2>` + card(`<p class="mut sm">${cloudEnabled && S.user && flag('ai_assistant') ? tt('The cloud AI answers open questions when your server has an AI key.') : tt('The on-device assistant understands built-in commands in English and Filipino. Open-ended AI needs the optional server setup.')}</p><button class="btn sm press" data-a="nav" data-v="assistant">${ic('assistant')} ${tt('Open assistant')}</button>`)
  + `<p class="mut sm">${tt('Last.fm needs a private API secret that cannot be kept safe in a web app, and Discord status needs a desktop app, so neither is offered.')}</p>`; };
SUB.performance = () => { const p = S.set.perf; const cur = presetOf(p); const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pre = (v, icon, hint) => `<button class="preset press ${cur === v ? 'on' : ''}" data-a="perfpreset" data-v="${v}" aria-pressed="${cur === v}">${ic(icon)}<b>${perfName(v)}</b><small>${hint}</small></button>`;
  return `<div class="presets">${pre('battery', 'moon', tt('No glass, still UI, smaller artwork'))}${pre('balanced', 'perf', tt('Glass + 30 fps visualizer'))}${pre('high', 'spark', tt('Full glass, 60 fps, lowest latency'))}</div><p class="mut sm">${tt('Current')}: <b id="perf-cur">${perfName(cur)}</b>${rm ? ' · ' + tt('System “reduce motion” is on, so animations stay off.') : ''}</p>
${card(`${sw('perf.glass', p.glass, tt('Liquid glass blur'), tt('Frosted translucent surfaces (backdrop blur)'))}${rng('perf.blur', p.blur, 0, 40, 1, tt('Blur strength'), p.blur + 'px')}${sw('perf.reduceAnim', p.reduceAnim, tt('Reduce animations'))}${sw('perf.animBg', p.animBg, tt('Animated background'))}
${sel('perf.vizFps', p.vizFps, [[0, t('off')], [30, '30 fps'], [60, '60 fps']], tt('Visualizer frame rate'), '', true)}${sel('perf.artQ', p.artQ, [['low', tt('Low (160 px)')], ['med', tt('Medium (320 px)')], ['high', tt('High (640 px)')]], tt('Artwork cache quality'))}
${sel('perf.latency', p.latency, [['interactive', tt('Low latency')], ['balanced', tt('Balanced')], ['playback', tt('Stability (larger buffer)')]], tt('Audio latency'), tt('Applies the next time the app starts') + (eng.ctx ? ` · ${tt('now')}: ${Math.round((eng.ctx.baseLatency || 0) * 1000)} ms` : ''))}
${sw('perf.pitchUnload', p.pitchUnload, tt('Unload pitch engine when unused'), tt('Frees the pitch-shift worklet at 0 semitones'))}${sw('perf.virtualize', p.virtualize, tt('Lazy-render long lists'), tt('Only draws visible rows when a list has more than 200 songs'))}${sw('perf.analyze', p.analyze, tt('Analyse songs in background'), tt('Measures loudness, silence, tempo and energy for moods'))}`)}`; };
SUB.storage = () => `${card(`<div class="row sp"><b>${t('storage')}</b><span id="stor" class="tag">…</span></div><div class="bar" role="progressbar" aria-label="${tt('Storage used')}"><i id="stor-bar" style="width:0"></i></div><p class="mut sm"><span id="persist-state"></span></p><div class="row"><button class="btn sm press" data-a="persist">${tt('Keep storage (don’t auto-clear)')}</button><button class="btn sm press" data-a="sub" data-v="storagemgr">${tt('Manage songs')}</button></div>`)}
<h2>${tt('Cache')}</h2>${card(`<p class="mut sm">${tt('Holds audio analysis and resized artwork for instant start. Never holds audio. Clearing it is always safe.')}</p><div class="row sp"><span>${tt('Cache used')}</span><b id="cache-used">…</b></div>${sel('maxCache', S.set.maxCache, [[50, '50 MB'], [100, '100 MB'], [200, '200 MB'], [500, '500 MB']], tt('Max cache size'), '', true)}<div class="row"><button class="btn sm press" data-a="clearcache">${tt('Clear cache')}</button><button class="btn sm press" data-a="analyzeall">${tt('Analyse library now')}</button></div>`)}
<h2>${tt('Downloads')}</h2>${card(`<p class="mut sm">${tt('{n} downloaded songs', { n: S.tracks.filter(isDl).length })} · ${(S.tracks.filter(isDl).reduce((a, x) => a + (x.size || 0), 0) / 1048576).toFixed(0)} MB</p>${sel('net.dlMaxMB', +S.set.net.dlMaxMB || 0, [[0, tt('No limit')], [1024, '1 GB'], [2048, '2 GB'], [4096, '4 GB'], [8192, '8 GB']], tt('Download limit'), '', true)}${sel('net.dlConc', +S.set.net.dlConc || 2, [[1, '1'], [2, '2'], [3, '3'], [4, '4']], tt('Downloads at the same time'), '', true)}${sw('net.dlWifi', !!S.set.net.dlWifi, tt('Download on Wi-Fi only'), tt('Downloads wait until you are on Wi-Fi'))}${sw('net.dlRetry', S.set.net.dlRetry !== false, tt('Retry failed downloads automatically'), tt('Up to 3 tries when the connection drops or the server has a problem'))}<div class="row"><button class="btn sm press" data-a="lview" data-v="downloads">${tt('Manage downloads')}</button></div>`)}
<h2>${tt('Advanced: songs from this device')}</h2>${card(`<p class="mut sm">${tt('{n} songs stored inside LUMA TUNE on this device.', { n: S.tracks.filter(x => x.source === 'local').length })}</p><div class="row"><button class="btn sm press" data-a="import">${ic('plus')} ${tt('Import audio files')}</button></div><div class="row"><button class="btn sm danger press" data-a="delallsongs" ${S.tracks.length ? '' : 'disabled'}>${tt('Delete all imported songs')}</button><button class="btn sm press" data-a="sub" data-v="storagemgr">${tt('Choose songs to delete')}</button></div>`)}`;
SUB.storagemgr = () => P.downloads();
SUB.backup = () => card(`<p class="mut sm">${tt('A backup holds settings, playlists, likes, moods, speed dial, lyrics, history and search history. Audio files and your ListenBrainz token are never included.')}</p><div class="row"><button class="btn pri press" data-a="backup">${ic('import')} ${t('exportBackup')}</button><button class="btn press" data-a="restore">${ic('backup')} ${t('importBackup')}</button></div><small class="mut" id="restore-msg"></small>`)
  + `<h2>${tt('Danger zone')}</h2>` + card(`<button class="btn sm danger press" data-a="wipe">${t('deleteLocal')}</button>`);
SUB.developer = () => card(`${sw('dev.fps', S.set.dev.fps, tt('Show FPS meter'))}<div class="row sp"><span>${tt('Audio context')}</span><b id="dev-ctx">${esc(eng.ctx?.state || tt('not started'))}</b></div><div class="row sp"><span>${tt('Sample rate / latency')}</span><b id="dev-lat">${eng.ctx ? eng.ctx.sampleRate + ' Hz · ' + Math.round((eng.ctx.baseLatency || 0) * 1000) + ' ms' : '—'}</b></div><div class="row sp"><span>${tt('Pitch worklet')}</span><b>${eng.pitchNode ? tt('loaded') : tt('not loaded')}</b></div><div class="row sp"><span>Classes</span><small class="mono">${esc(document.documentElement.className)}</small></div>
<div class="row"><button class="btn sm press" data-a="debuglog">${tt('Export debug log')}</button><button class="btn sm danger press" data-a="wipe">${tt('Clear all data')}</button></div>`);
SUB.updates = () => card(`<div class="row sp"><b>LUMA TUNE</b><span class="tag ver">${APP_VERSION}</span></div><div class="row"><button class="btn pri press" data-a="checkupdate">${ic('update')} ${tt('Check for update')}</button></div><small class="mut" id="upd-msg"></small>`)
  + `<h2>${tt('Release notes')}</h2>` + card(`<b>${APP_VERSION}</b><ul class="notes">${RELEASE_NOTES.map(x => `<li>${tt(x)}</li>`).join('')}</ul>${S.app.release_notes ? `<p class="mut" style="white-space:pre-wrap">${esc(S.app.release_notes)}</p>` : ''}`);
SUB.about = () => card(`<div class="row"><img src="assets/logo-transparent.png" width="48" height="48" alt=""><div><b>LUMA TUNE ${APP_VERSION}</b><br><small class="mut">PLAY. DISCOVER. FEEL. · ${tt('Free forever')}</small></div></div><p class="mut sm">${tt('Luma Music Hub: free full songs from Audius, Creative Commons music from the Internet Archive, album info from MusicBrainz and Cover Art Archive, lyrics from LRCLIB, and your own files. No ads, no scraping.')}</p><div class="row"><a class="btn sm" href="PRIVACY.md" target="_blank">${tt('Privacy')}</a><a class="btn sm" href="TERMS.md" target="_blank">${tt('Terms')}</a></div>`)
  + `<h2>${tt('What works today')}</h2><div class="glass pad"><table>${[[tt('Local library, offline playback, session restore'), tt('Working')], [tt('EQ, bass, speed, crossfade, gapless, normalize, skip silence'), tt('Working')], [tt('Independent pitch shift'), eng.pitchSupported ? tt('Working') : tt('Not supported in this browser')], [tt('Instrumental / vocal-only'), tt('Approximate')], [tt('Synced and word-by-word lyrics, LRCLIB lookup'), tt('Working')], [tt('ListenBrainz scrobbling'), tt('Working (needs your token)')], [tt('Accounts, cloud sync, admin, 2FA'), cloudEnabled ? tt('Configured') : tt('Needs Supabase setup')], [tt('Background playback and background downloads (Android app)'), tt('Working')], [tt('Push notifications, AI stem separation'), tt('Not included')]].map(([a, b]) => `<tr><td>${a}</td><td><span class="tag">${b}</span></td></tr>`).join('')}</table></div>`;
const RELEASE_NOTES = ['Liquid Glass 2: specular glass edges, light refraction where the phone supports it, an album-art tinted background and springy motion. Disable blur, Disable animations and Pure black are in Settings › Appearance','Streaming-app style player: colours from the album art, Queue, Sleep timer, Karaoke and Lyrics buttons, Equalizer with presets, Tempo and Pitch, Details (Information / Details / Numbers) and Refetch artwork. Audio and album art only, no video','Vocal / instrumental: Original, Instrumental (voice removed) or Vocals only, with a level slider. Works in real time and keeps playing with the screen off','Word-by-word lyrics from Better Lyrics, NetEase Cloud Music and LRCLIB, searched together with the best match picked. Shows which provider found them. Lyrics menu: Edit, Refetch, Translate, Lyrics sync, Search, Show translation, Player controls','Lyrics translation under every line with a free translator or your own AI key (OpenRouter, OpenAI, Groq or any OpenAI-compatible service), plus romanization for Korean, Japanese and Chinese','New Home shelves: Mixed for you, Forgotten favorites, Similar to your top artist, New releases and Top mixes. Listening Stats now has a period selector','Background play: the karaoke, EQ and pitch effects keep running when the app is minimised or the screen is off. New Vibration and Disable screenshots options, and Stats for nerds in Developer options'];
/* ---------- settings pages (only options that really work) ---------- */
SUB.player = () => { const s = S.set;
  return ogroup(tt('Background play'), `<p class="onote">${ic('info')} ${tt('Songs keep playing when you leave the app, lock the phone or turn the screen off, with controls on the lock screen, in the notification and on Bluetooth headsets.')}</p>${LN() ? `<p class="onote">${ic('info')} ${tt('If music or downloads stop with the screen off, set LUMA TUNE to “Unrestricted” in Android Settings › Apps › LUMA TUNE › Battery.')}</p>` : ''}`)
  + ogroup(tt('Queue'), otog('queue', 'resume', s.resume, tt('Persistent queue'), tt('Restore your last queue and position when the app starts')) + otog('play', 'resumePlay', s.resumePlay !== false, tt('Resume last song on open'), tt('Keep playing from where you left off when you open LUMA TUNE')) + otog('next', 'autoNext', s.autoNext, tt('Auto-play next song')) + otog('infinity', 'infinite', s.infinite, tt('Infinite autoplay'), tt('When the queue ends, keep playing similar songs')) + otog('shuffle', 'defShuffle', s.defShuffle, tt('Permanent shuffle mode'), tt('Keep shuffle enabled when you start a new song list')) + osel('repeat', 'defRepeat', s.defRepeat, [['off', t('off')], ['all', tt('Repeat all')], ['one', tt('Repeat one')]], tt('Default repeat')) + otog('next', 'skipOnErr', s.skipOnErr !== false, tt('Auto skip to next song when error occurs'), tt('Ensures continuous playback when a song cannot play')))
  + ogroup(tt('Audio'), orng('timer', 'crossfade', s.crossfade, 0, 12, 1, tt('Crossfade'), s.crossfade ? s.crossfade + ' s' : t('off'), tt('Overlap the next song while the current one fades out')) + otog('radio', 'gapless', s.gapless, tt('Gapless playback'), tt('Preloads the next song so it starts the instant the current one ends')) + otog('volume', 'normalize', s.normalize, tt('Audio normalization'), tt('Levels loud and quiet songs')) + otog('next', 'skipSilence', s.skipSilence, tt('Skip silence'), tt('Skips silent intros and outros found by analysis')) + orng('perf', 'speed', s.speed, .5, 2, .05, t('speed'), s.speed.toFixed(2) + '×') + orng('studio', 'bass', s.bass, 0, 12, 1, tt('Bass boost'), s.bass + ' dB') + osel('studio', 'eqPreset', '', [['', tt('Choose…')], ...Object.keys(EQ_PRESETS).map(n => [n, n])], tt('Equalizer preset')) + olink('studio', 'sub', 'studio', t('studio'), tt('10-band EQ, pitch, vocal tools, balance')))
  + ogroup(tt('Misc'), otog('volOff', 'pauseZero', !!s.pauseZero, tt('Pause when device volume is 0'), tt('Pause at zero volume and resume when you turn it back up')) + otog('download', 'autoDlLike', !!s.autoDlLike, tt('Auto download on like'), tt('Automatically download songs you like when the provider allows it')) + osel('next', 'media.seekStep', s.media.seekStep, [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], tt('Seek step'), tt('For lock-screen and headset seek buttons'), true))
  + ogroup(t('sleepTimer'), otog('note', 'sleepFinish', !!s.sleepFinish, tt('Finish current song'), tt('Do not cut off mid-track')) + otog('volume', 'sleepFade', s.sleepFade !== false, tt('Fade out'), tt('Last 10 seconds')) + olink('moon', 'sleepmenu', '', tt('Set sleep timer'), S.sleep ? (typeof S.sleep === 'number' ? tt('pauses at') + ' ' + new Date(S.sleep).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('endOfTrack')) : t('off'))); };
SUB.playback = SUB.player;
SUB.lyrics = () => { const L = S.set.lyr;
  return ogroup(tt('Providers'), otog('lyrics', 'lyr.auto', L.auto !== false, tt('Load lyrics automatically'), tt('Finds synced lyrics on LRCLIB when a song starts')) + otog('globe', 'lyr.lookup', L.lookup, tt('LRCLIB online lookup'), tt('Allow lyrics lookups on lrclib.net')) + otog('text', 'lyr.embedded', L.embedded, tt('Embedded lyrics'), tt('Read lyrics stored inside imported files')))
  + ogroup(tt('Display'), otog('lyrics', 'lyr.tapSeek', L.tapSeek !== false, tt('Change lyrics on click'), tt('Tap a line to jump there')) + otog('lyrics', 'lyr.autoScroll', L.autoScroll, t('autoScroll')) + otog('eye', 'lyr.blur', L.blur !== false, tt('Blur lyrics lines'), tt('Lines that are not being sung are softly blurred')) + otog('text', 'lyr.words', L.words, tt('Word-by-word highlighting'), tt('Only when the lyrics contain word timestamps')) + orng('text', 'lyr.size', L.size, 16, 44, 1, tt('Lyrics text size'), L.size + 'px') + osel('text', 'lyr.align', L.align, [['left', tt('Left')], ['center', tt('Centre')]], tt('Alignment')))
  + ogroup(tt('Lyrics sync offset'), orng('timer', 'lyr.offset', L.offset, -5, 5, .1, tt('Global sync offset'), (L.offset > 0 ? '+' : '') + (+L.offset).toFixed(1) + ' s', tt('Positive shows lines earlier')))
  + ogroup(tt('Cache'), `<button class="orow press" data-a="clearlyrics">${oicon('trash')}<span class="ot"><b>${tt('Clear lyrics cache')}</b><small>${tt('Forget lyrics that were found online (your own edits stay)')}</small></span></button>`); };
SUB.content = () => { const n = S.set.net;
  return ogroup(tt('Language'), `<label class="orow">${oicon('globe')}<span class="ot"><b>${t('language')}</b><small>${tt('Filipino covers the whole player; some admin screens stay in English.')}</small><select class="opill" id="langsel" aria-label="${t('language')}">${Object.entries(LANGS).map(([k, nm]) => `<option value="${k}" ${getLang() === k ? 'selected' : ''}>${nm}</option>`).join('')}</select></span></label>` + osel('home', 'startPage', S.set.startPage, [['home', t('home')], ['search', t('search')], ['library', t('library')]], tt('Start page')))
  + ogroup(tt('Luma Music Hub sources'), otog('note', 'net.audius', n.audius !== false, tt('Audius'), tt('Free, full-length songs from independent artists. Downloads only when the artist allows them.')) + otog('download', 'net.archive', n.archive !== false, tt('Internet Archive'), tt('Creative Commons and public-domain recordings, downloadable MP3s')) + otog('album', 'net.musicbrainz', n.musicbrainz !== false, tt('MusicBrainz albums'), tt('Album info and track lists, with covers from Cover Art Archive (information only, no audio)')) + osel('radio', 'net.prefer', n.prefer || 'audius', [['audius', 'Audius'], ['archive', 'Internet Archive']], tt('Preferred source'), tt('Shown first when the same song is on more than one provider')) + otog('offline', 'net.offlineOnly', n.offlineOnly, tt('Offline-only mode'), tt('Blocks streaming and every online lookup. Downloaded songs still play.')))
  + ogroup(tt('Matching'), otog('search', 'net.autoMatch', !!n.autoMatch, tt('Auto-match downloads'), tt('When a song can’t be downloaded, download an exact match from another provider automatically (same title, artist and length; never remixes, covers or live versions)')))
  + ogroup(tt('Search'), otog('lyrics', 'searchLyrics', S.set.searchLyrics, tt('Search inside lyrics'), tt('Library search also matches lyrics')) + otog('history', 'priv.keepSearches', S.set.priv.keepSearches, tt('Remember searches'))); };
SUB.internet = SUB.content;
SUB.privacy = SUB.behavior = () => { const p = S.set.priv;
  return ogroup(t('history'), otog('history', 'priv.pauseHistory', p.pauseHistory, tt('Pause history'), tt('Plays are not added to history or stats')) + `<label class="orow">${oicon('eye')}<span class="ot"><b>${tt('Incognito session')}</b><small>${tt('Until you close the app: no history, no search history, no scrobbles')}</small></span><input class="sw" type="checkbox" id="incog" ${S.incognito ? 'checked' : ''}></label>` + otog('search', 'priv.keepSearches', p.keepSearches, tt('Remember searches')) + olink('history', 'sub', 'history', tt('View history')))
  + ogroup(tt('Clear'), `<button class="orow press danger" data-a="clearhistory">${oicon('trash')}<span class="ot"><b>${tt('Clear history')}</b></span></button><button class="orow press danger" data-a="clearsearches">${oicon('trash')}<span class="ot"><b>${tt('Clear search history')}</b></span></button>`); };
SUB.notify = () => { const m = S.set.media; const ok = 'mediaSession' in navigator;
  return `<p class="onote">${ic('info')} ${ok ? tt('Title, artist and artwork appear on the lock screen, notification shade and headset controls.') : tt('This browser does not support lock-screen media controls.')}</p>` + ogroup('', otog('next', 'media.seekButtons', m.seekButtons, tt('Seek buttons'), tt('Show ± skip buttons on the lock screen / notification')) + osel('timer', 'media.seekStep', m.seekStep, [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']], tt('Seek step'), '', true) + otog('canvas', 'media.artwork', m.artwork, tt('Show artwork'))); };
SUB.canvas = () => { const s = S.set;
  return ogroup('', `<label class="orow">${oicon('canvas')}<span class="ot"><b>${tt('Player artwork')}</b><select class="opill" id="artstyle">${[['rounded', tt('Rounded')], ['square', tt('Square')], ['circle', tt('Circle')], ['vinyl', tt('Spinning vinyl')]].map(([v, n]) => `<option value="${v}" ${s.artStyle === v ? 'selected' : ''}>${n}</option>`).join('')}</select></span></label>` + `<label class="orow">${oicon('spark')}<span class="ot"><b>${tt('Artwork glow background in player')}</b></span><input class="sw" type="checkbox" data-tog="artBg" ${s.artBg ? 'checked' : ''}></label>` + otog('stats', 'vizOn', s.vizOn, tt('Visualizer'), tt('Frame rate is set in Performance mode')) + otog('palette', 'perf.animBg', s.perf.animBg, tt('Animated background'), tt('Soft moving colour blobs taken from the artwork'))); };


P.downloads = () => {
  const sort = S.dsort || 'added'; const list = [...S.tracks].sort((a, b) => sort === 'size' ? b.size - a.size : sort === 'name' ? a.title.localeCompare(b.title) : b.added - a.added); S.lists.dl = list;
  const total = S.tracks.reduce((a, x) => a + (x.size || 0), 0), broken = S.tracks.filter(x => x.broken).length; const sel = S.dsel || (S.dsel = new Set());
  return `<div class="panel set"><div class="row" style="justify-content:space-between"><b>${t('storage')}</b><span id="stor" class="tag">…</span></div><div class="bar" role="progressbar" aria-label="Storage used"><i id="stor-bar" style="width:0"></i></div>
<p class="mut">${S.tracks.length} songs · ${(total / 1048576).toFixed(1)} MB of music stored inside LUMA TUNE on this device. <span id="persist-state"></span></p>
<p class="mut"><b>Imported local files</b> are copies of audio you added from this device. Provider downloads are only saved when Audius or the Internet Archive allows it (no DRM bypass). Clearing browser data removes imported songs, so keep your originals.</p>
<div class="row"><button class="btn pri" data-a="import">＋ ${t('importAudio')}</button><button class="btn" data-a="persist">Keep storage (don't auto-clear)</button><button class="btn" data-a="backup">${t('exportBackup')}</button><button class="btn" data-a="restore">${t('importBackup')}</button></div></div>
<h2>Offline playlists</h2>${S.playlists.length ? `<div class="list">${S.playlists.map(p => { const l = plTracks(p); const sz = l.reduce((a, x) => a + (x.size || 0), 0); return `<div class="t" style="grid-template-columns:1fr auto"><div><b>${esc(p.name)}</b><small>${l.length}/${p.keys.length} songs on this device · ${(sz / 1048576).toFixed(1)} MB${p.offline ? ' · marked offline ✔' : ''}</small></div><div class="acts"><button class="btn sm" data-a="ploffline" data-id="${p.id}" aria-pressed="${!!p.offline}">${p.offline ? 'Unmark offline' : 'Mark offline'}</button><button class="btn sm danger" data-a="plfree" data-id="${p.id}">Delete its files</button></div></div>`; }).join('')}</div>` : `<p class="mut">No playlists yet.</p>`}<div class="row" style="margin-top:8px"><button class="btn sm" data-a="newofflinepl">＋ New offline playlist from selected</button></div>
<h2>${t('onDevice')} (${S.tracks.length})</h2><div class="row"><span class="mut">Sort:</span>${[['added', 'Newest'], ['size', 'Largest'], ['name', 'Name']].map(([v, n]) => `<button class="btn sm ${sort === v ? 'pri' : ''}" data-a="dsort" data-v="${v}" aria-pressed="${sort === v}">${n}</button>`).join('')}<button class="btn sm danger" data-a="delsel" ${sel.size ? '' : 'disabled'}>Delete selected (${sel.size})</button>${broken ? `<button class="btn sm danger" data-a="delbroken">Remove ${broken} damaged</button>` : ''}</div><br>
${S.tracks.length ? `<div class="list">${list.map((x, i) => `<div class="t ${x.broken ? 'broken' : ''}" style="grid-template-columns:28px 48px 1fr auto"><input type="checkbox" data-dsel="${x.id}" ${sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.title)}">${art(x)}<div data-a="play" data-c="dl" data-i="${i}" style="cursor:pointer;min-width:0"><b>${esc(x.title)}</b><small>${esc(x.artist)} · ${((x.size || 0) / 1048576).toFixed(1)} MB · ${fmt(x.duration)} · ${esc((x.format || x.mime || '').replace('audio/', '').toUpperCase())} · Imported file${x.broken ? ' · ⚠ damaged' : ''}</small></div><div class="acts"><button class="ib" data-a="del" data-id="${x.id}" aria-label="Delete ${esc(x.title)} from this device">🗑</button></div></div>`).join('')}</div>` : empty('Nothing stored yet.', importBtn())}`;
};
P.studio = () => { const s = S.set; const ps = eng.pitchSupported && flag('pitch_shift');
  return `<div class="panel set"><div class="row" style="justify-content:space-between"><b>${t('eq')}</b><select id="preset" style="width:auto" aria-label="EQ preset"><option value="">Custom</option>${Object.keys(EQ_PRESETS).map(n => `<option>${n}</option>`).join('')}${Object.keys(s.customEq).map(n => `<option value="c:${esc(n)}">★ ${esc(n)}</option>`).join('')}</select></div><div class="eq">${EQ_FREQS.map((f, i) => `<div><input type="range" min="-12" max="12" step="1" value="${s.eq[i]}" data-eq="${i}" aria-label="${f} Hz" aria-valuetext="${s.eq[i]} dB"><small>${f >= 1000 ? f / 1000 + 'k' : f}</small></div>`).join('')}</div><div class="row"><button class="btn sm" data-a="saveeq">Save as profile</button><button class="btn sm" data-a="reseteq">Reset</button>${Object.keys(s.customEq).length ? '<button class="btn sm" data-a="deleq">Delete a profile</button>' : ''}</div></div>
<div class="panel set" style="margin-top:14px"><label>Bass boost <input type="range" min="0" max="12" value="${s.bass}" data-set="bass" style="width:50%" aria-label="Bass boost"></label><label>Treble <input type="range" min="-8" max="8" value="${s.treble}" data-set="treble" style="width:50%" aria-label="Treble"></label><label>${t('speed')} <span id="spv">${s.speed.toFixed(2)}×</span><input type="range" min=".5" max="2" step=".05" value="${s.speed}" data-set="speed" style="width:45%" aria-label="${t('speed')}"></label><div class="row"><button class="btn sm" data-a="speed" data-v=".85">Slowed .85×</button><button class="btn sm" data-a="speed" data-v="1">Normal</button><button class="btn sm" data-a="speed" data-v="1.25">Sped up 1.25×</button></div><label><span>${t('keepPitch')}<small>Off = slowed / nightcore style (pitch follows speed)</small></span><input class="sw" type="checkbox" data-tog="keepPitch" ${s.keepPitch ? 'checked' : ''}></label></div>
<div class="panel set" style="margin-top:14px"><div class="row" style="justify-content:space-between"><b>${t('pitch')}</b><span class="tag" id="pitchv">${s.pitch > 0 ? '+' : ''}${s.pitch} st</span></div>${ps ? `<input type="range" min="-12" max="12" step=".5" value="${s.pitch}" data-set="pitch" aria-label="${t('pitch')}"><div class="row"><button class="btn sm" data-a="pitchstep" data-v="-1">−1</button><button class="btn sm" data-a="pitchstep" data-v="0">Reset</button><button class="btn sm" data-a="pitchstep" data-v="1">+1</button></div><label><span>Battery saver<small>Smaller analysis window: less CPU on older phones, slightly lower quality</small></span><input class="sw" type="checkbox" data-tog="pitchLite" ${s.pitchLite ? 'checked' : ''}></label><p class="mut" style="font-size:13px">${t('pitchHint')} Real-time phase-vocoder in an AudioWorklet; adds ~40 ms latency while active and is bypassed at 0.</p>` : `<p class="mut">${flag('pitch_shift') ? 'This browser does not support AudioWorklet, so independent pitch shifting is unavailable here.' : 'Disabled by the administrator.'}</p>`}</div>
<div class="panel set" style="margin-top:14px"><b>${t('vocalTools')}</b>${tabsHtml([['off', t('off')], ['instrumental', t('instrumental')], ['vocal', t('vocalOnly')]], s.vocal, 'vocal', 'Vocal tools')}<p class="mut" style="font-size:13px">Works in real time by cancelling or isolating the centre of a stereo mix. <b>Approximate — not AI stem separation</b>: results vary by song and some vocals remain. True stem separation (e.g. Demucs) needs a server; see README.</p></div>
<div class="panel set" style="margin-top:14px"><label><span>Volume normalization<small>Levels loud and quiet songs</small></span><input class="sw" type="checkbox" data-tog="normalize" ${s.normalize ? 'checked' : ''}></label><label><span>Mono output<small>Combine left and right</small></span><input class="sw" type="checkbox" data-tog="mono" ${s.mono ? 'checked' : ''}></label><label>Balance <span id="balv">${s.balance === 0 ? 'Centre' : s.balance < 0 ? 'L ' + Math.round(-s.balance * 100) : 'R ' + Math.round(s.balance * 100)}</span><input type="range" min="-1" max="1" step=".05" value="${s.balance}" data-set="balance" style="width:45%" aria-label="Stereo balance"></label><label>Crossfade <span id="cfv">${s.crossfade ? s.crossfade + 's' : t('off')}</span><input type="range" min="0" max="12" value="${s.crossfade}" data-set="crossfade" style="width:45%" aria-label="Crossfade seconds"></label><div id="outdev"></div></div>`; };
const QUICK = ['Play something', 'Pause', 'Next song', 'Recommend songs', 'Show my favorites', 'Organize my library', 'Open lyrics', 'Volume 50', 'What is playing'];
P.assistant = () => `<div class="panel set chat" id="chat" style="min-height:40vh" aria-live="polite">${S.chat.length ? S.chat.map(m => `<div class="msg ${m.me ? 'me' : ''}"><span>${esc(m.t)}</span></div>`).join('') : `<p class="mut">Hi, I'm LUMA. I work on your library and control the player — on your device, no internet needed.${cloudEnabled && S.user && flag('ai_assistant') ? ' Open questions go to the cloud AI when it is configured.' : ''} Say “help” to see everything I can do.</p>`}</div>
<div class="row quick" aria-label="Quick commands">${QUICK.map(x => `<button class="btn sm" data-a="say" data-v="${x}">${x}</button>`).join('')}</div>
<form class="row" id="chatf" style="margin-top:12px;flex-wrap:nowrap"><input type="text" id="chati" placeholder="Try “play Like That”, “play playlist Chill”, “pause”" autocomplete="off" aria-label="Message LUMA"><button class="btn pri">Send</button>${flag('voice_commands') ? '<button type="button" class="btn" data-a="voice" aria-label="Speak a command">🎙</button>' : ''}</form>`;
async function settingsAsync() {
  if (S.page !== 'settings' || S.sub !== 'account') return;
  // v4.4: owner setup lives in the Admin dashboard. Profile only shows it while NO owner exists yet (first-time setup); the server also returns nothing but owner_exists to non-owners.
  if (cloudEnabled) { const el = $('#owner-setup'); try { const st = await cloud.setupStatus(); if (el && st && st.owner_exists === false) { el.innerHTML = `<h2>${tt('Owner setup status')}</h2>${admin.setupPanel(st)}`; el.hidden = false; } } catch (e) { log('setup status', e?.message); } }
  if (!S.user) return;
  const sp = $('#sec-panel'); try { const f = await cloud.mfaFactors(); const totp = (f.totp || []).filter(x => x.status === 'verified'); const lvl = await cloud.aal().catch(() => null);
    if (sp) sp.innerHTML = totp.length ? `<p>Two-factor authentication: <span class="tag">ON (authenticator app)</span> ${lvl ? `<span class="tag">session ${esc(lvl.currentLevel)}</span>` : ''}</p>${lvl && lvl.currentLevel !== 'aal2' ? '<button class="btn sm pri" data-a="mfastep">Verify code for this session</button>' : ''}<button class="btn sm danger" data-a="mfaoff" data-id="${totp[0].id}">Turn off 2FA</button>` : `<p class="mut">Add a second step at sign-in with an authenticator app (Google Authenticator, Authy, 1Password…).</p><button class="btn sm pri" data-a="mfaon">Set up two-factor authentication</button>`;
  } catch (e) { if (sp) sp.innerHTML = `<p class="mut">Two-factor is unavailable: ${esc(e.message)}. Enable MFA (TOTP) in Supabase → Authentication.</p>`; }
  const dp = $('#dev-panel'); try { const d = await cloud.myDevices(S.user.id); const me = deviceId();
    if (dp) dp.innerHTML = d.length ? `<div class="list">${d.map(x => `<div class="t" style="grid-template-columns:1fr auto"><div><b>${esc(x.label || x.device_id)}${x.device_id === me ? ' <span class="tag">this device</span>' : ''}${x.revoked ? ' <span class="tag bad">revoked</span>' : ''}</b><small>${esc(x.platform || '')} · last seen ${new Date(x.last_seen).toLocaleString()}</small></div>${x.device_id !== me ? `<button class="btn sm ${x.revoked ? '' : 'danger'}" data-a="devrevoke" data-id="${esc(x.device_id)}" data-v="${x.revoked ? 0 : 1}">${x.revoked ? 'Allow' : 'Revoke'}</button>` : ''}</div>`).join('')}</div><small class="mut">A revoked device is signed out the next time it opens LUMA TUNE. Use “Sign out everywhere” for an immediate sign-out of every session.</small>` : '<p class="mut">No devices registered yet.</p>';
  } catch (e) { if (dp) dp.innerHTML = `<p class="mut">${esc(e.message)}</p>`; }
}

/* ---------- player (Now Playing + Apple-style lyrics), queue sheet, song sheet, AOD ---------- */
// v4.5: line-synced lyrics (LRCLIB) get estimated word timings spread across each line, so every line fills word by word like
// Apple Music. Real word timings (Enhanced LRC / Better Lyrics) are always used as they are.
function spreadWords(lines, dur) { for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (l.words?.length || !l.text) continue; const ws = l.text.split(/\s+/).filter(Boolean); if (!ws.length) continue;
  const next = lines[i + 1]?.t ?? (dur || l.t + 6); const span = Math.max(.4, Math.min(next - l.t - .15, ws.join(' ').length * .075 + .5)); const tot = ws.reduce((a, w) => a + w.length + 1, 0); let acc = 0;
  l.words = ws.map((w, k) => { const t = l.t + span * acc / tot; acc += w.length + 1; return { t, text: w + (k < ws.length - 1 ? ' ' : '') }; }); l.est = true; } return lines; }
// Lyrics always belong to ONE track (id): the view and the sync loop refuse lyrics whose id is not the song playing now.
function lyricsOf(tr) { const lines = parseLRC(tr.lyrics); if (lines.length) { if (!flag('word_lyrics') || !S.set.lyr.words) lines.forEach(l => delete l.words); else spreadWords(lines, tr.duration); return { id: tr.id, lines, synced: true, words: hasWordTiming(lines), est: lines.some(l => l.est) }; } return { id: tr.id, lines: String(tr.lyrics || '').split(/\r?\n/).filter(x => x.trim() && !/^\[[a-z]+:/i.test(x)).map(x => ({ t: 0, text: x })), synced: false, words: false }; }
const ppIcon = () => ic(eng.deck.paused ? 'play' : 'pause');
function seekHtml(thin) { const d = eng.deck, tr = cur(); const dur = d.duration || tr?.duration || 0, ct = d.currentTime || 0;
  return `<div class="seek ${thin ? 'thin' : 'xp'}"><input type="range" id="seek" min="0" max="${dur}" step=".1" value="${ct}" aria-label="${tt('Seek')}" style="--p:${dur ? ct / dur * 100 : 0}%"><div class="times"><span id="tcur">${fmt(ct)}</span><span id="tdur">${thin ? '-' + fmt(Math.max(0, dur - ct)) : fmt(dur)}</span></div></div>`; }
// Square album artwork is the player's visual for every source.
function heroArt(tr) { return art(tr, 'cover', true); }
// Player download control: downloaded ✓ / download (provider allows it) / find another version (provider does not).
function pDlBtn(tr) { const c = canon(tr); if (isDl(c)) return `<button class="sq press on" data-a="sact" data-v="undl" data-id="${tr.id}" aria-label="${tt('Downloaded')}">${ic('check')}</button>`; if (S.dlProg[tr.id] != null) return `<button class="sq press" data-a="dlcancel" data-id="${tr.id}" aria-label="${tt('Cancel download')}"><small data-dlp="${tr.id}">${S.dlProg[tr.id]}%</small></button>`; if (canDl(tr)) return `<button class="sq press" data-a="dl" data-id="${tr.id}" aria-label="${tt('Download')}">${ic('download')}</button>`; return tr.source === 'local' ? '' : `<button class="sq press" data-a="alts" data-id="${tr.id}" aria-label="${tt('Find a downloadable version')}">${ic('search')}</button>`; }
function renderPlayer(force = false) {
  const p = $('#player'), tr = cur(); if (!tr) { p.hidden = true; return; } if (p.hidden && !force) return; if (S.ptab === 'queue') S.ptab = 'song';
  const L = S.set.lyr; const cu = coverUrl(tr, true); const d = eng.deck; const vol = S.set.muted ? 0 : S.set.vol; const lyr = S.ptab === 'lyrics';
  const favBtn = cls => `<button class="${cls} press ${tr.favorite ? 'on' : ''}" data-a="fav" data-id="${tr.id}" aria-label="${t('favorite')}" aria-pressed="${!!tr.favorite}">${ic(tr.favorite ? 'heartFill' : 'heart')}</button>`;
  let h;
  if (lyr) { const Ly = lyricsOf(tr); S.lyr = Ly;
    h = `<div class="lyhead"><button class="handle" data-a="ptab" data-v="song" aria-label="${tt('Back to Now Playing')}"><i></i></button><div class="row nowrap">${art(tr, 'sm')}<div class="mq grow"><b><span>${esc(tr.title)}</span></b><small><button class="alink" data-a="artist" data-id="${tr.id}">${esc(tr.artist)}</button></small></div><button class="ib glass press" data-a="songsheet" data-id="${tr.id}" aria-label="${t('more')}">${ic('more')}</button></div></div>
<div class="lyrics ${L.align === 'left' ? 'left' : ''} ${L.blur !== false ? 'blur' : ''}" id="lyr" style="--lyr:${L.size}px" aria-label="${t('lyrics')}">${Ly.lines.length ? `<button class="achip press" data-a="filter-artist" data-v="${esc(tr.artist)}">${ic('queue')} ${esc(tr.artist)}</button>` + Ly.lines.map((l, i) => `<p data-a="seeklyric" data-i="${i}"><span class="lw">${l.words ? l.words.map((w, k) => `<span class="w" data-k="${k}">${esc(w.text)}</span>`).join('') : esc(l.text || '♪')}</span>${lyrExtra(tr, i)}</p>`).join('') : `<div class="empty">${S.lyrBusy === tr.id ? lyrSearchingHtml(tr) : `<p>${S.lyrTried.has(tr.key) ? tt('No lyrics found for this song.') : t('noLyrics')}</p><div class="row center"><button class="btn xs press" data-a="lyrrefetch">${ic('refresh')} ${tt('Refetch')}</button><button class="btn xs press" data-a="lyrsearch">${ic('search')} ${t('search')}</button><button class="btn xs press" data-a="editlyrics">${ic('edit')} ${t('edit')}</button></div>`}</div>`}</div>
<div class="lytools"><small class="mut lsrc">${Ly.lines.length ? (Ly.words && !Ly.est ? '✔ ' + t('wordSynced') : Ly.synced ? tt('Line-synced lyrics') + (Ly.est ? ' · ' + tt('estimated word timing') : '') : t('plainLyrics')) + (tr.lyrSrc ? ' · ' + tt('Source') + ': ' + esc(tr.lyrSrc) : '') + lyrXNote(tr) : ''}</small><div class="row center nowrap">${karaokeBtn('btn xs')}<button class="btn xs press ${S.set.lyr.trans ? 'on' : ''}" data-a="lyrtrans" aria-label="${tt('Translate')}">${ic('translate')} ${tt('Translate')}</button><button class="btn xs press" data-a="lyrmenu" aria-label="${tt('Lyrics menu')}">${ic('more')}</button>${S.lyrFs ? `<button class="btn xs press" data-a="lyrfs" aria-pressed="true">${t('exitFullscreen')}</button>` : ''}</div></div>
${seekHtml(true)}<div class="tr plain"><button class="ib flat lg press" data-a="prev" aria-label="${t('previous')}">${ic('prev')}</button><button class="ib flat xl press" id="pp" data-a="toggle" aria-label="${d.paused ? t('play') : tt('Pause')}">${ppIcon()}</button><button class="ib flat lg press" data-a="next" aria-label="${t('next')}">${ic('next')}</button></div>
<div class="vrow"><button class="ib flat press" data-a="mute" aria-label="${S.set.muted ? tt('Unmute') : tt('Mute')}" aria-pressed="${!!S.set.muted}">${ic('volOff')}</button><input type="range" min="0" max="1" step=".01" value="${vol}" data-set="vol" aria-label="${t('volume')}" style="--p:${vol * 100}%"><button class="ib flat press" data-a="volmax" aria-label="${tt('Maximum volume')}">${ic('volMax')}</button></div>
<div class="lyfoot"><button class="ib glass on press" data-a="ptab" data-v="song" aria-label="${tt('Hide lyrics')}" aria-pressed="true">${ic('lyrics')}</button><button class="ib flat press" data-a="ptab" data-v="queue" aria-label="${t('queue')}">${ic('queue')}</button></div>`;
  } else {
    h = `<div class="phead"><button class="ib flat press" data-a="closeplayer" aria-label="${tt('Close player')}">${ic('down')}</button><div class="ptitle"><b>${tt('Now Playing')}</b><small>${esc(S.srcName || tt('Your library'))}</small></div><button class="ib flat press" data-a="songsheet" data-id="${tr.id}" aria-label="${t('more')}">${ic('more')}</button></div>
<div class="cover-wrap art-${S.set.artStyle} ${!d.paused ? 'spin' : ''}">${heroArt(tr)}</div>${S.set.vizOn && S.set.perf.vizFps ? `<div class="viz" aria-hidden="true">${'<i></i>'.repeat(32)}</div>` : ''}
<div class="pmeta"><div class="mq grow"><h2><span>${esc(tr.title)}</span></h2><p><button class="alink" data-a="artist" data-id="${tr.id}">${esc(tr.artist)}</button></p></div><div class="pacts">${pDlBtn(tr)}<button class="sq press" data-a="share" data-id="${tr.id}" aria-label="${tt('Share')}">${ic('share')}</button>${favBtn('sq')}<button class="sq press" data-a="songsheet" data-id="${tr.id}" aria-label="${t('more')}">${ic('more')}</button></div></div>
${seekHtml(false)}
<div class="tr"><button class="sq press ${S.shuffle ? 'on' : ''}" data-a="shuffle" aria-label="${t('shuffle')}" aria-pressed="${S.shuffle}">${ic('shuffle')}</button><button class="sq press" data-a="prev" aria-label="${t('previous')}">${ic('prev')}</button><button class="bigpp press" id="pp" data-a="toggle" aria-label="${d.paused ? t('play') : tt('Pause')}">${ppIcon()}</button><button class="sq press" data-a="next" aria-label="${t('next')}">${ic('next')}</button><button class="sq press ${S.repeat !== 'off' ? 'on' : ''}" data-a="repeat" aria-label="${t('repeat')}: ${S.repeat}" aria-pressed="${S.repeat !== 'off'}">${ic(S.repeat === 'one' ? 'repeat1' : 'repeat')}</button></div>
<div class="psrc mut">${srcTag(tr)}${esc(tr.source === 'archive' ? 'Internet Archive' + (tr.license ? ' · CC' : '') : tr.source === 'audius' ? 'Audius' : tr.source === 'local' ? tt('On this device') : '')}${isDl(canon(tr)) ? ' · ' + tt('Offline') : ''}</div>${nerdHtml(tr)}<div class="pbottom"><button class="pillb press" data-a="ptab" data-v="queue">${ic('queue')} ${t('queue')}</button><button class="sq press ${S.sleep ? 'on' : ''}" data-a="sleepmenu" aria-label="${t('sleepTimer')}${S.sleep ? ': ' + tt('Active') : ''}">${ic('moon')}</button>${karaokeBtn('sq')}<button class="pillb press" data-a="ptab" data-v="lyrics">${ic('lyrics')} ${t('lyrics')}</button></div>`;
  }
  p.innerHTML = `<div class="pbg ${lyr ? 'lyrbg' : ''}" ${S.set.artBg && cu ? `style="background-image:url('${cu}')"` : ''}></div><div class="pin">${h}</div>`;
  p.classList.toggle('lyrmode', lyr); p.classList.toggle('lyrfs', S.lyrFs && lyr); p.hidden = false;
  const sk = $('#seek'); if (sk) { sk.oninput = () => { sk.dragging = true; $('#tcur').textContent = fmt(sk.value); sk.style.setProperty('--p', (sk.max ? sk.value / sk.max * 100 : 0) + '%'); }; sk.onchange = () => { eng.seek(+sk.value); sk.dragging = false; }; }
  marquee(p); lastLine = -1; lastWord = -1; if (lyr) syncLyrics(true);
}
function marquee(root) { requestAnimationFrame(() => root.querySelectorAll('.mq h2, .mq b, .mini .meta b').forEach(el => { const s = el.querySelector('span'); if (!s) return; const over = s.scrollWidth - el.clientWidth; el.classList.toggle('run', over > 4); el.style.setProperty('--mq', -over - 24 + 'px'); })); }
let lastLine = -1, lastWord = -1, rafOn = false;
// v4.5: smooth playback clock. The media element reports its time in coarse steps (~4 per second), so between reports the clock
// runs on performance.now() (at the current speed) and snaps back whenever a new value arrives or a seek happens.
const LC = { raw: -1, at: 0, deck: null };
function lyrClock() { const d = eng.deck, raw = +d.currentTime || 0, nowP = performance.now();
  if (d !== LC.deck || raw !== LC.raw || d.paused) { LC.deck = d; LC.raw = raw; LC.at = nowP; return raw; }
  const est = raw + (nowP - LC.at) / 1000 * (d.playbackRate || 1); return est - raw > 1.2 ? raw : est; }
function syncLyrics(force) {
  if (S.ptab !== 'lyrics' || !S.lyr?.synced || $('#player').hidden) return; if (S.lyr.id !== cur()?.id) { S.lyr = null; renderPlayer(); return; } const now = lyrClock() + (+S.set.lyr.offset || 0) + (+cur()?.lyrOff || 0); const i = activeLine(S.lyr.lines, now);
  if (i !== lastLine || force) { lastLine = i; lastWord = -1; $$('#lyr p').forEach((p, k) => { p.classList.toggle('on', k === i); p.classList.toggle('past', k < i); p.querySelectorAll('.w').forEach(w => { w.classList.remove('sung', 'cur'); w.style.removeProperty('--wp'); }); }); if (S.set.lyr.autoScroll && i >= 0 && !S.lyrUserScroll) { const box = $('#lyr'), el = $$('#lyr p')[i]; if (box && el) box.scrollTo({ top: Math.max(0, el.offsetTop - box.clientHeight * .36), behavior: document.documentElement.classList.contains('reduce-motion') ? 'auto' : 'smooth' }); } }
  const line = S.lyr.lines[i]; if (line?.words) { const w = activeWord(line, now); const ws = $$('#lyr p')[i]?.querySelectorAll('.w') || [];
    if (w !== lastWord) { lastWord = w; ws.forEach((e, k) => { e.classList.toggle('sung', k < w); e.classList.toggle('cur', k === w); if (k !== w) e.style.removeProperty('--wp'); }); }
    if (w >= 0 && ws[w]) { const a = line.words[w].t, b = line.words[w + 1]?.t ?? (S.lyr.lines[i + 1]?.t ?? a + .8); ws[w].style.setProperty('--wp', Math.round(Math.min(1, Math.max(0, (now - a) / Math.max(.08, Math.min(b - a, 2.5)))) * 100) + '%'); } }
  if (!rafOn && !eng.deck.paused && !document.hidden) { rafOn = true; const lite = S.set.perf?.preset === 'battery'; requestAnimationFrame(() => setTimeout(() => { rafOn = false; syncLyrics(); }, lite ? 50 : 0)); }
}
const openPlayer = tab => { if (!cur()) return toast(tt('Play a song first')); if (tab === 'queue') { if ($('#player').hidden) { S.ptab = 'song'; renderPlayer(true); pushLayer('player'); } return openQueue(); } S.ptab = tab || S.ptab; lastLine = -1; const wasHidden = $('#player').hidden; renderPlayer(true); if (wasHidden) pushLayer('player'); };
const closePlayer = () => { $('#player').hidden = true; S.lyrFs = false; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => { }); };

/* ---------- bottom sheets ---------- */
function openSheet(html, kind, label) { const s = $('#sheet'); if (s.hidden) { S.sheetFocus = document.activeElement; pushLayer('sheet'); }
  s.className = 'bsheet ' + kind; s.innerHTML = `<div class="sbg" data-a="closesheet"></div><div class="spanel glass" role="dialog" aria-modal="true" aria-label="${esc(label)}"><button class="handle" data-a="closesheet" aria-label="${t('close')}"><i></i></button><div class="sbody">${html}</div></div>`; s.hidden = false; S.sheet = kind; marquee(s); s.querySelector('.sbody button, .sbody input:not([type=range])')?.focus({ preventScroll: true }); }
function closeSheet() { const s = $('#sheet'); if (s.hidden) return; s.hidden = true; s.innerHTML = ''; S.sheet = null; S.sheetFocus?.focus?.(); }
const totalDur = l => l.reduce((a, x) => a + (x.duration || 0), 0);
function autoplaySugg(n = 8) { const c = cur(); if (!c) return []; return similarTracks(c, S.tracks, S.history, { n, exclude: S.queue.map(x => x.id), filter: S.cfilter || 'all', userMoods: S.set.moods }); }
function queueHtml() { const q = S.queue, c = cur(), d = eng.deck, lock = !!S.qlock; const sugg = autoplaySugg(); S.lists.auto = sugg;
  return `<div class="qtop"><div class="grow"><h2>${t('queue')}</h2><small>${esc(S.srcName || tt('Your library'))}</small><small class="mut" id="qcount">${tt('{n} songs', { n: q.length })} · ${fmtLong(totalDur(q))}</small></div><button class="ib flat press ${lock ? 'on' : ''}" data-a="qlock" aria-pressed="${lock}" aria-label="${lock ? tt('Unlock queue') : tt('Lock queue')}">${ic(lock ? 'lock' : 'unlock')}</button><button class="ib flat press" data-a="qmenu" aria-label="${tt('Queue options')}">${ic('vmore')}</button></div>
<div class="qtog"><button class="tp press ${S.shuffle ? 'on' : ''}" data-a="shuffle" aria-pressed="${S.shuffle}" aria-label="${t('shuffle')}">${ic('shuffle')}</button><button class="tp press ${S.repeat !== 'off' ? 'on' : ''}" data-a="repeat" aria-pressed="${S.repeat !== 'off'}" aria-label="${t('repeat')}: ${S.repeat}">${ic(S.repeat === 'one' ? 'repeat1' : 'repeat')}</button><button class="tp press ${S.set.infinite ? 'on' : ''}" data-a="infinite" aria-pressed="${!!S.set.infinite}" aria-label="${tt('Infinite autoplay')}">${ic('infinity')}</button></div>
<div class="list queue ${lock ? 'locked' : ''}" id="qlist" role="list">${q.map((x, i) => i === S.qi ? `<div class="qrow qnow" role="listitem" data-qi="${i}">${art(x)}<div class="grow"><span class="state">${ic(d.paused ? 'pause' : 'play')} ${d.paused ? tt('Paused') : tt('Playing')}</span><b>${esc(x.title)}</b><small>${esc(x.artist)} • ${fmt(x.duration)}</small></div>${x.source === 'local' ? `<button class="ib flat press" data-a="fav" data-id="${x.id}" aria-label="${t('favorite')}" aria-pressed="${!!x.favorite}">${ic(x.favorite ? 'heartFill' : 'heart')}</button>` : ''}<button class="ib flat press" data-a="qrowmenu" data-i="${i}" aria-label="${t('more')}">${ic('vmore')}</button></div>`
    : `<div class="t qrow" role="listitem" data-qi="${i}"><button class="qh" data-qh="${i}" aria-label="${tt('Drag to reorder')} ${esc(x.title)}" ${lock ? 'disabled' : ''}>${ic('drag')}</button>${art(x)}<div data-a="jump" data-i="${i}" class="grow qtxt"><b>${esc(x.title)}</b><small>${esc(x.artist)} • ${fmt(x.duration)}</small></div><button class="ib flat press" data-a="qrowmenu" data-i="${i}" aria-label="${t('more')}">${ic('vmore')}</button></div>`).join('')}</div>
<div class="contp"><b>${tt('Continue Playing')}</b><small>${S.set.infinite ? tt('Autoplaying similar music') : tt('Similar music from your library (turn on ∞ to autoplay)')}</small><div class="chips">${[['all', tt('All')], ['popular', tt('Popular')], ['familiar', tt('Familiar')], ['deep', tt('Deep cuts')]].map(([v, n]) => chip(v, n, (S.cfilter || 'all') === v, 'cfilter')).join('')}</div>
${sugg.length ? `<div class="list">${sugg.map((x, i) => `<button class="t press" data-a="addauto" data-i="${i}">${art(x)}<div><b>${esc(x.title)}</b><small>${esc(x.artist)} • ${fmt(x.duration)}</small></div>${ic('plus')}</button>`).join('')}</div>` : `<p class="mut sm">${tt('No similar songs for this filter.')}</p>`}</div>`; }
function openQueue() { openSheet(queueHtml(), 'qsheet', t('queue')); }
const refreshQueue = () => { if (S.sheet === 'qsheet') { const b = $('#sheet .sbody'); const st = b.scrollTop; b.innerHTML = queueHtml(); b.scrollTop = st; } };
function songSheetHtml(x) { const isCur = cur()?.id === x.id; const pinned = (S.set.pins || []).includes(x.key); const vol = S.set.muted ? 0 : S.set.vol;
  const g = (v, icon, label, on = false) => `<button class="gact press ${on ? 'on' : ''}" data-a="sact" data-v="${v}" data-id="${x.id}" ${on ? 'aria-pressed="true"' : ''}><span class="sqi">${ic(icon)}</span><small>${label}</small></button>`;
  return `<div class="npcard glass">${art(x, 'scallop', true)}<div class="grow mq"><b><span>${esc(x.title)}</span></b><span class="sa">${esc(x.artist)}</span><small class="mut">${esc(x.album || '')}${isDl(canon(x)) ? ' · ' + tt('Offline') : ''}</small></div></div>
${isCur ? `<div class="volcard glass"><div class="row sp"><span class="row nowrap"><span class="sqi acc">${ic('volume')}</span><b>${t('volume')}</b></span><b class="acc-t" id="volpct">${Math.round(vol * 100)}%</b></div><input type="range" class="thick" min="0" max="1" step=".01" value="${vol}" data-set="vol" aria-label="${t('volume')}" style="--p:${vol * 100}%"></div>` : ''}
${isDl(canon(x)) ? `<button class="dlbig done press" data-a="sact" data-v="undl" data-id="${x.id}">${ic('check')}<span><b>${tt('Downloaded')}</b><small>${tt('Plays offline · tap to remove')}</small></span></button>` : canDl(x) ? `<button class="dlbig press" data-a="sact" data-v="dl" data-id="${x.id}">${ic('download')}<span><b>${S.dlProg[x.id] != null ? S.dlProg[x.id] + '%' : tt('Download')}</b><small>${x.source === 'archive' ? tt('Creative Commons MP3 from Internet Archive, for offline listening') : tt('The artist allows downloads of this song on Audius')}</small></span></button>` : x.source !== 'local' ? `<div class="dlbig off" role="note">${ic('offline')}<span><b>${isRetired(x) ? tt('This source is no longer supported') : tt('Not downloadable from this source')}</b><small>${tt('LUMA TUNE only downloads what the provider allows. Other providers may have the same song.')}</small><button class="btn xs press" data-a="alts" data-id="${x.id}">${tt('Find a downloadable version')}</button></span></div>` : ''}
<div class="ggrid">${isCur ? '' : g('next', 'plAdd', tt('Play next')) + g('queue', 'queue', tt('Add to queue'))}${g('radio', 'radio', tt('Start radio'))}${g('pl', 'plAdd', tt('Add to playlist')) + g('pin', pinned ? 'pinFill' : 'pin', pinned ? tt('Unpin from speed dial') : tt('Pin to speed dial'), pinned) + (x.source === 'local' ? g('link', 'link', tt('Copy link')) : '')}${isOnline(x) || isRetired(x) ? g('alts', 'search', tt('Other versions')) : ''}${x.link && !isRetired(x) ? g('open', 'link', x.source === 'archive' ? tt('Open on Internet Archive') : tt('Open on Audius')) : ''}${g('share', 'share', tt('Share'))}${isCur ? g('aod', 'aod', tt('AOD Mode'), !!S.aod) : ''}${g('mood', 'mood', tt('Set mood')) + g('lyr', 'lyrics', t('lyrics'))}</div>
${soundGroup(x, isCur)}<h3 class="grp acc-t">${tt('Go to')}</h3><div class="lgroup">${[['artist', 'artist', tt('View artist')], ['album', 'album', tt('View album')], ['info', 'info', tt('Details')]].map(([v, i, n]) => `<button class="lrow press" data-a="sact" data-v="${v}" data-id="${x.id}"><span class="isq">${ic(i)}</span><span class="lt"><b>${n}</b></span>${ic('chev', 'chev')}</button>`).join('')}${S.tracks.some(y => y.id === x.id) ? `<button class="lrow press danger" data-a="sact" data-v="del" data-id="${x.id}"><span class="isq">${ic('trash')}</span><span class="lt"><b>${x.source === 'local' ? tt('Remove from this device') : tt('Remove from library')}</b></span></button>` : ''}</div>`; }
const openSongSheet = x => { S.sheetId = x.id; openSheet(songSheetHtml(x), 'ssheet', x.title); };
const deepLink = x => location.href.split('#')[0] + '#song=' + encodeURIComponent(x.id);
async function copyText(s) { try { await navigator.clipboard.writeText(s); return true; } catch { const ta = document.createElement('textarea'); ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { } ta.remove(); S.lastCopied = s; return ok; } }
async function shareTrack(x) { const url = deepLink(x), text = `${x.title} — ${x.artist}`; S.lastCopied = url;
  if (navigator.share) { try { await navigator.share({ title: x.title, text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  await copyText(`${text} ${url}`); toast(tt('Link copied (it opens this song in LUMA TUNE on this device)')); }
function startRadio(seed) { const l = similarTracks(seed, S.tracks, S.history, { n: 30, userMoods: S.set.moods }); playList([seed, ...l], 0, { source: tt('Radio') + ' · ' + seed.title }); toast(tt('Radio: {n} similar songs queued', { n: l.length })); }
function details(x) { const kbps = x.size && x.duration ? Math.round(x.size * 8 / x.duration / 1000) : null; const c = counts().get(x.key);
  openModal(`<h2 class="mh">${esc(x.title)}</h2><table>${[[tt('Artist'), esc(x.artist)], [tt('Album'), esc(x.album)], [tt('Genre'), esc(x.genre || '—')], [tt('Year'), esc(x.year || '—')], [tt('File name'), esc(x.name || '—')], [tt('Format'), esc((x.format || x.mime || '').toUpperCase())], [tt('Bitrate'), kbps ? '≈ ' + kbps + ' kbps' : '—'], [tt('Duration'), fmt(x.duration)], [tt('Size'), ((x.size || 0) / 1048576).toFixed(2) + ' MB'], [tt('Play count'), c?.n || 0], [tt('Date added'), x.added ? new Date(x.added).toLocaleString() : '—'], [tt('Tempo / energy'), x.an ? `${x.an.bpm || '—'} BPM · ${Math.round(x.an.energy * 100)}%` : tt('Not analysed yet')], [tt('Moods'), [...moodsOf(x, S.set.moods)].map(m => tt(MOOD_LABEL[m])).join(', ') || '—']].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: tt('Details') }); }
function moodPicker(x) { const own = S.set.moods?.[x.key] || [];
  openModal(`<h2 class="mh">${tt('Set mood')}</h2><p class="mut sm">${tt('Your choice replaces the automatic estimate for this song.')}</p><div class="chips wrap">${MOODS.map(m => `<label class="chip"><input type="checkbox" data-moodpick="${m}" ${own.includes(m) ? 'checked' : ''}> ${tt(MOOD_LABEL[m])}</label>`).join('')}</div><div class="row"><button class="btn pri" data-a="savemood" data-id="${x.id}">${t('save')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button></div>`, { label: tt('Set mood') }); }

/* ---------- AOD (always-on display) ---------- */
async function aodOn() { if (S.aod) return; S.aod = true; const a = $('#aod'); a.hidden = false; drawAod(); S.aodT = setInterval(drawAod, 1000); await wakeLock(); closeSheet(); }
function aodOff() { if (!S.aod) return; S.aod = false; $('#aod').hidden = true; clearInterval(S.aodT); try { S.wake?.release?.(); } catch { } S.wake = null; }
async function wakeLock() { try { if (S.aod && navigator.wakeLock && !document.hidden) { S.wake = await navigator.wakeLock.request('screen'); S.wake.addEventListener?.('release', () => { S.wake = null; }); } } catch { S.wake = null; } }
function drawAod() { const a = $('#aod'), x = cur(), d = new Date(); const shift = d.getMinutes() % 5; // gentle position shift against burn-in
  a.innerHTML = `<div class="aodin" style="transform:translate(${(shift - 2) * 6}px,${(shift % 3 - 1) * 10}px)"><div class="clock">${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div><div class="date">${d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div>${x ? `<div class="aodnp">${art(x, 'sm')}<div><b>${esc(x.title)}</b><small>${esc(x.artist)} · ${eng.deck.paused ? tt('Paused') : tt('Playing')}</small></div></div>` : ''}<small class="hint">${tt('Tap anywhere to exit')}${S.wake ? '' : ' · ' + tt('screen may sleep (wake lock unavailable)')}</small></div>`; }

/* ---------- ⋯ menu ---------- */
function menuHtml() { const name = S.profile?.display_name || (S.user ? S.user.email : tt('Local Mode')); const unread = S.notifs.filter(n => !n.read_at).length;
  const it = (a, v, icon, label, extra = '') => `<button role="menuitem" class="mi press" data-a="${a}" data-v="${v}">${ic(icon)}<span>${label}</span>${extra}</button>`;
  return `<button role="menuitem" class="mprof press" data-a="menugo" data-v="settings/account"><span class="av sm">${esc((name || 'L')[0].toUpperCase())}</span><span class="grow"><b>${esc(name)}</b><small>${S.user ? esc(syncLabel()) : tt('Everything stays on this device')}</small></span>${ic('chev')}</button>
${it('menugo', 'library/recent', 'newrel', tt('New releases'))}${it('bell', '', 'news', tt('News'), unread || S.anns.length ? `<i class="dot" aria-label="${tt('unread')}"></i>` : '')}${it('menugo', 'history', 'history', t('history'))}${it('menugo', 'stats', 'stats', tt('Listening Stats'))}${it('menugo', 'studio', 'studio', t('studio'))}${it('menugo', 'assistant', 'assistant', t('assistant'))}${isAdmin() ? it('menugo', 'admin', 'admin', isOwner() ? 'Master Admin' : t('admin')) : ''}${it('menugo', 'settings', 'settings', t('settings'))}`; }
function toggleMenu(open = $('#menu').hidden) { const m = $('#menu'), b = $('#more'); if (open) { m.innerHTML = menuHtml(); m.hidden = false; b.setAttribute('aria-expanded', 'true'); m.querySelector('button')?.focus(); } else { m.hidden = true; b.setAttribute('aria-expanded', 'false'); } }

// Back button (Android / browser): opening the player or a dialog adds a history entry; Back closes it instead of leaving the app.
function pushLayer(kind) { try { history.pushState({ layer: kind }, '', location.href); } catch { } }
window.addEventListener('popstate', () => { if (!$('#modal').hidden) { closeModal(); return; } if (!$('#sheet').hidden) { closeSheet(); return; } if (!$('#player').hidden) { closePlayer(); return; } const p = location.hash.slice(1); if (parseDeepLink(location.hash)) { handleDeepLink(); return; } if (p && p.split('/')[0] !== S.page && PAGES.has(p.split('/')[0])) go(p); });
// Drag-and-drop queue editing with pointer events (mouse, touch and pen)
let drag = null, swipe = null, sdrag = null;
document.addEventListener('pointerdown', e => {
  const hd = e.target.closest('.spanel > .handle'); if (hd) { sdrag = { y: e.clientY, el: hd.parentElement, dy: 0 }; return; }
  const h = e.target.closest('[data-qh]'); if (h) { if (S.qlock) return; e.preventDefault(); drag = { from: +h.dataset.qh, to: +h.dataset.qh }; h.setPointerCapture?.(e.pointerId); h.closest('.qrow')?.classList.add('dragging'); return; }
  const row = e.target.closest('#qlist .qrow:not(.qnow)'); if (row && !S.qlock && !e.target.closest('button')) swipe = { x: e.clientX, y: e.clientY, row, i: +row.dataset.qi, dx: 0 };
});
document.addEventListener('pointermove', e => {
  if (sdrag) { sdrag.dy = Math.max(0, e.clientY - sdrag.y); sdrag.el.style.transform = `translateY(${sdrag.dy}px)`; return; }
  if (swipe) { swipe.dx = e.clientX - swipe.x; if (Math.abs(e.clientY - swipe.y) > 30 && Math.abs(swipe.dx) < 30) { swipe.row.style.transform = ''; swipe = null; return; } swipe.row.style.transform = `translateX(${swipe.dx}px)`; swipe.row.style.opacity = String(1 - Math.min(.7, Math.abs(swipe.dx) / 260)); return; }
  if (!drag) return; const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('.qrow'); $$('.qrow.drop').forEach(r => r.classList.remove('drop')); if (row) { drag.to = +row.dataset.qi; row.classList.add('drop'); } });
document.addEventListener('pointerup', () => {
  if (sdrag) { const { dy, el } = sdrag; sdrag = null; el.style.transform = ''; if (dy > 110) { if (history.state?.layer === 'sheet') history.back(); else closeSheet(); } return; }
  if (swipe) { const { dx, row, i } = swipe; swipe = null; if (Math.abs(dx) > 90) { removeFromQueue(i); } else { row.style.transform = ''; row.style.opacity = ''; } return; }
  if (!drag) return; const { from, to } = drag; drag = null; $$('.qrow').forEach(r => r.classList.remove('drop', 'dragging')); moveQueue(from, to); });
document.addEventListener('pointercancel', () => { drag = null; if (swipe) { swipe.row.style.transform = ''; swipe.row.style.opacity = ''; } swipe = null; if (sdrag) sdrag.el.style.transform = ''; sdrag = null; $$('.qrow').forEach(r => r.classList.remove('drop', 'dragging')); });
function removeFromQueue(i) { if (S.qlock) return toast(tt('The queue is locked')); if (i === S.qi) return toast(tt('That is the song playing now')); const [x] = S.queue.splice(i, 1); if (i < S.qi) S.qi--; saveSession(); refreshQueue(); toast(tt('Removed “{t}” from the queue', { t: x?.title || '' })); }

/* ---------- v4.1 runtime: theme/performance, dynamic colour, analysis cache, ListenBrainz, debug ---------- */
const dbg = []; const log = (...a) => { dbg.push(new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })()).join(' ')); if (dbg.length > 400) dbg.shift(); };
['warn', 'error'].forEach(k => { const o = console[k].bind(console); console[k] = (...a) => { log(k.toUpperCase(), ...a.map(x => x?.message || String(x))); o(...a); }; });
let dynAccent = null;
// v4.3: Black Liquid Glass is the new default. Only values that were never chosen by the user (no sync timestamp) and still equal the
// v4.2 defaults are moved; a purple / dark theme someone picked on purpose stays.
function migrateLook() { const s = S.set, ts = s.setTs || {}; if (s.v43look) return; s.v43look = true;
  if (!ts.accent && String(s.accent).toLowerCase() === LEGACY_ACCENT) s.accent = DEFAULTS.accent; if (!ts.theme && s.theme === 'dark') s.theme = DEFAULTS.theme; if (!ts.dynColor && s.dynColor === true) s.dynColor = false; }
function applyTheme() {
  migrateLook();
  const r = document.documentElement, s = S.set, p = s.perf; const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  r.dataset.theme = s.theme === 'system' ? (matchMedia('(prefers-color-scheme:light)').matches ? 'light' : 'dark') : s.theme;
  const ac = (s.dynColor && dynAccent) || s.accent; r.style.setProperty('--ac', ac); r.style.setProperty('--ac2', `color-mix(in srgb,${ac} 55%,#fff)`); r.style.setProperty('--on-ac', onColor(ac));
  r.style.setProperty('--blur', (p.glass ? p.blur : 0) + 'px'); r.style.setProperty('--glass-a', (s.glass / 100).toFixed(2)); r.style.setProperty('--fs', Math.round(s.fontSize * (s.largeText ? 1.12 : 1)) + '%');
  r.dataset.corners = s.corners; r.dataset.nav = s.navLabels ? 'labels' : 'icons';
  const pc = perfClasses(p, rm || s.reduceMotion); [...r.classList].filter(c => c.startsWith('perf-')).forEach(c => r.classList.remove(c)); pc.filter(c => c.startsWith('perf-')).forEach(c => r.classList.add(c));
  ['no-glass', 'reduce-motion', 'no-anim-bg', 'no-viz'].forEach(c => r.classList.toggle(c, pc.includes(c)));
  r.classList.toggle('large-text', !!s.largeText); r.classList.toggle('high-contrast', !!s.highContrast);
  document.body.classList.toggle('wall', !!s.wall); if (s.wall) r.style.setProperty('--wall', `url(${s.wall})`);
  eng.unloadPitch = p.pitchUnload; if (!eng.ctx) eng.latencyHint = p.latency;
  if (window.Capacitor?.isNativePlatform?.()) nativeStatusBar();
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(r).getPropertyValue('--bg').trim() || '#050507';
}
const loadImg = u => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
async function colorOf(x) { if (x.color) return x.color; const u = coverUrl(x); if (!u) return null; try { const img = await loadImg(u); const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32); x.color = dominantColor(g.getImageData(0, 0, 32, 32).data); return x.color; } catch { return null; } }
async function updateDynColor() { const x = cur(); dynAccent = S.set.dynColor && x ? await colorOf(x) : null; applyTheme(); }

/* analysis + derived-data cache (never audio) */
const analyzing = new Set();
async function makeThumb(blob, px) { const img = await loadImg(URL.createObjectURL(blob)); const k = Math.min(1, px / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k)); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(img.src); return new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', .82)); }
async function loadCache() { const all = await store.cacheAll().catch(() => ({})); S.cacheKeys = new Set(Object.keys(all)); for (const x of S.tracks) { const v = all[x.key]; if (!v) continue; if (v.an) x.an = v.an; if (v.color) x.color = v.color; if (v.thumb) x.thumb = v.thumb; } }
async function analyzeTrack(x, force = false) {
  if (!x || x.source !== 'local' || !x.blob || analyzing.has(x.id)) return; if (x.an && S.cacheKeys.has(x.key) && !force) return; analyzing.add(x.id);
  try { const e = { t: Date.now() };
    if (x.cover) { try { e.thumb = await makeThumb(x.cover, ART_PX[S.set.perf.artQ] || 320); x.thumb = e.thumb; if (turls.has(x.id)) { URL.revokeObjectURL(turls.get(x.id)); turls.delete(x.id); } } catch { } e.color = await colorOf(x); }
    if ((x.size || 0) < 60e6) { const C = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (C) { const ac = new C(1, 1, 22050); const ab = await ac.decodeAudioData(await x.blob.arrayBuffer()); const n = ab.length, ch = ab.numberOfChannels, mono = new Float32Array(n); for (let c = 0; c < ch; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; } e.an = analyzeSamples(mono, ab.sampleRate); x.an = e.an; } }
    e.size = (e.thumb?.size || 0) + 512; await store.cachePut(x.key, e); S.cacheKeys.add(x.key); enforceCache(); if (cur()?.id === x.id) applyTrackAnalysis();
  } catch (err) { log('analyze failed', x.title, err?.message); } finally { analyzing.delete(x.id); }
}
let enfT; function enforceCache() { clearTimeout(enfT); enfT = setTimeout(async () => { const all = await store.cacheAll().catch(() => ({})); const ent = Object.entries(all).sort((a, b) => (a[1].t || 0) - (b[1].t || 0)); let tot = ent.reduce((a, [, v]) => a + (v.size || 0), 0); const max = (S.set.maxCache || 200) * 1048576;
  for (const [k, v] of ent) { if (tot <= max) break; await store.cacheDel(k); tot -= v.size || 0; S.cacheKeys.delete(k); const x = S.tracks.find(y => y.key === k); if (x) { delete x.an; delete x.thumb; } } S.cacheBytes = tot; const el = $('#cache-used'); if (el) el.textContent = (tot / 1048576).toFixed(2) + ' MB · ' + S.cacheKeys.size; }, 300); }
function scheduleAnalysis() { if (!S.set.perf.analyze || S.bgAn) return; S.bgAn = true; S.anFail ||= new Set();
  const step = async () => { const x = S.tracks.find(t => !t.an && !t.broken && t.source === 'local' && !S.anFail.has(t.id)); if (!x || !S.set.perf.analyze) { S.bgAn = false; return; } await analyzeTrack(x); if (!x.an) S.anFail.add(x.id); setTimeout(() => window.requestIdleCallback ? requestIdleCallback(step, { timeout: 4000 }) : step(), 1200); };
  setTimeout(step, 2000); }
function applyTrackAnalysis() { const x = cur(); eng.setTrackGain(S.set.normalize && x?.an ? x.an.gainDb : 0); eng.setTrim(S.set.skipSilence && x?.an ? { start: x.an.start, end: x.an.end } : null); }

/* ListenBrainz (official API, user token) */
async function lbSend(type, listens) { const tok = S.set.lb.token; if (!tok) throw new Error('no token'); if (S.set.net.offlineOnly) throw new Error('offline-only');
  const r = await fetch(LB_API + 'submit-listens', { method: 'POST', headers: { Authorization: 'Token ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(lbBody(type, listens)) }); if (!r.ok) throw new Error('ListenBrainz ' + r.status); }
async function lbFlush() { if (!S.lbQueue.length || !S.online || !S.set.lb.on || !S.set.lb.token) return; const batch = S.lbQueue.slice(0, 50);
  try { await lbSend(batch.length === 1 ? 'single' : 'import', batch); S.lbQueue.splice(0, batch.length); S.lbLast = Date.now(); store.kvSet('lbQueue', S.lbQueue).catch(() => { }); } catch (e) { log('listenbrainz', e.message); } }
function trackListen() { const pl = S.playing; if (!pl || pl.sent || eng.deck.paused) return; const ct = eng.deck.currentTime, dt = ct - pl.last; pl.last = ct; if (dt > 0 && dt < 2) pl.acc += dt;
  if (S.set.lb.on && S.set.lb.token && !S.incognito && shouldScrobble(pl.acc, pl.tr.duration)) { pl.sent = true; S.lbQueue.push(lbListen(pl.tr, pl.t0)); store.kvSet('lbQueue', S.lbQueue).catch(() => { }); lbFlush(); } }

/* visualizer + FPS meter (frame-rate capped by Performance mode) */
let vizRaf = 0, vizLast = 0;
function vizLoop() { cancelAnimationFrame(vizRaf); const fps = +S.set.perf.vizFps; if (!fps || !S.set.vizOn) return; const iv = 1000 / fps;
  const f = ts => { vizRaf = requestAnimationFrame(f); if (ts - vizLast < iv - 1) return; vizLast = ts; if ($('#player').hidden || eng.deck.paused || S.ptab !== 'song') return; const a = eng.levels(), v = $('.viz'); if (!a || !v) return; const ch = v.children; for (let i = 0; i < ch.length; i++) ch[i].style.transform = `scaleY(${(.08 + (a[i * 2] || 0) / 255 * .92).toFixed(3)})`; };
  vizRaf = requestAnimationFrame(f); }
let fpsRaf = 0; function fpsMeter() { cancelAnimationFrame(fpsRaf); const el = $('#fps'); el.hidden = !S.set.dev.fps; if (!S.set.dev.fps) return; let n = 0, t0 = performance.now();
  const f = ts => { n++; if (ts - t0 >= 500) { el.textContent = Math.round(n * 1000 / (ts - t0)) + ' fps · ' + (eng.ctx?.state || 'idle'); n = 0; t0 = ts; } fpsRaf = requestAnimationFrame(f); }; fpsRaf = requestAnimationFrame(f); }

/* lists: virtualisation for long lists */
const ROWH = 64;
const dlBtn = x => isDl(canon(x)) ? `<span class="dlb" title="${tt('Downloaded')}" aria-label="${tt('Downloaded')}">${ic('download')}</span>` : !canDl(x) ? '' : S.dlProg[x.id] != null ? `<button class="tag press" data-a="dlcancel" data-id="${x.id}" aria-label="${tt('Cancel download')}" title="${tt('Tap to cancel')}"><span data-dlp="${x.id}">${S.dlProg[x.id]}%</span> ✕</button>` : `<button class="ib flat" data-a="dl" data-id="${x.id}" aria-label="${tt('Download')}">${ic('download')}</button>`;
function rowHtml(x, i, ctx) { return `<div class="t press ${cur()?.id === x.id ? 'now' : ''} ${x.broken ? 'broken' : ''}" role="listitem" tabindex="0" data-a="play" data-c="${ctx}" data-i="${i}" aria-label="${esc(x.title)} — ${esc(x.artist)}">${art(x)}<div><b>${esc(x.title)}</b><small>${srcTag(x)}<span class="alink" data-a="artist" data-id="${esc(x.id)}">${esc(x.artist)}</span> · ${fmt(x.duration)}${x.broken ? ' · ⚠ ' + t('unsupported') : ''}${isRetired(x) ? ' · ' + tt('unavailable') : ''}${HUB.versionOf(x.title).length ? ' · ' + HUB.versionOf(x.title).map(v => tt(VLABEL[v])).join(', ') : ''}</small>${x.alts?.length ? `<button class="altc press" data-a="srcpick" data-c="${ctx}" data-i="${i}" aria-label="${tt('Choose source')}">+${x.alts.length}</button>` : ''}</div><div class="acts">${dlBtn(x)}<button class="ib flat" data-a="fav" data-id="${x.id}" aria-label="${t('favorite')}" aria-pressed="${!!canon(x).favorite}">${ic(canon(x).favorite ? 'heartFill' : 'heart')}</button><button class="ib flat" data-a="menu" data-id="${x.id}" aria-label="${t('more')}">${ic('vmore')}</button></div></div>`; }
function rows(list, ctx) { S.lists[ctx] = list; if (!list.length) return ''; if (list.length > 200 && S.set.perf.virtualize) return `<div class="list vlist" role="list" data-vl="${ctx}" style="height:${list.length * ROWH}px"><div class="vwin"></div></div>`; return `<div class="list" role="list">${list.map((x, i) => rowHtml(x, i, ctx)).join('')}</div>`; }
function fillVirtual() { const main = $('#main'); $$('.vlist').forEach(el => { const l = S.lists[el.dataset.vl]; if (!l) return; const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top; const w = virtualWindow(Math.max(0, -top), main.clientHeight, ROWH, l.length);
  if (el._w && el._w.start === w.start && el._w.end === w.end) return; el._w = w; const win = el.firstElementChild; win.style.transform = `translateY(${w.top}px)`; win.innerHTML = l.slice(w.start, w.end).map((x, k) => rowHtml(x, w.start + k, el.dataset.vl)).join(''); }); }

/* settings binding: data-opt="path.to.setting" */
const OUTF = { crossfade: v => +v ? v + ' s' : t('off'), speed: v => (+v).toFixed(2) + '×', fontSize: v => v + '%', bass: v => v + ' dB', 'lyr.size': v => v + 'px', 'lyr.offset': v => (v > 0 ? '+' : '') + (+v).toFixed(1) + ' s', 'perf.blur': v => v + 'px' };
function setOpt(path, v, live = false) {
  const ks = path.split('.'); if (path === 'eqPreset') { const arr = EQ_PRESETS[v]; if (arr) { S.set.eq = [...arr]; arr.forEach((g, i) => eng.setEq(i, g)); saveAll(); toast(tt('Equalizer: {n}', { n: v })); } return; }
  let o = S.set; for (let i = 0; i < ks.length - 1; i++) { o[ks[i]] = { ...(o[ks[i]] || {}) }; o = o[ks[i]]; } o[ks[ks.length - 1]] = v;
  const out = document.querySelector(`[data-out="${path}"]`); if (out && OUTF[path]) out.textContent = OUTF[path](v);
  const top = ks[0], k1 = ks[1];
  if (top === 'perf') { S.set.perf.preset = presetOf(S.set.perf); applyTheme(); if (k1 === 'latency') toast(tt('Audio latency applies the next time the app starts')); if (k1 === 'analyze' && v) scheduleAnalysis(); if (k1 === 'vizFps') vizLoop(); if (k1 === 'pitchUnload' && S.set.pitch === 0 && eng.ctx) eng.setPitch(0); }
  if (path === 'crossfade') eng.crossfade = +v; if (path === 'speed') eng.setSpeed(+v, S.set.keepPitch); if (path === 'normalize') { eng.setNormalize(v); applyTrackAnalysis(); } if (path === 'skipSilence') applyTrackAnalysis(); if (path === 'bass') eng.setBass(+v);
  if (path === 'dynColor') updateDynColor(); if (['corners', 'fontSize', 'navLabels', 'miniStyle'].includes(path)) { applyTheme(); syncMini(); } if (top === 'media') media(); if (path === 'dev.fps') fpsMeter(); if (path === 'vizOn') vizLoop();
  if (path === 'maxCache') enforceCache(); if (path === 'lb.on' && v) lbFlush(); if (path === 'defShuffle') S.shuffle = !!v; if (['net.audius', 'net.archive', 'net.musicbrainz', 'net.prefer'].includes(path)) { S.oc = S.oc || {}; } if (path === 'defRepeat') { S.repeat = v; saveSession(); }
  if (top === 'lyr' && !$('#player').hidden && S.ptab === 'lyrics') { const l = $('#lyr'); if (k1 === 'size' && l) l.style.setProperty('--lyr', v + 'px'); else if (!live) renderPlayer(); }
  saveAll(); if (!live && S.page === 'settings' && (top === 'perf' || ['dynColor'].includes(path))) { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; }
}
function debugLog() { const { lb, ...set } = S.set; dl(`luma-tune-debug-${Date.now()}.json`, JSON.stringify({ app: 'LUMA TUNE', version: APP_VERSION, at: new Date().toISOString(), ua: navigator.userAgent, classes: document.documentElement.className, audio: { state: eng.ctx?.state || null, sampleRate: eng.ctx?.sampleRate || null, baseLatency: eng.ctx?.baseLatency || null, pitchLoaded: !!eng.pitchNode, crossfade: eng.crossfade }, tracks: S.tracks.length, analysed: S.tracks.filter(x => x.an).length, history: S.history.length, lbQueue: S.lbQueue.length, settings: { ...set, wall: set.wall ? '[image]' : null }, log: dbg }, null, 1), 'application/json'); toast(tt('Debug log downloaded')); }
async function checkUpdate() { const el = $('#upd-msg'); if (el) el.textContent = tt('Checking…');
  try { navigator.serviceWorker?.getRegistration?.().then(reg => reg?.update?.()).catch(() => { }); const j = await (await fetch('version.json?ts=' + Date.now(), { cache: 'no-store' })).json(); S.latest = j.version;
    if (el) el.innerHTML = j.version !== APP_VERSION ? `${tt('Version {v} is available.', { v: esc(j.version) })} <button class="btn sm pri" data-a="reloadapp">${tt('Reload to update')}</button>` : tt('You have the latest version ({v}).', { v: APP_VERSION }); return j.version; }
  catch { if (el) el.textContent = tt('Could not check for updates (offline?).'); return null; } }
async function handleDeepLink() { const d = parseDeepLink(location.hash); if (!d) return false; history.replaceState(null, '', location.pathname + location.search + '#home'); const x = S.tracks.find(y => y.id === d.song);
  if (!x) { toast(tt('That song is not on this device')); return true; } await playList([x, ...similarTracks(x, S.tracks, S.history, { n: 20, userMoods: S.set.moods })], 0, { source: tt('Shared link') }); openPlayer('song'); return true; }
const SRC = { qp: () => tt('Quick picks'), fresh: () => t('recentlyAdded'), recent: () => t('recentlyPlayed'), mood: () => tt(MOOD_LABEL[S.mood] || 'Mood'), pins: () => tt('Speed dial'), search: () => t('search'), forgot: () => tt('Forgotten favorites'), most: () => tt('Most played'), auto: () => tt('Continue Playing'),
  lv: () => libList(S.lview || S.ltab)[0], pl: () => S.playlists.find(p => p.id === S.openPl)?.name || t('playlists'), filter: () => S.filter?.value || t('library'), shared: () => tt('Shared playlist'), dl: () => tt('Offline'), ov: () => S.ov?.name || tt('Online'), sau: () => t('search'), shub: () => t('search'), shub1: () => t('search'), hpicks: () => tt('Picks for you'), dlh: () => tt('Downloads'), hxmas: () => tt('Christmas hits'), hia: () => tt('Free to download'), gall: () => tt(OL.genreById(S.gid)?.label || 'Genres'), gau: () => tt(OL.genreById(S.gid)?.label || 'Genres') + ' · Audius', gia: () => tt(OL.genreById(S.gid)?.label || 'Genres') + ' · Internet Archive', sia: () => t('search'), album: () => S.alb?.d?.name || S.alb?.a?.name || t('albums'), alt: () => tt('Other versions'), lt: () => ltabLabel(S.ltab || 'liked'), ...Object.fromEntries(OL.GENRES.map(g => ['hg' + g.id, () => tt(g.label)])) };
const srcFor = c => (SRC[c] ? SRC[c]() : t('library'));

/* ---------- navigation / render ---------- */
const TAB = [['home', 'home'], ['search', 'search'], ['library', 'library'], ['offline', 'download'], ['profile', 'user']];
const tabOn = k => k === 'offline' ? S.page === 'library' && S.ltab === 'downloads' && !S.lview && !S.openPl : k === 'library' ? S.page === 'library' && !tabOn('offline') : k === 'profile' ? S.page === 'settings' && S.sub === 'account' : S.page === k;
const tabLabel = k => k === 'offline' ? tt('Downloads') : k === 'profile' ? tt('Profile') : t(k);
const PAGES = new Set(['artist', 'album', 'home', 'search', 'explore', 'library', 'settings', 'stats', 'history', 'studio', 'assistant', 'downloads', 'admin', 'online', 'genre']);
function go(page, sub) { if (page && page.includes('/')) [page, sub] = page.split('/'); if (page === 'offline') { page = 'library'; sub = ''; S.ltab = 'downloads'; S.openPl = null; S.openShared = null; } else if (page === 'profile') { page = 'settings'; sub = 'account'; } else if (page === 'library' && !sub && S.page !== 'library' && S.ltab === 'downloads') S.ltab = 'library'; if (page === 'explore') page = 'search'; if (!PAGES.has(page)) page = 'home'; if (page === 'genre') { if (sub && OL.genreById(sub)) S.gid = sub; if (!OL.genreById(S.gid)) page = 'home'; sub = ''; }
  S.page = page; S.filter = null; if (page === 'settings') S.sub = sub || ''; if (page === 'library') { S.lview = sub || null; if (sub) { S.ltab = 'library'; S.openPl = null; } }
  if (page === 'album' && !S.alb) page = 'home';
  const h = '#' + (page === 'online' ? 'home' : page === 'genre' ? 'genre/' + (S.gid || '') : page) + (page === 'settings' && S.sub ? '/' + S.sub : ''); if (location.hash !== h) history.replaceState(history.state, '', h);
  if (!$('#menu').hidden) toggleMenu(false); render(); $('#main').scrollTop = 0; $('#view').focus({ preventScroll: true }); }
const pageLabel = k => k === 'artist' ? (S.art?.name || tt('Artist')) : k === 'album' ? (S.alb?.d?.name || S.alb?.a?.name || t('albums')) : k === 'genre' ? tt(OL.genreById(S.gid)?.label || 'Genres') : k === 'online' ? (S.ov?.name || tt('Online')) : k === 'admin' ? (isOwner() ? 'Master Admin' : t('admin')) : k === 'settings' && S.sub && SUBS[S.sub] ? SUBS[S.sub][1]() : k === 'search' ? t('search') : t(k);
function render(soft) {
  $('#title').textContent = pageLabel(S.page);
  $('#tabbar').innerHTML = TAB.map(([k, i]) => { const on = tabOn(k); return `<button class="press ${on ? 'on' : ''}" data-a="nav" data-v="${k}" ${on ? 'aria-current="page"' : ''} aria-label="${esc(tabLabel(k))}"><span class="ti">${ic(i)}</span><span class="tl">${tabLabel(k)}</span></button>`; }).join('');
  $('#main').classList.toggle('wide', S.page === 'admin'); document.body.dataset.page = S.page;
  if (S.page === 'admin') { if (!isAdmin()) return go('home'); admin.renderAdmin(); }
  else if (soft === false && ['home', 'genre', 'search', 'online', 'album', 'artist'].includes(S.page) && $('#view').childElementCount) { const c = cur(); $$('#view .t[data-c]').forEach(el => { const x = S.lists[el.dataset.c]?.[+el.dataset.i]; el.classList.toggle('now', !!x && x.id === c?.id); }); } // v4.2: playback keeps loaded shelves / search results
  else { $('#view').innerHTML = (P[S.page] || P.home)(); if (S.page === 'search') searchLib(); if (S.page === 'downloads' || (S.page === 'settings' && ['storage', 'storagemgr'].includes(S.sub))) { storageBar(); enforceCache(); } if (S.page === 'assistant') $('#chat').scrollTop = 1e6; if (S.page === 'settings' && S.sub === 'account') settingsAsync(); if (S.page === 'studio' || S.sub === 'studio') outputDevices(); fillVirtual(); }
  $('#mic').hidden = !flag('voice_commands');
  const b = $('#banner'); const m = S.flags.maintenance_mode; const pinned = S.anns.find(a => a.pinned || a.kind === 'maintenance');
  const parts = []; if (!S.online) parts.push(`<span>📴 ${t('offline')}</span>`); if (S.incognito) parts.push(`<span>${ic('eye')} ${tt('Incognito session')}</span>`); if (!m && pinned) parts.push(`<span>📌 <b>${esc(pinned.title)}</b> ${esc(pinned.body)}</span>`);
  b.hidden = !parts.length; b.innerHTML = parts.join('<br>');
  const unread = S.notifs.filter(n => !n.read_at).length; $('#more-dot').hidden = !(unread || S.anns.length); $('#more').setAttribute('aria-label', `${t('more')}${unread ? ` (${unread} ${tt('unread')})` : ''}`); syncMini();
}
function syncMini() { const tr = cur(), m = $('#mini'); m.hidden = !tr; m.dataset.style = S.set.miniStyle; if (!tr) return; const u = coverUrl(tr); const a = $('#mini-art'); a.style.backgroundImage = u ? `url('${u}')` : ''; a.textContent = u ? '' : '♫';
  const k = tr.id + '|' + tr.title; if (m._k !== k) { m._k = k; $('#mini-meta').innerHTML = `<b><span>${esc(tr.title)}</span></b><small><span class="alink" data-a="artist" data-id="${esc(tr.id)}">${esc(tr.artist)}</span></small>`; marquee(m); }
  const p = $('#m-play'); p.innerHTML = ppIcon(); p.setAttribute('aria-label', eng.deck.paused ? t('play') : tt('Pause')); m.classList.toggle('playing', !eng.deck.paused); }
const RING = 2 * Math.PI * 22;
async function storageBar() { const s = await store.storageInfo(); const el = $('#stor'); if (!el) return; el.textContent = tt('{u} MB used of {q} GB', { u: (s.used / 1048576).toFixed(0), q: (s.quota / 1073741824).toFixed(1) }); $('#stor-bar').style.width = Math.min(100, s.used / (s.quota || 1) * 100) + '%'; const p = await navigator.storage?.persisted?.().catch(() => null); const ps = $('#persist-state'); if (ps) ps.textContent = p ? tt('Storage is persistent ✔') : p === false ? tt('Storage may be cleared by the browser when space is low.') : ''; }
async function outputDevices() { const el = $('#outdev'); if (!el) return; if (!eng.ctx?.setSinkId || !navigator.mediaDevices?.enumerateDevices) { el.innerHTML = '<small class="mut">Audio output follows your system (choosing a device needs Chrome 110+).</small>'; return; } try { const d = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audiooutput'); if (d.length < 2) { el.innerHTML = ''; return; } el.innerHTML = `<label><span>Audio output</span><select id="outsel" style="width:auto">${d.map(x => `<option value="${esc(x.deviceId)}">${esc(x.label || 'Output ' + x.deviceId.slice(0, 5))}</option>`).join('')}</select></label>`; } catch { el.innerHTML = ''; } }
// v4.6 LUMA SMART SEARCH: one query runs on every connected provider at once (Audius, Internet Archive, MusicBrainz). Songs are
// de-duplicated across providers (title + main artist + version + duration); each row shows its provider badge, and "+N" opens
// the source chooser. Results appear as each provider answers; one slow or failing provider never blocks the others.
let onT;
function topResult(x, ctx) { if (!x) return ''; return `<div class="topres glass"><div class="row nowrap">${art(x, 'tr')}<div class="grow"><span class="tag">${tt('Song')}</span><b class="ttl2">${esc(x.title)}</b><small class="mut">${srcTag(x)}${esc(x.artist)} · ${fmt(x.duration)}${x.alts?.length ? ' · ' + tt('{n} sources', { n: x.alts.length + 1 }) : ''}</small></div><button class="ib flat press" data-a="menu" data-id="${x.id}" aria-label="${t('more')}">${ic('vmore')}</button></div>
<div class="row"><button class="btn pri press" data-a="play" data-c="${ctx}" data-i="0">${ic('play')} ${t('play')}</button><button class="btn press" data-a="sact" data-v="next" data-id="${x.id}">${ic('plAdd')} ${tt('Play next')}</button>${isDl(canon(x)) ? `<span class="btn dlb">${ic('check')} ${tt('Downloaded')}</span>` : canDl(x) ? `<button class="btn press" data-a="dl" data-id="${x.id}">${ic('download')} ${tt('Download')}</button>` : ''}</div></div>`; }
const albCards = (l, ctx) => plCards(l.map(a => ({ ...a, count: a.count || 0 })), ctx);
const artChips = (l, ctx) => { S.lists[ctx] = l; return `<div class="chips wrap">${l.map((a, i) => `<button class="chip press" data-a="openartist" data-c="${ctx}" data-i="${i}">${a.art ? `<i class="av" style="background-image:url('${esc(a.art)}')"></i>` : ''}${srcTag(a)}${esc(a.name)}${a.note ? ` <small class="mut">${esc(a.note)}</small>` : ''}</button>`).join('')}</div>`; };
async function searchOnline() {
  const qi = $('#q'), el = $('#on-res'); if (!qi || !el) return; const q = qi.value.trim(); if (q.length < 2) { el.innerHTML = ''; return; }
  if (!netOk()) { el.innerHTML = `<p class="empty">${S.set.net.offlineOnly ? tt('Offline-only mode is on.') : tt('You are offline.')} ${tt('Downloaded songs still play.')}</p>`; return; }
  const f = S.sfilt || 'all'; if (f === 'lib') { el.innerHTML = ''; return; } const my = ++searchOnline.n; const en = hubEnabled();
  if (!en.audius && !en.archive && !en.musicbrainz) { el.innerHTML = `<p class="mut sm">${tt('All music sources are switched off in Settings › Content.')}</p>`; return; }
  const show = k => f === 'all' || (k === 'songs' && (f === 'songs' || f === 'dl')) || f === k;
  el.innerHTML = `${show('songs') ? `<section id="s-songs"><h2>${ic('note')} ${f === 'dl' ? tt('Downloadable songs') : t('songs')} <small class="tag">Luma Music Hub</small></h2>${skel(3)}</section>` : ''}${show('albums') ? `<section id="s-alb"></section>` : ''}${show('artists') ? `<section id="s-art"></section>` : ''}${f === 'all' ? '<section id="s-pl"></section><section id="s-rec"></section><section id="s-gen"></section>' : ''}<p class="mut sm" id="s-err"></p>`;
  const acc = {}, errs = {}; const order = [S.set.net.prefer === 'archive' ? 'archive' : 'audius', S.set.net.prefer === 'archive' ? 'audius' : 'archive'];
  const put = (id, html) => { if (my !== searchOnline.n) return; const b = $('#' + id); if (b) b.innerHTML = html; };
  const draw = (final = false) => {
    if (my !== searchOnline.n) return;
    let songs = HUB.dedupe(order.flatMap(id => acc[id]?.songs || []), order); if (f === 'dl') songs = songs.filter(x => canDl(x) || x.alts.some(canDl));
    if (show('songs')) { if (songs.length) { S.lists.shub = songs; put('s-songs', `<h2>${ic('note')} ${f === 'dl' ? tt('Downloadable songs') : t('songs')} <small class="tag">Luma Music Hub</small></h2>${topResult(songs[0], 'shub')}${rows(songs.slice(1, 40), 'shub1')}`); S.lists.shub1 = songs.slice(1, 40); }
      else if (final || (acc.audius && acc.archive)) put('s-songs', `<p class="mut sm">${f === 'dl' ? tt('No downloadable songs found. Try another search, or open a song and tap “Other versions”.') : tt('No songs found.')}</p>`); }
    const albums = [...(acc.musicbrainz?.albums || []), ...(acc.audius?.albums || []), ...(acc.archive?.albums || [])];
    if (show('albums')) put('s-alb', albums.length ? `<h2>${t('albums')}</h2>${albCards(albums.slice(0, 24), 'salb')}` : final && f === 'albums' ? `<p class="mut sm">${tt('No albums found.')}</p>` : '');
    const artists = [...(acc.audius?.artists || []), ...(acc.musicbrainz?.artists || [])].slice(0, 12);
    if (show('artists')) put('s-art', artists.length ? `<h2>${t('artists')}</h2>${artChips(artists, 'sar')}` : final && f === 'artists' ? `<p class="mut sm">${tt('No artists found.')}</p>` : '');
    if (f === 'all') { const pl = acc.audius?.playlists || []; put('s-pl', pl.length ? `<h2>${t('playlists')}</h2>${plCards(pl.slice(0, 12), 'spl')}` : '');
      const rec = acc.archive?.recordings || []; put('s-rec', rec.length ? `<h2>${ic('download')} ${tt('Recordings')} <small class="tag">Internet Archive · CC</small></h2>${rows(rec.slice(0, 20), 'sia')}` : '');
      const gn = HUB.matchGenres(q); put('s-gen', gn.length ? `<h2>${tt('Genres')}</h2><div class="chips wrap">${gn.map(g => chip(g.id, esc(tt(g.label)), false, 'genre')).join('')}</div>` : ''); }
    const e = Object.entries(errs); put('s-err', e.length ? e.map(([id]) => tt('{p} is unavailable right now.', { p: HUB.PROVIDERS[id].name })).join(' ') : '');
  };
  await Promise.all(Object.keys(HUB.PROVIDERS).filter(id => en[id]).map(async id => {
    try { acc[id] = await cached('hub:' + id + ':' + q.toLowerCase(), id === 'musicbrainz' ? 1440 : 360, () => HUB.PROVIDERS[id].search(q, { f: fetch })); } catch (e) { errs[id] = e.message; log('search ' + id, e.message); }
    draw(false); }));
  draw(true);
}
searchOnline.n = 0;
async function findLyrics(tr) {
  if (S.set.net.offlineOnly) return toast(tt('Offline-only mode is on')); if (!S.online) return toast(tt('Lyrics lookup needs an internet connection')); toast(tt('Searching lyrics…'));
  const id = tr.id; S.lyrTried.delete(tr.key);
  try { const r = await OL.lyricsLookup(tr, { nativeGet: nativeGet() }); if (!r) return toast(tt('No lyrics found for this song')); await setLyrics(canon(tr), r.text, r.source); if (cur()?.id !== id) return; toast(r.synced ? tt('Synced lyrics added') : tt('Plain lyrics added')); renderPlayer(); } catch { toast(tt('Lyrics lookup failed — check your connection')); }
}
// Lyrics load automatically every time the song changes (once per song; results are cached on the song). Synced LRCLIB lyrics whose
// artist and duration match are preferred; a result is always stored on the song it was looked up for, never on whatever plays now.
const refreshLyr = tr => { if (cur()?.id === tr.id && !$('#player').hidden && S.ptab === 'lyrics') { S.lyr = null; lastLine = -1; renderPlayer(); } };
// v4.3: Better Lyrics (api.betterlyrics.org, word-synced) has no CORS headers, so it is fetched through Capacitor's native HTTP in the app.
const nativeGet = () => { const C = window.Capacitor; const H = C?.isNativePlatform?.() && C.Plugins?.CapacitorHttp; if (!H) return null;
  return async url => { const r = await H.get({ url, headers: { Accept: 'application/json' }, connectTimeout: 8000, readTimeout: 12000 }); if (r?.status !== 200) return null; return typeof r.data === 'string' ? JSON.parse(r.data) : r.data; }; };
async function autoLyrics(tr) {
  if (!tr || tr.lyrics || !S.set.lyr.auto || !S.set.lyr.lookup || S.set.net.offlineOnly || !S.online || !flag('lyrics_lookup') || S.lyrTried.has(tr.key)) return;
  S.lyrTried.add(tr.key); S.lyrBusy = tr.id; refreshLyr(tr);
  try { const r = await OL.lyricsLookup(tr, { nativeGet: nativeGet() }); if (r) await setLyrics(canon(tr), r.text, r.source); log('auto lyrics', tr.title, r ? r.source + (r.synced ? ' synced' : ' plain') : 'none'); }
  catch (e) { log('auto lyrics failed', e.message); S.lyrTried.delete(tr.key); }
  finally { if (S.lyrBusy === tr.id) S.lyrBusy = null; refreshLyr(tr); }
}
// ---------- downloads (only provider-authorized files: Audius artist-enabled downloads + Internet Archive CC MP3s) ----------
const dlAllowed = () => { if (cloudEnabled && !S.user) { openModal(`<h2 class="mh">${tt('Sign in to download')}</h2><p class="mut">${tt('Downloads are for signed-in listeners. Create a free account or sign in, then tap download again.')}</p><button class="btn pri" data-a="auth">${tt('Sign in')}</button><button class="btn" data-a="authmode" data-v="up">${tt('Create account')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: tt('Sign in to download') }); return false; } return true; };
function setDlProg(id, p) { if (p == null) delete S.dlProg[id]; else S.dlProg[id] = p; $$(`[data-dlp="${id}"]`).forEach(e => e.textContent = p + '%'); }
/* ---------- v4.5 download manager ----------
   A persistent queue (IndexedDB key "dlq") with configurable parallel downloads, pause / resume (HTTP Range when the partial
   bytes are still in memory), automatic retry with back-off for recoverable errors, Wi-Fi-only option, duplicate detection,
   real error reasons, and verification (size + audio signature) before a song is marked downloaded. Only songs whose provider
   allows downloading are queued (Audius artist-enabled downloads, Internet Archive CC). In the Android app the files are fetched by
   a native WorkManager job (js/hub.js + native/android), so downloads continue with the app minimised or the screen off. */
const DQ = { jobs: [], run: new Map(), ui: 0 };
const DQ_ACTIVE = new Set(['queued', 'downloading', 'paused', 'failed']);
const dqSave = () => store.kvSet('dlq', DQ.jobs.filter(j => DQ_ACTIVE.has(j.st)).map(({ parts, ...j }) => ({ ...j, st: j.st === 'downloading' ? 'queued' : j.st, speed: 0, eta: 0 }))).catch(() => { });
const dqConc = () => clamp(+S.set.net.dlConc || 3, 1, 6);
const dqNetOk = () => { if (!netOk()) return false; if (!S.set.net.dlWifi) return true; const c = navigator.connection; return !c?.type || ['wifi', 'ethernet'].includes(c.type); };
const dqJob = id => DQ.jobs.find(j => j.id === id);
const mb = n => ((n || 0) / 1048576).toFixed(n > 104857600 ? 0 : 1) + ' MB';
const fmtSpeed = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB/s' : Math.round(b / 1024) + ' KB/s';
class DlErr extends Error { constructor(m, retry = true) { super(m); this.retry = retry; } }
function dlReason(e, r) {
  if (e instanceof DlErr) return e; if (e?.name === 'QuotaExceededError' || /quota/i.test(e?.message || '')) return new DlErr(tt('Not enough storage space on this device'), false);
  if (r && !r.ok) { const c = r.status; if (c === 401 || c === 403) return new DlErr(tt('The provider does not allow this download (HTTP {c})', { c }), false); if (c === 404 || c === 410) return new DlErr(tt('The provider removed this song (HTTP {c})', { c }), false);
    if (c === 429) return new DlErr(tt('The provider is limiting downloads right now (HTTP 429)')); if (c >= 500) return new DlErr(tt('The provider’s server had an error (HTTP {c})', { c })); return new DlErr('HTTP ' + c, false); }
  if (!navigator.onLine) return new DlErr(tt('No internet connection')); return new DlErr(tt('The connection dropped during the download'));
}
function dqUi(job, force) { const now = performance.now(); if (!force && now - DQ.ui < 250) return; DQ.ui = now;
  if (job) { const pct = job.total ? Math.min(99, Math.floor(job.got / job.total * 100)) : 0; if (job.st === 'downloading') setDlProg(job.id, pct);
    $$(`[data-dq="${job.id}"]`).forEach(el => { const bar = el.querySelector('.dqbar i'); if (bar) bar.style.width = pct + '%'; const m = el.querySelector('.dqm'); if (m) m.textContent = dqLine(job); }); }
  const sum = $('#dqsum'); if (sum) sum.outerHTML = dqSummary(); const sub = $('#dlsub'); if (sub) sub.textContent = dlSubtitle(); }
function dqLine(j) { const pct = j.total ? Math.min(99, Math.floor(j.got / j.total * 100)) : 0;
  return j.st === 'downloading' ? (!j.got ? tt('Connecting…') : `${pct}% · ${j.total ? mb(j.got) + ' / ' + mb(j.total) : mb(j.got)}${j.speed ? ' · ' + fmtSpeed(j.speed) : ''}${j.eta ? ' · ' + tt('{t} left', { t: fmt(j.eta) }) : ''}`)
    : j.st === 'queued' ? tt('Waiting…') + (S.set.net.dlWifi && !dqNetOk() ? ' · ' + tt('Waiting for Wi-Fi') : !netOk() ? ' · ' + tt('Waiting for internet') : '') : j.st === 'paused' ? tt('Paused') + (j.got ? ` · ${pct}%` : '') : j.st === 'failed' ? (j.err || tt('Download failed')) : ''; }
async function downloadTrack(x, quiet = false) {
  if (!canDl(x)) { if (quiet) return false; offerAlternative(x); return false; } if (!dlAllowed()) return false;
  if (isDl(canon(x))) { if (!quiet) toast(tt('Already downloaded')); return true; }
  const have = dqJob(x.id); if (have) { if (have.st === 'failed' || have.st === 'paused') { have.st = 'queued'; have.err = ''; dqSave(); dqPump(); } else if (!quiet) toast(tt('Already in your downloads')); return true; }
  const cap = +S.set.net.dlMaxMB || 0; if (cap) { const usedMB = S.tracks.filter(isDl).reduce((a, y) => a + (y.size || 0), 0) / 1048576; if (usedMB >= cap) { toast(tt('Download limit reached ({n} MB). Change it in Settings > Storage.', { n: cap })); return false; } }
  const meta = { ...x }; delete meta.blob; DQ.jobs.push({ id: x.id, meta, st: 'queued', got: 0, total: 0, t: Date.now(), tries: 0, err: '' });
  dqSave(); if (!quiet) toast(tt('Added to downloads: {t}', { t: x.title })); setDlProg(x.id, 0); rerenderKeep(); dqPump(); return true;
}
// Android: every queued job is handed to WorkManager at once (it runs them in parallel on its own pool and keeps going in the
// background); the web build limits parallel fetches to the chosen number.
function dqPump() { if (!dqNetOk() && !LN()) { dqUi(null, true); return; } const lim = LN() ? Infinity : dqConc(); for (const j of DQ.jobs) { if (DQ.run.size >= lim) break; if (j.st === 'queued' && !DQ.run.has(j.id)) dqRun(j); } }
async function dqRun(job) {
  const N = LN(); if (N) return dqRunNative(job, N);
  const url = HUB.downloadUrl(job.meta); if (!url) { job.st = 'failed'; job.err = tt('The provider does not offer this song for download'); dqSave(); rerenderKeep(); return; }
  const ac = new AbortController(); DQ.run.set(job.id, ac); job.st = 'downloading'; job.err = ''; dqUi(job, true); rerenderKeep(); let r;
  try {
    const st = await store.storageInfo(); if (st.quota && st.quota - st.used < 30 * 1048576) throw new DlErr(tt('Not enough storage space on this device'), false);
    const resume = job.parts?.length && job.got > 0; r = await fetch(url, { signal: ac.signal, ...(resume ? { headers: { Range: `bytes=${job.got}-` } } : {}) });
    if (!r.ok) throw dlReason(null, r); if (!(resume && r.status === 206)) { job.parts = []; job.got = 0; }
    const len = +r.headers.get('content-length') || 0; job.total = r.status === 206 ? job.got + len : len || job.total || 0; job.mime = (r.headers.get('content-type') || job.mime || 'audio/mpeg').split(';')[0];
    let t0 = performance.now(), g0 = job.got;
    if (r.body?.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; job.parts.push(value); job.got += value.length;
      const dt = performance.now() - t0; if (dt > 800) { const sp = (job.got - g0) / dt * 1000; job.speed = job.speed ? job.speed * .6 + sp * .4 : sp; job.eta = job.total && job.speed ? Math.round((job.total - job.got) / job.speed) : 0; t0 = performance.now(); g0 = job.got; } dqUi(job); } }
    else { const b = new Uint8Array(await r.arrayBuffer()); job.parts.push(b); job.got += b.length; }
    if (job.total && job.got < job.total) throw new DlErr(tt('The download stopped before the file was complete'));
    const blob = new Blob(job.parts, { type: job.mime }); const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    if (blob.size < 10000 || /text\/|json|xml/.test(job.mime) || (!sniffAudio(head) && !/audio|mpeg|ogg|flac|mp4/.test(job.mime))) throw new DlErr(tt('The provider sent a file that is not audio'), false);
    const t1 = await ensureSaved(job.meta); const artData = await squareArt(job.meta, 480).catch(() => '');
    await patchTrack(t1, { blob, size: blob.size, mime: job.mime, format: sniffAudio(head) || '', downloaded: Date.now(), ...(artData ? { artData } : {}) }); store.persist();
    DQ.jobs = DQ.jobs.filter(j => j !== job); job.st = 'done'; job.parts = null; setDlProg(job.id, null);
    if (!DQ.jobs.some(j => j.st === 'queued' || j.st === 'downloading')) toast(DQ.batch ? tt('Downloads finished: {n} songs', { n: DQ.batch }) : tt('Downloaded: {t}', { t: job.meta.title })); if (DQ.batch && !DQ.jobs.some(j => j.st === 'queued' || j.st === 'downloading')) DQ.batch = 0;
  } catch (e) {
    const why = ac.signal.reason; setDlProg(job.id, null);
    if (why === 'pause') { job.st = 'paused'; job.speed = 0; job.eta = 0; }
    else if (why === 'cancel') { DQ.jobs = DQ.jobs.filter(j => j !== job); job.parts = null; }
    else { const er = e instanceof DlErr ? e : dlReason(e, r); job.st = 'failed'; job.err = er.message; job.tries = (job.tries || 0) + 1; job.speed = 0; job.parts = null; job.got = 0; log('download failed', job.meta.title, er.message);
      if (er.retry && S.set.net.dlRetry !== false && job.tries < 3) setTimeout(() => { if (job.st === 'failed') { job.st = 'queued'; dqSave(); dqPump(); rerenderKeep(); } }, 4000 * job.tries); }
  } finally { DQ.run.delete(job.id); dqSave(); rerenderKeep(); dqUi(null, true); dqPump(); }
}
const dqAct = {
  pause: id => { const j = dqJob(id); if (!j) return; if (DQ.run.has(id)) DQ.run.get(id).abort('pause'); else if (j.st === 'queued') j.st = 'paused'; dqSave(); rerenderKeep(); },
  resume: id => { const j = dqJob(id); if (j && (j.st === 'paused' || j.st === 'failed')) { if (j.st === 'failed') j.tries = 0; j.st = 'queued'; j.err = ''; dqSave(); dqPump(); rerenderKeep(); } },
  cancel: id => { const j = dqJob(id); if (!j) return; if (DQ.run.has(id)) DQ.run.get(id).abort('cancel'); else { DQ.jobs = DQ.jobs.filter(x => x !== j); setDlProg(id, null); dqSave(); rerenderKeep(); } },
};
async function dqLoad() { try { DQ.jobs = (await store.kvGet('dlq', [])).filter(j => j?.meta?.url && DQ_ACTIVE.has(j.st) && !isDl(canon(j.meta))).map(j => ({ ...j, st: j.st === 'downloading' ? 'queued' : j.st, got: 0, parts: null })); } catch { DQ.jobs = []; }
  // v4.6: a queued song whose provider no longer offers it for download is shown as failed (never dropped silently).
  for (const j of DQ.jobs) if (!canDl(j.meta) && j.st !== 'failed') { j.st = 'failed'; j.err = tt('The provider does not offer this song for download'); }
  const N = LN(); if (N) { nativeDlInit(); for (const j of DQ.jobs.filter(x => x.native)) { try { const st = await N.status({ id: j.id });
    if (st.state === 'SUCCEEDED' && st.path) await nativeDone({ id: j.id, path: st.path, size: st.size, mime: st.mime });
    else if (['RUNNING', 'ENQUEUED', 'BLOCKED'].includes(st.state)) { j.st = 'downloading'; j.got = st.got || 0; j.total = st.total || 0; DQ.run.set(j.id, nativeCtl(j, N)); }
    else if (st.state === 'FAILED') { j.st = 'failed'; j.err = st.error || tt('Download failed'); } } catch (e) { log('native status', e?.message); } } dqSave(); }
  addEventListener('online', () => dqPump()); navigator.connection?.addEventListener?.('change', () => dqPump()); dqPump(); }
/* ---------- Android: native background downloads (WorkManager job + foreground notification, native/android/*.java) ---------- */
const ND = { on: false, asked: false };
function nativeDlInit() { const N = LN(); if (!N || ND.on) return; ND.on = true;
  N.addListener('downloadProgress', d => { const j = dqJob(d.id); if (!j) return; const now = performance.now(); if (!j._t0) { j._t0 = now; j._g0 = d.got; } else if (now - j._t0 > 700) { const sp = Math.max(0, d.got - j._g0) / (now - j._t0) * 1000; j.speed = j.speed ? j.speed * .6 + sp * .4 : sp; j._t0 = now; j._g0 = d.got; }
    j.got = d.got || 0; j.total = d.total || j.total || 0; j.eta = j.total && j.speed ? Math.round((j.total - j.got) / j.speed) : 0; if (j.st !== 'downloading') { j.st = 'downloading'; rerenderKeep(); } dqUi(j); });
  N.addListener('downloadDone', d => nativeDone(d));
  N.addListener('downloadFailed', d => { const j = dqJob(d.id); if (!j || j.st === 'paused') return; j.st = 'failed'; j.err = d.error || tt('Download failed'); j.speed = 0; j.got = 0; setDlProg(j.id, null); DQ.run.delete(j.id); log('download failed', j.meta.title, j.err); j._res?.(); dqSave(); rerenderKeep(); dqUi(null, true); });
}
function nativeCtl(job, N) { return { signal: { reason: null }, abort(why) { this.signal.reason = why; (why === 'cancel' ? N.cancel({ id: job.id }) : N.pause({ id: job.id }))?.catch?.(() => { });
  if (why === 'pause') { job.st = 'paused'; job.speed = 0; job.eta = 0; } else DQ.jobs = DQ.jobs.filter(j => j !== job); setDlProg(job.id, null); DQ.run.delete(job.id); job._res?.(); dqSave(); rerenderKeep(); dqUi(null, true); } }; }
async function nativeDone(d) { const j = dqJob(d.id); if (!j) return;
  try { const t1 = await ensureSaved(j.meta); const artData = await squareArt(j.meta, 480).catch(() => '');
    await patchTrack(t1, { file: d.path, blob: null, size: +d.size || 0, mime: d.mime || 'audio/mpeg', format: d.kind || '', downloaded: Date.now(), ...(artData ? { artData } : {}) });
    DQ.jobs = DQ.jobs.filter(x => x !== j); j.st = 'done'; setDlProg(j.id, null);
    if (!DQ.jobs.some(x => x.st === 'queued' || x.st === 'downloading')) { toast(DQ.batch ? tt('Downloads finished: {n} songs', { n: DQ.batch }) : tt('Downloaded: {t}', { t: j.meta.title })); DQ.batch = 0; }
  } catch (e) { j.st = 'failed'; j.err = e?.message || tt('Download failed'); }
  finally { DQ.run.delete(j.id); j._res?.(); dqSave(); rerenderKeep(); dqUi(null, true); dqPump(); } }
async function dqRunNative(job, N) {
  const url = HUB.downloadUrl(job.meta); if (!url) { job.st = 'failed'; job.err = tt('The provider does not offer this song for download'); dqSave(); rerenderKeep(); return; }
  if (!ND.asked) { ND.asked = true; N.requestNotifications?.()?.catch?.(() => { }); }
  DQ.run.set(job.id, nativeCtl(job, N)); job.st = 'downloading'; job.native = true; job.err = ''; job._t0 = 0; dqSave(); dqUi(job, true); rerenderKeep();
  try { await N.download({ id: job.id, url, title: job.meta.title || '', artist: job.meta.artist || '', wifiOnly: !!S.set.net.dlWifi }); }
  catch (e) { job.st = 'failed'; job.err = e?.message || tt('Download failed'); DQ.run.delete(job.id); dqSave(); rerenderKeep(); return; }
  await new Promise(res => { job._res = res; }); }
/* ---------- alternative matching: the same song on another provider ---------- */
const VLABEL = { remix: 'Remix', cover: 'Cover', live: 'Live', acoustic: 'Acoustic', instrumental: 'Instrumental', speed: 'Sped up / slowed', demo: 'Demo' };
async function offerAlternative(x) {
  if (!netOk()) { toast(tt('This song can’t be downloaded from its source.')); return false; }
  if (S.set.net.autoMatch) { toast(tt('Looking for a downloadable version…')); const l = await cached('alt:' + (x.key || x.id), 720, () => HUB.findAlternatives(x, { enabled: hubEnabled() })).catch(() => []); const b = HUB.bestStrict(l);
    if (b) { toast(tt('Downloading the exact match from {p}', { p: HUB.PROVIDERS[b.track.source]?.name || '' })); return downloadTrack(b.track); } return openAlts(x, l); }
  return openAlts(x); }
async function openAlts(x, pre = null) { if (!x) return false; const me = S.altFor = (x.id || '') + ':' + Date.now();
  openSheet(`<h2 class="mh">${tt('Other versions')}</h2><p class="mut sm">${esc(x.title)} — ${esc(x.artist || '')}${x.duration ? ' · ' + fmt(x.duration) : ''}</p><p class="mut sm">${tt('Same song on the other connected providers. Remixes, covers and live versions are marked.')}</p><div id="altl">${skel(3)}</div>`, 'ssheet altsheet', tt('Other versions'));
  let l = pre; if (!l) l = netOk() ? await cached('alt:' + (x.key || x.id), 720, () => HUB.findAlternatives(x, { enabled: hubEnabled() })).catch(e => { log('alts', e.message); return []; }) : [];
  if (S.altFor !== me) return false; S.altRes = l; S.altSrc = x; const box = $('#altl'); if (!box) return false;
  box.innerHTML = l.length ? `<div class="list">${l.slice(0, 20).map((a, i) => altRow(a, i)).join('')}</div>${l.some(a => a.downloadable) ? '' : `<p class="onote">${ic('info')} ${tt('No authorized downloadable recording of this song was found on the connected providers. You can still play these.')}</p>`}`
    : `<p class="onote">${ic('info')} ${netOk() ? tt('No authorized downloadable recording of this song was found on the connected providers.') : tt('You are offline.')}</p>`; return false; }
function altRow(a, i, act = 'alt') { const c = a.track;
  return `<div class="t altrow">${art(c)}<div><b>${esc(c.title)}</b><small>${srcTag(c)}${esc(c.artist)} · ${fmt(c.duration)}</small><small class="altm">${a.score == null ? '' : a.strict ? `<i class="tag ok">${tt('Exact match')}</i>` : `<i class="tag">${tt('{n}% match', { n: Math.round(a.score * 100) })}</i>`}${(a.flags || []).map(f => `<i class="tag warn">${tt(VLABEL[f] || f)}</i>`).join('')}${a.downloadable ? `<i class="tag">${ic('download')} ${tt('Downloadable')}</i>` : ''}</small></div><div class="acts"><button class="ib flat press" data-a="${act}play" data-i="${i}" aria-label="${t('play')}">${ic('play')}</button>${a.downloadable ? `<button class="ib flat press" data-a="${act}dl" data-i="${i}" aria-label="${tt('Download')}">${ic('download')}</button>` : ''}</div></div>`; }
// Plays the chosen version in place of the original (same queue position when the original is playing now).
async function useVersion(orig, c) { closeSheet(); if (orig && cur()?.id === orig.id) { const sv = await ensureSaved(c); S.queue[S.qi] = sv; await startCurrent({}); } else await playList([c], 0, { source: tt('Other versions') }); }
// "Download all" on a list: songs the provider allows are queued; the rest are reported (and auto-matched when that is on).
async function autoMatchMany(list) { let ok = 0, none = 0; for (const x of list) { const l = await cached('alt:' + (x.key || x.id), 720, () => HUB.findAlternatives(x, { enabled: hubEnabled() })).catch(() => []); const b = HUB.bestStrict(l); if (b && !isDl(canon(b.track)) && !dqJob(b.track.id)) { await downloadTrack(b.track, true); ok++; } else none++; }
  toast(tt('Auto-match: {a} exact matches queued, {b} songs have no downloadable match', { a: ok, b: none })); }
const dlSubtitle = () => { const a = DQ.jobs.filter(j => j.st === 'downloading' || j.st === 'queued').length, f = DQ.jobs.filter(j => j.st === 'failed').length, p = DQ.jobs.filter(j => j.st === 'paused').length;
  return a ? tt('{n} downloads in progress', { n: a }) : p ? tt('{n} paused', { n: p }) : f ? tt('{n} failed', { n: f }) : tt('{n} songs · {s}', { n: S.tracks.filter(isDl).length, s: mb(S.tracks.filter(isDl).reduce((a, x) => a + (x.size || 0), 0)) }); };
function dqSummary() { const J = DQ.jobs; if (!J.length) return '<div id="dqsum"></div>'; const tot = J.reduce((a, j) => a + (j.total || 0), 0), got = J.reduce((a, j) => a + (j.got || 0), 0);
  const pct = tot ? Math.floor(got / tot * 100) : 0, f = J.filter(j => j.st === 'failed').length, run = J.some(j => j.st === 'downloading' || j.st === 'queued'), paused = J.some(j => j.st === 'paused'); const C = 2 * Math.PI * 34;
  const status = run ? (dqNetOk() ? tt('Downloading') : S.set.net.dlWifi ? tt('Waiting for Wi-Fi') : tt('Waiting for internet')) : paused ? tt('Paused') : tt('Stopped');
  return `<div id="dqsum" class="dqsum glass"><div class="dqtop"><svg class="dqring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34"/><circle class="v" cx="40" cy="40" r="34" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct / 100)}"/><text x="40" y="46">${pct}%</text></svg>
<div class="grow"><b>${J.length - f ? tt('{n} downloads in progress', { n: J.length - f }) : tt('{n} failed', { n: f })}</b><small class="mut">${status}</small>${f ? `<small class="bad">${tt('{n} failed', { n: f })}</small>` : ''}</div></div>
<div class="dqbtns">${run ? `<button class="btn press" data-a="dqall" data-v="pause">${ic('pause')} ${tt('Pause all')}</button>` : `<button class="btn pri press" data-a="dqall" data-v="resume">${ic('play')} ${tt('Resume all')}</button>`}${f ? `<button class="btn press" data-a="dqall" data-v="retry">${ic('repeat')} ${tt('Retry failed')}</button>` : ''}<button class="btn flat bad press" data-a="dqall" data-v="cancel">✕ ${tt('Cancel all')}</button></div></div>`; }
function dqRow(j) { const pct = j.total ? Math.min(99, Math.floor(j.got / j.total * 100)) : 0; const x = j.meta;
  const btn = j.st === 'downloading' || j.st === 'queued' ? `<button class="ib press" data-a="dqone" data-v="pause" data-id="${j.id}" aria-label="${tt('Pause')}">${ic('pause')}</button>` : j.st === 'paused' ? `<button class="ib press" data-a="dqone" data-v="resume" data-id="${j.id}" aria-label="${tt('Resume')}">${ic('play')}</button>` : `<button class="ib acc press" data-a="dqone" data-v="resume" data-id="${j.id}" aria-label="${tt('Retry')}">${ic('repeat')}</button>`;
  return `<div class="dqrow glass ${j.st}" data-dq="${j.id}">${art(x)}<div class="grow"><b>${esc(x.title)}</b><small class="mut">${srcTag(x)}${esc(x.artist)}</small><small class="dqm ${j.st === 'failed' ? 'bad' : ''}">${esc(dqLine(j))}</small><span class="dqbar"><i style="width:${j.st === 'failed' ? 100 : pct}%"></i></span></div>${btn}<button class="ib flat press" data-a="dqone" data-v="cancel" data-id="${j.id}" aria-label="${tt('Cancel')}">✕</button></div>`; }
const DSORT = [['dl', 'Recently downloaded'], ['name', 'Alphabetical'], ['artist', 'Artist'], ['album', 'Album'], ['size', 'File size'], ['dur', 'Duration']];
function dlPage() {
  const tab = S.dtab || 'done', J = DQ.jobs; const sort = S.dsort2 || 'dl', grp = S.dgrp || 'songs', q = (S.dlq || '').toLowerCase().trim();
  let l = S.tracks.filter(isDl); if (q) l = l.filter(x => `${x.title} ${x.artist} ${x.album || ''}`.toLowerCase().includes(q));
  const by = { dl: (a, b) => (b.downloaded || 0) - (a.downloaded || 0), name: (a, b) => a.title.localeCompare(b.title), artist: (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title), album: (a, b) => (a.album || '').localeCompare(b.album || '') || a.title.localeCompare(b.title), size: (a, b) => (b.size || 0) - (a.size || 0), dur: (a, b) => (b.duration || 0) - (a.duration || 0) };
  l.sort(by[sort] || by.dl); S.lists.dlv = l; const size = l.reduce((a, x) => a + (x.size || 0), 0);
  const head = `<div class="dlhead"><div class="grow"><h1 class="ttl">${tt('Downloads')}</h1><small class="mut" id="dlsub">${dlSubtitle()}</small></div><button class="ib press ${S.dlqOpen ? 'on' : ''}" data-a="dlqopen" aria-label="${t('search')}">${ic('search')}</button></div>
${S.dlqOpen ? `<label class="dlsearch glass">${ic('search')}<input id="dlq" type="search" value="${esc(S.dlq || '')}" placeholder="${tt('Search downloads')}" aria-label="${tt('Search downloads')}"></label>` : ''}
<div class="dseg" role="tablist"><button role="tab" class="press ${tab === 'done' ? 'on' : ''}" aria-selected="${tab === 'done'}" data-a="dtab" data-v="done">${ic('check')} ${tt('Downloaded')}</button><button role="tab" class="press ${tab === 'prog' ? 'on' : ''}" aria-selected="${tab === 'prog'}" data-a="dtab" data-v="prog">${ic('download')} ${tt('In progress')}${J.length ? `<i class="badge">${J.length}</i>` : ''}</button></div>`;
  const grpQ = [['downloading', tt('Active')], ['queued', tt('Queued')], ['paused', tt('Paused')], ['failed', tt('Failed')]].map(([st, n]) => { const g = J.filter(j => j.st === st); return g.length ? `<h3 class="ogh">${n} <small class="tag">${g.length}</small></h3><div class="dqlist">${g.map(dqRow).join('')}</div>` : ''; }).join('');
  if (tab === 'prog') return head + dqSummary() + (J.length ? grpQ : empty(tt('Nothing downloading. Tap the download button on a song, album or playlist.'), `<button class="btn pri press" data-a="nav" data-v="search">${ic('search')} ${tt('Find music')}</button>`));
  const chips = `<div class="chips dchips"><button class="chip press" data-a="dsortmenu">↓ ${tt(DSORT.find(s => s[0] === sort)[1])} ▾</button><i class="vsep"></i>${[['songs', 'Songs'], ['albums', 'Albums'], ['artists', 'Artists'], ['playlists', 'Playlists']].map(([v, n]) => `<button class="chip press ${grp === v ? 'on' : ''}" data-a="dgrp" data-v="${v}" aria-pressed="${grp === v}">${tt(n)}</button>`).join('')}</div>`;
  const note = `<p class="onote ${S.online ? '' : 'off'}">${ic(S.online ? 'check' : 'offline')} ${S.online ? tt('Downloaded songs are saved inside LUMA TUNE on this phone and play without internet.') : tt('You are offline — these songs play from your phone.')}</p>`;
  if (!S.tracks.some(isDl)) return head + chips + empty(tt('No downloads yet. Songs that their provider allows to be downloaded have a download button.'), `<button class="btn pri press" data-a="nav" data-v="search">${ic('search')} ${tt('Find music')}</button>`);
  const groupBy = k => { const m = new Map(); for (const x of l) { const g = (x[k] || tt('Unknown')).trim(); const o = m.get(g) || { name: g, n: 0, size: 0, x }; o.n++; o.size += x.size || 0; m.set(g, o); } return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)); };
  let body;
  if (grp === 'albums' || grp === 'artists') { const k = grp === 'albums' ? 'album' : 'artist'; const G = groupBy(k); body = `<div class="dgrid">${G.map(g => `<button class="dcard press" data-a="dfilt" data-k="${k}" data-v="${esc(g.name)}">${art(g.x, 'sq')}<b>${esc(g.name)}</b><small class="mut">${tt('{n} songs', { n: g.n })} · ${mb(g.size)}</small></button>`).join('')}</div>`; }
  else if (grp === 'playlists') { const P2 = S.playlists.map(p => { const pl = plTracks(p); const d = pl.filter(isDl); return { p, n: d.length, all: p.keys.length, size: d.reduce((a, x) => a + (x.size || 0), 0), x: d[0] || pl[0] }; }).filter(o => o.n);
    body = P2.length ? `<div class="list">${P2.map(o => `<button class="t press" data-a="openpl" data-v="${esc(o.p.name)}" style="grid-template-columns:52px minmax(0,1fr) auto">${art(o.x)}<div><b>${esc(o.p.name)}</b><small>${tt('{a} of {b} songs downloaded', { a: o.n, b: o.all })} · ${mb(o.size)}</small></div>${o.n < o.all ? `<span class="tag">${o.all - o.n}</span>` : `<span class="dlb">${ic('check')}</span>`}</button>`).join('')}</div>` : `<p class="mut">${tt('No playlist has downloaded songs yet. Open a playlist and tap Download all.')}</p>`; }
  else body = `<div class="dsec"><span class="sqi">♪</span><div class="grow"><b>${tt('Songs')}</b><small class="mut">${tt('{n} songs', { n: l.length })} · ${mb(size)}</small></div><button class="ib acc press" data-a="shufflectx" data-c="dlv" aria-label="${t('shuffle')}">${ic('shuffle')}</button><button class="btn pri press" data-a="playctx" data-c="dlv">${ic('play')} ${t('playAll')}</button></div>
<div class="list" role="list">${l.map((x, i) => `<div class="t dlt press ${cur()?.id === x.id ? 'now' : ''}" role="listitem" tabindex="0" data-a="play" data-c="dlv" data-i="${i}">${art(x)}<div><b>${esc(x.title)}</b><small>${srcTag(x)}${esc(x.artist)}</small><small class="dmeta">${fmt(x.duration)} · ${mb(x.size)}</small></div><div class="acts"><button class="ib flat" data-a="menu" data-id="${x.id}" aria-label="${t('more')}">${ic('vmore')}</button></div></div>`).join('') || `<p class="mut">${tt('No downloads match “{q}”.', { q: esc(S.dlq) })}</p>`}</div>`;
  const all = S.tracks.filter(isDl); const nAlb = new Set(all.map(x => x.album).filter(a => a && !/^(Audius|Internet Archive)$/.test(a))).size, nArt = new Set(all.map(x => x.artist)).size, nPl = S.playlists.filter(p => plTracks(p).some(isDl)).length;
  const stats = `<div class="dstats glass" role="group" aria-label="${tt('Downloaded')}">${[[all.length, t('songs')], [nAlb, t('albums')], [nArt, t('artists')], [nPl, t('playlists')]].map(([n, l]) => `<div><b>${n}</b><small>${l}</small></div>`).join('')}<div class="wide"><b>${mb(all.reduce((a, x) => a + (x.size || 0), 0))}</b><small>${tt('{n} files on this device', { n: all.length })}</small></div></div>`;
  return head + stats + chips + note + body;
}
async function removeDownload(x) { const t0 = canon(x); if (!isDl(t0)) return; await patchTrack(t0, { blob: null, size: 0, downloaded: null, artData: null }); toast(tt('Download removed')); rerenderKeep(); }
function rerenderKeep() {
  if (S.page === 'library' || S.page === 'online' || S.page === 'downloads' || S.page === 'settings') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; }
  else if (S.page === 'album') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; }
  else { if (S.page === 'search' && S.lists.shub?.[0]) { const tp = $('#s-songs .topres'); if (tp) tp.outerHTML = topResult(S.lists.shub[0], 'shub'); }
  for (const ctx of ['sau', 'sia', 'shub1', 'gau', 'gia', 'ov', 'hgenre', 'hmood']) { const l = S.lists[ctx]; if (!l) continue; $$(`[data-c="${ctx}"].t`).forEach(el => { const i = +el.dataset.i, x = l[i]; if (x) el.outerHTML = rowHtml(x, i, ctx); }); } }
}
const setLyrics = (tr, text, src = '') => patchTrack(tr, { lyrics: text, lyrTs: Date.now(), lyrSrc: src || '' }).then(() => saveAll());
const dl = (name, text, type = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };

/* ---------- cloud sync (per-key merge, optimistic concurrency, retry) ---------- */
function payload() {
  const settings = {}, settingsTs = {}; for (const [k, v] of Object.entries(S.set)) if (!NOSYNC.has(k)) { settings[k] = v; settingsTs[k] = S.set.setTs[k] || 0; }
  const favs = {}, lyrics = {}; for (const x of S.tracks) { if (x.favorite || x.favTs) favs[x.key] = { on: !!x.favorite, t: x.favTs || 0 }; if (x.lyrics) lyrics[x.key] = { text: x.lyrics, t: x.lyrTs || 0 }; }
  const playlists = [...S.playlists.map(p => ({ updated: 0, ...p })), ...Object.entries(S.plDeleted).map(([id, ts]) => ({ id, deleted: true, updated: ts, name: '', keys: [] }))];
  return { v: 4, settings, settingsTs, playlists, favs, lyrics, history: S.history.slice(-300).map(h => ({ k: h.key, t: h.t, ...(h.p != null ? { p: h.p } : {}) })), online: OL.mergeOnline(S.tracks.filter(isOnline), []) };
}
async function applyMerged(m) {
  const keepLocal = Object.fromEntries([...NOSYNC].map(k => [k, S.set[k]]));
  S.set = { ...S.set, ...m.settings, ...keepLocal, setTs: { ...S.set.setTs, ...m.settingsTs } }; lastSet = JSON.stringify(S.set);
  for (const o of m.online || []) if (!S.tracks.some(x => x.key === o.key)) { const x = { ...o }; S.tracks.push(x); await store.putTrack(x).catch(() => { }); }
  S.playlists = m.playlists.filter(p => !p.deleted).map(({ deleted, ...p }) => p); S.plDeleted = Object.fromEntries(m.playlists.filter(p => p.deleted).map(p => [p.id, p.updated]));
  for (const x of S.tracks) { const f = m.favs[x.key], l = m.lyrics[x.key]; const patch = {}; if (f && (f.on !== !!x.favorite) && f.t >= (x.favTs || 0)) Object.assign(patch, { favorite: f.on, favTs: f.t }); if (l && l.text !== x.lyrics && l.t >= (x.lyrTs || 0)) Object.assign(patch, { lyrics: l.text, lyrTs: l.t }); if (Object.keys(patch).length) await patchTrack(x, patch); }
  const known = new Map(S.history.map(h => [h.key + '@' + h.t, h])); S.history = m.history.map(h => known.get(h.k + '@' + h.t) || { id: S.tracks.find(x => x.key === h.k)?.id, key: h.k, t: h.t, ...(h.p != null ? { p: h.p } : {}) });
  if (m.settings.lang) setLang(m.settings.lang); applyTheme(); applyAudioSettings();
}
function syncLabel() { const s = S.sync; if (!S.online) return t('syncOffline'); return s.state === 'syncing' ? t('syncing') : s.state === 'error' ? t('syncError') : s.state === 'ok' ? `${t('synced')} ${new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '—'; }
function setSync(state) { S.sync.state = state; if (state === 'ok') S.sync.at = Date.now(); const p = $('#cloud-pill'); if (p && S.user) p.textContent = '☁ ' + syncLabel(); const e = $('#sync-state'); if (e) e.textContent = syncLabel(); }
let syncT, syncRetry = 0;
function queueSync(delay = 2500) { if (!S.user || !flag('cloud_sync')) return; clearTimeout(syncT); syncT = setTimeout(() => syncNow().catch(() => { }), delay); }
async function syncNow(manual = false) {
  if (!S.user || !flag('cloud_sync')) return; if (!S.online) { setSync('offline'); return; } if (S.syncing) return; S.syncing = true; setSync('syncing');
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await cloud.pull(S.user.id); const L = payload(); const m = mergeSync(L, remote?.data || {}); m.online = OL.mergeOnline(L.online, remote?.data?.online || []); await applyMerged(m);
      const { conflicts, ...data } = m; const r = await cloud.pushSafe(data, remote?.updated_at || null);
      if (!r.conflict) { S.sync.base = r.updated_at; if (conflicts.length && manual) toast(`Merged ${conflicts.length} change(s) from your other devices`); break; }
    }
    await store.kvSet('settings', S.set); await store.kvSet('playlists', S.playlists); await store.kvSet('plDeleted', S.plDeleted); await store.kvSet('history', S.history.slice(-1000));
    syncRetry = 0; setSync('ok'); if (S.page !== 'admin' && S.page !== 'settings' && manual) render();
  } catch (e) { console.warn('sync', e); setSync('error'); syncRetry++; queueSync(Math.min(60000, 5000 * 2 ** (syncRetry - 1))); if (manual) toast(t('syncError') + ': ' + e.message); }
  finally { S.syncing = false; }
}
window.addEventListener('online', () => { S.online = true; toast(t('online')); render(); queueSync(500); lbFlush(); });
window.addEventListener('offline', () => { S.online = false; setSync('offline'); render(); });

/* ---------- session / devices / notifications ---------- */
const deviceId = () => { let d = localStorage.getItem('luma-device-id'); if (!d) { d = uid().replace(/-/g, '').slice(0, 24); localStorage.setItem('luma-device-id', d); } return d; };
const deviceLabel = () => { const ua = navigator.userAgent; const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'; const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'device'; return `${b} on ${o}${window.Capacitor ? ' (app)' : ''}`; };
async function onSession(session) {
  const prevUser = S.user?.id; S.user = session?.user || null; S.profile = null; S.perms = []; S.rolePerms = null;
  if (S.user) {
    try {
      S.profile = await cloud.profile(S.user.id); if (S.profile?.suspended) { toast('This account is suspended' + (S.profile.suspended_reason ? ': ' + S.profile.suspended_reason : '')); await cloud.signOut(); return; }
      if (S.profile?.language && !S.set.lang) setLang(S.profile.language);
      const dev = await cloud.recordDevice({ id: deviceId(), label: deviceLabel(), platform: window.Capacitor ? 'android-app' : 'web', ua: navigator.userAgent.slice(0, 300) }).catch(() => null);
      if (dev?.revoked) { toast('This device was signed out from your account settings'); await cloud.signOut(); return; }
      if (S.profile?.role === 'user' && (S.user.identities || []).some(i => i.provider === 'google')) { const st = await cloud.setupStatus().catch(() => null); if (st && !st.owner_exists && st.google_linked && await cloud.claimOwnership().catch(() => false)) { S.profile = await cloud.profile(S.user.id); toast(tt('Welcome, owner! The admin dashboard is in Settings.')); } }
      S.perms = await cloud.perms().catch(() => []); S.notifs = await cloud.notifications().catch(() => []);
      if (prevUser !== S.user.id) syncNow();
    } catch (e) { console.warn(e); toast('Signed in, but loading your account failed: ' + e.message); }
  }
  await loadServerInfo(); render();
}
async function loadServerInfo() { if (!cloudEnabled) return; try { S.app = await cloud.settings(); const f = await cloud.flags(); S.flags = Object.fromEntries(f.map(x => [x.key, x.enabled])); S.anns = (await cloud.announcements()).filter(a => new Date(a.publish_at) <= new Date() && (!a.expires_at || new Date(a.expires_at) > new Date())); S.curated = await cloud.curated().catch(() => []); applyBranding(); } catch (e) { console.warn(e); } }
setInterval(async () => { if (S.user && S.online && !document.hidden) { S.notifs = await cloud.notifications().catch(() => S.notifs); const u = S.notifs.filter(n => !n.read_at).length; $('#bell-dot').hidden = !(u || S.anns.length); } }, 120000);
let errCount = 0; function reportError(msg, ctx) { if (!S.user || errCount++ > 5) return; cloud.logError(msg, { v: APP_VERSION, ...ctx }).catch(() => { }); }
window.addEventListener('error', e => reportError(String(e.message || e.error), { src: String(e.filename || '').split('/').pop(), line: e.lineno }));
window.addEventListener('unhandledrejection', e => reportError('unhandled: ' + String(e.reason?.message || e.reason)));

/* ---------- auth modal & re-authentication ---------- */
// v4.1.1 sign-in: e-mail sign-ups are confirmed automatically (you are signed in right away); Google opens only when the project has it
// switched on; every Supabase error is translated into a clear English/Filipino message with the next step as a button.
function authModal(mode = 'in', email = '') {
  const up = mode === 'up'; const closed = !flag('signups');
  openModal(`<h2 class="mh">${up ? tt('Create your LUMA TUNE account') : tt('Welcome back')}</h2><p class="mut" style="font-size:14px">${up ? (closed ? esc(S.app.registration_message || tt('New registrations are closed right now.')) : tt('Free forever. Anyone can sign up and start right away — no email confirmation needed.')) : tt('Sign in to sync your music life.')}</p>
<button class="btn gbtn" data-a="google"><span class="gg" aria-hidden="true">G</span> ${tt('Continue with Google')}</button><small class="mut gnote">${tt('Google sign-in is still in testing. If Google says access is blocked, use email and password below — it works for everyone.')}</small><div class="ordiv"><span>${tt('or use email')}</span></div><label class="fld"><span>Email</span><input type="email" id="em" autocomplete="email" maxlength="254" value="${esc(email)}"></label><label class="fld"><span>${tt('Password (min 8 characters)')}</span><input type="password" id="pw" minlength="8" autocomplete="${up ? 'new-password' : 'current-password'}"></label>${up && closed ? '' : `<button class="btn pri" data-a="${up ? 'signup' : 'signin'}">${up ? tt('Create account') : tt('Sign in')}</button>`}
<div id="auth-msg" class="authmsg" role="alert" hidden></div>
<div class="row" style="justify-content:space-between"><button class="link" data-a="magic" data-mail="1">${tt('Email me a magic link')}</button>${up ? '' : `<button class="link" data-a="forgot" data-mail="1">${tt('Forgot password?')}</button>`}</div><button class="link" data-a="authmode" data-v="${up ? 'in' : 'up'}">${up ? tt('I already have an account') : tt('Create a new account')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: tt('Account') });
  mailCooldownTick();
}
const MAIL_CD = 'luma-mail-cooldown';
const mailCooldown = () => Math.max(0, (+localStorage.getItem(MAIL_CD) || 0) - Date.now());
const setMailCooldown = ms => { localStorage.setItem(MAIL_CD, String(Date.now() + ms)); mailCooldownTick(); };
function mailCooldownTick() { clearTimeout(mailCooldownTick.h); const left = mailCooldown(); $$('[data-mail]').forEach(b => { if (!b.dataset.label) b.dataset.label = b.textContent; b.disabled = left > 0; b.textContent = left > 0 ? `${b.dataset.label} (${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')})` : b.dataset.label; });
  if (left > 0 && $$('[data-mail]').length) mailCooldownTick.h = setTimeout(mailCooldownTick, 1000); }
function authErr(e) {
  const m = String(e?.message || e || ''), c = String(e?.code || ''), x = m + ' ' + c;
  if (/rate.?limit|over_email_send_rate_limit|too many/i.test(x)) { setMailCooldown(60 * 60000); return { msg: tt('Too many emails sent. Check your Gmail for the last confirmation/reset email, or wait about an hour, or use Continue with Google.'), acts: ['google'] }; }
  if (/not confirmed|email_not_confirmed/i.test(x)) return { msg: tt('Your email is not confirmed yet. Open the latest LUMA TUNE email in Gmail and tap “Confirm your email address”, then sign in. (Hindi pa kumpirmado ang email mo.)'), acts: ['resend', 'google'] };
  if (/invalid login credentials|invalid_credentials|invalid_grant/i.test(x)) return { msg: tt('Wrong email or password. (Mali ang email o password.) If you signed up before and never confirmed, resend the confirmation email or reset your password — or use Continue with Google.'), acts: ['forgot', 'resend', 'google'] };
  if (/already registered|already been registered|user_already_exists/i.test(x)) return { msg: tt('We could not create a new account with this email. If you already have one, sign in or reset your password.'), acts: ['signin', 'forgot'] };
  if (/provider is not enabled|unsupported provider|google_disabled/i.test(x)) return { msg: tt('Google sign-in isn’t available yet. Please use email and password for now.') };
  if (/weak|password should|at least/i.test(x)) return { msg: tt('Choose a stronger password (at least 8 characters, not a common one).') };
  if (/signups? not allowed|registrations are closed/i.test(x)) return { msg: esc(S.app.registration_message || tt('New registrations are closed right now.')) };
  if (/failed to fetch|networkerror|load failed|could not reach/i.test(x)) return { msg: tt('Can’t reach the sign-in server. Check your internet connection and try again.') };
  if (/expired|otp_expired|invalid.*link/i.test(x)) return { msg: tt('That email link has expired or was already used. Sign in, or ask for a new link.'), acts: ['resend', 'forgot'] };
  return { msg: esc(m || tt('Something went wrong')) };
}
function showAuthMsg(info, ok = false) { const el = $('#auth-msg'); if (!el) { toast(info.msg.replace(/<[^>]+>/g, '')); return; } el.hidden = false; el.className = 'authmsg ' + (ok ? 'ok' : 'err');
  const B = { resend: `<button class="btn sm" data-a="resend" data-mail="1">${tt('Resend confirmation email')}</button>`, forgot: `<button class="btn sm" data-a="forgot" data-mail="1">${tt('Forgot password?')}</button>`, google: `<button class="btn sm" data-a="google">${tt('Continue with Google')}</button>`, signin: `<button class="btn sm" data-a="authmode" data-v="in">${tt('Sign in')}</button>` };
  el.innerHTML = `<p>${info.msg}</p>${info.acts?.length ? `<div class="row">${info.acts.map(a => B[a]).join('')}</div>` : ''}`; mailCooldownTick(); }
async function authGuard(fn) { try { return await fn(); } catch (e) { log('auth', e.message, e.code || ''); cloud.reportAuthEvent?.('auth_error', { code: e.code || '', msg: String(e.message).slice(0, 120) }).catch(() => { }); showAuthMsg(authErr(e)); return false; } }
function checkEmailScreen(email) { openModal(`<h2 class="mh">📩 ${tt('Check your Gmail')}</h2><p>${tt('We sent a confirmation email to {e}. Open it and tap “Confirm your email address”. You will come back here signed in.', { e: `<b>${esc(email)}</b>` })}</p><p class="mut sm">${tt('Not there? Check Spam or Promotions. The link works for one hour.')}</p><a class="btn pri" href="https://mail.google.com/mail/u/0/#search/from%3Asupabase" target="_blank" rel="noopener">${tt('Open Gmail')}</a><button class="btn" data-a="resend" data-mail="1" data-email="${esc(email)}">${tt('Resend confirmation email')}</button><div id="auth-msg" class="authmsg" role="alert" hidden></div><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: tt('Check your Gmail') }); mailCooldownTick(); }
async function googleSignIn() {
  let on = true; try { const p = await cloud.providers?.(); if (p && p.google === false) on = false; } catch { } if (!on) throw Object.assign(new Error('Google sign-in is not enabled'), { code: 'google_disabled' });
  await cloud.google(); if (isNative()) showAuthMsg({ msg: tt('Finish signing in with Google in the browser window. LUMA TUNE opens again when you are done.') }, true);
}
// Returning from an email link or Google (web): Supabase puts the result in the URL hash (implicit flow) or ?code= (links made by the app).
const AUTH_RET = (() => { try { const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search); return { err: h.get('error_description') || q.get('error_description'), errCode: h.get('error_code') || q.get('error_code') || h.get('error') || q.get('error'), code: q.get('code'), type: h.get('type') || q.get('type'), token: h.has('access_token') }; } catch { return {}; } })();
async function handleAuthReturn(session) {
  const r = AUTH_RET; if (!r.err && !r.code && !r.token) return; const clean = () => history.replaceState(null, '', location.pathname + '#home');
  if (r.err) { clean(); openModal(`<h2 class="mh">${tt('Sign-in did not finish')}</h2><div id="auth-msg" class="authmsg" role="alert" hidden></div><button class="btn pri" data-a="auth">${tt('Sign in')}</button><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: tt('Sign-in') }); showAuthMsg(r.errCode === 'access_denied' && !/expired/i.test(r.err) ? { msg: tt('Google sign-in was cancelled or not allowed for this Google account.') } : authErr(new Error(r.err + ' ' + (r.errCode || '')))); return; }
  if (r.code && !session) { clean(); toast(tt('Your email is confirmed. Sign in with your password.')); authModal('in'); return; }
  if (session) { clean(); if (r.type === 'recovery') A.newpassword(); else toast(r.type === 'signup' ? tt('Email confirmed — you are signed in.') : tt('Signed in. You will stay signed in on this device.')); }
}
// Android app: Google sign-in comes back through the com.lumatune.app://auth-callback deep link (PKCE code exchange).
async function handleNativeAuthUrl(url) {
  if (!url || !url.startsWith(NATIVE_CALLBACK)) return; try { window.Capacitor?.Plugins?.Browser?.close?.()?.catch?.(() => { }); } catch { }
  const u = new URL(url.replace(NATIVE_CALLBACK, 'https://cb.local/')); const h = new URLSearchParams(u.hash.slice(1)); const err = u.searchParams.get('error_description') || h.get('error_description');
  if (err) { authModal('in'); showAuthMsg(authErr(new Error(err))); return; }
  try { await initCloud(); const code = u.searchParams.get('code'); if (code) await cloud.exchangeCode(code); else if (h.get('access_token')) await cloud.setSessionTokens(h.get('access_token'), h.get('refresh_token')); else return;
    closeModal(); await onSession(await cloud.session()); toast(tt('Signed in with Google. You will stay signed in on this device.')); } catch (e) { authModal('in'); showAuthMsg(authErr(e)); }
}
const creds = () => ({ email: $('#em').value.trim(), password: $('#pw').value });
const validEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 254;
async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg && r !== false) toast(okMsg); return r; } catch (e) { toast(e.message || 'Something went wrong'); return false; } }
// Sensitive owner actions ask for the password again (signInWithPassword). Valid for 5 minutes. The DATABASE still checks permissions.
function reauth() {
  if (!S.user) return Promise.resolve(false); if (S.reauthAt && Date.now() - S.reauthAt < 5 * 60000) return Promise.resolve(true);
  return new Promise(res => {
    S.reauthCb = res; openModal(`<h2 class="mh">Confirm it's you</h2><p class="mut" style="font-size:14px">This is a sensitive action. Enter the password for ${esc(S.user.email)}.</p><label class="fld"><span>Password</span><input type="password" id="reauth-pw" autocomplete="current-password"></label><div class="row"><button class="btn pri" data-a="reauth-ok">Confirm</button><button class="btn sm" data-a="reauth-cancel">${t('cancel')}</button></div><small class="mut">Signed up with Google only? Set a password first with “Forgot password?” on the sign-in screen.</small>`, { label: 'Confirm password', noHistory: true });
  });
}

/* ---------- assistant / voice ---------- */
const HELP = 'I can: play / pause / next / previous · play <song or artist> · play playlist <name> · open playlist <name> · create playlist of <artist|favorites> · recommend · show my favorites · organize my library · open lyrics (full screen) · volume 40 / louder / quieter / mute · shuffle on/off · repeat · what is playing. Filipino works too: “ihinto”, “susunod”, “patugtugin ang …”, “hinaan”.';
async function organizeLibrary() {
  if (!S.tracks.length) return 'Your library is empty — add music first.';
  const upsert = (name, keys) => { let p = S.playlists.find(x => x.name === name && x.auto); if (!p) { p = { id: uid(), name, keys: [], auto: true }; S.playlists.push(p); } p.keys = keys; touchPl(p); };
  const most = topBy(S.history, S.tracks, 'track', 25).map(x => x.track.key); if (most.length) upsert('Most played', most);
  upsert('Recently added', [...S.tracks].sort((a, b) => b.added - a.added).slice(0, 25).map(x => x.key));
  const liked = S.tracks.filter(x => x.favorite).map(x => x.key); if (liked.length) upsert('Liked songs', liked);
  const unknown = S.tracks.filter(x => x.artist === 'Unknown artist').length, broken = S.tracks.filter(x => x.broken).length;
  const dupKey = new Map(); S.tracks.forEach(x => { const k = (x.title + '|' + x.artist).toLowerCase(); dupKey.set(k, (dupKey.get(k) || 0) + 1); }); const dups = [...dupKey.values()].filter(n => n > 1).length;
  saveAll(); return `Organized: updated smart playlists “Most played”, “Recently added”${liked.length ? ', “Liked songs”' : ''}. ${unknown ? unknown + ' song(s) have no artist tag. ' : ''}${dups ? dups + ' possible duplicate title(s). ' : ''}${broken ? broken + ' damaged file(s) — remove them in Storage.' : 'No damaged files.'}`;
}
async function runCommand(c, raw) {
  switch (c.type) {
    case 'help': return HELP;
    case 'play': toggle(); return cur() ? 'Playing.' : 'Starting your library.'; case 'pause': eng.pause(); return 'Paused.'; case 'next': next(); return 'Next song.'; case 'prev': prev(); return 'Previous song.';
    case 'mute': setMuted(true); return 'Muted.'; case 'unmute': setMuted(false); return 'Unmuted.';
    case 'shuffle': if (cur()) setShuffle(c.on); S.shuffle = c.on; return `Shuffle ${c.on ? 'on' : 'off'}.`; case 'repeat': S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off'; renderPlayer(); return `Repeat: ${S.repeat}.`;
    case 'lyrics': if (!cur()) return 'Play a song first.'; S.lyrFs = !!c.fullscreen; openPlayer('lyrics'); return c.fullscreen ? 'Lyrics in full screen.' : 'Opening lyrics.'; case 'queue': if (!cur()) return 'Nothing is queued yet.'; openPlayer('queue'); return 'Here is your queue.';
    case 'volume': setVolume(c.value); return `Volume ${Math.round(c.value * 100)}%.`; case 'volume-delta': setVolume(S.set.vol + c.delta); return `Volume ${Math.round(S.set.vol * 100)}%.`;
    case 'favorites': { const l = S.tracks.filter(x => x.favorite); S.ltab = 'favorites'; S.lview = null; S.openPl = null; go('library'); return l.length ? `You have ${l.length} favorite${l.length > 1 ? 's' : ''}: ${l.slice(0, 5).map(x => x.title).join(', ')}${l.length > 5 ? '…' : ''}` : 'No favorites yet — tap ♡ on a song.'; }
    case 'organize': return organizeLibrary();
    case 'info': { const x = cur(); if (!x) return 'Nothing is playing.'; const kbps = x.size && x.duration ? Math.round(x.size * 8 / x.duration / 1000) : null; return `${x.title} — ${x.artist}${x.album ? ` (${x.album}${x.year ? ', ' + x.year : ''})` : ''}. ${fmt(x.duration)} long${x.format ? ', ' + x.format.toUpperCase() : ''}${kbps ? `, about ${kbps} kbps` : ''}. ${x.source === 'local' ? 'Imported file stored on this device.' : isDl(x) ? 'Downloaded for offline listening.' : x.source === 'archive' ? 'Streaming from the Internet Archive.' : 'Streaming from Audius.'} Played ${S.history.filter(h => h.key === x.key).length} time(s).`; }
    case 'play-playlist': case 'open-playlist': { const p = S.playlists.find(x => x.name.toLowerCase() === c.name) || S.playlists.find(x => x.name.toLowerCase().includes(c.name)); if (!p) return `I couldn't find a playlist named “${c.name}”.`; if (c.type === 'play-playlist') { const l = plTracks(p); if (!l.length) return `${p.name} has no songs on this device.`; playList(l, 0); return `Playing playlist ${p.name} (${l.length} songs).`; } S.ltab = 'playlists'; S.lview = null; S.openPl = p.id; go('library'); return `Opened ${p.name}.`; }
    case 'search': { const r = searchTracks(S.tracks, c.query); if (!r.length) { S.q = c.query; go('search'); return `Nothing in your library for “${c.query}”.${flag('discover') ? ' Searching online…' : ''}`; } if (c.autoplay) { playList(r, 0); return `Playing ${r[0].title} by ${r[0].artist}.`; } S.q = c.query; go('search'); return `Found ${r.length} match${r.length > 1 ? 'es' : ''}.`; }
    case 'make-playlist': { const q = c.query; let r = /favou?rite|liked|paborito/.test(q) ? S.tracks.filter(x => x.favorite) : searchTracks(S.tracks, q); if (!r.length) return `I found no songs matching “${q}”, so I didn't create a playlist.`; const p = { id: uid(), name: q[0].toUpperCase() + q.slice(1), keys: r.map(x => x.key), updated: Date.now() }; S.playlists.push(p); saveAll(); return `Created “${p.name}” with ${r.length} song${r.length > 1 ? 's' : ''}. Find it in Library → Playlists.`; }
    case 'recommend': { if (!S.tracks.length) return 'Add some music first and I can recommend from it.'; const r = recommend(S.tracks, S.history, 6); playList(r, 0, { source: t('recommended') }); return 'Based on what you play most, I queued:\n' + r.map(x => `• ${x.title} — ${x.artist}`).join('\n'); }
    default: {
      if (cloudEnabled && S.user && flag('ai_assistant') && S.online) { try { const out = await cloud.ai(raw, S.tracks.slice(0, 200).map(x => ({ title: x.title, artist: x.artist, album: x.album }))); if (out.action?.query) { const m = out.action.type === 'recommend' ? { type: 'recommend' } : { type: out.action.type === 'play' ? 'search' : out.action.type, query: out.action.query, autoplay: out.action.type === 'play' }; await runCommand(m, raw); } return out.reply || 'Done.'; } catch (e) { return 'AI is not available right now (' + e.message + '). ' + HELP; } }
      return 'I did not understand that. ' + HELP;
    }
  }
}
async function say(text) { text = String(text || '').trim().slice(0, 500); if (!text) return; S.chat.push({ me: 1, t: text }); const r = await runCommand(parseCommand(text), text); S.chat.push({ t: r }); S.chat = S.chat.slice(-60); if (S.page === 'assistant') { $('#view').innerHTML = P.assistant(); $('#chat').scrollTop = 1e6; } return r; }
let rec; function voice() {
  if (!flag('voice_commands')) return toast('Voice commands are disabled');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Voice control is not supported in this browser. Use the Assistant buttons or text box instead.');
  if (rec) { rec.stop(); return; }
  if (!S.set.micOk) { openModal(`<h2 class="mh">🎙 ${t('voiceAsk')}</h2><p class="mut">${t('voiceWhy')}</p><button class="btn pri" data-a="micallow">${t('allow')}</button><button class="btn" data-a="micbuttons">${t('useButtons')}</button>`, { label: t('voiceAsk') }); return; }
  rec = new SR(); rec.lang = getLang() === 'fil' ? 'fil-PH' : (navigator.language || 'en-US'); rec.interimResults = false; rec.maxAlternatives = 1;
  rec.onstart = () => { $('#mic').classList.add('on'); $('#mic').setAttribute('aria-pressed', 'true'); toast(t('listening')); }; rec.onend = () => { $('#mic').classList.remove('on'); $('#mic').setAttribute('aria-pressed', 'false'); rec = null; };
  rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { S.set.micOk = false; saveAll(); toast('Microphone permission was denied. Allow it in your browser settings, or use the Assistant buttons.'); } else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Voice error: ' + e.error); };
  rec.onresult = async e => { const text = e.results[0][0].transcript; const r = await say(text); toast(`“${text}” → ${String(r).split('\n')[0]}`); }; try { rec.start(); } catch { }
}

/* ---------- lyrics editor (manual correction + tap-to-sync) ---------- */
function lyricsEditor() {
  const tr = cur(); if (!tr) return; openModal(`<h2 class="mh">${t('lyrics')} — ${esc(tr.title)}</h2><p class="mut" style="font-size:13px">LRC: <code>[01:23.45]line</code>. Word-by-word (Enhanced LRC): <code>[01:23.45]&lt;01:23.45&gt;Hello &lt;01:24.10&gt;world</code>. Plain text also works.</p><textarea id="lyrta" spellcheck="false">${esc(tr.lyrics || '')}</textarea>
<div class="row" role="group" aria-label="Shift all timestamps"><span class="mut">Timing:</span><button class="btn sm" data-a="lyrshift" data-v="-0.5">−0.5 s</button><button class="btn sm" data-a="lyrshift" data-v="-0.1">−0.1 s</button><button class="btn sm" data-a="lyrshift" data-v="0.1">+0.1 s</button><button class="btn sm" data-a="lyrshift" data-v="0.5">+0.5 s</button><button class="btn sm" data-a="tapsync">${t('syncTool')}…</button></div>
<button class="btn pri" data-a="savelyr">${t('save')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: t('lyrics') });
}
function tapSync() {
  const text = $('#lyrta')?.value ?? cur()?.lyrics ?? ''; const lines = plainLines(text); if (!lines.length) return toast('Type or paste the lyrics first');
  S.tap = { lines: lines.map(x => ({ text: x, t: null })), i: 0 }; if (eng.deck.paused) { eng.seek(0); eng.play(); } drawTap();
}
function drawTap() { const s = S.tap; openModal(`<h2 class="mh">${t('syncTool')}</h2><p class="mut" style="font-size:13px">Press <b>Stamp</b> (or Enter) exactly when each line starts. ${fmt(eng.deck.currentTime)} / ${fmt(eng.deck.duration)}</p><div class="tap-list">${s.lines.map((l, i) => `<div class="${i === s.i ? 'on' : ''}">${l.t == null ? '—' : fmt(l.t) + '.' + String(Math.floor((l.t % 1) * 100)).padStart(2, '0')} · ${esc(l.text)}</div>`).join('')}</div><div class="row"><button class="btn pri" data-a="tapstamp" id="tapstamp">Stamp line ${Math.min(s.i + 1, s.lines.length)}/${s.lines.length}</button><button class="btn sm" data-a="tapundo">Undo</button><button class="btn sm" data-a="tapback">−3 s</button><button class="btn sm" data-a="tapdone">Finish</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button></div>`, { label: t('syncTool'), noHistory: true }); $('.tap-list .on')?.scrollIntoView({ block: 'center' }); }

/* ---------- actions ---------- */
function openFilter(type, value) { S.filter = { type, value }; S.lview = null; S.openPl = null; S.openShared = null; if (!$('#player').hidden) A.closeplayer(); S.page = 'library'; if (location.hash !== '#library') history.replaceState(history.state, '', '#library'); render(); S.filter = { type, value }; $('#main').scrollTop = 0; }
const A = {
  nav: v => { S.openPl = null; S.openShared = null; S.lview = null; S.filter = null; if (v === 'library') S.ltab = 'library'; if (!$('#player').hidden) A.closeplayer(); go(v); }, import: () => $('#file').click(), importdir: () => $('#dirfile').click(), closemodal: closeModal,
  closeplayer: () => { if (history.state?.layer === 'player') history.back(); else closePlayer(); },
  playall: () => playList([...S.tracks], 0, { source: t('library') }), shuffleall: () => { S.shuffle = true; playList([...S.tracks], Math.floor(Math.random() * S.tracks.length), { source: t('library') }); },
  play: (v, d) => { const l = S.lists[d.c]; if (l) playList(l, +d.i, { source: srcFor(d.c) }); }, playctx: (v, d) => playList(S.lists[d.c] || [], 0, { source: srcFor(d.c) }), shufflectx: (v, d) => { const l = S.lists[d.c] || []; if (!l.length) return; S.shuffle = true; playList(l, Math.floor(Math.random() * l.length), { source: srcFor(d.c) }); },
  fav: async (v, d) => { let x = byId(d.id) || findAny(d.id); if (!x) return; x = await ensureSaved(x); await patchTrack(x, { favorite: !x.favorite, favTs: Date.now() }); saveAll(); const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; if (!$('#player').hidden) renderPlayer(); refreshQueue(); toast(x.favorite ? tt('Added to Liked songs') : tt('Removed from Liked songs')); },
  toggle, prev, next: () => next(), shuffle: () => setShuffle(!S.shuffle), repeat: () => { S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off'; saveSession(); renderPlayer(); }, mute: () => setMuted(!S.set.muted),
  ptab: v => { if (v === 'queue') return openPlayer('queue'); S.ptab = v; if (v !== 'lyrics') S.lyrFs = false; lastLine = -1; renderPlayer(); }, jump: (v, d) => { closeHistory(); S.qi = +d.i; startCurrent(); }, qmove: (v, d) => { if (S.qlock) return toast(tt('The queue is locked')); closeModal(); moveQueue(+d.i, +d.i + +v); },
  unqueue: (v, d) => removeFromQueue(+d.i), seeklyric: (v, d) => { const l = S.lyr?.lines[+d.i]; if (l && S.lyr.synced) { eng.seek(l.t); if (eng.deck.paused) eng.play(); } },
  lyrfs: async () => { S.lyrFs = !S.lyrFs; renderPlayer(); try { if (S.lyrFs && !document.fullscreenElement) await $('#player').requestFullscreen?.(); else if (!S.lyrFs && document.fullscreenElement) await document.exitFullscreen(); } catch { } },
  lyropts: () => { const L = S.set.lyr; openModal(`<h2 class="mh">Lyrics display</h2><label>Text size <input type="range" min="16" max="44" value="${L.size}" data-lyr="size" aria-label="Lyrics text size"></label><label><span>Alignment</span><select data-lyr="align" style="width:auto"><option value="center" ${L.align !== 'left' ? 'selected' : ''}>Centre</option><option value="left" ${L.align === 'left' ? 'selected' : ''}>Left</option></select></label><label><span>${t('autoScroll')}</span><input class="sw" type="checkbox" data-lyr="autoScroll" ${L.autoScroll ? 'checked' : ''}></label><label><span>Word-by-word highlighting<small>Only when the lyrics contain word timestamps</small></span><input class="sw" type="checkbox" data-lyr="words" ${L.words ? 'checked' : ''}></label><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: 'Lyrics display' }); },
  del: (v, d) => { if (confirm('Remove this song from this device?')) removeTrack(d.id); },
  dsort: v => { S.dsort = v; render(); }, delsel: async () => { const ids = [...(S.dsel || [])]; if (!ids.length || !confirm(`Delete ${ids.length} song(s) from this device?`)) return; for (const id of ids) await removeTrack(id, true); S.dsel = new Set(); toast(`Deleted ${ids.length} song(s)`); render(); },
  delbroken: async () => { const b = S.tracks.filter(x => x.broken); if (!confirm(`Remove ${b.length} damaged file(s)?`)) return; for (const x of b) await removeTrack(x.id, true); render(); toast('Damaged files removed'); },
  persist: async () => { const r = await store.persist(); toast(r ? 'Storage will be kept' : 'The browser declined (install the app or use it more often, then try again)'); storageBar(); },
  ploffline: (v, d) => { const p = S.playlists.find(x => x.id === d.id); if (!p) return; p.offline = !p.offline; touchPl(p); saveAll(); render(); toast(p.offline ? `${p.name} marked as an offline playlist` : 'Unmarked'); },
  plfree: async (v, d) => { const p = S.playlists.find(x => x.id === d.id); const l = p ? plTracks(p) : []; if (!l.length || !confirm(`Delete the ${l.length} audio file(s) in “${p.name}” from this device? The playlist itself stays.`)) return; for (const x of l) await removeTrack(x.id, true); render(); toast('Files deleted'); },
  newofflinepl: async () => { const ids = [...(S.dsel || [])]; if (!ids.length) return toast('Select songs below first'); const n = await ask('Name for the offline playlist:', 'Offline mix'); if (!n) return; S.playlists.push({ id: uid(), name: n.slice(0, 60), keys: ids.map(id => byId(id)?.key).filter(Boolean), offline: true, updated: Date.now() }); S.dsel = new Set(); saveAll(); render(); toast('Offline playlist created'); },
  ltab: v => { S.ltab = v; S.lview = null; S.openPl = null; S.openShared = null; S.filter = null; render(); }, 'filter-album': v => openFilter('album', v), 'filter-artist': v => openFilter('artist', v), 'filter-folder': v => openFilter('folder', v === tt('Imported files') ? '' : v), genre: v => openFilter('genre', v), clearfilter: () => { S.filter = null; render(); },
  newpl: () => openModal(`<h2 class="mh">${t('newPlaylist')}</h2><label class="fld"><span>Name</span><input type="text" id="pln" maxlength="60"></label><button class="btn pri" data-a="mkpl">${t('create')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`), mkpl: () => { const n = $('#pln').value.trim(); if (!n) return toast('Give your playlist a name'); S.playlists.push({ id: uid(), name: n, keys: [], updated: Date.now() }); closeModal(); saveAll(); render(); },
  renpl: async (v, d) => { const p = S.playlists.find(x => x.id === d.id); const n = await ask('New name:', p?.name || ''); if (!n || !p) return; p.name = n.slice(0, 60); touchPl(p); saveAll(); render(); },
  openpl: v => { S.openPl = S.playlists.find(p => p.name === v)?.id; S.openShared = null; render(); }, closepl: () => { S.openPl = null; S.openShared = null; S.lview = null; S.filter = null; if (S.page !== 'library') go('library'); else render(); },
  delpl: (v, d) => { if (confirm('Delete this playlist? Songs stay in your library.')) { S.playlists = S.playlists.filter(p => p.id !== d.id); S.plDeleted[d.id] = Date.now(); S.openPl = null; saveAll(); render(); } },
  menu: (v, d) => { const x = findAny(d.id); if (x) openSongSheet(x); }, songsheet: (v, d) => { const x = findAny(d.id) || cur(); if (x) openSongSheet(x); }, closesheet: () => { if (history.state?.layer === 'sheet') history.back(); else closeSheet(); },
  sact: async (v, d) => { let x = findAny(d.id); if (!x) return; if (['pl', 'pin', 'mood'].includes(v)) x = await ensureSaved(x);
    if (v === 'dl') { closeSheet(); return downloadTrack(x); } if (v === 'alts') { return openAlts(x); } if (v === 'undl') { closeSheet(); return removeDownload(x); } if (v === 'open' && x.link) { window.open(x.link, '_blank', 'noopener'); return; }
    if (v === 'artist') return openArtist(x.artist, x);
    if (v === 'album' && (isOnline(x) || isRetired(x))) { closeSheet(); if (!$('#player').hidden) A.closeplayer(); S.q = `${x.album && !/^(Audius|Internet Archive)$/.test(x.album) ? x.album + ' ' : ''}${x.artist}`.trim(); S.sfilt = 'albums'; go('search'); clearTimeout(onT); onT = setTimeout(() => searchOnline(), 50); return; }
    if (v === 'next') { closeSheet(); enqueue(x, true); } if (v === 'queue') { closeSheet(); enqueue(x); } if (v === 'radio') { closeSheet(); startRadio(x); }
    if (v === 'pl') { closeSheet(); if (!S.playlists.length) { const n = await ask(tt('Name for a new playlist:'), tt('My playlist')); if (!n) return; S.playlists.push({ id: uid(), name: n.slice(0, 60), keys: [x.key], updated: Date.now() }); saveAll(); return toast(tt('Added to {n}', { n })); } openModal(`<b>${tt('Add to playlist')}</b>${S.playlists.map(p => `<button class="btn" data-a="addpl" data-id="${x.id}" data-p="${p.id}">${esc(p.name)}</button>`).join('')}<button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: tt('Add to playlist') }); }
    if (v === 'pin') { const pins = S.set.pins || []; S.set.pins = pins.includes(x.key) ? pins.filter(k => k !== x.key) : [x.key, ...pins].slice(0, 12); saveAll(); toast(S.set.pins.includes(x.key) ? tt('Pinned to Speed dial on Home') : tt('Unpinned')); openSongSheet(x); if (S.page === 'home') render(); }
    if (v === 'link') { const ok = await copyText(deepLink(x)); S.lastCopied = deepLink(x); toast(ok ? tt('Link copied') : tt('Copy this link: {u}', { u: deepLink(x) })); }
    if (v === 'share') shareTrack(x); if (v === 'aod') aodOn(); if (v === 'mood') { closeSheet(); moodPicker(x); }
    if (v === 'lyr') { closeSheet(); if (cur()?.id !== x.id) await playList([x], 0, { source: S.srcName }); openPlayer('lyrics'); }
    if (v === 'artist' || v === 'album') { closeSheet(); if (!$('#player').hidden) A.closeplayer(); openFilter(v, x[v]); } if (v === 'info') details(x);
    if (v === 'del') { if (confirm(x.source === 'local' ? tt('Remove this song from this device?') : tt('Remove this song from your library? Its download is deleted too.'))) { closeSheet(); removeTrack(x.id); } } },
  savemood: (v, d) => { const x = findAny(d.id); const sel = $$('[data-moodpick]').filter(c => c.checked).map(c => c.dataset.moodpick); const m = { ...(S.set.moods || {}) }; if (sel.length) m[x.key] = sel; else delete m[x.key]; S.set.moods = m; saveAll(); closeModal(); toast(tt('Mood saved')); if (S.page === 'home' || S.page === 'search') render(); },
  share: (v, d) => { const x = findAny(d.id) || cur(); if (x) shareTrack(x); },
  qlock: () => { S.qlock = !S.qlock; saveSession(); refreshQueue(); toast(S.qlock ? tt('Queue locked: reordering and removing are off') : tt('Queue unlocked')); },
  qmenu: () => openModal(`<b>${t('queue')}</b><button class="btn" data-a="qclear">${tt('Clear queue')}</button><button class="btn" data-a="qsave">${tt('Save queue as playlist')}</button><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: tt('Queue options') }),
  qclear: () => { closeModal(); if (S.qlock) return toast(tt('The queue is locked')); const c = cur(); S.queue = c ? [c] : []; S.orig = [...S.queue]; S.qi = c ? 0 : -1; saveSession(); refreshQueue(); toast(tt('Queue cleared')); },
  qsave: async () => { closeModal(); const n = await ask(tt('Playlist name:'), S.srcName || tt('My queue')); if (!n) return; S.playlists.push({ id: uid(), name: n.slice(0, 60), keys: S.queue.filter(x => x.source === 'local').map(x => x.key), updated: Date.now() }); saveAll(); toast(tt('Saved as playlist “{n}”', { n })); },
  qrowmenu: (v, d) => { const i = +d.i, x = S.queue[i]; if (!x) return; openModal(`<b>${esc(x.title)}</b><small class="mut">${esc(x.artist)}</small>${i !== S.qi ? `<button class="btn" data-a="qract" data-v="next" data-i="${i}">${tt('Play next')}</button><button class="btn" data-a="qmove" data-i="${i}" data-v="-1" ${S.qlock || i === 0 ? 'disabled' : ''}>${tt('Move up')}</button><button class="btn" data-a="qmove" data-i="${i}" data-v="1" ${S.qlock || i === S.queue.length - 1 ? 'disabled' : ''}>${tt('Move down')}</button><button class="btn" data-a="qract" data-v="remove" data-i="${i}" ${S.qlock ? 'disabled' : ''}>${tt('Remove from queue')}</button>` : ''}${x.source === 'local' ? `<button class="btn" data-a="qract" data-v="pl" data-i="${i}">${tt('Add to playlist')}</button>` : ''}<button class="btn" data-a="qract" data-v="artist" data-i="${i}">${tt('Go to artist')}</button><button class="btn" data-a="qract" data-v="album" data-i="${i}">${tt('Go to album')}</button><button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: x.title }); },
  qract: (v, d) => { const i = +d.i, x = S.queue[i]; closeModal(); if (!x) return; if (v === 'next') { if (S.qlock) return toast(tt('The queue is locked')); moveQueue(i, i < S.qi ? S.qi : S.qi + 1); } if (v === 'remove') removeFromQueue(i); if (v === 'pl') A.sact('pl', { id: x.id }); if (v === 'artist' || v === 'album') { closeSheet(); A.closeplayer(); openFilter(v, x[v]); } },
  infinite: () => { S.set.infinite = !S.set.infinite; saveAll(); refreshQueue(); toast(S.set.infinite ? tt('Infinite autoplay on') : tt('Infinite autoplay off')); },
  cfilter: v => { S.cfilter = v; refreshQueue(); }, addauto: (v, d) => { const x = S.lists.auto?.[+d.i]; if (!x) return; S.queue.splice(S.qi + 1, 0, x); S.orig.push(x); saveSession(); refreshQueue(); toast(tt('Playing next')); },
  sleepmenu: () => openSheet(`<h2>${t('sleepTimer')}</h2>${S.sleep ? `<p class="mut">${tt('Active')}: ${typeof S.sleep === 'number' ? tt('pauses at') + ' ' + new Date(S.sleep).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('endOfTrack')}</p>` : ''}<div class="chips wrap">${[[t('off'), 0], ['5m', 5], ['15m', 15], ['30m', 30], ['45m', 45], ['60m', 60], [t('endOfTrack'), 'end']].map(([n, v]) => `<button class="chip press" data-a="sleep" data-v="${v}">${n}</button>`).join('')}</div>`, 'small', t('sleepTimer')),
  volmax: () => setVolume(1), menugo: v => { toggleMenu(false); S.openPl = null; S.filter = null; if (v.startsWith('library/')) { go('library', v.split('/')[1]); return; } go(v); },
  playone: (v, d) => { const x = byId(d.id); if (x) playList([x], 0, { source: t('history') }); },
  mood: v => { S.mood = S.mood === v ? null : v; S.genre = null; if (S.page !== 'home') go('home'); else render(); },
  genre: v => { S.genre = v || null; S.mood = null; if (S.page !== 'home') go('home'); else { render(); $('#main').scrollTop = 0; } }, homeretry: () => { for (const k of Object.keys(S.oc)) if (!S.oc[k]) delete S.oc[k]; render(); },
  openopl: (v, d) => { const p = (S.lists[d.c + ':pl'] || [])[+d.i]; if (p) openCollection(p); },
  openartist: (v, d) => { const a = (S.lists[d.c || 'sar'] || [])[+d.i]; if (a) openArtist(a.name, a.source === 'audius' ? { source: 'audius', auUser: a.id } : null); },
  ovback: () => { const b = S.ovBack && S.ovBack !== 'online' ? S.ovBack : 'home'; S.ov = null; go(b); },
  dl: (v, d) => { const x = findAny(d.id); if (x) downloadTrack(x); }, dlcancel: (v, d) => dqAct.cancel(d.id), dqone: (v, d) => dqAct[v]?.(d.id), dqall: v => { const ids = DQ.jobs.map(j => j.id); if (v === 'cancel') ids.forEach(dqAct.cancel); else if (v === 'pause') ids.forEach(dqAct.pause); else DQ.jobs.filter(j => v === 'retry' ? j.st === 'failed' : j.st === 'paused' || j.st === 'failed').forEach(j => dqAct.resume(j.id)); },
  dtab: v => { S.dtab = v; render(); }, dgrp: v => { S.dgrp = v; render(); }, dlqopen: () => { S.dlqOpen = !S.dlqOpen; if (!S.dlqOpen) S.dlq = ''; render(); if (S.dlqOpen) $('#dlq')?.focus(); },
  dsortmenu: () => openSheet(`<h2 class="mh">${tt('Sort downloads')}</h2><div class="list">${DSORT.map(([v, n]) => `<button class="t press" style="grid-template-columns:minmax(0,1fr) auto" data-a="dsort2" data-v="${v}"><b>${tt(n)}</b>${(S.dsort2 || 'dl') === v ? ic('check') : ''}</button>`).join('')}</div>`, 'dsort', tt('Sort downloads')),
  dsort2: v => { S.dsort2 = v; closeSheet(); render(); }, dfilt: (v, d) => { S.filter = { type: d.k, value: v }; render(); }, dlall: async (v, d) => { const all = S.lists[d.c] || []; const l = all.filter(x => canDl(x) && !isDl(canon(x)) && !dqJob(x.id)); const noL = all.filter(x => !canDl(x) && !isDl(canon(x)) && x.source !== 'local');
    if (!l.length && !noL.length) return toast(tt('Everything here is already downloaded')); if (!dlAllowed()) return;
    if (l.length) { DQ.batch = (DQ.batch || 0) + l.length; for (const x of l) await downloadTrack(x, true); }
    toast((l.length ? tt('Downloading {n} songs…', { n: l.length }) : '') + (noL.length ? (l.length ? ' · ' : '') + tt('{n} not downloadable from their source', { n: noL.length }) : ''));
    if (noL.length && S.set.net.autoMatch && netOk()) autoMatchMany(noL); },
  lview: v => { S.lview = v; S.openPl = null; S.filter = null; if (S.page !== 'library') go('library', v); else { render(); $('#main').scrollTop = 0; } }, sortby: v => { S.sortBy = v; render(); },
  stab: v => { S.stab = v; render(); }, clearq: () => { S.q = ''; render(); $('#q')?.focus(); }, dosearch: v => { S.q = v; rememberSearch(v); if (S.page !== 'search') go('search'); else render(); clearTimeout(onT); onT = setTimeout(searchOnline, 300); },
  clearsearches: () => { S.searches = []; store.kvSet('searches', []).catch(() => { }); toast(tt('Search history cleared')); render(); },
  clearhistory: () => { if (!confirm(tt('Clear your play history? Stats are based on it.'))) return; S.history = []; saveAll(); toast(tt('History cleared')); render(); },
  sub: v => { S.sub = v || ''; go('settings', S.sub); },
  perfpreset: v => { S.set.perf = { ...applyPreset(v) }; applyTheme(); vizLoop(); if (S.set.perf.analyze) scheduleAnalysis(); saveAll(); render(); toast(tt('Performance: {n}', { n: perfName(v) })); },
  clearcache: async () => { await store.cacheClear().catch(() => { }); S.cacheKeys = new Set(); S.anFail = new Set(); for (const x of S.tracks) { delete x.an; delete x.thumb; delete x.color; } turls.forEach(u => URL.revokeObjectURL(u)); turls.clear(); toast(tt('Cache cleared')); render(); },
  analyzeall: async () => { const l = S.tracks.filter(x => !x.an && x.source === 'local'); if (!l.length) return toast(tt('All songs are analysed')); toast(tt('Analysing {n} songs…', { n: l.length })); for (const x of l) await analyzeTrack(x); toast(tt('Analysis finished')); render(); },
  delallsongs: async () => { if (!confirm(tt('Delete ALL imported songs from this device? Playlists and settings stay.'))) return; eng.pause(); for (const x of [...S.tracks]) await removeTrack(x.id, true); S.queue = []; S.qi = -1; toast(tt('All imported songs deleted')); render(); },
  lbsave: async () => { const tok = $('#lbtoken').value.trim(); S.set.lb = { ...S.set.lb, token: tok, user: '' }; saveAll(); if (!tok) { toast(tt('Token removed')); return render(); } if (S.set.net.offlineOnly || !S.online) { toast(tt('Saved. It will be checked when you are online.')); return render(); }
    try { const r = await (await fetch(LB_API + 'validate-token', { headers: { Authorization: 'Token ' + tok } })).json(); if (r.valid) { S.set.lb = { ...S.set.lb, user: r.user_name, on: true }; saveAll(); toast(tt('ListenBrainz connected as {u}', { u: r.user_name })); lbFlush(); } else toast(tt('ListenBrainz says this token is not valid')); } catch { toast(tt('Could not reach ListenBrainz')); } render(); },
  debuglog: debugLog, checkupdate: () => checkUpdate(), reloadapp: () => location.reload(),
  addpl: async (v, d) => { const p = S.playlists.find(x => x.id === d.p), x = await ensureSaved(findAny(d.id)); if (!p.keys.includes(x.key)) p.keys.push(x.key); touchPl(p); closeModal(); saveAll(); toast(tt('Added to {n}', { n: p.name })); },
  albback: () => { const b = S.albBack && S.albBack !== 'album' ? S.albBack : 'search'; go(b); }, albretry: () => openAlbum(S.alb?.a), albalts: (v, d) => { const me = S.alb; const tk = me?.tracks?.[+d.i]; if (!tk) return; openAlts({ id: 'mb' + (tk.mbid || d.i), key: 'mb' + (tk.mbid || d.i), title: tk.title, artist: tk.artist || me.d.by, album: me.d.name, duration: tk.duration, source: 'musicbrainz' }, tk.cands?.length ? tk.cands : null); },
  albsave: async () => { const me = S.alb; const l = albLists(); if (!me || !l.length) return; const keys = []; for (const x of l) { const sv = await ensureSaved(x); keys.push(sv.key); } let p = S.playlists.find(q => q.mbid === me.a.id); if (!p) { p = { id: uid(), name: `${me.d.name} — ${me.d.by}`.slice(0, 60), keys: [], mbid: me.a.id, updated: Date.now() }; S.playlists.push(p); } p.keys = [...new Set([...p.keys, ...keys])]; touchPl(p); saveAll(); toast(tt('Album added to your library ({n} songs)', { n: keys.length })); albRefresh(); },
  say: v => say(v), voice, micallow: () => { S.set.micOk = true; saveAll(); closeModal(); voice(); }, micbuttons: () => { closeModal(); go('assistant'); },
  speed: v => { S.set.speed = +v; eng.setSpeed(+v, S.set.keepPitch); saveAll(); render(); },
  pitchstep: async v => { S.set.pitch = +v === 0 ? 0 : clamp(S.set.pitch + +v, -12, 12); await eng.setPitch(S.set.pitch, S.set.pitchLite); saveAll(); render(); },
  vocal: v => { S.set.vocal = v; eng.setVocalMode(v); saveAll(); render(); toast(v === 'off' ? 'Vocal tools off' : v === 'instrumental' ? 'Instrumental (approximate)' : 'Vocal-only (approximate)'); },
  saveeq: async () => { const n = await ask('Name this EQ profile:', ''); if (n) { S.set.customEq = { ...S.set.customEq, [n.slice(0, 30)]: [...S.set.eq] }; saveAll(); render(); toast('Profile saved'); } }, reseteq: () => { S.set.eq = Array(10).fill(0); S.set.eq.forEach((g, i) => eng.setEq(i, g)); saveAll(); render(); },
  deleq: async () => { const n = await ask('Profile name to delete:', Object.keys(S.set.customEq)[0] || ''); if (n && S.set.customEq[n]) { const c = { ...S.set.customEq }; delete c[n]; S.set.customEq = c; saveAll(); render(); toast('Profile deleted'); } },
  theme: v => { S.set.theme = v; applyTheme(); saveAll(); render(); }, accent: v => { S.set.accent = v; if (S.set.dynColor) { S.set.dynColor = false; toast(tt('Dynamic color turned off so your accent is used')); } applyTheme(); saveAll(); render(); }, wall: () => $('#wallfile').click(), nowall: () => { S.set.wall = null; applyTheme(); saveAll(); render(); }, sleep: v => { setSleep(v === 'end' ? 'end' : +v); if (S.sheet === 'small') closeSheet(); if (!$('#player').hidden) renderPlayer(); if (S.page === 'settings') render(); },
  'ask-ok': () => { const v = $('#ask-in').value; const cb = S.askCb; S.askCb = null; closeModal(); cb?.(v); },
  'reauth-ok': async () => { const pw = $('#reauth-pw').value; if (!pw) return; try { await cloud.reauth(S.user.email, pw); S.reauthAt = Date.now(); cloud.reportAuthEvent('reauth_ok').catch(() => { }); const cb = S.reauthCb; S.reauthCb = null; closeModal(); cb?.(true); } catch (e) { cloud.reportAuthEvent('reauth_failed').catch(() => { }); toast('Password incorrect'); } },
  'reauth-cancel': () => { const cb = S.reauthCb; S.reauthCb = null; closeModal(); cb?.(false); },
  auth: () => authModal('in'), authmode: v => authModal(v, $('#em')?.value?.trim() || ''), google: () => authGuard(googleSignIn),
  resend: (v, d) => authGuard(async () => { const e = d.email || $('#em')?.value.trim(); if (!validEmail(e || '')) throw new Error(tt('Enter your email first')); if (mailCooldown()) return; await cloud.resend(e, 'signup'); setMailCooldown(60000); showAuthMsg({ msg: tt('Confirmation email sent to {e}. Check Gmail (also Spam/Promotions).', { e: esc(e) }) }, true); }),
  newpassword: () => openModal(`<h2 class="mh">${tt('Set a new password')}</h2><label class="fld"><span>${tt('New password (min 8 characters)')}</span><input type="password" id="npw" minlength="8" autocomplete="new-password"></label><div id="auth-msg" class="authmsg" role="alert" hidden></div><button class="btn pri" data-a="savenewpw">${tt('Save password')}</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: tt('Set a new password') }),
  savenewpw: () => authGuard(async () => { const p = $('#npw').value; if (p.length < 8) throw new Error('Password should be at least 8 characters'); await cloud.setPassword(p); closeModal(); toast(tt('Password saved')); }),
  signup: () => authGuard(async () => { const { email, password } = creds(); if (!flag('signups')) throw new Error('Signups not allowed'); if (!validEmail(email)) throw new Error(tt('Enter a valid email')); if (password.length < 8) throw new Error('Password should be at least 8 characters'); const r = await cloud.signUp(email, password);
    if (r.session) { closeModal(); await onSession(r.session); toast(tt('Account created. You are signed in and your music syncs automatically.')); } else if (r.user && Array.isArray(r.user.identities) && !r.user.identities.length) showAuthMsg(authErr(new Error('User already registered'))); else { setMailCooldown(60000); checkEmailScreen(email); } }),
  signin: () => authGuard(async () => { const { email, password } = creds(); if (!validEmail(email)) throw new Error(tt('Enter a valid email')); if (!password) throw new Error(tt('Enter your password')); await cloud.signIn(email, password); const lvl = await cloud.aal().catch(() => null); closeModal(); if (lvl && lvl.nextLevel === 'aal2' && lvl.currentLevel !== 'aal2') A.mfastep(); else toast(tt('Signed in. You will stay signed in on this device.')); }),
  magic: () => authGuard(async () => { const e = $('#em').value.trim(); if (!validEmail(e)) throw new Error(tt('Enter a valid email')); if (mailCooldown()) return; await cloud.magic(e); setMailCooldown(60000); showAuthMsg({ msg: tt('Magic link sent to {e}. Open it on this device to sign in.', { e: esc(e) }) }, true); }),
  forgot: () => authGuard(async () => { const e = $('#em').value.trim(); if (!validEmail(e)) throw new Error(tt('Enter your email first')); if (mailCooldown()) return; await cloud.forgot(e); setMailCooldown(60000); showAuthMsg({ msg: tt('Password reset email sent to {e}. Open it, then choose a new password.', { e: esc(e) }) }, true); }),
  signout: () => guard(() => cloud.signOut(false), 'Signed out'), signoutall: () => guard(async () => { await cloud.reportAuthEvent('signout_all').catch(() => { }); await cloud.signOut(true); }, 'Signed out on all devices'), syncnow: () => syncNow(true),
  saveprofile: () => guard(async () => { const n = $('#dname').value.trim().slice(0, 60); await cloud.saveProfile(S.user.id, { display_name: n, avatar_url: S.profile?.avatar_url || null, language: getLang() }); S.profile.display_name = n; render(); }, 'Profile saved'),
  mfaon: () => guard(async () => { const f = await cloud.mfaEnroll(); S.mfaPending = f.id; openModal(`<h2 class="mh">Set up two-factor</h2><p class="mut">Scan with your authenticator app, then enter the 6-digit code.</p><img src="${esc(f.totp.qr_code)}" alt="QR code for your authenticator app" width="200" height="200" style="background:#fff;border-radius:12px;padding:8px;margin:auto"><small class="mut">Can't scan? Enter this key: <code>${esc(f.totp.secret)}</code></small><label class="fld"><span>Code</span><input type="text" id="mfacode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="btn pri" data-a="mfaverify">Verify and turn on</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`, { label: 'Two-factor setup' }); }),
  mfaverify: () => guard(async () => { const code = $('#mfacode').value.trim(); if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code'); await cloud.mfaVerify(S.mfaPending, code); await cloud.reportAuthEvent('mfa_enrolled').catch(() => { }); closeModal(); settingsAsync(); }, 'Two-factor authentication is on'),
  mfastep: async () => { const f = await cloud.mfaFactors().catch(() => null); const fa = f?.totp?.find(x => x.status === 'verified'); if (!fa) return; S.mfaPending = fa.id; openModal(`<h2 class="mh">Two-factor code</h2><label class="fld"><span>Enter the code from your authenticator app</span><input type="text" id="mfacode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="btn pri" data-a="mfastepok">Verify</button><button class="btn sm" data-a="closemodal">Later</button>`, { label: 'Two-factor code' }); },
  mfastepok: () => guard(async () => { await cloud.mfaVerify(S.mfaPending, $('#mfacode').value.trim()); closeModal(); settingsAsync(); }, 'Verified'),
  mfaoff: (v, d) => guard(async () => { if (!await reauth()) return false; if (!confirm('Turn off two-factor authentication?')) return false; await cloud.mfaUnenroll(d.id); await cloud.reportAuthEvent('mfa_removed').catch(() => { }); settingsAsync(); }, 'Two-factor turned off'),
  devrevoke: (v, d) => guard(async () => { await cloud.revokeDevice(S.user.id, d.id, v === '1'); settingsAsync(); }, 'Device updated'),
  claimowner: () => guard(async () => { const ok = await cloud.claimOwnership(); if (ok) { await onSession(await cloud.session()); toast('You are now the owner'); } else toast('Not eligible: only the verified owner email can claim, and only while no owner exists'); return false; }),
  applyadmin: () => openModal(`<h2 class="mh">Apply to be an administrator</h2><label class="fld"><span>Why do you want to help run LUMA TUNE?</span><textarea id="why" maxlength="1000" minlength="10"></textarea></label><button class="btn pri" data-a="sendapp">Submit application</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`),
  sendapp: () => guard(async () => { const m = $('#why').value.trim(); if (m.length < 10) throw new Error('Please write a few sentences (10+ characters)'); await cloud.apply(S.user.id, m); closeModal(); }, 'Application sent. The owner will review it.'),
  report: () => openModal(`<h2 class="mh">Report a problem</h2><label class="fld"><span>About</span><select id="rtype"><option value="app">The app</option><option value="playlist">A shared playlist</option><option value="user">A user</option><option value="other">Something else</option></select></label><label class="fld"><span>Details (5–1000 characters)</span><textarea id="rwhy" maxlength="1000"></textarea></label><button class="btn pri" data-a="sendreport">Send report</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`),
  sendreport: () => guard(async () => { const r = $('#rwhy').value.trim(); if (r.length < 5) throw new Error('Please describe the problem'); await cloud.report($('#rtype').value, null, r); closeModal(); }, 'Report sent. Thank you.'),
  loadshared: () => guard(async () => { S.shared = await cloud.sharedPlaylists(); render(); }),
  openshared: (v, d) => { S.openShared = d.id; S.openPl = null; render(); },
  sharepl: (v, d) => guard(async () => { const p = S.playlists.find(x => x.id === d.id); const items = plTracks(p).map(x => ({ key: x.key, title: x.title, artist: x.artist })); let sp = S.shared.find(x => x.id === p.sharedId);
    if (sp) sp = await cloud.updateShared({ ...sp, name: p.name, items }).catch(async e => { if (/version conflict/.test(e.message)) { S.shared = await cloud.sharedPlaylists(); throw new Error('Someone else changed this shared playlist — refreshed, try again'); } throw e; });
    else { sp = await cloud.createShared({ name: p.name, items }); p.sharedId = sp.id; touchPl(p); saveAll(); }
    S.shared = await cloud.sharedPlaylists(); const email = await ask('Invite someone by their LUMA TUNE email (optional):', ''); if (email) await cloud.sharePlaylist(sp.id, email, 'editor'); }, 'Shared playlist updated'),
  shareinvite: (v, d) => guard(async () => { const email = await ask('Invite by LUMA TUNE account email:', ''); if (!email) return false; const r = await ask('Role: editor or viewer?', 'editor'); await cloud.sharePlaylist(d.id, email, r === 'viewer' ? 'viewer' : 'editor'); }, 'Invitation sent'),
  sharedcopy: (v, d) => { const p = S.shared.find(x => x.id === d.id); if (!p) return; S.playlists.push({ id: uid(), name: p.name + ' (copy)', keys: (p.items || []).map(i => i.key), updated: Date.now() }); saveAll(); toast('Saved to your playlists'); },
  shareddel: (v, d) => { if (confirm('Delete this shared playlist for everyone?')) guard(async () => { await cloud.deleteShared(d.id); S.shared = await cloud.sharedPlaylists(); S.openShared = null; render(); }, 'Deleted'); },
  backup: () => { const p = payload(); p.history = S.history.slice(-1000).map(h => ({ k: h.key, t: h.t, ...(h.p != null ? { p: h.p } : {}) })); dl(`luma-tune-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'LUMA TUNE', format: 'luma-tune-backup', version: APP_VERSION, exported: new Date().toISOString(), ...p, extra: { searches: S.searches || [] } }), 'application/json'); toast(tt('Backup downloaded (audio not included)')); }, restore: () => $('#restore').click(),
  wipe: async () => { if (!confirm(tt('Delete ALL songs and data on this device? This cannot be undone.'))) return; try { (await caches.keys()).forEach(k => caches.delete(k)); } catch { } indexedDB.deleteDatabase('luma-tune-db'); localStorage.clear(); location.reload(); },
  delacct: async () => { if (!confirm('Permanently delete your account and cloud data? Local music on this device stays.')) return; if (!await reauth()) return; await guard(async () => { await cloud.deleteAccount(); await cloud.signOut(); }, 'Account deleted'); },
  editlyrics: () => lyricsEditor(), savelyr: async () => { await setLyrics(cur(), $('#lyrta').value); closeModal(); renderPlayer(); toast('Lyrics saved'); },
  lyrshift: v => { const ta = $('#lyrta'); ta.value = shiftLRC(ta.value, +v); toast(`Shifted ${+v > 0 ? '+' : ''}${v} s`); },
  tapsync: () => tapSync(), tapstamp: () => { const s = S.tap; if (!s || s.i >= s.lines.length) return; s.lines[s.i].t = eng.deck.currentTime; s.i++; drawTap(); }, tapundo: () => { const s = S.tap; if (!s || !s.i) return; s.i--; s.lines[s.i].t = null; drawTap(); }, tapback: () => { eng.seek(eng.deck.currentTime - 3); drawTap(); },
  tapdone: async () => { const s = S.tap; const done = s.lines.filter(l => l.t != null); if (!done.length) return toast('Stamp at least one line'); await setLyrics(cur(), toLRC(done) + (s.lines.length > done.length ? '\n' + s.lines.filter(l => l.t == null).map(l => l.text).join('\n') : '')); S.tap = null; closeModal(); S.ptab = 'lyrics'; renderPlayer(); toast(`Synced ${done.length} line(s)`); },
  findlyrics: () => findLyrics(cur()), importlrc: () => $('#lrcfile').click(), exportlrc: () => { const x = cur(); if (!x.lyrics) return toast('No lyrics to export'); dl(`${x.artist} - ${x.title}.lrc`, x.lyrics); },
  savesetting: (v, d) => guard(async () => { await cloud.saveSetting(d.k, $('#' + d.i).value); S.app[d.k] = $('#' + d.i).value; render(); }, 'Saved'),
  annedit: (v, d) => { const a = (S.annCache || []).find(x => x.id === d.id) || {}; openModal(`<h2 class="mh">${a.id ? 'Edit' : 'New'} announcement</h2><label class="fld"><span>Title</span><input type="text" id="at" maxlength="120" value="${esc(a.title || '')}"></label><label class="fld"><span>Message</span><textarea id="ab" maxlength="2000">${esc(a.body || '')}</textarea></label><select id="ak" aria-label="Kind">${['info', 'update', 'feature', 'maintenance'].map(k => `<option ${a.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select><label class="chk"><input type="checkbox" id="ap" ${a.pinned ? 'checked' : ''}><span>Pin to top</span></label><label class="fld"><span>Publish at</span><input type="datetime-local" id="apa"></label><label class="fld"><span>Expires at (optional)</span><input type="datetime-local" id="aex"></label><button class="btn pri" data-a="annsave" data-id="${a.id || ''}">Publish</button><button class="btn sm" data-a="closemodal">${t('cancel')}</button>`); },
  annsave: (v, d) => guard(async () => { const a = { title: $('#at').value.trim(), body: $('#ab').value.trim(), kind: $('#ak').value, pinned: $('#ap').checked }; if (!a.title || !a.body) throw new Error('Title and message are required'); if ($('#apa').value) a.publish_at = new Date($('#apa').value).toISOString(); if ($('#aex').value) a.expires_at = new Date($('#aex').value).toISOString(); if (a.expires_at && a.publish_at && a.expires_at <= a.publish_at) throw new Error('Expiry must be after publish time'); if (d.id) a.id = d.id; await cloud.saveAnn(a); closeModal(); await loadServerInfo(); admin.renderAdmin(); }, 'Announcement saved'),
  anndel: (v, d) => { if (confirm('Delete this announcement?')) guard(async () => { await cloud.delAnn(d.id); await loadServerInfo(); admin.renderAdmin(); }, 'Deleted'); },
  bell: async () => { toggleMenu(false); if (S.user) S.notifs = await cloud.notifications().catch(() => S.notifs); openModal(`<h2 class="mh">${t('notifications')}</h2>${S.notifs.map(n => `<div class="panel ${n.read_at ? '' : 'unread'}"><b>${esc(n.title)}</b> <span class="tag">${esc(n.kind)}</span><p class="mut">${esc(n.body || '')}</p><small class="mut">${new Date(n.created_at).toLocaleString()}</small></div>`).join('')}${S.anns.map(a => `<div class="panel"><b>${a.pinned ? '📌 ' : ''}${esc(a.title)}</b> <span class="tag">${esc(a.kind)}</span><p class="mut">${esc(a.body)}</p></div>`).join('')}${!S.notifs.length && !S.anns.length ? `<p class="empty">${t('caughtUp')}</p>` : ''}${S.app.release_notes ? `<div class="panel"><b>What's new in ${esc(S.app.app_version || '')}</b><p class="mut" style="white-space:pre-wrap">${esc(S.app.release_notes)}</p></div>` : ''}<button class="btn sm" data-a="closemodal">${t('close')}</button>`, { label: t('notifications') }); if (S.notifs.some(n => !n.read_at)) { cloud.markRead(null).catch(() => { }); S.notifs.forEach(n => n.read_at ||= new Date().toISOString()); render(); } },
};
/* ---------- v4.2 actions ---------- */
Object.assign(A, {
  genre: v => { const g = OL.genreById(v); if (!g) return; S.gid = g.id; if (!$('#player').hidden) A.closeplayer(); go('genre'); },
  sfilt: v => { S.sfilt = v; const q = S.q; render(); if (q) { searchLib(); searchOnline(); } },
  dosearch: v => { S.q = v; rememberSearch(v); if (S.page !== 'search') go('search'); else render(); clearTimeout(onT); onT = setTimeout(() => searchOnline(), 200); },
  seeklyric: (v, d) => { if (S.set.lyr.tapSeek === false) return; const l = S.lyr?.lines[+d.i]; if (l && S.lyr.synced) { eng.seek(l.t); if (eng.deck.paused) eng.play(); } },
  clearlyrics: async () => { let n = 0; for (const x of S.tracks) if (isOnline(x) && x.lyrics) { await patchTrack(x, { lyrics: '', lyrTs: Date.now() }); n++; } S.lyrTried = new Set(); saveAll(); toast(tt('Lyrics cache cleared ({n})', { n })); },
  sleepmenu: () => { S.sleepSel = S.sleepSel || 30; openSheet(sleepHtml(), 'small sleepsheet', t('sleepTimer')); },
  sleepsel: v => { S.sleepSel = v === 'end' ? 'end' : +v; const b = $('#sheet .sbody'); if (b) b.innerHTML = sleepHtml(); },
  sleepstart: () => { closeSheet(); setSleep(S.sleepSel || 30); }, sleepcancel: () => { closeSheet(); if (S.sleep) setSleep(0); },
  sleep: v => { closeSheet(); setSleep(v === 'end' ? 'end' : +v); },
  artist: (v, d) => { const x = d.id ? findAny(d.id) : null; openArtist(v || x?.artist, x); },
  artback: () => { const b = S.artBack && S.artBack !== 'artist' ? S.artBack : 'home'; go(b); },
  artmore: () => { S.artMore = !S.artMore; const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; },
  artradio: () => { const l = S.lists[artistCtx] || []; if (!l.length) return; const seed = l[0]; const more = similarTracks(seed, S.tracks, S.history, { n: 20, userMoods: S.set.moods }); playList([...l.slice(0, 15), ...more.filter(x => !l.includes(x))].sort(() => Math.random() - .5), 0, { source: tt('Radio') + ' · ' + (S.art?.name || '') }); },
  artfollow: () => { const n = S.art?.name; if (!n) return; const f = S.set.follows || []; S.set.follows = f.includes(n) ? f.filter(x => x !== n) : [n, ...f].slice(0, 200); saveAll(); toast(S.set.follows.includes(n) ? tt('Following {n}', { n }) : tt('Unfollowed {n}', { n })); const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; },
  artall: () => { const l = S.lists[artistCtx] || []; S.ov = { kind: 'list', name: (S.art?.name || '') + ' · ' + tt('Top songs') }; S.ovList = l; S.ovBack = 'artist'; go('online'); },
  artrel: (v, d) => { const r = S.art?.data?.related?.[+d.i]; if (r) openArtist(r.name, { source: 'audius', auUser: r.id }); },
  artmenu: () => { const d = S.art?.data; openSheet(`<h2>${esc(S.art?.name || '')}</h2><div class="lgroup">${d?.link ? `<button class="lrow press" data-a="artopen"><span class="isq">${ic('link')}</span><span class="lt"><b>${tt('Open on Audius')}</b></span></button>` : ''}<button class="lrow press" data-a="artshare"><span class="isq">${ic('share')}</span><span class="lt"><b>${tt('Share')}</b></span></button></div>`, 'small', S.art?.name || ''); },
  artopen: () => { const u = S.art?.data?.link; if (u) window.open(u, '_blank', 'noopener'); },
  artshare: async () => { const u = S.art?.data?.link || ''; const ok = await copyText(`${S.art?.name || ''} ${u}`.trim()); closeSheet(); toast(ok ? tt('Link copied') : u); },
  alts: (v, d) => { const x = findAny(d.id) || cur(); if (x) openAlts(x); },
  altplay: (v, d) => { const a = S.altRes?.[+d.i]; if (a) useVersion(S.altSrc, a.track); },
  altdl: (v, d) => { const a = S.altRes?.[+d.i]; if (a) { closeSheet(); downloadTrack(a.track); } },
  srcpick: (v, d) => { const x = S.lists[d.c]?.[+d.i]; if (!x) return; const l = [x, ...(x.alts || [])].map(y => ({ track: y, score: null, strict: false, flags: HUB.versionOf(y.title), downloadable: canDl(y) })); S.srcRes = l; S.srcOf = { c: d.c, i: +d.i };
    openSheet(`<h2 class="mh">${tt('Choose source')}</h2><p class="mut sm">${tt('The same song is on more than one provider. Pick the one you prefer.')}</p><div class="list">${l.map((a, i) => altRow(a, i, 'src')).join('')}</div>`, 'ssheet altsheet', tt('Choose source')); },
  srcplay: (v, d) => { const a = S.srcRes?.[+d.i]; if (!a) return; closeSheet(); const o = S.srcOf; const l = [...(S.lists[o.c] || [])]; const { alts, ...base } = l[o.i] || {}; l[o.i] = a.track; playList(l, o.i, { source: srcFor(o.c) }); },
  srcdl: (v, d) => { const a = S.srcRes?.[+d.i]; if (a) { closeSheet(); downloadTrack(a.track); } }
});
const _fav = A.fav; A.fav = async (v, d) => { await _fav(v, d); const x = byId(d.id) || findAny(d.id); if (x && canon(x).favorite && S.set.autoDlLike && canDl(x) && !isDl(canon(x)) && (!cloudEnabled || S.user)) downloadTrack(canon(x), true); };
function sleepHtml() { const sel = S.sleepSel || 30; const mins = sel === 'end' ? null : sel; const stop = mins ? new Date(Date.now() + mins * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const deg = mins ? Math.min(1, mins / 120) * 360 : 0;
  return `<small class="kicker">${tt('Playback')}</small><div class="row sp nowrap"><h2>${t('sleepTimer')}</h2><span class="sqi">${ic('moon')}</span></div>
<div class="sdial" style="--deg:${deg}deg"><div><b>${mins ?? '♪'}</b><small>${mins ? 'min' : t('endOfTrack')}</small></div></div>
${S.sleep ? `<p class="mut center">${tt('Active')}: ${typeof S.sleep === 'number' ? tt('pauses at') + ' ' + new Date(S.sleep).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('endOfTrack')}</p>` : mins ? `<p class="mut center kicker">${tt('Stops at')} <b>${stop}</b></p>` : ''}
<div class="chips">${[5, 10, 15, 30, 45, 60, 90, 120].map(m => chip(m, m < 60 ? m + 'm' : m / 60 + 'h', sel === m, 'sleepsel')).join('')}${chip('end', t('endOfTrack'), sel === 'end', 'sleepsel')}</div>
<div class="ogroup">${otog('note', 'sleepFinish', !!S.set.sleepFinish, tt('Finish current song'), tt('Do not cut off mid-track'))}${otog('volume', 'sleepFade', S.set.sleepFade !== false, tt('Fade out'), tt('Last 10 seconds'))}</div>
<div class="row two"><button class="btn press" data-a="sleepcancel">${S.sleep ? tt('Turn off') : t('cancel')}</button><button class="btn pri press" data-a="sleepstart">${tt('Start')}</button></div>`; }

const admin = createAdmin({ S, cloud, $, toast, openModal, closeModal, reauth, guard, ask, dl, empty, render, refreshServer: async () => { await loadServerInfo(); }, reloadSession: async () => onSession(await cloud.session()) });
Object.assign(A, admin.actions);

/* ---------- events ---------- */
document.addEventListener('click', e => { if (!$('#menu').hidden && !e.target.closest('#menu, #more')) toggleMenu(false); const el = e.target.closest('[data-a]'); if (!el) return; const a = A[el.dataset.a]; if (!a) return; if (el.tagName === 'INPUT' || el.tagName === 'SELECT') return; if (el.tagName === 'A' && !el.dataset.v) return; e.preventDefault(); a(el.dataset.v, el.dataset); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.t[tabindex][data-a]')) { e.preventDefault(); e.target.click(); } if (e.key === 'Enter' && e.target.id === 'q') { rememberSearch(e.target.value); e.target.blur(); clearTimeout(onT); searchOnline(true); } });
document.addEventListener('input', e => {
  const x = e.target; if (x.id === 'dlq') { S.dlq = x.value; clearTimeout(S.dlqT); S.dlqT = setTimeout(() => { const pos = x.selectionStart; render(); const n = $('#dlq'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { } } }, 200); return; } if (x.dataset.eq !== undefined) { const i = +x.dataset.eq; S.set.eq = S.set.eq.map((g, k) => k === i ? +x.value : g); eng.setEq(i, +x.value); x.setAttribute('aria-valuetext', x.value + ' dB'); $('#preset') && ($('#preset').value = ''); saveAll(); }
  else if (x.dataset.set) { const k = x.dataset.set, v = +x.value; S.set[k] = v; if (k === 'bass') eng.setBass(v); if (k === 'treble') eng.setTreble(v); if (k === 'vol') { S.set.muted = false; eng.setVolume(v); zeroVol(v); x.style.setProperty('--p', v * 100 + '%'); const vp = $('#volpct'); if (vp) vp.textContent = Math.round(v * 100) + '%'; $$('[data-set=vol]').forEach(r => { if (r !== x) r.value = v; }); } if (k === 'speed') { eng.setSpeed(v, S.set.keepPitch); $('#spv').textContent = v.toFixed(2) + '×'; } if (k === 'crossfade') { eng.crossfade = v; $('#cfv').textContent = v ? v + 's' : t('off'); } if (k === 'blur' || k === 'glass') applyTheme(); if (k === 'balance') { eng.setBalance(v); $('#balv').textContent = v === 0 ? 'Centre' : v < 0 ? 'L ' + Math.round(-v * 100) : 'R ' + Math.round(v * 100); } if (k === 'pitch') { $('#pitchv').textContent = (v > 0 ? '+' : '') + v + ' st'; clearTimeout(S.pitchT); S.pitchT = setTimeout(() => eng.setPitch(v, S.set.pitchLite), 120); } saveAll(); }
  else if (x.dataset.lyr) { const k = x.dataset.lyr; S.set.lyr = { ...S.set.lyr, [k]: x.type === 'checkbox' ? x.checked : x.type === 'range' ? +x.value : x.value }; saveAll(); if (!$('#player').hidden) { const l = $('#lyr'); if (l && k === 'size') l.style.setProperty('--lyr', x.value + 'px'); else if (S.ptab === 'lyrics') { const keep = $('#modal').innerHTML; renderPlayer(); $('#modal').innerHTML = keep; } } }
  else if (x.dataset.opt && x.type === 'range') setOpt(x.dataset.opt, +x.value, true);
  else if (x.dataset.a === 'accent-pick') { S.set.accent = x.value; S.set.dynColor = false; applyTheme(); saveAll(); } else if (x.id === 'q') { searchLib(); clearTimeout(onT); onT = setTimeout(() => searchOnline(false), 500); clearTimeout(S.remT); S.remT = setTimeout(() => rememberSearch(x.value), 2000); }
});
document.addEventListener('change', async e => {
  const x = e.target; if (await admin.onChange(e)) return;
  if (x.dataset.opt) { if (x.type === 'checkbox') setOpt(x.dataset.opt, x.checked); else if (x.type === 'range') setOpt(x.dataset.opt, +x.value); else if (x.tagName === 'SELECT') { setOpt(x.dataset.opt, x.dataset.num ? +x.value : x.value); if (x.dataset.opt === 'eqPreset') x.value = ''; } return; }
  if (x.id === 'incog') { S.incognito = x.checked; toast(S.incognito ? tt('Incognito on: nothing is recorded until you close the app') : tt('Incognito off')); render(); return; }
  if (x.id === 'dirfile') { await importFiles([...x.files].filter(f => /\.(mp3|wav|flac|m4a|ogg|oga|aac|opus|weba|webm)$/i.test(f.name) || f.type.startsWith('audio/'))); x.value = ''; return; }
  if (x.dataset.tog) { const k = x.dataset.tog; S.set[k] = x.checked; if (k === 'normalize') eng.setNormalize(x.checked); if (k === 'mono') eng.setMono(x.checked); if (k === 'keepPitch') eng.setSpeed(S.set.speed, x.checked); if (k === 'pitchLite' && S.set.pitch) eng.setPitch(S.set.pitch, x.checked); if (['largeText', 'reduceMotion', 'highContrast'].includes(k)) applyTheme(); saveAll(); if (k === 'artBg' && !$('#player').hidden) renderPlayer(); }
  else if (x.dataset.lyr && x.tagName === 'SELECT') { /* handled by input */ }
  else if (x.dataset.dsel) { const s = S.dsel || (S.dsel = new Set()); x.checked ? s.add(x.dataset.dsel) : s.delete(x.dataset.dsel); const b = $('[data-a=delsel]'); if (b) { b.disabled = !s.size; b.textContent = `Delete selected (${s.size})`; } }
  else if (x.id === 'langsel') { S.set.lang = setLang(x.value); saveAll(); render(); if (!$('#player').hidden) renderPlayer(); if (S.user) cloud.saveProfile(S.user.id, { display_name: S.profile?.display_name || null, avatar_url: S.profile?.avatar_url || null, language: x.value }).catch(() => { }); }
  else if (x.id === 'artstyle') { S.set.artStyle = x.value; saveAll(); }
  else if (x.id === 'outsel') { guard(() => eng.setOutput(x.value), 'Audio output changed'); }
  else if (x.id === 'preset') { const v = x.value; const arr = v.startsWith('c:') ? S.set.customEq[v.slice(2)] : EQ_PRESETS[v]; if (arr) { S.set.eq = [...arr]; arr.forEach((g, i) => eng.setEq(i, g)); saveAll(); render(); $('#preset').value = v; } }
  else if (x.dataset.flag) guard(async () => { await cloud.setFlag(x.dataset.flag, x.checked); S.flags[x.dataset.flag] = x.checked; render(); }, 'Feature updated');
  else if (x.id === 'file') { await importFiles([...x.files]); x.value = ''; }
  else if (x.id === 'lrcfile') { const f = x.files[0]; if (f && cur()) { if (f.size > 512000) toast('That file is too large for lyrics'); else { await setLyrics(cur(), await f.text()); renderPlayer(); toast('Lyrics imported'); } } x.value = ''; }
  else if (x.id === 'wallfile') { const f = x.files[0]; if (!f) return; const img = new Image(); img.onload = () => { const c = document.createElement('canvas'), k = Math.min(1, 1400 / Math.max(img.width, img.height)); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); S.set.wall = c.toDataURL('image/jpeg', .8); applyTheme(); saveAll(); render(); }; img.onerror = () => toast('That image could not be read'); img.src = URL.createObjectURL(f); x.value = ''; }
  else if (x.id === 'restore') { const f = x.files[0]; if (!f) return; const msg = $('#restore-msg'); try { let d; try { d = JSON.parse(await f.text()); } catch { throw new Error(tt('The file is not valid JSON')); } const val = validateBackup(d); if (!val.ok) throw new Error(val.errors.join('; '));
    if (Array.isArray(d.extra?.searches)) { S.searches = [...new Set([...(S.searches || []), ...d.extra.searches.filter(q => typeof q === 'string').map(q => q.slice(0, 200))])].slice(0, 20); store.kvSet('searches', S.searches).catch(() => { }); } const now = Date.now(); const n = normalizePayload(d); Object.keys(n.settings).forEach(k => n.settingsTs[k] = now); Object.values(n.favs).forEach(v => v.t = Math.max(v.t, now)); Object.values(n.lyrics).forEach(v => v.t = Math.max(v.t, now)); n.playlists.forEach(p => p.updated = Math.max(p.updated || 0, now));
    const m = mergeSync(payload(), n, 5000); await applyMerged(m); saveAll(); render(); const ok = tt('Backup restored: {p} playlists, {h} plays', { p: S.playlists.length, h: S.history.length }); toast(ok); S.lastRestore = { ok: true }; const mm = $('#restore-msg'); if (mm) mm.textContent = ok; } catch (err) { const m2 = tt('That file is not a valid LUMA TUNE backup') + (err?.message ? ': ' + err.message : ''); toast(m2); S.lastRestore = { ok: false, error: err?.message }; if (msg) msg.textContent = m2; } x.value = ''; }
});
document.addEventListener('submit', e => { if (e.target.id === 'chatf') { e.preventDefault(); const i = $('#chati'); const v = i.value; i.value = ''; say(v); } if (e.target.id === 'userq') { e.preventDefault(); S.aq = $('#aq').value.trim(); admin.renderAdmin(); } });
$('#mini').addEventListener('click', e => { if (!e.target.closest('.ctl button, .alink')) openPlayer('song'); }); $('#more').onclick = () => toggleMenu(); $('#aod').onclick = aodOff; $('#main').addEventListener('scroll', () => { if (!S.vt) S.vt = requestAnimationFrame(() => { S.vt = 0; fillVirtual(); }); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.aod && !S.wake) wakeLock(); }); $('#mini').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'mini-meta') openPlayer('song'); }); $('#m-play').onclick = toggle; $('#m-prev').onclick = prev; $('#m-next').onclick = () => next();
$('#mic').onclick = voice;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (S.aod) aodOff(); else if (!$('#menu').hidden) { toggleMenu(false); $('#more').focus(); } else if (!$('#modal').hidden) closeModal(); else if (!$('#sheet').hidden) A.closesheet(); else if (!$('#player').hidden) A.closeplayer(); return; }
  if (e.key === 'Tab' && !$('#modal').hidden) { const f = [...$('#modal').querySelectorAll('button,input,select,textarea,a[href],[tabindex]')].filter(x => !x.disabled); if (f.length) { const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } } return; }
  if (S.tap && e.key === 'Enter' && !$('#modal').hidden) { e.preventDefault(); A.tapstamp(); return; }
  if (e.target.matches('input,textarea,select,button,[contenteditable]')) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); } if (e.code === 'ArrowRight' && e.altKey) next(); if (e.code === 'ArrowLeft' && e.altKey) prev(); if (e.code === 'ArrowUp' && e.altKey) setVolume(S.set.vol + .05); if (e.code === 'ArrowDown' && e.altKey) setVolume(S.set.vol - .05);
  if (e.key === 'm' || e.key === 'M') setMuted(!S.set.muted); if ((e.key === 'l' || e.key === 'L') && cur()) openPlayer('lyrics');
});
window.addEventListener('hashchange', () => { if (parseDeepLink(location.hash)) { handleDeepLink(); return; } const p = location.hash.slice(1); if (p && p !== S.page + (S.sub ? '/' + S.sub : '') && PAGES.has(p.split('/')[0])) go(p); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.lyrFs) { S.lyrFs = false; renderPlayer(); } });

/* ---------- Android app shell (Capacitor): status bar + hardware back button ---------- */
function nativeStatusBar() { const SB = window.Capacitor?.Plugins?.StatusBar; if (!SB || !window.Capacitor?.isNativePlatform?.()) return; const light = document.documentElement.dataset.theme === 'light';
  try { SB.setOverlaysWebView?.({ overlay: false })?.catch?.(() => { }); SB.setBackgroundColor?.({ color: light ? '#f3f1f8' : document.documentElement.dataset.theme === 'amoled' ? '#000000' : '#0a0a0c' })?.catch?.(() => { }); SB.setStyle?.({ style: light ? 'LIGHT' : 'DARK' })?.catch?.(() => { }); } catch { } }
// Back closes the top-most layer first (AOD, menu, dialog, sheet, player, settings sub-page), then goes Home, then leaves the app.
function onBack() { if (S.aod) return aodOff(), 'aod'; if (!$('#menu').hidden) return toggleMenu(false), 'menu'; if (!$('#modal').hidden) return closeModal(), 'modal'; if (!$('#sheet').hidden) return closeSheet(), 'sheet';
  if (!$('#player').hidden) return closePlayer(), 'player'; if (S.page === 'settings' && S.sub) return go('settings'), 'sub'; if (S.page === 'genre') return go('home'), 'genre'; if (S.page === 'album') return A.albback(), 'album'; if (S.page !== 'home') return go('home'), 'home'; window.Capacitor?.Plugins?.App?.exitApp?.(); return 'exit'; }
function nativeShell() { const C = window.Capacitor; if (!C?.isNativePlatform?.()) return; document.documentElement.classList.add('native'); nativeStatusBar(); C.Plugins?.App?.addListener?.('backButton', onBack);
  C.Plugins?.App?.addListener?.('appUrlOpen', e => handleNativeAuthUrl(e?.url)); C.Plugins?.App?.getLaunchUrl?.()?.then?.(r => handleNativeAuthUrl(r?.url)).catch?.(() => { }); }

/* ---------- v4.6 migration (safe for existing libraries) ---------- */
// Settings keep only the options this version has; songs from retired sources stay in the library (likes, playlists, history)
// but are marked unavailable and offer matching versions. Nothing is deleted.
async function migrate46() { if (S.set.mig46) return; const known = Object.keys(DEFAULTS); for (const k of ['ytResume', 'bgAudius', 'preferAudius', 'region']) if (!known.includes(k)) delete S.set[k];
  S.set.net = Object.fromEntries(Object.entries({ ...DEFAULTS.net, ...(S.set.net || {}) }).filter(([k]) => k in DEFAULTS.net));
  for (const x of S.tracks) { if (isRetired(x) && !x.unavailable) { x.unavailable = true; x.artwork = ''; x.url = ''; x.album = x.album || ''; x.artist = x.artist || 'Unknown artist'; x.title = x.title || 'Untitled'; try { await store.putTrack(x); } catch { } } else if (x.source === 'audius' && x.dlOk && !x.dlUrl) { x.dlOk = false; try { await store.putTrack(x); } catch { } } }
  S.set.mig46 = true; saveAll(); }
const nativeHttp = () => { const C = window.Capacitor; const Hh = C?.isNativePlatform?.() && C.Plugins?.CapacitorHttp; if (!Hh) return null; return (url, headers) => Hh.get({ url, headers, connectTimeout: 10000, readTimeout: 15000 }); };
// Android: while a song streams, a partial wake lock + Wi-Fi lock keep the connection alive with the screen off (released on pause).
function playbackLock() { const N = LN(); if (!N) return; const on = !eng.deck.paused && !!cur() && isOnline(cur()) && !isDl(canon(cur())); if (on === playbackLock.on) return; playbackLock.on = on; N.setPlaybackLock?.({ on })?.catch?.(() => { }); }
eng.addEventListener('state', playbackLock);

/* ====================== v4.7.0: Liquid Glass · streaming-app style player · vocal / instrumental · word-by-word lyrics + translation ====================== */
// Audio + album art only: no video anywhere and no video platforms. Sources stay the legal Luma Music Hub (Audius, Internet Archive CC,
// MusicBrainz / Cover Art Archive) plus songs on this device.
const hashStr = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
const LYX = new Map(); // song id -> { sig, tl: {lang, by, src, same, lines}, rm: {by, lines}, busy }
const lyrLang = () => S.set.lyr.transLang || (getLang() === 'fil' || /^(fil|tl)|-PH$/i.test(navigator.language || '') ? 'fil' : 'en'); // default: Filipino for Filipino users, else English
const langName = c => (LY.TRANSLATE_LANGS.find(x => x[0] === c) || [c, c])[1];
const lyrTexts = tr => lyricsOf(tr).lines.map(l => l.text || '');
function lyrExtra(tr, i) { const x = LYX.get(tr.id); if (!x) return ''; const L = S.set.lyr; const rm = L.roman !== false && x.rm?.lines?.[i]; const tl = L.trans && !x.tl?.same && x.tl?.lines?.[i];
  return (rm ? `<small class="lrm">${esc(rm)}</small>` : '') + (tl ? `<small class="ltl">${esc(tl)}</small>` : ''); }
function lyrXNote(tr) { const x = LYX.get(tr.id), L = S.set.lyr; let s = '';
  if (x?.busy) s = ' · ' + tt('Translating…'); else if (L.trans && x?.tl) s = ' · ' + (x.tl.same ? tt('Already in {l}', { l: langName(x.tl.lang) }) : tt('Translation') + ': ' + esc(x.tl.by) + ' → ' + esc(langName(x.tl.lang)));
  return `<span id="lyrxnote">${s}</span>`; }
function refreshLyrX(tr) { if (cur()?.id !== tr.id || $('#player').hidden || S.ptab !== 'lyrics') return;
  $$('#lyr p[data-i]').forEach(p => { p.querySelectorAll('.lrm,.ltl').forEach(e => e.remove()); p.insertAdjacentHTML('beforeend', lyrExtra(tr, +p.dataset.i)); });
  const n = $('#lyrxnote'); if (n) n.outerHTML = lyrXNote(tr); }
// Translation + romanization for the song's lyric lines; cached per song, per lyrics version and per language.
async function loadLyrX(tr, force = false) {
  if (!tr?.lyrics) return; const L = S.set.lyr; if (!L.trans && L.roman === false) return; const lines = lyrTexts(tr); if (!lines.length) return;
  const h = hashStr(lines.join('\n')); const x = LYX.get(tr.id) || {}; if (x.sig !== h) { x.tl = null; x.rm = null; x.sig = h; } LYX.set(tr.id, x); if (x.loading && !force) return; x.loading = true;
  const lang = lyrLang(), net = netOk(); const jobs = [];
  if (L.trans && (force || !x.tl || x.tl.lang !== lang)) jobs.push((async () => {
    const ck = `lyrtl:${tr.key}:${lang}:${h}`; let v = force ? null : await store.cacheGet(ck).catch(() => null);
    if (!v && lang === 'en' && LY.looksEnglish(lines.join('\n'))) v = { lang, by: 'LUMA', src: 'en', same: true, lines: [], t: Date.now() };
    if (!v && net && (L.autoTrans !== false || force)) { x.busy = true; refreshLyrX(tr);
      try { const r = await LY.translateLyrics(lines, lang, { ai: S.set.ai, prefer: L.transBy || 'free' }); const same = LY.sameLang(r.src, lang);
        v = { lang, by: r.by, src: r.src, same, lines: same ? [] : r.lines.map((t, i) => LY.lnorm(t) === LY.lnorm(lines[i]) ? '' : t), t: Date.now(), size: 4096 }; store.cachePut(ck, v).catch(() => { }); }
      catch (e) { log('translate failed', e.message); if (force) toast(tt('Translation failed — check your connection')); } finally { x.busy = false; } }
    if (v) x.tl = v; })());
  if (L.roman !== false && LY.needsRoman(lines) && (force || !x.rm)) jobs.push((async () => {
    const ck = `lyrrm:${tr.key}:${h}`; let v = force ? null : await store.cacheGet(ck).catch(() => null);
    if (!v) { const r = net ? await LY.romanizeLyrics(lines) : { lines: lines.map(LY.romanizeLocal), by: 'LUMA' }; v = { ...r, t: Date.now(), size: 2048 }; if (net) store.cachePut(ck, v).catch(() => { }); }
    x.rm = v; })());
  try { await Promise.all(jobs); } finally { x.loading = false; } refreshLyrX(tr);
}
/* ---- lyrics search across providers ---- */
const LST = { searching: 'searching…', found: 'found', none: 'no match', skipped: 'app only', error: 'unavailable', off: 'off' };
function lyrSearchingHtml(tr) { const l = S.lyrProg?.id === tr.id ? S.lyrProg.list : [];
  return `<div class="lsearch" id="lsearch"><span class="lspin" aria-hidden="true"></span><p>${tt('Searching lyrics providers…')}</p><ul>${l.map(([n, st]) => `<li class="${st}"><b>${esc(n)}</b> <small>${tt(LST[st] || st)}</small></li>`).join('')}</ul></div>`; }
const refreshLyrSearching = tr => { const el = $('#lsearch'); if (el && cur()?.id === tr.id) el.outerHTML = lyrSearchingHtml(tr); const s = $('#lyrsr .lsearch'); if (s) s.outerHTML = lyrSearchingHtml(tr); };
const lyricsSearch = (tr, onProgress) => LY.lyricsCandidates(tr, { f: fetch, get: nativeGet(), enabled: S.set.lyr.src || {}, onProgress });
async function applyLyricsCandidate(tr, c) {
  const t0 = canon(tr); await setLyrics(t0, c.text, c.source); if (tr !== t0) Object.assign(tr, { lyrics: t0.lyrics, lyrTs: t0.lyrTs, lyrSrc: t0.lyrSrc });
  const ls = lyricsOf(t0); const h = hashStr(ls.lines.map(l => l.text || '').join('\n'));
  if (c.trans) { const tl = LY.alignByTime(ls.lines, c.trans); if (tl.some(Boolean)) await store.cachePut(`lyrtl:${tr.key}:zh-CN:${h}`, { lang: 'zh-CN', by: 'NetEase', src: '', same: false, lines: tl, t: Date.now(), size: 4096 }).catch(() => { }); }
  if (c.rom) { const rm = LY.alignByTime(ls.lines, c.rom); if (rm.some(Boolean)) await store.cachePut(`lyrrm:${tr.key}:${h}`, { by: 'NetEase', lines: rm, t: Date.now(), size: 2048 }).catch(() => { }); }
  LYX.delete(tr.id);
}
findLyrics = async function (tr, manual = true) {
  if (!tr) return; if (S.set.net.offlineOnly) return manual && toast(tt('Offline-only mode is on')); if (!S.online) return manual && toast(tt('Lyrics lookup needs an internet connection'));
  const id = tr.id; S.lyrProg = { id, list: [] }; if (!tr.lyrics) { S.lyrBusy = id; refreshLyr(tr); } else if (manual) toast(tt('Searching lyrics providers…'));
  const prog = (n, st) => { const l = S.lyrProg?.id === id ? S.lyrProg.list : null; if (!l) return; const i = l.findIndex(x => x[0] === n); if (i >= 0) l[i] = [n, st]; else l.push([n, st]); refreshLyrSearching(tr); };
  try { const all = await lyricsSearch(tr, prog); S.lyrCands = { id, all }; const best = all[0];
    if (!best) { S.lyrTried.add(tr.key); if (manual) toast(tt('No lyrics found for this song')); }
    else { await applyLyricsCandidate(tr, best); if (manual) toast(tt('Lyrics found on {s}', { s: best.source })); }
    log('lyrics', tr.title, best ? `${best.source} ${best.words ? 'word' : best.synced ? 'line' : 'plain'} score ${best.score}` : 'none', S.lyrProg.list.map(x => x.join(':')).join(' ')); }
  catch (e) { log('lyrics failed', e.message); if (manual) toast(tt('Lyrics lookup failed — check your connection')); else S.lyrTried.delete(tr.key); }
  finally { if (S.lyrBusy === id) S.lyrBusy = null; refreshLyr(tr); }
};
autoLyrics = async function (tr) {
  if (!tr || tr.lyrics || S.set.lyr.auto === false || !S.set.lyr.lookup || S.set.net.offlineOnly || !S.online || !flag('lyrics_lookup') || S.lyrTried.has(tr.key)) return;
  S.lyrTried.add(tr.key); return findLyrics(tr, false);
};
function lyrMenuHtml() { const tr = cur(), L = S.set.lyr, o = +tr?.lyrOff || 0;
  const row = (a, icon, label, hint = '') => `<button class="lrow press" data-a="${a}"><span class="isq">${ic(icon)}</span><span class="lt"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${ic('chev', 'chev')}</button>`;
  return `<small class="kicker">${t('lyrics')}</small><h2>${esc(tr?.title || '')}</h2><p class="mut sm">${esc(tr?.artist || '')}${tr?.lyrSrc ? ' · ' + tt('Source') + ': ' + esc(tr.lyrSrc) : ''}</p>
<div class="lgroup">${row('editlyrics', 'edit', t('edit'), tt('Fix words or timing by hand'))}${row('lyrrefetch', 'refresh', tt('Refetch'), tt('Search all lyrics providers again'))}${row('lyrtrans', 'translate', tt('Translate'), langName(lyrLang()))}${row('lyrsync', 'sync', tt('Lyrics sync'), (o > 0 ? '+' : '') + o.toFixed(1) + ' s')}${row('lyrsearch', 'search', t('search'), tt('Pick another lyrics result'))}</div>
<div class="ogroup">${otog('translate', 'lyr.trans', !!L.trans, tt('Show translation'))}${otog('text', 'lyr.roman', L.roman !== false, tt('Show romanization'), tt('Korean, Japanese and Chinese lyrics'))}</div>
<h3 class="grp">${tt('Player controls')}</h3><div class="chips">${[['hide', tt('Hide')], ['auto', tt('Auto')], ['show', tt('Show')]].map(([v, n]) => chip(v, n, (L.ctl || 'auto') === v, 'lyrctl')).join('')}</div>
<div class="lgroup">${row('importlrc', 'import', t('importLrc'))}${row('exportlrc', 'download', t('exportLrc'))}${row('lyrfs', 'lyrics', S.lyrFs ? t('exitFullscreen') : t('fullscreen'))}${row('lyropts', 'text', tt('Lyrics display'))}</div>`; }
function lyrSyncHtml() { const o = +cur()?.lyrOff || 0;
  return `<small class="kicker">${t('lyrics')}</small><h2>${tt('Lyrics sync')}</h2><p class="mut sm">${tt('Positive shows lines earlier. Saved for this song.')}</p><div class="sdial" style="--deg:${Math.min(360, Math.abs(o) / 5 * 360)}deg"><div><b>${o > 0 ? '+' : ''}${o.toFixed(1)}</b><small>s</small></div></div>
<div class="chips">${[-1, -.5, -.1, .1, .5, 1].map(d => `<button class="chip press" data-a="lyroff" data-v="${d}">${d > 0 ? '+' : ''}${d} s</button>`).join('')}</div><div class="row two"><button class="btn press" data-a="lyroff" data-v="reset">${tt('Reset')}</button><button class="btn pri press" data-a="closesheet">${tt('Done')}</button></div>`; }
const lyrCandRow = (c, i) => { const first = (c.text.split('\n').map(l => l.replace(/\[[^\]]*\]|<[^>]*>/g, '').trim()).find(Boolean) || '').slice(0, 80);
  return `<button class="t press" data-a="lyrpick" data-i="${i}"><div class="art">${ic(c.words ? 'karaoke' : 'lyrics')}</div><div><b>${esc(c.title)}</b><small>${esc(c.artist || '—')}${c.duration ? ' · ' + fmt(c.duration) : ''} · ${esc(c.source)} · ${c.words ? tt('Word-synced') : c.synced ? tt('Line-synced') : tt('Plain')}</small><small class="mut">${esc(first)}</small></div><span class="tag">${Math.round(c.score)}</span></button>`; };
/* ---- karaoke: Original / Instrumental / Vocals only ---- */
const VMODES = () => [['off', tt('Original')], ['instrumental', tt('Instrumental')], ['vocal', tt('Vocals only')]];
const vmodeName = m => (VMODES().find(x => x[0] === m) || VMODES()[0])[1];
function karaokeBtn(cls) { const m = S.set.vocal || 'off'; const label = m === 'off' ? tt('Karaoke') : vmodeName(m);
  return `<button class="${cls} press karaoke ${m !== 'off' ? 'on' : ''}" data-a="karaoke" aria-label="${tt('Vocal / instrumental')}: ${esc(vmodeName(m))}" aria-pressed="${m !== 'off'}">${ic('karaoke')}${cls.includes('btn') ? ' ' + esc(label) : ''}</button>`; }
function karaokeHtml() { const m = S.set.vocal || 'off', k = +S.set.vlevel || 0;
  return `<small class="kicker">${tt('Sound')}</small><div class="row sp nowrap"><h2>${tt('Vocal / instrumental')}</h2><span class="sqi">${ic('karaoke')}</span></div>
<div class="seg3" role="radiogroup" aria-label="${tt('Vocal / instrumental')}">${VMODES().map(([v, n]) => `<button class="press ${m === v ? 'on' : ''}" role="radio" aria-checked="${m === v}" data-a="vmode" data-v="${v}">${n}</button>`).join('')}</div>
${m !== 'off' ? `<label class="srow col"><span><b>${m === 'instrumental' ? tt('Vocal level') : tt('Backing level')}</b> <output id="vlv">${Math.round(k * 100)}%</output></span><input type="range" min="0" max="1" step=".01" value="${k}" data-vlevel="1" aria-label="${m === 'instrumental' ? tt('Vocal level') : tt('Backing level')}" style="--p:${k * 100}%"></label>` : ''}
<p class="mut sm">${tt('Real-time vocal removal and isolation on this device. Keeps working with the screen off. It is an approximation: songs with the voice in the centre of the mix work best, and some vocals may remain.')}</p>
${S.vTaint ? `<p class="onote">${ic('info')} ${tt('This source blocks audio processing, so the karaoke effect cannot be applied to it.')}</p>` : ''}<p class="mut sm">${tt('AI stem separation is not included: the open models are too large to run well on phones.')}</p>`; }
/* ---- equalizer + tempo/pitch ---- */
const eqPresetName = () => Object.entries(EQ_PRESETS).find(([, a]) => a.every((g, i) => g === S.set.eq[i]))?.[0] || tt('Custom');
function eqHtml() { const s = S.set, curP = eqPresetName();
  return `<small class="kicker">${tt('Sound')}</small><div class="row sp nowrap"><h2>${tt('Equalizer')}</h2><span class="sqi">${ic('eq')}</span></div><div class="chips">${Object.keys(EQ_PRESETS).map(n => chip(n, tt(n), curP === n, 'eqpick')).join('')}</div>
<div class="eqv" role="group" aria-label="${tt('Equalizer')}">${EQ_FREQS.map((f, i) => `<label><output>${s.eq[i] > 0 ? '+' : ''}${s.eq[i]}</output><span class="vsl"><input type="range" min="-12" max="12" step="1" value="${s.eq[i]}" data-eq="${i}" aria-label="${f < 1000 ? f + ' Hz' : f / 1000 + ' kHz'}"></span><small>${f < 1000 ? f : f / 1000 + 'k'}</small></label>`).join('')}</div>
<div class="row two"><button class="btn press" data-a="eqreset">${tt('Reset')}</button><button class="btn pri press" data-a="closesheet">${tt('Done')}</button></div>`; }
function tempoHtml() { const s = S.set, ps = eng.pitchSupported && flag('pitch_shift');
  return `<h2 class="mh">${tt('Tempo and pitch')}</h2><div class="tpbox"><b>${tt('Tempo')} <output id="tpv">×${(+s.speed).toFixed(2)}</output></b><div class="chips">${[.75, 1, 1.25, 1.5].map(v => chip(v, '×' + v.toFixed(2), Math.abs(s.speed - v) < .001, 'temposet')).join('')}</div><input type="range" min=".5" max="2" step=".05" value="${s.speed}" data-tempo="speed" aria-label="${tt('Tempo')}"></div>
<div class="tpbox"><b>${tt('Pitch')} <output id="ppv">${s.pitch > 0 ? '+' : ''}${s.pitch} ${tt('semitones')}</output></b>${ps ? `<div class="chips">${[-12, -7, -5, 0, 5].map(v => chip(v, (v > 0 ? '+' : '') + v, +s.pitch === v, 'pitchset')).join('')}</div><input type="range" min="-12" max="12" step=".5" value="${s.pitch}" data-tempo="pitch" aria-label="${tt('Pitch')}">` : `<p class="mut sm">${tt('Pitch shifting is not supported in this browser')}</p>`}</div>
<label class="srow"><span><b>${tt('Keep pitch when changing tempo')}</b></span><input class="sw" type="checkbox" data-tog="keepPitch" ${s.keepPitch ? 'checked' : ''}></label><div class="row two"><button class="btn press" data-a="tempreset">${tt('Reset')}</button><button class="btn pri press" data-a="closemodal">OK</button></div>`; }
const refreshTempo = () => { const b = $('#modal .box'); if (b && $('#tpv')) b.innerHTML = tempoHtml(); };
/* ---- details sheet: Information / Details / Numbers ---- */
async function detailsSheet(x) { S.detTab = S.detTab || 'info'; S.detX = x; openSheet(detailsHtml(x), 'ssheet detsheet', tt('Details'));
  const c = canon(x); if (c.source === 'local' && c.blob && !c.ainfo) { try { c.ainfo = audioInfo(new Uint8Array(await c.blob.slice(0, 262144).arrayBuffer())); if (S.sheet?.includes('detsheet')) $('#sheet .sbody').innerHTML = detailsHtml(x); } catch { } } }
function detailsHtml(x0) { const x = canon(x0), tab = S.detTab || 'info', ai = x.ainfo || {}, c = counts().get(x.key); const isCur = cur()?.id === x.id;
  const cp = (label, val) => `<div class="drow"><span><small>${label}</small><b>${esc(val || '—')}</b></span>${val ? `<button class="ib flat press" data-a="copyval" data-v="${esc(val)}" aria-label="${tt('Copy')} ${label}">${ic('copy')}</button>` : ''}</div>`;
  const kv = (label, val) => `<div class="drow"><span><small>${label}</small><b>${val ?? '—'}</b></span></div>`;
  const kb = ai.bitrate || (/(\d+)Kbps/i.exec(x.quality || '')?.[1]) || (x.source === 'local' && x.size && x.duration ? Math.round(x.size * 8 / x.duration / 1000) : null);
  const codec = ai.codec || (x.format || x.mime || '').replace(/^audio\//, '').toUpperCase() || (isOnline(x) ? 'MP3' : '—');
  const hist = S.history.filter(h => h.key === x.key); const secs = hist.reduce((a, h) => a + (h.p || 0), 0);
  const desc = x.desc || [x.genre && tt('Genre') + ': ' + x.genre, x.mood && tt('Mood') + ': ' + x.mood, x.year && tt('Year') + ': ' + x.year, x.license && tt('Licence') + ': ' + x.license, x.source === 'audius' ? tt('Streamed from Audius, a free platform for independent artists.') : x.source === 'archive' ? tt('Creative Commons recording from the Internet Archive.') : x.source === 'local' ? tt('Audio file stored on this device.') : ''].filter(Boolean).join(' · ');
  const body = tab === 'info' ? `${cp(tt('Song title'), x.title)}${cp(tt('Artists'), x.artist)}${cp(tt('Album'), x.album && !/^(Audius|Unknown album)$/.test(x.album) ? x.album : '')}${cp(tt('Media ID'), x.key)}${x.link ? cp(tt('Link'), x.link) : ''}<div class="drow col"><small>${tt('Description')}</small><p class="desc clamp" id="ddesc">${esc(desc || '—')}</p>${desc.length > 120 ? `<button class="link" data-a="descmore">${tt('Show more')}</button>` : ''}</div>`
    : tab === 'details' ? `${kv(tt('Codec'), esc(codec) + (ai.vbr ? ' (VBR)' : ''))}${kv(tt('Bitrate'), kb ? (ai.bitrate ? '' : '≈ ') + kb + ' kbps' : '—')}${kv(tt('Sample rate'), ai.sampleRate ? ai.sampleRate + ' Hz' : '—')}${kv(tt('Channels'), ai.channels ? (ai.channels === 1 ? tt('Mono') : ai.channels === 2 ? tt('Stereo') : ai.channels) : '—')}${ai.bits ? kv(tt('Bit depth'), ai.bits + '-bit') : ''}${kv(tt('Output'), eng.ctx ? eng.ctx.sampleRate + ' Hz · ' + Math.round(((eng.ctx.baseLatency || 0) + (eng.ctx.outputLatency || 0)) * 1000) + ' ms' : '—')}${kv(tt('Source'), esc(x.source === 'archive' ? 'Internet Archive' + (x.quality ? ' · ' + x.quality : '') : x.source === 'audius' ? 'Audius' : x.source === 'local' ? tt('On this device') : x.source || '—'))}${kv(tt('Size'), x.size ? (x.size / 1048576).toFixed(2) + ' MB' : '—')}${x.name ? kv(tt('File name'), esc(x.name)) : ''}${isCur ? kv(tt('Sound'), esc(vmodeName(S.set.vocal || 'off') + ' · ' + eqPresetName() + ' · ×' + (+S.set.speed).toFixed(2))) : ''}`
    : `${kv(tt('Play count'), c?.n || 0)}${kv(tt('Listening time'), fmtLong(secs))}${kv(tt('Skips'), hist.filter(h => h.skip).length)}${kv(tt('First played'), hist[0] ? new Date(hist[0].t).toLocaleString() : '—')}${kv(tt('Last played'), c?.last ? new Date(c.last).toLocaleString() : '—')}${kv(tt('Date added'), x.added ? new Date(x.added).toLocaleDateString() : '—')}${kv(tt('Duration'), fmt(x.duration))}${kv(tt('Tempo / energy'), x.an ? `${x.an.bpm || '—'} BPM · ${Math.round(x.an.energy * 100)}%` : tt('Not analysed yet'))}`;
  return `<div class="npcard glass">${art(x, 'scallop', true)}<div class="grow mq"><b><span>${esc(x.title)}</span></b><span class="sa">${esc(x.artist)}</span></div></div><div class="chips">${[['info', tt('Information')], ['details', tt('Details')], ['numbers', tt('Numbers')]].map(([v, n]) => chip(v, n, tab === v, 'dettab')).join('')}</div><div class="dlist glass">${body}</div>`; }
/* ---- refetch artwork ---- */
async function refetchArt(x) { const c = canon(x); toast(tt('Refreshing artwork…'));
  [c, x].forEach(o => { delete o.color; }); for (const k of [...sqCache.keys()]) if (k.startsWith(x.id + ':')) sqCache.delete(k); [turls, urls].forEach(m => { if (m.has(x.id)) { URL.revokeObjectURL(m.get(x.id)); m.delete(x.id); } });
  try {
    if (c.source === 'local' && c.blob) { const tags = parseID3(new Uint8Array(await c.blob.slice(0, 8e6).arrayBuffer())); if (tags.cover) { c.cover = new Blob([tags.cover.data], { type: tags.cover.mime }); delete c.thumb; } }
    else if (mbOn() && netOk() && (!c.artwork || c.source === 'archive')) { const r = await HUB.mbAlbums(`${OL.bareTitle(c.title)} ${c.artist}`, fetch, 5).catch(() => []); const a = r.find(al => HUB.artistSim ? HUB.artistSim(al.by, c.artist) > .5 : true) || null; if (a?.art) { c.artwork = a.art; delete c.artData; } }
    if (S.tracks.includes(c)) await store.putTrack(c); if (x !== c) Object.assign(x, { artwork: c.artwork, cover: c.cover });
    if (c.source === 'local') analyzeTrack(c, true);
  } catch (e) { log('refetch art', e.message); }
  await updateDynColor(); syncMini(); if (!$('#player').hidden) renderPlayer(); media(); toast(tt('Artwork refreshed'));
}
function soundGroup(x, isCur) { const r = (v, i, n, hint = '') => `<button class="lrow press" data-a="sact" data-v="${v}" data-id="${x.id}"><span class="isq">${ic(i)}</span><span class="lt"><b>${n}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span>${ic('chev', 'chev')}</button>`;
  return `<h3 class="grp acc-t">${tt('Sound')}</h3><div class="lgroup">${isCur ? r('eq', 'eq', tt('Equalizer'), eqPresetName()) + r('tempo', 'tempo', tt('Tempo and pitch'), '×' + (+S.set.speed).toFixed(2) + ' · ' + (S.set.pitch > 0 ? '+' : '') + S.set.pitch + ' st') + r('karaoke', 'karaoke', tt('Vocal / instrumental'), vmodeName(S.set.vocal || 'off')) : ''}${r('refetchart', 'img', tt('Refetch artwork'))}</div>`; }
/* ---- nerd stats ---- */
function nerdText(tr) { const d = eng.deck, c = eng.ctx; let ahead = 0; try { for (let i = 0; i < d.buffered.length; i++) if (d.buffered.start(i) <= d.currentTime && d.buffered.end(i) >= d.currentTime) ahead = d.buffered.end(i) - d.currentTime; } catch { }
  const host = (() => { try { return new URL(d.currentSrc).host || 'blob'; } catch { return '—'; } })(); const ai = canon(tr || {}).ainfo || {};
  return [`${esc(ai.codec || (isOnline(tr) ? 'MP3' : '—'))}${ai.bitrate ? ' ' + ai.bitrate + 'k' : ''}${ai.sampleRate ? ' · ' + ai.sampleRate + ' Hz' : ''}`, `ctx ${c ? c.state + ' ' + c.sampleRate + ' Hz · ' + Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000) + ' ms' : '—'}`, `buffer ${ahead.toFixed(1)} s · ready ${d.readyState} · net ${d.networkState}`, `fx ${S.set.vocal || 'off'}${S.set.vocal !== 'off' ? ' ' + Math.round((S.set.vlevel || 0) * 100) + '%' : ''} · pitch ${S.set.pitch} · ×${(+S.set.speed).toFixed(2)}`, `src ${esc(host)}`].map(l => `<div>${l}</div>`).join(''); }
function nerdHtml(tr) { return S.set.look?.nerd ? `<div class="nerd glass" id="nerd" aria-hidden="true">${nerdText(tr)}</div>` : ''; }
setInterval(() => { const n = $('#nerd'); if (n && !$('#player').hidden && !document.hidden) n.innerHTML = nerdText(cur()); }, 1000);
/* ---- Home shelves (ArchiveTune / streaming-app style), built from listening history + the Hub ---- */
function homeSlots47() { const out = []; const ta = topArtists(S.tracks, S.history, 1)[0];
  if (S.history.length && S.tracks.length > 2) out.push(slot('h-mixed', tt('Mixed for you')));
  if (forgottenFavorites(S.tracks, S.history).length) out.push(slot('h-forgot', tt('Forgotten favorites')));
  if (ta && auOn() && !/^(unknown artist)$/i.test(ta.artist)) out.push(slot('h-sim', tt('Similar to {a}', { a: esc(ta.artist) })));
  if (auOn() && (S.set.follows?.length || ta)) out.push(slot('h-new', tt('New releases')));
  if (S.history.length >= 5 && S.tracks.length >= 6) out.push(slot('h-mix', tt('Top mixes')));
  return out.join(''); }
async function similarOnline(name) { const a = await OL.auArtist(name).catch(() => null); const rel = (a?.related || []).slice(0, 5);
  const lists = await Promise.all(rel.map(r => OL.auUserTracks(r.id).then(l => l.slice(0, 5)).catch(() => []))); let out = mixLists(...lists);
  if (out.length < 6) { const g = (a?.top || []).find(x => x.genre)?.genre; if (g) out = mixLists(out, await OL.auTrending(g).catch(() => [])); }
  return out.filter(x => LY.lnorm(x.artist) !== LY.lnorm(name)).slice(0, 20); }
async function newReleases() { const names = [...new Set([...(S.set.follows || []), ...topArtists(S.tracks, S.history, 4).map(x => x.artist)])].filter(n => n && !/^unknown artist$/i.test(n)).slice(0, 6);
  const as = await Promise.all(names.map(n => cached('au:artist:' + n.toLowerCase(), 360, () => OL.auArtist(n)).catch(() => null))); const latest = as.filter(Boolean).flatMap(a => [a.latest, ...(a.top || []).slice(0, 1)]).filter(Boolean);
  return mixLists(latest, await OL.auTrending('', { time: 'week', limit: 12 }).catch(() => [])).slice(0, 18); }
function topMixes() { const tops = topTracks(S.tracks, S.history, 30), ta = topArtists(S.tracks, S.history, 3); const mixes = [];
  for (const a of ta) { const seed = tops.find(x => x.artist === a.artist); if (!seed) continue; const l = [seed, ...similarTracks(seed, S.tracks, S.history, { n: 24, userMoods: S.set.moods })]; if (l.length >= 4) mixes.push({ name: tt('{a} Mix', { a: a.artist }), list: l }); }
  const liked = S.tracks.filter(x => x.favorite && !x.unavailable); if (liked.length >= 4) mixes.push({ name: tt('Liked Mix'), list: [...liked].sort(() => Math.random() - .5).slice(0, 40) });
  const deep = similarTracks(tops[0], S.tracks, S.history, { n: 30, filter: 'deep', userMoods: S.set.moods }); if (deep.length >= 4) mixes.push({ name: tt('Discover Mix'), list: deep });
  return mixes.slice(0, 6); }
function homeFill47(fill) {
  fill('h-mixed', async () => { const l = quickPicks(S.tracks.filter(x => !x.broken && !x.unavailable), S.history, Date.now(), 16); return l.length ? shelf(l, 'hmixed') : null; });
  fill('h-forgot', async () => { const l = forgottenFavorites(S.tracks, S.history).filter(x => !x.unavailable); return l.length ? shelf(l, 'forgot') : null; });
  fill('h-sim', async () => { const ta = topArtists(S.tracks, S.history, 1)[0]; if (!ta) return null; const l = await cached('au:sim:' + ta.artist.toLowerCase(), 360, () => similarOnline(ta.artist)); return l.length ? shelf(l, 'hsim') : null; });
  fill('h-new', async () => { const l = await cached('au:new:' + [...(S.set.follows || [])].join('|').toLowerCase().slice(0, 200), 120, newReleases); return l.length ? shelf(l, 'hnew') : null; });
  fill('h-mix', async () => { const m = topMixes(); S.mixes = m; return m.length ? `<div class="shelf">${m.map((x, i) => `<button class="tile press mixtile" data-a="playmix" data-i="${i}" aria-label="${esc(x.name)}"><div class="art sq collage">${x.list.slice(0, 4).map(y => { const u = coverUrl(y); return `<i ${u ? `style="background-image:url('${u}')"` : ''}></i>`; }).join('')}</div><b>${esc(x.name)}</b><small>${tt('{n} songs', { n: x.list.length })}</small></button>`).join('')}</div>` : null; });
}
Object.assign(SRC, { hmixed: () => tt('Mixed for you'), hsim: () => tt('Similar artists'), hnew: () => tt('New releases') });
/* ---- Stats period ---- */
const _stats47 = P.stats; P.stats = () => { const per = S.statsPer || 'all'; const days = { w: 7, m: 30, q: 90, y: 365 }[per]; const all = S.history;
  const chips = `<div class="chips">${[['w', tt('1 week')], ['m', tt('1 month')], ['q', tt('3 months')], ['y', tt('1 year')], ['all', tt('All time')]].map(([v, n]) => chip(v, n, per === v, 'statsper')).join('')}</div>`;
  if (days) S.history = all.filter(h => Date.now() - h.t < days * 864e5); try { return chips + _stats47(); } finally { S.history = all; } };
/* ---- Liquid Glass ---- */
const refractOk = () => { try { return CSS.supports('backdrop-filter', 'url(#lg-refract)') && /Chrome\/\d+/.test(navigator.userAgent); } catch { return false; } };
const _applyTheme47 = applyTheme;
applyTheme = function () { _applyTheme47(); const r = document.documentElement, L = S.set.look || {}; const glassOn = !r.classList.contains('no-glass');
  r.classList.add('lg'); r.classList.toggle('lg-refract', glassOn && L.refract !== false && refractOk() && presetOf(S.set.perf) !== 'battery' && !r.classList.contains('reduce-motion'));
  r.classList.toggle('lg-tint', L.tint !== false); r.classList.toggle('hi-fps', !!L.hiFps);
  const sec = !!L.noShots; if (sec !== applyTheme.sec) { applyTheme.sec = sec; LN()?.setSecure?.({ on: sec })?.catch?.(() => { }); } };
/* ---- player: tint from artwork, lyrics controls auto-hide, karaoke + lyrics extras ---- */
const _renderPlayer47 = renderPlayer;
renderPlayer = function (force = false) { _renderPlayer47(force); const p = $('#player'), tr = cur(); if (!tr || p.hidden) return;
  const lyr = S.ptab === 'lyrics', ctl = S.set.lyr.ctl || 'auto'; p.classList.toggle('ctl-hide', lyr && ctl === 'hide'); p.classList.toggle('ctl-auto', lyr && ctl === 'auto'); idleKick();
  if (S.set.look?.tint !== false) colorOf(canon(tr)).then(c => { if (cur()?.id === tr.id) { p.style.setProperty('--art', c || 'var(--ac)'); document.documentElement.style.setProperty('--amb', c || 'transparent'); } }); else p.style.removeProperty('--art');
  if (lyr && tr.lyrics) loadLyrX(tr); };
let idleT = 0; function idleKick() { const p = $('#player'); p.classList.remove('idle'); clearTimeout(idleT); if (!p.classList.contains('ctl-auto')) return; idleT = setTimeout(() => { if (p.classList.contains('ctl-auto') && !eng.deck.paused) p.classList.add('idle'); }, 3500); }
['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(ev => $('#player').addEventListener(ev, () => { if ($('#player').classList.contains('ctl-auto')) idleKick(); }, { passive: true }));
/* ---- settings additions ---- */
const _appear47 = SUB.appearance; SUB.appearance = () => { const s = S.set, L = s.look || {}, p = s.perf;
  const tog = (a, icon, on, label, hint = '') => `<label class="orow">${oicon(icon)}<span class="ot"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input class="sw" type="checkbox" data-a47="${a}" ${on ? 'checked' : ''}></label>`;
  return ogroup(tt('Liquid Glass'), otog('spark', 'look.refract', L.refract !== false, tt('Glass refraction'), refractOk() ? tt('Light bends at the edges of glass panels (turns off in Battery saver)') : tt('Not supported here, plain frosted glass is used')) + otog('palette', 'dynColor', !!s.dynColor, tt('Dynamic theme'), tt('Colours follow the album art of the song playing')) + otog('canvas', 'look.tint', L.tint !== false, tt('Album-art tinted background'), tt('The player and lyrics glow with the artwork colour'))
    + tog('sysdark', 'moon', s.theme === 'system', tt('Dark theme: follow system')) + tog('pureblack', 'moon', s.theme === 'amoled', tt('Pure black'), tt('True black background for AMOLED screens')) + tog('noblur', 'eye', !p.glass, tt('Disable blur effects'), tt('Faster on older phones')) + tog('noanim', 'perf', !!p.reduceAnim, tt('Disable animations')) + otog('perf', 'look.hiFps', !!L.hiFps, tt('High refresh rate'), tt('Smoother lyrics and visualizer on 90/120 Hz screens (uses more battery)')))
    + _appear47(); };
const _priv47 = SUB.privacy; SUB.privacy = SUB.behavior = () => ogroup(tt('Behavior'), otog('mood', 'look.haptics', !!S.set.look?.haptics, tt('Vibration'), tt('A short vibration when you tap buttons')) + otog('shield', 'look.noShots', !!S.set.look?.noShots, tt('Disable screenshots'), LN() ? tt('Blocks screenshots and screen recording of LUMA TUNE') : tt('Android app only')) + otog('history', 'priv.keepSearches', S.set.priv.keepSearches, tt('Remember searches'), tt('Turn off to pause search history'))) + _priv47();
const _integ47 = SUB.integration; SUB.integration = () => { const ai = S.set.ai;
  return ogroup(tt('AI integration'), `<p class="onote">${ic('info')} ${tt('Optional. Used for AI lyric translation. Your API key is stored only on this device and is never synced or put in backups.')}</p>` + osel('spark', 'ai.provider', ai.provider, [['openrouter', 'OpenRouter'], ['openai', 'OpenAI'], ['groq', 'Groq'], ['custom', tt('Custom (OpenAI-compatible)')]], tt('Provider'))
    + `<div class="aiform"><label class="fld"><span>${tt('Base URL')}</span><input type="url" id="ai-base" value="${esc(ai.base)}" placeholder="https://…/v1" spellcheck="false"></label><label class="fld"><span>${tt('API key')}</span><input type="password" id="ai-key" value="${esc(ai.key)}" autocomplete="off" spellcheck="false" placeholder="sk-…"></label><label class="fld"><span>${tt('Model')}</span><input type="text" id="ai-model" value="${esc(ai.model)}" spellcheck="false"></label><div class="row"><button class="btn sm pri press" data-a="aisave">${t('save')}</button><button class="btn sm press" data-a="aitest">${tt('Test')}</button>${ai.key ? `<button class="btn sm danger press" data-a="aiclear">${tt('Remove key')}</button>` : ''}</div><small class="mut" id="ai-msg"></small></div>`)
    + _integ47(); };
const _lyrSub47 = SUB.lyrics; SUB.lyrics = () => { const L = S.set.lyr, src = L.src || {}, nat = !!nativeGet(); const rest = _lyrSub47().split('<h3 class="ogh">'); rest.splice(1, 1); // drop the old LRCLIB-only "Providers" group
  return ogroup(tt('Lyrics providers'), `<p class="onote">${ic('info')} ${tt('All enabled providers are searched together and the best match for the song (title, artist and length) wins. Word-by-word timing is preferred.')}</p>` + otog('lyrics', 'lyr.auto', L.auto !== false, tt('Load lyrics automatically'), tt('Searches lyrics providers when a song starts')) + otog('globe', 'lyr.lookup', !!L.lookup, tt('Online lyrics lookup'))
    + otog('karaoke', 'lyr.src.bl', src.bl !== false, 'Better Lyrics', tt('Word-by-word') + (nat ? '' : ' · ' + tt('Android app only'))) + otog('karaoke', 'lyr.src.ne', src.ne !== false, 'NetEase Cloud Music', tt('Word-by-word, Chinese translation and romaji') + (nat ? '' : ' · ' + tt('Android app only'))) + otog('lyrics', 'lyr.src.lrclib', src.lrclib !== false, 'LRCLIB', tt('Line-synced, works everywhere')) + otog('text', 'lyr.embedded', !!L.embedded, tt('Embedded lyrics'), tt('Read lyrics stored inside imported files')))
    + ogroup(tt('Translation'), otog('translate', 'lyr.trans', !!L.trans, tt('Show translation'), tt('A small translated line under each lyric line')) + otog('globe', 'lyr.autoTrans', L.autoTrans !== false, tt('Translate automatically'), tt('When the lyrics open; results are cached')) + osel('translate', 'lyr.transLang', lyrLang(), LY.TRANSLATE_LANGS, tt('Translate to')) + osel('spark', 'lyr.transBy', L.transBy || 'free', [['free', tt('Free translator')], ['ai', tt('AI translation')]], tt('Translator'), S.set.ai.key ? '' : tt('AI needs a key in Settings › Integration')) + otog('text', 'lyr.roman', L.roman !== false, tt('Romanization'), tt('Korean, Japanese and Chinese lyrics in Latin letters')))
    + ogroup(tt('Lyrics screen'), osel('eye', 'lyr.ctl', L.ctl || 'auto', [['auto', tt('Auto')], ['show', tt('Show')], ['hide', tt('Hide')]], tt('Player controls'), tt('Auto hides them while you read')))
    + rest.join('<h3 class="ogh">') + ogroup('', `<button class="orow press" data-a="cleartrans">${oicon('trash')}<span class="ot"><b>${tt('Clear translation cache')}</b></span></button>`); };
const _player47 = SUB.player; SUB.player = SUB.playback = () => _player47()
  + ogroup(tt('Vocal / instrumental'), `<button class="orow press" data-a="karaoke">${oicon('karaoke')}<span class="ot"><b>${tt('Karaoke mode')}</b><small>${esc(vmodeName(S.set.vocal || 'off'))}</small></span>${ic('chev', 'chev')}</button><button class="orow press" data-a="eqsheet">${oicon('eq')}<span class="ot"><b>${tt('Equalizer')}</b><small>${esc(eqPresetName())}</small></span>${ic('chev', 'chev')}</button><button class="orow press" data-a="tempo">${oicon('tempo')}<span class="ot"><b>${tt('Tempo and pitch')}</b></span>${ic('chev', 'chev')}</button>`)
  + `<p class="onote">${ic('info')} ${tt('Low-power playback: Android decides when to hand playback to the low-power audio chip. Effects such as karaoke, EQ and pitch run in LUMA TUNE, so they keep working in the background.')}</p>`;
const _dev47 = SUB.developer; SUB.developer = () => ogroup(tt('Experimental'), otog('dev', 'look.nerd', !!S.set.look?.nerd, tt('Stats for nerds'), tt('Codec, buffer and audio engine details on the player'))) + _dev47();
const _setOpt47 = setOpt;
setOpt = function (path, v, live = false) {
  if (path === 'ai.provider') { const pr = LY.AI_PRESETS[v] || {}; S.set.ai = { ...S.set.ai, provider: v, ...(v !== 'custom' ? { base: pr.base, model: pr.model } : {}) }; saveAll(); if (S.page === 'settings') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; } return; }
  _setOpt47(path, v, live);
  if (path.startsWith('look.')) applyTheme(); if (path === 'look.hiFps' && v) _setOpt47('perf.vizFps', 60);
  if ((path === 'look.tint' || path === 'look.nerd') && !$('#player').hidden) renderPlayer();
  if (['lyr.trans', 'lyr.roman', 'lyr.transLang', 'lyr.transBy'].includes(path)) { LYX.clear(); if (!$('#player').hidden && S.ptab === 'lyrics') renderPlayer(); }
  if (path.startsWith('lyr.src.')) S.lyrTried = new Set();
};
/* ---- actions ---- */
Object.assign(A, {
  karaoke: () => openSheet(karaokeHtml(), 'small ksheet', tt('Vocal / instrumental')),
  vmode: v => { S.set.vocal = eng.setVocalMode(v, S.set.vlevel); saveAll(); const b = $('#sheet .sbody'); if (b && String(S.sheet).includes('ksheet')) b.innerHTML = karaokeHtml(); if (!$('#player').hidden) renderPlayer(); if (S.page === 'studio') render();
    toast(v === 'off' ? tt('Original sound') : vmodeName(v)); announce(vmodeName(v)); },
  eqsheet: () => openSheet(eqHtml(), 'eqsheet', tt('Equalizer')),
  eqpick: v => { const arr = EQ_PRESETS[v]; if (!arr) return; S.set.eq = [...arr]; arr.forEach((g, i) => eng.setEq(i, g)); saveAll(); const b = $('#sheet .sbody'); if (b) b.innerHTML = eqHtml(); toast(tt('Equalizer: {n}', { n: tt(v) })); },
  eqreset: () => A.eqpick('Flat'),
  tempo: () => openModal(tempoHtml(), { label: tt('Tempo and pitch') }),
  temposet: v => { setOpt('speed', +v); refreshTempo(); },
  pitchset: async v => { S.set.pitch = +v; await eng.setPitch(+v, S.set.pitchLite); saveAll(); refreshTempo(); },
  tempreset: async () => { setOpt('speed', 1); S.set.pitch = 0; await eng.setPitch(0); saveAll(); refreshTempo(); },
  dettab: v => { S.detTab = v; const b = $('#sheet .sbody'); if (b && S.detX) b.innerHTML = detailsHtml(S.detX); },
  descmore: (v, d) => { const p = $('#ddesc'); if (!p) return; const open = p.classList.toggle('clamp'); const b = document.querySelector('[data-a=descmore]'); if (b) b.textContent = open ? tt('Show more') : tt('Show less'); },
  copyval: async v => { const ok = await copyText(v); toast(ok ? tt('Copied') : v); },
  playmix: (v, d) => { const m = S.mixes?.[+d.i]; if (m) playList(m.list, 0, { source: m.name }); },
  statsper: v => { S.statsPer = v; const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; },
  lyrmenu: async () => { if (!cur()) return; if (S.lyrFs) { S.lyrFs = false; try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { } renderPlayer(); } openSheet(lyrMenuHtml(), 'ssheet lyrmenu', tt('Lyrics menu')); }, // sheets are not visible over a full-screen element
  lyrrefetch: () => { closeSheet(); const tr = cur(); if (tr) { LYX.delete(tr.id); findLyrics(tr, true); } },
  lyrsync: () => openSheet(lyrSyncHtml(), 'small lyrsync', tt('Lyrics sync')),
  lyroff: async v => { const tr = cur(); if (!tr) return; const c = canon(tr); const o = v === 'reset' ? 0 : clamp(Math.round(((+c.lyrOff || 0) + +v) * 10) / 10, -30, 30); await patchTrack(c, { lyrOff: o }); tr.lyrOff = o; saveAll(); const b = $('#sheet .sbody'); if (b) b.innerHTML = lyrSyncHtml(); syncLyrics(true); },
  lyrctl: v => { S.set.lyr = { ...S.set.lyr, ctl: v }; saveAll(); const b = $('#sheet .sbody'); if (b && String(S.sheet).includes('lyrmenu')) b.innerHTML = lyrMenuHtml(); if (!$('#player').hidden) renderPlayer(); },
  lyrsearch: async () => { const tr = cur(); if (!tr) return; if (S.set.net.offlineOnly || !S.online) return toast(tt('Lyrics lookup needs an internet connection'));
    const show = () => { const box = $('#lyrsr'); if (!box) return; const all = S.lyrCands?.id === tr.id ? S.lyrCands.all : []; box.innerHTML = all.length ? `<div class="list">${all.map(lyrCandRow).join('')}</div>` : `<p class="mut">${tt('No lyrics found for this song.')}</p>`; };
    openSheet(`<small class="kicker">${t('lyrics')}</small><h2>${tt('Search lyrics')}</h2><p class="mut sm">${esc(tr.title)} · ${esc(tr.artist)}</p><div id="lyrsr">${lyrSearchingHtml(tr)}</div>`, 'ssheet lyrsheet', tt('Search lyrics'));
    if (S.lyrCands?.id === tr.id && S.lyrCands.all?.length) return show();
    S.lyrProg = { id: tr.id, list: [] }; const prog = (n, st) => { const l = S.lyrProg.list; const i = l.findIndex(x => x[0] === n); if (i >= 0) l[i] = [n, st]; else l.push([n, st]); refreshLyrSearching(tr); };
    try { S.lyrCands = { id: tr.id, all: await lyricsSearch(tr, prog) }; } catch { S.lyrCands = { id: tr.id, all: [] }; } show(); },
  lyrpick: async (v, d) => { const tr = cur(), c = S.lyrCands?.all?.[+d.i]; if (!tr || !c || S.lyrCands.id !== tr.id) return; closeSheet(); await applyLyricsCandidate(tr, c); toast(tt('Lyrics from {s}', { s: c.source })); refreshLyr(tr); },
  lyrtrans: () => { const L = S.set.lyr; const hasAi = !!S.set.ai.key;
    openModal(`<h2 class="mh">${tt('Translate lyrics')}</h2><label class="fld"><span>${tt('Source')}</span><select id="trby"><option value="free" ${L.transBy !== 'ai' ? 'selected' : ''}>${tt('Free translator (Google / MyMemory)')}</option><option value="ai" ${L.transBy === 'ai' && hasAi ? 'selected' : ''} ${hasAi ? '' : 'disabled'}>${tt('AI translation')}${hasAi ? ' · ' + esc(S.set.ai.model) : ' — ' + tt('add a key in Settings › Integration')}</option></select></label>
<label class="fld"><span>${tt('Language')}</span><select id="trlang">${LY.TRANSLATE_LANGS.map(([c, n]) => `<option value="${c}" ${lyrLang() === c ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${L.trans ? `<button class="btn sm press" data-a="lyrtransoff">${tt('Hide translation')}</button>` : ''}
<div class="row two"><button class="btn press" data-a="closemodal">${t('cancel')}</button><button class="btn pri press" data-a="lyrtransgo">${tt('Translate')}</button></div>`, { label: tt('Translate lyrics') }); },
  lyrtransgo: async () => { const by = $('#trby')?.value || 'free', lang = $('#trlang')?.value || lyrLang(); S.set.lyr = { ...S.set.lyr, transBy: by, transLang: lang, trans: true }; saveAll(); closeModal(); closeSheet();
    const tr = cur(); if (!tr?.lyrics) return toast(tt('No lyrics to translate')); if (!$('#player').hidden && S.ptab !== 'lyrics') A.ptab('lyrics'); else renderPlayer(); await loadLyrX(tr, true); const x = LYX.get(tr.id); if (x?.tl) toast(x.tl.same ? tt('Already in {l}', { l: langName(lang) }) : tt('Translated to {l}', { l: langName(lang) })); },
  lyrtransoff: () => { S.set.lyr = { ...S.set.lyr, trans: false }; saveAll(); closeModal(); renderPlayer(); },
  cleartrans: async () => { const all = await store.cacheAll().catch(() => ({})); let n = 0; for (const k of Object.keys(all)) if (/^lyr(tl|rm):/.test(k)) { await store.cacheDel(k).catch(() => { }); n++; } LYX.clear(); toast(tt('Translation cache cleared ({n})', { n })); },
  aisave: () => { const base = $('#ai-base')?.value.trim() || '', key = $('#ai-key')?.value.trim() || '', model = $('#ai-model')?.value.trim() || ''; if (base && !/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) return toast(tt('The base URL must start with https://'));
    S.set.ai = { ...S.set.ai, base, key, model }; saveAll(); toast(tt('AI settings saved on this device')); },
  aitest: async () => { A.aisave(); const m = $('#ai-msg'); if (!S.set.ai.key) { if (m) m.textContent = tt('Add an API key first'); return; } if (m) m.textContent = tt('Testing…');
    try { const r = await LY.aiTranslate(['I will always love you'], lyrLang(), S.set.ai); if (m) m.textContent = '✔ ' + r.lines[0]; } catch (e) { if (m) m.textContent = '✖ ' + e.message; } },
  aiclear: () => { S.set.ai = { ...S.set.ai, key: '' }; saveAll(); render(); toast(tt('API key removed')); }
});
for (const k of ['editlyrics', 'lyropts', 'lyrfs', 'importlrc', 'exportlrc', 'findlyrics']) { const f = A[k]; if (f) A[k] = (...a) => { if (String(S.sheet).includes('lyrmenu')) closeSheet(); return f(...a); }; }
const _sact47 = A.sact; A.sact = async (v, d) => { const x = findAny(d.id) || cur(); const m = { eq: () => A.eqsheet(), tempo: () => { closeSheet(); A.tempo(); }, karaoke: () => A.karaoke(), refetchart: () => { closeSheet(); refetchArt(x); }, info: () => detailsSheet(x) };
  if (m[v] && x) return m[v](); return _sact47(v, d); };
document.addEventListener('input', e => { const x = e.target;
  if (x.dataset?.vlevel) { const k = +x.value; S.set.vlevel = k; eng.setVocalLevel(k); x.style.setProperty('--p', k * 100 + '%'); const o = $('#vlv'); if (o) o.textContent = Math.round(k * 100) + '%'; clearTimeout(S.vlT); S.vlT = setTimeout(saveAll, 300); }
  else if (x.dataset?.eq !== undefined && x.closest('.eqv')) { const o = x.closest('label')?.querySelector('output'); if (o) o.textContent = (+x.value > 0 ? '+' : '') + x.value; }
  else if (x.dataset?.tempo === 'speed') { setOpt('speed', +x.value, true); const o = $('#tpv'); if (o) o.textContent = '×' + (+x.value).toFixed(2); }
  else if (x.dataset?.tempo === 'pitch') { const v = +x.value; S.set.pitch = v; const o = $('#ppv'); if (o) o.textContent = (v > 0 ? '+' : '') + v + ' ' + tt('semitones'); clearTimeout(S.ptT); S.ptT = setTimeout(() => { eng.setPitch(v, S.set.pitchLite); saveAll(); }, 120); }
});
document.addEventListener('change', e => { const x = e.target, a = x.dataset?.a47; if (!a) return;
  if (a === 'pureblack') { S.set.theme = x.checked ? 'amoled' : 'dark'; applyTheme(); saveAll(); }
  if (a === 'sysdark') { S.set.theme = x.checked ? 'system' : 'amoled'; applyTheme(); saveAll(); }
  if (a === 'noblur') setOpt('perf.glass', !x.checked); if (a === 'noanim') setOpt('perf.reduceAnim', x.checked);
  if (S.page === 'settings') { const sc = $('#main').scrollTop; render(); $('#main').scrollTop = sc; } });
document.addEventListener('click', e => { if (S.set.look?.haptics && e.target.closest?.('.press, button')) try { navigator.vibrate?.(8); } catch { } }, true);
/* ---- background play: keep the Web Audio graph (karaoke / EQ / pitch) running with the screen off ---- */
document.addEventListener('visibilitychange', () => { if (eng.ctx && !eng.deck.paused && eng.ctx.state !== 'running') eng.ctx.resume().catch(() => { }); });
eng.addEventListener('ctxstate', e => log('audio context', e.detail));
eng.addEventListener('state', () => { const N = LN(); N?.setPlaying?.({ on: !eng.deck.paused && !!cur() })?.catch?.(() => { });
  const tr = cur(); if (!tr || eng.deck.paused) return; clearTimeout(S.taintT); let n = 0, t0 = eng.deck.currentTime;
  const chk = () => { if (cur()?.id !== tr.id || eng.deck.paused) return; if (!eng.silent() || eng.deck.currentTime <= t0) { S.vTaint = false; return; } if (++n < 3) { S.taintT = setTimeout(chk, 1200); return; }
    if (isOnline(tr) && S.taintFor !== tr.id) { S.taintFor = tr.id; S.vTaint = true; log('graph silent while playing (cross-origin source without CORS?)', tr.title); if (S.set.vocal !== 'off') toast(tt('This source blocks audio processing, so the karaoke effect cannot be applied to it.')); } };
  S.taintT = setTimeout(chk, 2500); });

/* ---------- startup ---------- */
async function init() {
  try { const saved = await store.kvGet('settings', {}); S.set = { ...structuredClone(DEFAULTS), ...saved, lyr: { ...DEFAULTS.lyr, ...(saved.lyr || {}), src: { ...DEFAULTS.lyr.src, ...(saved.lyr?.src || {}) } }, perf: { ...DEFAULTS.perf, ...(saved.perf || {}) }, priv: { ...DEFAULTS.priv, ...(saved.priv || {}) }, lb: { ...DEFAULTS.lb, ...(saved.lb || {}) }, media: { ...DEFAULTS.media, ...(saved.media || {}) }, net: { ...DEFAULTS.net, ...(saved.net || {}) }, dev: { ...DEFAULTS.dev, ...(saved.dev || {}) }, look: { ...DEFAULTS.look, ...(saved.look || {}) }, ai: { ...DEFAULTS.ai, ...(saved.ai || {}) }, setTs: { ...(saved.setTs || {}) } };
  // v4.4: first run on a low-end phone (≤3 GB RAM or ≤4 cores) starts in Battery saver: no blur, fewer animations, smaller artwork. Users can change it in Settings › Performance.
  try { if (!S.set.perfAuto44) { const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8; if ((mem <= 3 || cores <= 4) && S.set.perf?.preset !== 'high') S.set.perf = applyPreset('battery'); S.set.perfAuto44 = true; } } catch { }
    if (!saved.perf && matchMedia('(prefers-reduced-motion: reduce)').matches) S.set.perf = { ...applyPreset('battery') }; for (const k of Object.keys(saved)) if (!NOSYNC.has(k) && !(k in S.set.setTs) && JSON.stringify(saved[k]) !== JSON.stringify(DEFAULTS[k])) S.set.setTs[k] = 1; // V3 users: their own choices beat server defaults
    lastSet = JSON.stringify(S.set); S.playlists = await store.kvGet('playlists', []); S.plDeleted = await store.kvGet('plDeleted', {}); S.history = await store.kvGet('history', []); S.tracks = await store.allTracks(); S.searches = await store.kvGet('searches', []); S.lbQueue = await store.kvGet('lbQueue', []); await loadCache(); await migrate46(); dqLoad(); }
  catch (e) { toast('Storage is unavailable in this browser mode (private window?) — music will not be saved'); }
  setLang(S.set.lang || (/^(fil|tl)/i.test(navigator.language) ? 'fil' : 'en'));
  S.shuffle = !!S.set.defShuffle; S.repeat = S.set.defRepeat || 'off'; nativeShell(); const H = nativeHttp(); if (H) HUB.setMbNativeGet(H);
  applyTheme(); applyAudioSettings(); matchMedia('(prefers-color-scheme:light)').addEventListener('change', () => S.set.theme === 'system' && applyTheme()); matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', applyTheme);
  const h = location.hash.slice(1); $('#app').hidden = false; if (h && PAGES.has(h.split('/')[0])) go(h); else { S.page = S.set.startPage || 'home'; render(); }
  await restoreSession().catch(() => { }); vizLoop(); fpsMeter(); scheduleAnalysis(); lbFlush(); await handleDeepLink();
  if (cloudEnabled) { try { await initCloud(); cloud.onAuth((s, ev) => { if (ev === 'PASSWORD_RECOVERY') { setTimeout(() => A.newpassword(), 300); } if (ev === 'TOKEN_REFRESHED' || ev === 'INITIAL_SESSION') return; onSession(s); }); const ses = await cloud.session(); await onSession(ses); await handleAuthReturn(ses); } catch (e) { console.warn(e); toast(tt('Cloud unavailable: working offline')); } }
  setTimeout(() => $('#splash').classList.add('out'), 400);
  if (!S.set.onboarded) openModal(`<img class="brand-logo" src="${esc(S.app.logo_url && /^https:/.test(S.app.logo_url) ? S.app.logo_url : 'assets/logo-transparent.png')}" width="64" height="64" alt=""><h2 class="mh">${t('welcome')}</h2><p class="mut">${esc(S.app.onboarding_text || t('welcomeBody'))}</p><button class="btn pri" data-a="onb2">${tt('Start listening')}</button>${cloudEnabled ? `<button class="btn" data-a="onb3">${tt('Create a free account')}</button>` : ''}`, { label: t('welcome'), noHistory: true });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') { const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => { }); navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast(tt('LUMA TUNE was updated. Reload to use the new version.')); }); }
  window.__luma = { S, eng, go, importFiles, removeTrack, say, syncNow, payload, version: APP_VERSION, analyzeTrack, checkUpdate, openSongSheet, aodOff, setOpt, onBack, openAlbum, openAlts, downloadTrack, playList, HUB, DQ };
}
A.onb = A.onb2 = () => { S.set.onboarded = true; saveAll(); closeModal(); }; A.onb3 = () => { S.set.onboarded = true; saveAll(); authModal('up'); };
init();
