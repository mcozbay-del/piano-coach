import test from 'node:test';
import assert from 'node:assert/strict';
import { readSign, shape } from '../js/force.js';
import { SONGS } from '../js/songs.js';

const notes = (hand = 'R') => Array.from({ length: 12 }, (_, i) => ({ pitch: 60 + i, start: i, dur: 1, hand }));
const loud = (force, list = notes()) => { const s = shape(force, list); return list.map((n) => s.get(n).volume); };

test('without printed signs every note is equally loud and ends where it is written', () => {
  const list = notes(), s = shape(undefined, list);
  assert.deepEqual([...new Set(list.map((n) => s.get(n).volume))], [0.8]);
  assert.ok(list.every((n) => s.get(n).until === n.start + 1));
});

test('signs hold until the next one, and a hairpin leads to it', () => {
  const v = loud({ marks: [[0, 'R', 'p'], [8, 'R', 'f']], hairs: [[4, 8, 'R', 1]] });
  assert.equal(v[0], v[4]);
  for (let i = 5; i < 9; i++) assert.ok(v[i] > v[i - 1], `beat ${i}`);
  assert.equal(v[8], v[11]);
});

test('an accent and sf are for one moment, fp is loud once and soft after it', () => {
  const v = loud({ marks: [[0, 'B', 'mf'], [2, 'R', 'sf'], [6, 'B', 'fp']], accents: [[4, 'R', 'accent']] });
  assert.ok(v[2] > v[1] && v[3] === v[1] && v[4] > v[3] && v[5] === v[3] && v[6] > v[5] && v[7] < v[5]);
  assert.equal(readSign('n'), null);
  for (const sign of ['ppp', 'p', 'mp', 'mf', 'f', 'fff', 'sf', 'sfz', 'fz', 'rfz', 'sfp', 'fp', 'ffz']) assert.ok(readSign(sign), sign);
});

test('a sign counts for both hands unless the other staff has its own there', () => {
  const both = [...notes('R'), ...notes('L')], v = loud({ marks: [[0, 'R', 'f'], [4, 'R', 'f'], [4, 'L', 'p'], [8, 'R', 'ff']] }, both), left = v.slice(12);
  assert.equal(left[0], v[0]);
  assert.ok(left[4] < v[4]);
  assert.equal(left[8], v[8]);
  const w = loud({ marks: [[0, 'R', 'f'], [4, 'L', 'p']] }, both);
  assert.ok(w[4] < w[0] && w[4] === w[16]);
});

test('the pedal holds what ends while it is down, and a lost release holds nothing', () => {
  const list = notes(), s = shape({ pedal: [[1, 4], [6, 40]] }, list);
  assert.deepEqual(list.slice(0, 5).map((n) => s.get(n).until), [4, 4, 4, 4, 5]);
  assert.equal(s.get(list[7]).until, 8);
});

test('Gnossienne No. 1 begins softly and grows loud where it is printed', () => {
  const song = SONGS.find((s) => s.id === 'gnossienne'), s = shape(song.force, song.notes), at = (from, to) => song.notes.filter((n) => n.start >= from && n.start < to).map((n) => s.get(n).volume);
  assert.ok(Math.max(...at(1, 20)) < Math.min(...at(28, 35)));
});

test('hairpins without a sign at their end never add up', () => {
  const v = loud({ marks: [[0, 'B', 'mf']], hairs: [[1, 2, 'B', -1], [4, 5, 'B', -1], [7, 8, 'B', -1], [9, 10, 'B', 1]] });
  assert.equal(v[2], v[5]);
  assert.equal(v[5], v[8]);
  assert.equal(v[4], v[0]);
  assert.equal(v[10], v[0]);
});

test('a soft sign near the start counts from the first note, a late one or one after a hairpin does not', () => {
  const v = loud({ marks: [[4, 'B', 'pp'], [8, 'B', 'f']] });
  assert.equal(v[0], v[4]);
  const w = loud({ marks: [[4, 'B', 'pp'], [8, 'B', 'f']], hairs: [[2, 4, 'B', -1]] });
  assert.ok(w[0] > w[4]);
  const y = loud({ marks: [[0, 'B', 'fz'], [1, 'B', 'pp'], [8, 'B', 'f']] });
  assert.ok(y[0] > y[8]);
  const late = notes().map((n) => ({ ...n, start: n.start * 10 })), x = loud({ marks: [[60, 'B', 'pp']] }, late);
  assert.ok(x[0] > x[6]);
});
