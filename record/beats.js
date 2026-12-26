// Finds the beat and the bars in notes that a person played freely.
export const P = { sigma: 0.03, half: 0.6, quarter: 1.5, third: 1.5, off: 3.2, empty: 1.4, change: 25, mid: 0.62, prior: 0.5, dt: 0.02, tapped: 12, near: 4 };
export function momentsOf(notes) {
  const list = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const m = list.at(-1);
    if (m && n.start - m.first < 0.05) { m.notes.push(n); m.at += (n.start - m.at) / m.notes.length; } else list.push({ first: n.start, at: n.start, notes: [n] });
  }
  const low = notes.map((n) => n.pitch).sort((a, b) => a - b)[Math.floor(notes.length * 0.25)];
  list.forEach((m, i) => {
    const gap = Math.min(1.2, (list[i + 1]?.at ?? m.at + 1) - m.at), loud = Math.max(...m.notes.map((n) => n.vel ?? 64)) / 64;
    m.low = Math.min(...m.notes.map((n) => n.pitch)) <= low;
    m.weight = 0.35 + 0.35 * Math.min(3, m.notes.length - 1) * 0.6 + 0.5 * gap + (m.low ? 0.35 : 0) + 0.25 * (loud - 1);
    m.weight = Math.max(0.15, m.weight);
  });
  const mean = list.reduce((s, m) => s + m.weight, 0) / list.length;
  for (const m of list) m.weight /= mean;
  return list;
}
export function findBeats(notes, o = P, taps = null) {
  const ms = momentsOf(notes), t0 = ms[0].at - 0.5, end = ms.at(-1).at + 0.3, dt = o.dt, T = Math.ceil((end - t0) / dt) + 1;
  const per = []; for (let p = 0.28; p < 1.6; p *= 1.06) { const k = Math.round(p / dt); if (per.at(-1) !== k) per.push(k); }
  const K = per.length, at = ms.map((m) => (m.at - t0) / dt), s2 = 2 * (o.sigma / dt) ** 2;
  const subs = [[0, 0], [1, 0], [1 / 2, o.half], [1 / 3, o.third], [2 / 3, o.third], [1 / 4, o.quarter], [3 / 4, o.quarter], [1 / 6, o.third + 0.9], [5 / 6, o.third + 0.9]];
  const best = new Float32Array((T + 90) * K).fill(1e9), back = new Int16Array((T + 90) * K).fill(-1);
  const prior = per.map((k) => o.prior * Math.log(k * dt / o.mid) ** 2 * 1), jump = per.map((a) => per.map((b) => o.change * Math.log(a / b) ** 2 * 10));
  // Taps: their usual distance sets the speed, and near them a beat is where they are.
  const gaps = taps?.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b), beat = gaps?.[gaps.length >> 1];
  if (beat) per.forEach((k, i) => { prior[i] = o.tapped * Math.log((k * dt) / beat) ** 2; });
  const away = (t) => { const at = t * dt + t0; return !beat || at < taps[0] - beat / 2 || at > taps.at(-1) + beat / 2 ? 0 : o.near * Math.min(1, (taps.reduce((m, x) => Math.min(m, Math.abs(x - at)), 9) / beat / 0.3) ** 2); };
  let lo = 0;
  // best[t][k]: the cheapest way to have a beat at t whose last step was per[k].
  const startBy = Math.round(3 / dt);
  let finalT = -1, finalK = -1, final = 1e9;
  for (let t = 0; t < T; t++) {
    while (lo < at.length && at[lo] < t - 0.5) lo++;
    const far = away(t);
    for (let k = 0; k < K; k++) {
      let from = 1e9, by = -1;
      for (let j = Math.max(0, k - 4); j <= Math.min(K - 1, k + 4); j++) { const c = best[t * K + j] + jump[j][k]; if (c < from) { from = c; by = j; } }
      if (t < startBy && (ms[0].at - t0) / dt >= t - 1.5) { if (from > 0) { from = 0; by = -1; } }
      if (from >= 1e8) continue;
      const p = per[k]; let c = prior[k] + far, hit = Infinity;
      for (let i = lo; i < at.length && at[i] < t + p - 0.5; i++) {
        const x = at[i] - t; let q = o.off;
        for (const [f, w] of subs) { const d = x - f * p, v = w + (d * d) / s2; if (v < q) q = v; }
        c += q * ms[i].weight; if (Math.abs(x) < hit) hit = Math.abs(x);
      }
      if (hit > 2.5 * 0.035 / dt) c += o.empty;
      const to = t + p, v = from + c;
      if (v < best[to * K + k]) { best[to * K + k] = v; back[to * K + k] = by; }
      if (to >= T - 1 && v < final) { final = v; finalT = to; finalK = k; }
    }
  }
  const beats = [];
  let t = finalT, k = finalK;
  while (k >= 0) { beats.push(t * dt + t0); const b = back[t * K + k]; t -= per[k]; if (b < 0) { beats.push(t * dt + t0); break; } k = b; }
  beats.reverse();
  // Put each beat where the notes near it really are.
  return { cost: final / ms.length, moments: ms, beats: beats.map((b) => { const m = ms.reduce((a, x) => (Math.abs(x.at - b) < Math.abs(a.at - b) ? x : a)); return Math.abs(m.at - b) < 0.07 ? m.at : b; }) };
}
export const Q = { low: 1, long: 1, change: 1.2, count: 0.3, held: 1.5, start: 0.8, three: 0.05 };
// How many beats a bar has and which beat it starts on, from where low and long notes and new harmonies fall.
export function findBars(notes, moments, beats, q = Q) {
  const near = beats.map((b, i) => { const tol = 0.2 * ((beats[i + 1] ?? b + 0.5) - b); return moments.find((m) => Math.abs(m.at - b) < tol); });
  const len = (n) => { const i = beats.findLastIndex((b) => b <= n.start + 0.05), d = (beats[i + 1] ?? beats[i] + 0.5) - beats[Math.max(0, i)]; return Math.min(4, (n.end - n.start) / (d || 0.5)); };
  const classes = beats.map((b, i) => { const v = new Float32Array(12), e = beats[i + 1] ?? b + 0.5; for (const n of notes) { const o = Math.min(e, n.end) - Math.max(b - 0.05, n.start); if (o > 0) v[n.pitch % 12] += Math.min(1, o / (e - b)); } const s = Math.hypot(...v) || 1; return v.map((x) => x / s); });
  const f = beats.map((b, i) => {
    const m = near[i]; let s = 0;
    if (m) { const low = Math.min(...m.notes.map((n) => n.pitch)); s += q.low * Math.max(0, Math.min(2, (60 - low) / 12)) + q.long * Math.min(2, Math.max(...m.notes.map(len)) / 2) + q.count * Math.min(4, m.notes.length); }
    if (i) s += q.change * (1 - classes[i].reduce((a, x, k) => a + x * classes[i - 1][k], 0)) * 2;
    s -= q.held * Math.min(1, notes.filter((n) => n.start < b - 0.08 && n.end > b + 0.12).length / 4);
    return s;
  });
  const mean = f.reduce((a, b) => a + b, 0) / f.length, sd = Math.sqrt(f.reduce((a, b) => a + (b - mean) ** 2, 0) / f.length) || 1;
  const all = [];
  for (const B of [2, 3, 4]) for (let ph = 0; ph < B; ph++) {
    let s = 0, n = 0; for (let i = ph; i < f.length; i += B) { s += (f[i] - mean) / sd; n++; }
    all.push({ B, ph, score: (s / Math.sqrt(n * (1 - 1 / B))) * (B === 3 ? 1 : B === 4 ? 1 : 0.95) + (ph === 0 ? q.start : 0) });
  }
  all.sort((a, b) => b.score - a.score);
  return { ...all[0], all };
}
