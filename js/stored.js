// The large parts of the app that were downloaded once and stay on this phone: how big they are, and how to delete them.
// Both readers use the same runtime (photo/ort/), which is kept with the picture reader's files.

const PHOTO = 'piano-photo-1', RECORD = 'piano-record-1';
const isShared = (url) => url.includes('/photo/ort/');

async function files(name) {
  if (!globalThis.caches || !await caches.has(name)) return [];
  const store = await caches.open(name);
  return Promise.all((await store.keys()).map(async (request) => ({ url: request.url, size: Number((await store.match(request))?.headers.get('Content-Length')) || 0 })));
}

export async function stored() {
  const photo = await files(PHOTO), record = await files(RECORD), shared = photo.filter((f) => isShared(f.url)), own = photo.filter((f) => !isShared(f.url)), out = [], sum = (list) => list.reduce((s, f) => s + f.size, 0);
  if (own.length) out.push({ id: 'photo', name: 'Reading photos and scans', size: sum(own) + sum(shared) });
  if (record.length || (shared.length && !own.length)) out.push({ id: 'record', name: 'Listening to recordings', size: sum(record) + (own.length ? 0 : sum(shared)) });
  return out;
}

export async function forget(id) {
  const photo = await files(PHOTO), others = id === 'photo' ? (await files(RECORD)).length : photo.some((f) => !isShared(f.url));
  if (id === 'record') await caches.delete(RECORD);
  if (!photo.length) return;
  const store = await caches.open(PHOTO);
  for (const f of photo) if (isShared(f.url) ? !others : id === 'photo') await store.delete(f.url);
}
