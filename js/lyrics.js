// LUMA TUNE v4.7.0 — word-by-word lyrics from several free online sources, translation and romanization.
// Pure logic + small network helpers (no DOM), so every parser and the source matching run in the Node unit tests.
//
// Sources, tried together and the best match picked (title + artist + duration, word timing preferred):
//   • Better Lyrics  api.betterlyrics.org   Apple-style TTML with word/syllable timing. No CORS → Android app only (native HTTP).
//   • NetEase Cloud Music  music.163.com    yrc word-level timing, tlyric (Chinese translation), romalrc (romaji). No CORS → app only.
//   • LRCLIB  lrclib.net                     line-synced LRC (sometimes Enhanced LRC with <mm:ss.xx> word tags). CORS → web + app.
// When only line timing exists the player estimates word timing per line and labels it ("line-synced").
// Translation: Google's free dictionary endpoint (clients5.google.com, CORS-enabled), MyMemory as fallback, or the user's own
// OpenAI-compatible AI provider (OpenRouter / OpenAI / custom) when they add a key. Romanization: on-device Hangul + kana,
// Google transliteration for kanji / Chinese.
import { lrcQuery, bareTitle, ttmlToLRC, blUrl } from './online.js';

const enc = encodeURIComponent;
const stamp = (s, br = '[]') => { s = Math.max(0, +s || 0); const m = Math.floor(s / 60), r = s - m * 60; return br[0] + String(m).padStart(2, '0') + ':' + r.toFixed(2).padStart(5, '0') + br[1]; };
export const LRC_LINE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const lrcT = (m, s, f) => Number(m) * 60 + Number(s) + (f ? Number(String(f).padEnd(3, '0')) / 1000 : 0);

/* ---------------- text matching ---------------- */
export const lnorm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const toks = s => lnorm(s).split(' ').filter(Boolean);
const overlap = (a, b) => { const A = new Set(toks(a)), B = toks(b); if (!A.size || !B.length) return 0; return B.filter(w => A.has(w)).length / Math.max(A.size, B.length); };
export function titleMatch(want, got) {
  const a = lnorm(bareTitle(want)) || lnorm(want), b = lnorm(bareTitle(got)) || lnorm(got); if (!a || !b) return 0;
  if (a === b) return 1; if (a.includes(b) || b.includes(a)) return .85; return overlap(a, b);
}
const ARTIST_SPLIT = /\s*(?:,|&|\/|;|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b|\band\b|\bvs\.?\b|、)\s*/i;
export function artistMatch(want, got) {
  const a = lnorm(want), b = lnorm(got); if (!a || !b) return .5; if (a === b) return 1; if (a.includes(b) || b.includes(a)) return .9;
  const A = String(want).split(ARTIST_SPLIT).map(lnorm).filter(Boolean), B = String(got).split(ARTIST_SPLIT).map(lnorm).filter(Boolean);
  if (A.some(x => B.includes(x))) return .85; return overlap(a, b);
}
const VERSION = /\b(remix|live|acoustic|cover|instrumental|karaoke|sped ?up|slowed|nightcore|demo|edit|version|mix)\b|伴奏|纯音乐/i;
// Score how well a lyrics candidate fits the song playing. -1 = rejected (a wrong song's lyrics are worse than none).
export function scoreCandidate(want, c) {
  if (!c || !c.text) return -1; const wd = +want.duration || 0, cd = +c.duration || 0;
  if (wd && cd && Math.abs(wd - cd) > 20) return -1;
  const tm = titleMatch(want.title, c.title); if (tm < .5) return -1;
  const hasArtist = want.artist && !/^(unknown artist|audius artist|internet archive)$/i.test(want.artist);
  const am = hasArtist ? artistMatch(want.artist, c.artist) : .6; if (hasArtist && c.artist && am < .34) return -1;
  let s = tm * 40 + am * 30;
  if (wd && cd) { const d = Math.abs(wd - cd); s += d <= 2 ? 20 : d <= 5 ? 12 : d <= 10 ? 5 : 0; } else s += 6;
  if (c.words) s += 15; else if (c.synced) s += 8;
  if (VERSION.test(c.title || '') && !VERSION.test(want.title || '')) s -= 15;
  return Math.round(s * 10) / 10;
}
export function rankCandidates(want, cands) {
  return (cands || []).map(c => ({ ...c, score: scoreCandidate(want, c) })).filter(c => c.score >= 0).sort((a, b) => b.score - a.score);
}
export const pickBest = (want, cands) => rankCandidates(want, cands)[0] || null;

