import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as c from '../js/core.js';
test('LRC parse + roundtrip', () => {
  const l = c.parseLRC('[00:12.50]Hello\n[01:02.5][00:03]Multi\n[ar:x]\njunk');
  assert.deepEqual(l.map(x => x.text), ['Multi', 'Hello', 'Multi']); assert.equal(l[1].t, 12.5); assert.equal(l[2].t, 62.5);
  assert.equal(c.parseLRC(c.toLRC(l)).length, 3);
});
test('activeLine', () => { const l = c.parseLRC('[00:01.00]a\n[00:05.00]b'); assert.equal(c.activeLine(l, 0), -1); assert.equal(c.activeLine(l, 2), 0); assert.equal(c.activeLine(l, 9), 1); });
function frame(id, body) { const n = body.length; return [...Buffer.from(id), (n >> 24) & 127, (n >> 16) & 255, (n >> 8) & 255, n & 255, 0, 0, ...body]; }
test('ID3v2.3 tags + cover', () => {
  const txt = s => [0, ...Buffer.from(s, 'latin1')];
  const apic = [0, ...Buffer.from('image/png'), 0, 3, 0, 1, 2, 3, 4];
  const frames = [...frame('TIT2', txt('Song')), ...frame('TPE1', txt('Artist')), ...frame('TALB', txt('Album')), ...frame('APIC', apic)];
  const n = frames.length; const buf = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, ...frames]);
  const t = c.parseID3(buf); assert.equal(t.title, 'Song'); assert.equal(t.artist, 'Artist'); assert.equal(t.album, 'Album');
  assert.equal(t.cover.mime, 'image/png'); assert.deepEqual([...t.cover.data], [1, 2, 3, 4]);
});
test('ID3 garbage does not throw', () => { assert.deepEqual(c.parseID3(new Uint8Array([1, 2, 3])), {}); assert.doesNotThrow(() => c.parseID3(new Uint8Array(200).fill(255))); });
test('voice commands', () => {
  const p = c.parseCommand;
  assert.equal(p('Pause').type, 'pause'); assert.equal(p('next song').type, 'next'); assert.equal(p('play').type, 'play');
  assert.deepEqual(p('play Like That'), { type: 'search', query: 'like that', autoplay: true });
  assert.equal(p('set volume to 40').value, .4); assert.equal(p('shuffle off').on, false);
  assert.equal(p('open playlist Chill').name, 'chill'); assert.equal(p('create playlist of rosé').type, 'make-playlist');
  assert.equal(p('open lyrics').type, 'lyrics'); assert.equal(p('blah').type, 'unknown');
});
test('search / stats / recommend / shuffle', () => {
  const T = [{ id: 1, title: 'Like That', artist: 'Doja', album: 'X' }, { id: 2, title: 'APT', artist: 'Rose', album: 'Y' }];
  assert.equal(c.searchTracks(T, 'doja like').length, 1); assert.equal(c.searchTracks(T, '').length, 2);
  const h = [{ id: 2 }, { id: 2 }, { id: 1 }]; assert.equal(c.topBy(h, T, 'artist')[0].key, 'Rose'); assert.equal(c.recommend(T, h, 1).length, 1);
  const o = c.shuffleOrder(10, 3); assert.equal(o[0], 3); assert.equal(new Set(o).size, 10);
});
test('presets cover 10 bands', () => { for (const v of Object.values(c.EQ_PRESETS)) assert.equal(v.length, 10); });

/* ===================== V4 ===================== */

