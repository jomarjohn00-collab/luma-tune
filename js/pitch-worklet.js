// LUMA TUNE — independent pitch shifter (AudioWorklet). Changes pitch WITHOUT changing playback speed/duration.
// Algorithm: short-time Fourier transform phase vocoder with bin-frequency scaling (after S. M. Bernsee, "Pitch Shifting
// Using The Fourier Transform", WOL licence-free description), re-implemented in plain JS with typed arrays.
// Latency = frameSize - hop samples (~32 ms at 48 kHz with frameSize 2048, overlap 4). Pure JS (no WASM build step) so it
// runs on GitHub Pages and in the Android WebView without extra tooling; frameSize 1024 is used as the "lite" mode for slow phones.
class LumaPitchCore {
  constructor(sampleRate = 48000, frameSize = 2048, overlap = 4) {
    this.sr = sampleRate; this.N = frameSize; this.os = overlap; this.hop = frameSize / overlap; this.lat = frameSize - this.hop;
    const N = this.N, half = N / 2 + 1;
    this.inF = new Float32Array(N); this.outF = new Float32Array(N); this.acc = new Float32Array(2 * N);
    this.re = new Float64Array(N); this.im = new Float64Array(N);
    this.lastPh = new Float64Array(half); this.sumPh = new Float64Array(half);
    this.aMag = new Float64Array(half); this.aPh = new Float64Array(half); this.peaks = new Int32Array(half); this.aFrq = new Float64Array(half); this.sMag = new Float64Array(half); this.sFrq = new Float64Array(half);
    this.win = new Float64Array(N); for (let k = 0; k < N; k++) this.win[k] = -.5 * Math.cos(2 * Math.PI * k / N) + .5;
    this.rover = this.lat; this.ratio = 1;
    // FFT tables
    this.rev = new Uint32Array(N); const bits = Math.log2(N); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r; }
    this.cos = new Float64Array(N / 2); this.sin = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / N); this.sin[i] = Math.sin(2 * Math.PI * i / N); }
    // window-overlap gain normalisation (Hann analysis * Hann synthesis summed over `overlap` frames)
    let s = 0; for (let k = 0; k < N; k++) s += this.win[k] * this.win[k]; this.gain = 1 / (s / this.hop);
  }
  fft(sign) { // in-place radix-2, sign=-1 forward, +1 inverse (unnormalised)
    const N = this.N, re = this.re, im = this.im, rev = this.rev;
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= N; size <<= 1) {
      const h = size >> 1, step = N / size;
      for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
        const wr = this.cos[k], wi = sign * this.sin[k], a = i + j, b = a + h;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  reset() { this.inF.fill(0); this.outF.fill(0); this.acc.fill(0); this.lastPh.fill(0); this.sumPh.fill(0); this.rover = this.lat; }
  process(input, output) { // Float32Array in -> Float32Array out (same length)
    const N = this.N, hop = this.hop, os = this.os, half = N / 2, expct = 2 * Math.PI * hop / N, fpb = this.sr / N, ratio = this.ratio;
    for (let i = 0; i < input.length; i++) {
      this.inF[this.rover] = input[i]; output[i] = this.outF[this.rover - this.lat]; this.rover++;
      if (this.rover < N) continue;
      this.rover = this.lat;
      const re = this.re, im = this.im, win = this.win;
      for (let k = 0; k < N; k++) { re[k] = this.inF[k] * win[k]; im[k] = 0; }
      this.fft(-1);
      // 1) analysis: magnitude, phase and true (instantaneous) frequency of every bin
      let maxMag = 0;
      for (let k = 0; k <= half; k++) {
        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]), ph = Math.atan2(im[k], re[k]);
        let d = ph - this.lastPh[k]; this.lastPh[k] = ph; d -= k * expct;
        d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));               // wrap to [-pi, pi]
        this.aMag[k] = mag; this.aPh[k] = ph; this.aFrq[k] = (k + os * d / (2 * Math.PI)) * fpb; if (mag > maxMag) maxMag = mag;
      }
      // 2) peak picking (Laroche & Dolson 1999, "New phase-vocoder techniques for pitch-shifting"):
      //    each spectral peak and its region of influence is moved as one block and phase-rotated coherently.
      const pk = this.peaks; let np = 0, floor = maxMag * 1e-5;
      for (let k = 2; k <= half - 2; k++) { const m = this.aMag[k]; if (m > floor && m > this.aMag[k - 1] && m >= this.aMag[k + 1] && m > this.aMag[k - 2] && m >= this.aMag[k + 2]) pk[np++] = k; }
      this.sMag.fill(0); this.sFrq.fill(0); // sMag/sFrq reused as output real/imag (one-sided)
      const Yr = this.sMag, Yi = this.sFrq;
      for (let i = 0; i < np; i++) {
        const p = pk[i], lo = i === 0 ? 0 : Math.ceil((pk[i - 1] + p) / 2), hi = i === np - 1 ? half : Math.floor((p + pk[i + 1]) / 2);
        const tgt = Math.round(p * ratio); if (tgt > half || tgt < 0) continue; const sh = tgt - p;
        const phNew = this.sumPh[tgt] + 2 * Math.PI * this.aFrq[p] * ratio * hop / this.sr; const rot = phNew - this.aPh[p];
        const cr = Math.cos(rot), ci = Math.sin(rot);
        for (let k = lo; k <= hi; k++) { const o = k + sh; if (o < 0 || o > half) continue; const m = this.aMag[k], ph = this.aPh[k]; const xr = m * Math.cos(ph), xi = m * Math.sin(ph); Yr[o] += xr * cr - xi * ci; Yi[o] += xr * ci + xi * cr; }
      }
      for (let k = 0; k <= half; k++) { this.sumPh[k] = Math.atan2(Yi[k], Yr[k]); re[k] = Yr[k]; im[k] = Yi[k]; }
      for (let k = 1; k < half; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; } // conjugate-symmetric spectrum -> real output
      this.fft(1);
      const sc = this.gain / N; // inverse FFT scale 1/N and Hann^2 overlap-add normalisation
      for (let k = 0; k < N; k++) this.acc[k] += win[k] * re[k] * sc;
      for (let k = 0; k < hop; k++) this.outF[k] = this.acc[k];
      this.acc.copyWithin(0, hop, hop + N); this.acc.fill(0, N, 2 * N);
      this.inF.copyWithin(0, hop, N);
    }
    return output;
  }
}
globalThis.LumaPitchCore = LumaPitchCore;

if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
  class LumaPitchProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() { return [{ name: 'semitones', defaultValue: 0, minValue: -24, maxValue: 24, automationRate: 'k-rate' }]; }
    constructor(opts) { super(); const fs = opts?.processorOptions?.frameSize || 2048; this.fs = fs; this.cores = []; this.port.onmessage = e => { if (e.data?.reset) this.cores.forEach(c => c.reset()); }; }
    process(inputs, outputs, params) {
      const inp = inputs[0], out = outputs[0]; if (!out) return true; const st = params.semitones[0]; const ratio = Math.pow(2, st / 12);
      for (let ch = 0; ch < out.length; ch++) {
        const x = inp && inp[ch] ? inp[ch] : (inp && inp[0]) || null; if (!x) { out[ch].fill(0); continue; }
        if (!this.cores[ch]) this.cores[ch] = new LumaPitchCore(sampleRate, this.fs, 4);
        const c = this.cores[ch]; c.ratio = ratio; c.process(x, out[ch]);
      }
      return true;
    }
  }
  registerProcessor('luma-pitch', LumaPitchProcessor);
}
