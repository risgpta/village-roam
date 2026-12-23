// The coachbuilder's bench: curved body panels, glass, lamps, wheels' arches, paint and number plates, shared by
// every vehicle. Bodies are made as smooth sheets drawn round a plan (the outline seen from above): the lower
// panels rise from the sill, or from the curve of a wheel arch, to the waistline; the bonnet, the boot and the
// roof run across from one side to the other. Materials are shared by all the vehicles; a lamp switches on by
// changing from the unlit shared material to the lit one, so no vehicle needs lamps of its own.
import * as THREE from 'three';
import { mergeGeometries, keepArrays } from './merge.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------- materials ----------------
const mats = new Map();
function shared(Kind, tag, o) {
  const k = tag + JSON.stringify(o);
  if (!mats.has(k)) mats.set(k, new Kind(o));
  return mats.get(k);
}
// plain material: shared between everything of the same colour and finish (one with a texture is its own)
export const std = (c, o = {}) => (Object.values(o).some((v) => v && v.isTexture) ? new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o }) : shared(THREE.MeshStandardMaterial, 's', { color: c, roughness: 0.6, ...o }));

// Paint: a coloured coat under a clear gloss, and the dust of the lanes on it — a film that thickens toward the
// sills, patchy, and dulls the shine where it lies.
function dusty(m, amount = 1) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uDust = { value: amount };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBodyP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBodyP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBodyP; uniform float uDust;
        float dh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dh(i), dh(i + vec2(1, 0)), f.x), mix(dh(i + vec2(0, 1)), dh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 dq = vec2(vBodyP.z + vBodyP.x * 0.7, vBodyP.y);
        float dPatch = dn(dq * 2.3) * 0.6 + dn(dq * 7.0) * 0.4;
        float dFilm = uDust * (smoothstep(0.85, 0.15, vBodyP.y) * (0.12 + 0.55 * dPatch) + 0.03 * dPatch);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.33, 0.21), clamp(dFilm, 0.0, 0.7));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, clamp(dFilm * 1.3, 0.0, 1.0));')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
        material.clearcoat *= 1.0 - clamp(dFilm * 1.5, 0.0, 0.9);
        #endif`);
  };
  m.customProgramCacheKey = () => 'dusty';
  return m;
}
const paints = new Map();
export function newPaint(color, { gloss = 0.9, dust = 1, side = THREE.FrontSide } = {}) {
  return dusty(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).multiplyScalar(0.82), roughness: 0.46, metalness: 0, clearcoat: gloss, clearcoatRoughness: 0.12, side }), dust);
}
export function paintM(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!paints.has(k)) paints.set(k, newPaint(color, o));
  return paints.get(k);
}
export const M = {
  get chrome() { return std('#dfe3e6', { metalness: 1, roughness: 0.16 }); },
  get steel() { return std('#b9bdc0', { metalness: 0.75, roughness: 0.38 }); },
  get black() { return std('#17171a', { roughness: 0.55 }); }, // (plastic, painted ironwork)
  get rubber() { return std('#1c1b1a', { roughness: 0.92 }); },
  get dark() { return std('#0d0d0d', { roughness: 0.95, side: THREE.DoubleSide }); }, // (inside the wheel arches, under the floor)
  get trim() { return std('#34302c', { roughness: 0.8 }); },
  get mirror() { return std('#c4d6e0', { metalness: 1, roughness: 0.05 }); },
  // window glass: a faint green-blue tint you can see through both ways, with the sky on it
  get glass() { return shared(THREE.MeshPhysicalMaterial, 'glass', { color: '#8fa9ae', roughness: 0.04, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, forceSinglePass: true }); },
};

