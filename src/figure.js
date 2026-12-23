// The people's bodies. Each kind of person — how they're dressed, a man, a woman, a child or someone old — is one
// skinned mesh sculpted from soft volumes (sculpt.js): shoulders that run into the neck, arms that bend at the elbow
// without a joint showing, cloth that hangs off the shoulders and goes with the thighs when they walk or sit. A
// kind is put together from pieces (a shirt, a dhoti, a pair of hands, a face, a turban…), each sculpted once and
// used by every kind that wears it. Colours aren't in it: each point names one of a few dyes (SLOT), and everyone
// brings their own (paletteOf), with a border, checks or stripes for some of the cloth.
import * as THREE from 'three';
import { cap, ell, loft, carve, Field, Skin, place, sm, fill } from './sculpt.js';
import { sculpt, track } from './sculptpool.js';
import { fixSeam, taperTube } from './shapes.js';

const sm01 = sm;
// A sculpted head, shared by everyone of a kind (a man's, and a finer one for women and children). A grid round
// a sphere, its rows and columns bunched toward the face so the features can be modelled into the one surface
// (the nose, the lips, the eye sockets, the chin) instead of stuck on as balls. Each vertex also carries a tint
// (aTint) that multiplies whatever the person's skin colour is: redder lips and the line of the mouth, dark
// nostrils, a warmth over the cheeks and nose, the darker skin round the eyes, and a man's shaved shadow.
const HEADS = new Map();
// n + 1 values from lo to hi, spaced inversely to rho
function densityTable(n, lo, hi, rho) {
  const M = 3000, cum = new Float64Array(M + 1);
  for (let i = 1; i <= M; i++) cum[i] = cum[i - 1] + rho(lo + ((hi - lo) * (i - 0.5)) / M);
  const out = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const target = (cum[M] * k) / n;
    while (j < M - 1 && cum[j + 1] < target) j++;
    const f = Math.min(1, Math.max(0, (target - cum[j]) / (cum[j + 1] - cum[j] || 1)));
    out.push(lo + ((hi - lo) * (j + f)) / M);
  }
  out[0] = lo; out[n] = hi;
  return out;
}
// a unit sphere as a grid (seam down the back), denser where rhoAz / rhoPol say
function denseSphere(cols, rows, rhoAz, rhoPol) {
  const az = densityTable(cols, -Math.PI, Math.PI, rhoAz), th = densityTable(rows, 0, Math.PI, rhoPol);
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3), idx = [];
  let o = 0;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const s = Math.sin(th[r]);
    pos[o++] = Math.sin(az[c]) * s; pos[o++] = Math.cos(th[r]); pos[o++] = Math.cos(az[c]) * s;
  }
  const W = cols + 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * W + c, b = a + W;
    if (r > 0) idx.push(a, b, a + 1);
    if (r < rows - 1) idx.push(a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.userData.grid = { cols, rows };
  return g;
}
// after the grid is shaped: smooth normals across its seam and at its two poles
function gridNormals(g) {
  g.computeVertexNormals();
  const { cols, rows } = g.userData.grid, N = g.attributes.normal, W = cols + 1;
  const avg = (ids) => { let x = 0, y = 0, z = 0; for (const i of ids) { x += N.getX(i); y += N.getY(i); z += N.getZ(i); } const l = Math.hypot(x, y, z) || 1; for (const i of ids) N.setXYZ(i, x / l, y / l, z / l); };
  for (let r = 0; r <= rows; r++) {
    if (r === 0 || r === rows) avg(Array.from({ length: W }, (_, c) => r * W + c));
    else avg([r * W, r * W + cols]);
  }
  N.needsUpdate = true;
  return g;
}
const g2 = (dx, dy, r) => Math.exp(-(dx * dx + dy * dy) / r);
// where the features sit (head space, metres; the head is ~0.18 wide, 0.23 tall)
const FACE = { eyeX: 0.0318, eyeY: 0.012, eyeR: 0.0154 };
// what makes a face a man's, a woman's, a child's or an old one's: how much the jaw narrows, how square it is, the
// chin, the fullness of the cheeks, the length and size of the nose, the lips, the brow ridge, how far the face has
// sunk and lined with age, and how long the lower half of it is
const TYPES = {
  man: { wide: 0.0825, narrow: 0.13, angle: 0.0062, chin: 0.0062, cheek: 0.3, nose: 1, wing: 1, lip: 0.92, brow: 1, age: 0, low: 1, stubble: 1, soft: 0.8 },
  woman: { wide: 0.0795, narrow: 0.21, angle: 0.0015, chin: 0.004, cheek: 0.9, nose: 0.76, wing: 0.82, lip: 1.18, brow: 0.35, age: 0, low: 0.965, stubble: 0, soft: 1 },
  kid: { wide: 0.0865, narrow: 0.19, angle: 0, chin: 0.0028, cheek: 1.75, nose: 0.52, wing: 0.72, lip: 1.05, brow: 0.1, age: 0, low: 0.89, stubble: 0, soft: 1.25 },
  oldman: { wide: 0.081, narrow: 0.17, angle: 0.0055, chin: 0.0068, cheek: -0.55, nose: 1.14, wing: 1.12, lip: 0.6, brow: 1.15, age: 1, low: 1.0, stubble: 0.7, soft: 0.6 },
  oldwoman: { wide: 0.079, narrow: 0.21, angle: 0.0022, chin: 0.0048, cheek: -0.1, nose: 0.92, wing: 0.95, lip: 0.72, brow: 0.45, age: 0.85, low: 0.975, stubble: 0, soft: 0.8 },
};
const squareOff = (y) => Math.min(1.2, Math.max(0.02, 1 - y * y) ** (y > 0 ? -0.2 : -0.1));
function headGeo(type, cols = 58, rows = 48) {
  const key = type + '|' + cols, T = TYPES[type], old = T.age;
  if (HEADS.has(key)) return HEADS.get(key);
  const g = denseSphere(cols, rows, (a) => 1 + 4 * Math.exp(-((a / 0.6) ** 2)), (t) => 1 + 5 * Math.exp(-(((t - 2.0) / 0.5) ** 2)));
  const p = g.attributes.position;
  const tint = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(x), sx = Math.sign(x);
    const bump = (cx, cy, cz, r) => Math.exp(-((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / r);
    let X = x * T.wide, Y = y * 0.116 + 0.008, Z = z * 0.102;
    X *= squareOff(y); // (the sides of a head are nearly upright from the temples to the jaw: it's no egg)
    // the jaw: below the cheekbones the face narrows toward the chin (a real jaw stays broad down to its angle
    // below the ear, then turns in to the chin)
    const low = Math.min(1, Math.max(0, (-y - 0.12) / 0.85)), lowS = low * low * (3 - 2 * low);
    X *= 1 - T.narrow * lowS;
    X += sx * T.angle * bump(0.72, -0.56, 0.05, 0.06); // the angle of the jaw
    Z += T.chin * bump(0.0, -0.84, 0.5, 0.04); // the chin
    { const cu = Math.max(0, -0.72 - y); Y += cu * cu * (z > 0 ? 0.22 : 0.3); } // flat under the chin
    { const ck = bump(0.52, -0.38, 0.68, 0.06); X += sx * 0.0042 * ck * T.cheek; Z += 0.0036 * ck * T.cheek; } // fuller cheeks (or hollow ones)
    if (z > 0) Z += 0.013 * lowS * z * (T.stubble ? 1 : 0.7); else Z *= 1 - 0.18 * lowS;
    // the forehead slopes back above the brow; the back of the skull is fuller
    if (z > 0 && y > 0.32) Z *= 1 - 0.07 * (y - 0.32);
    if (z < 0 && y > -0.2) { Z *= 1.08; Y += 0.004 * Math.max(0, -z); }
    if (y > 0.5) { Y += 0.004 * (y - 0.5) * (1 - z * 0.6); X *= 1 - 0.05 * (y - 0.5); }
    // the brow ridge over each eye (a man's heavier), the temples in a touch, the cheekbones
    Z += 0.0042 * T.brow * bump(0.36, 0.3, 0.88, 0.022);
    X -= sx * 0.004 * bump(0.85, 0.3, 0.35, 0.04);
    const cb = bump(0.6, -0.14, 0.74, 0.03) * T.soft;
    X += sx * 0.0042 * cb; Z += 0.0042 * cb;
    // the front of the face is flatter than a ball
    if (z > 0.55) Z -= (z - 0.55) * 0.012;
    // ---- the face itself, in the front ----
    const fz = sm01(0.35, 0.7, z);
    // in head-space units across (u) and down (v) the face
    const u = x, v = y;
    // eye sockets: a hollow under the brow round each eye, deepest at the inner corner
    Z -= 0.0062 * g2(ax - 0.37, v - 0.05, 0.018) * fz;
    Z -= 0.002 * g2(ax - 0.26, v - 0.02, 0.006) * fz;
    // the nose: a narrow bridge from between the eyes, widening and rising to a rounded tip, the wings either side
    // of it, then tucking back under to the lip
    const nt = Math.min(1, Math.max(0, (0.14 - v) / 0.47)); // 0 at the bridge … 1 at the tip
    const under = sm01(-0.43, -0.33, v);
    const wN = 0.06 + nt * 0.055;
    Z += T.nose * (0.0022 + 0.016 * nt ** 1.7) * under * sm01(0.24, 0.1, v) * Math.exp(-((u / wN) ** 2)) * fz;
    Z += 0.0042 * g2(u, v + 0.3, 0.005) * fz * (0.4 + 0.6 * T.nose); // the round of the tip
    Z += 0.0055 * T.wing * g2(ax - 0.125 * (0.7 + 0.3 * T.wing), v + 0.33, 0.003) * fz; // the wings
    Z -= 0.0018 * g2(ax - 0.19, v + 0.3, 0.0016) * fz; // the crease round the wings
    Z -= 0.0015 * g2(u, v - 0.13, 0.004) * fz; // the dip at the top of the bridge
    // the mouth sits on the curve of the teeth; the groove from nose to lip, the lips, the line between them
    Z += 0.005 * g2(u / 1.6, v + 0.55, 0.04) * fz;
    const bow = 0.012 * Math.cos(Math.min(1, ax / 0.06) * Math.PI) * Math.exp(-((ax / 0.1) ** 2)); // Cupid's bow
    const mouthY = -0.555 + 0.075 * (ax / 0.26) ** 2; // the corners turn up: a face at ease, just about to smile
    const inMouth = Math.exp(-((ax / 0.235) ** 6));
    const upper = Math.exp(-(((v - (mouthY + 0.045 + bow * 0.5)) / 0.04) ** 2)) * inMouth;
    const lower = Math.exp(-(((v - (mouthY - 0.055)) / 0.048) ** 2)) * Math.exp(-((ax / 0.2) ** 4));
    Z += (0.0047 * upper + 0.0062 * lower) * T.lip * fz;
    Z -= 0.0022 * Math.exp(-(((v - mouthY) / 0.012) ** 2)) * inMouth * fz; // the parting of the lips
    Z -= 0.0014 * g2(ax - 0.25, v - mouthY, 0.0015) * fz; // the corners
    Z -= 0.0011 * Math.exp(-((u / 0.035) ** 2)) * g2(0, v + 0.47, 0.003) * fz; // the groove under the nose
    Z -= 0.0022 * g2(u / 1.5, v + 0.72, 0.004) * fz; // the hollow under the lower lip
    Z += 0.003 * g2(ax - 0.3, v + 0.28, 0.012) * fz * T.soft; // cheeks fuller beside the nose
    Z -= 0.0012 * g2((ax - 0.28) * 1.8 + (v + 0.4), (v + 0.45) - (ax - 0.28) * 0.6, 0.004) * fz; // the fold from nose to mouth
    // age: the eyes and cheeks sunk a little, bags under the eyes, the cheeks fallen to the jaw, furrows across the
    // forehead, crow's feet, and the folds from nose to mouth cut deep
    let line = 0;
    if (old) {
      Z -= old * 0.0032 * g2(ax - 0.5, v + 0.28, 0.02) * fz; Z -= old * 0.0016 * g2(ax - 0.37, v - 0.04, 0.016) * fz;
      Z += old * 0.0016 * g2(ax - 0.36, v + 0.13, 0.0035) * fz;
      const fold = Math.exp(-(((ax - 0.27) - (-(v + 0.36)) * 0.42) ** 2) / 0.0007) * sm01(-0.68, -0.6, v) * sm01(-0.28, -0.36, v), fore = Math.max(0, Math.sin((v - 0.36) * 38 + Math.sin(u * 5) * 0.7)) ** 3 * sm01(0.33, 0.42, v) * sm01(0.68, 0.58, v) * sm01(0.6, 0.3, ax);
      const crow = Math.max(0, Math.sin(Math.atan2(v - 0.06, ax - 0.5) * 9)) ** 3 * g2(ax - 0.64, v - 0.06, 0.006);
      Z -= old * (0.0026 * fold + 0.0011 * fore + 0.0009 * crow) * fz; line = old * Math.min(1, fold * 0.9 + fore * 0.55 + crow * 0.6) * fz;
      X += sx * old * 0.0022 * bump(0.6, -0.68, 0.45, 0.03); // the jowls
    } else if (T.cheek > 0.5) Z -= 0.0008 * Math.exp(-(((ax - 0.3) - (-(v + 0.4)) * 0.4) ** 2) / 0.001) * sm01(-0.6, -0.54, v) * sm01(-0.34, -0.42, v) * fz;
    if (Y < 0.008) Y = 0.008 + (Y - 0.008) * T.low; // (a child's face is short below the eyes)
    p.setXYZ(i, X, Y, Z);

    // ---- the tint ----
    let r = 1, gg = 1, b = 1;
    const mul = (k, tr, tg, tb) => { r *= 1 + (tr - 1) * k; gg *= 1 + (tg - 1) * k; b *= 1 + (tb - 1) * k; };
    const lipK = 1.1 * Math.min(1, (upper * 1.1 + lower * 1.05)) * fz * Math.exp(-((ax / 0.24) ** 6));
    { const f = T.stubble ? 0 : 1; mul(lipK, 1.04 + 0.04 * f, 0.74 - 0.13 * f, 0.72 - 0.11 * f); }
    if (line) mul(line * 0.6, 0.72, 0.64, 0.62);
    mul(Math.exp(-(((v - mouthY) / 0.012) ** 2)) * inMouth * fz, 0.5, 0.36, 0.36); // the line of the mouth
    mul(g2(ax - 0.085, v + 0.395, 0.0011) * fz, 0.42, 0.32, 0.3); // nostrils
    mul(g2(u, v + 0.42, 0.003) * fz, 0.8, 0.74, 0.74); // the shade under the nose
    mul(g2(ax - 0.19, v + 0.3, 0.0016) * fz, 0.86, 0.8, 0.8); // round the wings of the nose
    mul(g2(ax - 0.46, v + 0.22, 0.03) * fz * (0.6 + 0.8 * T.soft), 1.08, 0.94, 0.91); // cheeks
    mul(g2(u, v + 0.28, 0.01) * fz, 1.04, 0.95, 0.93); // the tip of the nose
    mul(g2(ax - 0.37, v - 0.06, 0.012) * fz, 0.86, 0.82, 0.85); // round the eyes
    mul(g2(ax - 0.37, v - 0.15, 0.004) * fz, 0.86, 0.82, 0.84); // the lid's crease
    if (T.stubble) {
      // a shaved shadow over the upper lip, jaw and chin
      const jaw = sm01(-0.38, -0.6, v) * (1 - lipK) * sm01(0.15, 0.4, z + 0.5) * (1 - sm01(0.6, 0.8, ax) * sm01(-0.5, -0.2, v));
      mul(jaw * 0.85 * T.stubble, 0.9, 0.9, 0.94);
      mul(g2(u, v + 0.47, 0.006) * fz * 0.8, 0.92, 0.92, 0.95);
    }
    tint[i * 3] = r; tint[i * 3 + 1] = gg; tint[i * 3 + 2] = b;
  }
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  gridNormals(g);
  // the surface's depth anywhere on the face (for setting the eyes, brows and moustache onto it)
  const front = [];
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0.03) front.push(p.getX(i), p.getY(i), p.getZ(i));
  const surf = (x, y, rad = 0.003) => {
    let best = -1, wsum = 0, zs = 0;
    for (let i = 0; i < front.length; i += 3) {
      const d2 = (front[i] - x) ** 2 + (front[i + 1] - y) ** 2;
      if (d2 < rad * rad) { const w = 1 / (d2 + 1e-7); wsum += w; zs += front[i + 2] * w; }
      else if (best < 0 || d2 < best) best = d2;
    }
    return wsum ? zs / wsum : surf(x, y, rad * 2);
  };
  const H = { geo: g, surf, T, eyeY: FACE.eyeY };
  HEADS.set(key, H);
  return H;
}

