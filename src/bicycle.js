// A small black roadster bicycle the boy can ride: spoked wheels, steerable fork, turning cranks,
// and an IK pose that puts his feet on the pedals and hands on the handlebar.
import * as THREE from 'three';
import { mergeGeometries, keepArrays } from './merge.js';
import { ellipsoid } from './shapes.js';
import { consolidateFlat } from './vehicles.js';
import { std, newPaint, M, Lights, lensGeo, plateSlot, sheet, loft, bar, rod, pipe, guard } from './bodywork.js';

const WR = 0.3; // wheel radius
export const BIKE = {
  WR,
  rear: new THREE.Vector3(0, WR, -0.3),
  front: new THREE.Vector3(0, WR, 0.64),
  bb: new THREE.Vector3(0, 0.27, 0.14), // crank axle
  crank: 0.11,
  saddle: new THREE.Vector3(0, 0.66, -0.06),
  bar: new THREE.Vector3(0, 0.84, 0.42), // hand grips (x = ±0.22)
  head: new THREE.Vector3(0, 0.58, 0.54),
};

function tube(a, b, r) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// a spoked wheel: a rounded tyre with a knobbly tread, a box-section rim, 28 crossed spokes, hub flanges, a valve
function wheel(mats, fat = 1) {
  const g = new THREE.Group();
  const tr = 0.022 * fat;
  // (the tyre and its low tread are one piece, as are the rim, the spokes and the hub; cached, whatever the bike)
  const key = fat;
  if (WHEELS.has(key)) { const W = WHEELS.get(key); for (const [geo, m] of [[W.rub, mats.rubber], [W.rim, mats.chrome]]) { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); } return g; }
  const rub = [new THREE.TorusGeometry(WR - tr, tr, 9, 44).rotateY(Math.PI / 2)];
  const nk = fat > 1.4 ? 56 : 0; // (the motorbike's tyres are blocky, the bicycle's are smooth ribs)
  for (let i = 0; i < nk; i++) rub.push(new THREE.BoxGeometry(tr * 1.0, 0.007, 0.022).rotateY(i % 2 ? 0.35 : -0.35).translate(i % 2 ? tr * 0.4 : -tr * 0.4, WR - 0.0045, 0).rotateX((i / nk) * Math.PI * 2));
  if (!nk) for (const o of [-0.45, 0, 0.45]) rub.push(new THREE.TorusGeometry(WR - tr * (o ? 0.12 : 0.02), 0.0022, 4, 44).rotateY(Math.PI / 2).translate(o * tr, 0, 0));
  const rimGeo = [];
  for (const sx of [-1, 1]) rimGeo.push(new THREE.TorusGeometry(WR - tr * 2 - 0.004, 0.006, 4, 40).rotateY(Math.PI / 2).translate(sx * 0.008, 0, 0));
  rimGeo.push(new THREE.CylinderGeometry(WR - tr * 2 - 0.008, WR - tr * 2 - 0.008, 0.016, 40, 1, true).rotateZ(Math.PI / 2));
  const spokes = [];
  const n = 28, rr = WR - tr * 2 - 0.01;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const side = i % 2 ? 0.028 : -0.028;
    const off = (i % 4 < 2 ? 1 : -1) * 0.35; // crossed lacing: spokes leave the hub tangentially
    spokes.push(tube(V(side, Math.cos(a + off) * 0.025, Math.sin(a + off) * 0.025), V(side * 0.2, Math.cos(a) * rr, Math.sin(a) * rr), 0.0018));
  }
  spokes.push(new THREE.CylinderGeometry(0.014, 0.014, 0.075, 12).rotateZ(Math.PI / 2));
  for (const sx of [-1, 1]) spokes.push(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 16).rotateZ(Math.PI / 2).translate(sx * 0.028, 0, 0));
  spokes.push(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 5).translate(0, rr - 0.005, 0));
  if (fat > 1.4) for (const sx of [-1, 1]) spokes.push(new THREE.CylinderGeometry(0.062, 0.07, 0.03, 20).rotateZ(-sx * Math.PI / 2).translate(sx * 0.03, 0, 0)); // brake drums
  WHEELS.set(key, { rub: keepArrays(mergeGeometries(rub)), rim: keepArrays(mergeGeometries([...rimGeo, ...spokes])) });
  return wheel(mats, fat);
}
const WHEELS = new Map();

