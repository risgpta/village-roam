// How every sound in the world is made. Each entry renders one variant of one sound to an array of samples:
//   { sr: samples a second · n: how many variants to keep · make(R, i, p): the samples }
// R is a fresh stream of chance, so no two renders of the same thing are alike (and the bank keeps swapping new
// ones in as they're heard). Nothing is recorded and nothing is downloaded: it's all arithmetic.
import { TAU, clamp, buf, lin, Res, filter, mixIn, wrapIn, finish, level, loopable, throat, whistle, HUMP, struck, puff, bubble, buzz, rngOf } from './dsp.js';

const peak = (f0, w, g) => (f) => g * Math.exp(-(((f - f0) / w) ** 2)); // a hump in a horn's response
const sum = (...fs) => (f) => fs.reduce((a, h) => a + h(f), 0);
const seq = (sr, parts, tail = 0.05) => { // [[start seconds, samples, level], …] laid end to end
  let end = 0; for (const [t, x] of parts) end = Math.max(end, t + x.length / sr);
  const out = buf(sr, end + tail); for (const [t, x, g = 1] of parts) mixIn(out, x, t * sr, g); return out;
};
const R3 = {};

// ================= birds =================
// house sparrow: "chirrup" — a short, buzzy, bent note
R3.sparrow = { sr: 32000, n: 6, make: (R, i) => {
  const f = R.in(3100, 3900), d = R.in(0.055, 0.1), up = R.in(1.15, 1.45);
  const x = whistle(32000, d, R, { f: i % 3 === 2 ? [[0, f * up], [0.35, f * 1.05], [1, f * 0.8]] : [[0, f * 0.85], [0.3, f * up], [0.62, f], [1, f * 0.72]], env: [[0, 0], [0.12, 1], [0.45, 0.6], [0.7, 0.9], [1, 0]], h: [0.32, 0.12], fm: [R.in(95, 160), R.in(120, 330)], air: 0.03, rough: 0.01 });
  return finish(x, 32000, { fin: 0.001, fout: 0.006 });
} };
// red-vented bulbul: a few round, liquid notes tumbling after one another
R3.bulbul = { sr: 24000, n: 4, make: (R, i) => {
  const parts = [], n = 3 + Math.floor(R() * 3); let t = 0; const base = R.in(1750, 2150);
  const tune = [[1, 1.28, 0.95], [1.2, 0.92, 1.1], [0.88, 1.35, 1.2], [1.3, 1.05, 0.82], [0.95, 1.2, 0.9]];
  for (let k = 0; k < n; k++) { const m = tune[(k + i * 2) % 5], d = R.in(0.09, 0.17); const b = base * R.in(0.95, 1.05);
    parts.push([t, whistle(24000, d, R, { f: [[0, b * m[0]], [0.45, b * m[1]], [1, b * m[2]]], env: HUMP, h: [0.1, 0.03], air: 0.015, rough: 0.004 }), R.in(0.65, 1)]); t += d + R.in(0.015, 0.07); }
  return finish(seq(24000, parts), 24000);
} };
// common myna: a grumbling, creaking, clicking muddle with a clear whistle let into it
R3.myna = { sr: 24000, n: 4, make: (R, i) => {
  const sr = 24000, parts = []; let t = 0;
  const harsh = () => { const d = R.in(0.09, 0.17), f = R.in(620, 900); parts.push([t, throat(sr, d, R, { f0: [[0, f * 1.1], [0.3, f * 1.25], [1, f * 0.8]], env: [[0, 0], [0.1, 1], [0.7, 0.7], [1, 0]], formants: [[R.in(2100, 2600), 4, 1], [3600, 6, 0.5], [1300, 4, 0.4]], jit: 0.03, sub: 0.25, breath: 0.12 }), 0.85]); t += d + R.in(0.04, 0.12); };
  const tock = () => { const f = R.in(850, 1200); parts.push([t, whistle(sr, 0.05, R, { f: [[0, f * 1.3], [1, f * 0.8]], env: [[0, 0], [0.08, 1], [1, 0]], h: [0.4, 0.25] }), 0.7]); t += R.in(0.085, 0.13); };
  const pipe = () => { const d = R.in(0.16, 0.28), f = R.in(1900, 2700); parts.push([t, whistle(sr, d, R, { f: [[0, f * 0.85], [0.4, f * 1.12], [1, f * R.in(0.8, 1.25)]], env: HUMP, h: [0.12, 0.05] }), 0.6]); t += d + R.in(0.03, 0.08); };
  const plan = [[harsh, harsh, tock, tock, tock, pipe], [pipe, pipe, harsh, harsh], [tock, tock, tock, tock, pipe, harsh], [harsh, pipe, harsh, pipe, tock, tock]][i % 4];
  for (const f of plan) f();
  return finish(seq(sr, parts), sr);
} };
// koel: one "ku-OOO" — a short low note, then a long one sliding up; the song repeats it, higher and louder each time
R3.koel = { sr: 16000, n: 2, make: (R) => finish(seq(16000, [
  [0, whistle(16000, 0.12, R, { f: [[0, 760], [1, 830]], env: HUMP, h: [0.14, 0.04], air: 0.01 }), 0.6],
  [0.15, whistle(16000, 0.42, R, { f: [[0, 860], [0.3, 1120], [0.62, 1400], [1, 1330]], env: [[0, 0], [0.12, 0.8], [0.6, 1], [0.85, 0.7], [1, 0]], h: [0.16, 0.06, 0.02], air: 0.012 }), 1]]), 16000) };
