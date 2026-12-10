import { Synth } from './synth.js';
import { Keyboard } from './keyboard.js';
import { Player } from './player.js';
import { parseMidi, noteName } from './midifile.js';

const $ = (id) => document.getElementById(id);

const synth = new Synth();

// Mobile browsers only allow audio after a tap: unlock on the first touch/click.
const unlock = () => {
  synth.ensure();
  window.removeEventListener('touchend', unlock);
  window.removeEventListener('click', unlock);
};
window.addEventListener('touchend', unlock);
window.addEventListener('click', unlock);

const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
document.body.classList.toggle('touch', touch);
const narrow = window.matchMedia('(max-width: 700px)');

// ---------- Virtual keyboard ----------
const keyboard = new Keyboard($('keyboard'), {
  low: 36,
  high: 96,
  onNoteOn: (n, v) => playLive(n, v, touch ? '觸控' : '滑鼠'),
  onNoteOff: (n) => stopLive(n, '滑鼠'),
});

function playLive(note, velocity, source) {
  synth.noteOn(note, velocity);
  keyboard.press(note, true);
  $('last-note').textContent = `${noteName(note)}（${note}）力度 ${velocity}・${source}`;
}

function stopLive(note) {
  synth.noteOff(note);
  keyboard.press(note, false);
}

// ---------- Computer keyboard ----------
const LOWER = ['z', 's', 'x', 'd', 'c', 'v', 'g', 'b', 'h', 'n', 'j', 'm', ','];
const UPPER = ['q', '2', 'w', '3', 'e', 'r', '5', 't', '6', 'y', '7', 'u', 'i'];
let octave = 4; // octave of the lower row (Z = C4)
const held = new Map(); // key -> note

function keyMap() {
  const base = (octave + 1) * 12;
  const map = {};
  LOWER.forEach((k, i) => { map[k] = base + i; });
  UPPER.forEach((k, i) => { map[k] = base + 12 + i; });
  return map;
}

function setOctave(o) {
  octave = Math.max(1, Math.min(6, o));
  $('oct-label').textContent = touch || narrow.matches ? `C${octave}` : `Z = C${octave}`;
  // Narrow screens show two octaves starting at the chosen octave; wide screens show C2–C7.
  const base = (octave + 1) * 12;
  if (narrow.matches) keyboard.setRange(base, base + 24);
  else keyboard.setRange(36, 96);
  keyboard.setLabels(touch ? {} : keyMap());
}
setOctave(octave);
narrow.addEventListener('change', () => setOctave(octave));

const isTyping = (e) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'range';

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'arrowright') {
    if (e.target.type === 'range') return;
    e.preventDefault();
    setOctave(octave + (k === 'arrowright' ? 1 : -1));
    return;
  }
  if (e.repeat || held.has(k)) return;
  const note = keyMap()[k];
  if (note === undefined) return;
  e.preventDefault();
  held.set(k, note);
  playLive(note, 100, '電腦鍵盤');
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  const note = held.get(k);
  if (note === undefined) return;
  held.delete(k);
  stopLive(note);
});

window.addEventListener('blur', () => {
  for (const n of held.values()) stopLive(n);
  held.clear();
});

$('oct-down').addEventListener('click', () => setOctave(octave - 1));
$('oct-up').addEventListener('click', () => setOctave(octave + 1));

// ---------- Sound settings ----------
$('wave').addEventListener('change', (e) => { synth.wave = e.target.value; });
$('volume').addEventListener('input', (e) => { synth.setVolume(Number(e.target.value)); });
$('panic').addEventListener('click', () => {
  synth.allNotesOff();
  player.stop();
  keyboard.clear();
  held.clear();
});

// ---------- Web MIDI input ----------
const log = $('log');
let midiAccess = null;
let currentInput = null;

function logLine(text, cls = '') {
  const li = document.createElement('li');
  const time = new Date().toLocaleTimeString('zh-TW', { hour12: false });
  li.innerHTML = `<time>${time}</time> <span class="${cls}"></span>`;
  li.lastChild.textContent = text;
  log.prepend(li);
  while (log.children.length > 200) log.lastChild.remove();
}

