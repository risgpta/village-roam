// A sculpting worker (see sculptpool.js): given the name of a shape, posts back its arrays.
import { sculptNamed } from './sculptwork.js';
self.onmessage = ({ data: name }) => {
  try { const shape = sculptNamed(name); self.postMessage({ name, shape }, Object.values(shape).map((a) => a.buffer).filter(Boolean)); }
  catch (err) { self.postMessage({ name, error: String(err?.stack ?? err) }); }
};
