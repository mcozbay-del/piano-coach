// Opens a PDF and reads the notes in it. The PDF library is large, so it is
// only fetched when somebody adds a file.

import { extractPage } from './extract.js';
import { readScore } from './read.js';
import { Unreadable, fail } from './fail.js';
import { readMidi } from './midi.js';
import { readMusicXml } from './musicxml.js';
import { PAGE_WIDTH } from './picture.js';

const PICTURE_WIDTH = 2200; // of the shorter side, in pixels
const HOME = new URL('../../vendor/pdfjs/', import.meta.url);
let library = null;

async function openPdf(bytes) {
  library ??= import(new URL('pdf.min.mjs', HOME)).catch((e) => { library = null; throw e; });
  const pdf = await library;
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', HOME).href;
  // The library takes the bytes over, so it gets a copy.
  const doc = await pdf.getDocument({ data: bytes.slice(), fontExtraProperties: true, disableFontFace: true, wasmUrl: new URL('wasm/', HOME).href, verbosity: 0 }).promise;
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

// One page of a scanned PDF as a picture, for the picture reader.
export async function pdfPage(bytes, number) {
  const { doc } = await openPdf(bytes), page = await doc.getPage(Math.min(number, doc.numPages)), size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: PICTURE_WIDTH / Math.min(size.width, size.height) }), canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  doc.destroy?.();
  if (isBlank(canvas)) fail('blank');
  return canvas;
}
function isBlank(canvas) {
  const small = document.createElement('canvas');
  small.width = 500; small.height = Math.round((500 * canvas.height) / canvas.width);
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = g.getImageData(0, 0, small.width, small.height);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] < 200) dark++;
  return dark < (data.length / 4) * 0.0005;
}
export async function pdfLength(bytes) { const { doc } = await openPdf(bytes), n = doc.numPages; doc.destroy?.(); return n; }

// A photo, turned the way it was taken and no larger than the reader needs.
export async function photo(blob) {
  const img = new Image(), url = URL.createObjectURL(blob);
  try {
    img.src = url;
    await img.decode();
    const k = Math.min(1, PICTURE_WIDTH / Math.min(img.naturalWidth, img.naturalHeight)), canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch { fail('broken'); } finally { URL.revokeObjectURL(url); }
}

// How far the lines of music lean, in degrees, at the worst place on the page. Ink adds up in few rows when the rows follow the lines.
export function lean(canvas) {
  const w = 400, h = Math.round((w * canvas.height) / canvas.width), small = document.createElement('canvas');
  small.width = w; small.height = h;
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h), ink = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 0; x < w; x++) { const v = (dy) => data[4 * ((y + dy) * w + x)]; ink[y * w + x] = Math.max(0, (v(-1) + v(1)) / 2 - v(0)); }
  let worst = 0;
  for (let part = 0; part < 4; part++) {
    let best = 0, at = 0;
    for (let angle = -12; angle <= 12; angle += 0.5) {
      const rows = new Float32Array(h), slope = Math.tan((angle * Math.PI) / 180);
      for (let y = Math.floor((part * h) / 4); y < ((part + 1) * h) / 4; y++) for (let x = 0; x < w; x++) { const to = Math.round(y - (x - w / 2) * slope); if (ink[y * w + x] && to >= 0 && to < h) rows[to] += ink[y * w + x]; }
      const sharp = rows.reduce((s, v) => s + v * v, 0);
      if (sharp > best * 1.02) { best = sharp; at = angle; }
    }
    if (best && Math.abs(at) > Math.abs(worst)) worst = at;
  }
  return worst;
}

// The one page of a song that was read from a picture.
export class Picture {
  constructor(bytes) { this.bytes = bytes; this.canvas = null; this.scale = 1; }
  async page() {
    this.canvas ??= photo(new Blob([this.bytes]));
    const canvas = await this.canvas;
    this.scale = canvas.width / PAGE_WIDTH;
    return canvas;
  }
  close() { this.canvas?.then((c) => { c.width = 0; }, () => {}); this.canvas = null; }
}

// Draws pages of a PDF for the screen where the notes are checked.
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