function describe(data) {
  const [st, d1 = 0, d2 = 0] = data;
  const hi = st & 0xf0;
  const ch = (st & 0x0f) + 1;
  switch (hi) {
    case 0x90: return d2 ? [`Note On   ch${ch}  ${noteName(d1)} (${d1})  vel ${d2}`, 'on']
      : [`Note Off  ch${ch}  ${noteName(d1)} (${d1})`, 'off'];
    case 0x80: return [`Note Off  ch${ch}  ${noteName(d1)} (${d1})`, 'off'];
    case 0xa0: return [`Aftertouch ch${ch}  ${noteName(d1)}  ${d2}`, ''];
    case 0xb0: return [`CC        ch${ch}  #${d1} = ${d2}`, 'cc'];
    case 0xc0: return [`Program   ch${ch}  ${d1 + 1}`, 'cc'];
    case 0xd0: return [`Pressure  ch${ch}  ${d1}`, ''];
    case 0xe0: return [`Pitch Bend ch${ch}  ${((d2 << 7) | d1) - 8192}`, 'cc'];
    default: return [`系統訊息 ${[...data].map((b) => b.toString(16).padStart(2, '0')).join(' ')}`, ''];
  }
}

function onMidiMessage(e) {
  const data = e.data;
  const st = data[0];
  if (st === 0xf8 || st === 0xfe) return; // clock / active sensing: too noisy
  const hi = st & 0xf0;
  if (hi === 0x90 && data[2] > 0) playLive(data[1], data[2], 'MIDI');
  else if (hi === 0x80 || (hi === 0x90 && data[2] === 0)) stopLive(data[1]);
  else if (hi === 0xb0 && data[1] === 64) synth.setSustain(data[2] >= 64);
  else if (hi === 0xb0 && (data[1] === 120 || data[1] === 123)) { synth.allNotesOff(); keyboard.clear(); }
  if (!$('monitor-pause').checked) {
    const [text, cls] = describe(data);
    logLine(text, cls);
  }
}

function refreshInputs() {
  const sel = $('midi-input');
  const prev = sel.value;
  sel.innerHTML = '';
  const inputs = [...midiAccess.inputs.values()];
  if (!inputs.length) {
    sel.innerHTML = '<option value="">（沒有偵測到 MIDI 裝置）</option>';
    sel.disabled = true;
    selectInput('');
    return;
  }
  sel.disabled = false;
  sel.append(new Option('全部裝置', '*'));
  for (const i of inputs) sel.append(new Option(i.name || i.id, i.id));
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : '*';
  selectInput(sel.value);
}

function selectInput(id) {
  if (!midiAccess) return;
  for (const i of midiAccess.inputs.values()) i.onmidimessage = null;
  currentInput = id;
  for (const i of midiAccess.inputs.values()) {
    if (id === '*' || i.id === id) i.onmidimessage = onMidiMessage;
  }
}

$('midi-input').addEventListener('change', (e) => selectInput(e.target.value));
$('log-clear').addEventListener('click', () => { log.innerHTML = ''; });

$('midi-connect').addEventListener('click', async () => {
  const status = $('midi-status');
  if (!navigator.requestMIDIAccess) {
    status.textContent = '這個瀏覽器不支援 Web MIDI（請用 Chrome、Edge 或 Firefox）';
    status.className = 'status err';
    return;
  }
  try {
    midiAccess = await navigator.requestMIDIAccess();
    status.textContent = '已連線';
    status.className = 'status ok';
    $('midi-connect').hidden = true;
    refreshInputs();
    midiAccess.onstatechange = (e) => {
      logLine(`裝置${e.port.state === 'connected' ? '接上' : '拔除'}：${e.port.name}`, 'sys');
      refreshInputs();
    };
  } catch (err) {
    status.textContent = `無法存取 MIDI：${err.message || err}`;
    status.className = 'status err';
  }
});

