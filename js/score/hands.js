// Shares notes between the two hands when a file or a recording does not say who plays what.
// A small network looks at the notes around each note and says how likely each hand is. Then, of all the ways to cut
// each moment into "left" and "right", this takes the ones that agree with it, keep both hands within reach, close to
// where they just were, and uncrossed.

import { BIAS, WEIGHTS } from './hands-net.js';

const REACH = 12;
// Costs found by trying values on half of the library, checked on the other half and on recordings of people playing.
const TRUST = 2, MOST = 6; // how much the network counts, and the most one note can weigh
const MOVE = 0.228, SLOW = 0.4, BACK = 0.876, TOP = 0.05, FAR = 0.12, WIDE = 2.666, CROWDED = 6, CROSS = 6.85, LET_GO = 0.971, LET_GO_MORE = 1.03;
const ONE_HAND = 0.5, WITH_REST = 2, NO_MELODY = 1.178, CHANGE = 0.8, REMEMBER = 12;

const near = (v, most) => Math.max(-most, Math.min(most, v));

// What is known about each note from its surroundings, in octaves and shares. No lengths, because a pedal blurs them.
export function features(moments) {
  const times = moments.map((m) => m.start), gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), unit = Math.max(1e-3, gaps[gaps.length >> 1] || 1);
  const all = moments.flatMap((m) => m.notes.map((n) => n.pitch)).sort((a, b) => a - b), middle = all[all.length >> 1] ?? 60, out = [];
  moments.forEach((m, i) => {
    const p = m.notes.map((n) => n.pitch), count = p.length;
    const windows = [2, 6, 16].map((k) => {
      const here = moments.slice(Math.max(0, i - k), i + k + 1).flatMap((o) => o.notes.map((n) => n.pitch));
      return { here, low: Math.min(...here), high: Math.max(...here) };
    });
    const [before, after, before2, after2] = [-1, 1, -2, 2].map((d) => { const o = moments[i + d]; return o ? [o.notes[0].pitch, o.notes.at(-1).pitch, Math.min(4, Math.abs(o.start - m.start) / unit)] : [p[0], p.at(-1), 4]; });
    p.forEach((x, k) => {
      const from = (v) => (v - x) / 12;
      out.push([(x - 60) / 12, from(middle), count / 4, k / 4, (count - 1 - k) / 4, k ? from(p[k - 1]) : -2, k < count - 1 ? from(p[k + 1]) : 2, from(p[0]), from(p.at(-1)),
        ...windows.flatMap(({ here, low, high }) => [from(low), from(high), here.filter((v) => v < x).length / here.length]),
        from(before[0]), from(before[1]), from(after[0]), from(after[1]), from(before2[1]), from(after2[1]), before[2] / 4, after[2] / 4]);
    });
  });
  return out;
}

// More than 0: the right hand.
function opinion(input) {
  let x = input.map((v) => near(v, 4));
  WEIGHTS.forEach((rows, layer) => {
    const y = [...BIAS[layer]];
    rows.forEach((row, i) => { if (x[i]) row.forEach((w, k) => { y[k] += x[i] * w; }); });
    x = layer < WEIGHTS.length - 1 ? y.map((v) => Math.max(0, v)) : y;
  });
  return near(x[0], MOST);
}

export function momentsOf(notes) {
  const moments = [];
  for (const n of notes.filter((x) => !x.grace).sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const last = moments.at(-1);
    if (last && n.start - last.start < 0.03) last.notes.push(n); else moments.push({ start: n.start, notes: [n] });
  }
  for (const m of moments) m.notes.sort((a, b) => a.pitch - b.pitch);
  return moments;
}

