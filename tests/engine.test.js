import test from 'node:test';
import assert from 'node:assert/strict';
import { Session, barsToRepeat, weakest } from '../js/engine.js';
import { endText } from '../js/report.js';
import { SONGS, songById, atLevel, noteName, spellingOf, parsePart, pitchOf, tempoMap, secondsTo } from '../js/songs.js';

const run = (s, seconds) => { for (let t = 0; t < seconds; t += 0.01) s.tick(0.01); };
const make = (song, options) => { const events = []; const s = new Session(song, { ...options, emit: (e) => events.push(e) }); return { s, events, types: () => events.map((e) => e.type) }; };
const tiny = { bpm: 60, beatsPerBar: 4, bars: 1, notes: [
  { pitch: 60, start: 0, dur: 1, hand: 'R' }, { pitch: 60, start: 1, dur: 1, hand: 'R' },
  { pitch: 64, start: 2, dur: 2, hand: 'R' }, { pitch: 67, start: 2, dur: 2, hand: 'R' },
  { pitch: 48, start: 0, dur: 4, hand: 'L' },
] };

test('every song fills its bars and stays on a piano', () => {
  for (const song of SONGS) for (const n of song.notes) {
    assert.ok(n.pitch >= 33 && n.pitch <= 96 && n.start + n.dur <= song.bars * song.beatsPerBar + 1e-6, song.id);
  }
  assert.throws(() => parsePart('C4/1 D4', 'R', 4), /bar 1/);
  assert.equal(pitchOf('F#4'), 66);
});

test('wait mode stands still until the right key', () => {
  const { s, events } = make(tiny, { mode: 'wait', hands: 'R' });
  run(s, 20);
  assert.equal(s.pos, 0);
  assert.equal(s.noteOn(62).type, 'wrong');
  assert.equal(s.noteOn(72).type, 'wrong', 'the right name in the wrong octave is wrong');
  run(s, 5);
  assert.equal(s.pos, 0);
  assert.equal(s.noteOn(60).type, 'right');
  assert.ok(events.some((e) => e.type === 'play' && e.note.pitch === 48), 'the other hand joins in');
});

test('a chord needs all of its keys down together', () => {
  const { s } = make(tiny, { mode: 'wait', hands: 'R' });
  s.noteOn(60); s.noteOn(60);
  assert.equal(s.noteOn(64).type, 'partial');
  s.noteOff(64);
  assert.equal(s.noteOn(67).type, 'partial');
  assert.equal(s.noteOn(64).type, 'right');
});

test('unclear notes are never scored', () => {
  const { s } = make(tiny, { mode: 'wait', hands: 'R' });
  assert.equal(s.noteOn(60, { sure: false }).type, 'unsure');
  assert.equal(s.index, 0);
  s.noteOn(60); s.noteOn(60);
  assert.equal(s.noteOn(64, { chords: false }).type, 'unchecked');
  assert.deepEqual([s.result().judged, s.result().unchecked, s.result().wrong], [2, 2, 0]);
});

test('playing the other hand along is not a mistake', () => {
  const { s } = make(tiny, { mode: 'wait', hands: 'R' });
  assert.equal(s.noteOn(48), null);
  assert.equal(s.result().wrong, 0);
});

test('keeping time tells early, late, missed and extra apart', () => {
  const { s, types } = make(tiny, { mode: 'time', hands: 'R' });
  run(s, 4 - 0.2);
  assert.equal(s.noteOn(60).type, 'early');
  run(s, 1.4);
  assert.equal(s.noteOn(60).type, 'late');
  run(s, 0.3);
  assert.equal(s.noteOn(71).type, 'wrong');
  run(s, 4);
  assert.ok(types().includes('missed'));
  const r = s.history[0];
  assert.deepEqual([r.early, r.late, r.missed, r.wrong], [1, 1, 2, 1]);
});

