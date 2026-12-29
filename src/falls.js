// The waterfall in the hills. A stream runs across a high shelf (the terrain: fallsHeight in world.js), breaks over
// an uneven rock lip and comes down 68 m of cliff into a plunge pool, then runs over stones to the river.
//
// The cliff is one shape, face(v, y): how far it stands out, v metres to the side of the falls and at height y. The
// rock is built from it, and the water is dropped down it: each strand is a row of threads, every thread worked out
// as a falling body that strikes the ledges in its way, is thrown out from them, and falls on. So the water parts,
// slides and splashes where the rock makes it.
// u = distance downstream (toward the river, -x), v = across (+z).
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeGeometries } from './merge.js';
import { WATER_Y, heightAt, WF, fallsMeander, fallsFloor, fallsFace, colliders } from './world.js';
import { NOISE } from './water.js';
import { Puffs } from './particles.js';
import { fbm, noise2, hash2, rng, smoothstep as sm, lerp, clamp } from './noise.js';
import { microBumpGLSL } from './realism.js';

const G = 9.81;
const wx = (u) => WF.x - u; // downstream distance → world x
const YP = WF.yPool;
const LIP_U = 2.5; // where the rock ends and the water leaves it
// the water's level across the shelf: the lowest the ground has been so far, and so its height at the brink
const shelfLevels = (() => {
  let L = null;
  return () => {
    if (L) return L;
    L = []; let last = Infinity;
    for (let k = 0; k <= 78; k++) { const u = -78 + k * 0.96; if (u < -6) last = Math.min(last, heightAt(wx(u), WF.z) + 0.45); L.push(last - 0.5 * sm(-5, 3, u)); }
    return L;
  };
})();
const shelfLevel = (u) => { const L = shelfLevels(), f = clamp((u + 78) / 0.96, 0, L.length - 1), i = Math.min(L.length - 2, Math.floor(f)); return lerp(L[i], L[i + 1], f - i); };

// ---------------- the rock ----------------
// Broken rock: the plane divided into irregular blocks (each nearest its own scattered point). Gives the block's own
// random number, and how near its edge this is (0 on the crack).
const _b = { h: 0, e: 0 };
function blocks(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, h = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = ix + i, b = iy + j, px = a + 0.12 + 0.76 * hash2(a, b, seed), py = b + 0.12 + 0.76 * hash2(a, b, seed + 7);
    // (nearness measured squarely, not roundly: rock breaks in blocks, not cells)
    const d = Math.max(Math.abs(px - x), Math.abs(py - y)) * 0.7 + (Math.abs(px - x) + Math.abs(py - y)) * 0.3;
    if (d < d1) { d2 = d1; d1 = d; h = hash2(a, b, seed + 13); } else if (d < d2) d2 = d;
  }
  _b.h = h; _b.e = d2 - d1;
  return _b;
}
// where the rock steps out: [height, how far, how much it comes and goes along the face]
const STEPS = [[59, 1.0, 0.09], [47, 1.5, 0.05], [33, 1.6, 0.07], [18, 1.9, 0.06], [8, 1.8, 0.1]];
// knuckles of harder rock right in the water's way: [v, y of the top, half width, how far out, height]
const KNUCKLES = [[-2.3, 47.5, 2.6, 2.9, 9], [3.1, 29, 2.3, 3.6, 8], [-1.0, 17.5, 2.0, 3.1, 7], [-5.4, 24, 2.0, 2.6, 9], [6.6, 44, 1.8, 2.0, 7], [2.2, 60.5, 1.1, 1.2, 4]];
function face(v, y) {
  const av = Math.abs(v), k = 1 - sm(5, 13, av); // (k: in the water-worn stretch behind the falls)
  const vw = v + fbm(v * 0.06 + 4, y * 0.05, 2) * 4, tilt = noise2(v * 0.035, 3.3) * 3.5 + fbm(v * 0.17, y * 0.12, 2) * 1.6;
  const yw = y + tilt;
  let u = fallsFace(v);
  // buttresses and gullies, metres deep
  const big = fbm(vw * 0.052 + 9, y * 0.012, 3);
  u += (big * 0.5 + 0.5) * 4.6 * (1 - 0.75 * k);
  // the old beds of the rock, stepping back as they go up; broken, so no ledge runs far
  for (const [h, d, f] of STEPS) u += d * (0.35 + 0.9 * sm(-0.35, 0.3, noise2(v * f + h, h * 1.7))) * (1 - sm(h - 0.5, h + 0.35, yw));
  // blocks, large and small, standing in or out of the face, with cracks between
  const b1 = blocks(vw / 3.9, yw / 6.6, 1); u += (b1.h - 0.5) * 2.3 - 0.7 * (1 - sm(0, 0.1, b1.e));
  const b2 = blocks(vw / 1.5 + yw * 0.04, yw / 2.7, 2); u += ((b2.h - 0.5) * 0.85 - 0.25 * (1 - sm(0, 0.14, b2.e))) * (1 - 0.35 * k);
  u += fbm(v * 0.5, y * 0.5, 2) * 0.35;
  for (const [kv, ky, w, d, l] of KNUCKLES) {
    const dv = Math.abs(v - kv + noise2(y * 0.4, kv) * 0.6) / w;
    if (dv < 1 && y < ky + 0.8 && y > ky - l) u += d * (1 - sm(0.45, 1, dv)) * (1 - sm(ky - 0.3 + noise2(v * 0.9, ky) * 1.5, ky + 0.7, y)) * sm(ky - l, ky - 1.2, y);
  }
  // the brow, crumbling back
  u -= 1.8 * sm(WF.lipY - 5, WF.lipY + 1, y) * (1 - 0.6 * k);
  return Math.max(2.1, u);
}

const ROCK = { pale: new THREE.Color('#a59a86'), mid: new THREE.Color('#8a7f6e'), dark: new THREE.Color('#6a6258'), warm: new THREE.Color('#a3876a'), wet: new THREE.Color('#3d3a35'), moss: new THREE.Color('#3d4d25'), moss2: new THREE.Color('#5a6433'), turf: new THREE.Color('#59683a'), stain: new THREE.Color('#4a443c') };
const _c = new THREE.Color();
// a point's colour: v along the face, y up, up = how far it faces the sky, wet 0–1, rnd its block's own number
function rockColour(v, y, up, wet, rnd, grass) {
  const c = _c.copy(ROCK.mid).lerp(rnd > 0.5 ? ROCK.pale : ROCK.dark, Math.abs(rnd - 0.5) * 1.3);
  c.lerp(ROCK.warm, sm(0.05, 0.5, noise2(v * 0.05 + 3, (y + noise2(v * 0.07, 1) * 3) * 0.16)) * 0.6);
  // rain has drawn dark streaks down from the ledges
  c.lerp(ROCK.stain, sm(0.1, 0.65, noise2(v * 0.75, y * 0.035 + 5)) * 0.5);
  c.lerp(ROCK.wet, wet * 0.78);
  // moss where the spray keeps it damp, on anything that faces up at all; dry turf and soil on the ledges further off
  const m = noise2(v * 0.6 + 7, y * 0.5) * 0.5 + 0.5;
  c.lerp(m > 0.5 ? ROCK.moss : ROCK.moss2, sm(0.25, 0.8, up + (m - 0.5) * 0.9) * sm(0.06, 0.4, wet) * (1 - sm(0.8, 1, wet) * 0.7) * 0.8);
  if (grass) c.lerp(ROCK.turf, sm(0.45, 0.75, up + (m - 0.5) * 0.4) * (1 - sm(0.1, 0.5, wet)) * 0.9);
  return c;
}
const wetAt = (v, y) => { const av = Math.abs(v) + noise2(v * 0.4, y * 0.12) * 3.2, low = 1 - sm(YP, YP + 26, y); return Math.max(1 - sm(4.5, 9 + low * 6, av), (1 - sm(YP, YP + 9, y)) * (1 - sm(11, 22, av)) * 0.9); };

