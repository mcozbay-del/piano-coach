// Follows one run through a song and judges every note played.
// It knows nothing about screens or sound: time goes in through tick(),
// notes through noteOn(), and results come out as events.
//
// Modes:  'wait'   the song stops until the right keys are played
//         'time'   the song keeps moving and timing is judged
//         'listen' the app plays everything

import { barStart, barOf, bpmAt } from './songs.js';
import { CLEAR, fits, likeness, TALKING, verify } from './verify.js';

const SILENT_ROW = 3; // so many moments without any sound are no longer a note left out
const NOISY = 8; // seconds after a sound that was no key, in which the next one has to be clearer
const SAME_TIME = 0.02; // beats

export class Session {
  constructor(song, options = {}) {
    const { mode = 'wait', byMic = false, hands = 'R', speed = 1, from = 0, to = song.bars, loop = false, level = '', emit = () => {} } = options;
    Object.assign(this, { song, byMic, mode, hands, speed, from, to, loop, level, emit });
    this.startBeat = barStart(song, from);
    this.endBeat = barStart(song, to);
    const inRange = song.notes.filter((n) => n.start >= this.startBeat - 1e-6 && n.start < this.endBeat - 1e-6);
    const mine = mode === 'listen' ? [] : inRange.filter((n) => !n.grace && (hands === 'B' || n.hand === hands));
    // Grace notes are shown and welcome, but never required.
    this.graces = mode === 'listen' ? [] : inRange.filter((n) => n.grace && (hands === 'B' || n.hand === hands));
    const own = new Set([...mine, ...this.graces]);
    this.others = inRange.filter((n) => !own.has(n));
    this.steps = [];
    for (const note of mine) {
      const last = this.steps.at(-1);
      if (last && note.start - last.start < SAME_TIME) last.notes.push(note);
      else this.steps.push({ start: note.start, notes: [note] });
    }
    this.pos = this.startBeat;
    this.pass = 0;
    this.history = [];
    this.reset();
  }

  get beatsPerSecond() { return (bpmAt(this.song, Math.max(this.pos, this.startBeat)) * this.speed) / 60; }

  reset() {
    this.state = new Map(); // note -> { status: 'hit' | 'missed', delta, unchecked }
    for (const s of this.steps) Object.assign(s, { held: new Set(), wrong: 0, unsure: 0, faint: 0, almost: -Infinity, tries: 0, triedAt: -Infinity, slips: new Set(), done: false, maybe: false, skipped: false, unchecked: false });
    this.index = 0;
    this.holding = new Map(); // pitch -> { note, from, index }, from in seconds
    this.clock = 0;
    this.strayAt = -Infinity; // when something was heard that was none of the keys
    this.wrongs = []; // { pitch, bar, wanted }
    this.heardAt = -Infinity; // the beat of the last sound that may have been a key
    this.row = []; // notes in a row that left no sound at all, by microphone
    this.recent = []; // of the last keys heard: was it close to the limit of what the microphone hears?
    this.silent = new Set(); // notes of a chord that left no trace in the sound
    this.nextOther = 0;
    this.lastBeat = null;
    this.finished = false;
    const lead = this.mode === 'time' ? Math.max(2, Math.ceil(this.song.beatsPerBar)) : 1;
    this.pos = (this.mode === 'time' ? this.startBeat : this.steps[0]?.start ?? this.startBeat) - lead;
  }

  // The piano is gone: what was held down then says nothing about what is held later.
  letGo() {
    this.holding.clear();
    if (this.mode === 'wait') this.current()?.held.clear();
  }

  // Takes over from another run through the same song, so that a change of mode keeps the place and the marks.
  goOn(old) {
    const { index } = old, at = old.current();
    if (!at || !index) return;
    for (const [i, s] of this.steps.entries()) if (i < index) { const { held, slips, wrong, unsure, faint, skipped, unchecked } = old.steps[i]; Object.assign(s, { held, slips, wrong, unsure, faint, skipped, unchecked, done: true }); for (const n of s.notes) this.state.set(n, old.state.get(n) || { status: 'missed' }); }
    this.index = index;
    this.wrongs = old.wrongs; this.silent = old.silent;
    this.pos = at.start - (this.mode === 'time' ? Math.max(2, Math.ceil(this.song.beatsPerBar)) : 1);
    while (this.nextOther < this.others.length && this.others[this.nextOther].start < at.start - 1e-6) this.nextOther++;
  }

