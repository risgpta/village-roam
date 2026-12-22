// A baking worker: builds the world once, then works through its list of bands of rows, posting each back as
// it is finished. The list is posted to it the moment it's made (before the page's thread gets busy building
// the world, which would hold up any later message). The prebaked heights (see bakecodec.js) are fetched by
// the first worker, while the world is still being built, and handed on to the others through their ports;
// with them only the cheap part of each bake is left to do. Without them (no file, or it wouldn't load) every
// height is worked out here, as before.
import { fetchPrebaked, gunzip, decodePrebaked } from './bakecodec.js';

let started = false, noPre = null;
const warn = (err) => { console.warn('prebaked terrain unavailable, baking it here:', err?.message ?? err); return null; };

const run = async ({ list, pre, ports = [] }) => {
  let bytes = null;
  if (pre) {
    bytes = fetchPrebaked(pre).then(
      (b) => { for (const p of ports) p.postMessage(b); return b; },
      (err) => { for (const p of ports) p.postMessage(null); return warn(err); },
    );
  } else if (ports.length) {
    bytes = new Promise((res) => { ports[0].onmessage = (e) => res(e.data); noPre = () => res(null); });
  }
  const { BAKE, bakeRows, bandNeeds, usePrebaked } = await import('./bakers.js'); // (builds the world)
  try {
    const b = await bytes;
    if (b) usePrebaked(decodePrebaked(await gunzip(b), list, BAKE, bandNeeds));
  } catch (err) { warn(err); usePrebaked(null); }
  for (const { kind, j0, j1 } of list) {
    try {
      const out = bakeRows(kind, j0, j1);
      self.postMessage({ kind, j0, buf: out }, [out]);
    } catch (err) {
      self.postMessage({ kind, j0, j1, error: String(err?.message ?? err) });
    }
  }
  self.postMessage({ finished: true });
};
self.onmessage = (e) => {
  const m = e.data;
  if (m.nopre) noPre?.();
  else if (m.list && !started) { started = true; run(m); }
};
