// The big one-off bakes, written so they can run in pieces: each function fills a band of rows [j0, j1) and
// returns it as a plain array buffer. Web Workers run them in parallel at load (see bakepool.js); they also
// run on the main thread as a fallback. Every worker builds the same world (the layout is seeded), so the
// bands join up seamlessly. The heights they all need (heightAt, by far the costliest part) normally come
// prebaked from the build (scripts/bake.mjs, bakecodec.js: see usePrebaked); without them they're worked out
// here.
import { smoothstep, fbm } from './noise.js';
import {
  INNER_HALF, DATA_HALF, RIVER_HALF, PLAY_RADIUS, landAt as heightAt, riverX, riverDist, dirtMask, fieldType, isBund, trackDist, waterfallMask, fallsRock, GARDEN,
  desertMask, desertBig, FORT, OASIS, tunnelMask, jungleMask, pondDist, TRACK_PONDS, tribDist, TRIB, layout, canalDist, CANAL, MID_HALF, OUTER_HALF, mountainLie, STAIRS, SHRINE_ROAD,
} from './world.js';
import { terrainColor } from './terrain.js';
import { BAKE_N } from './bakesizes.js';

export const BAKE = {
  height: { N: BAKE_N.height, half: INNER_HALF }, // terrain mesh heights: a grid of N × N vertices (3.0 m apart; N − 1 = 16 tiles × 3 × 57)
  color: { N: BAKE_N.color, half: INNER_HALF }, // the terrain's colour map (2 m a pixel)
  grass: { N: BAKE_N.grass, half: DATA_HALF }, // grass height / density / crop type (2 m a texel)
  map: { N: BAKE_N.map, half: 3360 }, // the painted area map
  // the two rings of land round the inner terrain (see buildTerrain): per vertex, its height and colour
  ringA: { N: Math.round((MID_HALF * 2) / 6) + 1, half: MID_HALF, S: 6, hole: INNER_HALF, dy: -0.03 },
  ringB: { N: Math.round((OUTER_HALF * 2) / 24) + 1, half: OUTER_HALF, S: 24, hole: MID_HALF - 24, dy: -0.2 },
};
for (const k in BAKE_N) if (BAKE[k].N !== BAKE_N[k]) throw new Error(`bakesizes.js: ${k} should be ${BAKE[k].N}`);

