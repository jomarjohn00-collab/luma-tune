// LUMA TUNE v4.1 — pure feature logic (no DOM) so it can be unit-tested in Node.
// Moods/energy, quick picks, similar-song radio, listening stats, performance presets, backup validation, ListenBrainz payloads.

export const APP_VERSION = '4.1.0';
const DAY = 864e5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------------- performance ---------------- */
// Each preset sets every individual performance option. Applying a preset changes the toggles; changing a toggle makes it "custom".
export const PERF_KEYS = ['glass', 'blur', 'reduceAnim', 'animBg', 'vizFps', 'artQ', 'latency', 'pitchUnload', 'virtualize', 'analyze'];
export const PERF_PRESETS = {
  battery: { glass: false, blur: 0, reduceAnim: true, animBg: false, vizFps: 0, artQ: 'low', latency: 'playback', pitchUnload: true, virtualize: true, analyze: false },
  balanced: { glass: true, blur: 16, reduceAnim: false, animBg: true, vizFps: 30, artQ: 'med', latency: 'balanced', pitchUnload: true, virtualize: true, analyze: true },
  high: { glass: true, blur: 26, reduceAnim: false, animBg: true, vizFps: 120, artQ: 'high', latency: 'interactive', pitchUnload: false, virtualize: false, analyze: true },
};
export const ART_PX = { low: 160, med: 320, high: 640 };
export function applyPreset(name) { const p = PERF_PRESETS[name]; if (!p) throw new Error('unknown preset ' + name); return { preset: name, ...p }; }
export function presetOf(perf) { for (const [n, p] of Object.entries(PERF_PRESETS)) if (PERF_KEYS.every(k => perf?.[k] === p[k])) return n; return 'custom'; }
// Classes put on <html>. prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches
export function perfClasses(perf, prefersReduced = false) {
  const c = ['perf-' + presetOf(perf)];
  if (!perf.glass || !perf.blur) c.push('no-glass');
  if (perf.reduceAnim || prefersReduced) c.push('reduce-motion');
  if (!perf.animBg || perf.reduceAnim || prefersReduced) c.push('no-anim-bg');
  if (!perf.vizFps) c.push('no-viz');
  return c;
}

/* ---------------- audio analysis (loudness, silence, tempo, energy) ---------------- */
// mono: Float32Array of samples (already mixed down), sr: sample rate. Returns small, cacheable numbers.
export function analyzeSamples(mono, sr) {
  const win = Math.max(1, Math.round(sr * 0.05)); const n = Math.floor(mono.length / win); if (!n) return null;
  const rms = new Float32Array(n); let sumSq = 0, peak = 0, zc = 0;
  for (let w = 0; w < n; w++) {
    let s = 0; const o = w * win;
    for (let i = 0; i < win; i++) { const x = mono[o + i]; s += x * x; const a = x < 0 ? -x : x; if (a > peak) peak = a; if (i && (x >= 0) !== (mono[o + i - 1] >= 0)) zc++; }
    rms[w] = Math.sqrt(s / win); sumSq += s;
  }
  const db = v => 20 * Math.log10(v + 1e-9);
  const thr = Math.pow(10, -48 / 20); // silence threshold -48 dBFS
  let a = 0; while (a < n && rms[a] < thr) a++; let b = n - 1; while (b > a && rms[b] < thr) b--;
  const dur = mono.length / sr; const start = a >= n ? 0 : a * win / sr; const end = a >= n ? dur : Math.min(dur, (b + 1) * win / sr);
  // loudness over the non-silent part
  let s2 = 0, cnt = 0; for (let w = a; w <= b; w++) { s2 += rms[w] * rms[w]; cnt++; }
  const loud = db(Math.sqrt(s2 / Math.max(1, cnt)));
  const gainDb = clamp(-16 - loud, -9, 9); // target ≈ -16 dBFS RMS
  // onset envelope -> tempo by autocorrelation (60–180 BPM)
  const on = new Float32Array(n); for (let w = 1; w < n; w++) on[w] = Math.max(0, rms[w] - rms[w - 1]);
  const fps = sr / win; let best = 0, bestLag = 0; const minLag = Math.round(fps * 60 / 180), maxLag = Math.round(fps * 60 / 60);
  for (let lag = minLag; lag <= maxLag && lag < n; lag++) { let c = 0; for (let w = lag; w < n; w++) c += on[w] * on[w - lag]; if (c > best) { best = c; bestLag = lag; } }
  const bpm = bestLag ? Math.round(60 * fps / bestLag) : 0;
  let onsets = 0; const mean = on.reduce((x, y) => x + y, 0) / n; for (let w = 1; w < n - 1; w++) if (on[w] > mean * 2.5 && on[w] >= on[w - 1] && on[w] >= on[w + 1]) onsets++;
  const density = onsets / Math.max(1, end - start); const zcr = zc / mono.length * sr; // zero crossings per second ~ brightness
  const eLoud = clamp((loud + 30) / 22, 0, 1), eDens = clamp(density / 4, 0, 1), eBright = clamp(zcr / 5000, 0, 1), eTempo = bpm ? clamp((bpm - 70) / 90, 0, 1) : .4;
  const energy = Math.round((eLoud * .4 + eDens * .25 + eBright * .15 + eTempo * .2) * 100) / 100;
  return { v: 1, loud: Math.round(loud * 10) / 10, peak: Math.round(db(peak) * 10) / 10, gainDb: Math.round(gainDb * 10) / 10, start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, dur: Math.round(dur * 100) / 100, bpm, energy };
}

