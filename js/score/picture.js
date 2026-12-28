// Turns what the picture reader (photo/) found into the same form the PDF reader gives: every note with
// its place, every bar with its box on the picture, and a mark on the bars the reader was not sure of.

import { readMusicXml } from './musicxml.js';
import { fail } from './fail.js';

export const PAGE_WIDTH = 600; // the comparison screen measures pages in these units
const SURE = 0.7;
const EIGHTH = 0.83; // of 27 signs 8va that were read, the 5 false ones were all less sure than this, and 5 of the 22 real ones

// found: { xml, staves: [{ system, x0, x1, top, bottom }], symbols: [[x, y, sureness, what]], bars: { system: [x of every printed bar line inside the line] } }, in pixels of the picture
export async function pictureScore(found, width) {
  if (!found.xml || !found.staves?.length) fail('none');
  return placeBars(await readMusicXml(new TextEncoder().encode(found.xml)), found, width);
}

const LETTERS = 'CDEFGAB';
// White keys counted from the bottom of the piano, by the printed letter: a C sharp stands where C stands.
const whiteOf = (n) => { const l = LETTERS.indexOf(n.written[0]), sign = (n.written.match(/#/g)?.length || 0) - (n.written.match(/b/g)?.length || 0); return (Math.round((n.pitch - sign - [0, 2, 4, 5, 7, 9, 11][l]) / 12) - 1) * 7 + l; };
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

export function placeBars(score, found, width) {
  const { notes } = score, unit = PAGE_WIDTH / width, systems = [];
  let { bars } = score;
  for (const s of found.staves) (systems[s.system] ??= []).push(s);
  const boxes = systems.flatMap((list, system) => [{
    x0: Math.min(...list.map((s) => s.x0)), x1: Math.max(...list.map((s) => s.x1)), y0: Math.min(...list.map((s) => s.top)), y1: Math.max(...list.map((s) => s.bottom)), printed: found.bars?.[system], staves: [...list].sort((a, b) => a.top - b.top),
  }]);
  // On a page that leans, a line of music is higher at one end than at the other.
  const edge = (staff, x, low) => {
    if (!staff.ends) return low ? staff.bottom : staff.top;
    const [a, b] = low ? [staff.ends[1], staff.ends[3]] : [staff.ends[0], staff.ends[2]], t = Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0] || 1)));
    return a[1] + (b[1] - a[1]) * t;
  };
  const away = (box, x, y) => Math.max(edge(box.staves[0], x, false) - y, y - edge(box.staves.at(-1), x, true), 0);
  const nearest = (x, y) => boxes.reduce((best, b, i) => (away(b, x, y) < away(boxes[best], x, y) ? i : best), 0);
  // A repeat sign right after the clef stands where a bar begins. It ends none.
  const at = (what) => found.symbols.filter(([, , , w]) => what.test(w)).map(([x, y]) => [x, nearest(x, y)]), sounds = at(/^(note|rest)/i), repeats = at(/^repeatStart/), size = middle(found.staves.map((s) => s.gap || 0));
  boxes.forEach((box, l) => {
    const first = box.printed?.[0], here = (list) => list.filter(([, i]) => i === l).map(([x]) => x);
    if (first != null && !here(sounds).some((x) => x < first) && (first - box.x0 < size * 7 || here(repeats).some((x) => Math.abs(x - first) < size * 2))) box.printed = box.printed.slice(1);
  });
  const sure = new Map(found.symbols.map(([x, y, p]) => [`${x},${y}`, p]));

  // An 8va sign that is not there would put a whole line an octave too high. When the reader was not sure of it, the notes stay as printed and the learner is asked.
  const eighths = found.symbols.filter(([, , , what]) => what === 'octaveShift');
  (score.ottavas || []).forEach((o, id) => {
    const under = notes.filter((n) => n.hand === o.hand && n.x != null && n.start > o.from - 0.13 && n.start < o.to - 0.01);
    if (!under.length) return;
    const far = ([x, y]) => Math.hypot(x - under[0].x, y - under[0].y), sign = [...eighths].sort((a, b) => far(a) - far(b))[0], sure = (sign?.[2] ?? 0) >= EIGHTH;
    for (const n of under) if (sure) n.ottava = o.by; else { n.pitch -= 12 * o.by; n.maybe = { id, by: o.by }; }
  });

  // On which line of music each bar is: most of its notes decide, and lines only go down the page.
  let line = 0;
  bars.forEach((bar, i) => {
    const votes = new Map();
    for (const n of notes) if (n.bar === i && n.y != null) { const at = nearest(n.x, n.y); votes.set(at, (votes.get(at) || 0) + 1); }
    const most = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (most > line) line = most;
    bar.line = line;
    bar.notes = notes.filter((n) => n.bar === i);
  });

  // The printed bar lines were counted straight from the picture. Where the reader lost a bar, an empty one takes its place, so that the rest stays in step.
  bars = boxes.flatMap((box, l) => {
    const mine = bars.filter((b) => b.line === l), want = box.printed && box.printed.length + 1;
    if (!mine.length || !want || want === mine.length) return mine;
    const edges = [...box.printed, Infinity], places = mine.map((b) => { const xs = b.notes.filter((n) => n.x != null).map((n) => n.x); return xs.length ? edges.findIndex((x) => middle(xs) < x) : -1; });
    if (want < mine.length) return mine; // rather a line that could not be seen than a bar too many
    // A bar without notes has no place of its own: it can only be told where its neighbours leave no choice.
    places.forEach((p, i) => { if (p < 0 && (i ? places[i - 1] : -1) + 2 === (places[i + 1] ?? want)) places[i] = (i ? places[i - 1] : -1) + 1; });
    if (places.some((p, i) => p < 0 || (i && p <= places[i - 1]))) { mine.forEach((b) => { b.doubtful = true; }); return mine; }
    // Two bars read as one: when the printed line parts its notes cleanly, in place and in time, it becomes two again.
    for (const [i, bar] of [...mine.entries()].reverse()) for (const [slot, line, first] of [[places[i] - 1, edges[places[i] - 1], true], [places[i] + 1, edges[places[i]], false]]) {
      if (slot < 0 || slot >= want || places.includes(slot)) continue;
      const placed = bar.notes.filter((n) => n.x != null), early = placed.filter((n) => n.x < line), late = placed.filter((n) => n.x >= line), turn = Math.min(...late.map((n) => n.start));
      if (!early.length || !late.length || early.some((n) => n.start > turn - 0.01)) continue;
      const two = { ...bar, start: turn, length: bar.start + bar.length - turn, doubtful: true, notes: bar.notes.filter((n) => n.start > turn - 0.01) };
      Object.assign(bar, { length: turn - bar.start, doubtful: true, notes: bar.notes.filter((n) => n.start <= turn - 0.01) });
      mine.splice(i + 1, 0, two);
      places.splice(first ? i : i + 1, 0, slot);
      break;
    }
    const length = middle(mine.map((b) => b.length));
    return Array.from({ length: want }, (_, p) => mine[places.indexOf(p)] ?? { length, doubtful: true, lost: true, line: l, notes: [] });
  });
  let begin = 0;
  for (const [i, bar] of bars.entries()) {
    for (const n of bar.notes) Object.assign(n, { start: n.start + begin - bar.start, bar: i });
    bar.start = begin;
    begin += bar.length;
  }

  let worst = 0, least = Infinity;
  boxes.forEach((box, l) => {
    const mine = bars.filter((b) => b.line === l);
    if (!mine.length) return;
    const strokes = found.symbols.filter(([x, y, , what]) => what.toLowerCase().includes('barline') && nearest(x, y) === l).map(([x]) => x).sort((a, b) => a - b);
    const xs = (bar) => bar.notes.filter((n) => n.x != null && nearest(n.x, n.y) === l).map((n) => n.x);
    let edges = [box.x0];
    mine.slice(1).forEach((bar, k) => {
      const left = Math.max(edges.at(-1) + 1, ...xs(mine[k])), next = xs(bar), right = next.length ? Math.min(...next) : box.x1;
      edges.push(strokes.find((x) => x > left && x < right) ?? (right > left ? (next.length ? left + (right - left) * 0.6 : left + (box.x1 - left) / (mine.length - k)) : left));
    });
    if (box.printed?.length + 1 === mine.length) edges = [box.x0, ...box.printed];
    edges.push(Math.max(box.x1, edges.at(-1) + 1));
    mine.forEach((bar, k) => {
      const seen = Math.min(1, ...bar.notes.filter((n) => n.x != null).map((n) => sure.get(`${n.x},${n.y}`) ?? 1)), rank = seen - (bar.doubtful ? 1 : 0) - (bar.lost ? 1 : 0);
      if (rank < least) { least = rank; worst = bars.indexOf(bar); }
      if (seen < SURE || bar.notes.some((n) => n.maybe || n.ottava)) bar.doubtful = true; // the end of an 8va is easily missed
      Object.assign(bar, { page: 0, x0: edges[k] * unit, x1: edges[k + 1] * unit, y0: box.y0 * unit, y1: box.y1 * unit });
    });
  });
  // Where the lines of the staves run at each bar, measured on the notes around it, so that a note can be added by touch.
  const signs = [...LETTERS].map((l) => {
    const mine = notes.filter((n) => n.written?.[0] === l), with_ = (sign) => mine.filter((n) => n.written[1] === sign).length > mine.length / 2;
    return with_('#') ? 1 : with_('b') ? -1 : 0;
  });
  for (const bar of bars) {
    const box = boxes[bar.line], gap = middle(found.staves.map((s) => s.gap || 0)), centre = (bar.x0 + bar.x1) / 2 / unit;
    if (!gap || !box) continue;
    bar.staves = ['R', 'L'].flatMap((hand) => {
      const near = notes.filter((n) => n.hand === hand && n.x != null && n.written && nearest(n.x, n.y) === bar.line).sort((a, b) => Math.abs(a.x - centre) - Math.abs(b.x - centre)).slice(0, 7);
      if (!near.length) return [];
      const staff = hand === 'R' ? box.staves[0] : box.staves.at(-1), low = (n) => edge(staff, n.x, true);
      // A clef can change within a line, so every note tells for itself which of the two it stands under.
      const under = (n) => [30, 18].map((c) => [c, n.y + ((whiteOf(n) - 7 * (n.ottava || 0) - c) * gap) / 2]).sort((a, b) => Math.abs(a[1] - low(n)) - Math.abs(b[1] - low(n)))[0];
      const own = bar.notes.filter((n) => n.hand === hand && n.x != null && n.written), clefs = (own.length ? own : near.slice(0, 1)).map((n) => under(n)[0]), clef = clefs.filter((c) => c === 30).length * 2 >= clefs.length ? 30 : 18;
      const bottom = middle(near.map((n) => under(n)[1]));
      own.forEach((n) => { if (under(n)[0] !== clef) n.clef = under(n)[0]; });
      return [{ hand, clef, key: signs, gap: gap * unit, bottom: bottom * unit }];
    });
  }
  for (const n of notes) if (n.x != null) Object.assign(n, { page: 0, x: n.x * unit, y: n.y * unit });
  for (const b of bars) delete b.notes;
  // Staves that are on the page but not in the notes.
  const empty = boxes.filter((b, l) => !sounds.some(([, i]) => i === l)).reduce((t, b) => t + b.staves.length, 0), lost = (found.unread || 0) + empty;
  // Piano music comes in pairs of staves. Where the pairs themselves fell apart, most of the notes are gone too.
  const broken = boxes.filter((b) => b.staves.length !== 2).length, most = lost > 0 && (broken * 2 >= boxes.length || lost >= found.staves.length - empty);
  return { ...score, print: null, bars, worst, staves: found.staves.length - empty, lost, most };
}
