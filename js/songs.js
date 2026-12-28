// The built-in pieces, all in the public domain, in short easy arrangements.
//
// Notation: notes are separated by spaces, bars by "|".
//   E4      one note            C3+E3+G3  a chord
//   E4/2    lasts two beats (the length carries on to the following notes)
//   E4~3    play with finger 3  r         rest
//   F2/1>4  the next note comes after 1 beat, but this one is held for 4
//   *C5     a grace note, just before the note that follows
//   _/4     holds the previous note or chord on (a tie)

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitchOf(name) {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
}

export function parsePart(text, hand, beatsPerBar) {
  const notes = [];
  let length = 1, latest = [];
  text.trim().split('|').forEach((bar, index) => {
    let at = index * beatsPerBar;
    for (const token of bar.trim().split(/\s+/).filter(Boolean)) {
      if (token[0] === '*') {
        notes.push({ pitch: pitchOf(token.slice(1)), written: token.slice(1, -1), start: Math.max(0, at - 0.12), dur: 0.12, hand, finger: null, grace: true });
        continue;
      }
      const [body, len] = token.split('/');
      const [step, hold] = (len || '').split('>');
      if (step) length = Number(step);
      const [names, finger] = body.split('~');
      if (names === '_') for (const n of latest) n.dur += length;
      else {
        latest = names === 'r' ? [] : names.split('+').map((name) => (
          { pitch: pitchOf(name), written: name.slice(0, -1), start: at, dur: hold ? Number(hold) : length, hand, finger: finger ? Number(finger) : null }));
        notes.push(...latest);
      }
      at += length;
    }
    const filled = at - index * beatsPerBar;
    if (Math.abs(filled - beatsPerBar) > 1e-6) {
      throw new Error(`${hand} hand, bar ${index + 1}: ${filled} beats instead of ${beatsPerBar}`);
    }
  });
  return notes;
}

const twinkleA = 'C4~1/1 C4~1 G4~4 G4~4 | A4~5 A4~5 G4~4/2 | F4~3/1 F4~3 E4~2 E4~2 | D4~1 D4~1 C4~1/2';
const twinkleB = 'G4~5/1 G4~5 F4~4 F4~4 | E4~3 E4~3 D4~2/2';
const jingle = 'E4~3/1 E4 E4/2 | E4/1 E4 E4/2 | E4~3/1 G4~5 C4~1/1.5 D4~2/.5 | E4~3/4 |'
  + 'F4~4/1 F4 F4/1.5 F4/.5 | F4/1 E4~3 E4 E4/.5 E4 |';
const silentC = 'G4~3/1.5 A4~4/.5 G4~3/1 | E4~1/3';

const prelude = [
  ['C4 E4', 'G4 C5 E5'], ['C4 D4', 'A4 D5 F5'], ['B3 D4', 'G4 D5 F5'], ['C4 E4', 'G4 C5 E5'],
  ['C4 E4', 'A4 E5 A5'], ['C4 D4', 'F#4 A4 D5'], ['B3 D4', 'G4 D5 G5'], ['B3 C4', 'E4 G4 C5'],
  ['A3 C4', 'E4 G4 C5'], ['D3 A3', 'D4 F#4 C5'], ['G3 B3', 'D4 G4 B4'],
];
const preludeLeft = prelude.map(([l]) => { const h = l.split(' '); const x = `${h[0]}~5/.25 ${h[1]}~2 r/1.5`; return `${x} ${x}`; }).join(' | ');
const preludeRight = prelude.map(([, r]) => { const n = r.split(' '); const x = `r/.5 ${n[0]}~1/.25 ${n[1]}~2 ${n[2]}~5 ${n[0]}~1 ${n[1]}~2 ${n[2]}~5`; return `${x} ${x}`; }).join(' | ');

