// Keeps the app working without internet. Fresh files win whenever there is a
// connection; the saved copy is only the fallback.
const CACHE = 'piano-coach-v46';
const SAMPLES = ['C', 'Ds', 'Fs', 'A'].flatMap((n) => [1, 2, 3, 4, 5, 6].map((o) => `samples/${n}${o}.mp3`));
const FILES = [
  './', 'css/app.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/engine.js', 'js/input.js', 'js/mic-worklet.js', 'js/pitch.js', 'js/verify.js', 'js/songs.js', 'js/sound.js', 'js/stage.js', 'js/player.js', 'js/force.js', 'js/cards.js', 'js/icons.js', 'js/first.js', 'js/allow.js', 'js/cable.js', 'js/sheet.js', 'js/check.js', 'fonts/notes.woff2', 'library/sheets/gnossienne.json', 'js/covers.js', 'js/library.js', 'js/review.js', 'js/report.js', 'js/soundfile.js', 'js/backup.js', 'js/stored.js', 'js/tune.js', 'record/draft.js',
  // The two pages for pictures and recordings, so that they can say what is missing when there is no internet.
  'record/', 'record/page.js', 'record/beats.js', 'record/decode.js', 'record/check.js', 'record/net.js', 'record/files.json', 'photo/', 'photo/page.js', 'photo/read.js', 'photo/net.js', 'photo/py.js', 'photo/reader.py', 'photo/watch.py', 'photo/title.py', 'photo/letters.txt', 'photo/files.json',
  'js/catalogue.js', 'js/search.js', 'js/words.js', 'js/dutch.js', 'library/index.json',
  'js/score/extract.js', 'js/score/fail.js', 'js/score/fix.js', 'js/score/hands.js', 'js/score/hands-net.js', 'js/score/midi.js', 'js/score/musicxml.js', 'js/score/known.js', 'js/score/load.js', 'js/score/read.js', 'js/score/picture.js', 'js/score/printed.js', 'js/score/page.js', 'js/score/shapes.js', 'js/score/song.js', 'js/score/staff.js',
  ...SAMPLES,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('piano-coach-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The picture reader and the recording listener share memory between their workers, which browsers allow only on a page with these headers.
  const reader = ['photo/', 'record/'].some((d) => url.pathname.startsWith(new URL(d, registration.scope).pathname)) && !url.pathname.endsWith('/draft.js');
  const alone = (r) => {
    if (!reader || !r.ok) return r;
    const headers = new Headers(r.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin'); headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
  };
  const saved = () => caches.match(e.request, { ignoreSearch: true });
  const fresh = () => fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  });
  // The large files of these two are stored by their own pages, in a store that updates leave alone.
  if (reader && /\/(models|ort|runtime)\/|\.zip$/.test(url.pathname)) { e.respondWith(saved().then((r) => r || fetch(e.request)).then(alone)); return; }
  // The recordings and the PDF library never change. The library is kept once it was used.
  if (/\/(samples|vendor)\//.test(url.pathname)) e.respondWith(saved().then((r) => r || fresh()));
  else e.respondWith(fresh().catch(() => saved().then((r) => r || Response.error())).then(alone));
});