  current() { return this.steps[this.index] || null; }
  wanted() {
    const s = this.current();
    return s ? s.notes.filter((n) => !s.held.has(n.pitch)) : [];
  }
  barOf(beat) { return barOf(this.song, beat); }

  tick(seconds) {
    if (this.finished) return;
    this.clock += seconds;
    let next = this.pos + seconds * this.beatsPerSecond;
    const step = this.current();
    if (this.mode === 'wait' && step) next = Math.min(next, step.start);
    this.pos = Math.max(this.pos, next);
    this.playOthers(this.mode === 'wait' && step ? step.start - SAME_TIME : this.pos);

    if (this.mode === 'time') {
      const beat = Math.floor(this.pos + 1e-6);
      if (beat !== this.lastBeat) {
        this.lastBeat = beat;
        const since = beat - barStart(this.song, Math.max(this.from, this.barOf(beat)));
        this.emit({ type: 'beat', strong: Math.abs(since % this.song.beatsPerBar) < 0.01, countIn: this.pos < this.startBeat ? Math.ceil(this.startBeat - this.pos) : 0 });
      }
      for (const s of this.steps) {
        if (s.start > this.pos) break;
        if (s.done || (this.pos - s.start) / this.beatsPerSecond < this.window(s) + 0.25) continue;
        s.done = true;
        const missed = s.notes.filter((n) => !this.state.has(n));
        if (missed.length && this.byMic && (s.maybe || this.isMasked(s))) {
          for (const n of missed) this.state.set(n, { status: 'hit', unchecked: true });
          continue;
        }
        if (missed.length && this.unheard(s, missed)) continue;
        if (!missed.length) this.row = [];
        for (const n of missed) this.state.set(n, { status: 'missed' });
        if (missed.length) this.emit({ type: 'missed', notes: missed });
      }
      while (this.steps[this.index]?.done) this.index++;
    }

    const over = this.mode === 'wait'
      ? !step && this.pos >= Math.min(this.endBeat, (this.steps.at(-1)?.start ?? 0) + 2)
      : this.pos >= this.endBeat + (this.mode === 'time' ? 0.6 * this.beatsPerSecond : 0.5);
    if (over) this.finish();
  }

  // Nothing at all was heard of this note. One such note between others that were heard was left out. Several in
  // a row, or one where even the notes heard are hardly loud enough, say nothing: the phone may not hear the piano.
  unheard(step, notes) {
    if (!this.byMic || this.heardAt > step.start - this.window(step) * this.beatsPerSecond) { this.row = []; return false; }
    this.row.push(...notes);
    const faint = this.recent.length >= 4 && this.recent.filter(Boolean).length * 2 >= this.recent.length;
    const first = this.heardAt === -Infinity; // no key of this run yet: the phone may not hear the piano at all
    if (!faint && !first && new Set(this.row.map((n) => n.start)).size < SILENT_ROW) return false;
    for (const n of this.row) { this.state.set(n, { status: 'hit', unchecked: true }); this.silent.add(n); }
    if ((!first && this.row.length <= notes.length) || new Set(this.row.map((n) => n.start)).size === SILENT_ROW) this.emit({ type: 'unheard', notes }); // said once for a row
    return true;
  }
  hears(at, soft = null) {
    this.heardAt = Math.max(this.heardAt, at);
    if (soft != null) { this.recent.push(soft); if (this.recent.length > 8) this.recent.shift(); }
  }

  playOthers(limit) {
    while (this.nextOther < this.others.length && this.others[this.nextOther].start <= limit + 1e-6) {
      const note = this.others[this.nextOther++];
      this.emit({ type: 'play', note, seconds: note.dur / this.beatsPerSecond });
    }
  }