test('microphone delay is taken out of the timing', () => {
  const { s } = make(tiny, { mode: 'time', hands: 'R' });
  run(s, 4.15);
  assert.equal(s.noteOn(60, { lag: 0.15 }).type, 'right');
});

test('letting go too soon is noticed', () => {
  const { s, types } = make(tiny, { mode: 'time', hands: 'R' });
  run(s, 4); s.noteOn(60); run(s, 0.3); s.noteOff(60, { checkHold: true });
  assert.ok(types().includes('short'));
  run(s, 0.7); s.noteOn(60); run(s, 0.9); s.noteOff(60, { checkHold: true });
  assert.equal(types().filter((t) => t === 'short').length, 1);
});

test('a perfect run of every song and hand scores 100%', () => {
  for (const level of ['easy', 'medium', 'full']) for (const song of SONGS.map((s) => atLevel(s, level))) for (const hands of song.hasLeft ? ['R', 'L', 'B'] : ['R']) {
    const wait = make(song, { mode: 'wait', hands });
    while (wait.s.current()) for (const p of new Set(wait.s.current().notes.map((n) => n.pitch))) wait.s.noteOn(p);
    assert.equal(wait.s.result().accuracy, 1, `${song.id} ${hands} wait`);
    const time = make(song, { mode: 'time', hands });
    let i = 0;
    while (!time.s.finished) {
      while (time.s.steps[i] && time.s.pos >= time.s.steps[i].start) { for (const p of new Set(time.s.steps[i].notes.map((n) => n.pitch))) time.s.noteOn(p); i++; }
      time.s.tick(0.01);
    }
    assert.equal(time.s.result().accuracy, 1, `${song.id} ${hands} time`);
  }
});

test('the bars to repeat are the ones that went wrong', () => {
  const { s } = make(songById('ode'), { mode: 'wait', hands: 'R' });
  while (s.current()) { if (s.barOf(s.current().start) === 4) s.noteOn(90); s.noteOn(s.current().notes[0].pitch); }
  assert.deepEqual(barsToRepeat(s.result(), 8), { from: 3, to: 5 });
});

test('easy levels have one key at a time in each hand', () => {
  for (const song of SONGS) for (const hands of song.hasLeft ? ['R', 'L'] : ['R']) {
    const { s } = make(atLevel(song, 'easy'), { hands });
    assert.ok(s.steps.length && s.steps.every((x) => x.notes.length === 1), song.id);
    assert.equal(s.graces.length, 0);
  }
});

test('grace notes are welcome but not required', () => {
  const { s } = make(songById('gnossienne'), { mode: 'wait', hands: 'R' });
  for (const p of [72, 75, 74, 72]) assert.equal(s.noteOn(p).type, 'right');
  assert.equal(s.noteOn(72).type, 'grace');
  assert.equal(s.noteOn(71).type, 'right');
  assert.equal(s.result().wrong, 0);
});

// Plays every right key, each one late by `late` seconds and held for `share` of its length.
function perform(song, options, { late = 0, share = 0.95 }) {
  const { s } = make(song, { mode: 'time', hands: 'R', ...options });
  const todo = s.steps.flatMap((x) => x.notes.flatMap((n) => {
    const on = x.start / s.beatsPerSecond + late;
    return [{ at: on, on: true, p: n.pitch }, { at: on + (n.dur / s.beatsPerSecond) * share, on: false, p: n.pitch }];
  })).sort((a, b) => a.at - b.at || a.on - b.on);
  while (!s.finished) {
    s.tick(0.005);
    while (todo.length && s.pos / s.beatsPerSecond >= todo[0].at - 1e-6) { const e = todo.shift(); if (e.on) s.noteOn(e.p); else s.noteOff(e.p, { checkHold: true }); }
  }
  return s.result();
}
test('all the right keys, but late or let go early, is never a perfect result', () => {
  const ode = songById('ode');
  const good = perform(ode, {}, {});
  assert.deepEqual([good.accuracy, good.onTime, good.heldWell, weakest(good)], [1, 1, 1, null]);
  const late = perform(ode, {}, { late: 0.15 });
  assert.equal(late.accuracy, 1); assert.ok(late.onTime < 0.1); assert.equal(weakest(late), 'time');
  const short = perform(ode, {}, { share: 0.3 });
  assert.equal(short.accuracy, 1); assert.ok(short.heldWell < 0.1); assert.equal(weakest(short), 'hold');
  const both = perform(ode, {}, { late: 0.15, share: 0.3 });
  assert.ok(both.onTime < 0.1 && both.heldWell < 0.1);
});

