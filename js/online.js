// LUMA TUNE v4.7.0 — online catalog building blocks used by the Luma Music Hub (js/hub.js).
// • Audius public API (https://api.audius.co): full-length, free and legal streams from independent artists. A track is streamed
//   only when the API marks it streamable and not gated, and offered for DOWNLOAD only when the artist made it downloadable
//   (is_downloadable, not download-gated); downloads use the official /v1/tracks/{id}/download endpoint.
// • Internet Archive (https://archive.org): advancedsearch + metadata APIs; only Creative Commons / public-domain items whose
//   files are real MP3s and not access-restricted.
// • LRCLIB lyrics lookup helpers.
export const AUDIUS_API = 'https://api.audius.co';
export const APP_NAME = 'LUMATUNE';
const W = typeof window !== 'undefined' ? window : globalThis;

/* ---------------- shared helpers ---------------- */
export const decodeEntities = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
/* ---------------- Audius ---------------- */
let host = null;
export async function audiusHost(f = fetch) { if (host) return host; try { const j = await (await f(AUDIUS_API)).json(); const l = (j.data || []).filter(x => /^https:\/\//.test(x)); host = l[Math.floor(Math.random() * l.length)] || AUDIUS_API; } catch { host = AUDIUS_API; } return host; }
export const resetAudiusHost = () => { host = null; };
async function au(path, params = {}, f = fetch) {
  const h = await audiusHost(f); const u = new URL(h + '/v1' + path); for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v); u.searchParams.set('app_name', APP_NAME);
  const r = await f(u.toString()); if (!r.ok) { if (h !== AUDIUS_API) host = null; throw new Error('Audius ' + r.status); } return (await r.json()).data || [];
}
export const auStreamUrl = id => `${AUDIUS_API}/v1/tracks/${encodeURIComponent(id)}/stream?app_name=${APP_NAME}`;
export const auDownloadUrl = id => `${AUDIUS_API}/v1/tracks/${encodeURIComponent(id)}/download?app_name=${APP_NAME}`;
export const auPlayable = x => !!x && x.is_streamable !== false && !x.is_delete && !x.is_stream_gated && x.access?.stream !== false && x.is_available !== false;
// The artist decides: only tracks marked downloadable, without a download gate (follow / purchase), may be saved.
export const auDownloadable = x => !!x && x.is_downloadable === true && !x.is_download_gated && x.access?.download !== false && !x.is_delete;
export function auTrack(x) {
  if (!auPlayable(x)) return null; const a = x.artwork || {}; const dl = auDownloadable(x);
  return { id: 'au' + x.id, key: 'au' + x.id, auId: x.id, source: 'audius', title: String(x.title || 'Untitled').trim(), artist: String(x.user?.name || 'Audius artist').trim(), album: 'Audius', genre: x.genre || '', mood: x.mood || '',
    duration: +x.duration || 0, artwork: a['480x480'] || a['150x150'] || a['1000x1000'] || '', url: auStreamUrl(x.id), dlOk: dl, ...(dl ? { dlUrl: auDownloadUrl(x.id) } : {}), auUser: x.user?.id || '', link: x.permalink ? 'https://audius.co' + x.permalink : '', added: Date.now() };
}
export const auTracks = l => (l || []).map(auTrack).filter(Boolean);
export const auTrending = (genre, opts = {}, f) => au('/tracks/trending', { genre, time: opts.time || 'week', limit: opts.limit || 30 }, f).then(auTracks);
export const auSearch = (q, f) => au('/tracks/search', { query: q, limit: 30 }, f).then(auTracks);
export const auUsers = (q, f) => au('/users/search', { query: q, limit: 10 }, f).then(l => l.map(u => ({ id: u.id, name: u.name, handle: u.handle, art: u.profile_picture?.['150x150'] || '', followers: u.follower_count || 0, tracks: u.track_count || 0 })));
export const auPlaylists = (q, f) => au('/playlists/search', { query: q, limit: 16 }, f).then(l => l.filter(p => p.track_count > 0 && !p.is_private).map(auPl));
export const auPl = p => ({ id: p.id, name: decodeEntities(p.playlist_name), by: p.user?.name || '', art: p.artwork?.['480x480'] || p.artwork?.['150x150'] || '', count: p.track_count || 0, album: !!p.is_album, source: 'audius' });
export const auPlaylistTracks = (id, f) => au(`/playlists/${encodeURIComponent(id)}/tracks`, {}, f).then(auTracks);
export const auUserTracks = (id, f) => au(`/users/${encodeURIComponent(id)}/tracks`, { limit: 50, sort: 'plays' }, f).then(auTracks);

// Genre + mood chips. `au` = exact Audius genre name (verified against /v1/tracks/trending); `auQuery` = Audius search when no genre fits;
// `ia` = Internet Archive subject used for Creative Commons recordings of that genre.
export const GENRES = [
  { id: 'pop', label: 'Pop', kind: 'genre', au: 'Pop', ia: 'pop' }, { id: 'rnb', label: 'R&B/Soul', kind: 'genre', au: 'R&B/Soul', ia: 'soul' }, { id: 'rock', label: 'Rock', kind: 'genre', au: 'Rock', ia: 'rock' },
  { id: 'hiphop', label: 'Hip-Hop', kind: 'genre', au: 'Hip-Hop/Rap', ia: 'hip hop' }, { id: 'electronic', label: 'Electronic', kind: 'genre', au: 'Electronic', ia: 'electronic' }, { id: 'lofi', label: 'Lo-Fi', kind: 'genre', au: 'Lo-Fi', ia: 'lofi' },
  { id: 'acoustic', label: 'Acoustic', kind: 'genre', au: 'Acoustic', ia: 'acoustic' }, { id: 'opm', label: 'OPM', kind: 'genre', auQuery: 'opm', ia: 'opm' }, { id: 'christmas', label: 'Christmas', kind: 'mood', auQuery: 'christmas', ia: 'christmas' },
  { id: 'chill', label: 'Chill', kind: 'mood', au: 'Ambient', ia: 'ambient' }, { id: 'workout', label: 'Workout', kind: 'mood', auQuery: 'workout', ia: 'workout' }, { id: 'party', label: 'Party', kind: 'mood', au: 'House', ia: 'house' },
  { id: 'sad', label: 'Sad', kind: 'mood', auQuery: 'sad', ia: 'sad' }, { id: 'focus', label: 'Focus', kind: 'mood', au: 'Downtempo', ia: 'instrumental' }];
export const genreById = id => GENRES.find(g => g.id === id) || null;
// Moods filter online content through genres (Audius has no mood filter on trending).
export const MOOD_GENRES = { energize: ['Electronic', 'Pop'], relax: ['Lo-Fi', 'Ambient'], feelgood: ['Pop', 'R&B/Soul'], party: ['Electronic', 'Hip-Hop/Rap'], focus: ['Lo-Fi', 'Ambient'], workout: ['Hip-Hop/Rap', 'Electronic'], sleep: ['Ambient', 'Lo-Fi'] };

/* ---------------- LRCLIB ---------------- */
export const lrcQuery = tr => ({ track: String(tr.title || '').trim(), artist: /^(Unknown artist|Audius artist|Internet Archive)$/.test(tr.artist || '') ? '' : String(tr.artist || '').trim(), duration: Math.round(tr.fullDuration || tr.duration || 0) });
// v4.3: "Song (Acoustic Blues Version)" / "Song - Remastered 2011" / "Song [Live]" -> "Song". Used as a second LRCLIB attempt.
export const bareTitle = s => String(s || '').replace(/\s*[(\[【][^)\]】]*[)\]】]/g, '').replace(/\s+[-–—]\s+.*$/, '').replace(/\s*\b(?:ft|feat|featuring)\.?\s.*$/i, '').replace(/\s{2,}/g, ' ').trim();
// Picks the lyrics that belong to THIS recording: candidates whose duration is more than 20 s off, or whose artist clearly differs,
// are rejected (a wrong song's lyrics are worse than none). Then: synced with duration within ~3 s, any synced, plain.
const lnorm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const artistOk = (want, got) => { const a = lnorm(want), b = lnorm(got); if (!a || !b) return true; if (a.includes(b) || b.includes(a)) return true; const A = new Set(a.split(' ')), B = b.split(' '); return B.filter(w => A.has(w)).length / Math.max(A.size, B.length) >= .5; };
export function pickLyrics(list, dur, artist = '') {
  let l = (Array.isArray(list) ? list : [list]).filter(x => x && !x.instrumental && (x.syncedLyrics || x.plainLyrics));
  l = l.filter(x => !(dur && x.duration && Math.abs(x.duration - dur) > 20) && artistOk(artist, x.artistName)); if (!l.length) return null;
  const near = x => dur && x.duration && Math.abs(x.duration - dur) <= 3; const synced = l.filter(x => x.syncedLyrics);
  const best = (dur && synced.find(near)) || synced[0] || l.find(x => x.plainLyrics); if (!best) return null;
  return best.syncedLyrics ? { text: best.syncedLyrics, synced: true, exact: !!near(best), source: 'LRCLIB' } : { text: best.plainLyrics, synced: false, exact: false, source: 'LRCLIB' };
}
export async function lrclibLookup(tr, f = fetch) {
  const q = lrcQuery(tr); if (!q.track) return null; const enc = encodeURIComponent;
  if (q.artist && q.duration) { try { const r = await f(`https://lrclib.net/api/get?track_name=${enc(q.track)}&artist_name=${enc(q.artist)}&duration=${q.duration}`); if (r.ok) { const p = pickLyrics([await r.json()], q.duration, q.artist); if (p) return p; } } catch { } }
  const r = await f(`https://lrclib.net/api/search?track_name=${enc(q.track)}${q.artist ? '&artist_name=' + enc(q.artist) : ''}`); if (!r.ok) throw new Error('LRCLIB ' + r.status);
  let list = await r.json(); if (!list.length && q.artist) { const r2 = await f(`https://lrclib.net/api/search?q=${enc(q.track + ' ' + q.artist)}`); if (r2.ok) list = await r2.json(); }
  // v4.3: covers / versions ("Jika Itu Yang Terbaik (Acoustic Blues Version)") — retry with the bare title
  const bare = bareTitle(q.track); if (!list.length && bare && bare !== q.track) { const r3 = await f(`https://lrclib.net/api/search?track_name=${enc(bare)}${q.artist ? '&artist_name=' + enc(q.artist) : ''}`); if (r3.ok) list = await r3.json(); if (!list.length) { const r4 = await f(`https://lrclib.net/api/search?q=${enc((bare + ' ' + q.artist).trim())}`); if (r4.ok) list = await r4.json(); } }
  return pickLyrics(list, q.duration, q.artist);
}
/* ---------------- Better Lyrics API (word-synced lyrics) ----------------
   Free public API https://api.betterlyrics.org (docs.betterlyrics.org). Returns Apple-style TTML with syllable timing.
   It sends no CORS headers, so it is only called from the Android app through Capacitor's native HTTP (never from the web page). */
