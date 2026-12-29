// The great mountain's stonework: the pilgrims' stairway laid slab by slab up its long south spur, the walls that hold
// it to the slope, its edgings, lamps and resting places, and the bare rock and scree on the steep faces.
// (Where it all goes, and the ground under it, is worked out in world.js: STAIRS, SHRINE_ROAD, dressMountain.)
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, noise2, smoothstep } from './noise.js';
import { layout, heightAt, landAt, baseHeight, colliders, surfaces, stairLine, STAIRS, SHRINE_ROAD, PEAK } from './world.js';
import { grainTexture, microBumpGLSL } from './realism.js';
import { WX, snowGLSL } from './weatherfx.js';
import { lampLevel, lampHalo } from './lights.js';
import { applyFoliageWind } from './wind.js';
import { cullBeyond } from './perf.js';

// ---------------- stone, as it is drawn ----------------
// a dry-stone wall drawn on a flat face (uv: metres along it and up it): courses of uneven height, the stones in each of
// uneven length, each its own shade, dark between them
const LAID = /* glsl */ `{
          float h1 = vLaid.y + (rkMid - 0.5) * 0.13 + (rkBig - 0.5) * 0.5, r0 = floor(h1 / 0.31), fy = fract(h1 / 0.31);
          float off = fract(sin(r0 * 127.1) * 43758.5), x1 = vLaid.x / 0.6 + off * 7.0 + (rkMid - 0.5) * 0.3;
          float c0 = floor(x1), fx = fract(x1), j = 0.5 + 0.5 * (fract(sin((c0 + r0 * 57.0) * 311.7) * 13758.3) - 0.5);
          float c1 = fx < j ? c0 - 0.5 : c0 + 0.5, j0 = fx < j ? -0.5 + 0.5 * (fract(sin((c0 - 1.0 + r0 * 57.0) * 311.7) * 13758.3) - 0.5) : j;
          float j1 = fx < j ? j : 1.5 + 0.5 * (fract(sin((c0 + 1.0 + r0 * 57.0) * 311.7) * 13758.3) - 0.5);
          float ex = min(fx - j0, j1 - fx) * 0.6, ey = min(fy, 1.0 - fy) * 0.31, e = min(ex, ey);
          float tone = fract(sin((c1 * 2.0 + r0 * 113.0) * 78.233) * 9631.7), joint = smoothstep(0.004, 0.035, e);
          float fine = 1.0 - smoothstep(0.03, 0.12, fwidth(vLaid.y));
          diffuseColor.rgb *= mix(0.84, (0.36 + 0.64 * joint) * (0.76 + tone * 0.46), fine);
          laidH = smoothstep(0.0, 0.06, e) * 0.035;
        }`;
// Weathered rock: grained and mottled from all three sides in world space (nothing is stretched, and no two stones are
// alike), cracks, lichen and moss on what faces up, and snow lying on it. aGlow (on the stairway): how much lamplight
// falls there at night.
function rockMaterial({ moss = 0.4, crack = 1, scale = 1, relief = 1, facet = 0.5, glow = false, laid = false } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true }), uGrain = { value: grainTexture() };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = uGrain; s.uniforms.uSnow = WX.uSnow; s.uniforms.uLamp = lampLevel;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRkP;\nvarying vec3 vRkN;${glow ? '\nattribute float aGlow;\nvarying float vGlow;' : ''}${laid ? '\nvarying vec2 vLaid;' : ''}`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        vec4 rkP = vec4(transformed, 1.0); vec3 rkN = objectNormal;
        #if defined( USE_BATCHING )
          rkP = batchingMatrix * rkP; rkN = mat3(batchingMatrix) * rkN;
        #elif defined( USE_INSTANCING )
          rkP = instanceMatrix * rkP; rkN = mat3(instanceMatrix) * rkN;
        #endif
        vRkP = (modelMatrix * rkP).xyz; vRkN = mat3(modelMatrix) * rkN;${glow ? '\n vGlow = aGlow;' : ''}${laid ? '\n vLaid = uv;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uGrain;\nuniform float uLamp;\nvarying vec3 vRkP;\nvarying vec3 vRkN;${glow ? '\nvarying float vGlow;' : ''}${laid ? '\nvarying vec2 vLaid;' : ''}\n${snowGLSL}\n${microBumpGLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 rkU = normalize(vRkN), rkW = rkU * rkU; rkW = rkW * rkW + 1e-4; rkW /= rkW.x + rkW.y + rkW.z;
        vec3 rkQ = vRkP * ${(0.33 * scale).toFixed(3)};
        #define RKT(k) (texture2D(uGrain, rkQ.zy * k).rg * rkW.x + texture2D(uGrain, rkQ.xz * k).rg * rkW.y + texture2D(uGrain, rkQ.xy * k).rg * rkW.z)
        vec2 rkA = RKT(1.0), rkB = RKT(0.21);
        float rkFine = clamp((rkA.r - 0.5) * 2.2 + 0.5, 0.0, 1.0), rkMid = clamp((rkA.g - 0.5) * 1.8 + 0.5, 0.0, 1.0), rkBig = clamp((rkB.g - 0.5) * 1.8 + 0.5, 0.0, 1.0);
        float rkFar = smoothstep(25.0, 90.0, length(vViewPosition));
        float rkCrack = (1.0 - smoothstep(0.0, 0.05, abs(rkMid - 0.5 + (rkFine - 0.5) * 0.12))) * ${crack.toFixed(2)} * smoothstep(0.35, 0.6, rkBig);
        diffuseColor.rgb *= (0.66 + mix(rkFine, 0.5, rkFar) * 0.34 + rkMid * 0.34) * (0.78 + rkBig * 0.42) * (1.0 - rkCrack * 0.45);
        float laidH = 0.0;
        ${laid ? LAID : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.40, 0.29), smoothstep(0.66, 0.8, rkMid * 0.6 + rkFine * 0.4) * 0.45);
        float rkMoss = smoothstep(0.35, 0.85, rkU.y) * smoothstep(0.46, 0.66, rkBig * 0.6 + rkMid * 0.4) * ${moss.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.115, 0.035) * (0.7 + rkFine * 0.7), rkMoss);
        diffuseColor.rgb = mix(diffuseColor.rgb, SNOW_COL * (0.92 + rkFine * 0.12), snowCover(rkU.y, rkMid));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // (the flat faces it was broken into, seen through the rounding of its edges)
        vec3 rkF = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, rkF * sign(dot(rkF, normal)), ${facet.toFixed(2)}));
        // (its grain fades where it would be finer than the picture can show: far off, or seen at a slant)
        float rkClose = 1.0 - smoothstep(0.012, 0.05, max(length(dFdx(vRkP)), length(dFdy(vRkP))));
        normal = microBump(normal, -vViewPosition, (rkA.r * 0.006 + rkA.g * 0.03 - rkCrack * 0.004) * ${relief.toFixed(2)} * rkClose + laidH * (1.0 - smoothstep(0.04, 0.12, max(length(dFdx(vRkP)), length(dFdy(vRkP))))));`);
    if (glow) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.60, 0.27) * (vGlow * uLamp * 1.15);');
  };
  m.customProgramCacheKey = () => `rock-${moss}-${crack}-${scale}-${relief}-${facet}-${glow}-${laid}`;
  return m;
}

