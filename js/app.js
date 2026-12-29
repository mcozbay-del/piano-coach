import { SONGS, songById, atLevel, noteName, isBlack, bpmAt, barStart, secondsTo } from './songs.js';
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
import { compare, isBackup, otherScores, pack, unpack } from './backup.js';
import { forget, stored } from './stored.js';
import { CARE, TEST_KEYS, TEST_SONG, advise, report } from './tune.js';
import { phoneLanguage, speak, titleIn } from './words.js';
import { HANDS, barsText, endText, lengthWord, stepText } from './report.js';
import { cover } from './covers.js';
import { drawIcons, icon } from './icons.js';
import { leaning, nearKeys, rings, wholePiano } from './first.js';
import { STEP_PICTURES } from './allow.js';
import { CABLE_PICTURES, plugged } from './cable.js';
import { hasLoudness, shape } from './force.js';
import { playerView, showPlace, showState } from './player.js';
import { askCards, handCards, wordCard, wrongCards } from './cards.js';

const $ = (sel, root = document) => root.querySelector(sel);
const MIDI_BROWSER = 'https://apps.apple.com/app/midiweb-browser/id6757226617';
const LEVELS = {
  easy: 'The melody alone, one note at a time.',
  medium: 'The melody with one bass note at a time.',
  full: 'As written, with chords and grace notes.',
};
const SPEEDS = [0.25, 0.5, 0.7, 0.85, 1];

// ---------- saved data ----------

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`pc.${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`pc.${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};
const usualNames = (language) => (language === 'tr' ? 'solfege' : 'letters');
const settings = { names: null, click: 'on', care: 'normal', language: phoneLanguage(), ...store.get('settings', {}) };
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
let whenDeaf = null; // what an open sheet that listens does when the microphone is gone
let whenLost = null; // what the open pause page does when the piano goes away
let whenPiano = null; // what an open sheet about listening does when a piano is connected

// ---------- sheets ----------

