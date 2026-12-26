// Reads a MIDI file into the same form the PDF reader gives.

import { splitHands } from './hands.js';
import { tempoMap } from '../songs.js';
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

// How many beats come before the first full bar, or 0. Bar lines belong where long notes and low notes
// start and few notes are held across. The numbers were tried on 438 pieces with known bars: it finds
// about 7 of 10 upbeats and sees one that is not there in 3 of 100.
export function findUpbeat(notes, beats, end) {
  if (Math.min(...notes.map((n) => n.start)) > 0.01 || end < beats * 6) return 0;
  const moments = new Map(), low = notes.map((n) => n.pitch).sort((a, b) => a - b)[Math.floor(notes.length * 0.2)];
  let total = 0;
  for (const n of notes) {
    const key = Math.round(n.start * 24), m = moments.get(key) || { weight: 0, lowest: 999 };
    m.weight += Math.min(n.dur, beats); m.lowest = Math.min(m.lowest, n.pitch); total += Math.min(n.dur, beats);
    moments.set(key, m);
  }
  const fit = (first) => {
    let sum = 0, bars = 0, held = 0;
    for (let at = first; at < end - 0.01; at += beats, bars++) {
      const m = moments.get(Math.round(at * 24));
      if (m) sum += 1 + (3 * m.weight * end) / (total * beats) + (m.lowest <= low ? 2 : 0);
    }
    for (const n of notes) if (n.start + n.dur > first + (Math.floor((n.start - first) / beats + 1e-6) + 1) * beats + 0.05) held++;
    return sum / bars - (3 * held) / notes.length;
  };
  let best = 0, most = fit(beats) + 0.5;
  for (let first = 0.5; first < beats - 0.01; first += 0.5) if (fit(first) > most) { most = fit(first); best = first; }
  return best;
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
  // Many files simply start with an upbeat and do not say so.
  const upbeat = times.length < 2 && !live ? findUpbeat(notes, first, end) : 0;
  if (upbeat) bars.push({ start: 0, length: upbeat, doubtful: false });
  for (let start = upbeat; start < end - 0.01;) {
    const beats = times.findLast((t) => t.at / division <= start + 0.01)?.beats || first;
    bars.push({ start, length: beats, doubtful: false });
    start += beats;
  }
  // The usual length, not that of an upbeat.
  const lengths = bars.map((b) => b.length), beatsPerBar = lengths.reduce((a, b) => (lengths.filter((l) => l === b).length > lengths.filter((l) => l === a).length ? b : a));
  return {
    title: '', ...tempoMap(tempos.map((t) => [t.at / division, t.bpm]), end), beatsPerBar, bars, notes,
    sharps: tracks.flatMap((t) => t.keys)[0] ?? 0, live, upbeat, guessedHands: !twoTracks,
  };
}
