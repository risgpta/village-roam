// The camera: everything done to the picture after the scene is drawn.
//
//   scene (multisampled) ─┬─ sunlight shafts, marched through the sun's shadow map at a quarter of the size
//                         ├─ which way everything near is streaking past, at half size (only when driving)
//                         ├─ the glow of bright things
//                         └─ ONE last pass at full size: heat shimmer, motion blur, shafts, glow, tone, colour grade
//
// The last pass does in one go what used to be four full-size ones (each of them into a multisampled target), so the
// effects here are mostly paid for by what that saves. An effect that isn't in use has none of its passes run.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WX } from './weatherfx.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixn = (a, b, t) => a + (b - a) * t;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// (a single bad pixel — a degenerate normal, a blown-out highlight — would otherwise smear through the glow into a
// big black rectangle)
const SCRUB = /* glsl */ `
  vec3 scrub(vec3 c) { if (any(isnan(c)) || any(isinf(c))) return vec3(0.0); return clamp(c, 0.0, 60.0); }`;
// how far off a pixel is (metres straight ahead), from the depth buffer
const DEPTH = /* glsl */ `
  uniform highp sampler2D tDepth; uniform vec2 uNF;
  float zAt(ivec2 p) { return uNF.x * uNF.y / (uNF.y - texelFetch(tDepth, p, 0).r * (uNF.y - uNF.x)); }`;