// ---------------- the bare rock and the scree ----------------
// An outcrop: an angular mass cut by joints (flat faces where it has split) and bedded in rough layers.
function outcrop(seed, detail) {
  const R = rng(seed), ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
  const g = mergeVertices(ico), p = g.attributes.position, planes = [], v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < 15; i++) { const a = R() * 6.28, y = R() * 1.5 - 0.55; planes.push({ n: new THREE.Vector3(Math.cos(a), y, Math.sin(a)).normalize(), d: 0.52 + R() * 0.3 }); }
  const bed = 0.5 + R() * 0.6, tx = (R() - 0.5) * 0.5, tz = (R() - 0.5) * 0.5, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const q of planes) { const e = v.dot(q.n) - q.d; if (e > 0) v.addScaledVector(q.n, -e * 0.96); }
    // the beds: some stand out, some are worn back
    const l = (v.y + v.x * tx + v.z * tz) * 5.2 + bed * 7, k = Math.floor(l), f = l - k, h = (j) => { const s = Math.sin((j + seed) * 91.7) * 4375.5; return s - Math.floor(s); };
    const out = 1 + (h(k) + (h(k + 1) - h(k)) * smoothstep(0.78, 1, f) - 0.5) * 0.17 - 0.05 * Math.exp(-(((f - 0.89) / 0.07) ** 2));
    const r = 1 + 0.05 * noise2(v.x * 3 + seed, v.z * 3 + v.y * 2.1) + 0.025 * noise2(v.x * 8 - seed, v.z * 8 + v.y * 7);
    n.copy(v); v.x *= out * r; v.z *= out * r; v.y *= r;
    p.setXYZ(i, v.x, v.y * 0.86, v.z);
    const c = (0.78 + h(k) * 0.3) * (0.8 + 0.2 * smoothstep(-0.6, 0.2, v.y)), w = h(k + 9);
    col[i * 3] = c * (0.36 + w * 0.05); col[i * 3 + 1] = c * (0.325 + w * 0.03); col[i * 3 + 2] = c * (0.265 + w * 0.005);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// what vegetation.js draws with its forests: [material, [{ near, far, items, sink }], options]
export function mountainRocks() {
  const of = (list, v) => list.filter((o) => o.v === v), out = [];
  const items = layout.outcrops.map((o) => {
    // leaning back into the slope it stands out of, its foot well down in the ground
    const w = o.s * (0.95 + o.t * 0.5), h = o.s * (0.62 + o.t * 0.4), d = o.s * 0.8;
    return { x: o.x, z: o.z, y: heightAt(o.x, o.z) - o.s * (0.12 + 0.2 * Math.min(1.2, o.steep)), rot: o.face, tilt: Math.min(0.75, o.steep * 0.6), roll: (o.t - 0.5) * 0.5, sv: new THREE.Vector3(w, h, d), v: o.v };
  });
  out.push([rockMaterial({ moss: 0.55, scale: 0.55, relief: 2.4 }), [0, 1, 2, 3].map((v) => ({ near: outcrop(31 + v * 11, 5), far: outcrop(31 + v * 11, 2), items: of(items, v), sink: 0 })), { nearD: 130 }]);
  const scree = layout.scree.map((o) => ({ ...o, y: heightAt(o.x, o.z) - o.s * 0.12, tilt: (o.v - 1) * 0.5, sv: new THREE.Vector3(o.s * (1 + o.v * 0.25), o.s * 0.75, o.s) }));
  out.push([rockMaterial({ moss: 0.25, scale: 1.4 }), [0, 1, 2].map((v) => ({ near: outcrop(71 + v * 5, 1), far: outcrop(71 + v * 5, 0), items: of(scree, v), sink: 0 })), { maxD: 170, nearD: 60, cast: false }]);
  return out;
}