test('V4 enhanced LRC: word timestamps parsed only when present', () => {
  const l = c.parseLRC('[00:01.00]<00:01.00>Hel<00:01.40>lo <00:02.00>world\n[00:03.00]plain line');
  assert.equal(l.length, 2); assert.equal(l[0].text, 'Hello world'); assert.deepEqual(l[0].words.map(w => w.t), [1, 1.4, 2]);
  assert.equal(l[1].words, undefined); assert.equal(c.hasWordTiming(l), true); assert.equal(c.hasWordTiming(c.parseLRC('[00:01]a\n[00:02]b')), false);
  assert.equal(c.activeWord(l[0], 0.5), -1); assert.equal(c.activeWord(l[0], 1.5), 1); assert.equal(c.activeWord(l[0], 9), 2); assert.equal(c.activeWord(l[1], 3.5), -1);
  assert.equal(c.toLRC(l), '[00:01.00]<00:01.00>Hel<00:01.40>lo <00:02.00>world\n[00:03.00]plain line'); // round trip keeps word tags
});
test('V4 lyrics manual correction: shift / plainLines / stampLine', () => {
  assert.equal(c.shiftLRC('[ar:Artist]\n[00:01.00]<00:01.00>a <00:01.50>b', 0.25), '[ar:Artist]\n[00:01.25]<00:01.25>a <00:01.75>b');
  assert.equal(c.shiftLRC('[00:00.20]x', -1), '[00:00.00]x'); // clamped at zero
  assert.equal(c.shiftLRC('[01:59.90]x', 0.2), '[02:00.10]x');
  assert.deepEqual(c.plainLines('[ti:T]\n[00:01.00]one\n\ntwo\n[00:03]<00:03.00>three'), ['one', 'two', 'three']);
  const s = c.stampLine([{ t: 0, text: 'a' }, { t: 0, text: 'b' }], 1, 4.2); assert.equal(s[1].t, 4.2); assert.equal(s[0].t, 0);
});
test('V4 voice/assistant intents (English + Filipino)', () => {
  const p = c.parseCommand;
  assert.deepEqual(p('play playlist Chill'), { type: 'play-playlist', name: 'chill' }); assert.equal(p('i-play ang playlist Road Trip').name, 'road trip');
  assert.equal(p('show my favorites').type, 'favorites'); assert.equal(p('find favorites').type, 'favorites'); assert.equal(p('mga paborito').type, 'favorites');
  assert.equal(p('organize my library').type, 'organize'); assert.equal(p('ayusin ang library').type, 'organize');
  assert.equal(p('what is playing').type, 'info'); assert.equal(p('help').type, 'help'); assert.equal(p('mute').type, 'mute'); assert.equal(p('unmute').type, 'unmute');
  assert.equal(p('volume 30%').value, .3); assert.equal(p('hinaan').delta, -.1); assert.equal(p('ihinto').type, 'pause'); assert.equal(p('susunod').type, 'next');
  assert.equal(p('open lyrics full screen').fullscreen, true); assert.equal(p('Hey LUMA, pause').type, 'pause');
  assert.deepEqual(p('patugtugin ang kantang APT'), { type: 'search', query: 'apt', autoplay: true });
  assert.equal(p('find Doja').type, 'search'); // "find <x>" is still a search
});
test('V4 queue drag-and-drop keeps the current track', () => {
  assert.deepEqual(c.moveItem([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]); assert.deepEqual(c.moveItem([1, 2, 3], 2, 99), [1, 2, 3]); assert.deepEqual(c.moveItem([1, 2, 3], 2, 0), [3, 1, 2]);
  const q = ['a', 'b', 'c', 'd']; let r = c.queueMove(q, 1, 1, 3); assert.deepEqual(r.queue, ['a', 'c', 'd', 'b']); assert.equal(r.queue[r.qi], 'b');
  r = c.queueMove(q, 2, 0, 3); assert.equal(r.queue[r.qi], 'c'); assert.equal(r.qi, 1);
});
test('V4 sniffAudio rejects corrupted / mislabelled files', () => {
  const b = (...x) => new Uint8Array(x); const str = s => new Uint8Array([...Buffer.from(s)]);
  assert.equal(c.sniffAudio(str('ID3\x03\x00')), 'mp3'); assert.equal(c.sniffAudio(str('RIFF\0\0\0\0WAVEfmt ')), 'wav'); assert.equal(c.sniffAudio(str('fLaC\0\0\0\0')), 'flac');
  assert.equal(c.sniffAudio(str('OggS\0\0')), 'ogg'); assert.equal(c.sniffAudio(str('\0\0\0\x20ftypM4A ')), 'm4a'); assert.equal(c.sniffAudio(b(0xFF, 0xFB, 0x90, 0x64)), 'mp3'); assert.equal(c.sniffAudio(b(0xFF, 0xF1, 0x50, 0x80)), 'aac');
  assert.equal(c.sniffAudio(b(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A)), null); assert.equal(c.sniffAudio(str('hello world')), null); assert.equal(c.sniffAudio(b(1, 2)), null); assert.equal(c.sniffAudio(b(0xFF, 0xFB, 0xF0, 0x00)), null); // bad bitrate index
});
test('V4 statistics summary', () => {
  const T = [{ id: 1, key: 'a', title: 'A', artist: 'X', album: 'Al', duration: 120 }, { id: 2, key: 'b', title: 'B', artist: 'Y', album: 'Bl', duration: 60 }];
  const now = new Date(2026, 0, 10, 12).getTime(), D = 864e5; const H = [{ id: 1, t: now - 1000, p: 120 }, { id: 1, t: now - D, p: 60 }, { id: 2, t: now - 2 * D }, { id: 2, t: now - 40 * D, p: 10, skip: 1 }];
  const s = c.statsSummary(H, T, now); assert.equal(s.plays, 4); assert.equal(s.minutes, Math.round((120 + 60 + 60 + 10) / 60)); assert.equal(s.minutes7, 4); assert.equal(s.streak, 3); assert.equal(s.activeDays, 4);
  assert.equal(s.hourly.reduce((a, b) => a + b), 4); assert.equal(s.topAlbums[0].plays, 2); assert.equal(s.uniqueArtists, 2); assert.equal(s.skips, 1); assert.equal(c.statsSummary([], T).peakHour, null);
});
test('V4 cloud sync merge: per-key last-writer-wins, tombstones, V3 payloads', () => {
  const L = { settings: { accent: '#111111', vol: .5 }, settingsTs: { accent: 10, vol: 50 }, playlists: [{ id: 'p1', name: 'Local', keys: ['a'], updated: 100 }, { id: 'p2', name: 'Gone', keys: [], updated: 5 }], favs: { a: { on: true, t: 10 } }, lyrics: { a: { text: 'L', t: 10 } }, history: [{ k: 'a', t: 1 }, { k: 'b', t: 3 }] };
  const R = { settings: { accent: '#222222', vol: .9, theme: 'light' }, settingsTs: { accent: 20, vol: 40, theme: 30 }, playlists: [{ id: 'p1', name: 'Remote', keys: ['b'], updated: 90 }, { id: 'p2', deleted: true, updated: 9 }, { id: 'p3', name: 'New', keys: [], updated: 1 }], favs: { a: { on: false, t: 20 }, b: { on: true, t: 1 } }, lyrics: { a: { text: 'R', t: 5 } }, history: [{ k: 'b', t: 3 }, { k: 'c', t: 2 }] };
  const m = c.mergeSync(L, R);
  assert.equal(m.settings.accent, '#222222'); assert.equal(m.settings.vol, .5); assert.equal(m.settings.theme, 'light'); assert.ok(m.conflicts.includes('settings.accent'));
  assert.equal(m.playlists.find(p => p.id === 'p1').name, 'Local'); assert.equal(m.playlists.find(p => p.id === 'p2').deleted, true); assert.ok(m.playlists.find(p => p.id === 'p3'));
  assert.equal(m.favs.a.on, false); assert.equal(m.favs.b.on, true); assert.equal(m.lyrics.a.text, 'L'); assert.deepEqual(m.history.map(h => h.k + h.t), ['a1', 'c2', 'b3']);
  assert.deepEqual(c.mergeSync(m, m).playlists.length, m.playlists.length); // idempotent
  const v3 = c.normalizePayload({ v: 3, favs: ['x'], lyrics: { x: '[00:01]hi' }, history: [{ k: 'x', t: 5 }], playlists: [{ id: 'q', name: 'Q', keys: ['x'] }] });
  assert.deepEqual(v3.favs.x, { on: true, t: 0 }); assert.equal(v3.lyrics.x.text, '[00:01]hi'); assert.equal(v3.playlists[0].updated, 0);
  assert.equal(c.mergeSync({}, {}, 10).history.length, 0); assert.equal(c.mergeSync({ history: Array.from({ length: 30 }, (_, i) => ({ k: 'a', t: i })) }, {}, 10).history.length, 10);
});
test('V4 validators mirror the database rules', () => {
  assert.ok(c.isHexColor('#8b5cf6')); assert.ok(!c.isHexColor('purple')); assert.ok(c.isVersion('4.0.0')); assert.ok(c.isVersion('4.0.1-beta.1')); assert.ok(!c.isVersion('v4'));
  assert.ok(c.isHttpsUrl('https://music.youtube.com')); assert.ok(!c.isHttpsUrl('javascript:alert(1)')); assert.ok(!c.isHttpsUrl('http://x.y'));
  assert.equal(c.semitoneRatio(12), 2); assert.ok(Math.abs(c.semitoneRatio(-12) - .5) < 1e-12); assert.equal(c.semitoneRatio(99), 4);
});
test('V4 i18n: Filipino with English fallback', async () => {
  const i = await import('../js/i18n.js'); i.setLang('fil'); assert.equal(i.t('explore'), 'Tuklasin'); assert.equal(i.t('songsReady', { n: 3 }), '3 kanta ang handang patugtugin, kahit offline.');
  assert.equal(i.t('nonexistent_key'), 'nonexistent_key'); i.setLang('xx'); assert.equal(i.getLang(), 'en'); assert.equal(i.t('explore'), 'Explore');
  const missing = i.dictKeys('en').filter(k => !i.dictKeys('fil').includes(k)); assert.deepEqual(missing, [], 'every English key has a Filipino translation');
});

/* ---- TRUE pitch shift (phase vocoder) verified numerically ---- */
await import('../js/pitch-worklet.js'); const Pitch = globalThis.LumaPitchCore; const SR = 48000;
function shift(st, signal, frame = 2048) { const p = new Pitch(SR, frame, 4); p.ratio = Math.pow(2, st / 12); const y = new Float32Array(signal.length); for (let o = 0; o < signal.length; o += 128) p.process(signal.subarray(o, o + 128), y.subarray(o, o + 128)); return y; }
const sine = (f, n, a = .5) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * f * i / SR));
function peaks(y, count = 1) { const N = 8192, s = y.subarray(y.length - N); const p = new Pitch(SR, N, 4); for (let i = 0; i < N; i++) { p.re[i] = s[i] * p.win[i]; p.im[i] = 0; } p.fft(-1); const m = k => Math.hypot(p.re[k], p.im[k]); const out = [];
  for (let k = 2; k < N / 2 - 1; k++) if (m(k) > m(k - 1) && m(k) >= m(k + 1)) { const a = m(k - 1), b = m(k), cc = m(k + 1); out.push({ f: (k + .5 * (a - cc) / (a - 2 * b + cc)) * SR / N, m: b }); }
  return out.sort((a, b) => b.m - a.m).slice(0, count).map(x => x.f).sort((a, b) => a - b); }
