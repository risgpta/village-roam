// Coats and hides. Every animal is one skinned mesh (see sculpt.js) drawn with one of these materials: a small set
// of colours (the coat, a second colour, the dark of the points, horn, hoof, nose, eye…) that the mesh's points
// name, and the markings — a tiger's stripes, a leopard's rosettes, a chital's spots, a cow's patches — worked out
// from where on the animal each point is, as it stood when it was sculpted, so they lie on the body and move with
// it. The hair is a fine streaky texture laid along the body and down the legs, darker where it parts, with a soft
// light at the edges where the tips catch the sun. One shader for all of them.
import * as THREE from 'three';

let tex = null;
function furTexture() {
  if (tex) return tex;
  const N = 256, d = new Uint8Array(N * N * 4).fill(150);
  let seed = 7;
  const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // hairs lying along u, in R; soft clumps in G
  const at = (x, y) => (((y % N) + N) % N * N + ((x % N) + N) % N) * 4;
  for (let i = 0; i < 9000; i++) {
    let x = R() * N, y = R() * N; const l = 7 + R() * 17, up = R() < 0.5 ? 1 : -1, a = 14 + R() * 30, dy = (R() - 0.5) * 0.22;
    for (let k = 0; k < l; k++) { const o = at(Math.floor(x + k), Math.floor(y + dy * k)), v = a * Math.sin((k / l) * Math.PI) * up; d[o] = Math.max(20, Math.min(255, d[o] + v)); }
  }
  const blobs = Array.from({ length: 90 }, () => [R() * N, R() * N, 8 + R() * 22, R() < 0.5 ? 1 : -1]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const [bx, by, r, s] of blobs) { let dx = Math.abs(x - bx), dy = Math.abs(y - by); dx = Math.min(dx, N - dx) * 0.5; dy = Math.min(dy, N - dy); const q = (dx * dx + dy * dy) / (r * r); if (q < 4) v += s * Math.exp(-q * 2); }
    d[(y * N + x) * 4 + 1] = Math.max(0, Math.min(255, 128 + v * 60)); d[(y * N + x) * 4 + 3] = 255;
  }
  tex = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}

// the names of the colours a mesh's points use
export const S = { fur: 0, b: 1, dark: 2, horn: 3, hoof: 4, nose: 5, eye: 6, glint: 7, pink: 8, white: 9, lid: 10, extra: 11 };
export const PATTERNS = { none: 0, tiger: 1, zebra: 2, leopard: 3, giraffe: 4, chital: 5, hyena: 6, patches: 7, wool: 8, hide: 9, scales: 10, feather: 11, saddle: 12 };
const DEF = { b: '#e8dfd0', dark: '#1c1714', horn: '#b9a98c', hoof: '#2a231e', nose: '#2a2220', eye: '#1c110a', glint: '#ffffff', pink: '#c49286', white: '#ece6da', lid: '#1c1613', extra: '#888888' };
const ROUGH = { fur: 0.86, b: 0.86, dark: 0.86, horn: 0.48, hoof: 0.5, nose: 0.34, eye: 0.07, glint: 0.1, pink: 0.75, white: 0.8, lid: 0.7, extra: 0.7 };
const cache = new Map();
// c: { fur, b, dark, … } the colours; pat: a name above; hair: how coarse the hair is (metres across the texture);
// H: how high the body stands (the markings are measured from it); rough: any of the roughnesses; seed: a different scatter of the same markings; fuzz: how soft its edges are
export function coat(c, { pat = 'none', hair = 0.22, scale = 1, seed = 0, fuzz = 1, rough = {}, bump = 1, H = 0 } = {}) {
  const key = JSON.stringify([c, pat, hair, scale, seed, fuzz, rough, bump, H]);
  if (cache.has(key)) return cache.get(key);
  const pal = new Float32Array(12 * 4), k = new THREE.Color();
  for (const n in S) { k.set(c[n] ?? DEF[n] ?? c.fur); if (n === 'dark' && !c.dark) k.set(DEF.dark); k.toArray(pal, S[n] * 4); pal[S[n] * 4 + 3] = rough[n] ?? ROUGH[n]; }
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.userData.coat = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uPal: { value: pal }, uFur: { value: furTexture() }, uCoat: { value: new THREE.Vector4(PATTERNS[pat], 1 / hair, scale, seed) }, uFz: { value: new THREE.Vector3(fuzz, bump, H) } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aS;\nuniform vec4 uPal[12];\nvarying vec4 vCol;\nvarying vec4 vK;\nvarying vec3 vP;\nvarying vec3 vN0;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
int sl = int(aS.x * 255.0 + 0.5);
vCol = uPal[sl];
vK = vec4(sl == 0 ? 1.0 : 0.0, aS.y, aS.z, aS.w);
vP = position; vN0 = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 uPal[12]; uniform sampler2D uFur; uniform vec4 uCoat; uniform vec3 uFz;
varying vec4 vCol; varying vec4 vK; varying vec3 vP; varying vec3 vN0;
float cH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 cH3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float cN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cH(i), cH(i + vec3(1,0,0)), f.x), mix(cH(i + vec3(0,1,0)), cH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(cH(i + vec3(0,0,1)), cH(i + vec3(1,0,1)), f.x), mix(cH(i + vec3(0,1,1)), cH(i + vec3(1,1,1)), f.x), f.y), f.z); }
// the nearest and second nearest of a scatter of points, and a number for the nearest
vec3 cV(vec3 p) { vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 g = vec3(x, y, z), h = cH3(i + g + 7.0), q = g + 0.15 + h * 0.7 - f; float d = dot(q, q);
    if (d < a) { b = a; a = d; id = h.x; } else if (d < b) b = d; }
  return vec3(sqrt(a), sqrt(b), id); }
