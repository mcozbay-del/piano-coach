// Melody over a held bass, as synthetic piano audio through the detector and the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchTracker, midiToFreq } from '../js/pitch.js';
import { Session } from '../js/engine.js';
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
    if (change && n.hand === 'R' && alone && ++count % 4 === 0) { pitch += [1, -2, 2, -1][planned.length % 4]; planned.push(pitch); }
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
