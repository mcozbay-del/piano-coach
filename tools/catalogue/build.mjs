// Builds library/ from the two free collections. See README.md in this folder.
// node build.mjs <mutopia dir> <pdmx dir>
import fs from 'node:fs';
import path from 'node:path';
import { tempoMap, bpmAt, songById, atLevel } from '../../js/songs.js';
import { splitHands } from '../../js/score/hands.js';
import { readMusicXml } from '../../js/score/musicxml.js';
import { printed, pack, unpack } from '../../js/score/printed.js';
import { engrave } from '../../js/sheet.js';
import { faults as misread, readable } from '../../js/check.js';
import { readDump, readForce } from './lily.mjs';
import { JSDOM } from 'jsdom';

globalThis.DOMParser = new JSDOM('').window.DOMParser;

const [mutopia, pdmx] = process.argv.slice(2), here = import.meta.dirname, out = path.join(here, '../../library');
const r3 = (v) => Math.round(v * 1000) / 1000;
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const picks = (f) => fs.readFileSync(path.join(here, f), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => { const [key, title, by = '', also = '', bpm = '', licence = ''] = l.split('|').map((v) => v.trim()); return { key, title, by, also, bpm: Number(bpm), licence }; });
const COMPOSERS = {
  AdamA: 'Adolphe Adam', AlbenizIMF: 'Isaac Albéniz', AlkanCV: 'Charles-Valentin Alkan', AndreJ: 'Johann André', AscherJ: 'Joseph Ascher', BachJS: 'J. S. Bach', BeethovenLv: 'Ludwig van Beethoven', BendaJA: 'Georg Benda', BizetG: 'Georges Bizet', BlumenthalJ: 'Jacques Blumenthal', BrahmsJ: 'Johannes Brahms', BurgmullerJFF: 'Friedrich Burgmüller', ChopinFF: 'Frédéric Chopin', ClementiM: 'Muzio Clementi', CzernyC: 'Carl Czerny', DebussyC: 'Claude Debussy', DussekJL: 'Jan Ladislav Dussek', FieldJ: 'John Field', FrobergerJJ: 'J. J. Froberger', GobbaertsL: 'Louis Gobbaerts', GottschalkLM: 'L. M. Gottschalk', GriegE: 'Edvard Grieg', HandelGF: 'G. F. Handel', HunterC: 'Charles Hunter', JoplinS: 'Scott Joplin', Kruetzer: 'Rodolphe Kreutzer', KuhlauF: 'Friedrich Kuhlau', LisztF: 'Franz Liszt', 'Mendelssohn-BartholdyF': 'Felix Mendelssohn', MinkusLA: 'Ludwig Minkus', MozartWA: 'W. A. Mozart', MuellerAE: 'A. E. Müller', MussorgskyM: 'Modest Mussorgsky', PeaseAH: 'Alfred Pease', PejacsevichD: 'Dora Pejačević', PleyelIJ: 'Ignaz Pleyel', RachmaninoffS: 'Sergei Rachmaninoff', 'Rimsky-KorsakovN': 'N. Rimsky-Korsakov', SatieE: 'Erik Satie', ScarlattiD: 'Domenico Scarlatti', SchubertF: 'Franz Schubert', SchumannR: 'Robert Schumann', ScriabinA: 'Alexander Scriabin', SousaJP: 'John Philip Sousa', Spagnoletti: 'P. Spagnoletti', StanchinskyAV: 'Alexei Stanchinsky', StraussJJ: 'Johann Strauss II', TchaikovskyPI: 'P. I. Tchaikovsky', TurpinT: 'Tom Turpin', VerdiG: 'Giuseppe Verdi', WanhalJ: 'J. B. Vanhal', Yaniewicz: 'Feliks Janiewicz',
};
const BURGMULLER = { 'La Candeur': '1', "l'Arabesque": '2', 'La Pastorale': '3', 'La Petite Réunion': '4', Innocence: '5', Progrès: '6', 'Le Courant Limpide': '7', 'La Gracieuse': '8', 'La Chasse': '9', 'Tendre Fleur': '10', 'La Bergeronnette': '11', "L'Adieu": '12', Consolation: '13', 'La Styrienne': '14', Ballade: '15', 'Douce Plainte': '16', 'La Babillarde': '17', Inquiétude: '18' };
const LICENCES = { 'CC0-1.0': 'CC0', 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'cc-zero': 'CC0', publicdomain: 'Public domain' };
// What a player most likely means by a composer's name. These come first.
const KNOWN = /^(gnossienne|gymnop|für elise|moonlight sonata, 1st|ode to joy|pathétique sonata, 2nd|clair de lune|nocturne,? .*op\. ?9,? no\. ?2|prelude, op\. 28 no\. (4|7|15)|waltz.*(op\. 64|a minor)|funeral march|fantaisie-impromptu|prelude in c major, bwv 846|minuet in g|invention.*(no\. )?1\b|air on the|jesu, joy|turkish march|sonata facile|canon in d|the entertainer|maple leaf|swan lake|dance of the sugar|in the hall of|morning mood|träumerei|the happy farmer|la candeur|l'arabesque|arabesque no\. 1|liebestraum|la campanella|spring|the blue danube|lullaby|ave maria|sarabande|the wild horseman|old french song|solace)/i;
const CHRISTMAS = /jingle|deck the hall|we wish you|holy night|christmas tree|\bmanger|three kings|\bcarol\b|silent night|joy to the world|first noel|herald angel|come, all ye|what child|greensleeves|god rest|wenceslas|bethlehem|angels we have|angels from the realms|holly and the ivy|days of christmas|midnight clear|emmanuel|royal david|bleak midwinter|lo, how a rose|christians sing|heaven above to earth|kontakion|knecht ruprecht|good christian/i;
const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- what makes a score fit to play ----------

function check(p) {
  const { notes, starts } = p, bars = starts.length - 1, real = notes.filter((n) => !n[6]);
  if (bars < 4 || real.length < 24) return 'too short';
  if (notes.length > 6000) return 'too long';
  if (notes.some((n) => n[0] < 21 || n[0] > 108)) return 'notes outside the piano';
  const filled = new Set(real.flatMap((n) => { const a = starts.findLastIndex((s) => s <= n[1] + 0.01), b = starts.findLastIndex((s) => s < n[1] + n[2] - 0.01); return Array.from({ length: Math.max(1, b - a + 1) }, (_, i) => a + i); }));
  if (bars - filled.size > Math.max(1, bars * 0.05)) return `${bars - filled.size} of ${bars} bars empty`;
  let last = 0, silent = 0;
  for (const n of real) { if (n[1] > last + 0.01) silent += n[1] - last; last = Math.max(last, n[1] + n[2]); }
  if (silent > last * 0.15) return `${Math.round((100 * silent) / last)}% silence`;
  const lengths = starts.slice(1).map((s, i) => s - starts[i]), odd = lengths.slice(1, -1).filter((l) => Math.abs(l - p.beats) > 0.02).length;
  if (lengths.some((l) => l <= 0)) return 'bars out of order';
  p.odd = odd / bars;
  // A hand never holds much more than five keys or stretches far beyond an octave for long.
  const moments = new Map();
  for (const n of real) { const k = `${n[3]}${n[1]}`; moments.set(k, [...(moments.get(k) || []), n[0]]); }
  const wild = [...moments.values()].filter((v) => v.length > 6 || Math.max(...v) - Math.min(...v) > 17).length;
  if (wild > moments.size * 0.1) return `${Math.round((100 * wild) / moments.size)}% of chords do not fit a hand`;
  return '';
}

// 1 easy, 2 medium, 3 hard. The weights were fitted to 53 well-known pieces whose level teachers agree on.
function level(p) {
  const real = p.notes.filter((n) => !n[6]), bpmOf = (beat) => bpmAt(p, beat);
  const bars = p.starts.slice(1).map((to, i) => ({ from: p.starts[i], to })).filter((b) => b.to - b.from > 0.9);
  const busy = (starts) => {
    const rates = bars.map(({ from, to }) => starts.filter((s) => s >= from - 0.01 && s < to - 0.01).length / (((to - from) * 60) / Math.max(50, Math.min(220, bpmOf(from))))).sort((x, y) => x - y);
    return rates[Math.floor(rates.length * 0.8)] || 0;
  };
  const strikes = { R: strikesOf(real, 'R'), L: strikesOf(real, 'L') }, all = [...strikes.R, ...strikes.L];
  const wide = all.filter((s) => s.high - s.low > 9 || s.count > 3).length / all.length;
  const leaps = Object.values(strikes).flatMap((l) => l.slice(1).filter((s, i) => Math.abs(s.low + s.high - l[i].low - l[i].high) > 18)).length / all.length;
  const right = new Set(strikes.R.map((s) => s.start)), left = strikes.L.map((s) => s.start), apart = left.filter((s) => !right.has(s)).length / new Set([...right, ...left]).size;
  p.hard = 0.16 * Math.max(...Object.values(strikes).map((l) => busy(l.map((s) => s.start)))) + 0.06 * busy(real.map((n) => n[1]))
    + 3.55 * wide + 0.79 * leaps + 1.55 * (real.filter((n) => n[4].length > 1).length / real.length) + 0.79 * apart + (left.length ? 0.4 : 0) + 0.44 * Math.min(1, (p.starts.length - 1) / 80);
  return p.hard < 1.61 ? 1 : p.hard < 2.82 ? 2 : 3;
}

// Every moment a hand presses something: { start, low, high, count }.
function strikesOf(notes, hand) {
  const found = new Map();
  for (const n of notes) if (n[3] === hand) { const s = found.get(n[1]) || { start: n[1], low: 999, high: 0, count: 0 }; s.low = Math.min(s.low, n[0]); s.high = Math.max(s.high, n[0]); s.count++; found.set(n[1], s); }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

// Reasons not to trust the notes or the hands yet. Many of them keep a piece out; a few are told to the player.
function faults(p) {
  const real = p.notes.filter((n) => !n[6]), R = strikesOf(real, 'R'), L = strikesOf(real, 'L');
  const stretch = [...R, ...L].filter((s) => s.high - s.low > 16).length; // more than a tenth
  // The right hand strikes something while it still holds a key too far away.
  const mine = real.filter((n) => n[3] === 'R');
  const torn = R.filter((s) => s.high - s.low <= 16 && mine.some((n) => n[1] < s.start - 0.01 && n[1] > s.start - 8 && n[1] + n[2] > s.start + 0.13 && Math.max(n[0], s.high) - Math.min(n[0], s.low) > 16)).length;
  // One hand has everything although the piece spans the whole keyboard.
  const idle = p.starts.slice(1).filter((to, i) => { const here = real.filter((n) => n[1] >= p.starts[i] - 0.01 && n[1] < to - 0.01), hands = new Set(here.map((n) => n[3])), pitches = here.map((n) => n[0]); return hands.size === 1 && Math.max(...pitches) - Math.min(...pitches) > 28; }).length;
  const moments = R.length + L.length, out = { lost: p.lost || 0, stretch, torn, idle };
  const share = Math.max((3 * out.lost) / moments, stretch / moments, torn / moments, idle / (8 * p.starts.length));
  return { ...out, share };
}

// ---------- the two sources ----------

// notes.txt: single notes that a print shows to be wrong.
const repairs = picks('notes.txt').map(({ key }) => key.split(' '));
function repair(key, p) {
  for (const [, bar, beat, pitch, what, extra, name] of repairs.filter(([k]) => k === key)) {
    const at = p.starts[bar - 1] + Number(beat), here = (n) => n[0] === Number(pitch) && Math.abs(n[1] - at) < 0.02;
    const note = p.notes.find(here);
    if (what[0] === '+') p.notes.push([Number(pitch), at, Number(what), extra, name, 0, 0]);
    else if (!note) throw new Error(`${key}: nothing to correct in bar ${bar}`);
    else if (what === 'tie') {
      const before = p.notes.find((n) => n[0] === note[0] && Math.abs(n[1] + n[2] - at) < 0.02);
      before[2] = r3(before[2] + note[2]);
      p.notes = p.notes.filter((n) => n !== note);
    } else if (what === 'long') note[2] = Number(extra);
    else if (what === 'late') { note[1] = r3(note[1] + Number(extra)); note[2] = r3(note[2] - Number(extra)); }
    else { note[0] = Number(what); note[4] = extra; }
  }
  // An upbeat that has only a rest in it is no bar for a player.
  const [, first] = p.starts;
  if (first < p.beats / 2 && !p.notes.some((n) => !n[6] && n[1] < first - 0.01)) {
    p.starts = p.starts.slice(1).map((s) => r3(s - first));
    p.moved = first;
    p.speeds = p.speeds.map(([at, v]) => [Math.max(0, r3(at - first)), v]);
    for (const n of p.notes) n[1] = Math.max(0, r3(n[1] - first));
  }
  p.notes.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

// How the source prints the piece, small, or null: then the app shows no sheet of it. See js/score/printed.js.
const unprinted = [];
function sheetOf(pick, p) {
  let print = p.print?.();
  if (!print) print = { why: 'no print' };
  if (p.moved && print.items) {
    const back = (t) => Math.max(0, t - p.moved);
    print = { ...print, items: print.items.filter((q) => q.at > p.moved - 0.01).map((q) => ({ ...q, at: back(q.at) })), key: print.key.map(([t, ...v]) => [back(t), ...v]), time: print.time.map(([t, ...v]) => [back(t), ...v]), clefs: print.clefs.map(([s, t, ...v]) => [s, back(t), ...v]), ottavas: (print.ottavas || []).map(([s, a, b, v]) => [s, back(a), back(b), v]) };
  }
  const notes = p.notes.map(([pitch, start, dur, hand, written, , grace]) => ({ pitch, start, dur, hand, written, ...(grace ? { grace: true } : {}) }));
  let { score, why } = print.why ? print : printed(print, p.starts, notes);
  if (score) {
    score = pack(score);
    // Read back from the paper at each level. Without the full one there is no sheet; the app looks again at the others.
    const sheet = engrave({ ...atLevel({ notes, bars: p.starts.length - 1, barStarts: p.starts, beatsPerBar: p.beats }, 'full'), score: unpack(score) }), found = sheet.rough.length ? `bars ${sheet.rough.slice(0, 4).join()} do not add up` : misread(sheet)[0] || (readable(sheet) ? '' : 'too crowded to read');
    if (found) why = found.text ? `reads wrong in bar ${found.bar}: ${found.kind}, ${found.text}` : found;
  }
  if (why) unprinted.push(`${pick.key} ${pick.title}: ${why}`);
  return why ? null : score;
}

// The printed loudness and pedal, moved along with the notes. Empty lists are left out.
function forceOf(p) {
  const back = (t) => r3(Math.max(0, t - (p.moved || 0))), f = p.force;
  if (!f) return undefined;
  const same = new Set(), once = (row) => { const k = row.join(); if (same.has(k)) return false; same.add(k); return true; }, end = p.starts.at(-1);
  const out = { marks: f.marks?.map(([t, ...v]) => [back(t), ...v]), hairs: f.hairs?.map(([a, b, ...v]) => [back(a), back(b), ...v]), accents: f.accents?.map(([t, ...v]) => [back(t), ...v]), pedal: f.pedal?.map(([a, b]) => [back(a), back(b)]) };
  const kept = Object.entries(out).map(([name, rows]) => [name, (rows || []).filter((row) => row[0] < end && once([name, ...row])).sort((a, b) => a[0] - b[0])]).filter(([, rows]) => rows.length);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

const songs = [], refused = [];
const typical = new Map(picks('typical.txt').map(({ key }) => key.split(' ')).map(([key, bpm, how]) => [key, { bpm: Number(bpm), recorded: how === 'recorded' }]));
function add(pick, piece, credit) {
  repair(pick.key, piece);
  Object.assign(piece, pick.bpm ? { bpm: pick.bpm, guessed: false } : tempoMap(piece.speeds, piece.starts.at(-1)));
  const usual = typical.get(pick.key);
  if (usual) { delete piece.tempos; Object.assign(piece, { bpm: usual.bpm, guessed: usual.recorded ? 'recorded' : true }); }
  if (!piece.bpm) { piece.bpm = 84; piece.guessed = true; }
  piece.faults = faults(piece);
  const why = check(piece) || (piece.faults.share > 0.08 ? `hands or ties doubtful ${JSON.stringify(piece.faults)}` : '');
  if (why) { refused.push(`${pick.key} ${pick.title}: ${why}`); return; }
  let id = slug(pick.title.length > 24 ? pick.title : `${pick.title} ${pick.by.split(' ').at(-1)}`);
  while (songs.some((s) => s.id === id)) id += '-2';
  songs.push({ id, title: pick.title, by: pick.by, also: pick.also, level: level(piece), bars: piece.starts.length - 1, left: piece.notes.some((n) => n[3] === 'L'), key: pick.key, sheet: sheetOf(pick, piece), piece: { ...piece, odd: undefined }, credit, odd: piece.odd });
}

const piano = json(`${mutopia}/piano.json`), hymns = json(`${mutopia}/hymn.json`), chosen = new Map(picks('mutopia.txt').map((p) => [p.key, p]));
const speeds = new Map(fs.readFileSync(path.join(here, 'speeds.txt'), 'utf8').split('\n').map((l) => l.split(' ')));
const seen = new Set();
for (const s of json(`${mutopia}/mut.json`)) {
  const job = s.id, x = job[0] === 'h' ? hymns[job.slice(1)] : piano[job.slice(1).split('-')[0]];
  let pick = chosen.get(job);
  const licence = pick?.licence || LICENCES[x?.lic];
  if (!x || job.includes('-') || !licence) continue;
  if (pick?.title === '-' || (!pick && (job[0] === 'h' || !COMPOSERS[x.comp]))) continue;
  if (!pick) {
    let title = x.title, also = '';
    if (x.comp === 'BurgmullerJFF') { also = 'Études, 25 easy studies'; title = `${title[0].toUpperCase()}${title.slice(1).toLowerCase()}, Op. 100 No. ${BURGMULLER[x.title]}`; }
    else if (x.comp === 'ChopinFF' && /^Prélude \d+$/.test(title)) { title = `Prelude, Op. 28 No. ${title.split(' ')[1]}`; also = 'Prelüd'; }
    else if (x.comp === 'ChopinFF' && /^Prelude: Op/.test(title)) title = title.replace(':', ',').replace('28, No', '28 No');
    else if (x.comp === 'CzernyC') title = x.opus.includes('821') ? `Eight-bar exercise ${x.title.match(/\d+$/)[0]}, Op. 821` : `Melodic exercise ${x.title.match(/\d+$/)[0]}, Op. 840`;
    else if (x.opus && !/Op\.0/.test(x.opus) && !title.includes(x.opus)) title += `, ${x.opus.replace(/^Opus?\s?/, 'Op. ').replace(/BWV(\d)/, 'BWV $1').replace(/^O (\d+) ?n°/, 'Op. $1 No. ')}`;
    if (x.comp === 'VerdiG') continue; // opera scenes, not piano pieces
    pick = { key: job, title, by: '', also, bpm: Number(speeds.get(job)) || 0 };
  }
  const by = pick.by || COMPOSERS[x.comp], same = by + s.notes.slice(0, 60).map((n) => n[0]).join();
  if (seen.has(same)) continue;
  seen.add(same);
  add({ ...pick, by }, { speeds: s.speeds, lost: s.lost, beats: s.beats, starts: s.starts, notes: s.notes, repeats: s.rep, force: readForce(`${mutopia}/force/${job}.txt`), print: () => { const f = `${mutopia}/sheet/${job}.txt`; return fs.existsSync(f) ? readDump(f) : null; } }, { from: 'Mutopia Project', who: x.maint, licence, url: `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${x.foot.split('-').at(-1)}`, ...(x.own ? { simple: true } : {}) });
}

const scores = new Map(json(`${pdmx}/cand.json`).map((x) => [path.basename(x.path, '.json'), x]));
// hands.txt corrects the guess: "key from-to pitch" gives everything below that pitch to the left hand.
const cuts = picks('hands.txt').map(({ key }) => key.split(' '));
function shareHands(key, notes, starts) {
  // Two voices on one key are one key press.
  for (let i = notes.length - 1; i >= 0; i--) {
    const twin = notes.find((n, k) => k < i && !n.grace && !notes[i].grace && n.pitch === notes[i].pitch && Math.abs(n.start - notes[i].start) < 0.02);
    if (twin) { twin.dur = Math.max(twin.dur, notes[i].dur); twin.both = true; notes.splice(i, 1); }
  }
  splitHands(notes);
  for (const [, bars, pitch] of cuts.filter(([k]) => k === key)) {
    const [from, to] = bars.split('-').map(Number);
    for (const n of notes) {
      const bar = starts.findLastIndex((s) => s <= n.start + 0.01) + 1;
      // A key both voices share, or a note alone before the left hand has come in, belongs to the tune.
      if (bar >= from && bar <= to) n.hand = n.pitch < Number(pitch) && !n.both && n.start >= (from === 1 ? opening(notes, Number(pitch)) : 0) ? 'L' : 'R';
    }
  }
}
// Where the accompaniment starts: the first note well below the cut.
const opening = (notes, pitch) => Math.min(...notes.filter((n) => n.pitch < pitch - 3).map((n) => n.start));

for (const pick of picks('pdmx.txt')) {
  if (songs.some((s) => s.title === pick.title && s.by === pick.by)) continue; // Mutopia's has the real hands
  const [hash, x] = [...scores].find(([h]) => h.startsWith(pick.key)), file = `${pdmx}/mxl/${hash}.mxl`;
  // PDMX's own note files (data/) let voices drift apart and ignore 8va lines, so only the MusicXML is used.
  if (!fs.existsSync(file)) { refused.push(`${pick.key} ${pick.title}: no MusicXML`); continue; }
  const info = json(`${pdmx}/x/PDMX/${x.meta}`).data.score, score = await readMusicXml(new Uint8Array(fs.readFileSync(file)));
  const { bars, notes, beatsPerBar: beats } = score, starts = [...bars.map((b) => r3(b.start)), r3(bars.at(-1).start + bars.at(-1).length)];
  if (score.skippedStaves) { refused.push(`${pick.key} ${pick.title}: more than one player`); continue; }
  const wrong = bars.filter((b) => b.doubtful).length;
  if (wrong) { refused.push(`${pick.key} ${pick.title}: ${wrong} of ${bars.length} bars do not add up`); continue; }
  if (score.guessedHands) shareHands(pick.key, notes, starts);
  add(pick, {
    print: () => score.print, force: score.force,
    guessedHands: score.guessedHands, speeds: score.tempos || (score.bpm ? [[0, score.bpm]] : []), beats, starts, repeats: score.repeats,
    notes: notes.map((n) => [n.pitch, r3(n.start), r3(n.dur), n.hand, n.written, 0, n.grace ? 1 : 0]).filter((n) => n[2] > 0).sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  }, { from: 'PDMX', who: info.user.name, licence: LICENCES[x.lic], url: `https://musescore.com/score/${info.id}` });
}

// ---------- write ----------

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(`${out}/sheets`, { recursive: true });
songs.sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
let size = 0;
for (const s of songs) {
  const { piece } = s, text = JSON.stringify({ bpm: piece.bpm, tempos: piece.tempos, guessedBpm: piece.guessed || undefined, unchecked: piece.faults.share > 0.02 || undefined, beats: piece.beats, starts: piece.starts, repeats: piece.repeats || undefined, guessedHands: piece.guessedHands || undefined, credit: s.credit, force: forceOf(piece), notes: piece.notes });
  fs.writeFileSync(`${out}/${s.id}.json`, text);
  size += text.length;
  if (s.sheet) fs.writeFileSync(`${out}/sheets/${s.id}.json`, JSON.stringify(s.sheet));
}
// The one song of js/songs.js whose print matters: Gnossienne No. 1 has no bar lines, so the app adds them.
const satie = songById('gnossienne'), page = printed({ ...readDump(`${mutopia}/sheet/gn1.txt`), addedBars: true }, Array.from({ length: satie.bars + 1 }, (_, i) => i * satie.beatsPerBar), satie.notes);
if (page.why) throw new Error(page.why);
fs.writeFileSync(`${out}/sheets/gnossienne.json`, JSON.stringify(pack(page.score)));
const index = songs.map((s) => [s.id, s.title, s.by, s.also, s.level, s.bars, s.left ? 1 : 0, tags(s)].filter((v, i) => i < 7 || v));
function tags(s) { return (CHRISTMAS.test(`${s.title} ${s.also}`) ? 'x' : '') + (KNOWN.test(s.title) ? 'k' : '') + (s.sheet ? 's' : ''); }
fs.writeFileSync(`${out}/index.json`, `[\n${index.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
// How long each piece takes, to find speeds that cannot be right.
const minutes = ({ piece: p }) => (p.tempos || [[0, p.bpm]]).reduce((t, [at, bpm], i, all) => t + ((all[i + 1]?.[0] ?? p.starts.at(-1)) - at) / bpm, 0);
const dense = (s) => new Set(s.piece.notes.map((n) => n[1])).size / minutes(s) / 60;
fs.writeFileSync('/tmp/cat-odd.txt', songs.filter((s) => minutes(s) > 11 || dense(s) < 0.9 || dense(s) > 12).map((s) => `${s.key} ${s.title} | ${s.by}: ${minutes(s).toFixed(1)} min, ${dense(s).toFixed(1)} a second, ${JSON.stringify((s.piece.tempos || [[0, s.piece.bpm]]).slice(0, 8))}${s.piece.guessed ? ' guessed' : ''}`).join('\n'));
fs.writeFileSync('/tmp/cat-report.txt', songs.map((s) => `${s.key.padEnd(12)} ${s.piece.hard.toFixed(2)} L${s.level} ${String(s.piece.bpm).padStart(3)}${s.piece.guessed ? '?' : ' '} beats ${s.piece.beats} bars ${s.bars} n ${s.piece.notes.length} odd ${s.odd.toFixed(2)} ${s.piece.repeats ? 'rep' : ''} ${JSON.stringify(s.piece.faults)} | ${s.title} | ${s.by} | ${s.credit.licence}`).join('\n'));
console.log(`${songs.length} pieces, ${(size / 1e6).toFixed(1)} MB. Left out ${refused.length}:\n${refused.join('\n')}`);
console.log(`\n${songs.length - unprinted.length} have a sheet. No sheet for ${unprinted.length}:\n${unprinted.join('\n')}`);
