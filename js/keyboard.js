// On-screen piano keyboard.
import { noteName } from './midifile.js';

const BLACK = new Set([1, 3, 6, 8, 10]);

export class Keyboard {
  constructor(el, { low = 48, high = 84, onNoteOn, onNoteOff }) {
    this.el = el;
    this.low = low;
    this.high = high;
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.keys = new Map();
    this.counts = new Map();
    this.pointers = new Map(); // pointerId -> note (multi-touch)
    this.labels = {};
    this.render();
    this.bind();
  }

  setRange(low, high) {
    if (low === this.low && high === this.high) return;
    this.low = low;
    this.high = high;
    this.render();
  }

  render() {
    this.el.innerHTML = '';
    this.keys = new Map();
    const whites = [];
    for (let n = this.low; n <= this.high; n++) if (!BLACK.has(n % 12)) whites.push(n);
    const w = 100 / whites.length;
    let wi = 0;
    for (let n = this.low; n <= this.high; n++) {
      const k = document.createElement('div');
      k.dataset.note = n;
      k.title = noteName(n);
      if (BLACK.has(n % 12)) {
        k.className = 'key black';
        k.style.left = `${wi * w - w * 0.3}%`;
        k.style.width = `${w * 0.6}%`;
      } else {
        k.className = 'key white';
        k.style.left = `${wi * w}%`;
        k.style.width = `${w}%`;
        if (n % 12 === 0) {
          const label = document.createElement('span');
          label.textContent = noteName(n);
          k.appendChild(label);
        }
        wi++;
      }
      if ((this.counts.get(n) || 0) > 0) k.classList.add('active');
      this.el.appendChild(k);
      this.keys.set(n, k);
    }
    this.setLabels(this.labels);
  }

  bind() {
    const noteAt = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const k = el?.closest?.('.key');
      return k && this.el.contains(k) ? Number(k.dataset.note) : null;
    };
    const release = (id) => {
      const n = this.pointers.get(id);
      if (n !== undefined) {
        this.pointers.delete(id);
        this.onNoteOff?.(n);
      }
    };
    this.el.addEventListener('pointerdown', (e) => {
      const n = noteAt(e);
      if (n === null) return;
      e.preventDefault();
      release(e.pointerId);
      this.pointers.set(e.pointerId, n);
      this.onNoteOn?.(n, 100);
    });
    // Slide between keys (glissando); works for mouse and every finger.
    window.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const n = noteAt(e);
      if (n === this.pointers.get(e.pointerId)) return;
      release(e.pointerId);
      if (n !== null) {
        this.pointers.set(e.pointerId, n);
        this.onNoteOn?.(n, 100);
      }
    });
    window.addEventListener('pointerup', (e) => release(e.pointerId));
    window.addEventListener('pointercancel', (e) => release(e.pointerId));
  }

  /** Highlight a key. Reference-counted so several sources can press the same key. */
  press(note, on) {
    const c = Math.max(0, (this.counts.get(note) || 0) + (on ? 1 : -1));
    this.counts.set(note, c);
    this.keys.get(note)?.classList.toggle('active', c > 0);
  }

  clear() {
    this.counts.clear();
    for (const k of this.keys.values()) k.classList.remove('active');
  }

  /** Show computer-keyboard letters on keys. */
  setLabels(map) {
    this.labels = map;
    for (const k of this.keys.values()) k.querySelector('.kbd')?.remove();
    for (const [letter, note] of Object.entries(map)) {
      const k = this.keys.get(note);
      if (!k) continue;
      const s = document.createElement('span');
      s.className = 'kbd';
      s.textContent = letter.toUpperCase();
      k.appendChild(s);
    }
  }
}
