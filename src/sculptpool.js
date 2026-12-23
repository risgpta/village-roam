// The sculpting of people and animals (sculpt.js) takes a few seconds of work in all, so it's done on other CPU
// cores: a shape is asked for by name, its mesh is there at once, empty, and filled in when the shape comes back.
// Begun in gate.js, before the game itself has loaded, with a list of what's always needed; everything asked for
// while the world is being built is waited for (sculptsDone), and what's first met later (an elephant, out in the
// jungle) is made well before it can be seen. (Nothing here imports three: it has to be quick to load.)
import workerUrl from './sculpt.worker.js?worker&url';

const asked = new Map(); // name → a promise of its arrays
let crew = [], going = 0, idle = 0;
const wait = new Map();

function hire() {
  const w = new Worker(workerUrl, { type: 'module' });
  w.load = 0;
  w.onmessage = ({ data }) => { w.load--; going--; const q = wait.get(data.name); wait.delete(data.name); if (data.error) here(data.name, q, data.error); else q.done(data.shape); rest(); };
  // (a worker that can't run: its share is done on this thread instead)
  w.onerror = (e) => { e.preventDefault?.(); crew = crew.filter((o) => o !== w); w.terminate(); for (const [name, q] of [...wait]) if (q.w === w) { wait.delete(name); going--; here(name, q, e.message); } };
  crew.push(w);
  return w;
}
const here = (name, q, why) => { if (why) console.warn('sculpting here:', name, why); import('./sculptwork.js').then((m) => q.done(m.sculptNamed(name))); };
// (with nothing left to do for a while, the workers go; one is taken on again if it's needed)
function rest() { clearTimeout(idle); if (!going) idle = setTimeout(() => { for (const w of crew) w.terminate(); crew = []; }, 15000); }

export function sculpt(name) {
  let p = asked.get(name);
  if (p) return p;
  p = new Promise((done) => {
    const q = { done, w: null };
    try {
      const w = crew.length ? crew.reduce((a, b) => (b.load < a.load ? b : a)) : hire();
      q.w = w; w.load++; going++; wait.set(name, q); clearTimeout(idle);
      w.postMessage(name);
    } catch (err) { here(name, q, err?.message); }
  });
  asked.set(name, p);
  return p;
}
// what's made of it has it now: the arrays needn't be kept
export const forget = (name) => { asked.delete(name); };
// what's being waited for; and what can wait — a kind of animal none of which is near enough to be missed at first,
// done once the walk is ready to begin, so the terrain's bakes have the cores to themselves till then
const doing = new Set(), later = new Set();
let open = false;
export const track = (p) => { doing.add(p); p.finally(() => doing.delete(p)); return p; };
export const whenNeeded = (near, start) => { if (open) start(); else later.add({ near, start }); };
export async function sculptsDone(x = 0, z = 0) {
  for (const j of later) if (j.near(x, z)) { later.delete(j); track(j.start()); }
  while (doing.size) await Promise.all([...doing]);
}
export function sculptTheRest() { open = true; for (const j of later) j.start(); later.clear(); }

// a head start on what every session needs, the longest jobs first
const FIRST = ['beast:cow', 'beast:goat', 'beast:dog', 'beast:kid', 'beast:hen', 'beast:rooster', 'beast:cat',
  'shirt:0.45:0:0', 'shirt:0.62:0:0', 'shirt:0.62:1:0', 'shirt:0.8:1:1', 'shirt:0.8:0:1', 'shirt:0.72:1:1', 'shirt:0.45:1:0', 'face:man', 'face:woman', 'face:kid', 'face:oldman', 'wrap', 'legs:dhoti:0.62', 'legs:pants:0.8', 'legs:pants:0.45', 'legs:shorts:0.72', 'turban', 'cap', 'veil', 'pallu:0', 'blouse:0', 'blouse:1', 'hairW:bun', 'hairW:plaits', 'hairW:', 'hair:man', 'hair:kid', 'hair:old', 'hands:0', 'hands:1', 'feet', 'arms:0', 'arms:1', 'neck:0', 'neck:1', 'wrists', 'shins', 'calves', 'midriff', 'bodice', 'bangles', 'jewels', 'bindi', 'moustache:man', 'moustache:oldman'];
export function startSculpting() {
  try { for (let i = 0, n = Math.max(1, Math.min(2, Math.floor((navigator.hardwareConcurrency || 4) / 4))); i < n; i++) hire(); } catch { return; }
  for (const f of FIRST) sculpt(f); for (const f of FIRST) sculpt(f + '~');
}