// doves: soft, low, rounded coos — the collared dove's "coo-COOO-cuk" and the laughing dove's bubbling run
R3.dove = { sr: 12000, n: 3, make: (R, i) => {
  const sr = 12000, p = R.in(0.94, 1.06), n = (t, d, a, b, g) => [t, whistle(sr, d, R, { f: [[0, a * p], [0.35, b * p], [1, a * 0.96 * p]], env: [[0, 0], [0.25, 1], [0.7, 0.8], [1, 0]], h: [0.1, 0.05], am: [R.in(24, 32), 0.22], air: 0.03, rough: 0.004 }), g];
  return finish(seq(sr, i < 2 ? [n(0, 0.24, 455, 500, 0.7), n(0.32, 0.55, 480, 560, 1), n(0.98, 0.2, 450, 480, 0.55)] : [n(0, 0.13, 560, 610, 0.6), n(0.19, 0.13, 590, 660, 0.8), n(0.37, 0.24, 620, 700, 1), n(0.68, 0.15, 560, 600, 0.75), n(0.9, 0.18, 530, 560, 0.55)]), sr);
} };
// house crow: a hoarse, nasal "kaaa"
R3.crow = { sr: 24000, n: 5, make: (R) => {
  const sr = 24000, d = R.in(0.24, 0.4), f = R.in(430, 540), m = R.in(0.94, 1.07);
  return finish(throat(sr, d, R, { f0: [[0, f * 0.9], [0.18, f * 1.12], [0.7, f], [1, f * 0.78]], env: [[0, 0], [0.09, 1], [0.6, 0.85], [0.85, 0.5], [1, 0]],
    formants: [[[[0, 1050 * m], [0.3, 1420 * m], [1, 1150 * m]], 4.5, 1], [1950 * m, 4.5, 1.05], [3050 * m, 5, 0.75], [4400 * m, 6, 0.35]], jit: 0.035, shim: 0.2, sub: R.in(0.25, 0.5), growl: [R.in(58, 82), 0.45], breath: 0.22, body: 0.02, drive: 0.4 }), sr);
} };
// ring-necked parakeet: a thin, scraping "kee-ak"
R3.parakeet = { sr: 32000, n: 5, make: (R) => {
  const sr = 32000, d = R.in(0.1, 0.19), f = R.in(1250, 1650);
  const x = whistle(sr, d, R, { f: [[0, f * 1.1], [0.2, f * 1.5], [0.6, f * 1.35], [1, f * 0.95]], env: [[0, 0], [0.12, 1], [0.6, 0.8], [1, 0]], h: [1.1, 0.8, 0.45, 0.25, 0.12], fm: [R.in(60, 110), R.in(40, 110)], am: [R.in(110, 170), 0.35], air: 0.08, rough: 0.02 });
  return finish(filter(x, sr, 'hp', 1500, 0.7), sr, { fin: 0.002 });
} };
// peacock: "may-AWWW", a wail that carries right across the fields
R3.peacock = { sr: 24000, n: 3, make: (R) => {
  const sr = 24000, p = R.in(0.93, 1.07), F = [[1250 * p, 4, 1], [2550 * p, 6, 0.7], [3700 * p, 7, 0.28], [780, 3, 0.4]];
  return finish(seq(sr, [
    [0, throat(sr, 0.2, R, { f0: [[0, 480 * p], [1, 690 * p]], env: [[0, 0], [0.3, 0.7], [1, 0.25]], formants: F, jit: 0.006, breath: 0.03, body: 0 }), 0.6],
    [0.19, throat(sr, R.in(0.62, 0.8), R, { f0: [[0, 700 * p], [0.18, 1010 * p], [0.6, 960 * p], [1, 690 * p]], env: [[0, 0.2], [0.14, 1], [0.55, 0.9], [1, 0]], formants: F, jit: 0.007, shim: 0.05, breath: 0.03, body: 0, vib: [6.5, 0.006, 0.05] }), 1]]), sr);
} };
// a cock crowing: three clipped notes climbing, then the long one, breaking and falling away
R3.rooster = { sr: 24000, n: 3, make: (R) => {
  const sr = 24000, p = R.in(0.88, 1.12), F = [[[[0, 900], [0.4, 1300], [1, 950]], 2.6, 0.62], [2350, 3.5, 1.35], [3400, 4, 1.0], [4700, 6, 0.4]];
  const s = (t, d, f0, env, g, o = {}) => [t, throat(sr, d, R, { f0: f0.map(([u, v]) => [u, v * p]), env, formants: F, jit: 0.012, shim: 0.08, breath: 0.07, body: 0.02, drive: 0.2, ...o }), g];
  const L = R.in(0.85, 1.25);
  return finish(seq(sr, [s(0, 0.14, [[0, 430], [0.4, 560], [1, 520]], HUMP, 0.6), s(0.2, 0.12, [[0, 560], [0.5, 640], [1, 600]], HUMP, 0.7), s(0.36, 0.26, [[0, 600], [0.5, 780], [1, 800]], [[0, 0], [0.2, 1], [0.8, 0.9], [1, 0.4]], 0.9),
    s(0.63, L, [[0, 800], [0.15, 880], [0.55, 830], [0.8, 640], [1, 470]], [[0, 0.3], [0.1, 1], [0.6, 0.8], [0.85, 0.35], [1, 0]], 1, { sub: 0.15, growl: [31, 0.15] })]), sr);
} };
R3.cluck = { sr: 16000, n: 5, make: (R, i) => {
  const sr = 16000, up = i === 4, f = R.in(270, 350), d = up ? 0.34 : R.in(0.06, 0.1);
  return finish(throat(sr, d, R, { f0: up ? [[0, f * 1.1], [0.3, f * 2], [1, f * 1.5]] : [[0, f], [0.25, f * 1.35], [1, f * 0.8]], env: up ? [[0, 0], [0.1, 1], [0.6, 0.6], [1, 0]] : [[0, 0], [0.1, 1], [1, 0]], formants: [[850, 4, 1], [1750, 6, 0.55], [2900, 7, 0.2]], jit: 0.03, shim: 0.15, breath: 0.12, body: 0.06 }), sr, { fin: 0.001 });
} };
// coppersmith barbet: the hot afternoon's little hammer — "tuk … tuk … tuk"
R3.barbet = { sr: 12000, n: 2, make: (R) => finish(whistle(12000, 0.11, R, { f: [[0, 760], [0.3, 810], [1, 770]], env: [[0, 0], [0.1, 1], [0.45, 0.7], [1, 0]], h: [0.12, 0.05], air: 0.01 }), 12000) };
// red-wattled lapwing over the fields by dusk and moonlight: a shrill, quick five-note scolding
R3.lapwing = { sr: 24000, n: 2, make: (R) => {
  const sr = 24000, p = R.in(0.95, 1.05), n = (t, d, a, b, g) => [t, whistle(sr, d, R, { f: [[0, a * p], [0.5, b * p], [1, a * 0.92 * p]], env: HUMP, h: [0.4, 0.2, 0.08], air: 0.02, rough: 0.008 }), g];
  return finish(seq(sr, [n(0, 0.09, 2000, 2350, 0.7), n(0.13, 0.08, 2150, 2400, 0.8), n(0.24, 0.17, 2300, 2900, 1), n(0.45, 0.08, 2050, 2300, 0.7), n(0.56, 0.16, 2150, 2450, 0.8)]), sr);
} };
// an owl: a single low, round "hoo"
R3.owl = { sr: 8000, n: 2, make: (R) => finish(whistle(8000, R.in(0.4, 0.5), R, { f: [[0, 300], [0.25, 335], [1, 305]], env: [[0, 0], [0.22, 1], [0.6, 0.8], [1, 0]], h: [0.09, 0.05], air: 0.05, rough: 0.004 }), 8000, { fin: 0.02, fout: 0.05 }) };

// ================= night and wet =================
// a pond frog's croak: a run of quick throaty pulses, swelling
R3.frog = { sr: 16000, n: 5, make: (R, i) => {
  const sr = 16000, big = i > 2, f = big ? R.in(330, 460) : R.in(620, 900), rate = big ? R.in(34, 46) : R.in(52, 80), d = R.in(0.22, 0.42);
  const out = buf(sr, d + 0.06); let t = 0;
  while (t < d) { const u = t / d, a = Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.08)) ** 0.7;
    mixIn(out, struck(sr, 0.05, R, [[f * (1 + 0.12 * u), 0.03, 1], [f * 2.35, 0.018, 0.45], [f * 3.9, 0.012, 0.2]], { knock: 0.08, knockF: 1800 }), t * sr, a * R.in(0.8, 1)); t += (1 / rate) * R.in(0.93, 1.07); }
  return finish(out, sr);
} };
// little cricket frogs: a dry, quickening rattle, like a thumb along a comb
R3.combfrog = { sr: 24000, n: 3, make: (R) => {
  const sr = 24000, d = R.in(0.7, 1.3), out = buf(sr, d + 0.05); let t = 0;
  while (t < d) { const u = t / d; mixIn(out, struck(sr, 0.02, R, [[R.in(2900, 3150), 0.012, 1], [4300, 0.007, 0.3]], { knock: 0.1 }), t * sr, 0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.12 + u))); t += 1 / (13 + 15 * u) * R.in(0.95, 1.05); }
  return finish(out, sr);
} };
// crickets. Each loop is one insect singing: chirps of a few quick pulses, never quite evenly spaced
const cricket = (f, pulses, prate, gap, dur, sr = 16000) => (R) => {
  const out = buf(sr, dur); let t = 0.05;
  while (t < dur - 0.15) {
    const n = pulses + (R() < 0.25 ? 1 : 0);
    for (let k = 0; k < n; k++) mixIn(out, whistle(sr, 0.72 / prate, R, { f: [[0, f * 1.015], [1, f * 0.985]], env: [[0, 0], [0.35, 1], [0.7, 0.8], [1, 0]], h: [], air: 0.004 }), (t + k / prate) * sr, 0.45 + (0.55 * (k + 1)) / n);
    t += n / prate + gap * R.in(0.8, 1.3) + (R() < 0.06 ? gap * R.in(1, 3) : 0);
  }
  return level(out);
};
R3.cricketA = { sr: 16000, n: 1, make: cricket(4450, 3, 27, 0.32, 5.3) };
R3.cricketB = { sr: 16000, n: 1, make: cricket(5050, 4, 34, 0.5, 6.1) };
// a tree cricket: one long soft trill, broken by a breath now and then
R3.cricketC = { sr: 12000, n: 1, make: (R) => {
  const sr = 12000, D = 5.7, out = buf(sr, D); let on = 1, a = 0, ph = 0, pp = 0;
  for (let i = 0; i < out.length; i++) { const t = i / sr; if (i % 1200 === 0) on = Math.abs(t - 3.1) < 0.45 || t < 0.12 || t > D - 0.12 ? 0 : 1; a += (on - a) * 0.0006; pp += (43 + Math.sin(t * 1.7)) / sr; ph += (3050 + 14 * Math.sin(t * 2.3)) / sr; const p = pp % 1; out[i] = Math.sin(TAU * ph) * Math.max(0, Math.sin(Math.PI * Math.min(1, p / 0.62))) * a; }
  void R; return level(out);
} };
// cicadas in the heat: a dry sizzle in very quick pulses, rising and sinking
R3.cicada = { sr: 24000, n: 1, make: (R) => {
  const sr = 24000, x = buf(sr, 5), a = new Res(sr, 4700, 5), b = new Res(sr, 6900, 4); let ph = 0;
  for (let i = 0; i < x.length; i++) { const t = i / sr; ph += (112 + 6 * Math.sin(TAU * 0.4 * t)) / sr; const p = ph % 1, e = Math.exp(-p * 5) * (Math.floor(ph) % 3 === 0 ? 1 : 0.6); const w = (R() * 2 - 1) * e; x[i] = (a.run(w) + 0.55 * b.run(w)) * (0.7 + 0.3 * Math.sin(TAU * 0.4 * t + 1)); }
  return level(loopable(x, sr, 0.3));
} };

