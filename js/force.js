// How loud each note sounds and how long the pedal lets it ring, when the app plays a song.
// It follows the signs that are printed, and nothing else:
//   marks    [beat, who, sign]        p, mf, ff, sf, fp ...
//   hairs    [from, to, who, 1 | -1]  louder, softer
//   accents  [beat, who, kind]        accent, marcato
//   pedal    [down, up]
// who: R or L for the staff it stands at, B in between. A sign counts for both hands,
// unless the other staff has one of its own there: sources put a sign between the staves now at the one, now at the other.

const VOLUME = [0.2, 0.25, 0.32, 0.42, 0.53, 0.66, 0.8, 0.93, 1, 1.05]; // pppp to ffff, closer together than on a piano, for the small speaker of a phone
const PLAIN = 0.8, MF = 5, SOON = 20, LONGEST = 16; // beats: a pedal down for longer has lost its release in the source

// { level } from there on, { now } only for what is struck there, { more } by so much stronger there.
export function readSign(sign) {
  if (sign === 'mp') return { level: 4 };
  if (sign === 'mf') return { level: MF };
  const [, first, loud, soft] = /^(s?)(f*)(?:z?)(p*)$/.exec(sign) || [];
  if (loud && soft) return { now: 6.5, level: Math.max(0, 4 - soft.length) };
  if (!first && loud && !sign.includes('z')) return { level: Math.min(9, 5 + loud.length) };
  if (!first && soft && !loud) return { level: Math.max(0, 4 - soft.length) };
  if (sign.length > 1 && /^[rsfz]+$/.test(sign)) return { more: 1.5 };
  return null;
}

// The loudness of one hand along the song, as pieces { from, to, a, b } that follow each other.
function course(marks, hairs) {
  const signs = marks.map(([at, , sign]) => ({ at, ...readSign(sign) })).filter((s) => s.level != null).sort((x, y) => x.at - y.at), first = signs[0];
  // Before the first sign: mf. But a soft sign near the start, with nothing printed before it, says how the song begins.
  const start = first && first.level < MF && first.at <= SOON && ![...hairs, ...marks].some(([from]) => from < first.at) ? first.level : MF, line = [{ from: -Infinity, to: -Infinity, a: start, b: start }];
  const events = [...signs.map((s) => ({ at: s.at, level: s.level })), ...hairs.map(([from, to, , way]) => ({ at: from, to, way }))].sort((x, y) => x.at - y.at || (x.way ? 1 : 0) - (y.way ? 1 : 0));
  // A hairpin with no sign at its end goes one step from the last printed sign and never further, however many follow each other.
  let printed = start, before = 0; // before: which way the last such hairpin went since that sign
  for (const e of events) {
    const last = line.at(-1);
    if (!e.way) { line.push({ from: e.at, to: e.at, a: e.level, b: e.level }); printed = e.level; before = 0; continue; }
    if (e.at < last.to - 0.01 && Math.sign(last.b - last.a) === e.way) continue; // the same one, printed at both staves
    const inside = signs.find((s) => s.at > e.at + 0.01 && s.at < e.to - 0.01), to = inside ? inside.at : e.to, next = signs.find((s) => s.at > e.at + 0.01 && s.at <= to + 1.05), a = before === e.way && e.at > last.to + 0.51 ? printed : levelAt(line, e.at);
    const b = next && Math.sign(next.level - a) === e.way ? next.level : Math.max(printed - 1, Math.min(printed + 1, a + e.way));
    before = e.way;
    line.push({ from: e.at, to: Math.max(to, e.at + 0.01), a, b });
  }
  return line;
}
function levelAt(line, beat) {
  const p = line.findLast((q) => q.from <= beat + 0.01);
  return p.to <= beat || p.to === p.from ? p.b : p.a + ((p.b - p.a) * Math.max(0, beat - p.from)) / (p.to - p.from);
}

const volume = (level) => { const l = Math.max(0, Math.min(VOLUME.length - 1, level)), i = Math.min(VOLUME.length - 2, Math.floor(l)); return VOLUME[i] + (VOLUME[i + 1] - VOLUME[i]) * (l - i); };
export const hasLoudness = (force) => Boolean(force?.marks?.length || force?.hairs?.length);

// For every note { volume, until, held }: until is the beat where it stops sounding, held says that the pedal holds it.
export function shape(force, notes) {
  const { marks = [], hairs = [], accents = [], pedal: all = [] } = force || {}, pedal = all.filter(([a, b]) => b - a <= LONGEST), near = (a, b) => Math.abs(a - b) < 0.05, out = new Map(), loud = hasLoudness(force);
  const lines = {};
  for (const hand of ['R', 'L']) {
    const own = marks.filter(([, who]) => who === hand), ownHairs = hairs.filter(([, , who]) => who === hand);
    lines[hand] = course([...marks.filter(([at, who]) => who !== hand && !own.some((o) => near(o[0], at))), ...own], [...hairs.filter(([a, b, who]) => who !== hand && !ownHairs.some((o) => o[0] < b && o[1] > a)), ...ownHairs]);
  }
  for (const n of notes) {
    const here = ([at, who]) => near(at, n.start) && (who === n.hand || who === 'B'), end = n.start + n.dur, down = pedal.find(([a, b]) => a <= end + 0.01 && b > end + 0.01 && b > n.start);
    let level = levelAt(lines[n.hand], n.start);
    const sign = marks.filter(here).map(([, , s]) => readSign(s)).find((s) => s?.now || s?.more), accent = accents.find(here);
    if (sign) level = sign.now ?? level + sign.more; else if (accent) level += accent[2] === 'marcato' ? 1.5 : 1;
    out.set(n, { volume: loud || sign || accent ? volume(level) : PLAIN, until: down ? down[1] : end, held: Boolean(down) });
  }
  // A song that never gets loud is played as loud as the others: only the differences are printed.
  const most = Math.max(...[...out.values()].map((s) => s.volume));
  if (most < PLAIN) for (const s of out.values()) s.volume *= PLAIN / most;
  return out;
}
