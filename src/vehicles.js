// Two more rides: a green-and-yellow auto rickshaw the boy can drive, and a wooden rowing boat at the ghat.
import * as THREE from 'three';
import { mergeGeometries } from './merge.js';
import { kept } from './mats.js';
import { consolidate } from './animals.js';
import { ellipsoid, lathe } from './shapes.js';
import { ik2 } from './bicycle.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });

// Front wheels turn with the steering, eased so they swing over smoothly rather than snapping; the angle is
// limited to what a real steering box allows (about 32°).
function steerWheels(v, steer, dt) {
  const want = Math.max(-0.56, Math.min(0.56, (steer || 0) * 1.25));
  v.steerNow = (v.steerNow ?? 0) + (want - (v.steerNow ?? 0)) * (1 - Math.exp(-dt * 9));
  for (const f of v.front ?? []) f.rotation.y = v.steerNow;
}

// ---- tyres & wheels, shared by every vehicle ----
// tyre: a lathed carcass with rounded shoulders and a bulging sidewall, two staggered rows of tread blocks
// split by a centre groove, and a raised lettering band on each wall. rim: a dished steel wheel with vent
// holes, a hub cap and wheel nuts. Geometry is cached per size, so many wheels cost little.
const _wcache = new Map();
// (a wheel's shapes keep their arrays on this side, unlike other merged ones: a vehicle built later on merges them
// into its own again)
const keepArrays = (g) => { g.userData.freeable = false; return g; };
function tyreGeos(r, w) {
  const key = r.toFixed(3) + ':' + w.toFixed(3);
  if (_wcache.has(key)) return _wcache.get(key);
  const prof = [];
  const ri = r * 0.64; // bead seat
  const pts = [[ri, -w * 0.42], [r * 0.78, -w * 0.5], [r * 0.9, -w * 0.5], [r - w * 0.2, -w * 0.46], [r - w * 0.06, -w * 0.36], [r, -w * 0.22], [r, w * 0.22], [r - w * 0.06, w * 0.36], [r - w * 0.2, w * 0.46], [r * 0.9, w * 0.5], [r * 0.78, w * 0.5], [ri, w * 0.42]];
  for (const [a, b] of pts) prof.push(new THREE.Vector2(a, b));
  const carcass = new THREE.LatheGeometry(prof, 40).rotateZ(Math.PI / 2);
  const blocks = [];
  const n = Math.max(18, Math.round(r * 56));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const off = side > 0 ? 0 : Math.PI / n;
      blocks.push(new THREE.BoxGeometry(w * 0.36, r * 0.035, ((Math.PI * 2 * r) / n) * 0.62).translate(side * w * 0.22, r + r * 0.012, 0).rotateX(a + off));
    }
  }
  const tread = mergeGeometries(blocks);
  const band = [];
  for (const sx of [-1, 1]) band.push(new THREE.TorusGeometry(r * 0.84, w * 0.025, 4, 40).rotateY(Math.PI / 2).translate(sx * w * 0.49, 0, 0));
  const letters = mergeGeometries(band);
  // the steel rim: a dish with a ring of vent holes suggested by dark slots, centre hub and nuts
  const dish = new THREE.LatheGeometry([[ri * 1.02, -w * 0.4], [ri * 0.95, -w * 0.3], [ri * 0.55, -w * 0.18], [ri * 0.42, -w * 0.08], [0.001, -w * 0.08]].map(([a, b]) => new THREE.Vector2(a, b)), 28).rotateZ(Math.PI / 2);
  const dishes = mergeGeometries([dish.clone(), dish.clone().scale(-1, 1, 1)]);
  const vents = [], nuts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    for (const sx of [-1, 1]) vents.push(new THREE.BoxGeometry(0.004, ri * 0.18, ri * 0.11).translate(sx * w * 0.27, ri * 0.72, 0).rotateX(a));
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    for (const sx of [-1, 1]) nuts.push(new THREE.CylinderGeometry(ri * 0.05, ri * 0.05, w * 0.1, 6).rotateZ(Math.PI / 2).translate(sx * w * 0.12, Math.cos(a) * ri * 0.3, Math.sin(a) * ri * 0.3));
  }
  const cap = mergeGeometries([-1, 1].map((sx) => new THREE.SphereGeometry(ri * 0.26, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-sx * Math.PI / 2).scale(0.55, 1, 1).translate(sx * w * 0.1, 0, 0)));
  const out = { carcass, tread, letters, dishes, vents: mergeGeometries(vents), nuts: mergeGeometries(nuts), cap };
  for (const k in out) keepArrays(out[k]);
  _wcache.set(key, out);
  return out;
}
const _wm = new Map();
const wmat = (c, o) => { const k = c + JSON.stringify(o); if (!_wm.has(k)) _wm.set(k, std(c, o)); return _wm.get(k); };
// the rubber's own relief, as a bump map over the carcass (u round the tyre, v across it from bead to bead):
// moulded rings and a band of raised lettering on each sidewall, zig-zag grooves and sipes across the tread
let _treadTex = null;
function treadTexture() {
  if (_treadTex) return _treadTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 1024, 256);
  for (const [y0, y1] of [[18, 92], [164, 238]]) {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, y0 + 6, 1024, 3); g.fillRect(0, y1 - 9, 1024, 3);
    g.fillStyle = '#a8a8a8'; g.font = 'bold 22px Arial'; g.textBaseline = 'middle';
    for (let x = 20; x < 1024; x += 256) { g.fillText('RADIAL  TUBELESS', x, (y0 + y1) / 2 - 8); g.font = '14px Arial'; g.fillText('165/80 R14  85T', x + 30, (y0 + y1) / 2 + 14); g.font = 'bold 22px Arial'; }
  }
  // the tread: two zig-zag grooves round the tyre, sipes cut across the blocks between them
  g.strokeStyle = '#3a3a3a'; g.lineWidth = 7;
  for (const y of [112, 144]) { g.beginPath(); for (let x = 0; x <= 1024; x += 16) g.lineTo(x, y + ((x / 16) % 2 ? 5 : -5)); g.stroke(); }
  g.lineWidth = 2.5;
  for (let x = 0; x < 1024; x += 21) { g.beginPath(); g.moveTo(x, 96); g.lineTo(x + 6, 108); g.moveTo(x + 10, 118); g.lineTo(x + 4, 138); g.moveTo(x, 148); g.lineTo(x + 6, 160); g.stroke(); }
  _treadTex = new THREE.CanvasTexture(c); _treadTex.wrapS = _treadTex.wrapT = THREE.RepeatWrapping; _treadTex.anisotropy = 4;
  return _treadTex;
}
function wheelMesh(r, w, rubber, hub, { wall = null } = {}) {
  const G = tyreGeos(r, w);
  const g = new THREE.Group();
  const rub = rubber ?? wmat('#1c1b1a', { roughness: 0.92 });
  if (!rub.userData.tread) { rub.userData.tread = true; rub.bumpMap = treadTexture(); rub.bumpScale = 1.4; rub.needsUpdate = true; }
  const steel = hub ?? wmat('#c9cdd1', { metalness: 0.75, roughness: 0.3 });
  const mesh = (geo, m, shadow = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = shadow; g.add(o); return o; };
  // two meshes per wheel (rubber and steel) rather than seven: the tread, the sidewall lettering and the dark
  // vent slots share the rubber; the dish, the nuts and the hub cap share the steel
  G.rubberAll ??= keepArrays(mergeGeometries([G.carcass, G.tread, G.vents, ...(wall ? [] : [G.letters])]));
  G.steelAll ??= keepArrays(mergeGeometries([G.dishes, G.nuts, G.cap]));
  mesh(G.rubberAll, rub);
  mesh(G.steelAll, steel);
  if (wall) mesh(G.letters, wmat(wall, { roughness: 0.6 }), false);
  return g;
}

// ---------------- auto rickshaw ----------------
// Built from rounded panels: a green tub and cowl with a yellow belt line, a black canvas hood on a yellow
// roof, a curved windshield, chrome trim, mirrors, a little dashboard, lights and a number plate.
// A dashboard gauge that works: a printed face (lit from behind at night) and a red needle. set(value) moves it.
const _gaugeTex = new Map();
function gaugeTexture(max, labels, caption) {
  const key = max + '|' + (labels ?? '') + '|' + caption;
  if (_gaugeTex.has(key)) return _gaugeTex.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#f2efe6'; g.fillStyle = '#f2efe6'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const major = labels ? labels.length - 1 : max / 20;
  for (let i = 0; i <= major * (labels ? 1 : 2); i++) {
    const f = i / (major * (labels ? 1 : 2)), a = ((225 - 270 * f) * Math.PI) / 180, big = labels || i % 2 === 0;
    const r0 = big ? 92 : 102, r1 = 116;
    g.lineWidth = big ? 5 : 2.5;
    g.beginPath(); g.moveTo(128 + Math.cos(a) * r0, 128 - Math.sin(a) * r0); g.lineTo(128 + Math.cos(a) * r1, 128 - Math.sin(a) * r1); g.stroke();
    if (big) { g.font = `600 ${labels ? 30 : 22}px Inter, Arial, sans-serif`; g.fillText(labels ? labels[i] : String((i / 2) * 20), 128 + Math.cos(a) * 68, 128 - Math.sin(a) * 68); }
  }
  g.font = '500 17px Inter, Arial, sans-serif'; g.fillStyle = '#b9b4a8'; g.fillText(caption, 128, 190);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  _gaugeTex.set(key, t);
  return t;
}
export function makeGauge(r, max = 120, { labels = null, caption = 'km/h' } = {}) {
  const g = new THREE.Group();
  const tex = gaugeTexture(max, labels, caption);
  const face = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12, roughness: 0.45 });
  g.add(new THREE.Mesh(new THREE.CircleGeometry(r, 28), face));
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.07, 6, 28), std('#c9cdd1', { metalness: 0.9, roughness: 0.25 }));
  g.add(bezel);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(r * 0.07, r * 0.86, 0.001).translate(0, r * 0.33, 0), new THREE.MeshBasicMaterial({ color: '#ff3a22' }));
  needle.position.z = 0.002;
  g.add(needle);
  const hub = new THREE.Mesh(new THREE.CircleGeometry(r * 0.13, 12), std('#151515'));
  hub.position.z = 0.003; g.add(hub);
  let shown = 0;
  g.userData = { face, set(v) { shown += (Math.min(max, Math.max(0, v)) - shown) * 0.2; needle.rotation.z = ((225 - 270 * (shown / max) - 90) * Math.PI) / 180; } };
  g.userData.set(0);
  return g;
}
// merge the direct mesh children of one group by material (things flagged keep, and sub-groups, are left alone)
function consolidateFlat(group) {
  const buckets = new Map();
  for (const c of group.children) {
    if (!c.isMesh || c.userData.keep || c.children.length || c.material.transparent) continue;
    if (!buckets.has(c.material)) buckets.set(c.material, []);
    buckets.get(c.material).push(c);
  }
  for (const [m, list] of buckets) {
    if (list.length < 2) continue;
    const geos = list.map((c) => {
      c.updateMatrix();
      let gg = c.geometry.clone().applyMatrix4(c.matrix);
      if (gg.index) gg = gg.toNonIndexed();
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
      if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
      return gg;
    });
    const merged = new THREE.Mesh(mergeGeometries(geos), m);
    merged.castShadow = merged.receiveShadow = true;
    for (const c of list) group.remove(c);
    group.add(merged);
  }
}
// rounded boxes: each size made once, then handed out as copies (dozens of vehicles share the same panels,
// and making one is slow); copies, so a caller can still move or bend its own
const RBS = new Map();
export const dropBoxCache = () => RBS.clear(); // (once the world is built)
const RB = (w, h, d, r = 0.06, seg = 3) => {
  const key = `${w},${h},${d},${r},${seg}`;
  let g = RBS.get(key);
  if (!g) { if (RBS.size > 2000) RBS.clear(); RBS.set(key, (g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)))); }
  return new THREE.BufferGeometry().copy(g);
};
// a made-up number plate: random letters and digits, never a real registration code (the first letter is
// one no real region code starts with)
export function randomPlate() {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ', F = 'EFQVXYZ', r = (s) => s[Math.floor(Math.random() * s.length)], d = () => Math.floor(Math.random() * 10);
  return Math.random() < 0.5 ? `${r(F)}${r(L)}${r(L)} ${1 + Math.floor(Math.random() * 9)}${d()}${d()}${d()}` : `${r(F)}${r(L)} ${d()}${1 + Math.floor(Math.random() * 9)} ${r(L)}${r(L)}`;
}
const plateTexture = kept((text) => {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f2c81e'; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#111'; g.font = 'bold 34px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
});
export const AUTO = {
  saddle: V(0, 0.76, 0.3), bar: V(0, 1.03, 0.78), stack: V(0.42, 0.3, -1.1),
};
export class AutoRickshaw {
  constructor({ body = '#1f7a44', top = '#f0c419' } = {}) {
    this.kind = 'auto';
    this.L = AUTO;
    const green = std(body, { roughness: 0.32, metalness: 0.25 }), yellow = std(top, { roughness: 0.32, metalness: 0.25 });
    const black = std('#141414', { roughness: 0.55 }), canvas = std('#1a1a1a', { roughness: 0.95, side: THREE.DoubleSide });
    const chrome = std('#d4d8dc', { metalness: 0.95, roughness: 0.18 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe2ea', roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide });
    const rubber = std('#1a1918', { roughness: 0.9 }), seat = std('#2a1d18', { roughness: 0.45 }), seam = std('#4a3428', { roughness: 0.5 });
    const red = std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), amber = std('#f08a12', { emissive: '#5a2a06', emissiveIntensity: 0.6 });
    this.lamp = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
    // chassis & floor
    add(RB(1.24, 0.1, 2.05, 0.04), black, 0, 0.34, -0.12);
    // rear tub: green lower body, yellow belt-line, black skirt
    add(RB(1.36, 0.46, 1.22, 0.1, 4), green, 0, 0.6, -0.58);
    add(RB(1.38, 0.07, 1.24, 0.03), yellow, 0, 0.86, -0.58);
    add(RB(1.37, 0.08, 1.23, 0.03), black, 0, 0.4, -0.58);
    // front cowl: tapers to the nose, with the yellow cap and a chrome strip
    const cowl = add(RB(1.04, 0.72, 0.5, 0.2, 5), green, 0, 0.72, 0.86);
    cowl.scale.set(1, 1, 1);
    add(RB(0.86, 0.3, 0.3, 0.12, 4), green, 0, 0.55, 1.12);
    add(RB(1.06, 0.06, 0.52, 0.03), yellow, 0, 1.1, 0.86);
    add(RB(0.9, 0.04, 0.04, 0.015), chrome, 0, 0.82, 1.27);
    // side skirts joining cowl to tub
    for (const sx of [-1, 1]) add(RB(0.06, 0.32, 0.95, 0.03), green, sx * 0.56, 0.55, 0.2);
    // curved windshield in a chrome frame, with a wiper
    const ws = add(new THREE.CylinderGeometry(1.4, 1.4, 0.55, 20, 1, true, -0.34, 0.68).rotateY(Math.PI), glass, 0, 1.38, 2.25);
    ws.rotation.x = -0.18;
    for (const sx of [-1, 1]) { const p = add(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6), chrome, sx * 0.47, 1.38, 0.87); p.rotation.x = -0.18; }
    add(new THREE.BoxGeometry(0.02, 0.4, 0.01), black, 0.1, 1.3, 0.9).rotation.z = 0.5;
    // the hood: yellow roof panel, black canvas skin wrapping the top and back, valances
    add(RB(1.46, 0.07, 2.16, 0.03), yellow, 0, 1.69, -0.2);
    add(RB(1.42, 0.12, 2.1, 0.06, 4), canvas, 0, 1.62, -0.2);
    add(RB(1.4, 0.72, 0.06, 0.03), canvas, 0, 1.26, -1.24);
    add(RB(0.6, 0.22, 0.02, 0.01), glass, 0, 1.36, -1.275);
    for (const sx of [-1, 1]) {
      add(RB(0.05, 0.16, 2.1, 0.02), canvas, sx * 0.71, 1.54, -0.2);
      add(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 10).rotateX(Math.PI / 2), canvas, sx * 0.7, 1.45, -0.3); // rolled side curtain
      // pillars and the grab rail
      add(new THREE.CylinderGeometry(0.022, 0.022, 0.86, 8), black, sx * 0.67, 1.26, -1.2);
      add(new THREE.CylinderGeometry(0.022, 0.022, 0.84, 8), black, sx * 0.67, 1.27, 0.02);
      add(new THREE.CylinderGeometry(0.016, 0.016, 1.15, 8).rotateX(Math.PI / 2), chrome, sx * 0.64, 1.1, -0.62);
    }
    // seats with seams
    add(RB(0.44, 0.1, 0.34, 0.04), seat, 0, 0.72, 0.3);
    add(RB(0.4, 0.22, 0.06, 0.03), seat, 0, 0.86, 0.13);
    add(RB(1.18, 0.14, 0.46, 0.05, 4), seat, 0, 0.74, -0.68);
    add(RB(1.18, 0.5, 0.1, 0.05, 4), seat, 0, 1.04, -0.93);
    for (const x of [-0.3, 0.3]) add(new THREE.BoxGeometry(0.01, 0.5, 0.11), seam, x, 1.04, -0.93);
    // dashboard with a little speedo
    add(RB(0.6, 0.12, 0.12, 0.04), black, 0, 1.02, 1.0);
    add(new THREE.CircleGeometry(0.04, 16), std('#e8e4d8', { emissive: '#3a3420', emissiveIntensity: 0.5 }), 0.12, 1.04, 0.935).rotation.y = Math.PI;
    // engine & exhaust under the rear bench
    add(RB(0.52, 0.3, 0.45, 0.06), std('#5a5c5e', { metalness: 0.5, roughness: 0.4 }), 0.1, 0.28, -0.85);
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 10).rotateX(Math.PI / 2), chrome, AUTO.stack.x, AUTO.stack.y, -0.88);
    // rear: tail lights, number plate, mudflaps
    for (const sx of [-1, 1]) add(RB(0.12, 0.07, 0.03, 0.015), red, sx * 0.55, 0.72, -1.2);
    const plate = add(new THREE.PlaneGeometry(0.42, 0.11), new THREE.MeshStandardMaterial({ map: plateTexture('QXA 4521'), roughness: 0.5 }), 0, 0.55, -1.195);
    plate.rotation.y = Math.PI;
    // rear wheels with fenders and mudflaps
    this.wheels = [];
    for (const sx of [-1, 1]) {
      const w = wheelMesh(0.24, 0.14, rubber, chrome);
      w.position.set(sx * 0.6, 0.24, -0.65);
      g.add(w);
      this.wheels.push(w);
      add(new THREE.CylinderGeometry(0.29, 0.29, 0.18, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std('#1f7a44', { side: THREE.DoubleSide, roughness: 0.35, metalness: 0.25 }), sx * 0.6, 0.26, -0.65);
      add(new THREE.BoxGeometry(0.16, 0.18, 0.01), black, sx * 0.6, 0.12, -0.95);
    }
    // front: headlamp in a chrome ring, indicators; steering fork with handlebar, mirrors and the bulb horn
    add(new THREE.TorusGeometry(0.1, 0.018, 8, 20), chrome, 0, 0.82, 1.285);
    add(new THREE.CircleGeometry(0.095, 20), this.lamp, 0, 0.82, 1.29);
    for (const sx of [-1, 1]) add(RB(0.08, 0.05, 0.03, 0.012), amber, sx * 0.38, 0.95, 1.12);
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.9, 0.98);
    g.add(this.fork);
    const fw = wheelMesh(0.24, 0.12, rubber, chrome);
    fw.position.set(0, 0.24 - 0.9, 0.12);
    this.fork.add(fw);
    this.wheels.push(fw);
    add(new THREE.CylinderGeometry(0.27, 0.27, 0.14, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std('#1f7a44', { side: THREE.DoubleSide, roughness: 0.35 }), 0, 0.26 - 0.9, 0.12, this.fork);
    const by = AUTO.bar.y - 0.9, bz = AUTO.bar.z - 0.98;
    add(mergeGeometries([
      new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8).translate(0, -0.33, 0.08),
      new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8).rotateZ(Math.PI / 2).translate(0, by, bz),
      new THREE.CylinderGeometry(0.02, 0.02, 0.24, 8).rotateX(0.6).translate(0, by - 0.04, bz + 0.09),
    ]), chrome, 0, 0, 0, this.fork);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10).rotateZ(Math.PI / 2), rubber, sx * 0.27, by, bz, this.fork);
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), chrome, sx * 0.3, by + 0.15, bz + 0.02, this.fork);
      const mir = add(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 16).rotateX(Math.PI / 2), black, sx * 0.32, by + 0.32, bz + 0.03, this.fork);
      mir.rotation.y = sx * 0.3;
    }
    add(new THREE.SphereGeometry(0.045, 10, 8), black, 0.34, by + 0.02, bz - 0.02, this.fork);
    add(new THREE.ConeGeometry(0.04, 0.12, 10).rotateZ(-Math.PI / 2), chrome, 0.43, by + 0.02, bz - 0.02, this.fork);
    this.exhaust = V(AUTO.stack.x, AUTO.stack.y, -1.18);
  }
  foot(side, out) { return out.set(side * 0.13, 0.46, 0.7); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.24;
    this.fork.rotation.y = riding ? steer * 1.2 : 0.3;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.15;
    this.body.position.y = riding && speed > 0.1 ? Math.sin(performance.now() * 0.05) * 0.004 : 0;
  }
}

