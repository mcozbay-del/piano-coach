// All of the player's own songs in one file, and back again. The file is a line of text, a list of the songs in JSON,
// and then the files they were made from (PDF, picture or recording), one after the other.

// The second kind also holds the scores of the app's own songs, under the first line.
const MARK = 'PIANO COACH SONGS 1\n', WITH_SCORES = 'PIANO COACH SONGS 2\n';
const KINDS = ['PDF', 'MIDI', 'MusicXML', 'picture', 'recording'];

export const isBackup = (bytes) => [MARK, WITH_SCORES].includes(markOf(bytes));
const markOf = (bytes) => String.fromCharCode(...bytes.subarray(0, MARK.length));

// songs: the songs. fileOf: gives the bytes a song was made from, or nothing.
export async function pack(songs, progress, fileOf) {
  const parts = [], list = [];
  for (const song of songs) {
    const file = await fileOf(song.id);
    list.push({ song, progress: progress[song.id] || null, size: file?.length || 0 });
    if (file?.length) parts.push(file);
  }
  const others = Object.fromEntries(Object.entries(progress).filter(([id]) => !songs.some((s) => s.id === id)));
  return new Blob([WITH_SCORES, `${JSON.stringify({ songs: list, scores: others })}\n`, ...parts], { type: 'application/octet-stream' });
}

function listOf(bytes) {
  const end = bytes.indexOf(10, MARK.length);
  if (!isBackup(bytes) || end < 0) throw new Error('not a backup');
  const list = JSON.parse(new TextDecoder().decode(bytes.subarray(MARK.length, end)));
  return { end, list: markOf(bytes) === MARK ? { songs: list } : list };
}

// The scores of the app's own songs: song -> way of playing -> best and last.
export const otherScores = (bytes) => Object.fromEntries(Object.entries(listOf(bytes).list.scores || {}).filter(([id]) => /^[a-z0-9][\w-]{0,79}$/i.test(id)).map(([id, p]) => [id, scores(p)]).filter(([, p]) => p));

// Throws when the file is cut short or not what it says.
export function unpack(bytes) {
  const { end, list: { songs: list } } = listOf(bytes);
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
