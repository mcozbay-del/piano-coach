import { SONGS, songById, atLevel, noteName, isBlack, bpmAt } from './songs.js';
import { Session, barsToRepeat, micShare } from './engine.js';
import { Sound } from './sound.js';
import { Input } from './input.js';
import { Stage } from './stage.js';
import { library } from './library.js';
import { review, unsureBars, beats } from './review.js';
import { setFirstBar, TIMES, nextTime } from './score/fix.js';
import { catalogue } from './catalogue.js';
import { prepare as prepareSearch, search } from './search.js';
import { soundType } from './soundfile.js';
import { compare, isBackup, pack, unpack } from './backup.js';
import { forget, stored } from './stored.js';
import { CARE, TEST_KEYS, TEST_SONG, advise, report } from './tune.js';
import { speak, titleIn } from './words.js';
import { HANDS, barsText, endText, stepText } from './report.js';

const $ = (sel, root = document) => root.querySelector(sel);
const MIDI_BROWSER = 'https://apps.apple.com/app/midiweb-browser/id6757226617';
const GROUPS = ['New to piano? Start here', 'Christmas songs', 'Piano pieces', 'Easy tunes'];
const LEVELS = {
  easy: 'The melody alone, one note at a time.',
  medium: 'The melody with one bass note at a time.',
  full: 'As written, with chords and grace notes.',
};
const SPEEDS = '<button data-v="0.25">25%</button><button data-v="0.5">50%</button><button data-v="0.7">70%</button><button data-v="0.85">85%</button><button data-v="1">100%</button>';

// ---------- saved data ----------

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`pc.${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`pc.${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};
const usualNames = (language) => (language === 'tr' ? 'solfege' : 'letters');
const settings = { names: null, click: 'on', care: 'normal', language: /^tr\b/i.test(navigator.language) ? 'tr' : 'en', ...store.get('settings', {}) };
let namesChosen = Boolean(settings.names); // otherwise they follow the language
settings.names ??= usualNames(settings.language);
const keep = () => store.set('settings', { ...settings, names: namesChosen ? settings.names : null });
speak(settings.language);
const progress = store.get('progress', {});

const sound = new Sound();
const input = new Input(sound);
input.setCare(CARE[settings.care] ?? 1);
const stage = new Stage($('#stage'), input);
const name = (pitch) => noteName(pitch, settings.names === 'solfege' ? 'solfege' : 'letters', stage.spelling);

const findSong = (id) => songById(id) || library.find(id) || catalogue.find(id);
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

let song = null, session = null, running = false, plan = null, chose = false, wakeLock = null, sheetClosed = null;

// ---------- sheets ----------

function openSheet(html, onClose = null) {
  sheetClosed?.();
  sheetClosed = onClose;
  const panel = $('#sheet .panel');
  panel.innerHTML = html;
  panel.style.animation = 'none'; panel.offsetWidth; panel.style.animation = '';
  $('#sheet').hidden = false;
  panel.scrollTop = 0;
  panel.focus({ preventScroll: true });
  return panel;
}
function closeSheet() {
  sheetClosed?.();
  sheetClosed = null;
  $('#sheet').hidden = true;
}
function segment(root, value, pick) {
  const paint = (v) => root.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  root.onclick = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { paint(b.dataset.v); pick(b.dataset.v); } };
  paint(value);
}

// ---------- home ----------

function sourceText() {
  if (input.source === 'midi') return `Connected to ${input.device}`;
  if (input.source === 'mic') return 'Listening with the microphone';
  return chose ? 'Using the keys on the screen' : 'Connect your piano';
}

function showHome() {
  stop();
  closeSheet();
  song = null;
  document.body.classList.remove('playing');
  $('#play').hidden = true;
  $('#home').hidden = false;
  drawHome();
}

function drawHome() {
  $('#source .what').textContent = sourceText();
  $('#source .dot').classList.toggle('on', input.source !== 'screen');
  $('#source .go').textContent = chose || input.source !== 'screen' ? 'Change' : 'Set up';

  const last = store.get('resume', null), lastSong = last && (findSong(last.id) || catalogue.entry(last.id));
  $('#resume').innerHTML = lastSong && last.bar > 0
    ? `<h2>Continue</h2><button class="song next" data-resume><span class="text"><b data-as-is>${escape(titleOf(lastSong))}</b><small>${HANDS[last.hands]}, from bar ${last.bar + 1}</small></span></button>` : '';

  $('#own').innerHTML = library.songs.length ? `<h2>My songs</h2>${library.songs.map(row).join('')}` : '';
  $('#songs').innerHTML = GROUPS.map((group) => `<h2>${group}</h2>${SONGS.filter((s) => s.group === group).map(row).join('')}`).join('');
  $('#lost').innerHTML = library.gone ? `<div class="warn"><p>${library.gone === 1 ? 'A song you added is no longer on this phone. The browser deleted it.' : `${library.gone} songs you added are no longer on this phone. The browser deleted them.`}</p><p>If you saved a backup, open it. If not, you have to add them again.</p><div class="actions"><button data-lost="open">Open a backup</button><button data-lost="ok">Hide this</button></div></div>` : '';
  drawFound();
}
$('#lost').onclick = (e) => {
  const what = e.target.closest('[data-lost]')?.dataset.lost;
  if (what === 'open') picker.click();
  if (what === 'ok') { library.gone = 0; drawHome(); }
};

const translated = (s) => (s.renamed ? null : titleIn(s.title)); // a name the player typed stays as it is
const titleOf = (s) => translated(s) || s.title;
function row(s) {
  const best = Object.values(progress[s.id] || {}).map((p) => p.best).filter((b) => b != null);
  return `<button class="song" data-song="${s.id}">
    <span class="text"><b data-as-is>${escape(titleOf(s))}</b><small>${translated(s) ? `<i data-as-is>${escape(s.title)}</i>. ` : ''}${about(s)}</small></span>
    ${best.length ? `<span class="best">Best ${Math.round(Math.max(...best) * 100)}%</span>` : ''}</button>`;
}
function about(s) {
  if (s.own) { const unsure = unsureBars(s).length; return `From your ${s.kind || 'PDF'}, ${s.bars} bars${unsure ? `. ${unsure} to check` : ''}`; }
  if (s.about) return `${s.by}. ${s.about}`;
  return `${escape(s.by)}. ${DIFFICULTY[s.level]} as written, ${s.bars} bars${s.short ? ', short version' : ''}`;
}

// ---------- search ----------

const DIFFICULTY = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };
const CHIPS = [['christmas', 'Christmas'], ['1', 'Easy'], ['2', 'Medium'], ['3', 'Hard']];
const finder = $('#find');
let chip = '', index = null, shown = 0;

$('#chips').innerHTML = CHIPS.map(([v, text]) => `<button data-v="${v}" aria-pressed="false">${text}</button>`).join('');
$('#chips').onclick = (e) => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v) return;
  chip = chip === v ? '' : v;
  $('#chips').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === chip)));
  shown = 40; drawFound();
};
finder.oninput = () => { shown = 40; drawFound(); };
finder.onkeydown = (e) => { if (e.key === 'Enter') finder.blur(); };

// Where else to look. Opens in a new tab; the app itself sends nothing.
const webSearch = (words) => {
  const q = encodeURIComponent(words);
  return `<a class="linkish" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(`${words} piano sheet music pdf`)}">Search the web</a>
    <a class="linkish" target="_blank" rel="noopener" href="https://musescore.com/sheetmusic?text=${q}">Search MuseScore</a>`;
};

function drawFound() {
  const words = finder.value.trim(), active = Boolean(words || chip);
  $('#found').hidden = !active;
  $('#start').hidden = active;
  if (!active) return;
  index ??= [...library.songs, ...SONGS, ...catalogue.entries].map(prepareSearch);
  const wanted = (s) => !chip || (chip === 'christmas' ? s.christmas || s.group === 'Christmas songs' : s.level === Number(chip));
  const hits = (words ? search(index, words) : index.map((p) => p.entry)).filter(wanted);
  const elsewhere = words ? `<div class="elsewhere"><h3>${hits.length ? 'Not the one you mean?' : `“${escape(words)}” is not in the library`}</h3>
    <p class="note">Do you have it as a file? Add a PDF, MIDI or MusicXML and I teach it to you. You can also look for one:</p>
    <div class="actions"><button class="main" data-add>Add a file</button>${webSearch(words)}</div></div>` : '';
  $('#found').innerHTML = `${hits.length ? `<p class="count" role="status">${hits.length === 1 ? '1 song' : `${hits.length} songs`}</p>` : ''}${hits.slice(0, shown).map(row).join('')}
    ${hits.length > shown ? '<button class="song" data-more><span class="text"><b>Show more</b></span></button>' : ''}${elsewhere}`;
}