export class Bicycle {
  constructor() {
    const mats = {
      frame: newPaint('#19191c', { dust: 0.1 }), // (its own: some are painted another colour)
      rubber: M.rubber, chrome: M.chrome,
      saddle: std('#5a3620', { roughness: 0.55 }), gold: std('#c9a24a', { metalness: 0.7, roughness: 0.3 }),
    };
    this.mats = mats;
    const B = BIKE;
    this.root = new THREE.Group();
    this.frame = new THREE.Group();
    this.root.add(this.frame);
    const seatTop = V(0, 0.6, -0.1);
    const headBot = V(0, 0.5, 0.56), headTop = V(0, 0.64, 0.52);
    const parts = [
      tube(B.bb, seatTop, 0.016), tube(seatTop, headTop, 0.015), tube(B.bb, headBot, 0.018), tube(headBot, headTop, 0.022),
    ];
    for (const sx of [-0.045, 0.045]) {
      parts.push(tube(V(sx * 0.6, B.bb.y, B.bb.z), V(sx, B.rear.y, B.rear.z), 0.009));
      parts.push(tube(V(sx * 0.3, seatTop.y - 0.02, seatTop.z), V(sx, B.rear.y, B.rear.z), 0.008));
    }
    // the rear carrier: a rail and slats above the mudguard on two stays each side, a spring clip across it
    const cy = WR * 2 + 0.05, cz = B.rear.z;
    parts.push(pipe([[0.05, cy, cz + 0.2], [0.075, cy, cz + 0.1], [0.075, cy, cz - 0.2], [0, cy, cz - 0.24], [-0.075, cy, cz - 0.2], [-0.075, cy, cz + 0.1], [-0.05, cy, cz + 0.2]], 0.006, 6, 30));
    for (const x of [-0.03, 0.03]) parts.push(rod([x, cy, cz + 0.17], [x, cy, cz - 0.23], 0.005)); for (const z of [0.12, -0.02, -0.15]) parts.push(rod([-0.074, cy, cz + z], [0.074, cy, cz + z], 0.005));
    for (const sx of [-1, 1]) { parts.push(rod([sx * 0.075, cy, cz + 0.08], [sx * 0.05, B.rear.y, B.rear.z], 0.005)); parts.push(rod([sx * 0.075, cy, cz - 0.18], [sx * 0.05, B.rear.y, B.rear.z], 0.005)); }
    parts.push(rod([0, cy, cz + 0.19], [0, 0.6, -0.1], 0.006));
    const frameMesh = new THREE.Mesh(mergeGeometries(parts), mats.frame);
    frameMesh.castShadow = true;
    this.frame.add(frameMesh);
    // gold pin-striping on the down tube, seat post, saddle with springs
    this.frame.add(new THREE.Mesh(tube(V(0, 0.33, 0.24), V(0, 0.44, 0.44), 0.019), mats.gold));
    this.frame.add(new THREE.Mesh(tube(seatTop, V(0, B.saddle.y - 0.03, B.saddle.z), 0.011), mats.chrome));
    // the saddle: broad at the back, a long nose, sagging a little between, on two coil springs
    { const y = B.saddle.y, z = B.saddle.z; const saddle = new THREE.Mesh(loft([[z - 0.12, y + 0.012, 0.04, 0.012, 2.2], [z - 0.1, y + 0.012, 0.085, 0.024, 2.5], [z - 0.04, y + 0.006, 0.08, 0.026, 2.4], [z + 0.03, y, 0.042, 0.022, 2.2], [z + 0.11, y + 0.002, 0.022, 0.017, 2], [z + 0.14, y, 0.01, 0.009, 2]], 16), mats.saddle); saddle.castShadow = true; this.frame.add(saddle);
      const sp = []; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) sp.push(new THREE.TorusGeometry(0.014, 0.0035, 4, 10).rotateX(Math.PI / 2).translate(s * 0.045, y - 0.05 + i * 0.011, z - 0.07)); sp.push(rod([0, y - 0.045, z - 0.08], [0, y - 0.02, z + 0.1], 0.005));
      this.frame.add(new THREE.Mesh(mergeGeometries(sp), mats.chrome)); }
    // the rear mudguard close round the wheel with a red reflector, its stays; the full chain case
    const mg = (geo, m, p) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; p.add(o); return o; };
    mg(guard(WR + 0.018, 0.058, Math.PI * 0.2, Math.PI * 1.02, { lip: 0.012, y: B.rear.y, z: B.rear.z }), mats.frame, this.frame);
    mg(lensGeo(0.02, 0.5, 12).rotateY(Math.PI), std('#b01a16', { emissive: '#5a0806', emissiveIntensity: 0.5, roughness: 0.25 }), this.frame).position.set(0, WR + 0.17, B.rear.z - WR - 0.0);
    { const a = [B.bb.y, B.bb.z], b = [B.rear.y, B.rear.z], ra = 0.098, rb = 0.055, x = 0.052, ring = [], n = 20; // (the case: a stretched oval round the two sprockets)
      for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + (i / n) * Math.PI; ring.push([a[0] + Math.sin(t) * ra, a[1] + Math.cos(t) * ra]); }
      for (let i = 0; i <= n; i++) { const t = Math.PI / 2 + (i / n) * Math.PI; ring.push([b[0] + Math.sin(t) * rb, b[1] + Math.cos(t) * rb]); }
      const cyc = (a[0] + b[0]) / 2, czc = (a[1] + b[1]) / 2;
      mg(sheet(ring.length, 3, (i, j) => { const [y, z] = ring[i % ring.length], k = [0, 0, 0.06, 1][j]; return [x + [-0.012, 0.01, 0.016, 0.016][j], y + (cyc - y) * k, z + (czc - z) * k]; }, { loop: true }), mats.frame, this.frame); }
    // wheels
    this.rearW = wheel(mats); this.rearW.position.copy(B.rear); this.frame.add(this.rearW);
    // steerable fork + handlebar + front wheel
    this.fork = new THREE.Group();
    this.fork.position.copy(headTop);
    this.frame.add(this.fork);
    this.forkTilt = Math.atan2(headTop.z - headBot.z, headTop.y - headBot.y);
    const fp = [];
    const fl = (p) => V(p.x - headTop.x, p.y - headTop.y, p.z - headTop.z);
    for (const sx of [-0.04, 0.04]) fp.push(tube(fl(V(sx * 0.5, headBot.y, headBot.z)), fl(V(sx, B.front.y, B.front.z)), 0.01));
    fp.push(tube(V(0, 0, 0), fl(V(0, B.bar.y, B.bar.z + 0.04)), 0.012));
    fp.push(tube(fl(V(-0.24, B.bar.y, B.bar.z)), fl(V(0.24, B.bar.y, B.bar.z)), 0.011));
    const forkMesh = new THREE.Mesh(mergeGeometries(fp), mats.chrome);
    forkMesh.castShadow = true;
    this.fork.add(forkMesh);
    const fork = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; this.fork.add(o); return o; }, at = (x, y, z) => { const q = fl(V(x, y, z)); return [q.x, q.y, q.z]; };
    fork(mergeGeometries([-1, 1].map((s) => rod(at(s * 0.16, B.bar.y, B.bar.z), at(s * 0.255, B.bar.y - 0.002, B.bar.z - 0.005), 0.0165, 10))), mats.rubber);
    // brake levers and their rods, the bell, a dynamo headlamp on its bracket, stays, the front mudguard
    fork(mergeGeometries([
      ...[-1, 1].flatMap((s) => [pipe([at(s * 0.1, B.bar.y - 0.02, B.bar.z + 0.03), at(s * 0.16, B.bar.y - 0.012, B.bar.z + 0.045), at(s * 0.24, B.bar.y - 0.014, B.bar.z + 0.042)], 0.0045, 5), rod(at(s * 0.1, B.bar.y - 0.02, B.bar.z + 0.03), at(s * 0.02, B.head.y + 0.06, B.head.z + 0.02), 0.0035, 5), rod(at(s * 0.034, WR + WR + 0.02, B.front.z), at(s * 0.045, B.front.y, B.front.z), 0.004, 5), rod(at(s * 0.03, WR + 0.2, B.front.z - 0.22), at(s * 0.045, B.front.y, B.front.z), 0.004, 5)]),
      new THREE.SphereGeometry(0.024, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(...at(0.11, B.bar.y + 0.014, B.bar.z)), new THREE.CylinderGeometry(0.025, 0.025, 0.006, 12).translate(...at(0.11, B.bar.y + 0.014, B.bar.z)),
      new THREE.SphereGeometry(0.036, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 1.4).translate(...at(0, B.head.y + 0.09, B.head.z + 0.05)), new THREE.TorusGeometry(0.035, 0.004, 5, 16).translate(...at(0, B.head.y + 0.09, B.head.z + 0.05)),
      rod(at(0, B.head.y + 0.05, B.head.z - 0.01), at(0, B.head.y + 0.07, B.head.z + 0.04), 0.006, 5),
    ].map((q) => (q.index ? q.toNonIndexed() : q))), mats.chrome);
    { const [, y, z] = at(0, B.front.y, B.front.z); fork(guard(WR + 0.018, 0.056, Math.PI * 0.16, Math.PI * 0.94, { lip: 0.012, y, z }), mats.frame); }
    this.lights = new Lights().add('head', lensGeo(0.033, 0.35, 16), ...at(0, B.head.y + 0.09, B.head.z + 0.05)).build(this.fork, 'bicycle');
    this.frontW = wheel(mats);
    this.frontW.position.copy(fl(B.front));
    this.fork.add(this.frontW);
    // chainring, chain and cranks
    this.crankG = new THREE.Group();
    this.crankG.position.copy(B.bb);
    this.frame.add(this.crankG);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.025, B.crank).translate(0, 0, (sx * B.crank) / 2), mats.chrome);
      arm.position.x = sx * 0.075;
      this.crankG.add(arm);
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.018, 0.045), mats.rubber);
      pedal.position.set(sx * 0.11, 0, sx * B.crank);
      this.crankG.add(pedal);
    }
    // kickstand (down when parked)
    this.stand = new THREE.Mesh(tube(V(0.04, 0.27, -0.05), V(0.14, 0.0, -0.18), 0.008), mats.frame);
    this.frame.add(this.stand);
    this.stand.userData.keep = true;
    consolidateFlat(this.frame, 'bicycle'); consolidateFlat(this.fork, 'bicycleF'); consolidateFlat(this.crankG, 'bicycleC');
    this.crank = 0;
    this.roll = 0;
    this.L = BIKE;
    this.kind = 'bicycle';
  }
  foot(side, out) { return this.pedal(side, out); }
  // crank angle a: right pedal at (y = cos a * crank, z = sin a * crank) about the bottom bracket
  pedal(side, out) {
    const a = this.crank + (side > 0 ? 0 : Math.PI);
    return out.set(side * 0.11, BIKE.bb.y + Math.cos(a) * BIKE.crank, BIKE.bb.z + Math.sin(a) * BIKE.crank);
  }
  update(dt, speed, steer, riding, night = 0) {
    const wheelTurn = (speed * dt) / WR;
    this.lights.update(dt, speed, 0, false, night);
    this.rearW.rotation.x += wheelTurn;
    this.frontW.rotation.x += wheelTurn;
    if (riding) this.crank += wheelTurn / 1.9;
    // crankG rotates so that the right crank arm (along +z at rotation 0) points at angle "crank"
    this.crankG.rotation.x = this.crank - Math.PI / 2;
    this.fork.quaternion.setFromAxisAngle(new THREE.Vector3(0, Math.cos(this.forkTilt), Math.sin(this.forkTilt)), riding ? steer : 0.35);
    this.stand.visible = !riding;
  }
}