// ---------------- lamps ----------------
let _lens = null;
// a lamp's lens: the reflector's bright ring, the bulb in the middle, the fluted glass over it
function lensTex() {
  if (_lens) return _lens;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  for (const [t, col] of [[0, '#ffffff'], [0.14, '#fffdf2'], [0.2, '#a7aaa8'], [0.42, '#d9dcdc'], [0.7, '#b4b9bb'], [0.9, '#f2f4f4'], [1, '#7e8385']]) gr.addColorStop(t, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  for (let x = 4; x < 128; x += 8) { g.fillStyle = 'rgba(40,50,56,0.20)'; g.fillRect(x, 0, 1.6, 128); g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(x + 2, 0, 1.6, 128); }
  g.fillStyle = 'rgba(40,50,56,0.18)'; for (const y of [40, 88]) g.fillRect(0, y, 128, 2);
  _lens = new THREE.CanvasTexture(c); _lens.colorSpace = THREE.SRGBColorSpace;
  return _lens;
}
const lampM = new Map();
function lampMat(k) {
  if (lampM.has(k)) return lampM.get(k);
  const S = (o) => new THREE.MeshStandardMaterial({ roughness: 0.18, ...o });
  const m = {
    head0: () => S({ color: '#ffffff', map: lensTex(), metalness: 0.25, emissive: '#fff2d0', emissiveMap: lensTex(), emissiveIntensity: 0.1 }),
    head1: () => S({ color: '#fff6dc', map: lensTex(), emissive: '#ffe6aa', emissiveMap: lensTex(), emissiveIntensity: 5 }),
    tail0: () => S({ color: '#a81410', emissive: '#6a0806', emissiveIntensity: 0.35 }),
    tail1: () => S({ color: '#c4201c', emissive: '#ff2a1a', emissiveIntensity: 0.9 }),
    tail2: () => S({ color: '#e0201a', emissive: '#ff1206', emissiveIntensity: 2.4 }),
    rev0: () => S({ color: '#dfe3e4' }),
    rev1: () => S({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 2.5 }),
    ind0: () => S({ color: '#d9780c', emissive: '#7a3a04', emissiveIntensity: 0.35 }),
    ind1: () => S({ color: '#ffa21a', emissive: '#ff8a10', emissiveIntensity: 3.6 }),
  }[k]();
  lampM.set(k, m);
  return m;
}
// Every lamp on one vehicle: add lenses by what they do (head, tail, rev, l, r), then build(), then update()
// each frame. Side lamps and indicators are merged, so the whole set is at most five meshes.
const LAMP_GEO = new Map(); // (one of each kind of vehicle's lamps, shared by all of that kind)
export class Lights {
  constructor() { this.geos = {}; this.sets = []; this.t = 0; this.turnT = 0; this.v = 0; this.hold = 0; }
  add(role, geo, x = 0, y = 0, z = 0) { (this.geos[role] ??= []).push(geo.translate(x, y, z)); return this; }
  build(parent, kind = null) {
    for (const [role, list] of Object.entries(this.geos)) {
      const key = kind && kind + role;
      const geo = (key && LAMP_GEO.get(key)) || (list.length > 1 ? mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))) : list[0]);
      if (key) LAMP_GEO.set(key, keepArrays(geo));
      const mesh = new THREE.Mesh(geo, lampMat({ head: 'head0', tail: 'tail0', rev: 'rev0', l: 'ind0', r: 'ind0' }[role]));
      mesh.userData.keep = true; mesh.receiveShadow = true;
      parent.add(mesh); this.sets.push([role, mesh]);
    }
    this.geos = {};
    return this;
  }
  // on: being driven (by the boy, or along the road). Brake lamps come on with the pedal, and for the traffic
  // whenever it slows; the indicators blink while the wheels are held over in a slow turn.
  update(dt, speed, steer = 0, on = false, night = 0, brake = false) {
    this.t += dt;
    const slow = dt > 0 ? (Math.abs(this.v) - Math.abs(speed)) / dt : 0; this.v = speed;
    if (slow > 1.4) this.hold = 0.35; else this.hold -= dt;
    this.turnT = on && Math.abs(steer) > 0.2 && Math.abs(speed) < 9 ? this.turnT + dt : 0;
    const braking = brake || (this.hold > 0 && (on || Math.abs(speed) > 0.05)), blink = this.turnT > 0.25 && (this.t * 1.5) % 1 < 0.55;
    for (const [role, mesh] of this.sets) {
      const k = role === 'head' ? (night ? 'head1' : 'head0') : role === 'tail' ? (braking ? 'tail2' : night ? 'tail1' : 'tail0') : role === 'rev' ? (speed < -0.1 ? 'rev1' : 'rev0') : blink && (role === 'l' ? steer > 0 : steer < 0) ? 'ind1' : 'ind0';
      if (mesh.userData.k !== k) { mesh.userData.k = k; mesh.material = lampMat(k); }
    }
  }
}
// a round lamp glass: a shallow dome facing +z, the lens drawn across it
export function lensGeo(r, bulge = 0.25, segs = 20) {
  const g = new THREE.SphereGeometry(r, segs, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, bulge), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + (p.getX(i) / r) * 0.5, 0.5 + (p.getY(i) / r) * 0.5);
  return g;
}

