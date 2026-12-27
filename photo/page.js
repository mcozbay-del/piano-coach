// The page that reads a picture. It is apart from the app because it needs shared memory and a large download.

import { library } from '../js/library.js';
import { say, speak } from '../js/words.js';
import { pictureScore } from '../js/score/picture.js';
import { toSong } from '../js/score/song.js';
import { canRead, readPicture } from './read.js';

const STORE = 'piano-photo-1'; // the service worker leaves this one alone; a new number when a file changes
const RUNNING = 'photo-running'; // kept while reading, so that the next visit knows when the phone closed the page
const area = document.querySelector('#reader');
let settings = {};
try { settings = JSON.parse(localStorage.getItem('pc.settings')) || {}; } catch { /* the phone's language then */ }
speak(settings.language || (navigator.language?.startsWith('tr') ? 'tr' : 'en'));

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const note = { get: () => { try { return JSON.parse(localStorage.getItem(RUNNING)); } catch { return null; } }, set: (v) => { try { v ? localStorage.setItem(RUNNING, JSON.stringify(v)) : localStorage.removeItem(RUNNING); } catch { /* private mode */ } } };

function show(title, text, buttons = [], extra = '') {
  area.innerHTML = `<h2>${title}</h2>${[text].flat().map((t) => `<p>${t}</p>`).join('')}${extra}<div class="actions">${buttons.map(([label], i) => `<button${i ? '' : ' class="main"'} data-n="${i}">${label}</button>`).join('')}</div>`;
  area.onclick = (e) => { const n = e.target.closest('[data-n]')?.dataset.n; if (n != null) buttons[n][1](); };
}
const nameField = (title) => `<div class="field"><div class="label">Name of the song</div><form class="name"><input type="text" maxlength="120" enterkeyhint="done" autocomplete="off" aria-label="Name of the song" value="${escape(title)}"></form></div>`;
const back = ['Back to the app', () => { location.href = '../'; }];

const REASONS = {
  lines: ['The lines are too faint', 'Some of the five lines of the staves can\'t be seen in this picture, so I would only be guessing the notes. Try a sharper picture with more light, or a better scan.'],
  none: ['I found no printed staves here', 'Take the picture from straight above, with the whole page in it and good light.'],
};

const STAGES = {
  python: 'Starting the reader', segnet: 'Looking for the staves', staff_pieces: 'Looking for the staves', staff_relations: 'Looking for the staves', numbers: 'Reading the notes', encoder: 'Reading the notes', decoder: 'Reading the notes', title_find: 'Reading the title', title_read: 'Reading the title',
};

const extra = ([name]) => name.startsWith('models/title'); // the notes can be read without these
const mb = (bytes) => Math.round(bytes / 1e6);
async function missing() {
  const files = await (await fetch('files.json')).json(), store = await caches.open(STORE), out = [];
  for (const [name, size] of Object.entries(files)) if (!await store.match(new URL(name, location.href).href)) out.push([name, size]);
  return out;
}

async function download(files) {
  const all = files.reduce((s, [, size]) => s + size, 0), store = await caches.open(STORE), stop = new AbortController();
  let got = 0;
  show('Downloading the reader', '<span id="got"></span>', [['Cancel', () => stop.abort()]], `<progress id="bar" max="${all}" value="0"></progress>`);
  const tell = () => { const text = `${mb(got)} of ${mb(all)} MB`; if (area.querySelector('#got')?.textContent !== text) area.querySelector('#got').textContent = text; area.querySelector('#bar').value = got; };
  tell();
  navigator.storage?.persist?.().catch(() => {});
  for (const [name, size] of files) {
    const answer = await fetch(name, { signal: stop.signal });
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    const parts = [], from = answer.body.getReader();
    let mine = 0;
    for (;;) {
      const { done, value } = await from.read();
      if (done) break;
      parts.push(value); mine += value.length; got += value.length; tell();
    }
    if (mine !== size) throw new Error(`${name}: ${mine}/${size}`);
    await store.put(new URL(name, location.href).href, new Response(new Blob(parts), { headers: { 'Content-Type': answer.headers.get('Content-Type') || 'application/octet-stream', 'Content-Length': String(size) } }));
  }
}