$('#home').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button?.dataset.song) openSong(button.dataset.song);
  if (button && 'add' in button.dataset) addSong();
  if (button && 'more' in button.dataset) { shown += 80; drawFound(); }
  if (button && 'resume' in button.dataset) {
    const last = store.get('resume', null);
    openSong(last.id, { mode: 'wait', hands: last.hands, level: last.level || 'full', from: last.bar });
  }
});
$('#source').onclick = () => soundCheck();
segment($('#names'), settings.names, (v) => { settings.names = stage.names = v; namesChosen = true; keep(); });
const setCare = (v, byTest = false) => { settings.care = v; settings.lowered = byTest && v === 'low'; input.setCare(CARE[v]); $('#care').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); keep(); };
segment($('#care'), settings.care, (v) => setCare(v));
$('#tune').onclick = () => tune(() => { closeSheet(); drawHome(); });
segment($('#click'), settings.click, (v) => { settings.click = v; keep(); });
segment($('#language'), settings.language, (v) => {
  settings.language = v;
  speak(v);
  if (!namesChosen) { settings.names = stage.names = usualNames(v); $('#names').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === settings.names))); }
  keep();
  drawHome();
});
stage.names = settings.names;

async function drawStored() {
  const parts = await stored().catch(() => []);
  $('#stored').innerHTML = parts.length ? `<h2>Downloads on this phone</h2>${parts.map((p) => `<div class="row"><span>${p.name}, ${Math.round(p.size / 1e6)} MB</span><button data-forget="${p.id}">Delete</button></div>`).join('')}<p class="note">Your songs stay. The app offers the download again when you need it.</p>` : '';
}
$('#stored').onclick = async (e) => {
  const button = e.target.closest('[data-forget]');
  if (!button) return;
  if (!button.dataset.sure) { button.dataset.sure = '1'; button.textContent = 'Really delete?'; return; }
  button.disabled = true;
  await forget(button.dataset.forget);
  drawStored();
};
drawStored();

// ---------- keeping the player's own songs ----------

// Safari deletes what a site keeps after a week of use without a visit. An app on the Home Screen has a store of its own.
const inSafari = navigator.standalone === false && !navigator.requestMIDIAccess && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
$('#keep-note').textContent = inSafari ? 'Safari can delete the songs you added when you don\'t open this page for a week. Save them in a file, or use the app from the Home Screen.' : 'The songs you added are only on this device. Keep a copy in a file.';
$('#to-home').hidden = !inSafari;
document.querySelector('.settings').addEventListener('click', (e) => {
  const what = e.target.closest('[data-keep]')?.dataset.keep;
  if (what === 'save') saveSongs();
  if (what === 'open') picker.click();
  if (what === 'home') homeScreen();
});

async function saveSongs(then = null) {
  let gone = false;
  const close = () => { closeSheet(); then?.(); };
  if (!library.songs.length) { openSheet('<h2>No songs of your own yet</h2><p>Songs you add yourself are saved here. The songs of the app are always there.</p><div class="actions"><button class="main">Close</button></div>').onclick = (e) => { if (e.target.closest('button')) close(); }; return; }
  const waiting = openSheet('<h2>Collecting your songs</h2><div class="actions"><button class="quiet">Cancel</button></div>', () => { gone = true; });
  waiting.onclick = (e) => { if (e.target.closest('button')) close(); };
  const blob = await pack(library.songs, progress, (id) => library.file(id)).catch((e) => { console.error(e); return null; });
  if (gone) return;
  if (!blob) { problem('error'); return; }
  const file = new File([blob], `piano-coach-${new Date().toLocaleDateString('sv')}.songs`, { type: 'application/octet-stream' }), share = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] });
  const count = library.songs.length, panel = openSheet(`<h2>Your songs are ready to save</h2><p>${count === 1 ? '1 song' : `${count} songs`}, ${Math.max(0.1, Math.round(blob.size / 1e5) / 10)} MB. With your corrections, your scores and the files they came from.</p>
    <p class="note">${share ? 'Choose “Save to Files” and a place you will find again, best in iCloud Drive.' : 'Keep the file where you will find it again.'}</p>
    <div class="actions"><button class="main" data-do="save">Save the file</button><button class="quiet" data-do="close">Close</button></div>`);
  const done = () => { store.set('saved', Date.now()); $('h2', panel).textContent = 'Saved'; $('p', panel).textContent = 'To bring the songs back, open Settings and choose “Open a backup”.'; $('.note', panel).textContent = ''; $('[data-do=save]', panel).hidden = true; };
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') close();
    if (what !== 'save') return;
    if (await handOver(file)) done();
  };
}

async function openBackup(bytes) {
  let entries;
  try { entries = compare(unpack(bytes), library.songs); } catch (e) { console.error(e); problem('backup'); return; }
  let kept = 0, failed = 0;
  for (const { song: mine, progress: scores, file, what } of entries) {
    if (what !== 'same') { if (await library.save(mine, file, mine.changed || 0)) kept++; else failed++; }
    if (scores) for (const [key, s] of Object.entries(scores)) { const now = (progress[mine.id] ??= {})[key]; if (!now || now.best < s.best) progress[mine.id][key] = s; }
  }
  store.set('progress', progress);
  library.songs.sort((a, b) => b.added - a.added);
  library.gone = 0;
  index = null;
  drawHome();
  const here = entries.length - kept - failed, songs = (n) => (n === 1 ? '1 song' : `${n} songs`);
  openSheet(`<h2>${kept ? 'Your songs are back' : failed ? 'This browser would not store the song' : 'You already have all of them'}</h2><ul class="facts">${[kept && `Brought back: ${songs(kept)}`, here && `Already here: ${songs(here)}`, failed && `Could not be stored: ${songs(failed)}. Free some space on the phone and try again.`].filter(Boolean).map((t) => `<li>${t}</li>`).join('')}</ul><div class="actions"><button class="main">Close</button></div>`).onclick = (e) => { if (e.target.closest('button')) closeSheet(); };
}

// The steps of iOS 26 and 27, drawn.
const STEPS = [
  ['Tap the three dots next to the address, then Share. On older iPhones the Share button is at the bottom.', '<rect x="4" y="16" width="62" height="20" rx="10"/><circle cx="82" cy="26" r="11"/><path d="M77 26h.1M82 26h.1M87 26h.1" stroke-width="3.4"/>'],
  ['Scroll down and choose Add to Home Screen.', '<rect x="4" y="12" width="92" height="28" rx="8"/><rect x="74" y="18" width="16" height="16" rx="4"/><path d="M82 22v8M78 26h8M13 26h44"/>'],
  ['If there is a switch for opening it as a web app, leave it on. Then tap Add.', '<rect x="26" y="14" width="48" height="24" rx="12"/><circle cx="62" cy="26" r="8.5" fill="currentColor"/>'],
  ['From now on open Piano Coach from the Home Screen.', '<rect x="32" y="8" width="36" height="36" rx="9"/><path d="M41 8v22M50 8v22M59 8v22M41 30v14M50 30v14M59 30v14" stroke-width="1.6"/>'],
];
function homeScreen(then = null) {
  const own = library.songs.length;
  store.set('home-shown', true);
  const panel = openSheet(`<h2>${then ? 'First put the app on your Home Screen' : 'The app on your Home Screen'}</h2><p>Safari can delete the songs you added when you don't open this page for a week. An app on the Home Screen keeps them.</p>
    <ol class="steps">${STEPS.map(([text, picture]) => `<li><svg viewBox="0 0 100 52" aria-hidden="true">${picture}</svg><span>${text}</span></li>`).join('')}</ol>
    <p class="note">${own ? 'The app there starts empty. Save your songs here first, then open the backup there.' : 'The app there keeps its own songs. What you add in Safari does not appear in it, so add your songs there.'}</p>
    <div class="actions">${own ? '<button class="main" data-do="save">Save my songs</button>' : ''}<button data-do="on">${then ? 'Stay in Safari' : 'Close'}</button></div>`);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'save') saveSongs();
    if (what === 'on') { closeSheet(); then?.(); }
  };
}

// ---------- the player's own files ----------

const PROBLEMS = {
  none: ['I found no piano music here', 'The file opened, but it has no notes I can use.'],
  broken: ['I can\'t open this file', 'It is damaged, or a kind I don\'t know. I can read PDF, MusicXML and MIDI files, pictures, and recordings such as MP3, M4A and WAV.'],
  locked: ['This PDF needs a password', 'Save a copy without a password and add that one.'],
  store: ['This browser would not store the song', 'Free some space on the phone and try again.'],
  long: ['This PDF is too long', 'I read up to 60 pages. Add one piece at a time.'],
  offline: ['I need the internet once', 'The part of the app that reads PDFs is not on this phone yet. Connect and try again.'],
  large: ['This file is too large', 'Choose one under 200 MB. For a recording, the sound alone is enough.'],
  backup: ['I can\'t open this backup', 'The file is damaged or not complete. Try another copy of it.'],
  blank: ['This page is empty', 'Nothing is drawn on it. Choose another page or file. If you can see notes on it elsewhere, take a screenshot and add that picture.'],
  error: ['Something went wrong while reading', 'This file is written in a way I don\'t know yet. Try one from another program.'],
};

