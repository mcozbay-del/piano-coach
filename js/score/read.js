// Turns the symbols on a page of piano music into notes with pitch, start and length.
//
// Pitch comes from where a notehead sits on its staff. Time comes from adding up
// the printed lengths, bar by bar. When a bar does not add up, it is marked as
// doubtful so that the learner can be told.

import { flatten, bounds, picture, classify } from './shapes.js';
import { KNOWN, CODES } from './known.js';
import { pageOf, misfit } from './page.js';

const MUSIC_FONT = /emmentaler|feta|parmesan|maestro|opus|sonata|petrucci|bravura|leland|mscore|musi[ck]|engrav|chaconne|finale|inkpen|norfolk|gootville|gonville|haydn|helsinki|reprise|jazz|petaluma|sebastian|leipzig|crescendo|november|partitura|figurato|tamburo|seville/i;
const near = (a, b, d) => Math.abs(a - b) <= d;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const STEPS = [0, 2, 4, 5, 7, 9, 11];
const SHARPS = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B, as steps above C
const FLATS = [6, 2, 5, 1, 4, 0, 3];

// ---------- one page: symbols, lines, staves ----------

const pictures = new Map();
function nameSymbol(pathKey, path, w, h) {
  if (!pictures.has(pathKey)) pictures.set(pathKey, picture(flatten(path)));
  const pic = pictures.get(pathKey);
  if (!pic) return null;
  const found = classify(pic, w, h, KNOWN);
  return found && found.cost < (found.margin > 0.02 ? 0.24 : 0.2) ? found.cls : null;
}

function findLines(page) {
  const flat = [], upright = [], sloped = [];
  for (const s of page.strokes) {
    const w = Math.abs(s.x1 - s.x0), h = Math.abs(s.y1 - s.y0);
    if (h < 0.4 && w > 1) flat.push({ x0: Math.min(s.x0, s.x1), x1: Math.max(s.x0, s.x1), y: (s.y0 + s.y1) / 2, t: s.width });
    else if (w < 0.4 && h > 1) upright.push({ y0: Math.min(s.y0, s.y1), y1: Math.max(s.y0, s.y1), x: (s.x0 + s.x1) / 2, t: s.width });
    if (w > 1 && h < w * 0.35) sloped.push({ x0: Math.min(s.x0, s.x1), x1: Math.max(s.x0, s.x1), y: (s.y0 + s.y1) / 2, t: s.width });
  }
  for (const { box, curved } of page.fills) {
    if (curved && Math.min(box.w, box.h) > 1.2) continue;
    if (box.h < 1.6 && box.w > box.h * 4) flat.push({ x0: box.x0, x1: box.x1, y: (box.y0 + box.y1) / 2, t: box.h });
    else if (box.w < 4 && box.h > box.w * 3) upright.push({ y0: box.y0, y1: box.y1, x: (box.x0 + box.x1) / 2, t: box.w });
  }
  return { flat, upright, sloped };
}

function findStaves(flat, pageWidth) {
  const rows = [];
  for (const l of [...flat].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const row = rows.findLast((r) => near(r.y, l.y, 0.35) && l.x0 <= r.x1 + 3 && l.x1 >= r.x0 - 3);
    if (row) { row.x0 = Math.min(row.x0, l.x0); row.x1 = Math.max(row.x1, l.x1); } else rows.push({ ...l });
  }
  const long = rows.filter((r) => r.x1 - r.x0 > pageWidth * 0.12);
  const staves = [], used = new Set();
  for (let i = 0; i < long.length; i++) {
    if (used.has(long[i])) continue;
    const same = long.slice(i).filter((r) => !used.has(r) && near(r.x0, long[i].x0, 3) && near(r.x1, long[i].x1, 3));
    if (same.length < 5) continue;
    const five = same.slice(0, 5), gap = (five[4].y - five[0].y) / 4;
    if (gap < 2 || gap > 20 || five.some((r, k) => !near(r.y, five[0].y + k * gap, gap * 0.12))) continue;
    five.forEach((r) => used.add(r));
    staves.push({ x0: five[0].x0, x1: five[0].x1, top: five[0].y, bottom: five[4].y, sp: gap });
  }
  return staves.sort((a, b) => a.top - b.top || a.x0 - b.x0);
}