/* ---------------- NetEase yrc / lrc ---------------- */
// Credit / copyright lines that NetEase puts at the top of its lyrics ("作词 : …", "制作人: …", "词版权管理方：…").
const CREDIT = /^\s*(?:作词|作詞|作曲|编曲|編曲|制作人|製作人|监制|監製|混音|母带|母帶|和声|和聲|吉他|贝斯|貝斯|鼓|弦乐|弦樂|录音|錄音|出品|发行|發行|策划|企划|统筹|OP|SP|词|曲|Lyrics?|Lyricist|Lyrics by|Music|Music by|Composer|Composed by|Arranger|Arranged by|Producer|Produced by|Mix(?:ing|ed)?(?: by)?|Master(?:ing|ed)?(?: by)?|Written by|Vocals?)\s*[:：]/i;
const COPY = /版权|版權|未经许可|未經許可|著作权|著作權/;
const junkLine = s => CREDIT.test(s) || COPY.test(s);
// yrc line: [startMs,durMs](wordStartMs,wordDurMs,0)word(…)word
export function parseYRC(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = /^\[(\d+),(\d+)\](.*)$/.exec(raw.trim()); if (!m) continue; const body = m[3];
    const tags = [...body.matchAll(/\((\d+),(\d+),-?\d+\)/g)]; if (!tags.length) continue; const words = [];
    tags.forEach((g, i) => { const s = g.index + g[0].length, e = i + 1 < tags.length ? tags[i + 1].index : body.length; const tx = body.slice(s, e); if (tx) words.push({ t: +g[1] / 1000, d: +g[2] / 1000, text: tx }); });
    const line = words.map(w => w.text).join('').replace(/\s+/g, ' ').trim(); if (!line || junkLine(line)) continue;
    out.push({ t: +m[1] / 1000, d: +m[2] / 1000, text: line, words });
  }
  return out.sort((a, b) => a.t - b.t);
}
// -> Enhanced LRC, so it is stored and parsed exactly like any other word-synced lyrics.
export function yrcToLRC(text) { return parseYRC(text).map(l => stamp(l.t) + l.words.map(w => stamp(w.t, '<>') + w.text).join('').replace(/\s+$/, '')).join('\n'); }
// NetEase line LRC: drop JSON credit lines ({"t":0,"c":[…]}), credit/copyright lines and empty stamps.
export function cleanLRC(text) {
  return String(text || '').split(/\r?\n/).filter(l => { const s = l.trim(); if (!s || s[0] === '{') return false; const body = s.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim(); return !(LRC_LINE.test(s) && (!body || junkLine(body))); }).join('\n');
}
// Line-time map of a translation / romanization LRC onto the lyric lines (within 0.6 s), '' where none.
export function lrcLines(text) { const out = []; for (const l of String(text || '').split(/\r?\n/)) { const all = [...l.matchAll(new RegExp(LRC_LINE.source, 'g'))]; if (!all.length) continue; const body = l.replace(new RegExp(LRC_LINE.source, 'g'), '').replace(/<[^>]*>/g, '').trim(); for (const m of all) out.push({ t: lrcT(m[1], m[2], m[3]), text: body }); } return out.sort((a, b) => a.t - b.t); }
export function alignByTime(lines, otherLRC, tol = .6) {
  const o = lrcLines(otherLRC).filter(x => x.text); return (lines || []).map(l => { let best = null, bd = tol + 1e-9; for (const x of o) { const d = Math.abs(x.t - l.t); if (d < bd) { bd = d; best = x; } } return best && best.text !== l.text ? best.text : ''; });
}
const hasWords = t => /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(t || '');
const isSynced = t => LRC_LINE.test(t || '');

