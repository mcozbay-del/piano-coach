// Turns what the picture reader (photo/) found into the same form the PDF reader gives: every note with
// its place, every bar with its box on the picture, and a mark on the bars the reader was not sure of.

import { readMusicXml } from './musicxml.js';
import { fail } from './fail.js';

export const PAGE_WIDTH = 600; // the comparison screen measures pages in these units
const SURE = 0.7;

// found: { xml, staves: [{ system, x0, x1, top, bottom }], symbols: [[x, y, sureness, what]] } in pixels of the picture
export async function pictureScore(found, width) {
  if (!found.xml || !found.staves?.length) fail('none');
  return placeBars(await readMusicXml(new TextEncoder().encode(found.xml)), found, width);
}

export function placeBars(score, found, width) {
  const { bars, notes } = score, unit = PAGE_WIDTH / width;
  const systems = [];
  for (const s of found.staves) (systems[s.system] ??= []).push(s);
  const boxes = systems.filter(Boolean).map((list) => ({
    x0: Math.min(...list.map((s) => s.x0)), x1: Math.max(...list.map((s) => s.x1)), y0: Math.min(...list.map((s) => s.top)), y1: Math.max(...list.map((s) => s.bottom)),
  }));
  const away = (box, y) => Math.max(box.y0 - y, y - box.y1, 0);
  const nearest = (y) => boxes.reduce((best, b, i) => (away(b, y) < away(boxes[best], y) ? i : best), 0);
  const sure = new Map(found.symbols.map(([x, y, p]) => [`${x},${y}`, p]));

  // On which line of music each bar is: most of its notes decide, and lines only go down the page.
  let line = 0;
  const lines = bars.map((_, i) => {
    const votes = new Map();
    for (const n of notes) if (n.bar === i && n.y != null) { const at = nearest(n.y); votes.set(at, (votes.get(at) || 0) + 1); }
    const most = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (most > line) line = most;
    return line;
  });
  let worst = 0, least = Infinity;
  boxes.forEach((box, l) => {
    const mine = bars.flatMap((_, i) => (lines[i] === l ? [i] : []));
    if (!mine.length) return;
    const strokes = found.symbols.filter(([, y, , what]) => what.toLowerCase().includes('barline') && nearest(y) === l).map(([x]) => x).sort((a, b) => a - b);
    const xs = (i) => notes.filter((n) => n.bar === i && n.x != null && nearest(n.y) === l).map((n) => n.x);
    const edges = [box.x0];
    mine.slice(1).forEach((i, k) => {
      const left = Math.max(edges.at(-1) + 1, ...xs(mine[k])), next = xs(i), right = next.length ? Math.min(...next) : box.x1;
      edges.push(strokes.find((x) => x > left && x < right) ?? (right > left ? (next.length ? left + (right - left) * 0.6 : left + (box.x1 - left) / (mine.length - k)) : left));
    });
    edges.push(Math.max(box.x1, edges.at(-1) + 1));
    mine.forEach((i, k) => {
      const seen = Math.min(1, ...notes.filter((n) => n.bar === i && n.x != null).map((n) => sure.get(`${n.x},${n.y}`) ?? 1));
      const bar = bars[i], rank = seen - (bar.doubtful ? 1 : 0);
      if (rank < least) { least = rank; worst = i; }
      if (seen < SURE) bar.doubtful = true;
      Object.assign(bar, { page: 0, x0: edges[k] * unit, x1: edges[k + 1] * unit, y0: box.y0 * unit, y1: box.y1 * unit });
    });
  });
  for (const b of bars) if (b.page == null) Object.assign(b, { page: 0, x0: boxes[0].x0 * unit, x1: boxes[0].x1 * unit, y0: boxes[0].y0 * unit, y1: boxes[0].y1 * unit });
  for (const n of notes) if (n.x != null) Object.assign(n, { page: 0, x: n.x * unit, y: n.y * unit });
  return { ...score, worst };
}