// Gnossienne No. 1 repeats four themes. Each is [right hand, left hand].
const under = {
  f: 'F2/1>4 Ab3+C4+F4/2 Ab3+C4+F4/1', c: 'C3/1>4 Eb3+G3+C4/2 Eb3+G3+C4/1', b: 'Bb1/1>4 F3+Bb3+Db4/2 F3+Bb3+Db4/1',
};
const call = 'r/1 C5~3/.5 Eb5~5 D5~4/1 C5~3', fall = '*Ab4 G4/1 *G4 F4/3 | _/4';
const themes = {
  1: [`${call} | *C5 B4/2 *C5 B4 | ${call} | *E5 F5/2 *E5 F5 | ${call} | *C5 B4/2 *Ab4 G4 | *F4 G4/1 *F4 G4/2.5 r/.5 | ${fall}`, 'ffffffcff'],
  2: [`*Ab4 Bb4/2 *Ab4 G4 | *Ab4 Bb4/2 *Ab4 G4 | ${fall}`, 'bbff'],
  3: [`r/.5 C5~1 D5~2 E5~3 F5~1 G5~2 B5~4 G5~2 | F5/1 *G5 F5/3 | *G5 F5/2 *F5 E5 | *Db5 C5/2 *C5 B4 | ${fall}`, 'ffffff'],
  4: [`${call} | *C5 B4/4 | ${call} | *E5 F5/4`, 'ffff'],
};
const form = [1, 1, 2, 2, 3, 3, 2, 2, 4, 4, 2, 2, 3, 3, 2, 2];
const gnossienneRight = form.map((t) => themes[t][0]).join(' | ');
const gnossienneLeft = form.flatMap((t) => [...themes[t][1]].map((c) => under[c])).join(' | ');

const waltz = { G: 'G2/1 G3+B3 G3+B3', C: 'C3/1 E3+G3 E3+G3', A: 'A2/1 C#3+E3 C#3+E3', D: 'D3/1 F#3+A3 F#3+A3', B: 'B2/1 D#3+F#3 D#3+F#3', e: 'E3/1 G3+B3 G3+B3', x: 'C3/1 D3+F#3/2', g: 'G2+D3+G3/3' };
const deck = 'G4~5/1.5 F4~4/.5 E4~3/1 D4~2 | C4~1/1 D4~2 E4~3 C4~1 | D4~2/.5 E4~3 F4~4 D4~2 E4~3/1.5 D4~2/.5 | C4~2/1 B3~1 C4~2/2';
const deckLeft = 'C3+E3+G3/4 | C3+E3+G3 | G2+D3/2 C3+E3 | G2+D3/2 C3+E3';

