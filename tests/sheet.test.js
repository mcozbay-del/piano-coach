import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SONGS, songById, atLevel } from '../js/songs.js';
import { toSong } from '../js/catalogue.js';
import { printed, pack, unpack } from '../js/score/printed.js';
import { engrave } from '../js/sheet.js';
import { faults, readable } from '../js/check.js';

const read = (file) => JSON.parse(fs.readFileSync(new URL(`../library/${file}.json`, import.meta.url), 'utf8'));
const pitchOf = (written) => { const [, letter, signs, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(written); return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] + (signs[0] === 'b' ? -signs.length : signs.length) + 12 * (Number(octave) + 1); };

test('every sheet in the library shows exactly the notes of its song', () => {
  const rows = read('index').filter((row) => (row[7] || '').includes('s'));
  assert.equal(rows.length + 1, fs.readdirSync(new URL('../library/sheets', import.meta.url)).length); // and Gnossienne No. 1
  const keysOnly = [];
  for (const [id, title, by, , level] of [...rows, ['gnossienne']]) {
    const song = id === 'gnossienne' ? songById(id) : toSong({ id, title, by, level }, read(id)), score = unpack(read(`sheets/${id}`)), seen = new Set();
    for (const item of score.items) for (const key of item.keys) {
      assert.equal(pitchOf(key.written), song.notes[key.note].pitch, id);
      if (!key.tieEnd && !item.grace) assert.ok(Math.abs((song.barStarts?.[item.bar] ?? item.bar * song.beatsPerBar) + item.pos - song.notes[key.note].start) < 0.02, `${id}, bar ${item.bar + 1}`);
      seen.add(key.note);
    }
    assert.equal(seen.size, song.notes.length, id);
    // Read back from the paper as a player would, at every level. In a few songs a group loses its number on an
    // easier level; the app shows the keys there.
    for (const what of ['easy', 'medium', 'full']) {
      const sheet = engrave({ ...atLevel(song, what), score });
      if (!readable(sheet)) { assert.ok(what !== 'full' && !sheet.rough.length && faults(sheet).every((f) => f.kind === 'count'), `${id} ${what}`); keysOnly.push(`${id} ${what}`); }
    }
  }
  assert.ok(keysOnly.length < 20, keysOnly.join());
});

test('the songs of the app itself can be written at every level', () => {
  for (const { id } of SONGS) if (id !== 'gnossienne') for (const level of ['easy', 'medium', 'full']) assert.ok(readable(engrave(atLevel(songById(id), level))), `${id} ${level}`);
});

test('a print that does not fit the song gives no sheet', () => {
  const head = (at, pitch, written, more = {}) => ({ at, staff: 0, voice: 1, type: 4, dots: 0, tuplet: null, length: 1, keys: [{ id: at, pitch, written, ...more }] });
  const print = (items) => ({ items, key: [[0, 0]], time: [[0, 4, 4]], clefs: [[0, 0, 'G']] }), note = (start, pitch, dur = 1) => ({ start, pitch, dur, hand: 'R' });
  const good = printed(print([head(0, 60, 'C4'), head(1, 62, 'D4')]), [0, 4], [note(0, 60), note(1, 62)]);
  assert.deepEqual(good.score.items.map((q) => q.keys[0].note), [0, 1]);
  assert.deepEqual(unpack(pack(good.score)).items[1].keys, [{ written: 'D4', note: 1 }]);
  assert.match(printed(print([head(0, 60, 'C4'), head(1, 64, 'E4')]), [0, 4], [note(0, 60), note(1, 62)]).why, /not in the song/);
  assert.match(printed(print([head(0, 60, 'C4')]), [0, 4], [note(0, 60), note(1, 62)]).why, /not in the print/);
  // A tie is one key press.
  assert.equal(printed(print([head(0, 60, 'C4', { tieStart: true }), head(1, 60, 'C4', { tieEnd: true })]), [0, 4], [note(0, 60, 2)]).score.items[1].keys[0].note, 0);
});

test('the reading notices a missing sign, head, stem, beam or tie', () => {
  const sheet = engrave({ ...atLevel(songById('gnossienne'), 'full'), score: unpack(read('sheets/gnossienne')) });
  const kinds = { sign: (q) => q.t === 'glyph' && '\uE260\uE261\uE262'.includes(q.c) && !q.s, head: (q) => q.t === 'head', stem: (q) => q.t === 'line' && !q.ledger && q.ev !== undefined, beam: (q) => q.t === 'beam' && q.evs, tie: (q) => q.t === 'tie' };
  for (const [name, is] of Object.entries(kinds)) {
    const bar = sheet.bars.find((b) => b.items.some(is)), items = bar.items, one = items.find(is);
    bar.items = items.filter((q) => q !== one);
    assert.ok(faults(sheet).length, name);
    bar.items = items;
  }
});