  // Listening: on from another place. Notes that began before it stay silent.
  seek(beat) {
    this.pos = Math.max(this.startBeat, Math.min(this.endBeat, beat));
    this.nextOther = this.others.findIndex((n) => n.start >= this.pos - 1e-6);
    if (this.nextOther < 0) this.nextOther = this.others.length;
    this.finished = false;
  }

  // How far from the beat a note still counts, in seconds. Never so wide that
  // two neighbouring notes compete for the same key press.
  window(step) {
    const i = this.steps.indexOf(step);
    const gap = Math.min(
      i > 0 ? step.start - this.steps[i - 1].start : 9,
      i < this.steps.length - 1 ? this.steps[i + 1].start - step.start : 9,
    ) / this.beatsPerSecond;
    return Math.max(0.12, Math.min(this.song.free ? 0.5 : 0.3, gap * 0.55));
  }

  // One microphone hears a single note well, but not through a chord or over a
  // bass note that is still ringing. There, silence or an odd name proves nothing.
  isMasked(step) {
    const from = step.start, i = this.steps.indexOf(step);
    if (step.notes.length > 1 || this.steps[i - 1]?.notes.length > 1) return true;
    const slack = 0.15 * this.beatsPerSecond;
    for (let k = i - 1; k >= 0 && this.steps[k].start > from - 8; k--) {
      if (this.steps[k].notes.some((n) => n.start + n.dur > from + slack)) return true;
    }
    return false;
  }
  // Could this name be an overtone of a key that is still sounding?
  isEcho(pitch, beat) {
    const slack = 0.3 * this.beatsPerSecond;
    const sounding = this.steps.flatMap((s) => (s.start < beat + 0.2 && s.start > beat - 8 ? s.notes : []))
      .filter((n) => n.start + n.dur > beat - slack).map((n) => n.pitch);
    return sounding.some((p) => [0, 12, 19, 24, 28, 31, 34, 36].includes(pitch - p));
  }

  // Asks the sound itself which keys of a chord, or of a melody over a ringing bass, were struck.
  verdicts(step, sound) {
    const slack = 0.3 * this.beatsPerSecond, keys = [...new Set(step.notes.map((n) => n.pitch))];
    const ringing = this.steps.flatMap((s) => (s.start < step.start - 0.01 && s.start > step.start - 16 ? s.notes : [])).filter((n) => n.start + n.dur > step.start - slack).map((n) => n.pitch);
    for (const n of this.graces) if (Math.abs(n.start - step.start) < 0.7) ringing.push(n.pitch);
    const found = verify(sound, keys, ringing);
    return new Map(step.notes.map((n) => {
      const v = found[keys.indexOf(n.pitch)];
      if (v === 'silent') this.silent.add(n); else if (v) this.silent.delete(n);
      return [n, v === 'silent' ? null : v];
    }));
  }

  // In time: judges what the sound tells about this step. True when nothing is left open.
  judgeSound(step, sound, off) {
    const easy = this.song.free ? 0.2 : 0.09, type = off < -easy ? 'early' : off > easy ? 'late' : 'right', good = [];
    for (const [n, v] of this.verdicts(step, sound)) {
      const before = this.state.get(n);
      if (!v || (before && !before.unchecked)) continue;
      if (v === 'right') { this.state.set(n, { status: 'hit', delta: off, timing: type }); good.push(n); continue; }
      this.state.set(n, { status: 'missed' });
      this.wrongs.push({ pitch: v.heard, bar: this.barOf(step.start), wanted: n.pitch });
      this.say({ type: 'wrong', pitch: v.heard, wanted: [n] });
    }
    if (good.length) this.say({ type, pitch: good[0].pitch, notes: good, delta: off });
    return good.length > 0 && step.notes.every((n) => this.state.has(n));
  }

