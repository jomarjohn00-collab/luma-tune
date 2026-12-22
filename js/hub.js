// LUMA TUNE v4.6.0 — LUMA MUSIC HUB
// One search, one matching engine and one album provider over every connected music catalogue.
//
// Provider interface (every provider implements the same shape, so new catalogues can be added without touching the app):
//   { id, name, badge, audio, search(q, ctx) -> { songs?, artists?, albums?, playlists?, recordings? },
//     streamUrl(track) -> url | null, canDownload(track) -> bool, downloadUrl(track) -> url | null, metadata(track) -> object }
// Rules:
//   • A provider with audio:false (MusicBrainz) only supplies metadata. It never gets a play or download button of its own:
//     its albums are played through tracks that were MATCHED on an audio provider.
//   • downloadUrl() only returns what the provider's API documents as downloadable. URLs are never invented.
import * as OL from './online.js';

export const MB_API = 'https://musicbrainz.org/ws/2';
export const CAA = 'https://coverartarchive.org';
export const HUB_UA = 'LumaTune/4.6.0 ( https://github.com/jomarjohn00-collab/luma-tune )';
const isNode = typeof window === 'undefined';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- text normalisation, versions, similarity ---------------- */
export const norm = OL.norm;
export const bare = s => OL.bareTitle(s);
// Version tags found anywhere in a title ("Song (Live at …)", "Song - Acoustic", "Song [Remix]", "Song (cover)").
const VERSION_RX = [
  ['remix', /\b(remix|rmx|bootleg|flip|vip mix|re ?edit|mashup)\b/], ['cover', /\b(cover|covered by|tribute)\b/], ['live', /\b(live|concert|in session|live session)\b/],
  ['acoustic', /\b(acoustic|unplugged|stripped)\b/], ['instrumental', /\b(instrumental|karaoke|backing track|minus one|acapella|a cappella)\b/],
  ['speed', /\b(sped up|speed up|slowed|nightcore|reverb|8d)\b/], ['demo', /\bdemo\b/]];
export function versionOf(title) { const t = norm(title); return VERSION_RX.filter(([, rx]) => rx.test(t)).map(([k]) => k); }
const words = s => norm(s).split(' ').filter(Boolean);
export function dice(a, b) { const A = words(a), B = words(b); if (!A.length || !B.length) return 0; const m = new Map(); A.forEach(w => m.set(w, (m.get(w) || 0) + 1)); let hit = 0; for (const w of B) { const n = m.get(w); if (n) { hit++; m.set(w, n - 1); } } return 2 * hit / (A.length + B.length); }
const GENERIC_ARTIST = /^(unknown artist|audius artist|internet archive|various artists?)$/i;
const GENERIC_ALBUM = /^(audius|internet archive|unknown album|single)$/i;
// main artist only: "A feat. B", "A & B", "A, B" -> "a"
export const mainArtist = s => norm(String(s || '').split(/\s+(?:feat\.?|ft\.?|featuring|with|x|&|and|vs\.?)\s+|,/i)[0]);
export function artistSim(a, b) {
  if (!a || !b || GENERIC_ARTIST.test(a) || GENERIC_ARTIST.test(b)) return null; const x = norm(a), y = norm(b); if (!x || !y) return null;
  if (x === y || mainArtist(a) === mainArtist(b)) return 1; if (x.includes(y) || y.includes(x)) return .9; return dice(a, b);
}
// Scores how likely `cand` is the same recording as `target`. strict = safe to use without asking (album "Download all", auto-match).
export function matchScore(target, cand) {
  const tt = norm(bare(target.title)), ct = norm(bare(cand.title));
  const title = !tt || !ct ? 0 : tt === ct ? 1 : dice(tt, ct);
  const art = artistSim(target.artist, cand.artist);
  const dd = target.duration && cand.duration ? Math.abs(target.duration - cand.duration) : null;
  const dur = dd == null ? null : dd <= 3 ? 1 : dd <= 7 ? .85 : dd <= 15 ? .5 : dd <= 30 ? .2 : 0;
  const alb = target.album && cand.album && !GENERIC_ALBUM.test(target.album) && !GENERIC_ALBUM.test(cand.album) ? dice(target.album, cand.album) : null;
  const tv = versionOf(target.title + ' ' + (target.album || '')), cv = versionOf(cand.title);
  const mismatch = [...cv.filter(v => !tv.includes(v)), ...tv.filter(v => !cv.includes(v) && v !== 'live')];
  let score = title * .5 + (art ?? .5) * .3 + (dur ?? .5) * .2 + (alb ? alb * .05 : 0) - mismatch.length * .25;
  score = Math.max(0, Math.min(1, score));
  const strict = title >= .9 && (art ?? 0) >= .85 && (dd == null || dd <= 7) && !mismatch.length;
  const reasons = [title === 1 ? 'same title' : title >= .7 ? 'similar title' : 'different title', art == null ? 'artist unknown' : art >= .85 ? 'same artist' : 'different artist'];
  if (dd != null) reasons.push(dd <= 3 ? 'same length' : `${Math.round(dd)} s ${cand.duration > target.duration ? 'longer' : 'shorter'}`);
  return { score: +score.toFixed(3), strict, flags: cv, mismatch, durDiff: dd, reasons };
}