// ---------------- riding pose ----------------
const _t = new THREE.Vector3();
export function ik2(dy, dz, L1, L2) {
  const d = Math.min(Math.hypot(dy, dz), L1 + L2 - 1e-3);
  const phi = Math.atan2(dz, -dy); // angle forward from straight down
  const a = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
  const b = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
  return { phi, a, bend: Math.PI - b };
}

// Pose a human rig (from buildHuman) on the bike. Positions are in the rig root's space.
export function poseRider(rig, bike, lean = 0.32) {
  const k = rig.k;
  const L1 = 0.43 * k, L2 = 0.42 * k + 0.03 * k;
  const hipY = rig.hipY;
  const B = bike.L;
  rig.body.position.y = B.saddle.y + 0.04 - hipY;
  rig.body.position.z = B.saddle.z + 0.02;
  rig.legs.forEach((l, i) => {
    const side = i === 0 ? -1 : 1;
    bike.foot(side, _t);
    const hy = rig.body.position.y + hipY, hz = rig.body.position.z;
    const s = ik2(_t.y - hy, _t.z - hz, L1, L2);
    l.hip.rotation.x = -(s.phi + s.a);
    l.knee.rotation.x = s.bend;
    l.hip.rotation.z = -side * 0.06;
  });
  rig.torso.rotation.x = lean;
  rig.torso.rotation.y = 0;
  // shoulders → grips
  const shY = rig.body.position.y + hipY + Math.cos(lean) * 0.505 * k;
  const shZ = rig.body.position.z + Math.sin(lean) * 0.505 * k;
  const A1 = 0.3 * k, A2 = 0.32 * k;
  rig.arms.forEach((a, i) => {
    const side = i === 0 ? -1 : 1;
    const s = ik2(B.bar.y - shY, B.bar.z - shZ, A1, A2);
    a.shoulder.rotation.x = -(s.phi - s.a) - lean;
    a.shoulder.rotation.z = side * (0.12 + Math.max(0, 0.178 - Math.abs(a.shoulder.position.x)) * 1.8); // (narrow shoulders reach out a little)
    a.elbow.rotation.x = -s.bend;
  });
}

