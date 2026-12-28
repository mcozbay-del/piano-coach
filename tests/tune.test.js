// Setting the microphone: what it advises, and the file with what was heard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { advise, report } from '../js/tune.js';
import { turkish } from '../js/words.js';

test('missed presses make it listen more closely, a restless room less', () => {
  assert.equal(advise('normal', { falseNotes: 0, misses: 1 }), 'normal');
  assert.equal(advise('normal', { falseNotes: 0, misses: 2 }), 'high');
  assert.equal(advise('normal', { falseNotes: 3, misses: 2 }), 'low');
});
test('a sound report is a WAV file with the facts inside', () => {
  const bytes = report(new Float32Array([0, 0.5, -0.001]), 48000, { rate: 48000, note: 'ğ' }), view = new DataView(bytes.buffer), text = (a, b) => new TextDecoder().decode(bytes.subarray(a, b));
  assert.equal(text(0, 4) + text(8, 12), 'RIFFWAVE');
  assert.equal(view.getUint32(4, true), bytes.length - 8);
  const length = view.getUint32(40, true), data = 44 + length;
  assert.deepEqual(JSON.parse(text(44, data)), { rate: 48000, note: 'ğ' });
  assert.equal(text(data, data + 4), 'data');
  assert.equal(view.getUint32(data + 4, true), 12);
  assert.ok(Math.abs(view.getFloat32(data + 16, true) + 0.001) < 1e-6);
});
test('every sentence about the microphone is Turkish', () => {
  const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), part = source.slice(source.indexOf('// ---------- setting the microphone'), source.indexOf('// The share sheet on a phone'));
  const texts = [...part.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1].replace(/<[^>]*>/g, '').replaceAll("\\'", "'")).filter((t) => /^\p{Lu}[^<>]* [^<>]*$/u.test(t));
  assert.ok(texts.length > 10);
  for (const text of [...texts, 'Play Do, softly', 'Heard at the first press: 4 of 5.', 'I heard Re.', 'I did not hear it. I listen more closely now. Play it again.', 'Loudest sound: 310. Room: 12.', 'Loudest sound: 310. Quietest moment: 4.', 'The microphone is set to Less. Measure again', 'Not heard? Set the microphone']) assert.notEqual(turkish(text) ?? text, text, text);
});
