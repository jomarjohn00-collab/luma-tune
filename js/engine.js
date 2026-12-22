// Audio engine: two decks (real crossfade) -> vocal/instrumental stage -> 10-band EQ -> bass/treble -> width -> compressor -> master.
import { EQ_FREQS } from './core.js';
export class Engine extends EventTarget {
  constructor() {
    super(); this.latencyHint = 'balanced'; this.unloadPitch = true; this.trim = [null, null]; this.preloaded = null; this.decks = [new Audio(), new Audio()]; this.cur = 0; this.crossfade = 0; this.url = [null, null]; this.fading = false; this.speed = 1; this.keepPitch = true;
    this.decks.forEach(a => { a.preload = 'auto'; a.crossOrigin = 'anonymous'; a.addEventListener('ended', () => { if (a === this.deck) this.emit('ended'); }); a.addEventListener('timeupdate', () => { if (a === this.deck) { this.emit('time'); this._maybeFade(); this._trimEnd(); } }); a.addEventListener('play', () => a === this.deck && this.emit('state')); a.addEventListener('pause', () => a === this.deck && !this.fading && this.emit('state')); a.addEventListener('error', () => { if (a === this.deck && a.getAttribute('src')) this.emit('error', { code: a.error?.code || 0, message: a.error?.message || '' }); }); a.addEventListener('stalled', () => a === this.deck && this.emit('stalled')); });
    this.pitch = 0; this.pitchNode = null; this.pitchLite = false; this.balance = 0;
    // Recover the audio graph after device changes (headphones unplugged, Bluetooth switch) or the OS suspending the context.
    navigator.mediaDevices?.addEventListener?.('devicechange', () => { this.emit('devicechange'); if (this.ctx && this.ctx.state !== 'running' && !this.deck.paused) this.ctx.resume().catch(() => { }); });
    document.addEventListener?.('visibilitychange', () => { if (!document.hidden && this.ctx && this.ctx.state !== 'running' && !this.deck.paused) this.ctx.resume().catch(() => { }); });
  }
  get deck() { return this.decks[this.cur]; } get other() { return this.decks[1 - this.cur]; }
  emit(n, d) { this.dispatchEvent(new CustomEvent(n, { detail: d })); }
  _init() {
    if (this.ctx) return; const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    let c; try { c = this.ctx = new C({ latencyHint: this.latencyHint }); } catch { c = this.ctx = new C(); }
    this.norm = []; this.deckGain = this.decks.map((a, i) => { const s = c.createMediaElementSource(a), n = c.createGain(), g = c.createGain(); s.connect(n); n.connect(g); this.norm[i] = n; return g; });
    this.mix = c.createGain(); this.deckGain.forEach(g => g.connect(this.mix));
    // v4.7 karaoke stage (permanent wiring; modes only move gains, so switching is click-free and costs nothing when off).
    //   mid = (L+R)/2 (centre: lead vocal, kick, bass) · side = (L-R)/2 (stereo instruments, reverb)
    //   Instrumental: L' = side + keep(mid), R' = -side + keep(mid); keep = mid below ~150 Hz (bass/kick) + above ~8 kHz (air/cymbals)
    //                 + `level` × the vocal band of mid (how much voice is left in, 0..1).
    //   Vocals only:  vocal band of mid (150 Hz – 8 kHz, side already cancelled) + `level` × the original mix (backing bleed).
    this.vmode = 'off'; this.vlevel = 0; this.stage = c.createGain(); this.dry = c.createGain(); this.mix.connect(this.dry); this.dry.connect(this.stage);
    this.split = c.createChannelSplitter(2); this.mix.connect(this.split);
    const mid = c.createGain(); mid.gain.value = .5; this.split.connect(mid, 0); this.split.connect(mid, 1);
    const inv = c.createGain(); inv.gain.value = -1; this.split.connect(inv, 1);
    const side = c.createGain(); side.gain.value = .5; this.split.connect(side, 0); inv.connect(side);
    const bq = (type, f, q = .7071) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    const chain = (src, ...ns) => { let x = src; for (const n of ns) { x.connect(n); x = n; } return x; };
    const lowKeep = chain(mid, bq('lowpass', 150), bq('lowpass', 150)), highKeep = chain(mid, bq('highpass', 8000), bq('highpass', 8000));
    this.vband = chain(mid, bq('highpass', 150), bq('highpass', 150), bq('lowpass', 8000), bq('lowpass', 8000));
    this.instBus = c.createGain(); this.instBus.gain.value = 0; this.merge = c.createChannelMerger(2);
    this.keepG = c.createGain(); lowKeep.connect(this.keepG); highKeep.connect(this.keepG);
    this.leftIn = c.createGain(); this.vband.connect(this.leftIn); this.leftIn.gain.value = 0;   // voice left in (instrumental)
    const sideR = c.createGain(); sideR.gain.value = -1; side.connect(sideR);
    // instrumental: left = side + keep + leftIn ; right = -side + keep + leftIn  (summed inside two per-channel buses)
    const busL = c.createGain(), busR = c.createGain(); side.connect(busL); sideR.connect(busR); [this.keepG, this.leftIn].forEach(g => { g.connect(busL); g.connect(busR); });
    busL.connect(this.instBus); this.instBusR = c.createGain(); this.instBusR.gain.value = 0; busR.connect(this.instBusR);
    this.instBus.connect(this.merge, 0, 0); this.instBusR.connect(this.merge, 0, 1);
    this.vocG = c.createGain(); this.vocG.gain.value = 0; this.vband.connect(this.vocG); this.vocG.connect(this.merge, 0, 0); this.vocG.connect(this.merge, 0, 1);
    this.merge.connect(this.stage);
    // Keep the graph alive in the background: if the OS suspends / interrupts the context while a song plays, resume it.
    c.onstatechange = () => { if (c.state !== 'running' && c.state !== 'closed' && !this.deck.paused) c.resume().catch(() => { }); this.emit('ctxstate', c.state); };
    this.eq = EQ_FREQS.map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0; return b; });
    this.bass = c.createBiquadFilter(); this.bass.type = 'lowshelf'; this.bass.frequency.value = 90;
    this.treble = c.createBiquadFilter(); this.treble.type = 'highshelf'; this.treble.frequency.value = 6000;
    this.widthSplit = c.createChannelSplitter(2); this.widthMerge = c.createChannelMerger(2);
    this.comp = c.createDynamicsCompressor(); this.master = c.createGain(); this.pan = c.createStereoPanner ? c.createStereoPanner() : null; this.analyser = c.createAnalyser(); this.analyser.fftSize = 128;
    this.compOn = false; this._chain();
  }
  _chain() {
    const usePitch = this.pitchNode && this.pitch !== 0; // bypassed (disconnected) at 0 semitones: no latency, no CPU
    const nodes = [this.stage, ...(usePitch ? [this.pitchNode] : []), ...this.eq, this.bass, this.treble];
    try { [this.stage, this.pitchNode, ...this.eq, this.bass, this.treble, this.comp, this.master, this.pan, this.analyser].forEach(n => n && n.disconnect()); } catch { }
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    let last = nodes[nodes.length - 1];
    if (this.compOn) { last.connect(this.comp); last = this.comp; }
    last.connect(this.master); last = this.master; if (this.pan) { last.connect(this.pan); last = this.pan; }
    last.connect(this.analyser); this.analyser.connect(this.ctx.destination);
  }
  get pitchSupported() { return !!((window.AudioContext || window.webkitAudioContext) && window.AudioWorkletNode); }
  // TRUE independent pitch shift (phase vocoder in an AudioWorklet, js/pitch-worklet.js). Playback speed/duration is unchanged.
  async setPitch(semitones, lite = this.pitchLite) {
    this._init(); this.pitch = Math.max(-12, Math.min(12, Math.round(+semitones * 2) / 2 || 0)); if (!this.ctx) return false;
    if (this.pitch !== 0 && (!this.pitchNode || lite !== this.pitchLite)) {
      if (!this.pitchSupported) { this.pitch = 0; this.emit('pitch-unsupported'); return false; }
      try {
        if (!this._wl) this._wl = this.ctx.audioWorklet.addModule(new URL('./pitch-worklet.js', import.meta.url).href); await this._wl;
        this.pitchLite = lite; try { this.pitchNode?.disconnect(); } catch { }
        this.pitchNode = new AudioWorkletNode(this.ctx, 'luma-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { frameSize: lite ? 1024 : 2048 } });
      } catch (e) { console.warn('pitch worklet failed', e); this.pitch = 0; this.emit('pitch-unsupported'); return false; }
    }
    if (this.pitchNode) this.pitchNode.parameters.get('semitones').setValueAtTime(this.pitch, this.ctx.currentTime);
    if (this.pitch === 0 && this.unloadPitch && this.pitchNode) { try { this.pitchNode.disconnect(); this.pitchNode.port?.close?.(); } catch { } this.pitchNode = null; } // free the worklet while unused
    this._chain(); return true;
  }
  setBalance(v) { this._init(); this.balance = Math.max(-1, Math.min(1, +v || 0)); if (this.pan) this.pan.pan.value = this.balance; }
  get outputSelectable() { return !!(this.ctx && this.ctx.setSinkId); }
  async setOutput(id) { this._init(); if (this.ctx?.setSinkId) { await this.ctx.setSinkId(id || ''); return true; } return false; }
  // 'off' | 'instrumental' | 'vocal'. level 0..1: instrumental = how much voice stays in, vocal = how much backing stays in.
  // Real-time mid/side processing on the playback graph (works with the screen off) — an approximation, not AI stem separation.
  setVocalMode(m, level = this.vlevel) {
    this._init(); this.vmode = ['instrumental', 'vocal'].includes(m) ? m : 'off'; this.vlevel = Math.max(0, Math.min(1, +level || 0)); if (!this.ctx) return this.vmode; const t = this.ctx.currentTime, k = this.vlevel, ramp = (p, v) => p.setTargetAtTime(v, t, .03);
    const inst = this.vmode === 'instrumental', voc = this.vmode === 'vocal';
    ramp(this.dry.gain, this.vmode === 'off' ? 1 : voc ? k * .6 : 0); ramp(this.instBus.gain, inst ? 1 : 0); ramp(this.instBusR.gain, inst ? 1 : 0);
    ramp(this.keepG.gain, 1); ramp(this.leftIn.gain, inst ? k : 0); ramp(this.vocG.gain, voc ? 1.5 : 0); return this.vmode;
  }
  setVocalLevel(level) { return this.setVocalMode(this.vmode, level); }
  static vocalGains(m, k = 0) { // the same gain plan as setVocalMode, as plain numbers (unit-tested)
    const inst = m === 'instrumental', voc = m === 'vocal'; k = Math.max(0, Math.min(1, +k || 0));
    return { dry: m === 'instrumental' || voc ? (voc ? k * .6 : 0) : 1, inst: inst ? 1 : 0, leftIn: inst ? k : 0, voc: voc ? 1.5 : 0 };
  }
  // True when the graph outputs digital silence while the element is playing (a cross-origin source without CORS mutes Web Audio).
  silent() { const a = this.levels(); if (!a || this.deck.paused || !this.deck.currentTime || this.deck.volume === 0) return false; let s = 0; for (const v of a) s += v; return s === 0; }
  async load(blobOrUrl, autoplay = true) {
    this._init(); if (autoplay) await this.ctx?.resume?.(); const d = this.deck;
    if (this.url[this.cur]?.startsWith('blob:')) URL.revokeObjectURL(this.url[this.cur]);
    const u = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl); this.url[this.cur] = u;
    this.preloaded = null; this.trim[this.cur] = null; d.src = u; this._applyRate(d); this.deckGain?.[this.cur] && (this.deckGain[this.cur].gain.cancelScheduledValues(0), this.deckGain[this.cur].gain.value = 1); if (autoplay) await d.play().catch(e => { if (e?.name === 'NotAllowedError') this.emit('blocked'); else if (e?.name !== 'AbortError') this.emit('error', { code: -1, message: e?.message || String(e) }); });
  }
  async crossTo(blobOrUrl) { // overlap next track over the current one
    if (!this.crossfade || this.deck.paused) return this.load(blobOrUrl);
    this._init(); const old = this.cur, nu = 1 - this.cur, t = this.ctx.currentTime, d = this.crossfade; this.fading = true;
    const u = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    if (this.url[nu]?.startsWith('blob:')) URL.revokeObjectURL(this.url[nu]); this.url[nu] = u;
    const nd = this.decks[nu]; nd.src = u; this._applyRate(nd); this.deckGain[nu].gain.cancelScheduledValues(t); this.deckGain[nu].gain.setValueAtTime(0, t); this.deckGain[nu].gain.linearRampToValueAtTime(1, t + d);
    this.deckGain[old].gain.cancelScheduledValues(t); this.deckGain[old].gain.setValueAtTime(this.deckGain[old].gain.value, t); this.deckGain[old].gain.linearRampToValueAtTime(0, t + d);
    this.preloaded = null; this.trim[nu] = null; this.cur = nu; await nd.play().catch(() => { }); setTimeout(() => { this.decks[old].pause(); this.fading = false; this.emit('state'); }, d * 1000 + 80);
  }
  // Gapless (where possible): the next file is loaded into the idle deck ahead of time and started the moment the current one ends.
  preload(blobOrUrl, id) { if (this.fading) return; const nu = 1 - this.cur, nd = this.decks[nu]; const u = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    if (this.url[nu]?.startsWith('blob:')) URL.revokeObjectURL(this.url[nu]); this.url[nu] = u; nd.src = u; nd.preload = 'auto'; this._applyRate(nd); nd.load?.(); this.trim[nu] = null; this.preloaded = id; }
  async playPreloaded() { this._init(); const old = this.cur, nu = 1 - old; this.decks[old].pause(); this.cur = nu; this.preloaded = null; if (this.deckGain) { this.deckGain[nu].gain.cancelScheduledValues(0); this.deckGain[nu].gain.value = 1; } await this.ctx?.resume?.(); await this.deck.play().catch(e => { if (e?.name === 'NotAllowedError') this.emit('blocked'); }); }
  // Skip silence: trim points from analysis; seek past leading silence, end early on trailing silence.
  setTrim(tr) { this.trim[this.cur] = tr && tr.end > tr.start ? tr : null; const d = this.deck; if (this.trim[this.cur] && this.trim[this.cur].start > .25 && d.currentTime < this.trim[this.cur].start) this.seek(this.trim[this.cur].start); }
  get effEnd() { const t = this.trim[this.cur], d = this.deck.duration; return t && d && t.end < d - .4 ? t.end : d; }
  _trimEnd() { const t = this.trim[this.cur], d = this.deck; if (!t || !d.duration || this.fading) return; if (t.end < d.duration - .4 && d.currentTime >= t.end && !d.paused) { this.trim[this.cur] = null; d.pause(); this.emit('ended'); } }
  setTrackGain(db) { this._init(); if (this.norm) this.norm[this.cur].gain.value = Math.pow(10, (+db || 0) / 20); }
  _maybeFade() { const d = this.deck, end = this.effEnd; if (this.crossfade && end && !this.fading && end - d.currentTime < this.crossfade && !this._asked) { this._asked = true; this.emit('near-end'); } if (end - d.currentTime > this.crossfade + 1) this._asked = false; }
  _applyRate(d) { d.playbackRate = this.speed; d.preservesPitch = d.mozPreservesPitch = d.webkitPreservesPitch = this.keepPitch; }
  setSpeed(v, keepPitch = true) { this.speed = v; this.keepPitch = keepPitch; this.decks.forEach(d => this._applyRate(d)); }
  setEq(i, g) { this._init(); if (this.eq) this.eq[i].gain.value = g; }
  setBass(g) { this._init(); if (this.bass) this.bass.gain.value = g; } setTreble(g) { this._init(); if (this.treble) this.treble.gain.value = g; }
  setNormalize(on) { this._init(); this.compOn = on; if (this.ctx) { this.comp.threshold.value = -24; this.comp.ratio.value = 6; this.comp.knee.value = 20; this.master.gain.value = on ? 1.4 : 1; this._chain(); } }
  setVolume(v) { this.decks.forEach(d => d.volume = v); }
  setMono(on) { this._init(); if (!this.ctx) return; /* mono: downmix via channelCount */ this.master.channelCount = on ? 1 : 2; this.master.channelCountMode = 'explicit'; }
  levels() { if (!this.analyser) return null; const a = new Uint8Array(this.analyser.frequencyBinCount); this.analyser.getByteFrequencyData(a); return a; }
  play() { this._init(); this.ctx?.resume?.(); return this.deck.play(); } pause() { this.deck.pause(); }
  seek(t) { if (isFinite(t)) this.deck.currentTime = Math.max(0, t); }
}
