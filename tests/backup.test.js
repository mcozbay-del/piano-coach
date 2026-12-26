// Own songs in one file and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, isBackup, pack, unpack } from '../js/backup.js';

const song = (id, title, more = {}) => ({ id, title, own: true, kind: 'PDF', by: 'Your PDF', bpm: 80, beatsPerBar: 4, bars: 1, barStarts: [0, 4], sheet: [{ page: 1, doubtful: true }], notes: [{ pitch: 60, written: 'C', start: 0, dur: 1, hand: 'R', finger: 1 }], hasLeft: false, added: 5, changed: 10, ...more });
const files = { 'own-1': Uint8Array.from([1, 10, 13, 255]), 'own-2': null, 'own-3': new Uint8Array(3000).fill(7) };
const make = async (songs, progress = {}) => new Uint8Array(await (await pack(songs, progress, async (id) => files[id])).arrayBuffer());
const songs = [song('own-1', 'Şarkı & "one"\n'), song('own-2', 'Two', { kind: 'MIDI' }), song('own-3', 'Three', { kind: 'recording', heard: [{ pitch: 60, start: 0.1, end: 1, vel: 3 }] })];

test('songs, scores and files come back as they were', async () => {
  const progress = { 'own-2': { 'wait-easy-R': { best: 0.9, last: 0.8 } } }, bytes = await make(songs, progress), back = unpack(bytes);
  assert.ok(isBackup(bytes));
  assert.deepEqual(back.map((b) => b.song), songs);
  assert.deepEqual(back.map((b) => b.file), Object.values(files));
  assert.deepEqual(back[1].progress, progress['own-2']);
});

test('nothing comes back twice, and the later correction wins', async () => {
  const back = unpack(await make(songs)), what = (here) => compare(back, here).map((b) => b.what);
  assert.deepEqual(what([]), ['new', 'new', 'new']);
  assert.deepEqual(what(songs), ['same', 'same', 'same']);
  assert.deepEqual(what([song('own-1', songs[0].title, { changed: 4 }), song('own-9', 'Two')]), ['newer', 'same', 'new'], 'an older copy here, and the same song added again');
  assert.deepEqual(what([song('own-1', 'Corrected later', { changed: 99 })]), ['same', 'new', 'new']);
});

test('a damaged file or a dangerous one is refused or cleaned', async () => {
  const bytes = await make(songs);
  assert.throws(() => unpack(bytes.slice(0, bytes.length - 5)));
  assert.throws(() => unpack(bytes.slice(0, 60)));
  assert.equal(isBackup(new Uint8Array([37, 80, 68, 70])), false);
  for (const bad of [{ id: 'own-1" onclick="x' }, { notes: [] }, { bars: 2 }, { bpm: '80' }, { kind: '<b>' }, { notes: [{ pitch: 'x', start: 0, dur: 1, hand: 'R' }] }]) assert.throws(() => unpack(new TextEncoder().encode(`PIANO COACH SONGS 1\n${JSON.stringify([{ song: song('own-1', 'x', bad), size: 0 }])}\n`)), JSON.stringify(bad));
  const [{ song: got }] = unpack(await make([song('own-2', 'x', { credit: '<img onerror=x>', by: '<img>' })]));
  assert.equal(got.credit, undefined);
  assert.doesNotMatch(got.by, /</);
});