// ================= rain =================
// a hiss of hundreds of drops, no two the same size. kind: what they land on
const patter = (sr, dur, perSec, drop) => (R) => { const out = buf(sr, dur); const N = Math.round(dur * perSec); for (let i = 0; i < N; i++) { const a = Math.pow(R(), 3.2); wrapIn(out, drop(R, sr, a), R() * out.length, 0.08 + a); } return level(out); };
R3.rainGround = { sr: 24000, n: 1, make: patter(24000, 5.1, 420, (R, sr, a) => { const x = puff(sr, 0.004 + a * 0.012, R, { f: R.in(1800, 6000) * (1 - a * 0.5), q: 0.9, env: [[0, 1], [0.3, 0.4], [1, 0]] }); if (R() < 0.14) mixIn(x, bubble(sr, R, R.in(1900, 5200), { d: 0.01 }), 20, 0.3); return x; }) };
R3.rainLeaves = { sr: 24000, n: 1, make: patter(24000, 4.3, 150, (R, sr, a) => struck(sr, 0.03, R, [[R.in(700, 1900), 0.02, 0.7], [R.in(2000, 3800), 0.01, 0.5]], { knock: 0.5, knockF: R.in(1500, 4000) })) };
R3.rainThatch = { sr: 12000, n: 1, make: patter(12000, 4.7, 170, (R, sr) => puff(sr, 0.022, R, { f: R.in(350, 1300), q: 0.9, env: [[0, 0.4], [0.1, 1], [1, 0]] })) };
R3.rainTin = { sr: 24000, n: 1, make: patter(24000, 3.9, 95, (R, sr) => { const f = R.pick([410, 655, 930, 1310, 1780]) * R.in(0.93, 1.07); return struck(sr, 0.12, R, [[f, 0.1, 0.8], [f * 1.63, 0.07, 0.6], [f * 2.41, 0.05, 0.45], [f * 3.7, 0.03, 0.3]], { knock: 0.5, knockF: 4200 }); }) };
// a single drip into a puddle: "plip"
R3.drip = { sr: 24000, n: 5, make: (R) => { const sr = 24000, f = R.in(900, 2300); return finish(seq(sr, [[0, puff(sr, 0.006, R, { f: 4500, env: [[0, 1], [1, 0]] }), 0.3], [0.008, bubble(sr, R, f, { d: 0.05, rise: 0.35 }), 1], [R.in(0.05, 0.09), bubble(sr, R, f * 1.5, { d: 0.02, rise: 0.4 }), R.in(0, 0.4)]]), sr, { fin: 0.0005 }); } };
// a drop on a leaf or an eave
R3.tap = { sr: 16000, n: 4, make: (R) => finish(struck(16000, 0.07, R, [[R.in(500, 1100), 0.04, 1], [R.in(1500, 2600), 0.02, 0.5]], { knock: 0.5, knockF: 2200 }), 16000, { fin: 0.0005 }) };

// Thunder, worked out from the lightning. The bolt is a crooked channel several kilometres long with branches; every
// short stretch of it cracks at the same instant, but the near stretches are heard first and the far ones for
// seconds afterwards, duller and longer the further the sound has come. Where the channel happens to lie side-on
// a clap piles up; where it runs away there's only a mutter. So each strike is shaped by its own bolt.
R3.thunder = { sr: 16000, n: 1, make: (R, i, p = {}) => {
  const sr = 16000, d = clamp(p.d ?? 500, 120, 9000), C = 343, segs = [];
  const walk = (x, y, z, dx, dy, dz, len, w, depth) => {
    for (let s = 0; s < len; s += 13) {
      dx += R.g() * 0.34; dz += R.g() * 0.34; dy += R.g() * 0.2; const m = Math.hypot(dx, dy, dz) || 1; dx /= m; dy /= m; dz /= m;
      if (y < 40 && dy < 0) dy = 0.3;
      if (y > 2300) dy *= 0.75; // (up in the cloud it runs along rather than up)
      segs.push(x + dx * 6.5, y + dy * 6.5, z + dz * 6.5, dx, dy, dz, w); x += dx * 13; y += dy * 13; z += dz * 13;
      if (depth < 2 && R() < 0.022) walk(x, y, z, dx + R.g(), dy - 0.6, dz + R.g(), len * R.in(0.08, 0.25), w * 0.5, depth + 1);
    }
  };
  walk(0, 0, 0, R.g() * 0.3, 1, R.g() * 0.3, R.in(3800, 6500), 1, 0);
  let r0 = Infinity, r1 = 0; const n = segs.length / 7, rr = new Float32Array(n);
  for (let k = 0; k < n; k++) { const r = Math.hypot(segs[k * 7] - d, segs[k * 7 + 1], segs[k * 7 + 2]); rr[k] = r; r0 = Math.min(r0, r); r1 = Math.max(r1, r); }
  const T = clamp((r1 - r0) / C, 3, 10.5) + 1.2, out = buf(sr, T);
  for (let k = 0; k < n; k++) {
    const r = rr[k], at = ((r - r0) / C) * sr; if (at > out.length) continue;
    const cos = ((segs[k * 7] - d) * segs[k * 7 + 3] + segs[k * 7 + 1] * segs[k * 7 + 4] + segs[k * 7 + 2] * segs[k * 7 + 5]) / r; // (end-on is quiet, side-on is loud)
    const a = (segs[k * 7 + 6] * R.in(0.4, 1.4) * (0.12 + (1 - cos * cos)) * 500) / (r + 150), L = Math.round(sr * (0.0035 + 0.0000028 * r) * R.in(0.7, 1.8));
    const s0 = Math.round(at); for (let j = 0; j < L && s0 + j < out.length; j++) out[s0 + j] += a * (1 - (2 * j) / L);
  }
  // the air takes the edge off sound that has come a long way
  const a1 = new Res(sr), a2 = new Res(sr);
  for (let k = 0; k < out.length; k++) { if ((k & 63) === 0) { const r = r0 + (C * k) / sr, fc = clamp(5200 * Math.exp(-r / 850) + 26000 / (90 + r * 0.16), 120, 7000); a1.set(fc, 0.6); a2.set(fc * 1.3, 0.6); } a1.run(out[k]); a2.run(a1.lp); out[k] = a2.lp; }
  // close by: the sound of the sky tearing, just before and through the first clap
  if (d < 620) {
    const near = (620 - d) / 500, tear = buf(sr, 0.5); let t = 0;
    while (t < 0.42) { const u = t / 0.42; mixIn(tear, puff(sr, R.in(0.002, 0.012), R, { f: R.in(1400, 6000), q: 0.6, env: [[0, 1], [1, 0]] }), t * sr, R.in(0.2, 1) * (u < 0.3 ? 0.35 + u * 2 : Math.exp(-(u - 0.3) * 5))); t += R.in(0.0006, 0.007); }
    level(out, 1); mixIn(out, level(tear, 1), 0, 0.75 * clamp(near, 0, 1));
  }
  // (the ear, and any speaker, meets the first clap flattened: bring the long roll up under it)
  level(out, 1); { const k = d < 620 ? 3.6 : 3; for (let j = 0; j < out.length; j++) out[j] = Math.tanh(out[j] * k); }
  // and the land answers it: a blurred echo off the hills
  const D = [0.137, 0.211, 0.317, 0.449].map((s) => ({ b: new Float32Array(Math.round(s * R.in(0.9, 1.1) * sr)), i: 0, l: 0 }));
  for (let k = 0; k < out.length; k++) { let e = 0; const x = out[k]; for (const q of D) { const y = q.b[q.i]; q.l += (y - q.l) * 0.13; q.b[q.i] = x * 0.5 + q.l * 0.62; if (++q.i === q.b.length) q.i = 0; e += y; } out[k] = x + e * 0.32; }
  for (let k = 0, m = Math.round(sr * 1.6); k < m; k++) out[out.length - 1 - k] *= k / m;
  return finish(out, sr, { fin: d < 620 ? 0.001 : 0.12, fout: 0.3 });
} };

