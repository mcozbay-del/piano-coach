// Builds library/ from the two free collections. See README.md in this folder.
// node build.mjs <mutopia dir> <pdmx dir>
import fs from 'node:fs';
import path from 'node:path';
import { splitHands } from '../../js/score/hands.js';

const [mutopia, pdmx] = process.argv.slice(2), here = import.meta.dirname, out = path.join(here, '../../library');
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

// 1 easy, 2 medium, 3 hard, from the busier bars: how many keys a second, how many at once, how many black ones.
function level(p, title, by) {
  const real = p.notes.filter((n) => !n[6]), counts = p.starts.slice(1).map((end, i) => real.filter((n) => n[1] >= p.starts[i] - 0.01 && n[1] < end - 0.01).length / Math.max(1, end - p.starts[i])).sort((x, y) => x - y);
  const rate = counts[Math.floor(counts.length * 0.8)] * (Math.max(66, Math.min(200, p.bpm)) / 60);
  const thick = real.length / new Set(real.map((n) => n[1])).size, black = real.filter((n) => n[4].length > 1).length / real.length;
  p.hard = rate * 0.5 + (thick - 1) * 0.5 + black * 1.4 + (p.notes.some((n) => n[3] === 'L') ? 0.3 : 0);
  if (/Sonata(?! facile)/.test(title) && /Beethoven|Mozart/.test(by) && !/Op\. 49|Moonlight Sonata, 1st/.test(title)) return 3;
  return p.hard < 2.9 ? 1 : p.hard < 5.3 ? 2 : 3;
}

// ---------- the two sources ----------

const songs = [], refused = [];
function add(pick, piece, credit) {
  if (pick.bpm) { piece.bpm = pick.bpm; piece.guessed = false; }
  if (!piece.bpm) { piece.bpm = 84; piece.guessed = true; }
  const why = check(piece);
  if (why) { refused.push(`${pick.key} ${pick.title}: ${why}`); return; }
  let id = slug(pick.title.length > 24 ? pick.title : `${pick.title} ${pick.by.split(' ').at(-1)}`);
  while (songs.some((s) => s.id === id)) id += '-2';
  songs.push({ id, title: pick.title, by: pick.by, also: pick.also, level: level(piece, pick.title, pick.by), bars: piece.starts.length - 1, left: piece.notes.some((n) => n[3] === 'L'), key: pick.key, piece: { ...piece, odd: undefined }, credit, odd: piece.odd });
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
  add({ ...pick, by }, { bpm: s.bpm, beats: s.beats, starts: s.starts, notes: s.notes, repeats: s.rep }, { from: 'Mutopia Project', who: x.maint, licence, url: `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${x.foot.split('-').at(-1)}` });
}

const scores = new Map(json(`${pdmx}/cand.json`).map((x) => [path.basename(x.path, '.json'), x]));
// PDMX's own conversion sometimes writes a bar's first voice and then its second, as if one followed the other.
// When the bars are exactly twice as long as they should be, the voices can be put back together.
function unfold(notes, starts, time) {
  const end = Math.max(...notes.map((n) => n.start + n.dur)), all = [...starts, end], lengths = all.slice(1).map((s, i) => s - all[i]);
  if (starts.length < 4 || lengths.some((l) => l > 2 * time + 0.01) || lengths.filter((l) => Math.abs(l - 2 * time) < 0.01).length < lengths.length * 0.75) return;
  const half = lengths.map((l, i) => (i === lengths.length - 1 && l > time ? time : l / 2)), fresh = half.map((_, i) => r3(half.slice(0, i).reduce((a, b) => a + b, 0)));
  for (const n of notes) {
    const bar = starts.findLastIndex((s) => s <= n.start + 0.01), at = n.start - starts[bar], low = at >= half[bar] - 0.01;
    n.start = fresh[bar] + at - (low ? half[bar] : 0);
  }
  starts.splice(0, starts.length, ...fresh);
}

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