  // An attack was heard that may or may not have been a key. In time, it is
  // enough to not call the note missed.
  maybe(lag = 0, sound = null) {
    if (this.finished) return;
    if (this.mode === 'wait') {
      const step = this.current();
      if (!step) return;
      if (++step.faint === 3) this.say({ type: 'faint' }); // keys are going down, but too softly
      this.tried(step);
      return;
    }
    if (this.mode !== 'time') return;
    const at = this.pos - lag * this.beatsPerSecond;
    this.hears(at);
    const step = this.steps.find((s) => !s.done && Math.abs(at - s.start) / this.beatsPerSecond < this.window(s) && s.notes.some((n) => !this.state.has(n)));
    if (!step) return;
    step.maybe = true;
    if (sound && this.isMasked(step)) this.judgeSound(step, sound, (at - step.start) / this.beatsPerSecond);
  }

  // options.lag: how many seconds ago the key went down.
  // options.sure: false when the listener could not make out the note.
  // options.chords: false when the listener cannot check several keys at once.
  // options.struck: false when it may have been a clap or a voice and not a key. Then only
  // the right key on its own counts.
  noteOn(pitch, { lag = 0, sure = true, chords = true, struck = pitch != null, sound = null, voice = false, soft = false } = {}) {
    if (this.finished || this.mode === 'listen') return null;
    this.hears(this.pos - lag * this.beatsPerSecond, soft);
    if (this.mode === 'time') return this.judgeInTime(pitch, lag, sure, chords, struck, voice ? null : sound);
    const step = this.current(), said = this.judgeWaiting(pitch, sure, chords, struck, sound, voice);
    if (!chords && step && !step.done && ['unsure', 'wrong'].includes(said?.type)) this.tried(step);
    return said;
  }

  // The third time that a sound did not open the step, the player gets a way on.
  tried(step) {
    if (this.clock - step.triedAt < 0.8) return; // more of the same press
    step.triedAt = this.clock;
    if (++step.tries === 3) this.say({ type: 'stuck', notes: step.notes });
  }

  // Called with checkHold = true when the source can tell when a key goes up.
  noteOff(pitch, { lag = 0, checkHold = false } = {}) {
    if (this.finished) return;
    const held = this.holding.get(pitch);
    this.holding.delete(pitch);
    if (held && checkHold) {
      const seconds = this.clock - lag - held.from, full = held.note.dur / this.beatsPerSecond;
      const mark = this.state.get(held.note);
      // While the song waits, moving on to the next note is reason enough to let go.
      const movedOn = this.mode === 'wait' && this.index > held.index;
      mark.held = true;
      if (!movedOn && seconds < full * 0.6 && full - seconds > 0.15) {
        mark.short = true;
        this.emit({ type: 'short', notes: [held.note] });
      }
    }
    // A chord counts only while its keys are down together.
    if (this.mode === 'wait') this.current()?.held.delete(pitch);
  }

  // The microphone may be unsure of a name, or an octave off, while the sound does fit the key the song wants.
  isHeard(wanted, pitch, struck, sound) { return (struck && pitch === wanted) || Boolean(sound && fits(sound, wanted)); }