function problem(why) {
  const panel = openSheet(`<h2>${PROBLEMS[why][0]}</h2><p>${PROBLEMS[why][1]}</p><div class="actions"><button class="main" data-do="other">Choose another file</button><button data-do="close">Close</button></div>`);
  panel.onclick = (e) => { const what = e.target.closest('[data-do]')?.dataset.do; if (what === 'close') closeSheet(); if (what === 'other') { closeSheet(); picker.click(); } };
}

const picker = $('#file');
$('#add').onclick = () => addSong();
function addSong() {
  sound.unlock();
  if (inSafari && !library.songs.length && !store.get('home-shown', false)) { homeScreen(addSong); return; }
  const words = finder.value.trim();
  const panel = openSheet(`<h2>Add a song</h2><p>Choose a file with the notes. It stays on this phone.</p>
    <ul class="facts"><li><b>PDF</b> made by a notation program.</li><li><b>MusicXML</b> (.musicxml, .mxl). The most exact.</li><li><b>MIDI</b> (.mid). I guess the hands if the file does not say.</li><li><b>Photo or scan</b>, one page at a time. This is an early test.</li><li><b>Recording</b> of a piano. Solo piano only. Songs with singing or a band won't work. This is an early test.</li></ul>
    <div class="actions"><button class="main" data-do="pick">Choose a file</button>${words ? webSearch(words) : ''}<button class="quiet" data-do="close">Not now</button></div>`);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'pick') picker.click();
    if (what === 'close') closeSheet();
  };
}
picker.onchange = async () => {
  const file = picker.files[0];
  picker.value = '';
  if (!file) return;
  if (file.size > 200e6) { problem('large'); return; }
  let open = true;
  const waiting = openSheet(`<h2>Reading the notes</h2><p id="reading" role="status">Opening ${escape(file.name)}</p><div class="actions"><button class="quiet" data-do="close">Cancel</button></div>`, () => { open = false; });
  waiting.onclick = (e) => { if (e.target.closest('[data-do]')) closeSheet(); };
  let why = null, added = null, doc = null, bytes = null;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    if (isBackup(bytes)) { if (open) await openBackup(bytes); return; }
    if (soundType(bytes)) { if (open) readRecording(file, bytes); return; }
    const { readFile } = await import('./score/load.js');
    const { toSong } = await import('./score/song.js');
    const read = await readFile(bytes, (page, of) => { if (open) $('#reading').textContent = `Page ${page} of ${of}`; });
    doc = read.doc;
    added = { ...toSong(read.score, { id: `own-${Date.now()}`, kind: read.kind, title: read.score.title || file.name.replace(/\.\w+$/, '') }), added: Date.now(), soloist: read.score.skippedStaves };
  } catch (e) { why = PROBLEMS[e.why] || e.why === 'scan' ? e.why : 'error'; if (why === 'error') console.error(e); }
  if (!open) { doc?.destroy?.(); return; }
  if (why === 'scan') { readPicture(file, bytes); return; }
  if (why) { problem(why); return; }
  // Only a PDF has a page to compare with.
  const kept = await library.save(added, added.kind === 'PDF' ? bytes : null);
  index = null;
  drawHome();
  afterReading(added, kept, doc);
};

// A recording is listened to on a page of its own too (record/).
function readRecording(file, bytes) {
  const panel = openSheet(`<h2>This is a recording</h2><p>I can listen to it and write down the notes. The result is a draft made by the app, so expect some mistakes.</p>
    <ul class="facts"><li>Solo piano only. Songs with singing or a band won't work.</li><li>Up to 6 minutes. It stays on this phone.</li><li>You help me with the beat: you listen and tell me if I got it right.</li></ul>
    <div class="actions"><button class="main" data-do="listen">Find the notes</button><button data-do="other">Choose another file</button><button class="quiet" data-do="close">Not now</button></div>`);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') closeSheet();
    if (what === 'other') { closeSheet(); picker.click(); }
    if (what !== 'listen') return;
    try { await library.hand({ bytes, sound: true, title: file.name.replace(/\.\w+$/, '') }); location.href = 'record/'; } catch (e2) { console.error(e2); problem('store'); }
  };
}

const TILTED = 5; // degrees
// Pictures are read on a page of their own (photo/), because that needs far more memory and a large download.
async function readPicture(file, bytes) {
  const { pdfLength, pdfPage, photo, lean } = await import('./score/load.js');
  const pdf = String.fromCharCode(...bytes.subarray(0, 1024)).includes('%PDF'), pages = pdf ? await pdfLength(bytes) : 1;
  let page = 1, warned = false;
  const panel = openSheet(`<h2>This is a scan or a photo</h2><p>I can try to read one page of it. This is an early test, so compare the result with the page.</p>
    <ul class="facts"><li>The notes must be printed, not written by hand.</li><li>All five lines of every staff must be easy to see.</li><li>It takes a few minutes. The picture stays on this phone.</li></ul>
    ${pages > 1 ? `<div class="field"><div class="label">Which page?</div><div class="steppers"><div class="stepper"><button data-do="less" aria-label="Page before">−</button><output>1</output><button data-do="more" aria-label="Next page">+</button></div></div></div>` : ''}
    <div class="actions"><button class="main" data-do="read">Read this page</button><button data-do="other">Choose another file</button><button class="quiet" data-do="close">Not now</button></div>`);
  panel.onclick = async (e) => {
    const button = e.target.closest('[data-do]'), what = button?.dataset.do;
    if (what === 'close') closeSheet();
    if (what === 'other') { closeSheet(); picker.click(); }
    if (what === 'less' || what === 'more') { page = Math.max(1, Math.min(pages, page + (what === 'more' ? 1 : -1))); $('output', panel).textContent = page; }
    if (what !== 'read') return;
    button.disabled = true;
    try {
      const canvas = pdf ? await pdfPage(bytes, page) : await photo(new Blob([bytes])), title = file.name.replace(/\.\w+$/, '');
      if (!warned && Math.abs(lean(canvas)) >= TILTED) {
        warned = true;
        canvas.width = 0;
        button.disabled = false;
        button.textContent = 'Read it anyway';
        $('h2', panel).textContent = 'The page is tilted';
        $('p', panel).textContent = 'I can lose whole bars when the lines lean this much. Hold the phone straight above the page and take the picture again.';
        $('ul', panel).hidden = true;
        return;
      }
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
      canvas.width = 0;
      await library.hand({ bytes: new Uint8Array(await blob.arrayBuffer()), title: /^(image|img[_-]?\d*)$/i.test(title) ? '' : title });
      location.href = 'photo/';
    } catch (problem) {
      const why = PROBLEMS[problem.why] ? problem.why : 'error';
      openSheet(`<h2>${PROBLEMS[why][0]}</h2><p>${PROBLEMS[why][1]}</p><div class="actions"><button data-do="close">Close</button></div>`).onclick = (e) => { if (e.target.closest('[data-do]')) closeSheet(); };
    }
  };
}

function afterReading(added, kept, doc) {
  const paper = added.kind === 'PDF', unsure = unsureBars(added).length, most = unsure > added.bars / 2;
  const facts = [
    unsure ? `I am not sure about ${unsure === 1 ? 'one bar' : `${unsure} bars`}. Compare ${unsure === 1 ? 'it' : 'them'} with the page first.` : paper ? 'Every bar adds up. A wrong note can still slip through, so have a quick look.' : '',
    added.guessedHands && added.hasLeft ? 'The file does not say which hand plays what, so I shared the notes between the hands myself.' : '',
    added.live ? 'This was recorded from somebody playing, so note lengths and bars are rough.' : '',
    added.guessedTime ? `I could not read the time signature. The bars fit ${TIMES[added.beatsPerBar]} best, so I took that.` : '',
    added.upbeat ? `I think it starts with an upbeat of ${beats(added.upbeat)}. If the bar numbers are off, change the first bar in the song's settings.`
      : added.kind === 'MIDI' ? 'A MIDI file doesn\'t always say where bars begin. If the strong click is off, change the first bar in the song\'s settings.' : '',
    added.guessedBpm ? 'It gives no speed in numbers, so I chose a calm one.' : '',
    added.repeats ? 'Repeat signs are not followed. Each part plays once.' : '',
    added.soloist ? 'There is a voice or solo part above the piano. I took only the piano.' : '',
    kept ? '' : 'This browser would not store the song, so it is gone when you close the page.',
  ].filter(Boolean);
  const panel = openSheet(`<h2>${most ? 'I could read this only in part' : `${escape(added.title)}`}</h2><p>${added.bars} bars, ${added.notes.length} notes${added.hasLeft ? ', both hands' : ''}</p>
    <ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>
    <div class="actions"><button class="main" data-do="${unsure ? 'check' : 'play'}">${unsure ? 'Check the notes' : 'Play it'}</button>${paper ? `<button data-do="${unsure ? 'play' : 'check'}">${unsure ? 'Play it anyway' : 'Compare with the page'}</button>` : ''}</div>`);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'play') { doc?.destroy?.(); openSong(added.id); }
    if (what === 'check') checkNotes(added, () => openSong(added.id), doc);
  };
}

