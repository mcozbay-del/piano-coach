// Runs homr, which is written in Python, with Pyodide. The networks run in net.js.
import { loadPyodide } from './runtime/pyodide.mjs';

const state = new Int32Array(new SharedArrayBuffer(4 * 128)), room = new SharedArrayBuffer(12e6);
let port;
postMessage({ shared: { state: state.buffer, room } });

// Waits for the network worker. This is why the page needs shared memory.
globalThis.tell = (lines) => postMessage({ lines });
globalThis.ask = (what, buffers) => {
  const all = new Uint8Array(room);
  let at = 0;
  for (const b of buffers) { const bytes = b.toJs ? b.toJs() : b; all.set(bytes, at); at += Math.ceil(bytes.length / 8) * 8; b.destroy?.(); }
  Atomics.store(state, 0, 0);
  port.postMessage(what);
  Atomics.wait(state, 0, 0);
  const parts = Array.from({ length: state[2] }, (_, i) => all.slice(state[3 + 2 * i], state[3 + 2 * i] + state[4 + 2 * i]));
  parts[0] = new TextDecoder().decode(parts[0]);
  if (state[1]) throw new Error(parts[0]);
  return parts;
};

const here = (path) => new URL(path, import.meta.url).href;
onmessage = async ({ data }) => {
  if (data.port) { port = data.port; return; }
  try {
    postMessage({ stage: 'python' });
    const python = await loadPyodide({ indexURL: here('runtime/'), stdout: () => {}, stderr: (line) => postMessage({ log: line }) });
    await python.loadPackage(['numpy', 'opencv-python', 'pillow'], { messageCallback: () => {} });
    python.unpackArchive(await (await fetch(here('homr.zip'))).arrayBuffer(), 'zip', { extractDir: '/lib/reader' });
    for (const name of ['reader.py', 'watch.py', 'title.py', 'letters.txt']) python.FS.writeFile(`/lib/reader/${name}`, await (await fetch(here(name))).text());
    // homr looks whether the file is there; the network itself lives in the other worker.
    python.FS.mkdirTree('/lib/reader/homr/number_recognition');
    python.FS.writeFile('/lib/reader/homr/number_recognition/numbers_v1.onnx', '');
    python.runPython("import sys; sys.path.insert(0, '/lib/reader')");
    python.FS.writeFile('/tmp/page.jpg', data.image);
    const found = python.runPython("import reader; reader.read('/tmp/page.jpg')");
    postMessage({ done: found });
  } catch (e) { postMessage({ failed: String(e?.message || e) }); }
};
