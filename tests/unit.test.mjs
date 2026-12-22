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
  assert.ok(c.isHttpsUrl('https://audius.co')); assert.ok(!c.isHttpsUrl('javascript:alert(1)')); assert.ok(!c.isHttpsUrl('http://x.y'));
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
test('package + app version are 4.7.0', () => {
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, '4.7.0');
  assert.match(readFileSync(new URL('../js/features.js', import.meta.url), 'utf8'), /APP_VERSION = '4\.7\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'app_version','4\.7\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'owner_email', 'jomarjohn00@gmail\.com'/);
});
test('V4 no secrets in frontend files', () => {
  for (const f of ['config.js', 'js/cloud.js', 'js/app.js', 'js/admin.js', 'index.html']) { const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.doesNotMatch(s, /service_role|sk-[A-Za-z0-9]{20,}|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/, f); }
});

/* ---------------- v4.1 ---------------- */
import * as F from '../js/features.js';

import { FIL } from '../js/i18n-fil.js';
test('v4.7 version constant everywhere', () => { assert.equal(F.APP_VERSION, '4.7.0'); assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, '4.7.0'); assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /luma-v4\.7\.0/); const v = JSON.parse(readFileSync(new URL('../version.json', import.meta.url))); assert.equal(v.version, '4.7.0'); assert.equal(v.released, '2026-12-22'); });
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