test('wait mode reports hold length but no timing', () => {
  const { s } = make(tiny, { mode: 'wait', hands: 'R' });
  s.noteOn(60); run(s, 0.2); s.noteOff(60, { checkHold: true });
  s.noteOn(60); run(s, 0.2); s.noteOn(64); s.noteOff(60, { checkHold: true });
  const r = s.result();
  assert.equal(r.onTime, null);
  assert.equal(r.short, 2);
});

test('by microphone, notes hidden by a chord are left out, not blamed', () => {
  const { s, types } = make(songById('jingle'), { mode: 'time', hands: 'B', byMic: true });
  while (!s.finished) s.tick(0.01);
  assert.ok(!types().includes('wrong'));
  assert.equal(s.result().accuracy, null, 'too little checked for a score');
  assert.ok(s.result().unchecked > s.result().judged);
});
test('by microphone, a song nobody was heard playing is neither right nor wrong', () => {
  const { s } = make(songById('ode'), { mode: 'time', hands: 'R', byMic: true });
  while (!s.finished) s.tick(0.01);
  const result = s.result();
  assert.deepEqual([result.missed, result.unchecked, result.accuracy], [0, 30, null]);
});
test('names follow the way the song is written', () => {
  const at = (id, pitch) => noteName(pitch, 'letters', spellingOf(songById(id)));
  assert.equal(at('gnossienne', 68), 'A♭');
  assert.equal(at('elise', 75), 'D♯');
  assert.equal(at('minuet', 66), 'F♯');
});
test('by microphone, a clear wrong key over a ringing bass is wrong, its overtone is not', () => {
  const song = atLevel(songById('gnossienne'), 'medium');
  const { s } = make(song, { mode: 'wait', hands: 'B', byMic: true });
  assert.equal(s.noteOn(41, { chords: false }).type, 'right');
  assert.equal(s.noteOn(73, { chords: false }).type, 'wrong');
  // It cannot be checked, but a key was struck, so the song moves on.
  assert.equal(s.noteOn(41 + 12, { chords: false }).type, 'unchecked');
  assert.equal(s.current().start, 1.5);
});

test('waiting by microphone, a clap never moves the song on, a chord does', () => {
  const { s } = make(songById('jingle'), { mode: 'wait', hands: 'B', byMic: true });
  assert.equal(s.current().notes.length, 4);
  assert.equal(s.noteOn(undefined, { sure: false, struck: false, chords: false }).type, 'unsure');
  assert.equal(s.index, 0);
  assert.equal(s.noteOn(undefined, { sure: false, struck: true, chords: false }).type, 'unchecked');
  assert.equal(s.index, 1);
});

test('waiting by microphone at Easy, an unclear sound must be played again, the wanted key heard unclearly counts', () => {
  const { s } = make(atLevel(songById('jingle'), 'easy'), { mode: 'wait', hands: 'R', byMic: true });
  assert.equal(s.noteOn(undefined, { sure: false, chords: false }).type, 'unsure');
  assert.equal(s.noteOn(63, { sure: false, chords: false }).type, 'unsure');
  assert.equal(s.index, 0);
  assert.equal(s.noteOn(64, { sure: false, chords: false }).type, 'right');
});