async function checkNotes(mine, then, doc = null, first = null) {
  const { Pages, Picture } = await import('./score/load.js');
  const bytes = await library.file(mine.id);
  const picture = mine.kind === 'picture', pages = picture ? bytes && new Picture(bytes) : bytes || doc ? new Pages(bytes, doc) : null;
  let timers = [], corrected = false;
  const quiet = () => { timers.forEach(clearTimeout); timers = []; sound.stopAll(); };
  const play = async (notes, from) => {
    quiet();
    await sound.unlock();
    const beat = 60000 / bpmAt(mine, from);
    timers = notes.map((n) => setTimeout(() => sound.play(n.pitch, Math.max(0.15, (n.dur * beat * 0.95) / 1000)), (n.start - from) * beat));
  };
  const wasMuted = input.muted;
  input.muted = true;
  const panel = openSheet('', () => { quiet(); input.muted = wasMuted; pages?.close(); });
  review(panel, mine, pages, {
    style: settings.names === 'solfege' ? 'solfege' : 'letters', play,
    onChange: () => { corrected = true; library.save(mine); },
    bar: first,
    again: bytes && !picture && (async (times) => {
      const { readPdf } = await import('./score/load.js'), { toSong } = await import('./score/song.js');
      const read = await readPdf(bytes.slice(), undefined, times), { id, title, added, renamed } = mine;
      read.doc.destroy?.();
      for (const key of Object.keys(mine)) delete mine[key];
      Object.assign(mine, toSong(read.score, { id, title }), { added, times, renamed });
      await library.save(mine);
    }),
    onDone: () => { closeSheet(); drawHome(); if (corrected && !store.get('saved', 0)) offerBackup(then); else then(); },
  });
}

// After the first corrections, once.
function offerBackup(then) {
  store.set('saved', 1);
  const panel = openSheet('<h2>Keep your corrections safe</h2><p>They are only on this phone. Saved in a file, you can always bring them back.</p><div class="actions"><button class="main" data-do="save">Save my songs</button><button data-do="later">Not now</button></div>');
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'save') saveSongs(then);
    if (what === 'later') { closeSheet(); then(); }
  };
}

function askName(mine) {
  const panel = openSheet(`<h2>Name of the song</h2><form class="name"><input type="text" maxlength="120" enterkeyhint="done" autocomplete="off" aria-label="Name of the song" value="${escape(mine.title)}"></form><p class="note" id="name-note" role="status"></p>
    <div class="actions"><button data-do="no">Cancel</button><button class="main" data-do="save">Save</button></div>`), box = $('input', panel);
  box.focus();
  box.select();
  const save = async () => {
    const title = box.value.replace(/\s+/g, ' ').trim();
    if (!title) { $('#name-note', panel).textContent = 'Type a name first.'; box.focus(); return; }
    if (title !== mine.title) {
      Object.assign(mine, { title, renamed: true });
      if (!await library.save(mine)) { $('#name-note', panel).textContent = 'This browser would not store the name. Free some space on the phone and try again.'; return; }
      index = null;
      drawHome();
    }
    setup();
  };
  $('form', panel).onsubmit = (e) => { e.preventDefault(); save(); };
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'no') setup();
    if (what === 'save') save();
  };
}

function askRemove(mine) {
  const panel = openSheet(`<h2>Remove ${escape(mine.title)}?</h2><p>The notes, your corrections and your scores for it are deleted from this phone.</p>
    <div class="actions"><button data-do="yes">Remove</button><button class="main" data-do="no">Keep it</button></div>`);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'no') setup();
    if (what !== 'yes') return;
    await library.remove(mine.id);
    index = null;
    delete progress[mine.id]; store.set('progress', progress);
    if (store.get('resume', null)?.id === mine.id) store.set('resume', null);
    showHome();
  };
}

// ---------- sound check ----------

