// Turns microphone audio into piano notes.
//
// For every new attack it compares the sound just after the attack with the
// sound just before it. Only what is new counts, so a note that is still
// ringing is not mistaken for the next one. When the evidence is thin the
// tracker reports "unsure" instead of guessing.

const HOP = 512;
const FLUX_SIZE = 1024;
const LOWEST = 33;   // A1
const HIGHEST = 98;  // D7
const HARMONICS = 10;

export const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci;
        const xi = re[k + half] * ci + im[k + half] * cr;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi;
        re[k] += xr; im[k] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const windows = new Map();
function hann(n) {
  if (!windows.has(n)) {
    windows.set(n, Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)));
  }
  return windows.get(n);
}

// Magnitude spectrum, scaled so that a sine of amplitude 1 reads about 1.
function spectrum(samples, start, length, size = length) {
  const re = new Float64Array(size), im = new Float64Array(size), w = hann(length);
  for (let i = 0; i < length; i++) re[i] = (samples[start + i] || 0) * w[i];
  fft(re, im);
  const mag = new Float64Array(size / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = (Math.hypot(re[i], im[i]) * 4) / length;
  return mag;
}

function findPeaks(mag, binHz) {
  const lo = Math.max(2, Math.floor(50 / binHz)), hi = Math.min(mag.length - 2, Math.ceil(6000 / binHz));
  let max = 0;
  for (let i = lo; i < hi; i++) max = Math.max(max, mag[i]);
  const floor = max * 0.06, peaks = [];
  for (let i = lo; i < hi; i++) {
    const m = mag[i];
    if (m < floor || m < mag[i - 1] || m <= mag[i + 1]) continue;
    const a = Math.log(mag[i - 1] + 1e-12), b = Math.log(m), c = Math.log(mag[i + 1] + 1e-12);
    const d = a - 2 * b + c;
    const shift = d ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0;
    peaks.push({ f: (i + shift) * binHz, a: m });
  }
  return { peaks, max };
}

// How well one piano key explains the peaks.
function scoreKey(peaks, total, midi, binHz) {
  const f0 = midiToFreq(midi);
  const stiffness = 0.0004 * 2 ** ((midi - 60) / 9); // upper partials run sharp
  const seen = new Float64Array(HARMONICS + 1);
  let matched = 0, cents = 0, weight = 0;
  for (const p of peaks) {
    const h = Math.round(p.f / f0);
    if (h < 1 || h > HARMONICS) continue;
    const ideal = h * f0, sharp = ideal * Math.sqrt(1 + stiffness * h * h);
    const tol = Math.max(ideal * 0.02, binHz * 0.5);
    if (p.f < ideal - tol || p.f > sharp + tol) continue;
    const w = p.a;
    matched += w;
    seen[h] = Math.max(seen[h], w);
    if (h <= 3) { cents += w * 1200 * Math.log2(p.f / ideal); weight += w; }
  }
  const odd = seen[1] + seen[3] + seen[5] + seen[7];
  const all = seen.reduce((s, x) => s + x, 0);
  return {
    midi, explained: matched / total, first: seen[1] / total,
    odd: all ? odd / all : 0, cents: weight ? cents / weight : 0,
  };
}

export function identify(diff, binHz) {
  const { peaks, max } = findPeaks(diff, binHz);
  if (!peaks.length) return null;
  const total = peaks.reduce((s, p) => s + p.a, 0);
  const scores = [];
  for (let m = LOWEST; m <= HIGHEST; m++) {
    const s = scoreKey(peaks, total, m, binHz);
    // An octave (or more) below the real key matches only every second partial.
    s.score = s.explained * (0.55 + 0.45 * Math.min(1, s.odd / 0.35)) + 0.25 * s.first;
    scores.push(s);
  }
  scores.sort((a, b) => b.score - a.score);
  return { best: scores[0], next: scores[1], level: max, scores };
}

// Share of the new sound that sits in a few narrow peaks: high for struck strings,
// alone or in a chord, low for a clap, a knock or a hiss.
export function tonality(diff) {
  const power = Float64Array.from(diff, (v) => v * v), total = power.reduce((s, v) => s + v, 0);
  if (!total) return 0;
  let inPeaks = 0;
  for (let n = 0; n < 12; n++) {
    let top = 0;
    for (let i = 1; i < power.length; i++) if (power[i] > power[top]) top = i;
    for (let i = Math.max(0, top - 4); i <= Math.min(power.length - 1, top + 4); i++) { inPeaks += power[i]; power[i] = 0; }
  }
  return inPeaks / total;
}

// A struck string keeps its pitch and fades evenly. A voice slides and swells.
// Compares the first and the second half of a sound of n samples.
export function isSteady(sound, sampleRate) {
  const n = sound.length >> 1, size = 2 ** Math.ceil(Math.log2(n * 3)), binHz = sampleRate / size;
  const early = spectrum(sound, 0, n, size), late = spectrum(sound, n, n, size);
  const lo = Math.ceil(70 / binHz), hi = Math.floor(2500 / binHz);
  const top = early.subarray(lo, hi).reduce((a, b) => Math.max(a, b), 0);
  const exact = (mag, i) => {
    const [a, b, c] = [mag[i - 1], mag[i], mag[i + 1]].map((v) => Math.log(v + 1e-12)), bend = a - 2 * b + c;
    return i + (bend ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / bend)) : 0);
  };
  let slide = 0, kept = 0, weight = 0;
  for (let i = lo; i < hi; i++) {
    const m = early[i];
    if (m < top * 0.15 || m < early[i - 1] || m <= early[i + 1]) continue;
    const reach = Math.max(2, Math.round(i * 0.06));
    let at = i;
    for (let k = i - reach; k <= i + reach; k++) if (late[k] > late[at]) at = k;
    slide += m * Math.abs(exact(late, at) - exact(early, i)) * binHz;
    kept += Math.min(m, late[at]);
    weight += m;
  }
  if (!weight) return false;
  const energy = (from, to) => { let s = 1e-12; for (let i = from; i < to; i++) s += sound[i] ** 2; return s / (to - from); };
  const swell = Math.log2(energy(n, 2 * n) / energy(n >> 3, n));
  return slide / weight < SLIDE && kept / weight > KEPT && swell > FADE && swell < SWELL;
}
const SLIDE = 17, KEPT = 0.55, FADE = -1.8, SWELL = 1.3; // Hz, share, and two powers of two