// ---------------- scooter ----------------
// A classic step-through scooter: curved leg shield, bulbous side cowls, a long bench seat, chrome trim.
export const SCOOT = { saddle: V(0, 0.74, -0.32), bar: V(0, 1.0, 0.42) };
export class Scooter {
  constructor(color = '#7fc4b8') {
    this.kind = 'scooter';
    this.L = SCOOT;
    const paint = std(color, { roughness: 0.28, metalness: 0.2 }), cream = std('#f1ead8', { roughness: 0.35 });
    const chrome = std('#d4d8dc', { metalness: 0.95, roughness: 0.18 }), rubber = std('#1a1918', { roughness: 0.9 }), seat = std('#3a2418', { roughness: 0.5 });
    this.lamp = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
    // rear body: a rounded monocoque swelling into the side cowls
    add(ellipsoid(0.24, 0.2, 0.46, 22, 14), paint, 0, 0.42, -0.42);
    for (const sx of [-1, 1]) add(ellipsoid(0.1, 0.17, 0.32, 16, 10), paint, sx * 0.17, 0.38, -0.45);
    add(RB(0.2, 0.06, 0.04, 0.02), chrome, 0, 0.5, -0.88);
    add(RB(0.09, 0.05, 0.02, 0.01), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), 0, 0.56, -0.885);
    // floorboard with rubber strips, the curved leg shield and the front fender
    add(RB(0.34, 0.06, 0.56, 0.025), paint, 0, 0.27, 0.12);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.02, 0.012, 0.5), rubber, i * 0.06, 0.305, 0.12);
    const shield = add(new THREE.CylinderGeometry(0.3, 0.26, 0.62, 18, 1, true, -1.15, 2.3), std(color, { side: THREE.DoubleSide, roughness: 0.28, metalness: 0.2 }), 0, 0.6, 0.18);
    shield.rotation.x = -0.15;
    add(new THREE.TorusGeometry(0.29, 0.012, 6, 18, 2.3), chrome, 0, 0.91, 0.18).rotation.set(Math.PI / 2, 0, -1.15 - Math.PI / 2 + Math.PI);
    add(ellipsoid(0.11, 0.1, 0.24, 14, 10), paint, 0, 0.27, 0.62);
    // seat, rear rack, spare-wheel hub, mirrors
    add(RB(0.24, 0.09, 0.56, 0.04, 4), seat, 0, 0.69, -0.32);
    add(RB(0.25, 0.015, 0.58, 0.007), chrome, 0, 0.645, -0.32);
    add(RB(0.22, 0.015, 0.26, 0.006), chrome, 0, 0.66, -0.75);
    // steering column, headset with round headlamp, handlebar
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.5, 0.5);
    g.add(this.fork);
    add(new THREE.CylinderGeometry(0.03, 0.035, 0.55, 10), paint, 0, 0.2, 0, this.fork);
    add(RB(0.5, 0.1, 0.14, 0.05, 4), paint, 0, 0.5, -0.06, this.fork);
    add(ellipsoid(0.11, 0.1, 0.1, 16, 12), paint, 0, 0.47, 0.05, this.fork);
    add(new THREE.TorusGeometry(0.075, 0.012, 8, 20), chrome, 0, 0.47, 0.145, this.fork);
    add(new THREE.CircleGeometry(0.07, 20), this.lamp, 0, 0.47, 0.15, this.fork);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.11, 10).rotateZ(Math.PI / 2), rubber, sx * 0.29, 0.5, -0.06, this.fork);
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.24, 6), chrome, sx * 0.2, 0.62, -0.06, this.fork);
      add(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14).rotateX(Math.PI / 2), chrome, sx * 0.22, 0.74, -0.05, this.fork);
    }
    // front fork leg + wheel (steer) and the rear wheel
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 8), chrome, 0.07, -0.13, 0.1, this.fork);
    this.wheels = [];
    const fw = wheelMesh(0.2, 0.1, rubber, cream, { wall: '#f2efe6' });
    fw.position.set(0, 0.2 - 0.5, 0.12);
    this.fork.add(fw);
    const rw = wheelMesh(0.2, 0.1, rubber, cream, { wall: '#f2efe6' });
    rw.position.set(0, 0.2, -0.55);
    g.add(rw);
    this.wheels.push(fw, rw);
    add(new THREE.CylinderGeometry(0.035, 0.03, 0.3, 10).rotateX(Math.PI / 2), chrome, 0.12, 0.2, -0.72);
    this.stand = add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), chrome, 0.12, 0.12, -0.1);
    this.stand.userData.keep = true;
    this.stand.rotation.z = 0.6;
    // chrome crash guards round the cowls, a rear number plate
    for (const sx of [-1, 1]) {
      const guard = add(new THREE.TorusGeometry(0.2, 0.012, 6, 16, Math.PI * 0.9), chrome, sx * 0.29, 0.38, -0.45);
      guard.rotation.set(0, Math.PI / 2, Math.PI * 0.05);
    }
    const plate = add(new THREE.PlaneGeometry(0.2, 0.08), new THREE.MeshStandardMaterial({ map: plateTexture('ZE 12 S 88'), roughness: 0.5 }), 0, 0.42, -0.89);
    plate.rotation.y = Math.PI;
    add(RB(0.2, 0.12, 0.06, 0.03), paint, 0, 0.62, 0.36); // glovebox under the handlebar
    // the finer things: a chrome horn grille on the front of the apron, the crest on the front mudguard, amber
    // winkers front and back, a chrome grab rail round the back of the seat, the tail lamp in its chrome bezel,
    // chrome beading along each cowl, the spare wheel behind the leg shield, the kick-start lever
    const amber = std('#f0a020', { emissive: '#7a4004', emissiveIntensity: 0.4, roughness: 0.3 });
    add(ellipsoid(0.07, 0.045, 0.02, 14, 8), chrome, 0, 0.72, 0.47).rotation.x = -0.15;
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.09, 0.006, 0.012), std('#2a2a2a'), 0, 0.72 + i * 0.016, 0.49).rotation.x = -0.15;
    add(new THREE.ConeGeometry(0.025, 0.07, 8).rotateX(Math.PI / 2), chrome, 0, 0.39, 0.83);
    for (const sx of [-1, 1]) {
      add(ellipsoid(0.03, 0.025, 0.035, 10, 6), amber, sx * 0.27, 0.48, 0.02, this.fork);
      add(ellipsoid(0.03, 0.025, 0.03, 10, 6), amber, sx * 0.2, 0.55, -0.86);
      add(new THREE.TorusGeometry(0.32, 0.007, 4, 20, Math.PI * 0.55), chrome, sx * 0.236, 0.4, -0.42).rotation.set(0, Math.PI / 2, Math.PI * 0.18);
    }
    const rail = add(new THREE.TorusGeometry(0.15, 0.012, 6, 18, Math.PI), chrome, 0, 0.72, -0.62);
    rail.rotation.set(Math.PI / 2, 0, Math.PI);
    add(new THREE.TorusGeometry(0.048, 0.01, 6, 16), chrome, 0, 0.56, -0.88);
    const spare = wheelMesh(0.17, 0.09, rubber, cream, { wall: '#f2efe6' });
    spare.position.set(-0.17, 0.5, 0.02); spare.rotation.z = Math.PI / 2; spare.scale.setScalar(0.9); g.add(spare);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), chrome, 0.27, 0.38, -0.32).rotation.x = 0.9;
    this.exhaust = V(0.12, 0.2, -0.88);
  }
  foot(side, out) { return out.set(side * 0.1, 0.32, 0.16); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.2;
    this.fork.rotation.y = riding ? steer : 0.4;
    this.stand.visible = !riding;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.15;
  }
}


// ---------------- small car ----------------
// A cheap little hatchback: rounded body, glasshouse with thin pillars (so you can see the boy driving),
// chrome bumpers, round headlamps, hubcaps. Built right-hand drive: the driver sits at the root's origin.
export const CAR = { saddle: V(0, 0.5, -0.15), bar: V(0, 0.98, 0.45) };
export class SmallCar {
  constructor(color = '#c0392b') {
    this.kind = 'car';
    this.L = CAR;
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const black = std('#161616', { roughness: 0.55 }), chrome = std('#d4d8dc', { metalness: 0.95, roughness: 0.16 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#b8d0dc', roughness: 0.05, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    const rubber = std('#1a1918', { roughness: 0.9 }), plastic = std('#1f1d1c', { roughness: 0.72 }), trim = std('#3c3733', { roughness: 0.85 });
    const fabric = std('#8c7b66', { roughness: 0.97 }), fabric2 = std('#5f5347', { roughness: 0.97 }), carpet = std('#23201e', { roughness: 1 }), liner = std('#d6cfbf', { roughness: 0.96 });
    this.lamp = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 });
    const red = this.brakeM = std('#c4201c', { emissive: '#ff2a1a', emissiveIntensity: 0.25 }), amber = std('#f08a12', { emissive: '#5a2a06', emissiveIntensity: 0.6 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.x = 0.33; // right-hand drive: the body is offset so the driver's seat is at the origin
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
    // ---- the shell. The nose (engine bay and wings) and the boot are solid; between them the cabin is a real
    // hollow: a floor pan, sills and doors, so the seats sit inside it and you can look around from within.
    add(RB(1.5, 0.46, 1.02, 0.2, 5), paint, 0, 0.56, 1.04);
    add(RB(1.5, 0.46, 0.64, 0.2, 5), paint, 0, 0.56, -1.23);
    for (const sx of [-1, 1]) add(RB(0.1, 0.46, 2.0, 0.045, 3), paint, sx * 0.7, 0.56, -0.2);
    add(new THREE.BoxGeometry(1.34, 0.04, 2.95), black, 0, 0.34, 0); // the underside
    add(new THREE.BoxGeometry(1.3, 0.03, 1.6), carpet, 0, 0.375, -0.2); // carpet
    add(RB(0.16, 0.1, 1.5, 0.04), carpet, 0, 0.42, -0.2); // the transmission tunnel
    const bonnet = add(RB(1.44, 0.16, 0.95, 0.08, 4), paint, 0, 0.8, 1.02);
    bonnet.rotation.x = 0.07;
    add(RB(1.46, 0.2, 0.5, 0.1, 4), paint, 0, 0.82, -1.25);
    // glasshouse: pillars, the roof with its gutters, glass all round with black rubber seals
    add(RB(1.3, 0.07, 1.55, 0.04, 3), paint, 0, 1.38, -0.25);
    add(RB(1.22, 0.02, 1.46, 0.008), liner, 0, 1.338, -0.25); // headlining
    add(RB(1.3, 0.05, 0.06, 0.02), paint, 0, 1.365, 0.5);
    for (const sx of [-1, 1]) {
      const a = add(RB(0.06, 0.6, 0.06, 0.02), paint, sx * 0.64, 1.12, 0.62); a.rotation.x = -0.5;
      add(RB(0.06, 0.55, 0.08, 0.02), paint, sx * 0.66, 1.1, -0.15);
      const c = add(RB(0.06, 0.58, 0.08, 0.02), paint, sx * 0.64, 1.1, -1.0); c.rotation.x = 0.35;
      add(RB(0.035, 0.03, 1.6, 0.012), chrome, sx * 0.665, 1.415, -0.25); // rain gutter
      const side = add(new THREE.PlaneGeometry(1.45, 0.5), glass, sx * 0.665, 1.1, -0.2);
      side.rotation.y = sx * Math.PI / 2;
      add(RB(0.03, 0.03, 1.56, 0.01), rubber, sx * 0.672, 0.845, -0.2); // the sill of the windows
      // outside: door seams, handles, mirrors, the flare over each wheel, a side repeater
      for (const z of [-0.12, 0.62, -0.92]) add(new THREE.BoxGeometry(0.005, 0.44, 0.012), black, sx * 0.752, 0.58, z);
      add(RB(0.03, 0.03, 0.12, 0.012), chrome, sx * 0.76, 0.75, -0.3);
      add(RB(0.03, 0.03, 0.12, 0.012), chrome, sx * 0.76, 0.75, 0.45);
      const m = add(RB(0.06, 0.09, 0.15, 0.03), paint, sx * 0.8, 0.98, 0.55); m.rotation.y = sx * 0.3;
      add(new THREE.PlaneGeometry(0.11, 0.065), chrome, sx * 0.8, 0.98, 0.472).rotation.y = Math.PI + sx * 0.3;
      add(RB(0.02, 0.03, 0.06, 0.008), amber, sx * 0.755, 0.7, 0.86);
      add(RB(0.012, 0.36, 1.9, 0.004), std('#101010', { roughness: 0.9 }), sx * 0.752, 0.4, -0.2).scale.y = 0.2; // rubbing strip
      // inside: door cards with an armrest, a pull and a window winder
      add(RB(0.03, 0.42, 1.52, 0.01), trim, sx * 0.64, 0.62, -0.2);
      add(RB(0.07, 0.05, 0.5, 0.02), plastic, sx * 0.6, 0.7, -0.22);
      add(RB(0.02, 0.025, 0.1, 0.008), chrome, sx * 0.62, 0.78, 0.12);
      const wind = add(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), chrome, sx * 0.615, 0.58, 0.2); wind.rotation.z = 1.1 * sx;
      // sun visors
      add(RB(0.3, 0.1, 0.014, 0.006), liner, sx * 0.33, 1.3, 0.4).rotation.x = -1.1;
    }
    const ws = add(new THREE.PlaneGeometry(1.24, 0.62), glass, 0, 1.12, 0.66); ws.rotation.x = -0.95;
    const rw = add(new THREE.PlaneGeometry(1.2, 0.55), glass, 0, 1.12, -1.08); rw.rotation.x = Math.PI - 0.6;
    for (const sx of [-1, 1]) { const w = add(RB(0.44, 0.012, 0.018, 0.005), black, sx * 0.24 - 0.06, 0.965, 0.885); w.rotation.set(-0.1, 0, sx > 0 ? 0.1 : 0.14); }
    // bumpers with over-riders, a slatted grille with a badge, lamps, plates, the exhaust, an aerial
    for (const z of [1.57, -1.57]) { add(RB(1.52, 0.14, 0.16, 0.06), chrome, 0, 0.38, z); for (const sx of [-1, 1]) add(RB(0.06, 0.2, 0.1, 0.025), chrome, sx * 0.4, 0.4, z + Math.sign(z) * 0.06); }
    add(RB(0.72, 0.18, 0.04, 0.03), black, 0, 0.62, 1.555);
    for (let i = 0; i < 5; i++) add(RB(0.68, 0.012, 0.02, 0.004), chrome, 0, 0.555 + i * 0.033, 1.578);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 14).rotateX(Math.PI / 2), chrome, 0, 0.74, 1.565);
    for (const sx of [-1, 1]) {
      add(new THREE.TorusGeometry(0.095, 0.02, 8, 20), chrome, sx * 0.5, 0.66, 1.555);
      add(new THREE.SphereGeometry(0.09, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.35), this.lamp, sx * 0.5, 0.66, 1.555);
      add(RB(0.1, 0.05, 0.03, 0.012), amber, sx * 0.62, 0.48, 1.56);
      add(RB(0.17, 0.09, 0.03, 0.02), red, sx * 0.55, 0.74, -1.56);
      add(RB(0.17, 0.04, 0.03, 0.012), amber, sx * 0.55, 0.675, -1.56);
      add(RB(0.07, 0.03, 0.02, 0.008), std('#b01a16', { roughness: 0.3 }), sx * 0.62, 0.42, -1.655);
    }
    add(RB(0.3, 0.03, 0.03, 0.01), chrome, 0, 0.8, -1.565); // boot handle
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 10).rotateX(Math.PI / 2), chrome, 0.45, 0.3, -1.62);
    add(new THREE.CylinderGeometry(0.004, 0.006, 0.7, 5), chrome, 0.6, 1.2, 0.72).rotation.x = -0.35;
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 14).rotateZ(Math.PI / 2), paint, -0.752, 0.66, -1.12); // fuel filler
    for (const [z, ry] of [[1.66, 0], [-1.66, Math.PI]]) {
      const p = add(new THREE.PlaneGeometry(0.4, 0.1), new THREE.MeshStandardMaterial({ map: plateTexture('VKC 0807'), roughness: 0.5 }), 0, 0.48, z);
      p.rotation.y = ry;
    }
    // ---- the cabin (the driver sits at x = -0.33 of the body)
    const dx = -0.33;
    for (const sx of [dx, -dx]) {
      // front seats: a cushion and a back with a darker centre panel, and a headrest on two stalks
      add(RB(0.47, 0.13, 0.48, 0.05), fabric, sx, 0.48, -0.15);
      add(RB(0.3, 0.135, 0.4, 0.04), fabric2, sx, 0.484, -0.14);
      const back = add(RB(0.47, 0.55, 0.11, 0.05), fabric, sx, 0.8, -0.42); back.rotation.x = -0.12;
      const mid = add(RB(0.3, 0.44, 0.115, 0.04), fabric2, sx, 0.8, -0.416); mid.rotation.x = -0.12;
      add(RB(0.24, 0.15, 0.09, 0.04), fabric2, sx, 1.16, -0.475);
      for (const o of [-0.06, 0.06]) add(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), chrome, sx + o, 1.07, -0.465);
    }
    // the rear bench, and the parcel shelf behind it
    add(RB(1.2, 0.14, 0.5, 0.05), fabric, 0, 0.5, -0.72);
    add(RB(1.2, 0.5, 0.12, 0.05), fabric, 0, 0.8, -0.99).rotation.x = -0.16;
    add(RB(1.22, 0.03, 0.3, 0.01), trim, 0, 1.0, -1.2);
    // dashboard: a padded top, the instrument binnacle, a centre stack with a radio and heater slides, vents, a glovebox
    add(RB(1.3, 0.5, 0.06, 0.02), plastic, 0, 0.62, 0.52); // bulkhead under the dash
    add(RB(1.3, 0.16, 0.3, 0.06), plastic, 0, 0.9, 0.68);
    add(RB(1.32, 0.04, 0.34, 0.02), trim, 0, 0.985, 0.7);
    add(RB(0.36, 0.12, 0.14, 0.04), plastic, dx, 1.0, 0.6);
    this.speedo = makeGauge(0.058, 140);
    this.speedo.position.set(dx - 0.075, 0.995, 0.528); this.speedo.rotation.set(0.2, Math.PI, 0); g.add(this.speedo);
    this.fuel = makeGauge(0.045, 4, { labels: ['E', '', '½', '', 'F'], caption: 'FUEL' });
    this.fuel.position.set(dx + 0.085, 0.995, 0.528); this.fuel.rotation.set(0.2, Math.PI, 0); g.add(this.fuel);
    this.fuel.userData.set(2.9);
    this.dial = this.speedo.userData.face;
    add(RB(0.26, 0.22, 0.05, 0.015), trim, 0, 0.84, 0.535);
    add(RB(0.2, 0.055, 0.02, 0.006), chrome, 0, 0.9, 0.508);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10).rotateX(Math.PI / 2), black, sx * 0.075, 0.9, 0.496);
    for (let i = 0; i < 3; i++) add(RB(0.16, 0.008, 0.012, 0.003), black, 0, 0.8 + i * 0.022, 0.508);
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) add(RB(0.14, 0.008, 0.02, 0.003), black, sx * 0.5, 0.905 + i * 0.016, 0.528);
    add(RB(0.36, 0.11, 0.012, 0.004), trim, -dx, 0.87, 0.528); add(RB(0.03, 0.012, 0.012, 0.004), chrome, -dx, 0.9, 0.52);
    // the mirror, the gear lever and its gaiter, the handbrake, three pedals
    add(RB(0.2, 0.06, 0.02, 0.01), plastic, 0, 1.27, 0.43); add(new THREE.PlaneGeometry(0.18, 0.045), chrome, 0, 1.27, 0.418).rotation.y = Math.PI;
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), plastic, 0, 1.31, 0.44);
    add(new THREE.ConeGeometry(0.05, 0.08, 10), rubber, 0, 0.5, 0.14);
    const lever = add(new THREE.CylinderGeometry(0.008, 0.01, 0.24, 6), chrome, 0, 0.62, 0.12); lever.rotation.x = -0.25;
    add(new THREE.SphereGeometry(0.026, 12, 8), black, 0, 0.735, 0.09);
    add(RB(0.035, 0.035, 0.26, 0.012), plastic, 0, 0.5, -0.2).rotation.x = -0.3;
    for (const [px, w] of [[-0.11, 0.05], [0.0, 0.05], [0.1, 0.04]]) { add(RB(w, 0.07, 0.012, 0.004), rubber, dx + px, 0.47, 0.44).rotation.x = -0.6; add(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 5), black, dx + px, 0.53, 0.47).rotation.x = -0.5; }
    // the steering wheel: a slim rim, three spokes, a horn push; stalks on the column
    const col = add(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 8), plastic, dx, 0.88, 0.58); col.rotation.x = 1.0;
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 5).rotateZ(Math.PI / 2), black, dx + sx * 0.09, 0.95, 0.5);
    const wheelG = new THREE.Group();
    wheelG.position.set(dx, 0.98, 0.47);
    wheelG.rotation.x = -0.45;
    g.add(wheelG);
    add(new THREE.TorusGeometry(0.17, 0.016, 10, 32), black, 0, 0, 0, wheelG);
    for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) { const sp = add(new THREE.BoxGeometry(0.16, 0.022, 0.012), black, Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0, wheelG); sp.rotation.z = a; }
    add(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16).rotateX(Math.PI / 2), black, 0, 0, 0.006, wheelG);
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.034, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0.008, wheelG);
    this.steer = wheelG;
    // everything that never moves is merged, material by material
    for (const o of [this.speedo, this.fuel]) o.traverse((n) => { n.userData.keep = true; });
    consolidateFlat(g);
    // wheels with hubcaps; front pair steers
    this.wheels = [];
    this.front = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const w = wheelMesh(0.29, 0.18, rubber, chrome);
      const holder = new THREE.Group();
      holder.position.set(sx * 0.68, 0.29, sz * 1.02);
      holder.add(w);
      g.add(holder);
      add(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std('#121212', { side: THREE.DoubleSide }), sx * 0.68, 0.32, sz * 1.02);
      add(new THREE.TorusGeometry(0.335, 0.022, 6, 18, Math.PI).rotateY(Math.PI / 2), paint, sx * 0.752, 0.31, sz * 1.02);
      add(new THREE.PlaneGeometry(0.2, 0.16), rubber, sx * 0.68, 0.25, sz * 1.02 - 0.36).material = std('#151413', { side: THREE.DoubleSide, roughness: 0.9 }); // mudflap
      this.wheels.push(w);
      if (sz > 0) this.front.push(holder);
    }
    this.exhaust = V(0.33 + 0.45, 0.3, -1.66);
  }
  foot(side, out) { return out.set(side * 0.12, 0.32, 0.5); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.29;
    steerWheels(this, riding ? steer : 0.12, dt);
    this.steer.rotation.z = -(this.steerNow ?? 0) * 4;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.15;
    this.brakeM.emissiveIntensity = riding && this.brake ? 3 : night ? 0.9 : 0.2;
    this.dial.emissiveIntensity = 0.12 + night * 0.9;
    this.speedo.userData.set(Math.abs(speed) * 3.6);
    this.body.position.y = riding && speed > 0.1 ? Math.sin(performance.now() * 0.03) * 0.003 : 0;
  }
}

