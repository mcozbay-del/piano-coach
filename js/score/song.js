// Turns what the reader found on the pages into a song the rest of the app can play.

import { printed, pack } from './printed.js';

const DEFAULT_BPM = 80;
export const READER = 2; // raised when PDF files are read clearly better, so that the app offers to read stored ones again

export function toSong(score, { id, title, kind = 'PDF' }) {
  const { bars } = score;
  const notes = tidy(score.notes.map((n) => ({
    pitch: n.pitch, written: n.written, start: round(n.start), dur: round(n.dur), hand: n.hand, finger: null,
    ...(n.page == null ? {} : { page: n.page, x: Math.round(n.x * 10) / 10, y: Math.round(n.y * 10) / 10 }), ...(n.grace ? { grace: true } : {}), ...(n.clef ? { clef: n.clef } : {}), ...(n.ottava ? { ottava: n.ottava } : {}), ...(n.maybe ? { maybe: n.maybe } : {}),
  })));
  const song = {
    id, own: true, title: (title || score.title || 'Untitled').replaceAll('\ufb01', 'fi').replaceAll('\ufb02', 'fl'), by: `Your ${kind}`, kind,
    bpm: score.bpm || DEFAULT_BPM, ...(score.tempos ? { tempos: score.tempos } : {}), guessedBpm: !score.bpm, beatsPerBar: score.beatsPerBar, bars: bars.length,
    barStarts: [...bars.map((b) => round(b.start)), round(bars.at(-1).start + bars.at(-1).length)],
    sheet: bars.map(({ page, x0, x1, y0, y1, doubtful, rests, staves, line, lost }) => ({ page, x0, x1, y0, y1, doubtful, rests, staves, ...(line == null ? {} : { line }), ...(lost ? { lost } : {}) })),
    free: bars.some((b) => b.free), guessedHands: Boolean(score.guessedHands), live: Boolean(score.live), ...(score.upbeat ? { upbeat: score.upbeat } : {}), repeats: Boolean(score.repeats), ...(score.guessedTime ? { guessedTime: true } : {}),
    hasLeft: notes.some((n) => n.hand === 'L'), notes,
  };
  song.start = song.hasLeft ? 'easy' : 'full';
  suggestFingers(song.notes);
  // Only a file that says how it is printed gives a sheet. Nothing about it is guessed.
  const page = score.print && !score.print.why ? printed(score.print, song.barStarts, song.notes) : null;
  if (page?.score) song.score = pack(page.score);
  if (score.force) song.force = score.force;
  if (kind === 'PDF') song.reader = READER;
  return song;
}

const round = (v) => Math.round(v * 1000) / 1000;

// Two voices can hold the same key; a player presses it once.
export function tidy(notes) {
  const out = [], last = new Map();
  for (const n of [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch || b.dur - a.dur)) {
    if (!n.grace) {
      const key = `${n.hand}${n.pitch}`, before = last.get(key);
      if (before && n.start - before.start < 0.02) { before.dur = Math.max(before.dur, n.dur); continue; }
      if (before && before.start + before.dur > n.start) before.dur = round(n.start - before.start);
      last.set(key, n);
    }
    out.push(n);
  }
  return out;
}

// ---------- suggested fingers ----------

const isBlack = (p) => [1, 3, 6, 8, 10].includes(p % 12);
// Comfortable distance in half steps from a lower to a higher finger.
const REACH = { 12: [1, 5], 13: [3, 7], 14: [5, 9], 15: [7, 12], 23: [1, 2], 24: [3, 4], 25: [4, 7], 34: [1, 2], 35: [3, 5], 45: [1, 2] };

// Cost of moving from finger a to finger b, d half steps towards the little finger.
function moveCost(a, b, d, toBlack) {
  if (d === 0) return a === b ? 0 : 1.5;
  if (a === b) return 3 + Math.abs(d) * 0.1;
  const thumb = toBlack && b === 1 ? 1.5 : 0;
  const up = b > a, wide = Math.abs(d);
  if ((d > 0) === up) {
    const [min, max] = REACH[up ? a * 10 + b : b * 10 + a];
    return (wide < min ? min - wide : wide > max ? (wide - max) * 0.9 : 0) + thumb;
  }
  // The thumb passes under, or a finger crosses over the thumb.
  if ((b === 1 && a < 5) || (a === 1 && b < 5)) return 1.3 + Math.max(0, wide - 2) + thumb + (a === 4 || b === 4 ? 0.2 : 0);
  return 7 + wide * 0.2;
}

const CHORDS = { 2: (s) => (s <= 2 ? [1, 2] : s <= 4 ? [1, 3] : s <= 6 ? [1, 4] : [1, 5]), 3: () => [1, 3, 5], 4: () => [1, 2, 3, 5], 5: () => [1, 2, 3, 4, 5] };

export function suggestFingers(notes) {
  for (const hand of ['R', 'L']) {
    const side = hand === 'R' ? 1 : -1, steps = [];
    for (const n of notes) {
      if (n.hand !== hand || n.grace) continue;
      if (steps.length && n.start - steps.at(-1)[0].start < 0.02) steps.at(-1).push(n); else steps.push([n]);
    }
    let run = [];
    const settle = () => {
      if (!run.length) return;
      const table = run.map((n, i) => [1, 2, 3, 4, 5].map((f) => ({ f, cost: i ? Infinity : (isBlack(n.pitch) && f === 1 ? 1 : 0) + (f === 4 ? 0.1 : 0), from: 0 })));
      for (let i = 1; i < run.length; i++) for (const to of table[i]) for (const [k, from] of table[i - 1].entries()) {
        const cost = from.cost + moveCost(from.f, to.f, (run[i].pitch - run[i - 1].pitch) * side, isBlack(run[i].pitch)) + (to.f >= 4 ? 0.1 : 0);
        if (cost < to.cost) Object.assign(to, { cost, from: k });
      }
      let at = table.at(-1).reduce((best, c, k, all) => (c.cost < all[best].cost ? k : best), 0);
      for (let i = run.length - 1; i >= 0; i--) { run[i].finger = table[i][at].f; at = table[i][at].from; }
      run = [];
    };
    for (const step of steps) {
      if (step.length === 1) {
        // After a rest the hand can start afresh.
        const last = run.at(-1);
        if (last && step[0].start - (last.start + last.dur) > 1) settle();
        run.push(step[0]);
        continue;
      }
      settle();
      const list = [...step].sort((a, b) => (a.pitch - b.pitch) * side), span = Math.abs(list.at(-1).pitch - list[0].pitch);
      const fingers = CHORDS[list.length]?.(span);
      list.forEach((n, i) => { n.finger = span <= 14 && fingers ? fingers[i] : null; });
    }
    settle();
  }
}
