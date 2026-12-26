// Checks an attack against the keys the song expects at that moment.
//
// Naming every note of a chord from one microphone is guesswork. Asking "does
// this sound fit these keys, or these keys with one of them moved?" is not:
// each key has partials that no other expected key shares, and those are where
// a mistake shows.

import { midiToFreq } from './pitch.js';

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
    const reach = Math.max(1, Math.round((f * 0.006) / binHz)), mid = Math.round(f / binHz);
    let level = 0, at = mid;
    for (let k = mid - reach; k <= mid + reach; k++) if (sound[k] > level) { level = sound[k]; at = k; }
    const isPeak = level >= sound[at - 1] && level >= sound[at + 1], weight = 1 / Math.sqrt(i + 1); // not the slope of a neighbour
    share += weight;
    sum += weight * (isPeak ? level : level * 0.25);
  });
  return { level: share ? sum / share : 0, share };
}

const NEAR = [1, -1, 2, -2]; // an octave away sounds too much alike to judge

// keys: what the song wants to be struck now. ringing: what may still sound from before.
// Gives for every key 'right', { heard } when a neighbour was struck instead, or null when the sound does not tell.
// The limits come from recordings of 48 pieces with two piano sounds, dry and in a room: no right note was blamed there.
export function verify({ diff, binHz }, keys, ringing = []) {
  const top = diff.reduce((a, b) => Math.max(a, b), 0), all = [...keys, ...ringing];
  if (!top) return keys.map(() => null);
  return keys.map((key) => {
    const own = evidence(diff, binHz, key, all), mine = own.level / top;
    if (own.share < 0.5) return null;
    const near = NEAR.map((d) => ({ heard: key + d, ...evidence(diff, binHz, key + d, all) }))
      .filter((n) => !all.includes(n.heard) && n.share > 0.8).map((n) => ({ heard: n.heard, level: n.level / top })).sort((a, b) => b.level - a.level)[0];
    const other = near?.level ?? 0;
    if (other > 0.08 && other > 3 * (mine + 0.01) && mine < 0.1) return { heard: near.heard };
    return mine > 0.08 && other < mine / 3 ? 'right' : null;
  });
}
