// What there is to hear, here and now. Four times a second this looks at the hour, the season, the weather and what's
// near (trees, crops, water, houses, a road, the line) and keeps the steady sounds at their proper strength; and it
// has a small cast of birds, frogs, dogs and people at their chores, each in its own place, who call now and then.
// There's more silence than sound in it on purpose.
import { Ambience } from '../audio.js';
const P = Ambience.prototype, R = Math.random;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const pick = (l) => l[Math.floor(R() * l.length)];
const fade = (ref, reach) => (d) => (ref / (ref + d)) * clamp((reach - d) / (reach * 0.35)); // (loudness by distance: halved at ref, gone by reach)
const run = (n, a, b, l = [0.6, 1], r = [0.96, 1.04]) => { const o = []; let t = 0; for (let k = 0; k < n; k++) { o.push([t, l[0] + (l[1] - l[0]) * R(), r[0] + (r[1] - r[0]) * R()]); t += a + (b - a) * R(); } return o; };

// ================= birds =================
// how each kind sings: what it says, how long it rests (seconds), how far it carries, and how much it's about at
// dawn, in the forenoon and afternoon, in the noon heat, and at dusk
const BIRDS = {
  sparrow: { rest: [4, 11], far: 45, ref: 9, when: [1.5, 1, 0.5, 0.7], say: () => ({ notes: run(3 + Math.floor(R() * 9), 0.14, 0.6, [0.3, 1], [0.86, 1.14]) }) },
  bulbul: { rest: [8, 21], far: 90, ref: 18, when: [1.7, 0.9, 0.25, 0.8], say: () => ({ notes: R() < 0.4 ? [[0, 1], [1.1 + R() * 0.5, 0.85]] : [[0]] }) },
  myna: { rest: [8, 20], far: 90, ref: 16, when: [1.1, 0.7, 0.3, 1.6], say: () => ({ notes: R() < 0.5 ? [[0, 1], [1.2 + R(), 0.8]] : [[0]] }) },
  koel: { rest: [26, 65], far: 220, ref: 45, when: [1.2, 0.35, 0.12, 0.35], say: () => { const n = 3 + Math.floor(R() * 4), o = [], v = Math.floor(R() * 2); let t = 0; for (let k = 0; k < n; k++) { const u = k / (n - 1); o.push([t, 0.35 + 0.65 * u, 0.9 + 0.2 * u, v]); t += 1.02 - 0.2 * u + R() * 0.05; } return { notes: o, wet: 1.5 }; } }, // (each "ku-oo" higher and louder than the last, then it stops short)
  dove: { rest: [9, 24], far: 110, ref: 22, when: [0.9, 0.9, 0.7, 0.6], say: () => { const v = Math.floor(R() * 3); return { notes: run(1 + Math.floor(R() * 3), 1.7, 2, [0.8, 1], [0.99, 1.01]).map((x) => [...x, v]) }; } },
  crow: { rest: [9, 28], far: 200, ref: 32, when: [1, 0.7, 0.35, 1.3], say: () => ({ notes: run(1 + Math.floor(R() * 4), 0.45, 0.8, [0.7, 1], [0.96, 1.03]) }) },
  parakeet: { rest: [18, 50], far: 160, ref: 28, when: [0.7, 0.5, 0.15, 1.4], fly: 11, say: () => ({ notes: run(6 + Math.floor(R() * 10), 0.12, 0.5, [0.25, 1], [0.86, 1.14]) }) }, // (a flock going over)
  barbet: { rest: [18, 45], far: 220, ref: 40, when: [0.3, 0.7, 0.9, 0.1], say: () => { const n = 9 + Math.floor(R() * 16), g = 0.42 + R() * 0.12, o = []; for (let k = 0; k < n; k++) o.push([k * g, 0.5 + 0.5 * Math.min(1, k / 4), 1]); return { notes: o }; } },
  peacock: { rest: [40, 110], far: 380, ref: 60, when: [0.8, 0.2, 0.03, 0.8], say: () => ({ notes: run(2 + Math.floor(R() * 3), 1.2, 1.6, [0.8, 1], [0.98, 1.02]), wet: 1.5 }) },
  lapwing: { rest: [35, 100], far: 260, ref: 42, when: [0.5, 0.15, 0.05, 1], fly: 7, say: () => ({ notes: run(1 + Math.floor(R() * 3), 1.1, 1.5, [0.7, 1], [0.99, 1.01]) }) },
  langur: { rest: [50, 130], far: 300, ref: 55, when: [1, 0.4, 0.15, 0.7], say: () => { const o = []; let t = 0; for (let k = 0; k < 5 + Math.floor(R() * 5); k++) { o.push([t, 0.5 + R() * 0.5, 0.92 + 0.02 * k + R() * 0.03]); t += 0.5 + R() * 0.25; } return { notes: o, wet: 1.6 }; } },
};
function castBirds(A, pl) {
  const j = pl.jungle > 0.4, houses = pl.homes?.length > 0, warm = pl.season === 'spring' || pl.season === 'summer', open = (pl.trees?.length ?? 0) < 3, l = [];
  const add = (k, w) => { for (let i = 0; i < w; i++) l.push(k); };
  add('bulbul', 3); add('dove', 3); add('crow', houses ? 2 : 1.5); add('myna', open ? 1 : 2); add('parakeet', 1.5); if (houses) add('sparrow', 4);
  if (warm) { add('koel', 2); add('barbet', 2); } if (open) add('lapwing', 1.5); if (j) { add('langur', 2); add('peacock', 2); add('koel', 1); }
  void A; return pick(l);
}
P._birds = function (t, much, pl) {
  // the hour's share for each kind (in the menu's fixed moods, the hour stands still)
  const h = this.auto ? pl.hour ?? 16 : this.themeKey === 'dawn' ? 6.4 : 15.5;
  const w = [(1 - ss(6.6, 8.2, h)) * ss(4.7, 5.6, h), ss(6.8, 8.5, h) * (1 - ss(10.8, 12, h)) + ss(13.8, 15.5, h) * (1 - ss(17.4, 18.2, h)), ss(10.8, 12, h) * (1 - ss(13.8, 15.5, h)), ss(17.2, 18, h) * (1 - ss(18.8, 19.4, h))];
  if (this.auto) much = pl.night ? Math.min(much, 0) : Math.max(much, w[3] * 0.55 * (pl.rain > 0.1 ? 0 : 1), pl.jungle * 0.7 * (1 - clamp(pl.rain * 2)));
  much *= 1 - 0.94 * clamp((this.rainNow ?? 0) * 1.8);
  const S = (this.singers ??= []), want = much < 0.02 ? 0 : Math.round(clamp(2 + much * 4, 1, 8));
  while (S.length > want) S.pop();
  for (let k = 0; k < want; k++) {
    let b = S[k]; const d = b ? Math.hypot(b.x - this.L.x, b.z - this.L.z) : 1e9;
    if (!b || t > b.gone || d > BIRDS[b.kind].far) { // another bird, in another tree
      let kind; for (let n = 0; n < 6; n++) { kind = castBirds(this, pl); if (S.filter((q) => q.kind === kind).length < (kind === 'koel' ? 1 : 2)) break; } const B = BIRDS[kind]; let x, z; const tr = pl.trees?.length && R() < 0.85 ? pick(pl.trees) : null;
      if (kind === 'sparrow' && pl.homes?.length) { const H = pick(pl.homes); x = H.x + (R() - 0.5) * 8; z = H.z + (R() - 0.5) * 8; }
      else if (tr && B.far < 120) { x = tr.x; z = tr.z; }
      else { const a = R() * 6.283, r = B.ref * (0.7 + R() * 2.4); x = this.L.x + Math.sin(a) * r; z = this.L.z + Math.cos(a) * r; }
      S[k] = b = { kind, x, z, tone: 0.93 + R() * 0.14, next: t + (S.length > 1 || b ? R() * B.rest[0] : 0.5 + R()), gone: t + 50 + R() * 140 }; continue;
    }
    if (t < b.next) continue;
    if (t - b.next > 1.5) { b.next = t + R() * BIRDS[b.kind].rest[0]; continue; } // (the game was paused: they don't all start at once)
    const B = BIRDS[b.kind], m = much * (w[0] * B.when[0] + w[1] * B.when[1] + w[2] * B.when[2] + w[3] * B.when[3] || 0.4);
    const rest = (B.rest[0] + R() * (B.rest[1] - B.rest[0])) / clamp(m, 0.16, 1.5);
    b.next = t + rest; if (m < 0.25 && R() > m * 4) continue;
    let at = b; if (B.fly) { const a = R() * 6.283, v = B.fly, s = this.ctx.currentTime, x0 = b.x, z0 = b.z, vx = Math.sin(a) * v, vz = Math.cos(a) * v; at = () => { const u = this.ctx.currentTime - s; return { x: x0 + vx * u, z: z0 + vz * u, vx, vz }; }; b.x += vx * 6; b.z += vz * 6; }
    this.play(b.kind, { at, fall: fade(B.ref, B.far), rate: b.tone, ...B.say() });
    // another of the same kind, further off, takes it up
    if (R() < 0.25 && !B.fly) { const a = R() * 6.283, r = B.ref * 2.2; this.play(b.kind, { at: { x: this.L.x + Math.sin(a) * r, z: this.L.z + Math.cos(a) * r }, fall: fade(B.ref, B.far), rate: b.tone * (0.95 + R() * 0.1), ...B.say(), t: 2 + R() * 3 }); }
  }
};