const rms = (y, from, to) => { let s = 0; for (let i = from; i < to; i++) s += y[i] * y[i]; return Math.sqrt(s / (to - from)); };
test('V4 pitch shift: 440 Hz sine moves to the exact target frequency (within 0.5%)', () => {
  for (const st of [12, 7, 3, 1, -5, -12]) { const exp = 440 * Math.pow(2, st / 12); const [f] = peaks(shift(st, sine(440, SR))); assert.ok(Math.abs(f - exp) / exp < .005, `${st} st: expected ${exp.toFixed(1)} Hz, got ${f.toFixed(1)} Hz`); }
});
test('V4 pitch shift: level preserved (within 1.5 dB) and stable', () => {
  for (const st of [12, 7, -5, -12]) { const y = shift(st, sine(440, SR)); const r = rms(y, SR / 2, SR), inR = .5 / Math.SQRT2; const db = 20 * Math.log10(r / inR); assert.ok(Math.abs(db) < 1.5, `${st} st level ${db.toFixed(2)} dB`);
    const a = rms(y, SR / 2, SR * .75), b = rms(y, SR * .75, SR); assert.ok(Math.abs(20 * Math.log10(a / b)) < .5, 'no amplitude wobble'); }
});
test('V4 pitch shift does NOT change speed/duration (tone burst keeps its length and timing)', () => {
  const n = SR, x = new Float32Array(n); for (let i = SR * .2; i < SR * .45; i++) x[i] = .5 * Math.sin(2 * Math.PI * 440 * i / SR); // 250 ms burst at 200 ms
  const latency = 2048 - 512; for (const st of [7, -7]) { const y = shift(st, x); assert.equal(y.length, x.length);
    const env = []; for (let o = 0; o + 480 <= n; o += 480) env.push(rms(y, o, o + 480)); const on = env.map(v => v > .15); const first = on.indexOf(true) * 480, last = on.lastIndexOf(true) * 480;
    const dur = (last - first + 480) / SR; assert.ok(Math.abs(dur - .25) < .03, `${st} st burst length ${dur.toFixed(3)} s (expected 0.25 s)`);
    assert.ok(Math.abs((first - latency) / SR - .2) < .03, `${st} st onset ${((first - latency) / SR).toFixed(3)} s after latency compensation`); }
});
test('V4 pitch shift handles chords (two tones keep their interval)', () => {
  const x = sine(300, SR, .3).map((v, i) => v + .3 * Math.sin(2 * Math.PI * 450 * i / SR)); const [a, b] = peaks(shift(4, x), 2); const r = Math.pow(2, 4 / 12);
  assert.ok(Math.abs(a - 300 * r) < 3 && Math.abs(b - 450 * r) < 3, `got ${a.toFixed(1)} / ${b.toFixed(1)}`);
});
test('V4 pitch shift is fast enough for real time (>= 10x on this machine, both frame sizes)', () => {
  for (const fr of [2048, 1024]) { const x = sine(440, SR * 4); const t0 = performance.now(); shift(5, x, fr); const ms = performance.now() - t0; assert.ok(4000 / ms >= 10, `frame ${fr}: ${(4000 / ms).toFixed(1)}x real time`); }
});
test('package + app version are 4.5.0', () => {
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, '4.5.0');
  assert.match(readFileSync(new URL('../js/features.js', import.meta.url), 'utf8'), /APP_VERSION = '4\.5\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'app_version','4\.5\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'owner_email', 'jomarjohn00@gmail\.com'/);
});
test('V4 no secrets in frontend files', () => {
  for (const f of ['config.js', 'js/cloud.js', 'js/app.js', 'js/admin.js', 'index.html']) { const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.doesNotMatch(s, /service_role|sk-[A-Za-z0-9]{20,}|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/, f); }
});

