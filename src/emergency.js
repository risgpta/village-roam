// The emergency services: a white "108" ambulance (a Traveller-style van with a high patient box) and a red
// "101" fire tender (a crew cab, a long locker body, a ladder and hose reel on top). Both can be driven; with
// the siren on, the light bars flash red and blue and the traffic ahead pulls over.
// Same interface as the other rides: root (the driver's seat at the origin), L.saddle / L.bar, foot(),
// update(dt, speed, steer, riding, night), and the wheels.
import * as THREE from 'three';
import { mergeGeometries } from './merge.js';
import { RB, wheelMesh, makeGauge } from './vehicles.js';
import { std, paintM, M, Lights, lensGeo, plateSlot, plan, around, faceZ, archCuts, archEdge, shell, lid, roof, band, halfRound, nose, tail, sidePanel, bar, rod, pipe, pane, frame, archLip, archWell } from './bodywork.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const redCross = (g, cx, cy, s, col = '#d4161c') => { g.fillStyle = col; g.fillRect(cx - s / 6, cy - s / 2, s / 3, s); g.fillRect(cx - s / 2, cy - s / 6, s, s / 3); };

// the side of the ambulance's patient box: white, the orange-and-red chequer band, 108, the cross, the words
function ambulanceSide() {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, w, h);
    // the reflective band low down, red and fluorescent orange blocks
    for (let i = 0; i < 32; i++) { g.fillStyle = i % 2 ? '#e2231a' : '#ff8a1c'; g.fillRect(i * 32, h * 0.66, 32, 26); g.fillStyle = i % 2 ? '#ff8a1c' : '#e2231a'; g.fillRect(i * 32, h * 0.66 + 26, 32, 26); }
    g.fillStyle = '#1a5fb4'; g.fillRect(0, h * 0.66 - 10, w, 8);
    redCross(g, w * 0.2, h * 0.36, 170);
    g.fillStyle = '#d4161c'; g.font = 'bold 150px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('108', w * 0.6, h * 0.34);
    g.fillStyle = '#1a3c8a'; g.font = 'bold 54px Arial'; g.fillText('AMBULANCE', w * 0.6, h * 0.53);
  });
}
// the fire tender's lockers: red roller shutters with their ribs, a white stripe, 101 and FIRE & RESCUE
function fireSide() {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const x0 = 20 + i * 335, x1 = x0 + 315;
      g.fillStyle = '#b01218'; g.fillRect(x0, 30, x1 - x0, h * 0.58);
      g.fillStyle = 'rgba(255,255,255,0.12)'; for (let y = 36; y < 30 + h * 0.58; y += 12) g.fillRect(x0 + 4, y, x1 - x0 - 8, 2);
      g.fillStyle = '#d8d8d8'; g.fillRect(x0 + (x1 - x0) / 2 - 30, 30 + h * 0.58 - 16, 60, 8); // handle
      g.strokeStyle = '#7a0a0e'; g.lineWidth = 4; g.strokeRect(x0, 30, x1 - x0, h * 0.58);
    }
    g.fillStyle = '#f4f4f0'; g.fillRect(0, h * 0.72, w, 30);
    g.fillStyle = '#ffd21a'; g.fillRect(0, h * 0.72 + 30, w, 10);
    g.fillStyle = '#f4f4f0'; g.font = 'bold 70px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('FIRE & RESCUE · 101', w / 2, h * 0.88);
  });
}
// (a box's lens picture stretched over its whole face)
const stretch = (g) => { g.computeBoundingBox(); const b = g.boundingBox, p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y)); return g; };
const picture = (tex) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
class EmergencyVehicle {
  build(o) {
    const { wheelR, wheelX, axles } = o;
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.x = o.offX; // right-hand drive: the driver's seat is at the origin
    this.root.add(g);
    this.body = g;
    this.add = (geo, m, x = 0, y = 0, z = 0, p = g) => { const w = new THREE.Mesh(geo, m); w.position.set(x, y, z); w.castShadow = m !== M.glass; w.receiveShadow = true; p.add(w); return w; };
    this.lights = new Lights();
    this.redL = new THREE.MeshStandardMaterial({ color: '#e01c1c', emissive: '#ff1010', emissiveIntensity: 0.2, roughness: 0.2 });
    this.blueL = new THREE.MeshStandardMaterial({ color: '#1c3ae0', emissive: '#1030ff', emissiveIntensity: 0.2, roughness: 0.2 });
    this.wheels = []; this.front = [];
    for (const z of axles) for (const sx of [-1, 1]) {
      const w = wheelMesh(wheelR, o.wheelW);
      const holder = new THREE.Group(); holder.position.set(sx * wheelX, wheelR, z); holder.add(w); g.add(holder);
      this.wheels.push(w); if (z === axles[0]) this.front.push(holder);
      this.add(archWell(sx * wheelX, z, wheelR + 0.02, o.arch - 0.01, o.wheelW + 0.1), M.dark);
      this.add(archLip(sx * (o.wid / 2 - 0.004), z, wheelR + 0.02, o.arch, 0.02), M.black);
      this.add(new THREE.PlaneGeometry(o.wheelW, wheelR * 0.7), M.dark, sx * wheelX, wheelR * 0.8, z - o.arch - 0.02);
    }
    // the light bar on the cab roof: red one side, blue the other, in clear lenses on a black tray and two feet
    const bar3 = new THREE.Group(); bar3.position.set(0, o.roofY + 0.06, o.cabZ); g.add(bar3);
    this.add(RB(1.25, 0.06, 0.3, 0.025), M.black, 0, 0, 0, bar3); for (const x of [-0.4, 0.4]) this.add(RB(0.08, 0.1, 0.24, 0.02), M.black, x, -0.06, 0, bar3);
    for (const [sx, m] of [[-1, this.redL], [1, this.blueL]]) this.add(RB(0.5, 0.12, 0.26, 0.05), m, sx * 0.33, 0.08, 0, bar3);
    this.add(RB(0.14, 0.1, 0.24, 0.03), std('#e8eaea', { roughness: 0.25 }), 0, 0.075, 0, bar3);
    this.siren = false;
    this.t = 0;
  }
  // a cab you can see into: the glass and its rubber, pillars, doors with handles, mirrors, wipers, the roof.
  // P: the cab's plan; y0, y1: the bottom and top of the windows; back: where the side glass ends; rake: how far the
  // screen leans back; paint: the pillars' colour
  cab(P, { y0, y1, back, rake, paint, sill, eave, round = 0.14, doorBack }) {
    const add = this.add, { glass, rubber, black, chrome } = M, W = Math.max(...P.map((p) => p.x)), zf = P[P.length - 1].z, F = (x) => faceZ(P, x), n = [0, 0.15, 1];
    const xw = W - 0.17, zb = F(xw) - 0.03, c = [[-xw, y0, zb], [xw, y0, zb], [xw - 0.04, y1, zb - rake], [-xw + 0.04, y1, zb - rake]], bow = Math.max(0.03, zf - F(xw));
    add(pane(...c, bow, n), glass);
    add(frame([c[0], [0, y0, zb + bow], c[1], c[2], [0, y1, zb - rake + bow], c[3]], 0.036, n), rubber);
    for (const s of [-1, 1]) {
      const x = s * (W - 0.02), zA = F(W - 0.02) - 0.06, a0 = [x, y0 + 0.02, zA - 0.06], a1 = [x - s * 0.03, y1, zA - rake - 0.04], b0 = [x, y0 + 0.02, back], b1 = [x - s * 0.03, y1, back];
      add(bar([s * (W - 0.1), y0 - 0.03, zb - 0.0], [s * (W - 0.12), y1 + 0.03, zb - rake - 0.02], 0.11, 0.06, [0.75 * s, 0, 0.65]), paint);
      add(bar([x - s * 0.02, y0 - 0.02, back - 0.06], [x - s * 0.05, y1 + 0.03, back - 0.06], 0.13, 0.05), paint);
      add(pane(s > 0 ? a0 : b0, s > 0 ? b0 : a0, s > 0 ? b1 : a1, s > 0 ? a1 : b1), glass);
      add(frame([a0, b0, b1, a1], 0.028, [1, 0, 0]), rubber);
      const zq = zA - 0.28; add(bar([x, y0 + 0.02, zq], [x - s * 0.03, y1, zq], 0.016, 0.02), black); // the quarter-light's bar
      // the door: its shut lines, handle and hinges
      const xs = s * (W + 0.002);
      add(mergeGeometries([bar([xs, sill, back - 0.06], [xs, y0 - 0.02, back - 0.06], 0.009, 0.006), bar([xs, sill, doorBack], [xs, y0 - 0.02, zA - 0.04], 0.009, 0.006), bar([xs, sill, back - 0.06], [xs, sill, doorBack], 0.009, 0.006)]), black);
      add(RB(0.012, 0.05, 0.15, 0.005), black, xs, y0 - 0.14, back + 0.06); add(rod([xs + s * 0.022, y0 - 0.135, back], [xs + s * 0.022, y0 - 0.135, back + 0.12], 0.01), chrome);
      // a mirror on a bowed arm, its glass toward the driver
      add(pipe([[s * (W - 0.02), y1 - 0.08, zA - 0.1], [s * (W + 0.2), y1 - 0.08, zA + 0.04], [s * (W + 0.2), y0 + 0.05, zA + 0.04], [s * (W - 0.02), y0 + 0.04, zA - 0.04]], 0.012, 6), black);
      add(RB(0.17, 0.3, 0.05, 0.03), black, s * (W + 0.2), (y0 + y1) / 2, zA + 0.04); add(new THREE.PlaneGeometry(0.145, 0.265).rotateY(Math.PI), M.mirror, s * (W + 0.2), (y0 + y1) / 2, zA + 0.012);
    }
    for (const x of [-0.62, 0.06]) { add(rod([x, y0 + 0.01, F(x) + 0.0], [x + 0.34, y0 + 0.2, F(x + 0.34) - 0.01], 0.008), black); add(bar([x + 0.08, y0 + 0.04, F(x) + 0.01], [x + 0.58, y0 + 0.32, F(x + 0.5) - 0.02], 0.012, 0.028, n), rubber); }
    void eave; void round;
  }
  // the driver's place: two seats with headrests, the dashboard with its dials, the wheel, pedals, a gear lever, a radio
  cabin(seatY, seatZ, wheelY, wheelZ, wide, floorY) {
    const add = this.add, fabric = std('#3a4454', { roughness: 0.95 }), trim = std('#2a2a2c', { roughness: 0.8 }), { black, chrome, rubber } = M;
    const dx = -this.body.position.x;
    for (const sx of [dx, -dx]) {
      add(RB(0.5, 0.12, 0.5, 0.04), fabric, sx, seatY, seatZ); add(RB(0.5, 0.58, 0.1, 0.04), fabric, sx, seatY + 0.35, seatZ - 0.28).rotation.x = -0.08; add(RB(0.26, 0.15, 0.08, 0.03), fabric, sx, seatY + 0.74, seatZ - 0.31);
      add(RB(0.44, seatY - floorY - 0.05, 0.4, 0.04), black, sx, (seatY + floorY) / 2 - 0.03, seatZ);
    }
    const wg = new THREE.Group(); wg.position.set(dx, wheelY, wheelZ); wg.rotation.x = -0.9; this.body.add(wg);
    add(mergeGeometries([new THREE.TorusGeometry(0.2, 0.017, 8, 30), new THREE.CylinderGeometry(0.05, 0.055, 0.04, 14).rotateX(Math.PI / 2), ...[Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6].map((a) => new THREE.BoxGeometry(0.17, 0.024, 0.016).rotateZ(a).translate(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0))]), black, 0, 0, 0, wg);
    this.steer = wg;
    add(rod([dx, wheelY - 0.01, wheelZ + 0.01], [dx, wheelY - 0.3, wheelZ + 0.35], 0.028, 8), black);
    add(RB(wide, 0.26, 0.34, 0.05), trim, 0, wheelY - 0.17, wheelZ + 0.36); add(RB(wide, 0.03, 0.4, 0.012), black, 0, wheelY - 0.035, wheelZ + 0.36);
    add(RB(0.52, 0.13, 0.12, 0.04), black, dx, wheelY + 0.02, wheelZ + 0.26);
    this.speedo = makeGauge(0.056, 120); this.speedo.position.set(dx - 0.1, wheelY + 0.03, wheelZ + 0.196);
    this.rev = makeGauge(0.056, 4, { labels: ['0', '1', '2', '3', '4'], caption: 'x1000' }); this.rev.position.set(dx + 0.1, wheelY + 0.03, wheelZ + 0.196);
    for (const q of [this.speedo, this.rev]) { q.rotation.set(0.15, Math.PI, 0); this.body.add(q); q.traverse((n) => { n.userData.keep = true; }); }
    // the radio handset on its curly lead, siren switches, vents
    add(RB(0.2, 0.07, 0.02, 0.008), chrome, 0, wheelY - 0.12, wheelZ + 0.186); for (let i = 0; i < 5; i++) add(RB(0.026, 0.036, 0.02, 0.006), i < 2 ? std('#c4201c', { roughness: 0.4 }) : black, -0.08 + i * 0.04, wheelY - 0.2, wheelZ + 0.186);
    add(RB(0.05, 0.1, 0.035, 0.012), black, 0.17, wheelY - 0.15, wheelZ + 0.18); add(pipe([[0.17, wheelY - 0.2, wheelZ + 0.18], [0.2, wheelY - 0.32, wheelZ + 0.16], [0.1, wheelY - 0.34, wheelZ + 0.17], [0.05, wheelY - 0.24, wheelZ + 0.19]], 0.006, 5), black);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.15, 0.008, 0.012), black, s * (wide / 2 - 0.13), wheelY - 0.12 + i * 0.018, wheelZ + 0.187);
    for (const px of [-0.12, 0, 0.12]) add(RB(0.07, 0.09, 0.016, 0.005), rubber, dx + px, floorY + 0.12, wheelZ + 0.16).rotation.x = -0.6;
    add(rod([0, floorY, wheelZ - 0.05], [0, floorY + 0.42, wheelZ - 0.13], 0.011), chrome); add(new THREE.SphereGeometry(0.032, 10, 8), black, 0, floorY + 0.43, wheelZ - 0.13);
  }
  foot(side, out) { return out.set(side * 0.12, this.L.saddle.y - 0.48, this.L.saddle.z + 0.5); }
  update(dt, speed, steer, riding, night = 0) {
    this.t += dt;
    for (const w of this.wheels) w.rotation.x += (speed * dt) / this.wheelR;
    const want = riding ? steer * 0.55 : 0;
    this.steerNow = (this.steerNow ?? 0) + (want - (this.steerNow ?? 0)) * (1 - Math.exp(-dt * 8));
    for (const f of this.front) f.rotation.y = this.steerNow;
    if (this.steer) this.steer.rotation.z = -this.steerNow * 4;
    this.lights.update(dt, speed, riding ? steer : 0, riding, night, riding && this.brake);
    this.speedo.userData.lit(night); this.rev.userData.lit(night);
    this.speedo.userData.set(Math.abs(speed) * 3.6); { const v = Math.abs(speed); this.rev.userData.set(riding ? 0.8 + ((v % 4.5) / 4.5) * 1.8 + (v > 0.3 ? 0.5 : 0) : 0); }
    // the light bar: red and blue flashing in turn, double flashes
    if (this.siren) {
      const c = (this.t * 2.2) % 1, a = (c < 0.12 || (c > 0.2 && c < 0.32)) ? 1 : 0, b = (c > 0.5 && c < 0.62) || (c > 0.7 && c < 0.82) ? 1 : 0;
      this.redL.emissiveIntensity = 0.2 + a * (night ? 9 : 5); this.blueL.emissiveIntensity = 0.2 + b * (night ? 9 : 5);
    } else { this.redL.emissiveIntensity = 0.2; this.blueL.emissiveIntensity = 0.2; }
  }
}

