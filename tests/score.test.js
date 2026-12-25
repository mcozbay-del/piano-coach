import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readPdf } from '../js/score/load.js';
import { toSong, tidy, suggestFingers } from '../js/score/song.js';
import { atLevel, barOf, barStart } from '../js/songs.js';
import { Session } from '../js/engine.js';
import { addNote, gaps, setBarLength, shift, usualLength } from '../js/score/fix.js';

const file = (name) => new Uint8Array(fs.readFileSync(new URL(`pdfs/${name}`, import.meta.url)));
const key = (n) => `${n.hand}${n.pitch}@${Math.round(n.start * 24)}+${Math.round(n.dur * 24)}`;

// Traditional tunes and small studies written for these tests, set in three programs.
for (const [piece, ...programs] of [['study', 'lilypond', 'musescore', 'verovio'], ['ode-two-hands', 'lilypond', 'musescore'], ['free-time', 'lilypond']]) {
  for (const program of programs) {
    test(`reads every note of ${piece} as set by ${program}`, async () => {
      const { score } = await readPdf(file(`${piece}.${program}.pdf`));
      const right = JSON.parse(fs.readFileSync(new URL(`pdfs/${piece}.json`, import.meta.url))).map(([pitch, start, dur, hand]) => ({ pitch, start, dur, hand }));
      const song = toSong(score, { id: 'x' });
      assert.deepEqual(song.notes.filter((n) => !n.grace).map(key).sort(), tidy(right).map(key).sort());
      assert.equal(song.sheet.filter((b) => b.doubtful).length, 0);
    });
  }
}

test('says no to scans, other documents and broken files', async () => {
  await assert.rejects(readPdf(file('study.scan.pdf')), { why: 'scan' });
  await assert.rejects(readPdf(file('no-music-recipe.pdf')), { why: 'none' });
  await assert.rejects(readPdf(new Uint8Array([1, 2, 3])), { why: 'broken' });
});

test('bars of different lengths keep their own starts', () => {
  const song = { bars: 3, beatsPerBar: 4, barStarts: [0, 1, 5, 8], bpm: 60, notes: [0, 1, 5, 7].map((start) => ({ pitch: 60 + start, start, dur: 1, hand: 'R' })) };
  assert.deepEqual([0, 0.9, 1, 4.9, 5, 7.5, 9].map((b) => barOf(song, b)), [0, 0, 1, 1, 2, 2, 2]);
  assert.equal(barStart(song, 3), 8);
  const s = new Session(song, { mode: 'wait', from: 1, to: 2 });
  assert.deepEqual(s.steps.map((x) => x.start), [1]);
  assert.equal(atLevel(song, 'easy').notes.length, 4);
});

test('suggested fingers follow the hand', () => {
  const line = (hand, ...pitches) => pitches.map((pitch, i) => ({ pitch, start: i, dur: 1, hand, finger: null }));
  const five = line('R', 60, 62, 64, 65, 67), scale = line('R', 60, 62, 64, 65, 67, 69, 71, 72), left = line('L', 48, 50, 52, 53, 55);
  [five, scale, left].forEach(suggestFingers);
  assert.deepEqual(five.map((n) => n.finger), [1, 2, 3, 4, 5]);
  assert.deepEqual(left.map((n) => n.finger), [5, 4, 3, 2, 1]);
  assert.deepEqual(scale.map((n) => n.finger), [1, 2, 3, 1, 2, 3, 4, 5]);
});

test('a missing note can be put back where it is printed', async () => {
  const { score } = await readPdf(file('ode-two-hands.musescore.pdf'));
  const song = toSong(score, { id: 'x' }), whole = song.notes;
  for (const n of whole) {
    song.notes = whole.filter((m) => m !== n);
    const back = addNote(song, barOf(song, n.start), { x: n.x + 1, y: n.y - 0.5 });
    assert.deepEqual([back.start, back.hand], [n.start, n.hand]);
    assert.ok(Math.abs(back.pitch - n.pitch) <= 1, 'at most the sharp or flat beside it is missing');
  }
});

test('a bar that was read too short can be repaired', () => {
  const note = (pitch, start, dur) => ({ pitch, start, dur, hand: 'R', x: start * 20, y: 0, page: 0 });
  const box = () => ({ page: 0, x0: 0, x1: 60, y0: 0, y1: 40, rests: [] });
  // The middle bar lost a quarter beat before its second note.
  const song = { bars: 3, beatsPerBar: 3, barStarts: [0, 3, 5.75, 8.75], sheet: [box(), box(), box()], notes: [note(60, 0, 3), note(62, 3, 1), note(64, 4, 0.75), note(65, 4.75, 1), note(67, 5.75, 3)] };
  assert.equal(usualLength(song, 1), 3);
  setBarLength(song, 1, 3);
  assert.deepEqual(song.barStarts, [0, 3, 6, 9]);
  assert.equal(song.notes.at(-1).start, 6);
  assert.deepEqual(gaps(song, 1), [{ hand: 'R', at: 2.75, length: 0.25 }]);
  assert.ok(shift(song, song.notes[3], true, false));
  assert.equal(song.notes[3].start, 5);
  assert.deepEqual(gaps(song, 1), [{ hand: 'R', at: 1.75, length: 0.25 }]);
  assert.ok(shift(song, song.notes[2], false, true) && song.notes[3].start === 4.75, 'the notes after it come along');
  assert.ok(!shift(song, song.notes[1], false, false), 'no note leaves its bar');
});