// ---------------- building with loose stones ----------------
// Shapes gathered into one mesh: position, a normal and a colour in bytes, and the lamplight.
class Heap {
  constructor() { this.P = []; this.C = []; this.I = []; this.n = 0; }
  v(x, y, z, r, g, b) { this.P.push(x, y, z); this.C.push(r, g, b); return this.n++; }
  quad(a, b, c, d) { this.I.push(a, b, c, a, c, d); }
  mesh(mat) {
    const g = new THREE.BufferGeometry(), n = this.n, C = this.C, P = new Float32Array(this.P), I = n > 65535 ? new Uint32Array(this.I) : new Uint16Array(this.I);
    const N = new Float32Array(n * 3);
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
    }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < n * 3; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    const lamps = STAIRS.lamps.filter((l) => l.x > x0 - 7 && l.x < x1 + 7 && l.z > z0 - 7 && l.z < z1 + 7);
    const Nb = new Int8Array(n * 4), Cb = new Uint8Array(n * 4), G = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const j = i * 3, l = 127 / (Math.sqrt(N[j] * N[j] + N[j + 1] * N[j + 1] + N[j + 2] * N[j + 2]) || 1);
      for (let k = 0; k < 3; k++) { Nb[i * 4 + k] = N[i * 3 + k] * l; Cb[i * 4 + k] = Math.max(0, Math.min(255, C[j + k] * 255)); }
      Cb[i * 4 + 3] = 255;
      if (lamps.length) G[i] = glowAt(P[j], P[j + 2], lamps) * 255;
    }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nb, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(Cb, 4, true)); g.setAttribute('aGlow', new THREE.BufferAttribute(G, 1, true));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeBoundingSphere();
    g.userData.freeable = true;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true; m.userData.dynamic = true; // (not to be merged with the village's things)
    this.P = this.C = this.I = null;
    return m;
  }
}
// how much light falls at a place from the lamps by the stairway
export function glowAt(x, z, lamps = STAIRS.lamps) {
  let g = 0;
  for (const l of lamps) { const dx = x - l.x, dz = z - l.z, d2 = dx * dx + dz * dz; if (d2 < 49) g += Math.pow(1 - Math.sqrt(d2) / 7, 2); }
  return Math.min(0.8, g);
}
// a rough block, corners knocked off: w along the way (tx, tz), h high, d across; its middle at (x, y, z)
const LAT = []; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j || k) LAT.push([i, j, k, [0, 1, 0.965, 0.89][Math.abs(i) + Math.abs(j) + Math.abs(k)]]);
const LATI = (() => {
  const at = (i, j, k) => LAT.findIndex((q) => q[0] === i && q[1] === j && q[2] === k), f = [];
  for (const [ax, u, w] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [-1, 1]) for (let a = -1; a < 1; a++) for (let b = -1; b < 1; b++) {
    const c = (du, dw) => { const q = [0, 0, 0]; q[ax] = s; q[u] = a + du; q[w] = b + dw; return at(...q); };
    f.push(s > 0 ? [c(0, 0), c(1, 0), c(1, 1), c(0, 1)] : [c(0, 0), c(0, 1), c(1, 1), c(1, 0)]);
  }
  return f;
})();
function block(H, R, x, y, z, tx, tz, w, h, d, tint, { roll = 0, lean = 0, rough = 0.09 } = {}) {
  const nx = -tz, nz = tx, base = H.n;
  const cr = Math.cos(roll), sr = Math.sin(roll), cl = Math.cos(lean), sl = Math.sin(lean);
  for (const [i, j, k, r] of LAT) {
    const q = () => r * (1 + (R() - 0.5) * 2 * rough);
    let a = i * w * 0.5 * q(), b = j * h * 0.5 * q(), c = k * d * 0.5 * q();
    [a, b] = [a * cr - b * sr, a * sr + b * cr]; [c, b] = [c * cl - b * sl, c * sl + b * cl];
    const sh = tint * (0.86 + 0.16 * j + R() * 0.06);
    H.v(x + tx * a + nx * c, y + b, z + tz * a + nz * c, sh * 0.385, sh * 0.35, sh * 0.295);
  }
  // (along, up, across) is right-handed when across is to the right going up
  for (const [a, b, c, e] of LATI) H.quad(base + a, base + b, base + c, base + e);
}