// A ridge laid on the face (brows, a moustache): pts are [x, y] along it, each with a width and a height; the
// cross-section is a lens standing out of the skin, half sunk into it, its ends closing to nothing.
function ridge(H, pts, lift = 0.0004, ring = 8, tilt = null) {
  const n = pts.length, P = [], nrm = [];
  for (const [x, y] of pts) {
    const z = H.surf(x, y) + lift;
    P.push(new THREE.Vector3(x, y, z));
    // the surface normal, from the depth either side
    const e = 0.002, dzx = (H.surf(x + e, y) - H.surf(x - e, y)) / (2 * e), dzy = (H.surf(x, y + e) - H.surf(x, y - e)) / (2 * e);
    nrm.push(new THREE.Vector3(-dzx, -dzy, 1).normalize());
  }
  const pos = [], idx = [];
  for (let i = 0; i < n; i++) {
    const T = P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize();
    const N = nrm[i], S = new THREE.Vector3().crossVectors(N, T).normalize();
    const [, , w, h] = pts[i];
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const k = s > 0 ? h : h * 0.35; // (the half under the skin, thinner)
      const sk = tilt ? tilt(i / (n - 1), c) : 0;
      pos.push(P[i].x + S.x * c * w * 0.5 + N.x * (s * k + sk), P[i].y + S.y * c * w * 0.5 + N.y * (s * k + sk), P[i].z + S.z * c * w * 0.5 + N.z * (s * k + sk));
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < ring; j++) {
    const a = i * ring + j, b = i * ring + ((j + 1) % ring), c2 = a + ring, d = b + ring;
    idx.push(a, b, c2, b, d, c2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// the beard: a shell grown out of the head's own surface over the jaw, cheeks and chin, clear of the lips
const BEARDS = new Map();
function beardGeo(type, lo) {
  const fine = type + (lo ? 1 : 0);
  if (BEARDS.has(fine)) return BEARDS.get(fine);
  const H = lo ? headGeo(type, 32, 28) : headGeo(type), src = H.geo;
  const g = new THREE.BufferGeometry(), grown = [];
  const P = src.attributes.position, N = src.attributes.normal, pos = new Float32Array(P.count * 3), tint = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(x);
    const v = (y - 0.008) / 0.116;
    // the beard's edge: up the cheeks to the sideburns, down round the mouth
    // (along the rows and columns of the face: across under the nose, up the sides to the sideburns)
    const line = -0.46 + 0.36 * sm01(0.05, 0.078, ax);
    let m = sm01(line + 0.06, line - 0.12, v) * sm01(-0.03, 0.03, z);
    // clear of the lips, a little gap below them
    const lips = Math.exp(-(((x / 0.027) ** 2 + ((y + 0.057) / 0.0125) ** 2) ** 3));
    m *= 1 - lips;
    grown[i] = m > 0.01 ? 1 : 0;
    const t = 0.0012 + 0.0085 * m * (0.6 + 0.4 * sm01(-0.05, -0.1, y)) * (1 - 0.6 * sm01(0.065, 0.082, ax));
    const k = -0.003 + (t + 0.003) * sm01(0.02, 0.75, m);
    // strands: fine streaks running down it, darker toward the roots at its edge
    const st = 0.5 + 0.5 * Math.sin(x * 1500 + Math.sin(y * 260 + x * 90) * 2.2);
    const tk = 0.96 + 0.04 * st;
    tint[i * 3] = tk; tint[i * 3 + 1] = tk; tint[i * 3 + 2] = tk;
    pos[i * 3] = x + N.getX(i) * k; pos[i * 3 + 1] = y + N.getY(i) * k - m * 0.012 * sm01(-0.06, -0.1, y) * sm01(-0.01, 0.05, z); pos[i * 3 + 2] = z + N.getZ(i) * k;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.userData.grid = src.userData.grid;
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  g.setAttribute('normal', N.clone()); // (lit as the face it grows from: its own edges, tucked under the skin, would show as creases)
  { const I = src.index.array, on = []; for (let i = 0; i < I.length; i += 3) if (grown[I[i]] || grown[I[i + 1]] || grown[I[i + 2]]) on.push(I[i], I[i + 1], I[i + 2]); g.setIndex(on); } // (only where it grows)
  BEARDS.set(fine, g);
  return g;
}

// an ear: a cupped, flattened shape with its rim, angled back from the side of the head
let EAR = null;
function earGeo() {
  if (EAR) return EAR;
  const g = new THREE.SphereGeometry(1, 14, 12);
  const p = g.attributes.position, tint = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rr = Math.hypot(y, z);
    // a dish: the middle pressed in toward the head, the rim standing out
    const X = x * 0.0045 + 0.004 * rr * rr - (x > 0 ? 0.0035 * Math.max(0, 1 - rr * 1.3) : 0);
    const lobe = y < -0.4 ? 1 - (y + 0.4) * 0.35 : 1;
    p.setXYZ(i, X, y * 0.028, z * 0.017 * lobe * (y > 0 ? 1 : 0.85));
    const bowl = x > 0 ? Math.max(0, 1 - rr * 1.25) : 0;
    tint[i * 3] = 1 - 0.18 * bowl; tint[i * 3 + 1] = 1 - 0.26 * bowl; tint[i * 3 + 2] = 1 - 0.24 * bowl;
  }
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  g.computeVertexNormals();
  fixSeam(g);
  EAR = g;
  return g;
}


// ---------------- the joints, and the pose the skin is made in ----------------
// (the arms held out and the feet a little apart, so nothing touches that shouldn't join; the joints' own rest —
// arms down, legs straight — is the zero of every pose in the game)
export const BONES = { body: 0, torso: 1, head: 2, hip: [3, 5], knee: [4, 6], shoulder: [7, 10], elbow: [8, 11], hand: [9, 12], nose: 13, jaw: 14, lids: 15, belly: 16 };
export const SLOT = { skin: 0, top: 1, bottom: 2, hair: 3, sandal: 4, white: 5, iris: 6, dark: 7, glint: 8, hat: 9, scarf: 10, red: 11, gold: 12, brow: 13, lash: 14 };
export const SLOTS = 15;
const B = BONES, L = SLOT, ARM = 0.72, LEG = 0.1;
const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent?.add(g); return g; };
export function makeJoints() {
  const body = joint(null, 0, 0, 0);
  const legs = [-1, 1].map((s) => { const hip = joint(body, s * 0.088, 0.9, 0); return { hip, knee: joint(hip, 0, -0.43, 0) }; });
  const torso = joint(body, 0, 0.9, 0), head = joint(torso, 0, 0.708, 0);
  const noseB = joint(head, 0, -0.012, 0.09), jawB = joint(head, 0, -0.03, 0), lids = joint(head, 0, FACE.eyeY, 0.075), belly = joint(torso, 0, 0.14, 0);
  const arms = [-1, 1].map((s) => { const shoulder = joint(torso, s * 0.178, 0.49, 0), elbow = joint(shoulder, 0, -0.3, 0); return { shoulder, elbow, hand: joint(elbow, 0, -0.28, 0) }; });
  const [l, r] = legs, [a, b] = arms;
  return { body, torso, head, legs, arms, noseB, jawB, lids, belly, bones: [body, torso, head, l.hip, l.knee, r.hip, r.knee, a.shoulder, a.elbow, a.hand, b.shoulder, b.elbow, b.hand, noseB, jawB, lids, belly] };
}
const BIND = (() => { const J = makeJoints(); J.arms.forEach((a, i) => (a.shoulder.rotation.z = (i ? 1 : -1) * ARM)); J.legs.forEach((l, i) => { l.hip.rotation.z = (i ? 1 : -1) * LEG; l.knee.rotation.z = (i ? -1 : 1) * LEG; }); J.body.updateMatrixWorld(true); return J.bones.map((b) => b.matrixWorld.clone()); })();
export const INVERSE = BIND.map((m) => m.clone().invert());
const at = (b, p) => new THREE.Vector3(...p).applyMatrix4(BIND[b]).toArray();
const SH = [0, 1].map((i) => at(B.shoulder[i], [0, 0, 0])), EL = [0, 1].map((i) => at(B.elbow[i], [0, 0, 0])), HA = [0, 1].map((i) => at(B.hand[i], [0, 0, 0]));
const HI = [0, 1].map((i) => at(B.hip[i], [0, 0, 0])), KN = [0, 1].map((i) => at(B.knee[i], [0, 0, 0])), AN = [0, 1].map((i) => at(B.knee[i], [0, -0.42, 0]));
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), along = (a, b, d) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return lerp(a, b, d / l); };
const SIDES = [0, 1], sg = (i) => (i ? 1 : -1);
// a plane cut (the end of a sleeve, a hem): everything beyond p along n, within r of it, taken away
const cut = (p, n, r) => ({ sub: true, k: 0.016, r: 0, box: [0, 0, 0, 0, 0, 0], f: (x, y, z) => { const a = x - p[0], b = y - p[1], c = z - p[2]; return Math.max(-(a * n[0] + b * n[1] + c * n[2]), Math.sqrt(a * a + b * b + c * c) - r); } });
const dir = (a, b) => { const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d); return d.map((v) => v / l); };

