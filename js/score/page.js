// What a PDF page says about the way its music is printed, in the form printed.js takes: voices, note values, rests,
// ties, clefs and signatures. The reader has found the signs and their times; here they are put in voices.
// Anything that can't be told for certain gives { why } and the song gets no sheet.

const NEAR = 0.012, CLEFS = { 30: 'G', 18: 'F' }, SHORTEN = { 3: 2, 5: 4, 6: 4, 7: 4, 9: 8 };

const on = (e) => (e.rest ? [e.staff] : [...new Set(e.list.map((h) => h.staff))]);
const endOf = (b, e) => (e.rest && e.alone ? b.length : b.at.get(e) + e.dur);

// The voices of a staff fill the bar together. A hole can be a rest that was left out, when the other staff has something
// that starts or ends where the hole does, and plays meanwhile. Any other one means that a length was misread.
export function misfit(b) {
  const events = [...b.main, ...b.rests], from = (e) => b.at.get(e);
  const holesOf = (list) => {
    const holes = [];
    let filled = 0;
    for (const e of [...list].sort((p, q) => from(p) - from(q))) { if (from(e) > filled + NEAR) holes.push([filled, from(e)]); filled = Math.max(filled, endOf(b, e)); }
    if (filled < b.length - NEAR) holes.push([filled, b.length]);
    return holes;
  };
  if (!events.length) return false;
  if (holesOf(events).length) return true;
  return b.r.system.staves.some((_, staff) => {
    const others = [0, b.length, ...events.filter((e) => on(e).some((s) => s !== staff)).flatMap((e) => [from(e), endOf(b, e)])];
    return holesOf(events.filter((e) => on(e).includes(staff))).some((hole) => !hole.every((t) => others.some((m) => Math.abs(m - t) < NEAR)));
  });
}