async function soundCheck(then = () => drawHome(), problem = '') {
  const canMidi = input.hasMidi;
  const panel = openSheet(`
    <h2>How should I hear your piano?</h2>
    ${problem}
    ${canMidi ? '<button class="choice main" data-do="midi"><b>Cable or Bluetooth</b><small>Checks every key exactly, chords and both hands too.</small></button>' : ''}
    <button class="choice ${canMidi ? '' : 'main'}" data-do="mic"><b>Microphone</b><small>Turn the piano's speaker on and unplug headphones. Checks single notes, and most notes in chords and with both hands.</small></button>
    <button class="choice" data-do="screen"><b>No piano right now</b><small>Try the app with the keys on the screen.</small></button>
    ${canMidi ? `<details><summary>How to connect</summary><ol>
      <li>By cable: join the piano's USB TO HOST port to the iPhone. An iPhone with a Lightning port also needs Apple's camera adapter.</li>
      <li>By Bluetooth: switch on Bluetooth on the piano, then connect it in this browser's Bluetooth MIDI menu, not in iPhone Settings.</li></ol></details>`
    : `<details><summary>More exact: use a cable or Bluetooth</summary><ol>
      <li>Safari can't read a piano directly. The free app <a href="${MIDI_BROWSER}" target="_blank" rel="noopener">MIDIWeb Browser</a> is made for that.</li>
      <li>Open this page in it: <button class="quiet" data-do="copy" style="padding:0">Copy the link</button></li>
      <li>Connect the piano by USB cable or Bluetooth and choose “Cable or Bluetooth” there.</li></ol></details>`}
    <div class="actions"><button class="quiet" data-do="close">Not now</button></div>`);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (!what) return;
    if (what === 'copy') {
      try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Copied'; } catch { e.target.textContent = location.href; }
      return;
    }
    if (what === 'close') { closeSheet(); drawHome(); return; }
    await sound.unlock();
    if (what === 'screen') { input.use('screen'); chose = true; closeSheet(); then(); return; }
    try {
      if (what === 'mic') { await input.startMic(); testKeys('mic', then); }
      else { input.stopMic(); await input.startMidi(); testKeys('midi', then); }
    } catch (error) { soundCheck(then, explain(what, error)); }
  };
}

function explain(what, error) {
  const say = (...lines) => `<div class="warn">${lines.map((l) => `<p>${l}</p>`).join('')}</div>`;
  if (what === 'midi') return say('The browser did not allow a MIDI connection.', 'Reload the page and choose Allow, or use the microphone.');
  if (error.name === 'NotAllowedError' && navigator.standalone) return say('The microphone is blocked, so I can\'t hear you.', 'The app on the Home Screen asks again each time you start it. Try again and tap Allow.', 'If no question appears, close the app completely and open it again. If that does not help, open Settings, then Apps, Safari, Microphone, and choose Ask or Allow.');
  if (error.name === 'NotAllowedError') return say('The microphone is blocked, so I can\'t hear you.', 'On iPhone, open Settings, then Apps, Safari, Microphone, and choose Ask or Allow. Then reload this page.');
  if (error.name === 'NotFoundError') return say('I found no microphone on this device.');
  if (error.message === 'unsupported') return say('This browser gives pages no microphone. Open the page in Safari.');
  return say('The microphone did not start. Close other apps that use it and try again.');
}

function testKeys(kind, then) {
  const heard = [];
  const panel = openSheet(`
    <h2>Play any three keys</h2>
    <p>${kind === 'mic' ? 'One at a time, on your piano. Speaker on, no headphones, phone close to it.' : 'One at a time, on your piano.'}</p>
    <div class="heard"><span></span><span></span><span></span></div>
    ${kind === 'mic' ? '<div class="meter" aria-hidden="true"><i></i></div><p class="note" id="levels"></p>' : ''}
    <p class="note" id="hint" role="status">${kind === 'midi' && !input.device ? 'I see no piano yet. Connect it and I will find it.' : 'Waiting for the first key.'}</p>
    <div class="actions"><button data-do="other">Use something else</button><button class="main" data-do="ok" disabled>Continue</button></div>`,
  () => { off(); clearInterval(timer); });
  const hint = $('#hint', panel), started = performance.now();
  const done = () => { chose = true; closeSheet(); then(); };
  const off = input.listen((e) => {
    if (e.type === 'status' && kind === 'midi' && input.device && !heard.length) hint.textContent = `Found ${input.device}. Play a key.`;
    if (e.type !== 'on' || e.source === 'screen' || heard.length >= 3) return;
    if (!e.sure) { hint.textContent = 'I heard something but could not tell which key. Play it again, a little firmer.'; return; }
    heard.push(e.pitch);
    const box = panel.querySelectorAll('.heard span')[heard.length - 1];
    box.textContent = name(e.pitch);
    box.classList.add('on');
    $('[data-do=ok]', panel).disabled = false;
    hint.textContent = heard.length < 3 ? 'Heard it. Is the name right? Play another.' : 'I can hear you well.';
    if (heard.length === 3 && faint()) hint.textContent = 'I can hear you, but only just. Turn the piano up or move the phone closer.';
    if (heard.length === 3 && kind === 'mic' && !faint() && input.noise > 0.008) hint.textContent = 'I can hear you, but the room is noisy. Talking or music nearby can be taken for notes.';
    if (heard.length === 3) setTimeout(() => { if (panel.contains(hint)) done(); }, kind === 'mic' && (faint() || input.noise > 0.008) ? 5000 : 1300);
  });
  let peak = 0;
  const faint = () => kind === 'mic' && peak < input.noise * 10; // hardly louder than the room
  const timer = setInterval(() => {
    peak = Math.max(peak, input.level);
    drawLevels(panel);
    if (!heard.length && performance.now() - started > 9000) {
      hint.textContent = kind === 'mic'
        ? 'Nothing yet. If the bar does not move when you play, turn the piano up, unplug headphones, or move the phone closer.'
        : 'Nothing yet. Check that the piano is on and the cable or Bluetooth is connected.';
    }
  }, 60);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'ok') done();
    if (what === 'other') soundCheck(then);
  };
}

// ---------- setting the microphone ----------

const offer = (text, stays = false) => { const button = $('#not-heard'); button.textContent = text; button.hidden = false; button.dataset.stays = stays ? 'yes' : ''; };
function offerTune() { if (input.source === 'mic' && session.mode === 'wait') offer('Not heard? Set the microphone'); }
// A noisy test turned the microphone down. The room may be quiet by now, so say it once a visit.
let reminded = false;
function remindLow() {
  if (reminded || !settings.lowered || input.source !== 'mic' || session.mode === 'listen') return;
  reminded = true;
  offer('The microphone is set to Less. Measure again', true);
}
$('#not-heard').onclick = () => { if (!running) return; stop(); remember(); tune(paused); };

// First the room alone, then five keys. A press that does not count makes the microphone listen for fainter notes.
async function tune(then) {
  if (input.source !== 'mic') {
    try { await sound.unlock(); await input.startMic(); chose = true; } catch (error) { soundCheck(then, explain('mic', error)); return; }
  }
  let falseNotes = 0, misses = 0, first = 0, tried = 0, test = null, room = 0;
  const levels = [], lowered = settings.lowered;
  if (lowered) setCare('normal'); // that was for the noise of last time
  input.peak = 0;
  const panel = openSheet(`<h2>Set the microphone</h2>
    <p id="ask" class="ask" role="status">Be quiet for a moment. I listen to the room.</p>
    <div class="heard">${TEST_KEYS.map(() => '<span></span>').join('')}</div>
    <div class="meter" aria-hidden="true"><i></i></div><p class="note" id="levels"></p>
    <p class="note" id="hint"></p>
    <div class="actions"><button class="main" data-do="missed" hidden>I pressed it, nothing happened</button><button class="quiet" data-do="close">Cancel</button></div>`,
  () => { off(); clearInterval(timer); clearTimeout(wait); if (lowered && !test) setCare('low', true); });
  const ask = $('#ask', panel), hint = $('#hint', panel), missed = $('[data-do=missed]', panel);
  const next = () => {
    const i = test.index;
    tried = 0;
    if (i >= TEST_KEYS.length) { tuned(then, { falseNotes, first, room }); return; }
    ask.textContent = i % 2 ? `Play ${name(TEST_KEYS[i])}` : `Play ${name(TEST_KEYS[i])}, softly`;
    hint.textContent = 'The key is in the middle of the piano.';
  };
  const miss = (why) => {
    tried++; misses++;
    const better = advise(settings.care, { falseNotes: 0, misses });
    if (better !== settings.care && falseNotes < 2) { setCare(better); misses = 0; hint.textContent = `${why} I listen more closely now. Play it again.`; } else hint.textContent = `${why} Play it again.`;
  };
  const off = input.listen((e) => {
    if (e.source !== 'mic' && e.type !== 'maybe') return;
    if (!test) { if (e.type === 'on') falseNotes++; return; }
    if (e.type === 'maybe') { test.maybe(e.lag, e.sound); return; }
    if (e.type !== 'on') return;
    const before = test.index, said = test.noteOn(e.pitch, { lag: e.lag, sure: e.sure, struck: e.struck, chords: false, sound: e.sound });
    if (test.index > before) {
      const box = panel.querySelectorAll('.heard span')[before];
      box.textContent = name(TEST_KEYS[before]); box.classList.add('on');
      if (!tried) first++;
      next();
    } else if (said?.type === 'wrong') hint.textContent = (said.pitch - TEST_KEYS[before]) % 12 ? `I heard ${name(said.pitch)}.` : 'That was the same note in another octave. Take the one nearest the middle.';
    else if (said?.type === 'unsure') miss('I heard something but could not tell which key.');
  });
  const timer = setInterval(() => { if (!test) levels.push(input.level); drawLevels(panel, room); }, 60);
  const wait = setTimeout(() => {
    test = new Session(TEST_SONG, { mode: 'wait', byMic: true });
    room = levels.sort((a, b) => a - b)[levels.length >> 1] || 0; // the usual level, talking included
    if (falseNotes > 1) setCare(advise(settings.care, { falseNotes, misses: 0 }), true);
    missed.hidden = false;
    next();
  }, 3500);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') then();
    if (what === 'missed') {
      if (tried < 3) { miss('I did not hear it.'); return; }
      test.skip(); next(); // nobody has to stay on one key
    }
  };
}

// room: its usual level, where that was measured. Without it only the quietest moment is known.
function drawLevels(panel, room) {
  const bar = $('.meter i', panel), levels = $('#levels', panel);
  if (bar) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 + Math.log10(Math.max(input.level, 1e-6)) / 4.3)).toFixed(3)})`;
  if (levels && input.peak) levels.textContent = `Loudest sound: ${Math.round(input.peak * 100000)}. ${room ? `Room: ${Math.round(room * 100000)}.` : `Quietest moment: ${Math.round(input.noise * 100000)}.`}`;
}

function tuned(then, { falseNotes, first, room }) {
  const all = TEST_KEYS.length, good = first >= all - 1;
  const panel = openSheet(`<h2>${good ? 'I can hear you well' : 'I still miss some notes'}</h2>
    <p>${`Heard at the first press: ${first} of ${all}.`}</p>
    ${falseNotes > 1 ? '<p>The room is not quiet. Talking or music nearby can be taken for notes.</p>' : ''}
    ${good ? '' : '<p>Turn the piano up and put the phone on the piano. If that does not help, save a sound report and send it to whoever helps you with the app.</p>'}
    <div class="field"><div class="label">Microphone listens</div><div class="seg" id="care-here"><button data-v="low">Less</button><button data-v="normal">Normal</button><button data-v="high">More</button></div></div>
    <div class="meter" aria-hidden="true"><i></i></div><p class="note" id="levels"></p>
    <p class="note">More also hears soft notes, but takes talking for notes more easily.</p>
    <div class="actions"><button class="main" data-do="done">Done</button><button data-do="again">Test again</button><button class="quiet" data-do="report">Save a sound report</button></div>`, () => clearInterval(timer));
  const timer = setInterval(() => drawLevels(panel, room), 60);
  segment($('#care-here', panel), settings.care, (v) => setCare(v));
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'done') then();
    if (what === 'again') tune(then);
    if (what === 'report') soundReport(then);
  };
}

function soundReport(then) {
  const panel = openSheet(`<h2>Save a sound report</h2><p>I keep 20 seconds of what the microphone hears, talking too, with its settings and the notes I heard. The file stays on this phone until you send it.</p>
    <p class="ask" id="ask" role="status">Tap Start and play a few keys.</p><div class="meter" aria-hidden="true"><i></i></div>
    <div class="actions"><button class="main" data-do="start">Start</button><button class="quiet" data-do="close">Close</button></div>`, () => { clearInterval(timer); input.recording = null; });
  const timer = setInterval(() => drawLevels(panel), 60), button = $('[data-do=start]', panel), ask = $('#ask', panel);
  let file = null;
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') { then(); return; }
    if (what !== 'start' || button.disabled) return;
    if (file) { await handOver(file); return; }
    button.disabled = true;
    ask.textContent = 'Recording. Play a few keys, softly and normally.';
    const { samples, rate, facts } = await input.record(20);
    file = new File([report(samples, rate, { ...facts, sensitivity: settings.care })], 'piano-coach-sound.wav', { type: 'audio/wav' });
    ask.textContent = 'The report is ready.';
    button.textContent = 'Save the file';
    button.disabled = false;
  };
}

// The share sheet on a phone, a download elsewhere. True unless the player changed their mind.
async function handOver(file) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (error) { if (error.name === 'AbortError') return false; console.error(error); }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file); link.download = file.name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}

// ---------- song setup ----------