const source = [
  {
    id: 'gnossienne', also: 'Gnosyen', level: 2, group: 'Piano pieces', title: 'Gnossienne No. 1', by: 'Erik Satie', print: true, force: { marks: [[0, 'R', 'p'], [28, 'R', 'f'], [36, 'R', 'p'], [64, 'R', 'f'], [72, 'R', 'f'], [88, 'R', 'f'], [152, 'R', 'f'], [296, 'R', 'f']], hairs: [[20, 25, 'R', -1], [56, 61, 'R', -1]] }, // as printed in the Mutopia edition
    bpm: 72, beats: 4, free: true, start: 'easy',
    about: 'Slow and free. Four short themes that keep coming back.',
    credit: 'Notes follow the Mutopia Project edition by Knute Snortum (CC BY-SA 4.0), after Salabert, 1913.',
    right: gnossienneRight, left: gnossienneLeft,
  },
  {
    id: 'wewish', also: 'Mutlu Noeller, Yılbaşı şarkısı', group: 'Christmas songs', title: 'We Wish You a Merry Christmas', by: 'Traditional', bpm: 126, beats: 3,
    about: 'A lively waltz, with bass and chord in the left hand.',
    right: 'r/2 D4~1/1 | G4~4/1 G4~4/.5 A4~5 G4~4 F#4~3 | E4~2/1 E4 E4 | A4~4/1 A4/.5 B4~5 A4~4 G4~3 | F#4~2/1 D4~1 D4 |'
      + 'B4~4/1 B4/.5 C5~5 B4~4 A4~3 | G4~2/1 E4~1 D4~1/.5 D4 | E4~2/1 A4~5 F#4~3 | G4~4/2 D4~1/1 |'
      + 'G4~4/1 G4 G4 | F#4~3/2 F#4/1 | G4~4/1 F#4~3 E4~2 | D4~1/2 A4~4/1 | B4~5/1 A4~4 G4~3 | D5~5/1 D4~1 D4/.5 D4 | E4~2/1 A4~5 F#4~3 | G4~4/3',
    left: `r/3 | ${[...'GCADBexGGDADGGxg'].map((c) => waltz[c]).join(' | ')}`,
  },
  {
    id: 'deck', also: 'Fa la la', group: 'Christmas songs', title: 'Deck the Halls', by: 'Traditional', bpm: 112, beats: 4,
    about: 'Mostly steps up and down the scale.',
    right: `${deck} | ${deck} | D4~2/1.5 E4~3/.5 F4~4/1 D4~2 | E4~3/1.5 F4~4/.5 G4~5/1 D4~1 | E4~1/.5 F#4~2 G4~3/1 A4~1/.5 B4~2 C5~3/1 | B4~3/1 A4~2 G4~1/2 |`
      + 'G4~5/1.5 F4~4/.5 E4~3/1 D4~2 | C4~1/1 D4~2 E4~3 C4~1 | A4~5/.5 A4 A4 A4 G4~4/1.5 F4~3/.5 | E4~3/1 D4~2 C4~1/2',
    left: `${deckLeft} | ${deckLeft} | G2+D3/4 | C3+E3/2 G2+D3 | C3+E3/2 F3 | D3/2 G2+D3 | C3+E3+G3/4 | C3+E3+G3 | F3/2 C3+E3 | G2+D3/2 C3+E3`,
  },
  {
    id: 'first-five', group: 'New to piano? Start here', title: 'First five keys', by: 'Warm-up', bpm: 72, beats: 4,
    about: 'One finger per key. The best place to start.',
    right: 'C4~1/1 D4~2 E4~3 F4~4 | G4~5/2 G4/2 | G4~5/1 F4~4 E4~3 D4~2 | C4~1/2 C4/2 | C4~1/1 E4~3 D4~2 F4~4 | E4~3 G4~5 E4~3/2 | G4~5/1 E4~3 D4~2 D4 | C4~1/4',
  },
  {
    id: 'ode', short: true, also: 'Symphony No. 9, 9. Senfoni, Dokuzuncu senfoni, Neşeye övgü, Ode an die Freude', group: 'Easy tunes', title: 'Ode to Joy', by: 'Beethoven', bpm: 92, beats: 4,
    about: 'The whole tune sits under five fingers.',
    right: 'E4~3/1 E4 F4~4 G4~5 | G4 F4~4 E4~3 D4~2 | C4~1 C4 D4~2 E4~3 | E4/1.5 D4~2/.5 D4/2 |'
      + 'E4~3/1 E4 F4~4 G4~5 | G4 F4~4 E4~3 D4~2 | C4~1 C4 D4~2 E4~3 | D4~2/1.5 C4~1/.5 C4/2',
    left: 'C3~5/4 | G3~1 | C3~5 | G3~1 | C3~5 | G3~1 | C3~5 | G3~1/2 C3~5',
  },
  {
    id: 'twinkle', also: 'Ah vous dirai-je maman, Daha dün annemizin', group: 'Easy tunes', title: 'Twinkle, Twinkle, Little Star', by: 'Traditional', bpm: 88, beats: 4,
    about: 'Repeated notes and one wide stretch.',
    right: `${twinkleA} | ${twinkleB} | ${twinkleB} | ${twinkleA}`,
    left: 'C3~5/4 | F3~2/2 C3~5 | F3~2 C3~5 | G3~1 C3~5 | C3~5 F3~2 | C3~5 G3~1 | C3~5 F3~2 | C3~5 G3~1 |'
      + 'C3~5/4 | F3~2/2 C3~5 | F3~2 C3~5 | G3~1 C3~5',
  },
  {
    id: 'jingle', short: true, also: 'One Horse Open Sleigh, Zil sesleri, Cıngıl bels', group: 'Christmas songs', title: 'Jingle Bells', by: 'J. L. Pierpont', bpm: 108, beats: 4,
    about: 'The chorus. Simple chords for the left hand.',
    right: `${jingle} E4~3/1 D4~2 D4 E4~3 | D4~2/2 G4~5 | ${jingle} G4~5/1 G4 F4~4 D4~2 | C4~1/4`,
    left: 'C3+E3+G3/4 | C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+F3+A3 | C3+E3+G3 | D3+F#3+A3 | G3+B3 |'
      + 'C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+F3+A3 | C3+E3+G3 | G3+B3 | C3+E3+G3',
  },
  {
    id: 'silent', also: 'Stille Nacht, Sessiz Gece, Douce nuit', group: 'Christmas songs', title: 'Silent Night', by: 'F. X. Gruber', bpm: 84, beats: 3,
    about: 'Slow and singing, with wider reaches.',
    right: `${silentC} | ${silentC} | D5~5/2 D5/1 | B4~3/3 | C5~4/2 C5/1 | G4~1/3 |`
      + `A4~2/2 A4/1 | C5~4/1.5 B4~3/.5 A4~2/1 | ${silentC} | A4~2/2 A4/1 | C5~4/1.5 B4~3/.5 A4~2/1 | ${silentC} |`
      + 'D5~4/2 D5/1 | F5~5/1.5 D5~4/.5 B4~2/1 | C5~3/3 | E5~5/3 | C5~4/1 G4~2 E4~1 | G4~4/1.5 F4~3/.5 D4~1/1 | C4~1/3 | C4~1/3',
    left: 'C3~5/3 | G3~1 | C3~5 | G3~1 | G2~5 | G3~1 | C3~5 | G3~1 | F3~2 | F3 | C3~5 | G3~1 | F3~2 | F3 | C3~5 | G3~1 |'
      + 'G2~5 | G3~1 | C3~5 | C3 | C3~5 | G2~5 | C3~2 | C3~2',
  },
  {
    id: 'minuet', short: true, also: 'Menuet, Bach', group: 'Piano pieces', title: 'Minuet in G', by: 'C. Petzold', bpm: 104, beats: 3,
    about: 'Both hands have a melody. First half of the piece.',
    right: 'D5~5/1 G4~1/.5 A4~2 B4~3 C5~4 | D5~5/1 G4~1 G4 | E5~3/1 C5~1/.5 D5~2 E5~3 F#5~4 | G5~5/1 G4~1 G4 |'
      + 'C5~4/1 D5~5/.5 C5~4 B4~3 A4~2 | B4~3/1 C5~4/.5 B4~3 A4~2 G4~1 | F#4~2/1 G4~1/.5 A4~2 B4~3 G4~1 | A4~2/3 |'
      + 'D5~5/1 G4~1/.5 A4~2 B4~3 C5~4 | D5~5/1 G4~1 G4 | E5~3/1 C5~1/.5 D5~2 E5~3 F#5~4 | G5~5/1 G4~1 G4 |'
      + 'C5~4/1 D5~5/.5 C5~4 B4~3 A4~2 | B4~3/1 C5~4/.5 B4~3 A4~2 G4~1 | A4~2/1 B4~3/.5 A4~2 G4~1 F#4~2 | G4~1/3',
    left: 'G3+B3/2 A3~2/1 | B3~1/3 | C4~1 | B3~2 | A3~3 | G3~4 | D4~1/1 B3~2 G3~4 | D4~1/1 D3~5/.5 C4~1 B3~2 A3~3 |'
      + 'B3~2/2 A3~3/1 | G3~4 B3~2 G3~4 | C4~1/3 | B3~2/1 C4~1/.5 B3~2 A3~3 G3~4 | A3~2/2 F#3~4/1 | G3~3/2 B3~1/1 | C4~1 D4~1 D3~5 | G3~2/2 G2~5/1',
  },
  {
    id: 'elise', short: true, also: 'Fur Elise, Bagatelle', level: 2, group: 'Piano pieces', title: 'Für Elise', by: 'Beethoven', bpm: 60, beats: 1.5,
    about: 'The famous opening, passed between the hands.',
    right: 'r/1 E5~5/.25 D#5~4 | E5~5 D#5~4 E5~5 B4~2 D5~4 C5~3 | A4~1/.5 r/.25 C4~1 E4~2 A4~5 | B4~5/.5 r/.25 E4~1 G#4~2 B4~4 |'
      + 'C5~5/.5 r/.25 E4~1 E5~5 D#5~4 | E5~5 D#5~4 E5~5 B4~2 D5~4 C5~3 | A4~1/.5 r/.25 C4~1 E4~2 A4~5 | B4~5/.5 r/.25 E4~2 C5~5 B4~4 | A4~3/1.5',
    left: 'r/1.5 | r/1.5 | A2~5/.25 E3~2 A3~1 r/.75 | E2~5/.25 E3~2 G#3~1 r/.75 | A2~5/.25 E3~2 A3~1 r/.75 | r/1.5 |'
      + 'A2~5/.25 E3~2 A3~1 r/.75 | E2~5/.25 E3~2 G#3~1 r/.75 | A2~5/.25 E3~2 A3~1 r/.75',
  },
  {
    id: 'prelude', short: true, also: 'Prelüd, Well-Tempered Clavier, BWV 846', level: 2, group: 'Piano pieces', title: 'Prelude in C, opening', by: 'J. S. Bach', bpm: 60, beats: 4,
    about: 'One broken chord per bar. Learn the shape, then let it flow.',
    right: `${preludeRight} | D4+G4+B4/4`,
    left: `${preludeLeft} | G3~5/4`,
  },
];