  judgeWaiting(pitch, sure, chords, struck, sound, voice) {
    const step = this.current();
    if (!step) return null;
    // By microphone nothing but the sound of a wanted key moves the song on, however often something is heard.
    const shown = chords || !sound || this.shows(step, pitch, sure, sound, voice);
    if (!shown) {
      const before = this.steps[this.index - 1];
      if (sure && this.isGrace(pitch, step.start)) return this.say({ type: 'grace', pitch });
      if (sure && this.isOtherHand(pitch, step.start)) return null;
      if (before && this.clock - before.doneAt < (sure ? 0.35 : 0.1)) return null; // the rest of the last press
      const other = sure && !voice && step.notes.length === 1 && pitch !== step.notes[0].pitch && likeness(sound, [pitch]) > CLEAR
        && !(this.isMasked(step) && this.isEcho(pitch, step.start)); // a ringing string can sound like that too
      if (!other) { this.strayAt = this.clock; return this.vague(step, pitch); }
    }
    if (shown && !chords && step.notes.length === 1 && this.isHeard(step.notes[0].pitch, pitch, struck, sound)) { pitch = step.notes[0].pitch; sure = true; }
    const fits = step.notes.some((n) => n.pitch === pitch);
    if (!fits && sure && this.isGrace(pitch, step.start)) return this.say({ type: 'grace', pitch });
    // After a step was let through unchecked, more of the same press can follow:
    // the note after its grace note, or the slower keys of a chord.
    const before = this.steps[this.index - 1];
    if (!chords && !fits && before?.unchecked) {
      const since = this.clock - before.doneAt, soon = since < (sure ? 0.35 : 0.1);
      if (soon || (sure && (before.notes.some((n) => n.pitch === pitch) || this.isGrace(pitch, before.start)))) return null;
    }
    if (!chords && step.notes.length > 1 && struck && (fits || !sure)) {
      return this.letThrough(step, pitch, sound);
    }
    if (!fits && sure && this.isOtherHand(pitch, step.start)) return null;
    if (!fits && !chords && this.isMasked(step) && (step.notes.length > 1 || this.isEcho(pitch, step.start))) sure = false;
    if (!chords && !struck && (!fits || step.notes.length > 1)) sure = false;
    if (!sure) {
      // Under a ringing note the microphone may never be sure. A key was struck, so
      // move on without scoring it.
      if (!chords && struck && this.isMasked(step)) {
        return this.letThrough(step, pitch, sound);
      }
      step.unsure++;
      return this.say({ type: 'unsure', pitch, wanted: this.wanted() });
    }
    if (!fits) {
      step.wrong++;
      const wanted = this.wanted();
      // The slip belongs to the hand that has the nearest key still to play. The other hand keeps its point.
      step.slips.add([...wanted].sort((a, b) => Math.abs(a.pitch - pitch) - Math.abs(b.pitch - pitch))[0]?.hand);
      this.wrongs.push({ pitch, bar: this.barOf(step.start), wanted: wanted[0]?.pitch });
      return this.say({ type: 'wrong', pitch, wanted });
    }
    step.held.add(pitch);
    if (step.notes.some((n) => !step.held.has(n.pitch))) return this.say({ type: 'partial', pitch, wanted: this.wanted() });
    return this.completeStep(step, pitch, 'right');
  }

  // Does this sound have at least one of the wanted keys in it? When it is not quite clear, the same has to be
  // heard twice: a key pressed again sounds the same again, noise seldom does.
  shows(step, pitch, sure, sound, voice) {
    const keys = [...new Set(step.notes.map((n) => n.pitch))], like = likeness(sound, keys);
    if (!like) return false;
    const found = (sure && keys.includes(pitch)) || keys.some((k) => fits(sound, k)) || (this.isMasked(step) && [...this.verdicts(step, sound).values()].includes('right'));
    if (!found) return false;
    if (like > (voice ? CLEAR + TALKING : this.clock - this.strayAt < NOISY ? CLEAR : 0)) return true;
    const again = this.clock - step.almost < 6;
    step.almost = this.clock;
    return again;
  }
  vague(step, pitch) {
    step.unsure++;
    return this.say({ type: 'unsure', pitch, wanted: this.wanted() });
  }

  // One microphone cannot name every key of a chord. What the sound does show is judged, the rest is not scored.
  letThrough(step, pitch, sound) {
    const found = sound ? this.verdicts(step, sound) : new Map(), wrong = [...found].find(([, v]) => v?.heard);
    // Twice the same objection could be my mistake, so nobody gets stuck here.
    if (wrong && step.wrong < 2) {
      step.wrong++;
      step.slips.add(wrong[0].hand);
      this.wrongs.push({ pitch: wrong[1].heard, bar: this.barOf(step.start), wanted: wrong[0].pitch });
      return this.say({ type: 'wrong', pitch: wrong[1].heard, wanted: [wrong[0]] });
    }
    const good = step.notes.filter((n) => found.get(n) === 'right');
    step.unchecked = true;
    return this.completeStep(step, pitch, good.length === step.notes.length ? 'right' : 'unchecked', good);
  }

