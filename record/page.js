// The page that turns a recording of a piano into a draft song. It is apart from the app because it needs shared
// memory and a large download. The machine finds the notes; the beat and the bars are settled with the learner's ear.

import { atLevel, noteName } from '../js/songs.js';
import { Sound } from '../js/sound.js';
import { library } from '../js/library.js';
import { soundType } from '../js/soundfile.js';
import { speak } from '../js/words.js';
import { LOW } from './check.js';
import { RATE } from './decode.js';
import { findBars, findBeats, momentsOf } from './beats.js';
import { borderOf, draftSong, moveBorder, redraft } from './draft.js';

const STORE = 'piano-record-1', SHARED = 'piano-photo-1'; // the service worker leaves these alone; the second holds what the picture reader uses too
const RUNNING = 'record-running';
const LONGEST = 6; // minutes
const area = document.querySelector('#reader'), $ = (sel) => area.querySelector(sel);
let settings = {};
try { settings = JSON.parse(localStorage.getItem('pc.settings')) || {}; } catch { /* the phone's language then */ }
const language = settings.language || (navigator.language?.startsWith('tr') ? 'tr' : 'en');
speak(language);

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const note = { get: () => { try { return JSON.parse(localStorage.getItem(RUNNING)); } catch { return null; } }, set: (v) => { try { v ? localStorage.setItem(RUNNING, JSON.stringify(v)) : localStorage.removeItem(RUNNING); } catch { /* private mode */ } } };

function show(title, text, buttons = [], extra = '') {
  area.innerHTML = `<h2>${title}</h2>${[text].flat().filter(Boolean).map((t) => `<p>${t}</p>`).join('')}${extra}<div class="actions">${buttons.map(([label], i) => `<button${i ? '' : ' class="main"'} data-n="${i}">${label}</button>`).join('')}</div>`;
  area.onclick = (e) => { const n = e.target.closest('[data-n]')?.dataset.n; if (n != null) buttons[n][1](); };
}
const home = () => { location.href = '../'; }, back = ['Back to the app', home];
const failed = (e, again) => { console.error(e); show('Something went wrong', ['Send this line to the developer:', `<code data-as-is>${escape(String(e?.message || e).slice(0, 300))}</code>`], [['Try again', again], back]); };

// ---------- the download ----------

const mb = (bytes) => Math.round(bytes / 1e6), storeOf = (name) => (name.includes('photo/') ? SHARED : STORE);
async function missing() {
  const files = await (await fetch('files.json')).json(), out = [];
  for (const [name, size] of Object.entries(files)) if (!await (await caches.open(storeOf(name))).match(new URL(name, location.href).href)) out.push([name, size]);
  return out;
}
async function download(files) {
  const all = files.reduce((s, [, size]) => s + size, 0), stop = new AbortController();
  let got = 0;
  show('Downloading the listener', '<span id="got"></span>', [['Cancel', () => stop.abort()]], `<progress id="bar" max="${all}" value="0"></progress>`);
  const tell = () => { const text = `${mb(got)} of ${mb(all)} MB`; if ($('#got').textContent !== text) $('#got').textContent = text; $('#bar').value = got; };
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
    await (await caches.open(storeOf(name))).put(new URL(name, location.href).href, new Response(new Blob(parts), { headers: { 'Content-Type': answer.headers.get('Content-Type') || 'application/octet-stream', 'Content-Length': String(size) } }));
  }
}

// ---------- the sound ----------

async function minutes(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: soundType(bytes) })), audio = new Audio();
  try {
    return await new Promise((ok) => { audio.preload = 'metadata'; audio.onloadedmetadata = () => ok(audio.duration / 60); audio.onerror = () => ok(null); setTimeout(() => ok(null), 5000); audio.src = url; });
  } finally { audio.removeAttribute('src'); URL.revokeObjectURL(url); }
}
async function decode(bytes) {
  const long = await minutes(bytes);
  if (long && Number.isFinite(long) && long > LONGEST) return { long: true };
  const stereo = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.slice().buffer);
  if (stereo.duration > LONGEST * 60) return { long: true };
  const at = async (rate) => {
    const room = new OfflineAudioContext(1, Math.max(1, Math.ceil(stereo.duration * rate)), rate), from = room.createBufferSource();
    from.buffer = stereo; from.connect(room.destination); from.start();
    return room.startRendering();
  };
  return { sound: (await at(RATE)).getChannelData(0), low: (await at(LOW)).getChannelData(0) };
}

