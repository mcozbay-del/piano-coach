import { placeBars } from '../js/score/picture.js';
import { writtenOn } from '../js/score/staff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readMidi, findUpbeat } from '../js/score/midi.js';
import { setFirstBar, shift, nextTime, insertBar, removeBar, addNote, moveOctave, settleOttava } from '../js/score/fix.js';
import { splitHands } from '../js/score/hands.js';
import { toSong as ownSong } from '../js/score/song.js';
import { prepare, search } from '../js/search.js';
import { toSong } from '../js/catalogue.js';
import { turkish } from '../js/words.js';
import { SONGS, atLevel, barOf } from '../js/songs.js';

const rows = JSON.parse(fs.readFileSync(new URL('../library/index.json', import.meta.url)));
const piece = (id) => JSON.parse(fs.readFileSync(new URL(`../library/${id}.json`, import.meta.url)));
// The search is tested on a fixed list of names, because pieces leave the library while their notes are in doubt.
const names = JSON.parse(fs.readFileSync(new URL('names.json', import.meta.url)));
const index = [...SONGS, ...names.map(([id, title, by, also, , , , tags = '']) => ({ id, title, by, also, christmas: tags.includes('x'), known: tags.includes('k') }))].map(prepare);
const first = (q) => search(index, q)[0]?.title;

test('search forgives accents, Turkish letters and typing mistakes', () => {
  for (const [q, title] of [
    ['fur elise', 'Für Elise'], ['FÜR ELİSE', 'Für Elise'], ['elise için', 'Für Elise'], ['ay ışığı sonatı', 'Moonlight Sonata, 1st movement'], ['AYIŞIĞI SONATI', 'Moonlight Sonata, 1st movement'],
    ['moonligth sonata', 'Moonlight Sonata, 1st movement'], ['türk marşı', 'Turkish March'], ['turk marsi', 'Turkish March'], ['sessiz gece', 'Silent Night'], ['jingel bells', 'Jingle Bells'],
    ['clair de lune', 'Clair de Lune'], ['jimnopedi', 'Gymnopédie No. 1'], ['kuğu gölü', 'Swan Lake theme'], ['iyi ki doğdun', 'Happy Birthday'], ['üsküdar', "Üsküdar'a Gider İken"],
    ['nocturne op 9 no 2', 'Nocturne in E-flat, Op. 9 No. 2'], ['canon', 'Canon in D'], ['entertainer', 'The Entertainer'],
  ]) assert.equal(first(q), title, q);
  assert.match(search(index, 'şopen noktürn')[0].by, /Chopin/);
  assert.match(search(index, 'çaykovski')[0].by, /Tchaikovsky/);
});
test('search knows Christmas, and puts the best known pieces of a composer first', () => {
  for (const q of ['noel şarkıları', 'yılbaşı', 'yılbaşı şarkısı', 'christmas songs', 'christmas']) assert.ok(search(index, q).length > 40, q);
  assert.ok(search(index, 'satie').slice(0, 6).every((e) => /^G/.test(e.title)));
  assert.deepEqual(['gnosien', 'kutsal gece', '9. senfoni', 'cingıl bels', 'auld lang syne'].map(first), ['Gnossienne No. 1', 'O Holy Night (full accompaniment)', 'Ode to Joy', 'Jingle Bells', 'Auld Lang Syne']);
});
test('search does not offer something else for a song it does not have', () => {
  for (const q of ['despacito', 'let it be beatles', 'river flows in you', 'imagine john lennon', 'interstellar']) assert.deepEqual(search(index, q).map((e) => e.title), [], q);
});