vec3 cBump(vec3 n, vec3 vp, float h) { vec3 sx = dFdx(vp), sy = dFdy(vp), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * n - g); }
float cBumpH; float cSkin;`)
      .replace('#include <color_fragment>', `
vec3 cN0 = normalize(vN0), cA = cN0 * cN0; float cNear = 1.0 - smoothstep(9.0, 28.0, length(vViewPosition));
int pat = int(uCoat.x + 0.5);
cBumpH = 0.0; cSkin = 0.0;
vec3 cc = vCol.rgb;
if (vK.x > 0.02) {
  // the hair lies back along the body, and down the legs
  vec3 q = vP * uCoat.y;
  vec2 h = texture2D(uFur, q.zy * vec2(0.55, 1.0)).rg * cA.x + texture2D(uFur, q.zx * vec2(0.55, 1.0) + 0.37).rg * cA.y + texture2D(uFur, q.yx * vec2(0.55, 1.0) + 0.71).rg * cA.z;
  float hv = h.r - 0.588;
  float big = cN(vP * 2.7 * uCoat.z + uCoat.w * 7.3);
  float wB = vK.y, wC = vK.z;
  vec3 A = uPal[0].rgb, B = uPal[1].rgb, C = uPal[2].rgb;
  vec3 P = vP; P.y -= uFz.z; P *= uCoat.z; float ax = abs(P.x), jag = hv * 0.35;
  if (pat == 7) { float v = cN(P * 2.3 + uCoat.w * 5.1) * 0.62 + cN(P * 5.2 + uCoat.w * 3.7) * 0.26 + cN(P * 14.0) * 0.12; wB = max(wB, smoothstep(0.5, 0.535, v + jag * 0.12)); }
  else if (pat == 12) { float v = P.y + cN(P * 7.0) * 0.12 + jag * 0.1; wC = max(wC, smoothstep(-0.02, 0.12, v) * 0.75); }
  cc = mix(mix(A, B, smoothstep(0.0, 1.0, wB + jag * wB * (1.0 - wB) * 4.0)), C, smoothstep(0.0, 1.0, wC + jag * wC * (1.0 - wC) * 4.0));
  if (pat == 1) {
    // stripes: rings round the body that waver, fork and break off before the belly
    float w = cN(P * vec3(3.0, 2.2, 3.0) + 3.0) * 0.16 + cN(P * vec3(9.0, 5.0, 9.0)) * 0.035;
    float leg = smoothstep(-0.18, -0.34, P.y);
    // (down the legs they turn to rings round the leg: whichever way, a stripe is drawn or it isn't)
    bool lg = leg > 0.5; float s = lg ? P.y * 11.5 + w * 6.0 : (P.z + w) * 9.5, f = abs(fract(s) - 0.5) * 2.0;
    float brk = cN(vec3(floor(s) * 3.1, P.y * 5.0, sign(P.x) * 4.0));
    float th = (0.42 - 0.26 * vK.y) * smoothstep(0.12, 0.42, brk + 0.12) * (lg ? 0.75 : 1.0) * smoothstep(0.0, 0.3, abs(leg - 0.5) + 0.12);
    cc = mix(cc, C, smoothstep(th + 0.1, th - 0.1, f + jag * 0.5) * (1.0 - vK.y * 0.35) * (1.0 - vK.z));
  } else if (pat == 2) {
    float w = cN(P * vec3(2.0, 2.2, 2.0) + 3.0) * 0.12, leg = smoothstep(-0.2, -0.36, P.y), rump = smoothstep(-0.25, -0.6, P.z) * smoothstep(-0.45, 0.1, P.y);
    float s = (vK.y > 0.5 ? ax * 15.0 + (P.y + P.z) * 6.5 : leg > 0.5 ? P.y * 13.0 : mix(P.z, P.z * 0.55 - P.y * 0.75, rump) * 7.5) + w * 7.0, f = abs(fract(s) - 0.5) * 2.0;
    float under = smoothstep(-0.55, -0.95, cN0.y) * (1.0 - leg) * (1.0 - vK.y);
    cc = mix(cc, C, smoothstep(0.56, 0.44, f + under * 0.8) * (1.0 - vK.z));
  } else if (pat == 3) {
    vec3 v = cV(P * vec3(13.0, 13.0, 11.0)); float leg = smoothstep(-0.2, -0.4, P.y);
    float ring = smoothstep(0.16, 0.22, v.x) * smoothstep(0.5, 0.42, v.x + (cN(P * 40.0) - 0.5) * 0.16) * smoothstep(0.32, 0.42, cN(P * 26.0 + 4.0));
    float dot1 = smoothstep(0.31, 0.24, v.x);
    float solid = max(leg, max(smoothstep(0.45, 0.6, P.z), vK.y * 0.7));
    cc = mix(cc, A * 0.72, smoothstep(0.34, 0.24, v.x) * (1.0 - solid) * 0.8);
    cc = mix(cc, C, mix(ring, dot1, solid) * (1.0 - vK.y * 0.75));
  } else if (pat == 4) {
    vec3 v = cV(P * mix(vec3(6.0), vec3(9.0), smoothstep(0.6, 1.3, P.y))); float e = v.y - v.x, leg = smoothstep(-0.55, -1.0, P.y);
    cc = mix(cc, C * (0.82 + v.z * 0.4), smoothstep(0.09, 0.16, e + jag * 0.1) * (1.0 - leg) * (1.0 - vK.y));
  } else if (pat == 5) {
    vec3 v = cV(P * vec3(16.0, 16.0, 13.5)); cc = mix(cc, uPal[9].rgb, smoothstep(0.37, 0.28, v.x + v.z * 0.06) * smoothstep(-0.3, -0.1, P.y) * (1.0 - vK.y) * smoothstep(0.52, 0.36, P.z) * 0.92);
    cc *= 1.0 - 0.45 * smoothstep(0.035, 0.0, ax) * smoothstep(0.1, 0.2, P.y) * step(P.z, 0.5);
  } else if (pat == 6) {
    vec3 v = cV(P * 11.0); cc = mix(cc, C, smoothstep(0.44, 0.32, v.x + v.z * 0.12 + jag * 0.2) * (1.0 - vK.y * 0.7) * 0.85);
  }
  float amt = 1.0;
  if (pat == 8) {
    // a fleece: tight curls
    vec3 wp = P * 52.0 + (cN(P * 23.0) - 0.5) * 2.2; vec3 v = cV(wp); float cu = 1.0 - v.x;
    cBumpH = cu * 0.0036 * cNear; cc *= mix(1.0, 0.84 + 0.2 * smoothstep(0.15, 0.7, cu), cNear) * (0.86 + 0.28 * big); amt = 0.2;
  } else if (pat == 9) {
    // bare hide: a net of fine creases, dusty on top
    vec3 hp = P + (vec3(cN(P * 6.0), cN(P * 6.0 + 5.0), cN(P * 6.0 + 9.0)) - 0.5) * 0.14;
    vec3 v = cV(hp * vec3(15.0, 27.0, 15.0)), v2 = cV(hp * vec3(52.0, 66.0, 52.0)); float e = smoothstep(0.0, 0.3, v.y - v.x), e2 = smoothstep(0.0, 0.35, v2.y - v2.x), fold = 0.5 + 0.5 * sin(hp.y * 46.0 + cN(hp * 4.0) * 9.0);
    cBumpH = (e * 0.0022 + e2 * 0.0008 + fold * 0.0016) * cNear; cc *= mix(1.0, 0.9 + 0.09 * e + 0.05 * e2 - 0.03, cNear) * (0.84 + 0.32 * big); amt = 0.0; cSkin = 1.0;
  } else if (pat == 10) {
    vec3 g = P * vec3(26.0, 26.0, 30.0); vec2 u = vec2(g.z, abs(g.x) * cA.y + g.y * (1.0 - cA.y)); u.x += 0.5 * mod(floor(u.y), 2.0); vec2 f = abs(fract(u) - 0.5) * 2.0; float e = max(f.x, f.y);
    cBumpH = (1.0 - smoothstep(0.55, 1.0, e)) * 0.004 * cNear; cc *= mix(1.0, 1.08 - 0.4 * smoothstep(0.6, 1.0, e), 0.3 + 0.7 * cNear) * (0.8 + 0.4 * big); amt = 0.0; cSkin = 1.0;
  } else if (pat == 11) {
    // feathers, in overlapping rows
    vec2 u = vec2(P.z * -27.0, (cA.x > cA.y ? P.y : P.x) * 38.0); float row = floor(u.x); vec2 f = vec2(fract(u.x), fract(u.y + 0.5 * mod(row, 2.0)) - 0.5); float e = f.x - 0.55 + 1.7 * f.y * f.y;
    float lip = smoothstep(0.12, 0.0, abs(e)); cBumpH = -lip * 0.0016 * cNear; cc *= 1.0 - 0.13 * lip * cNear + 0.16 * (cH(vec3(row, floor(u.y + 0.5 * mod(row, 2.0)), 3.0)) - 0.5); amt = 0.5;
  }
  // broad, soft patches of lighter and darker hair; the streaks themselves
  cc *= 1.0 + ((big - 0.5) * 0.2 + (h.g - 0.5) * 0.22 + hv * 0.85 * (0.35 + 0.65 * cNear)) * amt;
  cBumpH += hv * 0.0035 * amt * uFz.y * cNear;
  // darker along the back, paler underneath, as on most animals
  cc *= mix(1.1, 0.93, smoothstep(-0.8, 0.9, cN0.y));
  float kf = smoothstep(0.25, 0.75, vK.x); cc = mix(vCol.rgb, cc, kf); cBumpH *= kf; // (a soft edge where the coat gives way to a bare nose)
}
cc *= 0.35 + 0.65 * vK.w;
diffuseColor.rgb = cc;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vCol.a;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vK.x > 0.5) normal = cBump(normal, -vViewPosition, cBumpH);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (vK.x > 0.5) { float rim = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 2.6) * uFz.x;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * 0.45;
  #if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI * (rim * 0.35 + 0.12 * uFz.x * max(0.0, 0.5 + 0.5 * dot(normal, directionalLights[0].direction)));
  #endif
}`);
  };
  m.customProgramCacheKey = () => 'coat1';
  cache.set(key, m);
  return m;
}
