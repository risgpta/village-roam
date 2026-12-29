// The shelf the sounds are kept on. Each is worked out when it's first wanted (a worker takes a few thousandths of a
// second over it), kept while it's in use, and let go when the shelf is full and it hasn't been heard for a while.
// Every so often a sound that has just been played is quietly swapped for a freshly made one, so nothing repeats.
import { RECIPES } from './recipes.js';
const ROOM = 5.2e6; // bytes of sound kept at most

export class Bank {
  constructor(ctx) {
    this.ctx = ctx; this.kinds = new Map(); this.bytes = 0; this.wait = new Map(); this.id = 0; this.calm = []; this.busy = 0; this.seed = (Math.random() * 1e9) | 0;
    try {
      this.worker = new Worker(new URL('./bank.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this._done(data);
      this.worker.onerror = () => this._here();
    } catch { this._here(); }
  }
  // no worker to be had: do it on the page, one at a time between frames
  _here() {
    if (this.here) return; this.here = true; this.worker?.terminate(); this.worker = null;
    for (const [id, w] of this.wait) this._run(id, w.job);
  }
  _run(id, job) { (globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 30)))(async () => { try { const { render } = await import('./recipes.js'); const r = render(job.name, job.i, job.seed, job.p); this._done({ id, sr: r.sr, data: r.data }); } catch (e) { this._done({ id, error: String(e) }); } }); }
  _ask(name, i, p) {
    const id = ++this.id, job = { id, name, i, p, seed: (this.seed = (this.seed + 7919) | 0) >>> 0 }; this.busy++;
    return new Promise((ok) => { this.wait.set(id, { ok, job }); if (this.worker) this.worker.postMessage(job); else this._run(id, job); });
  }
  _done({ id, sr, data, error }) {
    const w = this.wait.get(id); if (!w) return; this.wait.delete(id); this.busy--;
    let b = null;
    if (!error && data) { b = this.ctx.createBuffer(1, data.length, sr); b.copyToChannel(data, 0); }
    w.ok(b);
    if (!this.busy && this.calm.length) this.want(this.calm.shift());
  }
  // the sound's variants if they're ready (null, and they're asked for, if not)
  get(name) { const k = this.kinds.get(name); if (k?.list.length) { k.used = this.ctx.currentTime; return k.list; } this.want(name); return null; }
  want(name) {
    let k = this.kinds.get(name);
    if (!k) {
      k = { list: [], used: this.ctx.currentTime, size: 0 }; this.kinds.set(name, k);
      const n = RECIPES[name].n;
      k.first = Promise.all(Array.from({ length: n }, (_, i) => this._ask(name, i).then((b) => { if (b) { k.list.push(b); this._size(k, b.length * 4); } }))).then(() => { if (!k.list.length) this.kinds.delete(name); this._trim(); });
    }
    return k.first;
  }
  _size(k, d) { k.size += d; this.bytes += d; }
  // made ready in advance, one after another, whenever nothing more pressing is being made
  prepare(names) { this.calm.push(...names.filter((n) => !this.kinds.has(n))); if (!this.busy && this.calm.length) this.want(this.calm.shift()); }
  // a fresh take in place of one of the old ones
  freshen(name) { const k = this.kinds.get(name); if (!k || k.fresh || this.busy > 3) return; k.fresh = true; const i = Math.floor(Math.random() * k.list.length), old = k.list[i]; this._ask(name, this._which(name, i)).then((b) => { k.fresh = false; const at = k.list.indexOf(old); if (b && at >= 0 && this.kinds.get(name) === k) { this._size(k, (b.length - old.length) * 4); k.list[at] = b; } }); }
  _which(name, i) { return i % RECIPES[name].n; }
  one(name, i, p) { return this._ask(name, i, p); } // (made to order, not kept: thunder)
  _trim() {
    if (this.bytes < ROOM) return; const now = this.ctx.currentTime;
    for (const [n, k] of [...this.kinds].sort((a, b) => a[1].used - b[1].used)) { if (this.bytes < ROOM * 0.8) break; if (now - k.used < 12 || !k.list.length || k.held) continue; this.bytes -= k.size; this.kinds.delete(n); }
  }
  hold(name, on) { const k = this.kinds.get(name); if (k) { k.held = on; k.used = this.ctx.currentTime; } } // (a loop that's running)
}