// page: it fills the whole screen.
function openSheet(html, onClose = null, page = false) {
  sheetClosed?.();
  whenDeaf = whenPiano = whenLost = null;
  sheetClosed = onClose;
  const panel = $('#sheet .panel');
  panel.innerHTML = html;
  panel.style.animation = 'none'; panel.offsetWidth; panel.style.animation = '';
  $('#sheet').classList.toggle('page', page);
  $('#sheet').hidden = false;
  panel.scrollTop = 0;
  panel.focus({ preventScroll: true });
  return panel;
}
function closeSheet() {
  sheetClosed?.();
  sheetClosed = whenDeaf = whenPiano = whenLost = null;
  $('#sheet').hidden = true;
}
function segment(root, value, pick) {
  const paint = (v) => root.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  root.onclick = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { paint(b.dataset.v); pick(b.dataset.v); } };
  paint(value);
}
const speedField = () => '<div class="speed"><span class="label">Speed</span><input type="range" id="speed" min="0" max="4" step="1" aria-label="Speed"><output></output></div>';
function speedSlider(panel, value, pick) {
  const slider = $('#speed', panel), out = $('.speed output', panel);
  const paint = () => { const text = `${Math.round(SPEEDS[slider.value] * 100)}%`; out.textContent = text; slider.setAttribute('aria-valuetext', text); slider.style.setProperty('--at', slider.value / 4); };
  slider.value = Math.max(0, SPEEDS.indexOf(value));
  slider.oninput = () => { paint(); pick(SPEEDS[slider.value]); };
  paint();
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

// The parts of the menu: play, find, add, mine, settings.
function showView(view) {
  $('#home').dataset.view = view;
  document.querySelectorAll('.view').forEach((el) => { el.hidden = el.id !== `view-${view}`; });
  document.querySelectorAll('#nav button').forEach((b) => { if (b.dataset.to === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  scrollTo(0, 0);
  if (view === 'find') { shown = 40; drawFound(); }
}

const coverOf = (s) => cover(s);
const SHELVES = [
  ['first', 'First steps', { id: 'first-five', title: 'First five keys', by: '' }, { scene: 'sun', palette: 'ochre' }], ['christmas', 'Christmas', { id: 'wewish', title: '', by: '' }, { scene: 'pines', palette: 'pine' }],
  ['1', 'Easy', { id: 'ode', title: '', by: '' }, { scene: 'petals', palette: 'rose' }], ['classic', 'Classics', { id: 'lune', title: '', by: '' }, { scene: 'moon', palette: 'night' }],
];
$('#shelves').innerHTML = SHELVES.map(([v, text, model, look]) => { const c = cover(model, look); return `<button class="shelf" data-shelf="${v}" style="background: ${c.near}"><span class="art">${c.svg}</span><b>${text}</b></button>`; }).join('');

function drawHome() {
  const heard = input.source !== 'screen', kept = store.get('listens', ''), set = !unset() && !barred(), now = heard || chose ? input.source : kept, source = $('#source');
  source.classList.toggle('unset', !set);
  source.innerHTML = set ? `${icon({ midi: 'cable', mic: 'mic', screen: 'phone' }[now] || 'cable', 22)}<i class="lamp${heard && pianoHeard ? ' on' : ''}"></i>` : input.madeForMidi ? `${icon('cable', 22)}<span>Connect the piano</span>` : `${icon('mic', 22)}<span>Set the microphone</span>`;
  source.setAttribute('aria-label', !set ? input.madeForMidi ? 'Connect the piano' : 'Set the microphone' : heard || chose ? `${sourceText()}. ${heard ? pianoHeard ? 'Piano heard. ' : 'Not heard yet. ' : ''}Change` : 'Piano');

  // The big card: the song that was left halfway, or else the last one that was open.
  const known = (kept) => kept && (findSong(kept.id) || catalogue.entry(kept.id)), last = store.get('resume', null), going = known(last), s = going || known(store.get('recent', null)) || songById('first-five'), c = coverOf(s);
  const at = going && last.bar > 0 && s.bars ? last.bar / s.bars : 0;
  $('#hero').innerHTML = `<div class="hero" style="background: ${c.near}"><button class="open" data-song="${s.id}"><span class="art">${c.svg}</span><span class="strip"><b data-as-is>${escape(titleOf(s))}</b>${at ? `<span class="track"><i style="width: ${Math.round(at * 100)}%"></i></span>` : ''}</span></button>
    <button class="go" data-go="${s.id}" aria-label="${at ? `Carry on from bar ${last.bar + 1}` : 'Play'}">${icon('play', 32)}</button></div>`;

  $('#own').innerHTML = `${library.songs.map(card).join('')}<button class="song new" data-to="add" aria-label="Add a song"><span class="pic">${icon('add', 40)}</span></button>`;
  $('#keep-note').hidden = !library.songs.length;
  $('#lost').innerHTML = library.gone ? `<div class="warn"><p>${library.gone === 1 ? 'A song you added is no longer on this phone. The browser deleted it.' : `${library.gone} songs you added are no longer on this phone. The browser deleted them.`}</p><p>If you saved a backup, open it. If not, you have to add them again.</p><div class="actions"><button data-lost="open">Open a backup</button><button data-lost="ok">Hide this</button></div></div>` : '';
  drawFound();
}
$('#lost').onclick = (e) => {
  const what = e.target.closest('[data-lost]')?.dataset.lost;
  if (what === 'open') pick();
  if (what === 'ok') { library.gone = 0; drawHome(); }
};

const translated = (s) => (s.renamed ? null : titleIn(s.title)); // a name the player typed stays as it is
const titleOf = (s) => translated(s) || s.title;
const KINDS = { picture: 'Photo', recording: 'Recording' };
function card(s) {
  const best = Object.values(progress[s.id] || {}).map((p) => p.best).filter((b) => b != null), top = Math.round(Math.max(...best) * 100), unsure = s.own ? unsureBars(s).length : 0;
  const level = s.level ? `<span class="level" role="img" aria-label="${DIFFICULTY[s.level]}">${[1, 2, 3].map((i) => `<i${i <= s.level ? ' class="on"' : ''}></i>`).join('')}</span>` : '';
  return `<button class="song" data-song="${s.id}"><span class="pic">${coverOf(s).svg}${best.length ? `<span class="badge" aria-label="Best ${top}%">${top}%</span>` : ''}</span>
    <b data-as-is>${escape(titleOf(s))}</b><small>${level}<span>${s.own ? unsure ? `${unsure} to check` : KINDS[s.kind] || s.kind || 'PDF' : escape(s.by)}</span></small></button>`;
}
function about(s) {
  if (s.own) { const unsure = unsureBars(s).length; return `From your ${s.kind || 'PDF'}, ${s.bars} bars${unsure ? `. ${unsure} to check` : ''}`; }
  if (s.about) return `${translated(s) ? `${escape(s.title)}. ` : ''}${s.by}. ${s.about}`;
  return `${translated(s) ? `${escape(s.title)}. ` : ''}${escape(s.by)}. ${DIFFICULTY[s.level]} as written, ${s.bars} bars${s.short ? ', short version' : ''}`;
}

// ---------- search ----------

const DIFFICULTY = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };
const CHIPS = [['christmas', 'Christmas'], ['1', 'Easy'], ['2', 'Medium'], ['3', 'Hard']];
const isChristmas = (s) => s.christmas || s.group === 'Christmas songs';
const FILTERS = {
  first: (s) => s.group === 'New to piano? Start here' || s.group === 'Easy tunes', christmas: isChristmas, classic: (s) => s.level >= 2 && !isChristmas(s),
  1: (s) => s.level === 1, 2: (s) => s.level === 2, 3: (s) => s.level === 3,
};
const finder = $('#find');
let chip = '', index = null, shown = 40;

function setChip(v) {
  chip = v;
  const own = { first: 'First steps', classic: 'Classics' }[chip]; // these two are only reached from their shelf
  $('#chips').innerHTML = [...(own ? [[chip, own]] : []), ...CHIPS].map(([k, text]) => `<button data-v="${k}" aria-pressed="${k === chip}">${text}</button>`).join('');
  shown = 40; drawFound();
}
$('#chips').onclick = (e) => { const v = e.target.closest('button')?.dataset.v; if (v) setChip(chip === v ? '' : v); };
finder.oninput = () => { shown = 40; drawFound(); };
finder.onkeydown = (e) => { if (e.key === 'Enter') finder.blur(); };

// Where else to look. Opens in a new tab; the app itself sends nothing.
const webSearch = (words) => {
  const q = encodeURIComponent(words);
  return `<a class="linkish" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(`${words} piano sheet music pdf`)}">Search the web</a>
    <a class="linkish" target="_blank" rel="noopener" href="https://musescore.com/sheetmusic?text=${q}">Search MuseScore</a>`;
};

function drawFound() {
  if ($('#view-find').hidden) return;
  const words = finder.value.trim();
  index ??= [...library.songs, ...SONGS, ...catalogue.entries].map(prepareSearch);
  const hits = (words ? search(index, words) : index.map((p) => p.entry)).filter(FILTERS[chip] || (() => true));
  if (chip === 'classic' && !words) hits.sort((x, y) => (y.id === 'gnossienne') - (x.id === 'gnossienne'));
  const elsewhere = words ? `<div class="elsewhere"><h3>${hits.length ? 'Not the one you mean?' : `“${escape(words)}” is not in the library`}</h3>
    <p class="note">Do you have it as a file? Add a PDF, MIDI or MusicXML and I teach it to you. You can also look for one:</p>
    <div class="actions"><button class="main" data-to="add">Add a file</button>${webSearch(words)}</div></div>` : '';
  $('#found').innerHTML = `<p class="spoken" role="status">${hits.length === 1 ? '1 song' : `${hits.length} songs`}</p><div class="grid">${hits.slice(0, shown).map(card).join('')}</div>
    ${hits.length > shown ? '<button class="plain" data-more>Show more</button>' : ''}${elsewhere}`;
}

$('#home').addEventListener('click', (e) => {
  const button = e.target.closest('button'), does = button?.dataset;
  if (!does) return;
  if (does.to) showView(does.to);
  if (does.song) openSong(does.song);
  if (does.go) {
    const last = store.get('resume', null);
    openSong(does.go, last?.id === does.go ? { mode: 'wait', hands: last.hands, level: last.level || 'full', from: last.bar } : {}, true);
  }
  if (does.shelf) {
    if (does.shelf === 'first' && !progress['first-five']) { openSong('first-five'); return; }
    finder.value = '';
    showView('find');
    setChip(does.shelf);
  }
  if ('more' in does) { shown += 80; drawFound(); }
  if (does.pick) pick(does.pick);
  if ('web' in does) lookOnWeb();
  if (does.keep === 'save') saveSongs();
  if (does.keep === 'open') pick();
  if (does.keep === 'home') homeScreen();
});
$('#to-settings').onclick = () => showView('settings');
$('#source').onclick = () => { const home = () => { closeSheet(); drawHome(); }; if (unset()) firstOf()(home); else if (barred()) allow(home); else soundCheck(); };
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
  $('#stored').hidden = !parts.length;
  $('#stored small').textContent = `${Math.round(parts.reduce((sum, p) => sum + p.size, 0) / 1e6)} MB`;
  return parts;
}
$('#stored').onclick = async () => {
  const parts = await drawStored();
  const panel = openSheet(`<h2>Downloads on this phone</h2>${parts.map((p) => `<div class="row"><span>${p.name}, ${Math.round(p.size / 1e6)} MB</span><button data-forget="${p.id}">Delete</button></div>`).join('')}<p class="note">Your songs stay. The app offers the download again when you need it.</p><div class="actions"><button class="main" data-do="close">Close</button></div>`);
  panel.onclick = async (e) => {
    if (e.target.closest('[data-do]')) { closeSheet(); return; }
    const button = e.target.closest('[data-forget]');
    if (!button) return;
    if (!button.dataset.sure) { button.dataset.sure = '1'; button.textContent = 'Really delete?'; return; }
    button.disabled = true;
    await forget(button.dataset.forget);
    if ((await drawStored()).length) $('#stored').onclick(); else closeSheet();
  };
};
drawStored();

// ---------- keeping the player's own songs ----------

// Safari deletes what a site keeps after a week of use without a visit. An app on the Home Screen has a store of its own.
const inSafari = navigator.standalone === false && !navigator.requestMIDIAccess && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
$('#keep-note').textContent = inSafari ? 'Safari can delete the songs you added when you don\'t open this page for a week. Save them in a file, or use the app from the Home Screen.' : 'The songs you added are only on this device. Keep a copy in a file.';
$('#to-home').hidden = !inSafari;
async function saveSongs(then = null) {
  let gone = false;
  const close = () => { closeSheet(); then?.(); };
  if (!library.songs.length && !Object.keys(progress).length) { openSheet('<h2>No songs of your own yet</h2><p>Songs you add yourself are saved here. The songs of the app are always there.</p><div class="actions"><button class="main">Close</button></div>').onclick = (e) => { if (e.target.closest('button')) close(); }; return; }
  const waiting = openSheet('<h2>Collecting your songs</h2><div class="actions"><button class="quiet">Cancel</button></div>', () => { gone = true; });
  waiting.onclick = (e) => { if (e.target.closest('button')) close(); };
  const blob = await pack(library.songs, progress, (id) => library.file(id)).catch((e) => { console.error(e); return null; });
  if (gone) return;
  if (!blob) { problem('error'); return; }
  const file = new File([blob], `piano-coach-${new Date().toLocaleDateString('sv')}.songs`, { type: 'application/octet-stream' }), share = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] });
  const count = library.songs.length, panel = openSheet(`<h2>Your songs are ready to save</h2><p>${count ? `${count === 1 ? '1 song' : `${count} songs`}, ${Math.max(0.1, Math.round(blob.size / 1e5) / 10)} MB. With your corrections, your scores and the files they came from.` : 'You added no songs, so the file holds your scores.'}</p>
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

const better = (id, scores) => { for (const [key, s] of Object.entries(scores || {})) { const now = (progress[id] ??= {})[key]; if (!now || now.best < s.best) progress[id][key] = s; } };
async function openBackup(bytes) {
  let entries, others;
  try { entries = compare(unpack(bytes), library.songs); others = otherScores(bytes); } catch (e) { console.error(e); problem('backup'); return; }
  let kept = 0, failed = 0;
  for (const { song: mine, progress: scores, file, what } of entries) {
    if (what !== 'same') { if (await library.save(mine, file, mine.changed || 0)) kept++; else failed++; }
    better(mine.id, scores);
  }
  for (const id in others) better(id, others[id]);
  store.set('progress', progress);
  library.songs.sort((a, b) => b.added - a.added);
  library.gone = 0;
  index = null;
  drawHome();
  const here = entries.length - kept - failed, songs = (n) => (n === 1 ? '1 song' : `${n} songs`);
  openSheet(`<h2>${!entries.length ? 'Your scores are back' : kept ? 'Your songs are back' : failed ? 'This browser would not store the song' : 'You already have all of them'}</h2><ul class="facts">${[kept && `Brought back: ${songs(kept)}`, here && `Already here: ${songs(here)}`, failed && `Could not be stored: ${songs(failed)}. Free some space on the phone and try again.`].filter(Boolean).map((t) => `<li>${t}</li>`).join('')}</ul><div class="actions"><button class="main">Close</button></div>`).onclick = (e) => { if (e.target.closest('button')) closeSheet(); };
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
    <ol class="way lines">${STEPS.map(([text, picture]) => `<li><svg viewBox="0 0 100 52" aria-hidden="true">${picture}</svg><span>${text}</span></li>`).join('')}</ol>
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
  panel.onclick = (e) => { const what = e.target.closest('[data-do]')?.dataset.do; if (what === 'close') closeSheet(); if (what === 'other') { closeSheet(); pick(); } };
}

const picker = $('#file');
// The files each tile offers. An iPhone greys out endings it does not know, such as .mxl, so those are not narrowed.
const ACCEPT = { photo: 'image/*', pdf: 'application/pdf,.pdf', sound: 'audio/*' };
function pick(kind = '') {
  sound.unlock();
  if (kind && inSafari && !library.songs.length && !store.get('home-shown', false)) { homeScreen(() => pick(kind)); return; }
  picker.accept = ACCEPT[kind] || '';
  picker.click();
}
function lookOnWeb() {
  const panel = openSheet(`<h2>Look for notes on the web</h2><p>Save what you find as a file, then add it here.</p><form class="name"><input type="search" enterkeyhint="search" autocomplete="off" aria-label="Name of the song" placeholder="Name of the song" value="${escape(finder.value.trim())}"></form><div class="actions" id="links"></div><div class="actions"><button class="quiet" data-do="close">Close</button></div>`), box = $('input', panel);
  const draw = () => { $('#links', panel).innerHTML = box.value.trim() ? webSearch(box.value.trim()) : ''; };
  box.oninput = draw;
  $('form', panel).onsubmit = (e) => { e.preventDefault(); box.blur(); };
  panel.onclick = (e) => { if (e.target.closest('[data-do]')) closeSheet(); };
  draw();
  box.focus();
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
    if (what === 'other') { closeSheet(); pick(); }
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
    if (what === 'other') { closeSheet(); pick(); }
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

// Reads the stored page once more in place of the old notes. If the reading fails, the song stays as it is.
async function readAgain(mine, bytes, times, wanted = () => true) {
  const { readPdf } = await import('./score/load.js'), { toSong } = await import('./score/song.js');
  const read = await readPdf(bytes.slice(), undefined, times), { id, title, added, renamed, soloist } = mine, fresh = toSong(read.score, { id, title });
  read.doc.destroy?.();
  if (!wanted()) return;
  for (const key of Object.keys(mine)) delete mine[key];
  Object.assign(mine, fresh, { added, times, renamed, soloist });
  await library.save(mine);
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
    again: bytes && !picture && ((times) => readAgain(mine, bytes, times)),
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

const MIC_OFF = '<div class="warn" role="status"><p><b>The microphone was switched off.</b></p></div>';
const MIC_STOPPED = '<div class="warn" role="status"><p><b>The microphone was switched off.</b></p><p>Tap Microphone to switch it on again.</p></div>';
let pianoHeard = false; // a note from the piano itself, in this visit
async function soundCheck(then = () => drawHome(), problem = '', back = null) {
  const canMidi = input.hasMidi, ready = () => chose || input.source !== 'screen', now = input.source !== 'screen' ? input.source : chose ? 'screen' : canMidi ? 'midi' : 'mic', deaf = input.source === 'mic' && !input.mic;
  const tile = (what, sign, text, small = '') => `<button class="tile${what === now ? ' on' : ''}" data-do="${what}">${icon(sign, 44, 2)}${what === now && ready() && !deaf ? `<i class="tick">${icon('ok', 30, 3)}</i>` : ''}<span>${text}${small ? `<small>${small}</small>` : ''}</span></button>`;
  const panel = openSheet(`<div class="top"><button class="round" data-do="close" aria-label="Back">${icon('back')}</button><h1>Piano</h1></div><div class="inside">
    ${problem}
    ${tile('mic', 'mic', 'Microphone', 'Turn the piano\'s speaker on and unplug headphones.')}
    <div class="grid">${tile('midi', 'cable', 'Cable', input.device ? 'Connected' : '')}${tile('screen', 'phone', 'Play on the phone')}</div>
    ${input.mic ? `<div class="live"><div class="vu" aria-hidden="true">${'<i></i>'.repeat(12)}</div><b role="status">${pianoHeard ? 'I can hear you well' : 'Press a key'}</b><button class="plain" data-do="tune">Set the microphone</button></div>` : ''}
    <p class="note">The microphone checks single notes, and most notes in chords and with both hands. A cable checks every key exactly.</p></div>`, () => { clearInterval(timer); off(); }, true);
  const bars = panel.querySelectorAll('.vu i'), timer = bars.length ? setInterval(() => {
    const at = Math.min(1, Math.max(0, 1 + Math.log10(Math.max(input.level, 1e-6)) / 4.3)) * bars.length;
    bars.forEach((el, i) => { el.className = at > i ? 'on' : ''; });
  }, 60) : 0;
  const off = input.listen((e) => { if (e.type === 'on' && e.source === 'mic' && e.sure && $('.live b', panel)) $('.live b', panel).textContent = 'I can hear you well'; });
  if (input.mic) whenDeaf = () => soundCheck(then, MIC_STOPPED);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (!what) return;
    if (what === 'close') { if (back) back(); else if (song) { if (ready()) setup(); else showHome(); } else { closeSheet(); drawHome(); } return; }
    if (what === 'tune') { tune(() => soundCheck(then)); return; }
    if (what === 'midi') { cable(then); return; }
    await sound.unlock();
    if (what === 'screen') { input.use('screen'); chose = true; store.set('listens', 'screen'); closeSheet(); then(); return; }
    try {
      await input.startMic();
      if (unset()) tryKeys(then);
      else if (problem && chose) { closeSheet(); then(); } else testKeys(then); // it only had to be switched on again
    } catch (error) { noMic(then, what, error); }
  };
}

function explain(what, error) {
  const say = (...lines) => `<div class="warn">${lines.map((l) => `<p>${l}</p>`).join('')}</div>`;
  if (what === 'midi') return say('The browser did not allow a MIDI connection.', 'Reload the page and choose Allow, or use the microphone.');
  if (error.name === 'NotAllowedError' && navigator.standalone) return say('The microphone is blocked, so I can\'t hear you.', 'The app on the Home Screen asks again each time you start it. Try again and tap Allow.', 'If no question appears, close the app completely and open it again. If that does not help, open Settings, then Apps, Safari, Microphone, and choose Ask or Allow.');
  if (error.name === 'NotAllowedError') return say('The microphone is blocked, so I can\'t hear you.', 'On iPhone, open Settings, then Apps, Safari, Microphone, and choose Ask or Allow. Then reload this page.');
  if (error.name === 'NotFoundError') return say('I found no microphone on this device.');
  if (error.message === 'unsupported') return say('This browser gives pages no microphone. Open the page in Safari.');
  if (error.message === 'no answer') return say('The microphone does not answer.', 'If the phone asks for it, tap Allow. If not, try again.');
  return say('The microphone did not start. Close other apps that use it and try again.');
}

function testKeys(then) {
  const heard = [];
  const panel = openSheet(`
    <h2>Play any three keys</h2>
    <p>One at a time, on your piano. Speaker on, no headphones, phone close to it.</p>
    <div class="heard"><span></span><span></span><span></span></div>
    <div class="meter" aria-hidden="true"><i></i></div><p class="note" id="levels"></p>
    <p class="note" id="hint" role="status">Waiting for the first key.</p>
    <div class="actions"><button data-do="other">Use something else</button><button class="main" data-do="ok" disabled>Continue</button></div>`,
  () => { off(); clearInterval(timer); });
  whenDeaf = () => soundCheck(then, MIC_STOPPED);
  whenPiano = goesOn(then);
  const hint = $('#hint', panel), started = performance.now();
  const done = () => { chose = true; store.set('listens', 'mic'); closeSheet(); then(); };
  const off = input.listen((e) => {
    if (e.type !== 'on' || e.source === 'screen' || heard.length >= 3) return;
    if (!e.sure) { hint.textContent = 'I heard something but could not tell which key. Play it again, a little firmer.'; return; }
    heard.push(e.pitch);
    const box = panel.querySelectorAll('.heard span')[heard.length - 1];
    box.textContent = name(e.pitch);
    box.classList.add('on');
    $('[data-do=ok]', panel).disabled = false;
    hint.textContent = heard.length < 3 ? 'Heard it. Is the name right? Play another.' : 'I can hear you well.';
    if (heard.length === 3 && faint()) hint.textContent = 'I can hear you, but only just. Turn the piano up or move the phone closer.';
    if (heard.length === 3 && !faint() && input.noise > 0.008) hint.textContent = 'I can hear you, but the room is noisy. Talking or music nearby can be taken for notes.';
    if (heard.length === 3) setTimeout(() => { if (panel.contains(hint)) done(); }, faint() || input.noise > 0.008 ? 5000 : 1300);
  });
  let peak = 0;
  const faint = () => peak < input.noise * 10; // hardly louder than the room
  const timer = setInterval(() => {
    peak = Math.max(peak, input.level);
    drawLevels(panel);
    if (!heard.length && performance.now() - started > 9000) {
      hint.textContent = 'Nothing yet. If the bar does not move when you play, turn the piano up, unplug headphones, or move the phone closer.';
    }
  }, 60);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'ok') done();
    if (what === 'other') soundCheck(then);
  };
}

// ---------- setting the microphone ----------

const offer = (text, stays = false) => { if (!$('#past').hidden) return; const button = $('#not-heard'); button.textContent = text; button.hidden = false; button.dataset.stays = stays ? 'yes' : ''; };
function offerTune() { if (input.source === 'mic' && session.mode === 'wait') offer('Not heard? Set the microphone'); }
// A noisy test turned the microphone down. The room may be quiet by now, so say it once a visit.
let reminded = false;
function remindLow() {
  if (reminded || !settings.lowered || input.source !== 'mic' || session.mode === 'listen') return;
  reminded = true;
  offer('The microphone is set to Less. Measure again', true);
}
const toTune = () => { if (!running) return; stop(); remember(); tune(paused); };
$('#not-heard').onclick = $('#past .round').onclick = toTune;
$('#past .big').onclick = () => { if (running) session.skip(true); };

// First the room alone, then five keys. A press that does not count makes the microphone listen for fainter notes.
async function tune(then) {
  try { await input.startMic(); chose = true; store.set('listens', 'mic'); } catch (error) { noMic(then, 'mic', error); return; }
  let room = 0;
  const panel = openSheet(`<h2>Set the microphone</h2>
    <p id="ask" class="ask" role="status">Be quiet for a moment. I listen to the room.</p>
    <div class="heard">${TEST_KEYS.map(() => '<span></span>').join('')}</div>
    <div class="meter" aria-hidden="true"><i></i></div><p class="note" id="levels"></p>
    <p class="note" id="hint"></p>
    <div class="actions"><button class="main" data-do="missed" hidden>I pressed it, nothing happened</button><button class="quiet" data-do="close">Cancel</button></div>`,
  () => { clearInterval(timer); test.stop(); });
  whenDeaf = () => soundCheck(then, MIC_STOPPED);
  const ask = $('#ask', panel), hint = $('#hint', panel), missed = $('[data-do=missed]', panel);
  const test = fiveKeys({
    ask: (i, usual) => {
      if (!i) { room = usual; missed.hidden = false; }
      ask.textContent = i % 2 ? `Play ${name(TEST_KEYS[i])}` : `Play ${name(TEST_KEYS[i])}, softly`;
      hint.textContent = 'The key is in the middle of the piano.';
    },
    heard: (i) => { const box = panel.querySelectorAll('.heard span')[i]; box.textContent = name(TEST_KEYS[i]); box.classList.add('on'); },
    hint: (text) => { hint.textContent = text; },
    quieter: () => { ask.textContent = 'I heard something. Be quiet once more.'; },
    lower: true,
    done: ({ falseNotes, firsts }) => tuned(then, { falseNotes, first: firsts.filter(Boolean).length, room }),
  });
  const timer = setInterval(() => drawLevels(panel, room), 60);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') then();
    if (what === 'missed') test.missed();
  };
}

// The test itself, for the sheet above and for the first time. on: what to show.
function fiveKeys(on) {
  let falseNotes = 0, misses = 0, tried = 0, test = null, round = 0, strays = 0, taps = 0, vague = 0, faint = false, slow = 0; // strays: sounds that were no clear key, vague: those for one key
  const levels = [], heard = [], firsts = [], lowered = settings.lowered; // firsts: heard at the first press, for each key
  if (lowered) setCare('normal'); // that was for the noise of last time
  input.peak = 0;
  const next = () => {
    tried = taps = vague = 0;
    clearTimeout(slow);
    on.slow?.(false);
    slow = setTimeout(() => on.slow?.(true), 6000);
    if (test.index >= TEST_KEYS.length) { on.done({ falseNotes, firsts, heard, any: test.steps.some((s) => !s.skipped), noisy: falseNotes > 1 || (strays > 2 && !faint) }); return; }
    on.ask(test.index, room, heard);
  };
  const miss = (why) => {
    tried++; misses++;
    const better = advise(settings.care, { falseNotes: 0, misses });
    if (better !== settings.care && falseNotes < 2) { setCare(better); misses = 0; on.hint(`${why} I listen more closely now. Play it again.`); } else on.hint(`${why} Play it again.`);
  };
  const off = input.listen((e) => {
    if (e.source !== 'mic' && e.type !== 'maybe') return;
    if (!test) { if (e.type === 'on') falseNotes++; return; }
    if (e.type === 'maybe') { test.maybe(e.lag, e.sound); return; }
    if (e.type !== 'on') return;
    const before = test.index, said = test.noteOn(e.pitch, { lag: e.lag, sure: e.sure, struck: e.struck, chords: false, sound: e.sound, voice: e.voice });
    if (test.index > before) {
      firsts[before] = !tried; 
      // In a quiet room three unclear presses mean that the piano is too soft, not that somebody talks.
      const soft = vague > 2 && falseNotes < 2;
      faint ||= soft; heard[before] = !taps && !soft;
      on.heard?.(before);
      next();
    } else if (said?.type === 'wrong') on.hint((said.pitch - TEST_KEYS[before]) % 12 ? `I heard ${name(said.pitch)}.` : 'That was the same note in another octave. Take the one nearest the middle.');
    else if (said?.type === 'unsure') { strays++; vague++; miss('I heard something but could not tell which key.'); }
  });
  let room = 0;
  const timer = setInterval(() => { if (!test) levels.push(input.level); }, 60);
  let wait = 0;
  const quiet = () => { wait = setTimeout(() => {
    // Keys pressed too soon, or talk: once more, before anything is set by it.
    if (falseNotes > 1 && !round++) { falseNotes = 0; levels.length = 0; on.quieter(); quiet(); return; }
    clearInterval(timer);
    test = new Session(TEST_SONG, { mode: 'wait', byMic: true });
    room = levels.sort((a, b) => a - b)[levels.length >> 1] || 0; // the usual level, talking included
    if (falseNotes > 1 && on.lower) setCare(advise(settings.care, { falseNotes, misses: 0 }), true);
    next();
  }, 3500); };
  quiet();
  return {
    missed() {
      if (!test) return;
      taps++;
      if (taps < 4) { miss('I did not hear it.'); return; }
      firsts[test.index] = heard[test.index] = false; test.skip(); next(); // nobody has to stay on one key
    },
    stop() { off(); clearTimeout(slow); clearInterval(timer); clearTimeout(wait); if (lowered && !test) setCare('low', true); },
  };
}

// ---------- the phone does not let the app listen ----------

// What the browser says: 'granted', 'prompt' (it will ask), 'denied', or '' when it does not tell. Then the last try counts.
let permission = '', later = false; // later: "Later" was tapped, in this visit
const watchPermission = async () => {
  try {
    const status = await navigator.permissions.query({ name: 'microphone' });
    permission = status.state;
    status.onchange = () => { permission = status.state; whenAllowed?.(); if (!song) drawHome(); };
  } catch { permission = store.get('barred', false) ? 'prompt' : ''; }
  whenAllowed?.();
  if (!song) drawHome();
};
let whenAllowed = null; // what an open page about the permission does when it changes
// The app was set up here and would listen now, but may not.
const barred = () => store.get('listens', '') === 'mic' && !input.mic && !['', 'granted'].includes(permission) && !(input.hadMic && permission === 'prompt');

// Asks at once. Gives the error and how fast it came: no person says no within a third of a second.
const asked = () => { const from = performance.now(); return input.startMic().then(() => null, (error) => ({ error, fast: performance.now() - from < 350 })); };

// Why nothing can be heard, with the way to put it right.
function noMic(then, what, error) {
  if (what !== 'mic' || error.name !== 'NotAllowedError') { soundCheck(then, explain(what, error)); return; }
  store.set('barred', true);
  if (permission === 'denied') refused(then); else allow(then, Promise.resolve({ error, fast: false }));
}

// The app was set up before, so after the permission the song starts, without the five keys.
// asking: the question is on the screen already. Without it the button asks.
function allow(then, asking = null) {
  const panel = firstPage(leaning('ask'), `<h1>Allow the microphone</h1><p>When the phone asks, tap Allow.</p>
    <div class="on-no"${asking ? ' style="visibility: hidden"' : ''}>${inSafari ? '<p class="note">So that it does not ask each time: the button left of the address, Website Settings, Microphone, Allow.</p>' : ''}<button class="big" data-do="mic">${icon('mic', 26)}<span>Switch the microphone on</span></button>${BY_CABLE}<div class="pair"><button class="faint" data-do="later">Later</button></div></div>`, () => { clearTimeout(slow); });
  whenPiano = goesOn(then);
  const more = $('.on-no', panel), show = () => { more.style.visibility = ''; }, slow = asking && setTimeout(show, 2000), here = () => panel.contains(more);
  const wait = async (question, second) => {
    const no = await question;
    if (!here()) return;
    if (!no) { store.set('barred', false); chose = true; closeSheet(); then(); return; }
    if (no.error.message === 'no answer') { show(); return; }
    if (no.error.name !== 'NotAllowedError') { soundCheck(then, explain('mic', no.error)); return; }
    store.set('barred', true);
    if (second || no.fast || permission === 'denied') refused(then); else show();
  };
  if (asking) wait(asking, false);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'mic') wait(asked(), true);
    if (what === 'cable') cable(then);
    if (what === 'later') playHere(then);
  };
}

// On the phone's own keys, this once. What is stored about the microphone stays.
function playHere(then) { later = true; input.use('screen'); chose = Boolean(song); closeSheet(); then(); }

const onHomeScreen = navigator.standalone === true;
function refused(then, still = false) {
  const steps = onHomeScreen ? [['close', 'Close the app and open it again'], ['question', 'When the phone asks, tap Allow']]
    : [['address', 'Tap the button left of the address'], ['menu', 'Open Website Settings', 'Not there? Tap the three dots first.'], ['allow', 'Choose Allow for Microphone']];
  const panel = openSheet(`<div class="top"><button class="round" data-do="close" aria-label="Close">${icon('no')}</button></div><div class="inside first refused">
    <h1>The microphone is off</h1><p role="status">${still ? 'Still off. Try the steps once more.' : onHomeScreen ? 'Two steps switch it on.' : 'Three steps switch it on.'}</p>
    <ol class="way">${steps.map(([picture, text, note], i) => `<li>${STEP_PICTURES[picture]}<div><i data-as-is>${i + 1}</i><b>${text}</b>${note ? `<small>${note}</small>` : ''}</div></li>`).join('')}</ol>
    <button class="big end-of-page" data-do="again">${icon('again', 26)}<span>Try again</span></button><div class="pair"><button class="faint" data-do="here">Play on the phone</button><button class="faint" data-do="help">It did not work?</button></div></div>`, () => { whenAllowed = null; }, true);
  whenPiano = goesOn(then);
  whenAllowed = () => { if (permission === 'granted' || permission === 'prompt') allow(then); }; // changed in the meantime: one tap is left
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') { if (song) { input.use('screen'); setup(); } else { closeSheet(); drawHome(); } }
    if (what === 'here') playHere(then);
    if (what === 'help') {
      openSheet(`<h2>Another way</h2><ol><li>Open Settings on the iPhone.</li><li>Tap Apps, then Safari, then Microphone.</li><li>Choose Ask or Allow.</li><li>Come back here and try again.</li></ol><div class="actions"><button class="main">Back</button></div>`).onclick = (x) => { if (x.target.closest('button')) refused(then); };
    }
    if (what !== 'again') return;
    const button = e.target.closest('button');
    button.disabled = true;
    const no = await asked();
    if (!panel.contains(button)) return;
    if (!no) { store.set('barred', false); chose = true; closeSheet(); then(); return; }
    // Safari takes a new setting over only when the page is loaded again. The same song opens after that.
    if (!still && !onHomeScreen) { sessionStorage.setItem('pc.reopen', song?.id || ''); location.reload(); return; }
    refused(then, true);
  };
}

// After loading the page again for a new setting. Nobody has tapped yet, so the page with the one button comes first.
async function reopen() {
  const id = sessionStorage.getItem('pc.reopen');
  if (id == null) return;
  sessionStorage.removeItem('pc.reopen');
  await watchPermission();
  const then = () => { if (id) openSong(id); else { closeSheet(); drawHome(); } };
  if (permission === 'denied') refused(then, true); else allow(then);
}

// ---------- the first time ----------

const BY_CABLE = `<button class="plain by-cable" data-do="cable">${icon('cable', 26)}<span>Connect by cable</span></button>`;
const goesOn = (then) => () => { closeSheet(); then(); };

// Until it is known how the app listens here. Phones that have used the app before never see these pages.
const unset = () => !store.get('listens', '') && input.source !== 'midi';
const firstPage = (drawing, inside, onClose = null) => openSheet(`<div class="cover tall">${drawing}</div><div class="inside first">${inside}</div>`, onClose, true);

function first(then, problem = '') {
  const panel = firstPage(leaning(), `<h1>Let your phone hear you</h1>${problem || '<p>Lean the phone on the piano and turn the piano\'s sound up.</p>'}
    <button class="big end-of-page" data-do="mic">${icon('mic', 26)}<span>${problem ? 'Try again' : 'Set the microphone'}</span></button>${BY_CABLE}<div class="pair"><button class="faint" data-do="later">Later</button></div>`);
  whenPiano = goesOn(then);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'cable') cable(then);
    if (what === 'later') { input.use('screen'); chose = Boolean(song); closeSheet(); then(); }
    if (what !== 'mic') return;
    e.target.closest('button').disabled = true;
    const slow = setTimeout(() => { if (panel.contains(e.target) && $('h1 + p', panel)) $('h1 + p', panel).textContent = 'If the phone asks for it, tap Allow.'; }, 1500);
    try { await input.startMic(); } catch (error) { clearTimeout(slow); if (!panel.contains(e.target)) return; if (error.name === 'NotAllowedError') noMic(then, 'mic', error); else first(then, explain('mic', error)); return; }
    if (panel.contains(e.target)) tryKeys(then); else input.use('screen');
  };
}

// ---------- the cable ----------

const firstOf = () => (input.madeForMidi ? cable : first);

// With a piano connected there is nothing to choose or to test. Without one the page waits for it.
async function cable(then, back = () => { if (song) setup(); else { closeSheet(); drawHome(); } }) {
  if (!input.hasMidi) { otherBrowser(then); return; }
  if (input.device) { input.use('midi'); goesOn(then)(); return; }
  const panel = openSheet(`<div class="cover tall">${plugged()}<button class="round" data-do="close" aria-label="Back">${icon('no')}</button></div><div class="inside first">
    <h1 role="status">Plug in the cable</h1><p>First switch the piano off. Put the square end into USB TO HOST at its back and the other end into the phone, then switch it on.</p>
    <div class="waits" role="status">${icon('cable', 24)}<span>Then press any key</span></div>
    <div class="pair end-of-page"><button class="faint" data-do="mic">Play with the microphone</button><button class="faint" data-do="here">Play on the phone</button></div></div>`, () => clearTimeout(slow), true);
  const slow = setTimeout(() => { $('.waits span', panel).textContent = 'I hear no key. Switch the piano off, plug the cable in again, switch it on.'; $('.waits', panel).insertAdjacentHTML('afterend', `<small data-as-is>MIDI: ${escape(input.ports.join(', ') || '0')}</small>`); }, 20000); // the names of the ports help to find out why
  whenPiano = () => {
    whenPiano = null;
    clearTimeout(slow);
    const page = $('.inside', panel);
    $('.cover', panel).innerHTML = plugged(true);
    page.innerHTML = '<h1 role="status">The piano is connected</h1>';
    setTimeout(() => { if (panel.contains(page)) goesOn(then)(); }, 800);
  };
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') back();
    if (what === 'mic') first(then);
    if (what === 'here') { input.use('screen'); chose = true; goesOn(then)(); }
  };
  const page = $('.inside', panel);
  try { await input.startMidi(); } catch (error) { if (panel.contains(page)) noMic(then, 'midi', error); }
}

// Safari can't read a piano. A free browser can, but it starts empty.
function otherBrowser(then) {
  const address = location.origin + location.pathname, mine = library.songs.length > 0 || Object.keys(progress).length > 0;
  const steps = [['get', 'Get the app MIDIWeb Browser'], ['open', 'Open this page there', `<button class="plain" data-do="copy">${icon('copy', 22)}<span>Copy the address</span></button>`], ['cable', 'Plug in the cable']];
  const panel = openSheet(`<div class="top"><button class="round" data-do="close" aria-label="Close">${icon('no')}</button><h1>Connect by cable</h1></div><div class="inside other">
    <p>Safari can't see the cable. For that you need a free app.</p>
    <ol class="way">${steps.map(([picture, text, more = ''], i) => `<li>${CABLE_PICTURES[picture]}<div><i data-as-is>${i + 1}</i><b>${text}</b>${more}</div></li>`).join('')}</ol>
    <div class="both end-of-page"><a class="big" data-do="get" href="${MIDI_BROWSER}" target="_blank" rel="noopener">${icon('save', 26)}<span>Get the app</span></a>${mine ? `<button class="plain" data-do="save">${icon('mine', 24)}<span>Take my songs and scores along</span></button>` : ''}</div></div>`, null, true);
  const copy = async () => {
    const text = $('[data-do=copy] span', panel);
    try { await navigator.clipboard.writeText(address); text.textContent = 'Copied'; setTimeout(() => { text.textContent = 'Copy the address'; }, 3000); } catch {
      if ($('.address', panel)) return;
      text.closest('div').insertAdjacentHTML('beforeend', `<small class="address" data-as-is>${escape(address)}</small>`);
    }
  };
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') soundCheck(then);
    if (what === 'save') saveSongs(() => otherBrowser(then));
    if (what === 'copy' || what === 'get') copy(); // the link itself opens the App Store, and the address is ready to paste after it
  };
}

const SOFT_KEY = 2; // one soft press shows whether the microphone has to listen more closely
function tryKeys(then) {
  const panel = openSheet(`<div class="top"><button class="round" data-do="close" aria-label="Back">${icon('no')}</button></div><div class="inside first try">
    <div class="words"><h1 role="status">Be quiet for a moment</h1><p id="hint" role="status"></p><div id="rings">${rings([], TEST_KEYS.length, false)}</div></div>
    <div class="where"><div id="whole">${wholePiano(null)}</div><div id="near">${nearKeys(null, name)}</div></div>
    <div class="hears">${icon('mic', 24)}<div class="meter" aria-hidden="true"><i></i></div></div>
    <button class="plain end-of-page" data-do="missed" style="visibility: hidden">I pressed it, it was not heard</button></div>`, () => { clearInterval(timer); test.stop(); }, true);
  const title = $('h1', panel), hint = $('#hint', panel), missed = $('[data-do=missed]', panel), timer = setInterval(() => drawLevels(panel), 60);
  whenDeaf = () => first(then, MIC_OFF);
  whenPiano = goesOn(then);
  const test = fiveKeys({
    slow: (on) => missed.classList.toggle('lit', on),
    quieter: () => { hint.textContent = 'I heard something. Be quiet once more.'; },
    ask: (i, room, heard) => {
      title.textContent = i === SOFT_KEY ? 'Now press it softly' : 'Press the lit key'; hint.textContent = '';
      missed.style.visibility = '';
      $('#rings', panel).innerHTML = rings(heard, TEST_KEYS.length);
      $('#whole', panel).innerHTML = wholePiano(TEST_KEYS[i]);
      $('#near', panel).innerHTML = nearKeys(TEST_KEYS[i], name);
    },
    hint: (text) => { hint.textContent = text; },
    done: (result) => { chose = true; if (result.any) store.set('listens', 'mic'); tried(then, result); },
  });
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'close') first(then);
    if (what === 'missed') test.missed();
  };
}

function tried(then, { heard, any, noisy }) {
  const good = heard.filter(Boolean).length >= TEST_KEYS.length - 1;
  const panel = firstPage(leaning(good), `<h1>${good ? 'I can hear you well' : any ? 'I did not hear some notes' : 'I heard no sound'}</h1>
    ${!any ? '<p>Are headphones plugged into the piano? Turn its sound up too.</p>' : noisy ? '<p>The room is noisy, talking can be taken for notes.</p>' : good ? '' : '<p>Turn the piano\'s sound up a little.</p>'}${rings(heard, TEST_KEYS.length)}
    ${good ? `<button class="big end-of-page" data-do="done">${song ? `${icon('play', 26)}<span>Start playing</span>` : '<span>OK</span>'}</button>`
    : `<button class="big end-of-page" data-do="again">${icon('again', 26)}<span>Try again</span></button><div class="pair"><button class="faint" data-do="done">${song ? 'Play anyway' : 'Leave it'}</button></div>`}`);
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'done') { closeSheet(); then(); }
    if (what === 'again') { try { await input.startMic(); tryKeys(then); } catch (error) { first(then, explain('mic', error)); } }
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
  whenDeaf = () => { if (!file) soundCheck(then, MIC_STOPPED); };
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

// How the app listens, or will listen as soon as the player starts: what worked last time on this phone.
const hearsBy = () => (input.source === 'screen' && !chose ? store.get('listens', '') : input.source);

// go: play at once, without the page with the choices.
async function openSong(id, preset = {}, go = false) {
  sound.unlock();
  // Inside the tap itself, before anything that waits: Safari may otherwise not show its question.
  const asking = go && barred() && !later && permission !== 'denied' && input.source !== 'midi' ? asked() : null;
  if (!findSong(id)) {
    try { await catalogue.open(id); } catch {
      openSheet('<h2>I need the internet for this song</h2><p>Open it once while you are connected. After that it stays on this phone.</p><div class="actions"><button class="main">Close</button></div>').onclick = (e) => { if (e.target.closest('button')) closeSheet(); };
      return;
    }
  }
  song = findSong(id);
  store.set('recent', { id });
  plan = { mode: 'wait', level: hearsBy() === 'mic' && song.hasLeft && song.kind !== 'recording' ? 'easy' : song.start, hands: 'R', speed: 1, from: 0, to: song.bars, loop: false, ...preset };
  document.body.classList.add('playing');
  $('#home').hidden = true;
  $('#play').hidden = false;
  window.scrollTo(0, 0);
  stage.resize(); // it had no size while the menu was open
  prepare();
  if (go) start(asking); else setup();
}

// Before the player's turn: true when the app knows how it listens and may. Otherwise the pages for that open, and then() follows them.
function mayHear(then, asking = null) {
  if (barred() && !later && input.source !== 'midi') { if (permission === 'denied') refused(then); else allow(then, asking || (permission === 'prompt' ? asked() : null)); return false; }
  if (chose || (input.source !== 'screen' && !unset())) return true;
  if (unset()) firstOf()(then); else again(store.get('listens', ''), then);
  return false;
}

// Starts what worked last time, without asking for the three keys again. If notes are not heard, the button for that appears while playing.
async function again(what, then) {
  const mine = song;
  let handed = false; // no answer for a while: the page about the permission takes over
  const slow = what === 'mic' && setTimeout(() => { if (song === mine) { handed = true; allow(then, asked()); } }, 1500);
  try {
    if (what === 'mic') await input.startMic(); else if (what === 'midi') { if (input.hasMidi) await input.startMidi(); } else chose = true;
  } catch (error) { if (song === mine && !handed) noMic(then, what, error); return; } finally { clearTimeout(slow); }
  if (song !== mine || handed) return;
  if (what === 'midi' && !input.device) { cable(then); return; }
  chose = true;
  prepare(); // now with the right listener
  then();
}

// Before playing: true when the app can hear again. The microphone may have been switched off meanwhile.
async function listening(then) {
  const mine = session, byMic = input.source === 'mic';
  const slow = setTimeout(() => { if (session === mine && song) say('Switching the microphone on', 'If the phone asks for it, tap Allow.'); }, 300);
  try {
    if (byMic) await input.startMic(); else await sound.unlock();
  } catch (error) { if (session === mine && song) noMic(then, 'mic', error); return false; } finally { clearTimeout(slow); }
  return session === mine && Boolean(song) && !document.hidden;
}

// The phone took the microphone away. Never look as if somebody were listening.
function deaf() {
  input.stopMic();
  pianoHeard = false;
  if (running && session.mode !== 'listen') { stop(); remember(); paused('The microphone was switched off. Carry on starts it again.'); }
  else whenDeaf?.();
}

// ---------- the sheet of music ----------

const PAPER_NO = { beat: 'This song has no beat, so I can\'t write it as notes.', exact: 'I can\'t write this song as notes without mistakes.', corrected: 'You corrected notes in this song, so there is no sheet of it any more.', net: 'I need the internet for these notes once.' };
let sheetTools = null, scores = new Map(); // scores: song id -> the source's own print

const pitchOf = (written) => { const [, letter, signs, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(written); return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] + (signs[0] === 'b' ? -signs.length : signs.length) + 12 * (Number(octave) + 1); };

const neverPaper = () => (song.loose ? PAPER_NO.beat : song.print === false || (song.own && !song.score) ? (song.corrected ? PAPER_NO.corrected : PAPER_NO.exact) : '');
// { sheet } drawn from this session's song, or { why }.
async function paperFor(run) {
  if (neverPaper()) return { why: neverPaper() };
  try {
    sheetTools ??= Promise.all([import('./sheet.js'), import('./check.js'), new FontFace('Piano Coach Notes', `url(${new URL('../fonts/notes.woff2', import.meta.url)})`).load().then((f) => document.fonts.add(f))]);
    const mine = song, [tools, { readable }] = await sheetTools;
    if (!scores.has(mine.id) && (mine.print || mine.score)) scores.set(mine.id, mine.score ? (await import('./score/printed.js')).unpack(mine.score) : await catalogue.score(mine.id));
    const score = scores.get(mine.id);
    // Corrected by the player since: then the print is no longer this song.
    const shown = new Set(score?.items.flatMap((q) => q.keys.map((k) => k.note))), fits = score?.items.every((q) => q.keys.every((k) => mine.notes[k.note]?.pitch === pitchOf(k.written))) && shown.size === mine.notes.length;
    if (score && !fits) return { why: PAPER_NO.exact };
    // The names as they are printed, G♭ where the app's own list says F♯.
    if (fits) { const names = new Map(score.items.flatMap((q) => q.keys.map((k) => [k.note, k.written.replace(/-?\d+$/, '')]))); for (const n of run.song.notes) n.written = names.get(n.index) || n.written; }
    const sheet = tools.engrave({ ...run.song, score: fits ? score : undefined });
    return !readable(sheet) ? { why: PAPER_NO.exact } : { sheet, tools };
  } catch (error) { console.error(error); sheetTools = null; return { why: PAPER_NO.net }; }
}

async function layPaper() {
  const run = session, { sheet, tools } = settings.view === 'sheet' ? await paperFor(run) : {};
  if (session !== run) return;
  $('#play').classList.toggle('paper', Boolean(sheet));
  stage.setPaper(sheet || null, tools, input.source === 'screen' && run.mode !== 'listen');
  stage.resize(); // the row above the paper is lower than the cards
  $('#beats').hidden = !sheet || run.mode === 'listen';
  beatsShown = '';
}

// Above the paper: the beats of the bar, and in time what was right, wrong and not checked so far.
let beatsShown = '', hinted = null, tip = null;
// A wrong key in the place of a note is one slip on the paper, not two.
function slips() {
  const missed = session.steps.flatMap((s) => s.notes).filter((n) => { const s = session.state.get(n); return s?.status === 'missed' && !s.unchecked; });
  const left = missed.map((n) => `${session.barOf(n.start)} ${n.pitch}`);
  const alone = session.wrongs.filter((w) => { const at = left.indexOf(`${w.bar} ${w.wanted}`); if (at >= 0) left.splice(at, 1); return at < 0; });
  return missed.length + alone.length;
}
function drawBeats() {
  if (stage.looking != null) {
    const bar = session.barOf(stage.looking + 0.02);
    if (beatsShown === `look ${bar}`) return;
    beatsShown = `look ${bar}`;
    $('#beats').innerHTML = `<button class="plain" data-do="result">Result</button><b class="hint">${`Bar ${bar + 1}`}</b><button class="plain" data-do="bar">Play this bar</button>`;
    return;
  }
  const { bars } = stage.paper.sheet, at = stage.beat ?? session.pos, bar = bars.findLast((b) => b.start <= at + 0.02) || bars[0], { unit } = bar.meter, long = bar.end - bar.start;
  const count = Math.max(1, Math.round(long / unit)), now = Math.min(count - 1, Math.max(0, Math.floor((at - bar.start) / unit + 0.05))), step = session.mode === 'wait' ? session.current() : null;
  if (tip && performance.now() > tip.until) tip = null;
  const text = [tip?.text, bar.i, now, count, session.state.size, session.wrongs.length, step?.wrong > 1, hinted === step].join();
  if (text === beatsShown) return;
  beatsShown = text;
  let more = '';
  if (tip) more = `<b>${tip.text}</b>`;
  else if (session.mode === 'time') {
    const all = [...session.state.values()], open = all.filter((s) => s.unchecked).length, bad = slips();
    more = `<span class="tally">${[['ok', 'good', all.filter((s) => s.status === 'hit' && !s.unchecked).length, 'Right'], ['no', 'bad', bad, 'Wrong'], ['ask', 'unsure', open, 'Not checked']].map(([sign, look, n, word]) => `<span class="${look}" role="img" aria-label="${`${word}: ${n}`}">${icon(sign, 24, 3.4)}<b data-as-is>${n}</b></span>`).join('')}</span>`;
  } else if (step && hinted === step) more = `<b class="hint" data-as-is>${escape(list(step.notes))}</b>`;
  else if (step?.wrong > 1) more = '<button class="plain" data-do="hint">Hint</button>';
  $('#beats').innerHTML = `<span class="dots" aria-hidden="true">${count > 12 ? '' : Array.from({ length: count }, (_, i) => `<i${i === now ? ' class="now"' : ''}></i>`).join('')}</span>${more}`;
}
$('#beats').onclick = (e) => {
  const what = e.target.closest('[data-do]')?.dataset.do;
  if (what === 'hint') hinted = session.current();
  if (what === 'bar') { const bar = session.barOf(stage.looking + 0.02); Object.assign(plan, { from: bar, to: bar + 1, loop: false }); stage.looking = null; start(); }
  if (what === 'result') { stage.looking = null; $('#sheet').hidden = false; }
};

// From the result to the paper, standing still at one bar with what became of each note. A finger moves it.
function lookBack(bar) {
  $('#sheet').hidden = true;
  say('');
  stage.looking = barStart(song, bar);
  beatsShown = '';
}

// Two pictures: keys or notes. why: set when this song can't be written.
const viewSwitch = () => `<div class="seg which" role="group" aria-label="What to play from"><button data-v="keys">${icon('keys', 24, 1.8)}<span>Keys</span></button><button data-v="sheet">${icon('notes', 24, 1.8)}<span>Notes</span></button></div>`;
function wireSwitch(panel, changed = () => {}) {
  const box = $('.which', panel), note = $('.which-why', panel);
  const show = (view, why = '') => { box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === view))); note.textContent = why; note.hidden = !why; };
  // Again for each level: the switch never says "Notes" where keys would come. The sheet is loaded only when it is wanted.
  const check = async (asked) => {
    const run = session, wanted = settings.view === 'sheet', why = wanted ? (await paperFor(run)).why : neverPaper();
    if (run !== session || !box.isConnected) return;
    box.lastElementChild.classList.toggle('faded', Boolean(why));
    show(wanted && !why ? 'sheet' : 'keys', asked && why);
    changed();
  };
  box.onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    const never = v === 'sheet' && neverPaper();
    if (never) { show('keys', never); return; }
    settings.view = v; keep(); show(v); check(true);
  };
  return check;
}

// Puts the song on the stage, standing still.
function prepare() {
  leavePlayer();
  session = new Session(atLevel(song, plan.level), { byMic: input.source === 'mic', ...plan, emit: onSession });
  stage.setSong(session);
  stage.setPaper(null);
  $('#play').classList.remove('paper');
  $('#beats').hidden = true;
  running = false;
  $('#pause').disabled = true;
  $('#skip').hidden = true;
  $('#count').hidden = true;
  say(titleOf(song), '');
  drawWhere();
  $('#play').classList.toggle('tall', session.steps.some((s) => s.notes.length > 6)); // held sideways, one height for the whole song
}

// A draft made from a recording: the recording to compare with, and what the learner can put right.
const recordingFields = () => `<div class="field"><div class="label">The recording</div><audio id="recording" controls preload="metadata"></audio><p class="note">The app made these notes from the sound. Some can be wrong, so let your ear decide.${song.mixed ? ' I may have heard something besides the piano. Check these notes with extra care.' : ''}</p></div>
    <div class="field"><div class="label">The left hand goes up to</div><div class="steppers"><div class="stepper"><button data-split="-1" aria-label="One key lower">−</button><output id="split"></output><button data-split="1" aria-label="One key higher">+</button></div>${song.split == null ? '' : '<button class="quiet" data-split="0">Automatic</button>'}</div><p class="note">A recording does not say which hand plays what, so I guess it.</p></div>
    <div class="field"><p class="note">${song.loose ? 'The beat is not set, so the song can only wait for you. One bar here is just four seconds of the recording.' : ''}</p><div class="actions"><button data-do="beat">${song.loose ? 'Set the beat' : 'Change the beat or the bars'}</button></div></div>`;

function setup() {
  if (!song) { drawHome(); return; }
  const byMic = hearsBy() === 'mic';
  prepare();
  const mode = (v, sign, text) => `<button data-v="${v}">${icon(sign, 26)}<span>${text}</span></button>`;
  const panel = openSheet(`<div class="cover">${coverOf(song).svg}<button class="round" data-do="home" aria-label="Back to songs">${icon('back')}</button><button class="round" data-do="more" aria-label="Bars, repeat and more">${icon('more', 24, 4)}</button><button class="hear" data-do="hear"><i>${icon('play', 22)}</i><span>Hear the song</span></button></div><div class="inside">
    <div class="head"><div><h1 data-as-is>${escape(titleOf(song))}</h1></div>${viewSwitch()}</div><p class="by">${about(song)}</p><p class="note which-why" hidden></p>
    ${older() ? '<div id="older"><p class="note">I read PDF files better now. Shall I read this one again?</p><div class="row"><button class="plain" data-do="reread">Read it again</button><button class="plain" data-do="keep">Keep it as it is</button></div></div>' : ''}
    <div class="modes" id="mode"${song.loose ? ' hidden' : ''} role="group" aria-label="How">${mode('wait', 'hand', 'Wait for me')}${song.loose ? '' : mode('time', 'clock', 'Keep time')}</div>
    ${song.hasLeft ? `<div class="seg" id="hands" role="group" aria-label="Hand"><button data-v="L"><i class="shape L"></i>Left hand</button><button data-v="B">Both hands</button><button data-v="R">Right hand<i class="shape R"></i></button></div>` : ''}
    <p class="note" id="hands-note"></p><p class="note" id="turn">Both hands reach far here. Turn the phone sideways for bigger keys.</p>${song.loose ? '<p class="note">The beat is not set, so the song can only wait for you.</p>' : ''}
    ${song.hasLeft ? '<div class="seg" id="level" role="group" aria-label="Level"><button data-v="easy">Easy</button><button data-v="medium">Medium</button><button data-v="full">As written</button></div>' : ''}
    ${speedField()}${plan.from || plan.to < song.bars || plan.loop ? `<button class="note part" data-do="more">${barsText(plan).replace(/^b/, 'B')}${plan.loop ? ', again and again' : ''}</button>` : ''}
    <div class="stay"><button class="big" data-do="start">${icon('play', 26)}<span>Start</span></button></div></div>`, null, true);
  const refresh = () => {
    const share = micShare(session), note = $('#hands-note', panel);
    $('#turn', panel).hidden = settings.view === 'sheet' || !(song.hasLeft && stage.whiteWidth < 17 && innerHeight > innerWidth);
    note.textContent = song.hasLeft && byMic && share < 0.95 ? `The microphone can check about ${Math.max(5, Math.round(share * 20) * 5)}% of these notes.` : '';
    note.hidden = !note.textContent;
    writable();
  };
  const writable = wireSwitch(panel, () => { $('#turn', panel).hidden ||= settings.view === 'sheet'; });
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
  speedSlider(panel, plan.speed, (v) => { plan.speed = v; });
  refresh();
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'home') showHome();
    if (what === 'more') more();
    if (what === 'start') start();
    if (what === 'hear') hear();
    if (what === 'keep') { settle(song); $('#older', panel).remove(); }
    if (what === 'reread') rereading(panel);
  };
}

// A song read from a PDF before the reader got better. One that the player corrected is left alone.
const older = () => song.own && (song.kind || 'PDF') === 'PDF' && !(song.reader >= 2) && !song.touched;
const settle = (mine) => { mine.reader = 2; library.save(mine, null, mine.changed); }; // asked once
async function rereading(panel) {
  const mine = song, box = $('#older', panel);
  box.innerHTML = '<p class="note" role="status">Reading the notes</p>';
  try {
    await readAgain(mine, await library.file(mine.id), mine.times, () => panel.isConnected); // not under the player's hands
    if (panel.isConnected) openSong(mine.id);
  } catch (error) {
    console.error(error);
    settle(mine);
    if (box.isConnected) box.innerHTML = '<p class="note">I could not read it again. The song stays as it was.</p>';
  }
}

const MODES = { wait: 'The song stops until you play the right key.', time: 'The song keeps moving. I check your timing too.' };
const row = (sign, text, what) => `<button class="item" data-do="${what}"><span class="ico">${icon(sign)}</span><span>${text}</span>${icon('next', 20)}</button>`;
// Everything about a song that is not needed each time.
function more() {
  prepare();
  const paper = song.own && ['PDF', 'picture'].includes(song.kind || 'PDF'), byMic = hearsBy() === 'mic';
  const panel = openSheet(`<h2>Bars, repeat and more</h2>
    <div class="field"><div class="label">Bars</div><div class="steppers">
      <div class="stepper"><b>From</b><button data-step="from:-1" aria-label="Start one bar earlier">−</button><output id="from"></output><button data-step="from:1" aria-label="Start one bar later">+</button></div>
      <div class="stepper"><b>To</b><button data-step="to:-1" aria-label="End one bar earlier">−</button><output id="to"></output><button data-step="to:1" aria-label="End one bar later">+</button></div></div></div>
    <div class="field"><div class="label">Repeat these bars</div><div class="seg" id="loop"><button data-v="false">Once</button><button data-v="true">Again and again</button></div></div>
    ${song.kind === 'recording' ? recordingFields() : ''}${song.kind === 'MIDI' ? `<div class="field"><div class="label">First bar</div><div class="steppers"><div class="stepper"><button data-first="-0.5" aria-label="Shorter first bar">−</button><output id="first"></output><button data-first="0.5" aria-label="Longer first bar">+</button></div></div><div class="field"><div class="label">Time signature</div><div class="steppers"><div class="stepper"><button data-time="-1" aria-label="Fewer beats">−</button><output id="time"></output><button data-time="1" aria-label="More beats">+</button></div></div></div><p class="note">A MIDI file doesn't always say where bars begin. Change this if the bar numbers and the strong click are off.</p></div>` : ''}
    <div class="items">${paper ? row('pdf', 'Compare with the page', 'check') : ''}${song.own ? row('gear', 'Rename', 'rename') + row('no', 'Remove song', 'remove') : ''}${row({ midi: 'cable', mic: 'mic', screen: 'phone' }[input.source], sourceText(), 'source')}</div>
    <details><summary>What the choices mean</summary><ul class="facts">
      <li><b>Wait for me</b>: <span>${MODES.wait}</span></li><li><b>Keep time</b>: <span>${MODES.time}</span></li>
      ${song.hasLeft ? `<li><b>Easy</b>: <span>${LEVELS.easy}</span></li><li><b>Medium</b>: <span>${LEVELS.medium}</span></li><li><b>As written</b>: <span>${LEVELS.full}</span></li>` : ''}
      ${byMic ? '<li>The microphone can\'t tell how long you hold it. It can\'t hear when a key is a whole octave off. A quiet room helps. One hand alone or a USB cable gets everything checked.</li>' : ''}</ul></details>
    ${song.print || song.score ? `<p class="note"><span>The app writes the sheet of music. It has no slurs, loudness or pedal signs.</span>${song.id === 'gnossienne' ? ' <span>The app added the bar lines.</span>' : ''}${song.own && song.kind === 'PDF' ? ' <span>I read this one from your PDF. If something looks wrong, compare it with the page.</span>' : ''}</p>` : ''}
    <p class="note"><span>${hasLoudness(song.force) ? 'When I play the song, I follow its printed signs for loud and soft. How big the steps between them are is my choice.' : 'I have no signs for loud and soft for this song, so I play every note equally loud.'}</span>${song.force?.pedal ? ' <span>I use the pedal where it is printed.</span>' : ''}</p>
    ${song.own || song.credit ? `<p class="note">${song.own ? 'Finger numbers are only suggestions.' : song.credit}</p>` : ''}
    <div class="actions stay"><button class="main" data-do="done">Done</button></div>`);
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
  const refresh = () => {
    $('#from', panel).textContent = `Bar ${plan.from + 1}`;
    $('#to', panel).textContent = `Bar ${plan.to}`;
    if ($('#first', panel)) $('#first', panel).textContent = beats(song.barStarts[1]);
    if ($('#time', panel)) $('#time', panel).textContent = TIMES[song.beatsPerBar] || beats(song.beatsPerBar);
  };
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
      delete song.score;
      library.save(song);
      Object.assign(plan, { from: 0, to: song.bars });
      prepare(); refresh();
    }
    if (b.dataset.first) {
      const first = song.barStarts[1] + Number(b.dataset.first);
      setFirstBar(song, first < 0.25 ? song.beatsPerBar : first > song.beatsPerBar ? 0.5 : first);
      delete song.score;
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
        more();
        panel.scrollTop = old;
      });
    }
    if (b.dataset.do === 'beat') location.href = `record/#beat=${song.id}`;
    if (b.dataset.do === 'done') setup();
    if (b.dataset.do === 'check') checkNotes(song, () => { prepare(); setup(); });
    if (b.dataset.do === 'rename') askName(song);
    if (b.dataset.do === 'remove') askRemove(song);
    if (b.dataset.do === 'source') soundCheck(setup);
  };
}