// ================= every quarter of a second =================
// gust: the wind · river: metres to running water · near: { temple, cow } · pl: everything about the place (sound/place.js)
P.update = function (gust, river, near, pl = {}) {
  if (!this.ctx) return;
  this.place = pl;
  const T = this.theme, t = this.ctx.currentTime, dt = Math.min(1, t - (this._ut ?? t)); this._ut = t;
  const auto = this.auto;
  this.setSpace(pl.space ?? 'open');
  // rain: in "match the weather" it's what is falling; the menu's rain mood is a steady shower
  const rain = auto ? pl.rain ?? 0 : T.rain * 0.75; this.rainNow = rain;
  this.damp = rain > 0.1 ? Math.min(1, (this.damp ?? 0) + dt * 0.06 * (0.4 + rain)) : Math.max(0, (this.damp ?? 0) - dt / 200);
  if (this.deaf) { for (const k of [...this.beds.keys()]) if (k !== 'road') this.bed(k, 0); return; }

  // ---- wind: a low soft push, and what it moves: leaves, palms, standing crops ----
  const wv = Math.min(1.8, gust) * T.wind, g15 = Math.pow(Math.min(1.8, gust) * (0.35 + T.wind), 1.4), sway = 0.75 + 0.25 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 2);
  const leaf = pl.season === 'winter' ? 0.35 : pl.season === 'autumn' ? 0.9 : 1, dry = pl.season === 'autumn' || pl.season === 'summer';
  this.bed('windL', wv * 0.085 * sway, { pan: -0.7, cut: 190 + wv * 480 });
  this.bed('windR', wv * 0.085 * (1.5 - sway), { pan: 0.7, cut: 210 + wv * 430 });
  this.bed('rush', wv > 0.5 ? (wv - 0.5) * 0.05 * sway : 0, { cut: 500 + wv * 500 });
  const lt = g15 * leaf * (0.12 + 0.88 * (pl.green ?? 0.3)) * 0.07;
  this.bed('leafL', lt * sway, { pan: -0.55, rate: dry ? 1.12 : 0.92 });
  this.bed('leafR', lt * (1.4 - sway * 0.6), { pan: 0.6, rate: dry ? 1.02 : 0.84 });
  this.bed('crop', (pl.crop ?? 0) * g15 * 0.045 * sway);
  this.bed('palm', (pl.palm ?? 0) * g15 * 0.07 * (1.3 - sway * 0.5), { pan: -0.2 });

  // ---- water ----
  const rk = clamp(1 - (river - 4) / 60);
  this.bed('river', rk * rk * rk * 0.2, { at: pl.waterAt && river > 3 ? pl.waterAt : null, tc: 0.5 });
  this.bed('riverLow', rk * rk * 0.07, { at: pl.waterAt && river > 3 ? pl.waterAt : null, tc: 0.5 });
  if (river < 16 && R() < 0.05) this.play('drip', { at: pl.waterAt ?? null, v: 0.4 + R() * 0.8, rate: 0.5 + R() * 0.3 });

  // ---- rain ----
  if (rain > 0.02 || this.beds.has('wash')) {
    const r = clamp(rain), under = pl.roof ? 1 : 0, sw = 0.82 + 0.18 * Math.sin(t * 0.23) * Math.sin(t * 0.071);
    this.bed('wash', Math.pow(r, 1.5) * 0.22 * sw * (under ? 0.55 : 1), { tc: 1.4 });
    this.bed('dropsL', Math.pow(r, 0.75) * 0.25 * (under ? 0.4 : 1), { pan: -0.7, rate: 0.95, tc: 1.2 });
    this.bed('dropsR', Math.pow(r, 0.75) * 0.25 * (under ? 0.4 : 1), { pan: 0.7, rate: 1.06, tc: 1.2 });
    this.bed('pour', r > 0.5 ? (r - 0.5) * 0.3 * sw : 0, { tc: 1.6 });
    this.bed('onLeaves', Math.sqrt(r) * (pl.green ?? 0) * 0.22, { tc: 1.2 });
    const H = pl.nearHome, hn = H ? clamp(1 - (H.d - 4) / 14) : 0, tn = pl.tinAt ? clamp(1 - (pl.tinAt.d - 3) / 16) : 0;
    this.bed('onThatch', Math.sqrt(r) * (under === 1 && pl.roof !== 'tin' ? 0.5 : hn * 0.22), { at: under ? null : H, tc: 0.8 });
    this.bed('onTin', Math.sqrt(r) * (pl.roof === 'tin' ? 0.42 : pl.space === 'cab' ? 0.2 : tn * 0.2), { at: under || pl.space === 'cab' ? null : pl.tinAt, tc: 0.8 });
  }
  // afterwards, the trees and eaves go on dripping for a few minutes, slower and slower
  if (rain < 0.12 && this.damp > 0.05 && R() < this.damp * (0.15 + 0.6 * (pl.green ?? 0.3) + (pl.nearHome?.d < 14 ? 0.35 : 0))) {
    const c = pl.nearHome?.d < 14 && R() < 0.5 ? pl.nearHome : pl.trees?.length ? pick(pl.trees) : null, a = R() * 6.283, x = (c?.x ?? this.L.x) + Math.sin(a) * 3.5, z = (c?.z ?? this.L.z) + Math.cos(a) * 3.5;
    this.play(R() < 0.6 ? 'tap' : 'drip', { at: { x, z }, fall: fade(7, 40), v: 0.5 + R() * 0.8, rate: 0.85 + R() * 0.4, wet: 0.3 });
  }
  // a storm: besides the lightning you see, it mutters away far off
  if (pl.storm) { if (t > (this.nextFar ??= t + 6 + R() * 12)) { this.nextFar = t + 18 + R() * 30; const a = R() * 6.283, d = 2200 + R() * 4500; this.thunder(d, { x: this.L.x + Math.sin(a) * d, z: this.L.z + Math.cos(a) * d }); } } else this.nextFar = undefined;

  // ---- insects ----
  const jn = pl.jungle ?? 0, cold = pl.season === 'winter' ? 0.45 : 1, wetQ = 1 - 0.8 * clamp(rain * 1.5), cr = Math.max(T.crickets, jn * (pl.night ? 0.9 : 0.3)) * cold * wetQ;
  this.bed('crickA', cr * 0.068 * (0.8 + 0.2 * Math.sin(t * 0.05)), { pan: -0.65, tc: 1.5 });
  this.bed('crickB', cr * 0.055 * (0.55 + 0.45 * Math.sin(t * 0.037 + 1)), { pan: 0.7, tc: 1.5 });
  this.bed('crickC', cr * 0.011 * (0.5 + 0.5 * Math.sin(t * 0.029 + 4)), { pan: 0.25, tc: 1.8 });
  const ci = (Math.max(T.cicada, jn * (pl.night ? 0.15 : 0.7)) * wetQ);
  this.bed('cicada', ci * 0.14 * (0.6 + 0.4 * Math.sin(t * 0.11)), { pan: -0.5, tc: 1.8 });
  this.bed('cicada2', ci * 0.1 * (0.6 + 0.4 * Math.sin(t * 0.083 + 2)), { pan: 0.6, tc: 1.8 });

  this._birds(t, T.birds, pl);
  this._night(t, T, river, rain, pl);

  // ---- the temple bell: rung as you come up to the temple, now and then while you linger, rarely from afar ----
  const dT = near?.temple ?? 999, tp = pl.templeAt ?? null;
  if (dT < 11) {
    if (!this.atTemple || t > this.nextBell) { const v = 0.55 + 0.25 * (1 - dT / 11), n = this.atTemple ? 1 + Math.floor(R() * 2) : 3; this.play('bell', { at: tp, v, notes: run(n, 0.9, 1.25, [0.7, 1], [0.999, 1.001]) }); this.nextBell = t + 9 + R() * 12; }
    this.atTemple = true;
  } else { if (dT > 14) this.atTemple = false; if (dT < 260 && !pl.night && R() < 0.0014 * (pl.hour < 8 || pl.hour > 17.5 ? 2.5 : 1)) this.play('bell', { at: tp, fall: fade(28, 300), notes: run(2 + Math.floor(R() * 4), 1.1, 1.5, [0.6, 1], [0.999, 1.001]), wet: 1.6 }); }
  // the cows near you low every so often
  if ((near?.cow ?? 99) < 45 && t > (this.nextMoo ?? 0)) { this.play('moo', { at: pl.cowAt ?? null, v: Math.max(0.25, 1 - near.cow / 45) * 0.8 }); this.nextMoo = t + 18 + R() * 30; }
};