// ---------------- the stairway ----------------
export function buildStairway({ M, mesh, box, cyl, lathe, signMat, boardCanvas }) {
  const S = STAIRS, out = new THREE.Group(), R = rng(2207), q = {};
  const pt = (s, v, o = {}) => { S.at(s, q); o.x = q.x - q.tz * v; o.z = q.z + q.tx * v; o.tx = q.tx; o.tz = q.tz; return o; };
  const line = (s) => { const it = S.itemAt(Math.max(0, Math.min(S.L, s))); return it.y0 + (it.y1 - it.y0) * Math.max(0, Math.min(1, (s - it.s0) / (it.s1 - it.s0))); };
  const rise = (s) => Math.atan((stairLine(s + 0.6) - stairLine(s - 0.6)) / 1.2);

  // how far the ground falls away beside the path, on each side, evened out along it: where it's far, a low wall
  const NS = Math.ceil(S.L), fall = [-1, 1].map((sd) => {
    const raw = []; for (let s = 0; s <= NS; s++) { const v = sd * (S.itemAt(Math.min(S.L, s)).hw + 3.6), p = pt(Math.min(S.L, s), v); raw.push(line(Math.min(S.L, s)) - baseHeight(p.x, p.z)); }
    return raw.map((_, i) => { let a = 0, n = 0; for (let k = -3; k <= 3; k++) if (raw[i + k] !== undefined) { a += raw[i + k]; n++; } return a / n; });
  });
  const wall = fall.map((f, k) => {
    const on = f.map((v, i) => v > 1.15 && i > 5 && i < NS - 6), sd = k ? 1 : -1;
    // (a wall's worth of it at least, and none across a seat)
    for (let i = 0; i < on.length; i++) if (on[i]) { let j = i; while (on[j]) j++; if (j - i < 6) for (let t = i; t < j; t++) on[t] = false; i = j; }
    for (const r of S.rests) if (r.side === sd) for (let i = Math.floor(r.s - 5); i <= r.s + 7; i++) on[i] = false;
    return on;
  });

  const stoneM = rockMaterial({ moss: 0.32, crack: 0.7, scale: 1.5, relief: 0.8, glow: true });
  const CH = 9, detail = Array.from({ length: CH }, () => new Heap()), core = new Heap();
  const chunkOf = (s) => detail[Math.min(CH - 1, Math.floor((s / S.L) * CH))];

  // --- the treads ---
  // One slab: s0–s1 along the path, v0–v1 across it, its top from y0 to y1, its front face `deep` high. Its edges are
  // worn round, the middle of the path is worn a little hollow, and each lies a hair out of true.
  const slab = (H, s0, s1, v0, v1, y0, y1, deep, tint, wear) => {
    const w = v1 - v0, l = s1 - s0, nu = Math.max(2, Math.round(w / 0.3)), e = Math.min(0.05, w * 0.12, l * 0.16), base = H.n;
    const V = [v0, v0 + e], D = [s0, s0 + e];
    for (let i = 1; i < nu; i++) V.push(v0 + (w * i) / nu);
    V.push(v1 - e, v1); if (l > 0.5) for (let i = 1; i < Math.round(l / 0.3); i++) D.push(s0 + (l * i) / Math.round(l / 0.3)); D.push(s1 - e, s1);
    const nv = V.length, nd = D.length, tr = (R() - 0.5) * 0.012, tf = (R() - 0.5) * 0.008, ph = R() * 50, chip = R() < 0.25 ? (R() < 0.5 ? 0 : nv - 1) : -1;
    const warm = (R() - 0.5) * 0.05, cr = tint * (0.405 + warm), cg = tint * 0.368, cb = tint * (0.305 - warm);
    for (let j = 0; j < nd; j++) { S.at(D[j], q); const qx = q.x, qz = q.z, tx = q.tx, tz = q.tz; for (let i = 0; i < nv; i++) {
      const ei = i === 0 || i === nv - 1, ej = j === 0 || j === nd - 1;
      let v = V[i], s = D[j];
      // a hand-cut outline: wavering edges, corners rounded or broken off
      if (j === 0) s += 0.012 * noise2(v * 3.1 + ph, ph); if (ei) v += 0.01 * noise2(s * 4 + ph, ph + 7);
      if (ei && ej) { v += (i ? -1 : 1) * 0.022; s += (j ? -1 : 1) * 0.022; if (i === chip && j === 0) { v += (i ? -1 : 1) * 0.05; s += 0.05; } }
      const hollow = -0.011 * Math.exp(-((v / 0.62) ** 2)) * wear, y = y0 + (y1 - y0) * ((s - s0) / l) + hollow + 0.005 * noise2(v * 2.6 + ph, s * 2.6) + tr * ((i / (nv - 1)) * 2 - 1) + tf * ((j / (nd - 1)) * 2 - 1) - (ei || ej ? (ei && ej ? 0.02 : 0.013) : 0);
      const e1 = s - D[j], px = qx + tx * e1 - tz * v, pz = qz + tz * e1 + tx * v, polish = 1 + 0.1 * wear * Math.exp(-((v / 0.7) ** 2)), k = (ei || ej ? 0.8 : 1) * polish * (0.96 + R() * 0.08);
      H.v(px, y, pz, cr * k, cg * k, cb * k);
    } }
    for (let j = 0; j < nd - 1; j++) for (let i = 0; i < nv - 1; i++) { const a = base + j * nv + i; H.quad(a, a + 1, a + nv + 1, a + nv); }
    // the front and the two ends, straight down, dark at the foot
    const loop = []; for (let j = nd - 1; j >= 0; j--) loop.push(base + j * nv); for (let i = 1; i < nv; i++) loop.push(base + i); for (let j = 1; j < nd; j++) loop.push(base + j * nv + nv - 1);
    let prev = -1, pid = 0;
    for (const r of loop) { const id = H.v(H.P[r * 3], H.P[r * 3 + 1] - deep, H.P[r * 3 + 2], cr * 0.42, cg * 0.42, cb * 0.42); if (prev >= 0) H.quad(pid, prev, id, r); prev = id; pid = r; }
  };
  const row = (H, it, s0, s1, y0, y1, deep, n, mossy) => {
    const hw = it.hw, cuts = [-hw];
    for (let i = 1; i < n; i++) cuts.push(-hw + ((2 * hw) / n) * (i + (R() - 0.5) * 0.55));
    cuts.push(hw);
    for (let i = 0; i < n; i++) {
      const outer = (i === 0 ? -1 : i === n - 1 ? 1 : 0) * (R() - 0.35) * 0.09; // (the ends don't line up)
      slab(H, s0 + (R() - 0.5) * 0.012, s1, cuts[i] + 0.007 + (outer < 0 && i === 0 ? outer : 0), cuts[i + 1] - 0.007 + (outer > 0 && i === n - 1 ? outer : 0), y0 + (R() - 0.5) * 0.008, y1 + (R() - 0.5) * 0.008, deep, (0.84 + R() * 0.3) * mossy, 1);
    }
  };
  for (const it of S.items) {
    const H = chunkOf(it.s0), l = it.s1 - it.s0, shade = 0.95 + 0.1 * noise2(it.s0 * 0.21, 2);
    if (it.kind === 'step') row(H, it, it.s0, it.s1 + 0.07, it.y0, it.y0, it.rise + 0.05, 2 + Math.floor(R() * 2.4), shade);
    else if (it.kind === 'flag') {
      const n = Math.max(1, Math.round(l / 0.62)), up = Math.max(0.1, (it.rise || 0) + 0.06);
      for (let k = 0; k < n; k++) { const a = it.s0 + (l * k) / n, b = it.s0 + (l * (k + 1)) / n, y = (s) => it.y0 + (it.y1 - it.y0) * ((s - it.s0) / l); row(H, it, a + (k ? 0.012 : 0), b + (k === n - 1 ? 0.05 : 0), y(a), y(b), k ? 0.08 : up, 2 + Math.floor(R() * 2.6), shade); }
    } else if (R() < 0.55) {
      // a flat stone or two sunk in the earth
      const v = (R() - 0.5) * 1.3, w = 0.28 + R() * 0.3; slab(H, it.s0 + 0.12, it.s0 + 0.42 + R() * 0.35, v - w, v + w, line(it.s0 + 0.12) + 0.008, line(it.s0 + 0.6) + 0.008, 0.07, 0.8 + R() * 0.2, 0.5);
    }
  }
  // --- what they are bedded on: a rough mass of stone just under the slabs. (It is also what is seen of the stairway
  // from far off, once the slabs are too small to tell apart.)
  {
    const c = [0.29, 0.265, 0.22];
    for (const it of S.items) {
      if (it.kind === 'earth') continue;
      const drop = 0.027, a = it.s0 + 0.03, b = it.s1 + 0.05, w = it.hw - 0.03, y0 = it.y0 - drop, y1 = it.y1 - drop, f = it.kind === 'step' ? it.rise + 0.35 : 0.45, t = 0.9 + 0.2 * R();
      const m = [[a, -w, y0], [a, 0, y0], [a, w, y0], [b, -w, y1], [b, 0, y1], [b, w, y1]].map(([s, v, y]) => { const p = pt(s, v, {}); return [p, core.v(p.x, y, p.z, c[0] * t, c[1] * t, c[2] * t), y]; });
      core.quad(m[0][1], m[1][1], m[4][1], m[3][1]); core.quad(m[1][1], m[2][1], m[5][1], m[4][1]);
      const lo = m.map(([p, , y], i) => [core.v(p.x, y, p.z, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8), core.v(p.x, y - (i < 3 ? f : f + 0.25), p.z, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5)]);
      const side = (i, j) => core.quad(lo[i][0], lo[i][1], lo[j][1], lo[j][0]);
      side(0, 1); side(1, 2); side(2, 5); side(3, 0);
    }
  }

  // --- along its edges: the low wall on the falling side, rough edging stones where there is none, and the stones
  // that hold up the bank below it and hold back the bank above ---
  const tufts = [];
  for (const [k, sd] of [[0, -1], [1, 1]]) {
    const on = (s) => wall[k][Math.max(0, Math.min(NS, Math.round(s)))];
    // the wall: two courses and a coping of flat stones, breaking off roughly at its ends
    for (let i = 0; i < wall[k].length; i++) if (wall[k][i]) {
      let j = i; while (wall[k][j]) j++;
      const a = i - 0.4, b = j - 0.6, off = (s) => sd * (S.itemAt(s).hw + 0.27);
      const end = (s) => Math.min(1, (Math.min(s - a, b - s) + 0.25) / 1.3);
      for (let c = 0; c < 3; c++) for (let s = a + R() * 0.2; s < b;) {
        const w = 0.3 + R() * 0.32, m = s + w / 2, t = end(m); s += w;
        if (c >= 1 + 2 * t - (R() < 0.05 ? 0.6 : 0)) continue;
        const p = pt(m, off(m)), H = chunkOf(m); block(H, R, p.x, line(m) + 0.04 + c * 0.17 + (R() - 0.5) * 0.02, p.z, p.tx, p.tz, w * 1.08, 0.23, 0.33 + R() * 0.07, 0.78 + R() * 0.38, { roll: rise(m) * 0.55 + (R() - 0.5) * 0.08 });
      }
      for (let s = a + 0.9; s < b - 0.9;) { const w = 0.34 + R() * 0.3, m = s + w / 2; s += w; const p = pt(m, off(m)); block(chunkOf(m), R, p.x, stairLine(m) + 0.5, p.z, p.tx, p.tz, w * 1.06, 0.13, 0.46 + R() * 0.05, 0.95 + R() * 0.25, { roll: rise(m), rough: 0.05 }); }
      // (as it is from far off)
      for (let s = a + 0.5, first = true, pr = null; s <= b - 0.3; s += 1.2, first = false) {
        const p = [0.14, -0.14].map((d) => pt(s, off(s) + d, {})), y = line(s), n = [core.v(p[0].x, y - 0.3, p[0].z, 0.2, 0.18, 0.15), core.v(p[0].x, y + 0.45, p[0].z, 0.33, 0.3, 0.25), core.v(p[1].x, y + 0.45, p[1].z, 0.33, 0.3, 0.25), core.v(p[1].x, y - 0.3, p[1].z, 0.2, 0.18, 0.15)];
        if (!first) for (let e = 0; e < 3; e++) core.quad(pr[e], pr[e + 1], n[e + 1], n[e]);
        pr = n;
      }
      for (let s = a; s < b; s += 2) { const e = Math.min(b, s + 2.05), m = (s + e) / 2, p = pt(m, off(m)); colliders.push({ kind: 'b', x: p.x, z: p.z, rot: Math.atan2(p.tx, p.tz), hw: 0.2, hd: (e - s) / 2, height: line(m) + 0.75 }); }
      i = j;
    }
    for (let s = 0.8; s < S.L - 1.2;) {
      const w = 0.24 + R() * R() * 0.55, m = s + w / 2; s += w + R() * R() * 0.7;
      if (on(m) || S.flare(m, sd) > 0.4) continue;
      const it = S.itemAt(m), h = 0.2 + R() * 0.22, p = pt(m, sd * (it.hw + 0.13 + R() * 0.12));
      block(chunkOf(m), R, p.x, line(m) + 0.02 + R() * 0.07 - h * 0.18, p.z, p.tx, p.tz, w, h, 0.2 + R() * 0.16, 0.68 + R() * 0.4, { roll: (R() - 0.5) * 0.3, lean: (R() - 0.5) * 0.3, rough: 0.14 });
    }
    // the banks: stone after stone down (or up) the raw slope, as far as it is steep
    for (let c = 0; c < 9; c++) for (let s = 1 + R(); s < S.L - 1;) {
      const w = 0.26 + R() * 0.38, m = s + w / 2; s += w * (0.96 + R() * 0.16);
      const it = S.itemAt(m), P0 = line(m), t = it.hw + S.flare(m, sd) + 0.42 + c * 0.14, a = pt(m, sd * t, {}), h = heightAt(a.x, a.z), b = pt(m, sd * (t + 0.22), {}), h2 = heightAt(b.x, b.z), up = h > P0;
      if (Math.abs(h2 - h) < 0.2 || (up && (h - P0 > 0.95 || R() < 0.12 + c * 0.13)) || (!up && R() < 0.04)) continue;
      block(chunkOf(m), R, a.x, h - (up ? 0.02 : 0.06) + (R() - 0.5) * 0.04, a.z, a.tx, a.tz, w, 0.2 + R() * 0.12, 0.26 + R() * 0.12, 0.6 + R() * 0.38, { roll: (R() - 0.5) * 0.24, rough: 0.13 });
    }
    for (let s = 0.5; s < S.L - 1; s += 0.22 + R() * 0.75) {
      const g = noise2(s * 0.11, sd * 5) + 0.45; if (R() > g) continue;
      const v = S.itemAt(s).hw + S.flare(s, sd) + (on(s) ? 0.55 : 0.1) + R() * R() * 1.3, p = pt(s, sd * v, {});
      tufts.push({ x: p.x, z: p.z, y: heightAt(p.x, p.z) - 0.03, s: 0.55 + R() * 0.75, rot: R() * 6.28, at: s });
    }
  }

  // --- the resting places: a stone seat with its back to the slope, a frame hung with a bell and marigolds, a water
  // pot on a stone ---
  const gold = [], wood = [], pots = [], posts = [];
  const put = (list, geo, x, y, z, ry = 0) => list.push(geo.rotateY(ry).translate(x, y, z));
  const garland = [];
  const string = (ax, ay, az, bx, by, bz, sag, n) => { for (let i = 0; i <= n; i++) { const t = i / n; garland.push([ax + (bx - ax) * t, ay + (by - ay) * t - Math.sin(t * Math.PI) * sag, az + (bz - az) * t, i % 5 === 4]); } };
  const bell = (x, y, z, k = 1) => { gold.push(lathe([[0.001, 0.0], [0.028, 0.0], [0.03, 0.03], [0.115, 0.035], [0.1, 0.09], [0.07, 0.2], [0.045, 0.24], [0.001, 0.25]].map(([r, h]) => [r * k, h * k]), 12).translate(x, y - 0.25 * k, z)); };
  for (const { s, side } of S.rests) {
    const it = S.itemAt(s), H = chunkOf(s), ground = (p) => heightAt(p.x, p.z);
    for (const ds of [-0.55, 0.75]) {
      const p = pt(s + ds, side * (it.hw + 1.45), {}), g = ground(p);
      for (const e of [-0.42, 0.42]) block(H, R, p.x + p.tx * e, g + 0.17, p.z + p.tz * e, p.tx, p.tz, 0.24, 0.42, 0.42, 0.8 + R() * 0.2, { rough: 0.06 });
      block(H, R, p.x, g + 0.43, p.z, p.tx, p.tz, 1.28, 0.12, 0.52, 1.02, { rough: 0.035 });
      colliders.push({ kind: 'b', x: p.x, z: p.z, rot: Math.atan2(p.tx, p.tz), hw: 0.26, hd: 0.66, height: g + 0.6 });
    }
    // a low back wall behind it
    for (let c = 0; c < 3; c++) for (let u = -1.9; u < 2.1;) { const w = 0.3 + R() * 0.3, p = pt(s + u + w / 2, side * (it.hw + 1.98), {}); u += w; if (c === 2 && R() < 0.35) continue; block(H, R, p.x, ground(p) + 0.08 + c * 0.2, p.z, p.tx, p.tz, w * 1.06, 0.23, 0.34, 0.68 + R() * 0.36, { rough: 0.1 }); }
    // the bell frame
    const a = pt(s - 2.0, side * (it.hw + 0.55), {}), b = pt(s - 2.0, side * (it.hw + 1.65), {}), top = Math.max(ground(a), ground(b)) + 1.95;
    for (const p of [a, b]) { const g = ground(p), h = top - g + 0.25; put(posts, new THREE.CylinderGeometry(0.05, 0.065, h, 7), p.x, g + h / 2 - 0.15, p.z); colliders.push({ kind: 'c', x: p.x, z: p.z, r: 0.12, height: top }); }
    { const L = Math.hypot(b.x - a.x, b.z - a.z) + 0.5; put(posts, new THREE.CylinderGeometry(0.045, 0.05, L, 7).rotateX(Math.PI / 2), (a.x + b.x) / 2, top, (a.z + b.z) / 2, Math.atan2(b.x - a.x, b.z - a.z)); }
    bell((a.x + b.x) / 2, top - 0.12, (a.z + b.z) / 2, 1.25);
    string(a.x, top - 0.02, a.z, b.x, top - 0.02, b.z, 0.22, 18);
    for (const p of [a, b]) string(p.x, top, p.z, p.x, top - 0.75, p.z, 0, 11);
    const w = pt(s + 1.75, side * (it.hw + 1.4), {}), g = ground(w);
    block(H, R, w.x, g + 0.12, w.z, w.tx, w.tz, 0.55, 0.34, 0.5, 0.85); colliders.push({ kind: 'c', x: w.x, z: w.z, r: 0.3, height: g + 0.8 });
    pots.push(lathe([[0.001, 0], [0.1, 0.01], [0.17, 0.1], [0.175, 0.17], [0.11, 0.27], [0.075, 0.31], [0.1, 0.35], [0.085, 0.355], [0.06, 0.32], [0.001, 0.31]], 16).translate(w.x, g + 0.27, w.z));
    // stones set round the foot of the tree
    { const t = pt(s + 4.1, side * (S.itemAt(s + 4.1).hw + 1.35), {}); for (let k = 0; k < 11; k++) { const a = (k / 11) * 6.283, x = t.x + Math.cos(a) * 0.92, z = t.z + Math.sin(a) * 0.92; block(H, R, x, heightAt(x, z) + 0.02, z, -Math.sin(a), Math.cos(a), 0.42 + R() * 0.12, 0.26, 0.24, 0.72 + R() * 0.35); } }
  }

  // --- the lamps: a small stone pillar with an open house for the flame on top ---
  const flames = [];
  for (const l of S.lamps) {
    const H = chunkOf(l.s), p = pt(l.s, l.v, {}), g = Math.max(heightAt(p.x, p.z), wall[l.side > 0 ? 1 : 0][Math.round(l.s)] ? line(l.s) + 0.5 : -1e9) - 0.06, o = (y, w, h, d, t, r = 0.03) => block(H, R, p.x, g + y, p.z, p.tx, p.tz, w, h, d, t, { rough: r });
    o(0.1, 0.42, 0.3, 0.42, 0.85); o(0.42, 0.26, 0.5, 0.26, 0.95); o(0.7, 0.38, 0.08, 0.38, 1.0);
    for (const [e, f] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) block(H, R, p.x + p.tx * e * 0.12 - p.tz * f * 0.12, g + 0.84, p.z + p.tz * e * 0.12 + p.tx * f * 0.12, p.tx, p.tz, 0.07, 0.24, 0.07, 0.95, { rough: 0.02 });
    o(0.99, 0.4, 0.09, 0.4, 1.0); o(1.08, 0.24, 0.12, 0.24, 1.0);
    flames.push(new THREE.Vector3(p.x, g + 0.83, p.z));
    colliders.push({ kind: 'c', x: p.x, z: p.z, r: 0.22, height: g + 1.1 });
  }

  // --- the gateway at the foot of it: two stone piers under a lintel, hung with bells and marigolds ---
  {
    const p = pt(0.6, 0, {}), w = S.itemAt(0.6).hw + 0.55, y = S.h0, rot = Math.atan2(p.tx, p.tz), gate = new THREE.Group();
    gate.position.set(p.x, y, p.z); gate.rotation.y = rot;
    for (const sx of [-1, 1]) {
      mesh(box(1.0, 0.7, 1.0), M.stoneDark, sx * w, 0.1, 0, gate); mesh(box(0.66, 2.75, 0.66), M.stone, sx * w, 1.8, 0, gate);
      for (const h of [0.55, 1.75, 2.95]) mesh(box(0.78, 0.13, 0.78), M.stoneDark, sx * w, h, 0, gate);
      mesh(box(0.95, 0.22, 0.95), M.stone, sx * w, 3.2, 0, gate);
      mesh(lathe([[0.3, 0], [0.33, 0.08], [0.2, 0.2], [0.24, 0.34], [0.14, 0.52], [0.05, 0.6], [0.001, 0.74]], 14), M.stone, sx * w, 3.8, 0, gate);
      const q2 = pt(0.6, -sx * w, {}); colliders.push({ kind: 'c', x: q2.x, z: q2.z, r: 0.5 });
    }
    mesh(box(w * 2 + 1.3, 0.42, 0.62), M.stone, 0, 3.5, 0, gate); mesh(box(w * 2 + 1.6, 0.14, 0.86), M.stoneDark, 0, 3.77, 0, gate);
    const c = boardCanvas('SUMMIT TEMPLE · ' + S.N + ' STEPS', { bg: '#8c3f24' });
    for (const f of [1, -1]) { const b = mesh(box(3.0, 0.5, 0.05), signMat(c), 0, 4.12, f * 0.2, gate); if (f < 0) b.rotation.y = Math.PI; b.userData.dynamic = true; }
    mesh(box(3.2, 0.62, 0.3), M.woodDark, 0, 4.12, 0, gate);
    out.add(gate);
    const X = (lx, lz) => [p.x + lx * Math.cos(rot) + lz * Math.sin(rot), p.z - lx * Math.sin(rot) + lz * Math.cos(rot)];
    for (const i of [-1, 0, 1]) { const [bx, bz] = X(i * 0.62, 0); bell(bx, y + 3.24 - Math.abs(i) * 0.0, bz, 1.3); }
    for (const f of [-0.36, 0.36]) { const a = X(-w + 0.3, f), m = X(0, f), b = X(w - 0.3, f); string(a[0], y + 3.25, a[1], m[0], y + 3.25, m[1], 0.32, 22); string(m[0], y + 3.25, m[1], b[0], y + 3.25, b[1], 0.32, 22); string(a[0], y + 3.25, a[1], a[0], y + 2.2, a[1], 0, 14); string(b[0], y + 3.25, b[1], b[0], y + 2.2, b[1], 0, 14); }
  }
  // --- at the top, a broad step up on to the summit's platform ---
  {
    const e = S.pts[S.pts.length - 1], dx = PEAK.x - e.x, dz = PEAK.z - e.z, l = Math.hypot(dx, dz), tx = dx / l, tz = dz / l, H = detail[CH - 1];
    for (let i = -2; i <= 2; i++) block(H, R, PEAK.x - tx * 9.25 - tz * i * 0.66, PEAK.y + 0.06, PEAK.z - tz * 9.25 + tx * i * 0.66, tz, -tx, 0.68, 0.26, 0.7, 0.92 + R() * 0.2, { rough: 0.04 });
    // (a foot comes up on to it, and from it on to the platform, a little at a time)
    for (const [r, up] of [[9.72, 0.06], [9.66, 0.12], [9.6, 0.18], [9.1, 0.24], [9.05, 0.3]]) surfaces.push({ kind: 'b', x: PEAK.x - tx * (r - 0.5), z: PEAK.z - tz * (r - 0.5), rot: Math.atan2(tx, tz), hw: 1.66, hd: 0.5, top: PEAK.y + up });
    // (the level ground between the last tread and that step, flagged)
    for (let r = 11.95, k = 0; r > 9.7; r -= 0.58, k++) for (let i = -2; i <= 2; i++) block(H, R, PEAK.x - tx * (r - 0.3) - tz * (i * 0.66 + (k % 2) * 0.2), PEAK.y - 0.055, PEAK.z - tz * (r - 0.3) + tx * (i * 0.66 + (k % 2) * 0.2), tz, -tx, 0.66, 0.14, 0.57, 0.85 + R() * 0.25, { rough: 0.03 });
  }

  // --- all of it, gathered up ---
  const coreMesh = core.mesh(stoneM); coreMesh.castShadow = false; // (what stands on it casts the shadows) out.add(coreMesh);
  for (const h of detail) { const m = h.mesh(stoneM); out.add(m); cullBeyond(m, 130); }
  const flat = (list) => list.map((g) => (g.index ? g.toNonIndexed() : g));
  const plain = (list, mat) => { for (const g of flat(list)) { const m = mesh(g, mat); out.add(m); } };
  plain(posts, M.woodDark); plain(gold, M.gold); plain(pots, M.terracotta); void wood;
  // the marigolds: little rosettes, orange and yellow, a green leaf now and then
  {
    const geo = new THREE.IcosahedronGeometry(0.047, 1), im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ emissive: '#3a1800', emissiveIntensity: 0.6 }), garland.length), d = new THREE.Object3D(), c = new THREE.Color();
    garland.forEach(([x, y, z, leaf], i) => { d.position.set(x, y, z); d.scale.setScalar(leaf ? 0.8 : 0.9 + (i % 3) * 0.12); d.updateMatrix(); im.setMatrixAt(i, d.matrix); im.setColorAt(i, c.set(leaf ? '#3f6e28' : Math.floor(i / 5) % 2 ? '#f08a12' : '#f5b81e')); });
    im.computeBoundingSphere(); im.userData.dynamic = true; out.add(im);
  }
  // the flames: one small bright bead in each lamp, and a soft halo round it at night
  out.add(...lampHalo(flames));
  // grass at the edges, and a fern here and there where it's damp
  {
    const gm = applyFoliageWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#141c08' }), { height: 0.5, amp: 0.16, flutter: 0.03, backlight: 0.4 });
    for (let c = 0; c < 5; c++) {
      const list = tufts.filter((t) => Math.min(4, Math.floor((t.at / S.L) * 5)) === c); if (!list.length) continue;
      const im = new THREE.InstancedMesh(tuft(rng(60 + c)), gm, list.length), d = new THREE.Object3D(), col = new THREE.Color();
      list.forEach((t, i) => { d.position.set(t.x, t.y, t.z); d.rotation.set(0, t.rot, 0); d.scale.setScalar(t.s); d.updateMatrix(); im.setMatrixAt(i, d.matrix); im.setColorAt(i, col.setHSL(0.19 + 0.06 * (0.5 + 0.5 * noise2(t.at * 0.3, 1)), 0.45, 0.42 + 0.12 * ((i * 0.618) % 1))); });
      im.receiveShadow = true; im.computeBoundingSphere(); im.userData.dynamic = true; out.add(im); cullBeyond(im, 95);
    }
  }
  return out;
}
// a tuft: a dozen and a half bent blades
function tuft(R) {
  const P = [], N = [], C = [], I = [];
  for (let b = 0; b < 18; b++) {
    const a = R() * 6.28, r = R() * 0.13, h = 0.2 + R() * 0.3, lean = 0.08 + R() * 0.24, w = 0.009 + R() * 0.008, cx = Math.cos(a), cz = Math.sin(a), n0 = P.length / 3;
    for (let k = 0; k <= 3; k++) { const t = k / 3, o = r + lean * t * t, y = h * (t - 0.18 * t * t), ww = w * (1 - t * 0.92), g = 0.45 + 0.65 * t; for (const s of [-1, 1]) { P.push(cx * o - cz * ww * s, y, cz * o + cx * ww * s); N.push(cx * 0.3, 0.95, cz * 0.3); C.push(g, g, g * 0.75); } }
    for (let k = 0; k < 3; k++) { const q = n0 + k * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  return g;
}

// ---------------- the road's walls ----------------
// Where the hill road is carried out over a fall in the ground it stands on a dry-stone wall, leaning a little back
// into the hill, with whitewashed guard stones along its edge.
export function buildRoadWalls() {
  const S = SHRINE_ROAD, out = new THREE.Group(), R = rng(4411), q = {}, V = S.half + 0.86;
  const face = { P: [], N: [], U: [], C: [], I: [] }, H = new Heap();
  const pt = (s, v) => { S.at(s, q); return { x: q.x - q.tz * v, z: q.z + q.tx * v, tx: q.tx, tz: q.tz }; };
  const yTop = (v) => v; // (its top is laid out along the road and across it)
  for (const sd of [-1, 1]) {
    const drop = (s) => { const p = pt(s, sd * (V + 0.35)); return Math.hypot(p.x - S.pad.x, p.z - S.pad.z) < S.pad.r ? 0 : S.level(s) - landAt(p.x, p.z); };
    const raw = []; for (let s = 0; s <= S.L; s += 1) raw.push(drop(s));
    const on = raw.map((_, i) => { let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, raw[i + k] ?? 0); return m > 1.45; });
    let prev = null;
    for (let i = 0; i < on.length; i++) {
      if (!on[i]) { prev = null; continue; }
      // a column of the face, from its footing in the ground to the road's edge
      const y = S.level(i) + 0.02, a = pt(i, sd * V), foot = pt(i, sd * (V + 0.5)), g = Math.min(landAt(foot.x, foot.z), landAt(a.x, a.z)) - 0.9, n = 6, col = [], hgt = Math.max(0.5, y - g);
      for (let k = 0; k <= n; k++) {
        const t = k / n, yy = y - hgt * t, p = pt(i, sd * (V + (y - yy) * 0.11));
        col.push(face.P.length / 3); face.P.push(p.x, yy, p.z); face.N.push(-q.tz * sd * 0.99, 0.12, q.tx * sd * 0.99); face.U.push(i, yy);
        const c = 1 - 0.35 * Math.max(0, 1 - (hgt * (1 - t)) / 1.5); face.C.push(0.35 * c, 0.315 * c, 0.26 * c);
      }
      // (and its top: a flat stone edge to the road)
      for (const [v, dy] of [[V, 0.03], [S.half - 0.95, -0.05]]) { const p = pt(i, sd * v); col.push(face.P.length / 3); face.P.push(p.x, y + dy, p.z); face.N.push(0, 1, 0); face.U.push(i, yTop(v)); face.C.push(0.36, 0.325, 0.27); }
      if (i % 2 === 0) { const p = pt(i, sd * (S.half + 0.42)); surfaces.push({ kind: 'b', x: p.x, z: p.z, rot: Math.atan2(p.tx, p.tz), hw: 0.46, hd: 1.05, top: y }); }
      if (prev) for (const k of [0, 1, 2, 3, 4, 5, 7]) { const f = [prev[k], prev[k + 1], col[k + 1], col[k]]; if ((k === 7) !== (sd > 0)) face.I.push(f[0], f[1], f[2], f[0], f[2], f[3]); else face.I.push(f[0], f[2], f[1], f[0], f[3], f[2]); }
      prev = col;
      if (i % 2 === 0) {
        const p = pt(i, sd * (V - 0.24)), white = i % 4 === 0;
        block(H, R, p.x, y + 0.2, p.z, p.tx, p.tz, 0.95 + R() * 0.2, 0.66, 0.36, white ? 1.9 : 1.0, { rough: 0.035, roll: Math.atan(S.level(i + 0.5) - S.level(i - 0.5)) });
        colliders.push({ kind: 'b', x: p.x, z: p.z, rot: Math.atan2(p.tx, p.tz), hw: 0.18, hd: 0.55, height: y + 0.55 });
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(face.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(face.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(face.U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(face.C, 3));
  g.setIndex(face.I); g.userData.freeable = true;
  const m = new THREE.Mesh(g, rockMaterial({ moss: 0.5, crack: 0, scale: 1.2, relief: 0.8, facet: 0, laid: true }));
  m.castShadow = m.receiveShadow = true; m.userData.dynamic = true; out.add(m);
  out.add(H.mesh(rockMaterial({ moss: 0.3, scale: 1.4, relief: 0.8, glow: true })));
  return out;
}