// ---------- playing ----------

async function start(asking = null) {
  closeSheet();
  prepare();
  if (!mayHear(() => start(), asking)) return;
  if (!session.steps.length) { setup(); say('No notes here', 'This hand rests in these bars.'); return; }
  if (!await listening(start)) { if (document.hidden && song) paused(); return; }
  await layPaper();
  if (!song) return;
  resume();
  remindLow();
  if (plan.mode === 'wait') askForStep();
  else say('Get ready', '');
}

let playedMode = ''; // how the song went when it last ran
function resume() {
  running = true;
  playedMode = session.mode;
  input.lastHeard = performance.now();
  input.muted = session.mode === 'listen';
  $('#pause').disabled = false;
  $('#skip').hidden = session.mode !== 'wait';
  if (session.mode === 'time') hintTurn(Math.max(...session.steps.map((s) => s.notes.length)));
  navigator.wakeLock?.request('screen').then((l) => { if (running) wakeLock = l; else l.release(); }).catch(() => {});
}

function stop() {
  running = false;
  input.muted = false;
  sound.stopAll();
  $('#count').hidden = true;
  $('#skip').hidden = true;
  $('#not-heard').hidden = $('#past').hidden = true;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

// ---------- the player ----------

// The song as it sounds, on the keys or on the sheet. It has a run of its own and changes nothing in the plan.
let heard = null; // { speed, simple, paper, playing, waiting, ended, dragging, trouble, backAt }
const HEAR_SPEEDS = [1, 0.75, 0.5, 0.25];
const hasSimple = () => { const easy = atLevel(song, 'easy').notes; return easy.length !== song.notes.length || easy.some((n, i) => n.pitch !== song.notes[i].pitch); };
const drawPlayer = () => showState($('#player'), { ...heard, sheet: Boolean(stage.paper) });

async function hear() {
  input.stopMic(); // an iPhone plays very quietly while the microphone is on
  sound.unlock(); // inside the tap
  closeSheet();
  prepare();
  const mine = heard = { speed: 1, simple: false, playing: false, waiting: true, ended: false, trouble: '', backAt: -Infinity };
  runPlayer(0);
  const draw = (paper) => { $('#player').innerHTML = playerView({ title: escape(titleOf(song)), simple: hasSimple(), paper }); drawPlayer(); drawPlace(); };
  draw(!neverPaper());
  $('#play').classList.add('hearing');
  $('#player').hidden = false;
  stage.resize();
  if (!neverPaper()) {
    const { why } = await paperFor(session);
    if (heard !== mine) return;
    if (why) draw(false);
    await layPaper();
    if (heard !== mine) return;
    drawPlayer();
  }
  if (mine.waiting) playOn();
}

function runPlayer(beat) {
  session = new Session(atLevel(song, heard.simple ? 'easy' : 'full'), { mode: 'listen', hands: 'B', speed: heard.speed, emit: onSession });
  if (beat) session.seek(beat);
  heard.shape = shape(song.force, session.others);
  stage.setSong(session);
  stage.setPaper(null);
}

// Never notes without sound: the song starts when the piano's samples are there.
async function playOn() {
  const mine = heard, from = session;
  Object.assign(mine, { waiting: true, trouble: '' });
  if (mine.ended) { mine.ended = false; session.seek(0); }
  drawPlayer();
  const note = setTimeout(() => { if (mine.waiting && heard === mine && stage.still.matches) { mine.trouble = 'Getting the sound ready'; drawPlayer(); } }, 300);
  await sound.unlock();
  await sound.loading;
  clearTimeout(note);
  if (heard !== mine || !mine.waiting) return;
  mine.waiting = false;
  const works = sound.context.state === 'running' && sound.buffers.size > 0;
  mine.trouble = works ? '' : 'There is no sound. Tap play once more.';
  mine.playing = works;
  if (works) resume();
  drawPlayer();
}

function hush() {
  if (running) stop();
  Object.assign(heard, { playing: false, waiting: false, trouble: '' });
  drawPlayer();
}

function leavePlayer() {
  if (!heard) return;
  if (running) stop();
  heard = null;
  $('#player').hidden = true;
  $('#play').classList.remove('hearing');
  stage.resize();
}

function moveTo(beat) {
  sound.stopAll();
  session.seek(beat);
  if (heard.ended) { heard.ended = false; drawPlayer(); }
}
function byBars(step) {
  const here = session.barOf(session.pos + 0.02), start = barStart(song, here), now = performance.now(), again = now - heard.backAt < 1000 || session.pos - start < 0.1;
  moveTo(barStart(song, Math.max(0, Math.min(song.bars, step > 0 ? here + 1 : again ? here - 1 : here))));
  heard.backAt = step < 0 ? now : -Infinity;
}

function drawPlace() {
  const end = session.endBeat, beat = Math.max(0, Math.min(end, session.pos));
  showPlace($('#player'), { beat, end, at: secondsTo(song, beat) / heard.speed, all: secondsTo(song, end) / heard.speed, bar: session.barOf(Math.min(beat, end - 0.01)), bars: song.bars });
}

const playOrPause = () => { if (heard.playing || heard.waiting) hush(); else playOn(); };
$('#stage').addEventListener('click', () => { if (heard && !heard.ended) playOrPause(); });
$('#player').onclick = async (e) => {
  const what = e.target.closest('[data-hear]')?.dataset.hear;
  if (what === 'close') setup();
  if (what === 'mine') start();
  if (what === 'play' || what === 'again') playOrPause();
  if (what === 'back') byBars(-1);
  if (what === 'on') byBars(1);
  if (what === 'speed') { heard.speed = session.speed = HEAR_SPEEDS[(HEAR_SPEEDS.indexOf(heard.speed) + 1) % HEAR_SPEEDS.length]; drawPlayer(); }
  if (what === 'version') { heard.simple = !heard.simple; sound.stopAll(); runPlayer(session.pos); }
  if (what === 'keys' || what === 'sheet') { settings.view = what; keep(); }
  if (['version', 'keys', 'sheet'].includes(what)) { await layPaper(); if (heard) drawPlayer(); }
};
// Under the finger the notes move along without a sound. Let go, it plays on from the start of that bar.
$('#player').addEventListener('input', (e) => {
  if (running) { heard.dragging = true; running = false; }
  moveTo(Number(e.target.value));
});
$('#player').addEventListener('change', () => {
  moveTo(barStart(song, session.barOf(session.pos + 0.02)));
  if (heard.dragging) running = true;
  heard.dragging = false;
});
$('#player').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
  if (step && e.target.type === 'range') { e.preventDefault(); byBars(step); }
});

