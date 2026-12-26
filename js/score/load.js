// Opens a PDF and reads the notes in it. The PDF library is large, so it is
// only fetched when somebody adds a file.

import { extractPage } from './extract.js';
import { readScore } from './read.js';
import { Unreadable, fail } from './fail.js';
import { readMidi } from './midi.js';
import { readMusicXml } from './musicxml.js';

const HOME = new URL('../../vendor/pdfjs/', import.meta.url);
let library = null;

async function openPdf(bytes) {
  library ??= import(new URL('pdf.min.mjs', HOME)).catch((e) => { library = null; throw e; });
  const pdf = await library;
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', HOME).href;
  // The library takes the bytes over, so it gets a copy.
  const doc = await pdf.getDocument({ data: bytes.slice(), fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise;
  return { doc, OPS: pdf.OPS };
}

// Looks at the first bytes, not the name: phones often lose the ending.
export async function readFile(bytes, onPage, times) {
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  if (head.startsWith('MThd')) return { score: readMidi(bytes), kind: 'MIDI' };
  if (head.startsWith('PK') || /<\?xml|<score-partwise|<!DOCTYPE score/.test(head.replaceAll('\0', ''))) return { score: await readMusicXml(bytes), kind: 'MusicXML' };
  // A photo: JPEG, PNG, or the iPhone's HEIC.
  if (head.startsWith('\xff\xd8') || head.startsWith('\x89PNG') || head.slice(4, 8) === 'ftyp') fail('scan');
  return { ...(await readPdf(bytes, onPage, times)), kind: 'PDF' };
}

// why: 'offline' | 'locked' | 'broken' | 'long' | 'scan' | 'none'
export async function readPdf(bytes, onPage = () => {}, times = []) {
  let opened;
  try { opened = await openPdf(bytes); } catch (e) {
    throw new Unreadable(!library ? 'offline' : e.name === 'PasswordException' ? 'locked' : 'broken');
  }
  const { doc, OPS } = opened;
  if (doc.numPages > 60) throw new Unreadable('long');
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    onPage(i, doc.numPages);
    pages.push(await extractPage(await doc.getPage(i), OPS));
    await new Promise((r) => setTimeout(r)); // let the screen update
  }
  const score = readScore(pages, times);
  if (!score.bars.length || score.notes.length < 3) {
    const pictures = pages.some((p) => p.images > 0) && pages.every((p) => p.glyphs.length < 400 && !p.strokes.length);
    doc.destroy?.();
    throw new Unreadable(pictures ? 'scan' : 'none');
  }
  return { score, doc };
}

// Draws pages for the screen where the notes are checked.
export class Pages {
  constructor(bytes, doc = null) { this.bytes = bytes; this.doc = doc; this.drawn = new Map(); this.scale = 3; }
  async page(index) {
    if (this.drawn.has(index)) return this.drawn.get(index);
    this.doc ??= (await openPdf(this.bytes)).doc;
    const page = await this.doc.getPage(index + 1), viewport = page.getViewport({ scale: this.scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
    // Phones have little room for large pictures: keep two pages at most.
    if (this.drawn.size > 1) { const [old, c] = this.drawn.entries().next().value; c.width = 0; this.drawn.delete(old); }
    this.drawn.set(index, canvas);
    return canvas;
  }
  close() { for (const c of this.drawn.values()) c.width = 0; this.drawn.clear(); this.doc?.destroy?.(); this.doc = null; }
}