test('every song in the library is whole', () => {
  assert.ok(rows.length >= 400);
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length);
  for (const [id, title, by, , level, bars, left] of rows) {
    const p = piece(id), song = toSong({ id, title, by, left }, p);
    assert.ok(title && by && [1, 2, 3].includes(level), id);
    assert.equal(song.bars, bars, id);
    assert.ok(p.credit.licence && p.credit.url.startsWith('https://'), id);
    assert.ok(p.bpm >= 20 && p.bpm <= 330, `${id} ${p.bpm}`);
    assert.ok(p.starts.every((s, i) => !i || s > p.starts[i - 1]), id);
    for (const n of song.notes) assert.ok(n.pitch >= 21 && n.pitch <= 108 && n.dur > 0 && n.start >= 0 && /^[A-G](#{0,2}|b{0,2})$/.test(n.written) && barOf(song, n.start) < bars, `${id} ${JSON.stringify(n)}`);
    assert.ok(atLevel(song, 'easy').notes.some((n) => n.hand === 'R'), id);
  }
});

test('hands are shared like a pianist would', () => {
  // Melody low in the right hand over chords, and a wide left hand.
  const notes = [[43, 'L'], [50, 'L'], [60, 'R'], [60, 'R', 1], [36, 'L', 2], [43, 'L', 2], [48, 'L', 2], [64, 'R', 2], [67, 'R', 2], [67, 'R', 3]].map(([pitch, was, start = 0]) => ({ pitch, was, start, dur: 1 }));
  splitHands(notes);
  for (const n of notes) assert.equal(n.hand, n.was, JSON.stringify(n));
});

// ---------- MIDI ----------

const number = (v) => { const b = [v & 127]; while (v >>= 7) b.unshift((v & 127) | 128); return b; };
function midi(tracks) {
  const word = (v) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], out = [...'MThd'].map((c) => c.charCodeAt());
  out.push(...word(6), 0, 1, 0, tracks.length, 1, 224); // 480 ticks a beat
  for (const events of tracks) {
    let at = 0;
    const body = [...events].sort((a, b) => a[0] - b[0]).flatMap(([t, ...bytes]) => { const d = number(t - at); at = t; return [...d, ...bytes]; });
    body.push(0, 0xff, 0x2f, 0);
    out.push(...[...'MTrk'].map((c) => c.charCodeAt()), ...word(body.length), ...body);
  }
  return new Uint8Array(out);
}
const press = (pitch, start, dur, ch = 0) => [[start * 480, 0x90 | ch, pitch, 80], [(start + dur) * 480, 0x90 | ch, pitch, 0]];
const meta = [[0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20], [0, 0xff, 0x58, 4, 3, 2, 24, 8]]; // 120 a minute, three beats

test('a MIDI file with a track for each hand', () => {
  const score = readMidi(midi([meta, [...press(72, 0, 1), ...press(74, 1, 0.5), ...press(76, 1.5, 0.5), ...press(77, 3, 3)], [...press(48, 0, 3), ...press(43, 3, 3)], press(36, 0, 1, 9)]));
  assert.equal(score.bpm, 120);
  assert.equal(score.beatsPerBar, 3);
  assert.equal(score.bars.length, 2);
  assert.equal(score.guessedHands, false);
  const song = ownSong(score, { id: 'x', title: 'x', kind: 'MIDI' });
  assert.deepEqual(song.notes.map((n) => [n.pitch, n.start, n.dur, n.hand]), [[48, 0, 3, 'L'], [72, 0, 1, 'R'], [74, 1, 0.5, 'R'], [76, 1.5, 0.5, 'R'], [43, 3, 3, 'L'], [77, 3, 3, 'R']]);
});
test('a MIDI file with everything in one track', () => {
  const score = readMidi(midi([[...meta, ...press(72, 0, 1), ...press(48, 0, 3), ...press(52, 0, 3), ...press(74, 1, 1)]]));
  assert.equal(score.guessedHands, true);
  assert.deepEqual(score.notes.filter((n) => n.hand === 'L').map((n) => n.pitch).sort(), [48, 52]);
});
test('a damaged or empty MIDI file says so', () => {
  assert.throws(() => readMidi(midi([meta])), { why: 'none' });
  assert.throws(() => readMidi(new Uint8Array(20)), { why: 'broken' });
});

test('a MIDI file that starts with an upbeat gets its bar lines in the right place', () => {
  // Für Elise as the app has it, without its bars.
  const { notes, starts, beats } = piece('fur-elise-beethoven'), up = starts[1];
  assert.equal(up, 0.5);
  assert.equal(findUpbeat(notes.filter((n) => !n[6] && n[1] < starts[10]).map(([pitch, start, dur]) => ({ pitch, start, dur })), beats, starts[10]), up);
  const song = { beatsPerBar: 3, notes: [{ pitch: 60, start: 0, dur: 8 }] };
  setFirstBar(song, 1);
  assert.deepEqual([song.barStarts, song.bars], [[0, 1, 4, 7, 10], 4]);
});

test('texts with changing parts come out in Turkish', () => {
  for (const [en, tr] of [
    ['Finger 1, hold 1 beat', '1. parmak, 1 vuruş tut'], ['Left hand, finger 3, hold 1½ beats', 'Sol el, 3. parmak, 1½ vuruş tut'], ['That was D, not C', 'Bastığın: D, istenen: C'], ['Bar 3 of 12', 'Ölçü 3 / 12'],
    ['Bar 5 of 40. I am not sure I read this one right.', 'Ölçü 5 / 40. Bunu doğru okuduğumdan emin değilim.'], ['Left hand: ½ beat empty from beat 2.', 'Sol el: 2. vuruştan itibaren ½ vuruş boş.'], ['F. X. Gruber. Medium as written, 24 bars', 'F. X. Gruber. Aslı orta, 24 ölçü'],
    ['Remove Polonaise, Op. 1?', 'Polonaise, Op. 1 silinsin mi?'], ['F is 2 white keys to the left.', 'F, 2 beyaz tuş solda.'],
  ]) assert.equal(turkish(en), tr);
  assert.equal(turkish('Prelude in C major, BWV 846'), null);
});

