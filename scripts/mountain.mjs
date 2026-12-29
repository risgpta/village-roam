// Shapes the great mountain and lays its two ways up, once, by hand (`node scripts/mountain.mjs`; not part of
// the build). The result goes into src/mountain.data.js, which world.js reads: the mountain's heights on a 4 m
// grid, and the courses of the stone stairway and the hill road.
//
// The shape starts from its ridges — a long spur running down south to the old hilltop shrine, others to the
// west, the north-west and the north, a buttress over the river — and is then worn down the way real hills are:
// rain gathers and cuts gullies between the ridges, loose ground slides to its angle of rest, and a few broken
// bands of harder rock stand out as cliffs. The stairway and the road are then found the way people find them:
// the easiest line up, with what is steep, what tilts sideways and every turn counted against it.
import { roomy } from './roomy.mjs';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const SRC = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'src');
const { fbm, noise2, smoothstep, lerp } = await import(join(SRC, 'noise.js'));
const { PEAK, HILLTOP, riverX, RIVER_HALF } = await import(join(SRC, 'world.js'));

const S = 4, HALF = 440, N = (HALF * 2) / S + 1, TOP = 162.47;
const X = (i) => PEAK.x - HALF + i * S, Z = (j) => PEAK.z - HALF + j * S;
// the open country the mountain stands in (as rawHeight in world.js, without the mountain)
const plain = (x, z) => fbm(x * 0.006, z * 0.006, 4) * 4 + fbm(x * 0.03 + 7, z * 0.03 - 3, 2) * 0.6
  + smoothstep(440, 840, Math.hypot(x, z)) * (0.55 + 0.45 * fbm(x * 0.009 + 11, z * 0.009 + 5, 3)) * 55;

// ---- the ridges: from the summit down, [east, south, height] ----
const RIDGES = [
  [[0, 0, 163], [-4, 34, 160], [-15, 66, 147], [-22, 98, 130], [-13, 126, 114], [-3, 152, 107], [13, 190, 88], [6, 228, 70], [-14, 262, 58], [-10, 300, 50], [14, 340, 37], [44, 392, 24]], // the south spur
  [[0, 0, 163], [-40, 4, 163], [-78, 12, 160], [-112, 20, 146], [-150, 4, 118], [-190, -16, 84], [-238, -8, 52], [-310, 22, 34]], // west: the long back of the summit
  [[-78, 12, 160], [-92, 66, 122], [-114, 118, 86], [-146, 172, 58], [-190, 236, 36]],
  [[-46, 5, 163], [-60, -44, 146], [-76, -92, 120], [-98, -138, 92], [-126, -204, 60], [-158, -280, 36]],
  [[0, 0, 163], [18, -46, 145], [30, -96, 124], [44, -142, 96], [36, -206, 62], [8, -284, 38]],
  [[0, 0, 163], [40, -8, 141], [74, 6, 112], [98, 12, 66]],
  [[-4, 34, 160], [34, 62, 122], [66, 92, 84], [86, 118, 44]],
];
const floor = new Float64Array(N * N); // (what the wearing down can't cut below: the open country's own level)
const h0 = new Float64Array(N * N), fixed = new Uint8Array(N * N), hard = new Float64Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = X(i), z = Z(j), u0 = x - PEAK.x, v0 = z - PEAK.z, r = Math.hypot(u0, v0), k = j * N + i;
  const wob = smoothstep(10, 60, r);
  const u = u0 + (fbm(x * 0.016 + 5, z * 0.016, 3) * 26 + fbm(x * 0.05, z * 0.05 + 8, 2) * 7) * wob, v = v0 + (fbm(x * 0.016 - 9, z * 0.016 + 4, 3) * 26 + fbm(x * 0.05 + 3, z * 0.05, 2) * 7) * wob;
  const dr = riverX(z) - x;
  const low = Math.min(plain(x, z), -0.5 + Math.max(0, dr - RIVER_HALF) * 0.25 + 60 * smoothstep(RIVER_HALF + 8, RIVER_HALF + 80, dr));
  floor[k] = low;
  let h = low;
  for (const R of RIDGES) for (let q = 0; q < R.length - 1; q++) {
    const [ax, az, ah] = R[q], [bx, bz, bh] = R[q + 1], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(u - ax - dx * t, v - az - dz * t), hr = ah + (bh - ah) * t;
    const up = Math.max(0, hr - low); // (steep off the crest, easing out at the foot)
    h = Math.max(h, low + up * Math.exp(-Math.pow(d / (32 + up * 0.5), 1.15)));
  }
  // rough rock to begin with, more the higher it stands
  h0[k] = h + (h - low) * 0.17 * (fbm(x * 0.028 - 4, z * 0.028 + 21, 4) + 0.5 * (0.35 - Math.abs(fbm(x * 0.045 + 60, z * 0.045, 3)))) * wob;
  if (dr < RIVER_HALF + 6) { fixed[k] = 1; h0[k] = low; }
  else if (r > 415 || i < 2 || j < 2 || i > N - 3 || j > N - 3) { fixed[k] = 1; h0[k] = low; }
  // the harder rock: weathers more slowly
  hard[k] = 0.65 + 0.7 * smoothstep(-0.3, 0.4, fbm(x * 0.02 + 31, z * 0.02 - 12, 3));
}

