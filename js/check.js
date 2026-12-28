// Reads a drawn sheet back as a player would and compares it with the song. It looks only at what is on the paper: heads and
// their lines, clefs, key signatures, signs, stems, flags, beams, dots, numbers, ties and rests, each at its place.
// A song goes on the sheet only if faults(engrave(song)) is empty.
const LETTER = [0, 2, 4, 5, 7, 9, 11], SIGN = { '\uE264': -2, '\uE260': -1, '\uE261': 0, '\uE262': 1, '\uE263': 2 }, CLEF = { '\uE050': 'G', '\uE062': 'F' }, BASE = { G: 30, F: 18 };
const HEAD = { '\uE0A0': 8, '\uE0A2': 4, '\uE0A3': 2, '\uE0A4': 1 }, FLAG = { '\uE240': 1, '\uE241': 1, '\uE242': 2, '\uE243': 2, '\uE244': 3, '\uE245': 3, '\uE246': 4, '\uE247': 4 };
const REST = { '\uE4E3': 4, '\uE4E4': 2, '\uE4E5': 1, '\uE4E6': 0.5, '\uE4E7': 0.25, '\uE4E8': 0.125, '\uE4E9': 0.0625 }, DOT = '\uE1E7', PER = { 3: 2, 5: 4, 6: 4, 7: 4, 9: 8, 10: 8, 11: 8, 13: 8 };
const SHARPS = [3, 0, 4, 1, 5, 2, 6], near = (a, b, e = 0.12) => Math.abs(a - b) < e;