// ================= the night =================
P._night = function (t, T, river, rain, pl) {
  // frogs: only where there's water, or after rain; two or three of them, answering
  const water = Math.min(river, pl.pond ?? 999), fr = T.frogs > 0 || (pl.night && this.damp > 0.2) ? Math.max(T.frogs, 0.4) * clamp(Math.max(1 - (water - 10) / 60, this.damp * 0.75, rain * 0.6)) : 0;
  if (fr > 0.05 && t > (this.nextFrog ?? 0) && !(rain > 0.9 && R() < 0.5)) {
    const F = (this.frogs ??= []); if (F.length < 4 || R() < 0.08) { const a = R() * 6.283, r = 9 + R() * 38, w = water < 60 ? (water === river ? pl.waterAt : pl.pondAt) : null; F.unshift({ x: (w?.x ?? this.L.x) + Math.sin(a) * r * (w ? 0.6 : 1), z: (w?.z ?? this.L.z) + Math.cos(a) * r * (w ? 0.6 : 1), i: Math.floor(R() * 5), k: 0.9 + R() * 0.2 }); F.length = Math.min(F.length, 5); }
    const f = pick(F); this.play(f.i === 4 ? 'combfrog' : 'frog', { at: f, fall: fade(16, 110), rate: f.k, notes: f.i === 4 ? null : run(1 + Math.floor(R() * 4), 0.5, 0.75, [0.7, 1], [0.99, 1.01]).map((x) => [...x, f.i]) });
    this.nextFrog = t + (0.7 + R() * 3.2) / fr;
  }
  if (T.owl > 0 && (pl.night || !this.auto) && t > (this.nextOwl ??= t + 9 + R() * 15)) {
    const c = pl.trees?.length ? pick(pl.trees) : null, a = R() * 6.283; this.play('owl', { at: c ?? { x: this.L.x + Math.sin(a) * 45, z: this.L.z + Math.cos(a) * 45 }, fall: fade(38, 200), notes: [[0, 0.9], [0.95, 0.55, 1.03], [1.4, 1, 0.99]], rate: 0.94 + R() * 0.1, wet: 1.6 });
    this.nextOwl = t + (22 + R() * 32) / T.owl;
  }
  if (!pl.night || rain > 0.5) return;
  // dogs, a long way off: one barks at something, another answers from the other side of the village
  if ((pl.dv ?? 999) < 500 && t > (this.nextFarDog ??= t + 8 + R() * 14)) {
    this.nextFarDog = t + 26 + R() * 50; const a = R() * 6.283;
    for (const [da, at, k] of R() < 0.7 ? [[0, 0, 0.95], [2 + R() * 2, 2.6 + R() * 1.5, 1.12]] : [[0, 0, 1]]) { const r = 90 + R() * 130; this.play('bark', { at: { x: this.L.x + Math.sin(a + da) * r, z: this.L.z + Math.cos(a + da) * r }, fall: fade(38, 400), t: at, rate: k * (0.95 + R() * 0.1), notes: run(2 + Math.floor(R() * 5), 0.3, 0.7, [0.7, 1]), wet: 1.7 }); }
  }
  // jackals, out beyond the fields: one starts, the rest join in, and it stops as suddenly
  if (t > (this.nextJackal ??= t + 45 + R() * 90)) {
    this.nextJackal = t + 130 + R() * 200; const a = R() * 6.283, r = 170 + R() * 120, x = this.L.x + Math.sin(a) * r, z = this.L.z + Math.cos(a) * r;
    for (let k = 0; k < 3; k++) this.play('jackal', { at: { x: x + (R() - 0.5) * 40, z: z + (R() - 0.5) * 40 }, fall: fade(60, 420), t: k * 1.4, rate: 0.9 + R() * 0.2, notes: run(5 - k, 0.8, 1.2, [0.5, 1], [0.9, 1.12]), wet: 1.8 });
  }
  if (pl.pond === undefined ? false : pl.trees?.length < 3 && t > (this.nextLap ??= t + 30 + R() * 60)) { this.nextLap = t + 80 + R() * 120; const a = R() * 6.283; this.play('lapwing', { at: { x: this.L.x + Math.sin(a) * 90, z: this.L.z + Math.cos(a) * 90 }, fall: fade(42, 260), notes: run(3, 1.1, 1.5, [0.6, 1], [0.99, 1.01]), wet: 1.5 }); }
};