// ---------------- number plates ----------------
// a made-up number plate: random letters and digits, never a real registration code (the first letter is
// one no real region code starts with)
export function randomPlate() {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ', F = 'EFQVXYZ', r = (s) => s[Math.floor(Math.random() * s.length)], d = () => Math.floor(Math.random() * 10);
  return Math.random() < 0.5 ? `${r(F)}${r(L)}${r(L)} ${1 + Math.floor(Math.random() * 9)}${d()}${d()}${d()}` : `${r(F)}${r(L)} ${d()}${1 + Math.floor(Math.random() * 9)} ${r(L)}${r(L)}`;
}
// sixteen made-up numbers on one picture: black on yellow for whatever carries passengers or goods, black on
// white for the rest; each vehicle's plates are cut from it
let plateMat = null, plateN = 0;
export function plateSlot(yellow) {
  if (!plateMat) {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const x = (i % 2) * 256, y = (i >> 1) * 64;
      g.fillStyle = i % 2 ? '#eeeade' : '#efc21c'; g.fillRect(x, y, 256, 64);
      g.strokeStyle = '#161616'; g.lineWidth = 4; g.strokeRect(x + 5, y + 5, 246, 54);
      g.fillStyle = '#161616'; g.font = 'bold 37px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(randomPlate(), x + 128, y + 34, 226);
      g.fillStyle = '#8a8a86'; for (const bx of [16, 240]) { g.beginPath(); g.arc(x + bx, y + 32, 4, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(120,90,50,0.22)'; g.fillRect(x, y + 46, 256, 18); // (road dirt along the bottom)
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    plateMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }); plateMat.userData.plates = true;
  }
  const i = (plateN++ % 8) * 2 + (yellow ? 0 : 1), u0 = (i % 2) * 0.5, v1 = 1 - (i >> 1) / 8;
  return {
    material: plateMat,
    geo(w = 0.42, h = 0.105, back = false) {
      const p = new THREE.PlaneGeometry(w, h), uv = p.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * 0.5, v1 - (1 - uv.getY(k)) / 8);
      return back ? p.rotateY(Math.PI) : p;
    },
  };
}

// ---------------- sheets ----------------
// a smooth sheet through a grid of points: f(i, j) gives [x, y, z]; its face looks along (d/dj × d/di)
export function sheet(nu, nv, f, { loop = false, flip = false, uv = null } = {}) {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3), uvs = new Float32Array((nu + 1) * (nv + 1) * 2), idx = [];
  let k = 0, q = 0;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const p = f(i, j);
    pos[k++] = p[0]; pos[k++] = p[1]; pos[k++] = p[2];
    const t = uv ? uv(p, i, j) : [i / nu, j / nv]; uvs[q++] = t[0]; uvs[q++] = t[1];
  }
  const at = (i, j) => (loop ? i % nu : i) * (nv + 1) + j;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The outline of a body from above: from the middle of the back, up the +x side, to the middle of the front.
