// Reads a picture of a page: starts the two workers, passes the picture on and gives back what was found (see watch.py).

export const canRead = () => typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated;

export function readPicture(image, { careful = false } = {}, onStage = () => {}) {
  const python = new Worker(new URL('py.js', import.meta.url), { type: 'module' }), net = new Worker(new URL('net.js', import.meta.url), { type: 'module' });
  const stop = () => { python.terminate(); net.terminate(); };
  const done = new Promise((yes, no) => {
    net.onerror = python.onerror = (e) => no(new Error(e.message || 'worker'));
    net.onmessage = ({ data }) => { if (data.stage) onStage(data.stage); if (data.line) onStage('line', data.line); if (data.ready) python.postMessage({ image }); };
    python.onmessage = ({ data }) => {
      if (data.shared) {
        const line = new MessageChannel();
        python.postMessage({ port: line.port1 }, [line.port1]);
        net.postMessage({ start: true, ...data.shared, port: line.port2, threads: careful ? 1 : Math.min(4, navigator.hardwareConcurrency || 1) }, [line.port2]);
      }
      if (data.stage) onStage(data.stage);
      if (data.lines) onStage('lines', data.lines);
      if (data.log) onStage('log', data.log);
      if (data.done) yes(data.done);
      if (data.failed) no(new Error(data.failed));
    };
  });
  done.finally(stop).catch(() => {});
  return { done, stop };
}
