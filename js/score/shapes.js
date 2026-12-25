// Recognises printed music symbols by their outline, whatever font they come from.
// A path is a flat list: 0 x y move, 1 x y line, 2 (6 numbers) cubic, 3 (4) quadratic, 4 close.

const GRID = 12;

export function flatten(path, m = [1, 0, 0, 1, 0, 0]) {
  const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const loops = [];
  let loop = null, px = 0, py = 0;
  for (let i = 0; i < path.length;) {
    const op = path[i];
    if (op === 0) { [px, py] = [path[i + 1], path[i + 2]]; loop = [at(px, py)]; loops.push(loop); i += 3; }
    else if (op === 1) { [px, py] = [path[i + 1], path[i + 2]]; loop?.push(at(px, py)); i += 3; }
    else if (op === 2) {
      const [a, b, c, d, e, f] = [1, 2, 3, 4, 5, 6].map((k) => path[i + k]);
      for (let s = 1; s <= 6; s++) {
        const t = s / 6, u = 1 - t;
        loop?.push(at(u * u * u * px + 3 * u * u * t * a + 3 * u * t * t * c + t * t * t * e, u * u * u * py + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * f));
      }
      px = e; py = f; i += 7;
    } else if (op === 3) {
      const [a, b, c, d] = [1, 2, 3, 4].map((k) => path[i + k]);
      for (let s = 1; s <= 4; s++) {
        const t = s / 4, u = 1 - t;
        loop?.push(at(u * u * px + 2 * u * t * a + t * t * c, u * u * py + 2 * u * t * b + t * t * d));
      }
      px = c; py = d; i += 5;
    } else i += 1;
  }
  return loops;
}

export function bounds(loops) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of loops) for (const [x, y] of l) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// How much ink falls in each cell of a 12 x 12 grid laid over the symbol, 0 to 9.
export function picture(loops) {
  const b = bounds(loops), fine = GRID * 3, cells = new Float32Array(GRID * GRID);
  if (!(b.w > 0) || !(b.h > 0)) return null;
  for (let row = 0; row < fine; row++) {
    const y = b.y0 + ((row + 0.5) / fine) * b.h, hits = [];
    for (const l of loops) for (let i = 0; i < l.length; i++) {
      const [xa, ya] = l[i], [xb, yb] = l[(i + 1) % l.length];
      if ((ya <= y) === (yb <= y)) continue;
      hits.push([xa + ((y - ya) / (yb - ya)) * (xb - xa), yb > ya ? 1 : -1]);
    }
    hits.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let k = 0; k < hits.length - 1; k++) {
      wind += hits[k][1];
      if (!wind) continue;
      const from = ((hits[k][0] - b.x0) / b.w) * fine, to = ((hits[k + 1][0] - b.x0) / b.w) * fine;
      for (let c = Math.max(0, Math.round(from)); c < Math.min(fine, Math.round(to)); c++) cells[Math.floor(row / 3) * GRID + Math.floor(c / 3)] += 1 / 9;
    }
  }
  return Array.from(cells, (v) => Math.min(9, Math.round(v * 9))).join('');
}

// Finds the closest known symbol. w and h are in staff spaces.
export function classify(pic, w, h, known) {
  let best = null, second = null;
  for (const k of known) {
    const size = Math.abs(Math.log(w / k.w)) + Math.abs(Math.log(h / k.h));
    if (size > 1.6) continue;
    let diff = 0;
    for (let i = 0; i < pic.length; i++) diff += Math.abs(pic.charCodeAt(i) - k.pic.charCodeAt(i));
    const cost = diff / (9 * pic.length) + size * 0.18;
    if (!best || cost < best.cost) { if (best && best.cls !== k.cls) second = best; best = { cls: k.cls, cost }; }
    else if (k.cls !== best.cls && (!second || cost < second.cost)) second = { cls: k.cls, cost };
  }
  return best && { ...best, margin: second ? second.cost - best.cost : 1 };
}