// ---------- MIDI file player ----------
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let seeking = false;

const player = new Player(synth, {
  onNote: (n, on) => keyboard.press(n, on),
  onProgress: (pos, dur) => {
    if (!seeking) $('seek').value = dur ? (pos / dur) * 1000 : 0;
    $('time').textContent = `${fmt(pos)} / ${fmt(dur)}`;
  },
  onEnd: () => updateButtons(),
});

function updateButtons() {
  const has = !!player.song;
  $('play').disabled = !has;
  $('stop').disabled = !has;
  $('seek').disabled = !has;
  $('play').textContent = player.playing ? '❚❚ 暫停' : '▶ 播放';
}

function loadSong(song, name) {
  keyboard.clear();
  player.load(song);
  const channels = new Set(song.notes.map((n) => n.channel + 1));
  $('song-info').innerHTML = '';
  const rows = [
    ['檔案', name],
    ['音軌', `${song.trackCount}${song.trackNames.length ? `（${song.trackNames.slice(0, 4).join('、')}${song.trackNames.length > 4 ? '…' : ''}）` : ''}`],
    ['頻道', [...channels].sort((a, b) => a - b).join(', ') || '—'],
    ['音符數', song.notes.length.toLocaleString()],
    ['長度', fmt(song.duration)],
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    $('song-info').append(dt, dd);
  }
  updateButtons();
}

async function loadFile(file) {
  try {
    const song = parseMidi(await file.arrayBuffer());
    if (!song.notes.length) throw new Error('這個檔案裡沒有音符');
    loadSong(song, file.name);
    $('file-error').textContent = '';
  } catch (err) {
    $('file-error').textContent = `讀取失敗：${err.message}`;
  }
}

$('file').addEventListener('change', (e) => {
  if (e.target.files[0]) loadFile(e.target.files[0]);
  e.target.value = '';
});

const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => {
  e.preventDefault();
  drop.classList.add('over');
}));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) loadFile(f);
});

$('play').addEventListener('click', () => {
  if (player.playing) player.pause();
  else player.play();
  updateButtons();
});
$('stop').addEventListener('click', () => {
  player.stop();
  keyboard.clear();
  updateButtons();
});
$('seek').addEventListener('input', () => {
  seeking = true;
  if (player.song) $('time').textContent = `${fmt(($('seek').value / 1000) * player.song.duration)} / ${fmt(player.song.duration)}`;
});
$('seek').addEventListener('change', () => {
  seeking = false;
  keyboard.clear();
  player.seek(($('seek').value / 1000) * player.song.duration);
});

// Built-in demo so the player can be tried without a file.
$('demo').addEventListener('click', () => {
  const notes = [];
  const beat = 0.3;
  const melody = [60, 62, 64, 65, 67, 67, 69, 67, 65, 64, 62, 64, 60];
  const lengths = [1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 1, 4];
  let t = 0;
  melody.forEach((n, i) => {
    notes.push({ time: t, duration: lengths[i] * beat * 0.9, note: n, velocity: 100, channel: 0, track: 0 });
    t += lengths[i] * beat;
  });
  const chords = [[48, 52, 55], [53, 57, 60], [48, 52, 55], [43, 47, 50], [48, 52, 55]];
  chords.forEach((c, i) => c.forEach((n) => notes.push({ time: i * 4 * beat, duration: 4 * beat * 0.95, note: n, velocity: 70, channel: 1, track: 1 })));
  for (let i = 0; i < 20; i++) {
    notes.push({ time: i * beat, duration: 0.1, note: i % 2 ? 42 : 36, velocity: 90, channel: 9, track: 2 });
    if (i % 4 === 2) notes.push({ time: i * beat, duration: 0.1, note: 38, velocity: 90, channel: 9, track: 2 });
  }
  notes.sort((a, b) => a.time - b.time);
  loadSong({ format: 1, trackCount: 3, ppq: 480, duration: 20 * beat, trackNames: ['旋律', '和弦', '鼓'], notes }, '示範曲');
});

updateButtons();