function pause() {
  if (heard) { hush(); return; }
  if (!running) return;
  stop();
  remember();
  paused();
}
// gone: the piano went away in the middle of the song.
function paused(why = '', gone = false) {
  if (input.source === 'screen' && !chose) gone = true;
  const c = coverOf(song), small = (what, sign, text) => `<button class="plain" data-do="${what}">${icon(sign)}<span>${text}</span></button>`;
  const panel = openSheet(`<div class="cover low">${c.svg}</div><h2 data-as-is>${escape(titleOf(song))}</h2><p>${`Paused, bar ${currentBar() + 1}`}</p>${why ? `<p role="status">${why}</p>` : ''}${gone ? `<div class="waits gone" role="status">${icon('cable', 28)}<span>The cable is out, plug it in again and press a key</span></div>` : ''}
    <div class="pair-of">${viewSwitch()}${song.loose ? '' : `<div class="seg which" id="flow" role="group" aria-label="How"><button data-v="wait">${icon('hand', 24)}<span>Wait</span></button><button data-v="time">${icon('clock', 24)}<span>Flow</span></button></div>`}</div><p class="note which-why" hidden></p>
    ${speedField()}<div class="ways">${gone ? '<button class="plain without" data-do="without">Carry on without the cable</button>' : ''}<button class="big" data-do="go"${gone ? ' hidden' : ''}>${icon('play', 26)}<span>Carry on</span></button>
    <div class="three">${small('again', 'again', 'Start over')}${small('setup', 'gear', 'Settings')}${small('home', 'home', 'Other songs')}</div></div>`);
  speedSlider(panel, plan.speed, (v) => { plan.speed = session.speed = v; });
  let ready = 0; // the button appears under a finger that may be on its way to another one
  if (gone) whenPiano = () => {
    whenPiano = null;
    $('.waits', panel).className = 'waits back';
    $('.waits', panel).innerHTML = `${icon('ok', 28, 3.2)}<span>The piano is back</span>`;
    $('.without', panel).hidden = true;
    $('.ways [data-do=go]', panel).hidden = false;
    ready = performance.now() + 400;
  };
  whenLost = () => paused();
  wireSwitch(panel)();
  if ($('#flow', panel)) segment($('#flow', panel), plan.mode, (v) => {
    // The same song, the same place, the same marks: only the clock changes.
    const old = session;
    plan.mode = v;
    session = new Session(old.song, { ...plan, byMic: old.byMic, emit: onSession });
    session.goOn(old);
    const paper = stage.paper;
    stage.setSong(session);
    if (paper) stage.setPaper(paper.sheet, paper, paper.keys);
  });
  panel.onclick = async (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (what === 'go' && performance.now() > ready) carryOn();
    if (what === 'without') soundCheck(carryOn, '', paused);
    if (what === 'again') start();
    if (what === 'setup') { plan.from = Math.min(currentBar(), plan.to - 1); setup(); }
    if (what === 'home') showHome();
  };
  async function carryOn() {
    if (input.source === 'screen' && !chose) { paused(); return; }
    closeSheet();
    if (!await listening(paused)) { if (document.hidden && song) paused(); return; }
    stage.down.clear();
    if (Boolean(stage.paper) !== (settings.view === 'sheet') || session.mode !== playedMode) await layPaper();
    if (!song) return;
    resume();
    if (plan.mode === 'wait') askForStep();
  }
}