/* ---------------- moods ---------------- */
export const MOODS = ['energize', 'relax', 'feelgood', 'party', 'focus', 'workout', 'sleep'];
export const MOOD_LABEL = { energize: 'Energize', relax: 'Relax', feelgood: 'Feel good', party: 'Party', focus: 'Focus', workout: 'Workout', sleep: 'Sleep' };
const GENRE_MOOD = [[/dance|edm|house|techno|party|disco|club|reggaeton|budots/i, 'party'], [/chill|ambient|lo-?fi|acoustic|ballad|opm ballad|soft/i, 'relax'], [/rock|metal|punk|hip.?hop|rap|trap|drill/i, 'energize'],
  [/classical|piano|instrumental|study|jazz|soundtrack|score/i, 'focus'], [/pop|r&b|rnb|soul|funk|reggae|indie/i, 'feelgood'], [/sleep|lullaby|meditation|calm/i, 'sleep'], [/workout|gym|running/i, 'workout']];
// Returns the set of moods for a track: the user's own moods win; otherwise genre keywords + analysed energy/tempo.
export function moodsOf(tr, userMoods) {
  const own = userMoods?.[tr.key]; if (own?.length) return new Set(own);
  const m = new Set(); for (const [re, mood] of GENRE_MOOD) if (tr.genre && re.test(tr.genre)) m.add(mood);
  const an = tr.an; if (an) { const e = an.energy, b = an.bpm || 0;
    if (e >= .6) m.add('energize'); if (e < .4) m.add('relax'); if (e >= .45 && e <= .75 && b >= 92 && b <= 132) m.add('feelgood');
    if (e >= .62 && b >= 110) m.add('party'); if (e >= .25 && e <= .5) m.add('focus'); if (e >= .6 && b >= 120) m.add('workout'); if (e < .25) m.add('sleep'); }
  return m;
}
export const tracksForMood = (tracks, mood, userMoods) => tracks.filter(t => moodsOf(t, userMoods).has(mood));

