// The piano on the cable: which keys arrive, and what plugging in and out does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../js/input.js';

const port = (id, name = 'Digital Piano') => ({ id, name, state: 'connected', onmidimessage: null });
function piano(...ports) {
  const input = new Input({ setSession() {} }), events = [];
  input.listen((e) => events.push(e));
  input.midi = { inputs: new Map(ports.map((p) => [p.id, p])) };
  const alive = (p) => p.onmidimessage({ data: Uint8Array.from([0xfe]), timeStamp: 0 });
  const play = (p, data, timeStamp = performance.now()) => p.onmidimessage({ data: Uint8Array.from(data), timeStamp });
  return { input, events, play, alive, keys: () => events.filter((e) => e.type === 'on' || e.type === 'off').map((e) => `${e.type} ${e.pitch}`) };
}

test('a chord in one packet, and the clock in between', () => {
  const p = port('a'), { input, play, keys } = piano(p);
  input.bindMidi();
  play(p, [0x90, 60, 80, 64, 80, 0xfe, 67, 80]);
  play(p, [0xfe]);
  play(p, [0xb0, 64, 127, 0x90, 60, 0, 0x80, 64, 0]);
  assert.deepEqual(keys(), ['on 60', 'on 64', 'on 67', 'off 60', 'off 64']);
});

test('the same piano twice in the list gives each key once, and a repeated key counts', () => {
  const a = port('a'), b = port('b', 'All'), { input, play, keys } = piano(a, b);
  input.bindMidi();
  for (const p of [a, b]) play(p, [0x90, 60, 80]);
  for (const p of [a, b]) play(p, [0x80, 60, 0]);
  for (const p of [a, b]) play(p, [0x90, 60, 80]);
  assert.deepEqual(keys(), ['on 60', 'off 60', 'on 60']);
});

test('a clock that counts from elsewhere is not taken for a late key', () => {
  const p = port('a'), { input, play, events } = piano(p);
  input.bindMidi();
  play(p, [0x90, 60, 80], -90000); play(p, [0x90, 62, 80], performance.now() + 90000); play(p, [0x90, 64, 80], performance.now() - 40);
  const [early, late, right] = events.filter((e) => e.type === 'on').map((e) => e.lag);
  assert.equal(early, 0); assert.equal(late, 0); assert.ok(right > 0.03 && right < 0.1);
});

test('a port with nothing behind it is not a piano', () => {
  const phantom = port('x', 'MIDIWeb In'), p = port('a'), { input, events, alive } = piano(phantom);
  input.bindMidi(); input.bindMidi();
  assert.equal(input.device, ''); assert.equal(input.source, 'screen'); assert.deepEqual(events, []);
  input.midi.inputs.set('a', p); input.bindMidi();
  assert.equal(input.device, '', 'also a new one has to say something first');
  alive(p);
  assert.equal(input.device, 'Digital Piano'); assert.equal(input.source, 'midi');
});

test('plugging in and out, and the name that came and went is known from then on', () => {
  const p = port('a'), net = port('n', 'Network Session 1'), { input, events, alive } = piano(net);
  input.bindMidi();
  input.midi.inputs.set('a', p); input.bindMidi(); alive(p); alive(p);
  assert.equal(input.source, 'midi');
  input.midi.inputs.delete('a'); input.bindMidi(); input.bindMidi();
  assert.equal(input.known, 'Digital Piano');
  assert.equal(input.source, 'screen');
  assert.deepEqual(events.map((e) => e.type), ['status', 'status', 'lost']);
  input.midi.inputs.set('b', port('b')); input.bindMidi();
  assert.equal(input.source, 'midi', 'back without a key');
});

test('a clock, a pedal or a key let go is no proof', () => {
  const x = port('x', 'Phantom'), { input, play } = piano(x);
  input.bindMidi();
  for (const data of [[0xf8], [0xff], [0xb0, 64, 127], [0x80, 60, 0], [0x90, 60, 0]]) play(x, data);
  assert.equal(input.device, '');
  play(x, [0x90, 60, 80]);
  assert.equal(input.device, 'Phantom');
});

test('a port that is always there does not become known', () => {
  const x = port('x', 'All Devices'), { input, alive } = piano(x);
  input.bindMidi(); alive(x);
  assert.equal(input.device, 'All Devices'); assert.equal(input.known, '');
});

test('silence is not a loose cable, and a piano that is there does not push the chosen way aside', () => {
  const p = port('a'), { input, play, alive } = piano(p);
  input.bindMidi(); alive(p); input.use('screen'); input.bindMidi(); alive(p);
  assert.equal(input.source, 'screen');
  play(p, [0x90, 60, 80]);
  assert.equal(input.source, 'midi');
});