/* ---------------- sources ---------------- */
export const NE_API = 'https://music.163.com';
export async function neteaseSearch(q, get, limit = 6) {
  const j = await get(`${NE_API}/api/cloudsearch/pc?s=${enc(q)}&type=1&limit=${limit}&offset=0`);
  return (j?.result?.songs || []).map(s => ({ id: s.id, title: s.name || '', artist: (s.ar || s.artists || []).map(a => a.name).join(', '), album: s.al?.name || '', duration: Math.round((s.dt || s.duration || 0) / 100) / 10 }));
}
export async function neteaseLyric(id, get) {
  const j = await get(`${NE_API}/api/song/lyric/v1?id=${enc(id)}&lv=0&tv=0&yv=0&rv=0&kv=0`);
  return { yrc: j?.yrc?.lyric || '', lrc: j?.lrc?.lyric || '', tlyric: j?.tlyric?.lyric || '', romalrc: j?.romalrc?.lyric || '' };
}
// get(url) -> parsed JSON (Capacitor native HTTP in the app). Returns candidates for the best few search hits.
export async function neteaseCandidates(tr, get, max = 3) {
  const q = lrcQuery(tr); if (!q.track || typeof get !== 'function') return [];
  const hits = await neteaseSearch([bareTitle(q.track) || q.track, q.artist].filter(Boolean).join(' '), get);
  const want = { title: q.track, artist: q.artist, duration: q.duration };
  const top = hits.map(h => ({ h, s: scoreCandidate(want, { ...h, text: 'x' }) })).filter(x => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, max);
  const out = [];
  for (const { h } of top) {
    try {
      const L = await neteaseLyric(h.id, get); const yrc = L.yrc ? yrcToLRC(L.yrc) : ''; const lrc = cleanLRC(L.lrc);
      const text = yrc && yrc.split('\n').length >= 3 ? yrc : lrc; if (!text || /纯音乐，请欣赏|純音樂/.test(L.lrc)) continue;
      out.push({ source: 'NetEase', id: 'ne' + h.id, title: h.title, artist: h.artist, album: h.album, duration: h.duration, text, synced: isSynced(text), words: hasWords(text), trans: cleanLRC(L.tlyric), transLang: 'zh', rom: cleanLRC(L.romalrc) });
    } catch { }
  }
  return out;
}
export async function lrclibCandidates(tr, f = fetch) {
  const q = lrcQuery(tr); if (!q.track) return []; const seen = new Set(), raw = [];
  const key = x => x.id != null ? 'i' + x.id : JSON.stringify([x.trackName || x.name, x.artistName, x.duration, (x.syncedLyrics || x.plainLyrics || '').length]);
  const add = l => (Array.isArray(l) ? l : [l]).forEach(x => { if (x && (x.syncedLyrics || x.plainLyrics || x.instrumental) && !seen.has(key(x))) { seen.add(key(x)); raw.push(x); } });
  const j = async u => { try { const r = await f(u); return r.ok ? await r.json() : null; } catch { return null; } };
  if (q.artist && q.duration) add(await j(`https://lrclib.net/api/get?track_name=${enc(q.track)}&artist_name=${enc(q.artist)}&duration=${q.duration}`));
  add(await j(`https://lrclib.net/api/search?track_name=${enc(q.track)}${q.artist ? '&artist_name=' + enc(q.artist) : ''}`) || []);
  const bare = bareTitle(q.track);
  if (raw.length < 2 && bare && bare !== q.track) add(await j(`https://lrclib.net/api/search?track_name=${enc(bare)}${q.artist ? '&artist_name=' + enc(q.artist) : ''}`) || []);
  if (!raw.length) add(await j(`https://lrclib.net/api/search?q=${enc([bare || q.track, q.artist].filter(Boolean).join(' '))}`) || []);
  return raw.filter(x => !x.instrumental && (x.syncedLyrics || x.plainLyrics)).slice(0, 12).map(x => {
    const text = x.syncedLyrics || x.plainLyrics; return { source: 'LRCLIB', id: 'lrclib' + (x.id ?? key(x)), title: x.trackName || x.name || q.track, artist: x.artistName || '', album: x.albumName || '', duration: +x.duration || 0, text, synced: !!x.syncedLyrics, words: hasWords(x.syncedLyrics) };
  });
}
export async function betterLyricsCandidates(tr, get) {
  const q = lrcQuery(tr); if (!q.track || !q.artist || typeof get !== 'function') return [];
  const j = await get(blUrl(tr)); const text = j && j.ttml ? ttmlToLRC(j.ttml) : ''; if (!text || text.split('\n').length < 3) return [];
  // Better Lyrics matches on title/artist/duration server-side; it returns the song it found, so it is scored as the requested one.
  return [{ source: 'Better Lyrics', id: 'bl:' + q.track + ':' + q.artist, title: q.track, artist: q.artist, duration: q.duration, text, synced: true, words: hasWords(text) }];
}
export const SOURCES = [
  { id: 'bl', name: 'Better Lyrics', native: true, run: (tr, o) => betterLyricsCandidates(tr, o.get) },
  { id: 'ne', name: 'NetEase', native: true, run: (tr, o) => neteaseCandidates(tr, o.get) },
  { id: 'lrclib', name: 'LRCLIB', native: false, run: (tr, o) => lrclibCandidates(tr, o.f) }];
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
// All candidates from every enabled source, ranked. onProgress(name, 'searching' | 'found' | 'none' | 'skipped' | 'error').
export async function lyricsCandidates(tr, { f = fetch, get = null, enabled = {}, onProgress = () => { }, ms = 14000 } = {}) {
  const q = lrcQuery(tr); const want = { title: q.track, artist: q.artist, duration: q.duration };
  const lists = await Promise.all(SOURCES.map(async s => {
    if (enabled[s.id] === false) { onProgress(s.name, 'off'); return []; }
    if (s.native && !get) { onProgress(s.name, 'skipped'); return []; }
    onProgress(s.name, 'searching');
    try { const l = await timeout(s.run(tr, { f, get }), ms); const ok = rankCandidates(want, l); onProgress(s.name, ok.length ? 'found' : 'none'); return l; } catch { onProgress(s.name, 'error'); return []; }
  }));
  const seen = new Set(); return rankCandidates(want, lists.flat().filter(c => { const k = c.source + '|' + c.text; if (seen.has(k)) return false; seen.add(k); return true; }));
}
export async function findLyrics(tr, opts = {}) { const all = await lyricsCandidates(tr, opts); return all[0] ? { ...all[0], all } : null; }