function findSymbols(page, sp) {
  const symbols = [], letters = [], arcs = [], beams = [];
  for (const g of page.glyphs) {
    const code = g.unicode.length === 1 ? g.unicode.codePointAt(0) : 0;
    const coded = CODES[code];
    const legacy = code >= 0xf000 && code <= 0xf0ff;
    const isPrivate = code >= 0xe000 && code <= 0xf8ff && !legacy;
    const music = MUSIC_FONT.test(g.font) || legacy || isPrivate;
    if (!g.path?.length) { if (g.unicode && !music) letters.push(g); continue; }
    const box = bounds(flatten(g.path, g.m));
    let cls = coded;
    if (!cls && music && !isPrivate) cls = nameSymbol(g.key, g.path, box.w / sp, box.h / sp);
    if (cls && cls !== 'other') symbols.push({ cls, ...box });
    else if (!music || /^[\w=.,'& -]$/.test(g.unicode)) letters.push({ ...g, box });
    if (isPrivate) letters.push({ ...g, box, code });
  }
  const seen = new Set();
  for (const f of page.fills) {
    const { box, loops, curved } = f, w = box.w / sp, h = box.h / sp;
    const id = [box.x0, box.y0, box.x1, box.y1].map((v) => v.toFixed(1)).join();
    if (seen.has(id)) continue;
    seen.add(id);
    if (!curved) {
      if (w > 0.7 && h > 0.2 && loops[0].length >= 4 && loops[0].length <= 6) {
        const at = (x) => { // top and bottom edge at a given x
          const ys = [];
          loops[0].forEach(([xa, ya], i) => {
            const [xb, yb] = loops[0][(i + 1) % loops[0].length];
            if (xa !== xb && x >= Math.min(xa, xb) - 0.01 && x <= Math.max(xa, xb) + 0.01) ys.push(ya + ((x - xa) / (xb - xa)) * (yb - ya));
          });
          return ys.length > 1 ? [Math.min(...ys), Math.max(...ys)] : null;
        };
        const mid = at((box.x0 + box.x1) / 2);
        if (mid && mid[1] - mid[0] > sp * 0.18 && mid[1] - mid[0] < sp * 0.9) beams.push({ ...box, at });
      }
      continue;
    }
    if ((w > 1 || (w > 0.3 && h < 0.45)) && w / Math.max(h, 0.05) > 1.7) {
      // Slurs and ties are long, thin and pointed. Everything else is a drawn symbol.
      let area = 0;
      for (const l of loops) l.forEach(([x, y], i) => { const [p, q] = l[(i + 1) % l.length]; area += x * q - p * y; });
      if (f.outline || Math.abs(area / 2) < box.w * sp * 0.32) {
        const points = loops.flat(), left = points.reduce((a, b) => (b[0] < a[0] ? b : a)), right = points.reduce((a, b) => (b[0] > a[0] ? b : a));
        arcs.push({ ...box, left, right });
        continue;
      }
    }
    if (f.outline || w > 7 || h > 9 || w < 0.2 || h < 0.2) continue;
    const pic = picture(loops.map((l) => l.map(([x, y]) => [x, -y])));
    const found = pic && classify(pic, w, h, KNOWN);
    // Any small round blob is a dot; where it stands decides what it means.
    if (found && found.cost < 0.1 && w < 0.7 && near(w, h, 0.12)) { symbols.push({ cls: 'dot', ...box }); continue; }
    if (found && found.cost < (found.margin > 0.02 || found.cls.startsWith('flag') ? 0.24 : 0.14) && found.cls !== 'other') symbols.push({ cls: found.cls, ...box });
  }
  for (const s of symbols) { s.cx = (s.x0 + s.x1) / 2; s.cy = (s.y0 + s.y1) / 2; }
  return { symbols, letters, arcs, beams };
}

function joinLetters(letters) {
  const lines = [];
  for (const g of letters.filter((l) => l.unicode).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.findLast((l) => near(l.y, g.y, g.size * 0.08) && near(l.size, g.size, g.size * 0.6));
    if (line) line.items.push(g); else lines.push({ y: g.y, size: g.size, items: [g] });
  }
  return lines.map((l) => {
    l.items.sort((a, b) => a.x - b.x);
    let text = '';
    l.items.forEach((g, i) => {
      const prev = l.items[i - 1];
      if (prev && g.x - (prev.box?.x1 ?? prev.x) > l.size * 0.22 && !text.endsWith(' ')) text += ' ';
      text += g.unicode;
    });
    return { ...l, text: text.replace(/\s+/g, ' ').trim() };
  });
}

const isPower = (v) => { const l = Math.log2(v); return Math.abs(l - Math.round(l)) < 0.01; };

// ---------- one system: bars, clefs, keys, notes ----------

function readPage(page, number) {
  const { flat, upright, sloped } = findLines(page);
  const staves = findStaves(flat, page.width);
  if (!staves.length) return { systems: [], lines: joinLetters(page.glyphs), staves };
  const sp = median(staves.map((s) => s.sp));
  const { symbols, letters, arcs, beams } = findSymbols(page, sp);

  // The small note in a speed mark such as "♩ = 100" is not there to be played.
  const outside = (y) => !staves.some((s) => y > s.top - sp * 0.5 && y < s.bottom + sp * 0.5);
  const speeds = [];
  for (const eq of letters.filter((l) => l.unicode === '=' && outside(l.y))) {
    speeds.push({ y: eq.y, unit: speedUnit(eq, page.glyphs, symbols, sp) });
    for (let i = symbols.length - 1; i >= 0; i--) {
      const s = symbols[i];
      if (/^(head|flag|dot)/.test(s.cls) && s.cx > eq.x - sp * 6 && s.cx < eq.x + sp * 2.2 && Math.abs(s.cy - eq.y) < sp * (s.cls.startsWith('flag') ? 4 : 1.6) && outside(s.cy)) symbols.splice(i, 1);
    }
  }

  const systems = [];
  for (const staff of staves) {
    const last = systems.at(-1), above = last?.staves.at(-1);
    const joined = above && near(above.x0, staff.x0, sp * 2) && upright.some((v) => v.y0 <= above.bottom + sp * 0.3 && v.y1 >= staff.top - sp * 0.3 && v.x >= staff.x0 - sp * 2.5);
    if (joined) last.staves.push(staff); else systems.push({ staves: [staff], page: number });
  }
  systems.forEach((system, i) => {
    // With a singer or soloist above, the piano is the lowest pair.
    system.skipped = Math.max(0, system.staves.length - 2);
    const all = system.staves;
    system.staves = all.slice(-2);
    const top = system.staves[0].top, bottom = system.staves.at(-1).bottom;
    const above = system.skipped ? all.at(-3).bottom : i ? systems[i - 1].staves.at(-1).bottom : 0;
    const below = i < systems.length - 1 ? systems[i + 1].staves[0].top : page.height;
    system.y0 = i || system.skipped ? (above + top) / 2 : top - 8 * sp;
    system.y1 = i < systems.length - 1 ? (bottom + below) / 2 : bottom + 8 * sp;
    system.x0 = system.staves[0].x0; system.x1 = system.staves[0].x1; system.sp = sp;
    const wide = (y0, y1) => y1 > top - 14 * sp && y0 < bottom + 14 * sp;
    const inside = (b) => (b.y0 + b.y1) / 2 > system.y0 && (b.y0 + b.y1) / 2 < system.y1 && b.x1 > system.x0 - sp * 3;
    Object.assign(system, {
      symbols: symbols.filter((s) => (/^(head|sharp|flat|natural|dsharp|dflat|dot|flag|tuplet)/.test(s.cls) ? wide(s.y0, s.y1) && s.x1 > system.x0 - sp * 3 : inside(s))),
      arcs: arcs.filter((a) => wide(a.y0, a.y1)), beams: beams.filter((b) => wide(b.y0, b.y1)), letters: letters.filter((l) => l.y > system.y0 && l.y < system.y1),
      upright: upright.filter((v) => wide(v.y0, v.y1)), flat: flat.filter((f) => wide(f.y, f.y)), sloped: sloped.filter((f) => wide(f.y, f.y)),
    });
  });
  // Notes far above or below a staff: the ledger lines tell which system they belong to.
  systems.forEach((system, i) => {
    const reach = (staff, h, down) => {
      let n = 0;
      for (let y = down ? staff.bottom + sp : staff.top - sp; down ? y <= h.cy + sp * 0.2 : y >= h.cy - sp * 0.2; y += down ? sp : -sp) {
        if (!flat.some((l) => near(l.y, y, sp * 0.2) && l.x1 - l.x0 < sp * 4 && l.x0 < h.cx && l.x1 > h.cx)) return Infinity;
        n++;
      }
      return n;
    };
    const mine = (h) => {
      const up = systems[i - 1], low = systems[i + 1], a = system.staves[0], b = system.staves.at(-1);
      if (h.cy < a.top && up && h.cy > up.staves.at(-1).bottom) {
        const own = reach(a, h, false), other = reach(up.staves.at(-1), h, true);
        return own !== other ? own < other : h.cy > system.y0;
      }
      if (h.cy > b.bottom && low && h.cy < low.staves[0].top) {
        const own = reach(b, h, true), other = reach(low.staves[0], h, false);
        return own !== other ? own < other : h.cy <= system.y1;
      }
      return h.cy > (up ? up.staves.at(-1).bottom : 0) && h.cy < (low ? low.staves[0].top : page.height) && (!system.skipped || h.cy > system.y0);
    };
    system.symbols = system.symbols.filter((s) => !s.cls.startsWith('head') || mine(s));
  });
  return { systems, staves, sp, speeds, lines: joinLetters(letters) };
}

// How many beats the note in "♩ = 100" lasts.
function speedUnit(eq, glyphs, symbols, sp) {
  const left = (x, y) => x < eq.x && eq.x - x < sp * 4 && Math.abs(y - eq.y) < sp * 3;
  // Notation programs have a set of small notes for speed marks: whole, half, quarter and so on, each with the stem up and down.
  const small = glyphs.filter((g) => left(g.x, g.y)).map((g) => g.unicode.codePointAt(0)).filter((c) => c >= 0xeca2 && c <= 0xecb7);
  const kind = small.findLast((c) => c < 0xecb7);
  if (kind) return (kind === 0xeca2 ? 4 : 2 / 2 ** Math.floor((kind - 0xeca3) / 2)) * (small.includes(0xecb7) ? 1.5 : 1);
  const near = symbols.filter((s) => left(s.x1, s.cy)), head = near.filter((s) => s.cls.startsWith('head')).sort((a, b) => b.x1 - a.x1)[0];
  if (!head) return 1;
  const value = head.cls === 'headWhole' ? 4 : head.cls === 'headHalf' ? 2 : near.some((s) => s.cls.startsWith('flag') && s.x0 > head.x0 - sp * 0.3) ? 0.5 : 1;
  return value * (near.some((s) => s.cls === 'dot' && s.x0 > head.x1 - 0.1) ? 1.5 : 1);
}

function findBars(system) {
  const { staves, upright, sp, x0, x1 } = system;
  const heads = system.symbols.filter((s) => s.cls.startsWith('head'));
  const spans = (staff) => (v) => v.y0 <= staff.top + sp * 0.25 && v.y1 >= staff.bottom - sp * 0.25;
  const xs = [];
  for (const v of upright) {
    if (v.x < x0 + sp || v.x > x1 + sp) continue;
    if (!staves.some((staff) => spans(staff)(v))) continue;
    const full = staves.every((staff) => upright.some((o) => near(o.x, v.x, sp * 0.2) && spans(staff)(o)));
    if (!full) continue;
    const tooLong = staves.length === 1 && (v.y0 < staves[0].top - sp * 0.4 || v.y1 > staves[0].bottom + sp * 0.4);
    if (tooLong || heads.some((h) => (near(h.x0, v.x, sp * 0.2) || near(h.x1, v.x, sp * 0.2)) && h.cy > v.y0 - sp && h.cy < v.y1 + sp)) continue;
    xs.push(v.x);
  }
  xs.sort((a, b) => a - b);
  const bars = [];
  for (const x of xs) { if (bars.length && x - bars.at(-1).x1 < sp * 1.3) bars.at(-1).x1 = x; else bars.push({ x0: x, x1: x }); }
  return bars;
}

function staffOf(system, h) {
  const { staves, sp, flat } = system;
  if (staves.length === 1) return 0;
  const [a, b] = staves;
  if (h.cy <= a.bottom + sp * 0.8) return 0;
  if (h.cy >= b.top - sp * 0.8) return 1;
  const ledger = (y) => flat.some((l) => near(l.y, y, sp * 0.2) && l.x1 - l.x0 < sp * 4 && l.x0 < h.cx && l.x1 > h.cx);
  let fromAbove = true, fromBelow = true;
  for (let y = a.bottom + sp; y <= h.cy + sp * 0.2; y += sp) fromAbove &&= ledger(y);
  for (let y = b.top - sp; y >= h.cy - sp * 0.2; y -= sp) fromBelow &&= ledger(y);
  if (fromAbove !== fromBelow) return fromAbove ? 0 : 1;
  return h.cy - a.bottom < b.top - h.cy ? 0 : 1;
}

function readSystem(system, state) {
  const { sp, symbols, upright, arcs, beams } = system;
  const bars = findBars(system);
  const place = (staff, y) => Math.round((system.staves[staff].bottom - y) / (sp / 2));
  const by = (test) => symbols.filter((s) => test(s.cls)).sort((a, b) => a.x0 - b.x0);

  // Clefs
  const clefs = by((c) => /Clef/.test(c)).map((c) => ({ ...c, staff: staffOf(system, c) }));
  const clefAt = (staff, x) => {
    const c = clefs.filter((k) => k.staff === staff && k.x0 < x).at(-1);
    if (!c) return state.clef[staff] ?? (staff ? 18 : 30);
    // A treble clef one line lower than usual turns up in old French music.
    if (c.cls === 'gClef') return near(system.staves[staff].bottom, c.cy + sp * 0.88, sp * 0.25) ? 32 : 30;
    if (c.cls === 'gClef8vb') return 23;
    if (c.cls === 'gClef8va') return 37;
    if (c.cls === 'fClef') return 18;
    return 28 - place(staff, c.cy); // C clef: middle C is where its centre sits
  };

  // Notes, stems and beams
  const heads = by((c) => c.startsWith('head')).map((h) => {
    const staff = staffOf(system, h);
    return { ...h, staff, step: place(staff, h.cy), small: h.y1 - h.y0 < sp * 0.8 };
  }).filter((h) => h.x0 > system.x0 && h.x1 < system.x1 + sp);
  const barAt = (x) => bars.some((b) => near(x, b.x0, 0.6) || near(x, b.x1, 0.6));
  const stems = [];
  for (const v of upright) {
    if (v.y1 - v.y0 < sp * 1.2 || v.t > sp * 0.5 || v.x < system.x0 + sp) continue;
    const old = stems.find((s) => near(s.x, v.x, sp * 0.18) && v.y0 < s.y1 + sp * 0.3 && v.y1 > s.y0 - sp * 0.3);
    if (old) { old.y0 = Math.min(old.y0, v.y0); old.y1 = Math.max(old.y1, v.y1); } else if (!barAt(v.x)) stems.push({ x: v.x, y0: v.y0, y1: v.y1, heads: [] });
  }
  for (const h of heads) {
    if (h.cls === 'headWhole' || h.cls === 'headDouble') continue;
    let best = null;
    for (const s of stems) {
      const side = Math.min(Math.abs(s.x - h.x0), Math.abs(s.x - h.x1));
      if (side > sp * 0.3 || h.cy < s.y0 - sp * 0.7 || h.cy > s.y1 + sp * 0.7) continue;
      // A notehead sits left of a stem going up and right of a stem going down.
      const atEnd = Math.min(Math.abs(h.cy - s.y0), Math.abs(h.cy - s.y1));
      const cost = side + atEnd * 0.05;
      if (!best || cost < best.cost) best = { s, cost };
    }
    if (!best) continue;
    h.stem = best.s; best.s.heads.push(h);
    // One notehead can belong to two voices, with a stem up and a stem down.
    const up = (s) => near(s.x, h.x1, sp * 0.3) && near(s.y1, h.cy, sp * 0.6) && s.y0 < h.cy - sp * 2;
    const down = (s) => near(s.x, h.x0, sp * 0.3) && near(s.y0, h.cy, sp * 0.6) && s.y1 > h.cy + sp * 2;
    const other = up(best.s) ? stems.find(down) : down(best.s) ? stems.find(up) : null;
    if (other) other.heads.push(h);
  }
  const flags = by((c) => c.startsWith('flag')), dots = by((c) => c === 'dot').filter((d, _, all) => {
    // The two dots of a repeat sign are not part of a note.
    const pair = all.some((o) => o !== d && near(o.cx, d.cx, sp * 0.2) && near(Math.abs(o.cy - d.cy), sp, sp * 0.2)
      && system.staves.some((s) => near((o.cy + d.cy) / 2, (s.top + s.bottom) / 2, sp * 0.2)));
    const ofRepeat = pair && bars.some((b) => b.x1 - b.x0 > sp * 0.25 && d.cx > b.x0 - sp * 1.6 && d.cx < b.x1 + sp * 1.6);
    if (ofRepeat) system.repeats = true;
    return !ofRepeat;
  });
  const chords = [];
  const lengthOf = (cls) => ({ headDouble: 8, headWhole: 4, headHalf: 2 }[cls] || 1);
  const dotsAfter = (box) => {
    let count = 0, edge = box.x1;
    for (const d of dots) if (d.x0 > edge - sp * 0.1 && d.x0 < edge + sp * (count ? 0.9 : 1.5) && near(d.cy, box.cy, sp * 0.75)) { count++; edge = d.x1; }
    return count;
  };
  const finish = (chord) => {
    const { list } = chord, dotted = Math.max(...list.map(dotsAfter));
    let length = lengthOf(list[0].cls);
    if (chord.stem && length === 1) length /= 2 ** (chord.level = levelOf(chord.stem));
    chord.kind = length; chord.dots = Math.min(dotted, 3);
    chord.dur = length * (2 - 0.5 ** chord.dots);
    chord.small = list.every((h) => h.small);
    const main = list.filter((h) => (chord.stem ? true : h));
    chord.x = chord.stem ? median(main.map((h) => h.cx)) : list[0].cx;
    chord.right = Math.max(...list.map((h) => h.x1));
    chords.push(chord);
  };
  const levelOf = (stem) => {
    let level = 0;
    for (const f of flags) if (near(f.x0, stem.x, sp * 0.35) && f.y1 > stem.y0 - sp && f.y0 < stem.y1 + sp) level = Math.max(level, Number(f.cls[4]));
    let left = 0, right = 0;
    stem.beams = [];
    for (const b of beams) {
      if (stem.x < b.x0 - sp * 0.25 || stem.x > b.x1 + sp * 0.25) continue;
      const edge = b.at(Math.max(b.x0, Math.min(b.x1, stem.x)));
      if (!edge || (edge[0] + edge[1]) / 2 < stem.y0 - sp * 0.5 || (edge[0] + edge[1]) / 2 > stem.y1 + sp * 0.5) continue;
      if (stem.heads.some((h) => near(h.cy, (edge[0] + edge[1]) / 2, sp * 0.8))) continue;
      if (stem.heads.every((h) => h.small) && edge[1] - edge[0] > sp * 0.42) continue; // the thick beam of the notes beside small ones
      stem.beams.push(b);
      if (b.x0 < stem.x - sp * 0.3) left++;
      if (b.x1 > stem.x + sp * 0.3) right++;
    }
    return Math.max(level, left, right);
  };
  for (const stem of stems) {
    if (!stem.heads.length) continue;
    const kinds = new Set(stem.heads.map((h) => lengthOf(h.cls)));
    // Two voices can share a stem line only by accident; split them by note kind.
    for (const k of kinds) finish({ stem, list: stem.heads.filter((h) => lengthOf(h.cls) === k) });
  }
  const loose = heads.filter((h) => !h.stem);
  while (loose.length) {
    const first = loose.shift(), list = [first];
    for (let i = loose.length - 1; i >= 0; i--) if (loose[i].staff === first.staff && near(loose[i].cx, first.cx, sp * 1.6) && loose[i].cls === first.cls) list.push(...loose.splice(i, 1));
    finish({ stem: null, list });
  }

  // Two voices on neighbouring lines are printed side by side but sound together.
  chords.sort((a, b) => a.x - b.x);
  chords.forEach((c, i) => {
    if (c.small) return;
    for (let k = i - 1; k >= 0 && c.x - chords[k].x < sp * 1.8; k--) {
      const o = chords[k];
      const unison = o.list.some((h) => c.list.some((j) => h.step === j.step));
      if (!unison && Math.min(...c.list.map((h) => h.x0)) - o.right > sp * 0.2) continue;
      if (o.small || o.list[0].staff !== c.list[0].staff || o.stem === c.stem) continue;
      const upwards = (q) => q.stem && q.stem.y0 < q.list[0].cy - sp * 1.5;
      const opposite = !o.stem || !c.stem || upwards(o) !== upwards(c);
      if (opposite && o.list.some((h) => c.list.some((j) => Math.abs(h.step - j.step) <= 1))) { c.x = o.x; break; }
    }
  });

  // Key signatures and accidentals
  const signs = by((c) => /^(sharp|flat|natural|dsharp|dflat)$/.test(c)).map((a) => {
    const y = /flat/.test(a.cls) ? a.y1 - sp * 0.65 : a.cy, staff = staffOf(system, { ...a, cy: y });
    return { ...a, staff, step: place(staff, y), ref: y };
  });
  const keyChanges = [];
  system.staves.forEach((_, staff) => {
    const starts = [...clefs.filter((c) => c.staff === staff).map((c) => c.x1), ...bars.map((b) => b.x1), system.x0];
    // A new key can also be printed just before a bar line, after the last note.
    for (const b of bars) {
      const lastNote = Math.max(system.x0 + sp * 4, ...heads.filter((h) => h.staff === staff && h.x1 < b.x0).map((h) => h.x1));
      const sign = signs.find((a) => a.staff === staff && a.x0 > lastNote && a.x1 < b.x0);
      if (sign) starts.push(sign.x0 - 0.1);
    }
    for (const start of starts.sort((a, b) => a - b)) {
      const run = [];
      let edge = start, limit = sp * 2.6;
      for (const a of signs) {
        if (a.staff !== staff || a.x0 < edge - sp * 0.4 || a.used || a.step < -1 || a.step > 9) continue;
        if (a.x0 > edge + limit || (run.length && run[0].cls !== a.cls && a.cls !== 'natural' && run[0].cls !== 'natural')) break;
        run.push(a); edge = a.x1; limit = sp * 0.75;
      }
      if (!run.length || /^d/.test(run[0].cls)) continue;
      const base = clefAt(staff, start + 1);
      const real = run.filter((a) => a.cls !== 'natural');
      const order = real[0]?.cls === 'sharp' ? SHARPS : FLATS;
      const fits = real.every((a, i) => (((base + a.step) % 7) + 7) % 7 === order[i]);
      const atClef = clefs.some((c) => c.staff === staff && c.x1 === start && c.x0 < system.x0 + sp * 4);
      const touches = heads.some((h) => h.staff === staff && h.x0 > edge - sp * 0.3 && h.x0 - edge < sp * 2.2 && run.some((a) => a.step === h.step));
      if (!fits || (!atClef && touches) || (!real.length && !atClef && run.length < 1)) continue;
      if (!real.length && touches) continue;
      run.forEach((a) => { a.used = true; });
      const key = new Array(7).fill(0);
      real.forEach((a, i) => { key[order[i]] = a.cls === 'sharp' ? 1 : -1; });
      keyChanges.push({ staff, x: run[0].x0, key });
    }
    if (!keyChanges.some((k) => k.staff === staff && k.x < (heads.find((h) => h.staff === staff)?.x0 ?? 1e9)) && clefs.some((c) => c.staff === staff && c.x0 < system.x0 + sp * 3)) keyChanges.push({ staff, x: system.x0, key: new Array(7).fill(0) });
  });
  keyChanges.sort((a, b) => a.x - b.x);
  for (const a of signs) {
    if (a.used) continue;
    // Two voices can hold the same step with different signs: first sign, first note.
    const row = heads.filter((h) => near(h.cy, a.ref, sp * 0.3) && h.x0 > a.x1 - sp * 0.3 && h.x0 < a.x1 + sp * 4).sort((p, q) => p.x0 - q.x0);
    const target = row[0]?.sign !== undefined && row[1] && row[1].x0 - row[0].x0 < sp * 1.8 ? row[1] : row[0];
    if (target) a.found = true;
    if (target) target.sign = { sharp: 1, flat: -1, natural: 0, dsharp: 2, dflat: -2 }[a.cls];
  }

  // Time signatures
  const digits = by((c) => c.startsWith('digit') || c === 'timeC' || c === 'timeCut');
  // Some programs print the time signature with ordinary letters.
  const { top: line1, bottom: line5 } = system.staves[0];
  for (const l of system.letters) if (/^\d$/.test(l.unicode) && l.size > sp * 1.5 && l.y > line1 + sp && l.y < line5 + sp * 0.5) digits.push({ cls: `digit${l.unicode}`, x0: l.x, x1: l.x + l.size * 0.5, cx: l.x + l.size * 0.25, cy: l.y - l.size * 0.34 });
  const times = [];
  for (const d of digits) {
    const staff = staffOf(system, d), s = system.staves[staff];
    if (d.used || staff || d.cy < s.top - sp * 0.3 || d.cy > s.bottom + sp * 0.3) continue;
    if (d.cls === 'timeC' || d.cls === 'timeCut') { times.push({ x: d.x0, beats: 4, sign: d.cls === 'timeC' ? [4, 4] : [2, 2] }); continue; }
    const mates = digits.filter((o) => near(o.cx, d.cx, sp * 2.4) && o.cy > s.top - sp * 0.3 && o.cy < s.bottom + sp * 0.3);
    mates.forEach((o) => { o.used = true; });
    const middle = (s.top + s.bottom) / 2, value = (l) => Number(l.sort((p, q) => p.x0 - q.x0).map((o) => o.cls[5]).join(''));
    const top = value(mates.filter((o) => o.cy < middle)), under = value(mates.filter((o) => o.cy > middle));
    if (top && [1, 2, 4, 8, 16].includes(under)) times.push({ x: d.x0, beats: (top * 4) / under, sign: [top, under] });
  }

  // Rests
  const rests = by((c) => c.startsWith('rest')).map((r) => {
    const staff = staffOf(system, r);
    let dur = 4 / Number(r.cls.slice(4));
    if (dur >= 2) {
      const f = (((system.staves[staff].bottom - r.cy) / sp) % 1 + 1) % 1;
      dur = f < 0.5 ? 2 : 4;
    }
    const n = dotsAfter({ ...r, cy: r.cls === 'rest1' || r.cls === 'rest2' ? r.cy : r.cy - sp * 0.4 }) || dotsAfter(r);
    return { rest: true, staff, x: r.cx, right: r.x1, dur: dur * (2 - 0.5 ** n), kind: dur, dots: n, y: r.cy, whole: dur === 4, small: r.y1 - r.y0 < sp * 0.3 && dur < 2 };
  });

  // Tuplet numbers, and the beamed groups or brackets they belong to
  // Fingers are numbers too. In a script that also writes 1, 2 and 4 over the notes, a 3 is a finger.
  const script = (l) => `${l.font} ${Math.round(l.size * 2)}`, fingers = new Map();
  for (const l of system.letters) if (/^[124]$/.test(l.unicode) && l.box) fingers.set(script(l), (fingers.get(script(l)) || new Set()).add(l.unicode));
  const isFinger = (l) => fingers.get(script(l))?.size > 1;
  const marks = [
    ...by((c) => /^(tuplet|digit)[35679]$/.test(c)).filter((d) => !d.used).map((d) => ({ x: d.cx, y: d.cy, n: Number(d.cls.at(-1)), alone: d.cls.startsWith('tuplet') })),
    ...system.letters.filter((l) => /^[35679]$/.test(l.unicode) && l.box && !isFinger(l)).map((l) => ({ x: (l.box.x0 + l.box.x1) / 2, y: (l.box.y0 + l.box.y1) / 2, n: Number(l.unicode), alone: !system.letters.some((o) => o !== l && o.unicode?.trim() && near(o.y, l.y, sp) && near(o.x, l.x, sp * 1.6)) })),
  ];
  const groups = [];
  const seen = new Set();
  for (const c of chords) {
    if (!c.stem?.beams?.length || seen.has(c) || c.small) continue;
    const group = [c]; seen.add(c);
    for (let i = 0; i < group.length; i++) for (const o of chords) if (!seen.has(o) && o.stem?.beams?.some((b) => group[i].stem.beams.includes(b))) { seen.add(o); group.push(o); }
    group.sort((a, b) => a.x - b.x);
    const x0 = group[0].stem.x, x1 = group.at(-1).stem.x, long = Math.max(...group[0].stem.beams.map((b) => b.y1)), high = Math.min(...group.flatMap((g) => g.stem.beams.map((b) => b.y0)));
    const own = marks.filter((m) => m.x > x0 - sp && m.x < x1 + sp && m.y > high - sp * 4.5 && m.y < long + sp * 4.5);
    groups.push({ group, near: own, marks: [] });
  }
  for (const m of marks) {
    const pieces = [...system.sloped, ...system.flat].filter((l) => near(l.y, m.y, sp * 0.8) && l.x1 - l.x0 > sp * 0.4 && l.x1 - l.x0 < sp * 20 && !system.staves.some((s) => l.y > s.top - 1 && l.y < s.bottom + 1 && l.x1 - l.x0 > sp * 30));
    const l = pieces.filter((p) => p.x1 <= m.x + 0.5 && m.x - p.x1 < sp * 1.5).sort((a, b) => b.x1 - a.x1)[0], r = pieces.filter((p) => p.x0 >= m.x - 0.5 && p.x0 - m.x < sp * 1.5)[0];
    if (l && r) {
      const staff = staffOf(system, { cx: m.x, cy: m.y });
      m.bracket = [...chords.filter((c) => !c.small && c.list[0].staff === staff), ...rests.filter((q) => q.staff === staff)].filter((c) => c.x > l.x0 - sp * 0.7 && c.x < r.x1 + sp * 0.4);
    }
  }

  // Each number belongs to one run of notes: the one it is centred on, and closest to.
  for (const m of marks) {
    let best = null;
    const bracket = m.bracket ? [...m.bracket].sort((p, q) => p.x - q.x) : [];
    while (bracket.length > 1 && !isPower(bracket.reduce((t, e) => t + e.dur, 0) / m.n)) bracket.pop();
    for (const g of groups) {
      if (!g.near.includes(m)) continue;
      const low = g.group[0].x - sp * 4, high = g.group.at(-1).x + sp * 4;
      const list = [...g.group, ...rests.filter((q) => !q.whole && q.staff === g.group[0].list[0].staff && q.x > low && q.x < high)].sort((p, q) => p.x - q.x);
      for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
        const run = list.slice(a, b + 1), off = Math.abs((run[0].x + run.at(-1).x) / 2 - m.x) / sp;
        if (off > 1.5 || !isPower(run.reduce((t, e) => t + e.dur, 0) / m.n)) continue;
        if (run.every((e) => e.rest)) continue;
        const ys = run.flatMap((e) => (e.rest ? [] : [e.stem.y0, e.stem.y1])), away = Math.max(0, Math.min(...ys) - m.y, m.y - Math.max(...ys)) / sp;
        const cost = off + away * 0.6 + (run.length === m.n ? 0 : 0.5) + (g.group.every((c) => run.includes(c)) ? 0 : 0.8);
        if (!best || cost < best.cost) best = { run, cost, g };
      }
    }
    const exact = best && best.run.length === m.n && best.g.group.every((c) => best.run.includes(c));
    if (!exact && bracket.length > 1) { m.run = bracket; groups.find((g) => g.near.includes(m))?.marks.push(m); }
    else if (best) { m.run = best.run; best.g.marks.push(m); }
  }

  // "8va" with its dashed line: the notes under it sound an octave higher.
  const octaves = [];
  for (const l of joinLetters(system.letters)) {
    const found = /(?:^|[\s(])(8|15)\s*(v[ab]|m[ab])?\)?$/.exec(l.text) || (l.items.some((g) => g.code >= 0xe510 && g.code <= 0xe51e) && [0, '8', l.items.some((g) => g.code === 0xe51c) ? 'vb' : '']);
    if (!found) continue;
    const box = { x0: l.items[0].x, x1: Math.max(...l.items.map((g) => g.box?.x1 ?? g.x)) };
    let end = box.x1, dashes = 0, line = null;
    for (const f of [...system.flat].filter((q) => near(q.y, l.y, sp * 2.2) && !system.staves.some((t) => q.y > t.top - 1 && q.y < t.bottom + 1)).sort((a, b) => a.x0 - b.x0)) {
      // The line stays at one height. Ledger lines close to it are not part of it.
      if (f.x0 > end - sp && f.x0 < end + sp * 2 && f.x1 > end && (line == null || near(f.y, line, sp * 0.15))) { end = f.x1; line = f.y; dashes++; }
    }
    if (!found[2] && !dashes) continue;
    // A bare 8 between the staves can lift the lower one or lower the upper one.
    const between = !found[2] && system.staves.length > 1 && l.y > system.staves[0].bottom && l.y < system.staves[1].top;
    const down = found[2]?.endsWith('b') || (!found[2] && l.y > system.staves.at(-1).bottom);
    const staff = down ? system.staves.findLastIndex((t) => t.top < l.y) : system.staves.findIndex((t) => t.bottom > l.y);
    if (staff < 0) continue;
    octaves.push({ staff, x0: box.x0 - sp * 0.2, x1: dashes ? end + sp * 0.2 : box.x1 + sp, by: (down ? -12 : 12) * (found[1] === '15' ? 2 : 1), sure: dashes > 0 && !between });
  }

  // Signs that belong to no note, and notes without the stem they need, are reasons for doubt.
  const odd = [
    ...signs.filter((a) => !a.used && !a.found && a.cy > system.staves[0].top - sp * 4 && a.cy < system.staves.at(-1).bottom + sp * 4 && !chords.some((c) => c.small && Math.abs(c.x - a.x1) < sp * 4)).map((a) => a.cx),
    ...heads.filter((h) => !h.stem && !h.small && (h.cls === 'headBlack' || h.cls === 'headHalf')).map((h) => h.cx),
    ...octaves.filter((o) => !o.sure).map((o) => o.x1),
    ...marks.filter((m) => !m.run && m.bracket?.length > 1).map((m) => m.x),
  ];

  return { bars, octaves, odd, chords, rests, heads, arcs, groups, marks, times, keyChanges, clefAt, clefs, system };
}

// ---------- time ----------

// Gives every column of notes a start time. Usually the next column begins when
// the shortest running note ends; other choices cost more and are taken only if
// they make the bar add up.
export function solveBar(events, want, sp, loose) {
  const columns = [];
  for (const e of [...events].sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1);
    if (last && e.x - last.x < sp * 0.95) last.events.push(e); else columns.push({ x: e.x, events: [e] });
  }
  if (!columns.length) return { times: new Map(), length: want || 0, cost: 0 };
  const endsOf = (c, t) => c.events.map((e) => t + e.dur);
  let states = [{ times: [0], ends: endsOf(columns[0], 0), cost: 0 }];
  for (let i = 1; i < columns.length; i++) {
    const next = [], close = columns[i].x - columns[i - 1].x < sp * 1.75;
    for (const s of states) {
      const now = s.times.at(-1);
      const options = [...new Set(s.ends.map((e) => Math.round(e * 96) / 96))].filter((e) => e > now + 0.01).sort((a, b) => a - b).slice(0, 4);
      const add = (t, extra) => next.push({ times: [...s.times, t], ends: [...s.ends.filter((e) => e > t - 0.01), ...endsOf(columns[i], t)], cost: s.cost + extra });
      options.forEach((t, k) => add(t, k * 0.9));
      if (close) add(now, 0.7);
      for (const d of [0.25, 0.5, 1]) if (options.length && now + d < options[0] - 0.01) add(now + d, 2.2);
      if (!options.length) add(now + 0.25, 3);
    }
    const best = new Map();
    for (const s of next.sort((a, b) => a.cost - b.cost)) {
      const id = `${s.times.at(-1).toFixed(2)}|${s.ends.map((e) => e.toFixed(2)).sort().join()}`;
      if (!best.has(id)) best.set(id, s);
      if (best.size >= 80) break;
    }
    states = [...best.values()];
  }
  let chosen = null;
  for (const s of states) {
    const length = Math.max(...s.ends, s.times.at(-1) + Math.min(...columns.at(-1).events.map((e) => e.dur)));
    const off = want ? Math.abs(length - want) : 0;
    const total = s.cost + (off < 0.02 ? 0 : (loose && length < want ? 0.6 + off * 0.2 : 2.5 + off));
    if (!chosen || total < chosen.cost) chosen = { ...s, cost: total, length, off };
  }
  const times = new Map();
  columns.forEach((c, i) => c.events.forEach((e) => times.set(e, chosen.times[i])));
  return { times, length: chosen.length, cost: chosen.cost, off: chosen.off };
}