// ================= wind, leaves and water =================
// leaves brushing one another: thousands of tiny dry ticks, thickening as the breeze comes through
R3.rustle = { sr: 24000, n: 1, make: (R) => {
  const sr = 24000, D = 6.3, out = buf(sr, D), N = 5200; const p1 = R() * TAU, p2 = R() * TAU;
  for (let i = 0; i < N; i++) { const u = R(), g = 0.45 + 0.35 * Math.sin(TAU * u + p1) + 0.2 * Math.sin(TAU * 3 * u + p2); if (R() > g + 0.15) continue; wrapIn(out, puff(sr, R.in(0.003, 0.018), R, { f: R.in(1900, 7000), q: 1.1, env: HUMP }), u * out.length, 0.15 + R() ** 2); }
  return level(out);
} };
// a stream over stones is mostly bubbles: each a tiny rising note, hundreds a second, over a soft low wash
R3.stream = { sr: 24000, n: 1, make: (R) => {
  const sr = 24000, D = 6.7, out = buf(sr, D);
  for (let i = 0; i < 820; i++) { const f = 380 * Math.pow(2, R() * R() * 3.4 + R() * 0.4); wrapIn(out, bubble(sr, R, f, { rise: R.in(0.05, 0.3) }), R() * out.length, (0.1 + R() ** 3) * Math.sqrt(500 / f) * 1.4); }
  const w = puff(sr, D + 0.4, R, { f: 700, q: 0.35, env: 1 }); const wl = loopable(w, sr, 0.4); level(out, 1); level(wl, 1); mixIn(out, wl, 0, 0.4);
  return level(out);
} };
R3.splash = { sr: 24000, n: 5, make: (R) => {
  const sr = 24000, d = R.in(0.25, 0.42), parts = [[0, puff(sr, d, R, { f: [[0, 1900], [0.2, 2600], [1, 900]], q: 0.5, env: [[0, 0], [0.06, 1], [0.3, 0.35], [1, 0]], grain: 0.5 }), 0.8]];
  for (let k = 0; k < 9; k++) parts.push([R.in(0.03, d * 0.9), bubble(sr, R, R.in(420, 1900), { rise: 0.3 }), R.in(0.1, 0.45)]);
  return finish(seq(sr, parts), sr);
} };
R3.falls = { sr: 24000, n: 1, make: (R) => { // the falls close to: heavy water breaking up, sheet after sheet
  const sr = 24000, x = buf(sr, 5.6); let e = 0.6, tgt = 0.6; const r = new Res(sr, 1500, 0.35);
  for (let i = 0; i < x.length; i++) { if (i % 160 === 0) tgt = 0.35 + 0.65 * R() ** 1.5; e += (tgt - e) * 0.012; r.run(R() * 2 - 1); x[i] = r.bp * e; }
  for (let i = 0; i < 900; i++) mixIn(x, bubble(sr, R, R.in(250, 1300)), R() * (x.length - 5000), 0.12 * R());
  return level(loopable(x, sr, 0.5));
} };

// ================= the animals =================
const cowish = (f, d, F1, F2, F3, o = {}) => (R) => { const sr = 12000, p = R.in(0.88, 1.14), D = d * R.in(0.8, 1.2), t = R.in(0.95, 1.06);
  return finish(throat(sr, D, R, { f0: f.map(([u, v]) => [u, v * p]), env: [[0, 0], [0.12, 0.45], [0.32, 1], [0.7, 0.9], [0.9, 0.4], [1, 0]], formants: [[F1.map(([u, v]) => [u, v * t]), 5, 1], [F2.map(([u, v]) => [u, v * t]), 6, 1.1], [F3 * t, 7, 0.7], [F3 * 1.45 * t, 8, 0.3]], jit: 0.012, shim: 0.07, breath: 0.05, body: 0.1, ...o }), sr, { fin: 0.03, fout: 0.06 }); };
// a cow: lips shut on "mmm", the mouth opening into a long round "aaoo", the pitch lifting then sagging away
R3.moo = { sr: 12000, n: 4, make: (R, i) => cowish([[0, 98], [0.22, 118], [0.45, 152], [0.72, 146], [1, 92]], i % 2 ? 2.0 : 1.35, [[0, 250], [0.18, 300], [0.36, 640], [0.8, 580], [1, 380]], [[0, 760], [0.25, 820], [0.5, 1050], [1, 860]], 2150, { growl: [R.in(22, 30), 0.12], sub: 0.08 })(R) };
R3.calf = { sr: 12000, n: 2, make: cowish([[0, 210], [0.3, 285], [0.7, 270], [1, 205]], 0.85, [[0, 330], [0.3, 760], [1, 480]], [[0, 1050], [0.4, 1450], [1, 1150]], 2700, { jit: 0.016, breath: 0.07 }) };
// a water buffalo: a short, slack, nasal grunt
R3.buffalo = { sr: 12000, n: 3, make: cowish([[0, 74], [0.35, 96], [1, 66]], 0.75, [[0, 250], [0.4, 430], [1, 280]], [[0, 900], [0.5, 780], [1, 940]], 1900, { sub: 0.35, growl: [19, 0.35], breath: 0.1, jit: 0.025 }) };
// goats and sheep: the shake in the throat is quick and deep — "meh-eh-eh-eh"
R3.goat = { sr: 16000, n: 4, make: (R) => { const sr = 16000, p = R.in(0.82, 1.25), k = 1 / Math.sqrt(p);
  return finish(throat(sr, R.in(0.5, 0.95), R, { f0: [[0, 270 * p], [0.2, 335 * p], [0.7, 315 * p], [1, 250 * p]], env: [[0, 0], [0.1, 1], [0.7, 0.8], [1, 0]], formants: [[[[0, 480 * k], [0.2, 820 * k], [1, 680 * k]], 5, 1], [1850 * k, 7, 0.75], [2850 * k, 8, 0.45], [3900 * k, 8, 0.18]], jit: 0.012, shim: 0.1, vib: [R.in(9, 13), 0.035, 0.55], breath: 0.07, body: 0.05 }), sr, { fin: 0.01 }); } };
R3.sheep = { sr: 16000, n: 3, make: (R) => { const sr = 16000, p = R.in(0.85, 1.2);
  return finish(throat(sr, R.in(0.75, 1.25), R, { f0: [[0, 155 * p], [0.25, 185 * p], [1, 145 * p]], env: [[0, 0], [0.12, 1], [0.7, 0.75], [1, 0]], formants: [[[[0, 380], [0.18, 720], [1, 620]], 5, 1], [1480, 6, 0.6], [2500, 7, 0.35], [3500, 8, 0.15]], jit: 0.014, shim: 0.12, vib: [R.in(6.5, 8.5), 0.025, 0.5], breath: 0.09, body: 0.1 }), sr, { fin: 0.02 }); } };
// one bark: the jaw snaps open and shut on a rough shout of breath
R3.bark = { sr: 16000, n: 6, make: (R, i) => { const sr = 16000, big = i % 2 ? 1 : 1.28, f = R.in(400, 480) / big, d = R.in(0.13, 0.2);
  const x = throat(sr, d, R, { f0: [[0, f * 0.9], [0.22, f * 1.35], [0.6, f * 1.1], [1, f * 0.6]], env: [[0, 0], [0.07, 1], [0.4, 0.75], [1, 0]], formants: [[[[0, 520 / big], [0.25, 1050 / big], [1, 560 / big]], 3.6, 1], [[[0, 1450 / big], [0.3, 1950 / big], [1, 1500 / big]], 5, 0.8], [3000 / big, 6, 0.35]], jit: 0.035, shim: 0.25, sub: 0.3, breath: 0.35, drive: 0.6, body: 0.15 });
  mixIn(x, puff(sr, 0.03, R, { f: 1900, q: 0.7, env: [[0, 0], [0.1, 1], [1, 0]] }), 0, 0.25); return finish(x, sr); } };
// a cat: "mee-ow", the mouth opening on the way
R3.cat = { sr: 16000, n: 2, make: (R) => { const sr = 16000, p = R.in(0.9, 1.15); return finish(throat(sr, R.in(0.55, 0.85), R, { f0: [[0, 520 * p], [0.3, 690 * p], [0.7, 610 * p], [1, 450 * p]], env: [[0, 0], [0.15, 0.7], [0.45, 1], [1, 0]], formants: [[[[0, 480], [0.3, 700], [0.6, 1250], [1, 650]], 5, 1], [[[0, 2500], [0.4, 2300], [0.7, 1700], [1, 1150]], 6, 0.7], [3400, 7, 0.25]], jit: 0.008, breath: 0.05, body: 0.02 }), sr); } };
// a horse: the whinny shakes its way down from a squeal to a chuckle in the chest
R3.neigh = { sr: 16000, n: 2, make: (R) => { const sr = 16000, p = R.in(0.92, 1.1); return finish(throat(sr, R.in(1.5, 2.1), R, { f0: [[0, 620 * p], [0.12, 980 * p], [0.4, 820 * p], [0.75, 520 * p], [1, 260 * p]], env: [[0, 0], [0.08, 0.9], [0.5, 1], [0.8, 0.55], [1, 0]], formants: [[[[0, 900], [0.3, 1250], [1, 650]], 3.5, 1], [2100, 5, 0.6], [3200, 6, 0.35]], jit: 0.012, shim: 0.1, vib: [R.in(11, 14), 0.06, 0.6], breath: 0.13, body: 0.08 }), sr, { fin: 0.02 }); } };
// blowing through loose lips
R3.snort = { sr: 16000, n: 4, make: (R, i) => { const sr = 16000, d = R.in(0.45, 0.8), x = puff(sr, d, R, { f: [[0, 900], [0.3, 1300], [1, 500]], q: 0.45, env: [[0, 0], [0.1, 1], [0.5, 0.6], [1, 0]] }), f = R.in(19, 27); let ph = 0; for (let k = 0; k < x.length; k++) { ph += (f * (1 + 0.3 * Math.sin(k / sr * 9))) / sr; x[k] *= 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(TAU * ph), 2); }
  if (i % 2) mixIn(x, throat(sr, d * 0.8, R, { f0: [[0, 70], [1, 52]], env: HUMP, formants: [[300, 3, 1], [720, 4, 0.4]], jit: 0.04, sub: 0.3, breath: 0.1 }), 0, 0.7); return finish(x, sr); } };
