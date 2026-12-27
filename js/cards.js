// The card above the falling notes: what to press, and what became of it. Every state has its own shape and sign besides its colour.

import { icon } from './icons.js';

const HAND = { L: 'Left hand', R: 'Right hand' };
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// One pill for each beat to hold. Longer than four beats: one pill and the number.
export function pills(dur) {
  if (dur > 4) return `<span class="beats"><i></i><b data-as-is>${Math.round(dur * 10) / 10}</b></span>`;
  const whole = Math.floor(dur + 0.02), rest = dur - whole;
  return `<span class="beats">${'<i></i>'.repeat(whole)}${rest > 0.05 ? `<i style="--part: ${Math.max(0.3, Math.round(rest * 100) / 100)}"></i>` : ''}</span>`;
}

// step: the notes to press now. heard: the pitches of a chord that are already down.
export function askCards(notes, name, { loose = false, heard = new Set(), length = () => '' } = {}) {
  const hands = ['L', 'R'].filter((h) => notes.some((n) => n.hand === h)), size = notes.length === 1 ? 'one' : notes.length <= 3 ? 'few' : notes.length === 4 ? 'four' : notes.length === 5 ? 'five' : notes.length === 6 ? 'many' : `many crowd${notes.length > 8 ? ' nine' : ''}`;
  const fingers = notes.length > 1 && notes.some((n) => n.finger || heard.has(n.pitch)); // keeps the names on one line
  return hands.map((hand) => {
    const mine = notes.filter((n) => n.hand === hand).sort((a, b) => a.pitch - b.pitch), even = mine.every((n) => n.dur === mine[0].dur);
    const long = !even ? '' : loose ? `<span class="beats">${length(mine[0])}</span>` : pills(mine[0].dur);
    const names = mine.map((n) => `<span class="key"><b data-as-is>${escape(name(n.pitch))}</b>${heard.has(n.pitch) ? `<i class="finger done">${icon('ok', 22, 3.6)}</i>` : n.finger ? `<i class="finger" data-as-is>${n.finger}</i>` : fingers ? '<i class="finger none"></i>' : ''}</span>`).join('');
    return `<div class="cue ask ${hand} ${size}${mine.length > 4 ? ' wide' : ''}" style="--count: ${mine.length}; --columns: ${mine.length > 2 ? Math.ceil(mine.length / 2) : mine.length}"><div class="side"><span>${HAND[hand]}</span>${long}</div><div class="keys">${names}</div></div>`;
  }).join('');
}

const SIGN = { good: 'ok', bad: 'no', unsure: 'ask' };
// big: note names in place of a sentence.
export function wordCard(look, text, more = '', big = false) {
  const long = text.length + more.length > 52 || text.length > 27 ? ' long' : '';
  return `<div class="cue ${look || 'plain-cue'}${long}">${SIGN[look] ? icon(SIGN[look], 54, 3.4) : ''}<div class="side">${big ? `<strong${text.includes(' ') ? ' class="several"' : ''} data-as-is>${escape(text)}</strong>` : `<span>${escape(text)}</span>`}${more ? `<small>${escape(more)}</small>` : ''}</div></div>`;
}

// A wrong key while more than one is wanted: nobody can tell which hand slipped, so this shows what is still missing in each.
export function wrongCards(text, wanted, name) {
  const chips = ['L', 'R'].map((hand) => [hand, wanted.filter((n) => n.hand === hand).sort((a, b) => a.pitch - b.pitch)]).filter(([, list]) => list.length)
    .map(([hand, list]) => `<span class="want ${hand}" data-as-is>${list.map((n) => escape(name(n.pitch))).join(' ')}</span>`).join('');
  return `<div class="cue bad${wanted.length > 4 ? ' long' : ''}">${icon('no', 54, 3.4)}<div class="side"><span>${escape(text)}</span><div class="wants">${chips}</div></div></div>`;
}

// checked: { L: true, R: false } after both hands played and one could not be made out.
export const handCards = (checked) => ['L', 'R'].filter((h) => h in checked).map((h) => (checked[h]
  ? `<div class="cue good hand">${icon('ok', 48, 3.4)}<span>${HAND[h]}</span></div>`
  : `<div class="cue unsure hand">${icon('ask', 48, 3.2)}<span>${HAND[h]}</span><small>not checked</small></div>`)).join('');