/* ---------------- history helpers ---------------- */
export function playCounts(history) { const m = new Map(); for (const h of history) { const k = h.key; if (!k) continue; const o = m.get(k) || { n: 0, last: 0, secs: 0 }; o.n++; o.last = Math.max(o.last, h.t || 0); o.secs += h.p || 0; m.set(k, o); } return m; }
export function topTracks(tracks, history, n = 50) { const c = playCounts(history); return tracks.filter(t => c.get(t.key)?.n).sort((a, b) => c.get(b.key).n - c.get(a.key).n || c.get(b.key).last - c.get(a.key).last).slice(0, n); }
export function topArtists(tracks, history, n = 10) { const c = playCounts(history), m = new Map(); for (const t of tracks) { const x = c.get(t.key); if (x) m.set(t.artist, (m.get(t.artist) || 0) + x.n); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([artist, plays]) => ({ artist, plays })); }
// Deterministic daily shuffle (stable during a day, changes the next day)
function seeded(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function quickPicks(tracks, history, now = Date.now(), n = 12) {
  const c = playCounts(history); const rnd = seeded(Math.floor(now / DAY)); const top = topTracks(tracks, history, Math.ceil(n / 2) + 4);
  const stale = tracks.filter(t => !c.get(t.key) || now - c.get(t.key).last > 14 * DAY).map(t => [t, rnd()]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const out = [], seen = new Set(); const push = t => { if (t && !seen.has(t.id) && out.length < n) { seen.add(t.id); out.push(t); } };
  for (let i = 0; out.length < n && (i < top.length || i < stale.length); i++) { push(top[i]); push(stale[i]); }
  for (const t of tracks) push(t); return out;
}
export function forgottenFavorites(tracks, history, now = Date.now(), n = 12) {
  const c = playCounts(history);
  return tracks.filter(t => { const x = c.get(t.key); return (t.favorite || (x && x.n >= 3)) && (x ? now - x.last > 30 * DAY : now - (t.added || now) > 30 * DAY); })
    .sort((a, b) => (c.get(b.key)?.n || 0) - (c.get(a.key)?.n || 0)).slice(0, n);
}
export function dailyPlays(history, days = 30, now = Date.now()) {
  const out = []; const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) { const s = d0.getTime() - i * DAY; out.push({ day: s, plays: 0, secs: 0 }); }
  const first = out[0].day; for (const h of history) { if (h.t < first) continue; const i = Math.floor((h.t - first) / DAY); if (out[i]) { out[i].plays++; out[i].secs += h.p || 0; } }
  return out;
}
export function totalListening(history) { return history.reduce((a, h) => a + (h.p || 0), 0); }
export function fmtLong(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + s + 's'; }

/* ---------------- similar songs (radio, infinite autoplay) ---------------- */
// filter: all | popular (most played) | familiar (played before) | deep (rarely or never played)
export function similarTracks(seed, tracks, history, { n = 20, exclude = [], filter = 'all', userMoods } = {}) {
  if (!seed) return []; const c = playCounts(history); const ex = new Set([seed.id, ...exclude]); const sm = moodsOf(seed, userMoods);
  let pool = tracks.filter(t => !ex.has(t.id) && !t.broken);
  if (filter === 'popular') pool = pool.filter(t => (c.get(t.key)?.n || 0) >= 2);
  if (filter === 'familiar') pool = pool.filter(t => (c.get(t.key)?.n || 0) >= 1);
  if (filter === 'deep') pool = pool.filter(t => (c.get(t.key)?.n || 0) <= 1);
  const score = t => { let s = 0; if (t.artist === seed.artist && t.artist !== 'Unknown artist') s += 3; if (t.album === seed.album && t.album !== 'Unknown album') s += 2;
    if (t.genre && seed.genre && t.genre.toLowerCase() === seed.genre.toLowerCase()) s += 2; const tm = moodsOf(t, userMoods); for (const m of tm) if (sm.has(m)) s += .75;
    if (t.an && seed.an) s += 1 - Math.min(1, Math.abs(t.an.energy - seed.an.energy) * 2); if (filter === 'popular') s += Math.log2(1 + (c.get(t.key)?.n || 0)); return s; };
  return pool.map(t => [t, score(t), t.id]).sort((a, b) => b[1] - a[1] || String(a[2]).localeCompare(String(b[2]))).slice(0, n).map(x => x[0]);
}

/* ---------------- colour ---------------- */
// rgba: Uint8ClampedArray from a small canvas. Returns the most vivid common colour as #rrggbb, adjusted to stay readable on dark UI.
export function dominantColor(rgba) {
  const buckets = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue; const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (d < .08 || l < .08 || l > .95) continue; const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; const k = Math.floor(h / 20);
    const o = buckets.get(k) || { w: 0, h: 0, s: 0, l: 0 }; const w = s * (1 - Math.abs(l - .5)); o.w += w; o.h += h * w; o.s += s * w; o.l += l * w; buckets.set(k, o);
  }
  if (!buckets.size) return null; const best = [...buckets.values()].sort((a, b) => b.w - a.w)[0];
  const H = best.h / best.w, S = clamp(best.s / best.w, .35, .85), L = clamp(best.l / best.w, .52, .68);
  return hslHex(H, S, L);
}
export function hslHex(h, s, l) { const a = s * Math.min(l, 1 - l); const f = n => { const k = (n + h / 30) % 12; const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); }
// Text colour on an accent fill: whichever of white / near-black has the higher WCAG contrast ratio.
export function luminance(hex) { const n = parseInt(String(hex).slice(1), 16); const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * lin(n >> 16 & 255) + .7152 * lin(n >> 8 & 255) + .0722 * lin(n & 255); }
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
export function onColor(hex) { return contrast(hex, '#ffffff') >= contrast(hex, '#111014') ? '#ffffff' : '#111014'; }

