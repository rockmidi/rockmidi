import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi, noteName } from '../js/midifile.js';

const vlq = (n) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

function smf(tracks, ppq = 480, format = 1) {
  const bytes = [...ascii('MThd'), ...u32(6), ...u16(format), ...u16(tracks.length), ...u16(ppq)];
  for (const t of tracks) bytes.push(...ascii('MTrk'), ...u32(t.length), ...t);
  return new Uint8Array(bytes).buffer;
}

test('noteName', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(69), 'A4');
  assert.equal(noteName(61), 'C#4');
});

test('parses notes, tempo, running status and note-on velocity 0', () => {
  const track = [
    0, 0xff, 0x03, 4, ...ascii('Lead'),
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, // 500000 us/beat = 120 bpm
    0, 0x90, 60, 100, // C4 on
    ...vlq(480), 60, 0, // running status, vel 0 = off (0.5 s)
    0, 64, 90, // E4 on (running status)
    ...vlq(960), 0x80, 64, 0, // off after 1 s
    0, 0xff, 0x2f, 0,
  ];
  const song = parseMidi(smf([track]));
  assert.equal(song.trackCount, 1);
  assert.deepEqual(song.trackNames, ['Lead']);
  assert.equal(song.notes.length, 2);
  const [c, e] = song.notes;
  assert.equal(c.note, 60);
  assert.equal(c.velocity, 100);
  assert.ok(Math.abs(c.time - 0) < 1e-9);
  assert.ok(Math.abs(c.duration - 0.5) < 1e-9);
  assert.equal(e.note, 64);
  assert.ok(Math.abs(e.time - 0.5) < 1e-9);
  assert.ok(Math.abs(e.duration - 1) < 1e-9);
  assert.ok(Math.abs(song.duration - 1.5) < 1e-9);
});

test('tempo change in one track applies to notes in another', () => {
  const conductor = [
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, // 120 bpm
    ...vlq(480), 0xff, 0x51, 3, 0x0f, 0x42, 0x40, // beat 1 -> 60 bpm
    0, 0xff, 0x2f, 0,
  ];
  const notes = [
    ...vlq(960), 0x91, 67, 80, // at beat 2
    ...vlq(480), 0x81, 67, 0, // one beat later
    0, 0xff, 0x2f, 0,
  ];
  const song = parseMidi(smf([conductor, notes]));
  const [n] = song.notes;
  assert.equal(n.channel, 1);
  assert.ok(Math.abs(n.time - 1.5) < 1e-9, `time ${n.time}`); // 0.5 + 1.0
  assert.ok(Math.abs(n.duration - 1) < 1e-9);
});

test('skips sysex and program change without breaking running status', () => {
  const track = [
    0, 0xf0, 3, 0x7e, 0x7f, 0xf7,
    0, 0xc0, 5,
    0, 0x90, 60, 100,
    ...vlq(240), 0x80, 60, 0,
    0, 0xff, 0x2f, 0,
  ];
  const song = parseMidi(smf([track]));
  assert.equal(song.notes.length, 1);
  assert.ok(Math.abs(song.notes[0].duration - 0.25) < 1e-9);
});

test('rejects files that are not MIDI', () => {
  assert.throws(() => parseMidi(new Uint8Array(ascii('hello world, not midi')).buffer), /不是有效的 MIDI/);
});

test('rejects truncated files', () => {
  const buf = smf([[0, 0x90, 60, 100, ...vlq(480), 0x80, 60, 0]]);
  assert.throws(() => parseMidi(buf.slice(0, buf.byteLength - 6)), /不完整/);
});