const r3 = (v) => Math.round(v * 1000) / 1000;
for (const pick of picks('pdmx.txt')) {
  if (songs.some((s) => s.title === pick.title && s.by === pick.by)) continue; // Mutopia's has the real hands
  const [, x] = [...scores].find(([h]) => h.startsWith(pick.key)), j = json(`${pdmx}/x/PDMX/${x.path}`), q = j.resolution;
  const info = json(`${pdmx}/x/PDMX/${x.meta}`).data.score;
  const notes = j.tracks.flatMap((t) => t.notes).map((n) => ({ pitch: n.pitch, start: n.time / q, dur: n.duration / q, written: n.pitch_str, grace: n.is_grace }));
  let signs = j.time_signatures;
  const beats = !signs.length ? null : (signs.length > 1 && signs[1].time < j.song_length / 4 ? signs[1] : signs[0]);
  const end = Math.max(...notes.map((n) => n.start + n.dur)), starts = [...new Set(j.barlines.map((b) => r3(b.time / q)))].sort((a, b) => a - b).filter((b) => b < end - 0.01);
  const time = beats ? (beats.numerator * 4) / beats.denominator : 4;
  unfold(notes, starts, time);
  shareHands(pick.key, notes, starts);
  const last = Math.max(...notes.map((n) => n.start + n.dur));
  starts.push(r3(Math.max(last, starts.at(-1) + (starts.length > 1 ? Math.min(time, last - starts.at(-1)) : time))));
  const tempo = j.tempos[0], given = tempo && (tempo.qpm !== 120 || tempo.text);
  // PDMX's own conversion garbles some bars with several voices; their length then no longer fits the time signature.
  const wrong = starts.slice(1, -1).filter((s, i) => { const sign = signs.findLast((t) => t.time / q <= starts[i] + 0.01) || signs[0], want = sign ? (sign.numerator * 4) / sign.denominator : 4; return s - starts[i] > want + 0.02 || (i > 0 && s - starts[i] < want - 0.02); }).length;
  if (wrong > Math.max(2, starts.length * 0.02)) { refused.push(`${pick.key} ${pick.title}: ${wrong} of ${starts.length - 1} bars garbled`); continue; }
  add(pick, {
    bpm: given ? Math.round(tempo.qpm) : 0, beats: time, starts, repeats: j.barlines.some((b) => /repeat/.test(b.subtype)),
    notes: notes.map((n) => [n.pitch, r3(n.start), r3(n.grace ? 0.12 : n.dur), n.hand, n.written, 0, n.grace ? 1 : 0]).filter((n) => n[2] > 0).sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  }, { from: 'PDMX', who: info.user.name, licence: LICENCES[x.lic], url: `https://musescore.com/score/${info.id}` });
}

// ---------- write ----------

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
songs.sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
let size = 0;
for (const s of songs) {
  const { piece } = s, text = JSON.stringify({ bpm: piece.bpm, guessedBpm: piece.guessed || undefined, beats: piece.beats, starts: piece.starts, repeats: piece.repeats || undefined, credit: s.credit, notes: piece.notes });
  fs.writeFileSync(`${out}/${s.id}.json`, text);
  size += text.length;
}
const index = songs.map((s) => [s.id, s.title, s.by, s.also, s.level, s.bars, s.left ? 1 : 0, tags(s)].filter((v, i) => i < 7 || v));
function tags(s) { return (CHRISTMAS.test(`${s.title} ${s.also}`) ? 'x' : '') + (KNOWN.test(s.title) ? 'k' : ''); }
fs.writeFileSync(`${out}/index.json`, `[\n${index.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
fs.writeFileSync('/tmp/cat-report.txt', songs.map((s) => `${s.key.padEnd(12)} ${s.piece.hard.toFixed(2)} L${s.level} ${String(s.piece.bpm).padStart(3)}${s.piece.guessed ? '?' : ' '} beats ${s.piece.beats} bars ${s.bars} n ${s.piece.notes.length} odd ${s.odd.toFixed(2)} ${s.piece.repeats ? 'rep' : ''} | ${s.title} | ${s.by} | ${s.credit.licence}`).join('\n'));
console.log(`${songs.length} pieces, ${(size / 1e6).toFixed(1)} MB. Left out ${refused.length}:\n${refused.join('\n')}`);
