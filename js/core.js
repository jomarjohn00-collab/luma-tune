// Pure logic (no DOM) so it can be unit-tested in Node.
export const fmt = n => { if (!isFinite(n) || n < 0) return '0:00'; return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0'); };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- LRC (standard + Enhanced/A2 word timestamps) ---------- */
// Standard line:  [01:02.50]Hello world
// Enhanced (word-by-word) line: [01:02.50]<01:02.50>Hello <01:03.10>world
// Word timing is ONLY produced when the file really contains <mm:ss.xx> word tags.
const LINE_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const stamp = (m, s, f) => Number(m) * 60 + Number(s) + (f ? Number(String(f).padEnd(3, '0')) / 1000 : 0);
export function parseWords(body) {
  const tags = [...String(body).matchAll(WORD_RE)]; if (!tags.length) return null;
  const words = [];
  tags.forEach((m, i) => { const start = m.index + m[0].length, end = i + 1 < tags.length ? tags[i + 1].index : body.length; const text = body.slice(start, end); if (text.trim() || i + 1 < tags.length) words.push({ t: stamp(m[1], m[2], m[3]), text }); });
  return words.filter(w => w.text.length);
}
export function parseLRC(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const stamps = [...line.matchAll(LINE_RE)]; if (!stamps.length) continue;
    const body = line.replace(LINE_RE, ''); const words = parseWords(body); const lyric = body.replace(WORD_RE, '').replace(/\s+/g, ' ').trim();
    for (const m of stamps) { const l = { t: stamp(m[1], m[2], m[3]), text: lyric }; if (words) l.words = words.map(w => ({ t: w.t - (stamps.length > 1 ? stamp(stamps[0][1], stamps[0][2], stamps[0][3]) - l.t : 0), text: w.text })); out.push(l); }
  }
  return out.sort((a, b) => a.t - b.t);
}
const ts = (t, br = '[]') => { t = Math.max(0, t); const m = Math.floor(t / 60), s = (t - m * 60).toFixed(2).padStart(5, '0'); return `${br[0]}${String(m).padStart(2, '0')}:${s}${br[1]}`; };
export function toLRC(lines) {
  return lines.map(l => ts(l.t) + (l.words?.length ? l.words.map(w => ts(w.t, '<>') + w.text).join('') : l.text)).join('\n');
}
export function activeLine(lines, t) { let i = -1; for (let k = 0; k < lines.length; k++) { if (lines[k].t <= t + .15) i = k; else break; } return i; }
export function activeWord(line, t) { if (!line?.words?.length) return -1; let i = -1; for (let k = 0; k < line.words.length; k++) { if (line.words[k].t <= t + .05) i = k; else break; } return i; }
export const hasWordTiming = lines => Array.isArray(lines) && lines.some(l => l.words?.length);
// Manual correction helpers
export function shiftLRC(text, delta) { // shift every line + word timestamp by delta seconds (clamped at 0); metadata lines are kept
  return String(text || '').split(/\r?\n/).map(line => line.replace(LINE_RE, (_, m, s, f) => ts(stamp(m, s, f) + delta)).replace(WORD_RE, (_, m, s, f) => ts(stamp(m, s, f) + delta, '<>'))).join('\n');
}
export function plainLines(text) { // lyric text with all timestamps stripped (for tap-to-sync)
  return String(text || '').split(/\r?\n/).filter(l => !/^\[[a-z]+:/i.test(l.trim())).map(l => l.replace(LINE_RE, '').replace(WORD_RE, '').trim()).filter(Boolean);
}
export function stampLine(lines, i, t) { // lines: [{t?,text}] ; returns new array with line i set to time t (keeps order)
  return lines.map((l, k) => k === i ? { ...l, t: Math.max(0, +t), words: undefined } : l);
}

/* ---------- ID3 (v2.2/2.3/2.4 text + cover + genre + USLT lyrics, v1 fallback) ---------- */
const GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House'];
function decodeText(b, enc) {
  if (!b.length) return '';
  try {
    if (enc === 1) { const le = !(b[0] === 0xFE && b[1] === 0xFF); const body = (b[0] === 0xFF || b[0] === 0xFE) ? b.subarray(2) : b; return new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(body); }
    if (enc === 2) return new TextDecoder('utf-16be').decode(b);
    if (enc === 3) return new TextDecoder('utf-8').decode(b);
    return new TextDecoder('latin1').decode(b);
  } catch { return ''; }
}
export function parseID3(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); const tags = {};
  if (b.length > 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const ver = b[3]; const size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]; let p = 10; const end = Math.min(b.length, 10 + size);
    const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
    while (p + hdr <= end) {
      const id = String.fromCharCode(...b.subarray(p, p + idLen)); if (!/^[A-Z0-9]+$/.test(id)) break;
      let fs; if (ver === 2) fs = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5];
      else if (ver === 4) fs = (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7];
      else fs = ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
      const body = b.subarray(p + hdr, p + hdr + fs); p += hdr + fs; if (fs <= 0 || !body.length) continue;
      const map = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album', TYER: 'year', TYE: 'year', TDRC: 'year', TRCK: 'track', TRK: 'track', TCON: 'genre', TCO: 'genre' };
      if (map[id]) tags[map[id]] = decodeText(body.subarray(1), body[0]).replace(/\0/g, '').trim();
      if (map[id] === 'genre') { const raw = tags.genre, num = /^\((\d+)\)/.exec(raw) || /^(\d+)$/.exec(raw); tags.genre = raw.replace(/^\(\d+\)/, '').trim() || (num && GENRES[+num[1]]) || raw; }
      if ((id === 'USLT' || id === 'ULT') && !tags.lyrics && body.length > 5) { // unsynchronised lyrics: enc, lang(3), descriptor\0, text
        const enc = body[0]; let i = 4; if (enc === 1 || enc === 2) { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; } else { while (i < body.length && body[i] !== 0) i++; i++; }
        const txt = decodeText(body.subarray(i), enc).replace(/\0/g, '').trim(); if (txt) tags.lyrics = txt.slice(0, 200000);
      }
      else if ((id === 'APIC' || id === 'PIC') && !tags.cover) {
        const enc = body[0]; let i = 1, mime = 'image/jpeg';
        if (id === 'PIC') { i += 3; mime = 'image/' + String.fromCharCode(...body.subarray(1, 4)).toLowerCase().replace('jpg', 'jpeg'); }
        else { let j = i; while (j < body.length && body[j] !== 0) j++; mime = String.fromCharCode(...body.subarray(i, j)) || mime; i = j + 1; }
        i++; // picture type
        if (enc === 1 || enc === 2) { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; } else { while (i < body.length && body[i] !== 0) i++; i++; }
        if (i < body.length) tags.cover = { mime, data: body.slice(i) };
      }
    }
  } else if (b.length >= 128 && String.fromCharCode(...b.subarray(b.length - 128, b.length - 125)) === 'TAG') {
    const t = o => new TextDecoder('latin1').decode(b.subarray(b.length - 128 + o, b.length - 128 + o + 30)).replace(/\0.*$/, '').trim();
    Object.assign(tags, { title: t(3), artist: t(33), album: t(63) });
  }
  return tags;
}
export const titleFromFile = n => String(n).replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();