// ---- wearing it down ----
const h = h0.slice(), DI = [1, 1, 0, -1, -1, -1, 0, 1], DJ = [0, 1, 1, 1, 0, -1, -1, -1], DL = DI.map((d, q) => Math.hypot(d, DJ[q]) * S);
const rec = new Int32Array(N * N), len = new Float64Array(N * N), area = new Float64Array(N * N);
function drain() {
  // fill the hollows (so every drop finds its way out), lowest first
  const heap = [], done = new Uint8Array(N * N), order = [], f = h.slice();
  const push = (k) => { heap.push(k); let c = heap.length - 1; while (c) { const p = (c - 1) >> 1; if (f[heap[p]] <= f[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { let m = c; for (const q of [2 * c + 1, 2 * c + 2]) if (q < heap.length && f[heap[q]] < f[heap[m]]) m = q; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return r; };
  for (let k = 0; k < N * N; k++) if (fixed[k]) { done[k] = 1; rec[k] = k; push(k); }
  while (heap.length) {
    const k = pop(); order.push(k); const i = k % N, j = (k / N) | 0;
    for (let q = 0; q < 8; q++) { const a = i + DI[q], b = j + DJ[q]; if (a < 0 || b < 0 || a >= N || b >= N) continue; const m = b * N + a; if (done[m]) continue; done[m] = 1; f[m] = Math.max(f[m], f[k] + 1e-4); rec[m] = k; len[m] = DL[q]; push(m); }
  }
  // the steepest way down from each
  for (const k of order) { if (fixed[k]) continue; const i = k % N, j = (k / N) | 0; let best = 0; for (let q = 0; q < 8; q++) { const m = (j + DJ[q]) * N + i + DI[q], s = (f[k] - f[m]) / DL[q]; if (s > best) { best = s; rec[k] = m; len[k] = DL[q]; } } }
  order.sort((a, b) => f[a] - f[b]);
  area.fill(S * S);
  for (let o = order.length - 1; o >= 0; o--) { const k = order[o]; if (rec[k] !== k) area[rec[k]] += area[k]; }
  return order;
}
const STEPS = 60, K = 0.011, LIFT = 0.3;
for (let n = 0; n < STEPS; n++) {
  const order = drain(), jit = 1 + n * 7.3;
  for (const k of order) {
    if (fixed[k]) continue;
    const c = (K * Math.sqrt(Math.max(0, area[k] - 260)) / hard[k] * (1 + 0.6 * noise2(k * 0.37 + jit, jit))) * S / len[k];
    h[k] = (h[k] + LIFT * Math.max(0, h0[k] - 30) / 130 + c * Math.min(h[k], h[rec[k]])) / (1 + c);
    if (h[k] < floor[k]) h[k] = floor[k];
  }
  // creep: soil sliding slowly downhill rounds the crests; anything steeper than it can lie slides at once
  for (let pass = 0; pass < 2; pass++) for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    const k = j * N + i; if (fixed[k]) continue;
    h[k] += ((h[k - 1] + h[k + 1] + h[k - N] + h[k + N]) / 4 - h[k]) * 0.05;
    for (let q = 0; q < 8; q++) { const m = k + DJ[q] * N + DI[q], over = h[k] - h[m] - DL[q] * (0.92 + 0.35 * (hard[k] - 0.65)); if (over > 0) { h[k] -= over * 0.25; if (!fixed[m]) h[m] += over * 0.25; } }
  }
}
// back to its full height (the wearing down took some off the top)
// (some of the first smooth shape kept in it: gullies, not trenches)
for (let k = 0; k < N * N; k++) if (!fixed[k]) h[k] = lerp(h[k], h0[k], 0.28);
{ const c = ((N - 1) / 2) * N + (N - 1) / 2; let top = 0; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) top = Math.max(top, h[c + j * N + i]);
  console.log('summit after wearing', top.toFixed(1));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, low = floor[k]; if (!fixed[k] && h[k] > low) h[k] = low + (h[k] - low) * lerp(1, (TOP - low) / (top - low), smoothstep(0, 60, h[k] - low)); } }
if (process.argv.includes('--dump')) for (const R of RIDGES) console.log(R.map(([u, v, w]) => w + ':' + h[Math.round((v + HALF) / S) * N + Math.round((u + HALF) / S)].toFixed(0)).join(' '));
// broken cliffs: here and there, over a stretch, the slope is gathered into a near-vertical step
for (const [ox, lvl, amp, cover] of [[0, 118, 9, 0.1], [40, 78, 11, 0.05], [90, 46, 8, 0.12]]) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i, x = X(i), z = Z(j); if (fixed[k]) continue;
  const at = lvl + fbm(x * 0.012 + ox, z * 0.012 - ox, 3) * 34, m = smoothstep(cover, cover + 0.22, fbm(x * 0.014 - ox * 2, z * 0.014 + ox, 2)) * smoothstep(34, 60, Math.abs(Math.atan2(x - PEAK.x, z - PEAK.z)) * 57.3 + 14 * noise2(z * 0.03, ox));
  const d = (h[k] - at) / (amp * 1.6);
  if (Math.abs(d) < 1) h[k] += amp * m * (Math.tanh(d * 3.4) - d) * 0.62 * (1 - Math.abs(d) ** 4);
}
// the summit: a level place for the shrine, and a shelf on its south-west side where the buses turn
export const PAD = { u: -27, v: 8, r: 8.5 };
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i, u = X(i) - PEAK.x, v = Z(j) - PEAK.z;
  const d = Math.min(Math.hypot(u, v), Math.hypot(u - PAD.u, v - PAD.v) + 3);
  h[k] = lerp(TOP - 0.3, h[k], smoothstep(12, 30, d));
}