  completeStep(step, pitch, type, good = []) {
    for (const n of step.notes) this.state.set(n, { status: 'hit', unchecked: type === 'unchecked' && !good.includes(n) });
    step.done = true;
    step.doneAt = this.clock;
    this.pos = Math.max(this.pos, step.start);
    this.playOthers(step.start);
    this.index++;
    if (type === 'right') for (const n of step.notes) this.holding.set(n.pitch, { note: n, from: this.clock, index: this.index });
    return this.say({ type, pitch, notes: step.notes });
  }

  isGrace(pitch, beat) { return this.graces.some((n) => n.pitch === pitch && Math.abs(beat - n.start) < 0.7); }

  // Someone practising one hand may play the other along. That is not a mistake.
  isOtherHand(pitch, beat) {
    return this.others.some((n) => n.pitch === pitch && beat > n.start - 0.6 && beat < n.start + n.dur + 0.1);
  }

  // unheard: the microphone did not hear it well enough, so it is no missed note.
  skip(unheard = false) {
    const step = this.current();
    if (this.mode !== 'wait' || !step) return null;
    for (const n of step.notes) this.state.set(n, unheard ? { status: 'hit', unchecked: true } : { status: 'missed', skipped: true });
    step.done = step.skipped = true;
    this.pos = Math.max(this.pos, step.start);
    this.playOthers(step.start);
    this.index++;
    return this.say({ type: 'skipped', notes: step.notes });
  }

  judgeInTime(pitch, lag, sure, chords, struck, sound) {
    const at = this.pos - lag * this.beatsPerSecond;
    if (sound && !chords && !(sure && this.isGrace(pitch, at))) {
      const step = this.steps.reduce((a, s) => (!a || Math.abs(s.start - at) < Math.abs(a.start - at) ? s : a), null), off = step && (at - step.start) / this.beatsPerSecond;
      if (step && Math.abs(off) <= this.window(step) && this.isMasked(step)) {
        const wrongs = this.wrongs.length;
        if (this.judgeSound(step, sound, off) || this.wrongs.length > wrongs) return null;
      }
    }
    if (!chords) {
      const near = this.steps.filter((s) => s.notes.length === 1 && !this.state.has(s.notes[0]) && Math.abs(at - s.start) / this.beatsPerSecond <= this.window(s))
        .sort((a, b) => Math.abs(at - a.start) - Math.abs(at - b.start))[0]?.notes[0];
      if (near && this.isHeard(near.pitch, pitch, struck, sound)) { pitch = near.pitch; sure = true; }
    }
    let best = null;
    for (const s of this.steps) {
      const off = (at - s.start) / this.beatsPerSecond;
      if (off < -0.6) break;
      if (Math.abs(off) > this.window(s)) continue;
      for (const n of s.notes) {
        if (this.state.has(n) && this.state.get(n).status === 'hit') continue;
        const fits = n.pitch === pitch;
        const chordByMic = !chords && s.notes.length > 1;
        if (!fits && sure && !chordByMic) continue;
        const rank = Math.abs(off) + (fits ? 0 : 1);
        if (!best || rank < best.rank) best = { rank, s, n, off, fits, chordByMic };
      }
    }
    if (best && (best.chordByMic || (!sure))) {
      const notes = (best.chordByMic ? best.s.notes : [best.n]).filter((n) => !this.state.has(n));
      if (!notes.length) return null;
      for (const n of notes) this.state.set(n, { status: 'hit', unchecked: true });
      best.s.unchecked = true;
      return this.say({ type: 'unchecked', pitch, notes });
    }
    if (best) {
      const easy = this.song.free ? 0.2 : 0.09; // slow, free pieces are not a drill
      const type = best.off < -easy ? 'early' : best.off > easy ? 'late' : 'right';
      // Both hands may share a key: one press serves both.
      for (const n of best.s.notes) if (n.pitch === pitch) this.state.set(n, { status: 'hit', delta: best.off, timing: type });
      this.holding.set(pitch, { note: best.n, from: this.clock - lag, index: 0 });
      return this.say({ type, pitch, notes: [best.n], delta: best.off });
    }
    if (!sure) return this.say({ type: 'unsure', pitch, wanted: [] });
    if (this.isGrace(pitch, at)) return this.say({ type: 'grace', pitch });
    // Playing around during the count-in is not a mistake.
    if (at < this.startBeat - 0.5 || this.isOtherHand(pitch, at)) return null;
    const near = this.steps.reduce((a, s) => (!a || Math.abs(s.start - at) < Math.abs(a.start - at) ? s : a), null);
    if (!chords && near && this.isMasked(near) && this.isEcho(pitch, at)) return this.say({ type: 'unsure', pitch, wanted: [] });
    const wanted = near ? near.notes : [];
    this.wrongs.push({ pitch, bar: Math.max(this.from, Math.min(this.to - 1, this.barOf(at))), wanted: wanted[0]?.pitch });
    return this.say({ type: 'wrong', pitch, wanted });
  }

