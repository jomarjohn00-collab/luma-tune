import test from 'node:test'; import assert from 'node:assert/strict';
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
import { readFileSync } from 'node:fs';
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
test('V4 package + app version are 4.0.0', () => {
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version, '4.0.0');
  assert.match(readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), /APP_VERSION = '4\.0\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'app_version','4\.0\.0'/);
  assert.match(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'), /'owner_email', 'jomarjohn00@gmail\.com'/);
});
test('V4 no secrets in frontend files', () => {
  for (const f of ['config.js', 'js/cloud.js', 'js/app.js', 'js/admin.js', 'index.html']) { const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.doesNotMatch(s, /service_role|sk-[A-Za-z0-9]{20,}|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/, f); }
});
