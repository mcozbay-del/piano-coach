// All of the player's own songs in one file, and back again. The file is a line of text, a list of the songs in JSON,
// and then the files they were made from (PDF, picture or recording), one after the other.

const MARK = 'PIANO COACH SONGS 1\n';
const KINDS = ['PDF', 'MIDI', 'MusicXML', 'picture', 'recording'];

export const isBackup = (bytes) => String.fromCharCode(...bytes.subarray(0, MARK.length)) === MARK;

// songs: the songs. fileOf: gives the bytes a song was made from, or nothing.
export async function pack(songs, progress, fileOf) {
  const parts = [], list = [];
  for (const song of songs) {
    const file = await fileOf(song.id);
    list.push({ song, progress: progress[song.id] || null, size: file?.length || 0 });
    if (file?.length) parts.push(file);
  }
  return new Blob([MARK, `${JSON.stringify(list)}\n`, ...parts], { type: 'application/octet-stream' });
}

// Throws when the file is cut short or not what it says.
export function unpack(bytes) {
  const end = bytes.indexOf(10, MARK.length);
  if (!isBackup(bytes) || end < 0) throw new Error('not a backup');
  const list = JSON.parse(new TextDecoder().decode(bytes.subarray(MARK.length, end)));
  let at = end + 1;
  return list.map(({ song, progress, size }) => {
    const file = size ? bytes.slice(at, at += size) : null;
    if (at > bytes.length) throw new Error('cut short');
    return { song: safe(song), progress: scores(progress), file };
  });
}

// A file from outside may hold anything. What ends up in the page or in a sum is checked.
const number = (v) => typeof v === 'number' && Number.isFinite(v);
function safe(song) {
  const ok = song && /^own-[\w-]{1,60}$/.test(song.id) && KINDS.includes(song.kind || 'PDF') && number(song.bpm) && number(song.beatsPerBar) && Number.isInteger(song.bars) && song.bars > 0
    && Array.isArray(song.barStarts) && song.barStarts.length === song.bars + 1 && song.barStarts.every(number)
    && Array.isArray(song.notes) && song.notes.length && song.notes.every((n) => Number.isInteger(n.pitch) && n.pitch > 0 && n.pitch < 128 && number(n.start) && number(n.dur) && (n.hand === 'L' || n.hand === 'R'));
  if (!ok) throw new Error('not a song');
  const clean = (v) => (typeof v === 'string' ? v.replace(/[<>&"]/g, '') : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);
  const { credit, ...rest } = song; // own songs have none, and it is shown as it is
  return { ...clean(rest), title: String(song.title).slice(0, 200), own: true };
}
const scores = (p) => (p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).filter(([k, v]) => /^[\w-]+$/.test(k) && number(v?.best) && number(v?.last)).map(([k, { best, last }]) => [k, { best, last }])) : null);

const print = (s) => JSON.stringify([s.title, s.barStarts, s.notes.map((n) => [n.pitch, n.start, n.dur, n.hand])]);

// What to do with each song of a backup: 'new', 'newer' (the backup has later corrections), or 'same' (nothing).
export function compare(entries, songs) {
  const here = new Map(songs.map((s) => [s.id, s])), prints = new Set(songs.map(print));
  return entries.map((entry) => {
    const mine = here.get(entry.song.id), same = prints.has(print(entry.song));
    prints.add(print(entry.song));
    return { ...entry, what: mine ? ((entry.song.changed || 0) > (mine.changed || 0) ? 'newer' : 'same') : same ? 'same' : 'new' };
  });
}