// ================= the village going about its day =================
// each chore: when it's done (hours, how much), how far it carries, and what it sounds like
const day = (a, b, soft = 0.7) => (h) => ss(a - soft, a + soft, h) * (1 - ss(b - soft, b + soft, h));
const CHORES = [
  { k: 'rooster', w: (h) => 3.2 * day(4.8, 7.6)(h) + 0.12 * day(8, 17)(h), ref: 40, far: 320, say: () => ({ notes: [[0]], wet: 1.4 }), again: 0.5 }, // (and another cock answers)
  { k: 'cluck', w: (h) => 0.9 * day(6, 18)(h), ref: 7, far: 40, say: () => ({ notes: run(3 + Math.floor(R() * 5), 0.17, 0.5, [0.4, 1], [0.92, 1.08]) }) },
  { k: 'pump', w: (h) => 1.2 * day(5.8, 9.5)(h) + 0.3 * day(10, 16)(h) + day(16.5, 18.8)(h), ref: 14, far: 110, at: 'pump', say: () => ({ notes: run(4 + Math.floor(R() * 5), 1.12, 1.25, [0.75, 1], [0.98, 1.02]) }) },
  { k: 'pot', w: (h) => day(6, 9)(h) + 0.4 * day(11, 13)(h) + 1.1 * day(17.5, 20.3)(h), ref: 9, far: 60, say: () => ({ notes: run(1 + Math.floor(R() * 3), 0.4, 1.6, [0.4, 1]) }) },
  { k: 'broom', w: (h) => 1.6 * day(5.6, 7.8)(h), ref: 9, far: 45, say: () => ({ notes: run(6 + Math.floor(R() * 6), 0.62, 0.72, [0.7, 1]) }) },
  { k: 'axe', w: (h) => 0.7 * day(7, 11)(h) + 0.6 * day(15, 17.8)(h), ref: 26, far: 240, say: () => ({ notes: run(4 + Math.floor(R() * 5), 1.35, 1.9, [0.7, 1], [0.97, 1.03]), wet: 1.5 }) },
  { k: 'slap', w: (h) => 0.8 * day(7.5, 11.5)(h), ref: 20, far: 160, say: () => ({ notes: run(5 + Math.floor(R() * 5), 0.95, 1.2, [0.7, 1]), wet: 1.4 }) },
  { k: 'swing', w: (h) => 0.7 * day(15.5, 18.4)(h) + 0.25 * day(9, 12)(h), ref: 8, far: 50, say: () => { const g = 1.25 + R() * 0.2; return { notes: Array.from({ length: 6 + Math.floor(R() * 5) }, (_, k) => [k * g, k % 2 ? 0.7 : 1, 1, k % 2]) }; } },
  { k: 'ball', w: (h) => 0.7 * day(15.5, 18.4)(h) + 0.2 * day(9, 12)(h), ref: 11, far: 70, say: () => { const o = []; let t = 0, g = 0.62; for (let k = 0; k < 6; k++) { o.push([t, Math.pow(0.8, k), 1]); t += g; g *= 0.8; } return { notes: o }; } },
  { k: 'cat', w: (h) => 0.12 + 0.25 * day(18, 22)(h), ref: 9, far: 50, say: () => ({ notes: [[0]] }) },
  { k: 'bark', w: () => 0.3, ref: 28, far: 260, say: () => ({ notes: run(1 + Math.floor(R() * 4), 0.3, 0.6, [0.7, 1]) }) },
  { k: 'bray', w: (h) => 0.1 * day(7, 18)(h), ref: 40, far: 320, say: () => ({ notes: [[0, 0.7], [1.02, 1], [2.05, 0.95], [3.1, 0.7], [4.2, 0.4]], wet: 1.3 }) },
  { k: 'calf', w: (h) => 0.35 * day(6, 9)(h) + 0.35 * day(16.5, 19)(h), ref: 20, far: 160, say: () => ({ notes: [[0]] }) },
];
P.setVillageLife = function (dv, preset, season, dGoat, goatAt = null) {
  if (!this.ctx || this.deaf) return;
  const t = this.ctx.currentTime, pl = this.place, h = pl.hour ?? 12, rain = this.rainNow ?? 0;
  if (t > (this.nextBleat ??= t + 5) && dGoat < 28) { this.nextBleat = t + 8 + R() * 15; (R() < 0.45 ? this.goatbell : this.bleat).call(this, 1 - dGoat / 30, goatAt); }
  if (dv > 260 || t < (this.nextChore ??= t + 2 + R() * 3)) return;
  this.nextChore = t + (3.5 + R() * 7.5) * (dv > 110 ? 2 : 1) * (1 + rain * 2);
  if (t < (this.quietTill ?? 0)) return; if (R() < 0.12) { this.quietTill = t + 12 + R() * 14; return; } // (now and then, nothing at all for a while)
  const W = CHORES.map((c) => c.w(h) * (c.k === this.lastChore ? 0.25 : 1)); let r = R() * Math.max(1.4, W.reduce((a, b) => a + b, 0)), c = null;
  for (let i = 0; i < W.length; i++) { r -= W[i]; if (r < 0) { c = CHORES[i]; break; } } if (!c) return;
  let at = c.at === 'pump' && pl.pumpAt ? pl.pumpAt : null; const H = pl.homes ?? [];
  if (!at) { if (H.length) { const q = pick(H), a = R() * 6.283; at = { x: q.x + Math.sin(a) * 5, z: q.z + Math.cos(a) * 5 }; } else if (pl.village) at = { x: pl.village.x + (R() - 0.5) * 40, z: pl.village.z + (R() - 0.5) * 40 }; else return; }
  if (Math.hypot(at.x - this.L.x, at.z - this.L.z) > c.far) return;
  this.lastChore = c.k; const rate = 0.93 + R() * 0.14; this.play(c.k, { at, fall: fade(c.ref, c.far), rate, ...c.say() });
  if (c.again && R() < c.again) { const a = R() * 6.283, d = 70 + R() * 90; this.play(c.k, { at: { x: this.L.x + Math.sin(a) * d, z: this.L.z + Math.cos(a) * d }, fall: fade(c.ref, c.far), rate: 2 - rate, ...c.say(), t: 2.4 + R() * 2.5 }); }
  void preset; void season;
};
// the tea stall: the stove's soft roar, and a glass set down now and then
P.setStall = function (at, d, busy) {
  if (!this.ctx) return; const v = d < 22 ? (1 - d / 22) ** 2 : 0; this.bed('stove', busy ? v * 0.1 : 0, { at });
  if (busy && d < 20 && R() < 0.02) this.play('glass', { at, v: 0.5 + R() * 0.5, fall: fade(5, 24), notes: run(1 + Math.floor(R() * 3), 0.12, 0.7, [0.4, 1]) });
};
// the jungle (0–1, how deep in you are): its insects and birds are part of the same cast (see update)
P.setJungle = function () {};

