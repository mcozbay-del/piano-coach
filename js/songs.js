// The built-in pieces, all in the public domain, in short easy arrangements.
//
// Notation: notes are separated by spaces, bars by "|".
//   E4      one note            C3+E3+G3  a chord
//   E4/2    lasts two beats (the length carries on to the following notes)
//   E4~3    play with finger 3  r         rest

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitchOf(name) {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
}

export function parsePart(text, hand, beatsPerBar) {
  const notes = [];
  let length = 1;
  text.trim().split('|').forEach((bar, index) => {
    let at = index * beatsPerBar;
    for (const token of bar.trim().split(/\s+/).filter(Boolean)) {
      const [body, len] = token.split('/');
      if (len) length = Number(len);
      const [names, finger] = body.split('~');
      if (names !== 'r') {
        for (const name of names.split('+')) {
          notes.push({ pitch: pitchOf(name), start: at, dur: length, hand, finger: finger ? Number(finger) : null });
        }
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

const source = [
  {
    id: 'first-five', title: 'First five keys', by: 'Warm-up', level: 1, bpm: 72, beats: 4,
    about: 'One finger per key. The best place to start.',
    right: 'C4~1/1 D4~2 E4~3 F4~4 | G4~5/2 G4/2 | G4~5/1 F4~4 E4~3 D4~2 | C4~1/2 C4/2 | C4~1/1 E4~3 D4~2 F4~4 | E4~3 G4~5 E4~3/2 | G4~5/1 E4~3 D4~2 D4 | C4~1/4',
  },
  {
    id: 'ode', title: 'Ode to Joy', by: 'Beethoven', level: 1, bpm: 92, beats: 4,
    about: 'The whole tune sits under five fingers.',
    right: 'E4~3/1 E4 F4~4 G4~5 | G4 F4~4 E4~3 D4~2 | C4~1 C4 D4~2 E4~3 | E4/1.5 D4~2/.5 D4/2 |'
      + 'E4~3/1 E4 F4~4 G4~5 | G4 F4~4 E4~3 D4~2 | C4~1 C4 D4~2 E4~3 | D4~2/1.5 C4~1/.5 C4/2',
    left: 'C3~5/4 | G3~1 | C3~5 | G3~1 | C3~5 | G3~1 | C3~5 | G3~1/2 C3~5',
  },
  {
    id: 'twinkle', title: 'Twinkle, Twinkle, Little Star', by: 'Traditional', level: 1, bpm: 88, beats: 4,
    about: 'Repeated notes and one stretch to the A.',
    right: `${twinkleA} | ${twinkleB} | ${twinkleB} | ${twinkleA}`,
    left: 'C3~5/4 | F3~2/2 C3~5 | F3~2 C3~5 | G3~1 C3~5 | C3~5 F3~2 | C3~5 G3~1 | C3~5 F3~2 | C3~5 G3~1 |'
      + 'C3~5/4 | F3~2/2 C3~5 | F3~2 C3~5 | G3~1 C3~5',
  },
  {
    id: 'jingle', title: 'Jingle Bells', by: 'J. L. Pierpont', level: 2, bpm: 108, beats: 4,
    about: 'The chorus. Simple chords for the left hand.',
    right: `${jingle} E4~3/1 D4~2 D4 E4~3 | D4~2/2 G4~5 | ${jingle} G4~5/1 G4 F4~4 D4~2 | C4~1/4`,
    left: 'C3+E3+G3/4 | C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+F3+A3 | C3+E3+G3 | D3+F#3+A3 | G3+B3 |'
      + 'C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+E3+G3 | C3+F3+A3 | C3+E3+G3 | G3+B3 | C3+E3+G3',
  },
  {
    id: 'silent', title: 'Silent Night', by: 'F. X. Gruber', level: 2, bpm: 84, beats: 3,
    about: 'Slow and singing, with wider reaches.',
    right: `${silentC} | ${silentC} | D5~5/2 D5/1 | B4~3/3 | C5~4/2 C5/1 | G4~1/3 |`
      + `A4~2/2 A4/1 | C5~4/1.5 B4~3/.5 A4~2/1 | ${silentC} | A4~2/2 A4/1 | C5~4/1.5 B4~3/.5 A4~2/1 | ${silentC} |`
      + 'D5~4/2 D5/1 | F5~5/1.5 D5~4/.5 B4~2/1 | C5~3/3 | E5~5/3 | C5~4/1 G4~2 E4~1 | G4~4/1.5 F4~3/.5 D4~1/1 | C4~1/3 | C4~1/3',
    left: 'C3~5/3 | G3~1 | C3~5 | G3~1 | G2~5 | G3~1 | C3~5 | G3~1 | F3~2 | F3 | C3~5 | G3~1 | F3~2 | F3 | C3~5 | G3~1 |'
      + 'G2~5 | G3~1 | C3~5 | C3 | C3~5 | G2~5 | C3~2 | C3~2',
  },
  {
    id: 'minuet', title: 'Minuet in G', by: 'C. Petzold', level: 3, bpm: 104, beats: 3,
    about: 'Both hands have a melody. First half of the piece.',
    right: 'D5~5/1 G4~1/.5 A4~2 B4~3 C5~4 | D5~5/1 G4~1 G4 | E5~3/1 C5~1/.5 D5~2 E5~3 F#5~4 | G5~5/1 G4~1 G4 |'
      + 'C5~4/1 D5~5/.5 C5~4 B4~3 A4~2 | B4~3/1 C5~4/.5 B4~3 A4~2 G4~1 | F#4~2/1 G4~1/.5 A4~2 B4~3 G4~1 | A4~2/3 |'
      + 'D5~5/1 G4~1/.5 A4~2 B4~3 C5~4 | D5~5/1 G4~1 G4 | E5~3/1 C5~1/.5 D5~2 E5~3 F#5~4 | G5~5/1 G4~1 G4 |'
      + 'C5~4/1 D5~5/.5 C5~4 B4~3 A4~2 | B4~3/1 C5~4/.5 B4~3 A4~2 G4~1 | A4~2/1 B4~3/.5 A4~2 G4~1 F#4~2 | G4~1/3',
    left: 'G3+B3/2 A3~2/1 | B3~1/3 | C4~1 | B3~2 | A3~3 | G3~4 | D4~1/1 B3~2 G3~4 | D4~1/1 D3~5/.5 C4~1 B3~2 A3~3 |'
      + 'B3~2/2 A3~3/1 | G3~4 B3~2 G3~4 | C4~1/3 | B3~2/1 C4~1/.5 B3~2 A3~3 G3~4 | A3~2/2 F#3~4/1 | G3~3/2 B3~1/1 | C4~1 D4~1 D3~5 | G3~2/2 G2~5/1',
  },
  {
    id: 'elise', title: 'Für Elise', by: 'Beethoven', level: 3, bpm: 60, beats: 1.5,
    about: 'The famous opening, passed between the hands.',
    right: 'r/1 E5~5/.25 D#5~4 | E5~5 D#5~4 E5~5 B4~2 D5~4 C5~3 | A4~1/.5 r/.25 C4~1 E4~2 A4~5 | B4~5/.5 r/.25 E4~1 G#4~2 B4~4 |'
      + 'C5~5/.5 r/.25 E4~1 E5~5 D#5~4 | E5~5 D#5~4 E5~5 B4~2 D5~4 C5~3 | A4~1/.5 r/.25 C4~1 E4~2 A4~5 | B4~5/.5 r/.25 E4~2 C5~5 B4~4 | A4~3/1.5',
    left: 'r/1.5 | r/1.5 | A2~5/.25 E3~2 A3~1 r/.75 | E2~5/.25 E3~2 G#3~1 r/.75 | A2~5/.25 E3~2 A3~1 r/.75 | r/1.5 |'
      + 'A2~5/.25 E3~2 A3~1 r/.75 | E2~5/.25 E3~2 G#3~1 r/.75 | A2~5/.25 E3~2 A3~1 r/.75',
  },
  {
    id: 'prelude', title: 'Prelude in C, opening', by: 'J. S. Bach', level: 3, bpm: 60, beats: 4,
    about: 'One broken chord per bar. Learn the shape, then let it flow.',
    right: `${preludeRight} | D4+G4+B4/4`,
    left: `${preludeLeft} | G3~5/4`,
  },
];

export const SONGS = source.map(({ right, left, beats, ...rest }) => {
  const notes = [...parsePart(right, 'R', beats), ...(left ? parsePart(left, 'L', beats) : [])]
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { ...rest, beatsPerBar: beats, bars: right.split('|').length, notes, hasLeft: Boolean(left) };
});

export const songById = (id) => SONGS.find((s) => s.id === id);

const LETTERS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const SOLFEGE = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];
export function noteName(pitch, style = 'letters') {
  return (style === 'solfege' ? SOLFEGE : LETTERS)[((pitch % 12) + 12) % 12];
}
export const isBlack = (pitch) => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