// The little car as a piece of road traffic: the same model, with the seats a driver and passengers sit in
// and the size the traffic needs to keep its distance.
export class TrafficCar {
  constructor({ color = '#e8e6e0' } = {}) {
    this.car = new SmallCar(color);
    this.kind = 'car';
    this.root = this.car.root;
    this.driverSeat = V(0, 0.545, -0.15);
    this.seats = [V(0.66, 0.545, -0.15), V(0.5, 0.57, -0.74)];
    this.len = 3.3; this.half = 0.78; this.wheelR = 0.29;
  }
  update(dt, speed, steer = 0, riding = false, night = 0) { this.car.brake = false; this.car.update(dt, speed, steer, true, night); }
}

// ---------------- rowing boat ----------------
function boatTexture(outside) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const y = i * 16;
    let col = outside ? (i < 2 ? '#b8322b' : i < 3 ? '#f2ead8' : i % 2 ? '#2f6f9a' : '#2a6390') : i % 2 ? '#7a5232' : '#6a4628';
    if (outside && i > 11) col = '#3a2a1e';
    g.fillStyle = col; g.fillRect(0, y, 64, 16);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 15, 64, 1);
    for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`; g.fillRect(Math.random() * 64, y + Math.random() * 14, 10 + Math.random() * 20, 1); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  return t;
}
const eyeTexture = kept(() => {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 72;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f0e0'; g.beginPath(); g.ellipse(64, 36, 58, 30, 0, 0, 7); g.fill();
  g.lineWidth = 5; g.strokeStyle = '#111'; g.stroke();
  g.fillStyle = '#c4241c'; g.beginPath(); g.arc(64, 36, 20, 0, 7); g.fill();
  g.fillStyle = '#111'; g.beginPath(); g.arc(64, 36, 11, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
});
const netTexture = kept(() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  for (let i = 0; i < 64; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 32, 64); g.stroke(); g.beginPath(); g.moveTo(i + 32, 0); g.lineTo(i, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); return t;
});
export class RowBoat {
  constructor() {
    this.kind = 'boat';
    const wood = std('#6a4428', { roughness: 0.8 }), dark = std('#3e2a1a', { roughness: 0.85 }), paint = std('#2f6f8a', { roughness: 0.7 });
    const inside = std('#5a3a22', { roughness: 0.9, side: THREE.DoubleSide });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.y = -0.22;
    this.root.add(g);
    this.hull = g;
    // hull: half an ellipsoid, pointed at both ends, painted band at the rim
    const hullGeo = new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.72, 0.42, 2.3);
    const hp = hullGeo.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const z = hp.getZ(i) / 2.3;
      hp.setX(i, hp.getX(i) * (1 - Math.pow(Math.abs(z), 3) * 0.6));
      hp.setY(i, hp.getY(i) + Math.pow(Math.abs(z), 2.5) * 0.18);
    }
    hullGeo.computeVertexNormals();
    // painted planking outside (blue and white strakes, a red band), bare wood inside
    // the planks and their seams stand out in the light, not just in the paint
    const tOut = boatTexture(true), tIn = boatTexture(false);
    const outer = new THREE.MeshStandardMaterial({ map: tOut, bumpMap: tOut, bumpScale: 1.6, roughness: 0.62 });
    const inner = new THREE.MeshStandardMaterial({ map: tIn, bumpMap: tIn, bumpScale: 1.6, roughness: 0.85, side: THREE.BackSide });
    for (const m of [outer, inner]) {
      const hull = new THREE.Mesh(hullGeo, m);
      hull.position.y = 0.34;
      hull.castShadow = true;
      hull.receiveShadow = true;
      g.add(hull);
    }
    // ribs, a painted eye on each side of the bow, a coil of rope and a fishing net heaped in the stern
    for (const z of [-1.5, -0.9, -0.3, 0.6, 1.2]) {
      const w = 0.72 * Math.sqrt(1 - (z / 2.3) ** 2) * (1 - Math.pow(Math.abs(z / 2.3), 3) * 0.6);
      const rib = new THREE.Mesh(new THREE.TorusGeometry(1, 0.018, 4, 14, Math.PI).scale(w * 0.97, 0.4, 1), dark);
      rib.rotation.z = Math.PI;
      rib.position.set(0, 0.34, z);
      g.add(rib);
    }
    const eyeMat = new THREE.MeshStandardMaterial({ map: eyeTexture(), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.15), eyeMat);
      e.position.set(sx * 0.4, 0.32, 1.72);
      e.rotation.y = sx * (Math.PI / 2 - 0.45);
      g.add(e);
    }
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 18).rotateX(Math.PI / 2), std('#b8a070', { roughness: 0.95 }));
    rope.position.set(0.15, 0.08, 1.0);
    g.add(rope);
    const net = new THREE.Mesh(ellipsoid(0.32, 0.1, 0.35, 12, 8), new THREE.MeshStandardMaterial({ map: netTexture(), color: '#d8d0b8', roughness: 1, alphaTest: 0.3, side: THREE.DoubleSide }));
    net.position.set(-0.05, 0.08, -1.3);
    g.add(net);
    // the river mustn't show inside the hull (the boat sits low, its floor below the waterline): an unseen lid
    // across the top of the hull, just under the rim, that writes depth only. It's drawn after everything solid
    // (so the floor, the seats and the rower show through it) and before the water, which it then hides.
    {
      const n = 40, pos = [0, 0.3, 0], idx = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2, zz = Math.sin(t), x = 0.7 * Math.cos(t) * (1 - Math.pow(Math.abs(zz), 3) * 0.6);
        pos.push(x * 0.97, 0.33 + Math.pow(Math.abs(zz), 2.5) * 0.18, 2.3 * zz * 0.975);
        idx.push(0, 1 + i, 1 + ((i + 1) % n));
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setIndex(idx);
      const lid = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
      lid.renderOrder = 1; lid.userData.keep = true; lid.castShadow = false; lid.frustumCulled = false;
      g.add(lid);
    }
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 5, 32).rotateX(Math.PI / 2).scale(0.71, 1, 2.28), paint);
    rim.position.y = 0.35;
    g.add(rim);
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    add(new THREE.BoxGeometry(1.25, 0.05, 0.28), wood, 0, 0.26, 0.05); // rowing thwart (seat)
    add(new THREE.BoxGeometry(0.9, 0.05, 0.25), wood, 0, 0.24, -1.2);
    add(new THREE.BoxGeometry(0.7, 0.05, 0.22), wood, 0, 0.24, 1.25);
    for (const z of [-0.6, 0.6]) add(new THREE.BoxGeometry(0.9, 0.03, 0.08), dark, 0, 0.05, z);
    // oars pivot in oarlocks on the gunwales
    this.oars = [-1, 1].map((sx) => {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.66, 0.4, 0.3);
      g.add(pivot);
      const oar = new THREE.Group();
      pivot.add(oar);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.3, 6).rotateZ(Math.PI / 2).translate(sx * 0.55, 0, 0), wood);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.16).translate(sx * 1.55, 0, 0), wood);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 6).rotateZ(Math.PI / 2).translate(-sx * 0.55, 0, 0), dark);
      for (const m of [shaft, blade, grip]) { m.castShadow = true; oar.add(m); }
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 6), dark, sx * 0.66, 0.38, 0.3);
      return { sx, pivot, oar };
    });
    // a raised, curving prow and a stern post, a little saffron pennant on the bow, a hurricane lantern on a
    // pole at the stern, and a tarpaulin bundle under the bow seat
    const prow = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 6, 12, Math.PI * 0.42), paint);
    prow.rotation.set(0, Math.PI / 2, Math.PI * 0.58); prow.position.set(0, 0.52, 2.05); prow.castShadow = true; g.add(prow);
    add(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 6), dark, 0, 0.62, -2.18).rotation.x = -0.35;
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 5), dark, 0, 0.95, 2.05);
    const pen = add(new THREE.PlaneGeometry(0.3, 0.16), std('#f08a1e', { side: THREE.DoubleSide, roughness: 0.8 }), 0.15, 1.2, 2.05);
    pen.rotation.y = Math.PI / 2;
    this.pennant = pen;
    add(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 5), dark, 0.32, 0.8, -1.95);
    const lan = add(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 8), std('#c8a04a', { metalness: 0.6, roughness: 0.4 }), 0.32, 1.25, -1.95);
    this.lamp = std('#ffd890', { emissive: '#ffb050', emissiveIntensity: 0.2, transparent: true, opacity: 0.85 });
    add(new THREE.SphereGeometry(0.05, 8, 6), this.lamp, 0.32, 1.26, -1.95);
    void lan;
    add(ellipsoid(0.25, 0.12, 0.2, 10, 6), std('#4a6a3a', { roughness: 0.95 }), 0, 0.16, 1.55);
    this.phase = 0;
    this.saddle = V(0, 0.08, 0.05);
    this.dips = [];
  }
  // hands hold the oar grips; returns grip position in the boat root's space
  grip(i, out) {
    const o = this.oars[i];
    o.oar.updateMatrixWorld(true);
    out.set(-o.sx * 0.55, 0, 0);
    o.oar.localToWorld(out);
    return this.root.worldToLocal(out);
  }
  update(dt, speed, steer, riding) {
    // a stroke cycle: blades sweep back in the water, lift, swing forward in the air
    const pulling = riding && (speed > 0.15 || Math.abs(steer) > 0.05);
    this.phase += dt * (pulling ? 1.7 + speed * 0.9 : 0);
    const c = this.phase;
    this.dips.length = 0;
    for (const o of this.oars) {
      const turnBias = -o.sx * steer * 0.6;
      const sweep = pulling ? Math.sin(c) * 0.55 * (1 + turnBias) : 0.15;
      const lift = pulling ? (Math.cos(c) > 0 ? -0.12 : 0.18) : 0.35;
      o.oar.rotation.set(0, -o.sx * sweep, o.sx * (lift));
      if (pulling && Math.cos(c) > 0.95) this.dips.push(o.sx);
    }
    const t = performance.now() * 0.001;
    // it rolls a little into a turn, the bow lifts as it gathers way and dips at each pull of the oars
    this.hull.rotation.z = Math.sin(t * 0.9) * 0.025 + (riding ? -steer * 0.08 : 0);
    this.hull.rotation.x = Math.sin(t * 1.1) * 0.015 - Math.min(0.05, speed * 0.018) + (pulling ? Math.max(0, Math.cos(c)) * 0.012 : 0);
    this.hull.position.y = -0.22 + Math.sin(t * 1.3) * 0.02;
    if (this.pennant) this.pennant.rotation.y = Math.PI / 2 + Math.sin(t * 6) * 0.25 + Math.min(0.6, speed * 0.2);
    if (this.lamp) this.lamp.emissiveIntensity = arguments[4] ? 3 : 0.2;
  }
}

// Pose the boy seated on the boat's thwart, hands on the two oar grips.
const _a = new THREE.Vector3();
export function poseRower(rig, boat) {
  const k = rig.k;
  rig.body.rotation.x = 0;
  rig.body.position.set(0, boat.saddle.y + 0.06 - rig.hipY, 0);
  rig.legs.forEach((l, i) => {
    l.hip.rotation.set(-1.45, 0, (i ? 1 : -1) * 0.12);
    l.knee.rotation.x = 1.0;
  });
  const lean = 0.15 + Math.cos(boat.phase) * 0.18;
  rig.torso.rotation.set(lean, 0, 0);
  const A1 = 0.3 * k, A2 = 0.32 * k;
  const shY = rig.body.position.y + rig.hipY + Math.cos(lean) * 0.505 * k;
  const shZ = rig.body.position.z + Math.sin(lean) * 0.505 * k;
  rig.arms.forEach((a, i) => {
    boat.grip(i, _a);
    const s = ik2(_a.y - shY, _a.z - shZ, A1, A2);
    a.shoulder.rotation.x = -(s.phi - s.a) - lean;
    const side = i === 0 ? -1 : 1;
    a.shoulder.rotation.z = side * Math.max(0.05, Math.min(0.9, Math.atan2(Math.abs(_a.x) - 0.13, 0.3)));
    a.elbow.rotation.x = -s.bend;
  });
}

// ---------------- village bus & jeep (driven by villagers along the roads) ----------------
const boardTexture = kept((en, bg = '#1a1a1a', fg = '#ffd84a') => {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 64);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 30px "Courier New", monospace';
  g.fillText(en, 256, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
});
// a proper road wheel: rounded tyre with tread blocks, a dished steel rim, hub cap and wheel nuts
function roadWheel(r, w, { rim = '#c9cdd1', tyre = '#1c1b1a', wall = null } = {}) {
  return wheelMesh(r, w, wmat(tyre, { roughness: 0.92 }), wmat(rim, { metalness: 0.75, roughness: 0.3 }), { wall });
}
const liveryTexture = kept(({ base, band, stripe, en }) => {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 1024, 128);
  g.fillStyle = band; g.fillRect(0, 10, 1024, 22);
  g.fillStyle = stripe; g.fillRect(0, 96, 1024, 10); g.fillRect(0, 112, 1024, 4);
  g.fillStyle = band; g.textBaseline = 'middle';
  g.font = 'bold 40px Georgia, serif'; g.fillText(en, 250, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
});
const noticeTexture = kept(() => {
  const nc = document.createElement('canvas'); nc.width = 512; nc.height = 64;
  const nx = nc.getContext('2d');
  nx.fillStyle = '#f2e6c8'; nx.fillRect(0, 0, 512, 64);
  nx.fillStyle = '#8a1e1a'; nx.textAlign = 'center'; nx.textBaseline = 'middle';
  nx.font = 'bold 28px Georgia, serif';
  nx.fillText('Please buy a ticket  •  Safe journey', 256, 34);
  const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace; return nt;
});
export class VillageBus {
  constructor({ color = '#b8322b', band = '#f2e6c8', stripe = '#1a1a1a', dest = 'MARIGOLD-BLUESTONE', name = 'VILLAGE SERVICE' } = {}) {
    this.kind = 'bus';
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    const bandM = new THREE.MeshPhysicalMaterial({ color: band, roughness: 0.35, clearcoat: 0.5 });
    const black = std('#141414', { roughness: 0.55 }), chrome = std('#d4d8dc', { metalness: 0.92, roughness: 0.16 });
    // clear glass that casts no shadow, so you can see the driver and everyone aboard
    const glass = new THREE.MeshPhysicalMaterial({ color: '#d8ecf2', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
    const seatM = std('#8a2424', { roughness: 0.42 }), seatTopM = std('#a83a32', { roughness: 0.4 }), seatEdge = std('#4a1414', { roughness: 0.5 });
    const floorM = std('#3a3632', { roughness: 0.9 }), lining = std('#e6dcc4', { roughness: 0.75 }), ceil = std('#f0ead8', { roughness: 0.8 }), wood = std('#8a5a32', { roughness: 0.55 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; parent.add(o); return o; };
    const L = 9, W = 2.45, base = 0.8, fz = L / 2;
    const floorY = base + 0.62, sill = base + 1.2, winY = base + 1.66, roofY = winY + 0.47;
    const doorZ0 = fz - 1.65, doorZ1 = fz - 0.78; // the door: front, on the +x side
    // chassis and the skirt below the floor
    add(RB(W - 0.2, 0.25, L - 0.6, 0.05), black, 0, base - 0.05, 0);
    add(RB(W, 0.62, L, 0.12, 3), paint, 0, base + 0.31, 0);
    add(new THREE.BoxGeometry(W - 0.14, 0.04, L - 0.14), floorM, 0, floorY - 0.02, 0);
    for (let i = 0; i < 36; i++) add(new THREE.BoxGeometry(0.5, 0.008, 0.035), std('#2a2724'), 0, floorY + 0.004, -fz + 0.4 + i * 0.235); // the ribbed mat down the aisle
    // a hollow body: thin painted side walls up to the window sill (the doorway left open), front and back
    const wallH = sill - floorY + 0.04, wallY = (sill + floorY) / 2;
    const sideWall = (sx, z0, z1) => {
      add(RB(0.08, wallH, z1 - z0, 0.03), paint, sx * (W / 2 - 0.04), wallY, (z0 + z1) / 2);
      add(new THREE.BoxGeometry(0.01, wallH - 0.06, z1 - z0 - 0.04), lining, sx * (W / 2 - 0.09), wallY, (z0 + z1) / 2); // inside
      add(RB(0.05, 0.05, z1 - z0, 0.02), wood, sx * (W / 2 - 0.1), sill - 0.03, (z0 + z1) / 2); // a wooden rail under the windows
    };
    sideWall(-1, -fz, fz);
    sideWall(1, -fz, doorZ0); sideWall(1, doorZ1, fz);
    add(RB(W, wallH, 0.08, 0.03), paint, 0, wallY, fz - 0.04);
    add(RB(W, wallH, 0.08, 0.03), paint, 0, wallY, -fz + 0.04);
    // livery on the sides and the cream belt at the sill
    const liv = new THREE.MeshStandardMaterial({ map: liveryTexture({ base: color, band, stripe, en: name }), roughness: 0.35 });
    for (const sx of [-1, 1]) {
      const len = sx > 0 ? doorZ0 + fz - 0.3 : L - 1.4, cz = sx > 0 ? (-fz + doorZ0) / 2 : 0;
      const pl = add(new THREE.PlaneGeometry(len, 0.9), liv, sx * (W / 2 + 0.004), base + 0.62, cz); pl.rotation.y = sx * Math.PI / 2; pl.castShadow = false;
      const segs = sx > 0 ? [[-fz, doorZ0], [doorZ1, fz]] : [[-fz, fz]];
      for (const [z0, z1] of segs) add(RB(0.03, 0.14, z1 - z0, 0.012), bandM, sx * (W / 2 + 0.003), sill + 0.02, (z0 + z1) / 2);
    }
    // the glasshouse: slim pillars and big clear windows all round
    for (const sx of [-1, 1]) {
      const pane = add(new THREE.PlaneGeometry(L - 0.5, 0.86), glass, sx * (W / 2 - 0.03), winY - 0.02, 0); pane.rotation.y = sx * Math.PI / 2;
      for (let i = 0; i <= 9; i++) {
        const z = -fz + 0.3 + i * ((L - 0.6) / 9);
        if (sx > 0 && z > doorZ0 - 0.06 && z < doorZ1 + 0.06) continue;
        add(RB(0.08, 0.92, 0.1, 0.02), paint, sx * (W / 2 - 0.03), winY - 0.02, z);
      }
      add(new THREE.BoxGeometry(0.03, 0.03, L - 0.6), chrome, sx * (W / 2 + 0.005), winY - 0.4, 0);
    }
    // inside: a cream ceiling, tube lights, a luggage rack over each row of windows
    add(new THREE.BoxGeometry(W - 0.12, 0.02, L - 0.12), ceil, 0, roofY - 0.04, 0);
    this.cabinLight = std('#fffbe8', { emissive: '#fff2cc', emissiveIntensity: 0.2 });
    for (const z of [-3, -1, 1, 3]) add(RB(0.1, 0.03, 1.3, 0.01), this.cabinLight, 0, roofY - 0.06, z);
    const bagM = [std('#3a5a8a'), std('#8a3a2a'), std('#d8c8a0'), std('#2e6b4a')];
    for (const sx of [-1, 1]) {
      for (const dy of [0, 0.12]) add(new THREE.CylinderGeometry(0.012, 0.012, L - 1.4, 6).rotateX(Math.PI / 2), chrome, sx * (W / 2 - 0.32 - dy * 0.6), roofY - 0.12 - dy * 0.3, -0.3);
      for (let i = 0; i < 5; i++) add(RB(0.36, 0.2, 0.42, 0.06), bagM[(i + (sx > 0 ? 1 : 0)) % 4], sx * (W / 2 - 0.3), roofY - 0.2, -3.4 + i * 1.6);
      // the grab rail along the ceiling with hand straps
      add(new THREE.CylinderGeometry(0.015, 0.015, L - 1.6, 6).rotateX(Math.PI / 2), chrome, sx * 0.3, roofY - 0.14, -0.4);
      for (let i = 0; i < 8; i++) add(new THREE.TorusGeometry(0.05, 0.01, 5, 12), std('#2a2a2a'), sx * 0.3, roofY - 0.25, -3.6 + i * 0.95).rotation.y = Math.PI / 2;
    }
    // seats: nine rows of red rexine two-seaters each side of the aisle, high backs, chrome grab rails on top
    this.seats = [];
    const seatTop = floorY + 0.44;
    const bench = (x, z) => {
      add(RB(0.9, 0.12, 0.46, 0.05), seatM, x, seatTop - 0.06, z);
      add(RB(0.9, 0.03, 0.42, 0.02), seatTopM, x, seatTop + 0.005, z + 0.01);
      const bk = add(RB(0.9, 0.62, 0.1, 0.04), seatM, x, seatTop + 0.31, z - 0.24); bk.rotation.x = -0.1;
      add(RB(0.92, 0.05, 0.12, 0.02), seatEdge, x, seatTop + 0.63, z - 0.27);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.74, 6).rotateZ(Math.PI / 2), chrome, x, seatTop + 0.7, z - 0.22);
      for (const lx of [-0.36, 0.36]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.4, 6), chrome, x + lx * (x > 0 ? 1 : 1), floorY + 0.2, z + 0.08);
    };
    const rows = [];
    for (let r = 0; r < 9; r++) rows.push(fz - 2.05 - r * 0.8);
    for (const z of rows) for (const sx of [-1, 1]) {
      if (sx > 0 && z > doorZ0 - 0.35) continue; // the gangway inside the door
      bench(sx * 0.66, z);
    }
    // where the passengers sit: a dozen places spread through the bus
    const places = [[-1, 0, 0], [1, 1, 1], [-1, 2, 1], [1, 3, 0], [-1, 3, 0], [1, 4, 1], [-1, 5, 1], [1, 5, 0], [-1, 6, 0], [1, 7, 1], [-1, 7, 1], [1, 8, 0]];
    for (const [sx, r, k] of places) this.seats.push(V(sx * 0.66 + (k ? 0.22 : -0.22), seatTop, rows[r] + 0.04));
    // poles by the door and mid-way
    for (const [x, z] of [[0.62, doorZ0 + 0.1], [0.3, -0.5], [-0.3, -2.4]]) add(new THREE.CylinderGeometry(0.02, 0.02, roofY - floorY, 8), chrome, x, (roofY + floorY) / 2, z);
    // the driver's corner: a sprung seat on a pedestal, the dashboard with its dials, the big flat wheel, a
    // little brass shrine with a marigold garland, and a rail behind him
    const dx = -0.62, dz = fz - 0.95;
    add(RB(0.58, 0.13, 0.52, 0.05), seatM, dx, seatTop - 0.06, dz);
    add(RB(0.58, 0.66, 0.1, 0.04), seatM, dx, seatTop + 0.32, dz - 0.27).rotation.x = -0.14;
    add(new THREE.CylinderGeometry(0.06, 0.09, seatTop - 0.12 - floorY, 8), black, dx, (seatTop - 0.12 + floorY) / 2, dz);
    add(RB(W - 0.14, 0.42, 0.55, 0.06), std('#2a2624', { roughness: 0.7 }), 0, sill - 0.12, fz - 0.33);
    add(RB(W - 0.16, 0.04, 0.4, 0.02), std('#3a332e'), 0, sill + 0.1, fz - 0.3);
    // working dials: speed, and the air pressure for the brakes; a row of switches and warning lamps
    this.speedo = makeGauge(0.085, 100);
    this.speedo.position.set(-0.82, sill - 0.06, fz - 0.612); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    this.air = makeGauge(0.07, 4, { labels: ['0', '', '5', '', '10'], caption: 'AIR' });
    this.air.position.set(-0.5, sill - 0.06, fz - 0.612); this.air.rotation.y = Math.PI; g.add(this.air);
    this.air.userData.set(3);
    this.dial = this.speedo.userData.face;
    for (const o of [this.speedo, this.air]) o.traverse((n) => { n.userData.keep = true; });
    for (let i = 0; i < 6; i++) add(RB(0.03, 0.045, 0.02, 0.006), i % 3 === 0 ? std('#c4201c', { roughness: 0.4 }) : black, -0.34 + i * 0.05, sill - 0.06, fz - 0.612);
    // the engine cover beside the driver, with a folded blanket on it where the conductor perches
    add(RB(0.7, 0.42, 0.95, 0.08, 4), std('#3a2a22', { roughness: 0.55 }), 0.08, floorY + 0.21, fz - 1.05);
    add(RB(0.5, 0.06, 0.6, 0.03), std('#b8523a', { roughness: 0.95 }), 0.08, floorY + 0.45, fz - 1.05);
    add(RB(0.5, 0.03, 0.6, 0.02), std('#e0c890', { roughness: 0.95 }), 0.08, floorY + 0.49, fz - 1.05);
    // pedals, the handbrake, a mirror, a first-aid box and a fire extinguisher behind the driver
    for (const px of [-0.14, 0.0, 0.14]) add(RB(0.09, 0.02, 0.12, 0.006), black, dx + px, floorY + 0.09, dz + 0.62).rotation.x = -0.6;
    add(RB(0.03, 0.34, 0.03, 0.01), chrome, dx - 0.36, floorY + 0.2, dz + 0.1).rotation.x = -0.35;
    add(RB(0.36, 0.1, 0.02, 0.01), black, dx + 0.34, winY + 0.3, fz - 0.14);
    add(RB(0.22, 0.16, 0.07, 0.01), std('#f2f0e8', { roughness: 0.5 }), dx - 0.2, floorY + 1.05, dz - 0.5);
    for (const [w, h] of [[0.1, 0.03], [0.03, 0.1]]) add(new THREE.BoxGeometry(w, h, 0.004), std('#c4201c'), dx - 0.2, floorY + 1.05, dz - 0.463);
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 12), std('#c4201c', { roughness: 0.35 }), dx + 0.36, floorY + 0.75, dz - 0.5);
    add(new THREE.CylinderGeometry(0.018, 0.03, 0.06, 8), black, dx + 0.36, floorY + 0.93, dz - 0.5);
    // a frill of red cloth along the tops of the windows, and a painted notice over the windscreen
    for (const sx of [-1, 1]) for (let i = 0; i < 30; i++) add(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), seatM, sx * (W / 2 - 0.08), winY + 0.4, -fz + 0.45 + i * 0.28).rotation.x = Math.PI;
    {
      const nt = noticeTexture();
      add(new THREE.PlaneGeometry(1.7, 0.2), new THREE.MeshStandardMaterial({ map: nt, roughness: 0.7 }), 0, winY + 0.5, fz - 0.1).rotation.y = Math.PI;
    }
    // a little fan clipped up by the driver, turning
    this.fan = new THREE.Group(); this.fan.position.set(dx + 0.55, winY + 0.32, fz - 0.3); this.fan.rotation.y = Math.PI + 0.4; g.add(this.fan);
    for (let i = 0; i < 3; i++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.004).translate(0.07, 0, 0), std('#5a8ad0', { roughness: 0.4 })); bl.rotation.z = (i / 3) * Math.PI * 2; bl.rotation.x = 0.3; this.fan.add(bl); }
    add(new THREE.TorusGeometry(0.14, 0.006, 4, 18), chrome, dx + 0.55, winY + 0.32, fz - 0.3).rotation.y = 0.4;
    add(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 5), black, dx + 0.55, winY + 0.42, fz - 0.26);
    add(RB(0.13, 0.15, 0.09, 0.02), std('#c8a04a', { metalness: 0.7, roughness: 0.3 }), 0.25, sill + 0.2, fz - 0.28);
    add(new THREE.TorusGeometry(0.17, 0.022, 6, 18, Math.PI), std('#f2a41a', { roughness: 0.9 }), 0.25, winY + 0.22, fz - 0.12).rotation.z = Math.PI;
    const wheelZ = dz + 0.5, wheelY = seatTop + 0.5;
    const col = add(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), black, dx, wheelY - 0.25, wheelZ + 0.25); col.rotation.x = 1.0;
    const sw = new THREE.Group(); sw.position.set(dx, wheelY, wheelZ); sw.rotation.x = -1.05; g.add(sw);
    add(new THREE.TorusGeometry(0.27, 0.025, 8, 30), black, 0, 0, 0, sw);
    for (const a of [0, Math.PI / 3, -Math.PI / 3]) add(new THREE.BoxGeometry(0.52, 0.03, 0.025), black, 0, 0, 0, sw).rotation.z = a;
    add(new THREE.TorusGeometry(0.11, 0.008, 5, 20), chrome, 0, 0, 0.012, sw);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0, sw);
    this.wheelSteer = sw;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6), black, dx + 0.42, floorY + 0.22, dz + 0.12).rotation.x = -0.3; // the gear lever
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.8, 6).rotateZ(Math.PI / 2), chrome, dx + 0.05, floorY + 0.95, dz - 0.45);
    // roof: rounded, a hatch, the luggage rack with bags and a sack of grain
    add(RB(W, 0.36, L, 0.18, 4), bandM, 0, roofY + 0.14, 0);
    add(RB(0.8, 0.08, 0.8, 0.04), chrome, 0, roofY + 0.35, -1.2);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.025, 0.025, 5.4, 6).rotateX(Math.PI / 2), chrome, sx * 1.0, roofY + 0.52, -0.8);
      for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 6), chrome, sx * 1.0, roofY + 0.42, -3.4 + i * 1.05);
    }
    const bag = [std('#3a5a8a'), std('#8a3a2a'), std('#d8c8a0'), std('#2e6b4a'), std('#6a4a2a')];
    for (let i = 0; i < 7; i++) add(RB(0.6 + (i % 3) * 0.2, 0.34 + (i % 2) * 0.1, 0.55, 0.08), bag[i % 5], (i % 2 ? -0.4 : 0.42), roofY + 0.52, -3.2 + i * 0.75);
    add(RB(1.0, 0.2, 0.9, 0.08), std('#c9a95e', { roughness: 1 }), 0, roofY + 0.52, 1.3);
    // the front: a two-pane windscreen, wipers, lit destination board, grille, lamps, bumper
    for (const sx of [-1, 1]) { const ws = add(new THREE.PlaneGeometry(1.08, 0.98), glass, sx * 0.56, winY - 0.04, fz + 0.02); ws.rotation.x = -0.08; }
    add(RB(0.06, 1.0, 0.06, 0.02), black, 0, winY - 0.04, fz + 0.03);
    for (const sx of [-1, 1]) add(RB(0.1, 0.98, 0.09, 0.03), paint, sx * (W / 2 - 0.05), winY - 0.04, fz - 0.03);
    for (const sx of [-1, 1]) { const wp = add(new THREE.BoxGeometry(0.02, 0.7, 0.02), black, sx * 0.5, winY - 0.25, fz + 0.06); wp.rotation.z = sx * 0.6; }
    const dt = boardTexture(dest);
    add(new THREE.PlaneGeometry(2.0, 0.26), new THREE.MeshStandardMaterial({ map: dt, emissive: '#ffffff', emissiveMap: dt, emissiveIntensity: 0.5 }), 0, roofY + 0.08, fz + 0.03);
    add(RB(1.3, 0.35, 0.06, 0.04), chrome, 0, base + 0.48, fz + 0.03);
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(1.2, 0.03, 0.02), black, 0, base + 0.35 + i * 0.065, fz + 0.065);
    this.lamps = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.6 });
    for (const sx of [-1, 1]) {
      add(new THREE.TorusGeometry(0.15, 0.03, 8, 18), chrome, sx * 0.88, base + 0.5, fz + 0.04);
      add(new THREE.CircleGeometry(0.14, 18), this.lamps, sx * 0.88, base + 0.5, fz + 0.045);
      add(RB(0.12, 0.08, 0.04, 0.015), std('#f08a12', { emissive: '#5a2a06', emissiveIntensity: 0.6 }), sx * 1.1, base + 0.8, fz + 0.03);
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.55, 6).rotateZ(Math.PI / 2), black, sx * (W / 2 + 0.25), winY + 0.3, fz - 0.15);
      add(RB(0.08, 0.38, 0.22, 0.04), black, sx * (W / 2 + 0.5), winY + 0.15, fz - 0.1);
      add(RB(0.16, 0.3, 0.04, 0.02), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.7 }), sx * 1.0, base + 0.6, -fz - 0.02);
    }
    add(RB(W + 0.06, 0.24, 0.24, 0.08), black, 0, base - 0.02, fz + 0.06);
    add(RB(W + 0.06, 0.24, 0.24, 0.08), black, 0, base - 0.02, -fz - 0.06);
    const rearGlass = add(new THREE.PlaneGeometry(2.0, 0.7), glass, 0, winY + 0.02, -fz - 0.02); rearGlass.rotation.y = Math.PI;
    for (let i = 0; i < 7; i++) add(new THREE.BoxGeometry(0.4, 0.03, 0.04), chrome, -0.8, base + 0.4 + i * 0.3, -fz - 0.05); // ladder to the roof
    // the door: a glazed folding door in the open doorway, and steps up
    const door = new THREE.Group(); door.position.set(W / 2 - 0.02, floorY, doorZ1); g.add(door);
    add(RB(0.05, 0.6, 0.85, 0.02), paint, 0, 0.3, -0.43, door);
    add(new THREE.PlaneGeometry(0.75, 0.95), glass, 0.0, 1.1, -0.43, door).rotation.y = Math.PI / 2;
    for (const z of [-0.02, -0.84]) add(RB(0.05, 1.6, 0.05, 0.015), chrome, 0, 0.8, z, door);
    door.rotation.y = 0.15;
    for (let i = 0; i < 2; i++) add(RB(0.36, 0.05, 0.8, 0.02), chrome, W / 2 - 0.16, base - 0.1 + i * 0.3, (doorZ0 + doorZ1) / 2);
    // wheels in black-lined arches
    this.wheels = [];
    this.front = [];
    for (const [sx, sz] of [[-1, 2.9], [1, 2.9], [-1, -2.6], [1, -2.6]]) {
      const hub = new THREE.Group(); hub.position.set(sx * 1.02, 0.52, sz); g.add(hub);
      const w = roadWheel(0.52, 0.32);
      hub.add(w);
      this.wheels.push(w);
      if (sz > 0) this.front.push(hub);
      add(new THREE.CylinderGeometry(0.62, 0.62, 0.36, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std('#0e0e0e', { side: THREE.DoubleSide }), sx * 1.02, 0.56, sz);
    }
    consolidateFlat(g);
    this.driverSeat = V(dx, seatTop, dz + 0.02);
    this.wheelPos = V(dx, wheelY, wheelZ);
    this.len = L; this.half = W / 2; this.wheelR = 0.52;
    this.floorY = floorY;
  }
  update(dt, speed, steer = 0, riding = false, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / this.wheelR;
    steerWheels(this, steer, dt);
    this.wheelSteer.rotation.z = -(this.steerNow ?? 0) * 3.4;
    this.cabinLight.emissiveIntensity = 0.2 + night * 2.2;
    this.dial.emissiveIntensity = 0.15 + night * 0.9;
    this.lamps.emissiveIntensity = night ? 4.5 : 0.3;
    this.speedo.userData.set(Math.abs(speed) * 3.6);
    this.fan.rotation.z += dt * 22;
  }
}
export class Jeep {
  constructor({ color = '#4a5a3a' } = {}) {
    this.kind = 'jeep';
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0.15, clearcoat: 0.3 });
    const black = std('#141414', { roughness: 0.6 }), chrome = std('#d4d8dc', { metalness: 0.92, roughness: 0.16 });
    const canvasM = std('#4a4636', { roughness: 0.95, side: THREE.DoubleSide }), seat = std('#2a2420', { roughness: 0.6 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#b8d0dc', roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
    // the tub: an open steel box — a ribbed floor, the two sides, the tailboard and the bulkhead — so the seats
    // sit down inside it, with boxes over the rear wheels under the side benches
    const floorM = std('#3a3d38', { roughness: 0.85, metalness: 0.2 });
    add(new THREE.BoxGeometry(1.5, 0.06, 2.5), floorM, 0, 0.655, -0.55);
    for (let i = 0; i < 9; i++) add(new THREE.BoxGeometry(1.44, 0.012, 0.03), floorM, 0, 0.69, -1.6 + i * 0.26);
    for (const sx of [-1, 1]) { add(RB(0.08, 0.65, 2.6, 0.035, 3), paint, sx * 0.76, 0.95, -0.55); add(RB(0.34, 0.33, 1.1, 0.04), paint, sx * 0.55, 0.83, -1.15); }
    add(RB(1.6, 0.65, 0.08, 0.035, 3), paint, 0, 0.95, -1.81);
    add(RB(1.6, 0.65, 0.1, 0.035, 3), paint, 0, 0.95, 0.7);
    for (const sx of [-1, 1]) add(RB(0.44, 0.3, 0.4, 0.04), black, sx * 0.38, 0.82, -0.04); // seat bases
    // a plain steel dashboard: one big dial, switches, a grab handle; the gear and transfer levers on the floor
    add(RB(1.5, 0.2, 0.06, 0.02), paint, 0, 1.2, 0.63);
    this.speedo = makeGauge(0.07, 120);
    this.speedo.position.set(-0.38, 1.21, 0.596); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8).rotateX(Math.PI / 2), black, -0.1 + i * 0.07, 1.2, 0.59);
    add(RB(0.3, 0.025, 0.025, 0.01), chrome, 0.38, 1.24, 0.58);
    for (const [lx, len] of [[0, 0.4], [0.1, 0.26]]) { const lv = add(new THREE.CylinderGeometry(0.01, 0.012, len, 6), black, lx, 0.69 + len / 2, 0.3); lv.rotation.x = -0.2; add(new THREE.SphereGeometry(0.03, 10, 8), black, lx, 0.7 + len, 0.26); }
    const colJ = add(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), black, -0.38, 1.18, 0.55); colJ.rotation.x = 0.68;
    add(RB(1.62, 0.06, 2.62, 0.03), black, 0, 1.28, -0.55);
    // bonnet, the slotted grille between round lamps, flared front wings
    add(RB(1.24, 0.42, 1.35, 0.1, 4), paint, 0, 1.08, 1.35);
    add(RB(1.0, 0.5, 0.06, 0.03), paint, 0, 1.02, 2.02);
    for (let i = -3; i <= 3; i++) add(RB(0.06, 0.36, 0.03, 0.015), black, i * 0.12, 1.04, 2.05);
    for (const sx of [-1, 1]) {
      add(RB(0.4, 0.12, 1.35, 0.06), paint, sx * 0.78, 1.04, 1.35);
      add(new THREE.CylinderGeometry(0.4, 0.4, 0.38, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), black, sx * 0.79, 0.52, 1.3).material = std('#101010', { side: THREE.DoubleSide });
      add(new THREE.CylinderGeometry(0.4, 0.4, 0.38, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), black, sx * 0.79, 0.52, -1.15).material = std('#101010', { side: THREE.DoubleSide });
      add(new THREE.TorusGeometry(0.12, 0.025, 8, 18), chrome, sx * 0.42, 1.1, 2.06);
      add(new THREE.CircleGeometry(0.11, 18), (this.lamp ??= std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 })), sx * 0.42, 1.1, 2.065);
      add(RB(0.5, 0.05, 0.9, 0.02), black, sx * 0.86, 0.6, 0.1); // side step
      add(RB(0.12, 0.08, 0.03, 0.01), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), sx * 0.65, 1.0, -1.87);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), chrome, sx * 0.72, 1.55, 0.62);
      add(RB(0.04, 0.12, 0.16, 0.02), black, sx * 0.76, 1.72, 0.62);
    }
    // folding windscreen, steering wheel, seats, bull bar, spare wheel, canvas hood on a frame
    add(new THREE.BoxGeometry(1.36, 0.46, 0.02), glass, 0, 1.55, 0.62);
    add(RB(1.42, 0.52, 0.06, 0.02), black, 0, 1.55, 0.62).scale.set(1, 1, 0.3);
    this.swG = new THREE.Group(); this.swG.position.set(-0.38, 1.35, 0.42); this.swG.rotation.x = -0.9; g.add(this.swG);
    this.swG.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 8, 26), black));
    for (const a of [0, Math.PI / 2]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.02, 0.014), black); sp.rotation.z = a; this.swG.add(sp); }
    for (const sx of [-1, 1]) { add(RB(0.48, 0.12, 0.45, 0.05), seat, sx * 0.38, 1.0, -0.02); add(RB(0.48, 0.45, 0.1, 0.05), seat, sx * 0.38, 1.25, -0.26); }
    for (const sx of [-1, 1]) add(RB(0.34, 0.12, 1.1, 0.04), seat, sx * 0.55, 1.0, -1.15);
    add(RB(1.4, 0.1, 0.1, 0.04), chrome, 0, 0.75, 2.2);
    for (const sx of [-1, 1]) add(RB(0.08, 0.45, 0.08, 0.03), chrome, sx * 0.55, 0.95, 2.17);
    const spare = roadWheel(0.36, 0.24); spare.position.set(0, 1.05, -1.98); spare.rotation.y = Math.PI / 2; g.add(spare);
    for (const [x, z] of [[-0.78, 0.55], [0.78, 0.55], [-0.78, -1.82], [0.78, -1.82]]) add(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6), black, x, 1.75, z);
    add(RB(1.62, 0.06, 2.45, 0.03), canvasM, 0, 2.25, -0.63);
    for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(1.7, 0.55), canvasM, sx * 0.8, 1.95, -1.0).rotation.y = Math.PI / 2;
    add(new THREE.PlaneGeometry(1.6, 0.6), canvasM, 0, 1.95, -1.85);
    const plate = add(new THREE.PlaneGeometry(0.42, 0.11), new THREE.MeshStandardMaterial({ map: plateTexture('XJ 07 RM'), roughness: 0.5 }), 0, 0.8, 2.24);
    void plate;
    this.wheels = []; this.front = [];
    for (const [sx, sz] of [[-1, 1.3], [1, 1.3], [-1, -1.15], [1, -1.15]]) {
      // each wheel on its own hub, so the front pair can turn to steer while they roll
      const hub = new THREE.Group(); hub.position.set(sx * 0.79, 0.38, sz); g.add(hub);
      const w = roadWheel(0.38, 0.27);
      hub.add(w);
      this.wheels.push(w);
      if (sz > 0) this.front.push(hub);
    }
    this.seats = [V(0.38, 1.06, 0.0), V(-0.55, 1.06, -1.0), V(0.55, 1.06, -1.3)];
    this.driverSeat = V(-0.38, 1.06, 0.0);
    this.len = 4.3; this.half = 0.9; this.wheelR = 0.38;
  }
  update(dt, speed, steer = 0, riding = false, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / this.wheelR;
    steerWheels(this, steer, dt);
    this.swG.rotation.z = -(this.steerNow ?? 0) * 3.2;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.3;
    this.speedo.userData.face.emissiveIntensity = 0.12 + night * 0.9;
    this.speedo.userData.set(Math.abs(speed) * 3.6);
  }
}

// ---------------- the village police jeep ----------------
// A white Gypsy-style jeep of the state police: a blue band and POLICE along the sides and across the bonnet,
// a red-and-blue light bar on the hood, a loudspeaker horn. With the siren on, the bar flashes in turn.
const policeTex = kept((w, h, text, bg = '#f4f4f0') => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1d3f8f'; g.fillRect(0, h * 0.55, w, h * 0.22);
  g.fillStyle = '#c4161c'; g.fillRect(0, h * 0.77, w, h * 0.06);
  g.fillStyle = '#1d3f8f'; g.font = `bold ${Math.round(h * 0.36)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h * 0.3);
  g.fillStyle = '#ffffff'; g.font = `bold ${Math.round(h * 0.14)}px Arial`; g.fillText('POLICE · 112', w / 2, h * 0.66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
});
export class PoliceJeep extends Jeep {
  constructor() {
    super({ color: '#f2f2ee' });
    this.kind = 'police';
    const g = this.root.children[0];
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    const side = new THREE.MeshStandardMaterial({ map: policeTex(512, 128, 'POLICE'), roughness: 0.45 });
    for (const sx of [-1, 1]) { const p = add(new THREE.PlaneGeometry(2.3, 0.56), side, sx * 0.805, 0.98, -0.45); p.rotation.y = sx * Math.PI / 2; }
    const bon = add(new THREE.PlaneGeometry(1.0, 0.25), new THREE.MeshStandardMaterial({ map: policeTex(512, 128, 'POLICE', '#f2f2ee'), roughness: 0.45 }), 0, 1.3, 1.4); bon.rotation.x = -Math.PI / 2;
    // the light bar on the hood, red one side and blue the other
    this.redL = new THREE.MeshStandardMaterial({ color: '#ff2020', emissive: '#ff1010', emissiveIntensity: 0.2, roughness: 0.3 });
    this.blueL = new THREE.MeshStandardMaterial({ color: '#2040ff', emissive: '#1030ff', emissiveIntensity: 0.2, roughness: 0.3 });
    add(new THREE.BoxGeometry(1.1, 0.08, 0.26), std('#2a2a2a'), 0, 2.32, 0.2);
    for (const [sx, m] of [[-1, this.redL], [1, this.blueL]]) for (const k of [0.16, 0.38]) add(new THREE.BoxGeometry(0.18, 0.1, 0.22), m, sx * k, 2.4, 0.2);
    add(new THREE.CylinderGeometry(0.06, 0.12, 0.2, 10).rotateX(Math.PI / 2), std('#d4d8dc', { metalness: 0.8, roughness: 0.25 }), 0.5, 2.4, 0.42); // the loudspeaker
    this.siren = false; this.t = 0;
  }
  update(dt, speed, steer = 0, riding = false, night = 0) {
    super.update(dt, speed, steer, riding, night);
    this.t += dt;
    if (this.siren) {
      const c = (this.t * 2.2) % 1, a = c < 0.12 || (c > 0.2 && c < 0.32) ? 1 : 0, b = (c > 0.5 && c < 0.62) || (c > 0.7 && c < 0.82) ? 1 : 0;
      this.redL.emissiveIntensity = 0.2 + a * (night ? 9 : 5); this.blueL.emissiveIntensity = 0.2 + b * (night ? 9 : 5);
    } else { this.redL.emissiveIntensity = 0.2; this.blueL.emissiveIntensity = 0.2; }
  }
}

