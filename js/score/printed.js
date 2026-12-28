// How the source prints a song: staves, voices, note values, rests, ties, clefs and signatures. The sheet is drawn from this.
// It is kept only when every key of the song is found in the print and every note of the print in the song.

const NEAR = 0.012;

// items: { at, staff, voice, type, dots, tuplet: [3, 2], length, rest, whole, hidden, grace, stem, id, keys: [{ pitch, written, tieStart, tieEnd }] }, at in quarter notes from the start.
// A chord may come as one item for each head. ties: [[id, id]]. Returns { score } or { why }.
export function printed({ items, key, time, clefs, ottavas = [], ties = [], addedBars }, starts, notes) {
  const barOf = (t) => { let low = 0, high = starts.length - 2; while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= t + NEAR) low = mid; else high = mid - 1; } return low; };
  const place = (t) => { const bar = barOf(t); return [bar, round(Math.max(0, t - starts[bar]))]; };
  const why = (text, at) => ({ why: at == null ? text : `${text}, bar ${barOf(at) + 1}` });

  // Which note of the song each head is.
  const byPitch = new Map(), struck = new Set(), linked = new Map(), before = new Map(ties.map(([a, b]) => [b, a]));
  notes.forEach((n, i) => byPitch.set(n.pitch, [...(byPitch.get(n.pitch) || []), i]));
  const sorted = items.map((q, i) => [q, i]).sort(([a, i], [b, j]) => a.at - b.at || Boolean(b.grace) - Boolean(a.grace) || i - j).map(([q]) => q), open = new Map(), heads = new Map();
  for (const q of sorted) {
    if (q.rest) continue;
    for (const k of q.keys) {
      const near = byPitch.get(k.pitch) || [];
      let note = null;
      if (k.tieEnd) {
        note = (k.id == null ? null : linked.get(before.get(k.id))) ?? open.get(k.pitch) ?? null;
        // Tied over from another voice: the song knows which key is still down.
        if (note == null) { note = near.findLast((i) => struck.has(i) && notes[i].start < q.at - NEAR && notes[i].start + notes[i].dur > q.at + NEAR) ?? null; if (note != null) heads.get(note).tieStart = true; }
      }
      if (note == null) note = q.grace ? near.find((i) => notes[i].grace && !struck.has(i) && notes[i].start > q.at - 2 && notes[i].start < q.at + NEAR) ?? null
        : both(near.filter((i) => !notes[i].grace && Math.abs(notes[i].start - q.at) < NEAR), k.tieStart, q);
      if (note == null && q.grace) note = near.find((i) => Math.abs(notes[i].start - q.at) < 0.3) ?? null; // tied into the note itself
      if (note == null) return why(`printed ${k.written} is not in the song`, q.at);
      if (notes[note].pitch !== k.pitch) return why('a tie joins two different keys', q.at);
      k.note = note; heads.set(note, k); struck.add(note); if (k.id != null) linked.set(k.id, note);
      if (k.tieStart) open.set(k.pitch, note); else open.delete(k.pitch);
    }
  }
  // Both hands can have the same key at once: the length tells which is which.
  function both(found, tied, q) {
    const fits = (i) => (struck.has(i) ? 0 : 2) + ((tied ? notes[i].dur > q.length + NEAR : Math.abs(notes[i].dur - q.length) < NEAR) ? 1 : 0);
    return found.sort((a, b) => fits(b) - fits(a))[0] ?? null;
  }
  const lost = notes.findIndex((n, i) => !struck.has(i));
  if (lost >= 0) return why(`${notes[lost].pitch} is not in the print`, notes[lost].start);

  const out = [];
  for (const q of sorted) {
    const [bar, pos] = place(q.at);
    if (!q.whole && !q.grace) {
      if (!q.type || q.type > 64) return why('no such note value', q.at);
      const long = (4 / q.type) * (2 - 0.5 ** q.dots) * (q.tuplet ? q.tuplet[1] / q.tuplet[0] : 1);
      if (Math.abs(long - q.length) > 0.002) return why('a length that no note has', q.at);
      if (q.at + long > starts[bar + 1] + NEAR && !q.hidden) return why('a note goes over the bar line', q.at);
    }
    const same = q.rest ? null : out.findLast((o) => o.bar === bar && o.pos === pos && o.staff === q.staff && o.voice === q.voice && !o.rest && o.type === q.type && o.dots === q.dots && o.order === q.order && Boolean(o.grace) === Boolean(q.grace));
    const keys = (q.keys || []).map((k) => ({ written: k.written, note: k.note, ...(k.tieStart ? { tieStart: true } : {}), ...(k.tieEnd ? { tieEnd: true } : {}) }));
    if (same) { same.keys.push(...keys); continue; }
    out.push({ bar, pos, staff: q.staff, voice: q.voice, type: q.type, dots: q.dots, tuplet: q.tuplet, rest: q.rest, whole: q.whole, hidden: q.hidden, grace: q.grace, stem: q.stem, order: q.order, keys });
  }
  // One voice can't have two things at once.
  const last = new Map();
  for (const q of out) {
    if (q.grace || q.whole || q.hidden) continue;
    const id = `${q.voice}`, at = starts[q.bar] + q.pos, was = last.get(id), end = at + (4 / q.type) * (2 - 0.5 ** q.dots) * (q.tuplet ? q.tuplet[1] / q.tuplet[0] : 1);
    if (was && was.at !== at && was.end > at + NEAR) return why('a voice overlaps itself', at);
    last.set(id, { at, end });
  }
  // Fewer notes in the time of more, two for three: one alone would only be a note with an odd length.
  for (const q of out) if (q.tuplet?.[1] > q.tuplet?.[0] && !out.some((o) => o !== q && o.voice === q.voice && o.bar === q.bar && String(o.tuplet) === String(q.tuplet) && !o.grace && o.pos !== q.pos)) return why('stretched lengths', starts[q.bar] + q.pos);
  for (const q of out) for (const k of Object.keys(q)) if (q[k] === undefined || q[k] === null || q[k] === false || k === 'order') delete q[k];
  const spots = (list, staffFirst) => list.map((c) => { const at = c[staffFirst ? 1 : 0], [bar, pos] = place(at); return staffFirst ? [c[0], bar, pos, ...c.slice(2)] : [bar, ...c.slice(1)]; });
  return { score: {
    key: spots(key), time: addedBars ? [] : spots(time), clefs: spots(clefs, true),
    ottavas: ottavas.map(([staff, from, to, by]) => { const a = place(from), b = place(to - NEAR * 2), whole = to >= starts[b[0] + 1] - NEAR * 2; return [staff, ...a, b[0], whole ? round(starts[b[0] + 1] - starts[b[0]]) : round(to - starts[b[0]]), by]; }),
    items: out, ...(addedBars ? { addedBars: true } : {}),
  } };
}