/* ---------------- dedupe across providers ---------------- */
// Same bare title + same main artist + same version tags + duration within 4 s = one song. The first provider in `order`
// stays the primary result unless a later copy can be downloaded and the primary cannot; the others go in `alts`
// so the listener can pick the source they prefer.
export function dedupe(list, order = ['audius', 'archive']) {
  const out = [], idx = new Map(); const rank = x => { const i = order.indexOf(x.source); return i < 0 ? 99 : i; };
  for (const x of [...list].sort((a, b) => rank(a) - rank(b))) {
    if (!x || !x.title) continue; const k = norm(bare(x.title)) + '|' + mainArtist(x.artist) + '|' + versionOf(x.title).sort().join(',');
    const hits = idx.get(k) || []; const same = hits.find(h => !h.duration || !x.duration || Math.abs(h.duration - x.duration) <= 4);
    if (!same) { const y = { ...x, alts: [] }; out.push(y); idx.set(k, [...hits, y]); continue; }
    if (same.key === x.key || same.alts.some(a => a.key === x.key)) continue;
    if (!same.dlOk && x.dlOk) { const { alts, ...prim } = same; const nx = { ...x, alts: [prim, ...alts] }; Object.keys(same).forEach(k2 => delete same[k2]); Object.assign(same, nx); }
    else same.alts.push({ ...x });
  }
  return out;
}

/* ---------------- MusicBrainz (album metadata) + Cover Art Archive (artwork) ---------------- */
// MusicBrainz allows about 1 request per second per client and asks for an identifying User-Agent. Requests are serialised with
// a 1.1 s gap; 503 (rate limited) is retried with back-off. In Node and in the Android app (native HTTP) the User-Agent header is
// set; a web page cannot set it, so the browser's own UA is sent there.
let mbLast = 0, mbChain = Promise.resolve(); let mbNative = null;
export const setMbNativeGet = fn => { mbNative = typeof fn === 'function' ? fn : null; };
export const resetMb = () => { mbLast = 0; mbChain = Promise.resolve(); };
export function mbGet(path, f = fetch, gap = 1100) {
  const url = MB_API + path + (path.includes('?') ? '&' : '?') + 'fmt=json';
  const run = async () => {
    for (let i = 0; i < 4; i++) {
      const wait = mbLast + gap - Date.now(); if (wait > 0) await sleep(wait); mbLast = Date.now();
      let status, body;
      if (mbNative) { const r = await mbNative(url, { 'User-Agent': HUB_UA, Accept: 'application/json' }); status = r?.status || 0; body = r?.data; }
      else { const r = await f(url, isNode ? { headers: { 'User-Agent': HUB_UA, Accept: 'application/json' } } : undefined); status = r.status; if (r.ok) body = await r.json(); }
      if (status === 503 && i < 3) { await sleep(1200 * (i + 1)); continue; }
      if (status < 200 || status >= 300) throw new Error('MusicBrainz ' + status);
      return typeof body === 'string' ? JSON.parse(body) : body;
    }
  };
  const p = mbChain.then(run, run); mbChain = p.catch(() => { }); return p;
}
const credit = ac => (ac || []).map(c => (c.name || c.artist?.name || '') + (c.joinphrase || '')).join('').trim();
export const caaArt = (rgid, px = 250) => `${CAA}/release-group/${encodeURIComponent(rgid)}/front-${px}`;
export const mbAlbumOf = rg => ({ id: rg.id, name: rg.title, by: credit(rg['artist-credit']) || 'Unknown artist', year: String(rg['first-release-date'] || '').slice(0, 4), type: rg['primary-type'] || '', secondary: rg['secondary-types'] || [], art: caaArt(rg.id), source: 'musicbrainz', kind: 'album' });
export async function mbAlbums(q, f = fetch, limit = 12) {
  q = String(q || '').trim(); if (q.length < 2) return [];
  const j = await mbGet(`/release-group?query=${encodeURIComponent(q)}&limit=${limit}`, f);
  const rank = r => (r.type === 'Album' ? 0 : r.type === 'EP' ? 1 : r.type === 'Single' ? 2 : 3) + (r.secondary.length ? 2 : 0);
  return (j['release-groups'] || []).filter(rg => (rg.score ?? 100) >= 60).map(mbAlbumOf).sort((a, b) => rank(a) - rank(b));
}
export async function mbArtists(q, f = fetch, limit = 6) {
  q = String(q || '').trim(); if (q.length < 2) return [];
  const j = await mbGet(`/artist?query=${encodeURIComponent(q)}&limit=${limit}`, f);
  return (j.artists || []).filter(a => (a.score ?? 100) >= 80).map(a => ({ id: a.id, name: a.name, type: a.type || '', country: a.country || '', note: a.disambiguation || '', source: 'musicbrainz', kind: 'artist' }));
}
// Album details: release group -> the best release (official, earliest, most complete) -> tracklist with durations.
export function pickRelease(releases = []) {
  const ok = releases.filter(r => (r.status || 'Official') === 'Official'); const l = ok.length ? ok : releases;
  return [...l].sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')))[0] || null;
}
export async function mbAlbum(rgid, f = fetch) {
  const rg = await mbGet(`/release-group/${encodeURIComponent(rgid)}?inc=releases+artist-credits`, f); const rel = pickRelease(rg.releases);
  const base = { ...mbAlbumOf(rg), art: caaArt(rg.id, 500), thumb: caaArt(rg.id, 250), releaseId: rel?.id || null, tracks: [] }; if (!rel) return base;
  const r = await mbGet(`/release/${encodeURIComponent(rel.id)}?inc=recordings+artist-credits`, f); const by = base.by;
  base.date = r.date || rel.date || ''; base.label = '';
  for (const m of r.media || []) for (const tr of m.tracks || []) base.tracks.push({ n: base.tracks.length + 1, disc: m.position || 1, pos: tr.position, title: tr.title || tr.recording?.title || '', artist: credit(tr['artist-credit'] || tr.recording?.['artist-credit']) || by, duration: Math.round((tr.length || tr.recording?.length || 0) / 1000), mbid: tr.recording?.id || '', album: base.name });
  return base;
}