// a donkey: one heave of the bray — a wheezing breath in, then the great "HAW" out
R3.bray = { sr: 16000, n: 3, make: (R) => { const sr = 16000, p = R.in(0.93, 1.08); return finish(seq(sr, [
  [0, throat(sr, 0.36, R, { f0: [[0, 560 * p], [0.5, 820 * p], [1, 640 * p]], env: [[0, 0], [0.3, 0.8], [1, 0]], formants: [[1500, 3, 1], [2600, 4, 0.6]], jit: 0.05, breath: 0.6, sub: 0.2, body: 0 }), 0.5],
  [0.4, throat(sr, 0.52, R, { f0: [[0, 240 * p], [0.3, 290 * p], [1, 200 * p]], env: [[0, 0], [0.1, 1], [0.7, 0.85], [1, 0]], formants: [[720, 4, 1], [1450, 5, 0.8], [2600, 6, 0.4]], jit: 0.03, shim: 0.2, sub: 0.35, growl: [34, 0.4], breath: 0.12, drive: 0.6 }), 1]]), sr); } };
// a camel: a long, wet, gargling groan
R3.camel = { sr: 12000, n: 3, make: (R) => { const sr = 12000, p = R.in(0.88, 1.15); return finish(throat(sr, R.in(1.2, 2), R, { f0: [[0, 92 * p], [0.35, 138 * p], [0.7, 118 * p], [1, 76 * p]], env: [[0, 0], [0.2, 1], [0.75, 0.8], [1, 0]], formants: [[[[0, 380], [0.4, 640], [1, 420]], 4, 1], [[[0, 1150], [0.5, 1350], [1, 1050]], 5, 0.6], [2500, 6, 0.25]], jit: 0.04, shim: 0.25, sub: 0.35, growl: [R.in(17, 24), 0.7], breath: 0.13, body: 0.2 }), sr, { fin: 0.04, fout: 0.08 }); } };
// an elephant: breath blasted down the trunk, brassy and splitting; and the rumble you feel more than hear
R3.trumpet = { sr: 24000, n: 2, make: (R) => { const sr = 24000, p = R.in(0.9, 1.1); return finish(throat(sr, R.in(1.0, 1.5), R, { f0: [[0, 330 * p], [0.12, 520 * p], [0.45, 590 * p], [0.75, 560 * p], [0.88, 640 * p], [1, 380 * p]], env: [[0, 0], [0.06, 1], [0.7, 0.9], [1, 0]], formants: [[[[0, 900], [0.3, 1250], [1, 950]], 2.5, 1], [2300, 3, 0.9], [3600, 4, 0.6], [5200, 5, 0.3]], jit: 0.02, shim: 0.25, sub: 0.25, growl: [R.in(42, 60), 0.4], breath: 0.25, drive: 1, body: 0.05 }), sr); } };
R3.rumble = { sr: 8000, n: 2, make: (R) => { const sr = 8000; return finish(throat(sr, R.in(1.8, 2.6), R, { f0: [[0, 25], [0.4, 33], [1, 23]], env: HUMP, formants: [[75, 1.5, 1], [170, 2, 0.8], [420, 3, 0.25]], jit: 0.03, shim: 0.15, breath: 0.04, body: 0.4 }), sr, { fin: 0.1, fout: 0.2 }); } };
// monkeys: the langur's far-carrying "whoop", and a macaque's scolding chatter (one note of it)
R3.langur = { sr: 12000, n: 3, make: (R) => { const sr = 12000, p = R.in(0.92, 1.1); return finish(throat(sr, R.in(0.24, 0.36), R, { f0: [[0, 260 * p], [0.35, 480 * p], [1, 340 * p]], env: [[0, 0], [0.25, 1], [0.7, 0.7], [1, 0]], formants: [[[[0, 420], [0.4, 620], [1, 440]], 5, 1], [1150, 5, 0.35], [2400, 6, 0.1]], jit: 0.01, breath: 0.08, body: 0.3 }), sr, { fin: 0.01 }); } };
R3.chatter = { sr: 24000, n: 5, make: (R) => { const sr = 24000, f = R.in(900, 1500); return finish(throat(sr, R.in(0.05, 0.12), R, { f0: [[0, f], [0.3, f * 1.3], [1, f * 0.75]], env: [[0, 0], [0.12, 1], [1, 0]], formants: [[R.in(1900, 2500), 3, 1], [3700, 4, 0.7], [5600, 5, 0.3]], jit: 0.05, shim: 0.3, sub: 0.3, breath: 0.4, drive: 0.5, body: 0 }), sr); } };
// the big cats
R3.roar = { sr: 12000, n: 2, make: (R) => { const sr = 12000, p = R.in(0.92, 1.1); const g = (t, d, a, b, lv) => [t, throat(sr, d, R, { f0: [[0, a * p], [0.3, b * p], [0.7, b * 0.85 * p], [1, a * 0.6 * p]], env: [[0, 0], [0.12, 0.9], [0.4, 1], [0.7, 0.7], [1, 0]], formants: [[[[0, 320], [0.3, 620], [0.6, 540], [1, 280]], 2.2, 1], [[[0, 950], [0.35, 1250], [1, 800]], 3, 0.75], [2300, 3.5, 0.4], [170, 1.5, 0.7]], jit: 0.07, shim: 0.4, sub: 0.5, growl: [R.in(24, 32), 0.55], breath: 0.35, drive: 1.2, body: 0.4 }), lv];
  return finish(seq(sr, [g(0, 0.4, 66, 88, 0.4), g(0.5, R.in(1.5, 1.9), 78, 132, 1), g(2.5, 0.55, 62, 84, 0.45), g(3.2, 0.42, 58, 74, 0.28)]), sr, { fin: 0.02, fout: 0.08 }); } };
