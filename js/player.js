// MIDI file player with a look-ahead scheduler.

const LOOKAHEAD = 0.2; // seconds of audio scheduled ahead
const INTERVAL = 25; // ms between scheduler runs

export class Player {
  constructor(synth, { onNote, onProgress, onEnd } = {}) {
    this.synth = synth;
    this.onNote = onNote;
    this.onProgress = onProgress;
    this.onEnd = onEnd;
    this.song = null;
    this.playing = false;
    this.offset = 0;
    this.active = [];
    this.timers = [];
  }

  load(song) {
    this.stop();
    this.song = song;
  }

  get position() {
    if (!this.playing) return this.offset;
    return this.synth.now - this.startTime;
  }

  play() {
    if (!this.song || this.playing) return;
    if (this.offset >= this.song.duration) this.offset = 0;
    const now = this.synth.now;
    this.startTime = now - this.offset + 0.05;
    const notes = this.song.notes;
    this.idx = 0;
    while (this.idx < notes.length && notes[this.idx].time < this.offset) this.idx++;
    this.playing = true;
    this.timer = setInterval(() => this.tick(), INTERVAL);
    this.tick();
  }

  tick() {
    const now = this.synth.now;
    const pos = now - this.startTime;
    const notes = this.song.notes;
    while (this.idx < notes.length && notes[this.idx].time < pos + LOOKAHEAD) {
      const n = notes[this.idx++];
      const when = Math.max(now, this.startTime + n.time);
      const drum = n.channel === 9;
      this.active.push(this.synth.schedule(n.note, n.velocity, when, n.duration, drum));
      if (this.onNote) {
        const dur = drum ? 0.1 : n.duration;
        const delay = (when - now) * 1000;
        this.timers.push(setTimeout(() => this.onNote(n.note, true), delay));
        this.timers.push(setTimeout(() => this.onNote(n.note, false), delay + dur * 1000));
      }
    }
    this.active = this.active.filter((v) => v.end > now);
    if (this.timers.length > 4000) this.timers = this.timers.slice(-2000);
    this.onProgress?.(Math.min(pos, this.song.duration), this.song.duration);
    if (pos >= this.song.duration) {
      this.stop();
      this.onEnd?.();
    }
  }

  _halt() {
    clearInterval(this.timer);
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const v of this.active) this.synth.kill(v);
    this.active = [];
  }

  pause() {
    if (!this.playing) return;
    this.offset = Math.max(0, this.position);
    this.playing = false;
    this._halt();
  }

  stop() {
    this.playing = false;
    this._halt();
    this.offset = 0;
    if (this.song) this.onProgress?.(0, this.song.duration);
  }

  seek(t) {
    const was = this.playing;
    this.pause();
    this._halt();
    this.offset = Math.max(0, Math.min(t, this.song?.duration ?? 0));
    if (this.song) this.onProgress?.(this.offset, this.song.duration);
    if (was) this.play();
  }
}
