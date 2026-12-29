// Terrain: a detailed inner mesh with a baked color map, a coarse outer ring of hills and mountains,
// and a grass data texture (height / density / crop type) for GPU grass.
import * as THREE from 'three';
import { fbm, noise2, smoothstep } from './noise.js';
import {
  canalDist, canalPlain, CANAL,
  INNER_HALF, OUTER_HALF, MID_HALF, DATA_HALF, WATER_Y, RIVER_HALF, heightAt, riverX, dirtMask, fieldType, isBund, trackDist, waterfallMask, fallsRock, roadX, GARDEN, desertMask, TRACKS, LID_W, tunnelMask, dipMask, jungleMask, tribDist, TRIB,
  desertBig, FORT, OASIS, mountainLie, PEAK, STAIRS, SHRINE_ROAD, STAIR_REACH, ROAD_REACH, fineSquares,
} from './world.js';
import { detailCanvas, toTexture } from './textures.js';
import { microBumpGLSL } from './realism.js';
import { WX, snowGLSL } from './weatherfx.js';
import { CONTACT, contactGLSL } from './contactglsl.js';
import { releaseArray } from './perf.js';
import { lampLevel } from './lights.js';
import { glowAt } from './mountain.js';

const C = {
  g1: [78, 112, 46], g2: [108, 136, 58], dry: [158, 148, 88], dirt: [178, 134, 90], dirt2: [150, 108, 72],
  sand: [194, 174, 134], mud: [84, 78, 56], soil: [104, 104, 54], crop: [96, 116, 52], hill: [66, 94, 44],
  rock: [118, 112, 98], ballast: [122, 112, 100], rut: [128, 92, 62], forest: [46, 62, 30], leaf: [74, 70, 40], meadow: [92, 132, 52],
  desert: [214, 176, 122], desert2: [196, 150, 98], paddy: [74, 88, 62], cane: [92, 88, 58], sunsoil: [98, 110, 56], plough1: [92, 62, 40], plough2: [128, 92, 60],
};
const mix = (a, b, t, o) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };

let detailTex = null;
const LIE = {};
export function terrainColor(x, z, out, hIn) {
  const h = hIn ?? heightAt(x, z, false); // the hill as it looks from outside, even over a tunnel (a baker may pass it in)
  const dr = Math.abs(x - riverX(z));
  const d = Math.hypot(x, z);
  const n = fbm(x * 0.05, z * 0.05, 3) * 0.5 + 0.5;
  const c = [0, 0, 0];
  mix(C.g1, C.g2, n, c);
  const dry = smoothstep(0.15, 0.55, fbm(x * 0.012 + 40, z * 0.012, 3));
  mix(c, C.dry, dry * 0.5, c);
  mix(c, C.hill, smoothstep(140, 230, d) * 0.6, c);
  if (d > 380) mix(c, C.rock, smoothstep(0.1, 0.5, fbm(x * 0.01, z * 0.01, 3)) * smoothstep(380, 600, d) * 0.6, c);
  // the canal plain is green, watered farmland rather than rocky upland
  { const cp = canalPlain(x, z); if (cp > 0) mix(c, mix(C.meadow, C.g2, n, [0, 0, 0]), cp * 0.7, c); }
  const ft = fieldType(x, z);
  if (ft) {
    const bund = isBund(x, z);
    if (ft === 1) mix(c, bund ? C.dirt2 : C.soil, 0.75, c);
    else if (ft === 2) mix(c, bund ? C.dirt2 : C.crop, 0.75, c);
    else if (ft === 3) mix(c, bund ? C.dirt2 : C.paddy, 0.85, c);
    else if (ft === 4) mix(c, bund ? C.dirt2 : C.cane, 0.8, c);
    else if (ft === 5) mix(c, bund ? C.dirt2 : C.sunsoil, 0.75, c);
    else if (ft === 6) {
      const furrow = Math.sin(z * Math.PI * 2 / 0.9) * 0.5 + 0.5;
      mix(c, mix(C.plough1, C.plough2, furrow, [0, 0, 0]), 0.92, c);
    } else if (ft === 7) {
      // stubble: pale straw in the rows the reaper left, dry earth between
      const row = Math.sin(x * Math.PI * 2 / 0.75) * 0.5 + 0.5;
      mix(c, mix([150, 120, 74], [196, 168, 108], row * (0.7 + n * 0.3), [0, 0, 0]), bund ? 0.6 : 0.9, c);
    }
  }
  const td = trackDist(x, z);
  if (td < 4.5) mix(c, C.ballast, (1 - smoothstep(2.6, 4.5, td)) * 0.85, c);
  const dm = dirtMask(x, z);
  if (dm > 0) mix(c, mix(C.dirt, C.dirt2, noise2(x * 0.5, z * 0.5) * 0.5 + 0.5, [0, 0, 0]), dm, c);
  // the main road: packed brown earth, a little darker in the two wheel ruts worn by carts and buses
  if (z > -700 && z < 840) {
    const dx = Math.abs(x - roadX(z)) + noise2(x * 0.7, z * 0.7) * 0.15;
    if (dx < 2.4) {
      const rut = Math.exp(-((dx - 0.95) ** 2) / 0.05) * (0.6 + 0.4 * noise2(x * 2, z * 0.4));
      mix(c, C.rut, rut * 0.45, c);
    }
  }
  mix(c, C.sand, (1 - smoothstep(RIVER_HALF + 1.5, RIVER_HALF + 5, dr)) * 0.9, c);
  // the canal: brick-lined sides, a packed-earth track along the top of each bank, grassy outer slopes
  { const cd = canalDist(x, z); if (cd < CANAL.half + 7) {
    const hw = CANAL.half;
    if (cd < hw + 1.1) mix(c, mix([142, 92, 72], [96, 72, 58], 1 - smoothstep(hw - 1.5, hw + 1.0, cd), [0, 0, 0]), 0.9, c);
    else if (cd < hw + 6.2) mix(c, mix(C.dirt, C.dirt2, noise2(x * 0.6, z * 0.6) * 0.5 + 0.5, [0, 0, 0]), 0.85 * (1 - smoothstep(hw + 5.4, hw + 6.2, cd)), c);
  } }
  { const td = tribDist(x, z); if (td < TRIB.half + 5) mix(c, C.sand, (1 - smoothstep(TRIB.half + 0.5, TRIB.half + 4.5, td)) * 0.85, c); } // the little river's sandy banks
  if (h < WATER_Y + 0.1 && dipMask(x, z) < 0.05) mix(c, C.mud, smoothstep(WATER_Y + 0.1, WATER_Y - 1.0, h), c);
  { const wm = waterfallMask(x, z); if (wm > 0) mix(c, C.mud, wm * 0.85, c); const fr = fallsRock(x, z); if (fr > 0) mix(c, C.rock, fr, c); }
  { const dm2 = desertMask(x, z); if (dm2 > 0) mix(c, mix(C.desert, C.desert2, noise2(x * 0.08, z * 0.08) * 0.5 + 0.5, [0, 0, 0]), dm2 * 0.9, c); }
  // the big desert: pale sand on the crests and windward slopes, a warmer, darker tone in the hollows, and
  // fine wind ripples
  { const db = desertBig(x, z); if (db > 0.02) {
    const rip = Math.sin((x * 0.94 + z * 0.34) * 2.3 + noise2(x * 0.05, z * 0.05) * 4) * 0.5 + 0.5;
    const lo = smoothstep(26, 42, h);
    const sand = mix(C.desert2, [228, 196, 146], lo * 0.8 + rip * 0.12, [0, 0, 0]);
    mix(c, sand, db * 0.97, c);
  } }
  { const dO = Math.hypot(x - OASIS.x, z - OASIS.z); if (dO < OASIS.r + 40) mix(c, mix(C.g1, C.meadow, n, [0, 0, 0]), 0.85 * (1 - smoothstep(OASIS.r + 14, OASIS.r + 40, dO)), c); }
  // Goldcrest's hill: bare rock and scree on its steep flanks, packed earth on top
  { const dF = Math.hypot(x - FORT.x, z - FORT.z); if (dF < FORT.rTop + 175) {
    const flank = smoothstep(FORT.rTop - 4, FORT.rTop + 20, dF) * (1 - smoothstep(FORT.rTop + 110, FORT.rTop + 170, dF));
    mix(c, mix(C.rock, [150, 128, 98], noise2(x * 0.2, z * 0.2) * 0.5 + 0.5, [0, 0, 0]), flank * 0.75, c);
    if (dF < FORT.rTop) mix(c, [168, 142, 104], 0.5, c);
  } }
  { const jm = jungleMask(x, z); if (jm > 0) mix(c, mix(C.forest, C.leaf, noise2(x * 0.15, z * 0.15) * 0.5 + 0.5, [0, 0, 0]), jm * 0.75, c); } // the jungle's dark leafy floor
  { const dp = dipMask(x, z); if (dp > 0.3) mix(c, C.meadow, (dp - 0.3) * 0.9, c); } // the lush meadow down in the valley
  // the great mountain: green in the gullies and round its foot, the grass drier and thinner as it climbs, worn soil
  // on the shoulders, and rock where it is steep (its fine grain is worked out as it is drawn: detailMaterial)
  if (mountainLie(x, z, LIE)) {
    const n2 = noise2(x * 0.11, z * 0.11), n3 = fbm(x * 0.035 + 9, z * 0.035, 3), o = [0, 0, 0];
    mix(C.g1, C.meadow, smoothstep(0.42, 0.75, LIE.hollow + n2 * 0.1), o);
    mix(o, C.dry, Math.min(0.85, smoothstep(0.55, 0.3, LIE.hollow) * 0.55 + LIE.up * 0.55 + n3 * 0.5) * 0.8, o);
    mix(o, [138, 112, 76], smoothstep(0.42, 0.72, LIE.steep + n3 * 0.5) * 0.6, o);
    mix(o, mix([126, 118, 104], [150, 138, 116], n2 * 0.5 + 0.5, [0, 0, 0]), smoothstep(0.62, 0.9, LIE.steep + n2 * 0.08 + LIE.up * 0.06), o);
    mix(c, o, LIE.w * (1 - Math.min(1, dm * 1.1)), c);
  }
  const k = 0.92 + noise2(x * 0.9, z * 0.9) * 0.08;
  out[0] = c[0] * k; out[1] = c[1] * k; out[2] = c[2] * k;
}