const QUIETEST = 0.00004, LEAST = 3, ROOM_UP = 0.005, SIDE = 5, ABOVE = 8, OVERTONES = [0, 12, 19, 24, 28, 31];

export class PitchTracker {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.care = 1; // above 1 it listens for clearer notes only, below 1 for fainter ones
    this.scale = sampleRate > 60000 ? 2 : 1;
    this.shortWin = 4096 * this.scale;
    this.longWin = 8192 * this.scale;
    this.ring = new Float32Array(this.longWin * 4);
    this.count = 0;       // samples received
    this.analysed = 0;    // samples already checked for attacks
    this.prevFlux = null;
    this.fluxHistory = [];
    this.pending = null;
    this.lastOnset = -1e9;
    this.level = 0;
    this.loudest = 0;
    this.lastFlux = 0;
    this.noise = 0.0008;
    this.quietBlocks = [];
    this.quietest = Infinity;
    this.blockCount = 0;
    this.tones = [];      // the last spectra, for hearing soft notes
    this.voices = [];     // were the last attacks more like a voice than like a string?
  }

  // Copies samples [from, from + length) out of the ring.
  slice(from, length) {
    const out = new Float32Array(length), n = this.ring.length;
    for (let i = 0; i < length; i++) {
      const at = from + i;
      out[i] = at >= 0 && at < this.count && at >= this.count - n ? this.ring[at % n] : 0;
    }
    return out;
  }

  // Feed any amount of audio. Returns the events that became clear:
  // { type: 'note', midi, lag, voice } or { type: 'unsure', midi?, lag, voice }
  // or { type: 'bump', lag } for an attack that may not be a note at all,
  // where lag is how many seconds ago the attack happened, and voice is true
  // when somebody seems to be talking.
  push(samples) {
    const events = [];
    for (let i = 0; i < samples.length; i += HOP) {
      const chunk = samples.subarray(i, i + HOP);
      for (let k = 0; k < chunk.length; k++) this.ring[(this.count + k) % this.ring.length] = chunk[k];
      this.count += chunk.length;
      while (this.count - this.analysed >= HOP) {
        this.analysed += HOP;
        this.detectAttack(this.analysed);
        if (this.analysed % (HOP * 2) === 0) this.detectTone(this.analysed);
      }
      const e = this.resolve();
      if (e) {
        if (e.type !== 'bump') e.voice = this.isVoice(e.lag);
        e.sound = this.sound; // the new part of the sound, for checking it against the keys the song wants
        events.push(e);
      }
    }
    return events;
  }

  // One odd attack proves little, but two among the last four do.
  isVoice(lag) {
    const onset = Math.round(this.count - lag * this.sampleRate), length = Math.min(this.shortWin, this.lastOnset - HOP > onset ? this.lastOnset - HOP - onset : Infinity, this.count - onset);
    const odd = length >= this.shortWin * 0.7 ? !isSteady(this.slice(onset, length), this.sampleRate) : null;
    if (odd !== null) this.voices.push({ odd, at: onset });
    this.voices = this.voices.filter((v) => onset - v.at < this.sampleRate * 4).slice(-4);
    return this.voices.filter((v) => v.odd).length >= 2;
  }

  detectAttack(end) {
    const mag = spectrum(this.slice(end - FLUX_SIZE, FLUX_SIZE), 0, FLUX_SIZE);
    let sum = 0;
    for (let i = 1; i < mag.length; i++) sum += mag[i] * mag[i];
    this.level = Math.sqrt(sum);
    // Background: the quietest moment of the last ten seconds. Even busy playing
    // has gaps, so it does not raise the bar for soft notes.
    this.quietest = Math.min(this.quietest, this.level);
    if (++this.blockCount >= this.sampleRate / HOP) {
      this.quietBlocks.push(this.quietest);
      if (this.quietBlocks.length > 10) this.quietBlocks.shift();
      this.quietest = Infinity; this.blockCount = 0;
    }
    this.noise = Math.max(QUIETEST, Math.min(0.02, 1.3 * Math.min(this.quietest, ...this.quietBlocks)));

    // The hammer's knock shows up high, where a ringing chord has little left.
    const high = Math.round((1500 * 2 * mag.length) / this.sampleRate);
    let flux = 0, base = 0, highFlux = 0, highBase = 0;
    if (this.prevFlux) {
      for (let i = 1; i < mag.length; i++) {
        const more = Math.max(0, mag[i] - this.prevFlux[i]);
        flux += more; base += this.prevFlux[i];
        if (i >= high) { highFlux += more; highBase += this.prevFlux[i]; }
      }
    }
    this.prevFlux = mag;
    const h = this.fluxHistory;
    const sorted = [...h].sort((a, b) => a - b);
    const median = sorted.length ? sorted[sorted.length >> 1] : 0;
    h.push(flux);
    if (h.length > 16) h.shift();

    const loudEnough = end > this.sampleRate * 0.3 && this.level > this.noise * 2.5 * this.care;
    const sinceLast = (end - this.lastOnset) / this.sampleRate;
    this.loudest = Math.max(this.level, this.loudest * 0.97);
    const least = Math.min(0.002, this.noise * LEAST * this.care + this.loudest * 0.02); // after a loud note its own wavering is no attack
    const plain = flux > median * 2.5 + 0.06 * base + least, knock = highFlux > highBase * 0.55 + least;
    if (sinceLast < 0.05) this.lastFlux = Math.max(this.lastFlux, flux);
    const wavering = sinceLast < 0.15 && flux < this.lastFlux * 0.45; // the strings of a chord beat against each other
    if (loudEnough && (plain || knock) && sinceLast > 0.085 && !wavering) {
      this.lastFlux = flux;
      // A second attack while one is being analysed: judge the first with what we have.
      this.lastOnset = end;
      const onset = end - HOP;
      if (this.pending) this.cutShort = { ...this.pending, limit: onset };
      this.pending = { onset };
    }
  }

  // A soft or distant note has no knock that stands out from the room, but its few
  // partials do rise far above what the room has at exactly those places.
  detectTone(end) {
    const size = this.shortWin, mag = spectrum(this.slice(end - size, size), 0, size), binHz = this.sampleRate / size;
    const before = this.tones[0];
    this.tones.push(mag);
    if (this.tones.length > size / (HOP * 2)) this.tones.shift();
    if (end < this.sampleRate * 0.3) return;
    // What the room has at each place: falls quickly, rises slowly, so a held note does not count as room.
    if (!this.room) this.room = mag.slice();
    for (let i = 0; i < mag.length; i++) this.room[i] += (mag[i] - this.room[i]) * (mag[i] < this.room[i] ? 0.05 : ROOM_UP);
    if (!before || this.pending || end - this.lastOnset < size) return;
    const lo = Math.ceil(90 / binHz), hi = Math.floor(3000 / binHz);
    let top = 0, rise = 0, near = 0;
    for (let i = lo - SIDE; i < lo + SIDE; i++) near += this.room[i];
    for (let i = lo; i < hi; i++) {
      top = Math.max(top, mag[i]);
      near += this.room[i + SIDE] - this.room[i - SIDE];
      const around = Math.max(this.room[i], near / (2 * SIDE)), old = Math.max(before[i - 1], before[i], before[i + 1]);
      if (mag[i] > around * ABOVE * this.care && mag[i] > old * 2.5) rise = Math.max(rise, mag[i] - old);
    }
    if (rise < top * 0.3 || rise < QUIETEST) return;
    this.lastOnset = end;
    this.pending = { onset: Math.max(0, end - (size * 5) / 8), soft: true };
  }

  resolve() {
    if (this.cutShort) {
      const p = this.cutShort;
      this.cutShort = null;
      const length = p.limit - p.onset;
      if (length >= this.sampleRate * 0.06) return this.judge(p.onset, this.shortWin, length, p.soft);
    }
    const p = this.pending;
    if (!p) return null;
    const have = this.count - p.onset;
    if (!p.first && have >= this.shortWin) {
      const e = this.judge(p.onset, this.shortWin, this.shortWin, p.soft);
      p.first = true;
      // Low keys sit close together in frequency, so they get a longer look.
      if (e && (e.midi === undefined || e.midi >= 53) && e.type === 'note') { this.pending = null; return e; }
      if (!e) { this.pending = null; return null; }
    }
    if (p.first && have >= this.longWin) {
      this.pending = null;
      return this.judge(p.onset, this.longWin, this.longWin, p.soft);
    }
    return null;
  }

  judge(onset, size, length, soft = false) {
    const pad = size * 2;
    const after = spectrum(this.slice(onset, length), 0, length, pad);
    const before = spectrum(this.slice(onset - length, length), 0, length, pad);
    const binHz = this.sampleRate / pad;
    const lag = (this.count - onset) / this.sampleRate;
    const diff = new Float64Array(after.length);
    let gained = 0, had = 0;
    for (let i = 1; i < diff.length; i++) {
      const old = Math.max(before[i - 1], before[i], before[i + 1] || 0);
      diff[i] = Math.max(0, after[i] - old);
      gained += diff[i] ** 2; had += after[i] ** 2;
    }
    this.sound = { diff, binHz };
    if (gained < had * 0.004) return { type: 'bump', lag }; // a ringing note swelling, or a new one hidden under it
    const id = identify(diff, binHz);
    if (!id || id.level < this.noise * 0.6 * this.care) return { type: 'bump', lag };
    const { best } = id;
    const info = { midi: best.midi, lag, confidence: best.explained, cents: best.cents, soft, gain: gained / had };
    this.debug = id;
    // The overtones of a key swell for a while after it was struck. That is no new key.
    if (soft && this.named?.at < onset && onset - this.named.at < this.sampleRate * 0.25 && OVERTONES.includes(best.midi - this.named.midi)) return { type: 'bump', lag };
    this.named = { midi: best.midi, at: onset };
    if (best.explained < 0.45 || gained < had * 0.01) return { type: 'unsure', lag, tonal: tonality(diff) };
    // The same key struck again adds little that is new, so its picture is thinner.
    // It still counts when nothing else comes close.
    const clear = best.explained >= 0.68
      || (best.explained >= (best.midi === this.lastNote && gained > had * 0.05 ? 0.55 : 0.6) && best.explained - id.next.explained > 0.15 && Math.abs(best.cents) < 15);
    if (!clear || Math.abs(best.cents) > 32) return { type: 'unsure', ...info };
    // While the key an octave lower still sounds, "same key again" and "an octave
    // higher" look alike. Praising the wrong octave would be worse than asking again.
    const around = (mag, f) => { const i = Math.round(f / binHz); return Math.max(mag[i - 1], mag[i], mag[i + 1]); };
    const f0 = midiToFreq(best.midi);
    if (Math.min(around(before, f0 / 2), around(after, f0 / 2)) > 0.4 * around(diff, f0)) return { type: 'unsure', ...info };
    // One key press can have two bumps. Nobody repeats a key within 0.13 s here.
    if (best.midi === this.lastNote && onset > this.lastNoteAt && onset - this.lastNoteAt < this.sampleRate * 0.13) return { type: 'bump', lag };
    this.lastNote = best.midi;
    this.lastNoteAt = onset;
    return { type: 'note', ...info };
  }
}
