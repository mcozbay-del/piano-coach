// Reads what sheet.ily wrote: the print of a LilyPond piece, for js/score/printed.js.
import fs from 'node:fs';
import { readSign } from '../../js/force.js';

const number = (t) => { const [a, b = 1] = t.split('/').map(Number); return a / b; };
const ALTER = { 0: '', 0.5: '#', '-0.5': 'b', 1: '##', '-1': 'bb' };

export function readDump(file, which = 0) {
  const all = [], names = new Map();
  let now = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const w = line.trim().split(' ');
    if (w[0] === 'SCORE') all.push(now = { N: [], R: [], M: [], T: [], C: [], B: [] });
    else if (w[0] === 'S') names.set(w[1], (w[2] || '').toLowerCase());
    else if (now?.[w[0]]) now[w[0]].push(w);
  }
  const raw = all.filter((s) => s.N.length)[which];
  if (!raw) return { why: 'empty' };
  // The two staves, the upper one first.
  const sums = new Map();
  for (const w of raw.N) if (names.get(w[2]) !== 'null') { const s = sums.get(w[2]) || [0, 0]; s[0] += Number(w[14]); s[1]++; sums.set(w[2], s); }
  const staves = [...sums].sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]).map(([id]) => id);
  if (staves.length > 2) return { why: `${staves.length} staves` };
  if (staves.length === 2 && /^(down|low|lh|left|bass|two|dn)/.test(names.get(staves[0])) && /^(up|rh|right|treb|one)/.test(names.get(staves[1]))) staves.reverse();
  const staffOf = (id) => staves.indexOf(id), items = [], tied = new Set(raw.T.map((t) => t[2])), begins = new Set(raw.T.map((t) => t[1]));
  for (const w of [...raw.N, ...raw.R]) {
    const [kind, id, staff, voice, at, small, length, , log, dots, up, down, hidden, stem, semis, step, alter] = w;
    if (staffOf(staff) < 0) continue;
    if (kind === 'N' && hidden === 'hidden') continue;
    const grace = number(small) !== 0, type = log === '-' ? null : 2 ** Number(log), dir = Number(stem);
    if (Number(up) > Number(down)) { if (kind === 'R' && log === '0' && up % down === 0) { items.push({ at: number(at) * 4, order: 0, staff: staffOf(staff), voice: Number(voice), type: 1, dots: 0, hidden: hidden === 'hidden', rest: true, whole: true, keys: [] }); continue; } if (up / down >= 2 || down > 13) return { why: 'stretched lengths' }; }
    const item = { id, at: number(at) * 4, order: grace ? number(small) : 0, staff: staffOf(staff), voice: Number(voice), type, dots: Number(dots), length: number(length) * 4, tuplet: up === down ? null : [Number(down), Number(up)], hidden: hidden === 'hidden', grace };
    if (kind === 'R') { if (!grace) items.push({ ...item, rest: true, keys: [] }); continue; }
    if (dir) item.stem = dir > 0 ? 'up' : 'down';
    const pitch = Number(semis) + 60, sign = number(alter);
    if (!(sign in ALTER) || !Number.isInteger(pitch)) return { why: 'quarter tones' };
    items.push({ ...item, keys: [{ id, pitch, written: `${'CDEFGAB'[Number(step)]}${ALTER[sign]}${Math.floor((pitch - sign * 2) / 12) - 1}`, tieStart: begins.has(id), tieEnd: tied.has(id) }] });
  }
  const bars = [], time = [];
  for (const [, no, at, inside, top, under] of raw.B) {
    const t = number(at) * 4, mp = number(inside) * 4, id = mp < 0 ? 'up' : no;
    if (bars.at(-1)?.id !== id) bars.push({ id, at: mp > 0 && bars.length && t - mp > bars.at(-1).at ? t - mp : t });
    if (Number(top) && (time.at(-1)?.[1] !== Number(top) || time.at(-1)?.[2] !== Number(under))) time.push([time.length ? t : 0, Number(top), Number(under)]);
  }
  for (const [, staff, voice, at, from, to, hidden] of raw.M) {
    if (staffOf(staff) < 0 || hidden === 'hidden') continue;
    const a = number(from === '?' ? at : from) * 4, b = to === '?' ? a + 0.1 : number(to) * 4;
    for (const bar of bars.filter((q) => q.at > a - 0.01 && (q.at < b - 0.01 || Math.abs(q.at - a) < 0.01))) items.push({ at: bar.at, staff: staffOf(staff), voice: Number(voice), rest: true, whole: true, type: 1, dots: 0, keys: [] });
  }
  const key = [], low = [], clefs = [], ottavas = [], open = [null, null], was = [{}, {}];
  for (const [, id, at, , glyph, position, moved, shift, fifths] of raw.C) {
    const staff = staffOf(id), t = Object.keys(was[Math.max(0, staff)]).length ? number(at) * 4 : 0;
    if (staff < 0) continue;
    const clef = { 'clefs.G-2': 'G', 'clefs.F2': 'F' }[glyph + position], by = -Number(shift) / 7;
    if (!clef || Number(moved)) return { why: `clef ${glyph} ${position} ${moved}` };
    if (![0, 1, -1].includes(by)) return { why: 'two octaves up' };
    if (was[staff].clef !== clef) clefs.push([staff, t, clef]);
    if ((was[staff].by || 0) !== by) { if (open[staff]) { ottavas.push([staff, open[staff].t, t, open[staff].by]); open[staff] = null; } if (by) open[staff] = { t, by }; }
    if (staff === 0 && was[0].fifths !== fifths) key.push([t, Number(fifths)]);
    if (staff === 1 && was[1].fifths !== fifths) low.push([t, Number(fifths)]);
    was[staff] = { clef, by, fifths };
  }
  if (low.some(([t, f]) => key.findLast(([at]) => at <= t + 0.01)?.[1] !== f) || (low.length && key.some(([t, f]) => low.findLast(([at]) => at <= t + 0.01)?.[1] !== f))) return { why: 'two key signatures' };
  open.forEach((o, staff) => { if (o) ottavas.push([staff, o.t, Infinity, o.by]); });
  return { items, key, time, clefs, ottavas, ties: raw.T.map((t) => [t[1], t[2]]), bars: bars.map((b) => b.at) };
}