/* ---------------- v4.1 ---------------- */
import * as F from '../js/features.js';

import { FIL } from '../js/i18n-fil.js';
test('v4.5 version constant', () => { assert.equal(F.APP_VERSION, '4.5.0'); assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, '4.5.0'); assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /luma-v4\.5\.0/); assert.equal(JSON.parse(readFileSync(new URL('../version.json', import.meta.url))).version, '4.5.0'); });
test('performance presets set every option and map to <html> classes', () => {
  for (const n of ['battery', 'balanced', 'high']) { const p = F.applyPreset(n); assert.equal(F.presetOf(p), n); F.PERF_KEYS.forEach(k => assert.ok(k in p, k)); }
  const bat = F.perfClasses(F.applyPreset('battery')); assert.ok(bat.includes('no-glass') && bat.includes('reduce-motion') && bat.includes('no-anim-bg') && bat.includes('perf-battery'));
  const hi = F.perfClasses(F.applyPreset('high')); assert.ok(!hi.includes('no-glass') && !hi.includes('reduce-motion') && hi.includes('perf-high'));
  assert.ok(F.perfClasses(F.applyPreset('high'), true).includes('reduce-motion'), 'prefers-reduced-motion is respected');
  assert.equal(F.presetOf({ ...F.applyPreset('balanced'), blur: 3 }), 'custom'); assert.throws(() => F.applyPreset('nope'));
});
test('audio analysis: silence trim, loudness gain, tempo of a click track', () => {
  const sr = 8000, x = new Float32Array(sr * 12); // 2 s silence, 8 s clicks at 120 BPM, 2 s silence
  for (let b = 0; b < 16; b++) { const o = sr * 2 + Math.round(b * sr * .5); for (let i = 0; i < 400; i++) x[o + i] = Math.sin(i / 3) * .5 * (1 - i / 400); }
  const a = F.analyzeSamples(x, sr); assert.ok(Math.abs(a.start - 2) < .1, 'start ' + a.start); assert.ok(a.end > 9.4 && a.end < 10.2, 'end ' + a.end); assert.ok(Math.abs(a.bpm - 120) <= 3, 'bpm ' + a.bpm);
  assert.ok(a.gainDb > 0 && a.gainDb <= 9); assert.ok(a.energy >= 0 && a.energy <= 1); assert.equal(F.analyzeSamples(new Float32Array(10), sr), null);
});
test('moods: user tags win, genre keywords and energy estimates apply', () => {
  const T = [{ key: 'a', genre: 'Dance', an: { energy: .8, bpm: 128 } }, { key: 'b', an: { energy: .15, bpm: 70 } }, { key: 'c', genre: '', an: null }];
  assert.ok(F.moodsOf(T[0]).has('party') && F.moodsOf(T[0]).has('workout')); assert.ok(F.moodsOf(T[1]).has('sleep') && F.moodsOf(T[1]).has('relax'));
  assert.equal(F.moodsOf(T[2]).size, 0); assert.deepEqual([...F.moodsOf(T[2], { c: ['focus'] })], ['focus']); assert.equal(F.tracksForMood(T, 'relax').length, 1);
});
test('quick picks, forgotten favourites, top 50, plays per day', () => {
  const now = Date.UTC(2026, 11, 20, 12), D = 864e5; const T = 'abcdefgh'.split('').map((k, i) => ({ id: i, key: k, title: k, artist: 'X' + (i % 2), added: now - 90 * D, favorite: k === 'h' }));
  const H = [...Array(5)].map((_, i) => ({ key: 'a', t: now - i * 1000, p: 60 })).concat([{ key: 'b', t: now - 40 * D, p: 30 }, { key: 'b', t: now - 41 * D }, { key: 'b', t: now - 42 * D }]);
  const q = F.quickPicks(T, H, now, 6); assert.equal(q.length, 6); assert.equal(q[0].key, 'a'); assert.equal(new Set(q.map(x => x.id)).size, 6);
  assert.deepEqual(F.forgottenFavorites(T, H, now).map(x => x.key).sort(), ['b', 'h']); assert.equal(F.topTracks(T, H)[0].key, 'a'); assert.equal(F.topArtists(T, H)[0].artist, 'X0');
  const d = F.dailyPlays(H, 30, now); assert.equal(d.length, 30); assert.equal(d[29].plays, 5); assert.equal(F.totalListening(H), 330); assert.equal(F.fmtLong(10749), '2h 59m 9s');
});
test('similar songs (radio / infinite autoplay) and filters', () => {
  const T = [{ id: 1, key: 'a', artist: 'A', album: 'X', genre: 'pop' }, { id: 2, key: 'b', artist: 'A', album: 'Y' }, { id: 3, key: 'c', artist: 'B', album: 'Z', genre: 'pop' }, { id: 4, key: 'd', artist: 'C', album: 'W' }];
  const H = [{ key: 'c', t: 1 }, { key: 'c', t: 2 }];
  assert.deepEqual(F.similarTracks(T[0], T, H, { n: 2 }).map(x => x.id), [2, 3]); assert.deepEqual(F.similarTracks(T[0], T, H, { filter: 'familiar' }).map(x => x.id), [3]);
  assert.deepEqual(F.similarTracks(T[0], T, H, { filter: 'deep' }).map(x => x.id).sort(), [2, 4]); assert.deepEqual(F.similarTracks(T[0], T, H, { exclude: [2, 3] }).map(x => x.id), [4]);
});
test('dynamic colour + contrast', () => { const px = new Uint8ClampedArray(64 * 4); for (let i = 0; i < 64; i++) px.set(i < 48 ? [20, 160, 150, 255] : [10, 10, 10, 255], i * 4); const c = F.dominantColor(px); assert.match(c, /^#[0-9a-f]{6}$/); const n = parseInt(c.slice(1), 16); assert.ok((n & 255) > (n >> 16 & 255), 'teal-ish'); assert.equal(F.dominantColor(new Uint8ClampedArray(16)), null); assert.equal(F.onColor('#eab308'), '#111014'); assert.equal(F.onColor('#4c1d95'), '#ffffff'); });
test('virtual window', () => { const w = F.virtualWindow(6400, 640, 64, 1000, 5); assert.deepEqual([w.start, w.end, w.top], [95, 115, 6080]); assert.equal(w.bottom, (1000 - 115) * 64); });
test('backup validation', () => { assert.ok(F.validateBackup({ app: 'LUMA TUNE', v: 4, settings: {}, playlists: [{ id: 'p', keys: [] }], history: [{ k: 'a', t: 1 }] }).ok); assert.ok(!F.validateBackup({ v: 4 }).ok); assert.ok(!F.validateBackup({ app: 'LUMA TUNE', v: 4, playlists: [{}] }).ok); assert.ok(!F.validateBackup([]).ok); assert.ok(!F.validateBackup({ app: 'LUMA TUNE', v: 4, history: [{ t: 'x' }] }).ok); });
test('ListenBrainz payloads follow the submit-listens API', () => { const tr = { title: 'APT', artist: 'Rosé', album: 'Rosie', duration: 170 }; const l = F.lbListen(tr, 1700000000123); assert.equal(l.listened_at, 1700000000); assert.equal(l.track_metadata.track_name, 'APT'); assert.equal(l.track_metadata.release_name, 'Rosie'); assert.equal(l.track_metadata.additional_info.duration_ms, 170000);
  assert.ok(!('listened_at' in F.lbListen(tr))); assert.deepEqual(F.lbBody('single', [l]).listen_type, 'single'); assert.ok(F.shouldScrobble(85, 170) && !F.shouldScrobble(84, 170) && F.shouldScrobble(240, 900) && !F.shouldScrobble(20, 25)); });
test('deep links', () => { assert.deepEqual(F.parseDeepLink('#song=abc-123'), { song: 'abc-123' }); assert.equal(F.parseDeepLink('#home'), null); assert.equal(F.parseDeepLink('#song=<x>'), null); });
test('ID3 genre + USLT lyrics', () => { const txt = s => [0, ...Buffer.from(s, 'latin1')]; const uslt = [0, ...Buffer.from('eng'), 0, ...Buffer.from('Hello lyrics')];
  const frames = [...frame('TIT2', txt('Song')), ...frame('TCON', txt('(13)')), ...frame('USLT', uslt)]; const n = frames.length; const t = c.parseID3(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, ...frames])); assert.equal(t.genre, 'Pop'); assert.equal(t.lyrics, 'Hello lyrics'); });
test('every new UI string has a Filipino translation', () => {
  const src = ['../js/app.js'].map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n'); const lits = [...src.matchAll(/\btt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replace(/\\'/g, "'"));
  const extra = [...Object.values(F.MOOD_LABEL), 'Dark', 'Light', 'System']; const notes = [...src.matchAll(/const RELEASE_NOTES = \[(.*?)\];/g)][0][1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  const missing = [...new Set([...lits, ...extra, ...notes])].filter(k => !(k in FIL)); assert.deepEqual(missing, []); assert.ok(lits.length > 300);
});