// The great mountain close to. Rock shows wherever it is too steep for soil to lie, its edge broken up by the ground's own
// grain rather than blurred; it is textured from the side as well as from above, so nothing is drawn out down a cliff,
// with cracks, weathered faces, stains where the water runs and lichen. aWay (only on the finely drawn ground along
// the road and the stairway): x bare trodden earth, y a fresh cut bank, z damp mossy edge.
const MOUNTAIN_GLSL = /* glsl */ `
  float mtnW = 1.0 - smoothstep(330.0, 400.0, distance(vWXZ, vec2(${PEAK.x.toFixed(1)}, ${PEAK.z.toFixed(1)})));
  float rockH = 0.0;
  if (mtnW > 0.0) {
    vec3 tw = abs(vWN); tw = tw * tw * tw + 1e-4; tw /= tw.x + tw.y + tw.z;
    vec3 tp = vec3(vWXZ.x, vWY, vWXZ.y);
    #define TRI(s) (textureGrad(uDetail, tp.zy * s, dPx.zy * s, dPy.zy * s).r * tw.x + textureGrad(uDetail, tp.xz * s, dPx.xz * s, dPy.xz * s).r * tw.y + textureGrad(uDetail, tp.xy * s, dPx.xy * s, dPy.xy * s).r * tw.z)
    vec3 dPx = dFdx(tp), dPy = dFdy(tp);
    // (the finest grain only where the picture is fine enough to show it)
    float foot = max(length(dPx), length(dPy)), t1 = 0.5, t2 = TRI(0.083), t3 = TRI(0.021);
    if (foot < 0.35) t1 = mix(TRI(0.31), 0.5, smoothstep(0.2, 0.35, foot));
    // (the texture's own spread is about 0.35 to 0.65: stretched to 0–1)
    float a1 = clamp((t1 - 0.36) * 3.6, 0.0, 1.0), a2 = clamp((t2 - 0.38) * 4.2, 0.0, 1.0), a3 = clamp((t3 - 0.4) * 5.0, 0.0, 1.0);
    float up = normalize(vWN).y;
    float bare = smoothstep(0.86, 0.70, up + (a2 - 0.5) * 0.16 + (a3 - 0.5) * 0.14 + (a1 - 0.5) * 0.05) * mtnW;
    vec3 rock = mix(vec3(0.165, 0.152, 0.13), vec3(0.34, 0.30, 0.245), a3 * 0.65 + a2 * 0.35);
    rock *= 1.2;
    rock = mix(rock, vec3(0.30, 0.225, 0.15), smoothstep(0.55, 0.9, a3 * (1.2 - a2)) * 0.6);
    // cracks: where two scales of the grain cross their middle
    float crack = 1.0 - smoothstep(0.0, 0.055, abs(t2 - 0.505 + (t1 - 0.5) * 0.35));
    rock *= (0.62 + a1 * 0.62) * (1.0 - crack * 0.42);
    // lichen on what catches the light, dark runs down the steepest
    rock = mix(rock, vec3(0.30, 0.31, 0.19), smoothstep(0.62, 0.95, a2 * 0.7 + a1 * 0.4) * smoothstep(0.45, 0.8, up) * 0.55);
    float run = 0.0; if (up < 0.76) run = textureGrad(uDetail, vec2((tp.x + tp.z) * 0.13, tp.y * 0.012), vec2((dPx.x + dPx.z) * 0.13, dPx.y * 0.012), vec2((dPy.x + dPy.z) * 0.13, dPy.y * 0.012)).r;
    rock *= 1.0 - smoothstep(0.52, 0.62, run) * smoothstep(0.75, 0.4, up) * 0.35;
    #ifdef USE_WAY
      bare *= 1.0 - max(vWay.x, vWay.y);
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, rock, bare);
    // soil and small stones showing through on the slopes that still hold some grass
    float thin = smoothstep(0.95, 0.82, up + (a3 - 0.5) * 0.1) * (1.0 - bare) * mtnW;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.18, 0.105) * (0.6 + a1 * 0.7), thin * smoothstep(0.45, 0.8, a2 * 0.75 + a1 * 0.35) * 0.75);
    #ifdef USE_WAY
      vec3 earth = mix(vec3(0.30, 0.185, 0.105), vec3(0.40, 0.265, 0.155), a3 * 0.6 + a2 * 0.2 + a1 * 0.2) * (0.72 + a1 * 0.5);
      float peb = smoothstep(0.7, 0.86, a1) * (0.4 + 0.6 * a2);
      earth = mix(earth, vec3(0.40, 0.33, 0.24), peb * 0.28);
      float e1 = smoothstep(0.35, 0.65, vWay.x + (a1 - 0.5) * 0.3 + (a2 - 0.5) * 0.3);
      diffuseColor.rgb = mix(diffuseColor.rgb, earth, e1);
      vec3 bank = mix(vec3(0.25, 0.165, 0.095), vec3(0.36, 0.25, 0.15), a2) * (0.6 + a1 * 0.65);
      bank = mix(bank, rock * 1.15, smoothstep(0.45, 0.7, a2 * 0.6 + a1 * 0.45));
      diffuseColor.rgb = mix(diffuseColor.rgb, bank, smoothstep(0.3, 0.75, vWay.y + (a2 - 0.5) * 0.6 + (a1 - 0.5) * 0.25));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.115, 0.03) * (0.6 + a1 * 0.8), smoothstep(0.35, 0.8, vWay.z * (0.55 + a2 * 0.8)) * 0.85);
      bare = max(bare, vWay.y * 0.6);
    #endif
    // (the relief fades where it would be finer than the picture can show: far off, or seen at a slant)
    rockH = (t1 * 0.5 * (bare + 0.24 * (1.0 - bare)) * (1.0 - smoothstep(0.012, 0.045, foot)) + (t2 * 1.6 - crack * 0.02) * bare * (1.0 - smoothstep(0.05, 0.16, foot)));
  }`;