  // Was this hand left out? Many notes of a chord can't be checked, but of a hand that
  // plays at least a quarter gets confirmed, and of a hand that rests next to nothing.
  isAbsent(hand) {
    const notes = this.steps.flatMap((s) => s.notes).filter((n) => n.hand === hand && this.state.has(n));
    const heard = notes.filter((n) => this.state.get(n).status === 'hit' && !this.state.get(n).unchecked).length;
    const gone = notes.filter((n) => this.silent.has(n) || this.state.get(n).status === 'missed').length;
    return notes.length >= 4 && heard < notes.length * 0.13 && gone >= notes.length * 0.1;
  }

  // The bars where this hand went unheard although it was heard elsewhere, or null. A few notes in a row can slip
  // past the microphone, so a stretch counts when it covers four bars or is very long next to how well the
  // hand is heard otherwise. The numbers were set on clean and half-played songs with two sampled pianos.
  quietStretch(hand) {
    const seen = this.steps.flatMap((s) => s.notes).filter((n) => n.hand === hand && this.state.has(n)).map((n) => {
      const st = this.state.get(n);
      return { at: n.start, bar: this.barOf(n.start), heard: st.status === 'hit' && !st.unchecked, gone: st.status === 'missed' || this.silent.has(n) };
    });
    let best = { sum: 0 }, sum = 0, from = 0;
    seen.forEach((n, i) => {
      sum += n.heard ? -4 : n.gone ? 1 : 0.35;
      if (sum <= 0) { sum = 0; from = i + 1; } else if (sum > best.sum) best = { sum, from, to: i };
    });
    if (!best.sum) return null;
    // Waiting for the player, the song may move on before a slow player's key: one lost step there proves nothing.
    let last = null, row = 0, most = 0;
    for (const n of seen.slice(best.from, best.to + 1)) {
      if (n.heard) row = 0; else if (n.gone && n.at !== last) { row++; last = n.at; }
      most = Math.max(most, row);
    }
    const waits = this.mode === 'wait';
    if (most < (waits ? 2 : 1)) return null;
    const rest = seen.filter((_, i) => i < best.from || i > best.to), usual = (rest.filter((n) => n.heard).length + 1) / (rest.length + 2);
    const doubt = best.sum * -Math.log(Math.max(0.05, 1 - usual)), a = seen[best.from].bar, b = seen[best.to].bar;
    return doubt >= 9.5 || (doubt >= (waits ? 7.5 : 5.5) && b - a >= 3) ? { hand, from: a, to: b + 1 } : null;
  }

  say(event) { this.emit(event); return event; }

  finish() {
    const result = this.result();
    this.history.push(result);
    this.pass++;
    if (this.loop && this.mode !== 'listen') {
      this.emit({ type: 'again', result, pass: this.pass });
      this.reset();
    } else if (this.loop) {
      this.reset();
    } else {
      this.finished = true;
      this.emit({ type: 'finished', result });
    }
  }

