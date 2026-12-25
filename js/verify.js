// Checks an attack against the keys the song expects at that moment.
//
// Naming every note of a chord from one microphone is guesswork. Asking "does
// this sound fit these keys, or these keys with one of them moved?" is not:
// each key has partials that no other expected key shares, and those are where
// a mistake shows.

const PARTIALS = 12;
const freq = (m) => 440 * 2 ** ((m - 69) / 12);

// Where the partials of a key sit, upper ones a little sharp as on a real string.
function partials(midi) {
  const f0 = freq(midi), stiff = 0.0004 * 2 ** ((midi - 60) / 9), out = [];
  for (let h = 1; h <= PARTIALS; h++) { const f = h * f0 * Math.sqrt(1 + stiff * h * h * 0.5); if (f < 5500) out.push(f); }
  return out;
}
const cache = new Map();
const partialsOf = (m) => { if (!cache.has(m)) cache.set(m, partials(m)); return cache.get(m); };

// Evidence for one key: how strongly its own partials stand out in the new sound,
// leaving aside every partial that another key could have made.
export function evidence(sound, binHz, midi, others) {
  const width = Math.max(1.6 * binHz * 2, 0); // two peaks closer than this melt together
  const rest = others.filter((m) => m !== midi).flatMap(partialsOf);
  let sum = 0, count = 0, found = 0, first = null;
  partialsOf(midi).forEach((f, i) => {
    if (rest.some((g) => Math.abs(g - f) < Math.max(width * 2.2, f * 0.012))) return;
    const reach = Math.max(1, Math.round((f * 0.006) / binHz)), mid = Math.round(f / binHz);
    let a = 0, at = mid;
    for (let k = mid - reach; k <= mid + reach; k++) if (sound[k] > a) { a = sound[k]; at = k; }
    // A real partial is a peak, not the slope of a neighbour.
    const peak = a >= sound[at - 1] && a >= sound[at + 1];
    const weight = 1 / Math.sqrt(i + 1);
    count += weight;
    const v = peak ? a : a * 0.25;
    sum += v * weight;
    if (peak) found += weight;
    if (i === 0) first = v;
  });
  return { level: count ? sum / count : null, share: count, first };
}