R3.growl = { sr: 12000, n: 3, make: (R) => { const sr = 12000; return finish(throat(sr, R.in(1.3, 2.1), R, { f0: [[0, 48], [0.4, 60], [1, 44]], env: [[0, 0], [0.2, 0.9], [0.6, 1], [1, 0]], formants: [[270, 2.2, 1], [640, 3, 0.6], [1500, 3, 0.35], [2600, 3, 0.15]], jit: 0.07, shim: 0.4, sub: 0.3, growl: [R.in(21, 28), 0.6], breath: 0.3, drive: 0.8, body: 0.5 }), sr, { fin: 0.05, fout: 0.1 }); } };
R3.snarl = { sr: 16000, n: 3, make: (R) => { const sr = 16000; return finish(throat(sr, R.in(0.9, 1.4), R, { f0: [[0, 88], [0.5, 118], [1, 82]], env: [[0, 0], [0.12, 1], [0.6, 0.8], [1, 0]], formants: [[430, 2.5, 1], [1250, 3, 0.7], [2700, 4, 0.45]], jit: 0.06, shim: 0.4, sub: 0.4, growl: [R.in(28, 38), 0.55], breath: 0.4, drive: 0.8, body: 0.25 }), sr, { fin: 0.02 }); } };
// a leopard sawing wood: one stroke of the rasp, breath out or breath in
R3.saw = { sr: 12000, n: 3, make: (R, i) => { const sr = 12000, inb = i === 1; return finish(throat(sr, inb ? 0.26 : 0.34, R, { f0: inb ? 95 : [[0, 62], [0.5, 74], [1, 56]], env: HUMP, formants: inb ? [[900, 1.5, 1], [2000, 2, 0.5]] : [[380, 2, 1], [1100, 2.5, 0.8], [2400, 3, 0.3]], jit: 0.09, shim: 0.5, sub: 0.4, breath: inb ? 0.9 : 0.5, growl: [40, 0.4], drive: 0.6, body: 0.2 }), sr); } };
// wolf: a long rising, held, slowly sinking note; jackal: quick high wavering yelps
R3.howl = { sr: 12000, n: 3, make: (R) => { const sr = 12000, p = R.in(0.88, 1.16), d = R.in(2.8, 4.2); return finish(throat(sr, d, R, { f0: [[0, 290 * p], [0.16, 520 * p], [0.22, 505 * p], [0.68, 480 * p], [1, 310 * p]], env: [[0, 0], [0.14, 0.9], [0.6, 1], [0.85, 0.5], [1, 0]], formants: [[[[0, 420], [0.2, 620], [1, 460]], 4, 1], [1150, 5, 0.3], [2300, 6, 0.1]], jit: 0.004, shim: 0.04, vib: [R.in(4.2, 5.5), 0.008, 0.1], breath: 0.05, body: 0.15 }), sr, { fin: 0.05, fout: 0.15 }); } };
R3.jackal = { sr: 16000, n: 4, make: (R) => { const sr = 16000, p = R.in(0.85, 1.2); return finish(throat(sr, R.in(0.45, 0.95), R, { f0: [[0, 560 * p], [0.25, 940 * p], [0.6, 860 * p], [1, 620 * p]], env: [[0, 0], [0.12, 1], [0.7, 0.75], [1, 0]], formants: [[1050, 4, 1], [2150, 5, 0.4], [3200, 6, 0.15]], jit: 0.008, vib: [R.in(6, 9), 0.05, 0.25], breath: 0.05, body: 0.02 }), sr, { fin: 0.01 }); } };
// a hyena's giggle, one note of it
R3.cackle = { sr: 16000, n: 4, make: (R) => { const sr = 16000, p = R.in(0.88, 1.2); return finish(throat(sr, R.in(0.08, 0.16), R, { f0: [[0, 480 * p], [0.35, 720 * p], [1, 460 * p]], env: HUMP, formants: [[820, 4, 1], [1700, 5, 0.5], [2900, 6, 0.2]], jit: 0.02, sub: 0.15, breath: 0.12, body: 0.1 }), sr); } };
// spotted deer: a sharp alarm "kyow!"
R3.deer = { sr: 16000, n: 3, make: (R) => { const sr = 16000, p = R.in(0.9, 1.12); return finish(throat(sr, R.in(0.13, 0.2), R, { f0: [[0, 760 * p], [0.25, 1150 * p], [1, 620 * p]], env: [[0, 0], [0.08, 1], [0.5, 0.6], [1, 0]], formants: [[1250, 3, 1], [2500, 4, 0.6], [3900, 5, 0.25]], jit: 0.01, breath: 0.12, body: 0 }), sr); } };
R3.hiss = { sr: 24000, n: 2, make: (R) => finish(puff(24000, R.in(1.1, 1.6), R, { f: [[0, 3200], [0.3, 5200], [1, 3600]], q: 0.7, env: [[0, 0], [0.15, 1], [0.55, 0.7], [1, 0]], grain: 0.25 }), 24000) };

