// Draws what the app read in one bar as notes on staves, to lay under the picture of the page: a note in the
// wrong octave has the right name, and only its place on the lines gives it away.

const LETTERS = 'CDEFGAB', WHITE = [0, 2, 4, 5, 7, 9, 11];
const SHARP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6], FLAT = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

// The white key a note is written on, counted from the bottom, and its sign: 1 sharp, -1 flat, 0 none.
export function writtenOn(note, flats = false) {
  const sounds = note.pitch - 12 * (note.ottava || 0);
  let letter = note.written ? LETTERS.indexOf(note.written[0]) : (flats ? FLAT : SHARP)[sounds % 12], sign = note.written ? (note.written.match(/#/g)?.length || 0) - (note.written.match(/b/g)?.length || 0) : sounds % 12 - WHITE[letter];
  return { white: (Math.round((sounds - sign - WHITE[letter]) / 12) - 1) * 7 + letter, letter, sign };
}

const SIGNS = { '-2': '♭♭', '-1': '♭', 0: '♮', 1: '♯', 2: '𝄪' };

// notes: of this bar, each with .at, its distance from the left in pixels. staves: as the reader measured them.
export function staffDrawing(notes, staves, width) {
  const gap = 8, parts = [];
  let y = 0;
  for (const staff of staves) {
    const flats = staff.key.some((k) => k < 0), mine = notes.filter((n) => n.hand === staff.hand).map((n) => ({ n, ...writtenOn(n, flats) }));
    const steps = mine.map((m) => m.white - (m.n.clef ?? staff.clef)), over = Math.max(2, ...steps.map((s) => s - 8 + 2)), under = Math.max(2, ...steps.map((s) => 2 - s));
    const eighth = mine.some((m) => m.n.ottava), bottom = y + (eighth ? 20 : 0) + (over * gap) / 2 + 4 * gap, line = (at, x0, x1) => `<line x1="${x0}" x2="${x1}" y1="${at}" y2="${at}"/>`;
    parts.push(`<g stroke="#777" stroke-width="1">${[0, 1, 2, 3, 4].map((k) => line(bottom - k * gap, 0, width)).join('')}</g>`);
    if (eighth) parts.push(`<text x="4" y="${y + 16}" font-size="17" font-weight="700" font-style="italic" fill="#a3006d">8v${mine.find((m) => m.n.ottava).n.ottava > 0 ? 'a' : 'b'}</text><line x1="40" x2="${width - 2}" y1="${y + 11}" y2="${y + 11}" stroke="#a3006d" stroke-width="2" stroke-dasharray="6 5"/>`);
    const signs = new Map();
    for (const [i, m] of mine.entries()) {
      const at = bottom - (steps[i] * gap) / 2, x = m.n.at, colour = staff.hand === 'R' ? '#1668b8' : '#b35f00', ledger = [];
      for (let k = -2; k >= steps[i]; k -= 2) ledger.push(line(bottom - (k * gap) / 2, x - 9, x + 9));
      for (let k = 10; k <= steps[i]; k += 2) ledger.push(line(bottom - (k * gap) / 2, x - 9, x + 9));
      if (ledger.length) parts.push(`<g stroke="#777" stroke-width="1">${ledger.join('')}</g>`);
      parts.push(`<ellipse cx="${x}" cy="${at}" rx="5.2" ry="3.9" transform="rotate(-18 ${x} ${at})" fill="${m.n.dur >= 2 ? '#fff' : colour}" stroke="${colour}" stroke-width="1.8"/>`);
      if ((signs.get(m.white) ?? staff.key[m.letter]) !== m.sign) parts.push(`<text x="${x - 8}" y="${at + 5}" text-anchor="end" font-size="15" fill="#333">${SIGNS[m.sign] ?? ''}</text>`);
      signs.set(m.white, m.sign);
    }
    y = bottom + (under * gap) / 2 + 4;
  }
  return parts.length ? `<svg width="${width}" height="${y}" viewBox="0 0 ${width} ${y}" aria-hidden="true">${parts.join('')}</svg>` : '';
}
