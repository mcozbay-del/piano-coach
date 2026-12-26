// Is this a piano alone? A second, very small network (basic-pitch by Spotify, Apache-2.0) hears notes of any
// instrument or voice. In a piano recording the piano network knows most of the notes it finds. Where it does not,
// something else is playing.

export const LOW = 22050; // samples a second this network takes
const N = LOW * 2 - 256, SKIP = 15 * 256, HOP = N - 2 * SKIP, FRAMES = 172, KEYS = 88;
// On 18 recordings of a piano alone, most of them also with a simulated room, the share below was 0.95 and more; with a band or
// singing over it mostly 0.88 and less. Between the two, the learner gets the notes and a warning.
export const PIANO = 0.9, SURE = 0.955;

// run(sound) -> { note, onset }, each FRAMES x KEYS. Gives the starts of the notes as [{ start, pitch }].
export async function anyNotes(sound, run) {
  const notes = [], onsets = [];
  for (let from = -SKIP; from < sound.length; from += HOP) {
    const cut = new Float32Array(N);
    cut.set(sound.subarray(Math.max(0, from), Math.max(0, from + N)), Math.max(0, -from));
    const { note, onset } = await run(cut);
    for (let f = 15; f < FRAMES - 15; f++) { notes.push(note.slice(f * KEYS, (f + 1) * KEYS)); onsets.push(onset.slice(f * KEYS, (f + 1) * KEYS)); }
  }
  const T = Math.min(notes.length, Math.floor((sound.length * 86) / LOW)), rise = Array.from({ length: T }, () => new Float32Array(KEYS));
  let top = 0, most = 0;
  for (let t = 0; t < T; t++) for (let k = 0; k < KEYS; k++) {
    top = Math.max(top, onsets[t][k]);
    if (t >= 2) { rise[t][k] = Math.max(0, Math.min(notes[t][k] - notes[t - 1][k], notes[t][k] - notes[t - 2][k])); most = Math.max(most, rise[t][k]); }
  }
  const start = (t, k) => Math.max(onsets[t][k], most ? (rise[t][k] * top) / most : 0), left = notes.map((r) => Float32Array.from(r)), out = [];
  for (let t = T - 2; t > 0; t--) for (let k = KEYS - 1; k >= 0; k--) {
    const v = start(t, k);
    if (v < 0.5 || v <= start(t - 1, k) || v <= start(t + 1, k)) continue;
    let i = t + 1, low = 0;
    while (i < T - 1 && low < 11) { if (left[i][k] < 0.3) low++; else low = 0; i++; }
    i -= low;
    if (i - t <= 11) continue;
    for (let j = t; j < i; j++) for (const q of [k - 1, k, k + 1]) if (q >= 0 && q < KEYS) left[j][q] = 0;
    // One frame is 256 samples, but each window of 142 frames stands for a little less than that.
    out.push({ start: (t * 256) / LOW - Math.floor(t / FRAMES) * ((256 / LOW) * (FRAMES - N / 256) + 0.0018), pitch: 21 + k });
  }
  return out.sort((a, b) => a.start - b.start);
}

// How strong a key's tone is in the 93 ms around a moment.
const N2 = 2048, WINDOW = Float64Array.from({ length: N2 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N2 - 1)));
function strength(sound, at, pitch) {
  const from = Math.floor(at * LOW) - N2 / 2;
  let best = 0;
  for (const off of [-1 / 36, 0, 1 / 36]) {
    const step = (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12 + off)) / LOW;
    let re = 0, im = 0;
    for (let i = Math.max(0, -from); i < N2 && from + i < sound.length; i++) { const v = sound[from + i] * WINDOW[i]; re += v * Math.cos(step * i); im += v * Math.sin(step * i); }
    best = Math.max(best, Math.hypot(re, im));
  }
  return best + 1e-6;
}

const TONES = new Set([12, 19, 24, 28, 31, 34, 36]); // overtones, in half steps above the key
const RISE = 13; // dB

// The share of the notes in `any` that the piano network heard too, within a tenth of a second. null: too little to go by.
// A piano with its pedal down keeps ringing, and the small network hears new notes in that. So a note counts as something
// else only if it is not an overtone of a key struck then, and if its tone really grew louder at that moment.
export function pianoShare(any, piano, sound) {
  if (any.length < 12) return null;
  let same = 0, other = 0;
  for (const n of any) {
    const now = piano.filter((p) => Math.abs(p.start - n.start) <= 0.1);
    if (now.some((p) => p.pitch === n.pitch)) same++;
    else if (!now.some((p) => TONES.has(n.pitch - p.pitch))
      && 20 * Math.log10(Math.max(strength(sound, n.start + 0.06, n.pitch), strength(sound, n.start + 0.1, n.pitch)) / strength(sound, n.start - 0.05, n.pitch)) >= RISE) other++;
  }
  return same + other ? same / (same + other) : null;
}