/* ---------------- v4.1.1: online catalog (Audius + YouTube), lyrics picking, sync metadata ---------------- */
import * as O from '../js/online.js';
const fakeFetch = map => async u => { const k = Object.keys(map).find(p => String(u).includes(p)); if (!k) return { ok: false, status: 404, json: async () => ({}) }; return { ok: true, status: 200, json: async () => map[k] }; };
test('YouTube titles are cleaned for lyrics lookup', () => {
  assert.deepEqual(O.cleanTitle('ROSÉ &amp; Bruno Mars - APT. (Official Music Video)', 'ROSÉ'), { title: 'APT.', artist: 'ROSÉ & Bruno Mars' });
  assert.deepEqual(O.cleanTitle("BLACKPINK - 'Shut Down' M/V", 'BLACKPINK'), { title: 'Shut Down', artist: 'BLACKPINK' });
  assert.deepEqual(O.cleanTitle('Shape of You', 'Ed Sheeran - Topic'), { title: 'Shape of You', artist: 'Ed Sheeran' });
  assert.deepEqual(O.cleanTitle('Song Name ft. Someone [MV]', 'ArtistVEVO'), { title: 'Song Name', artist: 'Artist' });
  assert.equal(O.parseISODuration('PT3M5S'), 185); assert.equal(O.parseISODuration('PT1H2S'), 3602); assert.equal(O.parseISODuration('bad'), 0);
});
test('Audius tracks: only streamable, ungated tracks are kept; stream URL is the public API', () => {
  const base = { id: 'abc', title: 'T', user: { name: 'U' }, duration: 200, genre: 'Pop', artwork: { '480x480': 'https://x/480.jpg' }, is_streamable: true, access: { stream: true } };
  const t = O.auTrack(base); assert.equal(t.source, 'audius'); assert.equal(t.key, 'auabc'); assert.equal(t.url, 'https://api.audius.co/v1/tracks/abc/stream?app_name=LUMATUNE'); assert.ok(t.dlOk);
  assert.equal(O.auTrack({ ...base, is_stream_gated: true }), null); assert.equal(O.auTrack({ ...base, is_streamable: false }), null); assert.equal(O.auTrack({ ...base, access: { stream: false } }), null); assert.equal(O.auTrack({ ...base, is_delete: true }), null);
});
test('Audius trending + search go through a discovered host with app_name', async () => {
  O.resetAudiusHost(); const calls = []; const f = async u => { calls.push(String(u)); if (u === O.AUDIUS_API) return { ok: true, json: async () => ({ data: ['https://node.example'] }) }; return { ok: true, json: async () => ({ data: [{ id: '1', title: 'A', user: { name: 'B' }, is_streamable: true }] }) }; };
  const l = await O.auTrending('R&B/Soul', {}, f); assert.equal(l.length, 1); assert.ok(calls[1].startsWith('https://node.example/v1/tracks/trending?genre=R%26B%2FSoul')); assert.ok(calls[1].includes('app_name=LUMATUNE')); O.resetAudiusHost();
});
test('YouTube search is hidden without a key and maps official API results', async () => {
  globalThis.LUMA_CONFIG = { YT_API_KEY: '' }; assert.equal(O.ytEnabled(), false); assert.deepEqual(await O.ytSearch('x', 5, async () => { throw new Error('must not call'); }), []);
  globalThis.LUMA_CONFIG = { YT_API_KEY: 'k' };
  const f = fakeFetch({ '/youtube/v3/search': { items: [{ id: { videoId: 'v1' } }, { id: { videoId: 'v2' } }] }, '/youtube/v3/videos': { items: [{ id: 'v1', snippet: { title: 'ROSÉ &amp; Bruno Mars - APT. (Official Music Video)', channelTitle: 'ROSÉ', thumbnails: { high: { url: 'https://i.ytimg.com/vi/v1/hq.jpg' } } }, contentDetails: { duration: 'PT2M53S' }, status: { embeddable: true } }, { id: 'v2', snippet: { title: 'x' }, contentDetails: { duration: 'PT3M' }, status: { embeddable: false } }] } });
  const l = await O.ytSearch('apt', 5, f); assert.equal(l.length, 1); assert.equal(l[0].title, 'APT.'); assert.equal(l[0].duration, 173); assert.equal(l[0].source, 'youtube'); assert.equal(l[0].dlOk, false); globalThis.LUMA_CONFIG = undefined;
});
test('LRCLIB: synced lyrics with matching duration win, then any synced, then plain', () => {
  const A = { duration: 180, syncedLyrics: '[00:01.00]a', plainLyrics: 'a' }, B = { duration: 240, syncedLyrics: '[00:01.00]b' }, C = { duration: 180, plainLyrics: 'c' };
  assert.equal(O.pickLyrics([B, A], 181).text, '[00:01.00]a'); assert.ok(O.pickLyrics([B, A], 181).exact); assert.equal(O.pickLyrics([B, C], 180).text, '[00:01.00]b'); assert.equal(O.pickLyrics([C], 180).synced, false); assert.equal(O.pickLyrics([], 1), null); assert.equal(O.pickLyrics([{ instrumental: true, plainLyrics: 'x' }], 1), null);
});
test('LRCLIB lookup uses /api/get with duration first, then /api/search', async () => {
  const urls = []; const f = async u => { urls.push(u); if (u.includes('/api/get')) return { ok: false, status: 404, json: async () => ({}) }; return { ok: true, json: async () => [{ duration: 173, syncedLyrics: '[00:00.50]x' }] }; };
  const r = await O.lrclibLookup({ source: 'youtube', rawTitle: 'ROSÉ & Bruno Mars - APT. (Official Music Video)', title: 'APT.', artist: 'ROSÉ & Bruno Mars', duration: 173 }, f);
  assert.ok(urls[0].includes('/api/get?track_name=APT.&artist_name=ROS%C3%89%20%26%20Bruno%20Mars&duration=173')); assert.ok(urls[1].includes('/api/search')); assert.ok(r.synced && r.exact);
});
test('online track metadata merges for sync and rejects bad records', () => {
  const a = { id: 'au1', key: 'au1', source: 'audius', title: 'x', url: 'https://api.audius.co/v1/tracks/1/stream?app_name=LUMATUNE', added: 1, blob: 'BLOB' }, b = { ...a, title: 'newer', added: 2 };
  const m = O.mergeOnline([a], [b, { key: 'zz', source: 'audius' }, { key: 'au2', source: 'audius', url: 'https://evil.example/x' }, { key: 'yt9', source: 'youtube', ytId: '9', title: 'y' }]);
  assert.equal(m.length, 2); assert.equal(m.find(x => x.key === 'au1').title, 'newer'); assert.ok(!('blob' in m[0])); assert.ok(m.some(x => x.key === 'yt9'));
});
test('genre chips use exact Audius genre names', () => { const g = Object.fromEntries(O.GENRES.map(x => [x.id, x.au || null])); assert.equal(g.rnb, 'R&B/Soul'); assert.equal(g.hiphop, 'Hip-Hop/Rap'); assert.equal(g.lofi, 'Lo-Fi'); assert.equal(g.opm, null); assert.ok(O.GENRES.every(x => x.yt)); });
test('no iTunes previews remain', () => { for (const f of ['../js/app.js', '../js/online.js', '../js/i18n-fil.js']) assert.ok(!/itunes/i.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f); });