// ---------------- pieces ----------------
// each: (sk, far) => fills in a Skin whose colour is [slot, how near the hem (0 the hem … 1), spare, shade]
const cell = (far, near, lo) => (far ? lo : near);
const HEM = (d) => Math.min(1, Math.max(0, d / 0.25));
// the hold of the hips on anything hanging below the waist: each side goes with its own thigh, softly shared
// across the middle; and below the knee, with the shin
const hang = (y0, y1, knees = false, wide = 0.07) => (x, y, z, W) => {
  const t = sm(y0, y1, y); if (t <= 0) return;
  const r = 0.5 + 0.5 * Math.tanh(x / wide), o = (b, w) => W.set(b, (W.get(b) ?? 0) * (1 - t) + w * t), k = knees ? sm(0.56, 0.38, y) : 0;
  for (const b of [...W.keys()]) if (!B.hip.includes(b) && !B.knee.includes(b)) W.set(b, W.get(b) * (1 - t * 0.9));
  o(B.hip[0], (1 - r) * (1 - k)); o(B.hip[1], r * (1 - k)); if (knees) { o(B.knee[0], (1 - r) * k); o(B.knee[1], r * k); }
};
const bellyHold = (x, y, z, W) => { const w = W.get(B.torso); if (!w || z < 0) return; const k = Math.exp(-(((y - 1.05) / 0.11) ** 2)) * sm(0.01, 0.08, z) * 0.95; W.set(B.torso, w * (1 - k)); W.set(B.belly, w * k); };