test('moving the notes after a note leaves the other hand alone', () => {
  const song = { bars: 1, barStarts: [0, 4], notes: [{ pitch: 60, start: 0, dur: 1, hand: 'R' }, { pitch: 62, start: 1, dur: 1, hand: 'R' }, { pitch: 40, start: 1, dur: 1, hand: 'L' }] };
  assert.ok(shift(song, song.notes[0], true, true));
  assert.deepEqual(song.notes.map((n) => n.start), [0.25, 1.25, 1]);
});
test('time signatures step up and down and stop at the ends', () => {
  assert.deepEqual([nextTime(4, 1), nextTime(4, -1), nextTime(8, 1), nextTime(1, -1), nextTime(3, 0)], [4.5, 3.5, 8, 1, 3]);
});

test('notes read from a picture get their bar, and the least sure bar is marked', () => {
  const note = (bar, x, y, hand = 'R') => ({ pitch: 60, start: bar * 4, dur: 1, bar, hand, x, y });
  const score = { bars: [0, 1, 2, 3].map((i) => ({ start: i * 4, length: 4, doubtful: false })), notes: [note(0, 200, 110), note(0, 210, 220, 'L'), note(1, 600, 105), note(3, 300, 520)], beatsPerBar: 4 };
  const staves = [[0, 100, 140], [0, 200, 240], [1, 500, 540], [1, 600, 640]].map(([system, top, bottom]) => ({ system, top, bottom, x0: 100, x1: 1100 }));
  const symbols = [[200, 110, 0.99, 'note'], [210, 220, 0.95, 'note'], [500, 120, 1, 'barline'], [600, 105, 0.97, 'note'], [300, 520, 0.4, 'note']];
  const read = placeBars(score, { staves, symbols }, 1200);
  assert.deepEqual(read.bars.map((b) => b.doubtful), [false, false, false, true]);
  assert.equal(read.worst, 3);
  assert.deepEqual([read.bars[0].x0, read.bars[0].x1, read.bars[1].x0], [50, 250, 250]); // the bar line between them, on a page 600 wide
  assert.deepEqual([read.bars[1].y0, read.bars[3].y0], [50, 250]);
  assert.deepEqual([read.notes[0].x, read.notes[0].y, read.notes[0].page], [100, 55, 0]);
});
test('a bar the reader lost comes back empty, in its place, and the rest stays in step', () => {
  const note = (bar, x, pitch = 64, written = 'E', y = 140) => ({ pitch, written, start: bar * 4, dur: 1, bar, hand: 'R', x, y });
  const make = () => ({ bars: [0, 1, 2].map((i) => ({ start: i * 4, length: 4, doubtful: false })), notes: [note(0, 200), note(1, 700), note(2, 900)], beatsPerBar: 4 });
  const staves = [{ system: 0, top: 100, bottom: 140, x0: 100, x1: 1100, gap: 10 }], found = (lines) => ({ staves, symbols: [], bars: { 0: lines } });
  const read = placeBars(make(), found([350, 600, 850]), 1200);
  assert.deepEqual(read.bars.map((b) => [b.start, Boolean(b.lost)]), [[0, false], [4, true], [8, false], [12, false]]);
  assert.deepEqual(read.notes.map((n) => n.start), [0, 8, 12]);
  assert.equal(read.worst, 1);
  // Bar lines that could not be seen take nothing away.
  assert.equal(placeBars(make(), found([350]), 1200).bars.length, 3);
  // Two bars read as one leave no clear place: the line is marked, nothing is moved.
  const unclear = make(); unclear.notes[1].x = 210;
  const kept = placeBars(unclear, found([350, 600, 850]), 1200);
  assert.deepEqual([kept.bars.length, kept.bars.every((b) => b.doubtful)], [3, true]);
  // A touch on the lost bar gives the note of that line: E on the lowest line, G on the one above.
  const song = ownSong(read, { id: 'x', title: 'x', kind: 'picture' });
  assert.equal(addNote(song, 1, { x: 200, y: 65 }).pitch, 67);
});
test('a bar can be put in and taken away again', () => {
  const song = { bars: 2, barStarts: [0, 4, 8], beatsPerBar: 4, sheet: [{}, {}], tempos: [[0, 80], [4, 90]], notes: [{ pitch: 60, start: 0, dur: 1, hand: 'R' }, { pitch: 62, start: 4, dur: 1, hand: 'R' }] };
  insertBar(song, 0);
  assert.deepEqual([song.barStarts, song.notes[1].start, song.tempos, song.sheet.length], [[0, 4, 8, 12], 8, [[0, 80], [8, 90]], 3]);
  assert.equal(removeBar(song, 0), false); // it has a note
  assert.ok(removeBar(song, 1));
  assert.deepEqual([song.barStarts, song.notes[1].start, song.bars], [[0, 4, 8], 4, 2]);
});
test('two bars read as one are parted at the printed bar line', () => {
  const note = (start, x) => ({ pitch: 64, written: 'E', start, dur: 1, bar: start < 5 ? 0 : 1, hand: 'R', x, y: 140 });
  const score = { bars: [{ start: 0, length: 5, doubtful: true }, { start: 5, length: 4, doubtful: false }], notes: [note(0, 200), note(1, 400), note(2, 450), note(3, 500), note(5, 800)], beatsPerBar: 4 };
  const read = placeBars(score, { staves: [{ system: 0, top: 100, bottom: 140, x0: 100, x1: 1100 }], symbols: [], bars: { 0: [300, 700] } }, 1200);
  assert.deepEqual(read.bars.map((b) => [b.start, b.length, Boolean(b.lost)]), [[0, 1, false], [1, 4, false], [5, 4, false]]);
  assert.deepEqual(read.notes.map((n) => [n.start, n.bar]), [[0, 0], [1, 1], [2, 1], [3, 1], [5, 2]]);
});
test('an 8va sign the reader was not sure of leaves the notes as printed and is asked about', () => {
  const make = (sure) => placeBars({
    bars: [{ start: 0, length: 4, doubtful: false }], beatsPerBar: 4, ottavas: [{ hand: 'R', from: 0, to: 4, by: 1 }],
    notes: [{ pitch: 76, written: 'E', start: 0, dur: 1, bar: 0, hand: 'R', x: 200, y: 140 }, { pitch: 79, written: 'G', start: 1, dur: 1, bar: 0, hand: 'R', x: 300, y: 130 }],
  }, { staves: [{ system: 0, top: 100, bottom: 140, x0: 100, x1: 1100, gap: 10 }], symbols: [[195, 90, sure, 'octaveShift'], [200, 140, 0.95, 'note'], [300, 130, 0.95, 'note']], bars: {} }, 1200);
  const sure = make(0.92), unsure = make(0.6);
  assert.deepEqual([sure.notes.map((n) => n.pitch), sure.bars[0].doubtful], [[76, 79], true], 'the end of the sign is easily missed, so the learner looks once');
  assert.deepEqual([unsure.notes.map((n) => n.pitch), unsure.bars[0].doubtful], [[64, 67], true]);
  assert.equal(sure.bars[0].staves[0].clef, 30);
  const song = ownSong(unsure, { id: 'x', title: 'x', kind: 'picture' });
  assert.deepEqual(song.notes.map((n) => writtenOn(n).white - 30), [0, 2]); // the lowest line and the one above
  settleOttava(song, 0, true);
  assert.deepEqual([song.notes.map((n) => n.pitch), song.notes.map((n) => writtenOn(n).white - 30)], [[76, 79], [0, 2]]);
  assert.ok(moveOctave(song, 0, 'R', -1));
  assert.deepEqual([song.notes.map((n) => n.pitch), song.notes.map((n) => writtenOn(n).white - 30)], [[64, 67], [0, 2]]);
});
test('a repeat sign right after the clef adds no bar', () => {
  const note = (bar, x) => ({ pitch: 64, written: 'E', start: bar * 4, dur: 1, bar, hand: 'R', x, y: 140 });
  const score = { bars: [0, 1].map((i) => ({ start: i * 4, length: 4, doubtful: false })), notes: [note(0, 300), note(1, 700)], beatsPerBar: 4 };
  const read = placeBars(score, { staves: [{ system: 0, top: 100, bottom: 140, x0: 100, x1: 1100, gap: 10 }], symbols: [[222, 120, 0.9, 'repeatStart'], [300, 140, 0.9, 'note'], [700, 140, 0.9, 'note']], bars: { 0: [220, 500] } }, 1200);
  assert.equal(read.bars.length, 2);
});
