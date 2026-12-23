// Two more rides: a green-and-yellow auto rickshaw the boy can drive, and a wooden rowing boat at the ghat.
import * as THREE from 'three';
import { mergeGeometries, keepArrays } from './merge.js';
import { kept } from './mats.js';
import { ellipsoid, lathe } from './shapes.js';
import { ik2 } from './bicycle.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { std, paintM, M, Lights, lensGeo, plateSlot, randomPlate, sheet, loft, plan, around, faceZ, archCuts, archEdge, shell, lid, roof, band as strip, halfRound, nose, tail, sidePanel, bar, rod, pipe, pane, frame, archLip, archWell, guard } from './bodywork.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Front wheels turn with the steering, eased so they swing over smoothly rather than snapping; the angle is
// limited to what a real steering box allows (about 32°).
function steerWheels(v, steer, dt) {
  const want = Math.max(-0.56, Math.min(0.56, (steer || 0) * 1.25));
  v.steerNow = (v.steerNow ?? 0) + (want - (v.steerNow ?? 0)) * (1 - Math.exp(-dt * 9));
  for (const f of v.front ?? []) f.rotation.y = v.steerNow;
}

// ---- tyres & wheels, shared by every vehicle ----
// tyre: a lathed carcass with rounded shoulders and a bulging sidewall, two staggered rows of shallow tread
// blocks. rim: a pressed steel wheel — a rolled lip, a dished well, a raised ring with cooling slots, a domed hub
// cap and wheel nuts. Geometry is cached per size, so many wheels cost little.
const _wcache = new Map();
// (a wheel's shapes keep their arrays on this side, unlike other merged ones: a vehicle built later on merges them
// into its own again)
function tyreGeos(r, w) {
  const key = r.toFixed(3) + ':' + w.toFixed(3);
  if (_wcache.has(key)) return _wcache.get(key);
  const ri = r * 0.63; // bead seat
  const lathe2 = (pts, n) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n).rotateZ(-Math.PI / 2);
  const carcass = lathe2([[ri, -w * 0.4], [r * 0.7, -w * 0.485], [r * 0.8, -w * 0.505], [r * 0.9, -w * 0.485], [r - w * 0.1, -w * 0.41], [r - w * 0.02, -w * 0.29], [r, -w * 0.1], [r, w * 0.1], [r - w * 0.02, w * 0.29], [r - w * 0.1, w * 0.41], [r * 0.9, w * 0.485], [r * 0.8, w * 0.505], [r * 0.7, w * 0.485], [ri, w * 0.4]], 36);
  const blocks = [];
  const n = Math.max(22, Math.round(r * 72));
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
    const a = ((i + (side > 0 ? 0 : 0.5)) / n) * Math.PI * 2;
    blocks.push(new THREE.BoxGeometry(w * 0.38, r * 0.03, ((Math.PI * 2 * r) / n) * 0.76).rotateZ(-side * 0.1).translate(side * w * 0.22, r - r * 0.011, 0).rotateX(a));
  }
  const tread = mergeGeometries(blocks);
  const letters = mergeGeometries([-1, 1].map((sx) => new THREE.TorusGeometry(r * 0.8, w * 0.03, 4, 30).rotateY(Math.PI / 2).translate(sx * w * 0.49, 0, 0)));
  // (each face of the wheel dished: the same outside and in, so any wheel can go on either side)
  const face = lathe2([[ri * 1.04, w * 0.44], [ri * 1.0, w * 0.46], [ri * 0.95, w * 0.42], [ri * 0.9, w * 0.26], [ri * 0.8, w * 0.22], [ri * 0.68, w * 0.27], [ri * 0.5, w * 0.27], [ri * 0.4, w * 0.2], [ri * 0.3, w * 0.2], [0.001, w * 0.2]], 28);
  const dishes = [face, face.clone().scale(-1, 1, 1)];
  { const ix = dishes[1].index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } } // (a mirrored piece, its faces turned back out)
  const vents = [], steel = [...dishes];
  for (let k = 0; k < 10; k++) for (const sx of [-1, 1]) vents.push(new THREE.CylinderGeometry(ri * 0.075, ri * 0.075, w * 0.02, 8).scale(1, 1, 1.7).rotateZ(Math.PI / 2).translate(sx * w * 0.268, ri * 0.6, 0).rotateX((k / 10) * Math.PI * 2));
  for (let k = 0; k < 5; k++) for (const sx of [-1, 1]) { const a = (k / 5) * Math.PI * 2; steel.push(new THREE.CylinderGeometry(ri * 0.05, ri * 0.05, w * 0.1, 6).rotateZ(Math.PI / 2).translate(sx * w * 0.22, Math.cos(a) * ri * 0.33, Math.sin(a) * ri * 0.33)); }
  for (const sx of [-1, 1]) steel.push(new THREE.SphereGeometry(ri * 0.23, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-sx * Math.PI / 2).scale(0.5, 1, 1).translate(sx * w * 0.2, 0, 0));
  const out = { letters, rubberAll: mergeGeometries([carcass, tread, ...vents]), steelAll: mergeGeometries(steel) };
  for (const k in out) keepArrays(out[k]);
  _wcache.set(key, out);
  return out;
}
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
export function wheelMesh(r, w, rubber, hub, { wall = null } = {}) {
  const G = tyreGeos(r, w);
  const g = new THREE.Group();
  const rub = std('#1b1a19', { roughness: 0.93 }); // (every tyre in the valley is the same rubber)
  if (!rub.userData.tread) { rub.userData.tread = true; rub.bumpMap = treadTexture(); rub.bumpScale = 1.4; rub.needsUpdate = true; }
  const mesh = (geo, m, shadow = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = shadow; o.receiveShadow = true; g.add(o); return o; };
  // two meshes per wheel: the tread and the dark cooling slots with the rubber; the nuts and hub cap with the steel
  mesh(G.rubberAll, rub);
  mesh(G.steelAll, hub ?? RIM());
  if (wall) mesh(G.letters, std(wall, { roughness: 0.6 }), false);
  return g;
}
const RIM = () => std('#aeb2b4', { metalness: 0.55, roughness: 0.36 });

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
const NEEDLE = new THREE.MeshBasicMaterial({ color: '#ff3a22' });
export function makeGauge(r, max = 120, { labels = null, caption = 'km/h' } = {}) {
  const g = new THREE.Group();
  const tex = gaugeTexture(max, labels, caption);
  const F = (tex.userData.faces ??= [0.12, 1.0].map((k) => new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: k, roughness: 0.45 }))); // (by day, and lit up at night)
  const dial = new THREE.Mesh(new THREE.CircleGeometry(r, 24), F[0]);
  g.add(dial);
  g.add(new THREE.Mesh(mergeGeometries([new THREE.TorusGeometry(r, r * 0.07, 5, 24), new THREE.CircleGeometry(r * 0.13, 12).translate(0, 0, 0.003)]), M.chrome)); // the bezel and the needle's boss
  const needle = new THREE.Mesh(new THREE.BoxGeometry(r * 0.07, r * 0.86, 0.001).translate(0, r * 0.33, 0), NEEDLE);
  needle.position.z = 0.002;
  g.add(needle);
  let shown = 0;
  g.userData = { lit(on) { dial.material = F[on ? 1 : 0]; }, set(v) { shown += (Math.min(max, Math.max(0, v)) - shown) * 0.2; needle.rotation.z = ((225 - 270 * (shown / max) - 90) * Math.PI) / 180; } };
  g.userData.set(0);
  return g;
}
// Merge the direct mesh children of one group by material (things flagged keep, and sub-groups, are left alone).
// kind: what is being built; every one of a kind has the same pieces, whatever its colour, so the merged shapes are
// made once and shared by them all (the number plates are not: each has its own number).
const MERGED = new Map();
export function consolidateFlat(group, kind = null) {
  const buckets = new Map();
  for (const c of group.children) {
    if (!c.isMesh || c.userData.keep || c.children.length) continue;
    if (!buckets.has(c.material)) buckets.set(c.material, []);
    buckets.get(c.material).push(c);
  }
  let i = 0;
  for (const [m, list] of buckets) {
    i++;
    const key = kind && !m.userData.plates ? `${kind}:${i}:${list.length}:${list.reduce((n, c) => n + c.geometry.attributes.position.count, 0)}` : null;
    let geo = key && MERGED.get(key);
    if (!geo) {
      geo = mergeGeometries(list.map((c) => {
        c.updateMatrix();
        const gg = c.geometry.clone().applyMatrix4(c.matrix), n = gg.attributes.position.count;
        if (!gg.index) gg.setIndex(Array.from({ length: n }, (_, k) => k)); // (shared vertices stay shared)
        for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
        if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
        return gg;
      }));
      geo.computeBoundingSphere();
      if (key) { keepArrays(geo).userData.shared = true; MERGED.set(key, geo); } // (shared: consolidate() mustn't fold it into something else)
    }
    const merged = new THREE.Mesh(geo, m);
    merged.castShadow = !m.transparent; merged.receiveShadow = true; // (glass throws no shadow)
    for (const c of list) group.remove(c);
    group.add(merged);
  }
}
// rounded boxes: each size made once, then handed out as copies (dozens of vehicles share the same panels,
// and making one is slow); copies, so a caller can still move or bend its own
const RBS = new Map();
export const dropBoxCache = () => RBS.clear(); // (once the world is built)
export const RB = (w, h, d, r = 0.06, seg = 3) => {
  // no more facets than the eye can find: a switch or a rail needs no rounding, a small part very little
  const lo = Math.min(w, h, d);
  if (lo < 0.022) return new THREE.BoxGeometry(w, h, d);
  if (lo < 0.075) seg = 1; else if (Math.max(w, h, d) < 0.7) seg = Math.min(seg, 2);
  const key = `${w},${h},${d},${r},${seg}`;
  let g = RBS.get(key);
  if (!g) { if (RBS.size > 2000) RBS.clear(); RBS.set(key, (g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)))); }
  return new THREE.BufferGeometry().copy(g);
};
export { randomPlate };
const PL = (yellow) => plateSlot(yellow);
export const AUTO = {
  saddle: V(0, 0.76, 0.3), bar: V(0, 1.03, 0.78), stack: V(0.42, 0.3, -1.1),
};
export class AutoRickshaw {
  constructor({ body = '#1f7a44', top = '#f0c419' } = {}) {
    this.kind = 'auto';
    this.L = AUTO;
    const green = paintM(body, { dust: 0.7 }), yellow = paintM(top, { dust: 0.35 }), { black, chrome, glass, rubber } = M;
    const canvas = std('#1f1e1d', { roughness: 0.95, side: THREE.DoubleSide }), seat = std('#4a2a20', { roughness: 0.5 }), seam = std('#c9a878', { roughness: 0.7 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x = 0, y = 0, z = 0, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; p.add(o); return o; };
    const L = (this.lights = new Lights());
    // chassis & floor
    add(RB(1.16, 0.08, 1.9, 0.03), black, 0, 0.33, -0.18);
    add(new THREE.BoxGeometry(1.22, 0.02, 1.5), black, 0, 0.385, 0.05);
    for (let i = 0; i < 8; i++) add(new THREE.BoxGeometry(1.0, 0.008, 0.024), rubber, 0, 0.398, -0.2 + i * 0.07);
    // ---- the tub round the passengers: one hollow curved panel, open in front, cut away over the back wheels
    const arches = [[-0.65, 0.25, 0.3]], P = plan({ w: 0.69, zf: 0.06, zb: -1.2, rf: 0.05, rb: 0.16, bowB: 0.03, cuts: archCuts(arches), step: 0.3 }), edge = archEdge(0.33, arches), A = around(P), K = (x) => faceZ(P, x, false);
    const U = tail(P, 0.005);
    add(shell(U, edge, 0.86, { t: 0.03, tuck: 0.02, bulge: 0.012, rows: 6, loop: false }), green);
    add(strip(U, [[-0.034, 0.855], [-0.034, 0.885], [0.006, 0.892], [0.018, 0.876], [0.018, 0.835], [0.002, 0.826]].reverse()), yellow); // the belt line, rolled over the top edge
    for (const s of [-1, 1]) {
      add(archLip(s * 0.688, -0.65, 0.25, 0.3, 0.014), green); add(archWell(s * 0.59, -0.65, 0.25, 0.295, 0.2), M.dark);
      add(new THREE.PlaneGeometry(0.17, 0.2), M.dark, s * 0.6, 0.15, -0.965);
      add(bar([s * 0.665, 0.385, 0.04], [s * 0.53, 0.385, 0.72], 0.13, 0.05), green); // the door sill, running in to the nose
      add(bar([s * 0.69, 0.452, 0.04], [s * 0.555, 0.452, 0.72], 0.014, 0.06), chrome);
      // pillars, the grab rail and a strap
      add(rod([s * 0.665, 0.87, -1.12], [s * 0.665, 1.6, -1.1], 0.02, 8), black); add(rod([s * 0.665, 0.4, 0.03], [s * 0.665, 1.6, 0.0], 0.02, 8), black);
      add(pipe([[s * 0.655, 0.89, -0.1], [s * 0.655, 1.06, -0.12], [s * 0.655, 1.06, -0.95], [s * 0.655, 0.89, -1.0]], 0.013, 6, 18), chrome);
    }
    // ---- the nose: a curved cowl open to the driver behind, tapering to the lamp, its top the dash shelf
    const N = plan({ w: (z) => 0.56 - 0.08 * Math.max(0, z - 0.6), zf: 1.2, zb: 0.55, rf: 0.34, rb: 0.02, bowF: 0.05, step: 0.2, corner: 8 }), NA = nose(N, 0.62), F = (x) => faceZ(N, x);
    const lip = (p) => 0.36 + 0.17 * Math.max(0, (p.z - 0.72) / 0.5) ** 1.5; // (its lower edge lifts clear of the front wheel)
    add(shell(NA, lip, 0.99, { t: 0.025, round: 0.0, tuck: 0.05, bulge: 0.02, rows: 7, loop: false }), green);
    add(strip(NA, [[-0.03, 0.99], [0.012, 0.985], [0.02, 1.0], [0.012, 1.018], [-0.03, 1.02]]), yellow);
    add(lid(N, 1.012, { from: 0.72, inset: 0.0, crown: 0.02, rows: 3 }), yellow);
    add(bar([0, 0.62, F(0) + 0.006], [0, 0.99, F(0) + 0.004], 0.05, 0.02, [0, 0, 1]), green); // a crease down the middle
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.13, 0.012, 0.012).rotateY(s * 0.35), black, s * 0.24, 0.615 + i * 0.03, F(0.24) + 0.012); // cooling slots
    add(new THREE.CylinderGeometry(0.112, 0.12, 0.09, 24).rotateX(Math.PI / 2), green, 0, 0.82, F(0) + 0.01);
    add(new THREE.TorusGeometry(0.103, 0.016, 8, 24), chrome, 0, 0.82, F(0) + 0.055);
    L.add('head', lensGeo(0.098, 0.35), 0, 0.82, F(0) + 0.045);
    for (const s of [-1, 1]) { L.add(s > 0 ? 'l' : 'r', lensGeo(0.036, 0.5), s * 0.33, 0.9, F(0.33) + 0.008); add(new THREE.TorusGeometry(0.038, 0.007, 6, 14), chrome, s * 0.33, 0.9, F(0.33) + 0.01); }
    // ---- the windscreen: curved glass in a painted frame leaning back up to the roof, one wiper
    { const n = [0, 0, 1], b = 0.5, y0 = 1.02, y1 = 1.56, z0 = 0.93, z1 = 0.79, c = [[-b, y0, z0], [b, y0, z0], [b + 0.05, y1, z1], [-b - 0.05, y1, z1]];
      add(pane(...c, 0.06, n), glass); add(frame([c[0], [0, y0, z0 + 0.06], c[1], c[2], [0, y1, z1 + 0.06], c[3]], 0.04, n), black);
      add(rod([0.02, 1.5, z1 + 0.085], [-0.2, 1.16, z0 + 0.03], 0.007), black); add(bar([-0.08, 1.4, z1 + 0.1], [-0.26, 1.06, z0 + 0.055], 0.01, 0.024, n), rubber); }
    // ---- the hood: a yellow top rounding over, black canvas below its edge and round the back with a window in
    // it, the side curtains rolled up and strapped
    const H = plan({ w: 0.72, zf: 0.98, zb: -1.25, rf: 0.2, rb: 0.2, bowF: 0.05, step: 0.5, corner: 5 });
    add(roof(H, 1.6, 0.13, 0.05, 4), yellow);
    add(strip(around(H), [[-0.03, 1.5], [0.004, 1.505], [0.008, 1.56], [0.014, 1.61], [0.0, 1.62]], { loop: true }), canvas);
    add(lid(H, 1.585, { inset: 0.01, crown: 0.05, rows: 2 }), std('#a88f66', { roughness: 0.95, side: THREE.DoubleSide }));
    { const R = plan({ w: 0.7, zf: 0, zb: -1.23, rf: 0.05, rb: 0.17, step: 0.3 }), T = tail(R, -0.86);
      add(shell(T, 0.88, 1.52, { rows: 4, loop: false, tuck: -0.015 }), canvas);
      add(new THREE.PlaneGeometry(0.66, 0.24).rotateY(Math.PI), glass, 0, 1.26, -1.25); add(frame([[-0.33, 1.14, -1.242], [0.33, 1.14, -1.242], [0.33, 1.38, -1.242], [-0.33, 1.38, -1.242]], 0.024, [0, 0, 1]), black); }
    for (const s of [-1, 1]) { add(rod([s * 0.7, 1.475, 0.05], [s * 0.7, 1.475, -0.84], 0.036, 8), canvas); for (const z of [-0.15, -0.62]) add(new THREE.TorusGeometry(0.039, 0.007, 4, 10), seam, s * 0.7, 1.475, z); }
    // ---- seats with piped edges: the driver's perch on its box, the passengers' bench across the tub
    add(RB(0.44, 0.1, 0.36, 0.04), seat, 0, 0.73, 0.3); add(RB(0.36, 0.3, 0.3, 0.04), black, 0, 0.53, 0.28);
    add(RB(0.42, 0.24, 0.06, 0.03), seat, 0, 0.92, 0.1); for (const s of [-1, 1]) add(rod([s * 0.15, 0.68, 0.12], [s * 0.15, 0.86, 0.09], 0.011), chrome);
    add(RB(1.24, 0.2, 0.46, 0.05), black, 0, 0.47, -0.78);
    add(RB(1.24, 0.11, 0.5, 0.045), seat, 0, 0.6, -0.76); add(RB(1.22, 0.5, 0.09, 0.04), seat, 0, 0.93, -1.08).rotation.x = -0.1;
    for (const x of [-0.42, -0.21, 0, 0.21, 0.42]) { add(new THREE.BoxGeometry(0.008, 0.48, 0.092), seam, x, 0.93, -1.078).rotation.x = -0.1; add(new THREE.BoxGeometry(0.008, 0.112, 0.48), seam, x, 0.6, -0.76); }
    add(RB(1.24, 0.03, 0.03, 0.012), chrome, 0, 1.18, -1.1);
    // the dashboard: a working speedometer in its hood, a key, two switches, a small framed picture and garland
    add(RB(0.52, 0.12, 0.1, 0.04), black, 0, 0.955, 0.8);
    this.speedo = makeGauge(0.045, 80); this.speedo.position.set(0.0, 1.075, 0.795); this.speedo.rotation.set(0.35, Math.PI, 0); g.add(this.speedo); this.speedo.traverse((n) => { n.userData.keep = true; });
    add(new THREE.CylinderGeometry(0.054, 0.05, 0.06, 18).rotateX(Math.PI / 2 - 0.35), black, 0, 1.068, 0.832);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 8).rotateX(Math.PI / 2), chrome, 0.12, 0.965, 0.745); for (const x of [-0.12, -0.17]) add(RB(0.024, 0.036, 0.02, 0.006), chrome, x, 0.965, 0.745);
    add(RB(0.09, 0.11, 0.012, 0.004), chrome, 0.26, 1.09, 0.88).rotation.x = -0.25;
    add(new THREE.TorusGeometry(0.065, 0.013, 5, 16), std('#f2a41a', { roughness: 0.9 }), 0.26, 1.09, 0.872).rotation.x = -0.25;
    // engine & exhaust under the bench; the back: lamps, bumper bar, plate, the engine's louvred lid
    add(RB(0.52, 0.26, 0.45, 0.05), M.steel, 0.1, 0.27, -0.85);
    add(rod([AUTO.stack.x, AUTO.stack.y, -0.7], [AUTO.stack.x, AUTO.stack.y, -1.2], 0.03, 10), M.steel);
    { const z = K(0); add(RB(0.7, 0.26, 0.012, 0.005), green, 0, 0.68, z - 0.012); for (let i = 0; i < 4; i++) add(RB(0.24, 0.014, 0.014, 0.005), black, 0, 0.62 + i * 0.04, z - 0.022); add(RB(0.1, 0.02, 0.025, 0.008), chrome, 0, 0.785, z - 0.022);
      for (const s of [-1, 1]) { add(RB(0.1, 0.24, 0.03, 0.02), black, s * 0.5, 0.66, K(0.5) - 0.006); L.add('tail', lensGeo(0.038, 0.35).rotateY(Math.PI), s * 0.5, 0.735, K(0.5) - 0.02); L.add(s > 0 ? 'l' : 'r', lensGeo(0.034, 0.35).rotateY(Math.PI), s * 0.5, 0.655, K(0.5) - 0.02); L.add('rev', lensGeo(0.028, 0.35).rotateY(Math.PI), s * 0.5, 0.585, K(0.5) - 0.02); }
      add(strip(tail(P, -1.02), halfRound(0.42, 0.06, 0.05)), black);
      const NP = PL(true); add(NP.geo(0.4, 0.1, true), NP.material, 0, 0.515, z - 0.012); add(NP.geo(0.34, 0.085), NP.material, 0, 0.55, F(0) + 0.012); }
    // ---- wheels; the front one under its own mudguard on the steering fork, with the handlebar, mirrors and horn
    this.wheels = [];
    for (const sx of [-1, 1]) { const w = wheelMesh(0.24, 0.12); w.position.set(sx * 0.605, 0.24, -0.65); g.add(w); this.wheels.push(w); }
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.9, 0.98);
    g.add(this.fork);
    const fw = wheelMesh(0.24, 0.11);
    fw.position.set(0, 0.24 - 0.9, 0.12);
    this.fork.add(fw);
    this.wheels.push(fw);
    add(guard(0.262, 0.16, 0.12, Math.PI * 0.86, { lip: 0.05 }), yellow, 0, 0.24 - 0.9, 0.12, this.fork);
    const by = AUTO.bar.y - 0.9, bz = AUTO.bar.z - 0.98;
    add(mergeGeometries([
      ...[-1, 1].map((s) => rod([s * 0.075, 0.24 - 0.9, 0.12], [s * 0.06, -0.36, 0.04], 0.018, 8)), rod([0, -0.38, 0.045], [0, by - 0.02, bz + 0.02], 0.025, 8),
      pipe([[-0.33, by, bz], [-0.16, by, bz + 0.005], [-0.06, by - 0.03, bz + 0.03], [0.06, by - 0.03, bz + 0.03], [0.16, by, bz + 0.005], [0.33, by, bz]], 0.014, 7, 20),
    ]), M.steel, 0, 0, 0, this.fork);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.021, 0.021, 0.13, 10).rotateZ(Math.PI / 2), rubber, s * 0.27, by, bz, this.fork);
      add(rod([s * 0.18, by - 0.012, bz + 0.05], [s * 0.32, by - 0.01, bz + 0.055], 0.006, 5), chrome, 0, 0, 0, this.fork); // the levers
      add(rod([s * 0.47, 1.03, 0.9], [s * 0.6, 1.13, 0.86], 0.008), black);
      add(new THREE.CylinderGeometry(0.075, 0.06, 0.025, 18).rotateX(Math.PI / 2), black, s * 0.64, 1.17, 0.865); add(new THREE.CircleGeometry(0.066, 18).rotateY(Math.PI), M.mirror, s * 0.64, 1.17, 0.851);
    }
    add(new THREE.SphereGeometry(0.045, 10, 8), black, 0.36, by + 0.055, bz + 0.03, this.fork);
    add(lathe([[0.012, 0], [0.016, 0.07], [0.028, 0.11], [0.05, 0.13]], 14).rotateX(Math.PI / 2), std('#c8a04a', { metalness: 0.85, roughness: 0.28, side: THREE.DoubleSide }), 0.36, by + 0.055, bz + 0.06, this.fork);
    L.build(g, 'auto');
    consolidateFlat(g, 'auto'); consolidateFlat(this.fork, 'autoF');
    this.exhaust = V(AUTO.stack.x, AUTO.stack.y, -1.22);
    void A;
  }
  foot(side, out) { return out.set(side * 0.13, 0.46, 0.7); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.24;
    this.steerNow = (this.steerNow ?? 0.3) + ((riding ? steer * 1.2 : 0.3) - (this.steerNow ?? 0.3)) * (1 - Math.exp(-dt * 10));
    this.fork.rotation.y = this.steerNow;
    this.lights.update(dt, speed, riding ? steer : 0, riding, night, riding && this.brake);
    this.speedo.userData.lit(night); this.speedo.userData.set(Math.abs(speed) * 3.6);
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
    const paint = paintM(color, { dust: 0.35 }), { black, chrome, rubber } = M, cream = std('#d8d0ba', { roughness: 0.4 }), seat = std('#4a2c1e', { roughness: 0.5 }), piping = std('#e8dcc0', { roughness: 0.7 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    const add = (geo, m, x = 0, y = 0, z = 0, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
    const L = (this.lights = new Lights()), H = (this.headL = new Lights());
    // ---- the back: a slim spine under the seat, swelling into a rounded cowl on each side that stops short of the
    // ground so the wheel shows below, and a tail that carries the lamp and the plate
    add(loft([[-0.93, 0.5, 0.05, 0.06, 2.4], [-0.86, 0.5, 0.105, 0.13, 2.6], [-0.55, 0.51, 0.13, 0.15, 2.8], [-0.2, 0.47, 0.12, 0.17, 2.8], [-0.1, 0.42, 0.09, 0.16, 2.8]], 20), paint);
    for (const s of [-1, 1]) {
      add(loft([[-0.86, 0.4, 0.02, 0.05, 2.2], [-0.78, 0.395, 0.075, 0.12, 2.3], [-0.52, 0.38, 0.115, 0.165, 2.5], [-0.28, 0.36, 0.1, 0.14, 2.4], [-0.13, 0.34, 0.02, 0.05, 2.2]], 20, { x: s * 0.155 }), paint);
      add(pipe([[s * 0.232, 0.45, -0.8], [s * 0.281, 0.46, -0.55], [s * 0.262, 0.43, -0.3], [s * 0.2, 0.39, -0.15]], 0.006, 5), chrome); // a bright line along each cowl
      for (let i = 0; i < 4; i++) add(bar([s * (0.262 - i * 0.003), 0.31, -0.36 - i * 0.04], [s * (0.27 - i * 0.003), 0.38, -0.36 - i * 0.04], 0.012, 0.012), black); // cooling slots
      add(pipe([[s * 0.2, 0.26, -0.13], [s * 0.3, 0.3, -0.24], [s * 0.31, 0.33, -0.5], [s * 0.26, 0.31, -0.72]], 0.01, 6), chrome); // the crash guard
      add(rod([s * 0.16, 0.3, -0.3], [s * 0.29, 0.3, -0.33], 0.014), rubber); // the pillion's peg
    }
    // ---- the floorboard with its rubber strips, running up into the leg shield: one curved sheet, its edges
    // drawn back round the knees and bound in chrome
    add(RB(0.36, 0.05, 0.5, 0.02), paint, 0, 0.255, 0.12);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.022, 0.012, 0.44), rubber, i * 0.065, 0.285, 0.12);
    const SH = [[0.27, 0.26, 0.19], [0.33, 0.35, 0.2], [0.42, 0.43, 0.225], [0.55, 0.485, 0.245], [0.7, 0.505, 0.25], [0.85, 0.5, 0.225], [0.94, 0.49, 0.14]], sh = (t, u) => { const k = Math.min(5.999, t * 6), i = Math.floor(k), f = k - i, [y0, z0, w0] = SH[i], [y1, z1, w1] = SH[i + 1], w = w0 + (w1 - w0) * f; return [u * w, y0 + (y1 - y0) * f, z0 + (z1 - z0) * f - 0.13 * u * u * Math.min(1, 0.3 + t * 1.3)]; };
    add(sheet(16, 12, (i, j) => sh(j / 12, (1 - i / 8))), paint); add(sheet(16, 12, (i, j) => { const p = sh(j / 12, 1 - i / 8); p[2] -= 0.012; return p; }, { flip: true }), paint);
    add(pipe([...[0.05, 0.25, 0.5, 0.75, 0.95].map((t) => sh(t, 1)), sh(1, 0.5), sh(1, -0.5), ...[0.95, 0.75, 0.5, 0.25, 0.05].map((t) => sh(t, -1))], 0.009, 6, 50), chrome);
    add(RB(0.3, 0.2, 0.09, 0.035), paint, 0, 0.62, 0.4); add(RB(0.26, 0.012, 0.012, 0.004), black, 0, 0.68, 0.353); add(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 8).rotateX(Math.PI / 2), chrome, 0, 0.64, 0.352); // the glovebox and its lock
    // the horn's grille on the shield, and a little crest above it
    add(new THREE.CylinderGeometry(0.052, 0.055, 0.03, 18).rotateX(Math.PI / 2), chrome, 0, 0.66, 0.512); for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.075 - Math.abs(i) * 0.012, 0.006, 0.01), black, 0, 0.66 + i * 0.015, 0.527);
    // ---- the seat: one long saddle with a dip for the rider, piped along its edge; grab rail, rear rack
    add(loft([[-0.62, 0.705, 0.07, 0.025, 2.4], [-0.57, 0.71, 0.125, 0.048, 2.8], [-0.4, 0.712, 0.135, 0.052, 3], [-0.25, 0.7, 0.125, 0.046, 3], [-0.1, 0.692, 0.1, 0.042, 2.8], [-0.03, 0.685, 0.05, 0.022, 2.4]], 18), seat);
    add(loft([[-0.62, 0.675, 0.075, 0.012, 3], [-0.4, 0.675, 0.138, 0.012, 3], [-0.1, 0.665, 0.104, 0.012, 3], [-0.03, 0.665, 0.05, 0.01, 3]], 16), piping);
    add(pipe([[0.13, 0.67, -0.45], [0.15, 0.73, -0.62], [0.09, 0.76, -0.72], [-0.09, 0.76, -0.72], [-0.15, 0.73, -0.62], [-0.13, 0.67, -0.45]], 0.01, 6), chrome);
    for (const x of [-0.08, 0, 0.08]) add(rod([x, 0.665, -0.6], [x, 0.655, -0.9], 0.007), chrome); for (const z of [-0.68, -0.8, -0.9]) add(rod([-0.09, 0.66, z], [0.09, 0.66, z], 0.007), chrome);
    // the tail: lamp in its bezel, winkers, plate, a short bright silencer
    add(new THREE.TorusGeometry(0.046, 0.009, 6, 18), chrome, 0, 0.55, -0.925); L.add('tail', lensGeo(0.043, 0.5).rotateY(Math.PI), 0, 0.55, -0.92);
    for (const s of [-1, 1]) L.add(s > 0 ? 'l' : 'r', ellipsoid(0.028, 0.024, 0.03, 10, 6), s * 0.13, 0.55, -0.86);
    const N = PL(false); add(N.geo(0.2, 0.06, true), N.material, 0, 0.445, -0.915); add(RB(0.21, 0.07, 0.01, 0.004), black, 0, 0.445, -0.906);
    add(rod([0.12, 0.2, -0.42], [0.13, 0.2, -0.86], 0.036, 12), chrome); add(rod([0.13, 0.2, -0.86], [0.13, 0.2, -0.89], 0.018, 10), black);
    add(guard(0.225, 0.13, Math.PI * 0.28, Math.PI * 0.98, { lip: 0.03 }), black, 0, 0.2, -0.55);
    add(rod([0.24, 0.33, -0.16], [0.27, 0.42, -0.24], 0.008), chrome); // the kick-start
    // ---- steering: a fork leg, a deep round mudguard with a crest on it, the headset with its lamp, bars, mirrors
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.5, 0.5);
    g.add(this.fork);
    const f = this.fork;
    add(rod([0, 0.47, -0.045], [0, -0.05, 0.0], 0.04, 12), paint, 0, 0, 0, f);
    add(pipe([[0, -0.03, 0.0], [0.05, -0.12, 0.05], [0.075, -0.3, 0.12]], 0.018, 8), M.steel, 0, 0, 0, f);
    add(guard(0.222, 0.17, -0.12, Math.PI * 0.92, { lip: 0.085, crown: 0.03, n: 20 }), paint, 0, 0.2 - 0.5, 0.12, f);
    add(loft([[0.3, -0.03, 0.006, 0.01, 2], [0.24, -0.035, 0.012, 0.022, 2], [0.12, -0.04, 0.014, 0.02, 2]].reverse(), 10), chrome, 0, 0, 0, f);
    add(loft([[-0.13, 0.49, 0.07, 0.045, 2.5], [-0.06, 0.495, 0.1, 0.07, 2.4], [0.04, 0.485, 0.105, 0.092, 2.2], [0.09, 0.475, 0.09, 0.088, 2]], 20), paint, 0, 0, 0, f);
    add(new THREE.TorusGeometry(0.083, 0.012, 8, 24), chrome, 0, 0.475, 0.092, f);
    H.add('head', lensGeo(0.08, 0.35), 0, 0.475, 0.086);
    this.speedo = makeGauge(0.032, 100); this.speedo.position.set(0, 0.572, -0.055); this.speedo.rotation.set(-Math.PI / 2 - 0.45, 0, Math.PI, 'YXZ'); this.speedo.rotation.set(-1.0, Math.PI, 0, 'YXZ'); f.add(this.speedo); this.speedo.traverse((n) => { n.userData.keep = true; });
    for (const s of [-1, 1]) {
      add(loft([[-0.09, 0.5, 0.02, 0.02, 2.3], [-0.06, 0.5, 0.075, 0.034, 2.6], [-0.03, 0.5, 0.02, 0.02, 2.3]], 12, { x: s * 0.13, sub: 2 }), paint, 0, 0, 0, f);
      add(rod([s * 0.14, 0.5, -0.06], [s * 0.35, 0.5, -0.07], 0.012, 8), chrome, 0, 0, 0, f);
      add(rod([s * 0.235, 0.5, -0.065], [s * 0.345, 0.5, -0.07], 0.019, 10), rubber, 0, 0, 0, f);
      add(rod([s * 0.19, 0.49, -0.02], [s * 0.33, 0.49, -0.015], 0.006, 5), chrome, 0, 0, 0, f);
      add(pipe([[s * 0.17, 0.52, -0.05], [s * 0.21, 0.62, -0.05], [s * 0.25, 0.7, -0.06]], 0.006, 5), chrome, 0, 0, 0, f);
      add(new THREE.CylinderGeometry(0.05, 0.036, 0.022, 18).rotateX(Math.PI / 2), chrome, s * 0.255, 0.73, -0.052, f); add(new THREE.CircleGeometry(0.044, 18).rotateY(Math.PI), M.mirror, s * 0.255, 0.73, -0.0645, f);
      H.add(s > 0 ? 'l' : 'r', ellipsoid(0.026, 0.024, 0.032, 10, 6), s * 0.13, 0.47, 0.045);
    }
    this.wheels = [];
    const fw = wheelMesh(0.2, 0.095, null, cream, { wall: '#d8d2c0' });
    fw.position.set(0, 0.2 - 0.5, 0.12);
    f.add(fw);
    const rw = wheelMesh(0.2, 0.095, null, cream, { wall: '#d8d2c0' });
    rw.position.set(0, 0.2, -0.55);
    g.add(rw);
    this.wheels.push(fw, rw);
    this.stand = add(mergeGeometries([rod([0.1, 0.24, -0.08], [0.2, 0.012, -0.02], 0.011), rod([0.17, 0.012, -0.02], [0.24, 0.012, -0.02], 0.012)]), M.steel);
    this.stand.userData.keep = true;
    L.build(g, 'scooter'); H.build(f, 'scooterF');
    consolidateFlat(g, 'scooter'); consolidateFlat(f, 'scooterF');
    this.exhaust = V(0.13, 0.2, -0.9);
  }
  foot(side, out) { return out.set(side * 0.1, 0.32, 0.16); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.2;
    this.fork.rotation.y = riding ? steer : 0.4;
    this.stand.visible = !riding;
    const b = riding && this.brake;
    this.lights.update(dt, speed, riding ? steer : 0, riding, night, b); this.headL.update(dt, speed, riding ? steer : 0, riding, night, b);
    this.speedo.userData.lit(night); this.speedo.userData.set(Math.abs(speed) * 3.6);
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
    const paint = paintM(color), { chrome, black, glass, rubber } = M;
    const plastic = std('#1f1d1c', { roughness: 0.72 }), trim = std('#3c3733', { roughness: 0.85 });
    const fabric = std('#8c7b66', { roughness: 0.97 }), fabric2 = std('#5f5347', { roughness: 0.97 }), carpet = std('#23201e', { roughness: 1 }), liner = std('#d6cfbf', { roughness: 0.96 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.x = 0.33; // right-hand drive: the body is offset so the driver's seat is at the origin
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x = 0, y = 0, z = 0, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; p.add(o); return o; };
    const L = (this.lights = new Lights());
    // ---- the shell: one curved skin round the whole car, its lower edge cut away over the wheels, its waist
    // sloping down along the bonnet and the boot and rounding over into them. The cabin between is hollow.
    const HW = 0.775, R = 0.355, arches = [[1.02, 0.29, R], [-1.02, 0.29, R]], COWL = 0.74, BOOT = -1.2;
    const waist = (p) => (p.z > COWL ? 0.86 - 0.16 * ((p.z - COWL) / 0.9) ** 1.5 : p.z < BOOT ? 0.87 - 0.05 * Math.min(1, (BOOT - p.z) / 0.4) : 0.87 - 0.01 * (p.z - BOOT) / 1.94);
    const P = plan({ w: (z) => HW - 0.05 * Math.max(0, (z - 0.9) / 0.7) ** 2 - 0.05 * Math.max(0, (-z - 0.9) / 0.7) ** 2, zf: 1.6, zb: -1.58, rf: 0.24, rb: 0.24, bowF: 0.06, bowB: 0.05, cuts: [...archCuts(arches), COWL, BOOT, -0.16], step: 0.25 });
    const sill = archEdge(0.27, arches);
    add(shell(around(P), sill, waist, { round: 0.09, tuck: 0.03, bulge: 0.018, rows: 9 }), paint);
    add(lid(P, waist, { from: COWL, inset: 0.09, crown: 0.045, rows: 5 }), paint); // the bonnet
    add(lid(P, waist, { to: BOOT, inset: 0.09, crown: 0.03, rows: 4 }), paint); // the boot
    // the raised pressing down the bonnet, its shut line, the vents in front of the windscreen
    for (const sx of [-1, 1]) {
      add(bar([sx * 0.22, 0.899, 0.8], [sx * 0.17, 0.745, 1.5], 0.012, 0.022, [0, 1, 0]), paint);
      add(mergeGeometries([[0.78, 1.0], [1.0, 1.25], [1.25, 1.47]].map(([a, b]) => { const y = (z) => waist({ z }) + 0.0155, x = (z) => sx * (0.655 - 0.05 * Math.max(0, (z - 0.9) / 0.7) ** 2); return bar([x(a), y(a), a], [x(b), y(b), b], 0.006, 0.006, [0, 1, 0]); })), black);
      for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.1, 0.006, 0.012), black, sx * (0.16 + i * 0.12), 0.905 - i * 0.004, 0.79);
    }
    // wheel arches: a rolled lip and a dark well
    for (const [z, y, r] of arches) for (const sx of [-1, 1]) {
      add(archLip(sx * (Math.abs(z) > 0 ? HW - 0.012 : 0), z, y, r + 0.004, 0.012), paint);
      add(archWell(sx * 0.6, z, y, r, 0.32), M.dark);
      add(new THREE.PlaneGeometry(0.17, 0.15), M.dark, sx * 0.66, 0.24, z - 0.36); // mudflap
    }
    add(new THREE.BoxGeometry(1.3, 0.04, 2.95), M.dark, 0, 0.3, 0); // the underside
    add(RB(1.24, 0.19, 1.3, 0.05), M.dark, 0, 0.215, -0.12); // (the exhaust and drive shaft's tunnel, and where the passengers' feet go)
    add(new THREE.BoxGeometry(1.4, 0.03, 1.94), carpet, 0, 0.375, -0.2);
    add(RB(0.16, 0.1, 1.5, 0.04), carpet, 0, 0.42, -0.2); // the transmission tunnel
    // ---- the glasshouse: raked pillars from the waist up to a crowned roof, curved glass between them in
    // black rubber seals
    const y0 = 0.865, y1 = 1.425, A0 = [0.7, y0, 0.78], A1 = [0.565, y1, 0.36], C0 = [0.69, y0, -1.24], C1 = [0.565, y1, -0.98], B0 = [0.715, y0, -0.13], B1 = [0.58, y1, -0.17];
    const mx = ([x, y, z], s) => [s * x, y, z];
    const RP = plan({ w: 0.6, zf: 0.42, zb: -1.04, rf: 0.14, rb: 0.16, bowF: 0.03, bowB: 0.03, corner: 4 });
    add(roof(RP, 1.42, 0.06, 0.035, 4), paint);
    add(new THREE.BoxGeometry(1.1, 0.012, 1.34), liner, 0, 1.422, -0.3); // headlining
    add(strip(around(RP), [[-0.05, 1.405], [0.004, 1.41], [0.012, 1.422], [0.0, 1.434]], { loop: true }), chrome); // rain gutter
    for (const s of [-1, 1]) {
      const a0 = mx(A0, s), a1 = mx(A1, s), b0 = mx(B0, s), b1 = mx(B1, s), c0 = mx(C0, s), c1 = mx(C1, s), o = [s, 0.25, 0];
      add(bar(a0, a1, 0.055, 0.04, o), paint); add(bar(b0, b1, 0.07, 0.035, o), paint); add(bar(c0, c1, 0.12, 0.045, o), paint);
      add(pane(s > 0 ? b0 : a0, s > 0 ? a0 : b0, s > 0 ? a1 : b1, s > 0 ? b1 : a1, 0.012, [s, 0, 0]), glass);
      add(pane(s > 0 ? c0 : b0, s > 0 ? b0 : c0, s > 0 ? b1 : c1, s > 0 ? c1 : b1, 0.012, [s, 0, 0]), glass);
      // seals round the two side windows, the wiper strip along the waist, the quarter-light's bar
      const inn = (p, k, q) => p.map((v, i) => v + (q[i] - v) * k), of = (p) => [p[0] + s * 0.012, p[1], p[2]];
      add(frame([inn(a0, 0.05, b0), inn(b0, 0.06, a0), inn(b1, 0.08, a1), inn(a1, 0.06, b1)].map(of), 0.016, o), rubber);
      add(frame([inn(b0, 0.05, c0), inn(c0, 0.07, b0), inn(c1, 0.09, b1), inn(b1, 0.06, c1)].map(of), 0.016, o), rubber);
      const q0 = inn(a0, 0.27, b0), q1 = inn(a1, 0.05, b1);
      add(bar(of([q0[0], q0[1], q0[2]]), of([q1[0], y1 - 0.05, 0.3]), 0.014, 0.014, o), black);
      // the doors: shut lines that follow the curve of the side, chrome handles in their dished cups, the key's
      // lock, a chrome strip along the waist and a rubber rubbing strip lower down
      const xs = (y) => s * (HW + 0.018 * Math.sin(((y - 0.27) / 0.6) * Math.PI) + 0.0015);
      const seam = (z0, z1, yb = 0.32) => { const pts = [[0.8, z1], [0.7, z0], [0.55, z0], [0.42, z0], [yb, z0]]; add(mergeGeometries(pts.slice(1).map((q, i) => bar([xs(pts[i][0]), pts[i][0], pts[i][1]], [xs(q[0]), q[0], q[1]], 0.007, 0.007, [s, 0, 0]))), black); };
      seam(0.6, 0.64, 0.31); seam(-0.15, -0.14, 0.31); seam(-0.62, -0.9, 0.62);
      add(bar([xs(0.315), 0.315, 0.6], [xs(0.315), 0.315, -0.66], 0.008, 0.007, [s, 0, 0]), black);
      for (const z of [0.02, -0.72]) { add(RB(0.012, 0.045, 0.13, 0.005), black, xs(0.74), 0.74, z); add(rod([xs(0.74) + s * 0.022, 0.745, z - 0.055], [xs(0.74) + s * 0.022, 0.745, z + 0.055], 0.009), chrome); }
      add(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 8).rotateZ(Math.PI / 2), chrome, xs(0.7), 0.7, -0.05);
      add(bar([xs(0.83) - s * 0.002, 0.835, 0.72], [xs(0.83) - s * 0.012, 0.835, -1.2], 0.014, 0.012, [s, 0, 0]), chrome);
      add(bar([xs(0.52), 0.52, 0.6], [xs(0.52), 0.52, -0.6], 0.024, 0.016, [s, 0, 0]), black);
      // door mirrors on their stalks
      add(rod([s * 0.73, 0.88, 0.62], [s * 0.83, 0.93, 0.6], 0.012), black);
      add(new THREE.SphereGeometry(0.075, 12, 8).scale(1.05, 0.72, 0.5), paint, s * 0.87, 0.955, 0.6);
      add(new THREE.CircleGeometry(0.062, 14).scale(1.05, 0.72, 1).rotateY(Math.PI - s * 0.18), M.mirror, s * 0.87, 0.955, 0.558);
      L.add(s > 0 ? 'l' : 'r', RB(0.012, 0.03, 0.06, 0.005), xs(0.66), 0.67, 1.44 - 0.02 - 0.03); // side repeater
      // inside: door cards with an armrest, a pull and a window winder; sun visors
      add(RB(0.03, 0.46, 1.6, 0.01), trim, s * 0.69, 0.62, -0.2);
      add(RB(0.07, 0.05, 0.5, 0.02), plastic, s * 0.65, 0.68, -0.22);
      add(RB(0.02, 0.025, 0.1, 0.008), chrome, s * 0.665, 0.78, 0.12);
      add(rod([s * 0.665, 0.55, 0.24], [s * 0.645, 0.61, 0.2], 0.008), chrome);
      add(RB(0.3, 0.1, 0.014, 0.006), liner, s * 0.3, 1.375, 0.27).rotation.x = -1.15;
    }
    const scr = [mx(A0, 1), mx(A0, -1), mx(A1, -1), mx(A1, 1)], rear = [mx(C0, -1), mx(C0, 1), mx(C1, 1), mx(C1, -1)];
    add(pane(scr[1], scr[0], scr[3], scr[2], 0.05, [0, 0.4, 0.9]), glass); add(pane(rear[1], rear[0], rear[3], rear[2], 0.04, [0, 0.3, -0.95]), glass);
    const sealed = (c, bow, n) => { // (the seal runs round the bowed edge of the glass)
      const m = (a, b) => a.map((v, i) => (v + b[i]) / 2 + n[i] * bow), k = 0.06, q = c.map((p, i) => { const o = c[(i + 2) % 4]; return p.map((v, j) => v + (o[j] - v) * k * 0.6); });
      add(frame([q[0], m(q[0], q[1]), q[1], q[2], m(q[2], q[3]), q[3]], 0.018, n), rubber);
    };
    sealed(scr, 0.05, [0, 0.4, 0.9]); sealed(rear, 0.04, [0, 0.3, -0.95]);
    for (const x of [-0.42, 0.12]) { // wipers lying on the glass
      add(bar([x, 0.895, 0.835], [x + 0.36, 0.925, 0.795], 0.012, 0.012, [0, 0.5, 0.9]), black);
      add(bar([x + 0.03, 0.91, 0.83], [x + 0.42, 0.95, 0.785], 0.007, 0.02, [0, 0.5, 0.9]), rubber);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 8), black, x, 0.895, 0.83);
    }
    // ---- bumpers wrapped round the corners with over-riders, the slatted grille, lamps, plates, exhaust, aerial
    for (const Q of [nose(P, 1.36), tail(P, -1.36)]) add(strip(Q, halfRound(0.4, 0.125, 0.075)), chrome);
    add(strip(nose(P, 1.36), halfRound(0.305, 0.07, 0.03)), black); add(strip(tail(P, -1.36), halfRound(0.305, 0.07, 0.03)), black);
    for (const s of [-1, 1]) for (const x of [0.36]) { add(RB(0.055, 0.17, 0.07, 0.025), chrome, s * x, 0.415, 1.71); add(RB(0.055, 0.17, 0.07, 0.025), chrome, s * x, 0.415, -1.69); }
    const mid = nose(P, 1.5).filter((p) => Math.abs(p.x) < 0.36), face = (x, f = true) => faceZ(P, x, f);
    add(strip(mid, [[0.004, 0.515], [0.008, 0.52], [0.008, 0.675], [0.004, 0.68]]), black);
    for (let i = 0; i < 5; i++) add(strip(mid, halfRound(0.54 + i * 0.03, 0.01, 0.022, 0.006)), chrome);
    add(strip(mid, halfRound(0.505, 0.016, 0.026, 0.0)), chrome); add(strip(mid, halfRound(0.688, 0.016, 0.026, 0.0)), chrome);
    for (const s of [-1, 1]) {
      add(bar([s * 0.345, 0.505, face(0.345) + 0.012], [s * 0.345, 0.688, face(0.345) + 0.012], 0.016, 0.022, [0, 0, 1]), chrome);
      const zl = face(0.5);
      add(new THREE.CylinderGeometry(0.112, 0.118, 0.05, 22).rotateX(Math.PI / 2), paint, s * 0.5, 0.605, zl + 0.004);
      add(new THREE.TorusGeometry(0.1, 0.016, 8, 24), chrome, s * 0.5, 0.605, zl + 0.03);
      L.add('head', lensGeo(0.094, 0.35), s * 0.5, 0.605, zl + 0.024);
      L.add(s > 0 ? 'l' : 'r', RB(0.12, 0.045, 0.03, 0.012), s * 0.55, 0.47, face(0.55) + 0.006);
      // the tail: upright clusters set into the corners, a chrome surround, red over amber over white
      const zt = face(0.56, false);
      add(RB(0.15, 0.24, 0.03, 0.02), chrome, s * 0.57, 0.62, zt + 0.008);
      L.add('tail', RB(0.12, 0.1, 0.03, 0.014), s * 0.57, 0.675, zt - 0.006);
      L.add(s > 0 ? 'l' : 'r', RB(0.12, 0.05, 0.03, 0.012), s * 0.57, 0.592, zt - 0.006);
      L.add('rev', RB(0.12, 0.038, 0.03, 0.01), s * 0.57, 0.54, zt - 0.006);
    }
    { const zb = face(0, false); add(RB(0.32, 0.03, 0.03, 0.012), chrome, 0, 0.72, zb - 0.008); // boot handle and shut lines
      for (const s of [-1, 1]) add(bar([s * 0.44, 0.5, face(0.44, false) - 0.002], [s * 0.44, 0.76, face(0.44, false) - 0.002], 0.007, 0.007, [0, 0, 1]), black);
      add(strip(tail(P, -1.5).filter((p) => Math.abs(p.x) < 0.46), [[-0.002, 0.496], [0.003, 0.5], [-0.002, 0.504]]), black); }
    add(rod([0.45, 0.24, -1.4], [0.45, 0.25, -1.68], 0.022, 10), chrome);
    add(rod([-0.62, 0.86, 0.86], [-0.6, 1.5, 0.52], 0.004, 5, 0.002), chrome); // the aerial
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16).rotateZ(Math.PI / 2), paint, -0.79, 0.7, -1.3 ); // fuel filler
    const N = PL(false);
    add(N.geo(0.42, 0.1), N.material, 0, 0.4, 1.742); add(N.geo(0.42, 0.1, true), N.material, 0, 0.6, face(0, false) - 0.03);
    // ---- the cabin (the driver sits at x = -0.33 of the body)
    const dx = -0.33;
    for (const sx of [dx, -dx]) {
      // front seats: a cushion and a back with a darker centre panel, and a headrest on two stalks
      add(RB(0.47, 0.13, 0.48, 0.05), fabric, sx, 0.48, -0.15);
      add(RB(0.3, 0.135, 0.4, 0.04), fabric2, sx, 0.484, -0.14);
      add(RB(0.47, 0.55, 0.11, 0.05), fabric, sx, 0.8, -0.42).rotation.x = -0.12;
      add(RB(0.3, 0.44, 0.115, 0.04), fabric2, sx, 0.8, -0.416).rotation.x = -0.12;
      add(RB(0.24, 0.15, 0.09, 0.04), fabric2, sx, 1.16, -0.475);
      for (const o of [-0.06, 0.06]) add(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), chrome, sx + o, 1.07, -0.465);
    }
    // the rear bench, and the parcel shelf behind it
    add(RB(1.26, 0.14, 0.5, 0.05), fabric, 0, 0.5, -0.72);
    add(RB(1.26, 0.48, 0.12, 0.05), fabric, 0, 0.76, -0.99).rotation.x = -0.16;
    add(RB(1.34, 0.025, 0.2, 0.01), trim, 0, 0.875, -1.15);
    // dashboard: a padded top, the instrument binnacle, a centre stack with a radio and heater slides, vents, a glovebox
    add(RB(1.36, 0.5, 0.06, 0.02), plastic, 0, 0.62, 0.56); // bulkhead under the dash
    add(RB(1.36, 0.15, 0.24, 0.05), plastic, 0, 0.86, 0.66);
    add(RB(1.36, 0.035, 0.28, 0.015), trim, 0, 0.93, 0.665);
    add(RB(0.36, 0.13, 0.12, 0.04), plastic, dx, 0.985, 0.6);
    add(RB(0.38, 0.02, 0.15, 0.008), plastic, dx, 1.055, 0.585);
    this.speedo = makeGauge(0.056, 140);
    this.speedo.position.set(dx - 0.075, 0.985, 0.535); this.speedo.rotation.set(0.2, Math.PI, 0); g.add(this.speedo);
    this.fuel = makeGauge(0.045, 4, { labels: ['E', '', '½', '', 'F'], caption: 'FUEL' });
    this.fuel.position.set(dx + 0.085, 0.985, 0.535); this.fuel.rotation.set(0.2, Math.PI, 0); g.add(this.fuel);
    this.fuel.userData.set(2.9);
    add(RB(0.26, 0.2, 0.05, 0.015), trim, 0, 0.82, 0.535);
    add(RB(0.2, 0.055, 0.024, 0.006), chrome, 0, 0.88, 0.508);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10).rotateX(Math.PI / 2), black, sx * 0.075, 0.88, 0.494);
    for (let i = 0; i < 3; i++) add(RB(0.16, 0.008, 0.012, 0.003), black, 0, 0.78 + i * 0.022, 0.508);
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) add(RB(0.14, 0.008, 0.02, 0.003), black, sx * 0.55, 0.86 + i * 0.016, 0.535);
    add(RB(0.36, 0.1, 0.012, 0.004), trim, -dx, 0.83, 0.536); add(RB(0.03, 0.012, 0.012, 0.004), chrome, -dx, 0.86, 0.527);
    // the mirror, the gear lever and its gaiter, the handbrake, three pedals
    add(RB(0.2, 0.06, 0.024, 0.01), plastic, 0, 1.3, 0.37); add(new THREE.PlaneGeometry(0.18, 0.045).rotateY(Math.PI), M.mirror, 0, 1.3, 0.355);
    add(rod([0, 1.31, 0.38], [0, 1.42, 0.35], 0.008), plastic);
    add(new THREE.ConeGeometry(0.05, 0.08, 10), rubber, 0, 0.5, 0.14);
    add(new THREE.CylinderGeometry(0.008, 0.01, 0.24, 6), chrome, 0, 0.62, 0.12).rotation.x = -0.25;
    add(new THREE.SphereGeometry(0.026, 12, 8), black, 0, 0.735, 0.09);
    add(RB(0.035, 0.035, 0.26, 0.012), plastic, 0, 0.5, -0.2).rotation.x = -0.3;
    for (const [px, w] of [[-0.11, 0.05], [0.0, 0.05], [0.1, 0.04]]) { add(RB(w, 0.07, 0.012, 0.004), rubber, dx + px, 0.47, 0.44).rotation.x = -0.6; add(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 5), black, dx + px, 0.53, 0.47).rotation.x = -0.5; }
    // the steering wheel: a slim rim, three spokes, a horn push; stalks on the column
    add(rod([dx, 0.975, 0.48], [dx, 0.8, 0.68], 0.025, 8), plastic);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 5).rotateZ(Math.PI / 2), black, dx + sx * 0.09, 0.95, 0.5);
    const wheelG = new THREE.Group();
    wheelG.position.set(dx, 0.98, 0.47);
    wheelG.rotation.x = -0.45;
    g.add(wheelG);
    add(mergeGeometries([new THREE.TorusGeometry(0.17, 0.014, 8, 30), new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16).rotateX(Math.PI / 2).translate(0, 0, 0.006),
      ...[Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6].map((a) => new THREE.BoxGeometry(0.16, 0.022, 0.012).rotateZ(a).translate(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0))]), black, 0, 0, 0, wheelG);
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.034, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0.008, wheelG);
    this.steer = wheelG;
    // everything that never moves is merged, material by material
    for (const o of [this.speedo, this.fuel]) o.traverse((n) => { n.userData.keep = true; });
    L.build(g, 'car');
    consolidateFlat(g, 'car');
    // wheels with hubcaps; front pair steers
    this.wheels = [];
    this.front = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const w = wheelMesh(0.29, 0.165);
      const holder = new THREE.Group();
      holder.position.set(sx * 0.665, 0.29, sz * 1.02);
      holder.add(w);
      g.add(holder);
      this.wheels.push(w);
      if (sz > 0) this.front.push(holder);
    }
    this.exhaust = V(0.33 + 0.45, 0.25, -1.7);
  }
  foot(side, out) { return out.set(side * 0.12, 0.32, 0.5); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / 0.29;
    steerWheels(this, riding ? steer : 0.12, dt);
    this.steer.rotation.z = -(this.steerNow ?? 0) * 4;
    this.lights.update(dt, speed, riding ? steer : 0, riding, night, riding && this.brake);
    this.speedo.userData.lit(night); this.fuel.userData.lit(night);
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
    this.driverSeat = V(0, 0.515, -0.15);
    this.seats = [V(0.66, 0.515, -0.15), V(0.5, 0.53, -0.72)];
    this.len = 3.3; this.half = 0.78; this.wheelR = 0.29;
  }
  update(dt, speed, steer = 0, riding = false, night = 0) { this.car.brake = !!this.brake; this.car.update(dt, speed, steer, true, night); }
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
    // where the inside of the hull is, at some z and some way round from one gunwale (0) under the keel to the other (1)
    const skin = (z, t, k = 0.935) => { const q = z / 2.3, r = Math.sqrt(Math.max(0, 1 - q * q)), a = t * Math.PI; return [-0.72 * Math.cos(a) * r * (1 - Math.abs(q) ** 3 * 0.6) * k, 0.34 - 0.42 * Math.sin(a) * r * k + Math.abs(q) ** 2.5 * 0.18, z]; };
    // ribs bent to the hull, floorboards, a painted eye on each side of the bow, a coil of rope, a net in the stern
    for (const z of [-1.7, -1.3, -0.9, -0.5, 0.45, 0.85, 1.25, 1.65]) g.add(new THREE.Mesh(pipe(Array.from({ length: 9 }, (_, i) => skin(z, 0.02 + (i / 8) * 0.96)), 0.018, 5, 20), dark));
    for (const x of [-0.24, -0.08, 0.08, 0.24]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 2.5 - Math.abs(x) * 2.2), wood); m.position.set(x, 0.0, 0); m.receiveShadow = true; g.add(m); }
    const eyeMat = new THREE.MeshStandardMaterial({ map: eyeTexture(), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.15), eyeMat);
      e.position.set(sx * 0.4, 0.32, 1.72);
      e.rotation.y = sx * (Math.PI / 2 - 0.45);
      g.add(e);
    }
    { const pts = []; for (let i = 0; i <= 60; i++) { const a = i * 0.42, r = 0.16 - i * 0.0014; pts.push([0.12 + Math.cos(a) * r, 0.03 + Math.floor(i / 15) * 0.026 + (i % 15) * 0.0017, 1.0 + Math.sin(a) * r]); } g.add(new THREE.Mesh(pipe(pts, 0.013, 5, 150), std('#b8a070', { roughness: 0.95 }))); }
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
    // the gunwale: a painted rail that follows the sheer of the hull, an inner stringer under it, a rubbing strake
    { const ring = (o, y, r, m) => { const pts = []; for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2, zz = Math.sin(t); pts.push([(0.72 * Math.cos(t) * (1 - Math.abs(zz) ** 3 * 0.6)) * o, 0.34 + y + Math.abs(zz) ** 2.5 * 0.18, 2.3 * zz * (0.5 + o / 2)]); } const k = new THREE.Mesh(pipe(pts, r, 6, 96, true), m); k.castShadow = true; g.add(k); };
      ring(1.0, 0.012, 0.03, paint); ring(0.93, -0.01, 0.014, dark); ring(1.005, -0.075, 0.012, std('#e8dcc0', { roughness: 0.8 })); }
    const add = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    add(new THREE.BoxGeometry(1.25, 0.05, 0.28), wood, 0, 0.26, 0.05); // rowing thwart (seat)
    add(new THREE.BoxGeometry(0.9, 0.05, 0.25), wood, 0, 0.24, -1.2);
    add(new THREE.BoxGeometry(0.7, 0.05, 0.22), wood, 0, 0.24, 1.25);
    for (const z of [0.0, 0.1]) add(new THREE.BoxGeometry(1.26, 0.008, 0.012), dark, 0, 0.287, z);
    for (const s of [-1, 1]) for (const z of [0.05, -1.2, 1.25]) add(RB(0.05, 0.16, 0.18, 0.02), dark, s * (z === 0.05 ? 0.6 : 0.43), 0.17, z); // knees under the thwarts
    // oars pivot in oarlocks on the gunwales
    this.oars = [-1, 1].map((sx) => {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.66, 0.4, 0.3);
      g.add(pivot);
      const oar = new THREE.Group();
      pivot.add(oar);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.3, 6).rotateZ(Math.PI / 2).translate(sx * 0.55, 0, 0), std('#a87a4a', { roughness: 0.7 }));
      const blade = new THREE.Mesh(loft([[-0.02, 0, 0.022, 0.022, 2], [0.12, 0, 0.035, 0.014, 2.4], [0.26, 0, 0.082, 0.009, 3], [0.46, 0, 0.085, 0.008, 3.4], [0.5, 0, 0.06, 0.006, 3]], 12).rotateY(sx * Math.PI / 2).translate(sx * 1.3, 0, 0), std('#a87a4a', { roughness: 0.7 }));
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 6).rotateZ(Math.PI / 2).translate(-sx * 0.55, 0, 0), dark);
      for (const m of [shaft, blade, grip]) { m.castShadow = true; oar.add(m); }
      add(RB(0.07, 0.04, 0.2, 0.012), wood, sx * 0.69, 0.375, 0.3); add(pipe([[sx * 0.66, 0.38, 0.34], [sx * 0.66, 0.44, 0.335], [sx * 0.66, 0.44, 0.265], [sx * 0.66, 0.38, 0.26]], 0.009, 5), M.steel);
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
    this.lamp = new THREE.MeshStandardMaterial({ color: '#ffd890', emissive: '#ffb050', emissiveIntensity: 0.2, transparent: true, opacity: 0.85, roughness: 0.6 });
    add(new THREE.SphereGeometry(0.05, 8, 6), this.lamp, 0.32, 1.26, -1.95);
    void lan;
    add(ellipsoid(0.25, 0.12, 0.2, 10, 6), std('#4a6a3a', { roughness: 0.95 }), 0, 0.16, 1.55);
    pen.userData.keep = true; consolidateFlat(g, 'boat');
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
// a destination board lit from behind, and a painted livery: each made once
const _boards = new Map(), _livs = new Map();
function boardMat(en) {
  if (!_boards.has(en)) { const t = boardTexture(en); _boards.set(en, new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.5, roughness: 0.4 })); }
  return _boards.get(en);
}
function liveryMat(o) {
  const k = JSON.stringify(o);
  if (!_livs.has(k)) _livs.set(k, new THREE.MeshStandardMaterial({ map: liveryTexture(o), roughness: 0.38 }));
  return _livs.get(k);
}
const band2 = (Q, y, h, out) => sheet(Q.length - 1, 4, (i, j) => { const p = Q[i], [o, dy] = [[-0.002, -0.5], [out, -0.4], [out * 1.15, 0], [out, 0.4], [-0.002, 0.5]][j]; return [p.x + p.nx * o, y + dy * h, p.z + p.nz * o]; });
// a proper road wheel: rounded tyre with tread blocks, a dished steel rim, hub cap and wheel nuts
function roadWheel(r, w) { return wheelMesh(r, w); }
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
    const paint = paintM(color, { gloss: 0.7 }), bandM = paintM(band, { gloss: 0.6 });
    const { black, chrome, glass, rubber } = M; // (glass casts no shadow, so you can see the driver and everyone aboard)
    const LT = (this.lights = new Lights());
    const seatM = std('#8a2424', { roughness: 0.42 }), seatTopM = std('#a83a32', { roughness: 0.4 }), seatEdge = std('#4a1414', { roughness: 0.5 });
    const floorM = std('#3a3632', { roughness: 0.9 }), lining = std('#e6dcc4', { roughness: 0.75 }), ceil = std('#f0ead8', { roughness: 0.8 }), wood = std('#8a5a32', { roughness: 0.55 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x = 0, y = 0, z = 0, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; parent.add(o); return o; };
    const L = 9, W = 2.45, base = 0.8, fz = L / 2;
    const floorY = base + 0.62, sill = base + 1.2, winY = base + 1.66, roofY = winY + 0.47;
    const doorZ0 = fz - 1.65, doorZ1 = fz - 0.78; // the door: front, on the +x side
    // ---- the body: a skirt all round with the wheel arches cut in it, walls up to the window sills (the doorway
    // left open), a cant rail over the windows and a roof rounding over into its crown. Corners rounded.
    const winTop = 2.8, eave = 3.05, arches = [[2.9, 0.54, 0.6], [-2.6, 0.54, 0.6]];
    const P = plan({ w: W / 2, zf: fz, zb: -fz, rf: 0.2, rb: 0.16, bowF: 0.04, bowB: 0.02, cuts: [...archCuts(arches), doorZ0, doorZ1], step: 0.8, corner: 4 }), A = around(P), edge = archEdge(0.56, arches), F = (x) => faceZ(P, x), K = (x) => faceZ(P, x, false);
    add(shell(A, edge, floorY, { tuck: 0.03, rows: 4 }), paint);
    { const i0 = A.findIndex((p) => p.x > 0 && Math.abs(p.z - doorZ1) < 1e-6 && p.nx > 0.7), i1 = A.findIndex((p) => p.x > 0 && Math.abs(p.z - doorZ0) < 1e-6 && p.nx > 0.7);
      add(shell([...A.slice(i0), ...A.slice(0, i1 + 1)], floorY, sill, { t: 0.05, rows: 1, loop: false }), paint); }
    add(shell(A, winTop, eave, { t: 0.05, rows: 1 }), paint);
    for (const [z, y, r] of arches) for (const sx of [-1, 1]) { add(archLip(sx * (W / 2 - 0.004), z, y, r, 0.026), black); add(archWell(sx * 1.02, z, y, r - 0.01, 0.4), M.dark); add(new THREE.PlaneGeometry(0.36, 0.34), M.dark, sx * 1.02, 0.42, z - 0.62); }
    add(RB(W - 0.5, 0.25, L - 0.6, 0.05), black, 0, base - 0.05, 0);
    add(new THREE.BoxGeometry(W - 0.1, 0.04, L - 0.16), floorM, 0, floorY - 0.02, 0);
    for (let i = 0; i < 36; i++) add(new THREE.BoxGeometry(0.5, 0.008, 0.035), std('#2a2724'), 0, floorY + 0.004, -fz + 0.4 + i * 0.235); // the ribbed mat down the aisle
    const wallH = sill - floorY + 0.04, wallY = (sill + floorY) / 2;
    for (const [sx, z0, z1] of [[-1, -fz + 0.1, fz - 0.2], [1, -fz + 0.1, doorZ0]]) {
      add(new THREE.BoxGeometry(0.01, wallH - 0.06, z1 - z0 - 0.04), lining, sx * (W / 2 - 0.058), wallY, (z0 + z1) / 2); // inside
      add(RB(0.05, 0.05, z1 - z0, 0.02), wood, sx * (W / 2 - 0.085), sill - 0.03, (z0 + z1) / 2); // a wooden rail under the windows
    }
    add(new THREE.BoxGeometry(W - 0.3, wallH - 0.06, 0.01), lining, 0, wallY, -fz + 0.066);
    // livery on the sides, cut round the arches, and the cream belt at the sill; panel joints and rivets' lines
    const liv = liveryMat({ base: color, band, stripe, en: name });
    add(sidePanel(P, 1, -fz + 0.4, doorZ0, 0.97, 1.86, edge, 0.004), liv); add(sidePanel(P, -1, -fz + 0.4, fz - 0.4, 0.97, 1.86, edge, 0.004), liv);
    { const i0 = A.findIndex((p) => p.x > 0 && Math.abs(p.z - doorZ1) < 1e-6 && p.nx > 0.7), i1 = A.findIndex((p) => p.x > 0 && Math.abs(p.z - doorZ0) < 1e-6 && p.nx > 0.7);
      add(band2([...A.slice(i0), ...A.slice(0, i1 + 1)], sill + 0.01, 0.12, 0.016), bandM); }
    for (const sx of [-1, 1]) for (const z of [-3.7, -1.5, 0, 1.6]) add(new THREE.BoxGeometry(0.004, 0.94, 0.008), black, sx * (W / 2 + 0.004), 1.44, z);
    // the glasshouse: slim pillars, a pane in each bay with its rubber and a sliding rail across the middle
    const posts = Array.from({ length: 10 }, (_, i) => -fz + 0.3 + i * ((L - 0.6) / 9)).filter((z) => z < fz - 0.35);
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 0.025), bays = [];
      const zs = sx > 0 ? [...posts.filter((z) => z < doorZ0 - 0.2), doorZ0] : [...posts, fz - 0.24];
      for (const z of zs) add(RB(0.05, winTop - sill + 0.02, 0.09, 0.015), paint, x, (winTop + sill) / 2, z);
      if (sx > 0) add(RB(0.05, winTop - floorY, 0.1, 0.015), paint, x, (winTop + floorY) / 2, doorZ1 + 0.02);
      for (let i = 1; i < zs.length; i++) bays.push([zs[i - 1] + 0.045, zs[i] - 0.045]);
      for (const [a, b] of bays) {
        add(pane([x, sill + 0.05, b], [x, sill + 0.05, a], [x, winTop, a], [x, winTop, b]), glass);
        add(frame([[x, sill + 0.075, a + 0.012], [x, sill + 0.075, b - 0.012], [x, winTop - 0.012, b - 0.012], [x, winTop - 0.012, a + 0.012]], 0.026, [1, 0, 0]), rubber);
        add(new THREE.BoxGeometry(0.03, 0.022, b - a), chrome, x, sill + 0.43, (a + b) / 2);
      }
    }
    // inside: a cream ceiling, tube lights, a luggage rack over each row of windows
    add(new THREE.BoxGeometry(W - 0.12, 0.02, L - 0.12), ceil, 0, roofY - 0.04, 0);
    this.cabinLight = new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff2cc', emissiveIntensity: 0.2, roughness: 0.6 });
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
    add(RB(W - 0.2, 0.42, 0.5, 0.06), std('#2a2624', { roughness: 0.7 }), 0, sill - 0.12, fz - 0.355);
    add(RB(W - 0.22, 0.04, 0.4, 0.02), std('#3a332e'), 0, sill + 0.1, fz - 0.32);
    // working dials: speed, and the air pressure for the brakes; a row of switches and warning lamps
    this.speedo = makeGauge(0.085, 100);
    this.speedo.position.set(-0.82, sill - 0.06, fz - 0.612); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    this.air = makeGauge(0.07, 4, { labels: ['0', '', '5', '', '10'], caption: 'AIR' });
    this.air.position.set(-0.5, sill - 0.06, fz - 0.612); this.air.rotation.y = Math.PI; g.add(this.air);
    this.air.userData.set(3);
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
    add(rod([dx, wheelY - 0.02, wheelZ + 0.01], [dx, wheelY - 0.55, wheelZ + 0.32], 0.035, 8), black);
    const sw = new THREE.Group(); sw.position.set(dx, wheelY, wheelZ); sw.rotation.x = -1.05; g.add(sw);
    add(new THREE.TorusGeometry(0.27, 0.025, 8, 30), black, 0, 0, 0, sw);
    for (const a of [0, Math.PI / 3, -Math.PI / 3]) add(new THREE.BoxGeometry(0.52, 0.03, 0.025), black, 0, 0, 0, sw).rotation.z = a;
    add(new THREE.TorusGeometry(0.11, 0.008, 5, 20), chrome, 0, 0, 0.012, sw);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0, sw);
    this.wheelSteer = sw;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6), black, dx + 0.42, floorY + 0.22, dz + 0.12).rotation.x = -0.3; // the gear lever
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.8, 6).rotateZ(Math.PI / 2), chrome, dx + 0.05, floorY + 0.95, dz - 0.45);
    // the roof: ribs across it, a hatch, the luggage rack on its feet with bags and a sack of grain
    add(roof(P, eave, 0.2, 0.05, 3), bandM);
    add(strip(A, [[-0.02, eave - 0.02], [0.02, eave - 0.012], [0.026, eave], [0.0, eave + 0.014]], { loop: true }), black); // the gutter
    for (let i = 0; i < 7; i++) add(pipe([[-1.0, 3.17, 0], [-0.6, 3.232, 0], [0, 3.258, 0], [0.6, 3.232, 0], [1.0, 3.17, 0]], 0.014, 5, 12), bandM, 0, 0, -3.6 + i * 1.2);
    add(RB(0.8, 0.08, 0.8, 0.04), M.steel, 0, 3.28, 2.4);
    for (const sx of [-1, 1]) {
      for (const y of [0.42, 0.56]) add(new THREE.CylinderGeometry(0.018, 0.018, 5.4, 6).rotateX(Math.PI / 2), chrome, sx * 0.98, roofY + y, -0.8);
      for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.016, 0.016, 0.4, 6), chrome, sx * 0.98, roofY + 0.38, -3.4 + i * 1.05);
    }
    for (const z of [-3.5, 1.9]) add(new THREE.CylinderGeometry(0.018, 0.018, 1.96, 6).rotateZ(Math.PI / 2), chrome, 0, roofY + 0.56, z);
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(1.9, 0.02, 0.09), wood, 0, roofY + 0.345, -3.2 + i * 0.95);
    const bag = [std('#3a5a8a'), std('#8a3a2a'), std('#d8c8a0'), std('#2e6b4a'), std('#6a4a2a')], strap = std('#3a2c20', { roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const w = 0.6 + (i % 3) * 0.2, h = 0.3 + (i % 2) * 0.1, x = i % 2 ? -0.4 : 0.42, z = -3.2 + i * 0.75, y = roofY + 0.36 + h / 2;
      add(RB(w, h, 0.55, 0.07), bag[i % 5], x, y, z);
      for (const o of [-0.28, 0.28]) add(new THREE.BoxGeometry(0.035, h + 0.012, 0.562), strap, x + o * w, y, z);
      add(new THREE.TorusGeometry(0.06, 0.012, 4, 10, Math.PI), strap, x, y + h / 2, z);
    }
    for (const x of [-0.45, 0.05]) add(ellipsoid(0.27, 0.16, 0.42, 12, 8), std('#c9a95e', { roughness: 1 }), x, roofY + 0.5, 1.5 + x * 0.2); // sacks of grain
    // ---- the front: a two-pane windscreen in rubber, wipers, the lit destination board, grille, lamps, bumper
    const xs0 = W / 2 - 0.13;
    const wsz = (x, y) => F(Math.min(Math.abs(x), 1.0)) - 0.02 - (Math.abs(x) > 1.0 ? 0.07 : 0) - (y - sill) * 0.05;
    for (const sx of [-1, 1]) {
      const c = [[0.035, sill + 0.05], [xs0, sill + 0.05], [xs0, winTop], [0.035, winTop]].map(([x, y]) => [sx * x, y, wsz(x, y)]);
      const [a, b, cc, d] = sx > 0 ? c : [c[1], c[0], c[3], c[2]];
      add(pane(a, b, cc, d), glass); add(frame(c, 0.03, [0, 0, 1]), rubber);
      add(bar([sx * (W / 2 - 0.085), sill, fz - 0.1], [sx * (W / 2 - 0.085), winTop, fz - 0.12], 0.09, 0.09, [0.7 * sx, 0, 0.7]), paint);
      add(rod([sx * 0.55, sill + 0.06, fz + 0.045], [sx * 0.22, sill + 0.62, fz + 0.01], 0.008), black); add(bar([sx * 0.38, sill + 0.2, fz + 0.03], [sx * 0.12, sill + 0.72, fz + 0.0], 0.012, 0.03, [0, 0, 1]), rubber);
    }
    add(bar([0, sill, F(0) - 0.01], [0, winTop, F(0) - 0.05], 0.05, 0.04, [0, 0, 1]), paint);
    const dt = boardMat(dest);
    add(RB(2.02, 0.3, 0.1, 0.03), black, 0, 2.95, fz + 0.02); add(new THREE.PlaneGeometry(1.92, 0.22), dt, 0, 2.95, fz + 0.0715);
    { const face = nose(P, fz - 0.05).filter((p) => Math.abs(p.x) < 0.66), gz = F(0.5);
      add(strip(face, [[0.004, base + 0.3], [0.01, base + 0.31], [0.01, base + 0.65], [0.004, base + 0.66]]), black);
      for (let i = 0; i < 6; i++) add(strip(face, halfRound(base + 0.34 + i * 0.056, 0.018, 0.03, 0.004)), chrome);
      add(frame([[-0.66, base + 0.29, gz + 0.015], [0.66, base + 0.29, gz + 0.015], [0.66, base + 0.67, gz + 0.015], [-0.66, base + 0.67, gz + 0.015]], 0.035, [0, 0, 1]), chrome); }
    for (const sx of [-1, 1]) {
      const z = F(0.88);
      add(new THREE.TorusGeometry(0.15, 0.024, 8, 22), chrome, sx * 0.88, base + 0.5, z + 0.012);
      LT.add('head', lensGeo(0.142, 0.3), sx * 0.88, base + 0.5, z + 0.004);
      LT.add(sx > 0 ? 'l' : 'r', RB(0.16, 0.08, 0.05, 0.02), sx * 0.92, base + 0.76, F(0.92));
      // big mirrors out on arms, their glass toward the driver
      add(pipe([[sx * (W / 2 - 0.05), winY + 0.36, fz - 0.12], [sx * (W / 2 + 0.24), winY + 0.36, fz + 0.06], [sx * (W / 2 + 0.24), winY - 0.02, fz + 0.06]], 0.013), black);
      add(RB(0.2, 0.36, 0.05, 0.03), black, sx * (W / 2 + 0.24), winY + 0.14, fz + 0.05); add(new THREE.PlaneGeometry(0.17, 0.32).rotateY(Math.PI), M.mirror, sx * (W / 2 + 0.24), winY + 0.14, fz + 0.024);
      // ---- the tail: upright clusters, red over amber over white
      add(RB(0.2, 0.44, 0.04, 0.03), black, sx * 0.96, base + 0.72, K(0.96) - 0.012);
      LT.add('tail', lensGeo(0.075, 0.3).rotateY(Math.PI), sx * 0.96, base + 0.85, K(0.96) - 0.03); LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.06, 0.3).rotateY(Math.PI), sx * 0.96, base + 0.7, K(0.96) - 0.03); LT.add('rev', lensGeo(0.045, 0.3).rotateY(Math.PI), sx * 0.96, base + 0.58, K(0.96) - 0.03);
      add(bar([sx * (W / 2 - 0.075), sill, -fz + 0.075], [sx * (W / 2 - 0.075), winTop, -fz + 0.075], 0.1, 0.1, [0.7 * sx, 0, -0.7]), paint);
    }
    add(strip(nose(P, fz - 0.55), halfRound(base - 0.1, 0.26, 0.11)), black); add(strip(tail(P, -fz + 0.5), halfRound(base - 0.1, 0.24, 0.09)), black);
    add(strip(nose(P, fz - 0.55), halfRound(base - 0.06, 0.035, 0.122, 0.08)), bandM);
    // the back: a wide window in its rubber between solid quarters, the ladder up to the rack, the plate
    { const x = 0.92, z = -fz - 0.005, y0 = sill + 0.08, y1 = winTop - 0.04;
      for (const sx of [-1, 1]) add(RB(0.22, winTop - sill, 0.05, 0.015), paint, sx * 1.0, (winTop + sill) / 2, -fz + 0.03);
      add(pane([x, y0, z], [-x, y0, z], [-x, y1, z], [x, y1, z]), glass); add(frame([[-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]], 0.035, [0, 0, 1]), rubber);
      add(new THREE.BoxGeometry(2 * x, 0.09, 0.05), paint, 0, sill + 0.03, -fz + 0.03);
      for (const sx of [-1, 1]) add(pipe([[-0.62 + sx * 0.19, base + 0.1, z - 0.1], [-0.62 + sx * 0.19, eave, z - 0.1], [-0.62 + sx * 0.19, eave + 0.3, z + 0.12], [-0.62 + sx * 0.19, eave + 0.28, z + 0.5]], 0.014, 6, 14), chrome);
      for (let i = 0; i < 8; i++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 6).rotateZ(Math.PI / 2), chrome, -0.62, base + 0.25 + i * 0.29, z - 0.1); }
    const N = PL(true); add(N.geo(0.5, 0.125), N.material, 0, base - 0.09, fz + 0.165); add(N.geo(0.5, 0.125, true), N.material, 0.25, base + 0.3, -fz - 0.03);
    // the door: a glazed folding door in the open doorway, and steps up
    const door = new THREE.Group(); door.position.set(W / 2 - 0.02, 0, doorZ1 - 0.04); g.add(door);
    add(RB(0.045, 0.6, 0.76, 0.015), paint, 0, floorY + 0.3, -0.39, door);
    add(new THREE.PlaneGeometry(0.7, 0.72).rotateY(Math.PI / 2), glass, 0.0, sill + 0.4, -0.39, door);
    add(frame([[0, sill + 0.02, -0.03], [0, sill + 0.02, -0.75], [0, winTop - 0.02, -0.75], [0, winTop - 0.02, -0.03]], 0.05, [1, 0, 0]), paint, 0, 0, 0, door);
    add(rod([-0.05, floorY + 0.5, -0.66], [-0.05, floorY + 1.1, -0.66], 0.014), chrome, 0, 0, 0, door);
    door.rotation.y = 0.12;
    for (let i = 0; i < 2; i++) add(RB(0.3, 0.05, 0.2, 0.02), M.steel, W / 2 - 0.13, base - 0.1 + i * 0.32, doorZ1 - 0.08);
    this.wheels = [];
    this.front = [];
    for (const [sx, sz] of [[-1, 2.9], [1, 2.9], [-1, -2.6], [1, -2.6]]) {
      const hub = new THREE.Group(); hub.position.set(sx * 1.03, 0.52, sz); g.add(hub);
      const w = roadWheel(0.52, 0.3);
      hub.add(w);
      this.wheels.push(w);
      if (sz > 0) this.front.push(hub);
    }
    LT.build(g, 'bus');
    consolidateFlat(g, 'bus');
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
    this.speedo.userData.lit(night); this.air.userData.lit(night);
    this.lights.update(dt, speed, steer, riding || Math.abs(speed) > 0.05, night, riding && this.brake);
    this.speedo.userData.set(Math.abs(speed) * 3.6);
    this.fan.rotation.z += dt * 22;
  }
}
export class Jeep {
  constructor({ color = '#4a5a3a', hood = true } = {}) {
    this.kind = 'jeep';
    const paint = paintM(color, { gloss: 0.35 }), { black, chrome, glass, rubber } = M;
    const canvasM = std('#6b6248', { roughness: 0.95, side: THREE.DoubleSide }), seat = std('#2a2420', { roughness: 0.6 }), piping = std('#7a6a4a', { roughness: 0.8 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    const add = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; g.add(o); return o; };
    const L = (this.lights = new Lights());
    // ---- the tub: an open steel box with rounded corners, cut away over the back wheels and dipping at the sides
    // where you climb in. A ribbed floor, boxes over the wheels under the side benches.
    const WZ = [1.3, -1.15], R = 0.47, arches = [[-1.15, 0.4, R]], D0 = 0.12, D1 = 0.52;
    const P = this.plan = plan({ w: 0.8, zf: 0.7, zb: -1.82, rf: 0.07, rb: 0.12, cuts: [...archCuts(arches), D0 - 0.09, D0, D1, D1 + 0.09], step: 0.5, corner: 4 });
    const top = (p) => (Math.abs(p.nx) > 0.7 && p.z > D0 - 0.01 && p.z < D1 + 0.01 ? 0.94 : 1.26), edge = archEdge(0.58, arches);
    this.edge = edge;
    add(shell(around(P), edge, top, { t: 0.035, rows: 3 }), paint);
    for (const sx of [-1, 1]) {
      const y = (z) => top({ nx: 1, z }) + 0.005, pts = [-1.8, D0 - 0.09, D0, D1, D1 + 0.09, 0.68];
      add(mergeGeometries(pts.slice(1).map((z, i) => rod([sx * 0.785, y(pts[i]), pts[i]], [sx * 0.785, y(z), z], 0.016, 6))), black); // rolled edge
      add(bar([sx * 0.803, 1.17, -1.72], [sx * 0.803, 1.17, 0.0], 0.03, 0.012), paint); // a swage line
      add(archLip(sx * 0.81, -1.15, 0.4, R, 0.022), black); add(archWell(sx * 0.62, -1.15, 0.4, R - 0.01, 0.34), M.dark);
      add(RB(0.34, 0.36, 1.06, 0.04), paint, sx * 0.58, 0.8, -1.15);
      add(RB(0.44, 0.3, 0.4, 0.04), black, sx * 0.38, 0.82, -0.04); // seat bases
      // ---- the front wings: a flat top swept down behind the wheel to the step, its edges turned down
      const wing = [[1.93, 0.72], [1.9, 0.88], [1.8, 0.955], [1.55, 0.975], [1.15, 0.975], [0.95, 0.94], [0.82, 0.8], [0.72, 0.62], [0.55, 0.56], [-0.55, 0.56]];
      const prof = [[0.5, 0], [0.7, 0.008], [0.9, 0], [0.925, -0.012], [0.93, -0.05]];
      add(sheet(wing.length - 1, prof.length - 1, (i, j) => { const [z, y0] = wing[i], [x, dy] = prof[j], w = i > 7 ? 0.955 : 1; return [sx * x * w, y0 + dy, z]; }, { flip: sx < 0 }), paint);
      add(sheet(wing.length - 1, 1, (i, j) => [sx * (j ? 0.93 : 0.5) * (i > 7 ? 0.955 : 1), wing[i][1] - (j ? 0.05 : 0.004), wing[i][0]], { flip: sx > 0 }), M.dark);
      add(bar([sx * 0.52, 0.76, 1.85], [sx * 0.52, 0.76, 0.75], 0.42, 0.02), M.dark); // the inner valance
      for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.22, 0.008, 0.03), rubber, sx * 0.76, 0.572, 0.35 - i * 0.2); // step treads
      // lamps on the wings: a round pod with its rim, a small indicator behind it
      add(new THREE.SphereGeometry(0.115, 18, 10).scale(1, 1, 1.1), paint, sx * 0.66, 1.07, 1.76);
      add(new THREE.TorusGeometry(0.103, 0.016, 8, 22), chrome, sx * 0.66, 1.07, 1.84);
      L.add('head', lensGeo(0.1, 0.35), sx * 0.66, 1.07, 1.838);
      L.add(sx > 0 ? 'l' : 'r', RB(0.07, 0.05, 0.05, 0.02), sx * 0.86, 0.98, 1.84);
      add(RB(0.11, 0.27, 0.03, 0.012), black, sx * 0.68, 0.9, -1.835);
      L.add('tail', lensGeo(0.042, 0.35).rotateY(Math.PI), sx * 0.68, 0.98, -1.848);
      L.add(sx > 0 ? 'l' : 'r', lensGeo(0.036, 0.35).rotateY(Math.PI), sx * 0.68, 0.89, -1.848);
      L.add('rev', lensGeo(0.028, 0.35).rotateY(Math.PI), sx * 0.68, 0.815, -1.848);
      // mirrors on arms from the windscreen frame, and a strap over the step
      add(rod([sx * 0.76, 1.42, 0.6], [sx * 0.94, 1.5, 0.66], 0.009), black);
      add(RB(0.13, 0.17, 0.035, 0.03), black, sx * 0.98, 1.52, 0.66); add(new THREE.PlaneGeometry(0.11, 0.15).rotateY(Math.PI), M.mirror, sx * 0.98, 1.52, 0.641);
      // bonnet clips, and the louvres pressed in its side
      add(RB(0.03, 0.09, 0.05, 0.01), black, sx * 0.565, 1.1, 1.0);
      for (let i = 0; i < 6; i++) add(bar([sx * 0.548, 1.0, 1.2 + i * 0.055], [sx * 0.548, 1.11, 1.2 + i * 0.055], 0.018, 0.022), black);
    }
    // ---- the bonnet: narrower at the nose, its top gently crowned; an upright grille of flat bars
    const BP = plan({ w: (z) => 0.575 - 0.045 * Math.max(0, (z - 0.7) / 1.3), zf: 2.0, zb: 0.66, rf: 0.09, rb: 0.03, step: 0.3, corner: 4 }), bt = (p) => 1.245 - 0.075 * ((p.z - 0.66) / 1.34) ** 1.6;
    add(shell(around(BP), 0.66, bt, { round: 0.06, rows: 7 }), paint); add(lid(BP, bt, { inset: 0.06, crown: 0.035 }), paint);
    add(bar([0, 1.287, 0.75], [0, 1.225, 1.9], 0.03, 0.012, [0, 1, 0]), paint); // the ridge down the middle
    add(new THREE.PlaneGeometry(0.8, 0.36), black, 0, 0.93, 2.003);
    for (let i = 0; i < 6; i++) add(RB(0.82, 0.022, 0.03, 0.008), paint, 0, 0.775 + i * 0.062, 2.006);
    for (const x of [-0.41, 0, 0.41]) add(RB(0.03, 0.38, 0.034, 0.01), paint, x, 0.93, 2.006);
    // ---- the cab: floor, a plain steel dashboard with one big dial, switches, a grab handle; the levers
    const floorM = std('#3a3d38', { roughness: 0.85, metalness: 0.2 });
    add(new THREE.BoxGeometry(1.54, 0.05, 2.5), floorM, 0, 0.655, -0.56);
    for (let i = 0; i < 9; i++) add(new THREE.BoxGeometry(1.1, 0.012, 0.03), floorM, 0, 0.685, -1.6 + i * 0.26);
    add(RB(1.52, 0.2, 0.06, 0.02), paint, 0, 1.2, 0.63);
    add(RB(1.52, 0.03, 0.08, 0.012), black, 0, 1.305, 0.645);
    this.speedo = makeGauge(0.07, 120);
    this.speedo.position.set(-0.38, 1.21, 0.596); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    this.temp = makeGauge(0.045, 4, { labels: ['C', '', '', '', 'H'], caption: 'TEMP' }); this.temp.position.set(-0.55, 1.2, 0.596); this.temp.rotation.y = Math.PI; g.add(this.temp); this.temp.userData.set(8);
    for (const o of [this.speedo, this.temp]) o.traverse((n) => { n.userData.keep = true; });
    for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8).rotateX(Math.PI / 2), i === 1 ? std('#c4201c', { roughness: 0.4 }) : black, -0.1 + i * 0.07, 1.2, 0.59);
    add(pipe([[0.22, 1.24, 0.6], [0.24, 1.24, 0.56], [0.52, 1.24, 0.56], [0.54, 1.24, 0.6]], 0.012), chrome);
    for (const [lx, len] of [[0, 0.4], [0.1, 0.26]]) { add(new THREE.CylinderGeometry(0.01, 0.012, len, 6), chrome, lx, 0.69 + len / 2, 0.3).rotation.x = -0.2; add(new THREE.SphereGeometry(0.03, 10, 8), black, lx, 0.7 + len, 0.26); }
    add(rod([-0.38, 1.35, 0.42], [-0.38, 0.96, 0.7], 0.02, 8), black);
    for (const px of [-0.5, -0.38, -0.27]) add(RB(0.06, 0.08, 0.014, 0.005), rubber, px, 0.79, 0.52).rotation.x = -0.6;
    // ---- the windscreen: two panes in a steel frame that folds on hinges, wipers, the spare can behind
    const w0 = [0.74, 1.27, 0.68], w1 = [0.72, 1.79, 0.6], mir = ([x, y, z]) => [-x, y, z];
    add(frame([w0, mir(w0), mir(w1), w1], 0.045, [0, 0.15, 1]), paint);
    add(bar([0, 1.27, 0.68], [0, 1.79, 0.6], 0.03, 0.03, [0, 0.15, 1]), paint);
    add(pane(mir(w0), w0, w1, mir(w1)), glass);
    add(frame([[0.71, 1.3, 0.677], [0.018, 1.3, 0.677], [0.018, 1.76, 0.606], [0.69, 1.76, 0.606]], 0.014, [0, 0.15, 1]), rubber); add(frame([[-0.71, 1.3, 0.677], [-0.018, 1.3, 0.677], [-0.018, 1.76, 0.606], [-0.69, 1.76, 0.606]], 0.014, [0, 0.15, 1]), rubber);
    for (const s of [-1, 1]) { add(rod([s * 0.4, 1.745, 0.64], [s * 0.2, 1.42, 0.69], 0.006), black); add(RB(0.03, 0.08, 0.05, 0.01), black, s * 0.64, 1.255, 0.7); }
    this.swG = new THREE.Group(); this.swG.position.set(-0.38, 1.35, 0.42); this.swG.rotation.x = -0.9; g.add(this.swG);
    this.swG.add(new THREE.Mesh(mergeGeometries([new THREE.TorusGeometry(0.17, 0.016, 8, 28), new THREE.CylinderGeometry(0.035, 0.04, 0.03, 12).rotateX(Math.PI / 2), ...[Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6].map((a) => new THREE.BoxGeometry(0.16, 0.018, 0.012).rotateZ(a).translate(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0))]), black));
    // seats: two in front with seams and piping, a bench along each side behind
    for (const sx of [-1, 1]) {
      add(RB(0.48, 0.12, 0.45, 0.05), seat, sx * 0.38, 1.0, -0.02); add(RB(0.48, 0.45, 0.1, 0.05), seat, sx * 0.38, 1.27, -0.26).rotation.x = -0.1;
      for (const z of [-0.12, 0.08]) add(RB(0.44, 0.008, 0.01, 0.003), piping, sx * 0.38, 1.062, z);
      for (const x of [-0.12, 0.12]) add(RB(0.01, 0.4, 0.105, 0.003), piping, sx * 0.38 + x, 1.27, -0.257).rotation.x = -0.1;
      add(RB(0.34, 0.1, 1.1, 0.04), seat, sx * 0.55, 1.01, -1.15); add(RB(0.06, 0.24, 1.1, 0.025), seat, sx * 0.74, 1.36, -1.15);
    }
    // ---- bumpers, tow hooks, the spare wheel on the tailboard, a jerrycan beside it, plates
    add(RB(1.72, 0.13, 0.09, 0.025), black, 0, 0.68, 2.1); add(RB(1.3, 0.1, 0.08, 0.025), black, 0, 0.62, -1.9);
    for (const sx of [-1, 1]) { add(pipe([[sx * 0.45, 0.68, 2.13], [sx * 0.45, 1.0, 2.16], [sx * 0.4, 1.12, 2.13]], 0.022, 7), black); add(new THREE.TorusGeometry(0.035, 0.012, 6, 12), chrome, sx * 0.62, 0.64, 2.16); }
    add(rod([-0.42, 1.115, 2.135], [0.42, 1.115, 2.135], 0.022, 7), black);
    const spare = wheelMesh(0.35, 0.2); spare.position.set(-0.12, 1.02, -1.97); spare.rotation.y = Math.PI / 2; g.add(spare);
    add(RB(0.12, 0.34, 0.2, 0.03), std('#5a5f3a', { roughness: 0.6 }), 0.42, 0.98, -1.93).rotation.y = Math.PI / 2; add(rod([0.35, 1.17, -1.93], [0.49, 1.17, -1.93], 0.01), black);
    // ---- the hood: canvas stretched over three hoops, sagging a little between them, its sides rolled and strapped up
    if (hood) {
    const hoops = [0.6, -0.62, -1.8];
    for (const z of hoops) add(pipe([[-0.77, z > 0 ? 1.79 : 1.25, z], [-0.765, 2.08, z], [-0.68, 2.2, z], [0, 2.235, z], [0.68, 2.2, z], [0.765, 2.08, z], [0.77, z > 0 ? 1.79 : 1.25, z]], 0.018, 6, 26), black);
    const cp = [[-0.8, 2.06], [-0.79, 2.12], [-0.7, 2.215], [-0.35, 2.25], [0, 2.26], [0.35, 2.25], [0.7, 2.215], [0.79, 2.12], [0.8, 2.06]];
    add(sheet(12, 8, (i, j) => { const z = 0.68 - (i / 12) * 2.54, u = ((z - 0.6) / -1.2) % 1, s = Math.sin(Math.max(0, u) * Math.PI) * 0.03, [x, y] = cp[j]; return [x, y + 0.012 - s * (1 - Math.abs(x) * 0.7), z]; }), canvasM);
    for (const sx of [-1, 1]) { add(rod([sx * 0.795, 2.04, 0.6], [sx * 0.795, 2.04, -1.8], 0.045, 8), canvasM); for (const z of [0.3, -0.35, -1.0, -1.6]) add(new THREE.TorusGeometry(0.048, 0.007, 4, 10), piping, sx * 0.795, 2.04, z); }
    add(rod([-0.7, 2.06, -1.84], [0.7, 2.06, -1.84], 0.045, 8), canvasM);
    }
    const N = PL(false); add(N.geo(0.42, 0.11), N.material, 0, 0.68, 2.15); add(N.geo(0.34, 0.09, true), N.material, 0.42, 0.72, -1.845);
    add(rod([0.52, 0.42, -1.3], [0.52, 0.42, -1.95], 0.025, 8), M.steel); // the exhaust
    L.build(g, 'jeep');
    consolidateFlat(g, 'jeep');
    this.wheels = []; this.front = [];
    for (const [sx, sz] of [[-1, WZ[0]], [1, WZ[0]], [-1, WZ[1]], [1, WZ[1]]]) {
      // each wheel on its own hub, so the front pair can turn to steer while they roll
      const hub = new THREE.Group(); hub.position.set(sx * 0.73, 0.38, sz); g.add(hub);
      const w = wheelMesh(0.38, 0.22);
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
    this.lights.update(dt, speed, steer, riding, night, riding && this.brake);
    this.speedo.userData.lit(night); this.temp.userData.lit(night);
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
    const add = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
    const side = new THREE.MeshStandardMaterial({ map: policeTex(512, 128, 'POLICE'), roughness: 0.45 });
    for (const sx of [-1, 1]) add(sidePanel(this.plan, sx, -1.62, 0.02, 0.62, 1.145, this.edge, 0.005), side);
    add(new THREE.PlaneGeometry(0.86, 0.215).rotateX(-Math.PI / 2), side, 0, 1.29, 1.32).rotation.x = 0.045;
    // the light bar on the hood, red one side and blue the other
    this.redL = new THREE.MeshStandardMaterial({ color: '#e01c1c', emissive: '#ff1010', emissiveIntensity: 0.2, roughness: 0.2 });
    this.blueL = new THREE.MeshStandardMaterial({ color: '#1c3ae0', emissive: '#1030ff', emissiveIntensity: 0.2, roughness: 0.2 });
    add(RB(1.16, 0.05, 0.28, 0.02), M.black, 0, 2.31, 0.2);
    for (const x of [-0.45, 0.45]) add(RB(0.05, 0.08, 0.2, 0.015), M.black, x, 2.265, 0.2);
    for (const [sx, m] of [[-1, this.redL], [1, this.blueL]]) add(loft([[0.08, 2.385, 0.225, 0.055, 4], [0.2, 2.385, 0.235, 0.062, 4], [0.32, 2.385, 0.225, 0.055, 4]], 20, { x: sx * 0.325, sub: 2 }), m);
    add(lathe([[0.03, 0], [0.045, 0.08], [0.07, 0.15], [0.115, 0.2]], 14).rotateX(Math.PI / 2), std('#d4d8dc', { metalness: 0.8, roughness: 0.25, side: THREE.DoubleSide }), 0, 2.4, 0.26); // the loudspeaker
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
    this.veh.brake = riding && this.brake;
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
    const paint = paintM(color), cream = paintM('#f2ead6', { gloss: 0.6 }), bandM = paintM(band, { gloss: 0.6 });
    const { black, chrome, glass, rubber } = M; // (glass throws no shadow, so the sun gets in and you can see who's aboard)
    const LT = (this.lights = new Lights());
    const seatM = std('#8a2424', { roughness: 0.45 }), seatEdge = std('#5a1616', { roughness: 0.5 });
    const floorM = std('#3e4a44', { roughness: 0.9 }), wallIn = std('#e6dcc4', { roughness: 0.7 }), wood = std('#8a5a32', { roughness: 0.55 });
    this.root = new THREE.Group();
    const g = new THREE.Group();
    g.position.x = 0.55;
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x = 0, y = 0, z = 0, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; parent.add(o); return o; };
    const L = 6.6, W = 2.2, base = 0.62, fz = L / 2;
    const floorY = base + 0.3, sill = base + 0.96, doorZ0 = fz - 0.92, doorZ1 = fz - 0.04;
    this.floorY = floorY;
    // ---- the body: a green skirt with the wheel arches cut in it, cream walls up to the sills (the doorway left
    // open), a green cant rail over the windows and the roof rounding over from it. All the corners are rounded.
    const winY = base + 1.42, winTop = winY + 0.36, eave = winY + 0.5, arches = [[2.1, 0.43, 0.49], [-2.0, 0.43, 0.49]];
    const P = plan({ w: W / 2, zf: fz, zb: -fz, rf: 0.22, rb: 0.18, bowF: 0.07, bowB: 0.02, cuts: [...archCuts(arches), doorZ0, fz - 0.23], step: 0.7, corner: 5 }), A = around(P), edge = archEdge(0.38, arches), F = (x) => faceZ(P, x), K = (x) => faceZ(P, x, false);
    const at = (z) => A.findIndex((p) => p.x > 0 && Math.abs(p.z - z) < 1e-4 && p.nx > 0.7), open = [...A.slice(at(fz - 0.23) < 0 ? A.findIndex((p) => p.x > 0 && p.z >= fz - 0.23) : at(fz - 0.23)), ...A.slice(0, at(doorZ0) + 1)];
    add(shell(A, edge, floorY, { tuck: 0.03, rows: 4 }), paint);
    add(shell(open, floorY, sill, { t: 0.045, rows: 1, loop: false }), cream);
    add(shell(A, winTop, eave, { t: 0.045, rows: 1 }), paint);
    for (const [z, y, r] of arches) for (const sx of [-1, 1]) { add(archLip(sx * (W / 2 - 0.004), z, y, r, 0.022), black); add(archWell(sx * 0.93, z, y, r - 0.01, 0.34), M.dark); add(new THREE.PlaneGeometry(0.3, 0.26), M.dark, sx * 0.93, 0.32, z - 0.51); }
    add(RB(W - 0.45, 0.22, L - 0.8, 0.05), black, 0, base - 0.08, 0);
    add(new THREE.BoxGeometry(W - 0.1, 0.04, L - 0.16), black, 0, floorY - 0.02, 0);
    const wallH = sill - floorY + 0.02, wallY = (sill + floorY) / 2;
    // inside: a panelled lining, a ribbed rubber floor mat, a wooden rail under the windows
    for (const sx of [-1, 1]) {
      const [z0, z1] = sx > 0 ? [-fz + 0.1, doorZ0 - 0.02] : [-fz + 0.1, fz - 0.24];
      add(new THREE.BoxGeometry(0.01, wallH - 0.1, z1 - z0), wallIn, sx * (W / 2 - 0.056), wallY + 0.02, (z0 + z1) / 2);
      add(RB(0.05, 0.05, z1 - z0, 0.02), wood, sx * (W / 2 - 0.08), sill - 0.02, (z0 + z1) / 2);
    }
    add(new THREE.BoxGeometry(W - 0.16, 0.012, L - 0.2), floorM, 0, floorY + 0.006, 0);
    for (let i = 0; i < 26; i++) add(new THREE.BoxGeometry(0.42, 0.008, 0.03), std('#2a322e'), 0, floorY + 0.014, -fz + 0.4 + i * 0.22);
    // the yellow belt right round, a chrome strip where the green meets the cream, the livery on each side
    add(band2(open, base + 0.88, 0.1, 0.014), bandM); add(band2(open, floorY, 0.03, 0.014), chrome);
    const liv = liveryMat({ base: '#f2ead6', band: color, stripe: band, en: 'MARIGOLD MINIBUS' });
    for (const sx of [-1, 1]) add(sidePanel(P, sx, -fz + 0.35, doorZ0 - 0.15, base + 0.33, base + 0.8, null, 0.004), liv);
    // the glasshouse: slim pillars, a pane in each bay in its rubber, a sliding rail, curtains bunched at the pillars
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 0.023), zs = [0, 1, 2, 3, 4, 5].map((i) => -fz + 0.27 + i * 0.94); zs[5] = sx > 0 ? doorZ0 : 1.45; if (sx < 0) zs.push(fz - 0.27); else zs[4] = 0.95;
      for (const z of zs) add(RB(0.046, winTop - sill + 0.02, 0.08, 0.014), paint, x, (winTop + sill) / 2, z);
      for (let i = 1; i < zs.length; i++) {
        const a = zs[i - 1] + 0.04, b = zs[i] - 0.04;
        add(pane([x, sill + 0.03, b], [x, sill + 0.03, a], [x, winTop, a], [x, winTop, b]), glass);
        add(frame([[x, sill + 0.045, a + 0.012], [x, sill + 0.045, b - 0.012], [x, winTop - 0.012, b - 0.012], [x, winTop - 0.012, a + 0.012]], 0.024, [1, 0, 0]), rubber);
        add(new THREE.BoxGeometry(0.028, 0.02, b - a), chrome, x, sill + 0.4, (a + b) / 2);
        if (i % 2) { const cm = std(i % 4 === 1 ? '#c8642a' : '#2a6a8a', { roughness: 1 }); for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.02, 0.028, 0.66, 6), cm, sx * (W / 2 - 0.085 - (k % 2) * 0.014), winY - 0.02, a + 0.05 + k * 0.034); }
      }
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
    this.cabinLight = new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff2cc', emissiveIntensity: 0.2, roughness: 0.6 });
    for (const z of [-2, 0, 2]) add(RB(0.12, 0.03, 1.2, 0.01), this.cabinLight, 0, winY + 0.43, z);
    // the driver's corner: a sprung seat, the dashboard with dials, a big wheel, a little shrine and a garland
    add(RB(0.55, 0.12, 0.5, 0.05), seatM, -0.55, seatTop - 0.07, 2.02);
    add(RB(0.55, 0.62, 0.1, 0.04), seatM, -0.55, seatTop + 0.3, 1.76).rotation.x = -0.14;
    add(new THREE.CylinderGeometry(0.06, 0.09, seatTop - 0.13 - floorY, 8), black, -0.55, (seatTop - 0.13 + floorY) / 2, 2.02);
    add(RB(0.08, 0.5, 0.4, 0.02), wood, -0.12, floorY + 0.25, 2.05); // the engine hump beside the driver
    add(RB(W - 0.24, 0.34, 0.46, 0.06), std('#2a2624', { roughness: 0.7 }), 0, sill - 0.14, fz - 0.33);
    add(RB(W - 0.26, 0.04, 0.36, 0.02), std('#3a332e'), 0, sill + 0.04, fz - 0.3);
    add(RB(0.56, 0.16, 0.12, 0.05), std('#2a2624', { roughness: 0.7 }), -0.55, sill + 0.1, fz - 0.42); // the binnacle over the dials
    this.speedo = makeGauge(0.07, 100); this.speedo.position.set(-0.65, sill + 0.1, fz - 0.486);
    this.fuel = makeGauge(0.055, 4, { labels: ['E', '', '½', '', 'F'], caption: 'FUEL' }); this.fuel.position.set(-0.45, sill + 0.1, fz - 0.486); this.fuel.userData.set(9);
    for (const q of [this.speedo, this.fuel]) { q.rotation.y = Math.PI; g.add(q); q.traverse((n) => { n.userData.keep = true; }); }
    for (let i = 0; i < 6; i++) add(RB(0.03, 0.045, 0.02, 0.006), i % 3 === 0 ? std('#c4201c', { roughness: 0.4 }) : black, -0.2 + i * 0.05, sill - 0.06, fz - 0.565);
    add(RB(0.12, 0.14, 0.08, 0.02), std('#c8a04a', { metalness: 0.7, roughness: 0.3 }), 0.2, sill + 0.12, fz - 0.26); // a little brass shrine
    add(new THREE.SphereGeometry(0.03, 8, 6), std('#e07a1e', { emissive: '#5a2a06' }), 0.2, sill + 0.21, fz - 0.26);
    const gar = new THREE.TorusGeometry(0.16, 0.022, 6, 18, Math.PI);
    add(gar, std('#f2a41a', { roughness: 0.9 }), 0.2, winY + 0.2, fz - 0.12).rotation.z = Math.PI;
    add(rod([-0.55, MINI.bar.y - 0.02, MINI.bar.z + 0.01], [-0.55, MINI.bar.y - 0.5, MINI.bar.z + 0.36], 0.03, 8), black);
    const sw = new THREE.Group(); sw.position.set(-0.55, MINI.bar.y, MINI.bar.z); sw.rotation.x = -0.75; g.add(sw);
    add(new THREE.TorusGeometry(0.24, 0.024, 8, 28), black, 0, 0, 0, sw);
    add(new THREE.BoxGeometry(0.46, 0.03, 0.025), black, 0, 0, 0, sw);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12).rotateX(Math.PI / 2), chrome, 0, 0, 0, sw);
    this.wheelSteer = sw;
    // a waist-high rail behind the driver
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.7, 6).rotateZ(Math.PI / 2), chrome, -0.5, floorY + 0.9, 1.58);
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 6), chrome, -0.15, floorY + 0.45, 1.58);
    // the roof and its gutter, a rack on feet with a couple of bundles roped on it
    add(roof(P, eave, 0.2, 0.05, 3), paint);
    add(strip(A, [[-0.02, eave - 0.018], [0.018, eave - 0.01], [0.022, eave + 0.002], [0.0, eave + 0.014]], { loop: true }), cream);
    add(new THREE.BoxGeometry(W - 0.12, 0.01, L - 0.3), wallIn, 0, winY + 0.44, 0);
    for (const sx of [-1, 1]) { add(new THREE.CylinderGeometry(0.018, 0.018, 3.4, 6).rotateX(Math.PI / 2), chrome, sx * 0.85, winY + 0.86, -0.9); for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6), chrome, sx * 0.85, winY + 0.76, -2.5 + i * 1.07); }
    for (const z of [-2.6, -1.75, -0.9, -0.05, 0.8]) add(new THREE.CylinderGeometry(0.014, 0.014, 1.7, 6).rotateZ(Math.PI / 2), chrome, 0, winY + 0.76, z);
    for (const [w, h, d, c, x, z] of [[0.8, 0.3, 0.6, '#3a5a8a', 0.3, -1.4], [0.6, 0.26, 0.5, '#c9a95e', -0.35, -0.4], [0.7, 0.24, 0.5, '#8a3a2a', -0.3, -1.9]]) {
      add(RB(w, h, d, 0.07), std(c, { roughness: 0.9 }), x, winY + 0.77 + h / 2, z);
      for (const o of [-0.25, 0.25]) add(new THREE.BoxGeometry(0.03, h + 0.012, d + 0.012), std('#3a2c20', { roughness: 0.9 }), x + o * w, winY + 0.77 + h / 2, z);
    }
    // ---- the front: one big curved windscreen in its rubber, wipers, destination board, grille, lamps and bumper
    { const n = [0, 0, 1], x = W / 2 - 0.2, y0 = sill + 0.04, y1 = winTop - 0.01, z0 = F(x) - 0.02, z1 = z0 - 0.05;
      add(pane([-x, y0, z0], [x, y0, z0], [x, y1, z1], [-x, y1, z1], 0.07, n), glass);
      add(frame([[-x, y0, z0], [0, y0, z0 + 0.07], [x, y0, z0], [x, y1, z1], [0, y1, z1 + 0.07], [-x, y1, z1]], 0.034, n), rubber); }
    for (const sx of [-1, 1]) add(bar([sx * (W / 2 - 0.115), sill, fz - 0.11], [sx * (W / 2 - 0.115), winTop, fz - 0.14], 0.16, 0.05, [0.7 * sx, 0, 0.7]), paint);
    for (const x of [-0.72, 0.1]) { add(rod([x, sill + 0.05, fz + 0.045], [x + 0.36, sill + 0.28, fz + 0.04], 0.008), black); add(bar([x + 0.12, sill + 0.09, fz + 0.045], [x + 0.62, sill + 0.4, fz + 0.03], 0.012, 0.03, [0, 0, 1]), rubber); }
    add(RB(1.7, 0.24, 0.1, 0.03), black, 0, winY + 0.45, fz + 0.03); add(new THREE.PlaneGeometry(1.6, 0.18), boardMat('ALL VILLAGES'), 0, winY + 0.45, fz + 0.082);
    { const face = nose(P, fz - 0.03).filter((p) => Math.abs(p.x) < 0.6), gz = F(0.42);
      add(strip(face, [[0.004, base + 0.34], [0.01, base + 0.35], [0.01, base + 0.62], [0.004, base + 0.63]]), black);
      for (let i = 0; i < 5; i++) add(strip(face, halfRound(base + 0.375 + i * 0.053, 0.016, 0.028, 0.004)), chrome);
      for (const y of [base + 0.335, base + 0.635]) add(strip(face, halfRound(y, 0.03, 0.03, 0.0)), chrome);
      void gz; }
    this.brake = false;
    for (const sx of [-1, 1]) {
      const z = F(0.78);
      add(new THREE.CylinderGeometry(0.15, 0.158, 0.06, 24).rotateX(Math.PI / 2), paint, sx * 0.78, base + 0.48, z - 0.005);
      add(new THREE.TorusGeometry(0.132, 0.02, 8, 22), chrome, sx * 0.78, base + 0.48, z + 0.028);
      LT.add('head', lensGeo(0.126, 0.3), sx * 0.78, base + 0.48, z + 0.02);
      LT.add(sx > 0 ? 'l' : 'r', RB(0.15, 0.07, 0.05, 0.02), sx * 0.8, base + 0.72, F(0.8));
      add(pipe([[sx * (W / 2 - 0.04), winY + 0.3, fz - 0.2], [sx * (W / 2 + 0.2), winY + 0.3, fz - 0.05], [sx * (W / 2 + 0.2), winY - 0.02, fz - 0.05]], 0.012), black);
      add(RB(0.17, 0.3, 0.045, 0.03), black, sx * (W / 2 + 0.2), winY + 0.12, fz - 0.06); add(new THREE.PlaneGeometry(0.145, 0.265).rotateY(Math.PI), M.mirror, sx * (W / 2 + 0.2), winY + 0.12, fz - 0.084);
      // the tail: round lamps in an upright panel, red over amber over white
      add(RB(0.19, 0.46, 0.04, 0.03), black, sx * 0.83, base + 0.56, K(0.83) - 0.012);
      LT.add('tail', lensGeo(0.074, 0.3).rotateY(Math.PI), sx * 0.83, base + 0.69, K(0.83) - 0.03); LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.058, 0.3).rotateY(Math.PI), sx * 0.83, base + 0.54, K(0.83) - 0.03); LT.add('rev', lensGeo(0.045, 0.3).rotateY(Math.PI), sx * 0.83, base + 0.42, K(0.83) - 0.03);
      // the back window between solid quarters
      add(RB(0.3, winTop - sill, 0.05, 0.015), paint, sx * 0.83, (winTop + sill) / 2, -fz + 0.03);
      add(bar([sx * (W / 2 - 0.08), sill, -fz + 0.08], [sx * (W / 2 - 0.08), winTop, -fz + 0.08], 0.14, 0.05, [0.7 * sx, 0, -0.7]), paint);
    }
    add(strip(nose(P, fz - 0.5), halfRound(base - 0.12, 0.2, 0.1)), black); add(strip(tail(P, -fz + 0.45), halfRound(base - 0.12, 0.2, 0.08)), black);
    add(strip(nose(P, fz - 0.5), halfRound(base - 0.09, 0.03, 0.11, 0.07)), chrome);
    { const x = 0.7, z = -fz - 0.002, y0 = sill + 0.06, y1 = winTop - 0.03; add(new THREE.BoxGeometry(1.4, 0.07, 0.05), paint, 0, sill + 0.02, -fz + 0.03);
      add(pane([x, y0, z], [-x, y0, z], [-x, y1, z], [x, y1, z]), glass); add(frame([[-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]], 0.032, [0, 0, 1]), rubber);
      const zb = K(0) - 0.004; for (const s of [-0.62, 0, 0.62]) add(new THREE.BoxGeometry(0.008, 0.96, 0.006), black, s, base + 0.42, zb + (s ? 0.012 : 0)); // the back doors' joints, their handle and hinges
      add(RB(0.05, 0.16, 0.04, 0.015), chrome, 0.07, base + 0.55, zb - 0.01); for (const s of [-1, 1]) for (const y of [0.15, 0.72]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6), chrome, s * 0.62, base + y, zb); }
    const N = PL(true); add(N.geo(0.46, 0.115), N.material, 0, base - 0.1, fz + 0.19); add(N.geo(0.46, 0.115, true), N.material, -0.3, base + 0.25, K(0) - 0.012);
    // the folding door: front-left, it swings open at stops
    this.door = new THREE.Group();
    this.door.position.set(W / 2 - 0.02, 0, doorZ1 - 0.16);
    g.add(this.door);
    { const D = this.door, dl = doorZ1 - 0.16 - doorZ0 - 0.01, y0 = base - 0.14, y1 = winTop + 0.0, fold = dl / 2, o = [1, 0, 0];
      for (const z of [-fold / 2, -fold * 1.5]) { // two leaves, each a panel below and glass above, folding on a hinge down the middle
        add(RB(0.036, sill - y0, fold - 0.012, 0.012), paint, 0, (sill + y0) / 2, z, D);
        add(RB(0.012, (sill - y0) * 0.6, fold - 0.12, 0.004), cream, 0.017, (sill + y0) / 2 - 0.04, z, D);
        add(frame([[0, sill + 0.02, z - fold / 2 + 0.02], [0, sill + 0.02, z + fold / 2 - 0.02], [0, y1 - 0.02, z + fold / 2 - 0.02], [0, y1 - 0.02, z - fold / 2 + 0.02]], 0.035, o), paint, 0, 0, 0, D);
        add(new THREE.PlaneGeometry(fold - 0.06, y1 - sill - 0.06).rotateY(Math.PI / 2), glass, 0, (y1 + sill) / 2, z, D);
      }
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6), chrome, -0.05, 1.45, -dl + 0.08, D);
      add(new THREE.CylinderGeometry(0.012, 0.012, y1 - y0, 6), chrome, 0.012, (y1 + y0) / 2, -fold, D); }
    for (let i = 0; i < 2; i++) add(RB(0.34 - i * 0.12, 0.05, 0.8, 0.02), chrome, W / 2 - 0.16 - i * 0.06 + (1 - i) * 0.0, base - 0.12 + i * 0.2, (doorZ0 + doorZ1) / 2);
    this.doorT = 0; this.doorWant = 0;
    this.wheels = []; this.front = [];
    for (const [sx, sz] of [[-1, 2.1], [1, 2.1], [-1, -2.0], [1, -2.0]]) {
      const holder = new THREE.Group();
      holder.position.set(sx * 0.93, 0.42, sz);
      g.add(holder);
      const w = roadWheel(0.42, 0.25);
      holder.add(w);
      this.wheels.push(w);
      if (sz > 0) this.front.push(holder);
    }
    LT.build(g, 'minibus');
    consolidateFlat(g, 'minibus');
    this.exhaust = V(0.55 - 0.7, 0.32, -fz - 0.1);
    this.doorPos = V(0.55 + W / 2 + 0.55, 0, (doorZ0 + doorZ1) / 2); // where people stand to climb in (root space)
    this.len = L; this.half = W / 2; this.wheelR = 0.42;
  }
  foot(side, out) { return out.set(side * 0.14, this.floorY + 0.08, 2.62); }
  update(dt, speed, steer, riding, night = 0) {
    for (const w of this.wheels) w.rotation.x += (speed * dt) / this.wheelR;
    steerWheels(this, riding ? steer : 0, dt);
    this.wheelSteer.rotation.z = -(this.steerNow ?? 0) * 4;
    this.lights.update(dt, speed, steer, riding, night, riding && this.brake);
    this.cabinLight.emissiveIntensity = 0.2 + night * 2.2;
    this.speedo.userData.lit(night); this.fuel.userData.lit(night);
    this.speedo.userData.set(Math.abs(speed) * 3.6);
    this.doorT += (this.doorWant - this.doorT) * (1 - Math.exp(-dt * 5));
    this.door.rotation.y = this.doorT * 1.35;
    this.body.position.y = riding && Math.abs(speed) > 0.1 ? Math.sin(performance.now() * 0.025) * 0.006 : 0;
  }
}