const NOISE = /* glsl */ `
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;
const mat = (name, uniforms, fragmentShader, more = {}) => new THREE.ShaderMaterial({ name, uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...more });

// ---------------- the glow: three's own, but reading the scene as it is and handing its glow on to the last pass ----
class Glow extends UnrealBloomPass {
  constructor(...a) {
    super(...a);
    this.materialHighPassFilter.fragmentShader = this.materialHighPassFilter.fragmentShader
      .replace('void main() {', `${SCRUB}\nvoid main() {`)
      .replace(/vec4 texel = texture2D\( tDiffuse, vUv \);/, 'vec4 texel = vec4( scrub( texture2D( tDiffuse, vUv ).rgb ), 1.0 );');
  }
  get texture() { return this.renderTargetsHorizontal[0].texture; }
  make(renderer, source) {
    const q = this.fsQuad, H = this.renderTargetsHorizontal, V = this.renderTargetsVertical;
    const draw = (m, to) => { q.material = m; renderer.setRenderTarget(to); q.render(renderer); };
    this.highPassUniforms.tDiffuse.value = source;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    draw(this.materialHighPassFilter, this.renderTargetBright);
    let from = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i], u = m.uniforms;
      u.colorTexture.value = from.texture; u.direction.value = UnrealBloomPass.BlurDirectionX; draw(m, H[i]);
      u.colorTexture.value = H[i].texture; u.direction.value = UnrealBloomPass.BlurDirectionY; draw(m, V[i]);
      from = V[i];
    }
    const u = this.compositeMaterial.uniforms;
    u.bloomStrength.value = this.strength; u.bloomRadius.value = this.radius; u.bloomTintColors.value = this.bloomTintColors;
    draw(this.compositeMaterial, H[0]);
  }
}

// ---------------- shafts of sunlight ----------------
// Along each line of sight, how much of the air is in the sun: read from the sun's own shadow map, whatever its size
// and wherever it sits this frame. It fades out before the map's edges and with distance, so the map never shows.
const shaftMat = () => mat('Shafts', {
  tDepth: { value: null }, uNF: { value: new THREE.Vector2() }, tShadow: { value: null }, uToShadow: { value: new THREE.Matrix4() },
  uTan: { value: new THREE.Vector2() }, uSunV: { value: new THREE.Vector3() }, uUpV: { value: new THREE.Vector3() }, uH0: { value: 0 },
  uMax: { value: 80 }, uSteps: { value: 20 }, uFull: { value: new THREE.Vector2() }, uThin: { value: 14 }, uBias: { value: 0.0008 },
}, /* glsl */ `
  #include <packing>
  varying vec2 vUv; uniform sampler2D tShadow; uniform mat4 uToShadow; uniform vec2 uTan, uFull; uniform vec3 uSunV, uUpV;
  uniform float uH0, uMax, uThin, uBias; uniform int uSteps;
  ${DEPTH}
  float shadowDepth(vec2 p) {
    #ifdef VSM
      return unpackRGBATo2Half(texture2D(tShadow, p)).x;
    #else
      return unpackRGBAToDepth(texture2D(tShadow, p));
    #endif
  }
  void main() {
    float z = min(zAt(ivec2(vUv * uFull)), uMax);
    vec3 ray = vec3((vUv * 2.0 - 1.0) * uTan, -1.0);
    // the stretch of it inside the shadowed box
    vec3 a = (uToShadow * vec4(0.0, 0.0, 0.0, 1.0)).xyz, b = (uToShadow * vec4(ray, 0.0)).xyz;
    b += vec3(1e-7) * (step(vec3(0.0), b) * 2.0 - 1.0);
    vec3 t1 = -a / b, t2 = (1.0 - a) / b, lo = min(t1, t2), hi = max(t1, t2);
    float z0 = max(max(lo.x, lo.y), max(lo.z, 0.0)), z1 = min(min(hi.x, hi.y), min(hi.z, z));
    float sum = 0.0, all = 0.0;
    if (z1 > z0) {
      // each pixel of every 4 × 4 starts its steps a sixteenth further along; the blur after puts them together again
      ivec2 q = ivec2(gl_FragCoord.xy) & 3;
      int B = ((q.x ^ q.y) & 1) * 8 + (q.y & 1) * 4 + (((q.x ^ q.y) >> 1) & 1) * 2 + ((q.y >> 1) & 1);
      float n = float(uSteps), dz = (z1 - z0) / n, t = z0 + dz * (float(B) + 0.5) / 16.0, up = dot(ray, uUpV);
      for (int i = 0; i < uSteps; i++, t += dz) {
        vec3 s = a + b * t;
        vec2 e = min(s.xy, 1.0 - s.xy);
        float k = smoothstep(0.0, 0.14, min(e.x, e.y)) * exp(-t * 0.016) * (1.0 - smoothstep(uMax * 0.6, uMax, t)) * exp(-max(uH0 + up * t, 0.0) / uThin);
        sum += k * step(s.z - uBias, shadowDepth(s.xy)); all += k;
      }
      dz *= length(ray) / 40.0; sum *= dz; all *= dz;
    }
    // brightest looking toward the sun, with a little from every side
    float c = dot(normalize(ray), uSunV), g = 0.62, hg = (1.0 - g) * (1.0 - g) / (1.0 + g * g - 2.0 * g * c);
    gl_FragColor = vec4(sum * (0.1 + 0.9 * hg * sqrt(hg)), z, all - sum, all);
  }`);
const shaftBlurMat = () => mat('ShaftBlur', { tIn: { value: null } }, /* glsl */ `
  uniform sampler2D tIn;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tIn, 0) - 1;
    vec2 c = texelFetch(tIn, p, 0).rg;
    float sum = 0.0, w = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 s = texelFetch(tIn, clamp(p + ivec2(x, y), ivec2(0), top), 0).rg;
      float k = (abs(x) == 2 ? 1.0 : 2.0) * (abs(y) == 2 ? 1.0 : 2.0) / (1.0 + 60.0 * abs(s.g - c.g) / c.g);
      sum += s.r * k; w += k;
    }
    gl_FragColor = vec4(sum / w, c.g, 0.0, 1.0);
  }`);

// How much shade there is about, over a wide stretch of the picture: sunlight is only seen as shafts where something
// breaks it up. Out in the open it would just be a pale veil over everything, so there it's kept to a breath of haze.
const shadeMat = () => mat('Shade', { tIn: { value: null }, uWide: { value: 0 } }, /* glsl */ `
  uniform sampler2D tIn; uniform bool uWide; varying vec2 vUv;
  void main() {
    vec2 a = vec2(0.0);
    if (uWide) { // (evened out over the squares round about)
      ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tIn, 0) - 1; float w = 0.0;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { float k = exp(-float(x * x + y * y) * 0.16); a += texelFetch(tIn, clamp(p + ivec2(x, y), ivec2(0), top), 0).rg * k; w += k; }
      gl_FragColor = vec4(a / w, 0.0, 1.0);
      return;
    }
    vec2 cell = fwidth(vUv);
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) a += texture2D(tIn, vUv + ((vec2(x, y) + 0.5) / 8.0 - 0.5) * cell).ba;
    gl_FragColor = vec4(a / 64.0, 0.0, 1.0);
  }`);

// ---------------- motion blur ----------------
// Worked out from how fast things really move, not from how the picture changed: the air rushing past is the speed
// of what the boy is riding, so turning the view, a jump cut or a change of camera never blurs anything, and it is
// the same at any frame rate. His own ride (everything inside its box) stands still in the picture; other vehicles
// near by have boxes with speeds of their own. (His own box is cut into slices from the wheels up, each as wide as the
// ride is there: under a wing, or beside a wheel, the grass goes by like the rest.)
const MOVERS = 8, TILE = 14, SLICES = 12;
const MOTION = /* glsl */ `
  uniform mat4 uMine; uniform vec3 uPast; uniform vec2 uProj; uniform float uCap; uniform vec4 uMineAs[${SLICES}];
  uniform int uMovers; uniform mat4 uBox[${MOVERS}]; uniform vec3 uGo[${MOVERS}];
  bool mine(vec3 P) {
    vec3 q = (uMine * vec4(P, 1.0)).xyz;
    if (any(greaterThan(abs(q), vec3(1.0)))) return false;
    vec4 r = uMineAs[int(min((q.y * 0.5 + 0.5) * ${SLICES}.0, ${SLICES - 1}.0))];
    return q.x > r.x && q.z > r.y && q.x < r.z && q.z < r.w;
  }
  vec2 onScreen(vec3 P) { return P.xy * uProj / max(-P.z, 0.12); }
  // half the streak, in pixels
  vec2 streak(vec3 P) {
    vec3 d = uPast;
    for (int i = 0; i < uMovers; i++) if (all(lessThan(abs((uBox[i] * vec4(P, 1.0)).xyz), vec3(1.0)))) { d = uGo[i]; break; }
    vec2 v = (onScreen(P + d) - onScreen(P - d)) * 0.5;
    float l = length(v);
    return l > uCap ? v * (uCap / l) : v;
  }`;
const motionUniforms = () => ({
  tDepth: { value: null }, uNF: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2() }, uFull: { value: new THREE.Vector2() },
  uMine: { value: new THREE.Matrix4() }, uMineAt: { value: new THREE.Vector4() }, uMineAs: { value: Array.from({ length: SLICES }, () => new THREE.Vector4()) }, uPast: { value: new THREE.Vector3() }, uProj: { value: new THREE.Vector2() }, uCap: { value: 30 }, uMovers: { value: 0 },
  uBox: { value: Array.from({ length: MOVERS }, () => new THREE.Matrix4()) }, uGo: { value: Array.from({ length: MOVERS }, () => new THREE.Vector3()) },
});
const streakMat = (U) => mat('Streaks', U, /* glsl */ `
  varying vec2 vUv; uniform vec2 uTan, uFull; uniform vec4 uMineAt;
  ${DEPTH}${MOTION}
  vec3 eye(ivec2 p, float z) { return vec3(((vec2(p) + 0.5) / uFull * 2.0 - 1.0) * uTan, -1.0) * z; }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy) * 2, top = ivec2(uFull) - 1;
    float z = zAt(min(p, top)), m = 0.0;
    vec3 P = eye(p, z);
    // his own ride, and a pixel or two round it: nothing there is ever streaked out over the road
    if (vUv.x > uMineAt.x && vUv.y > uMineAt.y && vUv.x < uMineAt.z && vUv.y < uMineAt.w)
      for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { ivec2 q = clamp(p + ivec2(x, y), ivec2(0), top); if (mine(eye(q, zAt(q)))) m = 1.0; }
    gl_FragColor = vec4(m > 0.5 ? vec2(0.0) : streak(P), min(z, 9000.0), m);
  }`);
const tileMat = () => mat('StreakTiles', { tVel: { value: null } }, /* glsl */ `
  uniform sampler2D tVel;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy) * ${TILE}, top = textureSize(tVel, 0) - 1;
    vec2 best = vec2(0.0); float m = 0.0;
    for (int y = 0; y < ${TILE}; y += 1) for (int x = 0; x < ${TILE}; x += 1) { vec2 v = texelFetch(tVel, min(p + ivec2(x, y), top), 0).rg; float l = dot(v, v); if (l > m) { m = l; best = v; } }
    gl_FragColor = vec4(best, 0.0, 1.0);
  }`);
const tileNearMat = () => mat('StreakNear', { tVel: { value: null } }, /* glsl */ `
  uniform sampler2D tVel;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tVel, 0) - 1;
    vec2 best = vec2(0.0); float m = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 v = texelFetch(tVel, clamp(p + ivec2(x, y), ivec2(0), top), 0).rg; float l = dot(v, v); if (l > m) { m = l; best = v; } }
    gl_FragColor = vec4(best, 0.0, 1.0);
  }`);

// ---------------- the last pass ----------------
const lastMat = (motion) => mat('Picture', {
  ...motion,
  tScene: { value: null }, tGlow: { value: null }, tShafts: { value: null }, tShade: { value: null }, tVel: { value: null }, tTile: { value: null },
  uGlow: { value: 0 }, uShafts: { value: new THREE.Color(0) }, uShaftSize: { value: new THREE.Vector2(1, 1) }, uTaps: { value: 0 },
  uTime: { value: 0 }, uHeat: { value: 0 }, uHorizon: { value: 0.5 }, toneMappingExposure: { value: 1 },
  uWhite: { value: new THREE.Vector3(1, 1, 1) }, uShade: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3() },
  uContrast: { value: 1 }, uSat: { value: 1 }, uVignette: { value: 0.1 }, uToe: { value: 0 },
}, /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tScene, tGlow, tShafts, tShade, tVel, tTile;
  uniform vec2 uFull, uTan, uShaftSize; uniform vec3 uShafts, uWhite, uShade, uLight; uniform int uTaps;
  uniform float uGlow, uTime, uHeat, uHorizon, uContrast, uSat, uVignette, uToe;
  uniform float toneMappingExposure;
  ${SCRUB}${NOISE}${DEPTH}${MOTION}
  // (three's own film curve: the picture's brightness and colours are as they were before the grade)
  vec3 RRTAndODTFit(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
  vec3 film(vec3 color) {
    const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    return clamp(O * RRTAndODTFit(I * (color * toneMappingExposure / 0.6)), 0.0, 1.0);
  }
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }

  bool mineAt(ivec2 p) { p = clamp(p, ivec2(0), ivec2(uFull) - 1); return mine(vec3(((vec2(p) + 0.5) / uFull * 2.0 - 1.0) * uTan, -1.0) * zAt(p)); }
  // the picture gathered along the streak: what's behind is only streaked by its own speed, what's in front of it
  // streaks out over it, and nothing of the boy's own ride is ever picked up
  vec3 streaked(vec2 uv, vec3 c0) {
    float j = ign(gl_FragCoord.xy);
    vec2 v = texture2D(tTile, uv + (vec2(j, ign(gl_FragCoord.yx + 17.0)) - 0.5) * 0.5 / vec2(textureSize(tTile, 0))).rg;
    float lv = length(v);
    if (lv < 0.6) return c0;
    ivec2 p = ivec2(uv * uFull);
    float keep = 0.0;
    if (texture2D(tVel, uv).w > 0.5) {
      // (his ride itself, and half of the pixel round it, which its smooth edge is mixed into)
      if (mineAt(p)) return c0;
      if (mineAt(p + ivec2(1, 0)) || mineAt(p - ivec2(1, 0)) || mineAt(p + ivec2(0, 1)) || mineAt(p - ivec2(0, 1))) keep = 0.5;
    }
    float zx = zAt(p);
    vec2 X = streak(vec3((uv * 2.0 - 1.0) * uTan, -1.0) * zx);
    float lx = max(length(X), 0.5), soft = 1.0 / (0.04 * zx + 0.05), w = 1.0;
    bool own = lx > 0.35 * lv;
    // (a still thing just past the smooth edge of a streaking one has some of its colour in it: take the next one out)
    if (!own) for (int i = 0; i < 4; i++) {
      ivec2 o = i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1), q = clamp(p - o * 2, ivec2(0), ivec2(uFull) - 1);
      if (zAt(p + o) < zx * 0.7 && zAt(q) > zx * 0.7) { c0 = scrub(texelFetch(tScene, q, 0).rgb); break; }
    }
    vec3 sum = c0;
    int taps = min(uTaps, 3 + int(lv * 0.8)); // (a short streak needs only a few)
    for (int i = 0; i < taps; i++) {
      float t = (float(i) + 0.25 + 0.5 * j) / float(taps) * 2.0 - 1.0;
      // (every other step along this pixel's own way, the rest along the strongest near it)
      vec2 d = (own && (i & 1) == 0 ? X : v) * t, q = uv + d / uFull;
      if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
      vec4 Y = texture2D(tVel, q);
      if (Y.w > 0.5) continue;
      // for this moment of the streak: something passing in front, or what's seen once this has moved on — or else
      // this pixel as it is
      float dist = length(d), ly = max(length(Y.xy), 0.5);
      float a = max(clamp(1.0 - (Y.z - zx) * soft, 0.0, 1.0) * (1.0 - smoothstep(0.85 * ly, 1.1 * ly, dist)),
        clamp(1.0 - (zx - Y.z) * soft, 0.0, 1.0) * (1.0 - smoothstep(0.85 * lx, 1.1 * lx, dist)));
      sum += a > 0.0 ? mix(c0, scrub(texture2D(tScene, q).rgb), a) : c0; w += 1.0;
    }
    return mix(sum / w, c0, keep);
  }
  // the shafts brought up to full size without bleeding round the edges of things
  float shaftsAt(vec2 uv) {
    vec2 q = uv * uShaftSize - 0.5, f = fract(q); ivec2 b = ivec2(floor(q)), top = ivec2(uShaftSize) - 1;
    float z = min(zAt(ivec2(uv * uFull)), 80.0), s = 0.0, w = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1);
      vec2 t = texelFetch(tShafts, clamp(b + o, ivec2(0), top), 0).rg;
      float k = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.02;
      k /= 0.02 + abs(t.g - z) / z;
      s += t.r * k; w += k;
    }
    vec2 about = texture2D(tShade, uv).rg;
    return s / w * mix(0.22, 1.0, smoothstep(0.03, 0.42, about.x / max(about.y, 0.02)));
  }

  // the grade, on the finished picture (0–1, as the eye sees it)
  vec3 grade(vec3 c) {
    float l = dot(c, vec3(0.2627, 0.678, 0.0593));
    // blue-grey in the shade, warmth in the light; the shade is lifted a touch, so nothing ever goes black
    float sh = (1.0 - l) * (1.0 - l), hi = l * l * (1.0 - l) * 4.0;
    c += c * uToe * exp(-c * 9.0) + uShade * sh + uLight * hi;
    // a little contrast round a low middle (so the picture isn't darkened), easing off into both ends
    vec3 k = clamp(c, 0.0, 1.0);
    vec3 lo = 0.38 * pow(k / 0.38, vec3(uContrast)), up = 1.0 - 0.62 * pow((1.0 - k) / 0.62, vec3(uContrast));
    c = mix(lo, up, step(vec3(0.38), k));
    // richer where it's pale, left alone where it's already strong — and leaves hardly at all
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), s = (mx - mn) / max(mx, 0.001);
    float leaf = clamp((c.g - max(c.r, c.b)) * 6.0, 0.0, 1.0);
    float a = 1.0 + (uSat - 1.0) * (1.0 - s) * (uSat > 1.0 ? 1.0 - 0.7 * leaf : 1.0);
    return mix(vec3(dot(c, vec3(0.2627, 0.678, 0.0593))), c, a);
  }

  void main() {
    vec2 uv = vUv;
    if (uHeat > 0.001) {
      // the heatwave's shimmer over the far land (see weatherfx.js)
      float dy = uv.y - uHorizon;
      float k = smoothstep(-0.32, -0.02, dy) * (1.0 - smoothstep(0.0, 0.06, dy)) * uHeat;
      vec2 q = vec2(uv.x * 38.0, uv.y * 90.0 - uTime * 2.6);
      uv.x += (n(q) + 0.5 * n(q * 2.1 + 7.0) - 0.75) * 0.0036 * k;
      uv.y += (n(q * 1.3 + 3.0) - 0.5) * 0.0028 * k;
    }
    vec3 c = scrub(texture2D(tScene, uv).rgb);
    if (uTaps > 0) c = streaked(uv, c);
    if (uShafts.r > 0.0) c += uShafts * shaftsAt(uv);
    if (uGlow > 0.0) c += texture2D(tGlow, uv).rgb;
    if (uHeat > 0.001) {
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, mix(c * vec3(1.06, 1.0, 0.9), vec3(l) * vec3(1.08, 1.02, 0.92), 0.18), uHeat * 0.8);
    }
    c *= uWhite * (1.0 - uVignette * smoothstep(0.25, 0.85, length((vUv - 0.5) * vec2(1.1, 1.0))));
    c = film(c);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    c = grade(c);
    // a grain finer than one step of brightness: no bands in a clear sky or the fog
    c += (ign(gl_FragCoord.xy) + ign(gl_FragCoord.yx + 41.0) - 1.0) / 255.0;
    gl_FragColor = vec4(c, 1.0);
  }`);