// w: half width (a number, or half width at each z); zf, zb: the ends; rf, rb: corner radii; bowF, bowB: how far
// the front and back bulge at the middle; cuts: places along the side that must have a point (an arch's edges,
// a pillar, the edge of the bonnet).
export function plan({ w, zf, zb, rf = 0.25, rb = 0.25, bowF = 0, bowB = 0, cuts = [], step = 0.3, corner = 5 }) {
  const W = typeof w === 'function' ? w : () => w, pts = [];
  const bow = (x, hw, b) => b * (1 - (x / hw) ** 2);
  const wb = W(zb + rb), wf = W(zf - rf);
  for (const t of [0, 0.35, 0.7]) { const x = t * (wb - rb); pts.push([x, zb - bow(x, wb, bowB)]); }
  for (let i = 0; i <= corner; i++) { const a = (i / corner) * (Math.PI / 2); pts.push([wb - rb + Math.sin(a) * rb, zb + rb - Math.cos(a) * rb - bow(wb - rb + Math.sin(a) * rb, wb, bowB) * (1 - i / corner)]); }
  const zs = new Set(), z0 = zb + rb, z1 = zf - rf, n = Math.max(1, Math.round((z1 - z0) / step));
  for (let i = 1; i < n; i++) zs.add(z0 + ((z1 - z0) * i) / n);
  const must = cuts.filter((z) => z > z0 && z < z1);
  const list = [...must, ...[...zs].filter((z) => !must.some((c) => Math.abs(c - z) < step * 0.35))].sort((a, b) => a - b);
  for (const z of list) pts.push([W(z), z]);
  for (let i = 0; i <= corner; i++) { const a = (i / corner) * (Math.PI / 2); pts.push([wf - rf + Math.cos(a) * rf, zf - rf + Math.sin(a) * rf + bow(wf - rf + Math.cos(a) * rf, wf, bowF) * (i / corner)]); }
  for (const t of [0.7, 0.35, 0]) { const x = t * (wf - rf); pts.push([x, zf + bow(x, wf, bowF)]); }
  // the outward normal at each point
  const P = pts.map(([x, z]) => ({ x, z }));
  P.forEach((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let nx = b.z - a.z, nz = -(b.x - a.x);
    if (i === 0) { nx = 0; nz = -1; } else if (i === P.length - 1) { nx = 0; nz = 1; }
    const l = Math.hypot(nx, nz) || 1; p.nx = nx / l; p.nz = nz / l;
  });
  return P;
}
// both sides: on round the front and back down the -x side
export const around = (P) => [...P, ...P.slice(1, -1).reverse().map((p) => ({ x: -p.x, z: p.z, nx: -p.nx, nz: p.nz }))];
// where the front (or back) face of the plan is at some x
export function faceZ(P, x, front = true) {
  const L = front ? [...P].reverse() : P; x = Math.abs(x);
  for (let i = 1; i < L.length; i++) if (L[i].x >= x) { const a = L[i - 1], b = L[i], t = (x - a.x) / (b.x - a.x || 1); return a.z + (b.z - a.z) * t; }
  return L[L.length - 1].z;
}
// the lower edge of a body with wheel arches cut in it: arches [[z, y, r], …]
export const archCuts = (arches) => arches.flatMap(([z, , r]) => [z - r - 0.002, ...[-1, -0.94, -0.82, -0.6, -0.32, 0, 0.32, 0.6, 0.82, 0.94, 1].map((t) => z + t * r), z + r + 0.002]);
export const archEdge = (sill, arches) => (p) => {
  let y = sill;
  if (Math.abs(p.nx) > 0.7) for (const [z, cy, r] of arches) { const d = r * r - (p.z - z) ** 2; if (d >= -1e-6) y = Math.max(y, cy + Math.sqrt(Math.max(0, d))); }
  return y;
};
const num = (f) => (typeof f === 'function' ? f : () => f);

