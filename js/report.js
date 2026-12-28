// The sentences of the playing screen and of the end screen, apart from the page so that tests can read all of them.

import { weakest } from './engine.js';

export const HANDS = { R: 'Right hand', L: 'Left hand', B: 'Both hands' };
export const barsText = ({ from, to }) => (to - from === 1 ? `bar ${from + 1}` : `bars ${from + 1} to ${to}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const LENGTHS = { 0.25: 'a quarter beat', 0.5: 'half a beat', 1: '1 beat', 1.5: '1½ beats', 0.75: '¾ beat' };
const beatsOf = (note) => LENGTHS[note.dur] || `${Math.round(note.dur * 10) / 10} beats`;

export const lengthWord = (note) => (note.dur < 0.35 ? 'short' : note.dur < 1.2 ? 'not too long' : 'long');

// What to press now. parts: [{ text, hand }] in large letters, one per hand when both play; more: the line under it.
// loose: the beat is not known, so lengths are only short or long.
export function stepText(step, both, name, loose = false) {
  const list = (notes) => notes.map((n) => name(n.pitch)).join(' + '), hands = [...new Set(step.notes.map((n) => n.hand))], together = step.notes.length > 1, more = [];
  const parts = hands.length > 1 ? ['L', 'R'].map((hand) => ({ hand, text: `${HANDS[hand]}: ${list(step.notes.filter((n) => n.hand === hand))}` })) : [{ hand: both ? hands[0] : '', text: `Play ${list(step.notes)}` }];
  if (both && hands.length === 1) more.push(HANDS[hands[0]]);
  if (!together && step.notes[0].finger) more.push(`finger ${step.notes[0].finger}`);
  if (together) more.push('together');
  const lengthOf = loose ? lengthWord : beatsOf, even = step.notes.every((n) => n.dur === step.notes[0].dur);
  more.push(even ? `hold ${lengthOf(step.notes[0])}` : step.notes.map((n) => `${name(n.pitch)}: ${lengthOf(n)}`).join(', '));
  const line = more.join(', ');
  return { parts, more: line[0].toUpperCase() + line.slice(1) };
}

// What the end screen says. Nothing here may call a run perfect when many of its notes were not checked.
export function endText(result, { hands, byMic }) {
  const percent = result.accuracy == null ? null : Math.floor(result.accuracy * 100), partly = result.checked < 0.9, weak = weakest(result), facts = [];
  const gap = result.quietBars[0], unheard = result.quietHands.length === 1 ? result.quietHands[0] : gap?.hand, quiet = unheard ? HANDS[unheard].toLowerCase() : null, where = gap && barsText(gap);
  if (hands === 'B') {
    for (const h of ['R', 'L']) {
      const { right, judged, all } = result.byHand[h];
      if (all && !result.quietHands.includes(h)) facts.push(judged ? `${HANDS[h]}: ${right} of ${judged} checked notes right${judged < all ? `, ${all - judged} not checked` : ''}` : `${HANDS[h]}: no note could be checked`);
    }
  }
  for (const q of result.maybeQuiet || []) facts.push(`${HANDS[q.hand]} in ${barsText(q)}: not checked`);
  if (result.wrong) facts.push(plural(result.wrong, 'wrong key', 'wrong keys'));
  if (result.missed) facts.push(plural(result.missed, 'note missed or skipped', 'notes missed or skipped'));
  if (result.early) facts.push(plural(result.early, 'note early', 'notes early'));
  if (result.late) facts.push(plural(result.late, 'note late', 'notes late'));
  if (result.short) facts.push(plural(result.short, 'note let go too soon', 'notes let go too soon'));
  if (result.unchecked && hands !== 'B') facts.push(`${plural(result.unchecked, 'note', 'notes')} I could not check, left out of the score`);
  if (hands === 'B' && byMic && !result.quietHands.length) facts.push('A single note left out: the microphone usually can\'t hear that it is missing');
  // Notes in a row without a sound: not played or not heard, I can't tell, so neither blame nor praise.
  const lost = hands !== 'B' && result.lost > (result.judged + result.unchecked) * 0.1, whole = percent === 100 && !partly && !(hands !== 'B' && result.lost);
  const keysFine = whole ? 'All the right keys' : 'Mostly the right keys';
  const headline = quiet ? `I didn't hear the ${quiet}${where ? ` in ${where}` : ''}` : lost ? 'I did not hear some notes' : percent == null ? 'You got to the end'
    : weak === 'time' ? `${keysFine}. Now on the beat`
      : weak === 'hold' ? `${keysFine}. Now hold them longer`
        : whole ? 'Every note right' : percent >= 90 ? 'Well played' : percent >= 80 ? 'Nearly there' : percent >= 60 ? 'Good start' : 'Take it slowly';
  const why = quiet ? 'So there is no score for both hands together. If you did play it, turn the piano up a little and put the phone closer.'
    : lost ? 'If you did play them, turn the piano up a little and put the phone closer.'
    : percent == null && byMic && hands !== 'B' && result.wrong ? 'I could check too few notes for a score, and some sounds fit none of them. Those can be wrong keys, but also talk or music in the room.'
    : percent == null && result.unchecked && byMic && hands !== 'B' ? 'I could check too few notes for a score. If you did play them, turn the piano up a little and put the phone closer.'
    : percent == null && result.unchecked ? 'I could check too few notes for a score. The microphone can\'t make out every note in chords or over a ringing bass. For a score, play one hand, or connect the piano with a USB cable.' : '';
  const doubt = !why && byMic && hands !== 'B' && partly && result.wrong >= 5 ? 'Some sounds fit no note here. Those can be wrong keys, but also talk or music in the room.' : '';
  const scores = [], share = (v) => `${Math.floor(v * 100)}%`;
  if (!quiet && percent != null) {
    scores.push(partly ? [`${result.right} of ${result.judged}`, 'checked notes right', `${plural(result.unchecked, 'note', 'notes')} not checked`] : [share(result.accuracy), result.mode === 'wait' ? 'right keys first time' : 'right keys']);
    if (result.onTime != null) scores.push([share(result.onTime), 'on time']);
    if (result.heldWell != null) scores.push([share(result.heldWell), 'held long enough']);
  }
  return { percent, partly, weak, facts, headline, why: why || doubt, scores, quiet, unheard, gap, where };
}
