// Melody over a held bass, as synthetic piano audio through the detector and the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchTracker, midiToFreq } from '../js/pitch.js';
import { Session } from '../js/engine.js';
import { verify } from '../js/verify.js';
import { songById, atLevel } from '../js/songs.js';

const RATE = 48000;
function play(change) {
  const song = atLevel(songById('gnossienne'), 'medium'), bars = 9;
  const events = [], s = new Session(song, { mode: 'time', hands: 'B', byMic: true, to: bars, emit: (e) => events.push(e) });
  const lead = -s.pos, beat = 1 / s.beatsPerSecond;
  const audio = new Float32Array(Math.ceil((lead + bars * 4 + 2) * beat * RATE));
  const planned = [];
  let count = 0;
  for (const n of song.notes.filter((x) => x.start < bars * 4)) {
    const alone = !song.notes.some((o) => o !== n && o.start === n.start);
    let pitch = n.pitch;
    if (change && n.hand === 'R' && alone && ++count % 3 === 0) { pitch += [1, -2, 2, -1][planned.length % 4]; planned.push(pitch); }
    const from = Math.round((lead + n.start) * beat * RATE), length = Math.round(n.dur * 0.95 * beat * RATE), f = midiToFreq(pitch);
    for (let h = 1; h <= 8; h++) for (let i = 0; i < length + 4800 && from + i < audio.length; i++) {
      const t = i / RATE;
      audio[from + i] += (0.2 / h ** 1.3) * Math.min(1, t / 0.004) * Math.exp(-t * (1 + h * 0.4)) * (i > length ? Math.exp(-(i - length) / 1200) : 1) * Math.sin(2 * Math.PI * f * h * t);
    }
  }
  const tracker = new PitchTracker(RATE);
  for (let i = 0; i < audio.length && !s.finished; i += 1024) {
    for (const e of tracker.push(audio.subarray(i, i + 1024))) {
      if (e.type === 'bump') s.maybe(e.lag); else s.noteOn(e.midi, { lag: e.lag, sure: e.type === 'note', chords: false });
    }
    s.tick(1024 / RATE);
  }
  return { result: s.result(), wrong: events.filter((e) => e.type === 'wrong').map((e) => e.pitch), planned };
}

test('perfect playing over a held bass gets no blame', () => {
  const { result } = play(false);
  assert.deepEqual([result.wrong, result.missed], [0, 0]);
});
test('at least half of the wrong melody notes over a held bass are caught', () => {
  const { wrong, planned } = play(true);
  assert.ok(planned.length >= 5);
  assert.ok(planned.filter((p) => wrong.includes(p)).length >= planned.length / 2, `${wrong} of ${planned}`);
});
test('a wrong key inside a chord is named, the right ones are confirmed, an octave is left open', () => {
  const chord = (pitches) => {
    const audio = new Float32Array(RATE * 1.5);
    for (const p of pitches) for (let h = 1; h <= 8; h++) for (let i = 0; i < RATE; i++) audio[RATE / 2 + i] += (0.12 / h ** 1.2) * Math.min(1, i / 200) * Math.exp((-i / RATE) * (1 + h * 0.4)) * Math.sin((2 * Math.PI * midiToFreq(p) * h * i) / RATE);
    const heard = new PitchTracker(RATE).push(audio).find((e) => e.sound);
    return verify(heard.sound, [48, 55, 64, 72]);
  };
  assert.deepEqual(chord([48, 55, 64, 72]).filter((v) => v?.heard), []);
  assert.ok(chord([48, 55, 64, 72]).filter((v) => v === 'right').length >= 3);
  assert.deepEqual(chord([48, 55, 65, 72])[2], { heard: 65 });
  assert.deepEqual(chord([48, 55, 68, 72])[2], { heard: 68 });
  assert.equal(chord([48, 55, 76, 72])[2]?.heard, undefined);
});
test('with both hands chosen, a hand that is not played gets named and gives no score', () => {
  const run = (hands) => {
    const s = new Session(atLevel(songById('jingle'), 'medium'), { mode: 'time', hands: 'B', byMic: true, to: 8 });
    const at = (step) => { while (s.pos < step.start) s.tick(0.01); };
    for (const step of s.steps) {
      at(step);
      const pitches = step.notes.filter((n) => hands.includes(n.hand)).map((n) => n.pitch), binHz = 5.86, diff = new Float64Array(1000);
      for (const p of pitches) for (let h = 1; h <= 8; h++) for (const d of [-1, 0, 1]) { const k = Math.round((midiToFreq(p) * h) / binHz) + d; if (k < 1000) diff[k] += (d ? 0.5 : 1) / h; }
      if (pitches.length) s.noteOn(pitches[0], { sure: true, chords: false, sound: { diff, binHz } });
    }
    while (!s.finished) s.tick(0.05);
    return s.result();
  };
  assert.deepEqual(run('LR').quietHands, []);
  assert.ok(run('LR').accuracy > 0.9);
  assert.deepEqual(run('R').quietHands, ['L']);
  assert.equal(run('R').accuracy, null);
});
