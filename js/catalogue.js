// The songs that come with the app but are only fetched when somebody opens one.

import { suggestFingers } from './score/song.js';

const HOME = new URL('../library/', import.meta.url), PREFIX = 'lib-';
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export const catalogue = {
  entries: [], loaded: new Map(),
  async load() {
    const rows = await (await fetch(new URL('index.json', HOME))).json();
    this.entries = rows.map(([id, title, by, also, level, bars, left, tags = '']) => ({ print: tags.includes('s'), id: PREFIX + id, title, by, also, level, bars, left: Boolean(left), christmas: tags.includes('x'), known: tags.includes('k') }));
  },
  entry(id) { return this.entries.find((e) => e.id === id); },
  find(id) { return this.loaded.get(id); },
  async score(id) { const { unpack } = await import('./score/printed.js'), answer = await fetch(new URL(`sheets/${id.replace(PREFIX, '')}.json`, HOME)); if (!answer.ok) throw new Error(`No sheet: ${id}`); return unpack(await answer.json()); },
  async open(id) {
    if (this.loaded.has(id)) return this.loaded.get(id);
    const entry = this.entry(id), answer = await fetch(new URL(`${id.slice(PREFIX.length)}.json`, HOME));
    if (!entry || !answer.ok) throw new Error(`No such song: ${id}`);
    const song = toSong(entry, await answer.json());
    this.loaded.set(id, song);
    return song;
  },
};

export function toSong(entry, piece) {
  const notes = piece.notes.map(([pitch, start, dur, hand, written, finger, grace]) => ({ pitch, start, dur, hand, written, finger: finger || null, ...(grace ? { grace: true } : {}) }));
  const printed = notes.map((n) => n.finger);
  suggestFingers(notes);
  notes.forEach((n, i) => { n.finger = printed[i] ?? n.finger; });
  const { from, who, licence, url, simple } = piece.credit;
  return {
    id: entry.id, print: entry.print, title: entry.title, by: entry.by, level: entry.level, bpm: piece.bpm, tempos: piece.tempos, beatsPerBar: piece.beats, bars: piece.starts.length - 1, barStarts: piece.starts,
    hasLeft: notes.some((n) => n.hand === 'L'), start: entry.left ? 'easy' : 'full', notes, ...(piece.force ? { force: piece.force } : {}),
    credit: [
      piece.unchecked ? 'Notes not checked yet: some places look odd for one hand, so trust your ear.' : '',
      piece.repeats ? 'Repeat signs are not followed. Each part plays once.' : '',
      piece.guessedBpm === 'recorded' ? 'The source gives no speed, so 100% is a typical speed on recordings.' : piece.guessedBpm ? 'The source gives no speed, so 100% is only my suggestion.' : '',
      piece.guessedHands ? 'The source does not say which hand plays what, so the hands are my best guess.' : '',
      simple ? 'A simple version: the voice line over the bass, both from the score for voice and piano.' : '',
      `Notes from <a href="${escape(url)}" target="_blank" rel="noopener">${from === 'PDMX' ? 'MuseScore, through the PDMX collection' : 'the Mutopia Project'}</a>${who ? `, typed by ${escape(who)}` : ''}. ${escape(licence)}.`,
    ].filter(Boolean).join(' '),
  };
}