export class Ambulance extends EmergencyVehicle {
  constructor() {
    super();
    this.kind = 'ambulance';
    this.wheelR = 0.38;
    this.L = { saddle: V(0, 1.02, 0.85), bar: V(0, 1.4, 1.25) };
    this.build({ wid: 1.96, cabZ: 1.12, offX: 0.45, wheelR: 0.38, wheelW: 0.21, arch: 0.45, wheelX: 0.85, axles: [1.72, -1.55], roofY: 2.2 });
    const add = this.add, L = this.lights, white = paintM('#f6f6f2'), { black, chrome, glass, rubber, dark } = M;
    // ---- one body from nose to tail: a short sloping bonnet, the cab, and the taller patient box behind, its wheel
    // arches cut in the side
    const HW = 0.98, zf = 2.56, zb = -2.46, sill = 0.42, arches = [[1.72, 0.4, 0.45], [-1.55, 0.4, 0.45]], CZ = 1.78, BZ = 0.52;
    const P = plan({ w: (z) => HW - 0.05 * Math.max(0, (z - 1.7) / 0.86) ** 2, zf, zb, rf: 0.26, rb: 0.08, bowF: 0.1, cuts: [...archCuts(arches), CZ, BZ, 0.7], step: 0.6, corner: 6 }), A = around(P), edge = archEdge(sill, arches), F = (x) => faceZ(P, x), waist = (p) => (p.z > CZ ? 1.32 - 0.24 * ((p.z - CZ) / 0.8) ** 1.4 : 1.32);
    add(shell(A.filter((p) => p.z > BZ - 1e-3), edge, waist, { t: 0.03, round: 0, tuck: 0.03, rows: 8, loop: false }), white);
    const lower = tail(P, BZ); lower.unshift(A.filter((p) => p.x < 0 && Math.abs(p.z - BZ) < 1e-3)[0]); lower.push(A.filter((p) => p.x > 0 && Math.abs(p.z - BZ) < 1e-3)[0]);
    add(lid(P, waist, { from: CZ, crown: 0.05, rows: 5 }), white); // the bonnet
    for (const s of [-1, 1]) add(bar([s * 0.5, 1.36, 1.86], [s * 0.42, 1.185, 2.44], 0.02, 0.012, [0, 1, 0]), white);
    // the box, with its rounded roof
    const BP = plan({ w: 1.0, zf: BZ + 0.02, zb, rf: 0.06, rb: 0.08, cuts: [...archCuts([arches[1]]), zb + 0.1, BZ - 0.08], step: 0.6 }), be = archEdge(sill, [arches[1]]);
    add(shell(around(BP), be, 2.3, { tuck: 0.02, rows: 3 }), white); add(roof(BP, 2.3, 0.12, 0.05, 3), white);
    add(band(around(BP), [[-0.02, 2.275], [0.014, 2.285], [0.014, 2.305], [0.0, 2.315]], { loop: true }), black);
    // the cab's roof, sloping up to meet the box
    const CP = plan({ w: 0.93, zf: 1.62, zb: BZ - 0.1, rf: 0.2, rb: 0.03, bowF: 0.06, step: 0.4 }); add(shell(around(CP), 1.98, 2.06, { t: 0.04, rows: 1 }), white); add(roof(CP, 2.06, 0.12, 0.03, 3), white);
    this.cab(P.map((p) => ({ ...p, z: p.z > 1.0 ? Math.min(p.z, 1.0 + (p.z - 1.0) * 0.55) : p.z })), { y0: 1.33, y1: 1.99, back: 0.66, rake: 0.24, paint: white, sill: 0.62, doorBack: 1.22 });
    // the livery on both sides (the right way round on each), the back doors, AMBULANCE backwards across the nose
    const side = picture(ambulanceSide());
    for (const s of [-1, 1]) add(sidePanel(BP, s, zb + 0.1, BZ - 0.08, 0.6, 1.98, (p) => be(p) + 0.012, 0.004), side);
    add(new THREE.PlaneGeometry(1.8, 1.55).rotateY(Math.PI), picture(canvasTex(512, 512, (g2, w, h) => { g2.fillStyle = '#f6f6f2'; g2.fillRect(0, 0, w, h); redCross(g2, w * 0.27, h * 0.52, 90); redCross(g2, w * 0.73, h * 0.52, 90); for (let i = 0; i < 16; i++) { g2.fillStyle = i % 2 ? '#e2231a' : '#ff8a1c'; g2.fillRect(i * 32, h * 0.72, 32, 40); } })), 0, 1.4, zb - 0.004);
    { const f = add(new THREE.PlaneGeometry(1.1, 0.17), picture(canvasTex(512, 80, (g2, w, h) => { g2.fillStyle = '#f6f6f2'; g2.fillRect(0, 0, w, h); g2.save(); g2.scale(-1, 1); g2.fillStyle = '#d4161c'; g2.font = 'bold 60px Arial'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('AMBULANCE', -w / 2, h / 2 + 2); g2.restore(); })), 0, 1.262, 2.33); f.rotation.x = -1.22; }
    for (const s of [-1, 1]) {
      const x = 0.42 * s, z = zb - 0.012; // back doors: windows, joint, hinges, handles; lamps down the corners
      add(new THREE.PlaneGeometry(0.56, 0.42).rotateY(Math.PI), std('#46525a', { roughness: 0.12, metalness: 0.4 }), x, 1.9, z); add(frame([[x - 0.28, 1.69, z], [x + 0.28, 1.69, z], [x + 0.28, 2.11, z], [x - 0.28, 2.11, z]], 0.028, [0, 0, 1]), rubber);
      for (const y of [0.9, 1.5, 2.1]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), chrome, s * 0.86, y, z); add(RB(0.04, 0.2, 0.05, 0.015), black, s * 0.08, 1.2, z - 0.01);
      add(new THREE.PlaneGeometry(1.9, 0.2).rotateY(s * Math.PI / 2), std('#c6d0d4', { roughness: 0.25 }), s * 1.006, 2.09, -0.95); add(frame([[s * 1.006, 1.99, -1.9], [s * 1.006, 1.99, 0.0], [s * 1.006, 2.19, 0.0], [s * 1.006, 2.19, -1.9]], 0.026, [1, 0, 0]), rubber);
      add(new THREE.BoxGeometry(0.006, 1.45, 0.01), black, s * 1.004, 1.35, 0.3); add(new THREE.BoxGeometry(0.03, 0.03, 1.5), M.steel, s * 1.008, 2.235, -0.4); // the sliding door and its rail
      add(RB(0.13, 0.52, 0.04, 0.025), black, s * 0.9, 0.92, zb - 0.0);
      L.add('tail', RB(0.1, 0.17, 0.04, 0.02), s * 0.9, 1.07, zb - 0.014); L.add(s > 0 ? 'l' : 'r', RB(0.1, 0.12, 0.04, 0.02), s * 0.9, 0.91, zb - 0.014); L.add('rev', RB(0.1, 0.1, 0.04, 0.02), s * 0.9, 0.78, zb - 0.014);
      // the front lamps: oblong, wrapped in their housings at the corners, an indicator beside each
      const zl = F(0.62); add(RB(0.36, 0.23, 0.06, 0.03), black, s * 0.62, 0.86, zl - 0.004); L.add('head', stretch(RB(0.24, 0.18, 0.05, 0.03)), s * 0.58, 0.86, zl + 0.018); L.add(s > 0 ? 'l' : 'r', RB(0.07, 0.18, 0.05, 0.02), s * 0.755, 0.86, F(0.755) + 0.02);
      L.add(s > 0 ? 'l' : 'r', RB(0.012, 0.035, 0.08, 0.005), s * 0.985, 1.12, 1.98 - 0.72);
      add(RB(0.2, 0.05, 0.5, 0.015), black, s * 0.98, 0.37, 0.95); // the step up
    }
    add(new THREE.BoxGeometry(0.012, 1.55, 0.006), black, 0, 1.4, zb - 0.009);
    { const q = nose(P, 2.3).filter((p) => Math.abs(p.x) < 0.43); add(band(q, [[0.004, 0.72], [0.01, 0.73], [0.01, 0.98], [0.004, 0.99]]), black); for (let i = 0; i < 5; i++) add(band(q, halfRound(0.755 + i * 0.05, 0.016, 0.026, 0.004)), std('#c6cacc', { metalness: 0.5, roughness: 0.4 })); }
    add(band(nose(P, 2.05), halfRound(0.53, 0.2, 0.08)), std('#4a4c4e', { roughness: 0.7 })); add(band(tail(BP, -2.2), halfRound(0.5, 0.16, 0.09)), std('#4a4c4e', { roughness: 0.7 }));
    const N = plateSlot(false); add(N.geo(0.46, 0.11), N.material, 0, 0.54, F(0) + 0.085); add(N.geo(0.46, 0.11, true), N.material, 0, 0.7, zb - 0.02);
    add(RB(1.7, 0.2, 4.7, 0.06), dark, 0, 0.4, 0);
    add(new THREE.BoxGeometry(1.8, 0.03, 1.5), std('#2c2e30', { roughness: 0.9 }), 0, 0.56, 1.25); add(new THREE.BoxGeometry(1.84, 1.4, 0.03), std('#d8dad6', { roughness: 0.8 }), 0, 1.3, BZ + 0.05); add(new THREE.BoxGeometry(1.7, 0.012, 1.1), std('#d8d6cc', { roughness: 0.9 }), 0, 2.03, 1.05);
    this.cabin(0.95, 0.85, 1.4, 1.3, 1.72, 0.58);
    L.build(this.body);
    this.exhaust = V(0.45 + 0.6, 0.35, -2.5);
  }
}