// ---------------- e-rickshaw ----------------
// The battery tuk-tuk of every Indian town: a sky-blue body on three small wheels, a white fibre canopy on
// thin pillars, open sides, the driver up front on a bike-style seat with handlebars, and two benches behind
// facing each other — two passengers on each, four at most. It hums instead of putt-putting.
const _greet = new Map();
function greetMat(color) { // the greeting painted across the back
  if (_greet.has(color)) return _greet.get(color);
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#' + new THREE.Color(color).multiplyScalar(0.82).getHexString(); x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 30px Georgia, serif'; x.fillText('Safe journey', 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  _greet.set(color, new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
  return _greet.get(color);
}
export const ERICK = { saddle: V(0, 0.86, 0.5), bar: V(0, 1.12, 0.92) };
export class ERickshaw {
  constructor({ color = '#2a9fd0', trim = '#e8382f' } = {}) {
    this.kind = 'erick';
    this.L = ERICK;
    const paint = paintM(color, { dust: 0.7 }), white = paintM('#f3f2ec', { gloss: 0.5, dust: 0.35 }), red = std(trim, { roughness: 0.4 }), { black, chrome, rubber, glass } = M;
    const seatM = std('#7a1e22', { roughness: 0.45 }), seatM2 = std('#3a2a20', { roughness: 0.5 });
    const floorM = std('#3a3c3e', { roughness: 0.8, metalness: 0.3 });
    const LT = (this.lights = new Lights());
    this.root = new THREE.Group();
    const g = new THREE.Group();
    this.root.add(g);
    this.body = g;
    const add = (geo, m, x = 0, y = 0, z = 0, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = m !== glass; o.receiveShadow = true; p.add(o); return o; };
    const W = 1.12, F = 0.45; // body width, floor top
    this.floorY = F;
    // chassis, floor and the step boards along both sides
    add(RB(W - 0.1, 0.12, 2.5, 0.03), black, 0, 0.33, -0.2);
    add(RB(W, 0.05, 2.0, 0.02), floorM, 0, F - 0.025, -0.45);
    for (const sx of [-1, 1]) add(RB(0.16, 0.035, 0.7, 0.01), chrome, sx * (W / 2 + 0.05), 0.36, -0.42);
    // ---- the back tub: one curved panel round the rear bench, cut away over the wheels, with a red belt; a low
    // sill joins it to the panel behind the driver
    const arches = [[-0.82, 0.26, 0.31]], P = plan({ w: W / 2 + 0.05, zf: -0.32, zb: -1.46, rf: 0.05, rb: 0.13, bowB: 0.02, cuts: [...archCuts(arches), -0.95], step: 0.3 }), K = (x) => faceZ(P, x, false), edge = archEdge(0.32, arches);
    const T = tail(P, -0.38), top = (p) => F + 0.33 + 0.3 * Math.max(0, Math.min(1, (-0.95 - p.z) / 0.35));
    add(shell(T, edge, top, { t: 0.028, tuck: 0.02, rows: 6, loop: false }), paint);
    add(strip(T, [[-0.032, 0], [0.012, -0.006], [0.018, 0.012], [0.012, 0.03], [-0.032, 0.034]].map(([o, y]) => [o, (p) => top(p) + y - 0.004])), white);
    add(strip(T.filter((p) => edge(p) < F + 0.1), halfRound(F + 0.12, 0.05, 0.008)), red);
    for (const sx of [-1, 1]) {
      add(archLip(sx * (W / 2 + 0.046), -0.82, 0.26, 0.31, 0.014), white); add(archWell(sx * (W / 2 - 0.05), -0.82, 0.26, 0.305, 0.2), M.dark);
      add(new THREE.PlaneGeometry(0.17, 0.2), M.dark, sx * (W / 2 - 0.03), 0.16, -1.14);
      add(RB(0.05, 0.42, 0.42, 0.02), paint, sx * W / 2, F + 0.17, 0.12); add(RB(0.055, 0.05, 0.42, 0.01), red, sx * W / 2, F + 0.12, 0.12);
      add(RB(0.05, 0.16, 0.76, 0.02), paint, sx * W / 2, F - 0.05, 0.0); add(RB(0.012, 0.03, 0.74, 0.005), chrome, sx * (W / 2 + 0.027), F + 0.01, 0.0);
    }
    // ---- the nose: a curved fairing open to the driver behind, its lower edge lifting over the front wheel
    const N = plan({ w: (z) => 0.46 - 0.05 * Math.max(0, z - 0.8), zf: 1.27, zb: 0.7, rf: 0.27, rb: 0.02, bowF: 0.04, step: 0.2, corner: 7 }), NA = nose(N, 0.78), NF = (x) => faceZ(N, x);
    add(shell(NA, (p) => 0.36 + 0.2 * Math.max(0, (p.z - 0.86) / 0.4) ** 1.5, 1.1, { t: 0.025, tuck: 0.05, bulge: 0.02, rows: 7, loop: false }), paint);
    add(strip(NA, [[-0.028, 1.09], [0.01, 1.085], [0.018, 1.1], [0.01, 1.118], [-0.028, 1.12]]), white); add(lid(N, 1.114, { from: 0.84, crown: 0.02, rows: 3 }), white);
    add(strip(NA, halfRound(0.72, 0.05, 0.008)), red);
    add(RB(0.62, 0.1, 0.12, 0.04), black, 0, 1.08, 0.83);
    // the dash: a working speedometer and a battery gauge, a key, a forward/reverse rocker and a row of switches,
    // a little framed picture with a marigold garland round it
    this.speedo = makeGauge(0.052, 60);
    this.speedo.position.set(-0.09, 1.1, 0.766); this.speedo.rotation.y = Math.PI; g.add(this.speedo);
    this.batt = makeGauge(0.04, 4, { labels: ['E', '', '½', '', 'F'], caption: 'BATT' });
    this.batt.position.set(0.05, 1.1, 0.766); this.batt.rotation.y = Math.PI; g.add(this.batt);
    this.batt.userData.set(3.1);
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
    { const n = [0, 0, 1], b = 0.42, y0 = 1.13, y1 = 1.79, z0 = 1.0, z1 = 0.94, c = [[-b, y0, z0], [b, y0, z0], [b + 0.05, y1, z1], [-b - 0.05, y1, z1]];
      add(pane(...c, 0.05, n), glass); add(frame([c[0], [0, y0, z0 + 0.05], c[1], c[2], [0, y1, z1 + 0.05], c[3]], 0.034, n), black);
      add(rod([0.02, 1.74, z1 + 0.075], [-0.16, 1.36, z0 + 0.06], 0.007), black); add(bar([-0.06, 1.6, z1 + 0.09], [-0.2, 1.24, z0 + 0.06], 0.01, 0.024, n), rubber); }
    // pillars, roof and the luggage rail
    for (const sx of [-1, 1]) {
      for (const z of [0.22, -1.38]) add(new THREE.CylinderGeometry(0.022, 0.022, 1.36, 8), chrome, sx * (W / 2 - 0.03), F + 0.73 + (z > 0 ? 0 : 0.03), z);
      add(new THREE.CylinderGeometry(0.016, 0.016, 1.55, 8).rotateX(Math.PI / 2), chrome, sx * (W / 2 - 0.03), 1.5, -0.58); // grab rail
    }
    { const R = plan({ w: W / 2 + 0.1, zf: 1.18, zb: -1.56, rf: 0.16, rb: 0.12, bowF: 0.05, step: 0.6, corner: 5 }); // the white fibre roof, its edge turned down, a red lip at the front
      add(roof(R, 1.83, 0.09, 0.045, 3), white); add(strip(around(R), [[-0.02, 1.795], [0.006, 1.797], [0.01, 1.815], [0.0, 1.835]], { loop: true }), white); add(strip(nose(R, 0.95), halfRound(1.835, 0.05, 0.016)), red); }
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 2.3, 6).rotateX(Math.PI / 2), chrome, sx * 0.5, 1.965, -0.25);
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
    // the back: lamps in round bezels, the plate, a painted greeting, a bumper bar
    for (const sx of [-1, 1]) {
      add(RB(0.1, 0.25, 0.03, 0.02), black, sx * 0.48, F + 0.27, K(0.48) - 0.006);
      LT.add('tail', lensGeo(0.038, 0.35).rotateY(Math.PI), sx * 0.48, F + 0.345, K(0.48) - 0.02); LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.034, 0.35).rotateY(Math.PI), sx * 0.48, F + 0.265, K(0.48) - 0.02); LT.add('rev', lensGeo(0.028, 0.35).rotateY(Math.PI), sx * 0.48, F + 0.195, K(0.48) - 0.02);
    }
    add(strip(tail(P, -1.3), halfRound(0.38, 0.06, 0.05)), black);
    const NP = PL(true); add(NP.geo(0.4, 0.1, true), NP.material, 0, F + 0.2, K(0) - 0.012); add(NP.geo(0.32, 0.08), NP.material, 0, 0.63, NF(0) + 0.012);
    add(new THREE.PlaneGeometry(0.62, 0.16).rotateY(Math.PI), greetMat(color), 0, F + 0.44, K(0) - 0.008);
    // wheels: two at the back on a solid axle, one up front in the fork
    this.wheels = [];
    for (const sx of [-1, 1]) {
      const w = wheelMesh(0.25, 0.12);
      w.position.set(sx * (W / 2 - 0.03), 0.25, -0.82);
      g.add(w);
      this.wheels.push(w);
    }
    // headlamp, indicators
    add(new THREE.CylinderGeometry(0.098, 0.106, 0.07, 22).rotateX(Math.PI / 2), white, 0, 0.88, NF(0) + 0.01); add(new THREE.TorusGeometry(0.09, 0.015, 8, 22), chrome, 0, 0.88, NF(0) + 0.045);
    LT.add('head', lensGeo(0.086, 0.35), 0, 0.88, NF(0) + 0.036);
    for (const sx of [-1, 1]) { LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.034, 0.5), sx * 0.3, 0.95, NF(0.3) + 0.006); add(new THREE.TorusGeometry(0.036, 0.007, 6, 14), chrome, sx * 0.3, 0.95, NF(0.3) + 0.008); }
    this.fork = new THREE.Group();
    this.fork.position.set(0, 0.95, 0.98);
    g.add(this.fork);
    const fw = wheelMesh(0.25, 0.11);
    fw.position.set(0, 0.25 - 0.95, 0.12);
    this.fork.add(fw);
    this.wheels.push(fw);
    add(guard(0.272, 0.16, 0.12, Math.PI * 0.86, { lip: 0.045 }), white, 0, 0.25 - 0.95, 0.12, this.fork);
    const by = ERICK.bar.y - 0.95, bz = ERICK.bar.z - 0.98;
    add(mergeGeometries([
      new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8).rotateZ(Math.PI / 2).translate(0, by, bz),
      rod([0, by, bz], [0, -0.42, 0.05], 0.022, 8), ...[-1, 1].map((q) => rod([q * 0.075, -0.7, 0.12], [q * 0.06, -0.4, 0.05], 0.017, 8)),
    ]), chrome, 0, 0, 0, this.fork);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10).rotateZ(Math.PI / 2), rubber, sx * 0.27, by, bz, this.fork);
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.3, 6), chrome, sx * 0.3, by + 0.15, bz + 0.02, this.fork);
      add(new THREE.CylinderGeometry(0.062, 0.05, 0.02, 16).rotateX(Math.PI / 2), black, sx * 0.32, by + 0.31, bz + 0.03, this.fork); add(new THREE.CircleGeometry(0.055, 16).rotateY(Math.PI), M.mirror, sx * 0.32, by + 0.31, bz + 0.018, this.fork);
    }
    LT.build(g, 'erick');
    consolidateFlat(g, 'erick'); consolidateFlat(this.fork, 'erickF');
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
    this.steerNow = (this.steerNow ?? 0.25) + ((riding ? steer * 1.2 : 0.25) - (this.steerNow ?? 0.25)) * (1 - Math.exp(-dt * 10));
    this.fork.rotation.y = this.steerNow;
    this.lights.update(dt, speed, riding ? steer : 0, riding, night, riding && this.brake);
    this.speedo.userData.lit(night); this.batt.userData.lit(night);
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