export const SONGS = source.map(({ right, left, beats, ...rest }) => {
  const notes = [...parsePart(right, 'R', beats), ...(left ? parsePart(left, 'L', beats) : [])]
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { level: 1, start: left ? 'easy' : 'full', ...rest, beatsPerBar: beats, bars: right.split('|').length, notes, hasLeft: Boolean(left) };
});

// Bars are usually all the same length. A song read from a page can bring its own
// list of bar starts, with one more entry for the end.
export const barStart = (song, bar) => song.barStarts?.[bar] ?? bar * song.beatsPerBar;
export function barOf(song, beat) {
  if (!song.barStarts) return Math.floor(beat / song.beatsPerBar + 1e-6);
  let low = 0, high = song.barStarts.length - 1;
  while (low < high) { const mid = (low + high + 1) >> 1; if (song.barStarts[mid] <= beat + 1e-6) low = mid; else high = mid - 1; }
  return Math.min(low, song.bars - 1);
}

// How fast the song goes at one place, in beats a minute. A song that changes its
// speed on the way has a list of [beat, beats a minute].
export function bpmAt(song, beat) {
  return song.tempos?.findLast(([at]) => at <= beat + 1e-6)?.[1] ?? song.tempos?.[0][1] ?? song.bpm;
}

// How many seconds the song takes up to this beat.
export function secondsTo(song, beat) {
  const turns = (song.tempos || []).map(([at]) => at).filter((at) => at > 0 && at < beat);
  return [0, ...turns].reduce((sum, at, i) => sum + (((turns[i] ?? beat) - at) * 60) / bpmAt(song, at), 0);
}