/* ---------- Voice / assistant intent parsing (English + Filipino/Taglish) ---------- */
export function parseCommand(raw) {
  const s = String(raw || '').toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^(hey |ok |okay )?luma[, ]+/, '').replace(/^(please |pakis?-?)/, '').trim(); let m;
  if (!s) return { type: 'none' };
  if (/^(help|what can you do|tulong|ano ang kaya mo)/.test(s)) return { type: 'help' };
  if (/^(pause|stop|ihinto|hinto|itigil)/.test(s)) return { type: 'pause' };
  if (/^(next|skip|susunod)/.test(s)) return { type: 'next' };
  if (/^(previous|back|prev|nakaraan|bumalik)/.test(s)) return { type: 'prev' };
  if (/^(unmute|i-unmute)/.test(s)) return { type: 'unmute' };
  if (/^(mute|i-mute|patahimikin)/.test(s)) return { type: 'mute' };
  if (/^(play|resume|tuloy|simulan|patugtugin)\s*(music|song|something|musika|kanta)?$/.test(s)) return { type: 'play' };
  if (/shuffle/.test(s)) return { type: 'shuffle', on: !/(off|disable|stop|patayin)/.test(s) };
  if (/repeat|ulitin/.test(s)) return { type: 'repeat' };
  if (/(full ?screen|buong screen).*(lyrics|liriko)|(lyrics|liriko).*(full ?screen|buong screen)/.test(s)) return { type: 'lyrics', fullscreen: true };
  if (/lyrics|liriko/.test(s)) return { type: 'lyrics' };
  if (/^(organi[sz]e|ayusin)\b.*(library|songs|music|kanta)?/.test(s)) return { type: 'organize' };
  if (/^(show|find|open|list|ipakita|hanapin)?\s*(my )?(favou?rites|liked songs|mga paborito|paborito)$/.test(s)) return { type: 'favorites' };
  if (/^(what('?s| is) (playing|this song)|now playing|explain|info|ano ang (tumutugtog|kantang ito))/.test(s)) return { type: 'info' };
  if (/(queue|pila)/.test(s)) return { type: 'queue' };
  if ((m = s.match(/(?:volume|lakas)\s*(?:to|at|sa)?\s*(\d{1,3})\s*%?/))) return { type: 'volume', value: clamp(+m[1], 0, 100) / 100 };
  if (/(volume up|louder|lakasan|turn it up)/.test(s)) return { type: 'volume-delta', delta: .1 };
  if (/(volume down|quieter|hinaan|lower|turn it down)/.test(s)) return { type: 'volume-delta', delta: -.1 };
  if ((m = s.match(/^(?:play|i-?play|patugtugin)\s+(?:the |ang )?playlist\s+(.+)$/))) return { type: 'play-playlist', name: m[1].trim() };
  if ((m = s.match(/^open (?:the )?playlist (.+)$/))) return { type: 'open-playlist', name: m[1].trim() };
  if ((m = s.match(/^(?:create|make|gawa|gumawa)\s+(?:a\s+|ng\s+)?playlist\s+(?:of|with|for|called|ng)?\s*(.+)$/))) return { type: 'make-playlist', query: m[1].trim() };
  if ((m = s.match(/^(?:recommend|suggest|irekomenda)\b\s*(.*)$/))) return { type: 'recommend', query: m[1].trim() };
  if ((m = s.match(/^(?:play|search(?: for)?|find|hanapin|patugtugin)\s+(.+)$/))) return { type: 'search', query: m[1].replace(/^(?:the song|song|music by|songs by|ang kantang)\s+/, '').trim(), autoplay: /^(play|patugtugin)/.test(s) };
  return { type: 'unknown', text: s };
}

/* ---------- Library helpers ---------- */
export function searchTracks(tracks, q) {
  const w = String(q || '').toLowerCase().split(/\s+/).filter(Boolean); if (!w.length) return tracks;
  return tracks.filter(t => { const h = `${t.title} ${t.artist} ${t.album}`.toLowerCase(); return w.every(x => h.includes(x)); });
}
export function topBy(history, tracks, key, n = 5) {
  const byId = new Map(tracks.map(t => [t.id, t])); const c = new Map();
  for (const h of history) { const t = byId.get(h.id); if (!t) continue; const k = key === 'track' ? t.id : (t[key] || 'Unknown'); c.set(k, (c.get(k) || 0) + 1); }
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ key: k, plays: v, track: key === 'track' ? byId.get(k) : null }));
}
export function recommend(tracks, history, n = 8) {
  const fav = topBy(history, tracks, 'artist', 3).map(x => x.key); const played = new Set(history.map(h => h.id));
  const score = t => (fav.includes(t.artist) ? 3 : 0) + (t.favorite ? 2 : 0) + (played.has(t.id) ? 0 : 1) + Math.random() * .5;
  return [...tracks].sort((a, b) => score(b) - score(a)).slice(0, n);
}
export function shuffleOrder(n, firstIdx) {
  const a = [...Array(n).keys()].filter(i => i !== firstIdx); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return firstIdx >= 0 ? [firstIdx, ...a] : a;
}
export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'Bass Boost': [7, 6, 4, 2, 0, 0, 0, 0, 0, 0], 'Treble Boost': [0, 0, 0, 0, 0, 1, 3, 5, 6, 7],
  Vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1], Rock: [5, 4, 2, 0, -1, -1, 1, 3, 4, 5], Pop: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2],
  Jazz: [3, 2, 1, 2, -2, -2, 0, 1, 2, 3], Electronic: [5, 4, 1, 0, -2, 2, 1, 2, 4, 5], Classical: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  Normal: [3, 2, 0, 0, 0, 0, 0, 0, 1, 2], Dance: [6, 5, 3, 0, 0, -2, 0, 2, 4, 5], 'Hip-Hop': [6, 5, 2, 3, -1, -1, 1, -1, 2, 3], Acoustic: [4, 3, 2, 1, 2, 2, 3, 3, 3, 2], 'Late Night': [3, 3, 2, 1, 0, -1, -1, 0, 1, 1]
};
export const ACCENTS = ['#d4d4d8', '#8b5cf6', '#3b82f6', '#ef4444', '#22c55e', '#ec4899', '#f97316', '#14b8a6']; // v4.3: silver first (Black Liquid Glass default)