// how the grade leans, for each kind of light: the white balance, what's added to the shade and to the light, contrast,
// colour, how much the corners fall off, and how far the deepest shade is opened up
const G = (white, shade, light, contrast, sat, vignette, toe) => ({ white, shade, light, contrast, sat, vignette, toe });
const GRADES = {
  day: G([1.02, 1.0, 0.975], [0.004, 0.012, 0.024], [0.012, 0.004, -0.008], 1.09, 1.1, 0.14, 0.85),
  low: G([1.035, 1.0, 0.945], [0.006, 0.013, 0.03], [0.024, 0.008, -0.014], 1.08, 1.1, 0.18, 0.85),
  night: G([1.0, 1.0, 1.0], [0.003, 0.007, 0.017], [0.012, 0.005, -0.006], 1.03, 1.05, 0.14, 0.3),
  wet: G([1.0, 1.0, 1.0], [0.004, 0.012, 0.02], [0.004, 0.004, 0.002], 1.07, 1.08, 0.16, 0.7),
  fog: G([1.012, 1.0, 0.985], [0.003, 0.008, 0.014], [0.006, 0.003, -0.002], 1.05, 1.06, 0.1, 0.5),
  heat: G([1.02, 1.0, 0.98], [0.005, 0.01, 0.018], [0.012, 0.005, -0.008], 1.1, 1.12, 0.12, 0.5),
  snow: G([1.07, 1.07, 1.07], [0.004, 0.008, 0.014], [0.0, 0.0, 0.0], 1.06, 1.05, 0.08, 0.4),
};
const newGrade = () => ({ white: [0, 0, 0], shade: [0, 0, 0], light: [0, 0, 0], contrast: 0, sat: 0, vignette: 0, toe: 0 });
function toward(o, g, t) {
  if (t <= 0) return;
  for (const k of ['white', 'shade', 'light']) for (let i = 0; i < 3; i++) o[k][i] = mixn(o[k][i], g[k][i], t);
  for (const k of ['contrast', 'sat', 'vignette', 'toe']) o[k] = mixn(o[k], g[k], t);
}