export function faults(sheet) {
  const { song, bars, hands } = sheet, found = [], say = (bar, kind, text) => found.push({ bar: bar.i + 1, kind, text }), sum = new Map(), firsts = new Map(), end = bars.at(-1).end;
  let open = { R: [], L: [] };
  for (const bar of bars) {
    const long = bar.end - bar.start, key = Array(7).fill(0), pieces = {}, now = { R: [], L: [] }, bracket = bar.items.filter((q) => q.t === 'count');
    for (let i = 0; i < Math.abs(bar.key); i++) key[bar.key > 0 ? SHARPS[i] : SHARPS[6 - i]] = Math.sign(bar.key);
    for (const q of bracket) if (q.evs.length === 1) say(bar, 'count', `a ${q.n} over a single note`);
    const value = (ev, base, dots) => { const q = bracket.find((o) => o.evs.includes(ev)); return (base * (2 - 0.5 ** dots) * (q ? q.m ?? PER[q.n] : 1)) / (q?.n || 1); };
    for (const h of hands) {
      const mine = bar.items.filter((q) => q.h === h), small = mine.filter((q) => q.t === 'glyph' && CLEF[q.c]), signs = mine.filter((q) => q.t === 'glyph' && q.c in SIGN), held = new Map(), used = new Set(), taken = new Map();
      for (const q of mine.filter((o) => o.t === 'head').sort((a, b) => a.x - b.x || b.y - a.y)) {
        // The pitch: the line, the clef in force there, then the sign beside it, one before it on this line, or the key signature.
        const clef = CLEF[small.filter((c) => c.x < q.x).sort((a, b) => a.x - b.x).at(-1)?.c] || bar.clef[h], line = BASE[clef] + Math.round((4 - q.y) * 2), letter = ((line % 7) + 7) % 7, spot = `${clef}${line}`;
        const high = bar.eighths.find((e) => e.h === h && q.x > e.x1 - 0.5 && q.x < e.x2 + 0.1), octave = high ? (high.up ? 12 : -12) : 0;
        const sign = signs.filter((g) => near(g.y, q.y) && g.x < q.x && q.x - g.x < (q.grace ? 1.5 : 6) && !mine.some((o) => o.t === 'head' && near(o.y, q.y) && o.x > g.x && o.x < q.x - 0.05)).at(-1);
        // Two heads on one spot, one held and one struck: the tie belongs to the one whose stem goes the same way.
        const up = (ev) => { const o = mine.find((k) => k.t === 'line' && !k.ledger && k.ev === ev); return o ? o.y2 < o.y1 : null; }, twin = (z) => z.up !== null && up(q.ev) !== z.up && mine.some((o) => o !== q && o.t === 'head' && !o.grace && near(o.y, q.y) && near(o.x, q.x, 1.9) && up(o.ev) === z.up);
        const before = open[h].find((z) => z.at === line + (octave / 12) * 7 && q.x < bar.columns[0].x + 2 && !twin(z)) || now[h].find((z) => z.at === line + (octave / 12) * 7 && near(z.x2, q.x, 1.9) && !twin(z)), tied = sign || q.grace ? undefined : before; // a printed sign starts a new note
        if (tied) for (const list of [open[h], now[h]]) if (list.includes(tied)) list.splice(list.indexOf(tied), 1);
        if (sign) { held.set(spot, SIGN[sign.c]); used.add(sign); }
        const alter = sign ? SIGN[sign.c] : tied ? tied.alter : held.get(spot) ?? key[letter], pitch = (Math.floor(line / 7) + 1) * 12 + LETTER[letter] + alter + octave;
        if (!q.n.silent && pitch !== q.n.pitch) say(bar, 'pitch', `reads ${pitch}, is ${q.n.pitch}`);
        const tie = mine.find((o) => o.t === 'tie' && o.ev === q.ev && !q.grace && near(o.y, q.y) && near(o.x1, q.x + q.w * 0.75)); if (tie) now[h].push({ up: up(q.ev), at: line + (octave / 12) * 7, x2: tie.x2, alter, over: tie.x2 > bar.width });
        if (q.grace) { firsts.set(q.n, (firsts.get(q.n) || 0) + 1); continue; }
        // The length: head, stem, flags or beams, dots, and the number over the group.
        let base = HEAD[q.c]; const stems = mine.filter((o) => o.t === 'line' && !o.ledger && o.ev === q.ev);
        if (base >= 4 ? stems.length : stems.length !== 1) say(bar, 'stem', `${stems.length} stems`);
        const stem = stems[0];
        if (stem) {
          const up = stem.y2 < stem.y1, tip = stem.y2;
          if (!near(stem.x1, q.x + q.w, 0.3) && !near(stem.x1, q.x, 0.3)) say(bar, 'stem', 'stands away from its head');
          if (q.y < Math.min(stem.y1, tip) - 0.1 || q.y > Math.max(stem.y1, tip) + 0.1) say(bar, 'stem', 'does not reach its head');
          const flags = mine.filter((o) => o.t === 'glyph' && FLAG[o.c] && o.ev === q.ev).reduce((n, o) => n + FLAG[o.c], 0), beams = mine.filter((o) => o.t === 'beam' && o.evs?.includes(q.ev) && o.x1 < stem.x1 + 0.1 && o.x2 > stem.x1 - 0.1).length;
          if (flags + beams) { if (base !== 1) say(bar, 'length', 'flag on an open head'); base = 0.5 ** (flags + beams); }
          // Another stem in the same place must not hide this one.
          const other = mine.find((o) => o.t === 'line' && !o.ledger && o.ev !== undefined && o.ev !== q.ev && near(o.x1, stem.x1, 0.2) && o.y2 < o.y1 === up && mine.some((k) => k.t === 'head' && k.ev === o.ev && near(k.y, q.y) && k.n !== undefined));
          if (other) { const a = [q.ev, other.ev].sort().join(); taken.set(a, [q.ev, other.ev]); }
        }
        const dots = new Set(mine.filter((o) => o.t === 'glyph' && o.c === DOT && o.ev === q.ev && Math.abs(o.y - q.y) < 0.6).map((o) => o.x)).size, length = value(q.ev, base, dots), own = stem ? stem.x1 + (stem.y2 < stem.y1 ? 0.06 - q.w : -0.06) : Math.max(...mine.filter((o) => o.t === 'head' && o.ev === q.ev && bar.columns.some((c) => near(c.x, o.x, 0.05))).map((o) => o.x), Math.min(...mine.filter((o) => o.t === 'head' && o.ev === q.ev).map((o) => o.x))), column = bar.columns.findLast((c) => c.x <= own + 0.05) || bar.columns[0];
        for (const n of [q.n, ...(q.twins || [])]) { const s = sum.get(n) || []; s.push({ length, first: !tied, bar, h, t: column.t, ev: q.ev }); sum.set(n, s); if (!tied) firsts.set(n, (firsts.get(n) || 0) + 1); }
        if (pieces[`${h}${q.ev}`] && !near(pieces[`${h}${q.ev}`].length, length, 0.001)) say(bar, 'length', 'the notes of one chord differ');
        (pieces[`${h}${q.ev}`] ??= { h, ev: q.ev, t: column.t, length, x: q.x, whole: base >= 4 }).length = length;
      }
      for (const q of mine.filter((o) => o.t === 'head')) for (let y = q.y < 0 ? -1 : 5; q.y < 0 ? y >= q.y - 0.1 : y <= q.y + 0.1; y += q.y < 0 ? -1 : 1) if ((q.y < 0 || q.y > 4) && !mine.some((o) => o.ledger && near(o.y1, y, 0.05) && o.x1 < q.x && o.x2 > q.x + q.w)) say(bar, 'line', 'an extra line is missing');
      if (small.length !== bar.view[h].clefs.length - 1) say(bar, 'clef', `${small.length} new clefs of ${bar.view[h].clefs.length - 1}`);
      for (const e of bar.parts.find((o) => o.h === h).events) if (e.rest && !mine.some((o) => o.rest && REST[o.c] && o.ev === e.id)) say(bar, 'rest', 'a rest is missing');
      for (const g of signs) if (!used.has(g)) say(bar, 'sign', 'belongs to no note');
      for (const [a, b] of taken.values()) { const x = pieces[`${h}${a}`], y = pieces[`${h}${b}`]; if (x && y && !near(x.length, y.length, 0.01)) say(bar, 'stem', 'two lengths on one stem'); }
      for (const q of mine.filter((o) => o.rest && REST[o.c])) { const whole = q.c === '\uE4E3' && near(q.x, (bar.head + bar.width) / 2 - 0.6, 0.001), dots = mine.filter((o) => o.rest && o.c === DOT && o.ev === q.ev).length, column = bar.columns.findLast((c) => c.x <= q.x + 0.05); pieces[`${h}${q.ev}`] = { h, ev: q.ev, rest: true, t: whole ? 0 : column?.t ?? 0, length: whole ? long : value(q.ev, REST[q.c], dots) }; }
    }
    // Every note lasts exactly until the next one of its voice, and no staff has a hole that the source does not have.
    const events = new Map(bar.parts.flatMap(({ events: list }) => list.map((e) => [e.id, e])));
    for (const p of Object.values(pieces)) { const e = events.get(p.ev); if (!near(p.t, e.start, 0.03)) say(bar, 'place', `stands at ${p.t}, starts at ${e.start}`); if (p.t + p.length > long + 0.03) say(bar, 'length', 'runs over the bar line'); }
    for (const h of hands) {
      const list = Object.values(pieces).filter((p) => p.h === h).sort((a, b) => a.t - b.t), voices = new Map();
      for (const p of list) { const v = events.get(p.ev).voice, before = voices.get(v); if (before && before.t + before.length > p.t + 0.03 && !song.score) say(bar, 'voice', `two notes at once in voice ${v}`); voices.set(v, p); }
      if (song.score) continue;
      let t = 0; for (const p of list) { if (p.t > t + 0.07) say(bar, 'hole', `nothing from ${t.toFixed(2)} to ${p.t.toFixed(2)}`); t = Math.max(t, p.t + p.length); } if (t < long - 0.07) say(bar, 'hole', `nothing from ${t.toFixed(2)}`);
    }
    // Each note of a printed score is there with its own length, and with its tie. A song worked out here is added up over its ties below.
    for (const e of song.score ? events.values() : []) if (!e.rest) {
      const p = pieces[`${e.hand}${e.id}`], heads = bar.items.filter((q) => q.t === 'head' && q.ev === e.id), ties = bar.items.filter((q) => q.t === 'tie' && q.ev === e.id);
      if (heads.length !== e.notes.length) say(bar, 'missing', `${heads.length} heads of ${e.notes.length}`);
      if (p && !near(p.length, e.end - e.start, 0.02)) say(bar, 'length', `reads ${p.length.toFixed(3)}, is ${(e.end - e.start).toFixed(3)}`);
      if (ties.length !== e.notes.filter((n) => n.more).length) say(bar, 'tie', `${ties.length} ties of ${e.notes.filter((n) => n.more).length}`);
    }
    // A printed score also has to fill each bar the way its source does.
    if (song.score) for (const q of song.score.items) if (q.bar === bar.i && !q.grace && !q.rest) {
      const here = hands.flatMap((h) => Object.values(pieces).filter((p) => !p.rest && p.h === (q.staff ? 'L' : 'R') && h === p.h && near(p.t, q.pos, 0.03))), length = ((4 / q.type) * (2 - 0.5 ** (q.dots || 0)) * (q.tuplet?.[1] || 1)) / (q.tuplet?.[0] || 1);
      if (!bar.thinned && !here.some((p) => near(p.length, length, 0.01))) say(bar, 'length', `the source has ${length.toFixed(3)} at ${q.pos}`);
    }
    open = { R: now.R.filter((z) => z.over), L: now.L.filter((z) => z.over) };
  }
  // Each note of the song is there once, as long as the song holds it.
  for (const n of song.notes) {
    const b = bars.findLast((q) => q.start <= n.start + 0.011) || bars[0], times = firsts.get(n) || 0;
    if ((song.score ? !sum.has(n) && !times : !times) || (times > 1 && !song.score)) { say(b, 'missing', `note ${n.pitch} drawn ${times} times`); continue; }
    if (n.grace || song.score) continue;
    const length = sum.get(n).reduce((a, p) => a + p.length, 0); if (!near(length, Math.min(Math.max(n.dur, 0.05), end - n.start), 0.02)) say(b, 'length', `reads ${length.toFixed(3)}, lasts ${n.dur}`);
  }
  return found;
}

// Bars that read right but not at a glance: a number over a single note, a number on top of a note head or of another number.
export function muddled(sheet) {
  return sheet.bars.filter((bar) => {
    const counts = bar.items.filter((q) => q.t === 'count'), heads = bar.items.filter((q) => q.t === 'head' && !q.grace);
    return counts.some((q) => q.evs.length < 2 || heads.some((o) => o.h === q.h && Math.abs(o.x + o.w / 2 - q.x) < 1.1 && Math.abs(o.y - q.y) < 1) || counts.some((o) => o !== q && o.h === q.h && Math.abs(o.x - q.x) < 1.4 && Math.abs(o.y - q.y) < 1.4));
  }).map((bar) => bar.i);
}

// The one question the app asks before it offers the sheet, also for the learner's own songs.
export const readable = (sheet) => !!sheet && !sheet.rough.length && !faults(sheet).length && muddled(sheet).length <= sheet.bars.length / 5;