// ---------------- the moped ----------------
// A cheap, rough little two-stroke moped: faded red tank, cracked black seat, rusty carrier,
// a round headlamp, spoked wheels and a smoky exhaust.
const MR = 0.27;
let _dial = null;
function dialMat() { // a small printed speedometer face
  if (_dial) return _dial;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#141414'; g.fillRect(0, 0, 128, 128); g.strokeStyle = g.fillStyle = '#f2efe6'; g.font = '600 15px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + 2.2 - (i / 10) * 4.4, k = i % 2 ? 50 : 46; g.lineWidth = i % 2 ? 2 : 3; g.beginPath(); g.moveTo(64 + Math.cos(a) * k, 64 - Math.sin(a) * k); g.lineTo(64 + Math.cos(a) * 58, 64 - Math.sin(a) * 58); g.stroke(); if (!(i % 2)) g.fillText(String(i * 10), 64 + Math.cos(a) * 34, 64 - Math.sin(a) * 34); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (_dial = new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.25, roughness: 0.4 }));
}
export const MOPED = {
  rear: V(0, MR, -0.46), front: V(0, MR, 0.62),
  saddle: V(0, 0.7, -0.2), bar: V(0, 0.92, 0.4), peg: V(0.15, 0.3, 0.06),
  exhaust: V(0.16, 0.24, -0.72),
};
export class Moped {
  constructor() {
    const mats = {
      paint: newPaint('#9c3126', { dust: 0.2 }), // (its own: some are painted another colour)
      frame: std('#1e1c1b', { roughness: 0.5, metalness: 0.4 }), engine: std('#8a8c8e', { roughness: 0.5, metalness: 0.55 }),
      chrome: M.chrome, rubber: M.rubber, seat: std('#2a2320', { roughness: 0.65 }),
    };
    this.mats = mats;
    const C = M;
    { const M = MOPED;
    this.L = MOPED;
    this.kind = 'moped';
    this.root = new THREE.Group();
    this.frame = new THREE.Group();
    this.root.add(this.frame);
    const add = (geo, m, p = this.frame) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; p.add(o); return o; };
    const headTop = V(0, 0.82, 0.5), headBot = V(0, 0.6, 0.56);
    add(mergeGeometries([
      tube(headBot, V(0, 0.34, 0.12), 0.026), tube(V(0, 0.34, 0.12), V(0, 0.36, -0.2), 0.024), tube(V(0, 0.36, -0.2), V(0, 0.62, -0.32), 0.022),
      tube(headTop, V(0, 0.64, -0.06), 0.022), tube(headBot, headTop, 0.03),
      tube(V(0.07, 0.36, -0.2), V(0.07, M.rear.y, M.rear.z), 0.014), tube(V(-0.07, 0.36, -0.2), V(-0.07, M.rear.y, M.rear.z), 0.014),
    ]), mats.frame);
    const L = (this.lights = new Lights()), H = (this.headL = new Lights()), put = (geo, m, p) => add(geo, m, p);
    // rear shocks: a chrome rod in a coil spring, top and bottom cups
    for (const s of [-1, 1]) {
      const a = [s * 0.085, M.rear.y + 0.02, M.rear.z], b = [s * 0.085, 0.63, -0.34];
      put(rod(a, b, 0.011, 8), mats.chrome);
      put(mergeGeometries(Array.from({ length: 8 }, (_, i) => { const t = 0.28 + i * 0.085; return new THREE.TorusGeometry(0.021, 0.0055, 5, 12).rotateX(Math.PI / 2 + 0.33).translate(a[0], a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t); })), mats.chrome);
      put(rod([a[0], 0.56, -0.37], b, 0.026, 10), mats.frame);
    }
    // the tank: a teardrop with flat flanks, chrome cap, knee pads and a badge
    put(loft([[-0.11, 0.7, 0.045, 0.045, 2.4], [-0.07, 0.715, 0.085, 0.07, 2.6], [0.05, 0.74, 0.12, 0.092, 2.8], [0.2, 0.758, 0.135, 0.1, 2.7], [0.34, 0.765, 0.12, 0.085, 2.5], [0.42, 0.765, 0.05, 0.04, 2.2]], 24), mats.paint);
    put(mergeGeometries([new THREE.CylinderGeometry(0.036, 0.04, 0.022, 16), new THREE.CylinderGeometry(0.022, 0.03, 0.012, 12).translate(0, 0.016, 0)]), mats.chrome).position.set(0, 0.862, 0.2);
    for (const s of [-1, 1]) {
      put(loft([[-0.03, 0.725, 0.006, 0.02, 2.5], [0.04, 0.73, 0.012, 0.055, 3], [0.12, 0.735, 0.008, 0.05, 2.6]], 12, { x: s * 0.117 }), mats.rubber);
      put(bar([s * 0.137, 0.79, 0.15], [s * 0.128, 0.795, 0.33], 0.022, 0.008), mats.chrome); put(bar([s * 0.128, 0.71, 0.16], [s * 0.12, 0.715, 0.33], 0.008, 0.012), mats.chrome);
      // the side panel under the seat, with a bright roundel
      put(loft([[-0.38, 0.52, 0.01, 0.05, 2.4], [-0.34, 0.52, 0.04, 0.095, 2.8], [-0.2, 0.515, 0.05, 0.1, 3], [-0.09, 0.5, 0.015, 0.06, 2.4]], 16, { x: s * 0.055 }), mats.paint);
      put(new THREE.CylinderGeometry(0.036, 0.036, 0.006, 18).rotateZ(Math.PI / 2), mats.chrome).position.set(s * 0.107, 0.52, -0.235);
    }
    // the long two-up seat: a step up for the pillion, a ribbed top, a bright strip round its base
    put(loft([[-0.74, 0.735, 0.05, 0.022, 2.4], [-0.69, 0.742, 0.105, 0.045, 2.8], [-0.48, 0.738, 0.118, 0.048, 3], [-0.36, 0.706, 0.12, 0.042, 3], [-0.2, 0.69, 0.115, 0.042, 3], [-0.06, 0.688, 0.085, 0.042, 2.8], [0.0, 0.69, 0.04, 0.02, 2.3]], 18), mats.seat);
    for (let i = 0; i < 5; i++) put(new THREE.BoxGeometry(0.19, 0.006, 0.008), mats.rubber).position.set(0, 0.787, -0.65 + i * 0.05);
    put(loft([[-0.72, 0.7, 0.08, 0.01, 3], [-0.48, 0.695, 0.122, 0.01, 3], [-0.36, 0.665, 0.123, 0.01, 3], [-0.04, 0.65, 0.085, 0.01, 3]], 14), mats.chrome);
    put(rod([0, 0.62, -0.32], [0, 0.68, -0.66], 0.02, 8), mats.frame); for (const s of [-1, 1]) put(rod([s * 0.07, 0.62, -0.32], [s * 0.07, 0.68, -0.68], 0.012, 8), mats.frame);
    // ---- the engine: a rounded crankcase with its covers, a finned barrel leaning forward, the head and plug, a
    // carburettor and air filter behind, the pipe sweeping down and back
    put(loft([[-0.19, 0.29, 0.05, 0.06, 2.6], [-0.15, 0.285, 0.085, 0.095, 3], [0.0, 0.28, 0.09, 0.1, 3], [0.1, 0.285, 0.075, 0.08, 2.8], [0.13, 0.29, 0.04, 0.05, 2.4]], 20), mats.engine);
    for (const s of [-1, 1]) { put(new THREE.CylinderGeometry(0.068, 0.078, 0.03, 22).rotateZ(-s * Math.PI / 2), mats.engine).position.set(s * 0.098, 0.28, -0.05); put(new THREE.CylinderGeometry(0.03, 0.034, 0.014, 14).rotateZ(-s * Math.PI / 2), mats.chrome).position.set(s * 0.118, 0.28, -0.05); }
    { const fins = []; for (let i = 0; i < 8; i++) { const w = i < 6 ? 0.155 : 0.17 - (i - 6) * 0.02; fins.push(new THREE.BoxGeometry(w, 0.009, w * 0.95).translate(0, i * 0.021, 0)); } fins.push(new THREE.CylinderGeometry(0.052, 0.052, 0.17, 14).translate(0, 0.075, 0)); const c = put(mergeGeometries(fins), mats.engine); c.position.set(0, 0.375, 0.07); c.rotation.x = 0.28; }
    put(rod([0.03, 0.55, 0.12], [0.03, 0.585, 0.13], 0.009, 8), mats.chrome);
    put(rod([0, 0.44, 0.0], [0, 0.45, -0.1], 0.022, 10), mats.engine); put(new THREE.CylinderGeometry(0.042, 0.042, 0.09, 14).rotateZ(Math.PI / 2), mats.frame).position.set(0, 0.45, -0.14);
    put(pipe([[0.03, 0.43, 0.15], [0.06, 0.38, 0.22], [0.115, 0.27, 0.19], [0.14, 0.23, 0.05], [0.155, 0.235, -0.2], [0.165, 0.25, -0.36]], 0.017, 8, 30), mats.chrome);
    put(loft([[-0.8, 0.29, 0.024, 0.024, 2], [-0.77, 0.289, 0.036, 0.036, 2], [-0.45, 0.262, 0.038, 0.038, 2], [-0.36, 0.25, 0.018, 0.018, 2]], 14, { x: 0.17 }), mats.chrome);
    put(loft([[-0.62, 0.288, 0.012, 0.03, 2.6], [-0.5, 0.28, 0.014, 0.032, 2.8], [-0.42, 0.27, 0.01, 0.022, 2.4]], 10, { x: 0.2 }), mats.frame); // its heat shield
    // foot pegs, the kick-start, gear and brake pedals, the chain in its case, the swinging arm
    put(rod([-0.17, M.peg.y - 0.012, M.peg.z], [0.17, M.peg.y - 0.012, M.peg.z], 0.01, 8), mats.frame);
    for (const s of [-1, 1]) { put(rod([s * 0.115, M.peg.y, M.peg.z], [s * 0.195, M.peg.y, M.peg.z], 0.016, 10), mats.rubber); put(rod([s * 0.1, 0.36, -0.4], [s * 0.19, 0.36, -0.42], 0.014, 8), mats.rubber); put(rod([s * 0.09, 0.45, -0.32], [s * 0.1, 0.36, -0.4], 0.009), mats.frame); put(rod([s * 0.13, 0.27, 0.0], [s * 0.14, 0.29, 0.15], 0.007), mats.chrome); }
    put(pipe([[0.12, 0.3, -0.1], [0.15, 0.38, -0.13], [0.15, 0.44, -0.12], [0.19, 0.45, -0.12]], 0.009, 6), mats.chrome);
    put(loft([[-0.52, M.rear.y, 0.012, 0.03, 2.6], [-0.46, M.rear.y, 0.016, 0.05, 2.8], [-0.2, 0.3, 0.016, 0.042, 3], [-0.06, 0.29, 0.014, 0.05, 2.6], [-0.0, 0.29, 0.008, 0.03, 2.4]], 12, { x: -0.105 }), mats.frame);
    // mudguards: the rear carrying the lamp, plate and winkers, both with bright stays
    put(guard(MR + 0.035, 0.12, Math.PI * 0.32, Math.PI * 0.96, { lip: 0.03, y: M.rear.y, z: M.rear.z }), mats.paint);
    for (const s of [-1, 1]) put(rod([s * 0.06, M.rear.y + 0.2, M.rear.z - 0.24], [s * 0.075, M.rear.y, M.rear.z], 0.006), mats.chrome);
    this.rearW = wheel(mats, 1.9); this.rearW.scale.setScalar(MR / WR); this.rearW.position.copy(M.rear); this.frame.add(this.rearW);
    // fork, handlebar, headlamp
    this.fork = new THREE.Group();
    this.fork.position.copy(headTop);
    this.frame.add(this.fork);
    this.forkTilt = Math.atan2(headTop.z - headBot.z, headTop.y - headBot.y);
    const fl = (p) => V(p.x - headTop.x, p.y - headTop.y, p.z - headTop.z);
    add(mergeGeometries([
      ...[-0.05, 0.05].map((sx) => tube(fl(V(sx, headBot.y, headBot.z)), fl(V(sx, M.front.y, M.front.z)), 0.016)),
      tube(V(0, 0, 0), fl(V(0, M.bar.y, M.bar.z + 0.04)), 0.016),
      tube(fl(V(-0.3, M.bar.y + 0.02, M.bar.z - 0.02)), fl(V(0.3, M.bar.y + 0.02, M.bar.z - 0.02)), 0.012),
    ]), mats.chrome, this.fork);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8).rotateZ(Math.PI / 2), mats.rubber, this.fork).position.copy(fl(V(sx * 0.26, M.bar.y + 0.02, M.bar.z - 0.02)));
    const at = (x, y, z) => { const q = fl(V(x, y, z)); return [q.x, q.y, q.z]; }, fork = (geo, m) => add(geo, m, this.fork);
    // the headlamp in its painted shell between the forks, gaiters on the legs, the front mudguard, brake cable
    fork(loft([[0.5, 0.76, 0.03, 0.03, 2], [0.54, 0.76, 0.068, 0.068, 2], [0.61, 0.76, 0.082, 0.082, 2], [0.625, 0.76, 0.08, 0.08, 2]].map(([z, y, w, h, n]) => [z - headTop.z, y - headTop.y, w, h, n]), 20), mats.paint);
    fork(new THREE.TorusGeometry(0.079, 0.01, 7, 22), mats.chrome).position.copy(fl(V(0, 0.76, 0.626)));
    H.add('head', lensGeo(0.075, 0.35), ...at(0, 0.76, 0.622));
    for (const s of [-1, 1]) { const a = at(s * 0.05, 0.56, 0.572), b = at(s * 0.05, 0.42, 0.594); fork(mergeGeometries([0, 1, 2, 3, 4].map((i) => new THREE.TorusGeometry(0.018, 0.007, 5, 12).rotateX(Math.PI / 2 - 0.15).translate(a[0], a[1] + (b[1] - a[1]) * i / 4, a[2] + (b[2] - a[2]) * i / 4))), mats.rubber); fork(rod(at(s * 0.055, M.front.y + 0.2, M.front.z - 0.21), at(s * 0.05, M.front.y, M.front.z), 0.005), mats.chrome); }
    { const [, y, z] = at(0, M.front.y, M.front.z); fork(guard(MR + 0.03, 0.115, 0.32, Math.PI * 0.86, { lip: 0.028, y, z }), mats.paint); }
    this.frontW = wheel(mats, 1.9); this.frontW.scale.setScalar(MR / WR); this.frontW.position.copy(fl(M.front)); this.fork.add(this.frontW);
    this.stand = add(tube(V(0.05, 0.3, -0.15), V(0.16, 0.0, -0.25), 0.012), mats.frame);
    this.stand.userData.keep = true;
    // tail lamp and amber winkers on their stalks, a grab rail, two round mirrors, levers, a working speedometer
    put(pipe([[0.115, 0.7, -0.5], [0.13, 0.76, -0.68], [0.08, 0.8, -0.79], [-0.08, 0.8, -0.79], [-0.13, 0.76, -0.68], [-0.115, 0.7, -0.5]], 0.0105, 7, 30), mats.chrome);
    put(loft([[-0.83, 0.6, 0.05, 0.034, 3], [-0.76, 0.605, 0.055, 0.04, 3], [-0.7, 0.62, 0.03, 0.03, 2.5]], 14), mats.frame); L.add('tail', new THREE.BoxGeometry(0.09, 0.055, 0.02), 0, 0.6, -0.838);
    for (const s of [-1, 1]) {
      put(rod([0, 0.605, -0.77], [s * 0.12, 0.605, -0.77], 0.007), mats.chrome); L.add(s > 0 ? 'l' : 'r', ellipsoid(0.03, 0.024, 0.026, 10, 6), s * 0.135, 0.605, -0.775);
      fork(rod(at(s * 0.06, 0.74, 0.57), at(s * 0.13, 0.74, 0.575), 0.007), mats.chrome); H.add(s > 0 ? 'l' : 'r', ellipsoid(0.03, 0.024, 0.026, 10, 6), ...at(s * 0.145, 0.74, 0.58));
      fork(pipe([at(s * 0.19, M.bar.y + 0.03, M.bar.z - 0.01), at(s * 0.24, M.bar.y + 0.12, M.bar.z), at(s * 0.27, M.bar.y + 0.21, M.bar.z - 0.02)], 0.006, 5), mats.chrome);
      fork(new THREE.CylinderGeometry(0.048, 0.036, 0.02, 18).rotateX(Math.PI / 2), mats.chrome).position.copy(fl(V(s * 0.272, M.bar.y + 0.245, M.bar.z - 0.02))); fork(new THREE.CircleGeometry(0.042, 18).rotateY(Math.PI), C.mirror).position.copy(fl(V(s * 0.272, M.bar.y + 0.245, M.bar.z - 0.032)));
      fork(rod(at(s * 0.15, M.bar.y + 0.012, M.bar.z + 0.02), at(s * 0.29, M.bar.y + 0.012, M.bar.z + 0.03), 0.0055, 5), mats.chrome);
    }
    fork(new THREE.CylinderGeometry(0.044, 0.036, 0.05, 16).rotateX(-0.65), mats.frame).position.copy(fl(V(0, M.bar.y + 0.055, M.bar.z + 0.045)));
    { const f = new THREE.Mesh(new THREE.CircleGeometry(0.038, 18), dialMat()); f.rotation.set(-0.92, Math.PI, 0, 'YXZ'); f.position.copy(fl(V(0, M.bar.y + 0.078, M.bar.z + 0.028))); this.fork.add(f);
      const nd = (this.needle = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.03, 0.001).translate(0, 0.011, 0.002), std('#c4201c', { roughness: 0.5 }))); nd.userData.keep = true; f.add(nd); f.userData.keep = true; fork(new THREE.TorusGeometry(0.041, 0.004, 5, 20), mats.chrome).position.copy(f.position); this.fork.children.at(-1).rotation.copy(f.rotation); }
    const N = plateSlot(false); { const p = put(N.geo(0.18, 0.055, true), N.material); p.position.set(0, 0.5, -0.8); p.rotation.x = 0.2; const b = put(new THREE.BoxGeometry(0.19, 0.065, 0.006), mats.frame); b.position.set(0, 0.5, -0.794); b.rotation.x = 0.2; }
    L.build(this.frame, 'moped'); H.build(this.fork, 'mopedF'); consolidateFlat(this.frame, 'moped'); consolidateFlat(this.fork, 'mopedF'); }
    this.exhaust = new THREE.Vector3(0.17, 0.27, -0.8);
  }
  foot(side, out) { return out.set(side * MOPED.peg.x, MOPED.peg.y + 0.03, MOPED.peg.z); }
  update(dt, speed, steer, riding, night = 0) {
    const turn = (speed * dt) / MR;
    this.rearW.rotation.x += turn;
    this.frontW.rotation.x += turn;
    this.fork.quaternion.setFromAxisAngle(new THREE.Vector3(0, Math.cos(this.forkTilt), Math.sin(this.forkTilt)), riding ? steer : 0.4);
    this.stand.visible = !riding;
    const b = riding && this.brake, st = riding ? steer : 0; this.lights.update(dt, speed, st, riding, night, b); this.headL.update(dt, speed, st, riding, night, b);
    this.needle.rotation.z = 2.2 - Math.min(1, Math.abs(speed) * 3.6 / 100) * 4.4;
  }
}
