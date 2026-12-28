// The way back to the microphone after another app was in front. An iPhone can leave it dead in several ways.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let contexts = [], tracks = [], asked = 0, refuse = null;

class Node { connect(to) { return to; } disconnect() {} gain = { value: 1 }; }
class Context {
  constructor() { this.state = 'running'; this.from = performance.now(); this.sampleRate = 48000; contexts.push(this); this.audioWorklet = { addModule: async () => { this.added = true; } }; }
  get currentTime() { return this.dead ? 1 : (performance.now() - this.from) / 1000; }
  resume() { return this.dead ? new Promise(() => {}) : Promise.resolve(); }
  async close() { this.closed = true; }
  createGain() { return new Node(); }
  createDynamicsCompressor() { return new Node(); }
  createMediaStreamSource(stream) { return Object.assign(new Node(), { track: stream.track }); }
}
globalThis.window = { AudioContext: Context };
globalThis.AudioWorkletNode = class extends Node {
  constructor(context) {
    super();
    assert.ok(context.added, 'the worklet has to be added to every new context');
    const track = tracks.at(-1);
    this.port = {};
    this.timer = setInterval(() => { if (!context.dead && !context.closed && track.readyState === 'live' && !track.muted) this.port.onmessage?.({ data: new Float32Array(1024).fill(track.zero ? 0 : 0.0001) }); }, 20);
    this.timer.unref();
  }
  disconnect() { clearInterval(this.timer); }
};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => {
  asked++;
  if (refuse) throw refuse;
  const track = { readyState: 'live', muted: false, stop() { this.readyState = 'ended'; } };
  tracks.push(track);
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
} } } });

const { Input } = await import('../js/input.js');
const { Sound } = await import('../js/sound.js');
async function started() {
  contexts = []; tracks = []; asked = 0; refuse = null;
  const sound = new Sound();
  sound.load = async () => {};
  const input = new Input(sound), events = [];
  input.listen((e) => events.push(e));
  await input.startMic();
  return { sound, input, events };
}
const hears = async (input) => { const at = input.blockAt; await wait(80); return input.blockAt > at; };

test('a microphone that works is kept', async () => {
  const { input } = await started();
  await input.startMic();
  assert.equal(asked, 1);
  assert.ok(await hears(input));
});

const faults = {
  'an ended track': ({ input }) => { input.mic.track.readyState = 'ended'; },
  'a muted track': ({ input }) => { input.mic.track.muted = true; input.mic.track.onmute(); },
  'a context that never resumes': ({ sound }) => { sound.context.dead = true; sound.context.state = 'interrupted'; },
  'a context that says running but stands still': ({ sound }) => { sound.context.dead = true; },
  'only zeros after it was muted for a while': ({ input }) => { input.mic.track.onmute(); input.mic.track.zero = true; },
  'a microphone that was let go of': ({ input }) => { input.stopMic(); },
};
for (const [name, fault] of Object.entries(faults)) {
  test(`${name}: the next start opens a new microphone`, async () => {
    const it = await started();
    it.input.setCare(1.5);
    fault(it);
    await it.input.startMic();
    assert.equal(asked, 2);
    assert.equal(tracks.filter((t) => t.readyState === 'live').length, 1, 'the old microphone is let go of');
    assert.equal(contexts.filter((c) => !c.closed).length, 1, 'the old context is closed');
    assert.ok(await hears(it.input));
    assert.equal(it.input.source, 'mic');
    assert.equal(it.input.mic.tracker.care, 1.5, 'the sensitivity stays');
  });
}

test('a refused microphone gives its error and can be tried again', async () => {
  const { input } = await started();
  input.stopMic();
  refuse = Object.assign(new Error('no'), { name: 'NotAllowedError' });
  await assert.rejects(input.startMic(), { name: 'NotAllowedError' });
  assert.equal(input.mic, null);
  refuse = null;
  await input.startMic();
  assert.ok(await hears(input));
});

test('a microphone that ends while playing says so', async () => {
  const { input, events } = await started();
  input.mic.track.onended();
  assert.ok(events.some((e) => e.type === 'lost' && e.source === 'mic'));
});

test('silence from the microphone is noticed', async () => {
  const { input } = await started();
  assert.equal(input.micStalled, false);
  input.mic.track.muted = true;
  await wait(2700);
  assert.equal(input.micStalled, true);
});