/* ---------------- translation ---------------- */
export const TRANSLATE_LANGS = [['en', 'English'], ['fil', 'Filipino'], ['ceb', 'Cebuano'], ['es', 'Español'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['ko', '한국어'], ['ja', '日本語'], ['zh-CN', '中文 (简体)'], ['zh-TW', '中文 (繁體)'], ['hi', 'हिन्दी'], ['ar', 'العربية'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['it', 'Italiano'], ['ru', 'Русский'], ['tr', 'Türkçe']];
export const GTX = 'https://clients5.google.com/translate_a';
const sameLang = (a, b) => { const n = x => String(x || '').toLowerCase().replace(/^tl$/, 'fil').split('-')[0]; return !!a && !!b && n(a) === n(b); };
export { sameLang };
// Groups line indexes so each request URL stays short (~1800 chars of text).
export function chunkLines(lines, max = 1800) { const out = []; let cur = [], n = 0; lines.forEach((l, i) => { const len = enc(l).length + 3; if (cur.length && n + len > max) { out.push(cur); cur = []; n = 0; } cur.push(i); n += len; }); if (cur.length) out.push(cur); return out; }
export function parseGtxT(j, count) { // [["trans","ko"],…] or ["trans"] or "trans"
  const arr = Array.isArray(j) ? j : [j]; const one = count === 1 && arr.length && !Array.isArray(arr[0]) ? [arr] : arr;
  return one.map(x => Array.isArray(x) ? { text: String(x[0] ?? ''), lang: x[1] || '' } : { text: String(x ?? ''), lang: '' });
}
export async function gtxTranslate(lines, tl, f = fetch) {
  const out = lines.map(() => ''), langs = new Map(); const idx = lines.map((l, i) => l.trim() ? i : -1).filter(i => i >= 0);
  for (const ch of chunkLines(idx.map(i => lines[i]))) {
    const ids = ch.map(k => idx[k]); const u = `${GTX}/t?client=dict-chrome-ex&sl=auto&tl=${enc(tl)}&` + ids.map(i => 'q=' + enc(lines[i])).join('&');
    const r = await f(u); if (!r.ok) throw new Error('Google ' + r.status); const res = parseGtxT(await r.json(), ids.length);
    ids.forEach((i, k) => { const x = res[k]; if (!x) return; out[i] = x.text; if (x.lang) langs.set(x.lang, (langs.get(x.lang) || 0) + 1); });
  }
  const src = [...langs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''; return { lines: out, src, by: 'Google' };
}
export async function myMemoryTranslate(lines, tl, sl, f = fetch) {
  const out = lines.map(() => ''); const pair = `${sl && sl !== 'auto' ? sl.split('-')[0] : 'en'}|${tl === 'fil' ? 'tl' : tl}`; let n = 0;
  for (let i = 0; i < lines.length; i++) { const l = lines[i].trim(); if (!l) continue; if (++n > 80) break;
    const r = await f(`https://api.mymemory.translated.net/get?q=${enc(l.slice(0, 450))}&langpair=${enc(pair)}`); if (!r.ok) throw new Error('MyMemory ' + r.status); const j = await r.json(); if (+j.responseStatus !== 200) throw new Error('MyMemory ' + j.responseStatus); out[i] = decodeHtml(j.responseData?.translatedText || ''); }
  return { lines: out, src: sl || '', by: 'MyMemory' };
}
const decodeHtml = s => String(s).replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// OpenAI-compatible chat completions (OpenRouter, OpenAI, Groq, local servers…). The key stays on the device.
export const AI_PRESETS = { openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' }, openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }, groq: { base: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' }, custom: { base: '', model: '' } };
export function aiBody(lines, langName, model) {
  return { model, temperature: .2, messages: [{ role: 'system', content: `You translate song lyrics line by line into ${langName}. Keep the meaning and the feeling, keep it singable and natural. Reply with ONLY a JSON array of strings with exactly ${lines.length} items in the same order. Use "" for empty lines.` }, { role: 'user', content: JSON.stringify(lines) }] };
}
export function parseAiArray(content, count) {
  const s = String(content || ''); const a = s.indexOf('['), b = s.lastIndexOf(']'); if (a < 0 || b <= a) throw new Error('AI reply had no list');
  const arr = JSON.parse(s.slice(a, b + 1)); if (!Array.isArray(arr)) throw new Error('AI reply had no list');
  const out = arr.map(x => String(x ?? '')); while (out.length < count) out.push(''); return out.slice(0, count);
}
export async function aiTranslate(lines, tl, ai, f = fetch) {
  if (!ai?.key || !ai?.base || !ai?.model) throw new Error('AI provider not set up'); const langName = (TRANSLATE_LANGS.find(x => x[0] === tl) || [tl, tl])[1];
  const r = await f(String(ai.base).replace(/\/+$/, '') + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ai.key, 'HTTP-Referer': 'https://jomarjohn00-collab.github.io/luma-tune/', 'X-Title': 'LUMA TUNE' }, body: JSON.stringify(aiBody(lines, langName, ai.model)) });
  if (!r.ok) throw new Error('AI ' + r.status); const j = await r.json(); return { lines: parseAiArray(j?.choices?.[0]?.message?.content, lines.length), src: '', by: 'AI · ' + ai.model };
}
export async function translateLyrics(lines, tl, { f = fetch, ai = null, prefer = 'free' } = {}) {
  if (prefer === 'ai' && ai?.key) { try { return await aiTranslate(lines, tl, ai, f); } catch (e) { if (!lines.length) throw e; } }
  try { return await gtxTranslate(lines, tl, f); } catch { }
  return myMemoryTranslate(lines, tl, guessLang(lines.join(' ')), f);
}