function detailMaterial(params) {
  const detail = detailTex ??= toTexture(detailCanvas(), { srgb: false });
  const way = !!params.way; params = { ...params }; delete params.way;
  const mat = new THREE.MeshLambertMaterial(params);
  mat.onBeforeCompile = (s) => {
    s.uniforms.uDetail = { value: detail };
    s.uniforms.uSnow = WX.uSnow; s.uniforms.uLamp = lampLevel; Object.assign(s.uniforms, CONTACT);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;\nvarying float vUp;\nvarying float vWY;\nvarying vec3 vWN;' + (way ? '\nattribute vec4 aWay;\nvarying vec4 vWay;' : ''))
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = mat3(modelMatrix) * objectNormal;\nvUp = normalize(vWN).y;' + (way ? '\nvWay = aWay;' : ''))
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec3 wPos0 = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWXZ = wPos0.xz; vWY = wPos0.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetail;\n${way ? '#define USE_WAY\nuniform float uLamp;\nvarying vec4 vWay;\n' : ''}varying vec2 vWXZ;\nvarying float vUp;\nvarying float vWY;\nvarying vec3 vWN;\n${snowGLSL}\n${contactGLSL}\n${microBumpGLSL}`)
      // the ground has real relief up close: clods, grit and pebbles catch the low sun
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
         float gNear = 1.0 - smoothstep(20.0, 60.0, length(vViewPosition));
         float gH = texture2D(uDetail, vWXZ * 0.28).r * 0.6 + texture2D(uDetail, vWXZ * 0.61).r * 0.4;
         normal = microBump(normal, -vViewPosition, gH * 0.02 * gNear * (1.0 - mtnW) + rockH * 0.055 - touch * 0.035 * gNear);`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float dt1 = texture2D(uDetail, vWXZ * 0.28).r;
         float dt2 = texture2D(uDetail, vWXZ * 0.038).r;
         diffuseColor.rgb *= (0.55 + dt1 * 0.9) * (0.75 + dt2 * 0.5);
         ${MOUNTAIN_GLSL}
         // snow lying on everything that faces up (thin on the steep banks, none on cliffs)
         diffuseColor.rgb = mix(diffuseColor.rgb, SNOW_COL * (0.92 + dt1 * 0.12), snowCover(vUp, dt2));
         // (and darker where things stand on it, and in the ruts and tyre tracks: see contact.js)
         float touch = contactAt(vWXZ);
         diffuseColor.rgb = contactTint(diffuseColor.rgb, touch, uSnow);`
      );
    if (way) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.60, 0.27) * (vWay.w * uLamp * 1.15);');
  };
  mat.customProgramCacheKey = () => 'terrain-detail5-' + (params.map ? 'map' : 'vc') + (way ? '-way' : '');
  return mat;
}

// big static meshes: once the GPU has them, the JavaScript copies are just dead weight
function freeAfterUpload(geo) {
  const drop = function () { const old = this.array; this.array = new old.constructor(0); releaseArray(old); };
  for (const a of Object.values(geo.attributes)) a.onUpload(drop);
  if (geo.index) geo.index.onUpload(drop);
}
// The ground along the mountain's road and stairway: each square of the terrain mesh they cross cut into 4 × 4 (the
// road) or 8 × 8 (the stairway) and given the ground's true shape (heightAt), in pieces of up to 57 squares a side
// (a third of a terrain tile), with a mark on each corner for what the ground is there.
function waysGround(squares, W, mat, H0) {
  const S = (INNER_HALF * 2) / (W - 1), B = 57, SUB = 8, M = B * SUB + 3, parts = new Map(), out = [];
  for (const [k, n] of squares) { const i = k % W, j = Math.floor(k / W), p = Math.floor(j / B) * 1000 + Math.floor(i / B); if (!parts.has(p)) parts.set(p, []); parts.get(p).push([i, j, n]); }
  const H = new Float32Array(M * M), Q = new Float32Array(M * M * 5); // (Q: how far along each way a point is, how far from it, and to which side)
  for (const list of parts.values()) {
    const i0 = Math.floor(list[0][0] / B) * B, j0 = Math.floor(list[0][1] / B) * B;
    H.fill(NaN);
    // the height at a point of the finest lattice, worked out once
    const h = (a, b) => { const k = (b + 1) * M + a + 1; let v = H[k]; if (v === v) return v;
      const x = -INNER_HALF + (i0 + a / SUB) * S, z = -INNER_HALF + (j0 + b / SUB) * S; v = H[k] = heightAt(x, z);
      const sr = SHRINE_ROAD.near(x, z), st = STAIRS.near(x, z), q = k * 5; Q[q] = sr ? sr.d : 99; Q[q + 1] = sr ? sr.s : 0; Q[q + 2] = st ? st.d : 99; Q[q + 3] = st ? st.s : 0; Q[q + 4] = st ? st.v : 0;
      return v; };
    const X0 = -INNER_HALF + i0 * S - 7, Z0 = -INNER_HALF + j0 * S - 7, lamps = STAIRS.lamps.filter((l) => l.x > X0 && l.z > Z0 && l.x < X0 + B * S + 14 && l.z < Z0 + B * S + 14);
    let nv = 0, nt = 0; for (const [, , n] of list) { nv += (n + 1) ** 2; nt += n * n * 6; }
    const P = new Float32Array(nv * 3), Nn = new Int8Array(nv * 4), U = new Float32Array(nv * 2), A = new Uint8Array(nv * 4), I = nv > 65535 ? new Uint32Array(nt) : new Uint16Array(nt);
    let v = 0, q = 0;
    for (const [i, j, n] of list) {
      const st = SUB / n, a0 = (i - i0) * SUB, b0 = (j - j0) * SUB, base = v;
      // (beside a square cut more coarsely, the points between its corners lie on its edge)
      const coarse = (di, dj) => n === 8 && squares.get((j + dj) * W + i + di) === 4, L = coarse(-1, 0), R = coarse(1, 0), T = coarse(0, -1), D = coarse(0, 1);
      for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++, v++) {
        const a = a0 + x * st, b = b0 + y * st, wx = -INNER_HALF + (i0 + a / SUB) * S, wz = -INNER_HALF + (j0 + b / SUB) * S;
        let e = h(a, b);
        if (y & 1 && ((L && !x) || (R && x === n))) e = (h(a, b - 1) + h(a, b + 1)) / 2;
        if (x & 1 && ((T && !y) || (D && y === n))) e = (h(a - 1, b) + h(a + 1, b)) / 2;
        P[v * 3] = wx; P[v * 3 + 1] = e; P[v * 3 + 2] = wz;
        const o = ((b + 1) * M + a + 1) * 5, sd = Q[o], sl = Q[o + 1], td = Q[o + 2], ts = Q[o + 3], tv = Q[o + 4];
        // (its own slope where the ways have shaped it; away from them that of the land round about, eased from corner
        // to corner as the rest of the terrain's is)
        const mine = Math.max(1 - smoothstep(ROAD_REACH - 2, ROAD_REACH, sd), 1 - smoothstep(STAIR_REACH - 1.4, STAIR_REACH, td)), fu = x / n, fv = y / n;
        const gx = (p, r) => (H0(p - 1, r) - H0(p + 1, r)) / 2, gz = (p, r) => (H0(p, r - 1) - H0(p, r + 1)) / 2, bi = (f) => (f(i, j) * (1 - fu) + f(i + 1, j) * fu) * (1 - fv) + (f(i, j + 1) * (1 - fu) + f(i + 1, j + 1) * fu) * fv;
        const nx = (((h(a - 1, b) - h(a + 1, b)) * SUB) / 2) * mine + bi(gx) * (1 - mine), nz = (((h(a, b - 1) - h(a, b + 1)) * SUB) / 2) * mine + bi(gz) * (1 - mine), ny = S, l = Math.hypot(nx, ny, nz);
        Nn[v * 4] = (nx / l) * 127; Nn[v * 4 + 1] = (ny / l) * 127; Nn[v * 4 + 2] = (nz / l) * 127;
        U[v * 2] = (i0 + a / SUB) / (W - 1); U[v * 2 + 1] = (j0 + b / SUB) / (W - 1);
        // what it is: trodden earth in the middle, a raw bank where it has been cut into the slope, moss at the foot of it
        let dirt = 0, cut = 0, moss = 0;
        const flat = ny / l;
        if (sd < 99) {
          const t = sd - SHRINE_ROAD.half, pad = Math.hypot(wx - SHRINE_ROAD.pad.x, wz - SHRINE_ROAD.pad.z) - SHRINE_ROAD.pad.r;
          dirt = 0.92 * (1 - smoothstep(-0.5, 0.35, Math.min(t, pad))) * (1 - 0.4 * Math.exp(-((sd / 0.5) ** 2))) * smoothstep(3, 40, sl);
          if (t > 0.1 && t < 7) cut = smoothstep(0.93, 0.78, flat) * (1 - smoothstep(4.5, 7, t)) * (e > SHRINE_ROAD.level(sl) ? 1 : 0.4);
        }
        if (td < STAIR_REACH) {
          const t = td - STAIRS.itemAt(ts).hw - STAIRS.flare(ts, tv);
          dirt = Math.max(dirt, 0.85 * (1 - smoothstep(0.1, 0.75, t)));
          if (t > 0.15) cut = Math.max(cut, smoothstep(0.92, 0.72, flat) * (1 - smoothstep(2.6, 4.4, t)) * 0.9);
          moss = smoothstep(0.02, 0.2, t) * (1 - smoothstep(0.35, 0.9, t)) * smoothstep(-0.25, 0.5, noise2(ts * 0.13, tv > 0 ? 4 : 9));
        }
        A[v * 4] = dirt * 255; A[v * 4 + 1] = Math.min(1, cut) * 255; A[v * 4 + 2] = moss * 255; A[v * 4 + 3] = (sd < 99 || td < 99 ? glowAt(wx, wz, lamps) : 0) * 255;
      }
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const p0 = base + y * (n + 1) + x, p2 = p0 + n + 1; I[q++] = p0; I[q++] = p2; I[q++] = p0 + 1; I[q++] = p0 + 1; I[q++] = p2; I[q++] = p2 + 1; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('aWay', new THREE.BufferAttribute(A, 4, true));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeBoundingSphere();
    g.userData.freeable = true;
    freeAfterUpload(g);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.userData.sq = [i0, j0];
    out.push(m);
  }
  return out;
}

// heights: the terrain grid (BAKE.height), colors: the colour map's pixels (BAKE.color) — both baked in workers
export function buildTerrain(heights, colors, rings = {}) {
  const group = new THREE.Group();
  const col = [0, 0, 0];
  // --- inner: the baked colour map ---
  const CN = Math.round(Math.sqrt(colors.length / 4));
  const map = new THREE.DataTexture(colors, CN, CN, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 16;
  map.needsUpdate = true;
  map.onUpdate = () => { releaseArray(map.image.data); map.image = { data: null, width: CN, height: CN }; map.onUpdate = null; }; // the GPU has it now

  // The inner land is cut into square tiles that share one colour map: tiles out of view are skipped, and
  // far tiles draw every third vertex (same vertices, a lighter index list).
  const W = Math.round(Math.sqrt(heights.length)), GRID = W - 1, TILES = 16, TN = GRID / TILES, STEP = (INNER_HALF * 2) / GRID, COARSE = 3;
  let hgt = heights; // (let go of once the tiles are made: see below)
  const H = (i, j) => hgt[Math.min(GRID, Math.max(0, j)) * W + Math.min(GRID, Math.max(0, i))];
  const indexFor = (st) => {
    const idx = [], w = TN + 1;
    for (let j = 0; j < TN; j += st) for (let i = 0; i < TN; i += st) {
      const p0 = j * w + i, p1 = p0 + st, p2 = p0 + st * w, p3 = p2 + st;
      idx.push(p0, p2, p1, p1, p2, p3);
    }
    return new THREE.BufferAttribute(new Uint16Array(idx), 1);
  };
  const fineIdx = indexFor(1), coarseIdx = indexFor(COARSE);
  const mat = detailMaterial({ map });
  // (the squares the mountain's road and stairway cross are drawn apart, far more finely: see waysGround)
  const fineSq = fineSquares();
  const withHoles = (ti, tj) => {
    const idx = [], w = TN + 1; let holes = 0;
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
      if (fineSq.has((tj * TN + j) * W + ti * TN + i)) { holes++; continue; }
      const p0 = j * w + i, p2 = p0 + w; idx.push(p0, p2, p0 + 1, p0 + 1, p2, p2 + 1);
    }
    if (!holes) return null;
    const a = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    a.onUpload(function () { const old = this.array; this.array = new Uint16Array(0); releaseArray(old); });
    return a;
  };
  const tiles = [];
  for (let tj = 0; tj < TILES; tj++) for (let ti = 0; ti < TILES; ti++) {
    const w = TN + 1, P = new Float32Array(w * w * 3), Nn = new Float32Array(w * w * 3), U = new Float32Array(w * w * 2);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const gi = ti * TN + i, gj = tj * TN + j, o = j * w + i;
      P[o * 3] = -INNER_HALF + gi * STEP; P[o * 3 + 1] = H(gi, gj); P[o * 3 + 2] = -INNER_HALF + gj * STEP;
      // the normal from the heights either side, so neighbouring tiles agree along their shared edge
      const nx = H(gi - 1, gj) - H(gi + 1, gj), nz = H(gi, gj - 1) - H(gi, gj + 1), ny = 2 * STEP, l = Math.hypot(nx, ny, nz);
      Nn[o * 3] = nx / l; Nn[o * 3 + 1] = ny / l; Nn[o * 3 + 2] = nz / l;
      U[o * 2] = gi / GRID; U[o * 2 + 1] = gj / GRID;
    }
    const attrs = { position: new THREE.BufferAttribute(P, 3), normal: new THREE.BufferAttribute(Nn, 3), uv: new THREE.BufferAttribute(U, 2) };
    const make = (index) => {
      const tg = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(attrs)) tg.setAttribute(k, a);
      tg.setIndex(index);
      tg.computeBoundingSphere();
      tg.userData.freeable = true; // (uploaded in idle moments even if out of sight, so its arrays go: perf.js)
      const m = new THREE.Mesh(tg, mat);
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const holed = withHoles(ti, tj);
    const fine = make(holed ?? fineIdx), coarse = make(coarseIdx);
    for (const at of Object.values(attrs)) at.onUpload(function () { const old = this.array; this.array = new Float32Array(0); releaseArray(old); });
    coarse.visible = false;
    tiles.push({ fine, coarse, c: fine.geometry.boundingSphere.center, r: fine.geometry.boundingSphere.radius, far: holed ? 900 : 420, ways: null });
  }
  for (const m of waysGround(fineSq, W, detailMaterial({ map, way: true }), H)) { group.add(m); (tiles[Math.floor(m.userData.sq[1] / TN) * TILES + Math.floor(m.userData.sq[0] / TN)].ways ??= []).push(m); }
  for (const a of [fineIdx, coarseIdx]) a.onUpload(function () { const old = this.array; this.array = new Uint16Array(0); releaseArray(old); });
  releaseArray(heights); // (the bake's grid: the tiles have their own copies now)
  hgt = heights = null; // (the update closure below would otherwise keep the whole grid alive)
  group.userData.update = (camPos) => {
    for (const t of tiles) {
      const near = camPos.distanceTo(t.c) - t.r < t.far;
      t.fine.visible = near; t.coarse.visible = !near;
      if (t.ways) for (const m of t.ways) m.visible = near;
    }
  };

  // --- rings round it: mid-detail out to the edge of the walkable land, then coarse far hills & mountains ---
  // sRGB byte → linear, once for all 256 values
  const LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
  const ring = (half, S, hole, dy, baked) => {
    const n = Math.round((half * 2) / S), N1 = n + 1;
    // typed arrays filled in place: this runs over ~2 million vertices
    const verts = new Float32Array(N1 * N1 * 3), cols = new Float32Array(N1 * N1 * 3);
    const inHole = (x, z) => x - S >= -hole && x + S <= hole && z - S >= -hole && z + S <= hole;
    for (let j = 0, v = 0; j <= n; j++) for (let i = 0; i <= n; i++, v++) {
      const x = -half + i * S, z = -half + j * S, o = v * 3;
      verts[o] = x; verts[o + 2] = z;
      // baked in the workers (height and sRGB colour per vertex): just copy it over. A vertex deep inside the
      // hole belongs to no triangle and is left at zero.
      if (baked) { const k = v * 4; verts[o + 1] = baked[k]; cols[o] = LIN[Math.round(baked[k + 1] * 255)]; cols[o + 1] = LIN[Math.round(baked[k + 2] * 255)]; cols[o + 2] = LIN[Math.round(baked[k + 3] * 255)]; continue; }
      if (inHole(x, z)) continue;
      verts[o + 1] = heightAt(x, z) + dy;
      terrainColor(x, z, col);
      cols[o] = LIN[col[0] | 0]; cols[o + 1] = LIN[col[1] | 0]; cols[o + 2] = LIN[col[2] | 0];
    }
    const idxA = new Uint32Array(n * n * 6);
    let q = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x0 = -half + i * S, z0 = -half + j * S;
      if (x0 >= -hole && x0 + S <= hole && z0 >= -hole && z0 + S <= hole) continue;
      const a = j * N1 + i, b = a + N1;
      idxA[q++] = a; idxA[q++] = b; idxA[q++] = a + 1; idxA[q++] = a + 1; idxA[q++] = b; idxA[q++] = b + 1;
    }
    const idx = idxA.subarray(0, q);
    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    og.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    og.setIndex(new THREE.BufferAttribute(idx, 1));
    og.computeVertexNormals();
    og.computeBoundingSphere();
    freeAfterUpload(og);
    const m = new THREE.Mesh(og, detailMaterial({ vertexColors: true }));
    m.receiveShadow = true;
    group.add(m);
  };
  ring(MID_HALF, 6, INNER_HALF, -0.03, rings.a);
  releaseArray(rings.a);
  ring(OUTER_HALF, 24, MID_HALF - 24, -0.2, rings.b);
  releaseArray(rings.b);
  // over each tunnel, a strip of hillside laid back across the hollowed-out bore
  for (const T of TRACKS) for (const [a, b] of T.tunnels) {
    const P = T.path, q = {}, verts = [], cols = [], idx = [];
    const nS = Math.max(2, Math.ceil((b - a) / 2)), lat = [];
    for (let v = -LID_W; v <= LID_W + 1e-6; v += 1.25) lat.push(v);
    const nL = lat.length;
    for (let i = 0; i <= nS; i++) {
      P.at(a + ((b - a) * i) / nS, q);
      for (const v of lat) {
        const x = q.x - q.tz * v, z = q.z + q.tx * v;
        // the edges sink a touch into the ground so there's no seam; the middle sits just over the carved hill
        verts.push(x, heightAt(x, z, false) + 0.12 - (Math.abs(v) > LID_W - 0.6 ? 0.25 : 0), z);
        terrainColor(x, z, col);
        const c = new THREE.Color(col[0] / 255, col[1] / 255, col[2] / 255).convertSRGBToLinear();
        cols.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < nS; i++) for (let j = 0; j < nL - 1; j++) { const k = i * nL + j; idx.push(k, k + 1, k + nL, k + 1, k + nL + 1, k + nL); }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    lg.setIndex(idx);
    lg.computeVertexNormals();
    // make sure the normals point up whichever way the strip was wound
    if (lg.attributes.normal.getY(0) < 0) { lg.setIndex(idx.map((_, n2) => idx[n2 - (n2 % 3) + [0, 2, 1][n2 % 3]])); lg.computeVertexNormals(); }
    lg.computeBoundingSphere();
    const m = new THREE.Mesh(lg, detailMaterial({ vertexColors: true }));
    m.castShadow = true; m.receiveShadow = true;
    m.userData.tunnelLid = true;
    group.add(m);
  }
  return group;
}

// the grass data texture (RGBA half-float: height, density, crop type), from the rows baked in workers
export function buildGrassData(data) {
  const N = Math.round(Math.sqrt(data.length / 4));
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  // nothing reads it back on the CPU: let the 50 MB array go once it's uploaded
  tex.onUpdate = () => { releaseArray(tex.image.data); tex.image = { data: null, width: N, height: N }; tex.onUpdate = null; };
  return tex;
}