function timeBar(events, groups, marks, want, sp, loose) {
  const plain = solveBar(events, want, sp, loose);
  if (plain.cost < 0.5 && !marks.some((m) => m.run)) return plain;
  const natural = new Map(events.map((e) => [e, e.dur]));
  const attempt = (which) => {
    for (const e of events) e.dur = natural.get(e);
    const scaled = new Set();
    const shrink = (list, n = 3) => list.forEach((e) => { if (natural.has(e) && !scaled.has(e)) { scaled.add(e); e.dur = (natural.get(e) * 2 ** Math.floor(Math.log2(n - 0.5))) / n; } });
    which(shrink);
    const got = solveBar(events, want, sp, loose), durs = new Map(events.map((e) => [e, e.dur]));
    return { ...got, durs, changed: scaled.size };
  };
  const beats = (list) => list.reduce((t, e) => t + (natural.get(e) || 0), 0);
  const marked = (shrink) => marks.forEach((m) => m.run && shrink(m.run, m.n));
  const tries = [
    attempt(() => {}),
    attempt(marked),
    attempt((shrink) => { marked(shrink); groups.filter((g) => isPower(beats(g.group) / 3)).forEach((g) => shrink(g.group)); }),
  ];
  // Marked triplets are believed on equal terms; unmarked ones must earn it.
  const cost = tries.map((t, i) => t.cost + [marks.some((m) => m.run) ? 0.3 : 0, 0, 0.6][i]);
  const best = tries[cost.indexOf(Math.min(...cost))];
  for (const e of events) e.dur = best.durs.get(e);
  return best;
}

