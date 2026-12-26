// Corrections to a song that was read from a page. Every function changes the song it is given.

import { barStart, barOf } from '../songs.js';

const round = (v) => Math.round(v * 1000) / 1000;
const WHITE = [0, 2, 4, 5, 7, 9, 11], LETTERS = 'CDEFGAB';

export const barLength = (song, bar) => round(barStart(song, bar + 1) - barStart(song, bar));

// How long the bars around this one are.
export function usualLength(song, bar) {
  const count = new Map();
  for (let b = Math.max(0, bar - 4); b < Math.min(song.bars, bar + 5); b++) if (b !== bar) count.set(barLength(song, b), (count.get(barLength(song, b)) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? barLength(song, bar);
}

export const notesIn = (song, bar) => song.notes.filter((n) => barOf(song, n.start) === bar);

// Whether a bar can get another length without a note falling outside it.
export const canLast = (song, bar, length) => notesIn(song, bar).every((n) => n.start - barStart(song, bar) < length - 0.01);

export function setBarLength(song, bar, length) {
  const end = barStart(song, bar + 1), by = length - barLength(song, bar), after = song.notes.filter((n) => barOf(song, n.start) > bar);
  song.barStarts = song.barStarts.map((s) => (s >= end - 0.001 ? round(s + by) : s));
  for (const n of after) n.start = round(n.start + by);
}

// Puts an empty bar after this one, for a bar that was not read, and takes one away again.
export function insertBar(song, bar) {
  const at = barStart(song, bar + 1), length = usualLength(song, bar), box = song.sheet[bar];
  move(song, at, length);
  song.barStarts = [...song.barStarts.slice(0, bar + 1), at, ...song.barStarts.slice(bar + 1).map((s) => round(s + length))];
  song.sheet.splice(bar + 1, 0, { ...box, doubtful: true, lost: true });
  song.bars++;
}
export function removeBar(song, bar) {
  if (song.bars < 2 || notesIn(song, bar).length) return false;
  const length = barLength(song, bar), end = barStart(song, bar + 1);
  move(song, end, -length);
  song.barStarts = [...song.barStarts.slice(0, bar), ...song.barStarts.slice(bar + 1).map((s) => round(s - length))];
  song.sheet.splice(bar, 1);
  song.bars--;
  return true;
}
function move(song, from, by) {
  for (const n of song.notes) if (n.start > from - (n.grace ? 0.2 : 0.001)) n.start = round(n.start + by);
  if (song.tempos) song.tempos = song.tempos.map(([at, v]) => [at > from - 0.001 && at > 0 ? round(at + by) : at, v]);
}

// Moves every bar line of a song whose bars all have the same length, so that the first bar has this many beats.
export function setFirstBar(song, first) {
  const beats = song.beatsPerBar, end = Math.max(...song.notes.map((n) => n.start + n.dur)), starts = [0];
  for (let at = first; at < end - 0.01; at += beats) starts.push(round(at));
  starts.push(round(Math.max(end, starts.at(-1) + (starts.length > 1 ? beats : first))));
  song.barStarts = starts;
  song.bars = starts.length - 1;
  song.sheet = Array.from({ length: song.bars }, () => ({ doubtful: false }));
}

// The time signatures somebody may choose, as beats in a bar.
export const TIMES = { 1: '1/4', 1.5: '3/8', 2: '2/4', 2.5: '5/8', 3: '3/4 (6/8)', 3.5: '7/8', 4: '4/4', 4.5: '9/8', 5: '5/4', 6: '6/4 (12/8)', 7: '7/4', 8: '4/2' };
export const nextTime = (beats, by) => { const list = Object.keys(TIMES).map(Number).sort((a, b) => a - b), at = list.findIndex((v) => v >= beats - 0.01); return list[Math.max(0, Math.min(list.length - 1, (at < 0 ? list.length : at) + by))]; };

// Stretches of a bar where a hand that plays in it has neither a note nor a rest: { hand, at, length }, counted from the bar's start.
export function gaps(song, bar) {
  const from = barStart(song, bar), length = barLength(song, bar), found = [];
  for (const hand of ['R', 'L']) {
    if (!notesIn(song, bar).some((n) => n.hand === hand && !n.grace)) continue;
    const filled = [
      ...song.notes.filter((n) => n.hand === hand && !n.grace).map((n) => [n.start - from, n.start + n.dur - from]),
      ...(song.sheet[bar].rests || []).filter((r) => r.hand === hand).map((r) => [r.at, r.at + r.dur]),
    ].filter(([a, b]) => b > 0 && a < length).sort((a, b) => a[0] - b[0]);
    let at = 0;
    for (const [a, b] of [...filled, [length, length]]) {
      if (a - at > 0.05) found.push({ hand, at: round(at), length: round(a - at) });
      at = Math.max(at, b);
    }
  }
  return found;
}

// Moves a note, or that note and everything after it in its bar for the same hand, to the next sensible place.
export function shift(song, note, later, all) {
  const bar = barOf(song, note.start), from = barStart(song, bar), length = barLength(song, bar), mine = notesIn(song, bar), at = note.start - from;
  const places = new Set(mine.flatMap((n) => [round(n.start - from), round(n.start + n.dur - from)]));
  for (let q = 0; q < length; q += 0.25) places.add(q);
  const sorted = [...places].filter((p) => p >= 0 && p < length - 0.01).sort((a, b) => a - b);
  const to = later ? sorted.find((p) => p > at + 0.01) : sorted.findLast((p) => p < at - 0.01);
  if (to === undefined) return false;
  const moved = all ? mine.filter((n) => n.hand === note.hand && n.start >= note.start - 0.13) : [note], by = to - at;
  if (moved.some((n) => n.start + by < from - 0.001 || n.start + by > from + length - 0.01)) return false;
  for (const n of moved) n.start = round(n.start + by);
  return true;
}

// Moves what one hand plays by an octave, in this bar or from here to the end of its line of music.
export function moveOctave(song, bar, hand, by, toLineEnd = false) {
  const { line, page, y0 } = song.sheet[bar], same = (b) => (line == null ? b.page === page && b.y0 === y0 : b.line === line);
  let last = bar;
  while (toLineEnd && last + 1 < song.bars && same(song.sheet[last + 1])) last++;
  const mine = song.notes.filter((n) => { const b = barOf(song, n.start + (n.grace ? 0.13 : 0)); return n.hand === hand && b >= bar && b <= last; });
  if (!mine.length || mine.some((n) => n.pitch + 12 * by < 21 || n.pitch + 12 * by > 108)) return false;
  for (const n of mine) { n.pitch += 12 * by; delete n.ottava; delete n.maybe; }
  return true;
}

// The 8va sign the reader was not sure of is there after all, or it is not.
export function settleOttava(song, id, there) {
  for (const n of song.notes) if (n.maybe?.id === id) { if (there) { n.pitch += 12 * n.maybe.by; n.ottava = n.maybe.by; } delete n.maybe; }
}

// Puts a note where somebody touched the page. Its line gives the pitch, its place between the other notes the time.
export function addNote(song, bar, spot = null) {
  const box = song.sheet[bar], from = barStart(song, bar), length = barLength(song, bar), mine = notesIn(song, bar).filter((n) => !n.grace);
  let hand = 'R', pitch = 60, written = 'C';
  if (spot && box.staves?.length) {
    const far = (s) => Math.abs(spot.y - (s.bottom - 2 * s.gap)), staff = box.staves.reduce((a, b) => (far(b) < far(a) ? b : a));
    const white = staff.clef + Math.round((staff.bottom - spot.y) / (staff.gap / 2)), letter = ((white % 7) + 7) % 7, sign = staff.key[letter];
    hand = staff.hand;
    pitch = 12 * (Math.floor(white / 7) + 1) + WHITE[letter] + sign;
    written = LETTERS[letter] + (sign > 0 ? '#' : sign < 0 ? 'b' : '');
    // A sharp or flat printed earlier in the bar still counts on the same line.
    const signed = mine.filter((n) => n.hand === hand && Math.abs(n.y - spot.y) < staff.gap / 4 && n.x < spot.x + staff.gap && Math.abs(n.pitch - pitch) < 3).sort((a, b) => b.x - a.x)[0];
    if (signed) ({ pitch, written = written } = signed);
  } else if (mine.length) {
    const near = spot ? mine.reduce((a, b) => (Math.hypot(b.x - spot.x, b.y - spot.y) < Math.hypot(a.x - spot.x, a.y - spot.y) ? b : a)) : mine[0];
    ({ hand, pitch, written } = near);
  }
  let at = gaps(song, bar).find((g) => g.hand === hand)?.at ?? 0;
  if (spot) {
    // Columns of notes on this page, from left to right.
    const columns = [...new Map(mine.filter((n) => n.page === box.page).map((n) => [n.start, n.x]))].map(([start, x]) => ({ start: start - from, x })).sort((a, b) => a.x - b.x);
    const same = columns.find((c) => Math.abs(c.x - spot.x) < (box.staves?.[0]?.gap ?? 5) * 1.2);
    const before = columns.findLast((c) => c.x < spot.x) ?? { start: 0, x: box.x0 }, after = columns.find((c) => c.x > spot.x) ?? { start: length, x: box.x1 };
    const empty = gaps(song, bar).find((g) => g.hand === hand && g.at > before.start - 0.01 && g.at < after.start - 0.01);
    if (same) at = same.start;
    else if (empty) at = empty.at;
    else at = Math.round((before.start + ((after.start - before.start) * (spot.x - before.x)) / Math.max(1, after.x - before.x)) * 4) / 4;
  }
  at = Math.max(0, Math.min(length - 0.25, at));
  // It lasts until the hand's next note, a rest or the end of the bar, but not longer than two beats.
  const stops = [...mine.filter((n) => n.hand === hand).map((n) => n.start - from), ...(box.rests || []).filter((r) => r.hand === hand).map((r) => r.at), length].filter((s) => s > at + 0.01);
  const with_ = mine.find((n) => n.hand === hand && Math.abs(n.start - from - at) < 0.02);
  const note = { pitch: Math.max(21, Math.min(108, pitch)), written, start: round(from + at), dur: with_?.dur ?? round(Math.min(2, Math.min(...stops) - at)), hand, finger: null, page: box.page, ...(spot ? { x: round(spot.x), y: round(spot.y) } : { x: round((box.x0 + box.x1) / 2), y: round((box.y0 + box.y1) / 2) }) };
  song.notes.push(note);
  return note;
}
