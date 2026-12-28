// Real notation for the sheet view: engrave(song) works out how the song is written, drawSheet() puts it on a canvas.
// song.score, where there is one, says how the source is printed: voices, staves, note values, rests, clefs, signatures.
// { key: [[bar, fifths]], time: [[bar, beats, unit]], clefs: [[staff, bar, pos, 'G' | 'F']], ottavas: [[staff, fromBar, fromPos, toBar, toPos, 1 | -1]],
//   items: [{ bar, pos, staff: 0 | 1, voice, type, dots, tuplet: [3, 2], rest, whole, hidden, grace, stem: 'up' | 'down', keys: [{ written: 'F#4', tieStart, tieEnd, note }] }] }
// key.note is the note's place in the full song, kept as n.index at the easier levels. Songs without a score:
// sheet.rough lists the bars whose lengths can't be written exactly: a song with any gets no sheet.
// addedBars: true on the score (or the song) for music printed without bar lines: they are dotted, and there is no time signature.
// The song only knows each note's key, start, length, hand and spelling. Key signature, clefs, voices, note values,
// rests, beams, ties and accidentals are worked out here. Nothing is added that the song doesn't have: no slurs, no
// dynamics, no repeats. Lengths are in quarter notes. All sizes are in staff spaces (the gap between two staff lines).

const LETTERS = 'CDEFGAB', WHITE = [0, 2, 4, 5, 7, 9, 11];
const EPS = 0.02;
const G = {
  brace: '\uE000', G: '\uE050', F: '\uE062', digit: 0xE080, small: 0xE880, dot: '\uE1E7', x: '\uE0A9', heads: { 8: '\uE0A0', 4: '\uE0A2', 2: '\uE0A3' }, black: '\uE0A4',
  flag: { 1: ['\uE240', '\uE241'], 2: ['\uE242', '\uE243'], 3: ['\uE244', '\uE245'], 4: ['\uE246', '\uE247'] }, sign: { '-2': '\uE264', '-1': '\uE260', 0: '\uE261', 1: '\uE262', 2: '\uE263' },
  rest: { 4: '\uE4E3', 2: '\uE4E4', 1: '\uE4E5', 0.5: '\uE4E6', 0.25: '\uE4E7', 0.125: '\uE4E8', 0.0625: '\uE4E9' }, up8: '\uE511', down8: '\uE51C',
};
const SIGN_WIDTH = { '-2': 1.7, '-1': 0.95, 0: 0.75, 1: 1.05, 2: 1.05 };
const HEAD = 1.18, WHOLE = 1.69;
// Clefs: the white key on the bottom line, and where the signs of the key signature sit (half spaces above it).
const CLEFS = {
  G: { base: 30, glyph: G.G, on: 3, sharps: [8, 5, 9, 6, 3, 7, 4], flats: [4, 7, 3, 6, 2, 5, 1] },
  F: { base: 18, glyph: G.F, on: 1, sharps: [6, 3, 7, 4, 1, 5, 2], flats: [2, 5, 1, 4, 0, 3, -1] },
};
const SHARPS = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B, as places in LETTERS
export const keySigns = (key) => { const signs = Array(7).fill(0); for (let i = 0; i < Math.abs(key); i++) signs[key > 0 ? SHARPS[i] : SHARPS[6 - i]] = Math.sign(key); return signs; };