// The speed most of the song goes at, and the list of changes when there are any.
export function tempoMap(changes, end) {
  const tempos = [];
  for (const [at, bpm] of [...changes].sort((a, b) => a[0] - b[0])) {
    const now = Math.round(Math.max(20, Math.min(320, bpm)));
    if (tempos.length && at - tempos.at(-1)[0] < 0.01) tempos.pop();
    if (at < end && tempos.at(-1)?.[1] !== now) tempos.push([Math.round(at * 1000) / 1000, now]);
  }
  if (!tempos.length) return { bpm: null };
  const share = new Map();
  tempos.forEach(([at, bpm], i) => share.set(bpm, (share.get(bpm) || 0) + (tempos[i + 1]?.[0] ?? end) - at));
  const bpm = [...share].sort((a, b) => b[1] - a[1])[0][0];
  return tempos.length > 1 ? { bpm, tempos } : { bpm };
}

// The same song made easier:
//   easy    the melody alone in the right hand, one bass note at a time in the left
//   medium  the same notes, meant for both hands together
//   full    as written, with chords and grace notes
export function atLevel(song, level) {
  song.notes.forEach((n, i) => { n.index = i; }); // the sheet finds them again at every level
  if (level === 'full') return song;
  const starts = new Map(), lowest = new Map(), bar = (n) => barOf(song, n.start);
  const plain = song.notes.filter((n) => !n.grace);
  for (const n of plain) {
    const key = `${n.hand}${n.start.toFixed(3)}`;
    starts.set(key, [...(starts.get(key) || []), n]);
    if (n.hand === 'L') lowest.set(bar(n), Math.min(lowest.get(bar(n)) ?? 999, n.pitch));
  }
  const leftHasChords = [...starts].some(([key, notes]) => key[0] === 'L' && notes.length > 1);
  const notes = [];
  for (const group of starts.values()) {
    if (group[0].hand === 'R') { notes.push(group.reduce((a, b) => (b.pitch > a.pitch ? b : a))); continue; }
    const bass = group.reduce((a, b) => (b.pitch < a.pitch ? b : a));
    // Of an "oom-pah" pattern only the "oom" stays.
    if (!leftHasChords || bass.pitch <= lowest.get(bar(bass)) + 7) notes.push(group.length > 1 ? { ...bass, finger: null } : bass);
  }
  return { ...song, notes: notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch) };
}

export const songById = (id) => SONGS.find((s) => s.id === id);

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SOLFEGE = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };

// How this song writes each of the twelve keys, so that names match its sheet music:
// A flat in Gnossienne, not G sharp.
export function spellingOf(song) {
  const seen = Array.from({ length: 12 }, () => new Map());
  let sharps = 0, flats = 0;
  for (const n of song?.notes ?? []) {
    if (!n.written) continue;
    const names = seen[n.pitch % 12];
    names.set(n.written, (names.get(n.written) || 0) + 1);
    if (n.written.includes('#')) sharps++;
    if (n.written.length > 1 && n.written.endsWith('b')) flats++;
  }
  const rest = flats > sharps ? FLAT : SHARP;
  return seen.map((names, i) => [...names].sort((a, b) => b[1] - a[1])[0]?.[0] || rest[i]);
}

export function noteName(pitch, style = 'letters', spelling = SHARP) {
  const written = spelling[((pitch % 12) + 12) % 12], letter = written[0];
  const sign = written.slice(1).replaceAll('#', '♯').replaceAll('b', '♭');
  return (style === 'solfege' ? SOLFEGE[letter] : letter) + sign;
}
export const isBlack = (pitch) => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
