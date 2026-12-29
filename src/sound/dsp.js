// The workbench the sounds are made on: plain functions that fill arrays of samples. (Run in a worker, well away
// from the frame; nothing here touches the page or the audio engine.)
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export function rngOf(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const R = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  R.in = (lo, hi) => lo + (hi - lo) * R();
  R.pick = (l) => l[Math.floor(R() * l.length)];
  R.g = () => (R() + R() + R() - 1.5) * 1.15; // (near enough a bell curve, unit-ish spread)
  return R;
}
// a curve through [[u, value], …] at u (0–1), eased between the points
export function lin(pts, u) {
  if (typeof pts === 'number') return pts;
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (u < pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; const t = (u - a) / (b - a || 1); return x + (y - x) * t * t * (3 - 2 * t); }
  return pts[pts.length - 1][1];
}
export const buf = (sr, dur) => new Float32Array(Math.max(8, Math.round(sr * dur)));

// a resonant filter whose tuning can move from sample to sample without clicking
export class Res {
  constructor(sr, f = 1000, q = 1) { this.sr = sr; this.a = 0; this.b = 0; this.lp = 0; this.bp = 0; this.hp = 0; this.set(f, q); }
  set(f, q) { const g = Math.tan(Math.PI * Math.min(0.47, f / this.sr)); this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2; return this; }
  run(x) {
    const v3 = x - this.b, v1 = this.a1 * this.a + this.a2 * v3, v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b;
    this.lp = v2; this.bp = v1 * this.k; this.hp = x - this.k * v1 - v2;
    return this.bp;
  }
}
export function filter(x, sr, type, f, q = 0.7) { const r = new Res(sr, f, q); for (let i = 0; i < x.length; i++) { r.run(x[i]); x[i] = r[type]; } return x; }
export function mixIn(out, x, at = 0, g = 1) { const o = Math.round(at); for (let i = 0; i < x.length; i++) { const j = i + o; if (j >= 0 && j < out.length) out[j] += x[i] * g; } return out; }
export function wrapIn(out, x, at, g = 1) { let j = Math.round(at) % out.length; for (let i = 0; i < x.length; i++) { out[j] += x[i] * g; if (++j === out.length) j = 0; } return out; }
// scale to a peak, take out any standing offset, and take the clicks off both ends
export function finish(x, sr, { peak = 0.9, fin = 0.002, fout = 0.012 } = {}) {
  let last = 0, dc = 0; const k = 1 - Math.exp((-TAU * 14) / sr);
  for (let i = 0; i < x.length; i++) { last = Number.isFinite(x[i]) ? x[i] : 0; dc += (last - dc) * k; x[i] = last - dc; }
  const a = Math.min(x.length >> 1, Math.round(fin * sr)), b = Math.min(x.length >> 1, Math.round(fout * sr));
  for (let i = 0; i < a; i++) x[i] *= i / a;
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
  return level(x, peak);
}
export function level(x, peak = 0.9) { let m = 1e-9; for (const v of x) { const a = Math.abs(v); if (a > m) m = a; } const g = peak / m; for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
// make the end run into the beginning
export function loopable(x, sr, fade = 0.25) {
  const f = Math.min(x.length >> 2, Math.round(fade * sr)), n = x.length - f, out = x.slice(0, n);
  for (let i = 0; i < f; i++) { const u = i / f; out[i] = x[i] * Math.sin((u * Math.PI) / 2) + x[n + i] * Math.cos((u * Math.PI) / 2); }
  return out;
}

// An animal's voice, made the way a throat makes one. The folds open and shut (each cycle's length and strength
// a little different from the last; a slack or straining throat drops every other beat); breath hisses through
// while they're open; and the mouth above them rings at a handful of pitches that move as it opens and closes.
//  f0: pitch curve (Hz) · env: loudness curve · formants: [[freq curve, sharpness, level], …]
//  jit / shim: unsteadiness of pitch / strength · sub: how much every other beat drops · growl: [rate, depth]
//  vib: [rate, pitch depth, loudness depth] · breath: hiss · oq: how much of each cycle the folds are open
export function throat(sr, dur, R, { f0, env, formants, jit = 0.012, shim = 0.06, sub = 0, growl = null, vib = null, breath = 0.05, oq = 0.62, body = 0.08, drive = 0 }) {
  const out = buf(sr, dur), n = out.length, F = formants.map(([f, q, g]) => ({ f, q, g, r: new Res(sr) }));
  const low = new Res(sr, 200, 0.7); const hiss = new Res(sr, 1500, 0.4);
  let ph = 0, amp = 1, per = 1, odd = 0, prev = 0, fr = 1, wob = 0, grow = 0; const vp = R() * TAU, gp = R() * TAU;
  for (let i = 0; i < n; i++) {
    const u = i / n, t = i / sr;
    if ((i & 15) === 0) {
      for (const k of F) k.r.set(lin(k.f, u), k.q);
      wob += (R.g() * 0.5 - wob) * 0.02;
      fr = lin(f0, u) * (1 + wob * jit * 3) * (vib ? 1 + vib[1] * Math.sin(TAU * vib[0] * t + vp) : 1);
      low.set(Math.max(70, fr * 1.6), 0.7);
      grow = growl ? 1 - growl[1] * (0.5 + 0.5 * Math.sin(TAU * growl[0] * t + gp + wob * 2)) : 1;
    }
    const step = (fr * per) / sr;
    ph += step;
    if (ph >= 1) { ph -= 1; odd ^= 1; per = 1 + jit * R.g(); amp = Math.max(0.1, 1 + shim * R.g()) * (odd ? 1 - sub : 1); }
    // the flow through the folds (its rate of change): it swells, then is cut off sharply as they close
    let s = 0; const tp = oq * 0.68, te = oq;
    if (ph < te) s = ph < tp ? 0.55 * Math.sin((Math.PI * ph) / tp) : -Math.sin((Math.PI / 2) * ((ph - tp) / (te - tp)));
    // (the edge of the cut, smoothed over a sample either side)
    const d = ph - te; if (d >= 0 && d < step) { const x = 1 - d / step; s -= 0.5 * x * x; } else if (d < 0 && d > -step) { const x = 1 + d / step; s += 0.5 * x * x; }
    const open = ph < te ? Math.sin((Math.PI * ph) / te) : 0;
    let x = s * amp;
    hiss.run(R() * 2 - 1);
    x += hiss.hp * breath * (0.35 + open) * 1.6;
    if (drive) x = Math.tanh(x * (1 + drive * 3)) / (1 + drive);
    let y = 0; for (const k of F) y += k.r.run(x) * k.g;
    low.run(x); y += low.lp * body;
    prev = y;
    out[i] = y * grow * lin(env, u) * (vib && vib[2] ? 1 - vib[2] * (0.5 + 0.5 * Math.sin(TAU * vib[0] * t + vp + 0.6)) : 1);
  }
  void prev;
  return out;
}

// A bird's whistle: one pure, quickly gliding note with a trace of overtones.
//  f: pitch curve · env: loudness curve · h: overtone levels · fm: [rate, depth] a flutter in the pitch
//  am: [rate, depth] · air: breathiness · rough: unsteadiness
export function whistle(sr, dur, R, { f, env, h = [0.06, 0.02], fm = null, am = null, air = 0.01, rough = 0.002 }) {
  const out = buf(sr, dur), n = out.length, bp = new Res(sr, 2000, 6); let ph = 0, w = 0; const p1 = R() * TAU, p2 = R() * TAU;
  for (let i = 0; i < n; i++) {
    const u = i / n, t = i / sr;
    if ((i & 7) === 0) w += (R.g() - w) * 0.15;
    const F = lin(f, u) * (1 + w * rough) + (fm ? fm[1] * Math.sin(TAU * fm[0] * t + p1) : 0);
    if ((i & 15) === 0 && air) bp.set(F, 5);
    ph += F / sr; if (ph > 1) ph -= 1;
    let s = Math.sin(TAU * ph);
    for (let k = 0; k < h.length; k++) if (F * (k + 2) < sr * 0.46) s += h[k] * Math.sin(TAU * ph * (k + 2) + k);
    if (air) s += bp.run(R() * 2 - 1) * air * 6;
    out[i] = s * lin(env, u) * (am ? 1 - am[1] * (0.5 + 0.5 * Math.sin(TAU * am[0] * t + p2)) : 1);
  }
  return out;
}
export const HUMP = [[0, 0], [0.18, 1], [0.6, 0.85], [1, 0]];

// something struck: each way it can ring, dying away at its own rate. modes: [freq, seconds to die, level]
export function struck(sr, dur, R, modes, { knock = 0.3, knockF = 3000, soft = 0.0004, t0 = 0 } = {}) {
  const out = buf(sr, dur), n = out.length, s0 = Math.round(t0 * sr);
  for (const [f, d, a] of modes) {
    if (f > sr * 0.46) continue;
    const w = (TAU * f) / sr, c = 2 * Math.cos(w), k = Math.exp(-6.9 / (d * sr)), p = R() * TAU; let y1 = Math.sin(p - w), y2 = Math.sin(p - 2 * w), e = a;
    for (let i = s0; i < n; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; out[i] += y * e; e *= k; }
  }
  if (knock) { const r = new Res(sr, knockF, 0.8), kl = Math.exp(-1 / (0.0035 * sr)); let e = knock; for (let i = s0; i < Math.min(n, s0 + sr * 0.04); i++) { out[i] += r.run(R() * 2 - 1) * e * 2.4; e *= kl; } }
  const a = Math.max(1, Math.round(soft * sr)); for (let i = 0; i < a && s0 + i < n; i++) out[s0 + i] *= i / a;
  return out;
}
// a gust, puff or scrape of noise. f / q: the colour (a curve) · env: loudness curve
export function puff(sr, dur, R, { f, q = 0.8, env, type = 'bp', grain = 0 }) {
  const out = buf(sr, dur), n = out.length, r = new Res(sr); let g = 1;
  for (let i = 0; i < n; i++) {
    const u = i / n; if ((i & 15) === 0) { r.set(lin(f, u), q); if (grain) g += ((R() < 0.5 ? 1 - grain : 1 + grain) - g) * 0.3; }
    r.run(R() * 2 - 1); out[i] = r[type] * lin(env, u) * g;
  }
  return out;
}
// a bubble let go under water: a short ringing note that rises as it nears the surface
export function bubble(sr, R, f, { d = 0.03 + 8 / f, rise = 0.15 } = {}) {
  const out = buf(sr, Math.min(0.2, d * 2.2)); let ph = 0; const k = Math.exp(-1 / (d * 0.32 * sr)); let e = 1;
  for (let i = 0; i < out.length; i++) { ph += (f * (1 + (rise * i) / (d * sr))) / sr; out[i] = Math.sin(TAU * ph) * e; e *= k; }
  const a = Math.min(out.length, Math.round(0.0008 * sr)); for (let i = 0; i < a; i++) out[i] *= i / a;
  return out;
}
// A horn's plate buzzing: a note and its many overtones, their strength shaped by the horn's own ring.
//  f: the notes together · shape(freq) → level · up / down: how fast it starts and stops
export function buzz(sr, dur, R, f, shape, { up = 0.003, down = 0.012, bendIn = 0, bendOut = 0, flutter = 0.02, top = 9000, tilt = 0.75, pressure = null } = {}) {
  const out = buf(sr, dur), n = out.length, U = up * sr, D = down * sr;
  for (const f0 of f) {
    const H = Math.floor(Math.min(top, sr * 0.45) / f0); const A = [], P = [];
    for (let k = 1; k <= H; k++) { A.push(shape(k * f0) / Math.pow(k, tilt) * R.in(0.8, 1.2)); P.push(R() * TAU); }
    let ph = R(), w = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 31) === 0) w += (R.g() - w) * 0.2;
      const a = Math.min(1, i / U), b = Math.min(1, (n - i) / D);
      ph += (f0 * (1 - bendIn * (1 - a) - bendOut * (1 - b)) * (1 + w * 0.0006) * (pressure ? lin(pressure, i / n) : 1)) / sr; if (ph > 1) ph -= 1;
      let s = 0; for (let k = 0; k < H; k++) s += A[k] * Math.sin(TAU * ph * (k + 1) + P[k]);
      out[i] += s * a * b * (1 + w * flutter);
    }
  }
  return out;
}
