// The player's buttons and its line. What they do is in app.js, under "the player".
import { icon } from './icons.js';

export const clock = (seconds) => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const round = (what, sign, label, size = 28) => `<button class="round" data-hear="${what}" aria-label="${label}">${icon(sign, size)}</button>`;

// title: already safe to put in the page. simple: there is an easy version too. paper: the song can be written as notes.
export function playerView({ title, simple, paper }) {
  return `<div class="name-row">${round('close', 'back', 'Back to the song', 24)}<b data-as-is>${title}</b>${paper ? `<div class="seg" role="group" aria-label="What to look at"><button data-hear="keys" aria-label="Keys">${icon('keys', 26, 1.8)}</button><button data-hear="sheet" aria-label="Notes">${icon('notes', 26, 1.8)}</button></div>` : ''}</div>
    <div class="deck"><p class="trouble" role="status" hidden></p><div class="time"><span class="at" data-as-is></span><input type="range" min="0" step="any" aria-label="Place in the song"><span class="all" data-as-is></span></div>
    <div class="buttons"><button class="chip" data-hear="speed"></button><div class="mid">${round('back', 'barback', 'One bar back')}<button class="go" data-hear="play"></button>${round('on', 'skip', 'One bar on')}</div>${simple ? '<button class="chip" data-hear="version"></button>' : '<span class="chip none"></span>'}</div>
    <div class="over" hidden>${round('again', 'again', 'Hear it again', 26)}<button class="big" data-hear="mine">${icon('hand', 26)}<span>Now you play</span></button></div></div>`;
}

// state: { playing, waiting, ended, speed, simple, sheet, trouble }
export function showState(box, state) {
  const find = (what) => box.querySelector(`[data-hear="${what}"]`), put = (button, inside, label) => { button.innerHTML = inside; button.setAttribute('aria-label', label); };
  put(find('play'), icon(state.playing || state.waiting ? 'pause' : 'play', 30, 3), state.playing || state.waiting ? 'Pause' : 'Play');
  find('play').classList.toggle('waiting', state.waiting);
  put(find('speed'), `${Math.round(state.speed * 100)}%`, `Speed ${Math.round(state.speed * 100)}%. Change`);
  if (find('version')) put(find('version'), state.simple ? 'Easy' : 'Original', state.simple ? 'The easy version plays. Change to the original' : 'The original plays. Change to the easy version');
  for (const view of ['keys', 'sheet']) find(view)?.setAttribute('aria-pressed', String((view === 'sheet') === state.sheet));
  box.querySelector('.buttons').hidden = state.ended;
  box.querySelector('.over').hidden = !state.ended;
  const trouble = box.querySelector('.trouble');
  trouble.hidden = !state.trouble;
  trouble.textContent = state.trouble;
  box.querySelector('.time').hidden = Boolean(state.trouble);
}

// at, all: seconds. beat, end: the same places in beats.
export function showPlace(box, { at, all, beat, end, bar, bars }) {
  const line = box.querySelector('input'), now = clock(at), total = clock(all), texts = [['.at', now], ['.all', total]];
  for (const [where, text] of texts) { const place = box.querySelector(where); if (place.textContent !== text) place.textContent = text; }
  if (line.max !== String(end)) line.max = end;
  line.value = beat;
  line.style.setProperty('--at', Math.min(1, beat / end));
  const said = `Bar ${bar + 1} of ${bars}`;
  if (line.getAttribute('aria-valuetext') !== said) line.setAttribute('aria-valuetext', said);
}
