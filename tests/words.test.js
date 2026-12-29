// No English may be left on the Turkish and Dutch screens, also not inside texts that are put together from parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TR, dutch, turkish } from '../js/words.js';
import { NL } from '../js/dutch.js';
import { endText, stepText } from '../js/report.js';
import { noteName } from '../js/songs.js';

const words = (text) => text.toLowerCase().match(/[\p{L}'’]{2,}/gu) || [];
const onlyEnglish = (texts) => { const theirs = new Set(Object.values(texts).flatMap(words)); return new Set(Object.keys(texts).flatMap(words).filter((w) => !theirs.has(w))); };
const englishWords = onlyEnglish(TR), notDutch = onlyEnglish(NL), names = ['do', 're', 'mi', 'fa', 'la', 'si'];
const left = (text) => words(turkish(text) ?? text).filter((w) => englishWords.has(w) && !names.includes(w));
const leftInDutch = (text) => words(dutch(text) ?? text).filter((w) => notDutch.has(w) && !names.includes(w));
const clean = (text) => { assert.deepEqual(left(text), [], `“${text}” becomes “${turkish(text)}”`); assert.deepEqual(leftInDutch(text), [], `“${text}” becomes “${dutch(text)}”`); };

test('everything that has a Turkish text has a Dutch one, with the same changing parts', () => {
  assert.deepEqual(Object.keys(TR).filter((k) => !NL[k]), []);
  assert.deepEqual(Object.keys(NL).filter((k) => !TR[k]), []);
  const parts = (t) => t.split('{}').length;
  assert.deepEqual(Object.entries(NL).filter(([en, nl]) => parts(en) !== parts(nl)), []);
});

test('Dutch with changing parts, as it stands on the screen', () => {
  for (const [en, nl] of [
    ['Finger 1, hold 1 beat', 'Vinger 1, 1 tel aanhouden'], ['Left hand, finger 3, hold 1½ beats', 'Linkerhand, vinger 3, 1½ tellen aanhouden'], ['That was D, not C', 'Dat was D, niet C'], ['Bar 3 of 12', 'Maat 3 van 12'],
    ['Bar 5 of 40. I am not sure I read this one right.', 'Maat 5 van 40. Ik weet niet zeker of ik deze goed heb gelezen.'], ['Left hand: ½ beat empty from beat 2.', 'Linkerhand: ½ tel leeg vanaf tel 2.'], ['Remove Polonaise, Op. 1?', 'Polonaise, Op. 1 verwijderen?'],
    ['F is 2 white keys to the left.', 'F ligt 2 witte toetsen naar links.'], ['Right hand: 3 of 8 checked notes right', 'Rechterhand: 3 van 8 gecontroleerde noten goed'], ['Repeat bars 1 to 4', 'Maat 1 t/m 4 herhalen'], ['Paused, bar 2', 'Gepauzeerd, maat 2'], ['Right, G', 'Goed, G'],
  ]) assert.equal(dutch(en), nl);
  assert.equal(dutch('Prelude in C major, BWV 846'), null);
  assert.equal(turkish('Bar 3 of 12'), 'Ölçü 3 / 12', 'and the other book still works after it');
});

test('the check itself notices half a translation', () => {
  assert.ok(['hand', 'notes', 'right', 'checked', 'octave'].every((w) => englishWords.has(w)));
  assert.deepEqual(left('Left hand: 3 pages were right'), ['pages', 'were', 'right'].filter((w) => englishWords.has(w)));
});

test('the end screen is Turkish for every kind of result', () => {
  let tried = 0;
  const ends = [null, 0.4, 0.7, 0.85, 0.95, 1], hand = (right, judged, all) => ({ right, judged, all });
  for (const accuracy of ends) for (const onTime of [null, 0.5, 1]) for (const heldWell of [null, 0.5, 1]) for (const unchecked of [0, 1, 19]) for (const n of [0, 1, 7]) {
    for (const hands of ['R', 'B']) for (const [quietHands, quietBars] of [[[], []], [['L'], []], [['R'], []], [[], [{ hand: 'L', from: 8, to: 16 }]], [[], [{ hand: 'R', from: 2, to: 3 }]]]) {
      const judged = 28, result = {
        mode: 'wait', accuracy, onTime, heldWell, unchecked, judged, right: Math.round(judged * (accuracy ?? 0)), checked: judged / (judged + unchecked), wrong: n, missed: n, early: n, late: n, short: n,
        quietHands, quietBars, byHand: { R: hand(26, 28, 28 + unchecked), L: hand(0, 0, unchecked) }, hard: [],
      };
      const e = endText(result, { hands, byMic: true });
      for (const text of [e.headline, e.why, ...e.facts, ...e.scores.flat(), ...(e.where ? [`Only the ${e.quiet}, ${e.where}`, `Repeat ${e.where}`] : [])]) if (text) clean(text);
      if (unchecked === 19) assert.doesNotMatch([e.headline, ...e.scores.flat()].join(' '), /every note|all the right|100% right/i);
      tried++;
    }
  }
  assert.ok(tried > 1000);
});

test('what to play is Turkish, and left is never mistaken for the note Sol', () => {
  const note = (pitch, hand, dur, finger) => ({ pitch, hand, dur, finger }), name = (p) => noteName(p, 'solfege');
  const say = (notes, both = true) => { const { parts, more } = stepText({ notes }, both, name); for (const t of [...parts.map((p) => p.text), more]) clean(t); return parts.map((p) => turkish(p.text)).join(' | '); };
  assert.equal(say([note(55, 'L', 2, 1), note(64, 'R', 2, 3)]), 'Sol el: Sol | Sağ el: Mi');
  assert.equal(say([note(55, 'L', 0.5, 2)]), 'Sol çal');
  for (const dur of [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4.5]) { say([note(48, 'L', dur, 1)]); say([note(48, 'L', dur), note(52, 'L', 1), note(67, 'R', 3)]); say([note(60, 'R', dur, 5)], false); }
});

test('without a beat the length is short or long, never a number', () => {
  for (const dur of [0.1, 0.6, 3]) {
    const { more } = stepText({ notes: [{ pitch: 60, hand: 'R', dur, finger: 2 }] }, true, (p) => noteName(p, 'solfege'), true);
    assert.doesNotMatch(more.replace('inger 2', ''), /\d|beat/);
    clean(more);
  }
});

test('texts put together on the comparison and picture screens are Turkish', () => {
  for (const text of [
    'Bar 15 of 39. I am not sure I read this one right. Line 4: 6 bars. 39 left to compare.', 'Bar 3 of 12. Line 1: 4 bars. 1 left to compare.', 'Left hand: ⅓ beat empty from beat 4⅔.', 'This bar lasts 3 beats, the bars around it 4 beats.',
    'I play the right hand an octave higher than printed here, because of an 8va sign. If there is none on the page, tap Wrong octave.', 'I could read 4 staves. At least 1 more on this page is missing from the song.', 'I am not sure about 3 bars.', 'It took 41 seconds.', 'I am not sure about one bar.',
    'Is there an 8va sign above the right hand here? I was not sure. With it the notes sound an octave higher.', 'Reading staff 3 of 12', 'Reading photos and scans, 154 MB', 'Left hand in bars 9 to 16: not checked', 'Right hand in bar 2: not checked',
  ]) clean(text);
});

test('the fixed texts of the pages are Turkish', () => {
  // Every piece of text between two tags in the page and in the screens the code draws.
  // Names stay as they are, and so does the credit line, which has to be exactly this.
  const asIs = ['Piano Coach', 'English', 'Türkçe', 'Nederlands', 'Do Re Mi', 'PDF', 'MIDI', 'MusicXML', 'MIDIWeb Browser', 'Transkun', 'Basic Pitch', 'Uses homr (', '), licensed under AGPL-3.0. Its trained networks are licensed under', 'CC BY-SA 4.0', ', stored here with 16-bit weights.'];
  const files = ['index.html', 'photo/index.html', 'record/index.html', 'js/app.js', 'js/review.js', 'photo/page.js', 'record/page.js'], missing = [];
  for (const file of files) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*data-as-is[^>]*>[^<]*/g, '');
    for (const [, text] of source.matchAll(/>([^<>`${}=;]*\p{L}{2}[^<>`${}=;]*)</gu)) { const t = text.replace(/\\'/g, '\'').replace(/&amp;/g, '&').trim(); if (/ |^\p{Lu}/u.test(t) && !asIs.includes(t) && !t.startsWith("'],") && !/[()?&[]{2}| \? '| - /.test(t) && (turkish(t) == null || dutch(t) == null)) missing.push(`${file}: ${t}`); }
  }
  assert.deepEqual(missing, []);
});

test('what the recording page says is Turkish', () => {
  // Its texts are plain strings handed to show(), so they are read from there, each with a number in place of what changes.
  const source = fs.readFileSync(new URL('../record/page.js', import.meta.url), 'utf8');
  const texts = [...source.matchAll(/'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g)].map((m) => (m[1] ?? m[2]).replace(/\\'/g, '\'').replace(/\$\{[^}]*\}/g, '7')).filter((t) => /^[“\p{Lu}][^<>]*\p{Ll}/u.test(t) && (/ /.test(t) || /^\p{Lu}\p{Ll}+$/u.test(t)) && !/^Content/.test(t));
  assert.ok(texts.length > 40, `${texts.length}`);
  for (const text of texts) clean(text);
  assert.deepEqual(texts.filter((t) => turkish(t) == null || dutch(t) == null), []);
});

test('every sentence about keeping the songs is Turkish', () => {
  const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), part = source.slice(source.indexOf("// ---------- keeping the player's own songs"), source.indexOf("// ---------- the player's own files"));
  const texts = [...part.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'")).filter((t) => /^\p{Lu}[^<>]* [^<>]*$/u.test(t));
  assert.ok(texts.length > 10);
  for (const text of [...texts, '3 songs, 2.4 MB. With your corrections, your scores and the files they came from.', 'Brought back: 3 songs', 'Could not be stored: 1 song. Free some space on the phone and try again.', '4 songs you added are no longer on this phone. The browser deleted them.', 'A song you added is no longer on this phone. The browser deleted it.']) { clean(text); assert.notEqual(turkish(text) ?? text, text); }
});