/* ---------- V4: queue editing ---------- */
export function moveItem(arr, from, to) { const a = [...arr]; if (from < 0 || from >= a.length) return a; to = clamp(to, 0, a.length - 1); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; }
export function queueMove(queue, qi, from, to) { // keeps the currently playing item selected after a drag
  const q = moveItem(queue, from, to); const curItem = queue[qi]; return { queue: q, qi: curItem ? q.indexOf(curItem) : qi };
}

/* ---------- V4: file sniffing (reject corrupted / mislabelled files before decoding) ---------- */
export function sniffAudio(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []); if (b.length < 4) return null;
  const str = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  if (str(0, 3) === 'ID3') return 'mp3';
  if (str(0, 4) === 'RIFF' && b.length >= 12 && str(8, 4) === 'WAVE') return 'wav';
  if (str(0, 4) === 'fLaC') return 'flac';
  if (str(0, 4) === 'OggS') return 'ogg';
  if (b.length >= 8 && str(4, 4) === 'ftyp') return 'm4a';
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return 'webm';
  if (b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) return 'aac'; // ADTS
  if (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0 && ((b[1] >> 1) & 3) !== 0 && ((b[2] >> 4) & 0xF) !== 0xF && ((b[2] >> 2) & 3) !== 3) return 'mp3'; // MPEG frame sync with valid layer/bitrate/samplerate
  return null;
}