// the trunk's outline, [height, front, back, half-width]: chest, waist, hips
const MAN = [[0.92, 0.098, -0.105, 0.15], [1.0, 0.1, -0.09, 0.146], [1.08, 0.102, -0.086, 0.146], [1.18, 0.112, -0.095, 0.157], [1.28, 0.119, -0.106, 0.168], [1.36, 0.103, -0.107, 0.162], [1.43, 0.07, -0.088, 0.12], [1.48, 0.042, -0.066, 0.07]];
const WOMAN = [[0.92, 0.1, -0.112, 0.158], [0.98, 0.095, -0.098, 0.146], [1.06, 0.086, -0.08, 0.124], [1.13, 0.09, -0.082, 0.126], [1.21, 0.102, -0.09, 0.138], [1.3, 0.1, -0.097, 0.144], [1.37, 0.083, -0.095, 0.14], [1.43, 0.055, -0.08, 0.1], [1.48, 0.032, -0.058, 0.058]];
// (a child's: straight up and down, flat in front)
const CHILD = [[0.92, 0.108, -0.12, 0.163], [1.0, 0.1, -0.1, 0.147], [1.08, 0.084, -0.079, 0.128], [1.18, 0.086, -0.083, 0.133], [1.28, 0.085, -0.092, 0.142], [1.36, 0.075, -0.094, 0.139], [1.43, 0.052, -0.08, 0.1], [1.48, 0.032, -0.058, 0.058]];
const grow = (st, d) => st.map(([y, f, b, w]) => [y, f + d, b - d, w + d]);
function shoulders(P, d, fem, child = false) {
  for (const i of SIDES) {
    const s = sg(i), S = SH[i], r = fem ? 0.043 : 0.05;
    P.push(cap([s * 0.035, fem ? 1.452 : 1.462, -0.022], [S[0] - s * 0.025, S[1] + 0.004, -0.008], r + d * 0.8, r + d, { bone: B.torso, k: 0.045, j: 0.02 })); // the slope from the neck
    P.push(ell([S[0], S[1] - 0.012, S[2] - 0.002], [r + 0.004 + d, r + 0.006 + d, r + 0.004 + d], { bone: B.shoulder[i], k: 0.045, j: 0.02 })); // the round of the shoulder
    P.push(ell([s * 0.105, fem ? 1.25 : 1.3, -0.055], [0.06, 0.085, 0.045 + d], { bone: B.torso, k: 0.05 })); // the shoulder blade
    if (child) continue;
    if (fem) P.push(ell([s * 0.066, 1.235, 0.074], [0.057 + d, 0.058 + d, 0.05 + d], { bone: B.torso, k: 0.035 })); else P.push(ell([s * 0.07, 1.29, 0.075], [0.068, 0.05, 0.034 + d], { bone: B.torso, k: 0.05 }));
  }
}
function sleeves(P, len, r0, r1, r2, fem) {
  for (const i of SIDES) {
    P.push(cap(SH[i], len > 0.3 ? EL[i] : along(SH[i], EL[i], len + 0.04), r0, r1, { bone: B.shoulder[i], k: 0.045, j: 0.02 }));
    if (len > 0.3) P.push(cap(EL[i], along(EL[i], HA[i], len - 0.3 + 0.04), r1, r2, { bone: B.elbow[i], k: 0.02, j: 0.016 }));
    const e = len > 0.3 ? along(EL[i], HA[i], len - 0.3) : along(SH[i], EL[i], len);
    P.push(cut(e, dir(SH[i], EL[i]), 0.11));
  }
  void fem;
}
// soft creases in cloth: across the elbow and the waist, and falling folds below it
const creases = (y0, falls) => (x, y, z) => {
  let d = 0; const ax = Math.abs(x);
  if (y > 1.0 && ax > 0.2) d += 0.0013 * Math.sin((ax * 0.75 - y * 0.66) * 110 + Math.sin(z * 60) * 1.4) * sm(0.24, 0.32, ax) * sm(0.6, 0.45, ax);
  if (y < 1.22 && ax < 0.24) d += 0.0017 * Math.sin(y * 48 + x * 21 + Math.sin(x * 26 + z * 13) * 1.7) * sm(1.22, 1.08, y) * sm(y0 + 0.02, y0 + 0.14, y);
  if (falls) d += 0.011 * falls * sm(1.0, y0, y) * (Math.sin(Math.atan2(x, z) * 9 + Math.sin(y * 7) * 0.5) * 0.7 + 0.3 * Math.sin(Math.atan2(x, z) * 17 + 1));
  return d;
};
// a shirt or a kurta: hem — how far down it comes; sleeve — how long
function shirt(hem, sleeve, collar) {
  return (sk, far) => {
    const d = 0.013, flare = hem < 0.7 ? 1 : 0, P = [];
    const low = flare ? [[hem - 0.03, 0.155, -0.165, 0.222], [hem + 0.12, 0.142, -0.152, 0.205], [0.8, 0.137, -0.152, 0.196]] : hem < 0.75 ? [[hem - 0.03, 0.146, -0.162, 0.216], [0.86, 0.134, -0.15, 0.194]] : [[hem - 0.03, 0.136, -0.152, 0.193], [0.88, 0.13, -0.146, 0.188]];
    P.push(loft([...low, ...grow(MAN, d)], { axis: 'y', bone: B.torso, k: 0.05, j: 0.03, sq: 2.15 }));
    shoulders(P, d, false);
    sleeves(P, sleeve, 0.058, sleeve > 0.3 ? 0.05 : 0.057, 0.041);
    P.push(cut([0, hem, 0], [0, -1, 0], 0.3)); P.push(carve(ell([0, 1.5, 0.006], [0.062, 0.048, 0.07]), 0.012));
    const f = new Field(P, creases(hem, flare ? 1 : 0.35)), hh = hang(0.95, 0.8, false);
    sk.field(f, [{ box: [null, 1.0, null, null, null, null], cell: cell(far, 0.0215, 0.038) }, { box: [null, null, null, null, 1.0, null], cell: cell(far, flare ? 0.0285 : 0.024, 0.046) }], (x, y, z, n, b) => {
      const arm = Math.abs(x) > 0.2 && y > 1.0, i = x > 0 ? 1 : 0, e = arm ? (sleeve > 0.3 ? HA : EL)[i] : null;
      const q = arm ? Math.hypot(x - e[0], y - e[1], z - e[2]) - ((sleeve > 0.3 ? 0.58 : 0.3) - sleeve) : y - hem;
      return [L.top, HEM(q), 0, (1 - 0.35 * sm(0.13, 0.17, Math.abs(x)) * sm(1.3, 1.2, y) * sm(1.02, 1.1, y) * (arm ? 0.4 : 0.7)) * (n[1] < -0.8 && y < hem + 0.03 ? 0.45 : 1)];
    }, (x, y, z, W) => { hh(x, y, z, W); bellyHold(x, y, z, W); });
    if (far) return;
    // the collar, the placket and its buttons
    const pr = collar ? [[0.0625, 1.487], [0.0645, 1.498], [0.07, 1.499], [0.0925, 1.463], [0.0915, 1.456], [0.082, 1.462], [0.0625, 1.487]] : [[0.0655, 1.462], [0.0625, 1.492], [0.0655, 1.4965], [0.07, 1.493], [0.077, 1.46]], gap = collar ? 0.2 : 0.1;
    const g = new THREE.LatheGeometry(pr.map(([a, b]) => new THREE.Vector2(a, b - 1.475)), 30, gap, Math.PI * 2 - gap * 2), q = g.attributes.position;
    for (let i = 0; i < q.count; i++) { const f = Math.max(0, q.getZ(i)) / 0.09, tip = collar ? sm(0.9, 1, Math.cos(Math.atan2(q.getX(i), q.getZ(i)) * 0.9)) : 0; q.setY(i, q.getY(i) - 0.024 * f * f - tip * 0.012 * sm(0.07, 0.09, Math.hypot(q.getX(i), q.getZ(i)))); }
    g.computeVertexNormals(); g.scale(1.02, 1, 1.03);
    sk.geo(g, { bone: B.torso, slot: L.top, b: 1, shade: 0.96, m: place([0, 1.477, -0.008]) });
    const len = flare ? 0.26 : 0.46, pts = []; for (let k = 0; k <= 5; k++) pts.push([0.004, 1.445 - (len * k) / 5, 0.14]);
    sk.stroke(f, pts, 0.0038, { bone: B.torso, slot: L.top, shade: 0.45, b: 1, w1: 0.003, lift: 0.0006 });
    for (let k = 0; k < (flare ? 3 : 5); k++) { const p = f.hit([0, 1.42 - k * 0.085, 0.4], [0, 0, -1]); sk.geo(new THREE.SphereGeometry(1, 6, 4), { bone: B.torso, slot: L.white, shade: 0.85, m: place(p, [0, 0, 0], [0.0045, 0.0045, 0.002]) }); }
  };
}
// a waistcoat over the shirt, open down the front
const vest = (sk, far) => {
  const d = 0.0215, P = [loft([[0.89, 0.125, -0.128, 0.176], ...grow(MAN, d).slice(1)], { axis: 'y', bone: B.torso, k: 0.04, j: 0.03, sq: 2.15 })];
  for (const i of SIDES) { const s = sg(i); P.push(cap([s * 0.05, 1.46, -0.02], [s * 0.115, 1.43, -0.01], 0.058, 0.056, { bone: B.torso, k: 0.04 })); P.push(ell([s * 0.07, 1.29, 0.078], [0.068, 0.05, 0.042], { bone: B.torso, k: 0.05 })); P.push(ell([s * 0.105, 1.3, -0.06], [0.06, 0.085, 0.056], { bone: B.torso, k: 0.05 })); P.push(carve(cap([s * 0.215, 1.44, 0], [s * 0.225, 1.25, 0], 0.075, 0.05), 0.03)); }
  P.push(cut([0, 0.92, 0], [0, -1, 0], 0.3)); P.push(carve(ell([0, 1.5, 0.03], [0.075, 0.16, 0.1]), 0.012)); P.push(carve(ell([0, 1.12, 0.17], [0.016, 0.34, 0.09]), 0.008));
  sk.field(new Field(P, creases(0.92, 0)), [{ cell: cell(far, 0.0165, 0.036) }], (x, y) => [L.scarf, HEM(y - 0.92), 0, 1], bellyHold);
};
// the neck and the hollow of the collarbones
const neck = (fem) => (sk, far) => {
  const r = fem ? 0.0405 : 0.0475, P = [
    cap([0, 1.42, -0.026], [0, 1.52, -0.018], r * 1.1, r, { bone: B.torso, k: 0.03, j: 0.03 }), cap([0, 1.51, -0.018], [0, 1.6, -0.006], r, r * 0.98, { bone: B.head, k: 0.03, j: 0.03 }),
    ell([0, fem ? 1.385 : 1.355, 0.004], [fem ? 0.115 : 0.12, 0.075, 0.074], { bone: B.torso, k: 0.045 }),
  ];
  for (const s of [-1, 1]) { P.push(cap([s * 0.018, 1.433, 0.056], [s * 0.085, 1.44, 0.03], 0.0085, 0.007, { bone: B.torso, k: 0.016 })); P.push(cap([s * 0.014, 1.44, 0.05], [s * 0.042, 1.55, 0.0], 0.012, 0.014, { bone: B.torso, k: 0.022 })); }
  if (!fem) P.push(ell([0, 1.512, 0.034], [0.011, 0.013, 0.012], { bone: B.torso, k: 0.018 }));
  sk.field(new Field(P), [{ box: [null, 1.36, null, null, null, null], cell: cell(far, 0.0175, 0.032) }], (x, y, z) => [L.skin, 1, 0, 1 - 0.3 * sm(1.54, 1.58, y) * sm(-0.02, 0.03, z)]);
};
// bare arms, from inside the sleeve to the wrist
const arms = (from, fem) => (sk, far) => {
  const k = fem ? 0.86 : 1, P = [];
  for (const i of SIDES) {
    const a = along(SH[i], EL[i], from), w = along(EL[i], HA[i], 0.272);
    P.push(cap(a, EL[i], 0.047 * k, 0.036 * k, { bone: B.shoulder[i], k: 0.02, j: 0.016 }));
    P.push(ell(lerp(SH[i], EL[i], 0.56), [0.0385 * k, 0.055 * k, 0.0415 * k], { bone: B.shoulder[i], k: 0.03 })); // the upper arm's swell
    P.push(cap(EL[i], w, 0.035 * k, 0.0245 * k, { bone: B.elbow[i], k: 0.016, j: 0.016, s: [1, 1, 1] }));
    const m = along(EL[i], HA[i], 0.065); P.push(ell([m[0], m[1], m[2] + 0.004], [0.0345 * k, 0.06 * k, 0.0365 * k], { bone: B.elbow[i], k: 0.03 })); // the forearm
    const e = EL[i]; P.push(ell([e[0], e[1], e[2] - 0.022 * k], [0.018, 0.02, 0.018], { bone: B.elbow[i], k: 0.02 })); // the point of the elbow
  }
  sk.field(new Field(P), [{ cell: cell(far, 0.0158, 0.027) }], (x, y, z) => [L.skin, 1, 0, 1 - 0.12 * sm(0.01, -0.04, z)]);
};
// a relaxed hand: the palm turned to the thigh, the fingers together and curling a little, the thumb along the front.
// (made once for the left side, in its own frame, and turned over for the right)
const HAND = new Map();
function handGeo(far) {
  if (HAND.has(far)) return HAND.get(far);
  const P = [], q = (a, b, r0, r1, k = 0.004) => P.push(cap(a, b, r0, r1, { bone: 0, k }));
  P.push(cap([0, 0.03, 0], [0, -0.012, 0.001], 0.0215, 0.0195, { bone: 0, k: 0.015, s: [0.86, 1, 1.05] }));
  P.push(ell([-0.001, -0.047, 0.0005], [0.0135, 0.041, 0.036], { bone: 0, k: 0.014 }));
  P.push(ell([-0.008, -0.036, 0.018], [0.012, 0.026, 0.015], { bone: 0, k: 0.01 })); // the base of the thumb
  for (let f = 0; f < 4; f++) {
    const z = 0.0265 - f * 0.0172, len = [0.036, 0.041, 0.038, 0.029][f], r = [0.0087, 0.009, 0.0085, 0.0075][f], y = -0.078 + [0.001, 0, 0.002, 0.008][f], a1 = 0.26 + f * 0.05, a2 = 0.7 + f * 0.07, a3 = 1.02 + f * 0.08;
    const s = (p, a, l) => [p[0] - Math.sin(a) * l, p[1] - Math.cos(a) * l, p[2] - (f - 1.2) * 0.0012];
    const p0 = [0, y, z], p1 = s(p0, a1, len), p2 = s(p1, a2, len * 0.64), p3 = s(p2, a3, len * 0.42);
    q(p0, p1, r * 1.04, r, 0.0035); q(p1, p2, r, r * 0.92, 0.003); q(p2, p3, r * 0.92, r * 0.78, 0.003);
  }
  q([-0.006, -0.028, 0.024], [-0.013, -0.058, 0.042], 0.0115, 0.0098, 0.006); q([-0.013, -0.058, 0.042], [-0.019, -0.085, 0.045], 0.0098, 0.0076, 0.004);
  const sk = new Skin(), F = new Field(P);
  sk.field(F, [{ cell: far ? 0.0185 : 0.0078 }], (x, y, z, n) => [L.skin, 1, 0, 1 - 0.16 * sm(0.3, 0.9, -n[0]) * sm(-0.02, -0.06, y)]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(sk.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(sk.nor, 3)); g.setIndex(sk.idx);
  // (the palm lighter and pinker, the knuckles darker)
  g.userData.tint = (x, y, z, n) => { const p = sm(0.2, 0.9, -n) * sm(0.01, -0.02, y); return [1 + 0.14 * p, 1 + 0.08 * p, 1 + 0.1 * p]; };
  HAND.set(far, g);
  return g;
}
const hands = (fem) => (sk, far) => {
  const g = handGeo(far), k = fem ? 0.9 : 1, N = g.attributes.normal;
  for (const i of SIDES) { const o = sk.n; sk.geo(g, { slot: L.skin, b: 1, m: BIND[B.hand[i]].clone().multiply(place([0, 0, 0], [0, 0, 0], [sg(i) * k, k * 0.98, k])), bone: (x, y, z) => { const d = (x - HA[i][0]) * sg(i) * Math.sin(ARM) - (y - HA[i][1]) * Math.cos(ARM), W = new Map(), w = sm(-0.022, 0.014, d); W.set(B.hand[i], w); W.set(B.elbow[i], 1 - w); void z; return W; } }); const P = g.attributes.position; for (let v = 0; v < P.count; v++) sk.tint(o + v, g.userData.tint(P.getX(v), P.getY(v), P.getZ(v), N.getX(v))); }
};
// feet in sandals: the heel, the arch, the ball and the toes, a sole under them and two straps over
const FOOT = new Map();
function footGeo(far) {
  if (FOOT.has(far)) return FOOT.get(far);
  const y = -0.45, P = [];
  P.push(cap([0, y + 0.12, -0.006], [0, y + 0.03, -0.004], 0.0335, 0.032, { bone: 0, k: 0.02 }));
  P.push(loft([[-0.052, 0.045, 0.012, 0.02], [-0.035, 0.062, 0.004, 0.031], [0.0, 0.074, 0.003, 0.034], [0.04, 0.066, 0.005, 0.036], [0.085, 0.042, 0.004, 0.043], [0.12, 0.03, 0.003, 0.045], [0.14, 0.02, 0.006, 0.034]], { at: [0, y + 0.014, 0], bone: 0, k: 0.02, sq: 2.3 }));
  if (!far) for (let t = 0; t < 5; t++) { const x = -0.033 + t * 0.0165, z = 0.158 - t * 0.0085 - (t === 0 ? 0.002 : 0), r = t === 0 ? 0.0122 : 0.0088 - t * 0.0004; P.push(cap([x * 0.92, y + 0.026, 0.118 - t * 0.003], [x, y + 0.021, z], r, r * 0.92, { bone: 0, k: 0.004 })); }
  for (const s of [-1, 1]) P.push(ell([s * 0.033, y + 0.078, -0.002], [0.011, 0.014, 0.014], { bone: 0, k: 0.014 })); // the ankle bones
  const sk = new Skin(); sk.field(new Field(P), [{ box: [null, null, null, null, y + 0.105, null], cell: far ? 0.022 : 0.0112 }], () => [0, 1, 0, 1]);
  const mk = (q) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3)); g.setIndex(q.idx); return g; };
  const sole = new THREE.CylinderGeometry(1, 1, 1, far ? 10 : 22, 1).scale(1, 0.016, 1), p = sole.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), Z = 0.056 + z * 0.12, w = 0.04 + 0.012 * sm(0.0, 0.12, Z) - 0.004 * sm(0.13, 0.18, Z); p.setXYZ(i, x * w, y + 0.008 + p.getY(i), Z); }
  sole.computeVertexNormals();
  const straps = far ? [] : [new THREE.TorusGeometry(1, 0.07, 5, 16, Math.PI).scale(0.047, 0.036, 0.13).translate(0, y + 0.014, 0.098), new THREE.TorusGeometry(1, 0.06, 5, 16, Math.PI).scale(0.04, 0.066, 0.12).rotateX(-0.35).translate(0, y + 0.014, 0.03)];
  FOOT.set(far, { foot: mk(sk), sole, straps });
  return FOOT.get(far);
}
const feet = (sk, far) => {
  const F = footGeo(far);
  for (const i of SIDES) { const m = BIND[B.knee[i]].clone().multiply(place([0, 0, 0], [0, sg(i) * 0.1, 0], [sg(i), 1, 1])), bone = B.knee[i]; sk.geo(F.foot, { bone, slot: L.skin, b: 1, m }); for (const g of [F.sole, ...F.straps]) sk.geo(g, { bone, slot: L.sandal, b: 1, m }); }
};
// bare legs from the hem of the shorts, or below a dhoti
const legs = (from) => (sk, far) => {
  const P = [];
  for (const i of SIDES) {
    if (from > 0.5) { P.push(cap(along(HI[i], KN[i], 0.12), KN[i], 0.069, 0.047, { bone: B.hip[i], k: 0.02, j: 0.02 })); P.push(ell([KN[i][0], KN[i][1], KN[i][2] + 0.008], [0.044, 0.05, 0.047], { bone: B.knee[i], k: 0.025, j: 0.02 })); }
    P.push(cap(from ? KN[i] : along(KN[i], AN[i], 0.1), AN[i], from ? 0.043 : 0.04, 0.0285, { bone: B.knee[i], k: 0.02, j: 0.02 }));
    P.push(ell([KN[i][0] + sg(i) * 0.003, KN[i][1] - (from ? 0.125 : 0.15), KN[i][2] - 0.021], [0.043, from ? 0.1 : 0.075, 0.041], { bone: B.knee[i], k: 0.035 })); // the calf
  }
  sk.field(new Field(P), [{ cell: cell(far, 0.0215, 0.032) }], () => [L.skin, 1, 0, 1]);
};
// trousers, shorts, and a dhoti: hips and two legs in cloth, in folds; end — the height of the hem
const trousers = (kind, top) => (sk, far) => {
  const P = [], end = { pants: 0.075, shorts: 0.6, dhoti: 0.27 }[kind], [r0, r1, r2] = { pants: [0.093, 0.07, 0.058], shorts: [0.098, 0.09, 0.09], dhoti: [0.108, 0.1, 0.088] }[kind];
  P.push(loft([[0.77, 0.075, -0.09, 0.12], [0.82, 0.105, -0.126, 0.162], [0.88, 0.112, -0.13, 0.172], [0.95, 0.108, -0.115, 0.163], [1.0, 0.103, -0.1, 0.153], [1.02, 0.09, -0.09, 0.135]], { axis: 'y', bone: B.body, k: 0.05, j: 0.045, sq: 2.1 }));
  for (const i of SIDES) {
    const h = [HI[i][0], HI[i][1] - 0.03, HI[i][2]], long = kind !== 'shorts', K = long ? KN[i] : along(HI[i], KN[i], 0.36);
    P.push(cap(h, K, r0, r1, { bone: B.hip[i], k: 0.035, j: 0.03 }));
    if (long) P.push(cap(K, [AN[i][0], end - 0.05, AN[i][2]], r1, r2, { bone: B.knee[i], k: 0.03, j: 0.025 }));
    P.push(cut([(long ? AN : KN)[i][0], end, 0], [0, -1, 0], 0.16));
  }
  if (kind === 'dhoti') P.push(loft([[0.42, 0.115, 0.03, 0.05], [0.7, 0.128, 0.03, 0.062], [0.93, 0.118, 0.03, 0.05]], { axis: 'y', bone: B.body, k: 0.04, pleat: 1 })); // the pleats tucked in at the front
  P.push(cut([0, top, 0], [0, 1, 0], 0.6)); // (no more of them than shows below the shirt)
  const fold = kind === 'dhoti' ? (x, y, z) => { const s = x > 0 ? 1 : 0, a = Math.atan2(x - (y > KN[s][1] ? HI[s][0] + (KN[s][0] - HI[s][0]) * ((HI[s][1] - y) / 0.43) : KN[s][0]), z); return 0.0075 * sm(0.95, 0.7, y) * Math.sin(a * 6 + y * 9 + Math.sin(y * 13) * 0.8) + 0.004 * Math.sin(a * 13 - y * 11) * sm(0.8, 0.5, y); }
    : (x, y, z) => { const kn = Math.exp(-(((y - 0.47) / 0.09) ** 2)), hem = sm(0.24, 0.1, y); return (kn * 0.0045 + hem * 0.004) * Math.sin(y * 95 + z * 26 + Math.sin(x * 40) * 1.2) + 0.004 * Math.exp(-(((y - 0.84) / 0.06) ** 2)) * Math.sin(Math.abs(x) * 70 + y * 60); };
  const hh = kind === 'dhoti' ? (x, y, z, W) => { if (Math.abs(x) < 0.09 && y < 0.86) hang(0.86, 0.72, false, 0.05)(x, y, z, W); } : null;
  sk.field(new Field(P, fold), [{ cell: cell(far, 0.0235, 0.038) }], (x, y, z, n) => [L.bottom, HEM(y - end), 0, (1 - 0.35 * sm(0.05, 0.0, Math.abs(x)) * sm(0.86, 0.78, y)) * (n[1] < -0.8 && y < end + 0.03 ? 0.4 : 1)], hh);
};
// ---- the sari ----
const blouse = (child) => (sk, far) => {
  const d = 0.007, P = [loft(grow(child ? CHILD : WOMAN, d), { axis: 'y', bone: B.torso, k: 0.045, j: 0.03, sq: 2.05 })];
  shoulders(P, d, true, child); sleeves(P, 0.115, 0.047, 0.0455, 0.04);
  P.push(cut([0, 1.125, 0], [0, -1, 0], 0.3)); P.push(carve(ell([0, 1.5, 0.045], [0.078, 0.092, 0.075]), 0.012)); P.push(carve(ell([0, 1.5, -0.075], [0.07, 0.085, 0.05]), 0.012));
  sk.field(new Field(P), [{ cell: cell(far, 0.0205, 0.035) }], (x, y) => { const arm = Math.abs(x) > 0.19 && y > 1.15, i = x > 0 ? 1 : 0; return [L.top, HEM(arm ? Math.hypot(x - EL[i][0], y - EL[i][1]) - 0.185 : y - 1.125), 0, 1]; });
};
const midriff = (bare) => (sk, far) => {
  const P = [loft(grow(bare ? WOMAN : CHILD, bare ? 0 : 0.016), { axis: 'y', bone: B.torso, k: 0.045, j: 0.03, sq: 2.05 })];
  if (!bare) P.push(cut([0, 0.935, 0], [0, -1, 0], 0.3));
  if (bare) P.push(carve(ell([0, 1.035, 0.094], [0.007, 0.01, 0.012]), 0.006));
  sk.field(new Field(P), [{ box: [null, bare ? 0.98 : null, null, null, 1.16, null], cell: cell(far, 0.022, 0.038) }], () => [bare ? L.skin : L.top, 1, 0, 1], bellyHold);
};
// what she wears below, wrapped: a fall of cloth to the ankles, pleated in front, that walks and sits with her legs
const wrap = (sk, far) => {
  const f = new Field([loft([[0.035, 0.158, -0.158, 0.212], [0.1, 0.156, -0.158, 0.208], [0.3, 0.143, -0.15, 0.19], [0.5, 0.133, -0.148, 0.18], [0.7, 0.125, -0.148, 0.178], [0.85, 0.121, -0.142, 0.176], [0.94, 0.112, -0.122, 0.163], [1.02, 0.1, -0.1, 0.139], [1.04, 0.09, -0.09, 0.128]], { axis: 'y', bone: B.body, k: 0.03, sq: 2.1 }), cut([0, 0.03, 0], [0, -1, 0], 0.5)],
    (x, y, z) => { const a = Math.atan2(x, z), low = sm(0.98, 0.3, y); return 0.0085 * low * Math.exp(-((a / 0.62) ** 2)) * Math.sin(a * 27) + 0.006 * low * Math.sin(a * 7 + y * 5 + 1) + 0.0035 * Math.sin((y * 0.8 + a * 0.13) * 55) * sm(0.55, 0.8, y) * (1 - Math.exp(-((a / 0.7) ** 2))); });
  const hh = hang(1.0, 0.8, true, 0.075);
  sk.field(f, [{ cell: cell(far, 0.0255, 0.044) }], (x, y, z, n) => [L.bottom, HEM(y - 0.03), 0, n[1] < -0.8 ? 0.35 : 1 - 0.1 * sm(0.5, 0.1, y)], hh);
};
// the loose end: from the left hip across the front, over the shoulder in gathers, and down the back
const pallu = (child) => (sk, far) => {
  const P = [loft(grow(child ? CHILD : WOMAN, child ? 0.02 : 0.012), { axis: 'y', bone: 0, k: 0.05, sq: 2.05 })]; shoulders(P, 0.012, true, child); const F = new Field(P);
  const line = [[0.17, 0.965, 0.05, 0.13], [0.12, 1.06, 0.15, 0.125], [0.035, 1.17, 0.19, 0.115], [-0.05, 1.29, 0.19, 0.1], [-0.105, 1.4, 0.13, 0.082], [-0.115, 1.5, 0.0, 0.075], [-0.11, 1.42, -0.14, 0.088], [-0.09, 1.25, -0.2, 0.115], [-0.075, 1.05, -0.21, 0.135], [-0.07, 0.87, -0.215, 0.145]];
  const C = new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), n = far ? 14 : 34, m = far ? 4 : 11, pos = [], idx = [], T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3(), hem = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, c = C.getPoint(u), q = u * (line.length - 1), a = Math.min(line.length - 2, Math.floor(q)), w = line[a][3] + (line[a + 1][3] - line[a][3]) * (q - a), free = sm(0.72, 1, u);
    let p = F.onto(c.x, c.y, c.z), nn = F.normal(...p, 0.02); C.getTangent(u, T); N.set(...nn); S.crossVectors(T, N).normalize();
    for (let j = 0; j <= m; j++) {
      const v = (j / m) * 2 - 1, gather = Math.sin(v * 9 + u * 4) * (0.0055 + 0.004 * Math.exp(-(((u - 0.55) / 0.16) ** 2)) + free * 0.005);
      const o = [p[0] + S.x * w * v, p[1] + S.y * w * v, p[2] + S.z * w * v], r = F.onto(...o), rn = F.normal(...r, 0.015), off = 0.0065 + gather - 0.03 * sm(0.1, 0, u);
      // (falling free below the shoulder blades, it hangs straight instead of following the back)
      const h = free * 0.8; pos.push(r[0] + rn[0] * off + (o[0] - r[0]) * h, r[1] + rn[1] * off * 0.6 + (o[1] - r[1]) * h, r[2] + rn[2] * off + (o[2] - r[2]) * h - free * 0.012);
      hem.push(Math.min((1 - u) * 1.05, w * (1 - Math.abs(v)), 1));
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  for (const back of [false, true]) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(back ? idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]) : idx); g.computeVertexNormals();
    sk.geo(g, { paint: (x, y, z, i) => [L.bottom, HEM(hem[i]), 0, back ? 0.72 : 1], bone: (x, y) => { const W = new Map([[B.torso, 1]]); if (y < 1.0) W.set(B.body, sm(1.0, 0.88, y) * 0.7); return W; } });
  }
};
// the end of the sari drawn up over her hair
const veil = (sk, far) => {
  const P = [
    ell([0, 1.622, -0.012], [0.109, 0.137, 0.127], { bone: B.head, k: 0.03, j: 0.03 }), ell([0, 1.588, -0.102], [0.075, 0.075, 0.08], { bone: B.head, k: 0.05 }),
    loft([[1.2, -0.085, -0.15, 0.125], [1.34, -0.06, -0.148, 0.135], [1.44, 0.0, -0.13, 0.125], [1.53, 0.012, -0.12, 0.103], [1.6, 0.02, -0.11, 0.1]], { axis: 'y', bone: B.torso, k: 0.04, j: 0.05, sq: 2.3 }),
    carve(ell([0, 1.578, 0.1], [0.088, 0.138, 0.122]), 0.016), carve(ell([0, 1.44, 0.08], [0.075, 0.13, 0.12]), 0.02), cut([0, 1.215, -0.1], [0, -1, 0], 0.3),
  ];
  const fold = (x, y, z) => 0.0045 * Math.sin(Math.atan2(x, -z) * 8 + y * 10) * sm(1.62, 1.4, y) + 0.003 * Math.sin(y * 50 + Math.abs(x) * 55 + z * 30);
  sk.field(new Field(P, fold), [{ cell: cell(far, 0.018, 0.031) }], (x, y, z, n) => { const e = Math.hypot(x / 0.088, (y - 1.578) / 0.138, (z - 0.1) / 0.122) - 1; return [L.bottom, HEM(Math.min(e * 0.1, y - 1.215)), 0, n[2] > 0.35 && e < 0.12 && Math.hypot(x, y - 1.6) < 0.1 ? 0.62 : 1]; });
};
const hijab = (sk, far) => {
  const P = [
    ell([0, 1.615, -0.006], [0.107, 0.138, 0.124], { bone: B.head, k: 0.03, j: 0.03 }),
    loft([[1.33, 0.115, -0.13, 0.15], [1.4, 0.11, -0.125, 0.155], [1.47, 0.09, -0.11, 0.115], [1.53, 0.085, -0.1, 0.095], [1.58, 0.075, -0.1, 0.095]], { axis: 'y', bone: B.torso, k: 0.045, j: 0.04, sq: 2.2 }),
    carve(ell([0, 1.6, 0.105], [0.071, 0.104, 0.1]), 0.014), cut([0, 1.345, 0], [0, -1, 0], 0.3),
  ];
  sk.field(new Field(P, (x, y, z) => 0.0042 * Math.sin(y * 66 + Math.abs(x) * 34 + z * 22 + Math.sin(x * 18) * 1.3) * sm(1.6, 1.5, y)), [{ cell: cell(far, 0.018, 0.031) }], (x, y) => [L.scarf, HEM(y - 1.345), 0, 1]);
};
// ---- on the head ----
const HY = 1.608; // (the head joint's height)
const hat = (style) => (sk, far) => {
  const c = cell(far, 0.0125, 0.026), bone = B.head;
  if (style === 'turban') {
    // a length of cloth wound round and round, each turn lapping the last, dipping over one ear, an end left hanging
    const P = [loft([[HY + 0.03, 0.1, -0.114, 0.094], [HY + 0.05, 0.119, -0.13, 0.112], [HY + 0.085, 0.13, -0.142, 0.125], [HY + 0.125, 0.12, -0.134, 0.118], [HY + 0.158, 0.085, -0.1, 0.088], [HY + 0.178, 0.03, -0.045, 0.036]], { axis: 'y', bone, k: 0.02 }), ell([0.012, HY + 0.118, 0.055], [0.05, 0.036, 0.06], { bone, k: 0.03 })];
    const turns = (x, y, z) => { const a = Math.atan2(x, z), Y = y - HY - 0.1, t = Y * 1 + 0.028 * Math.sin(a - 0.5) * (Y > 0 ? 1 : 0.6) + 0.018 * Math.cos(a * 2); return 0.0068 * (Math.abs(Math.sin(t * 74)) ** 0.8 - 0.6); };
    sk.field(new Field(P, turns), [{ cell: far ? 0.028 : 0.0132 }], (x, y, z, n) => [L.hat, 1, 0, (0.72 + 0.28 * Math.abs(Math.sin(((y - HY - 0.1) + 0.028 * Math.sin(Math.atan2(x, z) - 0.5) * (y > HY + 0.1 ? 1 : 0.6) + 0.018 * Math.cos(Math.atan2(x, z) * 2)) * 74)) ** 0.8) * (n[1] < -0.6 ? 0.6 : 1)]);
    sk.field(new Field([loft([[HY - 0.125, -0.112, -0.126, 0.042], [HY - 0.03, -0.111, -0.129, 0.036], [HY + 0.07, -0.112, -0.134, 0.022]], { axis: 'y', at: [0.022, 0, 0], bone })], (x, y) => 0.003 * Math.sin(x * 190 + y * 8)), [{ cell: c }], (x, y) => [L.hat, 1, 0, 0.92]);
  } else if (style === 'cap') {
    // a folded cotton cap: long and boat-shaped, creased along the top
    const P = [loft([[-0.135, 0.092, 0.05, 0.022, 0.12], [-0.115, 0.127, 0.028, 0.068, 0.12], [-0.05, 0.145, 0.03, 0.096, 0.16], [0.03, 0.147, 0.04, 0.094, 0.14], [0.09, 0.137, 0.052, 0.062, 0.14], [0.116, 0.11, 0.066, 0.02, 0.14]], { at: [0, HY, -0.004], bone, k: 0.02, sq: 2 }), carve(ell([0, HY + 0.157, -0.01], [0.013, 0.018, 0.14]), 0.02)];
    sk.field(new Field(P), [{ cell: far ? 0.028 : 0.0145 }], (x, y, z, n) => { const y0 = HY + 0.044 + z * 0.1; return [L.hat, HEM(Math.max(0, Math.abs(y - y0 - 0.032) * 1.2 + 0.03)), 0, n[1] < -0.6 ? 0.5 : 1 - 0.22 * Math.exp(-(((y - y0 - 0.036) / 0.0035) ** 2)) - 0.3 * Math.exp(-((x / 0.01) ** 2)) * sm(0.6, 0.9, n[1])]; });
  } else {
    const P = [loft([[HY + 0.045, 0.106, -0.12, 0.1], [HY + 0.075, 0.11, -0.124, 0.104], [HY + 0.112, 0.094, -0.108, 0.09], [HY + 0.138, 0.05, -0.06, 0.05], [HY + 0.143, 0.02, -0.03, 0.02]], { axis: 'y', bone, k: 0.02, sq: 2.1 })];
    sk.field(new Field(P), [{ cell: c }], (x, y, z, n) => [L.hat, HEM(y - HY - 0.045), 0, (n[1] < -0.6 ? 0.5 : 1) * (0.93 + 0.07 * Math.sin(Math.atan2(x, z) * 40) * Math.sin(y * 420))]);
  }
};
// hair: a shell over the skull with a real hairline — across the forehead, down past the temples to the sideburns,
// round behind the ears to the nape — with body and locks to it. man: short, parted at the side; kid: a thick
// uneven fringe; woman: parted in the middle and drawn back to a bun, or two plaits
const hair = (style, tied, wide = TYPES[style === 'old' ? 'oldman' : style].wide * 1.024) => (sk, far) => {
  const g = new THREE.SphereGeometry(1, far ? 18 : 36, far ? 12 : 26), p = g.attributes.position, bone = B.head;
  const Z = { man: { yf: 0.6, ys: 0.2, yb: -0.46, jag: 0.01, vol: 0.075, burn: 0.17 }, kid: { yf: 0.47, ys: 0.14, yb: -0.42, jag: 0.03, vol: 0.11, burn: 0.1 }, woman: { yf: 0.6, ys: 0.02, yb: -0.55, jag: 0.008, vol: 0.075, burn: 0.12 }, old: { yf: 0.74, ys: 0.2, yb: -0.46, jag: 0.02, vol: 0.045, burn: 0.18 } }[style];
  const col = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), az = Math.atan2(x, z), a = Math.abs(az);
    let line = Z.yf + (Z.ys - Z.yf) * sm(0.7, 1.3, a) + (Z.yb - Z.ys) * sm(1.75, 2.5, a);
    line -= Z.burn * Math.exp(-((a - 1.24) ** 2) / 0.026); line += Z.jag * (Math.sin(az * 13 + 1) + 0.6 * Math.sin(az * 29)) * (1 - sm(1.2, 2.2, a) * 0.6);
    if (style === 'man' || style === 'old') line += 0.07 * Math.exp(-((a - 0.66) ** 2) / 0.05); // the corners of a man's hairline
    if (style === 'woman') line += 0.08 * Math.exp(-(az * az) / 0.025);
    const on = sm(line - 0.1, line + 0.2, y);
    let s = 1.045 + Z.vol * Math.max(0, y) + 0.016 * Math.sin(az * 9 + y * 6) * Math.max(0, y + 0.2) + 0.008 * Math.sin(az * 21 - y * 9);
    const part = style === 'man' || style === 'old' ? Math.exp(-((x - 0.3) ** 2) / 0.003) * sm(-0.3, 0.2, z) * sm(0.45, 0.7, y) : style === 'woman' ? Math.exp(-(x * x) / 0.0018) * sm(-0.5, 0.0, z) * sm(0.35, 0.65, y) : 0;
    s -= 0.026 * part;
    if (style === 'kid') s += 0.035 * sm(0.3, 0.8, z) * sm(0.25, 0.55, y) + 0.02 * Math.sin(az * 6 + 1) * sm(0.5, 0.9, y);
    const k = 0.72 + (s - 0.72) * on;
    p.setXYZ(i, x * wide * k * squareOff(y), HY + y * 0.116 * k + 0.008, z * 0.102 * (z < 0 ? 1.08 : 1) * k);
    col.push([L.hair, 1, 0, (0.72 + 0.28 * sm(0, 0.8, on)) * (1 - 0.45 * part)]);
  }
  g.computeVertexNormals(); fixSeam(g);
  sk.geo(g, { bone, paint: (x, y, z, i) => col[i] });
  if (tied === 'bun') sk.field(new Field([ell([0, HY - 0.018, -0.13], [0.045, 0.042, 0.036], { bone, k: 0.01 }), ell([0, HY + 0.0, -0.105], [0.05, 0.05, 0.03], { bone, k: 0.02 })], (x, y, z) => 0.003 * Math.sin(Math.atan2(x, y - HY + 0.018) * 3 + Math.hypot(x, y - HY + 0.018) * 230 + z * 10)), [{ cell: cell(far, 0.013, 0.026) }], () => [L.hair, 1, 0, 1]);
  if (tied === 'plaits') for (const s of [-1, 1]) {
    const n = 7, P = []; for (let k = 0; k < n; k++) for (const o of [-1, 1]) P.push(ell([s * (0.078 + k * 0.0045) + o * 0.0085, HY - 0.05 - k * 0.029 - (o > 0 ? 0.0145 : 0), -0.066 + k * 0.004], [0.0145 - k * 0.0007, 0.021, 0.0155 - k * 0.0007], { bone: k < 4 ? bone : B.torso, k: 0.006, j: 0.04, rot: [0, 0, o * 0.5] }));
    P.push(cap([s * 0.11, HY - 0.262, -0.04], [s * 0.112, HY - 0.3, -0.036], 0.011, 0.005, { bone: B.torso, k: 0.004 }));
    sk.field(new Field(P), [{ cell: cell(far, 0.0088, 0.022) }], () => [L.hair, 1, 0, 1]);
    for (const y of [-0.05, -0.252]) sk.geo(new THREE.TorusGeometry(0.0135, 0.0055, 5, 12).rotateX(Math.PI / 2), { bone: y > -0.1 ? bone : B.torso, slot: L.red, b: 1, m: place([s * (y > -0.1 ? 0.077 : 0.109), HY + y, y > -0.1 ? -0.068 : -0.042]) });
  }
};
// ---- the face ----
const _bm = new THREE.Matrix4(), _be = new THREE.Euler();
const turned = (g, rx, ry, rz, x, y, z) => g.applyMatrix4(_bm.makeRotationFromEuler(_be.set(rx, ry, rz, 'YZX')).setPosition(x, y, z));
// the face's skin goes partly with the nose and the jaw, so no two people need look alike (see Body.wear)
const faceHold = (x, y, z) => { const X = x, Y = y - HY, wn = Math.exp(-((X / 0.02) ** 2)) * sm(0.012, -0.004, Y) * sm(-0.052, -0.038, Y) * sm(0.06, 0.08, z), wj = sm(-0.028, -0.066, Y) * (1 - wn); return new Map([[B.head, 1 - wn - wj], [B.nose, wn], [B.jaw, wj]]); };
const put = (sk, g, o) => { const n = sk.n; sk.geo(g, { m: place([0, HY, 0]), b: 1, ...o }); const t = g.attributes.aTint; if (t) for (let i = 0; i < t.count; i++) sk.tint(n + i, [t.getX(i), t.getY(i), t.getZ(i)]); };
const face = (type) => (sk, far) => {
  const H = headGeo(type), kid = type === 'kid', fem = type === 'woman' || type === 'oldwoman', old = H.T.age > 0, low = (y) => (y < 0.008 ? 0.008 + (y - 0.008) * H.T.low : y);
  put(sk, far ? headGeo(type, 32, 28).geo : H.geo, { bone: faceHold, slot: L.skin });
  for (const s of [-1, 1]) {
    // an eye: the white, the iris, the pupil and a glint, set into its socket under lids that wrap round the ball
    const ex = s * FACE.eyeX, ey = FACE.eyeY, rE = FACE.eyeR * (kid ? 1.12 : fem ? 1.04 : 1), ez = H.surf(ex, ey, 0.004) + 0.0046 - rE, turn = s * 0.16, tilt = s * (old ? 0.02 : 0.08), front = ez + rE, ir = kid ? 0.0074 : 0.0068;
    const ball = new THREE.SphereGeometry(1, far ? 8 : 12, far ? 5 : 8);
    if (!far) put(sk, ball.clone().scale(rE, rE, rE).translate(ex, ey, ez), { bone: B.head, slot: L.white });
    put(sk, ball.clone().scale(ir, ir, 0.0019).rotateY(turn * 0.45).translate(ex - s * 0.0002, ey - 0.0003, front - 0.0011), { bone: B.head, slot: L.iris });
    if (!far) {
      put(sk, ball.clone().scale(0.0031, 0.0031, 0.0012).translate(ex - s * 0.0002, ey - 0.0003, front + 0.0005), { bone: B.head, slot: L.dark });
      put(sk, new THREE.SphereGeometry(0.00115, 6, 4).translate(ex + 0.0021, ey + 0.0024, front + 0.0009), { bone: B.head, slot: L.glint });
      const rL = rE + 0.0011, hU = fem || kid ? 0.0064 : old ? 0.0046 : 0.0056, hL = 0.0064, lid = [0.88, 0.82, 0.83], tinted = (g) => { const n = g.attributes.position.count, t = new Float32Array(n * 3); for (let i = 0; i < n; i++) t.set(lid, i * 3); g.setAttribute('aTint', new THREE.BufferAttribute(t, 3)); return g; };
      put(sk, turned(tinted(new THREE.SphereGeometry(rL, 14, 5, 0, Math.PI, 0, Math.PI / 2)), -Math.asin(hU / rL), turn, tilt, ex, ey, ez), { bone: B.lids, slot: L.skin });
      put(sk, turned(tinted(new THREE.SphereGeometry(rL, 14, 4, 0, Math.PI, Math.PI / 2, Math.PI / 2)), Math.asin(hL / rL), turn, tilt, ex, ey, ez), { bone: B.head, slot: L.skin });
      put(sk, turned(new THREE.TorusGeometry(rL + 0.0002, fem ? 0.00115 : kid ? 0.001 : 0.0008, 3, 14, Math.PI).rotateX(Math.PI / 2), -Math.asin(hU / rL) + 0.02, turn, tilt, ex, ey, ez), { bone: B.lids, slot: L.lash });
    }
    // brows: a soft arch of hair, thick at the inner end and thinning to the tail
    const bw = fem ? 0.62 : kid ? 0.62 : old ? 1.15 : 0.95, R = [], K = far ? 3 : 8;
    for (let k = 0; k <= K; k++) { const t = k / K, e = k === 0 || k === K ? 0.35 : 1; R.push([s * (0.0145 + t * 0.0385), 0.0318 + 0.0062 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.6) - 0.0165 * Math.max(0, t - 0.72) + (fem || kid ? 0.0016 : 0), (0.0062 - 0.0036 * t) * bw * e, (fem || kid ? 0.0009 : old ? 0.0019 : 0.0013) * e]); }
    put(sk, ridge(H, s > 0 ? R : R.reverse(), 0.0003, far ? 4 : 8), { bone: B.head, slot: L.brow });
    if (!far) { const e = earGeo().clone(); e.applyMatrix4(place([s * (H.T.wide - 0.0035), -0.004, -0.012], [0, s > 0 ? -0.3 : Math.PI + 0.3, 0], old ? 1.12 : 1)); put(sk, e, { bone: B.head, slot: L.skin }); }
    else sk.geo(new THREE.SphereGeometry(1, 6, 5), { bone: B.head, slot: L.skin, b: 1, m: place([s * H.T.wide, HY - 0.004, -0.012], [0, -s * 0.3, 0], [0.006, 0.028, 0.017]) });
  }
  if (!far) { const R = []; for (let k = 0; k <= 10; k++) { const t = (k / 10) * 2 - 1, ax = Math.abs(t) * 0.0225; R.push([t * 0.0225, low((-0.555 + 0.075 * (ax / 0.0234) ** 2) * 0.116 + 0.008), 0.00125 * (1 - 0.6 * t * t), 0.0003]); } put(sk, ridge(H, R, -0.0001, 6), { bone: faceHold, slot: L.lash }); }
};
const beard = (type) => (sk, far) => put(sk, beardGeo(type, far), { bone: faceHold, slot: L.brow });
const moustache = (type) => (sk, far) => {
  // full in the middle, combed to either side, the tips just lifting
  const H = headGeo(type), M = [], K = far ? 6 : 14;
  for (let k = 0; k <= K; k++) { const t = (k / K) * 2 - 1, a = Math.abs(t), e = k === 0 || k === K ? 0.2 : 1; M.push([t * 0.0315, -0.0445 - 0.0095 * a ** 1.6 + 0.0045 * sm(0.72, 1, a), (0.0088 - 0.0058 * a * a - 0.0016 * Math.exp(-((t / 0.08) ** 2))) * e, (0.0033 - 0.0022 * a * a) * e]); }
  put(sk, ridge(H, M, 0.0005, far ? 5 : 8), { bone: faceHold, slot: L.brow });
};
const mark = (kind) => (sk, far) => { // a bindi; a priest's tilak
  if (far) return;
  const H = headGeo('woman'), z = H.surf(0, 0.043);
  if (kind === 'bindi') sk.geo(new THREE.SphereGeometry(1, 10, 6), { bone: B.head, slot: L.red, b: 1, m: place([0, HY + 0.043, z + 0.0004], [0, 0, 0], [0.0042, 0.0042, 0.0014]) });
  else for (const [x, sl] of [[-0.007, L.gold], [0, L.red], [0.007, L.gold]]) sk.geo(new THREE.SphereGeometry(1, 8, 6), { bone: B.head, slot: sl, b: 1, m: place([x, HY + 0.058, headGeo('man').surf(x, 0.058) + 0.0004], [-0.12, 0, 0], [0.0021, 0.018, 0.0013]) });
};
const bangles = (sk, far) => { if (far) return; for (const i of SIDES) for (let k = 0; k < 5; k++) sk.geo(new THREE.TorusGeometry(0.0295 - k * 0.0002, 0.0026, 4, 12).rotateX(Math.PI / 2), { bone: B.elbow[i], slot: k % 2 ? L.gold : L.red, b: 1, m: BIND[B.elbow[i]].clone().multiply(place([0, -0.205 - k * 0.0078, 0], [Math.sin(k * 2) * 0.12, 0, Math.cos(k * 3) * 0.12])) }); };
const jewels = (sk, far) => { if (far) return; for (const s of [-1, 1]) sk.geo(new THREE.SphereGeometry(0.0042, 8, 6), { bone: B.head, slot: L.gold, b: 1, m: place([s * 0.0815, HY - 0.033, -0.004]) }); sk.geo(taperTube([[-0.056, 1.462, 0.0], [-0.045, 1.425, 0.058], [0, 1.385, 0.092], [0.045, 1.425, 0.058], [0.056, 1.462, 0.0]], 0.0017, 0.0017, 5), { bone: B.torso, slot: L.gold, b: 1 }); };

