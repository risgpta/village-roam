// The animals' bodies. Each kind is a page of measurements — the top and bottom line of the barrel, the neck and
// the face, where the shoulder, elbow, knee and fetlock sit and how thick the leg is at each, the set of the ears,
// the curl of the horns — from which one continuous skin is sculpted (sculpt.js), once per kind, and shared by every
// animal of it; each has only its own joints and its own coat (coat.js). An animal is a single draw.
// Measurements are in metres in the body's own frame: x to its left, y up from the body's joint (which stands
// `H` above the ground), z forward.
import * as THREE from 'three';
import { cap, ell, loft, Field, place, sm, fill } from './sculpt.js';
import { sculpt, forget, whenNeeded } from './sculptpool.js';
import { S } from './coat.js';
import { taperTube } from './shapes.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const I4 = new THREE.Matrix4();
const joint = (parent, p) => { const g = new THREE.Group(); g.position.set(...p); parent?.add(g); return g; };
const sub = (a, b) => a.map((v, i) => v - b[i]);

// ---------------- one skinned mesh on an animal's joints ----------------
const KINDS = new Map();
export const beastKinds = () => KINDS;
const _c = new THREE.Vector3(), _p = new THREE.Vector3(), _m0 = new THREE.Matrix4();
// bones: its joints, as they stand now (that's how it was sculpted); size: a sphere it fits in, [y, z, radius]
export function dress(kind, root, bones, material, [cy, cz, R]) {
  let K = KINDS.get(kind);
  if (!K) {
    root.updateMatrixWorld(true);
    const inv = _m0.copy(root.matrixWorld).invert(), ball = new THREE.Sphere(V(0, cy, cz), R), box = new THREE.Box3(V(-R * 0.5, 0, cz - R), V(R * 0.5, cy + R * 0.8, cz + R));
    K = { inv: bones.map((b) => new THREE.Matrix4().multiplyMatrices(inv, b.matrixWorld).invert()), ball, box, far: Math.max(9, R * 10) ** 2, who: [] }; // (who: the first of them, till their skin is asked for)
    for (const k of ['hi', 'lo']) { const g = (K[k] = new THREE.BufferGeometry()); g.boundingSphere = ball; g.boundingBox = box; }
    whenNeeded((x, z) => K.who.some((r) => { r.updateWorldMatrix(true, false); const e = r.matrixWorld.elements; return Math.hypot(e[12] - x, e[14] - z) < 90; }),
      () => { K.who = null; return Promise.all([['hi', `beast:${kind}`], ['lo', `beast:${kind}~`]].map(([k, name]) => sculpt(name).then((q) => { fill(K[k], q); forget(name); }))); });
    KINDS.set(kind, K);
  }
  K.who?.push(root);
  const m = new THREE.SkinnedMesh(K.hi, material);
  m.bind(new THREE.Skeleton(bones, K.inv), I4);
  m.boundingSphere = K.ball; m.boundingBox = K.box; // (set, so they're never worked out from the bent skin)
  m.castShadow = true;
  m.userData.keep = true;
  // a good way off it's drawn with the coarser skin (which one is settled as it's drawn, for the frame after)
  m.onBeforeRender = (r, s, cam) => {
    const d = _c.setFromMatrixPosition(m.matrixWorld).distanceToSquared(_p.setFromMatrixPosition(cam.matrixWorld)), k = K.far * m.matrixWorld.getMaxScaleOnAxis() ** 2;
    if (m.geometry === K.hi ? d > k * 1.15 : d < k) m.geometry = m.geometry === K.hi ? K.lo : K.hi;
  };
  root.add(m);
  return m;
}
// (the coarser skins aren't on anything at first: on plain meshes, for the pass that sends everything to the GPU)
export function beastMeshes(g) { const m = new THREE.MeshBasicMaterial(); for (const K of KINDS.values()) for (const k of ['hi', 'lo']) g.add(new THREE.Mesh(K[k], m)); return g; }