// Plays the recording, with a click on the beats when there are any.
const player = {
  room: null, source: null, begun: 0, timer: 0,
  async play(bytes, { beats = () => [], strong = () => false, onEnd = () => {}, onBeat = () => {} } = {}) {
    this.stop();
    this.room ??= new AudioContext();
    const mine = (this.token = {});
    await this.room.resume();
    this.sound ??= await this.room.decodeAudioData(bytes.slice().buffer);
    if (this.token !== mine) return;
    const from = this.room.createBufferSource(), quiet = this.room.createGain();
    quiet.gain.value = 0.8;
    from.buffer = this.sound; from.connect(quiet).connect(this.room.destination);
    this.begun = this.room.currentTime + 0.12;
    from.start(this.begun);
    this.source = from;
    from.onended = () => { if (this.source === from) { this.stop(); onEnd(); } };
    let next = -Infinity;
    this.timer = setInterval(() => {
      const now = this.now();
      for (const [i, b] of beats().entries()) {
        if (b <= next || b > now + 0.25) continue;
        next = b;
        if (b < now - 0.02) continue;
        const beep = this.room.createOscillator(), gain = this.room.createGain(), at = this.begun + b, loud = strong(i);
        beep.frequency.value = loud ? 1760 : 1175;
        gain.gain.setValueAtTime(loud ? 0.75 : 0.2, at); gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
        beep.connect(gain).connect(this.room.destination);
        beep.start(at); beep.stop(at + 0.06);
        setTimeout(() => { if (this.source === from) onBeat(i); }, Math.max(0, (b - now) * 1000));
      }
    }, 60);
  },
  now() { return this.room.currentTime - this.begun; },
  heard() { return this.now() - (this.room.outputLatency || this.room.baseLatency || 0); }, // what the ear hears just now
  get playing() { return Boolean(this.source); },
  stop() { this.token = null; clearInterval(this.timer); const s = this.source; this.source = null; if (s) { s.onended = null; try { s.stop(); } catch { /* not begun */ } } },
};

// ---------- hearing the notes ----------

async function listen(file, { careful = false, anyway = false } = {}) {
  show('Opening the recording', '');
  let heard;
  try { heard = await decode(file.bytes); } catch (e) { console.error(e); show('I can\'t open this recording', 'It may be protected or damaged. A sound file from Voice Memos, an MP3 or a WAV works best.', [back]); return; }
  if (heard.long) { show('This recording is too long', `I can take up to ${LONGEST} minutes. Trim it in Voice Memos or Photos and add it again.`, [back]); return; }
  const begun = Date.now(), worker = new Worker(new URL('net.js', import.meta.url), { type: 'module' });
  let awake = null, first = 0;
  const stayAwake = async () => { try { awake = await navigator.wakeLock?.request('screen'); } catch { /* the phone may refuse */ } }, visible = () => { if (document.visibilityState === 'visible') stayAwake(); };
  stayAwake();
  document.addEventListener('visibilitychange', visible);
  const leave = () => { worker.terminate(); note.set(null); home(); };
  note.set({ careful });
  show('Listening for the notes', ['<span id="part">Starting</span>', 'Keep this page open. It takes about as long as the recording, or a little longer.'], [['Cancel', leave]], '<progress id="bar" max="1" value="0"></progress>');
  try {
    const answer = await new Promise((yes, no) => {
      worker.onerror = (e) => no(new Error(e.message || 'worker'));
      worker.onmessage = ({ data }) => {
        if (data.failed) no(new Error(data.failed));
        if (data.notes || data.other) yes(data);
        if (!data.part || !$('#bar')) return;
        first ||= Date.now();
        $('#bar').max = data.parts; $('#bar').value = data.part;
        const left = data.part > 1 ? Math.round(((Date.now() - first) / (data.part - 1) * (data.parts - data.part)) / 1000) : null;
        $('#part').textContent = left == null ? `Part ${data.part} of ${data.parts}` : left > 90 ? `About ${Math.round(left / 60)} minutes left` : `About ${Math.max(5, Math.ceil(left / 5) * 5)} seconds left`;
      };
      worker.postMessage({ ...heard, anyway, threads: careful ? 1 : Math.min(4, navigator.hardwareConcurrency || 1) }, [heard.low.buffer, heard.sound.buffer]);
    });
    if (answer.other) {
      show('This is not a piano alone', ['I hear singing or other instruments too. The notes I would find would be mostly wrong, so I stopped.', 'Try a recording with only a piano, look for the song in the library, or add its notes as a PDF, a photo or a MIDI file.'], [back, ['Try it anyway', () => listen(file, { careful, anyway: true })]]);
      return;
    }
    const notes = answer.notes.filter((n) => n.end - n.start > 0.03).map((n) => ({ start: Math.round(n.start * 1000) / 1000, end: Math.round(n.end * 1000) / 1000, pitch: n.pitch, vel: n.vel }));
    if (notes.length < 12) { show('I heard almost no piano', 'Record closer to the piano, with its sound turned up, and try again.', [back]); return; }
    // Kept at once, so that nothing is lost if the page closes before the beat is settled.
    const song = { ...draftSong(notes, null, { id: `own-${Date.now()}`, title: file.title || 'From a recording' }), heard: notes, at: null, ...(answer.mixed ? { mixed: true } : {}), added: Date.now(), took: Math.round((Date.now() - begun) / 1000) };
    if (!await library.save(song, file.bytes)) { show('This browser would not store the song', 'Free some space on the phone and try again.', [back]); return; }
    await library.drop();
    settle(song, file.bytes);
  } catch (e) { failed(e, () => begin(true)); } finally {
    worker.terminate();
    note.set(null);
    document.removeEventListener('visibilitychange', visible);
    awake?.release?.().catch(() => {});
  }
}