// The body's sides: a sheet round the plan from its lower edge to its upper. round: the radius of the shoulder at
// the top; tuck: how far the sill is drawn in under; t: thickness (an inner skin and rims, for a body seen from inside)
export function shell(P, bot, top, { round = 0, tuck = 0, bulge = 0, t = 0, rows = 7, loop = true, out = 0 } = {}) {
  const B = num(bot), T = num(top), n = P.length;
  const inset = (y, y0, y1) => {
    const d = y1 - y;
    let k = -out;
    if (round && d < round) k += round - Math.sqrt(Math.max(0, round * round - (round - d) ** 2));
    const h = Math.min(1, Math.max(0, (y - y0) / Math.max(0.05, y1 - y0)));
    if (tuck) k += tuck * (1 - h) ** 3;
    if (bulge) k -= bulge * Math.sin(Math.min(1, h) * Math.PI);
    return k;
  };
  const sillY = Math.min(...P.map((p) => B(p)));
  const vs = []; // rows bunched at the shoulder
  if (round) { const m = Math.max(2, rows - 4); for (let j = 0; j <= m; j++) vs.push([0, j / m]); for (const a of [0.35, 0.65, 0.88, 1]) vs.push([1, a]); } else for (let j = 0; j <= rows; j++) vs.push([0, j / rows]);
  const at = (i, j, extra) => {
    const p = P[i % n], y0 = B(p), y1 = T(p), sh = Math.min(round, (y1 - y0) * 0.6), [k, a] = vs[j];
    const y = round ? (k ? y1 - sh * (1 - Math.sin(a * Math.PI / 2)) : y0 + (y1 - sh - y0) * a) : y0 + (y1 - y0) * a;
    const o = inset(y, sillY, y1) + extra;
    return [p.x - p.nx * o, y, p.z - p.nz * o];
  };
  const nu = loop ? n : n - 1, nv = vs.length - 1, out1 = sheet(nu, nv, (i, j) => at(i, j, 0), { loop });
  if (!t) return out1;
  const inn = sheet(nu, nv, (i, j) => at(i, j, t), { loop, flip: true });
  const rimT = sheet(nu, 1, (i, j) => at(i, nv, j * t), { loop }), rimB = sheet(nu, 1, (i, j) => at(i, 0, (1 - j) * t), { loop });
  const parts = [out1, inn, rimT, rimB];
  if (!loop) parts.push(sheet(nv, 1, (j, k) => at(0, j, (1 - k) * t), { flip: true }), sheet(nv, 1, (j, k) => at(nu, j, k * t), { flip: true }));
  return mergeGeometries(parts);
}
// (a crown rises from nothing at the very front and back of the plan)
const endOf = (P) => { const a = P[0].z, b = P[P.length - 1].z; return (z) => { const t = Math.min(1, Math.max(0, Math.min(z - a, b - z) / 0.35)); return 1 - (1 - t) ** 2; }; };
// The top of a body between two places along it (a bonnet, a boot, a whole roof): from the shoulder on one side
// straight across to the other, a little higher in the middle. inset: where the shell's shoulder ends
export function lid(P, top, { from = -1e9, to = 1e9, inset = 0, crown = 0.03, rows = 5 } = {}) {
  const T = num(top), Q = P.filter((p) => p.z >= from - 1e-4 && p.z <= to + 1e-4), n = Q.length - 1, parts = [], ends = endOf(P);
  for (const s of [1, -1]) parts.push(sheet(n, rows, (i, j) => {
    const p = Q[i], a = j / rows, x = (p.x - p.nx * inset) * (1 - a);
    return [s * x, T(p) + crown * (1 - (1 - a) ** 2) * ends(p.z), p.z - p.nz * inset];
  }, { flip: s < 0 }));
  return mergeGeometries(parts);
}
// a roof: the gutter's edge rounding over into a gently crowned top, closed underneath by whatever lining is fitted
export function roof(P, y, r, crown = 0.04, rows = 4) {
  const n = P.length - 1, parts = [], over = 5, ends = endOf(P);
  for (const s of [1, -1]) parts.push(sheet(n, over + rows, (i, j) => {
    const p = P[i], a = Math.min(1, j / over) * Math.PI / 2, o = r * (1 - Math.cos(a)), b = Math.max(0, j - over) / rows;
    return [s * (p.x - p.nx * o) * (1 - b), y + r * 0.75 * Math.sin(a) + crown * (1 - (1 - b) ** 2) * ends(p.z), p.z - p.nz * o];
  }, { flip: s < 0 }));
  return mergeGeometries(parts);
}
// a strip that follows the plan standing a little proud of it: a bumper, a belt line, a rubbing strip, a grille
// bar. sel picks which points of the plan it covers; prof its outline [[out, y], …] from the bottom up
export function band(P, prof, { loop = false } = {}) {
  return sheet(loop ? P.length : P.length - 1, prof.length - 1, (i, j) => { const p = P[i % P.length], [o, y] = prof[j]; return [p.x + p.nx * o, num(y)(p), p.z + p.nz * o]; }, { loop });
}
export const halfRound = (y, h, out, back = -0.01) => [[back, y - h / 2], [out * 0.75, y - h * 0.42], [out, y - h * 0.18], [out, y + h * 0.18], [out * 0.75, y + h * 0.42], [back, y + h / 2]];
// the lot of the plan's points past some z (and, with within, no further out than x): round the nose or the tail
export const nose = (P, z) => around(P).filter((p) => p.z > z), tail = (P, z) => { const A = around(P), k = A.findIndex((p) => p.z >= z), e = A.length - 1 - [...A].reverse().findIndex((p) => p.z >= z); return [...A.slice(e + 1), ...A.slice(0, k)]; };
// a painted panel laid on the side: its picture the right way round on both sides, cut away round the arches
export function sidePanel(P, side, z0, z1, y0, y1, bot = null, out = 0.004) {
  const Q = P.filter((p) => p.z >= z0 - 1e-3 && p.z <= z1 + 1e-3 && Math.abs(p.nx) > 0.7), za = Q[0].z, zb = Q[Q.length - 1].z, B = bot ?? (() => y0);
  return sheet(Q.length - 1, 1, (i, j) => { const p = Q[i], yb = Math.min(y1, Math.max(y0, B(p))); return [side * (p.x + out), j ? y1 : yb, p.z]; }, { flip: side < 0, uv: (p) => [side > 0 ? (zb - p[2]) / (zb - za) : (p[2] - za) / (zb - za), (p[1] - y0) / (y1 - y0)] });
}