const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _b = new THREE.Box3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Post {
  constructor(renderer, scene, camera, sun) {
    Object.assign(this, { renderer, scene, camera, sun });
    this.pr = renderer.getPixelRatio();
    this.size = renderer.getSize(new THREE.Vector2());
    const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    // the scene's own target: the only multisampled one, with its depth to be read
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.rt.texture.name = 'Post.scene';
    this.depth = new THREE.DepthTexture(1, 1);
    this.rt.depthTexture = this.depth;
    this.rtShaft = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, half));
    this.rtShade = [0, 1].map(() => new THREE.WebGLRenderTarget(24, 15, { ...half, format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    this.rtVel = new THREE.WebGLRenderTarget(1, 1, half);
    this.rtTile = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { ...half, format: THREE.RGFormat }));
    this.bloom = new Glow(this.size.clone(), 0.28, 0.55, 0.92);
    this.heat = { enabled: false, uniforms: { uTime: { value: 0 }, uHorizon: { value: 0.5 } } };
    const M = this.motionU = motionUniforms();
    this.mShaft = shaftMat(); this.mShaftBlur = shaftBlurMat(); this.mShade = shadeMat(); this.mVel = streakMat(M); this.mTile = tileMat(); this.mTileNear = tileNearMat(); this.mLast = lastMat(M);
    this.quad = new FullScreenQuad(this.mLast);
    // what this quality allows, and what's wanted right now
    this.level = { shafts: 20, taps: 12 };
    this.grade = newGrade(); this.shafts = 0; this.shaftHeight = 14; this.ground = 0; this.blurOn = true;
    this.go = { v: new THREE.Vector3(), at: new THREE.Vector3(), fresh: true, k: 0, frame: null, box: null, movers: 0 };
    this.used = { shafts: false, blur: false };
    this.sized = '';
    this.setSize(this.size.x, this.size.y);
  }
  // (what the scene is drawn into: every shader is made for this kind of target)
  get readBuffer() { return this.rt; }
  setPixelRatio(pr) { this.pr = pr; this.setSize(this.size.x, this.size.y); }
  setSize(w, h) {
    this.size.set(w, h);
    const W = Math.max(2, Math.floor(w * this.pr)), H = Math.max(2, Math.floor(h * this.pr)), key = W + 'x' + H;
    if (key === this.sized) return;
    this.sized = key;
    this.rt.setSize(W, H);
    this.bloom.setSize(W, H);
    const s = 4, sw = Math.ceil(W / s), sh = Math.ceil(H / s), vw = Math.ceil(W / 2), vh = Math.ceil(H / 2);
    for (const r of this.rtShaft) r.setSize(sw, sh);
    this.rtVel.setSize(vw, vh);
    for (const r of this.rtTile) r.setSize(Math.ceil(vw / TILE), Math.ceil(vh / TILE));
    this.motionU.uFull.value.set(W, H); this.mShaft.uniforms.uFull.value.set(W, H);
    this.mLast.uniforms.uShaftSize.value.set(sw, sh);
  }
  // samples: multisampling; shafts: steps along each line of sight (0: none); taps: how finely a streak is drawn (0: none)
  setQuality({ samples, shafts = 0, taps = 0 }) {
    this.level = { shafts, taps };
    const depth = shafts || taps ? this.depth : null;
    if (this.rt.samples !== samples || this.rt.depthTexture !== depth) { this.rt.dispose(); this.rt.samples = samples; this.rt.depthTexture = depth; }
  }
  // the shaders of the passes that aren't always on, made ahead so the first shaft or streak never stalls a frame
  warm() {
    const r = this.renderer, was = r.getRenderTarget(), group = new THREE.Scene(), geo = new THREE.PlaneGeometry(2, 2);
    for (const m of [this.mShaft, this.mShaftBlur, this.mShade, this.mVel, this.mTile, this.mTileNear]) group.add(new THREE.Mesh(geo, m));
    r.setRenderTarget(this.rtVel);
    const a = r.compileAsync(group, this.camera);
    r.setRenderTarget(null);
    const last = new THREE.Scene(); last.add(new THREE.Mesh(geo, this.mLast));
    const b = r.compileAsync(last, this.camera);
    r.setRenderTarget(was);
    return Promise.all([a, b]).then(() => geo.dispose()).catch(() => {});
  }

  // ---- every frame: the light of the moment (p: see daycycle.js; k: how much daylight reaches here, in a tunnel;
  // ground: the height of the ground under the boy) ----
  setAtmo(p, k, ground) {
    const wet = Math.min(1, p.rain * 1.4 + smooth(0.7, 0.95, p.clouds) * 0.6), low = 1 - smooth(12, 30, p.sunElev), night = p.night ? 1 : smooth(0.55, 1, p.glow);
    const g = this.grade;
    toward(g, GRADES.day, 1); toward(g, GRADES.low, low * (1 - night));
    toward(g, GRADES.wet, wet * (1 - night)); toward(g, GRADES.heat, p.heat); toward(g, GRADES.fog, p.fogSky * (1 - p.snow)); toward(g, GRADES.snow, p.snow * (1 - night * 0.6));
    toward(g, GRADES.night, night * (p.night ? 1 : 0.8));
    const u = this.mLast.uniforms;
    u.uWhite.value.fromArray(g.white); u.uShade.value.fromArray(g.shade); u.uLight.value.fromArray(g.light);
    u.uContrast.value = g.contrast; u.uSat.value = g.sat; u.uVignette.value = g.vignette; u.uToe.value = g.toe;
    // the shafts: a low sun and haze make them; high noon only hints at them; rain, storm and thick cloud put them out
    const haze = smooth(0.004, 0.0135, p.fogD);
    let s = p.night ? (p.dark ? 0 : 0.4) : (0.2 + 0.8 * (1 - smooth(14, 42, p.sunElev))) * smooth(-0.5, 3, p.sunElev);
    s *= (1 + haze * 1.6) * (1 - smooth(0.55, 0.9, p.clouds)) * Math.max(0, 1 - p.rain * 1.6) * (1 - p.fogSky * 0.6) * k;
    this.shafts = s; this.shaftHeight = mixn(15, 9, haze); this.ground = ground;
  }

  // ---- every frame: how fast the boy is being carried along ----
  // at: where he is; frame: the thing carrying him (an Object3D, nothing in its box is streaked), or null on foot;
  // movers(post): calls post.addMover(…) for what else is moving near by
  setMotion(dt, at, frame, movers) {
    const g = this.go;
    if (!frame || !this.blurOn || !this.level.taps) { g.frame = null; g.k = 0; g.fresh = true; return; }
    if (g.frame !== frame) { g.frame = frame; g.fresh = true; g.box = boxOf(frame, this.motionU.uMineAs.value); }
    if (dt > 0.0005) {
      _v.set(at.x, at.y, at.z).sub(g.at).divideScalar(dt);
      // (a jump across the land isn't speed)
      if (g.fresh || _v.length() > 140) { g.v.set(0, 0, 0); g.k = 0; g.fresh = false; }
      else { g.v.lerp(_v, 1 - Math.exp(-dt * 9)); g.k = Math.min(1, g.k + dt * 3); }
      g.at.set(at.x, at.y, at.z);
    }
    const speed = g.v.length();
    g.time = SHUTTER * smooth(1.5, 17, speed) * g.k;
    g.list = speed * g.time > 0.004 ? movers : null;
  }
  addMover(matrix, box, vx, vz) {
    const g = this.go, U = this.motionU;
    if (g.movers >= MOVERS) return;
    const i = g.movers++;
    boxMatrix(matrix, box, U.uBox.value[i]).multiply(this.camera.matrixWorld);
    U.uGo.value[i].set(g.v.x - vx, 0, g.v.z - vz).multiplyScalar(g.time * 0.5).applyQuaternion(this.toView);
  }

  // where on the screen a box is, at most (0–1)
  screenBox(world, box, to) {
    to.set(1, 1, 0, 0);
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(world).applyMatrix4(this.camera.matrixWorldInverse);
      if (_v.z > -0.2) return to.set(0, 0, 1, 1); // (the camera is in it, or all but)
      _v.applyMatrix4(this.camera.projectionMatrix);
      to.set(Math.min(to.x, _v.x * 0.5 + 0.49), Math.min(to.y, _v.y * 0.5 + 0.49), Math.max(to.z, _v.x * 0.5 + 0.51), Math.max(to.w, _v.y * 0.5 + 0.51));
    }
    return to;
  }

  render() {
    const { renderer, camera, rt } = this, L = this.mLast.uniforms, U = this.motionU, W = U.uFull.value.x, H = U.uFull.value.y;
    // from high above the shadowed square would show as a patch of light on the land
    const sh = this.sun.shadow, above = camera.position.y - this.ground;
    const k = this.level.shafts && this.sun.castShadow ? this.shafts * (1 - smooth(22, 44, above)) : 0;
    const shafts = k > 0.01, blur = !!this.go.frame && !!this.go.list;
    this.used.shafts = shafts; this.used.blur = blur;
    rt.resolveDepthBuffer = !!rt.depthTexture && (shafts || blur);
    renderer.setRenderTarget(rt);
    renderer.render(this.scene, camera);

    const draw = (m, to) => { this.quad.material = m; renderer.setRenderTarget(to); this.quad.render(renderer); };
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2)), tx = ty * camera.aspect;
    U.uTan.value.set(tx, ty); U.uNF.value.set(camera.near, camera.far); U.tDepth.value = shafts || blur ? this.depth : null;
    this.toView = _q.copy(camera.quaternion).invert();

    if (shafts && sh.map) {
      const m = this.mShaft, u = m.uniforms, vsm = renderer.shadowMap.type === THREE.VSMShadowMap;
      if (vsm !== !!m.defines.VSM) { if (vsm) m.defines.VSM = ''; else delete m.defines.VSM; m.needsUpdate = true; }
      u.tDepth.value = this.depth; u.uNF.value.copy(U.uNF.value); u.uTan.value.copy(U.uTan.value);
      u.tShadow.value = sh.map.texture; u.uToShadow.value.multiplyMatrices(sh.matrix, camera.matrixWorld);
      u.uSunV.value.copy(this.sun.position).sub(this.sun.target.position).normalize().applyQuaternion(this.toView);
      u.uUpV.value.copy(UP).applyQuaternion(this.toView); u.uH0.value = above; u.uThin.value = this.shaftHeight; u.uSteps.value = this.level.shafts;
      draw(m, this.rtShaft[0]);
      this.mShaftBlur.uniforms.tIn.value = this.rtShaft[0].texture;
      draw(this.mShaftBlur, this.rtShaft[1]);
      const w = this.mShade.uniforms;
      w.tIn.value = this.rtShaft[0].texture; w.uWide.value = false; draw(this.mShade, this.rtShade[0]);
      w.tIn.value = this.rtShade[0].texture; w.uWide.value = true; draw(this.mShade, this.rtShade[1]);
      L.tShafts.value = this.rtShaft[1].texture; L.tShade.value = this.rtShade[1].texture;
      L.uShafts.value.copy(this.sun.color).multiplyScalar(k * SHAFTS * this.sun.intensity);
    } else L.uShafts.value.setRGB(0, 0, 0);

    if (blur) {
      const g = this.go;
      boxMatrix(g.frame.matrixWorld, g.box, U.uMine.value).multiply(camera.matrixWorld);
      this.screenBox(g.frame.matrixWorld, g.box, U.uMineAt.value);
      U.uPast.value.copy(g.v).multiplyScalar(g.time * 0.5).applyQuaternion(this.toView);
      U.uProj.value.set(W / 2 / tx, H / 2 / ty);
      U.uCap.value = Math.min(TILE * 2, H * 0.024);
      g.movers = 0; g.list(this);
      U.uMovers.value = g.movers;
      draw(this.mVel, this.rtVel);
      this.mTile.uniforms.tVel.value = this.rtVel.texture; draw(this.mTile, this.rtTile[0]);
      this.mTileNear.uniforms.tVel.value = this.rtTile[0].texture; draw(this.mTileNear, this.rtTile[1]);
      L.tVel.value = this.rtVel.texture; L.tTile.value = this.rtTile[1].texture;
    }
    L.uTaps.value = blur ? this.level.taps : 0;

    if (this.bloom.enabled) { this.bloom.make(renderer, rt.texture); L.tGlow.value = this.bloom.texture; }
    L.uGlow.value = this.bloom.enabled ? 1 : 0;
    L.uHeat.value = this.heat.enabled ? WX.uHeat.value : 0;
    L.uTime.value = this.heat.uniforms.uTime.value; L.uHorizon.value = this.heat.uniforms.uHorizon.value;
    L.toneMappingExposure.value = renderer.toneMappingExposure;
    L.tScene.value = rt.texture;
    draw(this.mLast, null);
  }
}
const SHUTTER = 1 / 62, SHAFTS = 0.3;