async function openSong(id, preset = {}) {
  sound.unlock();
  if (!findSong(id)) {
    try { await catalogue.open(id); } catch {
      openSheet('<h2>I need the internet for this song</h2><p>Open it once while you are connected. After that it stays on this phone.</p><div class="actions"><button class="main">Close</button></div>').onclick = (e) => { if (e.target.closest('button')) closeSheet(); };
      return;
    }
  }
  song = findSong(id);
  plan = { mode: 'wait', level: input.source === 'mic' && song.hasLeft && song.kind !== 'recording' ? 'easy' : song.start, hands: 'R', speed: 1, from: 0, to: song.bars, loop: false, ...preset };
  document.body.classList.add('playing');
  $('#home').hidden = true;
  $('#play').hidden = false;
  window.scrollTo(0, 0);
  prepare();
  if (input.source === 'screen' && !chose) soundCheck(setup);
  else setup();
}

// Puts the song on the stage, standing still.
function prepare() {
  session = new Session(atLevel(song, plan.level), { byMic: input.source === 'mic', ...plan, emit: onSession });
  stage.setSong(session);
  running = false;
  $('#pause').textContent = 'Pause';
  $('#pause').disabled = true;
  $('#skip').hidden = true;
  $('#count').hidden = true;
  say(titleOf(song), '');
  drawWhere();
}

// A draft made from a recording: the recording to compare with, and what the learner can put right.
const recordingFields = () => `<div class="field"><div class="label">The recording</div><audio id="recording" controls preload="metadata"></audio><p class="note">The app made these notes from the sound. Some can be wrong, so let your ear decide.${song.mixed ? ' I may have heard something besides the piano. Check these notes with extra care.' : ''}</p></div>
    <div class="field"><div class="label">The left hand goes up to</div><div class="steppers"><div class="stepper"><button data-split="-1" aria-label="One key lower">−</button><output id="split"></output><button data-split="1" aria-label="One key higher">+</button></div>${song.split == null ? '' : '<button class="quiet" data-split="0">Automatic</button>'}</div><p class="note">A recording does not say which hand plays what, so I guess it.</p></div>
    <div class="field"><p class="note">${song.loose ? 'The beat is not set, so the song can only wait for you. One bar here is just four seconds of the recording.' : ''}</p><div class="actions"><button data-do="beat">${song.loose ? 'Set the beat' : 'Change the beat or the bars'}</button></div></div>`;

function setup() {
  if (!song) { drawHome(); return; }
  const byMic = input.source === 'mic';
  prepare();
  const panel = openSheet(`
    <h2 data-as-is>${escape(titleOf(song))}</h2><p>${sourceText()}. <button class="quiet" data-do="source" style="padding:0">Change</button></p>
    <div class="field"><div class="label">How</div><div class="seg" id="mode"><button data-v="listen">Listen</button><button data-v="wait">Wait for me</button>${song.loose ? '' : '<button data-v="time">Keep time</button>'}</div><p class="note" id="mode-note"></p></div>
    ${song.hasLeft ? `<div class="field"><div class="label">Level</div><div class="seg" id="level"><button data-v="easy">Easy</button><button data-v="medium">Medium</button><button data-v="full">As written</button></div><p class="note" id="level-note"></p></div>
    <div class="field"><div class="label">Hand</div><div class="seg" id="hands"><button data-v="L">Left</button><button data-v="R">Right</button><button data-v="B">Both</button></div><p class="note" id="hands-note"></p><p class="note" id="turn">Both hands reach far here. Turn the phone sideways for bigger keys.</p></div>` : ''}
    <div class="field" id="speed-field"><div class="label">Speed</div><div class="seg" id="speed">${SPEEDS}</div></div>
    <div class="field"><div class="label">Bars</div><div class="steppers">
      <div class="stepper"><b>From</b><button data-step="from:-1" aria-label="Start one bar earlier">−</button><output id="from"></output><button data-step="from:1" aria-label="Start one bar later">+</button></div>
      <div class="stepper"><b>To</b><button data-step="to:-1" aria-label="End one bar earlier">−</button><output id="to"></output><button data-step="to:1" aria-label="End one bar later">+</button></div></div></div>
    <div class="field"><div class="label">Repeat these bars</div><div class="seg" id="loop"><button data-v="false">Once</button><button data-v="true">Again and again</button></div></div>
    ${song.own ? `<div class="actions">${['PDF', 'picture'].includes(song.kind || 'PDF') ? '<button data-do="check">Compare with the page</button>' : ''}<button data-do="rename">Rename</button><button class="quiet" data-do="remove">Remove song</button></div>
    ${song.kind === 'recording' ? recordingFields() : ''}${song.kind === 'MIDI' ? `<div class="field"><div class="label">First bar</div><div class="steppers"><div class="stepper"><button data-first="-0.5" aria-label="Shorter first bar">−</button><output id="first"></output><button data-first="0.5" aria-label="Longer first bar">+</button></div></div><div class="field"><div class="label">Time signature</div><div class="steppers"><div class="stepper"><button data-time="-1" aria-label="Fewer beats">−</button><output id="time"></output><button data-time="1" aria-label="More beats">+</button></div></div></div><p class="note">A MIDI file doesn't always say where bars begin. Change this if the bar numbers and the strong click are off.</p></div>` : ''}<p class="note">Finger numbers are only suggestions.</p>` : ''}
    <div class="actions stay"><button data-do="home">Other songs</button><button class="main" data-do="start">Start</button></div>
    ${song.credit ? `<p class="note">${song.credit}</p>` : ''}`);
  if (song.kind === 'recording') {
    const id = song.id, audio = $('#recording', panel);
    library.file(id).then((bytes) => {
      if (!bytes || !audio.isConnected) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: soundType(bytes) }));
      audio.src = url;
      const before = sheetClosed, muted = input.muted;
      audio.onplay = () => { input.muted = true; };
      audio.onpause = () => { input.muted = muted; };
      sheetClosed = () => { before?.(); audio.pause(); input.muted = muted; audio.removeAttribute('src'); URL.revokeObjectURL(url); };
    });
    $('#split', panel).textContent = song.split == null ? 'Automatic' : `${noteName(song.split, settings.names === 'solfege' ? 'solfege' : 'letters')}${Math.floor(song.split / 12) - 1}`;
  }
  const notes = {
    listen: 'I play it. Watch which keys light up.',
    wait: `The song stops until you play the right key.${input.source === 'mic' ? ' The microphone can\'t tell how long you hold it.' : ''}`,
    time: 'The song keeps moving. I check your timing too.',
  };
  const refresh = () => {
    $('#mode-note', panel).textContent = notes[plan.mode];
    $('#from', panel).textContent = `Bar ${plan.from + 1}`;
    $('#to', panel).textContent = `Bar ${plan.to}`;
    if ($('#first', panel)) $('#first', panel).textContent = beats(song.barStarts[1]);
    if ($('#time', panel)) $('#time', panel).textContent = TIMES[song.beatsPerBar] || beats(song.beatsPerBar);
    const note = $('#hands-note', panel);
    if (note) {
      $('#level-note', panel).textContent = LEVELS[plan.level];
      const share = micShare(session);
      $('#turn', panel).hidden = !(stage.whiteWidth < 17 && innerHeight > innerWidth);
      note.textContent = byMic && share < 0.95 && plan.mode !== 'listen'
        ? `The microphone can check about ${Math.max(5, Math.round(share * 20) * 5)}% of these notes. It can't hear when a key is a whole octave off. A quiet room helps. ${plan.hands === 'B' ? 'Try one hand at a time.' : ''} ${plan.level === 'easy' ? 'One hand alone' : 'Easy'} or a USB cable gets everything checked.` : '';
    }
  };
  segment($('#mode', panel), plan.mode, (v) => { plan.mode = v; refresh(); });
  if (song.hasLeft) {
    segment($('#hands', panel), plan.hands, (v) => { plan.hands = v; plan.picked = true; prepare(); refresh(); });
    segment($('#level', panel), plan.level, (v) => {
      plan.level = v;
      if (!plan.picked) plan.hands = v === 'easy' || byMic ? 'R' : 'B';
      $('#hands', panel).querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === plan.hands)));
      prepare(); refresh();
    });
  }
  segment($('#speed', panel), plan.speed, (v) => { plan.speed = Number(v); });
  segment($('#loop', panel), plan.loop, (v) => { plan.loop = v === 'true'; });
  refresh();
  panel.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.step) {
      const [end, by] = b.dataset.step.split(':');
      plan[end] += Number(by);
      plan.from = Math.max(0, Math.min(song.bars - 1, plan.from));
      plan.to = Math.max(1, Math.min(song.bars, plan.to));
      if (plan.to <= plan.from) { if (end === 'from') plan.to = plan.from + 1; else plan.from = plan.to - 1; }
      refresh();
    }
    if (b.dataset.time) {
      song.beatsPerBar = nextTime(song.beatsPerBar, Number(b.dataset.time));
      setFirstBar(song, Math.min(song.barStarts[1], song.beatsPerBar));
      library.save(song);
      Object.assign(plan, { from: 0, to: song.bars });
      prepare(); refresh();
    }
    if (b.dataset.first) {
      const first = song.barStarts[1] + Number(b.dataset.first);
      setFirstBar(song, first < 0.25 ? song.beatsPerBar : first > song.beatsPerBar ? 0.5 : first);
      library.save(song);
      Object.assign(plan, { from: 0, to: song.bars });
      prepare(); refresh();
    }
    if (b.dataset.split) {
      const by = Number(b.dataset.split), old = panel.scrollTop;
      import('../record/draft.js').then(async ({ borderOf, moveBorder, redraft }) => {
        const split = by ? moveBorder(song.notes, song.split ?? borderOf(song.notes), by) : null;
        song = redraft(song, split);
        await library.save(song);
        prepare(); setup();
        panel.scrollTop = old;
      });
    }
    if (b.dataset.do === 'beat') location.href = `record/#beat=${song.id}`;
    if (b.dataset.do === 'home') showHome();
    if (b.dataset.do === 'check') checkNotes(song, () => { prepare(); setup(); });
    if (b.dataset.do === 'rename') askName(song);
    if (b.dataset.do === 'remove') askRemove(song);
    if (b.dataset.do === 'source') soundCheck(setup);
    if (b.dataset.do === 'start') start();
  };
}