// The falls: a deep roar heard (and almost felt) from far off, a broad rush of water closer in, and the hiss of spray
// right beside the pool; the high part dies away first, which is how distance sounds. Only heard near them: full
// within about 55 m of the pool, gone by 100 m.
P.setFalls = function (dist, at = null) {
  if (!this.ctx) return;
  const u = clamp((100 - dist) / 45), win = u * u * (3 - 2 * u), k = (r) => win / (1 + (dist / r) ** 2), t = this.ctx.currentTime, a = dist > 12 ? at : null;
  this.bed('fallRoar', 0.5 * k(90) * (0.85 + 0.15 * Math.sin(t * 0.7)), { at: a, tc: 0.5 }); this.bed('fallRush', 0.42 * k(45) * (0.9 + 0.1 * Math.sin(t * 1.3 + 1)), { at: a, tc: 0.5 }); this.bed('fallHiss', 0.045 * k(18), { at: a, tc: 0.5 });
  if (dist < 30 && R() < 0.2) this.play('splash', { v: 0.12 + R() * 0.2 * (1 - dist / 30), at: a });
};
// a tractor working across the fields
P.setTractor = function (dist, at = null) { const v = clamp(1 - dist / 170); this.bed('plough', v * v * 0.13, { at }); };

// ================= the road =================
// what's passing: the nearest two motors, heard with the rise and fall of their speed and their going by; the nearest
// cart, with its creak, hooves and bells. list: [{ id, kind, x, z, vx, vz, speed, diesel, d }], nearest first
P.traffic = function (list) {
  if (!this.ctx) return; const t = this.ctx.currentTime; let dz = null, pz = null, cart = null;
  for (const o of list) { if (o.kind === 'cart' || o.kind === 'tonga') cart ??= o; else if (o.kind === 'tractor') continue; /* (setTractor has it) */ else if (o.diesel) dz ??= o; else pz ??= o; }
  for (const [key, o, lv] of [['mot0', dz, 0.42], ['mot1', pz, 0.2]]) {
    const v = o ? (12 / (12 + o.d)) * clamp((75 - o.d) / 25) * (0.25 + 0.75 * clamp(o.speed / 8)) : 0; let k = 1;
    if (v) { const vr = ((o.x - this.L.x) * o.vx + (o.z - this.L.z) * o.vz) / Math.max(1, o.d); k = (0.75 + clamp(o.speed / 9) * 0.6) * (343 / (343 + vr)); }
    this.bed(key, v * lv, { at: o, rate: k, tc: 0.25 });
  }
  if (cart && cart.d < 40 && cart.speed > 0.2 && !this.deaf) this._gait(cart.kind, cart.speed, t, cart, 1 - cart.d / 42);
  // coming into the village, somebody gives a toot
  const m = list.find((o) => o.d > 14 && o.d < 90 && o.speed > 2 && o.toots); if (m && t > (this.nextToot ??= t + 20 + R() * 30)) { this.nextToot = t + 45 + R() * 75; this.hornOf(m.kind, 0.55 * (1 - m.d / 120), m); }
};