/* ---------- V4: statistics ---------- */
export function statsSummary(history, tracks, now = Date.now()) {
  const byId = new Map(tracks.map(t => [t.id, t])), byKey = new Map(tracks.map(t => [t.key, t])); const DAY = 864e5;
  const hourly = Array(24).fill(0), weekday = Array(7).fill(0), days = new Set(); let secs = 0, secs7 = 0, secs30 = 0; const albums = new Map(), artists = new Set();
  for (const h of history) {
    const t = byId.get(h.id) || byKey.get(h.key); const d = new Date(h.t); const s = h.p != null ? h.p : (t?.duration || 0);
    secs += s; if (now - h.t < 7 * DAY) secs7 += s; if (now - h.t < 30 * DAY) secs30 += s;
    hourly[d.getHours()]++; weekday[d.getDay()]++; days.add(d.toDateString());
    if (t) { artists.add(t.artist); const k = `${t.album}\u0000${t.artist}`; albums.set(k, (albums.get(k) || 0) + 1); }
  }
  let streak = 0; for (let d = new Date(now); days.has(d.toDateString()); d = new Date(d.getTime() - DAY)) streak++;
  const topAlbums = [...albums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, plays]) => { const [album, artist] = k.split('\u0000'); return { album, artist, plays }; });
  const peakHour = history.length ? hourly.indexOf(Math.max(...hourly)) : null;
  return { plays: history.length, minutes: Math.round(secs / 60), minutes7: Math.round(secs7 / 60), minutes30: Math.round(secs30 / 60), activeDays: days.size, streak, hourly, weekday, peakHour, topAlbums, uniqueArtists: artists.size, skips: history.filter(h => h.skip).length };
}