// ================= hooves, bells, wood and metal =================
R3.hoof = { sr: 12000, n: 5, make: (R) => { const sr = 12000, f = R.in(150, 230); return finish(seq(sr, [[0, struck(sr, 0.13, R, [[f, 0.07, 1], [f * 2.3, 0.05, 0.5], [f * 4.6, 0.025, 0.35]], { knock: 0.5, knockF: 1100, soft: 0.001 }), 1], [0.012, puff(sr, 0.07, R, { f: R.in(1200, 2200), q: 0.5, env: [[0, 1], [1, 0]], grain: 0.6 }), 0.3]]), sr, { fin: 0.0005 }); } };
R3.clop = { sr: 16000, n: 4, make: (R) => { const sr = 16000, f = R.in(680, 940); return finish(struck(sr, 0.12, R, [[f, 0.06, 1], [f * 1.7, 0.04, 0.55], [f * 2.9, 0.02, 0.3], [180, 0.05, 0.5]], { knock: 0.7, knockF: 2600 }), sr, { fin: 0.0005 }); } };
// a footfall on earth: heel, then the scuff of the sole over grit
R3.step = { sr: 16000, n: 6, make: (R) => { const sr = 16000; return finish(seq(sr, [[0, struck(sr, 0.1, R, [[R.in(85, 125), 0.07, 1], [R.in(200, 300), 0.04, 0.4]], { knock: 0.25, knockF: 700, soft: 0.002 }), 1], [0.004, puff(sr, R.in(0.07, 0.12), R, { f: [[0, R.in(700, 1100)], [1, R.in(1500, 2600)]], q: 0.5, env: [[0, 0], [0.15, 0.8], [0.4, 0.35], [0.6, 0.55], [1, 0]], grain: 0.75 }), 0.55]]), sr, { fin: 0.001 }); } };
const bell = (sr, D, f, modes, o) => (R) => { const k = R.in(0.94, 1.07); const m = []; for (const [r, d, a] of modes) { m.push([f * r * k, d, a]); if (r < 6 && d > 0.6) m.push([f * r * k * (1 + R.in(0.0015, 0.004)), d * 0.95, a * 0.6]); } return finish(struck(sr, D, R, m, o), sr, { fin: 0.0005, fout: D * 0.2 }); };
// a cow's bell of folded iron: short, hollow, clonking
R3.cowbell = { sr: 16000, n: 4, make: (R, i) => bell(16000, 0.5, i % 2 ? 560 : 690, [[1, 0.36, 1], [1.47, 0.26, 0.8], [2.09, 0.2, 0.5], [2.71, 0.18, 0.6], [3.9, 0.13, 0.5], [5.3, 0.09, 0.35]], { knock: 0.5, knockF: 2500 })(R) };
R3.goatbell = { sr: 24000, n: 3, make: (R) => bell(24000, 0.45, 1720, [[1, 0.4, 1], [1.62, 0.28, 0.6], [2.5, 0.2, 0.45], [3.8, 0.12, 0.25]], { knock: 0.25, knockF: 5000 })(R) };
// the strings of little round bells on a bullock's or a pony's neck, shaken once
R3.jingle = { sr: 24000, n: 3, make: (R) => { const sr = 24000, parts = []; for (let k = 0; k < 16; k++) { const f = R.in(2600, 6800); parts.push([Math.abs(R.g()) * 0.09, struck(sr, 0.16, R, [[f, 0.13, 1], [f * 1.51, 0.08, 0.5]], { knock: 0.2, knockF: 6000 }), R.in(0.2, 1)]); } return finish(seq(sr, parts), sr); } };
// the temple's cast bell: a deep hum, a strike note, and pairs of tones beating slowly against each other
R3.bell = { sr: 16000, n: 1, make: (R) => bell(16000, 5.2, 540, [[0.5, 5.5, 0.55], [1, 4.6, 1], [1.19, 3.4, 0.7], [1.5, 2.6, 0.35], [2, 2.6, 0.75], [2.52, 1.7, 0.35], [3.02, 1.3, 0.35], [4.1, 0.8, 0.22], [5.4, 0.5, 0.14], [6.8, 0.3, 0.1]], { knock: 0.3, knockF: 3000 })(R) };
// the level crossing's gong
R3.gong = { sr: 16000, n: 1, make: (R) => bell(16000, 1.1, 1040, [[1, 1.0, 1], [2.76, 0.5, 0.5], [5.4, 0.2, 0.2], [1.62, 0.6, 0.3]], { knock: 0.4, knockF: 4000 })(R) };
// a bicycle bell: a thumb on the lever spins two strikers inside a steel dome — "trrring, trrring"
R3.cyclebell = { sr: 32000, n: 2, make: (R) => {
  const sr = 32000, out = buf(sr, 1.5), f = R.in(2050, 2250);
  for (const [t0, n, g] of [[0, 11, 1], [0.42, 13, 0.95]]) { let t = t0, gap = 0.021; for (let k = 0; k < n; k++) { mixIn(out, struck(sr, 0.75, R, [[f, 0.6, 1], [f * 1.004, 0.55, 0.7], [f * 1.53, 0.35, 0.35], [f * 2.62, 0.3, 0.55], [f * 4.35, 0.14, 0.3], [f * 6.1, 0.07, 0.15]], { knock: 0.12, knockF: 7000 }), t * sr, g * (k === 0 ? 1 : R.in(0.45, 0.8)) * (1 - 0.4 * (k / n))); t += gap * R.in(0.9, 1.1); gap *= 1.05; } }
  return finish(out, sr, { fin: 0.0005, fout: 0.4 });
} };
R3.tock = { sr: 16000, n: 3, make: (R) => { const f = R.in(420, 560); return finish(struck(16000, 0.12, R, [[f, 0.06, 1], [f * 2.4, 0.04, 0.7], [f * 4.3, 0.025, 0.35]], { knock: 0.9, knockF: 1800 }), 16000, { fin: 0.0003 }); } }; // bat on ball
R3.tink = { sr: 32000, n: 3, make: (R) => { const f = R.in(2300, 2900); return finish(struck(32000, 0.3, R, [[f, 0.22, 1], [f * 1.58, 0.15, 0.6], [f * 2.33, 0.1, 0.45], [f * 3.6, 0.05, 0.2]], { knock: 0.6, knockF: 5000 }), 32000, { fin: 0.0003 }); } }; // trowel on brick
R3.axe = { sr: 16000, n: 3, make: (R) => { const f = R.in(240, 310); return finish(seq(16000, [[0, struck(16000, 0.2, R, [[f, 0.12, 1], [f * 2.1, 0.07, 0.8], [f * 3.6, 0.05, 0.5], [f * 6.2, 0.03, 0.3]], { knock: 0.9, knockF: 1500 }), 1], [0.03, puff(16000, 0.06, R, { f: 2600, env: [[0, 1], [1, 0]], grain: 0.8 }), 0.16]]), 16000, { fin: 0.0003 }); } };
R3.pot = { sr: 24000, n: 4, make: (R, i) => { const f = [620, 830, 1130, 940][i % 4] * R.in(0.94, 1.06), one = () => struck(24000, 0.7, R, [[f, 0.6, 1], [f * 1.006, 0.55, 0.6], [f * 2.27, 0.4, 0.6], [f * 3.61, 0.25, 0.4], [f * 5.1, 0.15, 0.25]], { knock: 0.4, knockF: 3500 }); return finish(seq(24000, i % 2 ? [[0, one(), 1]] : [[0, one(), 1], [R.in(0.1, 0.2), one(), 0.5]]), 24000, { fin: 0.0003, fout: 0.1 }); } };
R3.glass = { sr: 32000, n: 2, make: (R) => { const f = R.in(2700, 3300); return finish(struck(32000, 0.35, R, [[f, 0.25, 1], [f * 1.9, 0.14, 0.5], [f * 3.1, 0.08, 0.3]], { knock: 0.3, knockF: 7000 }), 32000, { fin: 0.0003 }); } };
// dry wood turning on dry wood: a stick-slip creak, each little catch ringing the timber
const creak = (sr, d, f0, F, R) => { const out = buf(sr, d + 0.05); let t = 0; while (t < d) { const u = t / d; mixIn(out, struck(sr, 0.035, R, F.map(([f, a]) => [f * R.in(0.98, 1.02), 0.022, a]), { knock: 0.12, knockF: 1500 }), t * sr, Math.sin(Math.PI * Math.min(1, u + 0.05)) * R.in(0.6, 1)); t += (1 / lin(f0, u)) * R.in(0.93, 1.07); } return out; };
R3.creak = { sr: 16000, n: 4, make: (R) => { const a = R.in(65, 110); return finish(creak(16000, R.in(0.25, 0.5), [[0, a], [0.5, a * 1.7], [1, a * 1.2]], [[R.in(420, 560), 1], [R.in(900, 1150), 0.8], [R.in(1900, 2300), 0.35]], R), 16000); } };
R3.swing = { sr: 16000, n: 2, make: (R) => finish(creak(16000, 0.55, [[0, 260], [0.5, 380], [1, 300]], [[1150, 1], [2250, 0.5]], R), 16000) };
// a hand pump: the handle's dry squeak, the clank at the bottom, the water coming in a gush
R3.pump = { sr: 24000, n: 3, make: (R) => { const sr = 24000, parts = [[0, creak(sr, 0.32, [[0, 210], [1, 330]], [[820, 0.8], [1740, 1], [2900, 0.4]], R), 0.35], [0.36, struck(sr, 0.35, R, [[310, 0.16, 1], [545, 0.2, 0.8], [1240, 0.14, 0.5], [2180, 0.08, 0.3]], { knock: 0.6, knockF: 1500 }), 0.8], [0.42, puff(sr, 0.6, R, { f: [[0, 1500], [1, 900]], q: 0.5, env: [[0, 0], [0.2, 1], [0.6, 0.5], [1, 0]], grain: 0.5 }), 0.35]]; for (let k = 0; k < 14; k++) parts.push([0.45 + R() * 0.5, bubble(sr, R, R.in(400, 1500)), R.in(0.08, 0.3)]); return finish(seq(sr, parts), sr); } };
R3.broom = { sr: 16000, n: 3, make: (R) => finish(puff(16000, R.in(0.32, 0.45), R, { f: [[0, 2100], [0.5, 3300], [1, 2300]], q: 0.6, env: [[0, 0], [0.35, 1], [0.7, 0.6], [1, 0]], grain: 0.85 }), 16000) };
R3.slap = { sr: 16000, n: 3, make: (R) => { const sr = 16000; return finish(seq(sr, [[0, struck(sr, 0.12, R, [[R.in(160, 220), 0.06, 1], [620, 0.03, 0.5]], { knock: 1, knockF: 1300 }), 1], [0.01, puff(sr, 0.16, R, { f: 1900, q: 0.5, env: [[0, 1], [0.3, 0.3], [1, 0]], grain: 0.6 }), 0.4]]), sr, { fin: 0.0005 }); } }; // wet cloth on a washing stone
R3.ball = { sr: 12000, n: 2, make: (R) => { const f = R.in(150, 190); return finish(struck(12000, 0.14, R, [[f, 0.1, 1], [f * 2.05, 0.05, 0.5], [f * 4.8, 0.03, 0.4]], { knock: 0.35, knockF: 900 }), 12000, { fin: 0.0005 }); } };
// the tea stall: a pan on a pressure stove — a steady soft roar and the milk coming to the boil
R3.kettle = { sr: 16000, n: 1, make: (R) => { const sr = 16000, x = puff(sr, 4.5, R, { f: 520, q: 0.5, env: 1 }), y = puff(sr, 4.5, R, { f: 3600, q: 1.4, env: 1 }); mixIn(x, y, 0, 0.25); const out = loopable(x, sr, 0.4); level(out, 0.6); for (let k = 0; k < 150; k++) wrapIn(out, bubble(sr, R, R.in(260, 900), { rise: 0.4 }), R() * out.length, 0.25 * R()); return level(out); } };

// ================= trains =================
// one axle over a rail joint: steel dropping on steel, with the weight of the coach behind it
R3.clack = { sr: 16000, n: 5, make: (R) => { const sr = 16000; return finish(struck(sr, 0.2, R, [[R.in(74, 92), 0.11, 0.5], [R.in(190, 240), 0.08, 0.8], [R.in(520, 640), 0.06, 1], [R.in(1150, 1450), 0.045, 0.75], [R.in(2300, 2900), 0.035, 0.42], [R.in(4100, 5000), 0.02, 0.16]], { knock: 0.7, knockF: 1700, soft: 0.0008 }), sr, { fin: 0.0005 }); } };
// the engine's breath: each stroke blasts its steam up the chimney
R3.chuff = { sr: 16000, n: 4, make: (R) => { const sr = 16000, d = R.in(0.4, 0.5); return finish(seq(sr, [[0, puff(sr, d, R, { f: [[0, 700], [0.1, 950], [1, 330]], q: 0.45, env: [[0, 0], [0.04, 1], [0.25, 0.5], [1, 0]], grain: 0.35 }), 0.9], [0, puff(sr, d * 0.8, R, { f: 3400, q: 0.5, env: [[0, 0], [0.08, 1], [1, 0]] }), 0.16], [0, struck(sr, 0.25, R, [[R.in(58, 72), 0.16, 1], [R.in(120, 140), 0.1, 0.5]], { knock: 0, soft: 0.006 }), 0.55]]), sr, { fin: 0.002 }); } };
// the whistle: several pipes blown at once from one cap — a chord that swells up into tune on a rush of steam
R3.whistle = { sr: 24000, n: 2, make: (R, i) => {
  const sr = 24000, d = i ? 0.7 : 1.7, out = buf(sr, d + 0.45), n = out.length, P = [[277.2, 1], [349.2, 0.9], [415.3, 0.8], [554.4, 0.45]].map(([f, a]) => ({ f: f * R.in(0.997, 1.003), a, ph: R(), at: R.in(0, 0.05), w: 0 })), air = new Res(sr, 1100, 0.7), air2 = new Res(sr, 3300, 0.6);
  for (let k = 0; k < n; k++) {
    const t = k / sr, on = clamp(t / 0.16, 0, 1), off = clamp((d - t) / 0.35 + 1, 0, 1); let s = 0;
    for (const q of P) { if ((k & 31) === 0) q.w += (R.g() - q.w) * 0.02; const e = clamp((t - q.at) / 0.2, 0, 1), press = 0.9 + 0.1 * (1 - (1 - e) ** 2) - 0.05 * (1 - off); q.ph += (q.f * press * (1 + q.w * 0.004)) / sr; const x = TAU * q.ph; s += q.a * e * (Math.sin(x) + 0.32 * Math.sin(2 * x) + 0.24 * Math.sin(3 * x) + 0.09 * Math.sin(4 * x) + 0.05 * Math.sin(5 * x)); }
    const w = R() * 2 - 1; air.run(w); air2.run(w);
    out[k] = (s * (0.92 + 0.08 * Math.sin(TAU * 5.3 * t)) + (air.bp * 0.9 + air2.bp * 0.45) * (1.5 - 0.8 * on)) * on * off * off;
  }
  return finish(out, sr, { fin: 0.01, fout: 0.05 });
} };