/* ---------------- virtual list ---------------- */
export function virtualWindow(scrollTop, viewH, rowH, count, overscan = 8) {
  const start = Math.max(0, Math.floor(scrollTop / rowH) - overscan), end = Math.min(count, Math.ceil((scrollTop + viewH) / rowH) + overscan);
  return { start, end, top: start * rowH, bottom: Math.max(0, (count - end) * rowH) };
}

/* ---------------- backup ---------------- */
export function validateBackup(d) {
  const errors = []; if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, errors: ['not a JSON object'] };
  if (d.app !== 'LUMA TUNE') errors.push('missing app: "LUMA TUNE"'); if (d.v !== 4) errors.push('unsupported backup version');
  if (d.settings != null && (typeof d.settings !== 'object' || Array.isArray(d.settings))) errors.push('settings must be an object');
  if (d.playlists != null && (!Array.isArray(d.playlists) || d.playlists.some(p => !p || typeof p.id !== 'string' || !Array.isArray(p.keys || [])))) errors.push('playlists are malformed');
  if (d.history != null && (!Array.isArray(d.history) || d.history.some(h => !h || !(h.k || h.key) || !isFinite(+h.t)))) errors.push('history is malformed');
  if (d.favs != null && typeof d.favs !== 'object') errors.push('favs are malformed');
  if (d.extra != null && (typeof d.extra !== 'object' || (d.extra.pins && !Array.isArray(d.extra.pins)) || (d.extra.searches && !Array.isArray(d.extra.searches)))) errors.push('extra is malformed');
  if (JSON.stringify(d).length > 20e6) errors.push('file too large');
  return { ok: !errors.length, errors };
}

/* ---------------- ListenBrainz ---------------- */
export const LB_API = 'https://api.listenbrainz.org/1/';
export const shouldScrobble = (playedSec, duration) => duration > 30 && playedSec >= Math.min(240, duration / 2);
export function lbListen(tr, listenedAt) {
  const md = { artist_name: tr.artist || 'Unknown artist', track_name: tr.title || 'Unknown', additional_info: { media_player: 'LUMA TUNE', submission_client: 'LUMA TUNE', submission_client_version: APP_VERSION } };
  if (tr.album && tr.album !== 'Unknown album') md.release_name = tr.album; if (tr.duration) md.additional_info.duration_ms = Math.round(tr.duration * 1000);
  return listenedAt ? { listened_at: Math.floor(listenedAt / 1000), track_metadata: md } : { track_metadata: md };
}
export const lbBody = (type, listens) => ({ listen_type: type, payload: listens });

/* ---------------- deep links ---------------- */
export function parseDeepLink(hash) { const m = String(hash || '').match(/^#?song=([\w-]{1,80})$/); return m ? { song: m[1] } : null; }