// ---------------- a bus or jeep taken over from the road ----------------
// The traffic vehicle (and anyone still riding in it) is moved inside a new root whose origin is the driver's
// seat, which is where the boy sits on every vehicle he drives.
export class TakenVehicle {
  constructor(veh, riders = []) {
    this.veh = veh; this.kind = veh.kind; this.riders = riders;
    this.root = new THREE.Group();
    this.inner = new THREE.Group();
    this.root.add(this.inner);
    const d = veh.driverSeat;
    this.inner.position.set(-d.x, 0, -d.z);
    veh.root.position.set(0, 0, 0); veh.root.rotation.set(0, 0, 0);
    this.inner.add(veh.root);
    for (const q of riders) this.inner.add(q.root);
    this.L = { saddle: V(0, d.y, 0), bar: V(0, d.y + 0.34, 0.44) };
    this.exhaust = V(-d.x + veh.half * 0.6, 0.35, -d.z - veh.len / 2 - 0.05);
    this.brake = false;
  }
  get siren() { return !!this.veh.siren; }
  set siren(v) { if ('siren' in this.veh) this.veh.siren = v; }
  foot(side, out) { return out.set(side * 0.16, this.L.saddle.y - 0.5, 0.5); }
  update(dt, speed, steer = 0, riding = false, night = 0) {
    this.veh.update(dt, speed, steer, riding, night);
    if (this.root.visible) for (const q of this.riders) q.update(dt, 0, 'sit');
  }
}