// All the falls' rock is one material: the vertices' colours, broken up close to by finer lumps and cracks worked out
// in the shader, and shining where it's wet.
function rockMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWet;\nvarying float vWet;\nvarying vec3 vRk;\nvarying vec3 vRkN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = aWet; vRk = position; vRkN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying float vWet; varying vec3 vRk; varying vec3 vRkN;
      ${microBumpGLSL}
      float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float noise3(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      // (lumps, down to grit up close; and thin cracks)
      vec2 rockN(vec3 p) {
        float w = length(fwidth(p)), near = 1.0 - smoothstep(0.012, 0.045, w), mid = 1.0 - smoothstep(0.05, 0.16, w);
        float a = noise3(p * 1.4), b = mid > 0.0 ? mix(0.5, noise3(p * 4.1 + 7.0), mid) : 0.5, c = near > 0.0 ? mix(0.5, noise3(p * vec3(13.0, 11.0, 13.0) + 3.0), near) : 0.5;
        float cr = 1.0 - smoothstep(0.0, 0.05 + w * 0.8, abs(noise3(p * vec3(0.9, 0.5, 0.9) + (a - 0.5) * 0.5 + 21.0) - 0.5));
        return vec2(a * 0.42 + b * 0.36 + c * 0.22, cr * mix(0.5, 1.0, mid));
      }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float rkD = length(vViewPosition), rkNear = 1.0 - smoothstep(25.0, 95.0, rkD);
        float rkTop = smoothstep(0.5, 0.8, abs(vRkN.y));
        vec2 rk = rockN(vRk - vec3(200.0, 0.0, -950.0));
        diffuseColor.rgb *= 0.62 + rk.x * 0.76;
        diffuseColor.rgb *= 1.0 - rk.y * 0.45 * (1.0 - rkTop);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3 + rk.x * 0.25, vWet * 0.85);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = microBump(normal, -vViewPosition, rk.x * 0.17 * rkNear * smoothstep(0.08, 0.35, abs(dot(normal, normalize(vViewPosition)))));');
  };
  m.customProgramCacheKey = () => 'falls-rock';
  return m;
}

// A block of fallen rock: a ball with its sides split off flat, no two alike, its edges worn. (r: about its radius)
function block(r, seed, detail) {
  const g0 = new THREE.IcosahedronGeometry(1, detail); g0.deleteAttribute('normal'); g0.deleteAttribute('uv');
  const g = mergeVertices(g0), p = g.attributes.position, R = rng(seed), cuts = [];
  for (let i = 0; i < 13; i++) { const a = R() * 6.283, z = R() * 2 - 1, q = Math.sqrt(1 - z * z); cuts.push([Math.cos(a) * q, z, Math.sin(a) * q, 0.56 + R() * 0.26]); }
  const sx = 0.85 + R() * 0.5, sy = 0.6 + R() * 0.3, sz = 0.85 + R() * 0.5;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    for (const [a, b, c, d] of cuts) { const k = x * a + y * b + z * c - d; if (k > 0) { x -= a * k * 0.98; y -= b * k * 0.98; z -= c * k * 0.98; } }
    const n = 1 + noise2(x * 2.7 + seed, z * 2.7 + y * 2) * 0.07;
    p.setXYZ(i, x * n * r * sx * 1.2, y * n * r * sy * 1.2, z * n * r * sz * 1.2);
  }
  return g.rotateY(R() * 6.283).rotateZ((R() - 0.5) * 0.5);
}