const currentBar = () => {
  const beat = session.mode === 'wait' ? session.current()?.start ?? session.endBeat - 1e-3 : session.pos;
  return Math.max(session.from, Math.min(session.to - 1, session.barOf(beat)));
};
let whereShown = '', turnShown = null;
// Many keys at once are easier to see on a phone held sideways. Said once for each song, in the place of the bars.
function hintTurn(count) {
  if (stage.paper || (count < 5 && stage.whiteWidth >= 17) || turnShown === song.id || innerWidth > innerHeight) return;
  turnShown = song.id;
  $('#where').innerHTML = `<span class="turn">${icon('phone', 22)}<span>Turn sideways</span></span>`;
  $('#where').dataset.stays = '1';
  setTimeout(() => { delete $('#where').dataset.stays; whereShown = ''; }, 4000);
}
// One piece for each bar. In a long song one line that grows.
function drawWhere() {
  if ($('#where').dataset.stays) return;
  const at = currentBar(), text = `${song.id} ${session.from} ${session.to} ${at}`;
  if (text === whereShown) return;
  whereShown = text;
  const where = $('#where'), count = session.to - session.from, done = at - session.from;
  where.setAttribute('aria-label', `Bar ${at + 1} of ${song.bars}`);
  where.innerHTML = count > 24 ? `<i class="line" style="--at: ${done / count}; --bar: ${1 / count}"></i>` : Array.from({ length: count }, (_, i) => `<i${i < done ? ' class="done"' : i === done ? ' class="now"' : ''}></i>`).join('');
}