// ---------------- sticks, panes and trim ----------------
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
const vec = (a) => (a.isVector3 ? a : V(a[0], a[1], a[2]));
// a square bar from a to b: w across, d deep (out faces the way it is deep)
export function bar(a, b, w, d = w, out = [1, 0, 0]) {
  a = vec(a); b = vec(b);
  _d.subVectors(b, a); const L = _d.length(); _d.normalize(); _w.set(...out); _u.crossVectors(_w, _d).normalize(); _w.crossVectors(_d, _u);
  _m.makeBasis(_w, _d, _u);
  return new THREE.BoxGeometry(d, L, w).applyMatrix4(_m).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
export function rod(a, b, r, segs = 6, r2 = r) {
  a = vec(a); b = vec(b); _d.subVectors(b, a); const L = _d.length();
  return new THREE.CylinderGeometry(r2, r, L, segs).applyQuaternion(_q.setFromUnitVectors(_u.set(0, 1, 0), _d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
// a bent tube through some points
export function pipe(pts, r, segs = 6, n = pts.length * 5, closed = false) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(vec), closed, 'centripetal'), n, r, segs, closed); }
// a pane through four corners (a, b along the bottom, c, d back along the top), gently curved outward along n
export function pane(a, b, c, d, bow = 0, n = [0, 0, 1], cells = 6) {
  [a, b, c, d] = [a, b, c, d].map(vec); const N = vec(n);
  return sheet(bow ? cells : 1, bow ? 3 : 1, (i, j) => {
    const u = i / (bow ? cells : 1), v = j / (bow ? 3 : 1), k = bow * (1 - (2 * u - 1) ** 2);
    const f = (x) => (a[x] * (1 - u) + b[x] * u) * (1 - v) + (d[x] * (1 - u) + c[x] * u) * v + N[x] * k;
    return [f('x'), f('y'), f('z')];
  });
}
// a rubber seal (or a chrome one) round a pane
export function frame(pts, w = 0.02, out = [0, 0, 1]) { return mergeGeometries(pts.map((p, i) => bar(p, pts[(i + 1) % pts.length], w, w, out))); }
// a wheel arch: its rolled lip, and the dark well inside
export function archLip(x, z, y, r, t = 0.018) { return new THREE.TorusGeometry(r, t, 5, 18, Math.PI).rotateY(Math.PI / 2).translate(x, y, z); }
export function archWell(x, z, y, r, w) {
  const s = Math.sign(x);
  return mergeGeometries([new THREE.CylinderGeometry(r, r, w, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, y, z), new THREE.CircleGeometry(r, 16, 0, Math.PI).rotateY(s * Math.PI / 2).translate(x - s * w / 2, y, z)]);
}
// a mudguard: a strip of round the wheel from angle a0 to a1 (measured up from the front), its edges turned down
export function guard(r, w, a0, a1, { lip = 0.02, crown = 0.012, n = 16, x = 0, y = 0, z = 0 } = {}) {
  const prof = [[-w / 2, -lip], [-w / 2, 0], [-w * 0.25, crown * 0.8], [0, crown], [w * 0.25, crown * 0.8], [w / 2, 0], [w / 2, -lip]];
  return sheet(n, prof.length - 1, (i, j) => { const a = a0 + ((a1 - a0) * i) / n, [px, pr] = prof[j]; return [x + px, y + Math.sin(a) * (r + pr), z + Math.cos(a) * (r + pr)]; });
}
// A rounded solid lofted along z through some sections: [z, middle y, half width, half height, squareness]
// (2 = an ellipse, 3 and up = squarer). A tank, a saddle, a crankcase, a side panel.
export function loft(st, seg = 18, { x = 0, sub = 3 } = {}) {
  const n = (st.length - 1) * sub, rows = [];
  const mix = (k, t) => { const i = Math.min(st.length - 2, Math.floor(t)), f = t - i, p = (j) => st[Math.max(0, Math.min(st.length - 1, j))][k] ?? 2.2, a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2); return Math.max(k === 2 || k === 3 ? 0.001 : -1e9, b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))); };
  for (let i = 0; i <= n; i++) { const t = (i / n) * (st.length - 1); rows.push([0, 1, 2, 3, 4].map((k) => mix(k, t))); }
  const g = sheet(seg, n, (i, j) => {
    const [z, y, w, h, q] = rows[j], a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / q;
    return [x + Math.sign(c) * Math.abs(c) ** e * w, y + Math.sign(s) * Math.abs(s) ** e * h, z];
  }, { loop: true, flip: true });
  const caps = [0, n].map((j) => sheet(seg, 1, (i, k) => { const p = g.attributes.position, q = (i % seg) * (n + 1) + j, [z, y] = rows[j]; return k ? [x, y, z] : [p.getX(q), p.getY(q), p.getZ(q)]; }, { loop: true, flip: j === n }));
  return mergeGeometries([g, ...caps]);
}