// ---- the ways up ----
const soften = (n) => { let o = h; for (let p = 0; p < n; p++) { const q = o; o = q.slice(); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; o[k] = (q[k] * 4 + (q[k - 1] + q[k + 1] + q[k - N] + q[k + N]) * 2 + q[k - N - 1] + q[k - N + 1] + q[k + N - 1] + q[k + N + 1]) / 16; } } return o; };
const ground = (g) => (x, z) => { const fx = Math.max(0, Math.min(N - 1.001, (x - X(0)) / S)), fz = Math.max(0, Math.min(N - 1.001, (z - Z(0)) / S)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i; return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + N] * (1 - u) + g[k + N + 1] * u) * v; };
// (a road's cuttings and banks even out more of the ground than a footpath's)
const footAt = ground(soften(1)), roadAt = ground(soften(4));
// the cheapest way from A to B in steps of `L` metres, each turning by one of `turns` (radians). It keeps a level of
// its own, never climbing or falling by more than `steep`: where the land goes faster than that it is cut into it
// or banked up over it, and that counts against it. cost(off the ground, grade, cross-slope, turn, x, z) per metre
function way(A, a0, B, { L, turns, cell, heads = 24, cost, near = L, steep, at, apart = null }) {
  const W = Math.ceil((HALF * 2) / cell), seen = new Uint8Array(W * W * heads * 7), key = (x, z, a, off) => { const q = ((Math.round((a / (Math.PI * 2)) * heads) % heads) + heads) % heads; return ((Math.floor((z - Z(0)) / cell) * W + Math.floor((x - X(0)) / cell)) * heads + q) * 7 + Math.max(0, Math.min(6, Math.round(off / 1.4) + 3)); };
  const heap = [], push = (n) => { heap.push(n); let c = heap.length - 1; while (c) { const p = (c - 1) >> 1; if (heap[p].f <= heap[c].f) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { let m = c; for (const q of [2 * c + 1, 2 * c + 2]) if (q < heap.length && heap[q].f < heap[m].f) m = q; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return r; };
  const yB = at(B.x, B.z), far = (x, z) => Math.hypot(x - B.x, z - B.z), est = (x, z, y) => 1.05 * Math.max(far(x, z), (yB - y) / steep);
  push({ x: A.x, z: A.z, a: a0, y: at(A.x, A.z), g: 0, f: est(A.x, A.z, at(A.x, A.z)), p: null });
  while (heap.length) {
    const n = pop(), k = key(n.x, n.z, n.a, n.y - at(n.x, n.z));
    if (seen[k]) continue; seen[k] = 1;
    if (far(n.x, n.z) < near && Math.abs(n.y - yB) < near * steep + 1) { const o = [B]; for (let q = n; q; q = q.p) o.push({ x: q.x, z: q.z }); console.log('found, cost', n.g.toFixed(0)); return o.reverse(); }
    for (const t of turns) {
      const a = n.a + t, am = n.a + t / 2, x = n.x + Math.cos(am) * L, z = n.z + Math.sin(am) * L;
      if (Math.abs(x - PEAK.x) > HALF - 12 || Math.abs(z - PEAK.z) > HALF - 12) continue;
      const land = at(x, z), y = Math.max(n.y - steep * 0.6 * L, Math.min(n.y + steep * L, land)), e = 3, side = (at(x - Math.sin(a) * e, z + Math.cos(a) * e) - at(x + Math.sin(a) * e, z - Math.cos(a) * e)) / (2 * e);
      const c = cost(y - land, (y - n.y) / L, side, t, x, z);
      // (where it comes back past itself, there must be room for the bank between the two)
      let crowd = 0;
      if (c < Infinity && apart) { let q = n; for (let i = 0; q; i++, q = q.p) if (i > 5) { const d2 = (q.x - x) ** 2 + (q.z - z) ** 2, w = apart(q.y - y, i); if (d2 < w * w) crowd = Math.max(crowd, 1 - Math.sqrt(d2) / w); } }
      if (crowd > 0.55) continue;
      if (c < Infinity) { const g = n.g + (c + 9 * crowd) * L; push({ x, z, a, y, g, f: g + est(x, z, y), p: n }); }
    }
  }
  throw new Error('no way up');
}
// a line eased: sampled every `d` metres and drawn a little straighter, its ends kept
function ease(pts, d, passes) {
  let o = pts;
  const even = (q) => { const r = [q[0]]; let left = d; for (let i = 1; i < q.length; i++) { let a = q[i - 1]; const b = q[i]; let l = Math.hypot(b.x - a.x, b.z - a.z); while (l >= left) { const t = left / l; a = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; r.push(a); l -= left; left = d; } left -= l; } const e = q[q.length - 1], z = r[r.length - 1]; if (Math.hypot(e.x - z.x, e.z - z.z) < d * 0.5) r[r.length - 1] = e; else r.push(e); return r; };
  o = even(o);
  for (let n = 0; n < passes; n++) o = o.map((p, i) => (i < 2 || i > o.length - 3 ? p : { x: (o[i - 1].x + p.x * 2 + o[i + 1].x) / 4, z: (o[i - 1].z + p.z * 2 + o[i + 1].z) / 4 }));
  return even(o);
}
const ul = Math.hypot(PEAK.x - HILLTOP.x, PEAK.z - HILLTOP.z), dx = (PEAK.x - HILLTOP.x) / ul, dz = (PEAK.z - HILLTOP.z) / ul, up = Math.atan2(dz, dx);
const deg = Math.PI / 180, sq = (v) => v * v;
const foot = { x: HILLTOP.x + dx * 11, z: HILLTOP.z + dz * 11 }, head = { x: PEAK.x - dx * 12, z: PEAK.z - dz * 12 }, last = { x: PEAK.x - dx * 21, z: PEAK.z - dz * 21 };
const stairs = ease([foot, ...way({ x: foot.x + dx * 4, z: foot.z + dz * 4 }, up, last, {
  at: footAt, L: 4, turns: [0, 15, -15, 30, -30, 45, -45].map((t) => t * deg), cell: 2, steep: 0.37, cost: (off, g, side, t, x, z) => (Math.hypot(x - PEAK.x, z - PEAK.z) < 75 && z - PEAK.z < 14 + Math.abs(x - PEAK.x + 4) * 0.8) || Math.hypot(x - PEAK.x - PAD.u, z - PEAK.z - PAD.v) < 15 ? Infinity : 1 + 9 * sq(Math.max(0, Math.abs(off) - 0.15)) + 0.5 * sq(Math.max(0, g - 0.25) / 0.1) + 30 * Math.max(0, -g - 0.02) + 1.6 * side * side + 0.1 * sq(t / (15 * deg)),
}), { x: PEAK.x - dx * 15, z: PEAK.z - dz * 15 }, head], 2, 6);
const offStairs = (x, z) => { let m = 1e9; for (const p of stairs) m = Math.min(m, Math.hypot(p.x - x, p.z - z)); return m; };
// (the road: gentler, wider in its bends, and well clear of the steps)
const th0 = Math.atan2(HILLTOP.z - PEAK.z, HILLTOP.x - PEAK.x), r0 = ul, start = { x: PEAK.x + Math.cos(th0 + 0.06) * (r0 - 9), z: PEAK.z + Math.sin(th0 + 0.06) * (r0 - 9) }, pad = { x: PEAK.x + PAD.u, z: PEAK.z + PAD.v };
const toPad = (p) => { const i = p.findIndex((q) => Math.hypot(q.x - pad.x, q.z - pad.z) < 12); return [...p.slice(0, i + 1), pad]; }; // (straight in, once it's there)
const road = ease(toPad(way(start, Math.PI, pad, {
  at: roadAt, L: 7, turns: [0, 12, -12, 24, -24, 40, -40].map((t) => t * deg), cell: 3.5, heads: 30, near: 9, steep: 0.1, apart: (dy, i) => Math.min(30, Math.max(18, Math.abs(dy) / 1.05 + 9)) * Math.min(1, i / 8),
  cost: (off, g, side, t, x, z) => { const o = offStairs(x, z), r = Math.hypot(x - PEAK.x, z - PEAK.z); if (x - PEAK.x > 44 && r < 330) return Infinity; if (o < (r > 45 ? 18 : 15) && Math.hypot(x - start.x, z - start.z) > 40) return Infinity; if (r < 17) return Infinity; return 1 + 1.1 * sq(Math.max(0, Math.abs(off) - 0.5)) + 0.5 * sq(Math.max(0, g - 0.08) / 0.02) + 12 * Math.max(0, -g - 0.01) + 2.5 * side * side + 0.16 * sq(t / (12 * deg)); },
})), 5, 5);
const roadUp = roomy(road, roadAt, TOP - 0.3);
const long = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); return l; };
const grades = (p, at) => { const q = []; for (let i = 3; i < p.length; i += 3) q.push((at(p[i].x, p[i].z) - at(p[i - 3].x, p[i - 3].z)) / long(p.slice(i - 3, i + 1))); q.sort((a, b) => a - b); return [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((f) => q[Math.min(q.length - 1, Math.floor(f * q.length))].toFixed(2)).join(' '); };
if (process.argv.includes('--dump')) console.log(road.filter((_, i) => i % 4 === 0).map((p) => roadAt(p.x, p.z).toFixed(0)).join(' '));
console.log('grades: stairs', grades(stairs, footAt), '| road', grades(road, roadAt));
console.log('stairs', long(stairs).toFixed(0), 'm', stairs.length, 'points; road', long(road).toFixed(0), 'm', road.length);
if (process.argv.includes('--dump')) writeFileSync(process.argv[process.argv.indexOf('--dump') + 1], JSON.stringify({ x0: X(0), z0: Z(0), st: S, nx: N, nz: N, h: [...h].map((v) => +v.toFixed(2)), stairs: stairs.map((p) => [p.x, p.z]), road: roadUp.map((p) => [p.x, p.z]), peak: [PEAK.x, PEAK.z], hilltop: [HILLTOP.x, HILLTOP.z], river: [], pts: {}, extra: {}, tracks: [], lanes: [] }));

// ---- written down ----
// heights in decimetres, each as its difference from the one before it in the row (the first from the row above),
// two characters where one won't do
{
  let q = '', prevRow = 0;
  const C = (v) => { v = v >= 0 ? v * 2 : -v * 2 - 1; while (v >= 32) { q += AB[32 + (v & 31)]; v >>= 5; } q += AB[v]; };
  const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-';
  const H = Int32Array.from(h, (v) => Math.round(v * 10));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; C(H[k] - (i ? (j ? H[k - 1] + H[k - N] - H[k - N - 1] : H[k - 1]) : j ? H[k - N] : prevRow)); }
  const line = (p) => JSON.stringify(p.map((o) => [+(o.x - PEAK.x).toFixed(2), +(o.z - PEAK.z).toFixed(2)]));
  writeFileSync(join(SRC, 'mountain.data.js'), `// Made by scripts/mountain.mjs (see there): the great mountain's heights, ${N} × ${N} of them ${S} m apart, and the
// courses of the stone stairway and the hill road, all measured from the summit.
export const M_N = ${N}, M_STEP = ${S}, M_HALF = ${HALF}, M_TOP = ${TOP};
export const M_PAD = ${JSON.stringify(PAD)}; // where the buses turn
export const M_STAIRS = ${line(stairs)};
export const M_ROAD = ${line(roadUp)};
export const M_HEIGHTS = '${q}';
`);
  console.log('written', (q.length / 1024).toFixed(0), 'KB of heights');
}