// ---------- the beat and the bars ----------

const COUNTS = { 2: ['1 2', 'Like a march: left, right, left, right.'], 3: ['1 2 3', 'Like a waltz: one strong step, two light ones.'], 4: ['1 2 3 4', 'Like most pop songs. If you are not sure between 2 and 4, take 4.'] };

function settle(song, bytes) {
  const notes = song.heard, all = momentsOf(notes);
  let beats = findBeats(notes).beats, bars = null, step = 'beat', lit = null;
  const guessBars = () => { const g = findBars(notes, all, beats); bars = { perBar: g.B, first: g.ph }; };
  const one = (i) => bars && ((i - bars.first) % bars.perBar + bars.perBar) % bars.perBar === 0;
  const play = () => player.play(bytes, { beats: () => beats, strong: (i) => step === 'bars' && one(i), onEnd: draw, onBeat: (i) => { lit = i; dots(); } }).then(draw);
  const dots = () => { const el = $('#dots'); if (el) el.innerHTML = Array.from({ length: step === 'bars' ? bars.perBar : 4 }, (_, k) => `<i class="${lit != null && (step === 'bars' ? (((lit - bars.first) % bars.perBar) + bars.perBar) % bars.perBar : lit % 4) === k ? 'on' : ''}">${step === 'bars' ? k + 1 : ''}</i>`).join(''); };
  const save = async (at) => {
    player.stop();
    const made = redraft({ ...song, at }, song.split);
    await library.save(made, bytes);
    if (made.hasLeft) handsStep(made, bytes); else ready(made);
  };
  function draw() {
    const listen = `<div class="actions"><button${player.playing ? '' : ' class="main"'} data-do="listen">${player.playing ? 'Stop' : 'Listen'}</button></div>`;
    if (step === 'tap') {
      area.innerHTML = `<h2>Tap the beat</h2><p>Start the recording and tap along, as you would with your foot. Tap to the end if you can: the longer you tap, the better the bars fit.</p>
        <button id="pad" class="pad">${player.playing ? 'Tap' : 'Start'}</button><p class="note" id="taps"></p><div class="actions"><button data-do="tapped" class="main" disabled>Finished</button><button data-do="untap">Cancel</button></div>`;
      const taps = [], pad = $('#pad'), done = () => { if (taps.length >= 6) { player.stop(); beats = findBeats(notes, undefined, taps).beats; bars = null; step = 'beat'; draw(); } };
      pad.onpointerdown = async (e) => {
        e.preventDefault();
        if (!player.playing) { taps.length = 0; await player.play(bytes, { onEnd: done }); pad.textContent = 'Tap'; return; }
        const t = player.heard();
        if (t < 0 || t - (taps.at(-1) ?? -1) < 0.15) return;
        taps.push(t);
        $('#taps').textContent = taps.length === 1 ? '1 tap' : `${taps.length} taps`;
        $('[data-do=tapped]').disabled = taps.length < 6;
        pad.animate([{ opacity: 0.5 }, { opacity: 1 }], 150);
      };
      area.onclick = (e) => { const what = e.target.closest('[data-do]')?.dataset.do; if (what === 'tapped') done(); if (what === 'untap') { player.stop(); step = 'beat'; draw(); } };
      return;
    }
    area.innerHTML = step === 'beat'
      ? `<h2>Is this the beat?</h2><p>I found ${notes.length} notes. Now listen: a click should fall where you would tap your foot.</p><div id="dots"></div>${listen}
        <div class="actions"><button data-do="beatok"${player.playing ? ' class="main"' : ''}>Sounds right</button><button data-do="tap">Tap it myself</button></div>
        <div class="actions tight"><button data-do="double">Twice as fast</button><button data-do="half">Half as fast</button><button data-do="skip">I can't tell</button></div>`
      : `<h2>Which count fits?</h2><p>Count along with the clicks. The loud, high one is “one”.</p><div id="dots"></div>${listen}
        <div class="field"><div class="label">Try each one and compare</div><div class="seg">${[2, 3, 4].map((n) => `<button data-beats="${n}" aria-pressed="${n === bars.perBar}">${COUNTS[n][0]}</button>`).join('')}</div><p class="note">${COUNTS[bars.perBar][1]}</p></div>
        <div class="actions"><button data-do="barsok"${player.playing ? ' class="main"' : ''}>Sounds right</button><button data-do="later">“One” is a beat later</button></div>
        <div class="actions tight"><button data-do="back">Back to the beat</button><button data-do="skip">I can't tell</button></div>`;
    dots();
    area.onclick = (e) => {
      const button = e.target.closest('button'), what = button?.dataset.do;
      if (button?.dataset.beats) { bars.perBar = Number(button.dataset.beats); bars.first %= bars.perBar; if (player.playing) draw(); else play(); }
      if (what === 'listen') { if (player.playing) { player.stop(); draw(); } else play(); }
      if (what === 'double') { beats = beats.flatMap((b, i) => (i + 1 < beats.length ? [b, (b + beats[i + 1]) / 2] : [b])); bars = null; play(); }
      if (what === 'half') { const first = findBars(notes, all, beats).ph % 2; if (beats.length > 8) beats = beats.filter((_, i) => i % 2 === first); bars = null; play(); }
      if (what === 'tap') { player.stop(); step = 'tap'; draw(); }
      if (what === 'beatok') { step = 'bars'; if (!bars) guessBars(); play(); }
      if (what === 'later') { bars.first = (bars.first + 1) % bars.perBar; draw(); }
      if (what === 'back') { step = 'beat'; draw(); }
      if (what === 'barsok') save({ beats, perBar: bars.perBar, first: bars.first });
      if (what === 'skip') save(null);
    };
  }
  draw();
}