const round = (v) => Math.round(v * 1000) / 1000;

// ---------- small form for library/sheets/ ----------
// An item: [bar, pos, staff, voice, type, dots, flags, keys, tuplet?]; a key: "F#4", with ~ before it when it is tied on, ~ after it when a tie starts, and the note's number.

const FLAGS = ['rest', 'whole', 'hidden', 'grace', 'up', 'down'];
export function pack(score) {
  return { ...score, items: score.items.map((q) => {
    const flags = FLAGS.reduce((sum, f, i) => sum + (q[f] || q.stem === f ? 1 << i : 0), 0);
    return [q.bar, q.pos, q.staff || 0, q.voice, q.type || 1, q.dots || 0, flags, q.keys.map((k) => `${k.tieEnd ? '~' : ''}${k.written}${k.tieStart ? '~' : ''} ${k.note}`).join(','), ...(q.tuplet ? q.tuplet : [])];
  }) };
}
export function unpack(score) {
  return { ...score, items: score.items.map(([bar, pos, staff, voice, type, dots, flags, keys, n, m]) => ({
    bar, pos, staff, voice, type, dots, ...(n ? { tuplet: [n, m] } : {}), ...Object.fromEntries(FLAGS.slice(0, 4).filter((f, i) => flags & (1 << i)).map((f) => [f, true])), ...(flags & 16 ? { stem: 'up' } : flags & 32 ? { stem: 'down' } : {}),
    keys: keys ? keys.split(',').map((k) => { const [, end, written, start, note] = /^(~?)([A-G][#b]*-?\d+)(~?) (\d+)$/.exec(k); return { written, note: Number(note), ...(end ? { tieEnd: true } : {}), ...(start ? { tieStart: true } : {}) }; }) : [],
  })) };
}