  result() {
    const bars = new Map(), byHand = { L: { right: 0, judged: 0, all: 0 }, R: { right: 0, judged: 0, all: 0 } };
    const add = (bar, what) => {
      const b = bars.get(bar) || { bar, wrong: 0, missed: 0, timing: 0 };
      b[what]++;
      bars.set(bar, b);
    };
    for (const w of this.wrongs) add(w.bar, 'wrong');
    let right = 0, early = 0, late = 0, short = 0, held = 0, missed = 0, unchecked = 0, judged = 0;
    for (const s of this.steps) {
      for (const n of s.notes) {
        const st = this.state.get(n);
        if (!st) continue;
        const hand = byHand[n.hand];
        hand.all++;
        if (st.unchecked) { unchecked++; continue; }
        judged++; hand.judged++;
        if (st.status === 'missed') { missed++; add(this.barOf(n.start), 'missed'); continue; }
        if (st.timing === 'early') { early++; add(this.barOf(n.start), 'timing'); }
        if (st.timing === 'late') { late++; add(this.barOf(n.start), 'timing'); }
        if (st.held) held++;
        if (st.short) { short++; add(this.barOf(n.start), 'timing'); }
        if (this.mode !== 'wait' || !s.slips.has(n.hand)) { right++; hand.right++; }
      }
    }
    const quietHands = this.byMic && this.hands === 'B' ? ['L', 'R'].filter((h) => this.isAbsent(h)) : [];
    const quietBars = this.byMic && this.hands === 'B' && !quietHands.length ? ['L', 'R'].map((h) => this.quietStretch(h)).filter(Boolean) : [];
    // Waiting, with every note as written, the song can run ahead of the player. Then this is only a doubt.
    const maybeQuiet = this.mode === 'wait' && this.level === 'full' ? quietBars.splice(0) : [];
    const unheard = quietHands.length || quietBars.length;
    // In time, a wrong key costs as much as a missed note.
    const outOf = this.mode === 'time' ? judged + this.wrongs.length : judged;
    const enough = judged > 0 && judged >= unchecked; // too few checked notes make a meaningless score
    const weigh = (b) => b.wrong * 2 + b.missed * 2 + b.timing;
    const hard = [...bars.values()].filter((b) => weigh(b) > 0).sort((a, b) => weigh(b) - weigh(a) || a.bar - b.bar);
    return {
      mode: this.mode, quietHands, quietBars, maybeQuiet, byHand, right, judged, missed, wrong: this.wrongs.length, early, late, short, unchecked,
      lost: [...this.silent].filter((n) => this.state.get(n)?.unchecked).length, // notes that left no sound at all
      checked: judged + unchecked ? judged / (judged + unchecked) : 0,
      accuracy: outOf && enough && !unheard ? right / outOf : null, hard,
      // Three separate answers. null means it was not checked.
      onTime: this.mode === 'time' && right && enough && !unheard ? 1 - (early + late) / right : null,
      heldWell: held ? 1 - short / held : null,
    };
  }
}

export const GOOD = 0.9;

// How much of a session one microphone can vouch for, from 0 to 1. The shares are measured on
// recordings, by how many keys go down together: the piano closest to a P-45, a little on the low side.
const CONFIRMED = [1, 0.9, 0.62, 0.42];
export function micShare(session) {
  const all = session.steps.reduce((t, s) => t + s.notes.length, 0);
  return all ? session.steps.reduce((t, s) => t + (session.isMasked(s) ? s.notes.length * CONFIRMED[Math.min(3, s.notes.length)] : 1), 0) / all : 1;
}

// What to work on: 'keys', 'time' or 'hold', whichever is weakest, or null when all are good.
export function weakest(result) {
  const parts = [['keys', result.accuracy], ['time', result.onTime], ['hold', result.heldWell]]
    .filter(([, v]) => v != null && v < GOOD).sort((a, b) => a[1] - b[1]);
  return parts[0]?.[0] ?? null;
}

// The stretch of bars most worth repeating: the worst bar and its neighbours.
export function barsToRepeat(result, totalBars) {
  if (!result.hard.length) return null;
  const { bar } = result.hard[0];
  const isHard = (b) => result.hard.some((h) => h.bar === b);
  let from = bar, to = bar + 1;
  while (to - from < 4 && isHard(to)) to++;
  while (to - from < 4 && isHard(from - 1)) from--;
  if (to - from === 1) { if (from > 0) from--; else if (to < totalBars) to++; }
  return { from, to };
}