/* ---------- V4: cloud sync conflict resolution (per-key last-writer-wins + tombstones) ---------- */
// Payload v4: { v:4, settings:{k:v}, settingsTs:{k:ms}, playlists:[{id,name,keys,updated,deleted?}], favs:{key:{on,t}}, lyrics:{key:{text,t}}, history:[{k,t,p?}] }
export function normalizePayload(d) {
  d = d || {}; const out = { v: 4, settings: { ...(d.settings || {}) }, settingsTs: { ...(d.settingsTs || {}) }, playlists: (d.playlists || []).map(p => ({ updated: 0, ...p })), favs: {}, lyrics: {}, history: [] };
  if (Array.isArray(d.favs)) d.favs.forEach(k => out.favs[k] = { on: true, t: 0 }); else Object.entries(d.favs || {}).forEach(([k, v]) => out.favs[k] = typeof v === 'object' ? { on: !!v.on, t: +v.t || 0 } : { on: !!v, t: 0 });
  Object.entries(d.lyrics || {}).forEach(([k, v]) => out.lyrics[k] = typeof v === 'string' ? { text: v, t: 0 } : { text: String(v?.text || ''), t: +v?.t || 0 });
  out.history = (d.history || []).map(h => ({ k: h.k ?? h.key, t: +h.t, ...(h.p != null ? { p: h.p } : {}) })).filter(h => h.k && isFinite(h.t));
  return out;
}
export function mergeSync(localRaw, remoteRaw, historyCap = 1000) {
  const L = normalizePayload(localRaw), R = normalizePayload(remoteRaw); const conflicts = [];
  const settings = { ...L.settings }, settingsTs = { ...L.settingsTs };
  for (const k of Object.keys(R.settings)) { const lt = L.settingsTs[k] || 0, rt = R.settingsTs[k] || 0; if (!(k in L.settings) || rt > lt) { if (k in L.settings && JSON.stringify(L.settings[k]) !== JSON.stringify(R.settings[k])) conflicts.push('settings.' + k); settings[k] = R.settings[k]; settingsTs[k] = rt; } }
  const pl = new Map(L.playlists.map(p => [p.id, p]));
  for (const p of R.playlists) { const l = pl.get(p.id); if (!l || (p.updated || 0) > (l.updated || 0)) { if (l && JSON.stringify(l) !== JSON.stringify(p)) conflicts.push('playlist.' + p.id); pl.set(p.id, p); } }
  const favs = { ...L.favs }; for (const [k, v] of Object.entries(R.favs)) if (!favs[k] || v.t > favs[k].t) favs[k] = v;
  const lyrics = { ...L.lyrics }; for (const [k, v] of Object.entries(R.lyrics)) if (!lyrics[k] || v.t > lyrics[k].t || (!lyrics[k].text && v.text)) lyrics[k] = v;
  const seen = new Set(); const history = [...L.history, ...R.history].filter(h => { const id = h.k + '@' + h.t; if (seen.has(id)) return false; seen.add(id); return true; }).sort((a, b) => a.t - b.t).slice(-historyCap);
  return { v: 4, settings, settingsTs, playlists: [...pl.values()], favs, lyrics, history, conflicts };
}

/* ---------- V4: validation helpers (mirrored server-side in schema.sql) ---------- */
export const isHexColor = v => /^#[0-9a-f]{6}$/i.test(String(v || ''));
export const isVersion = v => /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:[-+][0-9A-Za-z.-]{1,20})?$/.test(String(v || ''));
export const isHttpsUrl = v => { try { return new URL(v).protocol === 'https:'; } catch { return false; } };
export const semitoneRatio = st => Math.pow(2, clamp(+st || 0, -24, 24) / 12);