// ---------------- the little village minibus the boy can drive ----------------
// Right-hand drive like every Indian bus: the boy sits front-right at the root's origin (the body is offset),
// the passenger door is front-left, ten seats inside. A door that folds open at stops, steering front wheels,
// brake and reversing lamps.
export const MINI = { saddle: V(0, 1.33, 2.02), bar: V(0, 1.76, 2.48) };
export class MiniBus {
  constructor({ color = '#1f8a5a', band = '#f2c21a' } = {}) {
    this.kind = 'minibus';
    this.L = MINI;
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const cream = new THREE.MeshPhysicalMaterial({ color: '#f2ead6', roughness: 0.35, clearcoat: 0.6 });
    const bandM = new THREE.MeshPhysicalMaterial({ color: band, roughness: 0.35, clearcoat: 0.6 });
    const black = std('#141414', { roughness: 0.55 }), chrome = std('#d4d8dc', { metalness: 0.92, roughness: 0.16 });
    // clear glass that doesn't throw a shadow, so the sun gets in and you can see who's aboard
    const glass = new THREE.MeshPhysicalMaterial({ color: '#d8ecf2', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
    const seatM = std('#8a2424', { roughness: 0.45 }), seatEdge = std('#5a1616', { roughness: 0.5 });
    const floorM = std('#3e4a44', { roughness: 0.9 }), wallIn = std('#e6dcc4', { roughness: 0.7 }), wood = std('#8a5a32', { roughness: 0.55 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.x = 0.55;
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; parent.add(o); return o; };
    const L = 6.6, W = 2.2, base = 0.62, fz = L / 2;
    const floorY = base + 0.3, sill = base + 0.96, doorZ0 = fz - 0.92, doorZ1 = fz - 0.04;
    this.floorY = floorY;
    // chassis and the floor pan (the green skirt doubles as the floor)
    add(RB(W - 0.25, 0.22, L - 0.8, 0.05), black, 0, base - 0.08, 0);
    add(RB(W + 0.02, 0.32, L + 0.02, 0.1, 3), paint, 0, base + 0.14, 0);
    // a hollow body: side walls (with the doorway left open), front and back, cream outside and in
    const wallH = sill - floorY + 0.02, wallY = (sill + floorY) / 2;
    add(RB(0.07, wallH, L, 0.03), cream, -(W / 2 - 0.035), wallY, 0);
    add(RB(0.07, wallH, doorZ0 + fz, 0.03), cream, W / 2 - 0.035, wallY, (doorZ0 - fz) / 2);
    add(RB(0.07, wallH, fz - doorZ1, 0.03), cream, W / 2 - 0.035, wallY, (doorZ1 + fz) / 2);
    add(RB(W, wallH, 0.08, 0.03), cream, 0, wallY, fz - 0.04);
    add(RB(W, wallH, 0.08, 0.03), cream, 0, wallY, -fz + 0.04);
    // inside: a panelled lining, a ribbed rubber floor mat, a wooden rail under the windows
    for (const sx of [-1, 1]) {
      const segs = sx > 0 ? [[-fz + 0.1, doorZ0 - 0.02]] : [[-fz + 0.1, fz - 0.1]];
      for (const [z0, z1] of segs) {
        add(new THREE.BoxGeometry(0.01, wallH - 0.1, z1 - z0), wallIn, sx * (W / 2 - 0.075), wallY + 0.02, (z0 + z1) / 2);
        add(RB(0.05, 0.05, z1 - z0, 0.02), wood, sx * (W / 2 - 0.09), sill - 0.02, (z0 + z1) / 2);
      }
    }
    add(new THREE.BoxGeometry(W - 0.16, 0.012, L - 0.2), floorM, 0, floorY + 0.006, 0);
    for (let i = 0; i < 26; i++) add(new THREE.BoxGeometry(0.42, 0.008, 0.03), std('#2a322e'), 0, floorY + 0.014, -fz + 0.4 + i * 0.22);
    // the yellow belt and the livery boards, outside only
    for (const sx of [-1, 1]) {
      if (sx < 0) add(RB(0.03, 0.12, L + 0.02, 0.012), bandM, -(W / 2 + 0.003), base + 0.86, 0);
      else {
        add(RB(0.03, 0.12, doorZ0 + fz, 0.012), bandM, W / 2 + 0.003, base + 0.86, (doorZ0 - fz) / 2);
        add(RB(0.03, 0.12, fz - doorZ1, 0.012), bandM, W / 2 + 0.003, base + 0.86, (doorZ1 + fz) / 2);
      }
    }
    for (const sz of [-1, 1]) add(RB(W + 0.02, 0.12, 0.03, 0.012), bandM, 0, base + 0.86, sz * (fz + 0.003));
    const liv = new THREE.MeshStandardMaterial({ map: liveryTexture({ base: '#f2ead6', band: color, stripe: band, en: 'MARIGOLD MINIBUS' }), roughness: 0.35 });
    for (const sx of [-1, 1]) { const pl = add(new THREE.PlaneGeometry(L - 2.6, 0.5), liv, sx * (W / 2 + 0.006), base + 0.52, -0.6); pl.rotation.y = sx * Math.PI / 2; pl.castShadow = false; }
    // the glasshouse: slim pillars and big clear side windows
    const winY = base + 1.42;
    for (const sx of [-1, 1]) {
      const pane = add(new THREE.PlaneGeometry(L - 0.6, 0.86), glass, sx * (W / 2 - 0.02), winY, -0.05); pane.rotation.y = sx * Math.PI / 2;
      for (let i = 0; i <= 6; i++) {
        const z = -L / 2 + 0.35 + i * ((L - 0.9) / 6);
        if (sx > 0 && z > doorZ0 - 0.05 && z < doorZ1 + 0.05) continue;
        add(RB(0.07, 0.9, 0.08, 0.02), paint, sx * (W / 2 - 0.02), winY, z);
      }
      add(new THREE.BoxGeometry(0.03, 0.03, L - 0.6), chrome, sx * (W / 2 + 0.005), winY - 0.4, -0.05);
      // curtains bunched at the window pillars
      for (let i = 1; i < 6; i += 2) { const z = -L / 2 + 0.35 + i * ((L - 0.9) / 6); if (sx > 0 && z > doorZ0 - 0.3) continue; add(RB(0.05, 0.62, 0.16, 0.025), std(i % 4 === 1 ? '#c8642a' : '#2a6a8a', { roughness: 1 }), sx * (W / 2 - 0.08), winY + 0.05, z + 0.12); }
    }
    // seats: five rows of two facing forward, high-backed rexine benches with a chrome grab bar
    this.seats = [];
    const seatTop = floorY + 0.45;
    const bench = (x, z) => {
      add(RB(0.8, 0.12, 0.44, 0.05), seatM, x, seatTop - 0.06, z);
      add(RB(0.8, 0.6, 0.09, 0.04), seatM, x, seatTop + 0.3, z - 0.23).rotation.x = -0.1;
      add(RB(0.82, 0.05, 0.11, 0.02), seatEdge, x, seatTop + 0.6, z - 0.26);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 6).rotateZ(Math.PI / 2), chrome, x, seatTop + 0.66, z - 0.22);
      for (const lx of [-0.32, 0.32]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.4, 6), chrome, x + lx, floorY + 0.2, z + 0.05);
    };
    for (let r = 0; r < 5; r++) for (const sx of [-1, 1]) {
      const z = 1.05 - r * 0.88, x = sx * 0.6;
      if (sx > 0 && r === 0) continue; // the gangway by the door
      bench(x, z);
      this.seats.push(V(x + 0.55, seatTop, z + 0.04));
    }
    bench(0.6, -3.0 + 0.32); this.seats.push(V(0.55 + 0.6, seatTop, -2.64));
    // a pole by the door and one mid-way, a grab rail along the ceiling with hand straps, tube lights
    for (const [x, z] of [[0.3, doorZ0 + 0.05], [0.28, -0.75]]) add(new THREE.CylinderGeometry(0.02, 0.02, winY + 0.42 - floorY, 8), chrome, x, (winY + 0.42 + floorY) / 2, z);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.016, 0.016, L - 1.2, 6).rotateX(Math.PI / 2), chrome, sx * 0.32, winY + 0.36, -0.3);
      for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(0.05, 0.01, 5, 12), std('#2a2a2a'), sx * 0.32, winY + 0.26, -2.6 + i * 0.9).rotation.y = Math.PI / 2;
    }
    this.cabinLight = std('#fffbe8', { emissive: '#fff2cc', emissiveIntensity: 0.2 });
    for (const z of [-2, 0, 2]) add(RB(0.12, 0.03, 1.2, 0.01), this.cabinLight, 0, winY + 0.43, z);
    // the driver's corner: a sprung seat, the dashboard with dials, a big wheel, a little shrine and a garland
    add(RB(0.55, 0.12, 0.5, 0.05), seatM, -0.55, seatTop - 0.07, 2.02);
    add(RB(0.55, 0.62, 0.1, 0.04), seatM, -0.55, seatTop + 0.3, 1.76).rotation.x = -0.14;
    add(new THREE.CylinderGeometry(0.06, 0.09, seatTop - 0.13 - floorY, 8), black, -0.55, (seatTop - 0.13 + floorY) / 2, 2.02);
    add(RB(0.08, 0.5, 0.4, 0.02), wood, -0.12, floorY + 0.25, 2.05); // the engine hump beside the driver
    add(RB(W - 0.12, 0.34, 0.5, 0.06), std('#2a2624', { roughness: 0.7 }), 0, sill - 0.14, fz - 0.3);
    add(RB(W - 0.14, 0.04, 0.36, 0.02), std('#3a332e'), 0, sill + 0.04, fz - 0.28);
    this.dial = std('#f4efe0', { emissive: '#ffe9b0', emissiveIntensity: 0.15 });
    for (const dx of [-0.72, -0.42]) {
      const d = add(new THREE.CircleGeometry(0.075, 20), this.dial, dx, sill - 0.08, fz - 0.56); d.rotation.y = Math.PI;
      const rim = add(new THREE.TorusGeometry(0.08, 0.012, 6, 20), chrome, dx, sill - 0.08, fz - 0.56);
      const needle = add(new THREE.BoxGeometry(0.006, 0.06, 0.004), std('#c4201c'), dx, sill - 0.06, fz - 0.565); needle.rotation.z = 0.6; void rim;
    }
    add(RB(0.12, 0.14, 0.08, 0.02), std('#c8a04a', { metalness: 0.7, roughness: 0.3 }), 0.2, sill + 0.12, fz - 0.26); // a little brass shrine
    add(new THREE.SphereGeometry(0.03, 8, 6), std('#e07a1e', { emissive: '#5a2a06' }), 0.2, sill + 0.21, fz - 0.26);
    const gar = new THREE.TorusGeometry(0.16, 0.022, 6, 18, Math.PI);
    add(gar, std('#f2a41a', { roughness: 0.9 }), 0.2, winY + 0.2, fz - 0.12).rotation.z = Math.PI;
    const col = add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8), black, -0.55, MINI.bar.y - 0.2, MINI.bar.z + 0.25); col.rotation.x = 0.9;
    const sw = new THREE.Group(); sw.position.set(-0.55, MINI.bar.y, MINI.bar.z); sw.rotation.x = -0.75; g.add(sw);
    add(new THREE.TorusGeometry(0.24, 0.024, 8, 28), black, 0, 0, 0, sw);
    add(new THREE.BoxGeometry(0.46, 0.03, 0.025), black, 0, 0, 0, sw);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0, sw);
    this.wheelSteer = sw;
    // a waist-high rail behind the driver
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.7, 6).rotateZ(Math.PI / 2), chrome, -0.5, floorY + 0.9, 1.58);
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 6), chrome, -0.15, floorY + 0.45, 1.58);
    // roof: rounded with a roof rack and a couple of bundles
    add(RB(W, 0.28, L, 0.14, 4), paint, 0, winY + 0.58, 0);
    add(new THREE.BoxGeometry(W - 0.12, 0.01, L - 0.12), wallIn, 0, winY + 0.44, 0);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.02, 0.02, 3.4, 6).rotateX(Math.PI / 2), chrome, sx * 0.85, winY + 0.84, -0.9);
    add(RB(0.8, 0.3, 0.6, 0.08), std('#3a5a8a'), 0.3, winY + 0.87, -1.4);
    add(RB(0.6, 0.26, 0.5, 0.08), std('#c9a95e', { roughness: 1 }), -0.35, winY + 0.85, -0.4);
    // the front: a big raked windscreen, wipers, destination board, grille, lamps and bumper
    const ws = add(new THREE.PlaneGeometry(W - 0.12, 0.92), glass, 0, winY + 0.02, fz - 0.01); ws.rotation.x = -0.1;
    for (const sx of [-1, 1]) add(RB(0.09, 0.95, 0.09, 0.03), paint, sx * (W / 2 - 0.04), winY, fz - 0.04);
    for (const sx of [-1, 1]) { const wp = add(new THREE.BoxGeometry(0.02, 0.62, 0.02), black, sx * 0.45, winY - 0.22, fz + 0.1); wp.rotation.z = sx * 0.7; }
    const dest = boardTexture('ALL VILLAGES');
    add(new THREE.PlaneGeometry(1.7, 0.22), new THREE.MeshStandardMaterial({ map: dest, emissive: '#ffffff', emissiveMap: dest, emissiveIntensity: 0.5 }), 0, winY + 0.56, fz + 0.075);
    add(RB(1.1, 0.32, 0.06, 0.04), chrome, 0, base + 0.42, fz + 0.03);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(1.0, 0.03, 0.02), black, 0, base + 0.32 + i * 0.065, fz + 0.065);
    this.lamp = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 });
    this.brakeM = std('#c4201c', { emissive: '#ff2a1a', emissiveIntensity: 0.3 });
    this.revM = std('#f4f2ec', { emissive: '#ffffff', emissiveIntensity: 0 });
    for (const sx of [-1, 1]) {
      add(new THREE.TorusGeometry(0.13, 0.025, 8, 18), chrome, sx * 0.78, base + 0.45, fz + 0.04);
      add(new THREE.CircleGeometry(0.12, 18), this.lamp, sx * 0.78, base + 0.45, fz + 0.045);
      add(RB(0.12, 0.07, 0.04, 0.015), std('#f08a12', { emissive: '#5a2a06', emissiveIntensity: 0.6 }), sx * 0.98, base + 0.72, fz + 0.03);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6).rotateZ(Math.PI / 2), black, sx * (W / 2 + 0.2), winY + 0.18, fz - 0.15);
      add(RB(0.07, 0.3, 0.18, 0.03), black, sx * (W / 2 + 0.4), winY + 0.05, fz - 0.1);
      add(RB(0.14, 0.24, 0.04, 0.02), this.brakeM, sx * 0.9, base + 0.55, -fz - 0.02);
      add(RB(0.12, 0.1, 0.04, 0.02), this.revM, sx * 0.9, base + 0.3, -fz - 0.02);
    }
    add(RB(W + 0.06, 0.2, 0.22, 0.08), black, 0, base - 0.02, fz + 0.06);
    add(RB(W + 0.06, 0.2, 0.22, 0.08), black, 0, base - 0.05, -fz - 0.06);
    const rg = add(new THREE.PlaneGeometry(W - 0.4, 0.6), glass, 0, winY + 0.05, -fz - 0.02); rg.rotation.y = Math.PI;
    const plate = add(new THREE.PlaneGeometry(0.42, 0.11), new THREE.MeshStandardMaterial({ map: plateTexture('FBN 2024'), roughness: 0.5 }), 0, base + 0.15, -fz - 0.18); plate.rotation.y = Math.PI;
    // the folding door: front-left, it swings open at stops
    this.door = new THREE.Group();
    this.door.position.set(W / 2 + 0.01, base + 0.02, doorZ1);
    g.add(this.door);
    add(RB(0.05, 0.95, 0.86, 0.02), paint, 0, 0.62, -0.43, this.door);
    add(RB(0.05, 0.08, 0.86, 0.02), paint, 0, 1.94, -0.43, this.door);
    for (const dz of [-0.03, -0.83]) add(RB(0.05, 0.9, 0.06, 0.02), paint, 0, 1.5, dz, this.door);
    add(new THREE.PlaneGeometry(0.76, 0.86), glass, 0.0, 1.5, -0.43, this.door).rotation.y = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6), chrome, -0.04, 1.2, -0.75, this.door);
    for (let i = 0; i < 2; i++) add(RB(0.34 - i * 0.12, 0.05, 0.8, 0.02), chrome, W / 2 - 0.16 - i * 0.06 + (1 - i) * 0.0, base - 0.12 + i * 0.2, (doorZ0 + doorZ1) / 2);
    this.doorT = 0; this.doorWant = 0;
    // wheels in arches; the front pair steers
    this.wheels = []; this.front = [];
    for (const [sx, sz] of [[-1, 2.1], [1, 2.1], [-1, -2.0], [1, -2.0]]) {
      const holder = new THREE.Group();
      holder.position.set(sx * 0.93, 0.42, sz);
      g.add(holder);
      const w = roadWheel(0.42, 0.27);
      holder.add(w);
      this.wheels.push(w);
      if (sz > 0) this.front.push(holder);
      add(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std('#0e0e0e', { side: THREE.DoubleSide }), sx * 0.93, 0.47, sz);
    }
    this.exhaust = V(0.55 - 0.7, 0.32, -fz - 0.1);
    this.doorPos = V(0.55 + W / 2 + 0.55, 0, (doorZ0 + doorZ1) / 2); // where people stand to climb in (root space)
    this.len = L; this.half = W / 2; this.wheelR = 0.42;
    this.brake = false;
  }
  foot(side, out) { return out.set(side * 0.14, this.floorY + 0.08, 2.62); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / this.wheelR;
    steerWheels(this, riding ? steer : 0, dt);
    this.wheelSteer.rotation.z = -(this.steerNow ?? 0) * 4;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.15;
    this.brakeM.emissiveIntensity = riding ? (this.brake ? 2.2 : 0.35 + night * 0.4) : 0.1;
    this.revM.emissiveIntensity = riding && speed < -0.1 ? 2.5 : 0;
    this.cabinLight.emissiveIntensity = 0.2 + night * 2.2;
    this.dial.emissiveIntensity = riding ? 0.3 + night * 1.2 : 0.05;
    this.doorT += (this.doorWant - this.doorT) * (1 - Math.exp(-dt * 5));
    this.door.rotation.y = this.doorT * 1.35;
    this.body.position.y = riding && Math.abs(speed) > 0.1 ? Math.sin(performance.now() * 0.025) * 0.006 : 0;
  }
}