// ---------- playing ----------

async function start() {
  closeSheet();
  prepare();
  if (!session.steps.length && plan.mode !== 'listen') { setup(); say('No notes here', 'This hand rests in these bars.'); return; }
  await sound.unlock();
  if (plan.mode === 'listen') await sound.loading;
  resume();
  remindLow();
  if (plan.mode === 'wait') askForStep();
  else say(plan.mode === 'listen' ? 'Listen and watch' : 'Get ready', '');
}

function resume() {
  running = true;
  input.lastHeard = performance.now();
  input.muted = plan.mode === 'listen';
  $('#pause').disabled = false;
  $('#pause').textContent = 'Pause';
  $('#skip').hidden = plan.mode !== 'wait';
  navigator.wakeLock?.request('screen').then((l) => { if (running) wakeLock = l; else l.release(); }).catch(() => {});
}

function stop() {
  running = false;
  input.muted = false;
  sound.stopAll();
  $('#count').hidden = true;
  $('#skip').hidden = true;
  $('#not-heard').hidden = true;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

function pause() {
  if (!running) return;
  stop();
  remember();
  paused();
}
function paused() {
  const panel = openSheet(`<h2>Paused</h2><p>${escape(titleOf(song))}, bar ${currentBar() + 1}</p>
    <div class="field"><div class="label">Speed</div><div class="seg" id="speed">${SPEEDS}</div></div>
    <div class="actions"><button class="main" data-do="go">Carry on</button><button data-do="again">Start over</button><button data-do="setup">Level and hands</button><button data-do="home">Other songs</button></div>`);
  segment($('#speed', panel), plan.speed, (v) => { plan.speed = session.speed = Number(v); });
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'go') { closeSheet(); await sound.unlock(); stage.down.clear(); resume(); if (plan.mode === 'wait') askForStep(); }
    if (what === 'again') start();
    if (what === 'setup') { plan.from = Math.min(currentBar(), plan.to - 1); setup(); }
    if (what === 'home') showHome();
  };
}

const currentBar = () => {
  const beat = session.mode === 'wait' ? session.current()?.start ?? session.endBeat - 1e-3 : session.pos;
  return Math.max(session.from, Math.min(session.to - 1, session.barOf(beat)));
};
let whereShown = '';
const drawWhere = () => { const text = `Bar ${currentBar() + 1} of ${song.bars}`; if (text !== whereShown) $('#where').textContent = whereShown = text; };

function remember() {
  if (session && session.mode === 'wait' && !session.finished && !plan.loop) store.set('resume', { id: song.id, hands: plan.hands, level: plan.level, bar: currentBar() });
}

let sayTimer = 0;
function say(text, more = '', look = '', then = 0) {
  clearTimeout(sayTimer);
  const el = $('#say');
  el.className = look;
  // One part for each hand, in the colour of its notes.
  if (Array.isArray(text)) $('strong', el).innerHTML = text.map((t) => `<span class="${t.hand}">${t.text}</span>`).join(' ');
  else $('strong', el).textContent = text;
  $('#more').textContent = more;
  if (then) sayTimer = setTimeout(() => { if (running && session.mode === 'wait') askForStep(); }, then);
}

const list = (notes) => notes.map((n) => name(n.pitch)).join(' + ');
function askForStep() {
  const step = session.current();
  if (!step) { say('Well done', ''); return; }
  const { parts, more } = stepText(step, session.hands === 'B', name, song.loose);
  say(parts, more);
}

const position = (p) => { let n = 0; for (let i = 0; i < p; i++) if (!isBlack(i)) n++; return n; };
function wayTo(from, to) {
  const target = name(to), up = to > from, side = up ? 'right' : 'left';
  if ((to - from) % 12 === 0) return `Play the ${target} ${Math.abs(to - from) === 12 ? 'one octave' : 'further'} to the ${side}.`;
  if (isBlack(from) || isBlack(to)) return `${target} is ${Math.abs(to - from) === 1 ? 'the very next key' : 'further'} to the ${side}.`;
  const n = Math.abs(position(to) - position(from));
  return `${target} is ${n === 1 ? 'one white key' : `${n} white keys`} to the ${side}.`;
}

function save(result) {
  if (result.accuracy == null || plan.to - plan.from < song.bars) return;
  const overall = Math.min(...[result.accuracy, result.onTime, result.heldWell].filter((v) => v != null));
  const key = `${plan.mode}-${plan.level}-${plan.hands}`, mine = (progress[song.id] ??= {});
  mine[key] = { best: Math.max(mine[key]?.best ?? 0, overall), last: overall };
  store.set('progress', progress);
}

function onSession(e) {
  const flash = (notes, look) => notes.forEach((n) => stage.flash(n.pitch, look));
  switch (e.type) {
    case 'play':
      // The microphone would hear this and take it for the player.
      if (session.mode === 'listen' || input.source !== 'mic') sound.play(e.note.pitch, e.seconds * 0.95, session.mode === 'listen' ? 0.8 : 0.45);
      if (session.mode === 'listen') say(list(session.others.filter((n) => n.start === e.note.start)), 'Listen and watch');
      break;
    case 'beat': {
      const count = $('#count');
      count.hidden = !e.countIn;
      count.textContent = e.countIn || '';
      if (settings.click === 'on' && input.source !== 'mic') sound.click(e.strong);
      break;
    }
    case 'right':
      if (!$('#not-heard').dataset.stays) $('#not-heard').hidden = true;
      flash(e.notes, 'good');
      if (session.mode === 'time') say('Right', '', 'good');
      else if (e.notes.length > 1) say(`Right, ${list(e.notes)}`, '', 'good', 700);
      else say(`Right, ${name(e.pitch)}`, '', 'good', 600);
      if (session.mode === 'wait') remember();
      break;
    case 'early': flash(e.notes, 'good'); say('Right key, a bit early', '', 'good'); break;
    case 'late': flash(e.notes, 'good'); say('Right key, a bit late', '', 'good'); break;
    case 'short': say(`Hold ${list(e.notes)} longer`, 'Keep the key down until its bar has passed'); break;
    case 'grace': stage.flash(e.pitch, 'good', 350); break;
    case 'partial': stage.flash(e.pitch, 'good'); say(`Hold it, and add ${list(e.wanted)}`, 'Press them together'); break;
    case 'unchecked':
      flash(e.notes, 'unsure');
      // Explained once. After that the mark on the keys is enough, and the next notes are already asked for.
      if (!session.told) say(e.notes.length > 1 ? 'Chord not checked' : 'Not sure about that one', 'I left it out of your score', 'unsure', 1200);
      else if (session.mode === 'wait') askForStep();
      session.told = true;
      break;
    case 'unsure':
      if (session.current()?.unsure >= 2) offerTune();
      say('I could not hear that clearly', session.mode === 'wait' ? 'Not counted as a mistake. Play it again, a little louder.' : 'Not counted as a mistake.', 'unsure');
      break;
    case 'faint': offerTune(); say('That was very soft', 'Play a little louder, or turn the piano up', 'unsure'); break;
    case 'wrong': {
      const target = e.wanted.length === 1 ? e.wanted[0].pitch : null;
      const octave = target != null && (e.pitch - target) % 12 === 0;
      stage.flash(e.pitch, 'bad', 1100);
      say(octave ? `Right name, but too ${e.pitch > target ? 'high' : 'low'}` : e.wanted.length ? `That was ${name(e.pitch)}, not ${list(e.wanted)}` : `That was ${name(e.pitch)}`,
        e.wanted.length === 1 ? wayTo(e.pitch, e.wanted[0].pitch) : '', 'bad');
      break;
    }
    case 'missed': say(`Missed ${list(e.notes)}`, '', 'bad'); break;
    case 'skipped': askForStep(); break;
    case 'again': {
      save(e.result);
      const slips = e.result.wrong + e.result.missed + e.result.early + e.result.late + e.result.short;
      if (e.result.quietHands.length) say(`I didn't hear the ${HANDS[e.result.quietHands[0]].toLowerCase()}`, `Round ${e.pass + 1}`, 'unsure', 2200);
      else if (e.result.quietBars.length) say(`I didn't hear the ${HANDS[e.result.quietBars[0].hand].toLowerCase()} in ${barsText(e.result.quietBars[0])}`, `Round ${e.pass + 1}`, 'unsure', 2200);
      else say(slips ? `${slips} ${slips === 1 ? 'slip' : 'slips'}. Once more` : 'Clean! Once more', `Round ${e.pass + 1}`, slips ? '' : 'good', 1800);
      stage.view = -1e9;
      break;
    }
    case 'finished': finished(e.result); break;
  }
}