// ---------- the whole score ----------

// times: [[bar, beats]], what the player says about the time signature. From that bar on the printed one is not used.
export function readScore(pages, times = []) {
  const first = readBars(pages, times), unsure = (s) => s.bars.filter((b) => b.doubtful).length;
  if (times.length || first.bars.length < 6 || unsure(first) < first.bars.length / 2) return first;
  // Most bars do not add up. Perhaps the time signature was missed: try the usual ones.
  const tries = [4, 3, 2, 1.5, 6, 4.5].filter((b) => b !== first.beatsPerBar).map((b) => readBars(pages, [[0, b]])).sort((a, b) => unsure(a) - unsure(b));
  return unsure(tries[0]) < first.bars.length / 5 ? { ...tries[0], guessedTime: true } : first;
}

function readBars(pages, times) {
  const state = { clef: [], key: [new Array(7).fill(0), new Array(7).fill(0)] };
  const read = pages.map(readPage), notes = [], bars = [], openTies = [], printed = [], keyNow = [[], []].map(() => new Array(7).fill(0));
  let early = null, clock = 0, want = 0, timeKnown = false, twoHands = false;
  const systems = read.flatMap((p) => p.systems);
  systems.forEach((system, index) => {
    if (system.staves.length > 1) twoHands = true;
    const r = readSystem(system, state), { sp } = system;
    const edges = [system.x0, ...r.bars.map((b) => b.x0)];
    if (edges.at(-1) < system.x1 - sp * 4) edges.push(system.x1 + sp);
    const noBars = r.bars.filter((b) => b.x0 < system.x1 - sp * 4).length === 0 && system.x1 - system.x0 > sp * 60;
    for (let b = 0; b < edges.length - 1; b++) {
      const from = edges[b], to = edges[b + 1], inBar = (x) => x > from && x <= to;
      const time = r.times.filter((t) => inBar(t.x) && t.x < from + Math.max(sp * 22, (to - from) / 2)).at(-1);
      const told = times.findLast(([bar]) => bars.length >= bar);
      if (told) { [, want] = told; timeKnown = true; } else if (time) { want = time.beats; timeKnown = true; }
      const later = r.times.filter((t) => inBar(t.x) && t !== time).at(-1);
      const chords = r.chords.filter((c) => inBar(c.x));
      const main = chords.filter((c) => !c.small);
      const everyRest = r.rests.filter((q) => inBar(q.x));
      if (!main.length && !everyRest.length) { early = time || early; continue; } // before a repeat sign
      // A whole rest alone in its staff means "nothing in this bar".
      const rests = everyRest.filter((q) => !(q.whole && !main.some((c) => c.list.some((h) => h.staff === q.staff)) && !everyRest.some((o) => o !== q && o.staff === q.staff)));
      const events = [...main, ...rests];
      const heavy = (x) => r.bars.some((k) => k.x0 === x && k.x1 - k.x0 > sp * 0.25);
      const first = bars.length === 0 || heavy(from), last = (index === systems.length - 1 && b === edges.length - 2) || heavy(to);
      const groups = r.groups.filter((g) => inBar(g.group[0].x)), marks = r.marks.filter((m) => inBar(m.x));
      let solved = timeBar(events, groups, marks, noBars ? 0 : want, sp, first || last);
      if (!events.length) solved = { times: new Map(), length: want || 4, off: 0, cost: 0 };
      if (!timeKnown && !want && !noBars) want = solved.length;
      // The first and last bar, and bars beside a repeat sign, may be shorter than the others.
      const wrongLength = want && solved.off > 0.02 && !(first || last);
      const doubtful = Boolean(noBars || solved.cost >= 2 || wrongLength || r.odd.some(inBar) || r.octaves.some((o) => !o.sure && inBar(o.x1)));
      // One bar that does not add up must not push all later bars out of place.
      const whole = want ? Math.max(1, Math.round(solved.length / want)) * want : solved.length;
      const length = first || last || noBars || !want ? solved.length : whole;
      const bar = { start: clock, length, doubtful, page: system.page, x0: from / 1, x1: to, y0: system.staves[0].top - sp * 2, y1: system.staves.at(-1).bottom + sp * 2, free: noBars };
      bars.push(bar);

      const memory = new Map();
      const placed = [];
      const pitch = (h) => {
        const change = r.keyChanges.filter((k) => k.staff === h.staff && k.x < h.x0).at(-1);
        if (change) state.key[h.staff] = change.key;
        const white = r.clefAt(h.staff, h.x0) + h.step, letter = ((white % 7) + 7) % 7, slot = `${h.staff}:${h.step}:${r.clefAt(h.staff, h.x0)}`;
        if (h.sign !== undefined) memory.set(slot, h.sign);
        const alter = memory.has(slot) ? memory.get(slot) : state.key[h.staff][letter];
        return { written: 'CDEFGAB'[letter] + (alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter)), midi: 12 * (Math.floor(white / 7) + 1) + STEPS[letter] + alter, natural: 12 * (Math.floor(white / 7) + 1) + STEPS[letter] };
      };
      const starts = new Map(main.map((c) => [c, solved.times.get(c)]));
      for (const c of chords) if (c.small) {
        const next = main.filter((m) => m.x > c.x).sort((p, q) => p.x - q.x || 0).find((m) => m.list.some((h) => c.list.some((k) => k.staff === h.staff))) || main.filter((m) => m.x > c.x)[0];
        starts.set(c, Math.max(0, (next ? starts.get(next) : solved.length) - 0.12));
      }
      for (const c of [...chords].sort((p, q) => p.x - q.x)) {
        const staffs = new Set(c.list.map((h) => h.staff));
        for (const h of [...c.list].sort((p, q) => q.cy - p.cy)) {
          const read = pitch(h), { natural } = read;
          const shift = r.octaves.find((o) => o.staff === h.staff && h.cx > o.x0 && h.cx < o.x1)?.by || 0, midi = read.midi + shift;
          if (midi < 21 || midi > 108) bar.doubtful = true;
          const hand = !twoHands ? 'R' : staffs.size > 1 ? 'L' : h.staff ? 'L' : 'R';
          const n = { pitch: midi, written: read.written, natural, start: clock + starts.get(c), dur: c.small ? 0.12 : c.dur, hand, finger: null, bar: bars.length - 1, page: system.page, x: h.cx, y: h.cy };
          if (c.small) n.grace = true;
          n.shift = shift; n.head = h; n.system = index; n.signed = h.sign !== undefined;
          placed.push(n);
        }
      }
      notes.push(...placed);
      // What the page says about time and place, for a player who corrects this bar.
      const here = everyRest.map((q) => Object.assign(q, { alone: !rests.includes(q) })), before = [...keyNow];
      const keyAt = (staff) => (x) => r.keyChanges.filter((k) => k.staff === staff && k.x < x).at(-1)?.key ?? before[staff];
      printed.push({ r, start: clock, length, bar, x0: from, x1: to, main, small: chords.filter((c) => c.small), rests: here, at: new Map([...here.map((q) => [q, solved.times.get(q) ?? 0]), ...starts]), time: time || early, later, keys: system.staves.map((_, s) => keyAt(s)) });
      early = null;
      const handOf = (staff) => (twoHands && staff ? 'L' : 'R');
      bar.rests = rests.map((q) => ({ hand: handOf(q.staff), at: solved.times.get(q), dur: q.dur }));
      bar.staves = system.staves.map((s, i) => ({ hand: handOf(i), bottom: s.bottom, gap: sp, clef: r.clefAt(i, to), key: [...(r.keyChanges.filter((k) => k.staff === i && k.x < to).at(-1)?.key ?? state.key[i])] }));
      clock += length;
      if (later) want = later.beats;
    }
    // Ties
    const here = notes.filter((n) => n.system === index && !n.grace);
    for (const t of openTies.splice(0)) {
      const b = here.filter((n) => n.natural === t.natural && n.head.staff === t.head.staff).sort((p, q) => p.start - q.start)[0];
      if (b && near(b.start, t.start + t.dur, 0.05) && !(b.signed && b.pitch !== t.pitch)) join(t, b);
    }
    // The nearest pairs of a curve and a note go first, so that each curve of a chord finds its own note.
    const tries = [], used = new Set();
    for (const a of r.arcs) {
      // A curve that hangs down belongs to the note above its ends, one that rises to the note below.
      const hangs = a.y1 - a.left[1] > a.left[1] - a.y0, off = (n) => Math.abs(a.left[1] - n.y) + ((hangs ? n.y > a.left[1] : n.y < a.left[1]) ? sp : 0);
      for (const n of here) if (a.left[0] > n.head.x0 && a.left[0] < n.head.x1 + sp * 1.4 && near(a.left[1], n.y, sp * 1.3)) tries.push({ a, n, off: off(n) });
    }
    tries.sort((p, q) => p.off - q.off);
    for (const { a, n } of tries) {
      if (used.has(a) || n.tieOn) continue;
      const end = here.find((m) => m !== n && m.natural === n.natural && m.head.staff === n.head.staff && m.start > n.start && near(m.start, n.start + n.dur, 0.05) && a.right[0] < m.head.x1 && near(a.left[1], a.right[1], sp * 0.3) && a.right[0] > m.head.x0 - sp * 3 && near(a.right[1], m.y, sp * 1.3));
      const plain = end && !end.tied && end.pitch !== n.pitch && !end.signed;
      if (plain) { bars[n.bar].doubtful = true; bars[end.bar].doubtful = true; } // a slur or a tie, hard to say which
      if (end && !end.tied && (end.pitch === n.pitch || (!end.signed && a.left[0] > n.head.cx + sp * 0.2 && a.right[0] < end.head.cx - sp * 0.05))) {
        const how = curveKind(a, n, end, sp);
        if (how === 'unsure') bars[n.bar].doubtful = bars[end.bar].doubtful = true;
        if (how !== 'slur') join(n, end);
        used.add(a);
      }
    }
    for (const { a, n } of tries) {
      if (used.has(a) || n.tieOn || openTies.includes(n) || a.right[0] <= system.x1 - sp * 2.5 || curveKind(a, n, null, sp) === 'slur') continue;
      openTies.push(n); used.add(a);
    }
    system.staves.forEach((_, s) => {
      state.clef[s] = r.clefAt(s, 1e9);
      const change = r.keyChanges.filter((k) => k.staff === s).at(-1);
      if (change) state.key[s] = keyNow[s] = change.key;
    });
  });

  // Between two equal notes a curve can be a tie, one long note, or a slur, two notes. A tie runs from the side of one
  // head to the side of the next, a slur from middle to middle. In 340 such curves of two programs no tie had both ends in the middle.
  function curveKind(a, n, end, sp) {
    const ends = [a.left[0] - n.head.cx, ...(end ? [end.head.cx - a.right[0]] : [])].map((d) => d / sp);
    return ends.every((d) => d > 0.1) ? 'tie' : ends.every((d) => Math.abs(d) < 0.1) ? 'slur' : 'unsure';
  }
  function join(a, b) {
    let head = a;
    while (head.tiedTo) head = head.tiedTo;
    if (!b.signed) Object.assign(b, { pitch: head.pitch, written: head.written });
    b.tied = true; b.tiedTo = head; a.tieOn = true;
    head.dur = b.start + b.dur - head.start;
  }

  for (const b of printed) if (!b.bar.free && misfit(b)) b.bar.doubtful = true;

  const lines = read.flatMap((p, i) => p.lines.map((l) => ({ ...l, page: i })));
  const staffTop = read[0]?.staves[0]?.top ?? 0;
  const title = lines.filter((l) => l.page === 0 && l.y < staffTop && /[A-Za-z]{2}/.test(l.text)).sort((a, b) => b.size - a.size)[0]?.text || '';
  const tempo = lines.map((l) => /=\s*(?:ca?\.?\s*)?(\d{2,3})\b/.exec(l.text)).find(Boolean);
  const unit = tempo ? read.flatMap((p) => p.speeds || [])[0]?.unit || 1 : 1;
  const kept = notes.filter((n) => !n.tied && n.pitch >= 21 && n.pitch <= 108);
  return {
    title, bpm: tempo ? Math.max(30, Math.min(240, Number(tempo[1]) * unit)) : null, beatsPerBar: want || 4, bars, twoHands,
    notes: kept.map(({ head, system, shift, tieOn, natural, signed, tied, tiedTo, ...n }) => n).sort((a, b) => a.start - b.start || a.pitch - b.pitch),
    staves: read.reduce((s, p) => s + p.staves.length, 0),
    repeats: systems.some((s) => s.repeats),
    skippedStaves: systems.some((s) => s.skipped),
    print: times.length ? null : pageOf(printed, notes, twoHands ? 2 : 1),
  };
}