// ---------------- the kinds ----------------
const lum = (c) => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.59 + k.b * 0.11; };
// who they are, from how the game describes them
export function traits(o) {
  const saree = (o.dress ?? 'pants') === 'saree', small = (o.k ?? 1) < 0.8, grey = !!o.hair && lum(o.hair) > 0.25;
  return { saree, small, grey, type: small ? 'kid' : saree ? (grey ? 'oldwoman' : 'woman') : grey ? 'oldman' : 'man' };
}
export function kindOf(o) {
  const t = traits(o);
  return [o.dress ?? 'pants', o.sleeves === 'short', o.pallu !== false, !!o.vest, !!o.beard, !!o.mustache, o.headwear ?? '', t.type, !!o.braids, !!o.hijab, !!o.veil, !!o.tilak].join('|');
}
// the names of the pieces a kind is made of
function piecesOf(o) {
  const t = traits(o), d = o.dress ?? 'pants', out = [], add = (...n) => out.push(...n), short = o.sleeves === 'short';
  if (t.saree) {
    add(t.small ? 'blouse:1' : 'blouse:0', 'wrap', 'neck:1', 'arms:1', 'hands:1', 'feet');
    if (o.pallu !== false) add(t.small ? 'bodice' : 'midriff', t.small ? 'pallu:1' : 'pallu:0'); else add('bodice');
    if (o.hijab) add('hijab'); else { add('hairW:' + (o.braids ? 'plaits' : o.veil && t.small ? '' : 'bun')); if (o.veil) add('veil'); }
    if (!t.small) { add('bangles'); if (!o.hijab) add('jewels', 'bindi'); }
  } else {
    const hem = { kurta: 0.45, dhoti: 0.62, shorts: 0.72 }[d] ?? 0.8, collar = d === 'pants' || d === 'shorts';
    add(`shirt:${hem}:${+short}:${+collar}`, 'neck:0', 'feet', 'hands:0', short ? 'arms:0' : 'wrists', `legs:${d === 'kurta' ? 'pants' : d}:${hem}`);
    if (d === 'shorts') add('shins'); else if (d === 'dhoti') add('calves');
    if (o.vest) add('vest');
    if (o.headwear) add(o.headwear);
    if (o.headwear !== 'turban') add('hair:' + (t.small ? 'kid' : t.grey ? 'old' : 'man'));
    if (o.tilak) add('tilak');
  }
  add('face:' + t.type);
  if (o.beard) add('beard:' + t.type);
  if (o.mustache) add('moustache:' + t.type);
  return out;
}
const wrists = (sk, far) => { const P = []; for (const i of SIDES) P.push(cap(along(EL[i], HA[i], 0.17), along(EL[i], HA[i], 0.272), 0.028, 0.0245, { bone: B.elbow[i], k: 0.01 })); sk.field(new Field(P), [{ cell: cell(far, 0.0125, 0.026) }], () => [L.skin, 1, 0, 1]); };