/* ---------------- v4.2.0: YouTube Music first (official Data API only), shelves, quota ---------------- */
test('14 genre + mood chips, each with YouTube shelves and an Audius source', () => {
  assert.deepEqual(O.GENRES.map(g => g.id), ['pop', 'rnb', 'rock', 'hiphop', 'electronic', 'lofi', 'acoustic', 'opm', 'christmas', 'chill', 'workout', 'party', 'sad', 'focus']);
  for (const g of O.GENRES) { assert.ok(Array.isArray(g.yt) && g.yt.length >= 1, g.id); assert.ok(g.au || g.auQuery, g.id); assert.ok(['genre', 'mood'].includes(g.kind)); }
  assert.equal(O.genreById('opm').label, 'OPM'); assert.equal(O.genreById('nope'), null);
});
test('mostPopular chart costs one call and maps tracks; non-embeddable and too-long videos are dropped', async () => {
  globalThis.LUMA_CONFIG = { YT_API_KEY: 'k' }; O.resetYTQuota(); const urls = [];
  const f = async u => { urls.push(String(u)); return { ok: true, json: async () => ({ items: [{ id: 'a1', snippet: { title: 'Artist - Song (Official Video)', channelTitle: 'ArtistVEVO' }, contentDetails: { duration: 'PT3M10S' }, status: { embeddable: true } }, { id: 'a2', snippet: { title: 'x' }, contentDetails: { duration: 'PT3M' }, status: { embeddable: false } }, { id: 'a3', snippet: { title: '10 hour mix' }, contentDetails: { duration: 'PT10H' }, status: { embeddable: true } }] }) }; };
  const l = await O.ytChart('PH', 10, f); assert.equal(urls.length, 1); assert.ok(urls[0].includes('chart=mostPopular') && urls[0].includes('videoCategoryId=10') && urls[0].includes('regionCode=PH'));
  assert.equal(l.length, 1); assert.equal(l[0].title, 'Song'); assert.equal(l[0].artist, 'Artist'); assert.equal(l[0].artwork, 'https://i.ytimg.com/vi/a1/mqdefault.jpg'); globalThis.LUMA_CONFIG = undefined;
});
test('a quotaExceeded 403 pauses live YouTube calls until the quota resets', async () => {
  globalThis.LUMA_CONFIG = { YT_API_KEY: 'k' }; O.resetYTQuota(); let n = 0;
  const f = async () => { n++; return { ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) }; };
  await assert.rejects(O.ytSearch('x', 5, f), e => e.quota === true); assert.ok(O.ytQuotaHit());
  await assert.rejects(O.ytChart('PH', 5, f), e => e.quota === true); assert.equal(n, 1, 'no second network call while the quota is used up');
  O.resetYTQuota(); assert.ok(!O.ytQuotaHit()); globalThis.LUMA_CONFIG = undefined;
  const now = Date.UTC(2026, 11, 22, 3, 0); const m = O.nextPacificMidnight(now); assert.ok(m > now && m - now <= 24 * 36e5); assert.equal(new Date(m).getUTCHours(), 8); // 00:00 PST = 08:00 UTC
});
test('deploy-time shelves round-trip through the compact format and reject bad IDs', () => {
  const t = { ytId: 'abcDEF12345', rawTitle: 'Ben&Ben - Lifetime (Official Music Video)', channel: 'Ben&Ben', duration: 245 };
  const j = { built: 5, charts: { PH: [O.ytLite(t), { i: '<script>' }] }, genres: { opm: [{ title: 'OPM right now', tracks: [O.ytLite(t)] }, { title: 'empty', tracks: [] }] } };
  const s = O.shelvesFrom(j); assert.equal(s.built, 5); assert.equal(s.charts.PH.length, 1); assert.equal(s.charts.PH[0].title, 'Lifetime'); assert.equal(s.charts.PH[0].duration, 245); assert.equal(s.charts.PH[0].source, 'youtube');
  assert.equal(s.genres.opm.length, 1); assert.deepEqual(O.shelvesFrom(null), { built: 0, charts: {}, genres: {} });
});
test('shelf filter drops compilations and hour-long mixes', () => {
  for (const x of ['Top 10 Most Played Pop Songs', 'lofi hip hop radio 24/7', 'OPM Nonstop Love Songs', 'Best of 2026 Mix', 'Song (Slowed + Reverb)', '3 Hours Christmas Playlist']) assert.ok(O.isCompilation(x), x);
  for (const x of ['Ben&Ben - Lifetime (Official Music Video)', 'Wham! - Last Christmas', 'Maki - Kahel na Langit']) assert.ok(!O.isCompilation(x), x);
});
test('search options build an official search.list request (category Music, embeddable, region)', async () => {
  globalThis.LUMA_CONFIG = { YT_API_KEY: 'k' }; O.resetYTQuota(); const urls = [];
  const f = async u => { urls.push(String(u)); return { ok: true, json: async () => (String(u).includes('/search') ? { items: [{ id: { videoId: 'v1' }, snippet: { title: 'Top 10 hits' } }, { id: { videoId: 'v2' }, snippet: { title: 'A - B' } }] } : { items: [{ id: 'v2', snippet: { title: 'A - B', channelTitle: 'A' }, contentDetails: { duration: 'PT3M' }, status: { embeddable: true } }] }) }; };
  const l = await O.ytSearch('', 10, f, { order: 'viewCount', topic: '/m/064t9', days: 30, shelf: true });
  assert.ok(urls[0].includes('videoCategoryId=10') && urls[0].includes('videoEmbeddable=true') && urls[0].includes('order=viewCount') && urls[0].includes('topicId=%2Fm%2F064t9') && urls[0].includes('publishedAfter='));
  assert.ok(urls[1].includes('id=v2') && !urls[1].includes('v1'), 'compilation filtered before the videos call'); assert.equal(l.length, 1); globalThis.LUMA_CONFIG = undefined;
});
test('no unofficial YouTube sources anywhere (Innertube, Invidious, Piped, ytdl, NewPipe)', () => {
  for (const f of ['../js/app.js', '../js/online.js', '../js/engine.js', '../scripts/yt-shelves.mjs']) { const t = readFileSync(new URL(f, import.meta.url), 'utf8'); assert.ok(!/youtubei\/v1|innertube|invidious|pipedapi|piped\.video|ytdl|newpipe|googlevideo\.com/i.test(t), f); }
});
test('committed yt-shelves.json is valid and covers most genres', () => {
  const j = JSON.parse(readFileSync(new URL('../yt-shelves.json', import.meta.url), 'utf8')); const s = O.shelvesFrom(j);
  assert.ok(Object.keys(s.genres).length >= 12); assert.ok((s.charts.PH || []).length >= 10);
});