function buildRock() {
  const parts = [], mat = rockMaterial(), group = new THREE.Group();
  const lipW = shelfLevel(LIP_U);
  // ---- the cliff: a net of points over its whole face, closest together round the water, and back over the brow ----
  {
    const vs = [];
    for (let v = 0; v < 85; v += v < 17 ? 0.36 : 0.36 + (v - 17) * 0.017) vs.push(v);
    const V = [...vs.slice(1).reverse().map((v) => -v), ...vs], NV = V.length, NY = 160, CAP = 7, W1 = NV;
    const pos = new Float32Array(NV * (NY + CAP + 1) * 3), rnd = new Float32Array(NV * (NY + CAP + 1)), idx = [];
    V.forEach((v, i) => {
      const av = Math.abs(v);
      const yb = av < 30 ? YP - 3 : Math.min(YP - 3 + (av - 30) * 0.4, heightAt(wx(7), WF.z + v) - 2.5);
      // the brim: under the stream where it runs over, a jagged edge a little above the turf elsewhere
      const turf = heightAt(wx(-7), WF.z + v) + 0.25, notch = 1 - sm(4.2, 7.2, av + noise2(v * 1.7, 2) * 0.8);
      const bl = blocks(v / 1.6, 0.5, 5).h;
      const yt = Math.max(yb + 1.5, lerp(turf + (bl - 0.3) * 1.3, lipW - 0.55 + (bl - 0.5) * 0.35, notch));
      let uTop = 0;
      for (let j = 0; j <= NY; j++) {
        const y = yb + ((yt - yb) * j) / NY, u = face(v, y), k = (j * W1 + i);
        pos[k * 3] = wx(u); pos[k * 3 + 1] = y; pos[k * 3 + 2] = WF.z + v;
        const vw = v + fbm(v * 0.06 + 4, y * 0.05, 2) * 4, yw = y + noise2(v * 0.035, 3.3) * 3.5 + fbm(v * 0.17, y * 0.12, 2) * 1.6;
        rnd[k] = blocks(vw / 3.9, yw / 6.6, 1).h * 0.55 + blocks(vw / 1.5 + yw * 0.04, yw / 2.7, 2).h * 0.45;
        uTop = u;
      }
      for (let c = 1; c <= CAP; c++) {
        const t = c / CAP, u = lerp(uTop, -8, t), k = (NY + c) * W1 + i, g = heightAt(wx(u), WF.z + v);
        const y = lerp(yt, u < -4.4 ? g : turf - 0.25, sm(0, 0.75, t)) + (c === CAP ? -0.5 : (blocks(v / 1.6, u / 1.6, 6).h - 0.35) * 0.4 * (1 - t) * (1 - notch));
        pos[k * 3] = wx(u); pos[k * 3 + 1] = notch > 0.5 ? Math.min(y, lipW - 0.4) : y; pos[k * 3 + 2] = WF.z + v; rnd[k] = 0.5;
      }
    });
    for (let j = 0; j < NY + CAP; j++) for (let i = 0; i < NV - 1; i++) { const a = j * W1 + i, b = a + W1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const n = pos.length / 3, col = new Float32Array(n * 3), wet = new Float32Array(n), N = g.attributes.normal;
    for (let k = 0; k < n; k++) {
      const v = pos[k * 3 + 2] - WF.z, y = pos[k * 3 + 1], w = wetAt(v, y), c = rockColour(v, y, N.getY(k), w, rnd[k], true);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; wet[k] = w;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aWet', new THREE.BufferAttribute(wet, 1));
    g.userData.freeable = true;
    const cliff = new THREE.Mesh(g, mat); cliff.castShadow = cliff.receiveShadow = true; group.add(cliff);
  }
  // ---- fallen rock ----
  const stones = []; // (those in the stream: the water breaks round them)
  let seed = 11;
  const rock = (u, v, y, r, water = null, detail = r > 0.9 ? 3 : 2) => {
    const g = toCreasedNormals(block(r, seed++, detail), 0.42), p = g.attributes.position; g.translate(wx(u), y, WF.z + v);
    const N = g.attributes.normal, col = new Float32Array(p.count * 3), wet = new Float32Array(p.count), own = hash2(seed, 5);
    for (let i = 0; i < p.count; i++) {
      const Y = p.getY(i), V = p.getZ(i) - WF.z, far = Math.hypot(wx(p.getX(i)) - 7.5, V);
      const w = Math.max((1 - sm(11, 17, far)) * 0.75, water === null ? 0 : 1 - sm(0.06, 0.4, Y - water));
      const c = rockColour(V + seed * 3, Y, N.getY(i), w, 0.25 + own * 0.6, false).multiplyScalar(0.72 + 0.28 * sm(-0.8, 0.5, (Y - y) / r));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; wet[i] = w;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aWet', new THREE.BufferAttribute(wet, 1));
    parts.push(g);
    if (r > 0.95) colliders.push({ kind: 'c', x: wx(u), z: WF.z + v, r: r * 0.85, height: y + r * 0.7 });
  };
  const R = rng(515), ground = (u, v) => heightAt(wx(u), WF.z + v);
  // the lip: rocks standing in the stream just where it goes over, and part it
  for (const [v, r] of [[1.35, 0.85], [-3.0, 0.7], [3.7, 0.75], [-5.4, 1.1], [5.9, 1.2], [-1.7, 0.4], [-7.2, 0.9], [7.6, 0.8]]) rock(LIP_U - 1.3 - R() * 0.6, v, lipW - 0.05 + (R() - 0.5) * 0.2, r, lipW);
  // a scree of blocks at the foot of the cliff, biggest nearest the wall
  for (let i = 0; i < 46; i++) {
    const v = (R() < 0.5 ? -1 : 1) * (8.5 + R() * R() * 40), d = R(), r = (0.45 + R() * R() * 2.3) * (1.15 - d * 0.6), u = face(v, YP + 1.5) + 0.2 + d * 5.5;
    rock(u, v, ground(u, v) + r * 0.15, r);
  }
  // round the pool, in ones and heaps, some standing in it
  for (let i = 0; i < 44; i++) {
    const a = 0.42 + (i / 44) * (Math.PI * 2 - 0.84) + (R() - 0.5) * 0.12, d = 1.0 + (R() - 0.35) * 0.3, u = 7.5 + Math.cos(a) * 9.2 * d, v = Math.sin(a) * 10.2 * d;
    if (u < face(v, YP + 1) - 0.4) continue;
    const r = 0.28 + R() * R() * 1.25;
    rock(u, v, Math.min(ground(u, v), YP + 0.6) + r * 0.12, r, YP);
  }
  for (const [u, v, r] of [[3.4, -4.6, 1.3], [4.0, 5.0, 1.5], [12.6, -4.4, 0.8], [13.2, 3.4, 0.65]]) rock(u, v, YP - 0.15, r, YP);
  // down the stream: banks of stones, and stones in the water
  for (let u = 15; u < WF.Lr - 1; u += 1.05) {
    const inIt = R() < 0.42, sd = R() < 0.5 ? -1 : 1, off = inIt ? (R() - 0.5) * 3.4 : sd * (2.7 + R() * 2.2), v = fallsMeander(u) + off;
    const r = inIt ? 0.16 + R() * 0.4 : 0.14 + R() * R() * 1.0, lv = streamLevel(u);
    rock(u, v, inIt ? lv - r * 0.25 : ground(u, v) + r * 0.1, r, lv, r > 0.55 ? 2 : 1);
    if (inIt) stones.push([u, off, r]);
  }
  const m = new THREE.Mesh(mergeGeometries(parts), mat); m.castShadow = m.receiveShadow = true; group.add(m);
  return { group, stones };
}
// the stream's level, u metres down from the falls
// (it spills out of the pool in a short rapid)
const streamLevel = (u) => lerp(YP - 0.03, Math.max(WATER_Y + 0.08, Math.min(YP - 0.02, fallsFloor(u) - 0.55)), sm(16, 20, u));

// Ferns and little bushes: on the cliff's ledges, thickest near the water, and round the pool. (Drawn with the rest of
// the country's: see buildVegetation.) { ferns, bushes }: { x, y, z, s, rot, v }
export function fallsPlants() {
  const R = rng(8112), ferns = [], bushes = [];
  const at = (u, v, y, s) => ({ x: wx(u), y, z: WF.z + v, s, rot: R() * 6.28, v: Math.floor(R() * 3) });
  for (let i = 0; i < 9000 && ferns.length < 230; i++) {
    const v = (R() * 2 - 1) * (R() < 0.7 ? 19 : 55), av = Math.abs(v), y = YP + 1 + R() * 63;
    if (av < 5.2 + R() * 2 || y > heightAt(wx(-7), WF.z + v) - 1) continue;
    // (somewhere flat enough to hold on: the rock steps back above it)
    const a = face(v, y - 0.35), b = face(v, y + 0.45);
    if (a - b < 0.5) continue;
    if (R() < (av < 20 ? 0.62 : 0.35)) ferns.push(at(a - 0.15, v, y - 0.1, 0.22 + R() * 0.3));
    else if (bushes.length < 110) bushes.push(at(a - 0.3, v, y - 0.05, 0.25 + R() * R() * 0.7));
  }
  for (let i = 0; i < 150; i++) {
    const a = 0.35 + R() * 5.6, d = 1.12 + R() * 0.75, u = 7.5 + Math.cos(a) * 9.4 * d, v = Math.sin(a) * 10.4 * d;
    if (u < face(v, YP + 1) + 0.3) continue;
    if (R() < 0.45) bushes.push(at(u, v, heightAt(wx(u), WF.z + v) - 0.1, 0.35 + R() * 0.6)); else ferns.push(at(u, v, heightAt(wx(u), WF.z + v) - 0.05, 0.35 + R() * 0.4));
  }
  for (let u = 17; u < 62; u += 0.9) { const v = fallsMeander(u) + (R() < 0.5 ? -1 : 1) * (4 + R() * 2.6); (R() < 0.5 ? bushes : ferns).push(at(u, v, heightAt(wx(u), WF.z + v) - 0.06, 0.28 + R() * 0.35)); }
  return { ferns, bushes };
}

// ---------------- the water ----------------
function waterMat(fragBody, extra = {}, decl = '') {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 }, uNight: { value: 0 }, uRain: { value: 0 },
        uSky: { value: new THREE.Color('#9fbad0') }, uSun: { value: new THREE.Color('#fff0d0') },
        uImpact: { value: new THREE.Vector2() },
        ...extra,
      },
    ]),
    // (aA, aB: what each kind of water has to know at each point, see where they're made)
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 aA; attribute vec2 aB;
      varying vec4 vA; varying vec2 vB;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv; vA = aA; vB = aB;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime, uNight, uRain;
      uniform vec3 uSky, uSun;
      uniform vec2 uImpact;
      varying vec4 vA; varying vec2 vB;
      varying vec2 vUv;
      varying vec3 vWorld;
      ${decl}
      ${NOISE}
      void main() {
        vec4 outC;
        ${fragBody}
        outC.rgb = mix(outC.rgb, outC.rgb * vec3(0.3, 0.38, 0.55), uNight);
        gl_FragColor = outC;
        #include <fog_fragment>
      }
    `,
  });
}
// Falling water. uv: across the strand (0–1), and the seconds since this parcel of it left the lip: the pattern is tied
// to the parcel, so it rides down with the water, stretching as that speeds up and bunching where it's checked.
// aA: metres across, how much water, how far down (0–1), and how lately it struck rock (1 → 0). aB: seed, veil.
const FALLING = /* glsl */ `
  float a = vUv.x * 2.0 - 1.0, rim = 1.0 - smoothstep(0.75, 1.0, abs(a)), q = vUv.y - uTime, s = vA.x + vB.x, tn = vA.z, hit = vA.w;
  // (far off, the finest threads would only shimmer)
  float fw = fwidth(vA.x), f2 = 1.0 - smoothstep(0.06, 0.2, fw), f3 = 1.0 - smoothstep(0.02, 0.07, fw);
  float wob = (vnoise(vec2(s * 0.7, q * 1.6)) - 0.5) * (0.25 + tn * 0.9);
  // lumps of water coming down one after another, each with its tail; and the threads they're drawn out into
  float lump = vnoise(vec2(s * 0.95 + wob, q * 1.7)) * 0.52 + vnoise(vec2(s * 2.1 - wob * 1.6, q * 4.4)) * 0.48;
  float n1 = vnoise(vec2((s + wob * 0.5) * 2.9 + lump * 0.8, q * 3.4));
  bool veil = vB.y > 0.5; // (the veils show none of the fine threads)
  float n2 = f2 > 0.0 && !veil ? mix(0.5, vnoise(vec2((s + wob * 0.3) * 7.5 + n1, q * 8.0)), f2) : 0.5;
  float n3 = f3 > 0.0 && !veil ? mix(0.5, vnoise(vec2(s * 19.0 + n2 * 2.0, q * 19.0)), f3) : 0.5;
  float thr = n1 * 0.44 + n2 * 0.34 + n3 * 0.22;
  float broken = smoothstep(0.04, 0.75, tn);
  float body = mix(0.5 + 0.5 * thr, thr * 0.5 + lump * 0.5, clamp(broken * 1.5 + 0.25, 0.0, 1.0));
  float th = mix(0.12, 0.43, broken) + 0.07 * smoothstep(0.5, 1.0, tn) + (1.0 - vA.y) * 0.17 - hit * 0.16 - uRain * 0.05;
  // (its edges in and out with the rock it passes, and torn)
  a += (vnoise(vec2(vB.x, vWorld.y * 0.42)) - 0.5) * 0.7 + (vnoise(vec2(vB.x + 9.0, vWorld.y * 1.3)) - 0.5) * 0.3;
  float edge = 1.0 - smoothstep(0.42, 1.0, abs(a) + (n1 - 0.5) * 0.7 + (lump - 0.5) * 0.5);
  float dens = smoothstep(th, th + 0.24, body) * edge;
  // clear and glassy as it slides over the lip, whiter the further it falls, whitest where it has just struck
  float white = clamp(smoothstep(0.0, 0.28, tn) * (0.5 + 0.65 * thr) + hit * 0.45 + 0.12, 0.0, 1.0);
  vec3 glass = mix(vec3(0.10, 0.19, 0.18), uSky * 0.8, 0.28 + 0.35 * n2 * n1);
  vec3 foam = mix(uSky * 0.72 + 0.12, vec3(0.93, 0.955, 0.96), smoothstep(0.25, 0.75, body)) * (0.8 + 0.24 * n2) * mix(1.0, 0.62 + 0.62 * lump, broken * 0.85);
  vec3 col = mix(glass, foam, white) + uSun * pow(n2 * n1 * 1.5, 5.0) * 0.12;
  // (thinner in places: the rock shows through)
  dens *= mix(1.0, smoothstep(0.2, 0.5, vnoise(vec2(s * 0.8 + 3.0, vWorld.y * 0.16 + q * 0.5))) * 0.55 + 0.45, broken);
  float alpha = dens * rim * mix(0.72, 0.94, white);
  // the veil: spray hanging round the strand, soft and thin
  float mist = smoothstep(0.32, 0.85, lump * 0.7 + n1 * 0.3) * pow(max(0.0, 1.0 - a * a), 1.5) * (0.1 + 0.38 * smoothstep(0.1, 0.8, tn) + hit * 0.3);
  col = mix(col, uSky * 0.35 + vec3(0.58, 0.6, 0.61), vB.y);
  alpha = mix(alpha, mist * rim, vB.y);
  outC = vec4(col, clamp(alpha * uK, 0.0, 0.96));