// Reads what force.ily wrote: how loud it is printed, in the form of js/force.js. null when nothing is.
export function readForce(file) {
  if (!fs.existsSync(file)) return null;
  const heads = new Map(), rows = { D: [], H: [], A: [], P: [] };
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const w = line.trim().split(' ');
    if (w[0] === 'SCORE' && heads.size) break; // like readDump(): the first one with notes
    if (w[0] === 'N') heads.set(w[1], [...(heads.get(w[1]) || []), Number(w[2])]); else rows[w[0]]?.push(w.slice(1));
  }
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, staves = [...heads].sort((a, b) => mean(b[1]) - mean(a[1])).map(([id]) => id);
  if (!staves.length || staves.length > 2) return null;
  const who = (id) => (staves.length > 1 && id === staves[1] ? 'L' : id === staves[0] ? 'R' : 'B'), beat = (t) => number(t) * 4, pedal = [];
  let down = null;
  for (const [at, way] of rows.P) { const t = beat(at); if (down != null && t > down) pedal.push([down, t]); down = way === 'down' ? t : null; }
  return {
    marks: rows.D.map(([staff, at, sign]) => [beat(at), who(staff), sign]).filter(([, , sign]) => readSign(sign)),
    hairs: rows.H.filter((h) => h[2] !== '?').map(([staff, from, to, way]) => [beat(from), beat(to), who(staff), way === 'louder' ? 1 : -1]).filter(([a, b]) => b > a),
    accents: rows.A.filter((a) => a[2] === 'accent' || a[2] === 'marcato').map(([staff, at, kind]) => [beat(at), who(staff), kind]), pedal,
  };
}