/* ---------------- online catalog (Audius + Internet Archive), lyrics picking, sync metadata ---------------- */
import * as O from '../js/online.js';
const fakeFetch = map => async u => { const k = Object.keys(map).find(p => String(u).includes(p)); if (!k) return { ok: false, status: 404, json: async () => ({}) }; return { ok: true, status: 200, json: async () => map[k] }; };
test('Audius tracks: only streamable, ungated tracks play; only artist-enabled downloads get a download URL', () => {
  const base = { id: 'abc', title: 'T', user: { name: 'U' }, duration: 200, genre: 'Pop', artwork: { '480x480': 'https://x/480.jpg' }, is_streamable: true, access: { stream: true, download: true } };
  const t = O.auTrack(base); assert.equal(t.source, 'audius'); assert.equal(t.key, 'auabc'); assert.equal(t.url, 'https://api.audius.co/v1/tracks/abc/stream?app_name=LUMATUNE'); assert.equal(t.dlOk, false); assert.ok(!('dlUrl' in t), 'not downloadable unless the artist enabled it');
  const d = O.auTrack({ ...base, is_downloadable: true }); assert.ok(d.dlOk); assert.equal(d.dlUrl, 'https://api.audius.co/v1/tracks/abc/download?app_name=LUMATUNE');
  assert.equal(O.auTrack({ ...base, is_downloadable: true, is_download_gated: true }).dlOk, false, 'follow/purchase-gated downloads are not offered');
  assert.equal(O.auTrack({ ...base, is_downloadable: true, access: { stream: true, download: false } }).dlOk, false);
  assert.equal(O.auTrack({ ...base, is_stream_gated: true }), null); assert.equal(O.auTrack({ ...base, is_streamable: false }), null); assert.equal(O.auTrack({ ...base, access: { stream: false } }), null); assert.equal(O.auTrack({ ...base, is_delete: true }), null);
});
test('Audius trending + search go through a discovered host with app_name', async () => {
  O.resetAudiusHost(); const calls = []; const f = async u => { calls.push(String(u)); if (u === O.AUDIUS_API) return { ok: true, json: async () => ({ data: ['https://node.example'] }) }; return { ok: true, json: async () => ({ data: [{ id: '1', title: 'A', user: { name: 'B' }, is_streamable: true }] }) }; };
  const l = await O.auTrending('R&B/Soul', {}, f); assert.equal(l.length, 1); assert.ok(calls[1].startsWith('https://node.example/v1/tracks/trending?genre=R%26B%2FSoul')); assert.ok(calls[1].includes('app_name=LUMATUNE')); O.resetAudiusHost();
});
test('LRCLIB: matching artist + duration win; a different song is never picked', () => {
  const A = { duration: 180, artistName: 'Ben&Ben', syncedLyrics: '[00:01.00]a', plainLyrics: 'a' }, B = { duration: 240, syncedLyrics: '[00:01.00]b' }, C = { duration: 180, plainLyrics: 'c' }, D = { duration: 181, artistName: 'Someone Else Entirely', syncedLyrics: '[00:01.00]d' };
  assert.equal(O.pickLyrics([B, A], 181).text, '[00:01.00]a'); assert.ok(O.pickLyrics([B, A], 181).exact);
  assert.equal(O.pickLyrics([B, C], 180).text, 'c', 'a synced result 60 s too long belongs to another recording');
  assert.equal(O.pickLyrics([D, A], 180, 'Ben&Ben').text, '[00:01.00]a', 'wrong artist rejected'); assert.equal(O.pickLyrics([D], 180, 'Ben&Ben'), null);
  assert.equal(O.pickLyrics([C], 180).synced, false); assert.equal(O.pickLyrics([], 1), null); assert.equal(O.pickLyrics([{ instrumental: true, plainLyrics: 'x' }], 1), null);
});
test('LRCLIB lookup uses /api/get with artist + duration first, then /api/search', async () => {
  const urls = []; const f = async u => { urls.push(u); if (u.includes('/api/get')) return { ok: false, status: 404, json: async () => ({}) }; return { ok: true, json: async () => [{ duration: 173, artistName: 'ROSÉ & Bruno Mars', syncedLyrics: '[00:00.50]x' }] }; };
  const r = await O.lrclibLookup({ source: 'audius', title: 'APT.', artist: 'ROSÉ & Bruno Mars', duration: 173 }, f);
  assert.ok(urls[0].includes('/api/get?track_name=APT.&artist_name=ROS%C3%89%20%26%20Bruno%20Mars&duration=173')); assert.ok(urls[1].includes('/api/search')); assert.ok(r.synced && r.exact);
  assert.equal(O.lrcQuery({ title: 'X', artist: 'Audius artist', duration: 10.4 }).artist, '', 'placeholder artists are not sent');
});
test('online track metadata merges for sync and rejects bad or retired records', () => {
  const a = { id: 'au1', key: 'au1', source: 'audius', title: 'x', url: 'https://api.audius.co/v1/tracks/1/stream?app_name=LUMATUNE', added: 1, blob: 'BLOB' }, b = { ...a, title: 'newer', added: 2 };
  const m = O.mergeOnline([a], [b, { key: 'zz', source: 'audius' }, { key: 'au2', source: 'audius', url: 'https://evil.example/x' }, { key: 'yt9', source: 'retired-video', title: 'y' }]);
  assert.equal(m.length, 1); assert.equal(m[0].title, 'newer'); assert.ok(!('blob' in m[0])); assert.ok(!m.some(x => x.key === 'yt9'));
  const dl = O.mergeOnline([{ ...a, dlOk: true, dlUrl: 'https://api.audius.co/v1/tracks/1/download?app_name=LUMATUNE' }])[0]; assert.ok(dl.dlOk && dl.dlUrl.includes('/download?'));
  const fake = O.mergeOnline([{ ...a, dlOk: true, dlUrl: 'https://evil.example/file.mp3' }])[0]; assert.equal(fake.dlOk, false, 'a download URL that is not the provider API is dropped'); assert.ok(!fake.dlUrl);
});
test('14 genre + mood chips, each with an Audius source and an Internet Archive subject', () => {
  assert.deepEqual(O.GENRES.map(g => g.id), ['pop', 'rnb', 'rock', 'hiphop', 'electronic', 'lofi', 'acoustic', 'opm', 'christmas', 'chill', 'workout', 'party', 'sad', 'focus']);
  for (const g of O.GENRES) { assert.ok(g.au || g.auQuery, g.id); assert.ok(g.ia, g.id); assert.ok(['genre', 'mood'].includes(g.kind)); }
  const gm = Object.fromEntries(O.GENRES.map(x => [x.id, x.au || null])); assert.equal(gm.rnb, 'R&B/Soul'); assert.equal(gm.hiphop, 'Hip-Hop/Rap'); assert.equal(gm.lofi, 'Lo-Fi'); assert.equal(gm.opm, null);
  assert.equal(O.genreById('opm').label, 'OPM'); assert.equal(O.genreById('nope'), null);
});
test('no iTunes previews remain', () => { for (const f of ['../js/app.js', '../js/online.js', '../js/hub.js', '../js/i18n-fil.js']) assert.ok(!/itunes/i.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f); });

/* ---------------- v4.6: YouTube removed completely ---------------- */
test('v4.6: no YouTube integration remains in the shipped app, scripts or build', () => {
  const files = ['index.html', 'config.js', 'sw.js', 'manifest.webmanifest', 'package.json', '.env.example', 'css/styles.css', 'js/app.js', 'js/online.js', 'js/hub.js', 'js/engine.js', 'js/admin.js', 'js/core.js', 'js/features.js', 'js/i18n.js', 'js/i18n-fil.js', 'js/icons.js', 'js/cloud.js', 'js/db.js',
    'scripts/android-assets.mjs', 'scripts/android-version.mjs', 'scripts/android-native.mjs', '.github/workflows/android.yml', '.github/workflows/pages.yml', 'native/android/LumaNativePlugin.java', 'native/android/DownloadWorker.java', 'PRIVACY.md'];
  for (const f of files) { const t = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.doesNotMatch(t, /youtube|youtu\.be|ytimg|iframe_api|YT_API_KEY|ytbox|YTDeck|yt-shelves/i, f); }
  for (const f of ['yt-shelves.json', 'scripts/yt-shelves.mjs']) assert.throws(() => readFileSync(new URL('../' + f, import.meta.url)), f + ' must be deleted');
  assert.ok(!('ytEnabled' in O) && !('YTDeck' in O) && !('ytSearch' in O));
});