`;

// The strands, from one side of the lip to the other: [where, half width, how much water, how fast it leaves, veil?]
const STRANDS = [
  [-1.15, 2.1, 1.0, 2.0], [-0.3, 1.5, 0.85, 2.5], [2.35, 1.25, 0.85, 1.75], [3.1, 0.7, 0.5, 2.2], [-3.75, 1.0, 0.6, 1.5], [-4.7, 0.5, 0.35, 1.1], [4.6, 0.75, 0.42, 1.2],
  [-6.5, 0.4, 0.22, 0.7], [6.6, 0.45, 0.25, 0.6],
  [-0.9, 2.9, 0.5, 2.2, 1], [2.6, 1.9, 0.4, 1.9, 1],
];
function dropWater() {
  const lipW = shelfLevel(LIP_U), H = lipW - YP, NS = 150;
  const P = { pos: [], uv: [], aA: [], aB: [], idx: [] }, hits = [], land = [];
  const R = rng(2024), dt = 0.02;
  STRANDS.forEach(([v0, hw, flow, out, veil], si) => {
    const NC = Math.max(5, Math.round(hw * 6)), base = P.pos.length / 3, seed = 13.7 * (si + 1);
    for (let i = 0; i <= NC; i++) {
      // one thread of it, all the way down
      const a = (i / NC) * 2 - 1, lip = v0 + a * hw * 0.8;
      let u = LIP_U - 0.3, y = lipW + 0.02, v = lip, vy = 0, vu = out * (0.85 + 0.25 * noise2(lip * 1.4, si * 3.1)) * (1 - 0.18 * a * a), vv = a * (0.22 + hw * 0.1), t = 0, since = 9;
      let row = 0;
      const put = (yy, uu, tt) => { P.pos.push(wx(uu), yy, WF.z + v); P.uv.push(i / NC, tt); const tn = clamp((lipW - yy) / H, 0, 1); P.aA.push(v - v0 + si * 0.37, flow, tn, Math.exp(-since * 2.1)); P.aB.push(seed, veil ? 1 : 0); };
      put(y, u, 0); row = 1;
      for (let k = 0; k < 900 && row <= NS; k++) {
        const y0 = y, u0 = u, t0 = t;
        vy += G * dt; vy *= 1 - 0.032 * dt * vy; // (a little held back by the air)
        u += vu * dt; y -= vy * dt; v += vv * dt; t += dt; since += dt;
        const f = Math.max(face(v, y), face(v - 0.25, y), face(v + 0.25, y)) + 0.2;
        if (u < f) {
          vv += clamp(face(v - 0.6, y) - face(v + 0.6, y), -1.5, 1.5) * 2.2 * dt; // (it finds its way round what stands out)
          const deep = f - u;
          if (deep > 0.35 && vy > 5 && since > 0.25 && !veil) { // it strikes a ledge: checked, thrown out, spread
            if (i % 2 === 0) hits.push({ u: f, v, y: y0, k: Math.min(1, (vy / 15) * (0.4 + flow * 0.6)) });
            vy *= 0.42; vu = 1.2 + noise2(v * 1.1 + 40, y * 0.3) * 0.9 + vy * 0.09; vv += (noise2(v * 2.1, y) * 0.8 + a * 0.35); since = 0;
          } else { vu = Math.max(vu * 0.6, 0.25); vy = Math.min(vy, 7 + flow * 4); } // sliding down the rock
          u = f;
        }
        vv *= 0.996;
        while (row <= NS && y <= lipW - H * Math.pow(row / NS, 1.12)) { const yy = lipW - H * Math.pow(row / NS, 1.12), m = clamp((y0 - yy) / Math.max(1e-4, y0 - y), 0, 1); put(yy, lerp(u0, u, m), lerp(t0, t, m)); row++; }
      }
      while (row <= NS) { put(YP, u, t); row++; }
      if (!veil) land.push([u, v, flow * hw / NC]);
    }
    for (let i = 0; i < NC; i++) for (let j = 0; j < NS; j++) { const a = base + i * (NS + 1) + j, b = a + NS + 1; P.idx.push(a, a + 1, b, b, a + 1, b + 1); }
  });
  const g = new THREE.BufferGeometry();
  for (const [n, s] of [['pos', 3], ['uv', 2], ['aA', 4], ['aB', 2]]) g.setAttribute(n === 'pos' ? 'position' : n, new THREE.Float32BufferAttribute(P[n], s));
  g.setIndex(P.idx); g.userData.freeable = true;
  let su = 0, sv = 0, sw = 0; for (const [u, v, w] of land) { su += u * w; sv += v * w; sw += w; }
  return { g, hits, land, impact: { u: su / sw, v: sv / sw }, H };
}

export function buildWaterfall() {
  const group = new THREE.Group();
  const { group: rocks, stones } = buildRock();
  group.add(rocks);
  const water = dropWater(), impactU = water.impact.u, impact = new THREE.Vector2(wx(impactU), WF.z + water.impact.v);
  const sheetMat = waterMat(FALLING, { uK: { value: 1 } }, 'uniform float uK;');
  {
    const m = new THREE.Mesh(water.g, sheetMat);
    m.renderOrder = 3; m.frustumCulled = false; group.add(m);
  }

  // ---------------- spray ----------------
  // Drops on ballistic paths worked out on the GPU, p = p0 + v0·t + ½·g·t²: flung up where the water strikes the pool
  // and the ledges. aP: where from, and how strong; aS: four random numbers.
  const dropMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uTint: { value: new THREE.Color('#e4ebee') } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec4 aS; attribute float aK;
      uniform float uTime;
      varying float vA;
      void main() {
        float P = 0.7 + 1.1 * aK, t = mod(uTime + aS.x * 7.0, P), n = floor((uTime + aS.x * 7.0) / P);
        // (each time round it goes a different way)
        vec3 r = fract(sin(vec3(n, n + 3.1, n + 7.7) * 12.9898 + aS.yzw * 78.233) * 43758.5453);
        float ang = r.x * 6.2832, vh = (0.5 + 2.8 * r.y) * (0.4 + aK), vy = (1.2 + 6.8 * r.z * r.z) * (0.35 + 0.75 * aK);
        vec3 v = vec3(cos(ang) * vh - 0.5 * aK, vy, sin(ang) * vh);
        vec3 p = position + v * t; p.y -= ${(G / 2).toFixed(3)} * t * t;
        vA = step(${(YP - 0.02).toFixed(3)}, p.y) * (1.0 - smoothstep(0.55, 1.0, t / P)) * smoothstep(0.0, 0.05, t);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = vA > 0.0 ? clamp((20.0 + 34.0 * aS.w * aS.w) / max(1.0, -mvPosition.z), 1.0, 9.0) : 0.0;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uNight; uniform vec3 uTint;
      varying float vA;
      void main() {
        vec2 c = (gl_PointCoord - 0.5) * vec2(2.0, 1.0); // (drawn out by its speed)
        float d = length(c);
        if (d > 0.5) discard;
        gl_FragColor = vec4(mix(uTint, vec3(0.3, 0.36, 0.48), uNight), vA * smoothstep(0.5, 0.1, d) * 0.6);
        #include <fog_fragment>
      }`,
  });
  let spray;
  {
    const N = 3600, pos = new Float32Array(N * 3), s = new Float32Array(N * 4), k = new Float32Array(N), R = rng(99);
    const { land, hits } = water, big = hits.filter((h) => h.k > 0.25);
    for (let i = 0; i < N; i++) {
      const atPool = i < N * 0.6 || !big.length;
      if (atPool) { const [u, v] = land[Math.floor(R() * land.length * 0.999)]; pos.set([wx(u + (R() - 0.5) * 1.6), YP + 0.05, WF.z + v + (R() - 0.5) * 1.4], i * 3); k[i] = 0.45 + R() * 0.55; } else { const h = big[Math.floor(R() * big.length * 0.999)]; pos.set([wx(h.u + 0.1), h.y, WF.z + h.v + (R() - 0.5) * 0.7], i * 3); k[i] = h.k * (0.3 + R() * 0.5); }
      for (let j = 0; j < 4; j++) s[i * 4 + j] = R();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 4)); g.setAttribute('aK', new THREE.BufferAttribute(k, 1));
    spray = new THREE.Points(g, dropMat); spray.frustumCulled = false; spray.renderOrder = 4; group.add(spray);
  }

  // ---------------- the pool ----------------
  // aA.x: how deep it is here (below nothing: the bank), .y: how near rock or shore
  const poolMat = waterMat(/* glsl */ `
    vec2 p = vWorld.xz, d = p - uImpact;
    float r = length(d * vec2(1.0, 0.85)), ang = atan(d.y, d.x), dep = vA.x;
    float n = vnoise(p * 1.3 + uTime * 0.35) * 0.55 + vnoise(p * 3.4 - uTime * vec2(0.8, 0.5)) * 0.45;
    // rings going out from where it lands, bent and broken
    float rr = r + (n - 0.5) * 1.3, ring = sin(rr * 3.4 - uTime * 6.2) * 0.6 + sin(rr * 6.1 - uTime * 9.5 + n * 4.0) * 0.4;
    float amp = exp(-r * 0.2);
    vec3 N = normalize(vec3((vnoise(p * 2.1 + vec2(0.15, 0.0) + uTime * 0.5) - vnoise(p * 2.1 + uTime * 0.5)) * 1.4 + d.x / (r + 0.3) * ring * amp * 0.35, 1.0,
                            (vnoise(p * 2.1 + vec2(0.0, 0.15) + uTime * 0.5) - vnoise(p * 2.1 + uTime * 0.5)) * 1.4 + d.y / (r + 0.3) * ring * amp * 0.35));
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = 0.04 + 0.8 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    float deepK = smoothstep(0.1, 1.5, dep);
    vec3 col = mix(vec3(0.17, 0.2, 0.13), vec3(0.03, 0.1, 0.09), deepK);
    col = mix(col, vec3(0.2, 0.34, 0.31), smoothstep(7.0, 1.0, r) * 0.65); // (clouded with air)
    col = mix(col, uSky * 0.9, fres) + uSky * max(0.0, N.x * 0.35 + ring * amp * 0.08);
    // the boil where it lands, and the foam carried out from it in rags, thinning, that gathers along the stones
    float l1 = vnoise(vec2(ang * 3.0 + n, r * 1.1 - uTime * 1.3)), l2 = vnoise(p * 2.7 + vec2(uTime * 0.7, -uTime * 0.4)), l3 = vnoise(p * 7.0 - uTime * 0.9);
    float lace = l1 * 0.3 + l2 * 0.33 + l3 * 0.22 + vnoise(p * 15.0 + uTime * 0.6) * 0.15;
    float th = mix(0.12, 0.72, smoothstep(0.8, 7.5, r));
    float foam = smoothstep(th - 0.06, th + 0.26, lace) * (1.0 - smoothstep(4.0, 11.0, r) * 0.55);
    foam = max(foam, smoothstep(0.35, 0.75, lace + 0.12) * (1.0 - smoothstep(0.05, 0.4, dep)) * 0.6);
    col = mix(col, vec3(0.88, 0.92, 0.92) * (0.82 + 0.2 * l3), clamp(foam, 0.0, 1.0) * 0.9);
    outC = vec4(col, clamp(smoothstep(-0.02, 0.16, dep) * mix(0.55, 0.93, deepK) + foam * 0.3 * step(0.0, dep), 0.0, 0.96));
  `);
  poolMat.uniforms.uImpact.value.copy(impact);
  // a sheet of water: rows of points, aA.x how deep the water is at each. shape(i, j) → [u, v, uvx, uvy, aA.y]
  const sheet = (ni, nj, shape, yAt, maxDepth = () => 9) => {
    const pos = [], uv = [], aA = [], idx = [];
    for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) {
      const [u, v, s, t, w = 0] = shape(i, j), y = yAt(u);
      pos.push(wx(u), y, WF.z + v); uv.push(s, t); aA.push(Math.min(maxDepth(u), y - heightAt(wx(u), WF.z + v)), w, 0, 0);
    }
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const a = i * (nj + 1) + j, b = a + nj + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 4));
    g.setIndex(idx); g.userData.freeable = true;
    return g;
  };
  {
    const m = new THREE.Mesh(sheet(18, 60, (i, j) => { const a = (j / 60) * Math.PI * 2, r = (i / 18) * 12.5; return [7.5 + Math.cos(a) * r, Math.sin(a) * r, 0, 0]; }, () => YP, (u) => (16.6 - u) * 0.35), poolMat);
    m.renderOrder = 2; group.add(m);
  }

  // ---------------- the stream ----------------
  // Down the gorge, quick and shallow over its stones. uv: metres along, metres off its middle; aA.x the depth, .y the
  // white water the stones make: banked up on the near side, trailing off down the far one.
  const STREAM = /* glsl */ `
    float u = vUv.x, dep = vA.x, sp = uSpeed;
    vec2 q = vec2(u - uTime * sp, vUv.y);
    float bend = (vnoise(vec2(u * 0.5, vUv.y * 0.8)) - 0.5) * 1.2;
    float n1 = vnoise(vec2(q.x * 0.9, q.y * 1.7 + bend)), n2 = vnoise(vec2((u - uTime * sp * 1.3) * 2.3, q.y * 4.2 + bend * 1.6)), n3 = vnoise(vec2((u - uTime * sp * 1.6) * 6.0, q.y * 10.0));
    float n = n1 * 0.45 + n2 * 0.33 + n3 * 0.22;
    // ripples that stand still over the bed while the water goes through them
    float st = vnoise(vec2(u * 3.4 - uTime * 0.5, vUv.y * 1.6 + 5.0)) * vnoise(vec2(u * 1.1, vUv.y * 0.9));
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 N = normalize(vec3((n2 - 0.5) * 0.7 + (st - 0.25) * 0.8, 1.0, (n3 - 0.5) * 0.6));
    float fres = 0.05 + 0.75 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    // the bed shows through: pebbles, browner in the shallows
    float peb = vnoise(vec2(u, vUv.y) * 5.0) * 0.6 + vnoise(vec2(u, vUv.y) * 11.0) * 0.4;
    vec3 col = mix(vec3(0.3, 0.27, 0.19) * (0.6 + peb * 0.7), vec3(0.07, 0.15, 0.13), smoothstep(0.05, 0.55, dep));
    col = mix(col, uSky * 0.85, fres) + uSun * pow(n2 * n3 * 1.4, 6.0) * 0.5;
    float rush = vA.y + st * 0.35;
    float white = smoothstep(0.86 - rush * 0.75, 1.12 - rush * 0.75, n + 0.12) * clamp(0.35 + rush, 0.0, 1.0);
    white = max(white, smoothstep(0.55, 0.8, n) * (1.0 - smoothstep(0.02, 0.16, dep)) * 0.45);
    col = mix(col, vec3(0.88, 0.92, 0.92), clamp(white, 0.0, 1.0) * 0.92);
    outC = vec4(col, smoothstep(-0.03, 0.1, dep + (n - 0.5) * 0.08) * smoothstep(0.0, 0.5, vA.z) * mix(mix(0.5, 0.86, smoothstep(0.05, 0.5, dep)), 0.95, white));
  `;
  const streamMat = waterMat(STREAM, { uSpeed: { value: 1.7 } }, 'uniform float uSpeed;');
  const endU = WF.Lr + 0.5, streamMats = [];
  const NJ = 12, along = (u0, u1, n, half, mid, white, fade) => {
    const g = sheet(n, NJ, (i, j) => { const u = u0 + ((u1 - u0) * i) / n, o = (j / NJ) * 2 - 1, w = half(u) * o; return [u, mid(u) + w, u, w, white(u, w)]; }, u0 < 0 ? shelfLevel : streamLevel);
    const A = g.attributes.aA; for (let i = 0; i <= n; i++) for (let j = 0; j <= NJ; j++) A.setZ(i * (NJ + 1) + j, fade((u1 - u0) * (i / n)) * Math.min(1, Math.min(j, NJ - j) * 0.5));
    return g;
  };
  {
    const white = (u, w) => {
      let k = 0.42 * sm(14.5, 17, u) * (1 - sm(20, 26, u)); // (white water where it spills out of the pool)
      for (const [su, sv, r] of stones) { const dx = u - su, dv = Math.abs(w - sv); if (dx < -r * 1.8 || dx > 0.6 + r * 6) continue; k = Math.max(k, dx < 0 ? 1 - sm(r * 0.6, r * 1.9, Math.hypot(dx, dv)) : (1 - sm(r * 0.5, r * 1.3 + dx * 0.25, dv)) * (1 - dx / (0.6 + r * 6))); }
      return k;
    };
    const m = new THREE.Mesh(along(14.5, endU, 190, () => 5.0, fallsMeander, white, (d) => Math.min(1, d / 2)), streamMat); m.renderOrder = 2; group.add(m);
  }
  // across the shelf to the brink, quickening as it nears the drop, white round the rocks in the lip
  {
    const shelfMat = streamMat.clone(); shelfMat.uniforms.uSpeed.value = 2.3;
    const m = new THREE.Mesh(along(-78, LIP_U - 0.1, 80, (u) => 2.2 + 3.6 * sm(-24, -5, u), () => 0, (u) => 0.55 * sm(-9, 0, u), () => 1), shelfMat);
    m.renderOrder = 2; group.add(m); streamMats.push(shelfMat);
  }

  // ---------------- where it meets the river ----------------
  // The stream runs out over the sand into the river. When the river is low (summer, autumn) it spills over the
  // lip of its own bed in a little fall; whatever the level, a fan of foam spreads out on the river and is
  // carried off downstream.
  const mouth = { x: wx(endU), z: WF.z + fallsMeander(endU) };
  const endLevel = streamLevel(endU);
  const spillMat = sheetMat.clone();
  const spillGeo = new THREE.BufferGeometry(), NA = 14, NS = 12;
  {
    const n = (NA + 1) * (NS + 1), idx = [], aA = [], aB = [];
    spillGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    spillGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    for (let j = 0; j <= NS; j++) for (let i = 0; i <= NA; i++) { aA.push(((i / NA) * 2 - 1) * 2.5, 0.9, 0.15 + (j / NS) * 0.35, 0); aB.push(5.5, 0); }
    spillGeo.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 4)); spillGeo.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 2));
    for (let j = 0; j < NS; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    spillGeo.setIndex(idx);
    spillGeo.userData.dynamic = true;
  }
  const spill = new THREE.Mesh(spillGeo, spillMat);
  spill.renderOrder = 3; spill.frustumCulled = false;
  group.add(spill);
  const confMat = waterMat(/* glsl */ `
    vec2 d = vWorld.xz - uImpact;
    float r = length(d * vec2(1.0, 0.55)); // stretched downstream, the way the river carries it
    float n = vnoise(vec2(vWorld.x * 1.3, vWorld.z * 0.7 - uTime * 0.9)) * 0.6 + vnoise(vec2(vWorld.x * 3.0, vWorld.z * 1.6 - uTime * 1.4)) * 0.4;
    float foam = smoothstep(0.42, 0.75, n) * (1.0 - smoothstep(1.5, 9.0, r));
    float churn = (1.0 - smoothstep(0.0, 2.5, length(d))) * (0.6 + 0.4 * n);
    outC = vec4(vec3(0.88, 0.92, 0.92), clamp(foam * 0.6 + churn * 0.6, 0.0, 0.8));
  `);
  confMat.uniforms.uImpact.value.set(mouth.x - 2.2, mouth.z + 1.5);
  const conf = new THREE.Mesh(new THREE.PlaneGeometry(14, 22).rotateX(-Math.PI / 2), confMat);
  conf.position.set(mouth.x - 4, WATER_Y + 0.025, mouth.z + 6);
  conf.renderOrder = 3;
  group.add(conf);
  // and when the river has drawn back from its bank, the stream runs on down over the bare sand to meet it
  const RU = 24, RV = 8, runGeo = new THREE.BufferGeometry(), run = new THREE.Mesh(runGeo, streamMat);
  {
    const n = (RU + 1) * (RV + 1), idx = [];
    for (const [k, c] of [['position', 3], ['uv', 2], ['aA', 4]]) runGeo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * c), c));
    for (let i = 0; i < RU; i++) for (let j = 0; j < RV; j++) { const a = i * (RV + 1) + j, b = a + RV + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    runGeo.setIndex(idx); runGeo.userData.dynamic = true;
    run.renderOrder = 2; run.frustumCulled = false; group.add(run);
  }
  const sand = (u) => heightAt(wx(u), WF.z + fallsMeander(endU));
  const setRiverLevel = (ry) => {
    let ue = endU + 1; while (ue < endU + 40 && sand(ue) > ry - 0.06) ue += 0.5; // (where the river's edge is now)
    const off = ue - endU - 1;
    run.visible = off > 1;
    if (run.visible) {
      const p = runGeo.attributes.position, uv = runGeo.attributes.uv, A = runGeo.attributes.aA, u0 = endU + 0.6, u1 = ue + 1.5;
      for (let i = 0; i <= RU; i++) {
        const f = i / RU, u = lerp(u0, u1, f), y = Math.max(ry + 0.03, sand(u) + 0.09), bend = Math.sin(f * 4.4) * 0.7 * f, half = 2.1 + f * 1.3 + noise2(u * 0.5, 9) * 0.5;
        for (let j = 0; j <= RV; j++) {
          const w = (j / RV) * 2 - 1, k = i * (RV + 1) + j;
          p.setXYZ(k, wx(u), y, mouth.z + bend + w * half); uv.setXY(k, u, w * half);
          A.setXYZW(k, 0.14, 0.3 * (1 - sm(0, 0.25, f)) + 0.2, (1 - Math.abs(w)) * 2 * (1 - sm(0.85, 1, f)), 0);
        }
      }
      p.needsUpdate = uv.needsUpdate = A.needsUpdate = true;
    }
    conf.position.set(mouth.x - 4 - off, ry + 0.025, mouth.z + 6);
    confMat.uniforms.uImpact.value.set(mouth.x - 2.2 - off, mouth.z + 1.5);
    const drop = endLevel - Math.max(ry, sand(endU + 1) + 0.08);
    spill.visible = drop > 0.12;
    if (!spill.visible) return;
    // a short projectile arc over the lip of the bed, out toward the river (−x) and down to its surface
    const p = spillGeo.attributes.position, uv = spillGeo.attributes.uv;
    const tf = Math.sqrt((2 * drop) / G), v0 = 1.6;
    for (let j = 0; j <= NS; j++) {
      const t = (j / NS) * tf;
      for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * 2 - 1, k = j * (NA + 1) + i;
        p.setXYZ(k, mouth.x - v0 * t, endLevel - 0.5 * G * t * t, mouth.z + a * (2.3 + t * 0.8));
        uv.setXY(k, i / NA, t);
      }
    }
    p.needsUpdate = true; uv.needsUpdate = true;
    spillGeo.computeBoundingSphere();
  };
  setRiverLevel(WATER_Y);

  // a faint rainbow standing in the spray on a bright day, arching across the gorge in front of the falls
  const bowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uK: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uK; varying vec2 vP;
      void main() {
        float r = length(vP) / 15.0; // 0.86 .. 1.0 across the band
        float t = clamp((r - 0.86) / 0.14, 0.0, 1.0);
        vec3 c = clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0);
        float edge = smoothstep(0.0, 0.35, t) * smoothstep(1.0, 0.65, t);
        float foot = smoothstep(-1.0, 4.0, vP.y) * (1.0 - smoothstep(5.0, 12.0, vP.y)); // only low down, in the spray
        gl_FragColor = vec4(mix(vec3(0.5), c, 0.75) * edge * foot * uK * 0.032, 1.0);
      }`,
  });
  const bow = new THREE.Mesh(new THREE.RingGeometry(12.9, 15, 64, 1, 0.15, Math.PI - 0.3), bowMat);
  bow.position.set(wx(13), YP - 2, WF.z);
  bow.rotation.y = Math.PI / 2; // facing down the gorge, toward the trail and the viewpoint
  bow.renderOrder = 5; bow.frustumCulled = false;
  group.add(bow);

  // mist: billowing up off the pool and drifting away down the gorge, and smoking off the ledges it strikes
  const mist = new Puffs({ max: 260, color: '#e6ecee', opacity: 0.17, buoyancy: 0.32, drag: 0.55 });
  mist.wind.set(-0.9, 0, 0.15);
  group.add(mist.mesh);
  const smoke = water.hits.filter((h) => h.k > 0.3);
  let acc = 0, accL = 0, accM = 0;
  const mats = [poolMat, streamMat, confMat, spillMat, sheetMat, ...streamMats], tint = new THREE.Color();
  return {
    group,
    pos: { x: impact.x, z: impact.y },
    impact: { x: impact.x, y: YP, z: impact.y },
    setRiverLevel,
    setTheme({ night, rain, sky, sun }) {
      for (const m of mats) {
        m.uniforms.uNight.value = night ? 0.8 : 0;
        m.uniforms.uRain.value = rain ? 1 : 0;
        m.uniforms.uSky.value.set(sky).multiplyScalar(night ? 0.4 : 0.85);
        m.uniforms.uSun.value.set(sun);
      }
      dropMat.uniforms.uNight.value = night ? 0.8 : 0;
      bowMat.uniforms.uK.value = night || rain ? 0 : 1;
      bow.visible = !night && !rain;
      mist.material.uniforms.uColor.value.copy(night ? tint.set('#4a5468') : tint.set('#e6ecee'));
      mist.material.uniforms.uDark.value.copy(tint);
    },
    update(t, dt, near) {
      for (const m of mats) m.uniforms.uTime.value = t;
      dropMat.uniforms.uTime.value = t; spray.visible = near;
      if (near) {
        const rnd = (k) => (Math.random() - 0.5) * k;
        acc += dt * 20;
        while (acc > 1) {
          acc -= 1;
          const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 2;
          mist.emit(impact.x + rnd(3), YP + 0.4 + Math.random() * 1.5, impact.y + rnd(7), Math.cos(a) * sp - 0.8, 0.8 + Math.random() * 2.2, Math.sin(a) * sp, 4.5 + Math.random() * 3.5, 2.2, 8 + Math.random() * 5, 0.75);
        }
        accL += dt * 13;
        while (accL > 1) { accL -= 1; const h = smoke[Math.floor(Math.random() * smoke.length)]; if (h) mist.emit(wx(h.u + 0.4), h.y, WF.z + h.v + rnd(0.8), -0.7 - Math.random(), -1.5 - Math.random() * 2, rnd(1.4), 1.8 + Math.random() * 1.4, 0.8, 3.4, 0.55 * h.k + 0.15); }
        // a little spray at the river mouth too
        accM += dt * 3;
        while (accM > 1) { accM -= 1; mist.emit(conf.position.x + 3 - Math.random() * 2, conf.position.y + 0.1, mouth.z + rnd(3), -0.4, 0.3 + Math.random() * 0.4, 0.5, 1.2, 0.5, 2.0, 0.3); }
      }
      mist.update(dt);
    },
  };
}
