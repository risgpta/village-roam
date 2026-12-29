// Works the sounds out on another processor core, so making them never touches the frame.
import { render } from './recipes.js';
self.onmessage = ({ data: { id, name, i, seed, p } }) => {
  try { const r = render(name, i, seed, p); self.postMessage({ id, sr: r.sr, data: r.data }, [r.data.buffer]); } catch (e) { self.postMessage({ id, error: String(e?.message ?? e) }); }
};