// ---------------- e-rickshaw ----------------
// The battery tuk-tuk of every Indian town: a sky-blue body on three small wheels, a white fibre canopy on
// thin pillars, open sides, the driver up front on a bike-style seat with handlebars, and two benches behind
// facing each other — two passengers on each, four at most. It hums instead of putt-putting.
export const ERICK = { saddle: V(0, 0.86, 0.5), bar: V(0, 1.12, 0.92) };
export class ERickshaw {
  constructor({ color = '#2a9fd0', trim = '#e8382f' } = {}) {
    this.kind = 'erick';
    this.L = ERICK;
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.15, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    const white = std('#f3f2ec', { roughness: 0.4 }), red = std(trim, { roughness: 0.4 });
    const black = std('#151515', { roughness: 0.6 }), chrome = std('#d4d8dc', { metalness: 0.95, roughness: 0.18 });
    const rubber = std('#1a1918', { roughness: 0.9 }), seatM = std('#7a1e22', { roughness: 0.45 }), seatM2 = std('#3a2a20', { roughness: 0.5 });
    const floorM = std('#3a3c3e', { roughness: 0.8, metalness: 0.3 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe2ea', roughness: 0.05, transparent: true, opacity: 0.22, side: THREE.DoubleSide });
    const tail = std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), amber = std('#f08a12', { emissive: '#5a2a06', emissiveIntensity: 0.6 });
    this.lamp = std('#fff6dc', { emissive: '#ffe6aa', emissiveIntensity: 0.3 });
    this.brakeM = tail;
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; p.add(o); return o; };
    const W = 1.12, F = 0.45; // body width, floor top
    this.floorY = F;
    // chassis, floor and the step boards along both sides
    add(RB(W - 0.1, 0.12, 2.5, 0.03), black, 0, 0.33, -0.2);
    add(RB(W, 0.05, 2.0, 0.02), floorM, 0, F - 0.025, -0.45);
    for (const sx of [-1, 1]) add(RB(0.16, 0.035, 0.7, 0.01), chrome, sx * (W / 2 + 0.05), 0.36, -0.42);
    // the body tub: low side panels round the passenger well, a red belt stripe, a closed back
    for (const sx of [-1, 1]) {
      add(RB(0.05, 0.42, 0.42, 0.02), paint, sx * W / 2, F + 0.17, -1.18);
      add(RB(0.05, 0.42, 0.42, 0.02), paint, sx * W / 2, F + 0.17, 0.12);
      add(RB(0.055, 0.05, 0.42, 0.01), red, sx * W / 2, F + 0.33, -1.18);
      add(RB(0.055, 0.05, 0.42, 0.01), red, sx * W / 2, F + 0.33, 0.12);
      add(RB(0.06, 0.2, 1.9, 0.02), paint, sx * W / 2, F - 0.05, -0.5); // skirt below the floor
      // wheel arches over the rear wheels
      add(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std(color, { side: THREE.DoubleSide, roughness: 0.35 }), sx * (W / 2 + 0.02), 0.27, -0.82);
    }
    add(RB(W, 0.95, 0.06, 0.03), paint, 0, F + 0.4, -1.42);
    add(RB(W + 0.01, 0.06, 0.07, 0.02), red, 0, F + 0.62, -1.42);
    // front: the rounded nose fairing over the front wheel, a dash with a battery meter, windscreen
    add(RB(0.86, 0.75, 0.42, 0.18, 5), paint, 0, 0.72, 1.05);
    add(RB(0.6, 0.32, 0.3, 0.12, 4), paint, 0, 0.44, 1.2);
    add(RB(0.88, 0.06, 0.44, 0.03), white, 0, 1.11, 1.03);
    add(RB(0.6, 0.04, 0.04, 0.015), chrome, 0, 0.95, 1.27);
    add(RB(0.62, 0.1, 0.12, 0.04), black, 0, 1.08, 0.83);
    // the dash: a working speedometer and a battery gauge, a key, a forward/reverse rocker and a row of switches,
    // a little framed picture with a marigold garland round it
    this.speedo = makeGauge(0.052, 60);
    this.speedo.position.set(-0.09, 1.1, 0.766); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    this.batt = makeGauge(0.04, 4, { labels: ['E', '', '½', '', 'F'], caption: 'BATT' });
    this.batt.position.set(0.05, 1.1, 0.766); this.batt.rotation.y = Math.PI; g.add(this.batt);
    this.batt.userData.set(3.1);
    this.dial = this.speedo.userData.face;
    for (const o of [this.speedo, this.batt]) o.traverse((n) => { n.userData.keep = true; });
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8).rotateX(Math.PI / 2), chrome, 0.16, 1.1, 0.762);
    add(RB(0.03, 0.045, 0.02, 0.006), red, 0.215, 1.1, 0.764);
    for (let i = 0; i < 3; i++) add(RB(0.022, 0.03, 0.016, 0.005), std('#2a2a2a'), -0.2 - i * 0.034, 1.1, 0.764);
    add(RB(0.09, 0.11, 0.012, 0.004), std('#c8a04a', { metalness: 0.6, roughness: 0.35 }), 0.24, 1.2, 0.86).rotation.x = -0.25;
    add(new THREE.TorusGeometry(0.06, 0.012, 5, 14), std('#f2a41a', { roughness: 0.9 }), 0.24, 1.2, 0.85).rotation.x = -0.25;
    // a lemon and green chillies strung up at the front for luck
    add(new THREE.CylinderGeometry(0.002, 0.002, 0.16, 4), black, 0, 1.7, 1.16);
    add(new THREE.SphereGeometry(0.028, 10, 8).scale(1, 1.15, 1), std('#e8d23a', { roughness: 0.6 }), 0, 1.6, 1.16);
    for (let i = 0; i < 5; i++) { const ch = add(new THREE.ConeGeometry(0.008, 0.07, 6), std('#2e8b3a', { roughness: 0.6 }), Math.cos(i * 1.26) * 0.012, 1.545, 1.16 + Math.sin(i * 1.26) * 0.012); ch.rotation.x = Math.PI; }
    const ws = add(RB(0.92, 0.62, 0.02, 0.01), glass, 0, 1.5, 1.08);
    ws.rotation.x = -0.12;
    add(new THREE.BoxGeometry(0.02, 0.4, 0.01), black, 0.12, 1.42, 1.11).rotation.z = 0.5;
    // pillars, roof and the luggage rail
    for (const sx of [-1, 1]) {
      const fp = add(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 8), black, sx * 0.47, 1.5, 1.1);
      fp.rotation.x = -0.12;
      for (const z of [0.22, -1.38]) add(new THREE.CylinderGeometry(0.022, 0.022, 1.36, 8), chrome, sx * (W / 2 - 0.03), F + 0.73 + (z > 0 ? 0 : 0.03), z);
      add(new THREE.CylinderGeometry(0.016, 0.016, 1.55, 8).rotateX(Math.PI / 2), chrome, sx * (W / 2 - 0.03), 1.5, -0.58); // grab rail
    }
    add(RB(W + 0.18, 0.07, 2.75, 0.03), white, 0, 1.86, -0.18);
    add(RB(W + 0.1, 0.04, 2.6, 0.02), std('#d9d6cc', { roughness: 0.6 }), 0, 1.81, -0.18);
    add(RB(W + 0.2, 0.08, 0.06, 0.02), red, 0, 1.84, 1.18);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 2.3, 6).rotateX(Math.PI / 2), chrome, sx * 0.5, 1.95, -0.25);
    // fringe of little tassels along the canopy edge, as the drivers like
    {
      const cols = ['#e8382f', '#f2c21a', '#2e8b57', '#ffffff'].map((c) => std(c, { roughness: 0.8 }));
      const geo = new THREE.ConeGeometry(0.025, 0.08, 6).rotateX(Math.PI);
      for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) add(geo, cols[i % 4], sx * (W / 2 + 0.09), 1.77, 1.05 - i * 0.22);
      // the rain curtains rolled up and tied under the roof edge, and hand loops hanging from the rails
      const tarp = std('#27477a', { roughness: 0.75 });
      for (const sx of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 10).rotateX(Math.PI / 2), tarp, sx * (W / 2 + 0.02), 1.755, -0.3);
        for (const z of [0.5, -0.3, -1.1]) add(new THREE.TorusGeometry(0.04, 0.006, 4, 10).rotateY(Math.PI / 2), cols[3], sx * (W / 2 + 0.02), 1.755, z);
        for (const z of [-0.35, -0.9]) add(new THREE.TorusGeometry(0.045, 0.009, 5, 12).rotateY(Math.PI / 2), black, sx * (W / 2 - 0.03), 1.42, z);
      }
      // a printed cloth lining under the roof
      const lc = document.createElement('canvas'); lc.width = lc.height = 128;
      const lx = lc.getContext('2d');
      lx.fillStyle = '#a3262a'; lx.fillRect(0, 0, 128, 128);
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const cx = i * 32 + 16 + (j % 2) * 16, cy = j * 32 + 16;
        lx.fillStyle = '#f2c84a'; for (let k = 0; k < 6; k++) { lx.beginPath(); lx.ellipse(cx + Math.cos(k * 1.047) * 7, cy + Math.sin(k * 1.047) * 7, 4.5, 2.4, k * 1.047, 0, 7); lx.fill(); }
        lx.fillStyle = '#fff4d8'; lx.beginPath(); lx.arc(cx, cy, 3, 0, 7); lx.fill();
      }
      const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.wrapS = lt.wrapT = THREE.RepeatWrapping; lt.repeat.set(4, 8);
      add(new THREE.PlaneGeometry(W + 0.06, 2.56).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: lt, roughness: 0.9 }), 0, 1.788, -0.18);
    }
    // the driver's seat with a backrest that is also the back of the rear-facing bench
    add(RB(0.5, 0.1, 0.36, 0.04), seatM2, 0, ERICK.saddle.y - 0.05, ERICK.saddle.z);
    add(RB(0.36, 0.38, 0.12, 0.04), seatM2, 0, F + 0.2, ERICK.saddle.z);
    add(RB(W - 0.08, 0.5, 0.07, 0.03), paint, 0, F + 0.65, 0.26);
    // passenger benches: one behind the driver facing back, one at the rear facing forward
    this.seats = []; this.seatRot = [];
    const bench = (zc, dir) => {
      add(RB(W - 0.12, 0.38, 0.36, 0.03), paint, 0, F + 0.19, zc);
      add(RB(W - 0.1, 0.1, 0.4, 0.04), seatM, 0, F + 0.43, zc);
      add(RB(W - 0.1, 0.42, 0.08, 0.04), seatM, 0, F + 0.72, zc - dir * 0.22);
      // white piping round the cushion, and a buttoned panel on the backrest
      for (const dz of [-0.2, 0.2]) add(RB(W - 0.08, 0.016, 0.016, 0.006), white, 0, F + 0.482, zc + dz);
      add(RB(W - 0.3, 0.3, 0.012, 0.005), seatM2, 0, F + 0.73, zc - dir * 0.175);
      for (const bx of [-0.3, -0.1, 0.1, 0.3]) for (const by of [0.66, 0.8]) add(new THREE.SphereGeometry(0.012, 6, 5), white, bx, F + by, zc - dir * 0.168);
      for (const x of [-0.25, 0.25]) { this.seats.push(V(x, F + 0.48, zc + dir * 0.04)); this.seatRot.push(dir > 0 ? 0 : Math.PI); }
    };
    bench(-0.06, -1);
    bench(-1.16, 1);
    // a ribbed rubber mat in the foot-well, a foot-board and brake pedal for the driver
    for (let i = 0; i < 12; i++) add(new THREE.BoxGeometry(W - 0.2, 0.008, 0.024), rubber, 0, F + 0.004, -0.36 - i * 0.045);
    add(RB(0.5, 0.02, 0.24, 0.008), floorM, 0, F + 0.02, 0.84);
    add(RB(0.07, 0.02, 0.1, 0.006), rubber, 0.16, F + 0.08, 0.9).rotation.x = -0.5;
    // battery box under the rear bench and its cable, a speaker horn
    add(RB(0.6, 0.22, 0.36, 0.03), std('#1e1e1e', { roughness: 0.5 }), 0, F - 0.13, -1.0);
    // rear: tail lamps, number plate, a sticker
    for (const sx of [-1, 1]) add(RB(0.1, 0.12, 0.03, 0.015), tail, sx * 0.44, F + 0.25, -1.455);
    const plate = add(new THREE.PlaneGeometry(0.4, 0.1), new THREE.MeshStandardMaterial({ map: plateTexture('QE 32 YT'), roughness: 0.5 }), 0, F + 0.12, -1.456);
    plate.rotation.y = Math.PI;
    {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const x = c.getContext('2d');
      x.fillStyle = color; x.fillRect(0, 0, 256, 64);
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = 'bold 28px Georgia, serif';
      x.fillText('Safe journey', 128, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      add(new THREE.PlaneGeometry(0.62, 0.16), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), 0, F + 0.47, -1.456).rotation.y = Math.PI;
    }
    // wheels: two at the back on a solid axle, one up front in the fork
    this.wheels = [];
    for (const sx of [-1, 1]) {
      const w = wheelMesh(0.25, 0.13, rubber, chrome);
      w.position.set(sx * (W / 2 - 0.02), 0.25, -0.82);
      g.add(w);
      this.wheels.push(w);
    }
    // headlamp, indicators
    add(new THREE.TorusGeometry(0.085, 0.016, 8, 20), chrome, 0, 0.82, 1.27);
    add(new THREE.CircleGeometry(0.08, 20), this.lamp, 0, 0.82, 1.272);
    for (const sx of [-1, 1]) add(RB(0.07, 0.05, 0.03, 0.012), amber, sx * 0.36, 0.98, 1.25);
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.95, 0.98);
    g.add(this.fork);
    const fw = wheelMesh(0.25, 0.12, rubber, chrome);
    fw.position.set(0, 0.25 - 0.95, 0.12);
    this.fork.add(fw);
    this.wheels.push(fw);
    const by = ERICK.bar.y - 0.95, bz = ERICK.bar.z - 0.98;
    add(mergeGeometries([
      new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8).rotateZ(Math.PI / 2).translate(0, by, bz),
      new THREE.CylinderGeometry(0.024, 0.024, 0.2, 8).translate(0, by - 0.1, bz + 0.02),
    ]), chrome, 0, 0, 0, this.fork);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10).rotateZ(Math.PI / 2), rubber, sx * 0.27, by, bz, this.fork);
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.3, 6), chrome, sx * 0.3, by + 0.15, bz + 0.02, this.fork);
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.015, 16).rotateX(Math.PI / 2), black, sx * 0.32, by + 0.31, bz + 0.03, this.fork).rotation.y = sx * 0.3;
    }
    consolidateFlat(g);
    this.exhaust = V(0, 0.4, -1.5); // nothing comes out, but nitro sparks need somewhere to start
    this.doorPos = V(W / 2 + 0.45, 0, -0.62); // passengers step in from the kerb side, between the benches
    this.brake = false;
  }
  // in through the open side, into the foot-well between the benches, then sit
  pathIn(seat) {
    const S = this.seats[seat], F = this.floorY, dir = this.seatRot[seat] ? -1 : 1;
    return [
      V(this.doorPos.x - 0.25, F * 0.6, this.doorPos.z),
      V(0.42, F, -0.62),
      V(S.x, F, -0.62),
      V(S.x, F, S.z + dir * 0.28),
      V(S.x, S.y, S.z),
    ];
  }
  foot(side, out) { return out.set(side * 0.16, this.floorY + 0.05, 0.86); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.25;
    this.fork.rotation.y = riding ? steer * 1.2 : 0.25;
    this.lamp.emissiveIntensity = night ? 4.5 : 0.15;
    this.brakeM.emissiveIntensity = riding ? (this.brake ? 2.2 : 0.35 + night * 0.4) : 0.1;
    this.dial.emissiveIntensity = 0.12 + night * 0.9;
    this.speedo.userData.set(Math.abs(speed) * 3.6);
    this.body.position.y = riding && Math.abs(speed) > 0.1 ? Math.sin(performance.now() * 0.03) * 0.004 : 0;
  }
}