// ---------- which hand plays what ----------

const piano = new Sound();
let playing = [];
const hush = () => { playing.forEach(clearTimeout); playing = []; piano.stopAll(); };
async function handsStep(song, bytes) {
  let made = song, on = null;
  const play = async (hand) => {
    hush();
    if (on === hand) { on = null; draw(); return; }
    on = hand;
    draw();
    await piano.unlock();
    await piano.loading;
    if (on !== hand) return;
    const beat = 60 / made.bpm, notes = atLevel(made, hand === 'R' ? 'medium' : 'full').notes.filter((n) => n.hand === hand), from = notes[0]?.start ?? 0, some = notes.filter((n) => (n.start - from) * beat < 15);
    playing = some.map((n) => setTimeout(() => piano.play(n.pitch, Math.max(0.2, n.dur * beat)), (n.start - from) * beat * 1000));
    playing.push(setTimeout(() => { on = null; draw(); }, (Math.max(0, ...some.map((n) => n.start - from)) * beat + 1.5) * 1000));
  };
  const name = (p) => `${noteName(p, (settings.names || (language === 'tr' ? 'solfege' : 'letters')) === 'solfege' ? 'solfege' : 'letters')}${Math.floor(p / 12) - 1}`;
  function draw() {
    area.innerHTML = `<h2>Are the hands right?</h2><p>A recording does not say which hand plays what, so I guess it. Listen to each hand alone. The right hand should sound like the tune.</p>
      <div class="actions"><button data-do="R">${on === 'R' ? 'Stop' : 'Right hand'}</button><button data-do="L">${on === 'L' ? 'Stop' : 'Left hand'}</button></div>
      <div class="field"><div class="label">The left hand goes up to</div><div class="steppers"><div class="stepper"><button data-by="-1" aria-label="One key lower">−</button><output>${made.split == null ? 'Automatic' : name(made.split)}</output><button data-by="1" aria-label="One key higher">+</button></div>${made.split == null ? '' : '<button class="quiet" data-by="0">Automatic</button>'}</div>
      <p class="note">Chords in the tune? Go higher. Parts of the tune missing? Go lower.</p></div>
      <div class="actions"><button class="main" data-do="ok">Sounds right</button></div>`;
    area.onclick = async (e) => {
      const button = e.target.closest('button'), what = button?.dataset.do;
      if (what === 'R' || what === 'L') play(what);
      if (button?.dataset.by) {
        const by = Number(button.dataset.by);
        hush(); on = null;
        made = redraft(made, by ? moveBorder(made.notes, made.split ?? borderOf(made.notes), by) : null);
        draw();
      }
      if (what === 'ok') { hush(); await library.save(made, bytes); ready(made); }
    };
  }
  draw();
}

