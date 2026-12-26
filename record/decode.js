// The parts of Transkun (Yujia Yan, MIT) around its networks: from sound to what they take in, and from what they
// give back to notes. It hears a recording in overlapping pieces and joins notes that go on into the next piece.

export const RATE = 44100;
const HOP = 1024, SIZE = 4096, BINS = 2049, MELS = 229, WINDOWS = 6, EPS = 1e-5, TRACKS = 90, WIDE = 256;
// The network was trained on pieces of 691 frames, 16 seconds, and loses a third of the notes with any other length.
const FRAMES = 691, STEP = 604, GROUP = 15; // each piece starts 14 seconds after the one before; keys are scored in groups to save memory

// Two real signals go through one complex transform of 4096 points.
const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE)), sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE));
const turned = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 0; b < 12; b++) r |= ((i >> b) & 1) << (11 - b); return r; });
function transform(re, im) {
  for (let i = 0; i < SIZE; i++) { const j = turned[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let half = 1; half < SIZE; half *= 2) {
    const skip = SIZE / 2 / half;
    for (let at = 0; at < SIZE; at += half * 2) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * skip], s = sin[k * skip], a = at + k, b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}

// tables: the filters (2049 x 229) and the windows (6 x 4096) that belong to the network.
export function features(sound, tables) {
  const frames = Math.ceil(sound.length / HOP) + 1, out = new Float32Array(frames * MELS * WINDOWS), n = frames * SIZE;
  const sample = (f, i) => sound[f * HOP + i - SIZE / 2] || 0;
  let sum = 0, square = 0;
  for (let f = 0; f < frames; f++) for (let i = 0; i < SIZE; i++) { const v = sample(f, i); sum += v; square += v * v; }
  const mean = sum / n, spread = Math.sqrt(Math.max(0, (square - n * mean * mean) / (n - 1))) + 1e-8, floor = Math.log(EPS);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), frame = new Float64Array(SIZE), power = [new Float64Array(BINS), new Float64Array(BINS)];
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < SIZE; i++) frame[i] = (sample(f, i) - mean) / spread;
    for (let w = 0; w < WINDOWS; w += 2) {
      for (let i = 0; i < SIZE; i++) { re[i] = frame[i] * tables.windows[w * SIZE + i]; im[i] = frame[i] * tables.windows[(w + 1) * SIZE + i]; }
      transform(re, im);
      for (let k = 0; k < BINS; k++) {
        const j = (SIZE - k) % SIZE, ar = re[k] + re[j], ai = im[k] - im[j], br = im[k] + im[j], bi = re[j] - re[k];
        power[0][k] = (ar * ar + ai * ai) / 4 / SIZE; power[1][k] = (br * br + bi * bi) / 4 / SIZE;
      }
      for (let z = 0; z < 2; z++) {
        for (let m = 0; m < MELS; m++) {
          let v = 0;
          for (let k = tables.from[m]; k < tables.to[m]; k++) v += power[z][k] * tables.filters[k * MELS + m];
          out[(f * MELS + m) * WINDOWS + w + z] = (Math.log(v + EPS) - floor) / -floor;
        }
      }
    }
  }
  return { data: out, shape: [1, frames, MELS, WINDOWS] };
}

export function prepare(filters, windows) {
  const from = new Uint16Array(MELS), to = new Uint16Array(MELS);
  for (let m = 0; m < MELS; m++) {
    let a = 0, b = BINS;
    while (a < BINS && !filters[a * MELS + m]) a++;
    while (b > a && !filters[(b - 1) * MELS + m]) b--;
    from[m] = a; to[m] = b;
  }
  return { filters, windows, from, to };
}

// The best row of notes on one key, from the frame `start` on. pair[(end * T) + begin], times the length, says how good
// one note is; own[t] how good a very short one.
export function bestNotes(pair, own, T, start) {
  const sum = new Float32Array(T), next = new Int32Array(T).fill(-1), found = [];
  sum[T - 1] = Math.max(0, own[T - 1]);
  for (let i = T - 2; i >= 0; i--) {
    let best = -Infinity, to = -1;
    for (let e = i + 1; e < T; e++) { const v = sum[e] + pair[e * T + i] * (e - i); if (v > best) { best = v; to = e; } }
    if (best > sum[i + 1]) next[i] = to; else best = sum[i + 1];
    sum[i] = best + Math.max(0, own[i]);
  }
  for (let at = start; at < T;) {
    if (own[at] > 0) found.push([at, at]);
    if (at === T - 1) break;
    if (next[at] < 0) at++; else { found.push([at, next[at]]); at = next[at]; }
  }
  return found;
}

