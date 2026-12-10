// Standard MIDI File (.mid) parser. No DOM dependencies, so it also runs in Node.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(n) {
  return NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);
}

/**
 * Parse a Standard MIDI File.
 * @param {ArrayBuffer} buffer
 * @returns {{format:number, trackCount:number, ppq:number, duration:number, trackNames:string[],
 *            notes:{time:number,duration:number,note:number,velocity:number,channel:number,track:number}[]}}
 */
export function parseMidi(buffer) {
  const data = new DataView(buffer);
  const len = data.byteLength;
  let p = 0;

  const need = (n) => {
    if (p + n > len) throw new Error('MIDI 檔案不完整');
  };
  const u8 = () => { need(1); return data.getUint8(p++); };
  const u16 = () => { need(2); const v = data.getUint16(p); p += 2; return v; };
  const u32 = () => { need(4); const v = data.getUint32(p); p += 4; return v; };
  const str = (n) => {
    need(n);
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(data.getUint8(p + i));
    p += n;
    return s;
  };
  const vlq = () => {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = u8();
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new Error('MIDI 檔案格式錯誤（長度欄位）');
  };

  if (len < 14 || str(4) !== 'MThd') throw new Error('不是有效的 MIDI 檔案');
  const headerLen = u32();
  const format = u16();
  const trackCount = u16();
  const division = u16();
  p += headerLen - 6;
  if (division & 0x8000) throw new Error('不支援 SMPTE 時間格式的 MIDI 檔案');
  const ppq = division || 480;

  const raw = []; // {tick, order, kind, ...}
  const trackNames = [];
  let order = 0;

  for (let t = 0; t < trackCount && p + 8 <= len; t++) {
    const id = str(4);
    const chunkLen = u32();
    const end = Math.min(p + chunkLen, len);
    if (id !== 'MTrk') { p = end; continue; }

    let tick = 0;
    let status = 0;
    while (p < end) {
      tick += vlq();
      let b = u8();

      if (b === 0xff) { // meta event
        const type = u8();
        const l = vlq();
        need(l);
        if (type === 0x51 && l === 3) {
          const us = (data.getUint8(p) << 16) | (data.getUint8(p + 1) << 8) | data.getUint8(p + 2);
          raw.push({ tick, order: order++, kind: 'tempo', us });
        } else if (type === 0x03 && trackNames[t] === undefined) {
          let s = '';
          for (let i = 0; i < l; i++) s += String.fromCharCode(data.getUint8(p + i));
          trackNames[t] = s;
        }
        p += l;
        if (type === 0x2f) break; // end of track
        continue;
      }
      if (b === 0xf0 || b === 0xf7) { // sysex
        p += vlq();
        continue;
      }

      let d1;
      if (b & 0x80) {
        status = b;
        d1 = u8();
      } else {
        if (!status) throw new Error('MIDI 檔案格式錯誤（缺少狀態位元組）');
        d1 = b; // running status
      }
      const hi = status & 0xf0;
      const ch = status & 0x0f;
      const d2 = (hi === 0xc0 || hi === 0xd0) ? 0 : u8();

      if (hi === 0x90 && d2 > 0) {
        raw.push({ tick, order: order++, kind: 'on', note: d1, velocity: d2, channel: ch, track: t });
      } else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
        raw.push({ tick, order: order++, kind: 'off', note: d1, channel: ch, track: t });
      }
    }
    p = end;
  }

  // Sort by tick; at equal ticks: tempo first, then note-offs, then note-ons.
  const rank = { tempo: 0, off: 1, on: 2 };
  raw.sort((a, b) => a.tick - b.tick || rank[a.kind] - rank[b.kind] || a.order - b.order);

  // Convert ticks to seconds using the tempo map.
  let usPerBeat = 500000;
  let lastTick = 0;
  let lastSec = 0;
  const open = new Map(); // key -> stack of pending note-ons
  const notes = [];
  let duration = 0;

  for (const ev of raw) {
    const sec = lastSec + ((ev.tick - lastTick) * usPerBeat) / ppq / 1e6;
    lastTick = ev.tick;
    lastSec = sec;
    duration = Math.max(duration, sec);

    if (ev.kind === 'tempo') {
      usPerBeat = ev.us || 500000;
    } else if (ev.kind === 'on') {
      const key = ev.track * 2048 + ev.channel * 128 + ev.note;
      const n = { time: sec, duration: 0, note: ev.note, velocity: ev.velocity, channel: ev.channel, track: ev.track };
      if (!open.has(key)) open.set(key, []);
      open.get(key).push(n);
      notes.push(n);
    } else {
      const key = ev.track * 2048 + ev.channel * 128 + ev.note;
      const stack = open.get(key);
      if (stack && stack.length) {
        const n = stack.shift();
        n.duration = Math.max(0.01, sec - n.time);
      }
    }
  }
  // Notes never switched off: let them ring briefly.
  for (const stack of open.values()) {
    for (const n of stack) {
      n.duration = Math.max(0.25, duration - n.time);
    }
  }
  for (const n of notes) duration = Math.max(duration, n.time + n.duration);
  notes.sort((a, b) => a.time - b.time);

  return { format, trackCount, ppq, duration, trackNames: trackNames.filter(Boolean), notes };
}
