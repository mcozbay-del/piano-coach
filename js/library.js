// The player's own songs, kept in this browser and nowhere else.

const wrap = (request) => new Promise((ok, fail) => { request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
let opening = null;
const open = () => (opening ??= new Promise((ok, fail) => {
  const request = indexedDB.open('piano-coach', 1);
  request.onupgradeneeded = () => { request.result.createObjectStore('songs', { keyPath: 'id' }); request.result.createObjectStore('files'); };
  request.onsuccess = () => ok(request.result);
  request.onerror = () => { opening = null; fail(request.error); };
}));
async function run(mode, work) {
  const tx = (await open()).transaction(['songs', 'files'], mode);
  const done = new Promise((ok, fail) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => fail(tx.error); });
  const result = await work(tx.objectStore('songs'), tx.objectStore('files'));
  await done;
  return result;
}

export const library = {
  songs: [],
  find(id) { return this.songs.find((s) => s.id === id); },
  async load() {
    try { this.songs = await run('readonly', (songs) => wrap(songs.getAll())); } catch { this.songs = []; } // private mode
    this.songs.sort((a, b) => b.added - a.added);
  },
  // Returns false when the browser would not keep it.
  async save(song, bytes = null) {
    const at = this.songs.findIndex((s) => s.id === song.id);
    if (at < 0) this.songs.unshift(song); else this.songs[at] = song;
    try {
      await run('readwrite', (songs, files) => { songs.put(song); if (bytes) files.put(bytes, song.id); });
      navigator.storage?.persist?.().catch(() => {});
      return true;
    } catch { return false; }
  },
  file: (id) => run('readonly', (_, files) => wrap(files.get(id))).catch(() => null),
  // A picture on its way to the picture reader, which is a page of its own.
  hand: (what) => run('readwrite', (_, files) => { files.put(what, 'picture'); }),
  handed: () => run('readonly', (_, files) => wrap(files.get('picture'))).catch(() => null),
  drop: () => run('readwrite', (_, files) => { files.delete('picture'); }).catch(() => {}),
  async remove(id) {
    this.songs = this.songs.filter((s) => s.id !== id);
    await run('readwrite', (songs, files) => { songs.delete(id); files.delete(id); }).catch(() => {});
  },
};