// ---- tractor tyres ----
// A rear tractor tyre: a tall, round-shouldered carcass, and the deep chevron lugs that bite into a muddy field —
// two angled bars per pitch, staggered across the tread, meeting near the middle, wrapping a little onto the
// shoulders. The rim: a deep dished steel wheel (painted), its flanges, a ring of bolts round the hub, a valve.
// The front: a ribbed steering tyre (three raised ribs) on a small disc wheel. Cached per size.
const _ttCache = new Map();
function tractorTyreGeos(r, w, front = false) {
  const key = r.toFixed(2) + w.toFixed(2) + front;
  if (_ttCache.has(key)) return _ttCache.get(key);
  const ri = r * (front ? 0.58 : 0.6);
  const prof = [[ri, -w * 0.44], [r * 0.8, -w * 0.52], [r * 0.93, -w * 0.5], [r - w * 0.12, -w * 0.42], [r - w * 0.02, -w * 0.28], [r, -w * 0.12], [r, w * 0.12], [r - w * 0.02, w * 0.28], [r - w * 0.12, w * 0.42], [r * 0.93, w * 0.5], [r * 0.8, w * 0.52], [ri, w * 0.44]];
  const carcass = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 44).rotateZ(Math.PI / 2);
  const rubber = [carcass];
  if (!front) {
    const n = Math.round(r * 24), lugH = r * 0.075;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const sd of [-1, 1]) {
        // a bar running from the shoulder in toward the centre line at ~45°, its outer end curling down the side
        const len = w * 0.62, bar = new THREE.BoxGeometry(len, lugH, r * 0.085);
        bar.rotateY(sd * 0.75);
        bar.translate(sd * w * 0.24, r + lugH * 0.35, 0);
        bar.rotateX(a + (sd > 0 ? Math.PI / n : 0));
        rubber.push(bar);
        const sh = new THREE.BoxGeometry(w * 0.08, lugH * 0.9, r * 0.08).translate(sd * w * 0.5, r - lugH * 0.6, 0).rotateZ(sd * 0.5).rotateX(a + (sd > 0 ? Math.PI / n : 0) + sd * 0.06);
        rubber.push(sh);
      }
    }
  } else {
    for (const x of [-w * 0.28, 0, w * 0.28]) rubber.push(new THREE.TorusGeometry(r * 0.985, w * 0.07, 6, 40).rotateY(Math.PI / 2).translate(x, 0, 0));
  }
  // the rim: a dish from the bead seat in to the hub, flanges at the rim's edges, the hub and its bolts
  const dish = new THREE.LatheGeometry([[ri * 1.0, -w * 0.42], [ri * 0.96, -w * 0.36], [ri * 0.9, -w * 0.12], [ri * 0.55, -w * 0.02], [ri * 0.32, -w * 0.06], [ri * 0.3, -w * 0.18], [0.001, -w * 0.18]].map(([a, b]) => new THREE.Vector2(a, b)), 30).rotateZ(Math.PI / 2);
  const steel = [dish, dish.clone().scale(-1, 1, 1)];
  for (const sx of [-1, 1]) steel.push(new THREE.TorusGeometry(ri * 1.01, w * 0.03, 5, 30).rotateY(Math.PI / 2).translate(sx * w * 0.42, 0, 0));
  const nb = front ? 5 : 8;
  for (let k = 0; k < nb; k++) { const a = (k / nb) * Math.PI * 2; for (const sx of [-1, 1]) steel.push(new THREE.CylinderGeometry(ri * 0.045, ri * 0.045, w * 0.14, 6).rotateZ(Math.PI / 2).translate(sx * w * 0.22, Math.cos(a) * ri * 0.22, Math.sin(a) * ri * 0.22)); }
  // round holes pressed in the dish (dark discs), and the valve stem
  const dark = [];
  if (!front) for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3; for (const sx of [-1, 1]) dark.push(new THREE.CylinderGeometry(ri * 0.11, ri * 0.11, 0.01, 12).rotateZ(Math.PI / 2).translate(sx * w * 0.11, Math.cos(a) * ri * 0.62, Math.sin(a) * ri * 0.62)); }
  dark.push(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5).rotateZ(Math.PI / 2).translate(w * 0.36, ri * 0.85, 0));
  const strip = (list) => mergeGeometries(list.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(q.attributes)) if (a !== 'position' && a !== 'normal') q.deleteAttribute(a); return q; }));
  const out = { rubber: keepArrays(strip([...rubber, ...dark])), steel: keepArrays(strip(steel)) };
  _ttCache.set(key, out);
  return out;
}
const badgeTexture = kept((color) => {
  const badgeC = document.createElement('canvas'); badgeC.width = 128; badgeC.height = 32;
  { const bg = badgeC.getContext('2d'); bg.fillStyle = '#f2efe6'; bg.fillRect(0, 0, 128, 32); bg.fillStyle = color; bg.font = 'bold 22px Arial'; bg.textAlign = 'center'; bg.fillText('TR 575', 64, 24); }
  const badgeT = new THREE.CanvasTexture(badgeC); badgeT.colorSpace = THREE.SRGBColorSpace; return badgeT;
});