const spell = (pitch, written, flats) => {
  const letter = written ? LETTERS.indexOf(written[0]) : (flats ? [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6] : [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6])[pitch % 12];
  let sign = written ? (written.match(/#/g)?.length || 0) - (written.match(/b/g)?.length || 0) : pitch % 12 - WHITE[letter];
  return { letter, sign, white: (Math.round((pitch - sign - WHITE[letter]) / 12) - 1) * 7 + letter };
};

// ---------- the whole song ----------

// bars -> the cheapest state for each, where changing the state costs something.
function cheapest(count, states, cost, change) {
  let best = states.map((s) => cost(0, s)); const from = [];
  for (let b = 1; b < count; b++) {
    const now = [], back = [];
    states.forEach((s, i) => {
      let k = 0; for (let j = 1; j < states.length; j++) if (best[j] + change(states[j], s) < best[k] + change(states[k], s)) k = j;
      now[i] = best[k] + change(states[k], s) + cost(b, s); back[i] = k;
    });
    best = now; from.push(back);
  }
  let i = best.indexOf(Math.min(...best)); const out = [states[i]];
  for (let b = from.length - 1; b >= 0; b--) { i = from[b][i]; out.unshift(states[i]); }
  return out;
}

function meterOf(length, notes) {
  const near = (v) => Math.abs(length - v) < EPS, at = (v) => notes.filter((t) => Math.abs(t - v) < EPS).length;
  if (near(3) && at(1.5) > at(1) + at(2)) return { top: 6, under: 8, unit: 1.5 };
  if (near(6)) return at(1.5) + at(4.5) > at(1) + at(5) ? { top: 12, under: 8, unit: 1.5 } : { top: 6, under: 4, unit: 1 };
  if (near(4.5)) return { top: 9, under: 8, unit: 1.5 };
  if (near(1.5)) return { top: 3, under: 8, unit: 1.5 };
  if (near(8)) return { top: 4, under: 2, unit: 2 };
  for (const [under, part] of [[4, 1], [8, 0.5], [16, 0.25]]) { const top = length / part; if (Math.abs(top - Math.round(top)) < EPS) return { top: Math.round(top), under, unit: under === 4 ? 1 : top % 3 ? 1 : 3 * part }; }
  return null;
}

export function engrave(song) {
  const score = song.score;
  if (song.loose || !song.notes.length) return null; // without a beat there are no note values to write
  const count = song.bars, startOf = (b) => song.barStarts?.[b] ?? b * song.beatsPerBar;
  const barAt = (t) => { let low = 0, high = count - 1; while (low < high) { const mid = (low + high + 1) >> 1; if (startOf(mid) <= t + EPS / 2) low = mid; else high = mid - 1; } return low; };
  const flats = song.notes.filter((n) => n.written?.length > 1 && n.written.includes('b')).length > song.notes.filter((n) => n.written?.includes('#')).length;
  const bars = Array.from({ length: count }, (_, i) => ({ i, start: startOf(i), end: startOf(i + 1), R: [], L: [], graces: { R: [], L: [] } }));
  const hands = ['R', 'L'].filter((h, staff) => (score ? score.items.some((q) => q.staff === staff && !q.rest) : song.notes.some((n) => n.hand === h)));
  if (score) readScore(song, bars, hands);

  // A note that rings over a bar line becomes several, joined by ties.
  if (!score) for (const n of song.notes) {
    const s = spell(n.pitch, n.written, flats);
    if (n.grace) { bars[barAt(n.start)].graces[n.hand].push({ n, ...s }); continue; }
    let b = barAt(n.start), start = n.start; const end = Math.max(n.start + 0.05, n.start + n.dur);
    for (; b < count && start < end - EPS; b++) { const stop = Math.min(end, bars[b].end); bars[b][n.hand].push({ n, ...s, start: start - bars[b].start, end: stop - bars[b].start, tied: start > n.start + EPS / 2, more: end > bars[b].end + EPS && b + 1 < count }); start = bars[b].end; }
  }
  // A grace note belongs to the next note of its hand, which can be in the next bar.
  if (!score) for (const h of hands) {
    const all = [...new Set(song.notes.filter((n) => n.hand === h && !n.grace).map((n) => n.start))].sort((a, b) => a - b);
    for (const bar of bars) for (const g of bar.graces[h].splice(0)) { const at = all.find((t) => t >= g.n.start - EPS / 2 && t > g.n.start - 0.001) ?? all.at(-1), home = bars[barAt(at)]; (home.lead ??= { R: [], L: [] })[h].push({ ...g, at: at - home.start }); }
  }

  // Key signature: the one that leaves the fewest accidentals, changed only where that pays.
  const used = bars.map((b) => { const m = new Map(); for (const h of hands) for (const x of b[h]) m.set(`${x.letter},${x.sign}`, [x.letter, x.sign]); return [...m.values()]; });
  const signsOf = new Map(Array.from({ length: 15 }, (_, i) => [i - 7, keySigns(i - 7)]));
  const last_ = (list, i) => list.findLast((q) => q[0] <= i);
  const keys = score?.key?.length ? bars.map((b) => last_(score.key, b.i)?.[1] ?? 0) : cheapest(count, [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7], (b, k) => used[b].filter(([l, s]) => signsOf.get(k)[l] !== s).length + 0.001 * Math.abs(k), (a, b) => (a === b ? 0 : 9));

  // Clefs, and "8va" for bars far outside the staff: whatever needs the fewest extra lines.
  const clefs = {};
  if (!score) {
    const views = [['G', 0], ['F', 0], ['G', 1], ['F', -1]];
    for (const h of hands) clefs[h] = cheapest(count, views, (b, [c, o]) => bars[b][h].reduce((sum, x) => { const p = x.white - 7 * o - CLEFS[c].base, out = p < -1 ? (-p) >> 1 : p > 9 ? (p - 8) >> 1 : 0; return sum + out * out; }, 0) / Math.max(1, bars[b][h].length) ** 0.5 + (o ? 9 : 0) + ((c === 'G') === (h === 'R') ? 0 : 0.4), (a, b) => (a === b ? 0 : a[0] === b[0] ? 3 : 14));
    for (const h of hands) bars.forEach((b, i) => { const [c, o] = clefs[h][i]; (b.view ??= {})[h] = { clefs: [[0, c]], eighths: o ? [{ from: 0, to: b.end - b.start, o }] : [] }; });
  }

  // Time signature: a change counts once two bars in a row have the new length. A single short bar is an upbeat.
  let meter = null, x = 0;
  const usual = [...bars.reduce((m, b) => m.set((b.end - b.start).toFixed(2), (m.get((b.end - b.start).toFixed(2)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0][0];
  const length = (b) => (bars[b] ? (bars[b].end - bars[b].start).toFixed(2) : null);
  const onsets = song.notes.filter((n) => !n.grace).map((n) => { const b = bars[barAt(n.start)]; return [length(b.i), n.start - b.start]; });
  for (const bar of bars) {
    const now = length(bar.i), i = bar.i;
    const wants = i === 0 ? (count > 2 && now !== usual ? usual : now) : now !== meter.length && now === length(i + 1) ? now : meter.length;
    if (!meter || wants !== meter.length) { meter = { length: wants, ...(meterOf(+wants, onsets.filter((o) => o[0] === wants).map((o) => o[1])) || { top: 0, under: 0, unit: 1 }) }; bar.newMeter = meter.top ? meter : null; }
    const printed = score?.time?.length ? last_(score.time, i) : null;
    if (printed) { const [at, top, under] = printed; meter = { length: meter.length, top, under, unit: (top % 3 === 0 && under >= 8) ? 12 / under : under === 2 ? 2 : under === 4 ? 1 : top % 2 ? (top * 4) / under : 1 }; bar.newMeter = at === i ? meter : null; bar.full = (top * 4) / under; }
    bar.meter = meter; bar.key = keys[i]; bar.newKey = i && keys[i] !== keys[i - 1] ? keys[i - 1] : null;
    bar.clef = Object.fromEntries(hands.map((h) => [h, bar.view[h].clefs[0][1]]));
    bar.clefEnd = Object.fromEntries(hands.map((h) => [h, bar.view[h].clefs.at(-1)[1]]));
    layBar(bar, hands, i ? bars[i - 1] : null, score ?? song);
    bar.x = x; x += bar.width;
  }

  // How far each staff reaches up and down in the bars that can be seen at one time. One very high or low place must not
  // make the whole song small, so the space between the staves follows the music, slowly.
  for (const b of bars) {
    const seen = bars.filter((q) => q.x + q.width > b.x - 12 && q.x < b.x + b.width + 52), a = hands[0], z = hands.at(-1), up = (h) => Math.min(0, ...seen.map((q) => q.reach[h][0])), down = (h) => Math.max(4, ...seen.map((q) => q.reach[h][1]));
    b.space = { up: -up(a), gap: hands.length > 1 ? Math.max(6.5, ...seen.map((q) => q.reach.R[1] - 4 - q.reach.L[0] + 0.8)) : 0, down: down(z) - 4 };
  }
  const points = []; for (const b of bars) for (const c of b.columns) points.push([b.start + c.t, b.x + c.x]);
  points.push([bars.at(-1).end, x]);
  return { song, bars, hands, width: x, points, rough: bars.filter((b) => b.rough).map((b) => b.i), added: !!(score ?? song).addedBars, head: 3.4 + Math.max(...keys.map((k) => Math.abs(k) * (k > 0 ? 1 : 0.95))) };
}

// Where a moment of the song is on the paper.
export function xAt(sheet, beat) {
  const p = sheet.points; let low = 0, high = p.length - 1;
  if (beat <= p[0][0]) return p[0][1] + (beat - p[0][0]) * 4;
  while (low < high - 1) { const mid = (low + high) >> 1; if (p[mid][0] <= beat) low = mid; else high = mid; }
  const [t0, x0] = p[low], [t1, x1] = p[high];
  return x0 + (x1 - x0) * Math.min(1, (beat - t0) / Math.max(1e-6, t1 - t0));
}

// ---------- a printed score ----------

const parse = (written) => { const [, letter, signs, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(written), l = LETTERS.indexOf(letter); return { letter: l, sign: signs.split('#').length - signs.split('b').length, white: +octave * 7 + l }; };

function readScore(song, bars, hands) {
  const { items, clefs = [], ottavas = [] } = song.score, kept = new Map(song.notes.map((n, i) => [n.index ?? i, n]));
  const thinned = items.some((q) => !q.rest && q.keys.some((k) => k.note != null && !kept.has(k.note))); // an easier level leaves notes out
  for (const bar of bars) { bar.thinned = thinned; bar.printed = Object.fromEntries(hands.map((h) => [h, []])); bar.lead = { R: [], L: [] }; bar.view = {}; }
  for (const h of hands) {
    const staff = h === 'R' ? 0 : 1, mine = clefs.filter((c) => c[0] === staff).sort((a, b) => a[1] - b[1] || a[2] - b[2]); let now = staff ? 'F' : 'G';
    for (const bar of bars) {
      const long = bar.end - bar.start, list = [[0, now]];
      for (const [, , pos, c] of mine.filter((q) => q[1] === bar.i)) { if (pos < EPS) list[0][1] = c; else if (list.at(-1)[1] !== c) list.push([pos, c]); now = c; }
      const eighths = ottavas.filter(([s, b0, p0, b1, p1]) => s === staff && b0 <= bar.i && (bar.i < b1 || (bar.i === b1 && p1 > EPS))).map(([, b0, p0, b1, p1, o]) => ({ from: b0 === bar.i ? p0 : 0, to: b1 === bar.i ? Math.min(long, p1) : long, o }));
      bar.view[h] = { clefs: list, eighths };
    }
  }
  const drop = (k, item) => (thinned && k.note == null ? !item.keys.some((q) => q.note != null && kept.has(q.note)) : k.note != null && !kept.has(k.note));
  for (const q of items) {
    const h = q.staff ? 'L' : 'R', bar = bars[q.bar]; if (!bar || !hands.includes(h) || (q.rest && (q.hidden || thinned))) continue;
    const notes = (q.keys || []).filter((k) => !drop(k, q)).map((k) => ({ ...parse(k.written), n: kept.get(k.note) ?? { silent: true, start: bar.start + q.pos }, tied: !!k.tieEnd, more: !!k.tieStart }));
    if (!q.rest && !notes.length) continue;
    if (q.grace) { const over = q.pos > bar.end - bar.start - EPS && bars[q.bar + 1]; (over ? bars[q.bar + 1] : bar).lead[h].push(...notes.map((n) => ({ ...n, at: over ? 0 : q.pos, order: q }))); continue; }
    const base = 4 / q.type, dots = q.dots || 0, long = bar.end - bar.start, dur = (base * (2 - 0.5 ** dots) * (q.tuplet?.[1] || 1)) / (q.tuplet?.[0] || 1);
    const silent = !!q.rest && (q.whole || (q.pos < EPS && dur > long - EPS)); // a rest for the whole bar, in whatever way the source counts it
    bar.printed[h].push({ start: silent ? 0 : q.pos, end: silent ? long : q.pos + dur, base: silent ? 4 : base, dots: silent ? 0 : dots, tup: silent ? undefined : q.tuplet?.[0], per: q.tuplet?.[1], rest: !!q.rest, whole: silent, hand: h, voice: q.voice, wants: q.stem, notes });
  }
  // More than one voice in a bar: the first has its stems up, the second down.
  for (const bar of bars) for (const h of hands) {
    const list = bar.printed[h].sort((a, b) => a.start - b.start), voices = [...new Set(list.filter((e) => !e.rest).map((e) => e.voice))].sort((a, b) => a - b);
    for (const e of list) { const v = voices.indexOf(e.voice); e.voice = Math.max(0, v); e.dir = e.wants ? (e.wants === 'up' ? 1 : -1) : voices.length > 1 ? (v % 2 ? -1 : 1) : 0; }
  }
}

// ---------- note values ----------

const PLAIN = [8, 4, 2, 1, 0.5, 0.25, 0.125, 0.0625].flatMap((base) => [[base * 1.75, base, 2], [base * 1.5, base, 1], [base, base, 0]]);
const plain = (d) => PLAIN.find(([v]) => Math.abs(v - d) < v * 0.012);
const PARTS = { 3: 2, 5: 4, 7: 4, 9: 8, 10: 8, 11: 8, 13: 8 }; // three in the time of two, and so on
function valueOf(d) {
  const p = plain(d); if (p) return { base: p[1], dots: p[2] };
  for (const [n, m] of [[3, 2], [5, 4], [7, 4], [9, 8], [11, 8], [13, 8], [10, 8]]) { if (d > 2.7) break; const q = PLAIN.find(([v, , dots]) => dots < 2 && Math.abs(v - (d * n) / m) < (0.0012 * n) / m); if (q) return { base: q[1], dots: q[2], tup: n }; }
  return null;
}
// Lengths no single note has are written as several, cut where a beat starts.
function split(start, end, unit) {
  // Inside a triplet a length that looks plain is a dotted one: 1/3, 1/2 and 1/6 of a beat are an eighth, a dotted eighth and a sixteenth.
  const inside = (t) => Math.abs(t * 8 - Math.round(t * 8)) > 0.1 && Math.abs(t * 6 - Math.round(t * 6)) < 0.1, dotted = plain((end - start) * 1.5);
  if (inside(start) && inside(end) && plain(end - start) && dotted) return [{ start, end, base: dotted[1], dots: dotted[2], tup: 3 }];
  const v = valueOf(end - start); if (v) return [{ start, end, ...v }];
  const first = Math.ceil(start / unit - EPS) * unit, from = first > start + EPS ? first : start + unit;
  for (let cut = Math.floor(end / unit + EPS) * unit; cut > start + EPS; cut -= unit) if (cut < end - EPS && plain(cut - start) && valueOf(end - cut)) return [{ start, end: cut, ...valueOf(cut - start) }, { start: cut, end, ...valueOf(end - cut) }];
  if (from < end - EPS) return [...split(start, from, unit), ...split(from, end, unit)];
  const q = PLAIN.find(([p, , dots]) => !dots && p <= end - start + EPS) || PLAIN.at(-1);
  return [{ start, end, base: q[1], dots: 0, rough: true }];
}
const flagsOf = (base) => (base <= 0.0625 ? 4 : base <= 0.125 ? 3 : base <= 0.25 ? 2 : base <= 0.5 ? 1 : 0);

const perOf = (e) => e.per ?? PARTS[e.tup] ?? 2;
// The notes that stand under one number with e: the smallest stretch of time that they fill without a hole, first in their own voice,
// then together with the other staff. Where a part of the group is nowhere on the paper, what there is.
function countOf(e, mine, others, shift, counted) {
  const like = (q) => q.tup === e.tup && perOf(q) === perOf(e) && !counted.has(q), end = mine.find((q) => q.start > e.start + EPS && !q.tup && !q.rest)?.start ?? Infinity;
  const own = mine.filter((q) => like(q) && q.start < end - EPS), away = others.filter((q) => like(q) && (!q.rest || q.hand !== e.hand) && !own.includes(q)); let best = null;
  for (const [k, list] of [[0, own], [1, [...own, ...away]]]) for (const unit of [0.03125, 0.0625, 0.125, 0.25, 0.5, 1, 2]) {
    const size = unit * perOf(e); if (size < e.end - e.start - EPS || size > 8) continue;
    for (const from of new Set([e.start, Math.floor((e.start + shift) / size + EPS) * size - shift])) {
      const to = from + size, inside = list.filter((q) => q.start > from - EPS && q.start < to - EPS); if (!inside.includes(e) || inside.some((q) => q.end > to + EPS)) continue;
      let t = from, hole = 0; for (const q of inside.sort((a, b) => a.start - b.start)) { hole += Math.max(0, q.start - t - EPS); t = Math.max(t, q.end); } hole += Math.max(0, to - t - EPS);
      const cost = hole * 100 + k * 10 + (Math.abs((from + shift) / unit - Math.round((from + shift) / unit)) > EPS * 2 ? 15 : 0) + (unit < Math.min(...inside.map((q) => q.base)) - 1e-6 ? (inside.length > 1 ? 12 : 40) : 0) + size; if (!best || cost < best.cost - 1e-6) best = { cost, inside, from, to };
    }
  }
  const inside = best?.inside ?? [e];
  // Another voice that shares only some of these notes' places stands under the same number.
  if (best) for (const v of new Set(others.filter((q) => q.hand === e.hand && q.voice !== e.voice).map((q) => q.voice))) {
    const same = others.filter((q) => q.hand === e.hand && q.voice === v && like(q) && q.start > best.from - EPS && q.end < best.to + EPS && !inside.includes(q)), long = same.reduce((a, q) => a + q.end - q.start, 0);
    if (long && long < best.to - best.from - EPS) inside.push(...same.filter((q) => !q.rest));
  }
  // What the other staff plays while this one rests belongs to the group too.
  for (const q of away) if (!q.rest && !inside.includes(q) && inside.some((o) => o.rest && q.start > o.start - EPS && q.end < o.end + EPS) && !away.some((o) => o.rest && o.hand === q.hand && o.start < best.to - EPS && o.end > best.from + EPS)) inside.push(q);
  return { part: inside.filter((q) => own.includes(q)), away: inside.filter((q) => !own.includes(q)) };
}

// ---------- one bar ----------

function layBar(bar, hands, before, source) {
  const long = bar.end - bar.start, { unit } = bar.meter, full = bar.full ?? +bar.meter.length, shift = !before && long < full - EPS ? full - long : 0; // an upbeat is counted from its end
  const beam = bar.meter.top === 4 && bar.meter.under === 4 ? 2 : unit, signs = keySigns(bar.key), all = [];
  bar.parts = []; bar.reach = {};
  for (const h of hands) {
    const view = bar.view[h], place = (white, t) => white - CLEFS[view.clefs.findLast(([at]) => at <= t + EPS)[1]].base - 7 * (view.eighths.find((q) => q.from <= t + EPS && t < q.to - EPS)?.o || 0), list = bar[h].map((x) => ({ ...x, p: place(x.white, x.start), hand: h }));
    // Notes that start and end together make one chord.
    const chords = [];
    for (const x of list.sort((a, b) => a.start - b.start || b.end - a.end || a.p - b.p)) {
      const c = chords.find((q) => Math.abs(q.start - x.start) < EPS && Math.abs(q.end - x.end) < EPS && !q.notes.some((n) => n.p === x.p && n.sign !== x.sign)); // A and A flat together stand side by side
      if (c) { if (!c.notes.some((n) => n.p === x.p && n.sign === x.sign)) c.notes.push(x); else c.notes.find((n) => n.p === x.p).twins = [...(c.notes.find((n) => n.p === x.p).twins || []), x.n]; } else chords.push({ start: x.start, end: x.end, notes: [x], hand: h });
    }
    // Chords that sound across each other are written as voices: the upper with stems up, the lower with stems down.
    const mean = (c) => c.notes.reduce((s, n) => s + n.p, 0) / c.notes.length, free = [];
    for (const c of chords) {
      const across = chords.filter((q) => q !== c && q.start < c.end - EPS && q.end > c.start + EPS);
      const higher = across.filter((q) => mean(q) < mean(c) || (mean(q) === mean(c) && chords.indexOf(q) > chords.indexOf(c))).length;
      let v = !across.length || higher * 2 >= across.length ? 0 : 1;
      if ((free[v] ?? 0) > c.start + EPS && (free[1 - v] ?? 0) <= c.start + EPS) v = 1 - v; else while ((free[v] ?? 0) > c.start + EPS) v += 2;
      free[v] = c.end; c.voice = v; c.dir = across.length ? (v % 2 ? -1 : 1) : 0;
    }
    const events = (bar.printed?.[h] || []).map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n, p: place(n.white, e.start) })) }));
    for (const c of chords) { const pieces = split(c.start + shift, c.end + shift, unit); pieces.forEach((q, i) => events.push({ ...q, start: q.start - shift, end: q.end - shift, hand: h, voice: c.voice, dir: c.dir, tied: i > 0, notes: c.notes.map((n) => ({ ...n, tied: n.tied || i > 0, more: i < pieces.length - 1 || n.more })) })); }
    // A rest says that the hand is silent, so there is none while another voice sounds.
    let t = 0; const rests = [];
    if (!bar.printed || bar.thinned) for (const c of [...chords, ...events, { start: long, end: long }].sort((a, b) => a.start - b.start)) { if (c.start > t + 0.06) rests.push([t, c.start]); t = Math.max(t, c.end); }
    if (rests.length === 1 && rests[0][0] < EPS && rests[0][1] > long - EPS) events.push({ start: 0, end: long, base: 4, dots: 0, rest: true, whole: true, hand: h, voice: 0, notes: [] });
    else for (const [a, b] of rests) for (let s = a + shift; s < b + shift - 0.03;) {
      // After the notes left of a quintuplet and the like, rests of the same kind fill the group up.
      const past = events.find((q) => q.tup && q.tup % 3 && !q.rest && Math.abs(q.end - (s - shift)) < EPS), step = past && (past.base * perOf(past)) / past.tup;
      if (past) {
        let k = 0; for (const n of [0.5, ...Array(past.tup).keys()].filter(Boolean)) { const t = s + n * step; if (t > b + shift + EPS) break; if (Math.abs(t - b - shift) < EPS || Math.abs(t * 4 - Math.round(t * 4)) < EPS) { k = n; break; } }
        for (const n of [4, 2, 1, 0.5]) while (k >= n) { events.push({ start: s - shift, end: s + n * step - shift, base: past.base * n, dots: 0, tup: past.tup, per: past.per, rest: true, hand: h, voice: past.voice, notes: [] }); s += n * step; k -= n; if (!k) s = Math.abs(s - b - shift) < EPS ? b + shift : Math.round(s * 4) / 4; }
        if (Math.abs(s - a - shift) > EPS) continue;
      }
      const next = Math.ceil(s / unit - EPS) * unit, off = next > s + EPS; let e = off ? Math.min(b + shift, next) : Math.min(b + shift, s + unit);
      if (!off && unit === 1 && Math.abs(s % 2) < EPS && s + 2 <= b + shift + EPS) e = s + 2;
      if (!valueOf(e - s)) for (const step of [1, 0.5, 0.25, 0.125]) { const cut = Math.floor(s / step + 1 + EPS) * step; if (cut < e - EPS && valueOf(cut - s)) { e = cut; break; } } // up to the next beat first, then on from there
      for (const q of split(s, e, unit)) events.push({ ...q, start: q.start - shift, end: q.end - shift, rest: true, hand: h, voice: 0, notes: [] });
      s = e;
    }
    // Some sources stretch or shrink single notes (a quarter that lasts half a beat). What stands alone and has a plain length is written plainly.
    if (bar.printed) for (const e of events) if (e.tup) {
      const real = plain(e.end - e.start); if (!real) continue;
      const mine = events.filter((q) => q.voice === e.voice || (q.rest && q.tup)).sort((a, b) => a.start - b.start), { part, away } = countOf(e, mine, [...events.filter((q) => q.voice !== e.voice), ...hands.filter((o) => o !== h).flatMap((o) => bar.printed[o])], shift, new Set());
      if (part.length + away.length === 1 || (e.dots && e.end - e.start > 1 - EPS && Math.abs((e.start + shift) * 2 - Math.round((e.start + shift) * 2)) < EPS) || Math.abs(Math.log2(e.tup / perOf(e)) % 1) < 1e-6) Object.assign(e, { base: real[1], dots: real[2], tup: undefined, per: undefined });
    }
    // At an easier level a lower voice can come in after the beat: a rest shows what it waits for.
    if (bar.thinned) for (const e of events.filter((q) => !q.rest && !q.tup && q.voice > 0)) {
      const from = Math.floor(e.start + shift + EPS) - shift, wait = e.start - from; if (wait < 0.1 || from < -EPS || !valueOf(wait) || valueOf(wait).tup) continue;
      if (!events.some((q) => q.voice === e.voice && q !== e && q.start < e.start - EPS && q.end > from + EPS) && events.some((q) => q.voice !== e.voice && !q.rest && q.start < e.start - EPS && q.end > from + EPS)) events.push({ start: from, end: e.start, ...valueOf(wait), rest: true, hand: h, voice: e.voice, notes: [] });
    }
    // A triplet with a silent part shows that part as a rest: a third of a beat alone cannot be read.
    if (!bar.printed || bar.thinned) for (const e of events.filter((q) => q.tup && !q.rest)) {
      const s = e.start + shift, whole = e.tup === 3 ? (e.base >= 1 ? e.base : e.base * 2) : e.base * PARTS[e.tup], size = [whole, whole * 2].find((l) => e.end + shift <= (Math.floor(s / l + EPS) + 1) * l + EPS); if (!size) continue;
      const from = Math.floor(s / size + EPS) * size - shift, to = from + size; let t = from; if (from < -EPS || to > long + EPS) continue;
      const mine = events.filter((q) => (q.voice === e.voice || (q.rest && q.tup === e.tup)) && q.start < to - EPS && q.end > from + EPS).sort((a, b) => a.start - b.start), holes = [];
      for (const q of [...mine, { start: to, end: to }]) { if (q.start > t + EPS) holes.push([t, q.start]); t = Math.max(t, q.end); }
      const rests = holes.map(([a, b]) => ({ start: a, end: b, ...valueOf(b - a) })).map((q) => (q.tup && q.tup !== e.tup && Math.abs(PARTS[q.tup] / q.tup - perOf(e) / e.tup) < 1e-6 ? { ...q, tup: e.tup, per: e.per } : q)); if (rests.every((q) => q.tup === e.tup)) for (const q of rests) events.push({ ...q, rest: true, hand: h, voice: e.voice, notes: [] });
    }
    // A rest between the notes of a sextuplet is counted like them, not as a triplet of its own.
    for (const q of events) if (q.rest && q.tup) {
      const by = events.filter((e) => e.tup && !e.rest && e.voice === q.voice && (Math.abs(e.start - q.end) < EPS || Math.abs(e.end - q.start) < EPS));
      if (by.length && by.every((e) => e.tup !== q.tup && Math.abs(perOf(e) / e.tup - perOf(q) / q.tup) < 1e-6)) { q.tup = by[0].tup; q.per = by[0].per; }
    }
    // Where a slower melody note sits on top of a beamed group with its stem the same way, that beat of the group turns its stems down.
    for (const q of events) {
      if (q.rest || flagsOf(q.base) || q.dir <= 0) continue;
      const under = events.find((e) => !e.rest && flagsOf(e.base) && e.dir > 0 && e.voice !== q.voice && Math.abs(e.start - q.start) < EPS && Math.max(...e.notes.map((n) => n.p)) <= Math.max(...q.notes.map((n) => n.p)) && Math.max(...e.notes.map((n) => n.p)) >= Math.min(...q.notes.map((n) => n.p))); if (!under) continue;
      const k = Math.floor(under.start + shift + EPS); for (const e of events) if (e.voice === under.voice && Math.floor(e.start + shift + EPS) === k) e.dir = -1;
    }
    // Two voices that start together with different lengths and their stems the same way would hide each other's flags and beams: for that
    // beat the higher one turns up and the lower one down.
    for (const a of events) for (const b of events) {
      if (a.rest || b.rest || a.voice >= b.voice || a.dir !== b.dir || Math.abs(a.start - b.start) > EPS || (a.base === b.base && a.dots === b.dots && a.tup === b.tup) || a.base >= 4 || b.base >= 4) continue;
      const k = Math.floor(a.start + shift + EPS), beatOf = (v) => events.filter((q) => !q.rest && q.voice === v && Math.floor(q.start + shift + EPS) === k), here = events.filter((q) => !q.rest && Math.floor(q.start + shift + EPS) === k), high = (v) => { const l = beatOf(v).flatMap((q) => q.notes.map((n) => n.p)); return l.reduce((x, y) => x + y, 0) / l.length; };
      if (new Set(here.map((q) => q.voice)).size > 2) continue;
      const up = high(a.voice) >= high(b.voice) ? a.voice : b.voice; for (const q of here) q.dir = q.voice === up ? 1 : -1;
    }
    // Accidentals hold until the end of the bar. After a new clef or an 8va line the sign is written again wherever the line or the
    // pitch alone would say something else.
    const lines = new Map(), pitches = new Map();
    const graces = (bar.lead?.[h] || []).map((g) => ({ ...g, p: place(g.white, g.at) }));
    for (const [t, x] of [...graces.map((g, i) => [g.at - EPS + i * 1e-4, g]), ...events.flatMap((e) => e.notes.map((n) => [e.start, n]))].sort((a, b) => a[0] - b[0] || a[1].p - b[1].p)) {
      const line = `${view.clefs.findLast(([a]) => a <= t + EPS + 0.001)?.[1] ?? view.clefs[0][1]},${x.p}`, says = [lines.has(line) ? lines.get(line) : signs[x.letter], pitches.has(x.white) ? pitches.get(x.white) : signs[x.letter]];
      if (x.tied) { if (signs[x.letter] !== x.sign) { if (!lines.has(line)) lines.set(line, null); if (!pitches.has(x.white)) pitches.set(x.white, null); } continue; }
      if (says.some((v) => v !== x.sign)) x.acc = x.sign;
      lines.set(line, x.sign); pitches.set(x.white, x.sign);
    }
    // Notes under one beam: next to each other in one voice, inside one group of beats.
    const groups = [];
    for (const v of new Set(events.map((e) => e.voice))) {
      let g = null;
      const mine = events.filter((e) => e.voice === v).sort((a, b) => a.start - b.start);
      const eighths = (k) => mine.every((e) => Math.floor((e.start + shift) / beam + EPS) !== k || (e.base === 0.5 && !e.tup && !e.dots) || e.base >= 1);
      for (const e of mine) {
        const s = e.start + shift, big = Math.floor(s / beam + EPS), size = beam > unit && !eighths(big) ? unit : beam, k = `${size},${Math.floor(s / size + EPS)},${e.dir}`;
        if (e.rest || !flagsOf(e.base)) { g = null; if (!e.rest) groups.push([e]); continue; }
        if (g && g.k === k && Math.abs(g.list.at(-1).end - e.start) < EPS) g.list.push(e); else { g = { k, list: [e] }; groups.push(g.list); }
      }
    }
    for (const list of groups) {
      const ps = list.flatMap((e) => e.notes.map((n) => n.p)), dir = list.find((e) => e.dir)?.dir || (Math.max(...ps) - 4 > 4 - Math.min(...ps) || (Math.max(...ps) + Math.min(...ps) === 8) ? -1 : 1);
      for (const e of list) e.dirs = dir;
    }
    all.push(...events); bar.parts.push({ h, events, graces, groups });
  }

  bar.rough = bar.parts.some(({ events }) => events.some((e) => e.rough || (!e.whole && e.end > long + EPS)));

  // Columns: everything that starts together stands under each other.
  const columns = [];
  for (const t of [...all.filter((e) => !e.whole).map((e) => e.start), ...bar.parts.flatMap((q) => q.graces.map((g) => g.at)), ...hands.flatMap((h) => bar.view[h].clefs.slice(1).map((c) => c[0]).filter((t) => t > Math.max(0, ...all.filter((e) => !e.whole).map((e) => e.start)) + EPS)), 0].sort((a, b) => a - b)) if (!columns.length || t > columns.at(-1).t + EPS) columns.push({ t, left: 0, right: 0.6 });
  for (const h of hands) for (const [t, c] of bar.view[h].clefs.slice(1)) { let col = columns.find((q) => q.t > t - EPS); if (col && !col.clefs) col.clefs = []; col?.clefs.push([h, c]); }
  const at = (t) => columns.findLast((c) => c.t <= t + EPS);
  for (const { events, graces } of bar.parts) {
    for (const c of columns) {
      const here = events.filter((e) => !e.whole && Math.abs(e.start - c.t) < EPS).sort((a, b) => a.voice - b.voice), staff = here.flatMap((e) => e.notes);
      const lead = graces.filter((g) => Math.abs(g.at - c.t) < EPS); let left = 0;
      for (const e of here) {
        const w = e.base >= 4 ? WHOLE : HEAD; e.x ??= 0;
        if (e.rest) { c.right = Math.max(c.right, 1.3 + e.dots * 0.6); left = Math.max(left, 0.1); continue; }
        // The voice below moves aside when its notes touch those above.
        const over = here.filter((q) => q !== e && !q.rest && ((q.dir > 0 && e.dir < 0) || (q.dir === e.dir && q.voice < e.voice))), apart = (a, b, q) => Math.abs(a.p - b.p) === 1 || (a.p === b.p && ((q.base >= 2) !== (e.base >= 2) || (q.dir === e.dir && (q.base !== e.base || q.dots !== e.dots || q.tup !== e.tup)) || a.sign !== b.sign)) || (q.dir !== e.dir && a.p < b.p);
        const beside = over.filter((q) => (q.dir === e.dir && e.dir && q.base < 4 && e.base < 4 && (q.base !== e.base || q.dots !== e.dots || q.tup !== e.tup)) || q.notes.some((a) => e.notes.some((b) => apart(a, b, q)))); if (beside.length) {
          const aside = Math.max(...beside.map((q) => q.x || 0)) + 1.5, [q] = beside, signed = (v) => v.notes.some((n) => n.acc !== undefined);
          if (beside.length === 1 && q.dir === e.dir && !q.x && signed(e) && !signed(q)) q.x = aside; else e.x = aside; // the note with a sign stays next to it
          const clash = e.notes.filter((b) => b.acc !== undefined && beside.some((q) => q.notes.some((a) => a.p === b.p && a.sign !== b.sign))); if (clash.length && e.x) { e.x += 0.25 + Math.max(...clash.map((n) => SIGN_WIDTH[n.acc])); for (const n of clash) n.ax = e.x - 0.15 - SIGN_WIDTH[n.acc]; }
        }
      }
      for (const e of here) if (!e.rest) { const w = e.base >= 4 ? WHOLE : HEAD;
        c.right = Math.max(c.right, e.x + w + (e.dots ? 0.3 + e.dots * 0.55 : 0) + (flagsOf(e.base) ? (e.dir >= 0 ? 0.8 : 0.3) : 0));
      }
      // Accidentals in as many columns as they need, from the top down.
      const rows = [];
      for (const n of staff.filter((n) => n.acc !== undefined && n.ax === undefined).sort((a, b) => b.p - a.p)) { let k = 0; while (rows[k] !== undefined && rows[k] - n.p < 6) k++; rows[k] = n.p; n.col = k; }
      const second = here.some((e) => e.notes.some((a) => e.notes.some((b) => b.p - a.p === 1))) ? 1.1 : 0;
      for (const n of staff) if (n.acc !== undefined && n.ax === undefined) { n.ax = -(0.25 + n.col * 1.05 + SIGN_WIDTH[n.acc]) - (here.some((e) => e.dirs < 0) ? second : 0); left = Math.max(left, -n.ax); }
      left = Math.max(left, second && here.some((e) => e.dirs < 0) ? 1.2 : 0);
      // Grace notes come before all that.
      let gx = left + 0.5; for (const g of [...lead].reverse()) { if (g !== lead.at(-1) && (g.order ? g.order === lead[lead.indexOf(g) + 1].order : Math.abs(g.n.start - lead[lead.indexOf(g) + 1].n.start) < 0.001 && Math.abs(g.p - lead[lead.indexOf(g) + 1].p) > 1)) { g.gx = lead[lead.indexOf(g) + 1].gx; continue; } gx += 0.95; g.gx = -gx; if (g.acc !== undefined) gx += SIGN_WIDTH[g.acc] * 0.65 + 0.1; }
      c.left = Math.max(c.left, lead.length ? gx + 0.1 : left);
    }
  }
  for (const c of columns) if (c.clefs) { c.clefAt = c.left + 2.3; c.left += 2.5; }
  bar.head = 0; bar.signs = [];
  if (bar.newKey !== null) { const count = Math.abs(bar.key) + (Math.sign(bar.newKey) !== Math.sign(bar.key) || !bar.key ? Math.abs(bar.newKey) : 0); bar.signs.push(['key', 0.7]); bar.head += 0.7 + count; }
  if (bar.newMeter && !source.addedBars) { bar.signs.push(['meter', bar.head + 0.8]); bar.head += 2.6 + (bar.newMeter.top > 9 ? 1.2 : 0); }
  const room = (d) => 4.1 * Math.max(0.06, d) ** 0.62;
  let x = bar.head + 1 + columns[0].left; columns[0].x = x;
  columns.forEach((c, i) => { const d = (columns[i + 1]?.t ?? long) - c.t, n = columns[i + 1]; x += Math.max(room(d), c.right + (n ? n.left + 0.35 : 0.9)); if (n) n.x = x; });
  bar.columns = columns; bar.width = x;

  bar.items = columns.flatMap((c) => (c.clefs || []).map(([h, k]) => ({ t: 'glyph', h, c: CLEFS[k].glyph, x: c.x - c.clefAt, y: CLEFS[k].on, s: 0.7, all: [] }))); bar.eighths = [];
  let id = 0; // each note or chord has a number, so that sheet/check.js can read the drawing back
  for (const { events } of bar.parts) for (const e of events) { e.id = id++; e.X = e.whole ? (bar.head + bar.width) / 2 - 0.6 : at(e.start).x + (e.x || 0); }
  for (const { h, events, graces, groups } of bar.parts) {
    const out = bar.items, span = [0, 4], see = (a, b = a) => { span[0] = Math.min(span[0], a); span[1] = Math.max(span[1], b); }, Y = (p) => 4 - p / 2;
    const lines = (p, cx, w, n) => { for (let k = -2; k >= p; k -= 2) out.push({ t: 'line', h, x1: cx - 0.35, x2: cx + w + 0.35, y1: Y(k), y2: Y(k), w: 0.16, ledger: true, n }); for (let k = 10; k <= p; k += 2) out.push({ t: 'line', h, x1: cx - 0.35, x2: cx + w + 0.35, y1: Y(k), y2: Y(k), w: 0.16, ledger: true, n }); };
    for (const list of groups) {
      const dir = list[0].dirs;
      for (const e of list) {
        const w = e.base >= 4 ? WHOLE : HEAD, notes = e.notes.sort((a, b) => a.p - b.p); let last = null;
        for (const n of dir > 0 ? notes : [...notes].reverse()) { n.dx = last && Math.abs(last.p - n.p) === 1 && !last.dx ? dir * (w - 0.1) : 0; last = n; }
        const spots = new Set(); // two notes side by side on neighbouring lines and spaces: the lower dot goes below its line
        for (const n of [...notes].sort((a, b) => b.p - a.p)) { const y = n.p % 2 ? n.p : spots.has(n.p + 1) ? n.p - 1 : n.p + 1; n.dotted = !spots.has(y); n.dy = y; spots.add(y); }
        for (const n of notes) {
          const nx = e.X + n.dx; lines(n.p, nx, w, n.n);
          out.push({ t: 'head', h, c: G.heads[e.base] || G.black, x: nx, y: Y(n.p), w, n: n.n, twins: n.twins, tied: n.tied, open: e.base >= 2, ev: e.id }); see(Y(n.p) - 0.6, Y(n.p) + 0.6);
          if (n.acc !== undefined) { out.push({ t: 'glyph', h, c: G.sign[n.acc], x: at(e.start).x + n.ax, y: Y(n.p), n: n.n }); see(Y(n.p) - 1.6, Y(n.p) + 1.2); }
          if (n.dotted) for (let d = 0; d < e.dots; d++) out.push({ t: 'glyph', h, c: G.dot, x: e.X + Math.max(0, ...notes.map((q) => q.dx)) + w + 0.3 + d * 0.55, y: Y(n.dy), n: n.n, ev: e.id });
          if (n.more) { const held = events.filter((q) => q.start > e.end - EPS && q.notes.some((o) => o.tied && o.white === n.white)).sort((a, b) => a.start - b.start)[0], later = columns.find((c) => Math.abs(c.t - (held?.start ?? long)) < EPS); out.push({ t: 'tie', h, x1: nx + w * 0.75, x2: later ? later.x + (held?.x || 0) + 0.3 : bar.width + 1.4, y: Y(n.p), up: e.dir && events.some((q) => !q.rest && q.voice !== e.voice) ? e.dir > 0 : notes.length > 1 ? n !== notes[0] : dir < 0, n: n.n, ev: e.id }); }
        }
        e.low = Y(notes[0].p); e.high = Y(notes.at(-1).p); e.sx = dir > 0 ? e.X + w - 0.06 : e.X + 0.06;
      }
      if (list[0].base >= 4) continue;
      const tip = (e) => { const far = dir > 0 ? e.high - 3.4 : e.low + 3.4; return dir > 0 ? Math.min(far, 2) : Math.max(far, 2); };
      const own = (e) => e.notes.map((n) => n.n);
      if (list.length === 1) {
        const [e] = list, f = flagsOf(e.base), end = tip(e) - (f > 2 ? dir * (f - 2) * 0.7 : 0);
        out.push({ t: 'line', h, x1: e.sx, x2: e.sx, y1: dir > 0 ? e.low : e.high, y2: end, w: 0.13, all: own(e), ev: e.id }); see(end);
        if (f) out.push({ t: 'glyph', h, c: G.flag[f][dir > 0 ? 0 : 1], x: e.sx - 0.06, y: end, all: own(e), ev: e.id });
        continue;
      }
      const a = list[0], z = list.at(-1), deep = Math.max(...list.map((e) => flagsOf(e.base))), slope = Math.max(-0.22, Math.min(0.22, (tip(z) - tip(a)) / (z.sx - a.sx) * 0.6)), need = deep > 2 ? (deep - 2) * 0.75 : 0;
      const line = (x) => slope * (x - a.sx); let off = dir > 0 ? Infinity : -Infinity;
      for (const e of list) off = dir > 0 ? Math.min(off, tip(e) + 0.5 - need - line(e.sx)) : Math.max(off, tip(e) - 0.5 + need - line(e.sx));
      for (const e of list) { const y2 = off + line(e.sx); out.push({ t: 'line', h, x1: e.sx, x2: e.sx, y1: dir > 0 ? e.low : e.high, y2, w: 0.13, all: own(e), ev: e.id }); see(y2 - 0.3, y2 + 0.3); }
      const bar_ = (x1, x2, level) => { const y = off + dir * level * 0.75; out.push({ t: 'beam', h, x1, x2, y1: y + line(x1), y2: y + line(x2), dir, all: list.flatMap(own), evs: list.map((e) => e.id) }); };
      for (let level = 0; level < deep; level++) for (let i = 0; i < list.length; i++) {
        if (flagsOf(list[i].base) <= level) continue;
        let j = i; while (j + 1 < list.length && flagsOf(list[j + 1].base) > level) j++;
        if (j > i) bar_(list[i].sx - 0.06, list[j].sx + 0.06, level); else { const right = i === 0 || (i < list.length - 1 && Math.abs((list[i].start + shift) / (list[i].base * 2) % 1) < EPS); bar_(right ? list[i].sx - 0.06 : list[i].sx - 1.1, right ? list[i].sx + 1.1 : list[i].sx + 0.06, level); }
        i = j;
      }
      list.beamed = true; for (const e of list) { e.beam = list; e.tip = off + line(e.sx); }
    }
    for (const e of events) if (e.rest) {
      const b = Math.max(0.0625, Math.min(4, e.base)); let y = b === 4 ? 1 : 2;
      // Beside another voice the rest moves, by whole lines, until it is clear of its notes.
      const near = events.filter((q) => !q.rest && q.start < e.start + EPS && q.end > e.start + EPS && q.start > e.start - EPS).flatMap((q) => q.notes.map((n) => Y(n.p))), above = [0.4, 1, 1.8, 1.5, 1.2, 2, 2.5][Math.max(0, Math.round(2 - Math.log2(b)))] ?? 2;
      if (near.length) { const own = events.filter((q) => !q.rest && q.voice === e.voice).flatMap((q) => q.notes.map((n) => Y(n.p))), mid = (list) => list.reduce((a, b) => a + b, 0) / list.length, up = own.length ? mid(own) <= mid(near) : mid(near) >= 2, far = up ? Math.min(...near) : Math.max(...near); while (up ? y + above + 0.6 > far : y - above - 0.6 < far) y += up ? -1 : 1; see(y - 2, y + 2); }
      e.restY = y; out.push({ t: 'glyph', h, c: G.rest[b], x: e.X, y, rest: true, ev: e.id }); for (let d = 0; d < e.dots; d++) out.push({ t: 'glyph', h, c: G.dot, x: e.X + 1.35 + d * 0.5, y: y - 0.5, rest: true, ev: e.id });
    }
    // Triplets and the like: a number over the group, with a bracket when no beam holds it together.
    const counted = (bar.counted ??= new Set()), others = bar.parts.filter((q) => q.h !== h).flatMap((q) => q.events);
    const numbers = (last) => { for (const silent of [false, true]) for (const v of new Set(events.map((e) => e.voice))) { // groups with notes first, then what is left of rests
      const own = events.filter((e) => e.voice === v), mine = events.filter((e) => e.voice === v || (e.rest && e.tup && !own.some((q) => q.start < e.end - EPS && q.end > e.start + EPS))).sort((a, b) => a.start - b.start);
      for (const e of mine) {
        if (!e.tup || !!e.rest !== silent || counted.has(e)) continue;
        const { part, away } = countOf(e, mine, [...others, ...events.filter((q) => q.voice !== v)], shift, counted); if (away.length > part.length && !last) continue; // the staff with the greater part of the group carries the number
        if (part.length + away.length === 1) { // a rest inside a group, or a longer note that begins with one of its notes, shares its number
          if (!last) continue;
          const twin = events.find((q) => q !== e && !q.rest && q.tup === e.tup && perOf(q) === perOf(e) && Math.abs(q.start - e.start) < EPS && counted.has(q)), all = bar.parts.flatMap((q) => q.events), like = (id) => all.find((q) => q.id === id);
          const group = (e.rest ? bar.items.concat(out) : twin ? out : []).find((q) => q.t === 'count' && q.n === e.tup && q.m === perOf(e) && (e.rest ? Math.min(...q.evs.map((i) => like(i).start)) < e.start + EPS && Math.max(...q.evs.map((i) => like(i).end)) > e.end - EPS : q.evs.includes(twin.id)));
          if (group) { group.evs.push(e.id); counted.add(e); continue; }
        }
        for (const q of [...part, ...away]) counted.add(q);
        const notes = part.filter((q) => !q.rest);
        const dir = notes[0]?.dirs ?? 1, held = notes[0]?.beam && notes.every((q) => q.beam === notes[0].beam) && notes.length === part.length, seen = [...part, ...away].map((q) => q.X), x1 = Math.min(...seen), x2 = Math.max(...seen) + HEAD;
        const y = dir > 0 ? Math.min(-0.4, ...notes.map((q) => (q.beam ? q.tip : q.high - 3.5))) - 1 : Math.max(4.4, ...notes.map((q) => (q.beam ? q.tip : q.low + 3.5))) + 1;
        out.push({ t: 'count', h, n: e.tup, m: perOf(e), x: (x1 + x2) / 2, y, x1, x2, open: !held || away.length > 0, dir, evs: [...part, ...away].map((q) => q.id) }); see(y - 0.7, y + 0.7);
      }
    } };
    numbers(false); (bar.later ??= []).push(() => numbers(true));
    // Small grace notes, their stems up and joined.
    for (const c of columns) {
      const mine = graces.filter((g) => Math.abs(g.at - c.t) < EPS); if (!mine.length) continue;
      const S = 0.66, w = HEAD * S, tip = Math.min(...mine.map((g) => Y(g.p))) - 2.4, xs = mine.map((g) => c.x + g.gx + w - 0.05), own = mine.map((g) => g.n);
      for (const g of mine) { const gx = c.x + g.gx; lines(g.p, gx, w, g.n); out.push({ t: 'head', h, c: G.black, x: gx, y: Y(g.p), w, s: S, n: g.n, grace: true }, { t: 'line', h, x1: gx + w - 0.05, x2: gx + w - 0.05, y1: Y(g.p), y2: tip, w: 0.1, all: [g.n] }); if (g.acc !== undefined) out.push({ t: 'glyph', h, s: S, c: G.sign[g.acc], x: gx - SIGN_WIDTH[g.acc] * S - 0.1, y: Y(g.p), n: g.n }); see(tip, Y(g.p) + 0.5); }
      const a = Math.min(...xs), z = Math.max(...xs);
      if (z - a < 0.1) out.push({ t: 'glyph', h, s: S, c: G.flag[1][0], x: a - 0.04, y: tip, all: own }, { t: 'line', h, x1: a - 0.6, x2: a + 0.75, y1: tip + 1.7, y2: tip + 0.6, w: 0.1, all: own });
      else for (const k of [0, 0.5]) out.push({ t: 'beam', h, x1: a - 0.05, x2: z + 0.05, y1: tip + k, y2: tip + k, dir: 1, thick: 0.32, all: own });
    }
    for (const q of bar.view[h].eighths) {
      const y = q.o > 0 ? Math.min(-1, span[0] - 0.6) : Math.max(5, span[1] + 0.6), next = columns.find((c) => c.t > q.to - EPS); see(y - 1.2, y + 1.2);
      const lead = graces.some((g) => Math.abs(g.at - q.from) < EPS) ? at(q.from).left : 0; bar.eighths.push({ h, up: q.o > 0, y, x1: q.from < EPS ? bar.head + 0.6 : at(q.from).x - 0.2 - lead, x2: q.to > long - EPS ? bar.width - 0.5 : next.x - next.left - 0.4, open: q.from < EPS, on: q.to > long - EPS });
    }
    bar.reach[h] = span;
  }
  for (const f of bar.later) f(); // groups that no staff has the greater part of
  delete bar.later; delete bar.counted;
}

// ---------- drawing ----------

// The colours of the paper. Every one of them reads at 4.5 to 1 or better on it.
export const PAPER = {}; // from css/app.css, see js/stage.js

// The space the staves need at one moment of the song: { up, gap, down, height }, in staff spaces.
function spaceAt(sheet, beat) {
  const { bars } = sheet, i = Math.max(0, bars.findLastIndex((b) => b.start <= beat)), a = bars[i].space, z = (bars[i + 1] || bars[i]).space, t = Math.min(1, Math.max(0, (beat - bars[i].start) / (bars[i].end - bars[i].start))), mix = (k) => a[k] + (z[k] - a[k]) * t * t * (3 - 2 * t);
  const up = mix('up'), gap = mix('gap'), down = mix('down');
  return { up, gap, down, height: up + down + gap + (sheet.hands.length > 1 ? 8 : 4) };
}

// The size of one staff space in pixels: what you want, or less where the music needs more height.
export const sizeAt = (sheet, height, want, beat) => Math.min(want, height / (spaceAt(sheet, beat).height + 4.4));

// box: { x, y, w, h } on the canvas. rows: 2 held upright. size: one staff space in pixels. beat: the moment under the fixed line.
// look(note): '' | 'good' | 'bad' | 'open' | 'dim'. wrong: [{ pitch, written, beat, hand }], keys pressed that are not in the song.
// inset: room on the left and right that the phone's rounded corners need, held sideways.
export function drawSheet(g, sheet, { x: X, y: Y0, w: W, h: H }, { size: s, beat, look = () => '', wrong = [], inset = 0, at = 0.3, colors = PAPER, bow = 0, rows = 1, goesOn = null }) {
  if (rows > 1) { // the paper goes on in a second line: what leaves it on the left comes in above on the right
    const h = H / rows, shared = { size: s, beat, look, wrong, inset, at, bow }, first = drawSheet(g, sheet, { x: X, y: Y0, w: W, h }, { ...shared, colors }); let from = first.edge;
    for (let k = 1; k < rows; k++) from = drawSheet(g, sheet, { x: X, y: Y0 + k * h, w: W, h }, { ...shared, wrong: [], colors: { ...colors, paper: colors.next }, goesOn: from }).edge;
    return first;
  }
  const follows = goesOn !== null;
  const C = colors, { hands, bars, head } = sheet, space = spaceAt(sheet, beat), top = { [hands[0]]: space.up, ...(hands.length > 1 ? { L: space.up + 4 + space.gap } : {}) }, headEnd = follows ? X - 9 * s : X + inset + (head + 0.9) * s, nowX = Math.max(headEnd + 3.2 * s, X + W * at), origin = follows ? X - goesOn * s : nowX - (xAt(sheet, beat) + HEAD / 2) * s;
  // A wrong key next to the wanted note needs a place of its own: the paper opens there.
  const from = xAt(sheet, beat), column = (wrong.length && !follows ? bars : []).flatMap((b) => b.columns.map((c) => ({ x: b.x + c.x, right: c.right, left: c.left }))), nowAt = column.findIndex((c) => Math.abs(c.x - from) < 0.3), crosses = follows ? [] : wrong.map((w) => placeWrong(w)), cut = nowAt < 0 ? Infinity : column[nowAt].x + column[nowAt].right + 0.1;
  let wide = 0; for (const c of crosses.filter((q) => q.near)) { c.at = wide + (c.sign ? SIGN_WIDTH[c.v.sign] : 0); wide = c.at + 1.6; } // two wrong keys lie side by side
  if (wide) wide += 0.8; const room = nowAt >= 0 && column[nowAt + 1] ? column[nowAt + 1].x - column[nowAt + 1].left - cut : Infinity, opened = wide ? Math.max(0, wide - room) : 0;
  const px = (x) => origin + (x + (x > cut ? opened : 0)) * s;
  const y0 = Y0 + (H - space.height * s) / 2, staffY = (h) => y0 + top[h] * s, first = hands[0], last = hands.at(-1);
  const glyph = (c, x, y, k = 1) => { g.font = `${4 * s * k}px "${C.font}"`; g.fillText(c, x, y); };
  const color = { '': C.ink, good: C.good, bad: C.bad, open: C.unsure, dim: C.dim };
  const looks = (list) => { const all = new Set(list.map(look)); return all.size === 1 ? [...all][0] : ''; };
  g.save(); g.beginPath(); g.roundRect(X, Y0, W, H, bow); g.clip();
  g.fillStyle = C.paper; g.fillRect(X, Y0, W, H);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineCap = 'butt'; g.lineJoin = 'round';
  // Where to play now.
  if (!follows) { g.fillStyle = C.now; g.globalAlpha = 0.42; g.beginPath(); g.roundRect(nowX - 1.15 * s, staffY(first) - 2.1 * s, 2.3 * s, staffY(last) - staffY(first) + 8.2 * s, 1.1 * s); g.fill(); g.globalAlpha = 1; }
  const right = px(sheet.width);
  const staffLines = (from, to) => { g.fillStyle = C.line; const thick = Math.max(1, 0.1 * s); for (const h of hands) for (let k = 0; k < 5; k++) g.fillRect(from, staffY(h) + k * s - thick / 2, to - from, thick); };
  staffLines(X, Math.min(X + W, right));
  const signs = new Map(), lane = (h) => (h === first ? y0 - 1.1 * s : y0 + space.height * s + 1.1 * s);
  const mark = (h, x, what) => { const k = `${h}${Math.round(x)}`; const now = signs.get(k); if (now && (now[2] === 'bad' || what === 'good')) return; signs.set(k, [h, x, what]); };
  let run = {};
  for (const bar of bars) {
    const bx = px(bar.x); if (bx + (bar.width + 4) * s < X) continue; if (bx > X + W) break;
    // Bar line, the end of the song with its thick one.
    const from = staffY(first), to = staffY(last) + 4 * s; g.fillStyle = C.ink;
    if (bar.i && sheet.added) { g.strokeStyle = C.line; g.lineWidth = Math.max(1, 0.12 * s); g.setLineDash([0.35 * s, 0.45 * s]); g.beginPath(); g.moveTo(bx, from); g.lineTo(bx, to); g.stroke(); g.setLineDash([]); } else if (bar.i) g.fillRect(bx - 0.08 * s, from, Math.max(1, 0.16 * s), to - from);
    if (bar.i === bars.length - 1) { const e = px(bar.x + bar.width); g.fillRect(e - 0.5 * s, from, 0.5 * s, to - from); g.fillRect(e - 1 * s, from, Math.max(1, 0.16 * s), to - from); }
    for (const [what, sx] of bar.signs) for (const h of hands) {
      const clef = bar.clef[h], x = bx + sx * s;
      if (what === 'key') drawKey(x, h, clef, bar.key, bar.newKey);
      else { const m = bar.newMeter, put = (n, y) => { const t = String(n), wide = t.length * 1.75; [...t].forEach((d, i) => glyph(String.fromCharCode(G.digit + +d), x + (0.4 + i * 1.75 + (m.top > 9 && t.length === 1 ? 0.85 : 0)) * s, y)); }; put(m.top, staffY(h) + s); put(m.under, staffY(h) + 3 * s); }
    }
    // A new clef stands small before the bar line.
    const next = bars[bar.i + 1];
    if (next) for (const h of hands) if (next.clef[h] !== bar.clefEnd[h]) { const c = CLEFS[next.clef[h]]; g.fillStyle = C.ink; glyph(c.glyph, bx + (bar.width - 2) * s, staffY(h) + c.on * s, 0.7); }
    for (const q of bar.eighths) {
      const y = staffY(q.h) + q.y * s, joined = (b, side) => b?.eighths.some((o) => o.h === q.h && o.up === q.up && o[side]), begins = !(q.open && joined(bars[bar.i - 1], 'on')), x1 = bx + q.x1 * s; g.fillStyle = C.ink;
      if (begins) glyph(q.up ? G.up8 : G.down8, x1, y + 0.6 * s, 0.75);
      g.strokeStyle = C.ink; g.lineWidth = Math.max(1, 0.1 * s); g.setLineDash([0.6 * s, 0.5 * s]); g.beginPath(); g.moveTo(x1 + (begins ? 3 * s : -0.6 * s), y); g.lineTo(q.on && joined(next, 'open') ? bx + bar.width * s : bx + q.x2 * s, y); g.stroke(); g.setLineDash([]);
    }
    for (const q of bar.items) {
      const x = px(bar.x + (q.x ?? q.x1)), end = q.x2 === undefined ? x : px(bar.x + q.x2), y = staffY(q.h);
      // Whole notes and their parts fade before they reach the clef, so that no half of one is left.
      const seen = follows ? 1 : Math.min(1, Math.max(0, ((q.t === 'beam' || q.t === 'tie' || q.t === 'count' ? end : x) - headEnd - 0.2 * s) / (1.8 * s))); if (!seen) continue; g.globalAlpha = seen;
      if (q.t === 'head') {
        const l = look(q.n); g.fillStyle = color[l]; const hy = y + q.y * s;
        if (l === 'open') { // nobody knows: an empty head with a dashed edge, never the colour of right or wrong
          g.fillStyle = C.paper; g.beginPath(); g.ellipse(x + (q.w * s) / 2, hy, q.w * 0.62 * s, 0.56 * s * (q.s || 1), 0, 0, 7); g.fill();
          g.strokeStyle = C.unsure; g.lineWidth = Math.max(1.3, 0.16 * s); g.setLineDash([0.36 * s, 0.24 * s]); g.stroke(); g.setLineDash([]);
        } else glyph(q.c, x, hy, q.s);
        if (!q.grace && !q.tied && l && l !== 'dim') seen > 0.9 && mark(q.h, x + (q.w * s) / 2, l);
        continue;
      }
      g.fillStyle = color[q.rest ? '' : q.n ? look(q.n) : q.all ? looks(q.all) : ''];
      if (q.t === 'glyph') glyph(q.c, x, y + q.y * s, q.s);
      else if (q.t === 'line') { g.strokeStyle = q.ledger ? C.ledger : g.fillStyle; g.lineWidth = Math.max(1, q.w * s); g.beginPath(); g.moveTo(x, y + q.y1 * s); g.lineTo(end, y + q.y2 * s); g.stroke(); }
      else if (q.t === 'beam') { const d = (q.thick || 0.5) * s * q.dir, x2 = end; g.beginPath(); g.moveTo(x, y + q.y1 * s); g.lineTo(x2, y + q.y2 * s); g.lineTo(x2, y + q.y2 * s + d); g.lineTo(x, y + q.y1 * s + d); g.fill(); }
      else if (q.t === 'tie') { const d = q.up ? -1 : 1, x2 = end, ty = y + (q.y + d * 0.5) * s, bend = Math.min(1.2, 0.5 + (x2 - x) / s * 0.06) * s * d, m = (x + x2) / 2; g.beginPath(); g.moveTo(x, ty); g.quadraticCurveTo(m, ty + bend * 1.6, x2, ty); g.quadraticCurveTo(m, ty + bend * 1.6 - d * 0.36 * s, x, ty); g.fill(); }
      else if (q.t === 'count') {
        const x1 = px(bar.x + q.x1), t = String(q.n), cx = (x1 + end) / 2, cy = y + q.y * s; g.fillStyle = C.ink; [...t].forEach((d, i) => glyph(String.fromCharCode(G.small + +d), cx + (i - t.length / 2) * 0.95 * s, cy + 0.45 * s, 0.8));
        if (q.open) { g.strokeStyle = C.ink; g.lineWidth = Math.max(1, 0.1 * s); const d = q.dir * 0.6 * s, b = end; for (const [p, r] of [[x1, cx - (0.45 + 0.45 * t.length) * s], [b, cx + (0.45 + 0.45 * t.length) * s]]) { g.beginPath(); g.moveTo(p, cy + d); g.lineTo(p, cy); if ((r - p) * (cx - p) > 0) g.lineTo(r, cy); g.stroke(); } }
      }
    }
      g.globalAlpha = 1;
  }
  // A wrong key lies where it was played, as a cross, its sign right before it.
  for (const c of crosses) {
    const { h, p, sign } = c, y = staffY(h) + (4 - p / 2) * s, x = c.near ? origin + (cut + 0.35 + c.at) * s : nowX - (HEAD / 2) * s, now = nowX;
    mark(h, now, 'bad'); if (p < -10 || p > 18) continue;
    g.strokeStyle = C.ledger; g.lineWidth = Math.max(1, 0.16 * s); for (const k of [-2, -4, -6, -8, -10].filter((k) => k >= p).concat([10, 12, 14, 16, 18].filter((k) => k <= p))) { g.beginPath(); g.moveTo(x - 0.35 * s, staffY(h) + (4 - k / 2) * s); g.lineTo(x + 1.5 * s, staffY(h) + (4 - k / 2) * s); g.stroke(); }
    g.fillStyle = C.bad; glyph(G.x, x, y, 1.15); if (sign) glyph(G.sign[c.v.sign], x - (SIGN_WIDTH[c.v.sign] * 0.9 + 0.12) * s, y, 0.9);
  }
  // One sign for each hand and moment, in a lane of its own above and below the staves, so that it never covers a note.
  const r = Math.max(8, 0.82 * s);
  const placed = [...signs.values()].filter(([, x]) => x >= headEnd - s), telling = placed.filter((q) => q[2] !== 'good'), shown = [...telling];
  for (const q of placed.filter((v) => v[2] === 'good').sort((a, b) => a[1] - b[1])) if (!shown.some((o) => o[0] === q[0] && Math.abs(o[1] - q[1]) < 2.3 * r)) shown.push(q); // in fast places the green heads are enough
  for (const [h, x, what] of shown) {
    const y = lane(h); g.lineWidth = Math.max(2, r * 0.26); g.lineCap = 'round';
    if (what === 'open') { g.strokeStyle = C.unsure; g.fillStyle = C.unsure; g.setLineDash([3.2, 2.6]); g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.setLineDash([]); g.font = `800 ${r * 1.5}px ${C.words}`; g.textAlign = 'center'; g.fillText('?', x, y + r * 0.53); g.textAlign = 'left'; continue; }
    g.fillStyle = what === 'good' ? C.good : C.bad; g.beginPath(); if (what === 'good') g.arc(x, y, r, 0, 7); else g.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.35); g.fill();
    g.strokeStyle = C.paper; g.beginPath(); const k = r * 0.42;
    if (what === 'good') { g.moveTo(x - k * 1.1, y + k * 0.1); g.lineTo(x - k * 0.25, y + k); g.lineTo(x + k * 1.2, y - k * 0.85); } else { g.moveTo(x - k, y - k); g.lineTo(x + k, y + k); g.moveTo(x + k, y - k); g.lineTo(x - k, y + k); } g.stroke();
  }
  g.lineCap = 'butt';
  if (follows) { g.restore(); return { edge: goesOn + W / s }; }
  // Clef and key signature stay at the left edge, on paper of their own.
  const here = bars.findLast((b) => origin + b.x * s <= headEnd) || bars[0], start = X + inset + 0.9 * s;
  g.fillStyle = C.paper; g.fillRect(X, Y0, headEnd - X - 0.6 * s, H);
  const fade = g.createLinearGradient(headEnd - 0.6 * s, 0, headEnd + 0.7 * s, 0); fade.addColorStop(0, C.paper); fade.addColorStop(1, `${C.paper}00`); g.fillStyle = fade; g.fillRect(headEnd - 0.6 * s, Y0, 1.3 * s, H);
  staffLines(start, headEnd + 0.7 * s);
  g.fillStyle = C.ink; g.fillRect(start, staffY(first), Math.max(1, 0.16 * s), staffY(last) - staffY(first) + 4 * s);
  if (hands.length > 1) { const high = (staffY('L') + 4 * s - staffY('R')) / s / 4; g.save(); g.translate(start - 0.12 * s, staffY('L') + 4 * s); g.scale(1.35, high); g.textAlign = 'right'; glyph(G.brace, 0, 0); g.restore(); }
  for (const h of hands) { const past = bars[here.i - bars[0].i]?.columns.filter((q) => q.clefs && px(here.x + q.x - q.clefAt) <= headEnd - 0.5 * s).flatMap((q) => q.clefs.filter(([k]) => k === h)) || [], clef = past.at(-1)?.[1] || here.clef[h], c = CLEFS[clef]; g.fillStyle = C.ink; glyph(c.glyph, start + 0.45 * s, staffY(h) + c.on * s); drawKey(start + 3.45 * s, h, clef, here.key, null); }
  g.restore();
  return { edge: (X + W - origin) / s - (opened || 0), nowX, headEnd, top: staffY(first), bottom: staffY(last) + 4 * s, lanes: { [first]: lane(first), [last]: lane(last) } };

  function placeWrong(w) {
    const bar = bars.findLast((b) => b.start <= beat + EPS) || bars[0], v = spell(w.pitch, w.written, bar.key < 0), low = hands.length > 1 ? (w.hand ? w.hand === 'L' : w.pitch < 60) : hands[0] === 'L', h = low ? 'L' : 'R', t = beat - bar.start;
    const clef = bar.view[h].clefs.findLast(([q]) => q <= t + EPS)?.[1] || bar.clef[h], o = bar.view[h].eighths.find((q) => q.from <= t + EPS && t < q.to)?.o || 0, p = v.white - CLEFS[clef].base - 7 * o;
    const beside = bar.items.filter((q) => (q.t === 'head' || q.rest) && q.h === h && Math.abs(bar.x + q.x - xAt(sheet, beat)) < 1.4), sign = keySigns(bar.key)[v.letter] !== v.sign;
    return { h, p, v, sign, near: beside.some((q) => Math.abs(q.y - (4 - p / 2)) < (q.rest ? 2.2 : sign ? 2.6 : 1.3)) };
  }
  function drawKey(x, h, clef, key, old) {
    g.fillStyle = C.ink; const c = CLEFS[clef]; let at = x;
    const put = (list, count, sign, step, skip = 0) => { for (let i = skip; i < count; i++) { glyph(G.sign[sign], at, staffY(h) + (4 - list[i] / 2) * s); at += step * s; } };
    if (old && (Math.sign(old) !== Math.sign(key) || !key)) put(old > 0 ? c.sharps : c.flats, Math.abs(old), 0, 0.8);
    put(key > 0 ? c.sharps : c.flats, Math.abs(key), Math.sign(key), key > 0 ? 1 : 0.95);
  }
}