// ================= trains =================
// Every frame for the trains near by. at: the nearest bit of the train; each axle is followed over the rail joints, so
// the "ta-tak … ta-tak" comes from the real bogies at the real speed; the roar rises with it, the pitch bends as it
// passes, a girder bridge booms, and the engine's breath comes from the engine. me: you're aboard this one.
const JOINT = 13;
P.trains = function (near, me) {
  if (!this.ctx) return; const t = this.ctx.currentTime, tr = near[0];
  if (this.deaf || !tr) { for (const k of ['roll', 'rail', 'girder', 'steam']) if (this.beds.has(k)) this.bed(k, 0); return; }
  const aboard = tr === me, d = aboard ? 0 : tr.nd, sp = Math.abs(tr.v ?? 0), reach = clamp(1 - d / 420), v = aboard ? 0.55 : reach * reach * (22 / (22 + d * 0.55)), roll = Math.min(1, sp / 18), at = aboard ? null : tr.nAt;
  if (t > (this._trT ?? 0)) {
    this._trT = t + 0.12; const dop = at ? 343 / (343 + ((at.x - this.L.x) * at.vx + (at.z - this.L.z) * at.vz) / Math.max(4, d)) : 1;
    this.bed('roll', sp > 0.3 ? v * (0.12 + 0.72 * roll) : 0, { at, cut: 130 + roll * 330, rate: dop, tc: 0.3 });
    this.bed('rail', sp > 1 ? v * roll * roll * 0.14 : 0, { at, cut: 1250 + roll * 500, rate: dop, tc: 0.3 });
    this.bed('girder', tr.onBridge && sp > 0.5 ? v * (0.3 + 0.5 * roll) : 0, { at, tc: 0.25 });
    const e = tr.eAt, ed = e ? Math.hypot(e.x - this.L.x, e.z - this.L.z) : 999; this.bed('steam', ed < 120 && sp < 1.5 ? 0.05 * (12 / (12 + ed)) * (0.7 + 0.3 * Math.sin(t * 0.7)) * clamp((120 - ed) / 40) : 0, { at: e, tc: 0.8 });
  }
  // the joints
  const x = tr.along, px = tr._sx; tr._sx = x; if (px === undefined || d > 170 || sp < 0.6 || !this._joints) { this._joints = !!tr.axles; return; }
  const go = x - px, n = Math.abs(go) * 1; if (n > 8 || n === 0 || !tr.axles) return;
  const J0 = aboard ? 0 : Math.round(tr.nJoint / JOINT) * JOINT, lat = 0.05;
  for (const o of tr.axles) {
    if (aboard && Math.abs(o - tr.myOff) > 14) continue;
    const a = px - o, b = x - o, lo = Math.min(a, b), hi = Math.max(a, b);
    for (const J of aboard ? [Math.ceil(lo / JOINT) * JOINT] : d < 45 ? [J0, J0 - JOINT, J0 + JOINT] : [J0]) {
      if (J <= lo || J > hi) continue;
      const u = Math.abs((J - a) / go), side = J - J0, k = aboard ? 0.5 * (1 - Math.abs(o - tr.myOff) / 18) : v * (side ? 0.4 : 1) * 0.95;
      this.play('clack', { v: k * (0.55 + 0.45 * roll) * (0.8 + R() * 0.3), at: aboard ? null : { x: at.x + side * tr.tx, z: at.z + side * tr.tz }, own: aboard, wet: aboard ? 0.1 : 0.5, t: lat + (u - 1) * 0.016 + (R() - 0.5) * 0.004, rate: 0.96 + (o % 3) * 0.03 });
    }
  }
};
// each blast of the engine's exhaust: long and heavy as she starts, short and quick at speed. Every fourth is heavier
P.chuff = function (v, sp = 5, n = 0, at = null) { if (v <= 0.01) return; const q = clamp(sp / 16); this.play('chuff', { v: v * (n % 4 === 0 ? 1.2 : 0.92) * (1.05 - 0.45 * q), at, rate: 0.82 + 0.75 * q, wet: 0.7, i: n % 4 }); };
