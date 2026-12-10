// Small polyphonic Web Audio synthesizer with a simple drum kit for MIDI channel 10.

export class Synth {
  constructor() {
    this.ctx = null;
    this.wave = 'triangle';
    this.volume = 0.5;
    this.live = new Map(); // note -> voice (live playing)
    this.sustain = false;
    this.sustained = new Set();
  }

  ensure() {
    if (!this.ctx) {
      // iOS 17+: play even when the ring/silent switch is on.
      if (navigator.audioSession) {
        try { navigator.audioSession.type = 'playback'; } catch { /* unsupported */ }
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const sr = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, sr, sr);
      const ch = this.noise.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get now() {
    return this.ensure().currentTime;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  static freq(note) {
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  _voice(note, velocity, when) {
    const ctx = this.ensure();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = this.wave;
    osc.frequency.value = Synth.freq(note);
    const peak = (velocity / 127) * 0.3;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.01);
    g.gain.setTargetAtTime(peak * 0.6, when + 0.01, 0.25);
    osc.connect(g).connect(this.master);
    osc.start(when);
    return { osc, g, end: Infinity };
  }

  _release(v, when) {
    const p = v.g.gain;
    if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(when);
    else p.cancelScheduledValues(when);
    p.setTargetAtTime(0, when, 0.08);
    v.osc.stop(when + 0.6);
    v.end = when + 0.6;
  }

  /** Live note on (virtual keyboard / MIDI input). */
  noteOn(note, velocity = 100) {
    const when = this.now;
    this.sustained.delete(note);
    const old = this.live.get(note);
    if (old) this._release(old, when);
    this.live.set(note, this._voice(note, velocity, when));
  }

  /** Live note off. */
  noteOff(note) {
    if (this.sustain) {
      if (this.live.has(note)) this.sustained.add(note);
      return;
    }
    const v = this.live.get(note);
    if (v) {
      this._release(v, this.now);
      this.live.delete(note);
    }
  }

  setSustain(on) {
    this.sustain = on;
    if (!on) {
      for (const n of this.sustained) this.noteOff(n);
      this.sustained.clear();
    }
  }

  allNotesOff() {
    this.sustain = false;
    this.sustained.clear();
    for (const n of [...this.live.keys()]) this.noteOff(n);
  }

  /** Schedule a complete note (file playback). Returns a handle that can be cut off. */
  schedule(note, velocity, when, duration, drum = false) {
    if (drum) return this._drum(note, velocity, when);
    const v = this._voice(note, velocity, when);
    this._release(v, when + duration);
    return v;
  }

  _drum(note, velocity, when) {
    const ctx = this.ensure();
    const g = ctx.createGain();
    const amp = (velocity / 127) * 0.5;
    g.connect(this.master);
    let src;
    let len;
    if (note === 35 || note === 36) { // kick
      src = ctx.createOscillator();
      src.frequency.setValueAtTime(150, when);
      src.frequency.exponentialRampToValueAtTime(45, when + 0.15);
      len = 0.3;
      src.connect(g);
    } else {
      src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      const snare = note === 38 || note === 40 || note === 37 || note === 39;
      f.type = snare ? 'bandpass' : 'highpass';
      f.frequency.value = snare ? 1800 : 7000;
      len = snare ? 0.2 : (note === 46 || note === 49 || note === 57 ? 0.4 : 0.06);
      src.connect(f).connect(g);
    }
    g.gain.setValueAtTime(amp, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + len);
    src.start(when);
    src.stop(when + len + 0.05);
    return { osc: src, g, end: when + len + 0.05 };
  }

  /** Immediately silence a scheduled handle. */
  kill(v) {
    try {
      const t = this.now;
      v.g.gain.cancelScheduledValues(t);
      v.g.gain.setValueAtTime(0, t);
      v.osc.stop(t + 0.01);
    } catch {
      /* already stopped */
    }
  }
}
