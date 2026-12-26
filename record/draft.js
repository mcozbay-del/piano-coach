// From the notes that were heard, in seconds, to a song in beats. Everything here is a draft: what a person played
// freely has to be put into bars, and nobody said which hand played what.

import { splitHands } from '../js/score/hands.js';
import { toSong } from '../js/score/song.js';

const round = (v) => Math.round(v * 1000) / 1000;

// The beats, continued at both ends so that every note lies between two of them.
export function cover(beats, first, last) {
  const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] || 0.6, out = [...beats];
  let before = 0;
  while (out[0] > first + 0.05) { out.unshift(out[0] - usual); before++; }
  while (out.at(-1) < last + 0.05) out.push(out.at(-1) + usual);
  return { beats: out, before, usual };
}

const PARTS = [[1, 0], [2, 0.004], [3, 0.012], [4, 0.01]]; // into how many parts a beat is cut, and how little that is wanted

// Keys that went down almost together become one moment.
function moments(notes) {
  const list = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const m = list.at(-1);
    if (m && n.start - m.first < 0.05) m.notes.push(n); else list.push({ first: n.start, notes: [n] });
  }
  for (const m of list) m.at = m.notes.reduce((s, n) => s + n.start, 0) / m.notes.length;
  return list;
}

// Each note ends at the latest where the same hand plays on: a pedal lets notes ring on that nobody holds.
function lengths(notes, least) {
  for (const hand of ['L', 'R']) {
    const mine = notes.filter((n) => n.hand === hand), starts = [...new Set(mine.map((n) => n.start))].sort((a, b) => a - b);
    for (const n of mine) n.dur = round(Math.max(least, Math.min(n.dur, (starts.find((s) => s > n.start + 0.001) ?? Infinity) - n.start)));
  }
}

// The border that changes the fewest notes of the guess.
export function borderOf(notes) {
  const strays = (p) => notes.filter((n) => (n.pitch <= p) !== (n.hand === 'L')).length;
  return Array.from({ length: 87 }, (_, i) => 21 + i).reduce((best, p) => (strays(p) < strays(best) ? p : best), 21);
}

// The next border up (by 1) or down (by -1) that gives at least one note to the other hand.
export function moveBorder(notes, from, by) {
  const keys = notes.map((n) => n.pitch), next = by > 0 ? Math.min(...keys.filter((p) => p > from)) : Math.max(...keys.filter((p) => p <= from)) - 1;
  return Number.isFinite(next) ? next : from;
}

// The same recording again, with the left hand up to another key.
export function redraft(song, split) {
  const { id, title, renamed, heard, at, mixed, added, took } = song;
  return { ...draftSong(heard, at, { id, title, loose: !at, split }), heard, at, ...(mixed ? { mixed } : {}), ...(renamed ? { renamed } : {}), added, took };
}

// at: { beats: [seconds], perBar, first: which of them starts a bar }, or null when the beat is not known.
// Then one second counts as a beat, and the song can only wait for the player.
// about.split: the highest key of the left hand, when the learner has chosen it.
export function draftSong(heard, at, about) {
  const list = moments(heard), notes = [];
  if (!at) {
    const from = list[0].at;
    for (const m of list) for (const n of m.notes) notes.push({ pitch: n.pitch, start: round(Math.round((m.at - from) * 20) / 20), dur: Math.max(0.1, n.end - n.start), hand: 'R' });
    share(notes, 0.1, about.split);
    return finish(notes, { bpm: 60, beatsPerBar: 4, first: 0 }, { ...about, loose: true });
  }
  const { beats, before, usual } = cover(at.beats, list[0].at, Math.max(...heard.map((n) => n.start)) + 0.1), place = (t) => { let i = beats.findLastIndex((b) => b <= t); i = Math.max(0, Math.min(beats.length - 2, i)); return i + (t - beats[i]) / (beats[i + 1] - beats[i]); };
  const inside = new Map();
  for (const m of list) { const p = place(m.at), i = Math.floor(p + 0.12); (inside.get(i) || inside.set(i, []).get(i)).push([m, p - i]); }
  for (const [i, here] of inside) {
    let best = null;
    for (const [parts, cost] of PARTS) {
      const spots = here.map(([, p]) => Math.max(0, Math.round(p * parts))), off = here.reduce((s, [, p], k) => s + (p - spots[k] / parts) ** 2, 0) / here.length, same = spots.some((s, k) => k && s === spots[k - 1]) ? 0.05 : 0;
      if (!best || off + cost + same < best.sum) best = { sum: off + cost + same, parts, spots };
    }
    here.forEach(([m], k) => { for (const n of m.notes) notes.push({ pitch: n.pitch, start: round(i + best.spots[k] / best.parts), dur: Math.max(0.25, Math.round((place(n.end) - place(n.start)) * 4) / 4), hand: 'R' }); });
  }
  // The song begins with the bar, or the part of a bar, in which its first note is.
  let line = at.first + before;
  const start = Math.floor(Math.min(...notes.map((n) => n.start)) + 0.001);
  line -= Math.floor((line - start) / at.perBar) * at.perBar;
  for (const n of notes) n.start = round(n.start - start);
  share(notes, 0.25, about.split);
  return finish(notes, { bpm: Math.round(60 / usual), beatsPerBar: at.perBar, first: line - start }, about);
}

function share(notes, least, split) {
  if (split != null) for (const n of notes) n.hand = n.pitch <= split ? 'L' : 'R';
  else if (Math.min(...notes.map((n) => n.pitch)) < 57) splitHands(notes);
  lengths(notes, least);
}

function finish(notes, { bpm, beatsPerBar, first }, about) {
  const end = Math.max(...notes.map((n) => n.start)) + 0.02, bars = []; // what rings on after the last bar needs no bar of its own
  if (first > 0) bars.push({ start: 0, length: first });
  for (let s = first; s < end - 0.01 || !bars.length; s += beatsPerBar) bars.push({ start: s, length: beatsPerBar });
  const close = bars.at(-1).start + bars.at(-1).length;
  for (const n of notes) n.dur = round(Math.min(n.dur, close - n.start));
  const song = toSong({ notes, bars, bpm, beatsPerBar, guessedHands: true }, { ...about, kind: 'recording' });
  return { ...song, ...(about.split == null ? {} : { split: about.split }), ...(about.loose ? { loose: true, free: true } : {}), start: song.hasLeft ? 'medium' : 'full' };
}