test('waiting by microphone, the rest of one press is not judged as the next step', () => {
  const { s } = make(songById('jingle'), { mode: 'wait', hands: 'B', byMic: true });
  s.noteOn(undefined, { sure: false, struck: true, chords: false });
  s.tick(0.05);
  assert.equal(s.noteOn(52, { chords: false }), null);
  assert.equal(s.index, 1);
  s.tick(1);
  assert.equal(s.noteOn(62, { chords: false })?.type, 'wrong');
});

test('by microphone, a sound that may be a voice never moves a chord on', () => {
  const { s } = make(tiny, { mode: 'wait', hands: 'R' });
  const mic = { chords: false, struck: false };
  s.noteOn(60); s.noteOn(60);
  for (const pitch of [64, 67, 70]) { s.noteOn(pitch, mic); s.noteOn(undefined, { ...mic, sure: false }); }
  assert.equal(s.index, 2);
  assert.equal(s.wrongs.length, 0);
  s.noteOn(64, { chords: false });
  assert.equal(s.index, 3);
});

test('a song can change its speed on the way', () => {
  const { bpm, tempos } = tempoMap([[0, 60], [4, 60], [4, 120], [20, 119.6]], 40);
  assert.deepEqual([bpm, tempos], [120, [[0, 60], [4, 120]]]);
  assert.deepEqual(tempoMap([[0, 90]], 10), { bpm: 90 });
  const notes = Array.from({ length: 12 }, (_, i) => ({ pitch: 60 + i, start: i, dur: 1, hand: 'R' }));
  const { s } = make({ bpm, tempos, beatsPerBar: 4, bars: 3, notes }, { mode: 'listen' });
  while (s.pos < 0) s.tick(0.01);
  run(s, 4);
  assert.ok(Math.abs(s.pos - 4) < 0.1, `${s.pos}`);
  run(s, 2);
  assert.ok(Math.abs(s.pos - 8) < 0.1, `${s.pos}`);
  s.speed = 0.5; run(s, 1);
  assert.ok(Math.abs(s.pos - 9) < 0.1, `${s.pos}`);
});

test('a hand left out for some bars is named with its bars and gives no score', () => {
  const song = { bpm: 60, beatsPerBar: 4, bars: 16, notes: Array.from({ length: 16 }, (_, b) => [0, 2].flatMap((o) => [{ pitch: 72, start: b * 4 + o, dur: 2, hand: 'R' }, { pitch: 45, start: b * 4 + o, dur: 2, hand: 'L' }])).flat() };
  const played = (leftFrom, leftTo, more = {}) => {
    const { s } = make(song, { mode: 'time', hands: 'B', byMic: true, ...more });
    for (const n of song.notes) {
      const bar = n.start / 4;
      s.state.set(n, n.hand === 'L' && bar >= leftFrom && bar < leftTo ? { status: 'hit', unchecked: true } : { status: 'hit', timing: 'right' });
      if (s.state.get(n).unchecked && n.start % 4 === 0) s.silent.add(n);
    }
    return s.result();
  };
  const half = played(8, 16);
  assert.deepEqual(half.quietBars, [{ hand: 'L', from: 8, to: 16 }]);
  assert.equal(half.accuracy, null);
  assert.deepEqual(played(8, 9).quietBars, [], 'two notes can slip past the microphone');
  assert.equal(played(20, 20).accuracy, 1);
  // Waiting, with every note as written, the song may have run ahead: only a doubt, and the score stays.
  const full = played(8, 16, { mode: 'wait', level: 'full' }), medium = played(8, 16, { mode: 'wait', level: 'medium' });
  assert.deepEqual([full.quietBars, full.maybeQuiet], [[], [{ hand: 'L', from: 8, to: 16 }]]);
  assert.equal(full.accuracy, 1);
  assert.deepEqual([medium.quietBars, medium.maybeQuiet, medium.accuracy], [[{ hand: 'L', from: 8, to: 16 }], [], null]);
});