/* ---------- v4.7: audio stream info for the Details sheet (codec, bitrate, sample rate, channels) from the first bytes of a file ---------- */
const MP3_BR = { '1-3': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], '1-2': [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], '1-1': [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], '2-3': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], '2-1': [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256] };
const MP3_SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
export function audioInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []); const kind = sniffAudio(b); const str = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  const le32 = o => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0, le16 = o => b[o] | b[o + 1] << 8, be32 = o => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const find = (s, from = 0) => { outer: for (let i = from; i + s.length <= b.length; i++) { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) continue outer; return i; } return -1; };
  if (kind === 'wav') { const f = find('fmt '); if (f < 0) return { codec: 'WAV' }; const fmt = le16(f + 8); return { codec: fmt === 3 ? 'WAV (float)' : fmt === 1 ? 'WAV (PCM)' : 'WAV', channels: le16(f + 10), sampleRate: le32(f + 12), bitrate: Math.round(le32(f + 16) * 8 / 1000), bits: le16(f + 22) }; }
  if (kind === 'flac') { if (b.length < 26) return { codec: 'FLAC' }; const o = 8; const sr = (b[o + 10] << 12) | (b[o + 11] << 4) | (b[o + 12] >> 4); return { codec: 'FLAC', sampleRate: sr, channels: ((b[o + 12] >> 1) & 7) + 1, bits: (((b[o + 12] & 1) << 4) | (b[o + 13] >> 4)) + 1 }; }
  if (kind === 'ogg') { const op = find('OpusHead'); if (op >= 0) return { codec: 'Opus', channels: b[op + 9], sampleRate: 48000, inputRate: le32(op + 12) }; const vb = find('\x01vorbis'); if (vb >= 0) { const nom = le32(vb + 20); return { codec: 'Vorbis', channels: b[vb + 11], sampleRate: le32(vb + 12), bitrate: nom && nom < 2e6 ? Math.round(nom / 1000) : null }; } return { codec: 'Ogg' }; }
  if (kind === 'm4a') { const a = find('mp4a'), l = find('alac'); const i = a >= 0 ? a : l; if (i < 0) return { codec: 'AAC' }; return { codec: a >= 0 ? 'AAC' : 'ALAC', channels: (b[i + 20] << 8) | b[i + 21], sampleRate: be32(i + 28) >>> 16 }; }
  if (kind === 'mp3' || kind === 'aac') {
    let p = 0; if (str(0, 3) === 'ID3' && b.length > 10) p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
    for (; p + 4 <= b.length; p++) {
      if (b[p] !== 0xFF || (b[p + 1] & 0xE0) !== 0xE0) continue; const ver = (b[p + 1] >> 3) & 3, lay = (b[p + 1] >> 1) & 3, bri = b[p + 2] >> 4, sri = (b[p + 2] >> 2) & 3;
      if (ver === 1 || lay === 0 || bri === 0 || bri === 15 || sri === 3) { if (kind === 'aac' && (b[p + 1] & 0xF6) === 0xF0) { const sf = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][(b[p + 2] >> 2) & 15]; return { codec: 'AAC (ADTS)', sampleRate: sf || null, channels: ((b[p + 2] & 1) << 2) | (b[p + 3] >> 6) }; } continue; }
      const layer = 4 - lay, v = ver === 3 ? 1 : 2; const table = MP3_BR[v + '-' + (v === 1 ? layer : layer === 1 ? 1 : 3)]; const sr = MP3_SR[ver][sri];
      const vbr = find('Xing', p) >= 0 && find('Xing', p) < p + 64 || find('VBRI', p) >= 0 && find('VBRI', p) < p + 64;
      return { codec: layer === 3 ? 'MP3' : 'MPEG Layer ' + layer, sampleRate: sr, channels: (b[p + 3] >> 6) === 3 ? 1 : 2, bitrate: table[bri], vbr: !!vbr };
    }
    return { codec: kind === 'aac' ? 'AAC' : 'MP3' };
  }
  if (kind === 'webm') return { codec: find('A_OPUS') >= 0 ? 'Opus (WebM)' : 'WebM' };
  return {};
}