// ---------------- small finished shapes ----------------
// an ear: a cupped leaf, its back in the coat and its inside paler, standing on its base, opening toward +z
const EARS = new Map();
export function ear(len, wid, { cup = 0.5, tip = 0.6, curl = 0, fold = 0, inner = S.pink, outer = 0, n = 9 } = {}) {
  const key = [len, wid, cup, tip, curl, fold, inner, outer, n].join();
  if (EARS.has(key)) return EARS.get(key);
  const pos = [], idx = [], W = 6, side = [];
  for (const face of [1, -1]) {
    const o = pos.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= W; j++) {
      const u = i / n, v = (j / W) * 2 - 1, w = wid * 0.5 * (0.62 + 0.38 * Math.sin(Math.min(1, u * 1.9) * Math.PI / 2)) * Math.pow(Math.max(0, 1 - Math.pow(u, 1.2 + tip * 2)), 0.62) + 1e-4;
      const y = u * len, z = cup * w * (v * v - 0.6) * (1 - u * 0.4) + curl * u * u * len + (face < 0 ? -1 : 1) * 0.045 * wid * (1 - v * v) * (1 - u) ** 0.5 * 0.5;
      const f = fold ? Math.max(0, u - 0.45) : 0; // (a dropped tip)
      pos.push(v * w, y - f * f * len * fold * 1.6, z + f * len * fold); side.push(face);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < W; j++) { const a = o + i * (W + 1) + j, b = a + W + 1; if (face > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.userData.paint = (x, y, z, i) => { const e = Math.abs(((i % (W + 1)) / W) * 2 - 1); return side[i] > 0 && e < 0.9 ? [inner, 0, 0, 0.3 + 0.55 * Math.min(1, y / len * 1.6)] : [outer, 0, 0, 1]; };
  EARS.set(key, g);
  return g;
}
const BALL = new THREE.SphereGeometry(1, 12, 9), BALL_LO = new THREE.SphereGeometry(1, 6, 4), LID = new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI * 0.4), LID2 = new THREE.SphereGeometry(1, 12, 4, 0, Math.PI * 2, 0, Math.PI * 0.27);
// an eye set into the face at p, looking out along n: the ball, a heavy upper lid and a lighter lower one with the
// ball's wet edge between, and the light caught in it. lidS: the colour of the lids
export function eye(sk, p, n, r, bone, { lidS = S.lid, slot = S.eye, slit = false, open = 1, far = false } = {}) {
  const N = V(...n).normalize(), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(N, V(0, 0, 0), V(0, 1, 0)));
  const c = V(...p).addScaledVector(N, -r * 0.42), M = (geoRot, s, off = [0, 0, 0]) => new THREE.Matrix4().compose(V(...off).applyQuaternion(q).add(c), q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...geoRot))), V(...s));
  sk.geo(far ? BALL_LO : BALL, { bone, slot, m: M([0, 0, 0], [r, r, r]) });
  if (far) return;
  if (slot !== S.eye) sk.geo(BALL, { bone, slot: S.eye, m: M([0, 0, 0], slit ? [r * 0.2, r * 0.72, r * 0.3] : [r * 0.5, r * 0.5, r * 0.3], [0, 0, r * 0.78]) });
  sk.geo(LID, { bone, slot: lidS, m: M([-0.12 - 0.35 * (1 - open), 0, 0], [r * 1.22, r * 1.14, r * 1.16]) });
  sk.geo(LID2, { bone, slot: lidS, m: M([Math.PI + 0.1, 0, 0], [r * 1.2, r * 1.1, r * 1.14]) });
  sk.geo(BALL_LO, { bone, slot: S.glint, m: M([0, 0, 0], [r * 0.17, r * 0.17, r * 0.1], [r * 0.26, r * 0.36, r * 0.9]) });
}
// a horn, or a tusk or a tine: a tube through pts, closing to a blunt point
export function horn(sk, pts, r0, r1, bone, m, { slot = S.horn, ring = 0, radial = 9 } = {}) {
  const g = taperTube(pts, r0, r1, radial), P = g.attributes.position, last = P.count - radial - 1;
  if (ring) { // (the ridges round a goat's or a buffalo's horn)
    const c = V(0, 0, 0), rows = P.count / (radial + 1);
    for (let i = 0; i < rows; i++) { c.set(0, 0, 0); for (let j = 0; j < radial; j++) c.add(_p.fromBufferAttribute(P, i * (radial + 1) + j)); c.multiplyScalar(1 / radial); const k = 1 + ring * (i % 2 ? 1 : -1) * (1 - i / rows); for (let j = 0; j <= radial; j++) { const o = i * (radial + 1) + j; _p.fromBufferAttribute(P, o).sub(c).multiplyScalar(k).add(c); P.setXYZ(o, _p.x, _p.y, _p.z); } }
  }
  { const c = V(0, 0, 0); for (let j = 0; j < radial; j++) c.add(_p.fromBufferAttribute(P, last + j)); c.multiplyScalar(1 / radial); for (let j = 0; j <= radial; j++) { _p.fromBufferAttribute(P, last + j).lerp(c, 0.9); P.setXYZ(last + j, _p.x, _p.y, _p.z); } }
  g.computeVertexNormals();
  sk.geo(g, { bone, slot, m, paint: (x, y, z, i) => [slot, 0, 0, 0.75 + 0.35 * (i / P.count)] });
}
// hooves: rounded in front, sloped, flat underneath
function hoofGeo(toes) {
  const g = new THREE.SphereGeometry(1, 12, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (y < -0.15) { const k = 1 / Math.max(0.4, Math.hypot(x, z)); if (y > -0.95) { x *= k; z *= k; } y = -0.15 - (y > -0.95 ? Math.min(0.55, (-0.15 - y)) : 0.55); } else { x *= 1 - y * 0.25; z = z * (1 - y * 0.2) - y * 0.35; } p.setXYZ(i, x * (toes ? 1 : 1), y, z); }
  g.computeVertexNormals();
  return g;
}
const HOOF = hoofGeo(true);