test('waiting, a wrong key costs its own hand a point and not the other', () => {
  const song = { bpm: 60, beatsPerBar: 4, bars: 1, barStarts: [0, 4], notes: [{ pitch: 48, start: 0, dur: 1, hand: 'L' }, { pitch: 72, start: 0, dur: 1, hand: 'R' }] };
  const s = new Session(song, { mode: 'wait', hands: 'B', emit: () => {} });
  s.noteOn(74); s.noteOn(72); s.noteOn(48);
  const r = s.result();
  assert.deepEqual([r.byHand.L.right, r.byHand.R.right, r.right, r.wrong], [1, 0, 1, 1]);
});

test('in time by microphone, one silent note was left out, several in a row were perhaps not heard', () => {
  const song = { id: 't', bpm: 60, beatsPerBar: 4, bars: 3, notes: Array.from({ length: 12 }, (_, i) => ({ pitch: 60 + (i % 5), start: i, dur: 0.9, hand: 'R' })) };
  const play = (left, soft = false) => {
    const said = [], s = new Session(song, { mode: 'time', hands: 'R', byMic: true, emit: (e) => said.push(e.type) });
    let next = 0;
    while (!s.finished) {
      s.tick(0.02);
      while (next < 12 && s.pos >= next) { if (!left.includes(next)) s.noteOn(60 + (next % 5), { chords: false, struck: true, soft }); next++; }
    }
    return { marks: song.notes.map((n) => { const m = s.state.get(n); return m.unchecked ? '?' : m.status === 'hit' ? '+' : 'x'; }).join(''), offers: said.filter((t) => t === 'unheard').length, result: s.result() };
  };
  assert.equal(play([5]).marks, '+++++x++++++');
  assert.equal(play([5, 6]).marks, '+++++xx+++++');
  assert.equal(play([5, 6, 7]).marks, '+++++???++++');
  // Stopping halfway is no mistake and no praise: half of the notes stay unchecked, and it is said once.
  const half = play([6, 7, 8, 9, 10, 11]);
  assert.equal(half.marks, '++++++??????'); assert.equal(half.offers, 1); assert.equal(half.result.unchecked, 6);
  assert.equal(endText(half.result, { hands: 'R', byMic: true }).headline, 'I did not hear some notes');
  // When even the notes that were heard are hardly loud enough, one silent note proves nothing either.
  assert.equal(play([5], true).marks, '+++++?++++++');
});

test('with too few notes checked and wrong sounds, the result names keys and noise alike', () => {
  const result = { accuracy: null, checked: 0, quietBars: [], quietHands: [], wrong: 22, missed: 0, early: 0, late: 0, short: 0, unchecked: 22, judged: 0, right: 0, lost: 0, hard: [], byHand: {} };
  const said = endText(result, { hands: 'R', byMic: true });
  assert.match(said.why, /wrong keys, but also talk/);
  assert.ok(said.facts.includes('22 wrong keys')); // never hidden
  const some = endText({ ...result, accuracy: 0.4, checked: 0.5, judged: 16, right: 16, unchecked: 16 }, { hands: 'R', byMic: true });
  assert.match(some.why, /also talk/);
});
test('by microphone, silence before the first key heard is not a mistake', () => {
  const { s } = make(songById('ode'), { mode: 'time', hands: 'R', byMic: true }); let i = 0;
  while (!s.finished) { s.tick(0.02); while (i < s.steps.length && s.pos >= s.steps[i].start) { if (i++) s.noteOn(s.steps[i - 1].notes[0].pitch, { chords: false, struck: true }); } }
  assert.deepEqual([s.result().missed, s.result().unchecked], [0, 1]);
});