async function read(picture, careful = false) {
  const begun = Date.now(), url = URL.createObjectURL(new Blob([picture.bytes], { type: 'image/jpeg' })), size = new Image();
  size.src = url;
  await size.decode();
  const width = size.naturalWidth;
  URL.revokeObjectURL(url);
  let awake = null, stage = '', lines = 0, line = 0;
  const log = [];
  const stayAwake = async () => { try { awake = await navigator.wakeLock?.request('screen'); } catch { /* the phone may refuse */ } };
  const visible = () => { if (document.visibilityState === 'visible') stayAwake(); };
  stayAwake();
  document.addEventListener('visibilitychange', visible);
  const job = readPicture(picture.bytes, { careful }, (what, detail) => {
    if (what === 'log') { log.push(detail); if (detail.startsWith('title:')) console.error(detail); return; }
    if (what === 'lines') { lines = detail; return; }
    if (what === 'line') line = detail; else stage = what;
    note.set({ stage, careful });
    const where = area.querySelector('#stage'), text = lines && line && !stage.startsWith('title') ? `Reading staff ${Math.min(line, lines)} of ${lines}` : STAGES[stage] || STAGES.python;
    if (where && where.textContent !== text) where.textContent = text;
  });
  note.set({ stage: 'python', careful });
  show('Reading the picture', ['<span id="stage">Starting the reader</span>', '<span id="clock">0:00</span>', 'Keep this page open. It takes a few minutes.'], [['Cancel', () => { job.stop(); note.set(null); location.href = '../'; }]]);
  const clock = setInterval(() => { const s = Math.round((Date.now() - begun) / 1000), el = area.querySelector('#clock'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  try {
    const found = JSON.parse(await job.done);
    if (found.problem) { show(...REASONS[found.problem], [back]); return; }
    const score = await pictureScore(found, width).catch((e) => { if (e.why) return null; throw e; });
    if (!score) { show(...REASONS.none, [back]); return; }
    const song = { ...toSong(score, { id: `own-${Date.now()}`, kind: 'picture', title: found.title || score.title || picture.title || say('From a picture') }), worst: score.worst, added: Date.now(), readIn: Math.round((Date.now() - begun) / 1000) };
    if (!await library.save(song, picture.bytes)) { show('This browser would not store the song', 'Free some space on the phone and try again.', [back]); return; }
    await library.drop();
    const took = song.readIn, unsure = song.sheet.filter((b) => b.doubtful).length;
    const { staves, lost, most } = score, part = most ? ['Look for a sharper picture with more light, or a better scan, before you learn from this one.'] : lost ? [`I could read ${staves} staves. At least ${lost} more on this page ${lost === 1 ? 'is' : 'are'} missing from the song.`, 'A sharper picture with more light may bring them back.'] : [];
    show(most ? 'Most of this page could not be read' : lost ? 'Part of the page is missing' : 'Finished', [...part, `${song.bars} bars, ${song.notes.length} notes`, `It took ${took} seconds.`, unsure ? `I am not sure about ${unsure === 1 ? 'one bar' : `${unsure} bars`}.` : '', 'A wrong note can still slip through, so compare every bar with the picture once.'].filter(Boolean), [['Compare with the page', async () => { await rename(); location.href = `../#read=${song.id}`; }]], nameField(song.title));
    const box = area.querySelector('.name input');
    const rename = async () => {
      const title = box.value.replace(/\s+/g, ' ').trim();
      if (title && title !== song.title) await library.save(Object.assign(song, { title, renamed: true }));
    };
    box.onchange = rename;
    area.querySelector('.name').onsubmit = (e) => { e.preventDefault(); box.blur(); };
  } catch (e) {
    console.error(e, log);
    show('Something went wrong while reading', ['Send this line to the developer:', `<code data-as-is>${escape(`${stage || 'start'}: ${String(e?.message || e).trim().split('\n').at(-1).slice(0, 300)}`)}</code>`], [['Try again', () => begin(true)], back]);
  } finally {
    clearInterval(clock);
    note.set(null);
    document.removeEventListener('visibilitychange', visible);
    awake?.release?.().catch(() => {});
  }
}

async function begin(careful = false) {
  const picture = await library.handed();
  if (!picture) { show('No picture chosen', 'Go back, choose “Add a song” and pick a photo or a scan.', [back]); return; }
  const files = await missing();
  if (!files.length) { await read(picture, careful); return; }
  const size = mb(files.reduce((s, [, n]) => s + n, 0));
  show('One download first', [`${files.every(extra) ? 'The new part that reads the title' : 'The part that reads pictures'} is ${size} MB. It is downloaded once and stays on this phone.`, 'Use Wi-Fi.'], [[`Download ${size} MB`, async () => {
    try { await download(files); } catch (e) {
      if (e.name === 'AbortError') { show('Download cancelled', 'What has arrived is kept, so you can carry on from here.', [['Carry on', () => begin(careful)], back]); return; }
      console.error(e);
      if ((await missing()).every(extra)) { await read(picture, careful); return; }
      show('The download stopped', 'What has arrived is kept. Try again when you are connected.', [['Try again', () => begin(careful)], back]);
      return;
    }
    await read(picture, careful);
  }], back]);
}

async function start() {
  // Leaving on purpose is not a crash.
  addEventListener('pagehide', () => note.set(null));
  if (!canRead()) {
    // The headers this page needs come from the service worker, which may have only just started.
    const again = 'photo-reloaded';
    if ('serviceWorker' in navigator && !sessionStorage.getItem(again)) {
      sessionStorage.setItem(again, '1');
      await navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
      await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 8000))]);
      location.reload();
      return;
    }
    sessionStorage.removeItem(again);
    show('This browser can\'t read pictures', 'Open the app in Safari and try it there.', [back]);
    return;
  }
  sessionStorage.removeItem('photo-reloaded');
  const crashed = note.get();
  note.set(null);
  if (crashed) {
    show('The phone stopped the reading', [`It probably ran out of memory. It happened at this step: ${STAGES[crashed.stage] || STAGES.python}.`, 'Close other apps and tabs, then try once more. I will use less memory and be slower.'], [['Try again', () => begin(true)], back]);
    return;
  }
  await begin();
}
start().catch((e) => { console.error(e); show('Something went wrong while reading', `<code data-as-is>${escape(e?.message || e)}</code>`, [back]); });