const MAKERS = {
  blouse: (c) => blouse(+c), pallu: (c) => pallu(+c), wrap, feet, hijab, veil, bangles, jewels, vest, wrists, midriff: midriff(true), bodice: midriff(false), shins: legs(1), calves: legs(0), bindi: mark('bindi'), tilak: mark('tilak'),
  turban: hat('turban'), cap: hat('cap'), topi: hat('topi'), neck: (f) => neck(+f), arms: (f) => arms(+f ? 0.09 : 0.1, +f), hands: (f) => hands(+f),
  shirt: (hem, short, collar) => shirt(+hem, +short ? 0.15 : 0.5, +collar), legs: (kind, hem) => trousers(kind, +hem + (kind === 'dhoti' ? 0.12 : 0.055)), hair: (s) => hair(s), hairW: (tied) => hair('woman', tied), face, beard, moustache,
};
class Figure extends Skin {
  constructor() { super(); this.tin = new Map(); }
  tint(i, rgb) { this.tin.set(i, rgb); }
}
// one piece, by its name (this runs in the workers: see sculptwork.js)
export function sculptPiece(name, far) {
  const [n, ...a] = name.split(':'), make = a.length ? MAKERS[n](...a) : MAKERS[n], s = new Figure();
  make(s, far);
  const q = s.arrays(), aT = (q.aT = new Uint8Array(s.n * 4).fill(204)); // (1 is 204: up to a quarter brighter)
  for (const [i, t] of s.tin) for (let c = 0; c < 3; c++) aT[i * 4 + c] = Math.min(255, Math.round(t[c] * 204));
  return q;
}
// one kind's geometry: its pieces run together (empty till they've come). part: 'head' only what's on the head's
// joints, 'body' the rest (for the boy, whose head is hidden when we look out of his own eyes)
export function figure(o, far = false, part = null) {
  const names = piecesOf(o).filter((n) => !part || (part === 'head') === /^(face|hair|beard|moust|tilak|bindi|cap|topi|turban)/.test(n)).map((n) => n + (far ? '~' : ''));
  const g = new THREE.BufferGeometry();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.5); g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.8, 0, -0.6), new THREE.Vector3(0.8, 1.85, 0.6));
  track(Promise.all(names.map(sculpt)).then((list) => {
    const n = list.reduce((s, q) => s + q.position.length / 3, 0), out = {}, index = new (n > 65535 ? Uint32Array : Uint16Array)(list.reduce((s, q) => s + q.index.length, 0));
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight', 'aS', 'aT']) out[k] = new list[0][k].constructor(n * (k === 'position' ? 3 : 4));
    let v = 0, i = 0;
    for (const q of list) { for (const k in out) out[k].set(q[k], v * (k === 'position' ? 3 : 4)); for (const j of q.index) index[i++] = j + v; v += q.position.length / 3; }
    fill(g, { ...out, index });
  }));
  return g;
}