// float32 → float16 bits (as THREE.DataUtils.toHalfFloat, without needing three here)
const _f = new Float32Array(1), _i = new Uint32Array(_f.buffer);
function toHalf(v) {
  _f[0] = v;
  const x = _i[0], sign = (x >> 16) & 0x8000, e = ((x >> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return sign; // tiny: zero
  if (e >= 31) return sign | 0x7c00; // huge: infinity
  return sign | (e << 10) | (m >> 13);
}

// Heights for a band of another bake, the cheap way: heightAt (the costly call) is worked out only at the terrain
// mesh's own grid points (2.97 m apart) for the rows the band covers, and everything in between is interpolated
// — which is exactly how the mesh itself shapes the ground between its vertices, so the colours, the grass and
// the map line up with it. Outside the mesh's square it falls back to heightAt.
// the terrain mesh's rows a band of another bake reaches over, from z0 to z1
function meshRows(z0, z1) {
  const { N, half } = BAKE.height, step = (half * 2) / (N - 1);
  return [Math.max(0, Math.floor((z0 + half) / step)), Math.min(N - 1, Math.ceil((z1 + half) / step))];
}
function bandHeights(z0, z1, bore) {
  const { N, half } = BAKE.height, step = (half * 2) / (N - 1);
  const [r0, r1] = meshRows(z0, z1);
  const H = new Float32Array((r1 - r0 + 1) * N);
  if (PRE) for (let r = r0; r <= r1; r++) H.set(PRE.row('height', r, bore), (r - r0) * N);
  else for (let r = r0; r <= r1; r++) { const z = -half + r * step; for (let i = 0; i < N; i++) H[(r - r0) * N + i] = heightAt(-half + i * step, z, bore); }
  return (x, z) => {
    const fx = (x + half) / step, fz = (z + half) / step;
    if (fx < 0 || fx > N - 1 || fz < r0 || fz > r1) return heightAt(x, z, bore);
    const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(r1 - 1, Math.max(r0, Math.floor(fz)));
    const u = fx - i, v = fz - j, a = (j - r0) * N + i, b = a + N;
    if (r1 === r0) return H[a] + (H[a + 1] - H[a]) * u;
    return (H[a] * (1 - u) + H[a + 1] * u) * (1 - v) + (H[b] * (1 - u) + H[b + 1] * u) * v;
  };
}

// The prebaked heights (bakecodec.js), once this worker has them: row(grid, j, bore) gives a row of a grid's
// heights. Without them, every height is worked out here with heightAt, as before.
let PRE = null;
export function usePrebaked(p) { PRE = p; }
// which rows of which height grid a band [j0, j1) of a bake reads (so a worker keeps only those)
const cz = (kind) => { const { N, half } = BAKE[kind]; return (j) => -half + ((j + 0.5) / N) * half * 2; };
export function bandNeeds(kind, j0, j1) {
  if (kind === 'height' || kind.startsWith('ring')) return [kind, j0, j1 - 1];
  if (kind === 'map') { const { N, half: E } = BAKE.map, r0 = Math.max(0, j0 - 1), r1 = Math.min(N, j1 + 1); return ['height', ...meshRows((r0 / N) * 2 * E - E, ((r1 - 1) / N) * 2 * E - E)]; }
  const z = cz(kind);
  return ['height', ...meshRows(z(j0), z(j1 - 1))];
}

function heightRows(j0, j1) {
  const { N, half } = BAKE.height, step = (half * 2) / (N - 1), out = new Float32Array((j1 - j0) * N);
  if (PRE) { for (let j = j0; j < j1; j++) out.set(PRE.row('height', j, true), (j - j0) * N); return out.buffer; }
  for (let j = j0; j < j1; j++) for (let i = 0; i < N; i++) out[(j - j0) * N + i] = heightAt(-half + i * step, -half + j * step);
  return out.buffer;
}

function colorRows(j0, j1) {
  const { N, half } = BAKE.color, out = new Uint8ClampedArray((j1 - j0) * N * 4), col = [0, 0, 0];
  const hz = (j) => -half + ((j + 0.5) / N) * half * 2, H = bandHeights(hz(j0), hz(j1 - 1), false);
  for (let j = j0; j < j1; j++) {
    const z = hz(j);
    for (let i = 0; i < N; i++) {
      const x = -half + ((i + 0.5) / N) * half * 2;
      terrainColor(x, z, col, H(x, z));
      const k = ((j - j0) * N + i) * 4;
      out[k] = col[0]; out[k + 1] = col[1]; out[k + 2] = col[2]; out[k + 3] = 255;
    }
  }
  treeShade(out, N, half, j0, j1);
  return out.buffer;
}
// Under every tree the ground is a little darker and bluer: a soft patch some metres across, seen from any distance (close
// to, contact.js adds the deeper darkness right round the trunk).
function treeShade(out, N, half, j0, j1) {
  const px = (half * 2) / N;
  for (const [list, r, s] of [[layout.trees, 3.1, 0.22], [layout.palms, 2.1, 0.16], [layout.jungleGiants, 3.6, 0.12]]) for (const t of list ?? []) {
    const R = r * Math.min(1.5, t.s ?? 1), fx = (t.x + half) / px - 0.5, fz = (t.z + half) / px - 0.5, k = R / px;
    if (fz + k < j0 || fz - k > j1 - 1 || fx + k < 0 || fx - k > N - 1) continue;
    for (let j = Math.max(j0, Math.ceil(fz - k)); j <= Math.min(j1 - 1, Math.floor(fz + k)); j++) for (let i = Math.max(0, Math.ceil(fx - k)); i <= Math.min(N - 1, Math.floor(fx + k)); i++) {
      const d2 = ((i - fx) ** 2 + (j - fz) ** 2) / (k * k); if (d2 >= 1) continue;
      const a = s * (1 - d2), o = ((j - j0) * N + i) * 4;
      out[o] *= 1 - a; out[o + 1] *= 1 - a * 0.93; out[o + 2] *= 1 - a * 0.75;
    }
  }
}

// RGBA half-float: r = height, g = grass density, b = type (0 grass, 0.5 wheat, 1 mustard)
const LIE = {};
const PAD = layout.airstrip?.pad ?? null;
function grassRows(j0, j1) {
  const { N, half } = BAKE.grass, data = new Uint16Array((j1 - j0) * N * 4), one = toHalf(1);
  const gz = (j) => -half + ((j + 0.5) / N) * half * 2, H = bandHeights(gz(j0), gz(j1 - 1), true);
  for (let j = j0; j < j1; j++) {
    const z = gz(j);
    for (let i = 0; i < N; i++) {
      const x = -half + ((i + 0.5) / N) * half * 2;
      const h = H(x, z);
      const dr = Math.abs(x - riverX(z));
      let dens = 1 - dirtMask(x, z) * 1.15;
      dens *= smoothstep(RIVER_HALF + 1.5, RIVER_HALF + 4.5, dr);
      if (dens > 0) dens *= smoothstep(TRIB.half + 0.5, TRIB.half + 3.5, tribDist(x, z));
      if (dens > 0) dens *= smoothstep(3.0, 5.0, trackDist(x, z));
      if (dens > 0) { const cd = canalDist(x, z); if (cd < CANAL.half + 8) dens *= smoothstep(CANAL.half + 6.0, CANAL.half + 7.4, cd); }
      if (dens > 0 && PAD) { const dp = Math.hypot(x - PAD.x, z - PAD.z); if (dp < 9) dens *= smoothstep(7.4, 8.6, dp); } // nothing grows through the helipad
      if (dens > 0 && tunnelMask(x, z)) dens = 0;
      if (dens > 0 && TRACK_PONDS.length) { const pd = pondDist(x, z); if (pd < 2) dens *= smoothstep(0.3, 2, pd); } // (none in the ponds)
      if (dens > 0) { const jm = jungleMask(x, z); if (jm > 0) dens *= 1 - jm * 0.7; } // under the jungle canopy the grass grows thin
      if (dens > 0) dens *= (1 - waterfallMask(x, z)) * (1 - fallsRock(x, z));
      if (Math.abs(x - GARDEN.x) < GARDEN.hw && Math.abs(z - GARDEN.z) < GARDEN.hd) dens *= 0.08;
      if (dens > 0) { const dm2 = desertMask(x, z); if (dm2 > 0) { const db = desertBig(x, z); dens *= db > 0.3 ? Math.max(0, 1 - dm2 * 1.15) : 1 - dm2 * 0.85; } }
      { const dO = Math.hypot(x - OASIS.x, z - OASIS.z); if (dO < OASIS.r + 34 && dO > OASIS.r + 1.5) dens = Math.max(dens, 0.85 * (1 - smoothstep(OASIS.r + 16, OASIS.r + 34, dO))); } // (green round the oasis)
      if (dens > 0) { const dF = Math.hypot(x - FORT.x, z - FORT.z); if (dF < FORT.rTop + 150) dens *= 0.35 + 0.65 * smoothstep(FORT.rTop + 60, FORT.rTop + 150, dF); const K = FORT.kund; if (Math.abs(x - K.x) < K.rim + 0.5 && Math.abs(z - K.z) < K.rim + 0.5) dens = 0; } // (thin on the fort's rocky hill)
      // the mountain: thinner the higher and the steeper, none on bare rock, none on its road and its stairway (where the
      // ground has a finer shape than this grid knows: mountain.js plants their edges)
      if (dens > 0 && mountainLie(x, z, LIE)) {
        dens *= 1 - LIE.w * (1 - (1 - smoothstep(0.55, 0.9, LIE.steep)) * (1 - LIE.up * 0.5));
        const st = STAIRS.near(x, z), sr = SHRINE_ROAD.near(x, z);
        if (st) dens *= smoothstep(3.4, 5, st.d);
        if (sr) dens *= smoothstep(5.4, 7.6, sr.d);
      }
      let type = 0;
      const ft = fieldType(x, z);
      if (ft && !isBund(x, z)) {
        if (ft === 1) type = 1;
        else if (ft === 2) type = 0.5;
        else if (ft === 3) { type = 0.5; dens *= 0.75; } // rice shoots poking out of the water
        else if (ft === 4) dens *= 0.12;
        else if (ft === 5) dens *= 0.3;
        else if (ft === 6) dens = 0;
        else if (ft === 7) dens = 0; // the harvested field: its stubble is drawn by fire.js, so it can burn
      } else if (ft) dens *= 0.5;
      else if (dens > 0) dens *= 0.5 + 0.5 * smoothstep(-0.35, 0.25, fbm(x * 0.07, z * 0.07, 2));
      const k = ((j - j0) * N + i) * 4;
      data[k] = toHalf(h);
      data[k + 1] = toHalf(Math.max(0, Math.min(1, dens)));
      data[k + 2] = toHalf(type);
      data[k + 3] = one;
    }
  }
  return data.buffer;
}

const FIELD_COL = [null, [214, 184, 52], [124, 156, 64], [96, 150, 128], [70, 112, 50], [218, 170, 40], [136, 94, 60], [190, 162, 102]];
// the area map's ground: water, fields, desert, dirt, rails and sand, shaded by the slope (light from the
// north-west). Heights are worked out one row either side of the band, for the shading.
function mapRows(j0, j1) {
  const { N, half: E } = BAKE.map, out = new Uint8ClampedArray((j1 - j0) * N * 4);
  const r0 = Math.max(0, j0 - 1), r1 = Math.min(N, j1 + 1), H = new Float32Array((r1 - r0) * N);
  const HB = bandHeights((r0 / N) * 2 * E - E, ((r1 - 1) / N) * 2 * E - E, true);
  for (let j = r0; j < r1; j++) for (let i = 0; i < N; i++) H[(j - r0) * N + i] = HB((i / N) * 2 * E - E, (j / N) * 2 * E - E);
  const h = (i, j) => H[(Math.min(r1 - 1, Math.max(r0, j)) - r0) * N + Math.min(N - 1, Math.max(0, i))];
  const pond = layout.bv?.pond;
  for (let j = j0; j < j1; j++) for (let i = 0; i < N; i++) {
    const x = (i / N) * 2 * E - E, z = (j / N) * 2 * E - E, d = Math.hypot(x, z);
    let r, g, b;
    if (riverDist(x, z) < RIVER_HALF - 0.5 || tribDist(x, z) < TRIB.half - 0.3 || canalDist(x, z) < CANAL.half + 1.5 || (pond && Math.hypot(x - pond.x, z - pond.z) < pond.r)) { r = 74; g = 140; b = 168; }
    else {
      const hill = Math.min(1, Math.max(0, (h(i, j) - 4) / 50));
      r = 128 - hill * 30; g = 160 - hill * 40; b = 92 - hill * 30;
      const ft = fieldType(x, z);
      if (ft) [r, g, b] = FIELD_COL[ft];
      const dsm = desertMask(x, z);
      if (dsm > 0) { r += (222 - r) * dsm; g += (186 - g) * dsm; b += (130 - b) * dsm; }
      if (d < PLAY_RADIUS && dirtMask(x, z) > 0.35) { r = 196; g = 160; b = 112; }
      if (trackDist(x, z) < 2.2) { r = 92; g = 86; b = 80; }
      if (riverDist(x, z) < RIVER_HALF + 3) { r = 214; g = 196; b = 150; }
      const sh = Math.max(0.6, Math.min(1.35, 1 - ((h(i + 1, j) - h(i - 1, j)) + (h(i, j + 1) - h(i, j - 1))) * 0.18));
      r *= sh; g *= sh; b *= sh;
    }
    if (d > PLAY_RADIUS) { r *= 0.55; g *= 0.55; b *= 0.55; }
    const k = ((j - j0) * N + i) * 4;
    out[k] = r; out[k + 1] = g; out[k + 2] = b; out[k + 3] = 255;
  }
  return out.buffer;
}

// a ring's vertices, a row at a time: height, then colour (0–1, sRGB) — four floats each. Vertices deep in the
// hole belong to no triangle and are left at zero.
function ringRows(kind) {
  return (j0, j1) => {
    const { N, half, S, hole, dy } = BAKE[kind], out = new Float32Array((j1 - j0) * N * 4), col = [0, 0, 0];
    for (let j = j0; j < j1; j++) for (let i = 0; i < N; i++) {
      const x = -half + i * S, z = -half + j * S, k = ((j - j0) * N + i) * 4;
      if (x - S >= -hole && x + S <= hole && z - S >= -hole && z + S <= hole) continue;
      if (PRE) { out[k] = PRE.row(kind, j, true)[i] + dy; terrainColor(x, z, col, PRE.row(kind, j, false)[i]); }
      else { out[k] = heightAt(x, z) + dy; terrainColor(x, z, col); }
      out[k + 1] = col[0] / 255; out[k + 2] = col[1] / 255; out[k + 3] = col[2] / 255;
    }
    return out.buffer;
  };
}

const KINDS = { height: heightRows, color: colorRows, grass: grassRows, map: mapRows, ringA: ringRows('ringA'), ringB: ringRows('ringB') };
export function bakeRows(kind, j0, j1) { return KINDS[kind](j0, j1); }