// bars: [{ r, start, length, bar, x0, x1, main, small, rests, at: Map(event -> beat), time, later }], notes as read.js made them, with n.chord and n.tieOn.
export function pageOf(bars, notes, staves) {
  const print = { items: [], key: [], time: [], clefs: [], ottavas: [] }, clef = [], byHead = new Map(notes.map((n) => [n.head, n]));
  let key = null, graces = 0, next = null;
  const no = (why, bar) => ({ why: `${why}, bar ${bar + 1}` });
  for (const [i, b] of bars.entries()) {
    const { r } = b, events = [...b.main, ...b.rests], end = b.start + b.length, first = Math.min(...events.map((e) => e.x), b.x1);
    if (b.bar.doubtful) return no('doubtful', i);
    if (r.system.staves.length !== staves) return no('the number of staves changes', i);
    for (const time of [next, b.time?.sign]) if (time && String(print.time.at(-1)?.slice(1)) !== String(time)) { if (print.time.at(-1)?.[0] === b.start) print.time.pop(); print.time.push([b.start, ...time]); }
    next = b.later?.sign || null;
    for (let staff = 0; staff < staves; staff++) {
      const now = b.keys[staff](first), later = b.keys[staff](Math.max(...events.map((e) => e.x), b.x0));
      if (String(now) !== String(later)) return no('the key changes inside a bar', i);
      const fifths = now.reduce((s, v) => s + v, 0);
      if (!staff && fifths !== key) { print.key.push([b.start, fifths]); key = fifths; } else if (fifths !== key) return no('two keys at once', i);
    }

    // Voices: where two things sound at once in a staff, the stems tell them apart.
    const from = (e) => b.at.get(e), to = (e) => endOf(b, e);
    const voice = new Map(), clash = (e, o) => e !== o && from(e) < to(o) - NEAR && from(o) < to(e) - NEAR;
    const up = (e) => e.stem && e.stem.y0 < Math.min(...e.list.map((h) => h.cy)) - r.system.sp;
    for (let staff = 0; staff < staves; staff++) {
      const mine = events.filter((e) => on(e)[0] === staff).sort((p, q) => from(p) - from(q) || p.x - q.x), two = mine.some((e) => mine.some((o) => clash(e, o)));
      const free = (e, v) => !mine.some((o) => voice.get(o) === v && clash(e, o)), one = staff * 10 + 1, middle = (r.system.staves[staff].top + r.system.staves[staff].bottom) / 2;
      if (!two) { for (const e of mine) voice.set(e, one); continue; }
      for (const e of mine) if (e.stem) voice.set(e, up(e) ? one : one + 1);
      for (const e of mine) if (!e.stem) {
        const y = e.rest ? e.y : e.list.reduce((s, h) => s + h.cy, 0) / e.list.length, other = mine.filter((o) => clash(e, o) && !o.rest).flatMap((o) => o.list.map((h) => h.cy));
        const high = other.length ? y < other.reduce((s, v) => s + v, 0) / other.length : y < middle, wish = high ? one : one + 1, rest = high ? one + 1 : one;
        voice.set(e, free(e, wish) || !free(e, rest) ? wish : rest);
      }
    }
    // A beam that crosses the staves is one voice.
    for (const { group } of r.groups) { const has = new Set(group.filter((e) => voice.has(e)).map((e) => voice.get(e))); if (has.size > 1) for (const e of group) if (voice.has(e)) voice.set(e, voice.get(group[0])); }

    for (const m of r.marks) if (m.alone && r.groups.some((g) => g.near.includes(m)) && m.x > b.x0 && m.x <= b.x1 && !(m.run && m.run.some((e) => events.includes(e) && Math.abs(e.dur - e.kind * (2 - 0.5 ** e.dots)) > 0.002))) return no('a group number that fits nothing', i);
    for (const e of events) {
      const at = b.start + from(e), base = { at, voice: voice.get(e), length: e.dur, type: 4 / e.kind, dots: e.dots, tuplet: null };
      if (e.kind > 4) return no('a note of two bars', i);
      const plain = e.kind * (2 - 0.5 ** e.dots);
      if (Math.abs(e.dur - plain) > 0.002) {
        const n = Object.keys(SHORTEN).map(Number).find((k) => Math.abs(plain * SHORTEN[k] / k - e.dur) < 0.002);
        if (!n) return no('a length that no note has', i);
        base.tuplet = [e.six ? 6 : n, e.six ? 4 : SHORTEN[n]];
      }
      if (e.rest) { print.items.push({ ...base, staff: e.staff, rest: true, keys: [], ...(e.alone ? { at: b.start, whole: true, type: 1, dots: 0, tuplet: null } : {}) }); continue; }
      for (const h of e.list.filter((q, k) => !e.list.some((o, m) => m < k && o.staff === q.staff && o.step === q.step && Math.abs(o.cx - q.cx) < 0.5))) { // printed twice in one place
        const n = byHead.get(h);
        if (!n) return no('a head without a note', i);
        print.items.push({ ...base, staff: h.staff, order: 0, ...(e.stem ? { stem: up(e) ? 'up' : 'down' } : {}), keys: [keyOf(n)] });
      }
    }
    for (const g of b.small) {
      graces++;
      const main = b.main.filter((e) => e.x > g.x).sort((p, q) => p.x - q.x), e = main.find((m) => on(m).includes(g.list[0].staff)) || main[0];
      if (!e) return no('a small note after the last one', i);
      for (const h of g.list) print.items.push({ at: b.start + from(e), staff: h.staff, voice: voice.get(e), length: 0, type: g.kind === 1 ? 4 * 2 ** (g.level || 0) : 4 / g.kind, dots: 0, tuplet: null, order: graces, grace: true, keys: [keyOf(byHead.get(h))] });
    }

    // Clefs and 8va lines hold from the first thing under them.
    const timed = [...events].sort((p, q) => from(p) - from(q));
    for (let staff = 0; staff < staves; staff++) {
      for (const e of timed.filter((q) => on(q).includes(staff))) {
        const is = r.clefAt(staff, e.rest ? e.x : Math.min(...e.list.filter((h) => h.staff === staff).map((h) => h.x0)));
        if (!CLEFS[is]) return no('another clef', i);
        if (clef[staff] !== is) { print.clefs.push([staff, print.clefs.some((c) => c[0] === staff) ? b.start + from(e) : 0, CLEFS[is]]); clef[staff] = is; }
      }
    }
    for (const o of r.octaves) {
      const under = b.main.filter((e) => e.list.some((h) => h.staff === o.staff && h.cx > o.x0 && h.cx < o.x1));
      if (!under.length) continue;
      if (Math.abs(o.by) !== 12) return no('two octaves up', i);
      const a = b.start + Math.min(...under.map(from)), z = Math.min(end, b.start + Math.max(...under.map(to))), was = print.ottavas.at(-1);
      if (b.main.some((e) => !under.includes(e) && e.list.some((h) => h.staff === o.staff) && b.start + from(e) > a - NEAR && b.start + from(e) < z - NEAR)) return no('half under an 8va line', i);
      if (was && was[0] === o.staff && was[3] === o.by / 12 && Math.abs(was[2] - a) < NEAR) was[2] = z; else print.ottavas.push([o.staff, a, z, o.by / 12]);
    }
  }
  for (let staff = 0; staff < staves; staff++) if (!print.clefs.some((c) => c[0] === staff)) print.clefs.push([staff, 0, staff ? 'F' : 'G']);
  return print;
}

const keyOf = (n) => ({ pitch: n.pitch, written: n.written + (Math.floor((n.natural + n.shift) / 12) - 1), tieStart: Boolean(n.tieOn), tieEnd: Boolean(n.tied) });