/* ---------------- romanization ---------------- */
export function detectScript(s) {
  const t = String(s || ''); const ko = (t.match(/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g) || []).length, kana = (t.match(/[\u3040-\u30ff]/g) || []).length, han = (t.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  if (ko && ko >= kana && ko >= han / 2) return 'ko'; if (kana) return 'ja'; if (han) return 'zh'; return null;
}
export function guessLang(s) { const sc = detectScript(s); if (sc) return sc === 'zh' ? 'zh-CN' : sc; if (/\b(ang|mga|ako|ikaw|mahal|kita|hindi|sa|ng)\b/i.test(s)) return 'tl'; if (/[áéíóúñ¿¡]/i.test(s)) return 'es'; return 'en'; }
// Hangul (Revised Romanization, with linking and ㄹㄹ → ll).
const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
const LINK = { 1: 'g', 2: 'kk', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b', 19: 's', 20: 'ss', 22: 'j', 23: 'ch', 24: 'k', 25: 't', 26: 'p', 27: '' }; // final moves to a silent ㅇ initial
export function romanizeHangul(s) {
  const ch = [...String(s || '')]; let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i].codePointAt(0); if (c < 0xac00 || c > 0xd7a3) { out += ch[i]; continue; }
    const v = c - 0xac00, cho = Math.floor(v / 588), jung = Math.floor(v % 588 / 28), jong = v % 28;
    const prev = i > 0 ? ch[i - 1].codePointAt(0) : 0, pj = prev >= 0xac00 && prev <= 0xd7a3 ? (prev - 0xac00) % 28 : -1;
    let ini = CHO[cho]; if (cho === 11 && pj > 0 && LINK[pj] != null) ini = LINK[pj]; if (cho === 5 && pj === 8) ini = 'l';
    const nx = i + 1 < ch.length ? ch[i + 1].codePointAt(0) : 0, nxHangul = nx >= 0xac00 && nx <= 0xd7a3, nxCho = nxHangul ? Math.floor((nx - 0xac00) / 588) : -1;
    const fin = jong && nxCho === 11 && LINK[jong] != null ? '' : JONG[jong];
    out += ini + JUNG[jung] + fin;
  }
  return out;
}
const KANA = { あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'wo', ん: 'n', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゔ: 'vu', ゎ: 'wa' };
const SMALL = { ゃ: 'ya', ゅ: 'yu', ょ: 'yo' };
export function romanizeKana(s) {
  const ch = [...String(s || '')].map(c => { const k = c.codePointAt(0); return k >= 0x30a1 && k <= 0x30f6 ? String.fromCodePoint(k - 0x60) : c; }); let out = '', dbl = false;
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i]; if (c === 'っ') { dbl = true; continue; } if (c === 'ー') { const m = /[aeiou]$/.exec(out); if (m) out += m[0]; continue; }
    let r = KANA[c]; if (r == null) { out += c === '　' ? ' ' : c; dbl = false; continue; }
    const nx = ch[i + 1]; if (nx && SMALL[nx] && /i$/.test(r)) { r = /^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) + SMALL[nx].slice(1) : r.slice(0, -1) + SMALL[nx]; i++; }
    if (dbl) { r = (r.startsWith('ch') ? 't' : r[0]) + r; dbl = false; } out += r;
  }
  return out;
}
// Cheap check so English lyrics are not sent to a translator just to learn they are already English.
const EN_WORDS = new Set('the you and i me my to a it in is of that on for your be we all love just with this do so no not oh baby what can when like know don\'t i\'m it\'s'.split(' '));
export function looksEnglish(text) { const w = String(text || '').toLowerCase().match(/[a-z']+/g) || []; if (w.length < 8 || /[^\x00-\x7f\u2018\u2019\u2014\u2026]/.test(text)) return false; return w.filter(x => EN_WORDS.has(x)).length / w.length >= .18; }
export const needsRoman = lines => !!detectScript((lines || []).join(' '));
export function romanizeLocal(line) { const sc = detectScript(line); if (sc === 'ko') return romanizeHangul(line); if (sc === 'ja' && !/[\u4e00-\u9fff]/.test(line)) return romanizeKana(line); return ''; }
const gtxRm = async (text, f) => { const r = await f(`${GTX}/single?client=dict-chrome-ex&sl=auto&tl=en&dt=rm&q=${enc(text)}`); if (!r.ok) throw new Error('Google ' + r.status); const j = await r.json(); return (j?.[0] || []).map(x => Array.isArray(x) ? x[3] : null).filter(x => typeof x === 'string').join(' '); };
export async function gtxRomanize(lines, f = fetch) { // Google transliteration (handles kanji and Chinese → pinyin)
  const out = lines.map(() => ''); const idx = lines.map((l, i) => detectScript(l) ? i : -1).filter(i => i >= 0);
  for (const ch of chunkLines(idx.map(i => lines[i]), 1500)) {
    const ids = ch.map(k => idx[k]); const src = ids.map(i => lines[i].replace(/\|/g, ' '));
    let parts = (await gtxRm(src.join('\n'), f)).split('\n');                        // newline-separated (works for Chinese / Korean)
    if (parts.length !== ids.length) parts = (await gtxRm(src.join(' | '), f)).split(/\s*\|\s*/); // Japanese sometimes drops newlines
    if (parts.length !== ids.length) parts = await Promise.all(src.slice(0, 60).map(l => gtxRm(l, f).catch(() => '')));
    ids.forEach((i, k) => { if (parts[k]) out[i] = parts[k].trim(); });
  }
  return out;
}
export async function romanizeLyrics(lines, f = fetch) {
  const local = lines.map(romanizeLocal); const missing = lines.some((l, i) => detectScript(l) && !local[i]);
  if (!missing) return { lines: local, by: 'LUMA' };
  try { const g = await gtxRomanize(lines, f); return { lines: lines.map((l, i) => local[i] || g[i] || ''), by: 'Google' }; } catch { return { lines: local, by: 'LUMA' }; }
}
export { stamp as lrcStamp };
