// Shares notes between the two hands when a file does not say who plays what.
// Of all the ways to cut each moment into "left" and "right", it takes the ones
// that keep both hands within reach, close to where they just were, and uncrossed.

const REACH = 12;
// Costs found by trying values on 85 piano pieces whose hands are known.
const MOVE = 0.15, WRONG_END = 0.12, ONE_HAND = 3, NO_MELODY = 2, PAIR = 1.5;

export function splitHands(notes) {
  const moments = [];
  for (const n of [...notes].filter((x) => !x.grace).sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const last = moments.at(-1);
    if (last && n.start - last.start < 0.03) last.notes.push(n); else moments.push({ start: n.start, notes: [n] });
  }
  const middle = (list) => (list[0].pitch + list.at(-1).pitch) / 2;
  // A state is where each hand was last, and what it still holds.
  let states = [{ cost: 0, L: 48, R: 67, held: [], back: null, cut: 0 }];
  for (const m of moments) {
    const next = [];
    for (const s of states) {
      const held = s.held.filter((h) => h.end > m.start + 0.05);
      for (let cut = 0; cut <= m.notes.length; cut++) {
        const left = m.notes.slice(0, cut), right = m.notes.slice(cut);
        let { cost, L, R } = s;
        for (const [side, list] of [['L', left], ['R', right]]) {
          const mine = held.filter((h) => h.side === side).map((h) => h.pitch), all = [...mine, ...list.map((n) => n.pitch)];
          if (!list.length) continue;
          const span = Math.max(...all) - Math.min(...all), at = middle(list);
          cost += span > REACH ? (span - REACH) * 1.5 : 0;
          cost += Math.max(0, all.length - 5) * 6;
          cost += Math.abs(at - (side === 'L' ? L : R)) * MOVE;
          cost += side === 'L' ? Math.max(0, at - 62) * WRONG_END : Math.max(0, 58 - at) * WRONG_END;
          if (side === 'L') L += (at - L) * 0.6; else R += (at - R) * 0.6;
        }
        const top = Math.max(-1, ...left.map((n) => n.pitch), ...held.filter((h) => h.side === 'L').map((h) => h.pitch));
        const low = Math.min(200, ...right.map((n) => n.pitch), ...held.filter((h) => h.side === 'R').map((h) => h.pitch));
        if (top >= low) cost += 1.5 + (top - low) * 0.1;
        if (!left.length || !right.length) cost += m.notes.length > 2 ? ONE_HAND : m.notes.length === 2 ? PAIR : 0;
        // The highest note is usually the melody, and that is the right hand's.
        if (!right.length && m.notes.at(-1).pitch > 54 && !held.some((h) => h.side === 'R')) cost += NO_MELODY;
        next.push({ cost, L, R, cut, back: s, held: [...held, ...left.map((n) => ({ side: 'L', pitch: n.pitch, end: n.start + n.dur })), ...right.map((n) => ({ side: 'R', pitch: n.pitch, end: n.start + n.dur }))] });
      }
    }
    states = next.sort((a, b) => a.cost - b.cost).slice(0, 24);
  }
  let s = states[0];
  for (let i = moments.length - 1; i >= 0; i--) { moments[i].notes.forEach((n, k) => { n.hand = k < s.cut ? 'L' : 'R'; }); s = s.back; }
  // A grace note goes with the note it leads to.
  for (const g of notes.filter((n) => n.grace)) g.hand = moments.find((m) => m.start > g.start - 0.01)?.notes.reduce((a, b) => (Math.abs(b.pitch - g.pitch) < Math.abs(a.pitch - g.pitch) ? b : a)).hand ?? 'R';
  return notes;
}
