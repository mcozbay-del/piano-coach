// Recordings: from heard notes to a draft in bars, and telling sound files from others.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findBars, findBeats, momentsOf } from '../record/beats.js';
import { draftSong, moveBorder, redraft } from '../record/draft.js';
import { LOW, PIANO, pianoShare } from '../record/check.js';
import { soundType } from '../js/soundfile.js';

// Silent Night's opening, 3 beats a bar, played at 100 with small unevenness and a pickup-free start 0.8 s in.
const beat = 0.6, wobble = (i) => 0.015 * Math.sin(i * 7.3);
const tune = [[67, 0, 1.5], [69, 1.5, 0.5], [67, 2, 1], [64, 3, 3], [67, 6, 1.5], [69, 7.5, 0.5], [67, 8, 1], [64, 9, 3], [74, 12, 2], [74, 14, 1], [71, 15, 3], [72, 18, 2], [72, 20, 1], [67, 21, 3]];
const bass = Array.from({ length: 8 }, (_, b) => [[36, b * 3, 1], [52, b * 3 + 1, 1], [52, b * 3 + 2, 1]]).flat();
const heard = [...tune, ...bass].map(([pitch, at, dur], i) => ({ pitch, start: 0.8 + at * beat + wobble(i), end: 0.8 + (at + dur) * beat + 0.3, vel: 70 }));

test('a steadily played waltz is put into the right bars', () => {
  const { beats } = findBeats(heard), g = findBars(heard, momentsOf(heard), beats);
  assert.ok(Math.abs((beats.at(-1) - beats[0]) / (beats.length - 1) - beat) < 0.02);
  const song = draftSong(heard, { beats, perBar: 3, first: beats.findIndex((b) => Math.abs(b - 0.8) < 0.1) }, { id: 'x', title: 'Test' });
  assert.ok([2, 3, 4].includes(g.B));
  assert.equal(song.beatsPerBar, 3);
  assert.equal(song.bars, 8);
  assert.ok(Math.abs(song.bpm - 100) <= 3);
  for (const [pitch, at] of tune) assert.ok(song.notes.some((n) => n.pitch === pitch && n.start === at), `${pitch} at ${at}`);
  assert.equal(song.start, 'medium');
  assert.ok(song.guessedHands);
});

test('taps settle the beat, and a pickup gets a short first bar', () => {
  const taps = Array.from({ length: 24 }, (_, i) => 0.8 + i * beat + 0.03), { beats } = findBeats(heard, undefined, taps);
  assert.ok(Math.abs((beats.at(-1) - beats[0]) / (beats.length - 1) - beat) < 0.02);
  const zero = beats.findIndex((b) => Math.abs(b - 0.8) < 0.1), song = draftSong(heard, { beats, perBar: 3, first: zero + 1 }, { id: 'x', title: 'Test' });
  assert.equal(song.barStarts[1], 1);
  assert.equal(song.barStarts[2], 4);
});

test('without a beat the song keeps the order and can only wait', () => {
  const song = draftSong(heard, null, { id: 'x', title: 'Test' });
  assert.ok(song.loose);
  assert.equal(song.notes.length, heard.length);
  assert.deepEqual(song.notes.filter((n) => n.pitch > 60).map((n) => n.pitch), tune.map((n) => n[0]));
});

test('the learner can move the border between the hands and take it back', () => {
  const first = { ...draftSong(heard, null, { id: 'x', title: 'Test' }), heard, at: null }, moved = redraft(first, 67);
  assert.ok(moved.notes.every((n) => (n.hand === 'L') === (n.pitch <= 67)));
  assert.equal(moved.split, 67);
  assert.equal(moved.heard, heard);
  assert.deepEqual(redraft(moved, null).notes, first.notes);
});

test('sound files are known by their first bytes, and photos and notes are not sound', () => {
  const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  for (const s of ['ID3\x04', '\xff\xfb\x90\x00', '\xff\xf1\x50\x80', 'RIFF\0\0\0\0WAVEfmt ', 'OggS', 'fLaC', '\0\0\0\x1cftypM4A ', '\0\0\0\x14ftypqt  ', '\0\0\0\x18ftypmp42', 'caff']) assert.ok(soundType(bytes(s)), s);
  for (const s of ['\xff\xd8\xff\xe0', '\x89PNG', '\0\0\0\x18ftypheic', '\0\0\0\x18ftypmif1', '%PDF-1.4', 'MThd', 'PK\x03\x04', '<?xml version', '\xff\xfe<\0?\0', 'RIFF\0\0\0\0WEBPVP8 ']) assert.equal(soundType(bytes(s)), null, s);
});

test('the download list matches the files', () => {
  for (const [name, size] of Object.entries(JSON.parse(fs.readFileSync(new URL('../record/files.json', import.meta.url))))) assert.equal(fs.statSync(new URL(`../record/${name}`, import.meta.url)).size, size, name);
});

test('ringing and overtones do not count against a piano, a new voice does', () => {
  // One low key struck every second and left ringing; from 8 s on, a voice sings new notes between the strokes.
  const tone = (list) => { const x = new Float32Array(20 * LOW); for (const [at, pitch, fade] of list) for (let i = Math.floor(at * LOW), k = 0; i < x.length && k < 2 * LOW; i++, k++) x[i] += 0.2 * Math.exp(-k / LOW / fade) * Math.min(1, k / 200) * Math.sin((2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) * k) / LOW); return x; };
  const strokes = Array.from({ length: 19 }, (_, i) => [i + 0.3, i % 2 ? 48 : 55, 1.5]), piano = strokes.map(([start, pitch]) => ({ start, pitch }));
  const false_ = strokes.flatMap(([at, p]) => [{ start: at, pitch: p + 12 }, { start: at + 0.6, pitch: p }]), voice = Array.from({ length: 10 }, (_, i) => [8.8 + i, 70 + (i % 3), 0.2]);
  assert.equal(pianoShare([...piano, ...false_], piano, tone(strokes)), 1);
  assert.ok(pianoShare([...piano, ...voice.map(([start, pitch]) => ({ start, pitch }))], piano, tone([...strokes, ...voice])) < PIANO);
});

test('every tap on the border gives a note to the other hand', () => {
  const notes = [43, 57, 62, 66, 78].map((pitch) => ({ pitch }));
  assert.deepEqual([57, 58, 60, 66, 78].map((p) => moveBorder(notes, p, 1)), [62, 62, 62, 78, 78]);
  assert.deepEqual([78, 66, 60, 43, 42].map((p) => moveBorder(notes, p, -1)), [77, 65, 56, 42, 42]);
});