/* ---------------- v4.4 ---------------- */
test('v4.4 Internet Archive: only CC/public-domain items, best MP3 per track, valid synced metadata', async () => {
  const OL4 = await import('../js/online.js');
  const meta = { metadata: { identifier: 'net001', title: 'Night EP', creator: 'Some Artist', licenseurl: 'http://creativecommons.org/licenses/by/3.0/' },
    files: [{ name: '01 Song.flac', format: 'Flac', source: 'original', length: '200' }, { name: '01 Song.mp3', format: 'VBR MP3', source: 'derivative', original: '01 Song.flac', length: '200' },
      { name: '01 Song_64kb.mp3', format: '64Kbps MP3', source: 'derivative', original: '01 Song.flac', length: '200' }, { name: 'intro.mp3', format: 'VBR MP3', length: '5' }] };
  const l = OL4.iaFiles(meta); assert.equal(l.length, 1); assert.equal(l[0].quality, 'VBR MP3'); assert.equal(l[0].source, 'archive'); assert.ok(l[0].dlOk);
  assert.equal(l[0].url, 'https://archive.org/download/net001/01%20Song.mp3'); assert.ok(OL4.validOnline(l[0])); assert.equal(OL4.mergeOnline([l[0]]).length, 1);
  assert.equal(OL4.iaFiles({ ...meta, metadata: { ...meta.metadata, licenseurl: '' } }).length, 0, 'no licence = not listed');
  assert.ok(!OL4.validOnline({ ...l[0], url: 'https://evil.example/x.mp3' }));
});
