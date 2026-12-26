// Reads MusicXML, plain or compressed (.mxl), into the same form the PDF reader gives.

import { splitHands } from './hands.js';
import { tempoMap } from '../songs.js';
import { fail } from './fail.js';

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
  const speeds = [];
  use.forEach((part, partNumber) => {
    let start = 0, division = 1, beats = 4;
    const ties = new Map();
    [...part.children].filter((m) => m.tagName === 'measure').forEach((measure, number) => {
      let at = 0, last = 0, long = 0;
      for (const el of measure.children) {
        if (el.tagName === 'attributes') {
          division = Number(text(el, 'divisions')) || division;
          if (el.querySelector('time > beats')) beats = (text(el, 'time > beats').split('+').reduce((s, v) => s + Number(v), 0) * 4) / Number(text(el, 'time > beat-type'));
        }
        const tempo = Number((el.tagName === 'sound' ? el : el.querySelector('sound[tempo]'))?.getAttribute('tempo'));
        if (tempo && !partNumber) speeds.push([start + at, tempo]);
        if (el.tagName === 'backup') at -= Number(text(el, 'duration')) / division;
        if (el.tagName === 'forward') at += Number(text(el, 'duration')) / division;
        if (el.tagName !== 'note' || el.querySelector('cue')) continue;
        const dur = Number(text(el, 'duration')) / division, grace = Boolean(el.querySelector(':scope > grace')), chord = Boolean(el.querySelector(':scope > chord'));
        const from = chord ? last : at;
        if (!chord && !grace) { last = at; at += dur; }
        if (grace && !chord) last = at;
        long = Math.max(long, at);
        const step = text(el, 'pitch > step');
        if (!step || (!dur && !grace)) continue;
        const alter = Math.round(Number(text(el, 'pitch > alter')) || 0), pitch = 12 * (Number(text(el, 'pitch > octave')) + 1) + STEPS[step] + alter;
        const hand = piano ? (text(el, 'staff') === '2' ? 'L' : 'R') : partNumber ? 'L' : 'R', key = `${hand}${pitch}`;
        const marks = [...el.querySelectorAll(':scope > tie')].map((t) => t.getAttribute('type')), open = ties.get(key);
        if (marks.includes('stop') && open && Math.abs(open.start + open.dur - start - from) < 0.02) {
          open.dur += dur;
          if (!marks.includes('start')) ties.delete(key);
          continue;
        }
        const note = { pitch, written: step + (alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter)), start: start + from - (grace ? 0.12 : 0), dur: grace ? 0.12 : dur, hand, bar: number, ...(grace ? { grace: true } : {}) };
        if (note.start < 0) note.start = 0;
        notes.push(note);
        if (marks.includes('start')) ties.set(key, note);
      }
      if (!partNumber) bars.push({ start, length: long || beats, doubtful: false });
      if (!partNumber && number === 1) beatsPerBar = beats;
      start = bars[number] ? bars[number].start + bars[number].length : start + (long || beats);
    });
  });
  if (!notes.length) fail('none');
  const alone = !piano && use.length === 1;
  if (alone && Math.min(...notes.map((n) => n.pitch)) < 55) splitHands(notes);
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return {
    title: text(doc, 'work > work-title') || text(doc, 'movement-title'), ...tempoMap(speeds, bars.at(-1).start + bars.at(-1).length), beatsPerBar, bars, notes,
    guessedHands: alone && notes.some((n) => n.hand === 'L'), skippedStaves: Boolean(piano) && parts.length > 1, repeats: Boolean(doc.querySelector('repeat')),
  };
}