// ================= horns =================
// An electric disc horn: a coil slaps a steel plate back and forth a few hundred times a second. It starts and stops
// almost at once and holds dead steady; the plate and its trumpet throw most of the sound out at 1.5–4 kHz.
const disc = (f, notes, sr, shape, o = {}) => (R, i) => { // (two notes a semitone or a third apart: a pair of horns)
  const presses = notes[i % notes.length], parts = [], k = R.in(0.992, 1.008);
  for (const [t, d, g = 1] of presses) parts.push([t, buzz(sr, d, R, f.map((x) => x * k), shape, { up: 0.004, down: 0.014, flutter: 0.015, ...o }), g]);
  return finish(seq(sr, parts, 0.02), sr, { fin: 0.0005, fout: 0.004 });
};
const BRIGHT = (a, b, g = 1.5) => sum(() => 0.32, peak(a, a * 0.3, g), peak(b, b * 0.22, g * 0.7));
// the motorbike: one small disc, about 440 Hz, thin and nasal — "beep", or "bip-beeep"
R3.hornBike = { sr: 24000, n: 3, make: disc([440], [[[0, 0.14], [0.21, 0.42]], [[0, 0.5]], [[0, 0.17], [0.25, 0.2]]], 24000, BRIGHT(1900, 3100, 1.7), { top: 4700, tilt: 0.55 }) };
// the scooter: smaller still, higher and lighter
R3.hornScooter = { sr: 24000, n: 3, make: disc([535], [[[0, 0.11], [0.17, 0.26]], [[0, 0.32]], [[0, 0.1], [0.15, 0.1]]], 24000, BRIGHT(2400, 3700, 1.4), { top: 5200, tilt: 0.7 }) };
// the car: a low horn and a high one sounded together
R3.hornCar = { sr: 24000, n: 3, make: disc([405, 508], [[[0, 0.16], [0.24, 0.5]], [[0, 0.55]], [[0, 0.18], [0.27, 0.2]]], 24000, BRIGHT(1500, 2700, 1.3), { top: 6500, tilt: 0.7 }) };
R3.hornJeep = { sr: 24000, n: 3, make: disc([338, 412], [[[0, 0.18], [0.27, 0.4]], [[0, 0.5]], [[0, 0.15], [0.23, 0.18]]], 24000, BRIGHT(1250, 2300, 1.4), { top: 5500, tilt: 0.7 }) };
R3.hornTractor = { sr: 16000, n: 2, make: disc([286], [[[0, 0.22], [0.32, 0.5]], [[0, 0.6]]], 16000, BRIGHT(980, 1900, 1.5), { top: 4200, tilt: 0.75, flutter: 0.05 }) };
// the e-rickshaw: a cheap little electronic sounder, two notes swapped about: "pee-po-pee"
R3.hornErick = { sr: 32000, n: 2, make: (R, i) => { const sr = 32000, sh = sum(() => 0.12, peak(2700, 900, 1.6), peak(4600, 700, 0.6)); const n = (t, d, f) => [t, buzz(sr, d, R, [f], sh, { up: 0.003, down: 0.008, top: 9500, tilt: 0.5, flutter: 0.005 })]; return finish(seq(sr, i ? [n(0, 0.13, 905), n(0.15, 0.13, 720), n(0.3, 0.2, 905)] : [n(0, 0.12, 905), n(0.19, 0.24, 905)], 0.03), sr, { fin: 0.0005, fout: 0.004 }); } };
// a rubber bulb and a brass reed: the reed has to be blown up to its note, and droops as the bulb gives out
const bulb = (f, F, sr) => (R, i) => { const one = (d, g) => { const x = throat(sr, d, R, { f0: [[0, f * 0.82], [0.16, f * 1.02], [0.6, f], [1, f * 0.84]], env: [[0, 0], [0.09, 1], [0.55, 0.85], [0.85, 0.35], [1, 0]], formants: F, jit: 0.004, shim: 0.03, breath: 0.06, oq: 0.4, body: 0.1, drive: 0.5 }); for (let k = 0; k < x.length; k++) x[k] *= g; return x; };
  return finish(seq(sr, i % 2 ? [[0, one(0.34, 1)]] : [[0, one(0.24, 0.9)], [0.33, one(0.3, 1)]]), sr); };
R3.hornBulb = { sr: 24000, n: 3, make: bulb(292, [[880, 2.6, 0.85], [1750, 3, 1.25], [2900, 3.5, 0.9], [4100, 4, 0.4]], 24000) };
R3.hornCart = { sr: 16000, n: 2, make: bulb(208, [[640, 2.6, 0.85], [1300, 3, 1.1], [2250, 3.5, 0.8], [3300, 4, 0.35]], 16000) }; // a longer brass trumpet, a bigger bulb
// air horns: compressed air through trumpets, the note arriving as the pressure does
const air = (f, notes, F) => (R, i) => { const sr = 24000, parts = []; for (const [t, d] of notes[i % notes.length]) { const x = buzz(sr, d, R, f, F, { up: 0.045, down: 0.09, bendIn: 0.07, bendOut: 0.05, top: 6500, tilt: 0.6, flutter: 0.03 }); level(x, 1); mixIn(x, puff(sr, d, R, { f: 1700, q: 0.5, env: [[0, 0], [0.08, 1], [0.3, 0.4], [1, 0.1]] }), 0, 0.12); parts.push([t, x]); } return finish(seq(sr, parts, 0.04), sr, { fin: 0.004 }); };
R3.hornBus = { sr: 24000, n: 3, make: air([311, 370, 466], [[[0, 0.3], [0.42, 0.8]], [[0, 0.95]], [[0, 0.28], [0.38, 0.3]]], sum(() => 0.35, peak(700, 300, 1.2), peak(1500, 500, 0.9), peak(2800, 700, 0.35))) };
R3.hornTruck = { sr: 24000, n: 2, make: air([185, 233, 277], [[[0, 0.35], [0.5, 0.9]], [[0, 1.1]]], sum(() => 0.35, peak(480, 220, 1.4), peak(1100, 400, 0.9), peak(2200, 600, 0.3))) };

// ================= passing engines =================
// what a motor sounds like from the roadside: the beat of its exhaust, the pipe it comes out of, the clatter above
const motor = (rate, F, noise, odd) => (R) => { const sr = 12000, N = 26, gaps = Array.from({ length: N }, () => (1 / rate) * R.in(0.97, 1.03)), D = gaps.reduce((a, b) => a + b, 0), out = buf(sr, D); let t = 0;
  for (let k = 0; k < N; k++) { const g = (k % 2 ? odd : 1) * R.in(0.85, 1.1); wrapIn(out, struck(sr, 0.08, R, F, { knock: noise, knockF: 1500 }), t * sr, g); wrapIn(out, puff(sr, 0.03, R, { f: 700, q: 0.5, env: [[0, 1], [1, 0]] }), t * sr, noise * 0.5 * g); t += gaps[k]; }
  return level(out); };
R3.engPetrol = { sr: 12000, n: 1, make: motor(38, [[128, 0.04, 1], [310, 0.03, 0.6], [760, 0.015, 0.35]], 0.25, 0.8) };
R3.engDiesel = { sr: 12000, n: 1, make: motor(24, [[74, 0.06, 1], [165, 0.045, 0.8], [420, 0.02, 0.4], [1900, 0.008, 0.2]], 0.4, 0.88) };

export const RECIPES = R3;
export function render(name, i, seed, p) { const r = R3[name]; return { sr: r.sr, data: r.make(rngOf(seed), i, p) }; }