/* ---------------- v4.6: Luma Music Hub ---------------- */
import * as H from '../js/hub.js';
const au = (id, title, artist, duration, extra = {}) => O.auTrack({ id, title, user: { name: artist }, duration, is_streamable: true, access: { stream: true, download: true }, ...extra });
const ia = (id, title, artist, duration) => ({ id: 'ia' + id, key: 'ia' + id, source: 'archive', title, artist, duration, album: 'Live EP', url: `https://archive.org/download/x${id}/a.mp3`, dlUrl: `https://archive.org/download/x${id}/a.mp3`, dlOk: true, license: 'http://creativecommons.org/licenses/by/3.0/' });
test('hub: version tags are detected (remix, cover, live, acoustic, instrumental, sped up)', () => {
  assert.deepEqual(H.versionOf('Song (Remix)'), ['remix']); assert.deepEqual(H.versionOf('Song - Live at Wembley'), ['live']); assert.deepEqual(H.versionOf('Song (Acoustic Cover)'), ['cover', 'acoustic']);
  assert.deepEqual(H.versionOf('Song [Instrumental]'), ['instrumental']); assert.deepEqual(H.versionOf('Song (sped up)'), ['speed']); assert.deepEqual(H.versionOf('Liveliness'), []);
});
test('hub: matchScore — same recording is strict; remix / cover / wrong artist / wrong length are not', () => {
  const tgt = { title: 'Kahel na Langit', artist: 'Maki', duration: 230 };
  const same = H.matchScore(tgt, { title: 'Kahel Na Langit', artist: 'Maki', duration: 232 }); assert.ok(same.strict && same.score > .9, JSON.stringify(same));
  const feat = H.matchScore(tgt, { title: 'Kahel na Langit (feat. X)', artist: 'Maki feat. X', duration: 229 }); assert.ok(feat.strict, JSON.stringify(feat));
  const remix = H.matchScore(tgt, { title: 'Kahel na Langit (Remix)', artist: 'Maki', duration: 230 }); assert.ok(!remix.strict); assert.deepEqual(remix.flags, ['remix']); assert.ok(remix.score < same.score);
  const cover = H.matchScore(tgt, { title: 'Kahel na Langit (cover)', artist: 'Someone', duration: 228 }); assert.ok(!cover.strict && cover.flags.includes('cover'));
  const len = H.matchScore(tgt, { title: 'Kahel na Langit', artist: 'Maki', duration: 300 }); assert.ok(!len.strict);
  const other = H.matchScore(tgt, { title: 'Different Song', artist: 'Other', duration: 230 }); assert.ok(other.score < .45);
});
test('hub: dedupe merges the same song across providers, keeps versions apart, prefers a downloadable primary', () => {
  const a1 = au('1', 'Lifetime', 'Ben&Ben', 245), a2 = au('2', 'Lifetime (Live)', 'Ben&Ben', 260), i1 = ia('1', 'Lifetime', 'Ben&Ben', 246), i2 = ia('2', 'Other', 'Ben&Ben', 100);
  const d = H.dedupe([a1, a2, i1, i2], ['audius', 'archive']); assert.equal(d.length, 3);
  const life = d.find(x => H.norm(x.title) === 'lifetime'); assert.equal(life.source, 'archive', 'downloadable copy becomes primary'); assert.equal(life.alts.length, 1); assert.equal(life.alts[0].source, 'audius');
  assert.ok(d.some(x => x.title === 'Lifetime (Live)'), 'live version stays separate');
  const d2 = H.dedupe([au('3', 'Lifetime', 'Ben&Ben', 245, { is_downloadable: true }), i1]); assert.equal(d2[0].source, 'audius', 'preferred provider stays primary when both can be downloaded');
});
test('hub: provider interface — metadata-only MusicBrainz never offers audio or downloads; URLs are never invented', () => {
  for (const p of Object.values(H.PROVIDERS)) for (const k of ['id', 'name', 'badge', 'search', 'streamUrl', 'canDownload', 'downloadUrl', 'metadata']) assert.ok(k in p, p.id + '.' + k);
  const mb = H.PROVIDERS.musicbrainz; assert.equal(mb.audio, false); assert.equal(mb.streamUrl({}), null); assert.equal(mb.canDownload({ dlOk: true, dlUrl: 'https://x' }), false); assert.equal(mb.downloadUrl({}), null);
  assert.equal(H.canDownload(au('1', 'A', 'B', 100)), false); assert.equal(H.downloadUrl(au('1', 'A', 'B', 100)), null);
  assert.equal(H.downloadUrl(au('1', 'A', 'B', 100, { is_downloadable: true })), 'https://api.audius.co/v1/tracks/1/download?app_name=LUMATUNE');
  assert.equal(H.canDownload({ source: 'audius', dlOk: true, url: 'https://api.audius.co/v1/tracks/1/stream?app_name=LUMATUNE' }), false, 'a stream URL is not a download URL');
  assert.equal(H.canDownload({ ...ia('1', 'A', 'B', 1), dlUrl: 'https://evil.example/a.mp3', url: 'https://evil.example/a.mp3' }), false);
  assert.equal(H.canDownload({ source: 'musicbrainz', dlOk: true }), false); assert.equal(H.canDownload({ source: 'retired', dlOk: true, dlUrl: 'https://x' }), false);
});
test('hub: Internet Archive rights — access-restricted / stream-only items and private files are skipped', () => {
  const meta = { metadata: { identifier: 'n1', title: 'EP', creator: 'A', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' }, files: [{ name: '01.mp3', format: 'VBR MP3', length: '200', size: '3000000' }, { name: '02.mp3', format: 'VBR MP3', length: '200', private: 'true' }] };
  const l = O.iaFiles(meta); assert.equal(l.length, 1); assert.equal(l[0].dlUrl, 'https://archive.org/download/n1/01.mp3'); assert.equal(l[0].size, 3000000);
  assert.equal(O.iaFiles({ ...meta, metadata: { ...meta.metadata, 'access-restricted-item': 'true' } }).length, 0);
  assert.equal(O.iaFiles({ ...meta, metadata: { ...meta.metadata, collection: ['stream_only'] } }).length, 0);
  assert.equal(O.iaFiles({ ...meta, is_dark: true }).length, 0);
});
const hubFetch = (map, calls = []) => async (u, o) => { calls.push({ u: String(u), o }); const k = Object.keys(map).find(p => String(u).includes(p)); if (!k) return { ok: false, status: 404, json: async () => ({}) }; const v = typeof map[k] === 'function' ? map[k](String(u)) : map[k]; if (v && v.__status) return { ok: false, status: v.__status, json: async () => ({}) }; return { ok: true, status: 200, json: async () => v }; };
test('hub: MusicBrainz requests are throttled to ~1/s, identify LUMA TUNE in the User-Agent and retry 503', async () => {
  H.resetMb(); const calls = []; let n503 = 1;
  const f = hubFetch({ '/release-group?query': () => (n503-- > 0 ? { __status: 503 } : { 'release-groups': [{ id: 'rg1', title: 'Abbey Road', score: 100, 'primary-type': 'Album', 'first-release-date': '1969-09-26', 'artist-credit': [{ name: 'The Beatles' }] }] }) }, calls);
  const t0 = Date.now(); const a = await H.mbAlbums('abbey road', f); const a2 = await H.mbAlbums('abbey road 2', f); const dt = Date.now() - t0;
  assert.equal(a[0].name, 'Abbey Road'); assert.equal(a[0].by, 'The Beatles'); assert.equal(a[0].year, '1969'); assert.equal(a[0].art, 'https://coverartarchive.org/release-group/rg1/front-250'); assert.equal(a[0].source, 'musicbrainz');
  assert.equal(calls.length, 3, 'one 503 retried'); assert.ok(calls.every(c => c.o.headers['User-Agent'].startsWith('LumaTune/4.7.0 (')), 'User-Agent with contact URL'); assert.ok(calls.every(c => c.u.includes('fmt=json')));
  assert.ok(dt >= 2000, 'three requests are spaced >= 1 s apart (took ' + dt + ' ms)'); assert.ok(a2.length === 1);
});
test('hub: MusicBrainz album details -> official earliest release -> tracklist with durations', async () => {
  H.resetMb();
  const f = hubFetch({ '/release-group/rg1': { id: 'rg1', title: 'EP', 'primary-type': 'EP', 'first-release-date': '2020', 'artist-credit': [{ name: 'A', joinphrase: ' & ' }, { name: 'B' }], releases: [{ id: 'r2', status: 'Official', date: '2021-01-01' }, { id: 'r1', status: 'Official', date: '2020-05-01' }, { id: 'r0', status: 'Bootleg', date: '2019' }] },
    '/release/r1': { date: '2020-05-01', media: [{ position: 1, tracks: [{ position: 1, title: 'One', length: 201000, recording: { id: 'm1' } }, { position: 2, title: 'Two', length: 99500, recording: { id: 'm2' }, 'artist-credit': [{ name: 'A' }, { name: 'C', joinphrase: '' }] }] }] } });
  const d = await H.mbAlbum('rg1', f); assert.equal(d.releaseId, 'r1'); assert.equal(d.by, 'A & B'); assert.equal(d.tracks.length, 2); assert.deepEqual(d.tracks.map(t => [t.title, t.duration]), [['One', 201], ['Two', 100]]); assert.equal(d.art, 'https://coverartarchive.org/release-group/rg1/front-500');
  assert.equal(H.pickRelease([]), null);
});
const auSearchResp = l => ({ data: l });
test('hub: smart search runs every provider, merges duplicates, isolates a failing provider', async () => {
  O.resetAudiusHost(); H.resetMb();
  const f = hubFetch({ 'api.audius.co/v1/tracks/search': auSearchResp([{ id: '1', title: 'Lifetime', user: { name: 'Ben&Ben' }, duration: 245, is_streamable: true }]), 'api.audius.co/v1/users/search': auSearchResp([{ id: 'u1', name: 'Ben&Ben', track_count: 3 }]), 'api.audius.co/v1/playlists/search': auSearchResp([{ id: 'p1', playlist_name: 'OPM', track_count: 4, user: { name: 'x' } }, { id: 'p2', playlist_name: 'Pagtingin', is_album: true, track_count: 8, user: { name: 'Ben&Ben' } }]),
    'api.audius.co': { data: ['https://api.audius.co'] }, 'advancedsearch.php': { __status: 503 }, 'musicbrainz.org/ws/2/release-group': { 'release-groups': [{ id: 'rg', title: 'Limasawa Street', score: 99, 'primary-type': 'Album', 'artist-credit': [{ name: 'Ben&Ben' }] }] }, 'musicbrainz.org/ws/2/artist': { artists: [{ id: 'a1', name: 'Ben&Ben', score: 100 }] } });
  const r = await H.smartSearch('ben&ben opm', { f }); assert.equal(r.songs.length, 1); assert.equal(r.songs[0].source, 'audius'); assert.ok(r.errors.archive, 'archive failure reported, not thrown');
  assert.deepEqual(r.albums.map(a => a.source), ['musicbrainz', 'audius']); assert.equal(r.playlists.length, 1); assert.equal(r.artists.length, 2); assert.deepEqual(r.genres.map(g => g.id), ['opm']);
  assert.deepEqual(H.matchGenres('opm').map(g => g.id), ['opm']); assert.equal((await H.smartSearch('x')).songs.length, 0);
  const off = await H.smartSearch('ben', { f, enabled: { audius: false, archive: false, musicbrainz: false } }); assert.equal(off.songs.length, 0);
});
test('hub: alternative matching ranks exact matches first, flags remixes and never auto-picks a loose match', async () => {
  O.resetAudiusHost();
  const f = hubFetch({ 'api.audius.co/v1/tracks/search': auSearchResp([{ id: 'r', title: 'Lifetime (Remix)', user: { name: 'Ben&Ben' }, duration: 250, is_streamable: true, is_downloadable: true }, { id: 'e', title: 'Lifetime', user: { name: 'Ben&Ben' }, duration: 246, is_streamable: true, is_downloadable: true }, { id: 'n', title: 'Lifetime', user: { name: 'Ben&Ben' }, duration: 245, is_streamable: true }]), 'api.audius.co': { data: ['https://api.audius.co'] } });
  const l = await H.findAlternatives({ id: 'x', key: 'x', title: 'Lifetime', artist: 'Ben&Ben', duration: 245 }, { f, enabled: { archive: false } });
  assert.ok(l[0].strict); assert.equal(l.find(a => a.track.title.includes('Remix')).strict, false); assert.deepEqual(l.find(a => a.track.title.includes('Remix')).flags, ['remix']);
  assert.equal(H.bestStrict(l).track.auId, 'e', 'auto-match picks the strict AND downloadable copy'); assert.equal(H.bestStrict(l.filter(a => !a.strict)), null);
  const none = await H.findAlternatives({ id: 'y', key: 'y', title: 'zzzz unknown', artist: 'nobody', duration: 10 }, { f, enabled: { archive: false } }); assert.equal(none.length, 0);
});
test('hub: album resolution matches each track on its own; unmatched tracks do not block the rest', async () => {
  O.resetAudiusHost();
  const f = hubFetch({ 'api.audius.co/v1/tracks/search': u => auSearchResp(u.includes('One') ? [{ id: '1', title: 'One', user: { name: 'A' }, duration: 200, is_streamable: true, is_downloadable: true }] : []), 'api.audius.co': { data: ['https://api.audius.co'] } });
  const out = await H.resolveAlbum({ name: 'EP', by: 'A', tracks: [{ n: 1, title: 'One', artist: 'A', duration: 201 }, { n: 2, title: 'Two', artist: 'A', duration: 100 }] }, { f, enabled: { archive: false } });
  assert.equal(out.length, 2); assert.equal(out[0].match.auId, '1'); assert.ok(H.canDownload(out[0].match)); assert.equal(out[1].match, null);
});
test('v4.6 Android native layer: plugin registered, WorkManager wired, data-sync foreground service, verification before success', () => {
  const java = n => readFileSync(new URL('../native/android/' + n, import.meta.url), 'utf8');
  assert.match(java('MainActivity.java'), /registerPlugin\(LumaNativePlugin\.class\);\s*super\.onCreate/);
  const p = java('LumaNativePlugin.java'); for (const m of ['download', 'pause', 'cancel', 'status', 'remove', 'storage', 'setPlaybackLock', 'requestNotifications']) assert.match(p, new RegExp('public void ' + m + '\\(PluginCall'), m);
  const w = java('DownloadWorker.java'); assert.match(w, /FOREGROUND_SERVICE_TYPE_DATA_SYNC/); assert.match(w, /Range/); assert.match(w, /sniff\(part\)/); assert.match(w, /part\.length\(\) != total/); assert.doesNotMatch(w, /getContentLengthLong\(\)/, 'API 24+ call would break minSdk 22');
  const s = readFileSync(new URL('../scripts/android-native.mjs', import.meta.url), 'utf8'); assert.match(s, /androidx\.work:work-runtime/); assert.match(s, /FOREGROUND_SERVICE_DATA_SYNC/); assert.match(s, /SystemForegroundService/);
  assert.match(readFileSync(new URL('../.github/workflows/android.yml', import.meta.url), 'utf8'), /node scripts\/android-native\.mjs/);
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

/* ---------------- v4.7: word-by-word lyrics sources, matching, translation, romanization, karaoke ---------------- */
import * as LY from '../js/lyrics.js';
test('v4.7 Enhanced LRC (LRCLIB word tags) parses into timed words', () => {
  const l = c.parseLRC('[00:12.00]<00:12.00>Hello <00:12.50>dear <00:13.10>world\n[00:15.00]Plain line');
  assert.equal(l.length, 2); assert.deepEqual(l[0].words.map(w => [w.t, w.text]), [[12, 'Hello '], [12.5, 'dear '], [13.1, 'world']]); assert.equal(l[0].text, 'Hello dear world'); assert.equal(l[1].words, undefined);
  assert.ok(c.hasWordTiming(l)); assert.equal(c.activeWord(l[0], 12.6), 1);
});
test('v4.7 NetEase yrc: word timing parsed, credit / copyright lines and JSON lines dropped, converted to Enhanced LRC', () => {
  const yrc = ['{"t":0,"c":[{"tx":"作词: "},{"tx":"Someone"}]}', '[1,4890](1,270,0)词(270,270,0)版(540,270,0)权(810,270,0)管(1080,270,0)理(1350,270,0)方(1620,270,0)：(1890,270,0)某公司',
    '[22310,3000](22310,2880,0)都 (25190,310,0)是(25500,290,0)勇(25790,230,0)敢(26020,400,0)的', '[30000,2000](30000,500,0)Hello (30500,600,0)world'].join('\n');
  const p = LY.parseYRC(yrc); assert.equal(p.length, 2); assert.equal(p[0].text, '都 是勇敢的'); assert.equal(p[0].t, 22.31); assert.deepEqual(p[0].words.map(w => w.t), [22.31, 25.19, 25.5, 25.79, 26.02]); assert.equal(p[1].words[1].text, 'world');
  const lrc = LY.yrcToLRC(yrc); assert.equal(lrc.split('\n')[0], '[00:22.31]<00:22.31>都 <00:25.19>是<00:25.50>勇<00:25.79>敢<00:26.02>的');
  const back = c.parseLRC(lrc); assert.equal(back[1].words.length, 2); assert.ok(c.hasWordTiming(back));
  assert.equal(LY.cleanLRC('{"t":0}\n[00:00.00] 作词 : X\n[00:01.00] 制作人 : Y\n[00:09.48]The club\n[00:10.00]'), '[00:09.48]The club');
});
test('v4.7 translation / romanization lines are aligned to lyric lines by time', () => {
  const lines = c.parseLRC('[00:09.48]The club\n[00:11.75]So the bar\n[00:20.00]Same');
  assert.deepEqual(LY.alignByTime(lines, '[00:09.48]夜店\n[00:11.70]所以酒吧\n[00:30.00]远'), ['夜店', '所以酒吧', '']);
});
test('v4.7 source matching: duration, title and artist decide; wrong songs and remixes lose', () => {
  const want = { title: 'Shape of You', artist: 'Ed Sheeran', duration: 234 };
  assert.equal(LY.scoreCandidate(want, { title: 'Shape of You', artist: 'Ed Sheeran', duration: 280, text: 'x' }), -1, 'duration > 20 s off');
  assert.equal(LY.scoreCandidate(want, { title: 'Perfect', artist: 'Ed Sheeran', duration: 234, text: 'x' }), -1, 'other title');
  assert.equal(LY.scoreCandidate(want, { title: 'Shape of You', artist: 'Major Lazer', duration: 234, text: 'x' }), -1, 'other artist');
  const r = LY.rankCandidates(want, [
    { source: 'LRCLIB', title: 'Shape of You', artist: 'Ed Sheeran', duration: 234, text: 'a', synced: true },
    { source: 'NetEase', title: 'Shape of You (Galantis Remix)', artist: 'Ed Sheeran, Galantis', duration: 236, text: 'b', synced: true, words: true },
    { source: 'Better Lyrics', title: 'Shape of You', artist: 'Ed Sheeran', duration: 234, text: 'c', synced: true, words: true },
    { source: 'LRCLIB', title: 'Shape Of You', artist: 'Ed Sheeran', duration: 233, text: 'd', synced: false }]);
  assert.deepEqual(r.map(x => x.source + ':' + x.text), ['Better Lyrics:c', 'LRCLIB:a', 'LRCLIB:d', 'NetEase:b'], 'the right recording (even plain) beats a remix');
  assert.ok(LY.artistMatch('IV of Spades', 'IV OF SPADES') === 1 && LY.artistMatch('BTS', 'BTS, Halsey') >= .85);
  assert.ok(LY.titleMatch('Jika Itu Yang Terbaik (Acoustic Blues Version)', 'Jika Itu Yang Terbaik') === 1);
});
test('v4.7 lyricsCandidates: native-only sources are skipped on the web, progress reported, best match first', async () => {
  const f = async u => ({ ok: true, json: async () => u.includes('/api/get') ? { id: 1, trackName: 'Mundo', artistName: 'IV of Spades', duration: 330, syncedLyrics: '[00:01.00]Ika’y aking mundo' } : [{ id: 2, trackName: 'Mundo', artistName: 'IV of Spades', duration: 350, plainLyrics: 'x' }] });
  const prog = []; const all = await LY.lyricsCandidates({ title: 'Mundo', artist: 'IV of Spades', duration: 331 }, { f, onProgress: (n, s) => prog.push(n + ':' + s) });
  assert.deepEqual(prog.filter(p => p.startsWith('Better') || p.startsWith('NetEase')), ['Better Lyrics:skipped', 'NetEase:skipped']); assert.ok(prog.includes('LRCLIB:found'));
  assert.equal(all[0].source, 'LRCLIB'); assert.equal(all[0].synced, true); assert.equal(all.length, 2);
  const get = async u => u.includes('cloudsearch') ? { result: { songs: [{ id: 9, name: 'Mundo', ar: [{ name: 'IV Of Spades' }], al: { name: 'Mundo' }, dt: 331000 }] } } : u.includes('lyric') ? { yrc: { lyric: '[1000,900](1000,400,0)Ika’y (1400,500,0)mundo\n[3000,900](3000,400,0)a (3400,500,0)b\n[5000,900](5000,400,0)c (5400,500,0)d' }, lrc: { lyric: '[00:01.00]x' }, tlyric: { lyric: '' } } : null;
  const all2 = await LY.lyricsCandidates({ title: 'Mundo', artist: 'IV of Spades', duration: 331 }, { f, get, enabled: { bl: false } });
  assert.equal(all2[0].source, 'NetEase'); assert.ok(all2[0].words);
});
test('v4.7 free translator response parsing + chunking + AI reply parsing', () => {
  assert.deepEqual(LY.parseGtxT([['mahal kita', 'ko'], ['salamat', 'ja']], 2), [{ text: 'mahal kita', lang: 'ko' }, { text: 'salamat', lang: 'ja' }]);
  assert.deepEqual(LY.parseGtxT(['mahal kita', 'ko'], 1), [{ text: 'mahal kita', lang: 'ko' }]);
  const ch = LY.chunkLines(Array(100).fill('a long lyric line here'), 300); assert.ok(ch.length > 5 && ch.flat().length === 100);
  assert.deepEqual(LY.parseAiArray('Sure!\n["isa", "", "tatlo"]', 4), ['isa', '', 'tatlo', '']); assert.throws(() => LY.parseAiArray('no list', 2));
  assert.ok(LY.sameLang('tl', 'fil') && LY.sameLang('zh-CN', 'zh') && !LY.sameLang('en', 'fil'));
  assert.ok(LY.looksEnglish("I'm in love with the shape of you, we push and pull like a magnet do") && !LY.looksEnglish('Ikaw ang aking mundo, mahal kita, hindi kita iiwan kailanman') && !LY.looksEnglish('사랑해요 정말로 오늘 밤은 너무 아름다워 좋아'));
});
test('v4.7 romanization: Hangul (linking, ㄹㄹ) and kana (digraphs, small tsu, long vowels) on the device', () => {
  assert.equal(LY.romanizeHangul('사랑해요'), 'saranghaeyo'); assert.equal(LY.romanizeHangul('정말로'), 'jeongmallo'); assert.equal(LY.romanizeHangul('아름다워'), 'areumdawo'); assert.equal(LY.romanizeHangul('좋아'), 'joa');
  assert.equal(LY.romanizeKana('ありがとう'), 'arigatou'); assert.equal(LY.romanizeKana('きょう'), 'kyou'); assert.equal(LY.romanizeKana('がっこう'), 'gakkou'); assert.equal(LY.romanizeKana('ラーメン'), 'raamen'); assert.equal(LY.romanizeKana('しゃしん'), 'shashin');
  assert.equal(LY.detectScript('사랑'), 'ko'); assert.equal(LY.detectScript('君が好き'), 'ja'); assert.equal(LY.detectScript('晴天'), 'zh'); assert.equal(LY.detectScript('hello'), null);
  assert.ok(LY.needsRoman(['hello', '사랑해']) && !LY.needsRoman(['hello']));
});
test('v4.7 karaoke mode switching: gain plan per mode and level', async () => {
  globalThis.window ||= globalThis; globalThis.navigator ||= {}; globalThis.document ||= { addEventListener() { } }; globalThis.Audio ||= class { addEventListener() { } };
  const { Engine } = await import('../js/engine.js');
  assert.deepEqual(Engine.vocalGains('off'), { dry: 1, inst: 0, leftIn: 0, voc: 0 });
  assert.deepEqual(Engine.vocalGains('instrumental', 0), { dry: 0, inst: 1, leftIn: 0, voc: 0 });
  assert.deepEqual(Engine.vocalGains('instrumental', .3), { dry: 0, inst: 1, leftIn: .3, voc: 0 });
  assert.deepEqual(Engine.vocalGains('vocal', .5), { dry: .3, inst: 0, leftIn: 0, voc: 1.5 });
  assert.deepEqual(Engine.vocalGains('vocal', 9), { dry: .6, inst: 0, leftIn: 0, voc: 1.5 }, 'level clamped');
  const e = new Engine(); assert.equal(e.setVocalMode('instrumental', .2), 'instrumental'); assert.equal(e.vlevel, .2); assert.equal(e.setVocalMode('bogus'), 'off'); // no AudioContext in Node: state only
});
test('v4.7 audio stream info (Details sheet) from file headers', () => {
  assert.deepEqual(c.audioInfo(new Uint8Array([0xFF, 0xFB, 0x90, 0x64, ...new Array(100).fill(0)])), { codec: 'MP3', sampleRate: 44100, channels: 2, bitrate: 128, vbr: false });
  const w = new Uint8Array(44); 'RIFF....WAVEfmt '.split('').forEach((ch, i) => w[i] = ch.charCodeAt(0)); const dv = new DataView(w.buffer); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, 48000, true); dv.setUint32(28, 192000, true); dv.setUint16(34, 16, true);
  assert.deepEqual(c.audioInfo(w), { codec: 'WAV (PCM)', channels: 2, sampleRate: 48000, bitrate: 1536, bits: 16 });
  assert.deepEqual(c.audioInfo(new Uint8Array([1, 2, 3])), {});
});
test('v4.7 new EQ presets cover 10 bands and the app stays video-free', () => {
  for (const n of ['Normal', 'Dance', 'Hip-Hop', 'Acoustic', 'Late Night']) assert.equal(c.EQ_PRESETS[n].length, 10);
  const t = readFileSync(new URL('../js/lyrics.js', import.meta.url), 'utf8'); assert.doesNotMatch(t, /youtube|youtu\.be|<video|innertube/i);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /js\/lyrics\.js/);
});