// A sound with partials at these keys, as js/pitch.js hands it over.
const soundOf = (keys, noise = 0) => {
  const binHz = 48000 / 8192, diff = new Float64Array(4096);
  let seed = 7;
  for (let i = 1; i < diff.length; i++) { seed = (seed * 16807) % 2147483647; diff[i] = (noise * seed) / 2147483647; }
  for (const k of keys) for (let h = 1; h < 7; h++) {
    const mid = (h * 440 * 2 ** ((k - 69) / 12)) / binHz;
    for (let i = Math.floor(mid) - 2; i <= mid + 3; i++) diff[i] += Math.exp(-((i - mid) ** 2)) / h;
  }
  return { diff, binHz };
};

test('waiting by microphone, only the sound of a wanted key moves the song on', () => {
  const { s, events } = make(songById('jingle'), { mode: 'wait', hands: 'B', byMic: true });
  const keys = s.current().notes.map((n) => n.pitch), heard = (sound, more = {}) => { s.tick(1); return s.noteOn(undefined, { sure: false, struck: true, chords: false, sound, ...more }); };
  for (let i = 0; i < 6; i++) assert.equal(heard(soundOf([], 1)).type, 'unsure'); // a hiss
  assert.equal(heard(soundOf(keys.map((k) => k + 1))).type, 'unsure'); // music next door
  assert.equal(s.index, 0);
  assert.equal(s.wrongs.length, 0);
  assert.equal(events.filter((e) => e.type === 'stuck').length, 1);
  heard(soundOf(keys));
  assert.equal(s.index, 1);
});

test('waiting by microphone, another key over a ringing bass never moves the song on', () => {
  const song = { bpm: 60, beatsPerBar: 4, bars: 1, notes: [{ pitch: 41, start: 0, dur: 4, hand: 'L' }, { pitch: 72, start: 2, dur: 1, hand: 'R' }] };
  const { s } = make(song, { mode: 'wait', hands: 'B', byMic: true });
  s.noteOn(41, { chords: false, sound: soundOf([41]) });
  assert.equal(s.index, 1);
  for (const pitch of [65, 60, 53, 70, 65, 65]) { s.tick(1); s.noteOn(pitch, { chords: false, sound: soundOf([pitch]) }); assert.equal(s.index, 1, `${pitch}`); }
  s.tick(1); s.noteOn(72, { chords: false, sound: soundOf([72]) });
  assert.equal(s.index, 2);
});

test('what was skipped because it was not heard is no missed note', () => {
  const { s } = make(songById('jingle'), { mode: 'wait', hands: 'B', byMic: true });
  const n = s.current().notes.length;
  s.skip(true);
  assert.deepEqual([s.result().missed, s.result().unchecked], [0, n]);
  s.skip();
  assert.ok(s.result().missed > 0);
});

test('listening goes on from any place, and nothing before it sounds again', () => {
  const played = [], notes = [60, 62, 64, 65].map((pitch, i) => ({ pitch, start: i * 4, dur: 4, hand: 'R' }));
  const s = new Session({ bpm: 60, tempos: [[0, 60], [8, 120]], beatsPerBar: 4, bars: 4, notes }, { mode: 'listen', emit: (e) => { if (e.type === 'play') played.push(e.note.pitch); else if (e.type === 'finished') played.push('end'); } });
  s.seek(8);
  for (let i = 0; i < 60; i++) s.tick(0.1);
  assert.deepEqual(played, [64, 65, 'end']);
  s.seek(0);
  s.tick(0.1);
  assert.deepEqual(played, [64, 65, 'end', 60]);
  assert.equal(secondsTo(s.song, 8), 8);
  assert.equal(secondsTo(s.song, 16), 12);
});

test('a chord half held when the cable comes out has to be pressed whole again', () => {
  const { s } = make({ ...tiny, notes: tiny.notes.slice(2, 4) }, { mode: 'wait', hands: 'R' });
  run(s, 3);
  s.noteOn(64);
  s.letGo();
  s.noteOn(67);
  assert.equal(s.index, 0);
  s.noteOn(64);
  assert.equal(s.index, 1);
});