// ---------------- tractors ----------------
// A village tractor: a long bonnet with the grille and two lamps, big lugged rear tyres under curved mudguards,
// small front wheels that steer, the tall exhaust stack, an open seat with the steering wheel raked up in front.
// With a trolley hitched behind: a high-sided steel box on two wheels, loaded with hay, sugarcane or bricks, that
// swings a little behind the tractor round the bends. Built like the other carts: the driver's seat is `driverSeat`.
const std2 = (c) => paintM(c, { gloss: 0.5, side: THREE.DoubleSide });
const _badges = new Map();
function badgeMat(color) { // the model's number down the side of the bonnet
  if (_badges.has(color)) return _badges.get(color);
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d'); g.fillStyle = '#f2efe6'; g.fillRect(0, 0, 128, 32); g.fillStyle = color; g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.fillText('TR 575', 64, 24);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  _badges.set(color, new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
  return _badges.get(color);
}
export function makeTractor({ color = '#c0281e', trolley = false, load = 'hay', trolleyColor = '#2f6a9a', canopy = false } = {}) {
  const root = new THREE.Group();
  // everything sprung sits in the chassis (it shakes with the running engine); the wheels hang from the root
  const chassis = new THREE.Group(); root.add(chassis);
  const body = paintM(color, { gloss: 0.6 }), dark = std('#1e1d1c', { roughness: 0.9 }), steel = std('#9a9ea2', { metalness: 0.7, roughness: 0.35 });
  const rim = std('#d8a820', { roughness: 0.45 }), LT = new Lights(), TL = new Lights();
  const add = (geo, m, x = 0, y = 0, z = 0, p = chassis) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
  // the bonnet: a rounded sheet, higher at the driver's end, open along the engine's sides; the grille in its nose
  const BP = plan({ w: (z) => 0.35 - 0.03 * Math.max(0, z / 1.45), zf: 1.46, zb: -0.12, rf: 0.1, rb: 0.03, bowF: 0.04, step: 0.3 }), bt = (p) => 1.33 - 0.06 * Math.max(0, (p.z + 0.1) / 1.55) ** 1.5, bb = (p) => (p.z < 1.28 && Math.abs(p.nx) > 0.6 ? 0.92 : 0.66), NF = (x) => faceZ(BP, x);
  add(shell(around(BP), bb, bt, { round: 0.09, rows: 8 }), body); add(lid(BP, bt, { inset: 0.09, crown: 0.035 }), body);
  { const q = nose(BP, 1.3).filter((p) => Math.abs(p.x) < 0.27); add(strip(q, [[0.003, 0.7], [0.008, 0.71], [0.008, 1.12], [0.003, 1.13]]), dark);
    for (let i = 0; i < 9; i++) add(strip(q, halfRound(0.735 + i * 0.046, 0.013, 0.02, 0.004)), steel); add(bar([0, 0.7, NF(0) + 0.012], [0, 1.13, NF(0) + 0.012], 0.03, 0.025, [0, 0, 1]), body); }
  for (const sx of [-1, 1]) { const z = NF(0.24); add(new THREE.CylinderGeometry(0.082, 0.088, 0.05, 20).rotateX(Math.PI / 2), body, sx * 0.23, 1.2, z); add(new THREE.TorusGeometry(0.074, 0.011, 6, 20), steel, sx * 0.23, 1.2, z + 0.026); LT.add('head', lensGeo(0.07, 0.35), sx * 0.23, 1.2, z + 0.02); }
  add(new THREE.BoxGeometry(0.5, 0.5, 0.9), dark, 0, 0.72, 0.6); // the engine
  for (const sx of [-1, 1]) { add(RB(0.06, 0.16, 0.7, 0.02), steel, sx * 0.27, 0.8, 0.66); for (let i = 0; i < 4; i++) add(rod([sx * 0.26, 0.86, 0.42 + i * 0.16], [sx * 0.3, 0.72, 0.42 + i * 0.16], 0.016, 6), steel); }
  add(RB(0.82, 0.5, 0.95, 0.06), body, 0, 0.85, -0.5); // gearbox and body
  add(new THREE.CylinderGeometry(0.045, 0.05, 0.85, 8), dark, 0.26, 1.68, 0.95); // the exhaust stack
  add(new THREE.CylinderGeometry(0.065, 0.045, 0.1, 8), dark, 0.26, 2.12, 0.95);
  // the seat: a pressed steel pan with a padded cushion and a low curved back
  add(loft([[-0.9, 1.3, 0.12, 0.02, 2.6], [-0.86, 1.4, 0.2, 0.13, 3], [-0.8, 1.38, 0.215, 0.15, 3], [-0.76, 1.3, 0.12, 0.06, 2.6]], 16), dark);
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
    for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.01, 0.035, 0.32), dark, sx * 0.342, 1.16 - k * 0.05, 1.02);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8).rotateX(Math.PI / 2), dark, sx * 0.22, 0.62, 1.2);
  }
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateZ(Math.PI / 2), steel, -0.3, 0.72, 0.85);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), steel, 0.3, 0.55, 0.55);
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.6, 14).rotateZ(Math.PI / 2), body, 0, 1.2, -0.1);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), steel, 0.18, 1.39, -0.1);
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 8), steel, 0, 1.11, -0.62);
  add(RB(0.46, 0.07, 0.4, 0.03), dark, 0, 1.27, -0.62);
  const N = PL(false); add(N.geo(0.36, 0.09), N.material, 0, 0.56, 1.695); add(N.geo(0.3, 0.075, true), N.material, -0.8, 1.0, -1.232);
  // a little hinged rain cap on top of the stack, that chatters open with every puff of exhaust
  const flap = add(new THREE.CylinderGeometry(0.068, 0.068, 0.012, 10), steel, 0, 0, 0);
  flap.geometry.translate(0, 0, 0.066); flap.position.set(0.26, 2.18, 0.89); flap.userData.keep = true;
  // the tail lamps and a drawbar pin at the back, the PTO shaft's guard
  add(new THREE.CylinderGeometry(0.09, 0.07, 0.18, 10).rotateX(Math.PI / 2), steel, 0, 0.62, -1.08);
  for (const sx of [-1, 1]) {
    // the mudguards: a curved sheet over each tyre with its edges rolled down, closed on the inside
    add(guard(0.8, 0.46, 0.16, Math.PI * 0.94, { lip: 0.035, crown: 0.02, n: 24 }), std2(color), sx * 0.8, 0.68, -0.55);
    add(new THREE.RingGeometry(0.42, 0.8, 22, 1, 0.16, Math.PI * 0.94 - 0.16).rotateY(-Math.PI / 2), std2(color), sx * 0.575, 0.68, -0.55);
    add(new THREE.BoxGeometry(0.3, 0.04, 0.3), steel, sx * 0.38, 0.5, -0.3); // the footplates
  }
  const wheels = [], steer = [], pivots = [];
  const tyreRub = std('#1a1918', { roughness: 0.95 });
  const tyre = (r, w, x, y, z, parent = root, kind = 'rear') => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot);
    const wg = new THREE.Group(); pivot.add(wg);
    if (kind === 'road') { wg.add(wheelMesh(r, w, tyreRub, std(trolleyColor, { roughness: 0.5 }))); }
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
    const ww = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18).rotateZ(Math.PI / 2), tyreRub);
    ww.position.set(-0.11, 0, 0); ww.castShadow = true; wheels[sx < 0 ? 0 : 1].g.add(ww);
  }
  add(new THREE.BoxGeometry(0.16, 0.12, 0.5), steel, 0, 0.5, -1.15); // the hitch
  // the working details: front ballast weights on a bumper bar, the oil-bath air cleaner's cup on the bonnet, a
  // little dashboard with two dials, a white stripe and the model badge down each side of the bonnet, the
  // three-point lift arms and top link at the back, lamps and red reflectors on the mudguards, a toolbox, steps
  const white = std('#f2efe6', { roughness: 0.5 }), black = dark;
  add(new THREE.BoxGeometry(0.9, 0.1, 0.16), dark, 0, 0.6, 1.6);
  for (let i = 0; i < 6; i++) add(RB(0.115, 0.26, 0.17, 0.03), dark, -0.36 + i * 0.145, 0.72, 1.745);
  add(rod([-0.4, 0.86, 1.745], [0.4, 0.86, 1.745], 0.018, 8), steel);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 10), dark, -0.22, 1.47, 1.15);
  add(new THREE.CylinderGeometry(0.09, 0.07, 0.12, 12), std('#d8dade', { metalness: 0.4, roughness: 0.4, transparent: true, opacity: 0.8 }), -0.22, 1.66, 1.15);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), steel, 0.12, 1.33, 1.25); // radiator cap
  add(RB(0.5, 0.24, 0.16, 0.03), dark, 0, 1.36, 0.0); // the dashboard
  const speedo = makeGauge(0.05, 40), temp = makeGauge(0.04, 4, { labels: ['C', '', '', '', 'H'], caption: 'TEMP' }); temp.userData.set(9);
  for (const [q, x] of [[speedo, 0.09], [temp, -0.09]]) { q.position.set(x, 1.42, -0.085); q.rotation.set(0.25, Math.PI, 0); chassis.add(q); q.traverse((n) => { n.userData.keep = true; }); }
  const badge = badgeMat(color);
  for (const sx of [-1, 1]) {
    add(bar([sx * 0.351, 1.215, -0.05], [sx * 0.33, 1.175, 1.3], 0.04, 0.008, [sx, 0, 0]), white);
    const bd = add(new THREE.PlaneGeometry(0.34, 0.085), badge, sx * 0.353, 1.06, 0.42); bd.rotation.y = sx * (Math.PI / 2 - 0.02);
    // lamps on the mudguards: a work lamp facing forward, an indicator, a round red one behind
    add(rod([sx * 0.8, 1.38, -0.2], [sx * 0.8, 1.5, -0.2], 0.012), dark); add(lathe([[0.02, 0], [0.05, 0.02], [0.066, 0.07]], 16).rotateX(Math.PI / 2), dark, sx * 0.8, 1.53, -0.25); LT.add('head', lensGeo(0.062, 0.3), sx * 0.8, 1.53, -0.182);
    LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.03, 0.5), sx * 0.95, 1.5, -0.27); add(rod([sx * 0.95, 1.44, -0.29], [sx * 0.95, 1.5, -0.29], 0.03, 10), dark);
    add(RB(0.2, 0.09, 0.04, 0.015), dark, sx * 0.8, 1.12, -1.225); LT.add('tail', lensGeo(0.034, 0.4).rotateY(Math.PI), sx * 0.84, 1.12, -1.243); LT.add(sx > 0 ? 'l' : 'r', lensGeo(0.028, 0.4).rotateY(Math.PI), sx * 0.75, 1.12, -1.243);
    add(new THREE.BoxGeometry(0.06, 0.06, 0.5), steel, sx * 0.3, 0.62, -1.25).rotation.x = 0.25; // lift arms
    add(new THREE.BoxGeometry(0.22, 0.03, 0.14), steel, sx * 0.42, 0.34, -0.2); // the steps up
  }
  add(new THREE.BoxGeometry(0.06, 0.06, 0.45), steel, 0, 0.98, -1.2).rotation.x = -0.35; // top link
  add(RB(0.28, 0.2, 0.42, 0.02), dark, -0.8, 1.595, -0.62); // toolbox on the mudguard
  add(new THREE.BoxGeometry(0.85, 0.08, 0.08), steel, 0, 0.36, 1.15); // the front axle
  // the rear wheels' hubs, and a lever or two by the seat
  for (const sx of [-1, 1]) { add(new THREE.CylinderGeometry(0.12, 0.12, 0.44, 10).rotateZ(Math.PI / 2), steel, sx * 0.84, 0.66, -0.55); }
  for (const [x, z, h] of [[0.26, -0.45, 0.45], [0.3, -0.62, 0.35], [-0.26, -0.5, 0.4]]) { add(new THREE.CylinderGeometry(0.012, 0.012, h, 5), steel, x, 1.1 + h / 2, z).rotation.x = 0.2; add(new THREE.SphereGeometry(0.03, 8, 6), black, x, 1.1 + h, z + 0.04); }
  if (canopy) {
    // a sun canopy on four thin posts (an older tractor's rig, sewn from tarpaulin)
    for (const x of [-0.56, 0.56]) { add(rod([x, 1.42, -1.0], [x, 2.6, -1.0], 0.018, 7), dark); add(rod([x, 1.35, 0.1], [x, 2.6, 0.12], 0.018, 7), dark); add(rod([x, 2.6, -1.1], [x, 2.6, 0.25], 0.014, 6), dark); }
    const cl = std('#2a4a6a', { roughness: 0.9, side: THREE.DoubleSide });
    add(sheet(8, 10, (i, j) => { const u = i / 8, v = j / 10, x = (v - 0.5) * 1.34, z = -1.16 + u * 1.5, e = Math.abs(v - 0.5) > 0.45 ? 0.09 : 0; return [x, 2.66 - e + 0.05 * (1 - (2 * v - 1) ** 2) - 0.045 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI), z]; }), cl);
  }
  let trol = null, len = 3.2, back = -1.4;
  if (trolley) {
    // the trolley: pivots on the hitch; its box, its wheels and its load
    trol = new THREE.Group(); trol.position.set(0, 0, -1.4); root.add(trol);
    const tm = paintM(trolleyColor, { gloss: 0.3 });
    // an A-shaped drawbar to the hitch's ring, a jack; the bed on its sills with ribbed, flared sides and a
    // tailboard on hinges and chains
    for (const s of [-1, 1]) add(bar([s * 0.03, 0.6, 0.0], [s * 0.5, 0.86, -1.15], 0.07, 0.1, [0, 1, 0]), dark, 0, 0, 0, trol);
    add(new THREE.TorusGeometry(0.06, 0.02, 6, 14).rotateX(Math.PI / 2), steel, 0, 0.6, 0.04, trol); add(rod([0.16, 0.3, -0.5], [0.16, 0.9, -0.5], 0.025, 8), steel, 0, 0, 0, trol); add(rod([0.16, 0.3, -0.5], [0.16, 0.28, -0.5], 0.07, 10), steel, 0, 0, 0, trol);
    add(new THREE.BoxGeometry(2.0, 0.07, 3.0), tm, 0, 1.02, -2.5, trol);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.13, 3.0), dark, s * 0.5, 0.92, -2.5, trol); for (const z of [-1.3, -2.2, -3.0, -3.8]) add(new THREE.BoxGeometry(1.9, 0.07, 0.08), dark, 0, 0.955, z, trol);
    for (const s of [-1, 1]) {
      add(bar([s * 0.98, 1.05, -2.5], [s * 1.05, 1.6, -2.5], 3.0, 0.04), tm, 0, 0, 0, trol); add(bar([s * 1.055, 1.6, -1.0], [s * 1.055, 1.6, -4.0], 0.06, 0.07), tm, 0, 0, 0, trol);
      for (let i = 0; i < 7; i++) add(bar([s * 1.005, 1.05, -1.06 - i * 0.48], [s * 1.075, 1.58, -1.06 - i * 0.48], 0.06, 0.035), i % 3 ? tm : dark, 0, 0, 0, trol);
      add(rod([s * 1.02, 1.55, -4.0], [s * 0.85, 1.2, -4.06], 0.008, 5), steel, 0, 0, 0, trol);
    }
    for (const z of [-1.0, -4.0]) { add(new THREE.BoxGeometry(2.02, 0.54, 0.04), tm, 0, 1.33, z, trol); for (const y of [1.1, 1.33, 1.56]) add(new THREE.BoxGeometry(2.04, 0.04, 0.02), tm, 0, y, z + Math.sign(z + 2.5) * 0.028, trol); }
    for (const x of [-0.6, 0.6]) add(RB(0.08, 0.12, 0.05, 0.01), dark, x, 1.08, -4.04, trol);
    add(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8).rotateZ(Math.PI / 2), dark, 0, 0.48, -2.6, trol); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.07, 0.03, 0.9 - i * 0.22), dark, s * 0.75, 0.62 + i * 0.035, -2.6, trol);
    for (const sx of [-1, 1]) { const w = tyre(0.48, 0.24, sx * 1.12, 0.48, -2.6, trol, 'road'); w.userData.trolley = true; add(guard(0.56, 0.32, 0.25, Math.PI - 0.25, { lip: 0.03 }), std2(trolleyColor), sx * 1.13, 0.48, -2.6, trol); }
    for (const s of [-1, 1]) { add(RB(0.24, 0.12, 0.03, 0.02), dark, s * 0.8, 1.2, -4.03, trol); TL.add('tail', lensGeo(0.04, 0.4).rotateY(Math.PI), s * 0.85, 1.2, -4.047); TL.add(s > 0 ? 'l' : 'r', lensGeo(0.034, 0.4).rotateY(Math.PI), s * 0.755, 1.2, -4.047); }
    { const N2 = PL(true); add(N2.geo(0.4, 0.1, true), N2.material, 0, 1.22, -4.035, trol); }
    if (load === 'hay') { // heaped loose, bulging over the sides, stray wisps sticking out, a rope over the top
      const lump = (x, z) => 0.09 * Math.sin(x * 5.1 + z * 2.3) + 0.07 * Math.sin(z * 4.7 - x * 3.1) + 0.04 * Math.sin(x * 13 + z * 11);
      const top = (u, v) => { const x = u * 1.22, z = v * 1.62, k = (1 - Math.abs(u) ** 3.2) * (1 - Math.abs(v) ** 4); return [x * (1 - 0.1 * (1 - k)), 1.42 + 0.95 * k ** 0.7 + lump(x, z) * k ** 0.5, z - 2.5]; };
      add(sheet(30, 22, (i, j) => top(1 - (2 * j) / 22, 1 - (2 * i) / 30), { flip: true }), std('#c9a550', { roughness: 1, side: THREE.DoubleSide }), 0, 0, 0, trol);
      const wisps = []; for (let i = 0; i < 170; i++) { const r = (k) => ((Math.sin(i * 127.1 + k * 311.7) * 43758.5) % 1 + 1) % 1, p = top((r(1) * 2 - 1) * 0.96, (r(2) * 2 - 1) * 0.96), h = 0.1 + r(3) * 0.14; wisps.push(rod([p[0], p[1] - 0.04, p[2]], [p[0] * (1 + r(4) * 0.12) + (r(5) - 0.5) * 0.2, p[1] + h * (r(6) - 0.25), p[2] + (r(7) - 0.5) * 0.3], 0.007, 3, 0.002)); }
      add(mergeGeometries(wisps), std('#dcc074', { roughness: 1 }), 0, 0, 0, trol);
      for (const v of [-0.4, 0.4]) add(pipe([-1, -0.8, -0.4, 0, 0.4, 0.8, 1].map((u) => { const p = top(u * 0.98, v); return [p[0] * 1.01, p[1] + 0.015, p[2]]; }), 0.012, 5, 24), std('#6a4a2a', { roughness: 0.95 }), 0, 0, 0, trol);
    }
    else if (load === 'cane') { const cane = std('#8a9a4a', { roughness: 0.8 }); for (let i = 0; i < 26; i++) add(new THREE.CylinderGeometry(0.035, 0.035, 3.2, 5).rotateX(Math.PI / 2), cane, -0.8 + (i % 9) * 0.2, 1.15 + Math.floor(i / 9) * 0.12, -2.5, trol); add(ellipsoid(0.95, 0.25, 1.5, 10, 6), std('#6a8a3a', { roughness: 0.9 }), 0, 1.5, -2.5, trol); }
    else { const brick = std('#a8452a', { roughness: 0.95 }); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) add(new THREE.BoxGeometry(0.55, 0.22, 0.85), brick, -0.62 + i * 0.41, 1.17 + j * 0.0, -1.5 - j * 0.98, trol); add(new THREE.BoxGeometry(1.8, 0.25, 2.8), brick, 0, 1.4, -2.5, trol); }
    len = 6.6; back = -5.4;
  }
  LT.build(chassis, 'tractor'); if (trol) TL.build(trol, 'trolley');
  consolidateFlat(chassis, `tractor${canopy ? 'C' : ''}`); if (trol) consolidateFlat(trol, `trolley${load}`);
  const front = 1.55, mid = (front + back) / 2;
  // the body's centre sits ahead of the seat: a vehicle frame with the seat at driverSeat
  let t = Math.random() * 10, steerNow = 0;
  return {
    kind: 'tractor', tractor: true, trolley: !!trolley, load: trolley ? load : null, root, driverSeat: new THREE.Vector3(0, 1.26, -0.62), seats: [], len, half: 1.05, wheelR: 0.68, mid,
    lamp: LT.sets[0]?.[1].material, exhaust: new THREE.Vector3(0.26, 2.15, 0.95), wheels: pivots,
    update(dt, speed, steerA = 0, riding = false, night = 0) {
      t += dt;
      for (const w of wheels) w.g.rotation.x += (speed * dt) / w.r;
      steerNow += (steerA * 0.9 - steerNow) * (1 - Math.exp(-dt * 8));
      for (const p of steer) p.rotation.y = steerNow;
      swSpin.rotation.z = -steerNow * 2.4;
      if (trol) trol.rotation.y += (-steerA * 0.55 * Math.min(1, Math.abs(speed) / 3) - trol.rotation.y) * Math.min(1, dt * 2.5);
      LT.update(dt, speed, steerA, riding || speed > 0.05, night, riding && this.brake); TL.update(dt, speed, steerA, riding || speed > 0.05, night, riding && this.brake);
      speedo.userData.lit(night); temp.userData.lit(night); speedo.userData.set(Math.abs(speed) * 3.6);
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