// ---------------- four legs ----------------
// The joints of a four-legged animal, where the measurements put them.
// B: { H, front: [shoulder, elbow, knee, fetlock, toe], hind: [hip, stifle, hock, fetlock, toe] (each [x, y, z]),
//      neck: [y, z], head: [y, z] (in the body's frame), tail: [y, z] }
export function rig4(B) {
  const root = new THREE.Group(), body = joint(root, [0, B.H, 0]);
  const legs = [];
  for (const [sx, front] of [[-1, true], [1, true], [-1, false], [1, false]]) {
    const L = (front ? B.front : B.hind).map(([x, y, z]) => [x * sx, y, z]);
    const hip = joint(body, L[0]), knee = joint(hip, sub(L[1], L[0])), ankle = joint(knee, sub(L[2], L[1]));
    legs.push({ hip, knee, ankle, front, ph: (sx > 0) === front ? 0 : Math.PI, L });
  }
  const neck = joint(body, [0, ...B.neck]), head = joint(neck, [0, B.head[0] - B.neck[0], B.head[1] - B.neck[1]]), tail = joint(body, [0, ...B.tail]);
  const bones = [body, neck, head, tail, ...legs.flatMap((l) => [l.hip, l.knee, l.ankle])];
  return { root, body, neck, head, tail, legs, bones };
}
export const BONE = { body: 0, neck: 1, head: 2, tail: 3, hip: (i) => 4 + i * 3, knee: (i) => 5 + i * 3, ankle: (i) => 6 + i * 3, more: 16 };