// The mean of a continuous Bernoulli distribution, moved to -0.5 .. 0.5: how far a note begins from the middle of its frame.
function within(logit) {
  const p = 1 / (1 + Math.exp(-logit)), mean = Math.abs(p - 0.5) < 1e-3 ? 0.5 + (p - 0.5) / 3 : p / (2 * p - 1) + 1 / (2 * Math.atanh(1 - 2 * p));
  return Math.max(-0.5, Math.min(0.5, (mean - 0.5) / 0.99));
}

// networks: { piano(features) -> ctx, score(ctx of some keys) -> { S, c }, heads(ends) -> { velLogits, ofRaw } }.
// Gives [{ start, end, pitch, vel }] in seconds. onPart(done, all, notes so far) may return false to stop.
export async function hear(sound, tables, networks, onPart = () => {}) {
  const size = (FRAMES - 1) * HOP, hop = STEP * HOP, before = size - hop, second = HOP / RATE, keys = Array.from({ length: TRACKS }, () => []);
  let starts = new Array(TRACKS).fill(before / HOP);
  const parts = Math.max(1, Math.ceil((sound.length + before) / hop)), soFar = () => finish(keys);
  for (let p = 0; p < parts; p++) {
    const from = p * hop - before, cut = new Float32Array(size), zero = from / RATE, T = FRAMES;
    cut.set(sound.subarray(Math.max(0, from), Math.max(0, from + size)), Math.max(0, -from));
    const last = new Array(TRACKS).fill(0);
    if (cut.some((v) => Math.abs(v) > 1e-5)) {
      const ctx = await networks.piano(features(cut, tables)), found = [];
      for (let k = 0; k < TRACKS; k += GROUP) {
        const { S, c } = await networks.score({ data: ctx.subarray(k * T * WIDE, (k + GROUP) * T * WIDE), shape: [GROUP, T, WIDE] });
        for (let j = 0; j < GROUP; j++) for (const [a, b] of bestNotes(S.subarray(j * T * T, (j + 1) * T * T), c.subarray(j * T, (j + 1) * T), T, starts[k + j])) found.push([k + j, a, b]);
      }
      if (found.length) {
        const data = new Float32Array(found.length * WIDE * 3);
        found.forEach(([k, a, b], i) => {
          const x = (k * T + a) * WIDE, y = (k * T + b) * WIDE, o = i * WIDE * 3;
          for (let d = 0; d < WIDE; d++) { data[o + d] = ctx[x + d]; data[o + WIDE + d] = ctx[y + d]; data[o + 2 * WIDE + d] = ctx[x + d] * ctx[y + d]; }
        });
        const { velLogits, ofRaw } = await networks.heads({ data, shape: [found.length, WIDE * 3] }), ends = new Float64Array(TRACKS);
        found.forEach(([k, a, b], i) => {
          let vel = 0;
          for (let v = 1; v < 128; v++) if (velLogits[i * 128 + v] > velLogits[i * 128 + vel]) vel = v;
          const start = Math.max((a + within(ofRaw[i * 4])) * second, ends[k]), end = Math.max((b + within(ofRaw[i * 4 + 1])) * second, start + 1e-8);
          ends[k] = end;
          const begins = a > 0 || ofRaw[i * 4 + 2] > 0, stops = b < T - 1 || ofRaw[i * 4 + 3] > 0;
          if (stops) last[k] = b;
          const note = { start: Math.max(0, start + zero), end: Math.max(0, end + zero), vel, stops }, list = keys[k], held = list.at(-1);
          if (held && note.start < held.end) {
            if (begins) list[list.length - 1] = note; else { held.stops = stops; held.end = Math.max(held.end, note.end); }
          } else if (begins) list.push(note);
        });
      }
    }
    starts = last.map((f) => Math.max(0, f - STEP));
    if (await onPart(p + 1, parts, soFar) === false) return null;
  }
  return finish(keys);
}

// The first two tracks are the pedals.
function finish(keys) {
  return keys.slice(2).flatMap((list, i) => list.filter((n, k) => (n.stops || k === list.length - 1) && n.end > n.start).map(({ start, end, vel }) => ({ start, end, vel, pitch: 21 + i })))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
