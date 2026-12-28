// Reads MusicXML, plain or compressed (.mxl), into the same form the PDF reader gives.

import { splitHands } from './hands.js';
import { tempoMap } from '../songs.js';
import { fail } from './fail.js';
import { readSign } from '../force.js';

const TYPES = { breve: 0.5, whole: 1, half: 2, quarter: 4, eighth: 8, '16th': 16, '32nd': 32, '64th': 64 };
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// A .mxl file is a zip archive. This reads its files without a library.
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) fail('broken');
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameSize = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize)), local = view.getUint32(at + 42, true);
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), packed = bytes.slice(from, from + size);
    files.set(name, async () => (method ? new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : packed));
    at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

const parse = (bytes) => {
  const wide = bytes[0] === 0xff || bytes[0] === 0xfe;
  const doc = new DOMParser().parseFromString(new TextDecoder(wide ? 'utf-16' : 'utf-8').decode(bytes), 'application/xml');
  if (doc.querySelector('parsererror')) fail('broken');
  return doc;
};

export async function readMusicXml(bytes) {
  let doc;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = await unzip(bytes), index = files.get('META-INF/container.xml');
    const path = index ? parse(await index()).querySelector('rootfile')?.getAttribute('full-path') : [...files.keys()].find((n) => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META'));
    if (!files.has(path)) fail('none');
    doc = parse(await files.get(path)());
  } else doc = parse(bytes);
  const parts = [...doc.querySelectorAll('score-partwise > part')];
  if (!parts.length) fail('none');
  const text = (el, sel) => el.querySelector(sel)?.textContent.trim() || '';
  const staves = (p) => Math.max(1, ...[...p.querySelectorAll('attributes > staves')].map((s) => Number(s.textContent)));
  // The piano is the part with two staves. Otherwise two parts are taken as two hands.
  const piano = parts.findLast((p) => staves(p) === 2);
  const use = piano ? [piano] : parts.slice(-2), notes = [], bars = [];
  let beatsPerBar = 4;
  const speeds = [], ottavas = []; // stretches under an 8va sign: { hand, from, to, by }
  // The print as it stands, for the sheet: see printed.js.
  const print = { items: [], key: [], time: [], clefs: [], ottavas: [] }, second = (el) => (piano ? (text(el, 'staff') === '2' ? 1 : 0) : null);
  let graces = 0;
  const force = { marks: [], hairs: [], accents: [], pedal: [] }, loud = { accent: 'accent', 'strong-accent': 'marcato' }; // see js/force.js
  use.forEach((part, partNumber) => {
    let start = 0, division = 1, beats = 4;
    const wedges = new Map();
    const ties = new Map();
    [...part.children].filter((m) => m.tagName === 'measure').forEach((measure, number) => {
      let at = 0, last = 0, long = 0, astray = false;
      const ends = new Map(), voices = new Map(); // where each voice stops, and which voices each staff has
      for (const el of measure.children) {
        if (el.tagName === 'attributes') {
          division = Number(text(el, 'divisions')) || division;
          if (!partNumber && el.querySelector('key > fifths')) print.key.push([start + at, Number(text(el, 'key > fifths'))]);
          if (!partNumber && el.querySelector('time > beats')) print.time.push([start + at, text(el, 'time > beats').split('+').reduce((s, v) => s + Number(v), 0), Number(text(el, 'time > beat-type'))]);
          for (const c of el.querySelectorAll('clef')) {
            const sign = text(c, 'sign') + text(c, 'line');
            if (!/^(G2?|F4?)$/.test(sign) || Number(text(c, 'clef-octave-change'))) print.why = `clef ${sign}`;
            print.clefs.push([piano ? (c.getAttribute('number') === '2' ? 1 : 0) : partNumber, start + at, sign[0]]);
          }
          if (el.querySelector('time > beats')) beats = (text(el, 'time > beats').split('+').reduce((s, v) => s + Number(v), 0) * 4) / Number(text(el, 'time > beat-type'));
        }
        const tempo = Number((el.tagName === 'sound' ? el : el.querySelector('sound[tempo]'))?.getAttribute('tempo'));
        if (tempo && !partNumber) speeds.push([start + at, tempo]);
        const eighth = el.querySelector('octave-shift');
        if (eighth && piano) {
          const hand = text(el, 'staff') === '2' ? 'L' : 'R', open = ottavas.findLast((o) => o.hand === hand && o.to === Infinity), type = eighth.getAttribute('type');
          if (open) open.to = start + at;
          if (type === 'down' || type === 'up') ottavas.push({ hand, from: start + at, to: Infinity, by: type === 'down' ? 1 : -1 });
        }
        if (eighth) {
          const staff = second(el) ?? partNumber, open = print.ottavas.findLast((o) => o[0] === staff && o[2] === Infinity), type = eighth.getAttribute('type');
          if (open) open[2] = start + at;
          if (type === 'down' || type === 'up') { print.ottavas.push([staff, start + at, Infinity, type === 'down' ? 1 : -1]); if (!['8', null].includes(eighth.getAttribute('size'))) print.why = 'two octaves up'; }
        }
        if (el.tagName === 'direction' && el.getAttribute('print-object') !== 'no') {
          const when = start + at + (Number(text(el, ':scope > offset')) || 0) / division, who = piano ? { 1: 'R', 2: 'L' }[text(el, 'staff')] || 'B' : partNumber ? 'L' : 'R';
          for (const d of el.querySelectorAll('direction-type > dynamics')) if (d.getAttribute('print-object') !== 'no') for (const c of d.children) force.marks.push([when, who, c.tagName === 'other-dynamics' ? c.textContent.trim() : c.tagName]);
          for (const w of el.querySelectorAll('direction-type > wedge')) {
            const key = w.getAttribute('number') || '1', type = w.getAttribute('type'), open = wedges.get(key);
            if (type === 'stop' && open) { if (when > open.at) force.hairs.push([open.at, when, open.who, open.way]); wedges.delete(key); }
            if (type === 'crescendo' || type === 'diminuendo') wedges.set(key, { at: when, who, way: type === 'crescendo' ? 1 : -1 });
          }
          for (const p of el.querySelectorAll('direction-type > pedal')) {
            const type = p.getAttribute('type'), open = force.pedal.at(-1);
            if (['start', 'stop', 'change'].includes(type) && open?.length === 1) { if (when > open[0]) open.push(when); else force.pedal.pop(); }
            if (type === 'start' || type === 'change') force.pedal.push([when]);
          }
        }
        if (el.tagName === 'backup') at -= Number(text(el, 'duration')) / division;
        if (el.tagName === 'forward') at += Number(text(el, 'duration')) / division;
        if (el.tagName !== 'note' || el.querySelector('cue')) continue;
        const dur = Number(text(el, 'duration')) / division, grace = Boolean(el.querySelector(':scope > grace')), chord = Boolean(el.querySelector(':scope > chord'));
        const from = chord ? last : at;
        if (!chord && !grace) { last = at; at += dur; }
        if (grace && !chord) last = at;
        long = Math.max(long, at);
        const staff = text(el, 'staff'), voice = text(el, 'voice');
        ends.set(voice, Math.max(ends.get(voice) || 0, at));
        voices.set(staff, (voices.get(staff) || new Set()).add(voice));
        if (at < -0.01) astray = true;
        const step = text(el, 'pitch > step');
        const rest = el.querySelector(':scope > rest'), type = text(el, ':scope > type'), tuplet = el.querySelector(':scope > time-modification'), stem = text(el, ':scope > stem');
        if (grace && !chord) graces++;
        const item = {
          at: start + from, staff: second(el) ?? partNumber, voice: partNumber * 100 + (Number(voice) || 1), length: dur, type: TYPES[type] || null, dots: el.querySelectorAll(':scope > dot').length, order: grace ? graces : 0, grace,
          tuplet: tuplet && Number(text(tuplet, 'actual-notes')) !== Number(text(tuplet, 'normal-notes')) ? [Number(text(tuplet, 'actual-notes')), Number(text(tuplet, 'normal-notes'))] : null,
          hidden: el.getAttribute('print-object') === 'no', ...(['up', 'down'].includes(stem) ? { stem } : {}), keys: [],
        };
        if (rest && dur) { const whole = rest.getAttribute('measure') === 'yes' || !type; print.items.push({ ...item, rest: true, ...(whole ? { whole, type: 1, dots: 0, tuplet: null } : {}) }); }
        if (!step || (!dur && !grace)) continue;
        const alter = Math.round(Number(text(el, 'pitch > alter')) || 0), pitch = 12 * (Number(text(el, 'pitch > octave')) + 1) + STEPS[step] + alter;
        const hand = piano ? (text(el, 'staff') === '2' ? 'L' : 'R') : partNumber ? 'L' : 'R', key = `${hand}${pitch}`;
        for (const [tag, kind] of Object.entries(loud)) if (el.querySelector(`notations > articulations > ${tag}`) && !force.accents.some(([t, h]) => t === start + from && h === hand)) force.accents.push([start + from, hand, kind]);
        const letters = step + (alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter));
        const marks = [...el.querySelectorAll(':scope > tie')].map((t) => t.getAttribute('type')), open = ties.get(key);
        print.items.push({ ...item, keys: [{ pitch, written: letters + text(el, 'pitch > octave'), tieStart: marks.includes('start'), tieEnd: marks.includes('stop') }] });
        if (marks.includes('stop') && open && Math.abs(open.start + open.dur - start - from) < 0.02) {
          open.dur += dur;
          if (!marks.includes('start')) ties.delete(key);
          continue;
        }
        const note = { pitch, written: letters, start: start + from - (grace ? 0.12 : 0), dur: grace ? 0.12 : dur, hand, bar: number, ...(grace ? { grace: true } : {}) };
        if (note.start < 0) note.start = 0;
        // The reader of pictures leaves the place of every note in a comment.
        const spot = [...el.childNodes].map((c) => c.nodeType === 8 && c.data.match(/imgpos: (-?\d+), (-?\d+)/)).find(Boolean);
        if (spot) Object.assign(note, { x: Number(spot[1]), y: Number(spot[2]) });
        notes.push(note);
        if (marks.includes('start')) ties.set(key, note);
      }
      // Every staff has to reach the bar line, and the bar has to be as long as its time signature says.
      if ([...voices.values()].some((v) => ![...v].some((k) => ends.get(k) > long - 0.01))) astray = true;
      if (!partNumber) bars.push({ start, length: long || beats, doubtful: astray, beats, odd: Boolean(long) && Math.abs(long - beats) > 0.01, free: measure.getAttribute('implicit') === 'yes' });
      else if (bars[number] && (astray || long > bars[number].length + 0.01)) bars[number].doubtful = true;
      if (!partNumber && number === 1) beatsPerBar = beats;
      start = bars[number] ? bars[number].start + bars[number].length : start + (long || beats);
    });
  });
  if (!notes.length) fail('none');
  bars.forEach((b, i) => {
    // An upbeat, the last bar, and a bar that a repeat sign cuts in two may be short. So may the bar where the time changes.
    const turn = [bars[i - 1], bars[i + 1]].some((n) => n && n.beats !== b.beats), short = b.length < b.beats, halves = [bars[i - 1], bars[i + 1]].some((n) => n?.odd && Math.abs(n.length + b.length - b.beats) < 0.01);
    if (b.odd && !b.free && !(short && (i === 0 || i === bars.length - 1 || halves || turn))) b.doubtful = true;
  });
  bars.forEach((b) => ['beats', 'odd', 'free'].forEach((k) => delete b[k]));
  // Empty bars at the end are left over from writing the score.
  while (bars.length > 1 && !notes.some((n) => n.start + n.dur > bars.at(-1).start + 0.01)) bars.pop();
  const alone = !piano && use.length === 1;
  if (alone && Math.min(...notes.map((n) => n.pitch)) < 55) splitHands(notes);
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return {
    ottavas, print, force: tidyForce(force), title: text(doc, 'work > work-title') || text(doc, 'movement-title'), ...tempoMap(speeds, bars.at(-1).start + bars.at(-1).length), beatsPerBar, bars, notes,
    guessedHands: alone && notes.some((n) => n.hand === 'L'), skippedStaves: Boolean(piano) && parts.length > 1, repeats: Boolean(doc.querySelector('repeat')),
  };
}

// Only what was closed and can be read, and null when nothing is left.
function tidyForce({ marks, hairs, accents, pedal }) {
  const round = (row) => row.map((v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)), byTime = (a, b) => a[0] - b[0];
  const out = { marks: marks.filter(([, , sign]) => readSign(sign)), hairs, accents, pedal: pedal.filter((p) => p.length === 2) }, kept = Object.entries(out).filter(([, rows]) => rows.length);
  return kept.length ? Object.fromEntries(kept.map(([name, rows]) => [name, rows.map(round).sort(byTime)])) : null;
}
