// Reads a MIDI file into the same form the PDF reader gives.

import { splitHands } from './hands.js';
import { fail } from './fail.js';

function readTracks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), text = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (text(0) !== 'MThd') fail('broken');
  const division = view.getUint16(12);
  if (division & 0x8000) fail('error');
  const tracks = [];
  for (let at = 8 + view.getUint32(4); at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4), end = Math.min(bytes.length, at + 8 + size);
    if (text(at) === 'MTrk') tracks.push(readTrack(bytes, at + 8, end));
    at += 8 + size;
  }
  return { division, tracks };
}

function readTrack(bytes, at, end) {
  const out = { notes: [], tempos: [], times: [], keys: [], name: '' }, open = new Map();
  let now = 0, status = 0;
  const number = () => { let v = 0, b; do { b = bytes[at++]; v = v * 128 + (b & 127); } while (b & 128 && at < end); return v; };
  while (at < end) {
    now += number();
    if (bytes[at] & 128) status = bytes[at++];
    if (status === 0xff) {
      const kind = bytes[at++], size = number(), data = bytes.subarray(at, at + size);
      at += size;
      if (kind === 0x51) out.tempos.push({ at: now, bpm: 60000000 / (data[0] * 65536 + data[1] * 256 + data[2]) });
      if (kind === 0x58) out.times.push({ at: now, beats: (data[0] * 4) / 2 ** data[1] });
      if (kind === 0x59) out.keys.push(data[0] > 127 ? data[0] - 256 : data[0]);
      if (kind === 0x03 && !out.name) out.name = new TextDecoder().decode(data).trim();
      if (kind === 0x2f) break;
      continue;
    }
    if (status === 0xf0 || status === 0xf7) { const size = number(); at += size; continue; }
    const kind = status & 0xf0, channel = status & 15, a = bytes[at++], b = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[at++];
    if (kind !== 0x90 && kind !== 0x80) continue;
    const id = channel * 128 + a;
    if (open.has(id)) { const n = open.get(id); n.end = now; open.delete(id); }
    if (kind === 0x90 && b > 0) { const n = { pitch: a, at: now, end: now, channel }; open.set(id, n); out.notes.push(n); }
  }
  for (const n of open.values()) n.end = now;
  out.notes = out.notes.filter((n) => n.channel !== 9 && n.end > n.at); // channel 10 is drums
  return out;
}

export function readMidi(bytes) {
  const { division, tracks } = readTracks(bytes);
  const playing = tracks.filter((t) => t.notes.length);
  if (!playing.length) fail('none');
  const all = playing.flatMap((t) => t.notes);
  // Snap to a fine grid that holds both sixteenths and triplets, if the file was written and not played live.
  const grid = (v) => Math.round((v / division) * 24) / 24;
  const off = all.reduce((s, n) => s + Math.abs(n.at / division - grid(n.at)), 0) / all.length;
  const live = off > 0.006;
  const snap = live ? (v) => Math.round((v / division) * 4) / 4 : grid;
  const averages = playing.map((t) => t.notes.reduce((s, n) => s + n.pitch, 0) / t.notes.length);
  const twoTracks = playing.length === 2 && Math.abs(averages[0] - averages[1]) > 5;
  const notes = playing.flatMap((t, i) => t.notes.map((n) => {
    const start = snap(n.at);
    return { pitch: n.pitch, start, dur: Math.max(live ? 0.25 : 1 / 24, snap(n.end) - start), hand: twoTracks ? (averages[i] === Math.max(...averages) ? 'R' : 'L') : 'R' };
  }));
  if (!twoTracks && Math.min(...notes.map((n) => n.pitch)) < 57) splitHands(notes);
  const times = tracks.flatMap((t) => t.times).sort((a, b) => a.at - b.at), tempos = tracks.flatMap((t) => t.tempos).sort((a, b) => a.at - b.at);
  const first = times[0]?.beats || 4, end = Math.max(...notes.map((n) => n.start + n.dur)), bars = [];
  for (let start = 0; start < end - 0.01;) {
    const beats = times.findLast((t) => t.at / division <= start + 0.01)?.beats || first;
    bars.push({ start, length: beats, doubtful: false });
    start += beats;
  }
  // The usual length, not that of an upbeat.
  const lengths = bars.map((b) => b.length), beatsPerBar = lengths.reduce((a, b) => (lengths.filter((l) => l === b).length > lengths.filter((l) => l === a).length ? b : a));
  return {
    title: '', bpm: tempos[0] ? Math.round(Math.max(30, Math.min(240, tempos[0].bpm))) : null, beatsPerBar, bars, notes,
    sharps: tracks.flatMap((t) => t.keys)[0] ?? 0, live, guessedHands: !twoTracks,
  };
}