export function splitHands(notes) {
  const moments = momentsOf(notes), opinions = features(moments).map(opinion);
  if (!moments.length) return notes;
  // A state is where each hand was last and before that, what it still holds, and who last played which key.
  const begin = moments[0].start - 1;
  let states = [{ cost: 0, L: { at: 48, was: 48, since: begin }, R: { at: 67, was: 67, since: begin, top: 72 }, held: [], seen: [], back: null, cut: 0 }], done = 0;
  for (const m of moments) {
    const p = m.notes.map((n) => n.pitch), count = p.length, says = opinions.slice(done, done += count), next = [];
    for (const s of states) {
      const held = s.held.filter((h) => h.end > m.start + 0.05);
      for (let cut = 0; cut <= count; cut++) {
        let cost = s.cost;
        const keep = [], now = { L: s.L, R: s.R };
        for (const side of ['L', 'R']) {
          const mine = held.filter((h) => h.side === side), list = side === 'L' ? p.slice(0, cut) : p.slice(cut), was = s[side];
          if (!list.length) { keep.push(...mine); continue; }
          const low = list[0], high = list.at(-1), at = (low + high) / 2;
          cost += Math.max(0, high - low - REACH) * WIDE + Math.max(0, list.length - 5) * CROWDED;
          // What the hand can no longer reach, it lets go. The pedal may hold it.
          let from = low, to = high, gone = 0;
          const stay = [];
          for (const h of mine.reverse()) {
            if (list.includes(h.pitch)) continue;
            const a = Math.min(from, h.pitch), b = Math.max(to, h.pitch);
            if (b - a > REACH || stay.length + list.length >= 5) gone++; else { from = a; to = b; stay.push(h); }
          }
          keep.push(...stay.reverse());
          if (gone) cost += LET_GO + (gone - 1) * LET_GO_MORE;
          // A jump is easier with time, and easy when it goes back to where the hand was before, as from bass to chord.
          cost += (Math.min(Math.abs(at - was.at), Math.abs(at - was.was) + BACK) * MOVE) / (1 + SLOW * (m.start - was.since));
          cost += Math.max(0, side === 'L' ? at - 62 : 58 - at) * FAR;
          if (side === 'R') cost += Math.min(12, Math.abs(high - was.top)) * TOP;
          now[side] = { at: was.at + (at - was.at) * 0.6, was: was.at, since: m.start, top: high };
        }
        const top = Math.max(-1, cut ? p[cut - 1] : -1, ...keep.filter((h) => h.side === 'L').map((h) => h.pitch)), low = Math.min(200, cut < count ? p[cut] : 200, ...keep.filter((h) => h.side === 'R').map((h) => h.pitch));
        if (top >= low) cost += CROSS + (top - low) * 0.1;
        if (count > 1 && (!cut || cut === count)) cost += ONE_HAND * (keep.some((h) => h.side === (cut ? 'R' : 'L')) ? 1 : WITH_REST);
        // The highest note is usually the melody, and that is the right hand's.
        if (cut === count && p.at(-1) > 54 && !held.some((h) => h.side === 'R')) cost += NO_MELODY;
        p.forEach((pitch, i) => {
          const side = i < cut ? 'L' : 'R', before = s.seen.find((o) => o.pitch === pitch);
          cost += TRUST * Math.max(0, side === 'L' ? says[i] : -says[i]);
          if (before && before.side !== side) cost += CHANGE;
        });
        next.push({ cost, ...now, cut, back: s, keep });
      }
    }
    states = next.sort((a, b) => a.cost - b.cost).slice(0, 24);
    for (const s of states) {
      const side = (i) => (i < s.cut ? 'L' : 'R');
      s.held = [...s.keep, ...m.notes.map((n, i) => ({ side: side(i), pitch: n.pitch, end: n.start + n.dur }))];
      s.seen = [...p.map((pitch, i) => ({ pitch, side: side(i) })), ...s.back.seen].slice(0, REMEMBER);
    }
  }
  let s = states[0];
  for (let i = moments.length - 1; i >= 0; i--) { moments[i].notes.forEach((n, k) => { n.hand = k < s.cut ? 'L' : 'R'; }); s = s.back; }
  // A grace note goes with the note it leads to.
  for (const g of notes.filter((n) => n.grace)) g.hand = moments.find((m) => m.start > g.start - 0.01)?.notes.reduce((a, b) => (Math.abs(b.pitch - g.pitch) < Math.abs(a.pitch - g.pitch) ? b : a)).hand ?? 'R';
  return notes;
}
