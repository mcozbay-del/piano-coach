// Plays synthetic piano tones through the same detector the microphone uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchTracker, midiToFreq } from '../js/pitch.js';

const RATE = 48000;
function render(notes, { noise = 0 } = {}) {
  const out = new Float32Array(Math.ceil((Math.max(...notes.map((n) => n[1] + n[2])) + 0.5) * RATE));
  for (const [midi, start, length] of notes) {
    const f = midiToFreq(midi);
    for (let h = 1; h <= 10 && f * h < 9000; h++) {
      const freq = f * h * Math.sqrt(1 + 0.0003 * h * h), amp = 0.25 / h ** 1.3;
      for (let i = 0; i < (length + 0.15) * RATE; i++) {
        const t = i / RATE;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * (1 + h * 0.4)) * (t > length ? Math.exp(-(t - length) * 40) : 1);
        out[Math.round(start * RATE) + i] += amp * env * Math.sin(2 * Math.PI * freq * t);
      }
    }
  }
  let seed = 1;
  if (noise) for (let i = 0; i < out.length; i++) { seed = (seed * 16807) % 2147483647; out[i] += (seed / 1073741823 - 1) * noise; }
  return out;
}
function listen(audio) {
  const tracker = new PitchTracker(RATE), events = [];
  for (let i = 0; i < audio.length; i += 1024) events.push(...tracker.push(audio.subarray(i, i + 1024)).map((e) => ({ ...e, at: i / RATE - e.lag })));
  return events;
}
const line = (pitches, step, length) => pitches.map((p, i) => [p, 0.4 + i * step, length]);
const named = (events) => events.filter((e) => e.type === 'note').map((e) => e.midi);

test('names every key from C3 to C6, with no wrong names', () => {
  const pitches = Array.from({ length: 37 }, (_, i) => 48 + i);
  const got = named(listen(render(line(pitches, 0.5, 0.35), { noise: 0.002 })));
  assert.ok(got.length >= 35, `heard ${got.length} of 37`);
  assert.ok(got.every((p) => pitches.includes(p)));
  assert.deepEqual(got, [...got].sort((a, b) => a - b));
});
test('counts repeated notes, and a held note only once', () => {
  assert.deepEqual(named(listen(render(line([60, 60, 60, 60, 60], 0.4, 0.3)))), [60, 60, 60, 60, 60]);
  assert.deepEqual(named(listen(render([[60, 0.4, 4]]))), [60]);
});
test('a ringing note does not hide or fake the next one', () => {
  assert.deepEqual(named(listen(render(line([60, 64, 67, 65, 62], 0.5, 1.5)))), [60, 64, 67, 65, 62]);
});
test('hears a soft or distant piano as well as a loud one', () => {
  const pitches = [65, 67, 71, 72, 75, 77, 79, 72, 71, 60, 55];
  const audio = render(line(pitches, 0.8, 0.7)), top = audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  let seed = 3;
  const hiss = Float32Array.from(audio, () => { seed = (seed * 16807) % 2147483647; return (seed / 1073741823 - 1) * 0.0001; });
  for (const peak of [0.1, 0.01, 0.002]) assert.deepEqual(named(listen(audio.map((v, i) => (v / top) * peak + hiss[i]))), pitches, `peak ${peak}`);
});
test('never mistakes the octave', () => {
  const played = [60, 72, 60, 48, 60, 72, 84, 72];
  const events = listen(render(line(played, 0.6, 0.35)));
  assert.deepEqual(named(events), played);
});
test('stays quiet in silence and in noise', () => {
  assert.equal(listen(new Float32Array(RATE * 3)).length, 0);
  let seed = 7;
  const hiss = Float32Array.from({ length: RATE * 6 }, () => { seed = (seed * 16807) % 2147483647; return (seed / 1073741823 - 1) * 0.02; });
  assert.equal(listen(hiss).length, 0);
});
test('answers within a fifth of a second above middle C', () => {
  for (const e of listen(render(line([60, 64, 67, 72], 0.5, 0.35)))) assert.ok(e.lag < 0.2, `${e.lag}`);
});

test('never praises a wrong key', () => {
  for (const wanted of [60, 64, 67, 72]) {
    const wrong = [-24, -12, -7, -5, -2, -1, 1, 2, 5, 7, 12, 19].map((d) => wanted + d).filter((p) => p >= 45);
    const got = listen(render(line(wrong, 0.5, 0.35), { noise: 0.002 }));
    assert.ok(!named(got).includes(wanted), `heard ${wanted} in ${wrong}`);
  }
});

test('knows talking from playing', () => {
  // Vowels: a buzz whose pitch slides and swells, broken by short gaps.
  const talk = new Float32Array(RATE * 6);
  let phase = 0;
  for (let i = 0; i < talk.length; i++) {
    const t = i / RATE, syllable = Math.floor(t / 0.25), at = (t % 0.25) / 0.25;
    phase += (2 * Math.PI * (130 + 25 * Math.sin(syllable * 2.3) + 45 * at)) / RATE;
    for (let h = 1; h <= 12; h++) talk[i] += (0.12 / h ** 0.8) * Math.sin(Math.PI * at) ** 2 * Math.sin(h * phase);
  }
  const voices = listen(talk).filter((e) => e.type !== 'bump');
  assert.ok(voices.length > 5 && voices.slice(2).filter((e) => e.voice).length >= (voices.length - 2) * 0.8, `${voices.map((e) => Number(e.voice))}`);
  assert.ok(listen(render(line([60, 64, 67, 72, 71, 67, 65, 62, 60], 0.5, 0.45))).every((e) => !e.voice));
});
