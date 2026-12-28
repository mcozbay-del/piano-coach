// Checks an attack against the keys the song expects at that moment.
//
// Naming every note of a chord from one microphone is guesswork. Asking "does
// this sound fit these keys, or these keys with one of them moved?" is not:
// each key has partials that no other expected key shares, and those are where
// a mistake shows.

import { identify, midiToFreq, tonality } from './pitch.js';

const PARTIALS = 12;

// Where the partials of a key sit, upper ones a little sharp as on a real string.
function partials(midi) {
  const f0 = midiToFreq(midi), stiff = 0.0004 * 2 ** ((midi - 60) / 9), out = [];
  for (let h = 1; h <= PARTIALS; h++) { const f = h * f0 * Math.sqrt(1 + stiff * h * h * 0.5); if (f < 5500) out.push(f); }
  return out;
}
const cache = new Map();
const partialsOf = (m) => { if (!cache.has(m)) cache.set(m, partials(m)); return cache.get(m); };

// How strongly the partials that only this key can have stand out in the new sound, and how many of them there are.
export function evidence(sound, binHz, midi, others) {
  const rest = others.filter((m) => m !== midi).flatMap(partialsOf);
  let sum = 0, share = 0;
  partialsOf(midi).forEach((f, i) => {
    if (rest.some((g) => Math.abs(g - f) < Math.max(binHz * 7, f * 0.012))) return; // they melt together
    if (f * 0.0595 < binHz * 2.5) return; // so low that the next key would look the same here
    const reach = Math.max(1, Math.round((f * 0.006) / binHz)), mid = Math.round(f / binHz);
    let level = 0, at = mid;
    for (let k = mid - reach; k <= mid + reach; k++) if (sound[k] > level) { level = sound[k]; at = k; }
    const isPeak = level >= sound[at - 1] && level >= sound[at + 1], weight = 1 / Math.sqrt(i + 1); // not the slope of a neighbour
    share += weight;
    sum += weight * (isPeak ? level : level * 0.25);
  });
  return { level: share ? sum / share : 0, share };
}

const NEAR = [1, -1, 2, -2, 3, -3, 4, -4]; // an octave away sounds too much alike to judge

// keys: what the song wants to be struck now. ringing: what may still sound from before.
// Gives for every key 'right', { heard } when a neighbour was struck instead, 'silent' when
// nothing of it is in the sound, or null when the sound does not tell.
// The limits come from recordings made with several piano sounds, dry and in a room.
export function verify({ diff, binHz }, keys, ringing = []) {
  const top = diff.reduce((a, b) => Math.max(a, b), 0), all = [...keys, ...ringing];
  if (!top) return keys.map(() => null);
  const found = keys.map((key) => {
    const own = evidence(diff, binHz, key, all), mine = own.level / top;
    if (own.share < 0.5) return null;
    const near = NEAR.filter((d) => !all.includes(key + d)).map((d) => {
      const e = evidence(diff, binHz, key + d, all);
      return { heard: key + d, level: e.level / top, share: e.share };
    }).filter((n) => n.share > 0.8).sort((a, b) => b.level - a.level);
    const other = near[0]?.level ?? 0, beside = near.find((n) => Math.abs(n.heard - key) < 3)?.level ?? 0;
    if (other > 0.08 && other > 3 * (mine + 0.01) && mine < 0.1) return { heard: near[0].heard, clear: other - mine };
    if (mine > 0.08 && beside < mine / 3 && other < mine) return 'right';
    return mine < 0.02 ? 'silent' : null;
  });
  // One wrong key disturbs its neighbours in the chord too, so only the clearest objection counts.
  const clearest = Math.max(0, ...found.map((v) => v?.clear ?? 0));
  return found.map((v) => (!v?.heard ? v : v.clear < clearest ? null : { heard: v.heard }));
}

// Could this one key have made the sound, although it can't be named with certainty?
// Knowing which key is wanted makes that a much easier question. A neighbour never passes.
// An octave or a twelfth away most partials coincide, so the others have to be there too.
// Measured with three piano sounds in a room, from loud to barely above the noise.
export function fits({ diff, binHz }, key) {
  const id = identify(diff, binHz), mine = id?.scores.find((s) => s.midi === key);
  if (!mine || mine.explained < 0.3 || mine.explained < id.best.explained * 0.7) return false;
  const level = (midi, others = []) => evidence(diff, binHz, midi, others).level / id.level;
  return level(key, [key + 12]) > 0.04 && level(key, [key + 19]) > 0.1
    && level(key) > 3 * Math.max(...[1, -1, 2, -2].map((d) => level(key + d)));
}

// How clearly a sound is that of these keys: 0 when it is made of something else, above CLEAR when it leaves no doubt.
// Talk, knocks and machines have most of their sound beside the partials of any few keys. The numbers come from
// four songs on a simulated piano, down to the softest level, against 34 kinds of household sounds and three voices.
export function likeness({ diff, binHz }, keys) {
  const lo = Math.ceil(80 / binHz), hi = Math.floor(4000 / binHz), near = new Uint8Array(hi);
  for (const f of keys.flatMap(partialsOf)) {
    const mid = f / binHz, reach = Math.max(1.5, mid * 0.008);
    for (let i = Math.ceil(mid - reach); i <= mid + reach && i < hi; i++) near[i] = 1;
  }
  let on = 0, all = 0, top = 0;
  for (let i = lo; i < hi; i++) { const p = diff[i] ** 2; all += p; if (near[i]) on += p; top = Math.max(top, diff[i]); }
  if (!top || on < all * 0.4 || tonality(diff) < 0.94 - 0.04 * keys.length) return 0;
  return on / all + 2.2 * Math.max(...keys.map((k) => evidence(diff, binHz, k, keys).level)) / top;
}
export const CLEAR = 1.03, TALKING = 0.15; // so much clearer it has to be while somebody seems to talk