export class FireTruck extends EmergencyVehicle {
  constructor() {
    super();
    this.kind = 'firetruck';
    this.wheelR = 0.5;
    this.L = { saddle: V(0, 1.42, 2.25), bar: V(0, 1.85, 2.68) };
    this.build({ wid: 2.36, cabZ: 2.3, offX: 0.55, wheelR: 0.5, wheelW: 0.28, arch: 0.6, wheelX: 1.0, axles: [2.5, -2.1], roofY: 2.95 });
    const red = paintM('#c4161c'), { black, chrome, glass, rubber, dark } = M, L = this.lights;
    const add = this.add, alu = std('#b4b9bd', { metalness: 0.7, roughness: 0.4 }), white = std('#f4f4f0', { roughness: 0.5 }), brass = std('#d0a040', { metalness: 0.9, roughness: 0.24 });
    // ---- the cab: hollow, with rounded corners, the arch cut in its skirt, big windows in rubber, a crowned roof
    const HW = 1.18, zf = 3.68, CB = 1.32, arches = [[2.5, 0.52, 0.6]], P = plan({ w: HW, zf, zb: CB, rf: 0.24, rb: 0.05, bowF: 0.06, cuts: archCuts(arches), step: 0.5, corner: 6 }), edge = archEdge(0.62, arches), F = (x) => faceZ(P, x);
    add(shell(around(P), edge, 1.86, { t: 0.04, tuck: 0.03, rows: 6 }), red); add(shell(around(P), 2.62, 2.78, { t: 0.04, rows: 1 }), red); add(roof(P, 2.78, 0.16, 0.04, 3), red);
    add(shell(around(P).filter((p) => p.z < CB + 0.02 && Math.abs(p.nz) > 0.9), 1.84, 2.64, { t: 0.04, rows: 1, loop: false }), red);
    add(new THREE.BoxGeometry(2.3, 0.8, 0.05), red, 0, 2.24, CB + 0.02);
    this.cab(P, { y0: 1.87, y1: 2.63, back: 1.62, rake: 0.1, paint: red, sill: 1.16, doorBack: 3.25 });
    for (const s of [-1, 1]) add(bar([s * 1.166, 1.86, 2.34], [s * 1.14, 2.64, 2.34], 0.12, 0.05), red); // the crew door's pillar
    add(band(around(P).filter((p) => p.z > CB + 0.06), halfRound(1.0, 0.1, 0.008)), white); add(band(around(P).filter((p) => p.z > CB + 0.06), halfRound(1.075, 0.025, 0.01)), std('#ffd21a', { roughness: 0.5 }));
    const words = picture(canvasTex(512, 96, (g2, w, h) => { g2.fillStyle = '#a11217'; g2.fillRect(0, 0, w, h); g2.fillStyle = '#f4f4f0'; g2.font = 'bold 62px Arial'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('FIRE SERVICE', w / 2, h / 2 + 3); }));
    for (const s of [-1, 1]) add(sidePanel(P, s, 1.5, 3.3, 1.3, 1.6, null, 0.006), words);
    // ---- the locker body: roller shutters down each side between bright sills, the wheel arch, an edge rail on top
    const BP = plan({ w: HW, zf: 1.12, zb: -3.55, rf: 0.05, rb: 0.07, cuts: [...archCuts([[-2.1, 0.52, 0.6]]), 1.05, -3.46], step: 0.8 }), be = archEdge(0.62, [[-2.1, 0.52, 0.6]]);
    add(shell(around(BP), be, 2.76, { tuck: 0.02, rows: 4 }), red); add(roof(BP, 2.76, 0.05, 0.0, 2), alu);
    const lockers = picture(fireSide());
    for (const s of [-1, 1]) {
      add(sidePanel(BP, s, -3.46, 1.05, 1.0, 2.72, (p) => be(p) + 0.02, 0.005), lockers);
      add(new THREE.BoxGeometry(0.03, 0.05, 4.6), alu, s * 1.19, 2.74, -1.22); add(bar([s * 1.187, 1.02, 1.05], [s * 1.187, 1.02, -1.45], 0.04, 0.02), alu);
      for (let i = 0; i < 4; i++) add(rod([s * 1.12, 2.8, 0.9 - i * 1.4], [s * 1.12, 2.98, 0.9 - i * 1.4], 0.014), alu); add(rod([s * 1.12, 2.98, 0.95], [s * 1.12, 2.98, -3.4], 0.016), alu);
      add(RB(0.24, 0.05, 0.7, 0.015), alu, s * 1.1, 0.56, 1.68); // the step into the cab
      // lamps in chrome bezels, a tail panel each side
      add(new THREE.TorusGeometry(0.135, 0.022, 8, 22), chrome, s * 0.86, 1.3, F(0.86) + 0.012); L.add('head', lensGeo(0.128, 0.3), s * 0.86, 1.3, F(0.86) + 0.004);
      add(new THREE.TorusGeometry(0.08, 0.014, 8, 18), chrome, s * 0.6, 1.3, F(0.6) + 0.01); L.add('head', lensGeo(0.074, 0.3), s * 0.6, 1.3, F(0.6) + 0.004);
      L.add(s > 0 ? 'l' : 'r', RB(0.2, 0.07, 0.05, 0.02), s * 0.84, 1.11, F(0.84) + 0.012);
      add(RB(0.2, 0.52, 0.04, 0.03), black, s * 1.0, 1.35, -3.56);
      L.add('tail', lensGeo(0.075, 0.3).rotateY(Math.PI), s * 1.0, 1.52, -3.58); L.add(s > 0 ? 'l' : 'r', lensGeo(0.06, 0.3).rotateY(Math.PI), s * 1.0, 1.35, -3.58); L.add('rev', lensGeo(0.048, 0.3).rotateY(Math.PI), s * 1.0, 1.21, -3.58);
    }
    add(RB(2.05, 0.28, 7.0, 0.06), dark, 0, 0.66, 0);
    { const q = nose(P, 3.55).filter((p) => Math.abs(p.x) < 0.44); add(band(q, [[0.004, 1.17], [0.01, 1.18], [0.01, 1.6], [0.004, 1.61]]), black); for (let i = 0; i < 7; i++) add(band(q, halfRound(1.21 + i * 0.058, 0.02, 0.032, 0.004)), chrome); add(frame([[-0.45, 1.16, F(0.4) + 0.02], [0.45, 1.16, F(0.4) + 0.02], [0.45, 1.62, F(0.4) + 0.02], [-0.45, 1.62, F(0.4) + 0.02]], 0.035, [0, 0, 1]), chrome); }
    add(band(nose(P, 3.1), halfRound(0.72, 0.26, 0.12)), chrome); add(band(nose(P, 3.1), halfRound(0.56, 0.08, 0.05)), black);
    { const bell = add(new THREE.LatheGeometry([[0.02, 0.15], [0.05, 0.145], [0.075, 0.1], [0.09, 0.03], [0.125, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 20), brass, 0.98, 1.72, 3.66); bell.material.side = THREE.DoubleSide; add(pipe([[0.98, 1.66, 3.5], [0.98, 1.9, 3.56], [0.98, 1.9, 3.66], [0.98, 1.86, 3.66]], 0.012), chrome); } // the brass bell on its bracket
    // ---- up top: the ladder on its gantry, a coiled hose reel, rolled hoses; the pump panel at the back
    for (const s of [-1, 1]) { add(RB(0.05, 0.09, 4.4, 0.015), alu, s * 0.3 - 0.45, 3.1, -1.25); }
    for (let i = 0; i < 15; i++) add(rod([-0.75, 3.1, 0.8 - i * 0.29], [-0.15, 3.1, 0.8 - i * 0.29], 0.016), alu);
    for (const z of [0.6, -3.1]) { add(rod([-0.95, 3.03, z], [0.0, 3.03, z], 0.022), alu); for (const x of [-0.92, -0.03]) add(rod([x, 2.78, z], [x, 3.03, z], 0.02), alu); }
    for (let i = 0; i < 5; i++) add(new THREE.TorusGeometry(0.25, 0.035, 7, 22).rotateY(Math.PI / 2), i % 2 ? std('#c8a878', { roughness: 0.9 }) : std('#b08a58', { roughness: 0.9 }), 0.45 + i * 0.068, 3.12, 0.72);
    for (const x of [0.39, 0.79]) add(rod([x, 3.12, 0.72], [x + 0.02, 3.12, 0.72], 0.31, 22), red); add(rod([0.3, 3.12, 0.72], [0.9, 3.12, 0.72], 0.03, 8), alu); for (const x of [0.34, 0.86]) add(rod([x, 2.78, 0.72], [x, 3.12, 0.72], 0.022), alu);
    for (const z of [-1.4, -2.0, -2.6]) { add(new THREE.TorusGeometry(0.17, 0.05, 7, 20).rotateX(Math.PI / 2), std('#c8a878', { roughness: 0.9 }), 0.6, 2.84, z); add(new THREE.TorusGeometry(0.07, 0.045, 7, 16).rotateX(Math.PI / 2), std('#b08a58', { roughness: 0.9 }), 0.6, 2.84, z); }
    add(RB(1.6, 1.0, 0.05, 0.03), alu, 0, 1.75, -3.56); add(frame([[-0.8, 1.25, -3.59], [0.8, 1.25, -3.59], [0.8, 2.25, -3.59], [-0.8, 2.25, -3.59]], 0.03, [0, 0, 1]), chrome);
    for (const x of [-0.5, 0, 0.5]) { add(new THREE.CylinderGeometry(0.075, 0.085, 0.13, 14).rotateX(Math.PI / 2), brass, x, 1.45, -3.63); add(new THREE.TorusGeometry(0.075, 0.012, 6, 16), red, x, 1.7, -3.65); add(rod([x, 1.7, -3.58], [x, 1.7, -3.65], 0.014), chrome); add(new THREE.CircleGeometry(0.06, 18).rotateY(Math.PI), white, x, 1.98, -3.6); add(new THREE.TorusGeometry(0.062, 0.009, 6, 18), chrome, x, 1.98, -3.6); add(new THREE.BoxGeometry(0.006, 0.05, 0.004).rotateZ(0.6 + x).translate(0, 0.015, 0), red, x, 1.98, -3.605); }
    add(RB(2.2, 0.06, 0.4, 0.02), alu, 0, 0.62, -3.68); add(RB(2.2, 0.08, 0.02, 0.006), std('#ffd21a', { roughness: 0.5 }), 0, 0.62, -3.885); // the rear step
    { const N = plateSlot(false); add(N.geo(0.5, 0.12), N.material, 0, 0.73, F(0) + 0.125); add(N.geo(0.5, 0.12, true), N.material, 0, 1.06, -3.565); }
    add(new THREE.BoxGeometry(2.2, 0.03, 2.2), std('#2c2e30', { roughness: 0.9 }), 0, 0.98, 2.45); add(new THREE.BoxGeometry(2.2, 0.012, 2.1), std('#d8d6cc', { roughness: 0.9 }), 0, 2.76, 2.45);
    this.cabin(1.35, 2.25, 1.85, 2.72, 2.1, 1.0);
    add(RB(1.9, 0.12, 0.45, 0.04), std('#3a4454', { roughness: 0.95 }), 0, 1.35, 1.65); add(RB(1.9, 0.6, 0.08, 0.04), std('#3a4454', { roughness: 0.95 }), 0, 1.68, 1.42);
    L.build(this.body);
    this.exhaust = V(0.55 + 0.9, 0.6, -3.6);
    // the water cannon on the roof: a turret that swings round, a barrel that lifts, a brass nozzle (K sprays)
    this.monitor = new THREE.Group(); this.monitor.position.set(0, 2.86, -0.05); this.root.add(this.monitor);
    add(new THREE.CylinderGeometry(0.16, 0.2, 0.14, 16), alu, 0, 0.07, 0, this.monitor);
    this.turret = new THREE.Group(); this.turret.position.y = 0.14; this.monitor.add(this.turret);
    add(RB(0.34, 0.12, 0.3, 0.04), red, 0, 0.06, 0, this.turret);
    for (const sx of [-1, 1]) add(RB(0.05, 0.3, 0.16, 0.02), red, sx * 0.13, 0.25, 0, this.turret);
    this.barrel = new THREE.Group(); this.barrel.position.y = 0.3; this.turret.add(this.barrel);
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 14).rotateZ(Math.PI / 2), alu, 0, 0, 0, this.barrel);
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.85, 14).rotateX(Math.PI / 2), chrome, 0, 0, 0.42, this.barrel);
    add(new THREE.CylinderGeometry(0.035, 0.055, 0.2, 14).rotateX(Math.PI / 2), brass, 0, 0, 0.94, this.barrel);
    this.nozzleTip = V(0, 0, 1.06);
  }
  // point the cannon: yaw round from straight ahead, pitch up from level (radians), eased by the caller
  aim(yaw, pitch) { this.turret.rotation.y = yaw; this.barrel.rotation.x = -pitch; }
}