// ---------------- tractors ----------------
// A village tractor: a long bonnet with the grille and two lamps, big lugged rear tyres under curved mudguards,
// small front wheels that steer, the tall exhaust stack, an open seat with the steering wheel raked up in front.
// With a trolley hitched behind: a high-sided steel box on two wheels, loaded with hay, sugarcane or bricks, that
// swings a little behind the tractor round the bends. Built like the other carts: the driver's seat is `driverSeat`.
export function makeTractor({ color = '#c0281e', trolley = false, load = 'hay', trolleyColor = '#2f6a9a', canopy = false } = {}) {
  const root = new THREE.Group();
  // everything sprung sits in the chassis (it shakes with the running engine); the wheels hang from the root
  const chassis = new THREE.Group(); root.add(chassis);
  const body = std(color, { roughness: 0.42, metalness: 0.2 }), dark = std('#1e1d1c', { roughness: 0.9 }), steel = std('#9a9ea2', { metalness: 0.7, roughness: 0.35 });
  const rim = std('#e2b628', { roughness: 0.5 }), lampM = std('#fff5d8', { emissive: '#ffe2a0', emissiveIntensity: 0.3 });
  const add = (geo, m, x, y, z, p = chassis) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
  add(RB(0.72, 0.62, 1.55, 0.08), body, 0, 1.0, 0.65); // the bonnet
  add(RB(0.66, 0.52, 0.06, 0.02), dark, 0, 0.98, 1.44); // the grille
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.58, 0.012, 0.02), steel, 0, 0.8 + i * 0.075, 1.475);
  for (const sx of [-0.24, 0.24]) { add(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12).rotateX(Math.PI / 2), lampM, sx, 1.2, 1.46); add(new THREE.TorusGeometry(0.075, 0.012, 6, 14), steel, sx, 1.2, 1.49); }
  add(new THREE.BoxGeometry(0.5, 0.5, 0.9), dark, 0, 0.7, 0.6); // the engine
  add(RB(0.82, 0.5, 0.95, 0.06), body, 0, 0.85, -0.5); // gearbox and body
  add(new THREE.CylinderGeometry(0.045, 0.05, 0.85, 8), dark, 0.26, 1.68, 0.95); // the exhaust stack
  add(new THREE.CylinderGeometry(0.065, 0.045, 0.1, 8), dark, 0.26, 2.12, 0.95);
  add(new THREE.BoxGeometry(0.44, 0.08, 0.38), dark, 0, 1.2, -0.62); // the seat
  add(new THREE.BoxGeometry(0.44, 0.34, 0.06), dark, 0, 1.4, -0.83);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.56, 6), steel, 0, 1.43, -0.15).rotation.x = -0.5;
  // the steering wheel: a rim on three spokes round a hub, turning with the front wheels
  const swG = new THREE.Group(); swG.position.set(0, 1.67, -0.28); swG.rotation.x = Math.PI / 2 - 0.5; chassis.add(swG);
  const swSpin = new THREE.Group(); swG.add(swSpin);
  add(new THREE.TorusGeometry(0.18, 0.02, 6, 20), dark, 0, 0, 0, swSpin);
  for (let k = 0; k < 3; k++) { const sp = add(new THREE.BoxGeometry(0.17, 0.018, 0.012), dark, 0, 0, 0, swSpin); sp.geometry.translate(0.085, 0, 0); sp.rotation.z = (k / 3) * Math.PI * 2 + Math.PI / 2; }
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10).rotateX(Math.PI / 2), steel, 0, 0, 0, swSpin);
  swSpin.children.forEach((c) => (c.userData.keep = true));
  // engine-bay detail: louvred side panels on the bonnet, the radiator's hoses, the alternator and an oil filter,
  // the fuel tank behind the bonnet with its cap, a seat cushion on its spring, a number plate on the bumper
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.01, 0.035, 0.32), dark, sx * 0.362, 1.08 - k * 0.07, 1.0);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8).rotateX(Math.PI / 2), dark, sx * 0.22, 0.62, 1.2);
  }
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateZ(Math.PI / 2), steel, -0.3, 0.72, 0.85);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), std('#2a5a9a', { roughness: 0.5 }), 0.3, 0.55, 0.55);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.6, 14).rotateZ(Math.PI / 2), body, 0, 1.2, -0.1);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), steel, 0.18, 1.39, -0.1);
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 8), steel, 0, 1.11, -0.62);
  add(RB(0.46, 0.07, 0.4, 0.03), std('#2a2522', { roughness: 0.8 }), 0, 1.27, -0.62);
  { const pc = document.createElement('canvas'); pc.width = 128; pc.height = 32; const pg = pc.getContext('2d'); pg.fillStyle = '#f2f0e8'; pg.fillRect(0, 0, 128, 32); pg.strokeStyle = '#222'; pg.lineWidth = 2; pg.strokeRect(1, 1, 126, 30); pg.fillStyle = '#111'; pg.font = 'bold 18px Arial'; pg.textAlign = 'center'; pg.fillText(randomPlate(), 64, 23); const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; add(new THREE.PlaneGeometry(0.34, 0.085), std('#ffffff', { map: pt, roughness: 0.5 }), 0, 0.62, 1.685); }
  // a little hinged rain cap on top of the stack, that chatters open with every puff of exhaust
  const flap = add(new THREE.CylinderGeometry(0.068, 0.068, 0.012, 10), steel, 0, 0, 0);
  flap.geometry.translate(0, 0, 0.066); flap.position.set(0.26, 2.18, 0.89); flap.userData.keep = true;
  // the tail lamps and a drawbar pin at the back, the PTO shaft's guard
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.09, 0.07, 0.03), std('#b81e1a', { emissive: '#4a0604', emissiveIntensity: 0.6 }), sx * 0.55, 0.95, -1.08);
  add(new THREE.CylinderGeometry(0.09, 0.07, 0.18, 10).rotateX(Math.PI / 2), steel, 0, 0.62, -1.08);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.85, 0.85, 0.48, 22, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std(color, { roughness: 0.45, side: THREE.DoubleSide }), sx * 0.8, 0.68, -0.55);
    add(new THREE.TorusGeometry(0.85, 0.02, 5, 22, Math.PI).rotateY(Math.PI / 2), steel, sx * 1.04, 0.68, -0.55); // (a rolled lip along its edge)
    add(new THREE.BoxGeometry(0.3, 0.04, 0.3), steel, sx * 0.38, 0.5, -0.3); // the footplates
  }
  const wheels = [], steer = [], pivots = [];
  const tyreRub = std('#1a1918', { roughness: 0.95 });
  const tyre = (r, w, x, y, z, parent = root, kind = 'rear') => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot);
    const wg = new THREE.Group(); pivot.add(wg);
    if (kind === 'road') { wg.add(wheelMesh(r, w, tyreRub, std(trolleyColor, { roughness: 0.5, metalness: 0.3 }))); }
    else {
      const G = tractorTyreGeos(r, w, kind === 'front');
      const m1 = new THREE.Mesh(G.rubber, tyreRub), m2 = new THREE.Mesh(G.steel, rim);
      m1.castShadow = m2.castShadow = true; m1.receiveShadow = true; wg.add(m1, m2);
      // (the rim faces outward: the dish is mirrored for the left side)
      if (x > 0) wg.scale.x = -1;
    }
    wheels.push({ g: wg, r });
    return pivot;
  };
  pivots.push(tyre(0.68, 0.4, -0.8, 0.68, -0.55), tyre(0.68, 0.4, 0.8, 0.68, -0.55));
  { const a = tyre(0.36, 0.17, -0.52, 0.36, 1.15, root, 'front'), b = tyre(0.36, 0.17, 0.52, 0.36, 1.15, root, 'front'); steer.push(a, b); pivots.push(a, b); }
  // cast-iron wheel weights bolted to the rear rims, and the front axle's pivot casting
  for (const sx of [-1, 1]) {
    const ww = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18).rotateZ(Math.PI / 2), std('#2a2826', { roughness: 0.7, metalness: 0.3 }));
    ww.position.set(-0.11, 0, 0); ww.castShadow = true; wheels[sx < 0 ? 0 : 1].g.add(ww);
  }
  add(new THREE.BoxGeometry(0.16, 0.12, 0.5), steel, 0, 0.5, -1.15); // the hitch
  // the working details: front ballast weights on a bumper bar, the oil-bath air cleaner's cup on the bonnet, a
  // little dashboard with two dials, a white stripe and the model badge down each side of the bonnet, the
  // three-point lift arms and top link at the back, lamps and red reflectors on the mudguards, a toolbox, steps
  const white = std('#f2efe6', { roughness: 0.5 }), black = std('#121212', { roughness: 0.5 });
  add(new THREE.BoxGeometry(0.9, 0.12, 0.12), dark, 0, 0.62, 1.62);
  for (let i = 0; i < 6; i++) add(RB(0.12, 0.42, 0.22, 0.03), dark, -0.36 + i * 0.145, 0.74, 1.76);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 10), dark, -0.22, 1.47, 1.15);
  add(new THREE.CylinderGeometry(0.09, 0.07, 0.12, 12), std('#d8dade', { metalness: 0.4, roughness: 0.4, transparent: true, opacity: 0.8 }), -0.22, 1.66, 1.15);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), steel, 0.12, 1.33, 1.25); // radiator cap
  add(RB(0.5, 0.24, 0.16, 0.03), dark, 0, 1.36, 0.0); // the dashboard
  for (const sx of [-0.12, 0.12]) { add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14).rotateX(Math.PI / 2 - 0.5), white, sx, 1.4, -0.08); add(new THREE.TorusGeometry(0.05, 0.008, 4, 14), steel, sx, 1.4, -0.085).rotation.x = -0.5; }
  const badgeT = badgeTexture(color);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.01, 0.05, 1.4), white, sx * 0.365, 1.18, 0.66);
    const bd = add(new THREE.PlaneGeometry(0.34, 0.085), std('#ffffff', { map: badgeT, roughness: 0.5 }), sx * 0.367, 1.06, 0.9); bd.rotation.y = sx * Math.PI / 2;
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12).rotateX(Math.PI / 2), lampM, sx * 0.8, 1.32, -0.12); // lamps on the mudguards
    add(new THREE.BoxGeometry(0.08, 0.05, 0.02), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.5 }), sx * 0.86, 1.2, -1.0);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.5), steel, sx * 0.3, 0.62, -1.25).rotation.x = 0.25; // lift arms
    add(new THREE.BoxGeometry(0.22, 0.03, 0.14), steel, sx * 0.42, 0.34, -0.2); // the steps up
  }
  add(new THREE.BoxGeometry(0.06, 0.06, 0.45), steel, 0, 0.98, -1.2).rotation.x = -0.35; // top link
  add(RB(0.28, 0.2, 0.42, 0.02), std('#3a3a3a', { metalness: 0.4, roughness: 0.6 }), -0.8, 1.6, -0.55); // toolbox on the mudguard
  add(new THREE.BoxGeometry(0.85, 0.08, 0.08), steel, 0, 0.36, 1.15); // the front axle
  // the rear wheels' hubs, and a lever or two by the seat
  for (const sx of [-1, 1]) { add(new THREE.CylinderGeometry(0.12, 0.12, 0.44, 10).rotateZ(Math.PI / 2), steel, sx * 0.84, 0.66, -0.55); }
  for (const [x, z, h] of [[0.26, -0.45, 0.45], [0.3, -0.62, 0.35], [-0.26, -0.5, 0.4]]) { add(new THREE.CylinderGeometry(0.012, 0.012, h, 5), steel, x, 1.1 + h / 2, z).rotation.x = 0.2; add(new THREE.SphereGeometry(0.03, 8, 6), black, x, 1.1 + h, z + 0.04); }
  if (canopy) {
    // a sun canopy on four thin posts (an older tractor's rig, sewn from tarpaulin)
    for (const [x, z] of [[-0.55, -1.0], [0.55, -1.0], [-0.55, 0.15], [0.55, 0.15]]) add(new THREE.CylinderGeometry(0.02, 0.02, 1.45, 6), dark, x, 1.9, z);
    add(RB(1.3, 0.05, 1.45, 0.02), std('#2a4a6a', { roughness: 0.9 }), 0, 2.64, -0.42);
  }
  let trol = null, len = 3.2, back = -1.4;
  if (trolley) {
    // the trolley: pivots on the hitch; its box, its wheels and its load
    trol = new THREE.Group(); trol.position.set(0, 0, -1.4); root.add(trol);
    const tm = std(trolleyColor, { roughness: 0.6, metalness: 0.25 });
    add(new THREE.BoxGeometry(0.12, 0.12, 1.0), steel, 0, 0.55, -0.5, trol); // the drawbar
    add(new THREE.BoxGeometry(2.0, 0.12, 3.0), tm, 0, 1.0, -2.5, trol);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.55, 3.0), tm, sx * 0.98, 1.33, -2.5, trol);
    for (const z of [-1.0, -4.0]) add(new THREE.BoxGeometry(2.0, 0.55, 0.06), tm, 0, 1.33, z, trol);
    for (const z of [-1.6, -2.5, -3.4]) for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.07, 0.6, 0.07), dark, sx * 1.0, 1.33, z, trol);
    for (const sx of [-1, 1]) { const w = tyre(0.48, 0.26, sx * 1.14, 0.48, -2.6, trol, 'road'); w.userData.trolley = true; add(new THREE.CylinderGeometry(0.55, 0.55, 0.3, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), std(trolleyColor, { side: THREE.DoubleSide, roughness: 0.6 }), sx * 1.14, 0.5, -2.6, trol); }
    add(new THREE.BoxGeometry(0.18, 0.08, 0.04), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), 0.7, 1.2, -4.04, trol);
    add(new THREE.BoxGeometry(0.18, 0.08, 0.04), std('#c4201c', { emissive: '#5a0806', emissiveIntensity: 0.6 }), -0.7, 1.2, -4.04, trol);
    if (load === 'hay') { add(ellipsoid(1.05, 0.7, 1.6, 14, 10), std('#d8b45a', { roughness: 1 }), 0, 1.6, -2.5, trol); add(ellipsoid(0.9, 0.4, 1.4, 12, 8), std('#c9a24a', { roughness: 1 }), 0, 2.1, -2.5, trol); }
    else if (load === 'cane') { const cane = std('#8a9a4a', { roughness: 0.8 }); for (let i = 0; i < 26; i++) add(new THREE.CylinderGeometry(0.035, 0.035, 3.2, 5).rotateX(Math.PI / 2), cane, -0.8 + (i % 9) * 0.2, 1.15 + Math.floor(i / 9) * 0.12, -2.5, trol); add(ellipsoid(0.95, 0.25, 1.5, 10, 6), std('#6a8a3a', { roughness: 0.9 }), 0, 1.5, -2.5, trol); }
    else { const brick = std('#a8452a', { roughness: 0.95 }); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) add(new THREE.BoxGeometry(0.55, 0.22, 0.85), brick, -0.62 + i * 0.41, 1.17 + j * 0.0, -1.5 - j * 0.98, trol); add(new THREE.BoxGeometry(1.8, 0.25, 2.8), brick, 0, 1.4, -2.5, trol); }
    len = 6.6; back = -5.4;
  }
  consolidate(root); // (fixed parts merged by material; the wheels, the steering wheel, the rain cap and the trolley move on their own)
  const front = 1.55, mid = (front + back) / 2;
  // the body's centre sits ahead of the seat: a vehicle frame with the seat at driverSeat
  let t = Math.random() * 10, steerNow = 0;
  return {
    kind: 'tractor', tractor: true, trolley: !!trolley, load: trolley ? load : null, root, driverSeat: new THREE.Vector3(0, 1.26, -0.62), seats: [], len, half: 1.05, wheelR: 0.68, mid,
    lamp: lampM, exhaust: new THREE.Vector3(0.26, 2.15, 0.95), wheels: pivots,
    update(dt, speed, steerA = 0, riding = false, night = 0) {
      t += dt;
      for (const w of wheels) w.g.rotation.x += (speed * dt) / w.r;
      steerNow += (steerA * 0.9 - steerNow) * (1 - Math.exp(-dt * 8));
      for (const p of steer) p.rotation.y = steerNow;
      swSpin.rotation.z = -steerNow * 2.4;
      if (trol) trol.rotation.y += (-steerA * 0.55 * Math.min(1, Math.abs(speed) / 3) - trol.rotation.y) * Math.min(1, dt * 2.5);
      lampM.emissiveIntensity = night ? 4 : 0.3;
      // the running engine: the whole sprung body trembles (hardest at idle, smoothing out on the move), and the
      // stack's cap chatters with the exhaust beat; a tractor out in the traffic is always running
      const running = riding || speed > 0.05;
      const rpm = 13 + Math.min(1, Math.abs(speed) / 6) * 20, amp = running ? (Math.abs(speed) < 0.3 ? 0.006 : 0.0028) : 0;
      chassis.position.y = Math.sin(t * rpm * 2 * Math.PI / 2) * amp;
      chassis.rotation.z = Math.sin(t * rpm * Math.PI * 0.5 + 1.3) * amp * 0.6;
      flap.rotation.x = running ? -(0.15 + Math.abs(Math.sin(t * rpm * Math.PI)) * (0.35 + Math.min(0.5, Math.abs(speed) * 0.08))) : 0;
    },
  };
}
