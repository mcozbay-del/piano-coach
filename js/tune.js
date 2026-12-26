// Setting the microphone: how carefully it listens, and a file with what it heard for finding out why it doesn't.

// Factor on every limit that compares a sound with the room.
export const CARE = { low: 2, normal: 1, high: 0.75 };

// Five keys in the middle of the piano, as a song that waits. The first is asked for softly.
export const TEST_KEYS = [60, 67, 64, 69, 65];
export const TEST_SONG = {
  id: 'microphone', bpm: 60, beatsPerBar: 4, bars: 5,
  notes: TEST_KEYS.map((pitch, i) => ({ pitch, start: i * 4, dur: 2, hand: 'R' })),
};

// What to choose after the test. falseNotes: heard while nobody played. misses: presses that did not count.
export function advise(now, { falseNotes, misses }) {
  if (falseNotes > 1) return now === 'high' ? 'normal' : 'low';
  if (misses > 1) return now === 'low' ? 'normal' : 'high';
  return now;
}

// A WAV file that any player opens, with the facts as JSON in a chunk of its own ("pcif").
export function report(samples, rate, facts) {
  let json = new TextEncoder().encode(JSON.stringify(facts));
  if (json.length % 2) json = new TextEncoder().encode(`${JSON.stringify(facts)} `);
  const size = samples.length * 4, out = new DataView(new ArrayBuffer(12 + 24 + 8 + json.length + 8 + size));
  let at = 0;
  const word = (t) => { for (const c of t) out.setUint8(at++, c.charCodeAt(0)); };
  const long = (v) => { out.setUint32(at, v, true); at += 4; }, short = (v) => { out.setUint16(at, v, true); at += 2; };
  word('RIFF'); long(out.byteLength - 8); word('WAVE');
  word('fmt '); long(16); short(3); short(1); long(rate); long(rate * 4); short(4); short(32); // 32-bit float, so nothing soft is rounded away
  word('pcif'); long(json.length); for (const b of json) out.setUint8(at++, b);
  word('data'); long(size); for (const v of samples) { out.setFloat32(at, v, true); at += 4; }
  return new Uint8Array(out.buffer);
}