function ready(made) {
  const at = made.at;
    show('Your draft is ready', [`${made.notes.length} notes${at ? `, ${made.bars} bars` : ''}`, 'The app made this from the sound. A few notes, some lengths and the sharing between the hands can be wrong, so compare it with the recording. You can play that from the song\'s settings.',
      made.mixed ? 'I may have heard something besides the piano. Check these notes with extra care.' : '',
      at ? '' : 'Without a beat the song can only wait for you: the right keys in the right order. You can set the beat later in the song\'s settings.'], [['Open the song', () => { location.href = `../#play=${made.id}`; }]]);
}

// ---------- start ----------

async function begin(careful = false) {
  const old = location.hash.match(/^#beat=(.+)$/)?.[1];
  if (old) {
    await library.load();
    const song = library.find(old), bytes = song && await library.file(old);
    if (song?.heard && bytes) settle(song, bytes); else show('This recording is gone', 'The phone no longer has it. Add it once more.', [back]);
    return;
  }
  const file = await library.handed();
  if (!file || !file.sound) { show('No recording chosen', 'Go back, choose “Add a song” and pick a recording of a piano.', [back]); return; }
  const files = await missing();
  if (!files.length) { await listen(file, { careful }); return; }
  const size = mb(files.reduce((s, [, n]) => s + n, 0));
  show('One download first', [`The part that hears the notes is ${size} MB. It is downloaded once and stays on this phone.`, 'Your recording stays on this phone too.', 'Use Wi-Fi.'], [[`Download ${size} MB`, async () => {
    try { await download(files); } catch (e) {
      if (e.name === 'AbortError') { show('Download cancelled', 'What has arrived is kept, so you can carry on from here.', [['Carry on', () => begin(careful)], back]); return; }
      console.error(e);
      show('The download stopped', 'What has arrived is kept. Try again when you are connected.', [['Try again', () => begin(careful)], back]);
      return;
    }
    await listen(file, { careful });
  }], back]);
}

async function start() {
  addEventListener('pagehide', () => { note.set(null); player.stop(); }); // leaving on purpose is not a crash
  if (typeof SharedArrayBuffer === 'undefined' || !globalThis.crossOriginIsolated) {
    // The headers this page needs come from the service worker, which may have only just started.
    const again = 'record-reloaded';
    if ('serviceWorker' in navigator && !sessionStorage.getItem(again)) {
      sessionStorage.setItem(again, '1');
      await navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
      await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 8000))]);
      location.reload();
      return;
    }
    sessionStorage.removeItem(again);
    show('This browser can\'t do this', 'Open the app in Safari and try it there.', [back]);
    return;
  }
  sessionStorage.removeItem('record-reloaded');
  const crashed = note.get();
  note.set(null);
  if (crashed) { show('The phone stopped the listening', ['It probably ran out of memory.', 'Close other apps and tabs, then try once more. I will use less memory and be slower. A shorter recording also helps.'], [['Try again', () => begin(true)], back]); return; }
  await begin();
}
start().catch((e) => failed(e, () => location.reload()));