// The box round a vehicle and whoever is on it, in its own frame. slices: filled in with how wide it is at each height
// (x0, z0, x1, z1, as shares of the box from -1 to 1).
export function boxOf(root, slices = null) {
  root.updateWorldMatrix(true, true);
  const out = new THREE.Box3(new THREE.Vector3(-0.55, 0, -0.7), new THREE.Vector3(0.55, 1.9, 0.7)), parts = [];
  _m.copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry || !o.visible) return;
    const M = Array.isArray(o.material) ? o.material[0] : o.material;
    if (M?.transparent && !M.depthWrite) return; // (lamp glows, dust)
    const p = o.geometry.attributes.position;
    if (!o.geometry.boundingBox) { if (!p?.array?.length) return; o.geometry.computeBoundingBox(); }
    const to = new THREE.Matrix4().multiplyMatrices(_m, o.matrixWorld);
    _b.copy(o.geometry.boundingBox).applyMatrix4(to);
    if (_b.isEmpty() || !Number.isFinite(_b.min.x + _b.max.x) || _b.getSize(_s).length() > 40) return;
    out.union(_b); parts.push([o.geometry, to, _b.clone()]);
  });
  out.expandByScalar(0.06);
  out.min.y = Math.max(out.min.y, 0.05); // (not the road it stands on)
  if (slices) {
    const y0 = out.min.y, k = SLICES / (out.max.y - y0), at = Array.from({ length: SLICES }, () => [Infinity, Infinity, -Infinity, -Infinity]);
    const fill = (b) => {
      for (let i = Math.max(0, Math.floor((b.min.y - 0.05 - y0) * k)), e = Math.min(SLICES - 1, Math.floor((b.max.y + 0.05 - y0) * k)); i <= e; i++) {
        const a = at[i]; a[0] = Math.min(a[0], b.min.x); a[1] = Math.min(a[1], b.min.z); a[2] = Math.max(a[2], b.max.x); a[3] = Math.max(a[3], b.max.z);
      }
    };
    fill(new THREE.Box3(new THREE.Vector3(-0.4, 0, -0.5), new THREE.Vector3(0.4, 1.9, 0.5))); // (the boy)
    for (const [geo, to, b] of parts) {
      const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count;
      if ((b.max.y - b.min.y) * k < 1 || !p.array?.length || (ix && !ix.array.length)) { fill(b); continue; }
      for (let i = 0; i + 2 < n; i += 3) {
        _b.makeEmpty();
        for (let j = i; j < i + 3; j++) _b.expandByPoint(_v.fromBufferAttribute(p, ix ? ix.getX(j) : j).applyMatrix4(to));
        fill(_b);
      }
    }
    const c = out.getCenter(new THREE.Vector3()), h = out.getSize(new THREE.Vector3()).multiplyScalar(0.5), m = 0.07;
    at.forEach((a, i) => slices[i].set((a[0] - m - c.x) / h.x, (a[1] - m - c.z) / h.z, (a[2] + m - c.x) / h.x, (a[3] + m - c.z) / h.z));
  }
  return out;
}
// the world → that box, as a cube from -1 to 1
const _mw = new THREE.Matrix4();
function boxMatrix(world, box, to) {
  box.getCenter(_v); box.getSize(_s).multiplyScalar(0.5);
  _mw.compose(_v, _q0, _s);
  return to.multiplyMatrices(world, _mw).invert();
}
const _q0 = new THREE.Quaternion();