// ---------------- the dyes ----------------
// Two rows for each slot: its colour and what it's made of (roughness, + 2 for skin, + 4 for hair, + 6 for cloth);
// then the colour of its border and the pattern woven or printed on it, with how wide the border is after the point (0 none, 1 a border, 2 checks, 3 stripes,
// 4 small motifs with a border).
export function paletteOf(o) {
  const pal = new Float32Array(SLOTS * 8), c = new THREE.Color(), t = traits(o);
  const set = (s, col, rough, kind = 0, trim = null, pat = 0) => { c.set(col); pal.set([c.r, c.g, c.b, rough + kind * 2], s * 8); c.set(trim ?? col); pal.set([c.r, c.g, c.b, pat], s * 8 + 4); };
  const mixC = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString(), top = o.top ?? '#efe9dc', bottom = o.bottom ?? '#eeeae0', d = o.dress ?? 'pants';
  // (always the same for the same clothes: people dressed alike look alike)
  let h = 7; for (const ch of String(top) + bottom) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  set(L.skin, o.skin ?? '#8a5a3c', 0.56, 1);
  if (t.saree) {
    // a sari has a woven border: gold, or a deep colour on a pale one; some have small motifs all over
    const pale = lum(bottom) > 0.42, trim = pale ? (lum(top) < 0.4 ? top : '#a8322a') : ['#d8a83a', '#e0b85a', mixC(top, '#d8a83a', 0.3)][h % 3];
    set(L.bottom, bottom, 0.78, 3, trim, (h % 3 === 1 ? 4 : 1) + 0.13); set(L.top, top, 0.8, 3, mixC(top, trim, 0.75), 1.07);
  } else {
    const plain = lum(top) > 0.62; // (white and cream stay plain)
    set(L.top, top, 0.88, 3, d === 'kurta' || d === 'dhoti' ? mixC(top, '#8a6a3a', plain ? 0.22 : 0.3) : mixC(top, lum(top) > 0.3 ? '#2a3040' : '#f0ead8', 0.32), d === 'pants' && !plain ? [2, 3, 0][h % 3] : d === 'kurta' || d === 'dhoti' ? 1.07 : 0);
    set(L.bottom, bottom, 0.9, 3, d === 'dhoti' ? (lum(bottom) > 0.5 ? ['#9a5a2a', '#7a2a2a', '#3a5a7a', '#b08a3a'][h % 4] : mixC(bottom, '#f0e0b0', 0.5)) : bottom, d === 'dhoti' ? 1.09 : 0);
  }
  const hc = o.hair ?? '#17110d'; set(L.hair, mixC(hc, '#5a4636', lum(hc) < 0.02 ? 0.12 : 0), 0.52, 2); set(L.brow, o.hair && o.hair !== '#17110d' ? mixC(hc, '#6a6058', 0.15) : '#1a120d', 0.85, 2);
  set(L.sandal, ['#4a3222', '#3b2a1e', '#5a3a24'][h % 3], 0.75); set(L.white, '#e6dccb', 0.2); set(L.iris, o.eyes ?? '#3a2314', 0.16); set(L.dark, '#050303', 0.1); set(L.glint, '#ffffff', 0.1); pal[L.glint * 8 + 3] = -1; set(L.lash, '#150d0a', 0.6);
  set(L.hat, o.turban ?? '#f2efe6', 0.88, 3, o.headwear === 'cap' ? mixC(o.turban ?? '#f2efe6', '#000000', 0.12) : null, 0); set(L.scarf, o.vest ?? o.hijab ?? '#6b4a2e', 0.9, 3, o.vest ? mixC(o.vest, '#d8b070', 0.4) : null, o.vest ? 1.05 : 0);
  set(L.red, '#b0141c', 0.35); set(L.gold, '#d8a63a', 0.28);
  return pal;
}
