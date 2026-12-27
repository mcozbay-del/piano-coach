// Runs the networks. reader.py asks for them through py.js and sleeps until the answer is in the shared memory.
import * as ort from './ort/ort.wasm.min.mjs';

const GROUPS = { segnet: 1, staff_pieces: 2, staff_relations: 2, numbers: 3, encoder: 3, decoder: 3, title_find: 4, title_read: 4 };
const sessions = new Map(), kept = new Map();
let state, room, handles = 0, line = 0;

async function open(model) {
  if (sessions.has(model)) return sessions.get(model);
  // Only the networks of one stage are in memory at a time.
  for (const [name, s] of sessions) if (GROUPS[name] !== GROUPS[model]) { sessions.delete(name); await s.release(); }
  postMessage({ stage: model });
  const answer = await fetch(new URL(`models/${model}.onnx`, import.meta.url));
  if (!answer.ok) throw new Error(`${model}: ${answer.status}`);
  const session = await ort.InferenceSession.create(new Uint8Array(await answer.arrayBuffer()), { enableCpuMemArena: false });
  sessions.set(model, session);
  return session;
}

const TYPES = { float32: Float32Array, int64: BigInt64Array };
async function run({ model, inputs, outputs, keep, drop }) {
  for (const h of drop) { kept.get(h)?.dispose(); kept.delete(h); }
  const session = await open(model), feeds = {};
  let at = 0;
  for (const i of inputs) {
    if (i.handle !== undefined) { feeds[i.name] = kept.get(i.handle); continue; }
    const size = i.shape.reduce((a, b) => a * b, 1), Kind = TYPES[i.type], bytes = size * Kind.BYTES_PER_ELEMENT;
    feeds[i.name] = new ort.Tensor(i.type, new Kind(new Uint8Array(room, at, bytes).slice().buffer), i.shape);
    at += Math.ceil(bytes / 8) * 8;
  }
  if (model === 'encoder') postMessage({ line: ++line });
  const found = await session.run(feeds, outputs || session.outputNames), heads = [], parts = [];
  for (const name of outputs || session.outputNames) {
    const t = found[name];
    if (name.startsWith(keep)) { kept.set(++handles, t); heads.push({ handle: handles }); continue; }
    heads.push({ type: t.type, shape: t.dims });
    parts.push(new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength));
  }
  return [heads, parts];
}

onmessage = async ({ data }) => {
  if (data.start) {
    state = new Int32Array(data.state); room = data.room;
    ort.env.wasm.wasmPaths = new URL('ort/', import.meta.url).href;
    ort.env.wasm.numThreads = data.threads;
    data.port.onmessage = answer;
    postMessage({ ready: true });
  }
};

async function answer({ data }) {
  let heads, parts = [], failed = 0;
  try {
    const what = JSON.parse(data);
    [heads, parts] = what.do === 'names' ? [{ inputs: (await open(what.model)).inputNames }, []] : await run(what);
  } catch (e) { heads = String(e?.message || e); failed = 1; }
  // First the description, then the numbers, each starting at a multiple of eight.
  const text = new TextEncoder().encode(JSON.stringify(heads)), all = new Uint8Array(room);
  let at = 0;
  const sizes = [text, ...parts].map((p) => { all.set(p, at); const from = at; at += Math.ceil(p.length / 8) * 8; return [from, p.length]; });
  sizes.flat().forEach((v, i) => { state[3 + i] = v; });
  state[1] = failed; state[2] = sizes.length;
  Atomics.store(state, 0, 1);
  Atomics.notify(state, 0);
}