input.listen((e) => {
  if (e.type === 'status') { if (session) session.byMic = input.source === 'mic'; if (!$('#home').hidden) drawHome(); return; }
  if (e.type === 'lost') {
    if (running) pause();
    if (song) say('Connection lost', `${e.device} is no longer connected`, 'bad');
    return;
  }
  if (e.type === 'off') { stage.lift(e.pitch); if (running) session.noteOff(e.pitch, { lag: e.lag, checkHold: e.source === 'midi' }); return; }
  if (e.type === 'maybe') { if (running) session.maybe(e.lag, e.sound); return; }
  if (e.type !== 'on') return;
  if (e.source !== 'mic') stage.press(e.pitch);
  if (!running) return;
  let { sure } = e;
  const step = session.mode === 'wait' ? session.current() : null;
  // Heard badly three times, but each time closest to the right key: do not trap the player.
  if (!sure && step && step.unsure >= 2 && step.notes.some((n) => n.pitch === e.pitch)) { session.completeStep(step, e.pitch, 'unchecked'); return; }
  session.noteOn(e.pitch, { lag: e.lag, sure, struck: e.struck, chords: e.chords, sound: e.sound });
});

function finished(result) {
  stop();
  $('#pause').disabled = true;
  if (plan.mode === 'listen') {
    const panel = openSheet(`<h2>Your turn</h2><p>Now play ${escape(titleOf(song))}. The song waits for you at every key.</p>
      <div class="actions"><button class="main" data-do="try">Try it</button><button data-do="again">Listen again</button><button class="quiet" data-do="home">Other songs</button></div>`);
    panel.onclick = (e) => {
      const what = e.target.closest('[data-do]')?.dataset.do;
      if (what === 'try') { plan.mode = 'wait'; start(); }
      if (what === 'again') start();
      if (what === 'home') showHome();
    };
    return;
  }
  save(result);
  store.set('resume', null);
  if (result.quietHands.length || result.quietBars.length) say(''); // no "Well done" behind that
  const whole = plan.to - plan.from === song.bars;
  const repeat = barsToRepeat(result, song.bars);
  const { partly, weak, facts, headline, why, scores, quiet, unheard, gap, where } = endText(result, { hands: plan.hands, byMic: session.byMic });
  const next = partly ? null : nextStep(result, whole);
  const range = repeat && barsText(repeat);
  const map = Array.from({ length: plan.to - plan.from }, (_, i) => {
    const h = result.hard.find((x) => x.bar === plan.from + i);
    const slips = h ? h.wrong + h.missed : 0, silent = result.quietBars.some((q) => plan.from + i >= q.from && plan.from + i < q.to);
    return `<span class="${slips > 1 ? 'many' : silent ? 'none' : h ? 'some' : result.judged && !result.quietHands.length ? '' : 'none'}">${plan.from + i + 1}</span>`;
  }).join('');
  const slower = weak === 'time' && plan.speed > 0.5 ? { label: 'Again, slower', plan: { speed: plan.speed > 0.85 ? 0.85 : plan.speed > 0.7 ? 0.7 : 0.5 } } : null;
  const all = '<button data-do="again">Play it all again</button>';
  const main = quiet ? `<button class="main" data-do="quiet">Only the ${quiet}${where ? `, ${where}` : ''}</button>${all}` : slower ? `<button class="main" data-do="slower">${slower.label}</button>${repeat ? `<button data-do="repeat">Repeat ${range}</button>` : all}`
    : weak && repeat ? `<button class="main" data-do="repeat">Repeat ${range}</button>${all}`
      : !weak && next ? `<button class="main" data-do="next">${next.label}</button><button data-do="again">Play it again</button>${repeat ? `<button data-do="repeat">Repeat ${range}</button>` : ''}`
        : '<button class="main" data-do="again">Play it again</button>';
  const cells = scores.map(([value, label, more]) => `<div><b>${value}</b><span>${label}</span>${more ? `<small>${more}</small>` : ''}</div>`).join('');
  const panel = openSheet(`<h2>${headline}</h2>
    ${why ? `<p>${why}</p>` : ''}${cells ? `<div class="scores">${cells}</div>` : ''}
    <div class="barmap" aria-label="Bars: green is clean, yellow has one slip or timing, red has more">${map}</div>
    ${facts.length ? `<ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}
    <div class="actions">${main}<button class="quiet" data-do="setup">Change settings</button><button class="quiet" data-do="home">Other songs</button></div>`);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'repeat') { Object.assign(plan, repeat, { loop: true, speed: plan.mode === 'time' ? Math.min(plan.speed, 0.7) : plan.speed }); start(); }
    if (what === 'again') { if (!whole) Object.assign(plan, { loop: false }); start(); }
    if (what === 'quiet') { Object.assign(plan, { hands: unheard }, gap ? { from: gap.from, to: gap.to, loop: false } : {}); start(); }
    if (what === 'slower') { Object.assign(plan, slower.plan); start(); }
    if (what === 'next') { Object.assign(plan, next.plan); start(); }
    if (what === 'setup') setup();
    if (what === 'home') showHome();
  };
}

function nextStep(result, whole) {
  if (!whole) return { label: 'Now the whole song', plan: { from: 0, to: song.bars, loop: false } };
  if (plan.mode === 'wait') return { label: 'Now keep time, slowly', plan: { mode: 'time', speed: 0.7 } };
  if (plan.speed < 1) return { label: 'A little faster', plan: { speed: plan.speed < 0.85 ? 0.85 : 1 } };
  if (song.hasLeft && plan.hands === 'R') return { label: 'Now the left hand', plan: { hands: 'L', mode: 'wait' } };
  if (song.hasLeft && plan.hands === 'L') return { label: 'Now both hands', plan: { hands: 'B', level: plan.level === 'easy' ? 'medium' : plan.level, mode: 'wait' } };
  if (song.hasLeft && plan.hands === 'B' && plan.level === 'medium') return { label: 'Now as written', plan: { level: 'full', mode: 'wait' } };
  return null;
}

$('#back').onclick = () => { if (running) { remember(); } showHome(); };
$('#pause').onclick = pause;
$('#skip').onclick = () => { if (running) session.skip(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// Letter keys work as piano keys on a computer: A is C, W is C sharp, and so on.
const KEYS = 'awsedftgyhujkolp;';
const typed = (e) => { const i = KEYS.indexOf(e.key.toLowerCase()); return i < 0 || e.metaKey || e.ctrlKey || e.altKey ? null : 60 + i; };
addEventListener('keydown', (e) => { const p = typed(e); if (p != null && !e.repeat && song) input.screenOn(p); });
addEventListener('keyup', (e) => { const p = typed(e); if (p != null && song) input.screenOff(p); });

// ---------- the clock ----------

let before = performance.now(), silenceShown = false;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - before) / 1000));
  before = now;
  if (song) {
    if (running) {
      session.tick(dt);
      if (song) drawWhere();
      const quiet = input.source !== 'screen' && session.mode === 'wait' && now - input.lastHeard > (input.source === 'mic' ? 8000 : 15000);
      if (quiet && !silenceShown && running) {
        const step = session.current();
        if (step) offerTune();
        if (step) say(`Play ${list(step.notes)}`, input.source === 'mic' ? 'I hear no piano. Is its speaker on, with no headphones?' : 'No key received. Is the piano still on?');
      }
      silenceShown = quiet;
    }
    if (song) stage.draw(dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

for (const source of [library, catalogue]) source.load().catch(() => {}).then(() => {
  index = null;
  if (!song) drawHome();
  // The picture reader comes back with the song it made. It is a draft, so the comparison opens first.
  const heard = source === library && library.find(location.hash.match(/^#play=(.+)$/)?.[1]);
  if (heard) { history.replaceState(null, '', location.pathname); openSong(heard.id); return; }
  const made = source === library && library.find(location.hash.match(/^#read=(.+)$/)?.[1]);
  if (!made) return;
  history.replaceState(null, '', location.pathname);
  checkNotes(made, () => openSong(made.id), null, made.worst);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
drawHome();