const tsec = v => { const p = String(v || '0').split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0); };
const lrcStamp = (s, br = '[]') => { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return br[0] + String(m).padStart(2, '0') + ':' + r.toFixed(2).padStart(5, '0') + br[1]; };
const xmlText = s => decodeEntities(String(s).replace(/<[^>]+>/g, ''));
// TTML -> Enhanced LRC ([mm:ss.xx]<mm:ss.xx>word <mm:ss.xx>word). Background vocals (role x-bg) are skipped. Pure string parsing (works in Node tests).
export function ttmlToLRC(ttml) {
  const body = String(ttml || ''); const out = [];
  for (const pm of body.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const begin = /\bbegin="([^"]+)"/.exec(pm[1]); if (!begin) continue; const t0 = tsec(begin[1]);
    const inner = pm[2].replace(/<span\b[^>]*role="x-bg"[^>]*>[\s\S]*?<\/span>\s*<\/span>|<span\b[^>]*role="x-bg"[^>]*>[\s\S]*?<\/span>/g, '');
    const spans = [...inner.matchAll(/<span\b([^>]*)>([^<]*)<\/span>(\s*)/g)].filter(m => /\bbegin="/.test(m[1]));
    if (spans.length) { const words = spans.map(m => lrcStamp(tsec(/\bbegin="([^"]+)"/.exec(m[1])[1]), '<>') + decodeEntities(m[2]) + (m[3] ? ' ' : '')).join('').trimEnd(); out.push(lrcStamp(t0) + words); }
    else { const tx = xmlText(inner).replace(/\s+/g, ' ').trim(); if (tx) out.push(lrcStamp(t0) + tx); }
  }
  return out.join('\n');
}
export const BL_API = 'https://api.betterlyrics.org/getLyrics';
export const blUrl = (tr, album = '') => { const q = lrcQuery(tr); const u = new URL(BL_API); u.searchParams.set('s', q.track); u.searchParams.set('a', q.artist); u.searchParams.set('al', album || (tr.album && !/^(Audius|Internet Archive)$/.test(tr.album) ? tr.album : '')); u.searchParams.set('d', String(q.duration || 0)); return u.toString(); };
// get(url) -> parsed JSON or null. Throws nothing.
export async function betterLyricsLookup(tr, get) {
  const q = lrcQuery(tr); if (!q.track || !q.artist || typeof get !== 'function') return null;
  try { const j = await get(blUrl(tr)); const lrc = j && j.ttml ? ttmlToLRC(j.ttml) : ''; if (lrc && lrc.split('\n').length >= 3) return { text: lrc, synced: true, exact: true, source: 'Better Lyrics' }; } catch { }
  return null;
}
// Order: Better Lyrics (native app only, word-synced) -> LRCLIB (line-synced, CORS-friendly, also on the web).
export async function lyricsLookup(tr, { f = fetch, nativeGet = null } = {}) {
  const b = nativeGet ? await betterLyricsLookup(tr, nativeGet) : null; if (b) return b;
  return lrclibLookup(tr, f);
}

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const fmtCount = n => { n = +n || 0; return n >= 1e9 ? (n / 1e9).toFixed(n >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K' : String(n); };
export { fmtCount, norm };
const nameEq = (a, b) => norm(a) === norm(b);
/* ---------------- Artist page (Audius profile) ---------------- */
export async function auArtist(nameOrId, byId = false, f = fetch) {
  let u = null;
  if (byId) u = await au(`/users/${encodeURIComponent(nameOrId)}`, {}, f);
  else { const l = await au('/users/search', { query: nameOrId, limit: 8 }, f); u = l.find(x => nameEq(x.name, nameOrId)) || null; }
  if (!u || Array.isArray(u)) return null; const id = u.id;
  const [top, albums, related, newest] = await Promise.all([auUserTracks(id, f).catch(() => []), au(`/users/${encodeURIComponent(id)}/albums`, {}, f).then(l => l.map(auPl)).catch(() => []), au(`/users/${encodeURIComponent(id)}/related`, { limit: 10 }, f).catch(() => []), au(`/users/${encodeURIComponent(id)}/tracks`, { limit: 1, sort: 'date' }, f).then(auTracks).catch(() => [])]);
  const pic = u.profile_picture || {}, cov = u.cover_photo || {};
  return { source: 'audius', id, name: u.name, handle: u.handle, photo: pic['1000x1000'] || pic['480x480'] || pic['150x150'] || '', banner: cov['2000x'] || cov['640x'] || '', bio: String(u.bio || '').trim(), followers: u.follower_count || 0,
    songs: u.track_count || top.length, albumCount: u.album_count || albums.length, top, latest: newest[0] || null, albums, link: u.handle ? 'https://audius.co/' + u.handle : '',
    related: (related || []).map(r => ({ id: r.id, name: r.name, art: r.profile_picture?.['150x150'] || r.profile_picture?.['480x480'] || '', followers: r.follower_count || 0 })) };
}

/* ---------------- Internet Archive (v4.4) ---------------- */
// Second download source: Creative Commons / public-domain audio from archive.org netlabel and open-audio collections.
// Only items whose uploader set a Creative Commons or public-domain licence are listed, so every track here may legally be
// streamed and saved for personal offline listening. archive.org sends CORS headers, and its MP3s play in a normal <audio>,
// so they keep playing in the background like Audius songs. Best MP3 quality is picked per track (320 > VBR > 256 > 192 > 128).
export const IA_API = 'https://archive.org';
const IA_LIC = /creativecommons\.org|publicdomain/i;
const IA_Q = ['320Kbps MP3', 'VBR MP3', '256Kbps MP3', '192Kbps MP3', '160Kbps MP3', '128Kbps MP3', 'MP3', '64Kbps MP3'];
const iaHash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } let h2 = 5381; for (let i = 0; i < s.length; i++) h2 = (Math.imul(h2, 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + h2.toString(36); };
const iaClean = q => String(q || '').replace(/[^\p{L}\p{N}\s'&.-]/gu, ' ').replace(/\b(AND|OR|NOT)\b/g, ' ').replace(/\s+/g, ' ').trim();
const iaStr = v => decodeEntities(Array.isArray(v) ? v.join(' ') : v || '').trim();
// Rights & access: items flagged access-restricted (lending library, "stream only"), dark or without a CC/PD licence are skipped.
export const iaRestricted = meta => { const m = meta?.metadata || {}; return !!meta?.is_dark || String(m['access-restricted-item'] || '').toLowerCase() === 'true' || /stream[_ ]only|lending/i.test(iaStr(m.collection) + ' ' + String(m.collection || '')); };
export function iaFiles(meta, max = 12) {
  const id = meta?.metadata?.identifier; const lic = iaStr(meta?.metadata?.licenseurl); if (!id || !IA_LIC.test(lic) || iaRestricted(meta)) return [];
  const groups = new Map();
  for (const f of meta.files || []) { const q = IA_Q.indexOf(f.format); if (q < 0 || !/\.mp3$/i.test(f.name || '') || f.private === 'true' || f.private === true) continue; const len = +f.length || (/:/.test(f.length || '') ? f.length.split(':').reduce((a, b) => a * 60 + +b, 0) : 0); if (len && len < 30) continue;
    const g = (f.original && f.source === 'derivative' ? f.original : f.name).replace(/\.[^.]+$/, ''); const o = groups.get(g); if (!o || q < o.q) groups.set(g, { q, f, len }); }
  const cover = (meta.files || []).find(f => f.source === 'original' && /^(JPEG|PNG|JPEG Thumb)$/i.test(f.format || '') && /\.(jpe?g|png)$/i.test(f.name || '') && !/spectrogram|waveform/i.test(f.name));
  const artwork = cover ? `${IA_API}/download/${encodeURIComponent(id)}/${cover.name.split('/').map(encodeURIComponent).join('/')}` : `${IA_API}/services/img/${encodeURIComponent(id)}`;
  const album = iaStr(meta.metadata.title) || id, artist = iaStr(meta.metadata.creator) || iaStr(meta.metadata.artist) || 'Internet Archive';
  return [...groups.values()].sort((a, b) => String(a.f.track || '').localeCompare(String(b.f.track || ''), undefined, { numeric: true }) || a.f.name.localeCompare(b.f.name, undefined, { numeric: true })).slice(0, max).map(({ f, len }) => {
    const key = 'ia' + iaHash(id + '/' + f.name);
    const title = iaStr(f.title) || f.name.replace(/\.mp3$/i, '').replace(/^\d+[\s._-]+/, '').replace(/_/g, ' ');
    return { id: key, key, iaId: id, source: 'archive', title, artist: iaStr(f.creator) || iaStr(f.artist) || artist, album, genre: '', duration: Math.round(len) || 0,
      artwork, url: `${IA_API}/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`, dlUrl: `${IA_API}/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`, dlOk: true, size: +f.size || 0, quality: f.format, license: lic, link: `${IA_API}/details/${encodeURIComponent(id)}`, added: Date.now() };
  });
}
const IA_FILTER = '(collection:netlabels OR collection:opensource_audio OR collection:audio_music) AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)';
// Albums / collections on the Internet Archive (one item = one release with its tracks).
export async function iaCollections(q, rows = 10, f = fetch) {
  const c = iaClean(q); if (c.length < 2) return [];
  const u = new URL(IA_API + '/advancedsearch.php'); u.searchParams.set('q', `(${c}) AND mediatype:audio AND ${IA_FILTER}`);
  for (const k of ['identifier', 'title', 'creator', 'year', 'downloads']) u.searchParams.append('fl[]', k); u.searchParams.append('sort[]', 'downloads desc'); u.searchParams.set('rows', rows); u.searchParams.set('output', 'json');
  const r = await f(u.toString()); if (!r.ok) throw new Error('Archive ' + r.status);
  return ((await r.json()).response?.docs || []).filter(d => d.identifier).map(d => ({ id: d.identifier, name: iaStr(d.title) || d.identifier, by: iaStr(d.creator) || 'Internet Archive', year: String(d.year || '').slice(0, 4), art: `${IA_API}/services/img/${encodeURIComponent(d.identifier)}`, source: 'archive', kind: 'album' }));
}
export async function iaItems(q, rows = 8, f = fetch) {
  const c = iaClean(q); if (c.length < 2) return [];
  const u = new URL(IA_API + '/advancedsearch.php'); u.searchParams.set('q', `(${c}) AND mediatype:audio AND ${IA_FILTER}`);
  for (const k of ['identifier', 'title', 'creator']) u.searchParams.append('fl[]', k); u.searchParams.append('sort[]', 'downloads desc'); u.searchParams.set('rows', rows); u.searchParams.set('output', 'json');
  const r = await f(u.toString()); if (!r.ok) throw new Error('Archive ' + r.status); return ((await r.json()).response?.docs || []).map(d => d.identifier).filter(Boolean);
}
export async function iaItemTracks(id, f = fetch, max = 12) { const r = await f(`${IA_API}/metadata/${encodeURIComponent(id)}`); if (!r.ok) throw new Error('Archive ' + r.status); return iaFiles(await r.json(), max); }
export async function iaSearch(q, f = fetch, { items = 6, perItem = 6, limit = 30 } = {}) {
  const ids = await iaItems(q, items, f); const lists = await Promise.all(ids.map(id => iaItemTracks(id, f, perItem).catch(() => [])));
  const words = iaClean(q).toLowerCase().split(' ').filter(w => w.length > 1); const score = x => words.filter(w => (x.title + ' ' + x.artist + ' ' + x.album).toLowerCase().includes(w)).length;
  return lists.flat().sort((a, b) => score(b) - score(a)).slice(0, limit);
}

/* ---------------- sync of online track metadata ---------------- */
export const ONLINE_SOURCES = new Set(['audius', 'archive']);
const okDl = x => x.source === 'audius' ? /^https:\/\/api\.audius\.co\/v1\/tracks\/[\w-]+\/download\?/.test(x.dlUrl || '') : x.source === 'archive' ? /^https:\/\/archive\.org\/download\//.test(x.dlUrl || x.url || '') : false;
export const onlineMeta = x => ({ id: x.id, key: x.key, source: x.source, ...(x.auId ? { auId: x.auId } : {}), ...(x.iaId ? { iaId: String(x.iaId).slice(0, 120) } : {}), title: String(x.title || '').slice(0, 300), artist: String(x.artist || '').slice(0, 200), album: x.album || '', genre: x.genre || '', duration: +x.duration || 0, artwork: /^https:\/\//.test(x.artwork || '') ? x.artwork : '', url: /^https:\/\//.test(x.url || '') ? x.url : '', dlOk: !!x.dlOk && okDl(x), ...(x.dlOk && okDl(x) && x.dlUrl ? { dlUrl: x.dlUrl } : {}), link: x.link || '', added: +x.added || 0 });
export function validOnline(x) { return !!x && ONLINE_SOURCES.has(x.source) && typeof x.key === 'string' && /^(au|ia)[\w-]{1,40}$/.test(x.key) && (x.source !== 'audius' || /^https:\/\/api\.audius\.co\//.test(x.url || '')) && (x.source !== 'archive' || /^https:\/\/archive\.org\/download\//.test(x.url || '')); }
export function mergeOnline(a = [], b = [], cap = 600) { const m = new Map(); for (const x of [...a, ...b]) if (validOnline(x)) { const o = m.get(x.key); if (!o || (x.added || 0) > (o.added || 0)) m.set(x.key, onlineMeta(x)); } return [...m.values()].sort((x, y) => (y.added || 0) - (x.added || 0)).slice(0, cap); }