function remember() {
  if (session && session.mode === 'wait' && !session.finished && !plan.loop) store.set('resume', { id: song.id, hands: plan.hands, level: plan.level, bar: currentBar() });
}

let sayTimer = 0;
// spoken: the whole sentence, for a screen reader. cards: the same as a picture (cards.js).
function put(spoken, cards, then = 0) {
  clearTimeout(sayTimer);
  if (stage.paper && !/^<div class="cue (plain-cue|unsure(?! hand))/.test(cards)) cards = ''; // the sheet itself shows what was right and wrong
  $('#say .spoken').innerHTML = [spoken].flat().filter(Boolean).map((t) => `<span>${escape(t)}</span>`).join(' ');
  $('#say .cues').innerHTML = cards;
  if (then) sayTimer = setTimeout(() => { if (running && session.mode === 'wait') askForStep(); }, then);
}
// names: shown large instead of the sentence.
const say = (text, more = '', look = '', then = 0, names = '') => put([text, more], text ? wordCard(look, names || text, more, Boolean(names)) : '', then);

const list = (notes) => notes.map((n) => name(n.pitch)).join(' + ');
function askForStep() {
  const step = session.current();
  if (!step) { say('Well done', ''); return; }
  hintTurn(step.notes.length);
  const { parts, more } = stepText(step, session.hands === 'B', name, song.loose);
  put([...parts.map((p) => p.text), more], askCards(step.notes, name, { loose: song.loose, heard: step.held, length: lengthWord }));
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
  if (e.type === 'right' || e.type === 'unchecked' || e.type === 'skipped') $('#past').hidden = true;
  switch (e.type) {
    case 'play':
      // The microphone would hear this and take it for the player.
      if (heard) { const { volume, until, held } = heard.shape.get(e.note); sound.play(e.note.pitch, ((until - e.note.start) / session.beatsPerSecond) * (held ? 1 : 0.95), volume); } else if (input.source !== 'mic') sound.play(e.note.pitch, e.seconds * 0.95, 0.45);
      break;
    case 'beat': {
      const count = $('#count');
      count.hidden = !e.countIn || Boolean(stage.paper);
      count.textContent = e.countIn || '';
      if (stage.paper) $('#say .cues').innerHTML = e.countIn ? `<div class="cue plain-cue counting"><strong data-as-is>${e.countIn}</strong></div>` : '';
      if (settings.click === 'on' && input.source !== 'mic') sound.click(e.strong);
      break;
    }
    case 'right':
      if (!$('#not-heard').dataset.stays) $('#not-heard').hidden = true;
      flash(e.notes, 'good');
      if (session.mode === 'time') say('Right', '', 'good', 0, list(e.notes));
      else say(`Right, ${list(e.notes)}`, '', 'good', e.notes.length > 1 ? 700 : 600, list(e.notes));
      if (session.mode === 'wait') remember();
      break;
    case 'early': flash(e.notes, 'good'); say('Right key, a bit early', '', 'good'); break;
    case 'late': flash(e.notes, 'good'); say('Right key, a bit late', '', 'good'); break;
    case 'short': if (stage.paper) tip = { text: `Hold ${list(e.notes)} longer`, until: performance.now() + 1500 }; else say(`Hold ${list(e.notes)} longer`, 'Keep the key down until its bar has passed'); break;
    case 'grace': stage.flash(e.pitch, 'good', 350); break;
    case 'partial': stage.flash(e.pitch, 'good'); {
        const { notes, held } = session.current() || { notes: e.wanted, held: new Set() };
        put([`Hold it, and add ${list(e.wanted)}`, 'Press them together'], askCards(notes, name, { loose: song.loose, heard: held, length: lengthWord }));
      } break;
    case 'unchecked': {
      const open = (n) => session.state.get(n)?.unchecked, hands = Object.fromEntries(['L', 'R'].filter((h) => e.notes.some((n) => n.hand === h)).map((h) => [h, !e.notes.some((n) => n.hand === h && open(n))]));
      for (const n of e.notes) stage.flash(n.pitch, open(n) ? 'unsure' : 'good');
      // Explained once. After that the mark on the keys is enough, and the next notes are already asked for.
      if (!session.told) {
        const text = [e.notes.length > 1 ? 'Chord not checked' : 'Not sure about that one', 'I left it out of your score'];
        if (Object.values(hands).includes(true)) put(text, handCards(hands), 1200); else say(...text, 'unsure', 1200);
      } else if (session.mode === 'wait') askForStep();
      session.told = true;
      break;
    }
    case 'unsure':
      if (session.current()?.unsure >= 2) offerTune();
      say('I could not hear that', session.mode === 'wait' ? 'Not counted as a mistake. Play it again.' : 'Not counted as a mistake.', 'unsure', session.mode === 'wait' ? 2000 : 0);
      break;
    case 'faint': offerTune(); say('That was very soft', 'Play a little louder, or turn the piano up', 'unsure', 2000); break;
    case 'wrong': {
      const target = e.wanted.length === 1 ? e.wanted[0].pitch : null;
      const octave = target != null && (e.pitch - target) % 12 === 0;
      stage.flash(e.pitch, 'bad', 1100);
      if (e.pitch != null) stage.wrong = stage.wrong.filter((k) => performance.now() - k.at < 300);
      if (e.pitch != null) stage.wrong.push({ pitch: e.pitch, hand: stage.paper ? stage.staffFor(e.pitch, e.wanted[0]?.hand) : 'R', step: session.current(), at: performance.now() });
      if (e.wanted.length > 1) put([`That was ${name(e.pitch)}, not ${list(e.wanted)}`], wrongCards(`That was ${name(e.pitch)}`, e.wanted, name));
      else say(octave ? `Right name, but too ${e.pitch > target ? 'high' : 'low'}` : `That was ${name(e.pitch)}`, e.wanted.length ? wayTo(e.pitch, target) : '', 'bad');
      break;
    }
    case 'missed': say(`Missed ${list(e.notes)}`, '', 'bad'); break;
    case 'unheard': offer('Not heard? Set the microphone'); say('I could not hear that', 'Not counted as a mistake.', 'unsure'); break;
    case 'skipped': askForStep(); break;
    case 'stuck': // it never moves on by itself
      $('#past .big span').textContent = e.notes.length > 1 ? 'Skip this chord' : 'Skip this note';
      $('#not-heard').hidden = true;
      $('#past').hidden = false;
      break;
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
  if (e.type === 'status') {
    // A cable needs no setting up: from here on it is what the app listens to.
    if (input.source === 'midi') { store.set('listens', 'midi'); store.set('piano', input.known); later = false; whenPiano?.(); }
    if (session) session.byMic = input.source === 'mic'; if (!$('#home').hidden) drawHome();
    return;
  }
  if (e.type === 'lost') {
    if (e.source === 'mic') { deaf(); return; }
    chose = pianoHeard = false;
    store.set('piano', input.known);
    session?.letGo();
    if (!song) drawHome();
    if (!running || heard) { whenLost?.(); return; } // the app's own playing needs no piano
    stop();
    remember();
    paused();
    return;
  }
  if (e.type === 'off') { stage.lift(e.pitch); if (running) session.noteOff(e.pitch, { lag: e.lag, checkHold: e.source === 'midi' }); return; }
  if (e.type === 'maybe') { if (running) session.maybe(e.lag, e.sound); return; }
  if (e.type !== 'on') return;
  if (e.source !== 'mic') stage.press(e.pitch);
  if (e.source !== 'screen' && e.sure && !pianoHeard) { pianoHeard = true; if (!song) drawHome(); }
  if (!running) return;
  session.noteOn(e.pitch, { lag: e.lag, sure: e.sure, struck: e.struck, chords: e.chords, sound: e.sound, voice: e.voice, soft: e.soft });
});

function finished(result) {
  if (heard) { hush(); heard.ended = true; drawPlayer(); return; }
  stop();
  $('#pause').disabled = true;
  save(result);
  store.set('resume', null);
  if (result.quietHands.length || result.quietBars.length) say(''); // no "Well done" behind that
  const whole = plan.to - plan.from === song.bars;
  const repeat = barsToRepeat(result, song.bars);
  const { partly, weak, facts, headline, why, scores, quiet, unheard, gap, where } = endText(result, { hands: plan.hands, byMic: session.byMic });
  const next = partly ? null : nextStep(result, whole);
  const range = repeat && barsText(repeat);
  const partOpen = (bar) => { const own = session.steps.flatMap((s) => s.notes).filter((n) => session.barOf(n.start) === bar); return own.length && own.filter((n) => session.state.get(n)?.unchecked).length * 2 >= own.length; };
  const many = plan.to - plan.from, tall = many > 24 ? 44 : many > 12 ? 64 : 92;
  const sky = Array.from({ length: many }, (_, i) => {
    const bar = plan.from + i, h = result.hard.find((x) => x.bar === bar), slips = h ? h.wrong + h.missed : 0, silent = [...result.quietBars, ...(result.maybeQuiet || [])].some((q) => bar >= q.from && bar < q.to);
    const look = slips > 1 ? 'many' : silent ? 'none' : h ? 'some' : result.judged && !result.quietHands.length && !partOpen(bar) ? 'clean' : 'none';
    const [sign, text] = { many: ['no', 'mistakes'], none: ['ask', 'not checked'], some: ['clock', 'one slip or timing'], clean: ['ok', 'clean'] }[look];
    return `<button data-bar="${bar}" class="${look}" aria-label="${`Bar ${bar + 1}: ${text}`}"><i>${icon(sign, 18, 3.4)}</i><span data-as-is>${bar + 1}</span></button>`;
  }).join('');
  const slower = weak === 'time' && plan.speed > 0.5 ? { label: 'Again, slower', plan: { speed: plan.speed > 0.85 ? 0.85 : plan.speed > 0.7 ? 0.7 : 0.5 } } : null;
  const all = ['again', 'Play it all again', 'again'], again = ['again', 'Play it again', 'again'], part = repeat && ['repeat', `Repeat ${range}`, 'again'];
  const [first, ...others] = quiet ? [['quiet', `Only the ${quiet}${where ? `, ${where}` : ''}`, 'hand'], all] : slower ? [['slower', slower.label, 'clock'], part || all]
    : weak && repeat ? [part, all] : !weak && next ? [['next', next.label, 'play'], again, part] : [again];
  if (partly && session.byMic) others.splice(1, 1, ['tune', 'Set the microphone', 'mic']);
  const whole360 = 2 * Math.PI * 86, arc = (from, share, look) => (share > 0 ? `<circle class="${look}" cx="100" cy="100" r="86" stroke-dasharray="${(share * whole360).toFixed(1)} ${whole360.toFixed(1)}" stroke-dashoffset="${(-from * whole360).toFixed(1)}" transform="rotate(-90 100 100)"/>` : '');
  const cells = scores.slice(1).map(([value, label]) => `<div><b>${value}</b><span>${label}</span></div>`).join('');
  const notes = result.judged + result.unchecked, ring = scores.length ? `<button class="ring" aria-expanded="false"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="${partly ? 'open' : 'rest'}" cx="100" cy="100" r="86"/>${partly ? arc(0, result.right / notes, 'right') + arc(result.right / notes, (result.judged - result.right) / notes, 'wrong') : arc(0, result.accuracy, 'right')}</svg><div><b class="${partly ? 'count' : ''}">${scores[0][0]}</b><span>${scores[0][1]}</span>${facts.length || cells ? icon('down', 18, 3) : ''}</div></button>` : '';
  const doubt = result.unchecked ? `${result.unchecked} not checked` : facts.find((f) => /: not checked$/.test(f)) || '';
  const panel = openSheet(`<div class="top"><button class="round" data-do="home" aria-label="Other songs">${icon('back')}</button><button class="round" data-do="setup" aria-label="Change settings">${icon('gear')}</button></div><div class="inside end">
    ${ring}${doubt ? `<p class="doubt">${icon('ask', 22, 3)}<span>${doubt}</span></p>` : ''}<h1>${headline}</h1>${why ? `<p class="note">${why}</p>` : ''}
    ${facts.length || cells ? `<div class="how"${ring ? ' hidden' : ''}>${cells ? `<div class="scores">${cells}</div>` : ''}<ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul></div>` : ''}
    <div class="sky" style="--tall: ${tall}px" role="group" aria-label="Bars">${sky}</div>
    <div class="stay"><button class="big" data-do="${first[0]}">${icon(first[2], 26)}<span>${first[1]}</span></button>${others.some(Boolean) ? `<div class="row">${others.filter(Boolean).map(([what, text, sign]) => `<button class="plain" data-do="${what}">${sign === 'mic' ? icon(sign) : ''}<span>${text}</span></button>`).join('')}</div>` : ''}</div></div>`, null, true);
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do, bar = e.target.closest('[data-bar]')?.dataset.bar;
    if (e.target.closest('.ring') && $('.how', panel)) { const how = $('.how', panel); how.hidden = !how.hidden; $('.ring', panel).setAttribute('aria-expanded', String(!how.hidden)); }
    if (bar && stage.paper) { lookBack(Number(bar)); return; }
    if (bar) { Object.assign(plan, { from: Number(bar), to: Number(bar) + 1, loop: false }); start(); }
    if (what === 'tune') tune(setup);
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
// An iPhone silences the microphone when another app is in front and does not always give it back.
// So the app lets go of it here, and the next tap on a play button opens a new one.
const leave = () => {
  pause();
  if (!input.mic) return;
  input.stopMic();
  pianoHeard = false;
  whenDeaf?.();
  if (!song) drawHome();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else watchPermission(); });
addEventListener('pagehide', leave);

// Letter keys work as piano keys on a computer: A is C, W is C sharp, and so on.
const KEYS = 'awsedftgyhujkolp;';
const typed = (e) => { const i = KEYS.indexOf(e.key.toLowerCase()); return i < 0 || e.metaKey || e.ctrlKey || e.altKey ? null : 60 + i; };
addEventListener('keydown', (e) => { const p = typed(e); if (p != null && !e.repeat && song) input.screenOn(p); });
addEventListener('keyup', (e) => { const p = typed(e); if (p != null && song) input.screenOff(p); });

// ---------- the clock ----------

let before = performance.now(), silenceShown = false;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - before) / 1000));
  if (now - before > 500) input.blockAt = now; // the whole page stood still, not the microphone
  before = now;
  if (input.micStalled && input.mic && (running ? session.mode !== 'listen' : whenDeaf)) deaf();
  if (song) {
    if (running) {
      session.tick(dt);
      if (song && !heard) drawWhere();
      const quiet = input.source !== 'screen' && session.mode === 'wait' && now - input.lastHeard > (input.source === 'mic' ? 8000 : 15000);
      if (quiet && !silenceShown && running) {
        const step = session.current();
        if (step) offerTune();
        const dumb = input.source === 'mic' && now - input.soundAt > 6000; // nothing but zeros: not even the room
        if (dumb) input.doubt = true; // the next start opens a new microphone
        if (step) say(`Play ${list(step.notes)}`, dumb ? 'The microphone gives no sound at all. Pause and carry on to switch it on again.' : input.source === 'mic' ? 'I hear no piano. Is its speaker on, with no headphones?' : 'No key received. Is the piano still on?');
      }
      silenceShown = quiet;
    }
    if (song) stage.draw(dt);
    if (heard) drawPlace(); else if (song && stage.paper) drawBeats();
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
drawIcons(document);
setChip('');
showView('play');
drawHome();
input.known = store.get('piano', '');
input.findMidi(store.get('listens', '') === 'midi');
watchPermission();
reopen();