/* ---------------- providers ---------------- */
const settled = async (p, fb = []) => { try { return await p; } catch (e) { return Object.assign(fb, { error: e?.message || String(e) }); } };
export const PROVIDERS = {
  audius: {
    id: 'audius', name: 'Audius', badge: 'A', audio: true,
    async search(q, { f = fetch } = {}) {
      const [songs, artists, pls] = await Promise.all([OL.auSearch(q, f), settled(OL.auUsers(q, f)), settled(OL.auPlaylists(q, f))]);
      return { songs, artists: artists.filter(a => a.tracks > 0).map(a => ({ ...a, source: 'audius', kind: 'artist' })), playlists: pls.filter(p => !p.album).map(p => ({ ...p, kind: 'playlist' })), albums: pls.filter(p => p.album).map(p => ({ ...p, kind: 'album' })) };
    },
    streamUrl: t => (/^https:\/\/api\.audius\.co\//.test(t?.url || '') ? t.url : null),
    canDownload: t => !!t?.dlOk && /\/v1\/tracks\/[\w-]+\/download\?/.test(t.dlUrl || ''),
    downloadUrl: t => (PROVIDERS.audius.canDownload(t) ? t.dlUrl : null),
    metadata: t => ({ title: t.title, artist: t.artist, duration: t.duration, genre: t.genre, artwork: t.artwork, link: t.link }),
  },
  archive: {
    id: 'archive', name: 'Internet Archive', badge: 'IA', audio: true,
    async search(q, { f = fetch } = {}) {
      const [songs, albums] = await Promise.all([OL.iaSearch(q, f), settled(OL.iaCollections(q, 8, f))]);
      return { songs, recordings: songs, albums };
    },
    streamUrl: t => (/^https:\/\/archive\.org\/download\//.test(t?.url || '') ? t.url : null),
    canDownload: t => !!t?.dlOk && /^https:\/\/archive\.org\/download\//.test(t.dlUrl || t.url || ''),
    downloadUrl: t => (PROVIDERS.archive.canDownload(t) ? (t.dlUrl || t.url) : null),
    metadata: t => ({ title: t.title, artist: t.artist, album: t.album, duration: t.duration, license: t.license, quality: t.quality, link: t.link }),
  },
  musicbrainz: {
    id: 'musicbrainz', name: 'MusicBrainz', badge: 'MB', audio: false,
    async search(q, { f = fetch } = {}) { const albums = await mbAlbums(q, f); const artists = await settled(mbArtists(q, f)); return { albums, artists }; },
    streamUrl: () => null, canDownload: () => false, downloadUrl: () => null, metadata: t => t,
  },
};
export const providerOf = x => PROVIDERS[x?.source] || null;
export const canDownload = x => !!providerOf(x)?.canDownload(x);
export const downloadUrl = x => providerOf(x)?.downloadUrl(x) || null;
export const AUDIO_PROVIDERS = () => Object.values(PROVIDERS).filter(p => p.audio);

/* ---------------- LUMA SMART SEARCH ---------------- */
export function matchGenres(q) { const n = norm(q); if (!n) return []; return OL.GENRES.filter(g => norm(g.label).includes(n) || n.includes(norm(g.label)) || norm(g.id) === n); }
// enabled: { audius, archive, musicbrainz } (true by default). Each provider runs independently: one failing provider never
// hides the others; its error is reported in `errors`.
export async function smartSearch(q, { f = fetch, enabled = {}, onPart = null } = {}) {
  q = String(q || '').trim(); const out = { q, songs: [], artists: [], albums: [], playlists: [], recordings: [], genres: matchGenres(q), errors: {} }; if (q.length < 2) return out;
  const ids = Object.keys(PROVIDERS).filter(id => enabled[id] !== false); const parts = {};
  await Promise.all(ids.map(async id => { try { parts[id] = await PROVIDERS[id].search(q, { f }); onPart?.(id, parts[id]); } catch (e) { out.errors[id] = e?.message || String(e); } }));
  const songs = ids.flatMap(id => parts[id]?.songs || []);
  out.songs = dedupe(songs, ids);
  out.artists = ids.flatMap(id => parts[id]?.artists || []);
  out.albums = [...(parts.musicbrainz?.albums || []), ...(parts.audius?.albums || []), ...(parts.archive?.albums || [])];
  out.playlists = parts.audius?.playlists || [];
  out.recordings = parts.archive?.recordings || [];
  return out;
}

/* ---------------- automatic alternative matching ---------------- */
// Searches the other audio providers for the same recording and ranks the candidates. Nothing is downloaded here: the app
// shows the list (with remix / cover / live flags) and the listener picks one, or — with "Auto-match" on — only a STRICT,
// downloadable match is used automatically.
export async function findAlternatives(track, { f = fetch, enabled = {}, minScore = .45, needDownload = false } = {}) {
  const artist = GENERIC_ARTIST.test(track.artist || '') ? '' : String(track.artist || '').split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0];
  const q = `${bare(track.title)} ${artist}`.trim();
  const jobs = [];
  if (enabled.audius !== false) jobs.push(OL.auSearch(q, f).catch(() => []));
  if (enabled.archive !== false) jobs.push(OL.iaSearch(q, f, { items: 5, perItem: 8, limit: 30 }).catch(() => []));
  const all = (await Promise.all(jobs)).flat().filter(c => c && c.key !== track.key && c.id !== track.id);
  const seen = new Set(); const ranked = [];
  for (const c of all) { if (seen.has(c.key)) continue; seen.add(c.key); const m = matchScore(track, c); if (m.score < minScore) continue; const dl = canDownload(c); if (needDownload && !dl) continue; ranked.push({ track: c, ...m, downloadable: dl }); }
  return ranked.sort((a, b) => (b.strict - a.strict) || (b.score - a.score) || (b.downloadable - a.downloadable));
}
export const bestStrict = (alts, needDownload = true) => alts.find(a => a.strict && (!needDownload || a.downloadable)) || null;

/* ---------------- album resolution (metadata -> playable / downloadable tracks) ---------------- */
// Each album track is matched on its own, so one unavailable track never blocks the rest. Only STRICT matches are attached
// as playable; looser candidates are kept in `cands` for the listener to review.
export async function resolveAlbum(album, { f = fetch, enabled = {}, conc = 3, onTrack = null } = {}) {
  const tracks = album.tracks || []; let ia = [];
  if (enabled.archive !== false) ia = await OL.iaSearch(`${album.name} ${album.by}`, f, { items: 4, perItem: 30, limit: 80 }).catch(() => []);
  let i = 0; const out = tracks.map(t => ({ ...t, match: null, cands: [] }));
  const one = async k => {
    const t = out[k]; let cands = ia.map(c => ({ track: c, ...matchScore(t, c) }));
    if (enabled.audius !== false) { const l = await OL.auSearch(`${bare(t.title)} ${album.by}`, f).catch(() => []); cands = cands.concat(l.map(c => ({ track: c, ...matchScore(t, c) }))); }
    cands = cands.filter(c => c.score >= .45).sort((a, b) => (b.strict - a.strict) || (canDownload(b.track) - canDownload(a.track)) || (b.score - a.score));
    t.match = cands.find(c => c.strict)?.track || null; t.cands = cands.slice(0, 6).map(c => ({ track: c.track, score: c.score, strict: c.strict, flags: c.flags, downloadable: canDownload(c.track) })); onTrack?.(k, t);
  };
  const workers = Array.from({ length: Math.min(conc, out.length) }, async () => { while (i < out.length) { const k = i++; await one(k); } });
  await Promise.all(workers); return out;
}
