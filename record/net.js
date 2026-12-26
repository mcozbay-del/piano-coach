// Runs the networks apart from the page, so that the page stays alive.
import * as ort from '../photo/ort/ort.wasm.min.mjs';
import { RATE, hear, prepare } from './decode.js';
import { LOW, PIANO, SURE, anyNotes, pianoShare } from './check.js';

const here = (path) => new URL(path, import.meta.url).href;
const bytes = async (path) => { const r = await fetch(here(path)); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.arrayBuffer(); };
const CHECK = 3; // pieces heard before asking whether this is a piano alone

onmessage = async ({ data: { sound, low, threads, anyway } }) => {
  try {
    ort.env.wasm.wasmPaths = here('../photo/ort/');
    ort.env.wasm.numThreads = threads;
    const tables = prepare(new Float32Array(await bytes('models/filters.f32')), new Float32Array(await bytes('models/windows.f32')));
    const open = async (name) => ort.InferenceSession.create(new Uint8Array(await bytes(`models/${name}.onnx`)), { enableCpuMemArena: false });
    const run = async (session, { data, shape }) => {
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, shape) }), kept = {};
      for (const [name, t] of Object.entries(out)) { kept[name] = t.data; t.dispose?.(); }
      return kept;
    };
    const [piano, score, heads] = [await open('piano'), await open('score'), await open('heads')];
    const alone = async (notes, seconds) => {
      const any = await open('any'), found = await anyNotes(low.subarray(0, Math.floor(seconds * LOW)), async (cut) => { const o = await run(any, { data: cut, shape: [1, cut.length, 1] }); return { note: o[any.outputNames.find((n) => n.endsWith(':1'))], onset: o[any.outputNames.find((n) => n.endsWith(':2'))] }; });
      await any.release();
      return pianoShare(found, notes.filter((n) => n.start < seconds), low);
    };
    let other = false, mixed = Boolean(anyway);
    const notes = await hear(sound, tables, { piano: async (x) => (await run(piano, x)).ctx, score: (x) => run(score, x), heads: (x) => run(heads, x) }, async (part, parts, soFar) => {
      postMessage({ part, parts });
      if (anyway || part !== Math.min(CHECK, parts)) return true;
      const share = await alone(soFar(), Math.min(sound.length / RATE, part * 14 - 2));
      postMessage({ share });
      other = share != null && share < PIANO;
      mixed = share != null && share < SURE;
      return !other;
    });
    postMessage(other ? { other } : { notes, mixed });
  } catch (e) { postMessage({ failed: String(e?.message || e) }); }
};