// Everything a four-legged kind needs beyond its joints:
//   barrel: stations of the body [z, top, bottom, half-width, widest]; flesh(P): more volumes
//   rf, rh: how thick the legs are at [shoulder, elbow, below it, knee, cannon, fetlock, toe]
//   neckL: stations along the neck, 0 at its joint … 1 at the head's; neckTo: where it runs to if not the head's joint
//   face: { pitch, st, eye: [x hint, y, z, r], … } in the head's frame, along the face
//   tailL: points [y, z, r] from the tail's joint; foot: 'cloven' 'solid' 'paw' 'pad'; paint(p, n, bone, part)
//   cells: [body, legs, head]
export function fieldOf(B) {
  const y0 = B.H, P = [], prim = (p) => (P.push(p), p), up = (p) => [p[0], p[1] + y0, p[2]];
  prim(loft(B.barrel, { at: [0, y0, 0], bone: 0, k: B.kBody ?? 0.06, sq: B.sq ?? 2.1, j: B.jBody }));
  // the neck
  const nk = B.neckTo ?? B.head, dy = nk[0] - B.neck[0], dz = nk[1] - B.neck[1], nl = Math.hypot(dy, dz), np = -Math.atan2(dy, dz);
  prim(loft(B.neckL.map(([t, ...r]) => [t * nl, ...r]), { at: [0, B.neck[0] + y0, B.neck[1]], pitch: np, bone: 1, k: B.kNeck ?? 0.07, j: B.jNeck ?? Math.min(0.05, B.neckL[2][3] * 0.35) }));
  // the face
  const hy = B.head[0] + y0, hz = B.head[1], F = B.face, fc = Math.cos(F.pitch), fs = Math.sin(F.pitch);
  const hp = (p) => [p[0], hy + p[1] * fc - p[2] * fs, hz + p[1] * fs + p[2] * fc];
  prim(loft(F.st, { at: [0, hy, hz], pitch: F.pitch, bone: 2, k: F.k ?? 0.03, sq: F.sq ?? 2.2, j: 0.02 }));
  // the legs
  const hoofAt = [];
  [[-1, true], [1, true], [-1, false], [1, false]].forEach(([sx, front], i) => {
    const L = (front ? B.front : B.hind).map(([x, y, z]) => up([x * sx, y, z])), r = front ? B.rf : B.rh, h = BONE.hip(i), kk = B.kLeg ?? 0.02;
    prim(cap(L[0], L[1], r[0], r[1], { bone: h, k: B.kHip ?? 0.06, j: r[1] * 0.5, s: [B.thin ?? 0.75, 1, 1] }));
    prim(cap(L[1], L[2], r[2], r[3], { bone: h + 1, k: kk, j: r[3] * 0.5 }));
    prim(ell(L[2], [r[3] * 1.04, r[3] * 1.35, r[3] * 1.12], { bone: h + 2, k: kk, j: r[3] * 0.5 }));
    prim(cap(L[2], L[3], r[3] * 0.92, r[4], { bone: h + 2, k: kk, j: r[3] * 0.5 }));
    prim(ell(L[3], [r[5], r[5] * 1.1, r[5] * 1.08], { bone: h + 2, k: kk }));
    prim(cap(L[3], [L[4][0], L[4][1] + r[6] * 0.5, L[4][2]], r[5] * 0.86, r[6], { bone: h + 2, k: kk }));
    if (B.foot === 'paw') {
      const f = B.paw ?? 1, w = r[6] * f;
      prim(ell([L[4][0], L[4][1] + w * 0.62, L[4][2] + w * 0.35], [w * 1.12, w * 0.62, w * 1.35], { bone: h + 2, k: w * 0.5 }));
      for (let q = 0; q < 4; q++) prim(ell([L[4][0] + (q - 1.5) * w * 0.58, L[4][1] + w * 0.42, L[4][2] + w * (1.4 - Math.abs(q - 1.5) * 0.28)], [w * 0.33, w * 0.42, w * 0.6], { bone: h + 2, k: w * 0.14 }));
    } else if (B.foot === 'pad') prim(ell([L[4][0], L[4][1] + r[6] * 0.35, L[4][2] + r[6] * (B.padZ ?? 0.35)], [r[6] * 1.22, r[6] * 0.55, r[6] * (B.padL ?? 1.3)], { bone: h + 2, k: r[6] * 0.4 }));
    hoofAt.push([L, r, h + 2, sx]);
  });
  B.flesh?.(prim, { up, hp, y0 });
  return { f: new Field(P, B.disp ?? null), y0, up, hp, nl, hy, hz, F, fc, fs, hoofAt };
}
export function quad(sk, B, far) {
  const { f, y0, up, hp, nl, hy, hz, F, fc, fs, hoofAt } = fieldOf(B);
  const zf = B.cutZ ?? hz - 0.02 * nl, yb = (B.cutY ?? -0.4) + y0, [cb, cl, ch] = B.cells, thin = Math.min(...B.rf, ...B.rh);
  const K = far ? [cb * 2.1, Math.min(cl * 2.2, thin * 1.05), ch * 2.1] : [cb * 1.2, cl * 1.15, ch * 1.12], yp = far ? null : (B.pawY ?? 0);
  const reg = [{ box: [null, B.headY != null ? B.headY + y0 : null, zf, null, null, null], cell: K[2] }, { box: [null, yb, null, null, null, zf], cell: K[0] }, { box: [null, yp || null, null, null, yb, zf], cell: K[1] }];
  if (B.headY != null) reg.push({ box: [null, null, zf, null, B.headY + y0, null], cell: K[1] });
  if (yp) reg.push({ box: [null, null, null, null, yp, zf], cell: B.pawCell ?? cl * 0.6 });
  // (the face is all bone: the neck has a hold on the back of the skull and the throat, not on the cheeks)
  const s0 = F.st[0][0], face = (x, y, z, W) => {
    const a = W.get(1), b = W.get(2);
    if (a && b && a < b) { const t = -(y - hy) * fs + (z - hz) * fc; W.set(1, a * (1 - sm(s0 * 0.9, -s0 * 0.25, t) * (1 - sm(0.75, 1, a / b)))); }
  };
  sk.field(f, reg, (x, y, z, n, b) => B.paint(x, y - y0, z, n, b, (v) => hp(v)) ?? [0, 0, 0, 1], face);
  // the tail: a tube of its own, a plume of hair where it's told to be thicker
  if (B.tailL) {
    const T = B.tailL, C = new THREE.CatmullRomCurve3(T.map((v) => V(0, B.tail[0] + v[0] + y0, B.tail[1] + v[1])), false, 'centripetal'), n = (T.length - 1) * (far ? 2 : 4), R = far ? 5 : 9, g = new THREE.TubeGeometry(C, n, 1, R, false), q = g.attributes.position;
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * (T.length - 1), a = Math.min(T.length - 2, Math.floor(u)), h = u - a, r = (T[a][2] + (T[a + 1][2] - T[a][2]) * h * h * (3 - 2 * h)) * (i === n ? 0.25 : 1), c = C.getPointAt(i / n);
      for (let j = 0; j <= R; j++) { const o = i * (R + 1) + j; q.setXYZ(o, c.x + (q.getX(o) - c.x) * r, c.y + (q.getY(o) - c.y) * r, c.z + (q.getZ(o) - c.z) * r); }
    }
    g.computeVertexNormals();
    { const N = g.attributes.normal; for (let i = 0; i <= n; i++) { const a = i * (R + 1), b = a + R, v = V(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); } }
    sk.geo(g, { bone: 3, paint: (x, y, z, i) => B.paint(x, y - y0, z, [g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i)], 3, hp) ?? [0, 0, 0, 1] });
  }
  // hooves
  if (B.foot === 'cloven' || B.foot === 'solid') for (const [L, r, b, sx] of hoofAt) {
    const t = L[4], w = r[6] * (B.hoofK ?? 1.12), h = (B.hoofH ?? 0.95) * w, y = t[1] + h * 0.7;
    if (B.foot === 'solid') sk.geo(HOOF, { bone: b, slot: S.hoof, m: place([t[0], y, t[2] + w * 0.12], [0, 0, 0], [w, h, w * 1.18]) });
    else for (const q of far ? [0] : [-1, 1]) sk.geo(HOOF, { bone: b, slot: S.hoof, m: place([t[0] + q * w * 0.5, y, t[2] + w * 0.2], [0, q * -0.12, 0], [q ? w * 0.53 : w, h, w * 1.25]) });
    void sx;
  }
  // eyes, nostrils and the line of the mouth
  if (F.eye) for (const sx of [-1, 1]) {
    const [dx, ey, ez, er] = F.eye, o = hp([sx * 1, ey, ez]), d = [-sx, 0, 0], p = f.hit(o, d), n = f.normal(...p, er * 0.5);
    eye(sk, p, [n[0] * 0.8 + sx * dx, n[1] * 0.35, n[2] * 0.6 + fc * (1 - dx) * 0.7], er, 2, { ...F.eyeO, far });
  }
  if (!far) {
    if (F.mouth) for (const sx of [-1, 1]) sk.stroke(f, F.mouth.map(([x, y, z]) => f.onto(...hp([sx * x, y, z]))), F.mouthW ?? 0.005, { bone: F.mouthBone ?? 2, slot: S.lid, lift: 0.0006 });
    if (F.nostril) for (const sx of [-1, 1]) { const [x, y, z, r, rot = 0.5] = F.nostril, p = f.onto(...hp([sx * x, y, z])); sk.geo(BALL_LO, { bone: 2, slot: S.lid, m: place(p, [F.pitch, 0, sx * rot], [r * 0.6, r, r * 0.45]) }); }
  }
  if (F.ears) for (const sx of [-1, 1]) {
    const E = F.ears, [x, y, z] = E.at, [rx, ry, rz] = E.rot, p = hp([sx * x, y, z]);
    const g = ear(E.len, E.wid, { ...E, ...(far ? { n: 4 } : {}) });
    sk.geo(g, { bone: E.bones ? E.bones[sx < 0 ? 0 : 1] : 2, paint: g.userData.paint, m: place(p, [rx, sx * ry, -sx * rz], [sx, 1, 1], 'ZYX') });
  }
  B.more?.(sk, { f, hp, up, far, y0 });
}
export { S, sm, cap, ell, loft, Field, place, BALL, BALL_LO };
export const m4 = (p, r, s, o) => place(p, r, s, o);
