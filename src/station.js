// Railway stations: Sonpur, a small country station in its valley beyond the western tunnel, and two little
// halts on the Noorpur–Mariapur line. Each has a raised platform (a step up along the back), yellow name
// boards at both ends, a tin shelter with benches, lamp posts; Sonpur also has its station house with the
// ticket window, a chai stall and a water tap. People wait on the platform with their bundles; when a train
// stands at the platform, passengers climb down from the coach doors and walk off home, and the waiting
// ones walk to the doors and board — up to 40 aboard a train.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Person } from './people.js';
import { streetLight } from './lights.js';
import { colliders, surfaces, heightAt, groundHeight, TRACK_Y } from './world.js';

export const CAPACITY = 40;
const RAIL_TOP = TRACK_Y + 0.42;
const TOP = RAIL_TOP + 0.45; // platform surface
const EDGE = 1.75; // from the track centre to the platform edge
const MATS = new Map();
const mat = (c, r = 0.8, o = {}) => {
  const k = c + r + JSON.stringify(o);
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: r, ...o }));
  return MATS.get(k);
};
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// platform paving: square stone tiles, slightly varied
let _pave = null;
function paveMat() {
  if (_pave) return _pave;
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9d968a'; g.fillRect(0, 0, w, h);
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453, r = k - Math.floor(k);
      g.fillStyle = `rgb(${158 + r * 22},${151 + r * 20},${139 + r * 18})`;
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  _pave = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
  return _pave;
}
// the facing wall of the platform toward the track: old red brick
let _brick = null;
function brickMat() {
  if (_brick) return _brick;
  const t = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#d2c6b4'; g.fillRect(0, 0, w, h);
    const bh = h / 8, bw = w / 4;
    for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
      const k = Math.sin(r * 31.7 + c * 11.3) * 9999, q = k - Math.floor(k);
      g.fillStyle = `rgb(${150 + q * 30},${70 + q * 20},${52 + q * 14})`;
      g.fillRect(c * bw + (r % 2) * bw / 2 + 2, r * bh + 2, bw - 4, bh - 3);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2.5, 1);
  _brick = new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 });
  return _brick;
}
// the shelter roof: corrugated tin, painted red
let _tin = null;
function tinTex(len) {
  const t = canvasTex(64, 256, (g, w, h) => {
    for (let y = 0; y < h; y++) { const v = 0.5 + 0.5 * Math.sin((y / h) * Math.PI * 2 * 16); g.fillStyle = `rgb(${120 + v * 40},${38 + v * 14},${30 + v * 10})`; g.fillRect(0, y, w, 1); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, len / 2.4);
  return t;
}
// the fretted wooden valance along the front of the roof, white with a zig-zag edge
let _val = null;
function valanceTex() {
  if (_val) return _val;
  _val = canvasTex(128, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#f4efe2'; g.fillRect(0, 0, w, h * 0.45);
    g.fillStyle = '#2f6b4a'; g.fillRect(0, h * 0.12, w, h * 0.08);
    g.fillStyle = '#f4efe2';
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * 32, h * 0.44); g.lineTo(i * 32 + 16, h * 0.95); g.lineTo(i * 32 + 32, h * 0.44); g.fill(); }
    g.fillStyle = '#c4241c'; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(i * 32 + 16, h * 0.55, 3.5, 0, 7); g.fill(); }
  });
  _val.wrapS = THREE.RepeatWrapping;
  return _val;
}
function clockTex() {
  return canvasTex(128, 128, (g, w) => {
    g.fillStyle = '#fbf8ef'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
    g.strokeStyle = '#1a1a1a'; g.lineWidth = 5; g.stroke();
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.lineWidth = i % 3 ? 2 : 4; g.beginPath(); g.moveTo(64 + Math.sin(a) * 50, 64 - Math.cos(a) * 50); g.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58); g.stroke(); }
    g.lineCap = 'round';
    g.lineWidth = 6; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.sin(0.3 * 6.28) * 30, 64 - Math.cos(0.3 * 6.28) * 30); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.sin(0.83 * 6.28) * 46, 64 - Math.cos(0.83 * 6.28) * 46); g.stroke();
    g.fillStyle = '#c4241c'; g.beginPath(); g.arc(64, 64, 4, 0, 7); g.fill();
  });
}
function timetableTex(name) {
  return canvasTex(256, 320, (g, w, h) => {
    g.fillStyle = '#f6f3ea'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d4f8a'; g.fillRect(0, 0, w, 56);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold 22px Arial'; g.fillText('TIME TABLE', w / 2, 26); g.font = 'bold 16px Arial'; g.fillText(name.toUpperCase(), w / 2, 47);
    g.fillStyle = '#222'; g.font = '15px Arial'; g.textAlign = 'left';
    const rows = [['Passenger', '06:40'], ['Local', '08:15'], ['Ring Train', '09:30'], ['Valley Mail', '11:05'], ['Passenger', '13:20'], ['Local', '15:45'], ['Ring Train', '17:10'], ['Passenger', '19:30']];
    rows.forEach(([n, t], i) => { const y = 84 + i * 29; g.fillText(n, 20, y); g.textAlign = 'right'; g.fillText(t, w - 20, y); g.textAlign = 'left'; g.strokeStyle = '#ccc'; g.beginPath(); g.moveTo(14, y + 9); g.lineTo(w - 14, y + 9); g.stroke(); });
  });
}
// small enamel signs: white capitals on a coloured plate
const SIGNS = new Map();
function signTex(text, bg) {
  const k = text + bg;
  if (!SIGNS.has(k)) SIGNS.set(k, canvasTex(512, 96, (g, w, h) => {
    g.fillStyle = '#f2efe6'; g.fillRect(0, 0, w, h); g.fillStyle = bg; g.fillRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 60; g.font = `bold ${fs}px Arial, sans-serif`; while (g.measureText(text).width > w - 40 && fs > 20) { fs -= 4; g.font = `bold ${fs}px Arial, sans-serif`; }
    g.fillText(text, w / 2, h / 2 + 2);
  }));
  return SIGNS.get(k);
}
// the canopy roof: corrugated sheets, painted a dull red, on a 6 m sheet (shared by every station)
let _roof = null;
function roofMat() {
  if (_roof) return _roof;
  const t = canvasTex(64, 256, (g, w, h) => { for (let y = 0; y < h; y++) { const v = 0.5 + 0.5 * Math.sin((y / h) * Math.PI * 2 * 20); g.fillStyle = `rgb(${118 + v * 38},${44 + v * 14},${34 + v * 10})`; g.fillRect(0, y, w, 1); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  _roof = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
  return _roof;
}
let _valM = null;
function valanceMat() {
  if (_valM) return _valM;
  const t = valanceTex().clone(); t.needsUpdate = true; t.repeat.set(5, 1);
  _valM = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
  return _valM;
}
// the classic yellow station board: the name in big black letters, on two lines if it's long
function boardTex(en) {
  return canvasTex(512, 200, (g, w, h) => {
    g.fillStyle = '#f2c418'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1a1a1a'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#141414'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const t = en.toUpperCase(), room = w - 48, fit = (s, px) => { g.font = `bold ${px}px Arial, sans-serif`; const m = g.measureText(s).width; return m > room ? Math.floor((px * room) / m) : px; };
    let lines = [t];
    if (fit(t, 76) < 60 && t.includes(' ')) { const sp = [...t].map((c, i) => (c === ' ' ? i : -1)).filter((i) => i > 0); const i = sp.reduce((a, b) => (Math.abs(b - t.length / 2) < Math.abs(a - t.length / 2) ? b : a)); lines = [t.slice(0, i), t.slice(i + 1)]; }
    const px = Math.min(...lines.map((s) => fit(s, lines.length > 1 ? 66 : 76)));
    g.font = `bold ${px}px Arial, sans-serif`;
    lines.forEach((s, i) => g.fillText(s, w / 2, lines.length > 1 ? 62 + i * 78 : h / 2 + 4));
  });
}
const SKIN = ['#8a5a3c', '#7a4c33', '#6e4530', '#a06a48', '#5e3a28', '#93613f', '#7f5238', '#b07a52'];
const outfit = (i) => {
  const k = i % 5;
  if (k === 1 || k === 3) {
    const S = [['#d4a017', '#b3202c'], ['#3c6e47', '#2e8b57'], ['#7a2b6e', '#c2185b'], ['#1e6fa8', '#f2b705'], ['#e0612b', '#2e3fa8']][i % 5];
    return { dress: 'saree', k: 0.9 + (i % 3) * 0.02, top: S[0], bottom: S[1], veil: i % 2 === 0, skin: SKIN[(i + 3) % 8] };
  }
  if (k === 4 && i % 3 === 0) return { dress: 'shorts', k: 0.68, headScale: 1.22, top: ['#f4f4f0', '#e0612b', '#2e8b57'][i % 3], bottom: '#2a3a6a', skin: SKIN[(i + 5) % 8], sleeves: 'short' };
  return { dress: ['kurta', 'pants', 'dhoti'][i % 3], top: ['#f4f2ec', '#8fa6c4', '#e9dcc3', '#c9b27a', '#b9c7a5', '#d8a0a0'][i % 6], bottom: ['#f4f1e8', '#3a3a42', '#efece4'][i % 3], skin: SKIN[i % 8], mustache: i % 4 !== 3, sleeves: i % 2 ? 'short' : undefined, headwear: [undefined, 'cap', 'turban', 'topi'][i % 4], turban: ['#e07a1e', '#f2efe6', '#c0392b', '#ffffff'][i % 4] };
};
const CARRY = [null, 'bundle', 'potHead', null, 'bundle', null, null, 'hay'];

// one station (or halt) beside one track
const _m4 = new THREE.Matrix4();
function buildStation(scene, train, h, hooks, line = [train]) {
  const T = train.tk;
  const big = !!h.big, house = big || !!h.house, island2 = !!h.island2;
  const L = h.L ?? (big ? 170 : 100), W = h.W ?? (big ? 6.5 : 4.2);
  const side = h.side;
  // the station's frame: u along the track (from the platform centre), v out from the track centre
  const frame = (u) => {
    const q = T.path.at(h.s + u);
    return { x: q.x, z: q.z, tx: q.tx, tz: q.tz, nx: -q.tz * side, nz: q.tx * side, rot: Math.atan2(q.tx, q.tz) };
  };
  const at = (u, v) => { const f = frame(u); return { x: f.x + f.nx * v, z: f.z + f.nz * v }; };
  const group = new THREE.Group();
  group.userData.stream = true;
  scene.add(group);
  // Everything that stands still is merged by material: a piece is modelled in the station's own frame (local
  // +x away from the track, +z along it, y the real height) and put at (u, v).
  const B = new Map();
  const put = (geo, m, u, v, y, yaw = 0) => {
    const f = frame(u), p = at(u, v);
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(_m4.makeRotationY(f.rot + (side > 0 ? Math.PI : 0) + yaw).setPosition(p.x, y, p.z));
    let l = B.get(m); if (!l) B.set(m, (l = [])); l.push(g);
  };
  const flush = () => {
    for (const [m, list] of B) {
      const o = new THREE.Mesh(mergeGeometries(list), m);
      o.castShadow = !m.userData.noShadow; o.receiveShadow = true;
      group.add(o);
    }
    B.clear();
  };
  const box = (w, hh, d) => new THREE.BoxGeometry(w, hh, d);
  const cyl = (r0, r1, hh, n = 10) => new THREE.CylinderGeometry(r0, r1, hh, n);
  const M = {
    pave: paveMat(), brick: brickMat(), cope: mat('#d6cfbf', 0.9), yellow: mat('#f0d23a', 0.7), white: mat('#f2efe6', 0.6),
    green: mat('#2f6b4a', 0.6), post: mat('#4a5560', 0.5, { metalness: 0.4 }), wood: mat('#6a4a2c', 0.75), dark: mat('#2a2a2a', 0.6),
    step: mat('#938b7f', 0.95), cream: mat('#e9d6a4', 0.9), maroon: mat('#7a2a1e', 0.7), tile: mat('#9a3a26', 0.7), steel: mat('#5a6470', 0.55, { metalness: 0.45 }),
    glassD: mat('#2a3238', 0.25, { metalness: 0.2 }), tap: mat('#c0c4c8', 0.3, { metalness: 0.8 }), blue: mat('#1d4f8a', 0.6), red: mat('#b8241c', 0.6), sand: mat('#d9c39a', 1),
    roof: roofMat(), valance: valanceMat(), bin: mat('#2f6b4a', 0.6), pot: mat('#b0582e', 0.85), leaf: mat('#3f7a2e', 0.9), flower: mat('#e0412b', 0.8), concrete: mat('#b5aea2', 0.95),
  };
  M.yellow.userData.noShadow = true; M.valance.userData.noShadow = true;
  let benches = [], lampMats = [];
  const fixtures = []; // (spots along the platform where something stands: nobody waits there)
  const SL = house ? 60 : W >= 6 ? 36 : 20; // the canopy's length
  const FW = W; // the platform's width
  // (the junction's island platform is built once, by the Mariapur line's halt; the main line's shares it)
  if (!h.island) {
    // ---- the platform, in 5 m slabs that follow the curve of the line ----
    for (let u = -L / 2; u < L / 2; u += 5) {
      const um = u + 2.5;
      const back = at(um, EDGE + W + 1.0), c = at(um, EDGE + W / 2);
      const gB = island2 ? Math.min(heightAt(c.x, c.z), TRACK_Y) : heightAt(back.x, back.z), gF = Math.min(heightAt(c.x, c.z), TRACK_Y);
      const base = Math.min(gB, gF) - 0.3;
      put(box(W, TOP - base, 5.06), M.pave, um, EDGE + W / 2, (TOP + base) / 2);
      // the edge toward the track (both edges, on an island): stone coping with a lip, a white line along its
      // nose, a yellow strip to stand behind, the old brick face below
      for (const [ve, dir] of island2 ? [[EDGE, 1], [EDGE + W, -1]] : [[EDGE, 1]]) {
        put(box(0.72, 0.14, 5.06), M.cope, um, ve + dir * 0.3, TOP - 0.06);
        put(box(0.08, 0.015, 5.06), M.white, um, ve + dir * 0.05, TOP + 0.012);
        put(box(0.32, 0.02, 5.06), M.yellow, um, ve + dir * 0.95, TOP + 0.011);
        put(box(0.12, TOP - 0.13 - base, 5.06), M.brick, um, ve + dir * 0.04, (TOP - 0.13 + base) / 2);
      }
      surfaces.push({ kind: 'b', x: c.x, z: c.z, rot: frame(um).rot, hw: W / 2, hd: 2.55, top: TOP });
      // steps along the back so you can walk up from the ground
      const rise = TOP - gB;
      if (!island2 && rise > 0.55) {
        const nSteps = Math.min(3, Math.ceil(rise / 0.55));
        for (let k = 1; k < nSteps; k++) {
          const top = gB + (rise * k) / nSteps, vv = EDGE + W + 0.45 + (nSteps - 1 - k) * 0.9;
          put(box(0.9, top - base, 5.06), M.step, um, vv, (top + base) / 2);
          const sc = at(um, vv);
          surfaces.push({ kind: 'b', x: sc.x, z: sc.z, rot: frame(um).rot, hw: 0.45, hd: 2.55, top });
        }
      }
    }
    // a ramp down off each end of the platform
    for (const e of [-1, 1]) {
      const n = 8, run = 6;
      for (let k = 0; k < n; k++) {
        const u = e * (L / 2 + (k + 0.5) * (run / n)), top = TOP - ((k + 1) * (TOP - TRACK_Y + 0.2)) / n;
        const c = at(u, EDGE + W / 2), base = Math.min(heightAt(c.x, c.z), TRACK_Y) - 0.3;
        put(box(W - 0.6, top - base, run / n + 0.02), M.concrete, u, EDGE + W / 2, (top + base) / 2);
        surfaces.push({ kind: 'b', x: c.x, z: c.z, rot: frame(u).rot, hw: W / 2 - 0.3, hd: run / n / 2 + 0.02, top });
      }
    }
    // ---- the canopy: cast-iron columns, brackets and beams, a corrugated roof, the fretted valance ----
    // On a side platform the columns stand toward the back and the roof slopes back from the track; on an island
    // they stand down the middle under a roof sloping in from both edges (rain runs to a gutter along the middle).
    const vCol = island2 ? EDGE + W / 2 : EDGE + W - 1.0, RH = TOP + 3.7;
    const v0 = EDGE + 0.45, v1 = island2 ? EDGE + W - 0.45 : EDGE + W + 0.35;
    for (let u = -SL / 2; u <= SL / 2 + 0.01; u += 6) {
      put(cyl(0.09, 0.11, RH - TOP - 0.3), M.post, u, vCol, (RH + TOP - 0.3) / 2);
      put(cyl(0.2, 0.22, 0.45), M.green, u, vCol, TOP + 0.22);
      put(cyl(0.16, 0.12, 0.2), M.green, u, vCol, RH - 0.42);
      // the beam across under the roof, and two struts up to it
      put(box(v1 - v0, 0.16, 0.12), M.green, u, (v0 + v1) / 2, RH - 0.26);
      for (const dv of [-1, 1]) {
        const reach = dv < 0 ? vCol - v0 - 0.3 : v1 - vCol - 0.3;
        if (reach < 0.6) continue;
        const len = Math.hypot(reach * 0.7, 0.9), g = box(0.07, len, 0.07).rotateZ(-dv * Math.atan2(reach * 0.7, 0.9));
        put(g, M.green, u, vCol + dv * reach * 0.35, RH - 0.75);
        fixtures.push(u);
      }
      colliders.push({ kind: 'c', ...at(u, vCol), r: 0.22, height: TOP + 3.5 });
    }
    // the roof sheets, 6 m at a time (so one texture serves every station)
    const segs = Math.round((SL + 2) / 6);
    for (let i = 0; i < segs; i++) {
      const u = -(SL + 2) / 2 + (i + 0.5) * ((SL + 2) / segs), len = (SL + 2) / segs + 0.02;
      if (island2) for (const dv of [-1, 1]) { const w = (v1 - v0) / 2, g = box(w, 0.05, len).rotateZ(dv * 0.07); put(g, M.roof, u, (v0 + v1) / 2 + dv * w / 2, RH + 0.02 + 0.035 * w); }
      else { const w = v1 - v0, g = box(w, 0.05, len).rotateZ(0.06); put(g, M.roof, u, (v0 + v1) / 2, RH + 0.04); }
      // the valance along the edge over the track (both edges on an island)
      for (const ve of island2 ? [v0, v1] : [v0]) { const vg = new THREE.PlaneGeometry(len, 0.55).rotateY(Math.PI / 2); put(vg, M.valance, u, ve, RH - 0.3); }
    }
    // a gutter and downpipes
    if (!island2) put(cyl(0.07, 0.07, SL + 2, 8).rotateX(Math.PI / 2), M.post, 0, v1, RH - 0.05);
    // ---- benches under the canopy: wooden slats on cast-iron legs, facing the track ----
    const vB = island2 ? EDGE + W / 2 + 0.75 : EDGE + W - 1.55;
    for (let u = -SL / 2 + 3; u < SL / 2 - 2; u += 6) {
      for (let k = 0; k < 3; k++) put(box(0.12, 0.04, 2.0), M.wood, u, vB - 0.2 + k * 0.14, TOP + 0.46);
      for (let k = 0; k < 2; k++) put(box(0.04, 0.12, 2.0), M.wood, u, vB + 0.24, TOP + 0.66 + k * 0.18);
      for (const dz of [-0.85, 0.85]) { put(box(0.5, 0.46, 0.06), M.dark, u + dz, vB, TOP + 0.23); put(box(0.06, 0.5, 0.06), M.dark, u + dz, vB + 0.25, TOP + 0.65); }
      for (const dz of [-0.5, 0.5]) benches.push({ u: u + dz, v: vB - 0.05 });
      colliders.push({ kind: 'b', ...at(u, vB), rot: frame(u).rot, hw: 0.28, hd: 1.0, height: TOP + 0.5, npcPass: true });
    }
    // ---- name boards: at both ends and in the middle of the back ----
    const bt = new THREE.MeshStandardMaterial({ map: boardTex(h.name), roughness: 0.6 });
    const boardAt = (u, v) => {
      for (const dz of [-1.5, 1.5]) put(cyl(0.06, 0.06, 2.7, 6), M.dark, u + dz, v, TOP + 1.35);
      put(box(0.06, 1.3, 3.3), M.dark, u, v, TOP + 2.55);
      for (const s of [-1, 1]) put(new THREE.PlaneGeometry(3.2, 1.22).rotateY(s * Math.PI / 2), bt, u, v + s * 0.035, TOP + 2.55);
      colliders.push({ kind: 'c', ...at(u, v), r: 0.3, height: TOP + 3 });
      fixtures.push(u - 1.5, u + 1.5);
    };
    for (const u of [-L / 2 + 8, L / 2 - 8]) boardAt(u, island2 ? EDGE + W / 2 : EDGE + W - 1.2);
    // ---- the clock, hung from the canopy, a face each way ----
    {
      const cm = new THREE.MeshStandardMaterial({ map: clockTex(), roughness: 0.4 });
      const vc = island2 ? EDGE + W / 2 : EDGE + 1.8;
      put(cyl(0.44, 0.44, 0.16, 24).rotateX(Math.PI / 2), M.dark, 3, vc, RH - 1.05);
      for (const d of [-1, 1]) put(new THREE.CircleGeometry(0.4, 24).rotateY(d < 0 ? Math.PI : 0).translate(0, 0, d * 0.085), cm, 3, vc, RH - 1.05);
      put(cyl(0.02, 0.02, 0.5, 6), M.post, 3, vc, RH - 0.6);
    }
    // ---- platform number boards hanging at each end of the canopy ----
    {
      const pm = new THREE.MeshStandardMaterial({ map: signTex(`PLATFORM ${h.pf ?? '1'}`, '#1d4f8a'), roughness: 0.6 });
      for (const u of [-SL / 2 + 1, SL / 2 - 1]) {
        const vc = island2 ? EDGE + W / 2 : EDGE + 2.0;
        put(box(1.9, 0.5, 0.05), M.dark, u, vc, RH - 0.75);
        for (const s of [-1, 1]) put(new THREE.PlaneGeometry(1.8, 0.42).rotateY(s < 0 ? Math.PI : 0).translate(0, 0, s * 0.03), pm, u, vc, RH - 0.75);
        for (const dz of [-0.7, 0.7]) put(cyl(0.012, 0.012, 0.45, 4), M.post, u + dz, vc, RH - 0.3);
      }
    }
    // ---- three lamp posts along the platform, their lamps reaching out over the edge ----
    for (const u of [-L * 0.38, h.fob ? SL / 2 + 20 : SL / 2 + 9, L * 0.38]) {
      const vl = island2 ? EDGE + W / 2 : EDGE + W - 0.45;
      const f = frame(u), p = at(u, vl), g = new THREE.Group(); g.position.set(p.x, TOP, p.z); g.rotation.y = f.rot; group.add(g);
      const sl = streetLight({ height: 5.4, reach: island2 ? 1.2 : 1.9, base: false });
      sl.rotation.y = side > 0 ? 0 : Math.PI; // (the arm toward the track)
      sl.userData.pool.scale.setScalar(0.85);
      g.add(sl);
      colliders.push({ kind: 'c', ...p, r: 0.14, height: TOP + 5 });
      fixtures.push(u);
    }
    // ---- the water tap (a drinking-water stand): a tiled counter with three brass taps over a trough ----
    {
      const u = -SL / 2 - 5, v = island2 ? EDGE + W / 2 : EDGE + W - 1.0;
      put(box(0.8, 0.9, 1.8), M.white, u, v, TOP + 0.45);
      put(box(0.86, 0.06, 1.86), M.blue, u, v, TOP + 0.93);
      put(box(0.5, 0.18, 1.6), M.concrete, u, v - 0.6, TOP + 0.35);
      for (const dz of [-0.5, 0, 0.5]) put(cyl(0.03, 0.03, 0.28, 6).rotateZ(Math.PI / 2), M.tap, u + dz, v - 0.5, TOP + 0.8);
      put(box(0.04, 1.4, 0.06), M.post, u, v + 0.3, TOP + 1.6);
      const wm = new THREE.MeshStandardMaterial({ map: signTex('DRINKING WATER', '#1d6f8a'), roughness: 0.6 });
      for (const s of [-1, 1]) put(new THREE.PlaneGeometry(1.6, 0.36).rotateY(s * Math.PI / 2).translate(s * 0.02, 0, 0), wm, u, v + 0.3, TOP + 2.2);
      colliders.push({ kind: 'b', ...at(u, v), rot: frame(u).rot, hw: 0.45, hd: 0.95, height: TOP + 1 });
      fixtures.push(u, u - 1, u + 1);
    }
    // ---- the little things: fire buckets, the timetable, dustbins, potted plants ----
    {
      const u0 = -SL / 2 - 9, vf = island2 ? EDGE + W / 2 : EDGE + W - 0.5;
      put(box(0.12, 1.5, 1.7), M.red, u0, vf + 0.1, TOP + 0.75);
      put(box(0.3, 0.06, 1.7), M.red, u0, vf - 0.05, TOP + 1.3);
      for (let i = 0; i < 4; i++) { put(cyl(0.15, 0.11, 0.28, 10), M.red, u0 - 0.6 + i * 0.4, vf - 0.12, TOP + 1.14); put(new THREE.CircleGeometry(0.14, 10).rotateX(-Math.PI / 2), M.sand, u0 - 0.6 + i * 0.4, vf - 0.12, TOP + 1.25); }
      colliders.push({ kind: 'c', ...at(u0, vf), r: 0.5, height: TOP + 1.5 });
      const ut = u0 - 4, vt = island2 ? EDGE + W / 2 : EDGE + W - 0.4;
      for (const dz of [-0.55, 0.55]) put(cyl(0.04, 0.04, 2.3, 6), M.post, ut + dz, vt, TOP + 1.15);
      put(box(0.06, 1.25, 1.3), M.blue, ut, vt, TOP + 1.65);
      const tm = new THREE.MeshStandardMaterial({ map: timetableTex(h.name), roughness: 0.6 });
      for (const s of [-1, 1]) put(new THREE.PlaneGeometry(1.0, 1.25).rotateY(s * Math.PI / 2).translate(s * 0.035, 0, 0), tm, ut, vt, TOP + 1.65);
      colliders.push({ kind: 'c', ...at(ut, vt), r: 0.6, height: TOP + 2.3 });
      fixtures.push(u0, ut);
      for (const u of [-SL / 2 - 1.5, SL / 2 + 1.5]) {
        const vb = island2 ? EDGE + W / 2 : EDGE + W - 0.7;
        put(cyl(0.22, 0.19, 0.7, 12), M.bin, u, vb, TOP + 0.35);
        put(cyl(0.235, 0.235, 0.06, 12), M.dark, u, vb, TOP + 0.72);
        colliders.push({ kind: 'c', ...at(u, vb), r: 0.25, height: TOP + 0.8 });
        fixtures.push(u);
      }
      for (let u = -L / 2 + 14; u < L / 2 - 12; u += big ? 14 : 18) {
        if (Math.abs(u) < SL / 2 + 12 || (h.fob && u > SL / 2 + 1 && u < SL / 2 + 16) || (h.avoidU && u > h.avoidU[0] - 1 && u < h.avoidU[1] + 1)) continue;
        const vp = island2 ? EDGE + W / 2 : EDGE + W - 0.45;
        put(cyl(0.28, 0.2, 0.5, 10), M.pot, u, vp, TOP + 0.25);
        put(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.8, 1), M.leaf, u, vp, TOP + 0.75);
        for (let k = 0; k < 3; k++) put(new THREE.SphereGeometry(0.07, 6, 5).translate(Math.cos(k * 2.1) * 0.25, 0, Math.sin(k * 2.1) * 0.25), M.flower, u, vp, TOP + 0.95);
        fixtures.push(u);
      }
    }
    // ---- the booking office on a halt's platform: brick, a tiled roof, the ticket window with its grille ----
    if (!house && !island2) {
      const u = SL / 2 + 4.5, v = EDGE + W - 1.3;
      put(box(2.2, 2.5, 2.8), M.cream, u, v, TOP + 1.25);
      put(box(2.26, 0.4, 2.86), M.maroon, u, v, TOP + 0.2);
      put(box(2.3, 0.12, 2.9), M.maroon, u, v, TOP + 2.48);
      put(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale(2.0, 0.8, 2.4), M.tile, u, v, TOP + 2.95);
      // the ticket window toward the track: a dark opening, its grille, a little counter
      put(box(0.05, 0.62, 0.8), M.glassD, u + 0.3, v - 1.11, TOP + 1.35, 0);
      for (let k = 0; k < 5; k++) put(box(0.03, 0.62, 0.02), M.post, u + 0.3 - 0.32 + k * 0.16, v - 1.14, TOP + 1.35);
      put(box(0.3, 0.05, 0.9), M.wood, u + 0.3, v - 1.25, TOP + 1.02);
      put(box(0.05, 1.9, 0.8), M.green, u - 0.75, v - 1.11, TOP + 0.95);
      const tk = new THREE.MeshStandardMaterial({ map: signTex('TICKETS', '#1d4f8a'), roughness: 0.6 });
      put(new THREE.PlaneGeometry(1.3, 0.3).rotateY(-Math.PI / 2), tk, u + 0.3, v - 1.15, TOP + 1.9);
      colliders.push({ kind: 'b', ...at(u, v), rot: frame(u).rot, hw: 1.15, hd: 1.45, height: TOP + 3 });
      fixtures.push(u - 1.5, u, u + 1.5);
    }
    // ---- the station house behind the platform (Sonpur, the home village's station) ----
    if (house) {
      const u0 = big ? 6 : -4, vH = EDGE + W + 6.5, D = 7.5, Lh = 24; // across, along
      const hb = at(u0, vH), gH = heightAt(hb.x, hb.z), y0 = Math.min(gH, TOP - 0.2), Hh = 4.2;
      // plinth, walls, a maroon dado and cornice, the deep eaves of a tiled roof
      put(box(D + 0.6, TOP - y0 + 0.3, Lh + 0.6), M.concrete, u0, vH, (TOP + y0) / 2 - 0.15);
      // the walls, open through the middle: the booking hall's arched passage from the forecourt to the platform
      const hw2 = (Lh / 2 - 1.15) / 2;
      for (const s of [-1, 1]) put(box(D, Hh, hw2 * 2), M.cream, u0 + s * (1.15 + hw2), vH, TOP + Hh / 2);
      put(box(D, Hh - 3.0, 2.3), M.cream, u0, vH, TOP + 3.0 + (Hh - 3.0) / 2);
      // the platform carried on back to the house (a paved strip between), and steps down to the forecourt
      { const gap = vH - D / 2 - (EDGE + W); if (gap > 0.05) { const c = at(u0, EDGE + W + gap / 2); put(box(gap + 0.1, TOP - y0 + 0.3, Lh), M.pave, u0, EDGE + W + gap / 2, (TOP + y0) / 2 - 0.15); surfaces.push({ kind: 'b', x: c.x, z: c.z, rot: frame(u0).rot, hw: gap / 2 + 0.05, hd: Lh / 2, top: TOP }); } }
      { const fc = at(u0, vH + D / 2 + 3), gF = heightAt(fc.x, fc.z), nS = Math.max(1, Math.ceil((TOP - gF) / 0.2));
        for (let k = 0; k < nS; k++) { const top = TOP - ((k + 1) * (TOP - gF)) / (nS + 0.5), vv = vH + D / 2 + 0.3 + k * 0.32 + 0.16; put(box(0.34, top - y0 + 0.3, 3.4), M.step, u0, vv, (top + y0) / 2 - 0.15); const p = at(u0, vv); surfaces.push({ kind: 'b', x: p.x, z: p.z, rot: frame(u0).rot, hw: 0.17, hd: 1.7, top }); } }
      put(box(D + 0.05, 0.9, Lh + 0.05), M.maroon, u0, vH, TOP + 0.45);
      put(box(D + 0.3, 0.28, Lh + 0.3), M.maroon, u0, vH, TOP + Hh - 0.1);
      put(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).scale((D + 2.2) / 1.414, 2.2, (Lh + 1.4) / 1.414), M.tile, u0, vH, TOP + Hh + 1.05);
      // a central gable with the name, over the booking hall's arched entrance (on both faces)
      for (const s of [-1, 1]) {
        const vf = vH + s * (D / 2 + 0.03);
        put(box(0.1, 1.6, 5.2), M.cream, u0, vf + s * 0.05, TOP + Hh + 0.75);
        put(new THREE.PlaneGeometry(4.6, 0.9).rotateY(s * Math.PI / 2), bt, u0, vf + s * 0.12, TOP + Hh + 0.7);
        // doors and windows along the face: dark arched openings framed in maroon
        for (const du of [-9, -6, -3, 3, 6, 9]) {
          const door = Math.abs(du) === 3;
          put(box(0.06, door ? 2.5 : 1.3, door ? 1.3 : 1.1), M.glassD, u0 + du, vf, TOP + (door ? 1.25 : 1.9));
          put(new THREE.CylinderGeometry(door ? 0.65 : 0.55, door ? 0.65 : 0.55, 0.07, 14, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2), M.glassD, u0 + du, vf, TOP + (door ? 2.5 : 2.55));
          put(box(0.1, 0.12, (door ? 1.3 : 1.1) + 0.3), M.maroon, u0 + du, vf + s * 0.03, TOP + (door ? 0.06 : 1.2));
          if (!door) for (let k = 0; k < 4; k++) put(box(0.03, 1.25, 0.03), M.post, u0 + du - 0.4 + k * 0.27, vf + s * 0.04, TOP + 1.9);
        }
        // the main arch in the middle, framed in maroon
        for (const du of [-1.2, 1.2]) put(box(0.12, 3.0, 0.2), M.maroon, u0 + du, vf + s * 0.03, TOP + 1.5);
        put(new THREE.TorusGeometry(1.2, 0.1, 6, 16, Math.PI).rotateY(Math.PI / 2), M.maroon, u0, vf + s * 0.03, TOP + 3.0);
        // a verandah on the platform side: a sloping tin roof on slender columns
        if (s < 0) {
          for (let du = -10.5; du <= 10.51; du += 3.5) { put(cyl(0.08, 0.1, 3.3), M.post, u0 + du, vf - 2.4, TOP + 1.65); fixtures.push(u0 + du); colliders.push({ kind: 'c', ...at(u0 + du, vf - 2.4), r: 0.14, height: TOP + 3.3 }); }
          put(box(2.8, 0.06, Lh).rotateZ(0.12), M.roof, u0, vf - 1.3, TOP + 3.5);
        }
      }
      // signs on the platform face: tickets and enquiry, waiting room; a big clock over the arch
      const signs = [['TICKETS', -3, '#1d4f8a'], ['ENQUIRY', 3, '#1d4f8a'], ['WAITING ROOM', -7.5, '#2f6b4a'], ['STATION MASTER', 7.5, '#7a2a1e']];
      for (const [txt, du, col] of signs) { const sm = new THREE.MeshStandardMaterial({ map: signTex(txt, col), roughness: 0.6 }); put(new THREE.PlaneGeometry(2.2, 0.42).rotateY(-Math.PI / 2), sm, u0 + du, vH - D / 2 - 0.06, TOP + 3.35); }
      {
        const cm = new THREE.MeshStandardMaterial({ map: clockTex(), roughness: 0.4 });
        for (const s of [-1, 1]) { put(cyl(0.62, 0.62, 0.12, 24).rotateZ(Math.PI / 2), M.dark, u0, vH + s * (D / 2 + 0.1), TOP + Hh + 0.0); put(new THREE.CircleGeometry(0.56, 24).rotateY(s * Math.PI / 2), cm, u0, vH + s * (D / 2 + 0.17), TOP + Hh); }
      }
      for (const s of [-1, 1]) { const c = at(u0 + s * (1.15 + hw2), vH); colliders.push({ kind: 'b', x: c.x, z: c.z, rot: frame(u0).rot, hw: D / 2 + 0.1, hd: hw2 + 0.05 }); }
      surfaces.push({ kind: 'b', x: hb.x, z: hb.z, rot: frame(u0).rot, hw: D / 2 + 0.3, hd: Lh / 2 + 0.3, top: TOP - 0.02 });
      for (let du = -12; du <= 12; du += 2) if (Math.abs(du) > 2) fixtures.push(u0 + du);
      h.passage = { u: u0, v: vH };
    }
    // Sonpur: the chai stall on the platform
    if (big) {
      const u = -30, v = EDGE + W - 2.0;
      put(box(1.4, 1.0, 2.2), mat('#2e7a5a', 0.7), u, v, TOP + 0.5);
      put(box(1.6, 0.06, 2.6), mat('#c8a050', 0.6), u, v, TOP + 2.2);
      for (const dz of [-1.1, 1.1]) put(cyl(0.04, 0.04, 1.2, 6), M.post, u + dz, v + 0.6, TOP + 1.6);
      put(cyl(0.16, 0.14, 0.3, 10), M.tap, u + 0.5, v, TOP + 1.15);
      colliders.push({ kind: 'b', ...at(u, v), rot: frame(u).rot, hw: 0.75, hd: 1.15, height: TOP + 2.3 });
      const f = frame(u), p = at(u, v), cg = new THREE.Group(); cg.position.set(p.x, TOP, p.z); cg.rotation.y = f.rot + (side > 0 ? Math.PI : 0); group.add(cg);
      const chaiwala = new Person({ dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', skin: '#6e4530', mustache: true, headwear: 'topi' });
      chaiwala.root.position.set(0.95, 0, 0.2); chaiwala.root.rotation.y = Math.PI / 2; cg.add(chaiwala.root);
      chaiwala.prop('kettle', true);
      h.chaiwala = chaiwala;
      fixtures.push(u - 1.5, u, u + 1.5);
    }
    // ---- the foot-over-bridge to the island platform: steel stairs up from each platform, a covered deck across ----
    if (h.fob && h.fobGap) {
      const uF = SL / 2 + 12, DY = TOP + 6.0, nS = 30, tread = 0.3, run = nS * tread, rise = (DY - TOP) / nS;
      const vA = EDGE + W - 1.25, vI = -h.fobGap / 2, wS = 1.6;
      const flight = (v) => {
        for (let k = 1; k <= nS; k++) {
          const u = uF - run + (k - 0.5) * tread, top = TOP + k * rise;
          put(box(wS, top - TOP + 0.05, tread + 0.01), M.concrete, u, v, (top + TOP) / 2 - 0.02);
          const p = at(u, v);
          surfaces.push({ kind: 'b', x: p.x, z: p.z, rot: frame(u).rot, hw: wS / 2, hd: tread / 2 + 0.01, top });
        }
        // the hand rails either side of the flight, sloping up with it
        const len = Math.hypot(run, DY - TOP), ang = Math.atan2(DY - TOP, run);
        for (const dv of [-1, 1]) {
          put(box(0.05, 0.05, len).rotateX(-ang * (side > 0 ? -1 : 1)), M.steel, uF - run / 2, v + dv * (wS / 2 + 0.03), (TOP + DY) / 2 + 1.0);
          for (let k = 1; k < 8; k++) { const u = uF - run + (k * run) / 8; put(box(0.04, 1.0, 0.04), M.steel, u, v + dv * (wS / 2 + 0.03), TOP + (k / 8) * (DY - TOP) + 0.5); }
          colliders.push(...Array.from({ length: 6 }, (_, k) => { const u = uF - run + (k + 0.5) * (run / 6); return { kind: 'b', ...at(u, v + dv * (wS / 2 + 0.05)), rot: frame(u).rot, hw: 0.05, hd: run / 12, minY: TOP + 0.3 + (k / 6) * (DY - TOP) }; }));
        }
        for (let k = 0; k < nS; k += 15) fixtures.push(uF - run + k * tread, uF - run + k * tread + 2);
        fixtures.push(uF - 1, uF);
      };
      flight(vA); flight(vI);
      // the deck: a steel girder each side carrying a plank floor, with a tin roof over it
      const dv0 = Math.max(vA, vI) + wS / 2 + 0.2, dv1 = Math.min(vA, vI) - wS / 2 - 0.2, dl = dv0 - dv1, dvm = (dv0 + dv1) / 2;
      put(box(dl, 0.12, 2.2), M.concrete, uF + 1.1, dvm, DY - 0.06);
      for (const du of [0, 2.2]) {
        put(box(dl, 0.55, 0.14), M.steel, uF + du, dvm, DY - 0.35);
        // its sides: a lattice of steel posts and diagonals, a top rail
        put(box(dl, 0.06, 0.08), M.steel, uF + du, dvm, DY + 1.05);
        for (let k = 0; k <= Math.round(dl / 1.2); k++) put(box(0.05, 1.05, 0.05), M.steel, uF + du, dv1 + (k * dl) / Math.round(dl / 1.2), DY + 0.52);
      }
      for (let k = 0; k < 4; k++) put(box(dl * 0.98, 0.04, 0.04), M.steel, uF + 2.2, dvm, DY + 0.25 + k * 0.22);
      put(box(dl + 0.6, 0.05, 2.8), M.roof, uF + 1.1, dvm, DY + 2.45);
      for (const v of [dv0, dv1]) for (const du of [0, 2.2]) put(box(0.12, 2.5, 0.12), M.steel, uF + du, v, DY + 1.2);
      // its columns down to the platforms (none over the track)
      for (const v of [vA + wS / 2 + 0.3, vI + wS / 2 + 0.3]) for (const du of [0.1, 2.1]) {
        put(box(0.22, DY - TOP, 0.22), M.steel, uF + du, v, (DY + TOP) / 2);
        colliders.push({ kind: 'c', ...at(uF + du, v), r: 0.18, height: DY - 0.5 });
      }
      const dp = at(uF + 1.1, dvm);
      surfaces.push({ kind: 'b', x: dp.x, z: dp.z, rot: frame(uF + 1.1).rot, hw: dl / 2, hd: 1.1, top: DY, bridge: true });
      // its railings, up on the deck (open where the stairs come up)
      const railOK = (v) => Math.abs(v - vA) > wS / 2 + 0.1 && Math.abs(v - vI) > wS / 2 + 0.1;
      for (let v = dv1 + 0.4; v < dv0 - 0.3; v += 0.8) {
        colliders.push({ kind: 'b', ...at(uF + 2.25, v), rot: frame(uF).rot, hw: 0.45, hd: 0.06, minY: DY - 0.6 });
        if (railOK(v)) colliders.push({ kind: 'b', ...at(uF - 0.05, v), rot: frame(uF).rot, hw: 0.45, hd: 0.06, minY: DY - 0.6 });
      }
      for (const v of [dv0 + 0.05, dv1 - 0.05]) colliders.push({ kind: 'b', ...at(uF + 1.1, v), rot: frame(uF).rot, hw: 0.06, hd: 1.1, minY: DY - 0.6 });
      h.fobAt = { u: uF, DY };
    }
    flush();
  }
  // ---- the people ----
  const nPool = big ? 40 : house ? 30 : h.W ? 18 : h.village || h.villages ? 12 : 8; // the junction halts out on the ring stay quiet
  const pool = [];
  for (let i = 0; i < nPool; i++) {
    const p = new Person(outfit(i + (big ? 0 : 50)));
    p.root.visible = false;
    group.add(p.root);
    const carry = CARRY[i % CARRY.length];
    if (carry) p.prop(carry, true);
    pool.push({ p, state: 'hidden', t: 0, u: 0, v: 0, x: 0, z: 0, tx: 0, tz: 0, seat: null, carry });
  }
  const yard = h.yard;
  const home = (h.home ? hooks.homeVillage : null) ?? (big ? hooks.sonpur : hooks.villageFor?.(h)) ?? (h.villages ? h.villages[0] : null) ?? yard;
  const blocked = (u) => fixtures.some((b) => Math.abs(u - b) < 1.6) || (h.avoidU && u > h.avoidU[0] - 1 && u < h.avoidU[1] + 1) || (h.fobAt && u > h.fobAt.u - 10 && u < h.fobAt.u + 3);
  const spot = () => { let u, k = 0; do u = (Math.random() - 0.5) * (L - 30); while (blocked(u) && ++k < 40); return { u, v: EDGE + 1.0 + Math.random() * (W - 2.4) }; };
  const setAt = (q, u, v) => { const p = at(u, v); q.x = p.x; q.z = p.z; };
  const goTo = (q, x, z) => { q.tx = x; q.tz = z; };
  // start with some waiting
  let freeSeats = benches.slice();
  const wait = (q) => {
    q.state = 'wait'; q.p.root.visible = true;
    const sp = spot();
    q.seat = null;
    if (freeSeats.length && Math.random() < 0.45) { q.seat = freeSeats.splice(Math.floor(Math.random() * freeSeats.length), 1)[0]; sp.u = q.seat.u; sp.v = q.seat.v; }
    setAt(q, sp.u, sp.v); goTo(q, q.x, q.z);
    { const f = frame(sp.u); q.face = Math.atan2(-f.nx, -f.nz); } // facing the track, ready for the train
    q.p.root.rotation.y = q.face;
  };
  const startWaiting = big ? 22 : house ? 14 : nPool <= 8 ? 3 : 5;
  pool.slice(0, startWaiting).forEach(wait);
  let respawn = 6;
  const serve = { train: null, t: 0, alight: 0, boardSide: 1, doors: [] };
  const st = {
    h, train, group, pool, lampMats,
    near: false,
    waiting: () => pool.filter((q) => q.state === 'wait').length,
    update(dt, player, night) {
      const dP = Math.hypot(player.x - yard.x, player.z - yard.z);
      this.near = dP < 260;
      group.visible = dP < 700;
      for (const m of lampMats) m.emissiveIntensity = night ? 3.5 : 0.1;
      // whichever train on this line is standing at the platform (the ring has three)
      let tr = st.train;
      for (const t of line) if (!t.goods && t.at && t.at.name === h.name && t.v === 0 && (t.mode === 'dwell' || t.mode === 'driven')) { tr = t; break; }
      st.train = tr;
      const standing = !!tr.at && tr.at.name === h.name && tr.v === 0 && (tr.mode === 'dwell' || tr.mode === 'driven');
      // a train has come in: work out which side its doors open, how many get off
      if (standing && serve.train !== tr) {
        serve.train = tr; serve.t = 0;
        const c = at(0, EDGE + W / 2);
        const dl = tr.doors(1), dr = tr.doors(-1);
        const dist = (ds) => (ds.length ? Math.hypot(ds[0].x - c.x, ds[0].z - c.z) : 1e9);
        serve.boardSide = dist(dl) < dist(dr) ? 1 : -1;
        serve.alight = Math.min(tr.aboard, Math.round(tr.aboard * (0.3 + Math.random() * 0.35)), pool.filter((q) => q.state === 'hidden').length);
        serve.alightAcc = 0;
        hooks.onArrive?.(st, serve.alight);
      }
      if (!standing && serve.train) {
        // it's pulling out: anyone still walking to a door turns back
        for (const q of pool) if (q.state === 'board') wait(q);
        serve.train = null;
      }
      if (standing) {
        serve.t += dt;
        serve.doors = tr.doors(serve.boardSide);
        // passengers climb down, one after another
        if (serve.alight > 0 && serve.t > 1.5) {
          serve.alightAcc += dt * 2.2;
          while (serve.alightAcc > 1 && serve.alight > 0) {
            serve.alightAcc -= 1;
            const q = pool.find((o) => o.state === 'hidden');
            if (!q || !serve.doors.length) { serve.alight = 0; break; }
            const d = serve.doors[Math.floor(Math.random() * serve.doors.length)];
            q.x = d.x; q.z = d.z; q.state = 'alight'; q.t = 0; q.p.root.visible = true;
            tr.aboard = Math.max(0, tr.aboard - 1); serve.alight--;
            // step onto the platform, then head for the back and home
            const out = at(0, island2 ? EDGE + W / 2 : EDGE + W + 2);
            q.tx = d.x + (out.x - d.x) * 0.12; q.tz = d.z + (out.z - d.z) * 0.12;
            q.leg = 0;
          }
        }
        // far from the boy, nobody needs to see them walk: the waiting ones just get on
        if (!this.near && serve.alight <= 0 && serve.t > 3) {
          for (const q of pool) if (q.state === 'wait' && tr.aboard < CAPACITY) { q.state = 'hidden'; q.p.root.visible = false; tr.aboard++; if (q.seat) { freeSeats.push(q.seat); q.seat = null; } }
        }
        // then the waiting people walk to the doors and get in, until it's full
        if (serve.alight <= 0 && serve.t > 3) {
          for (const q of pool) {
            if (q.state !== 'wait' || tr.aboard + pool.filter((o) => o.state === 'board').length >= CAPACITY) continue;
            if (Math.random() > dt * 1.4) continue;
            let best = null, bd = 1e9;
            for (const d of serve.doors) { const dd = Math.hypot(d.x - q.x, d.z - q.z); if (dd < bd) { bd = dd; best = d; } }
            if (!best) continue;
            if (q.seat) { freeSeats.push(q.seat); q.seat = null; }
            q.state = 'board'; q.door = best; goTo(q, best.x, best.z);
          }
        }
      }
      // more people turn up over time
      respawn -= dt;
      if (respawn <= 0) {
        respawn = big ? 4 + Math.random() * 6 : 12 + Math.random() * 14;
        if (this.waiting() < (big ? 26 : house ? 18 : Math.min(7, nPool - 3))) { const q = pool.find((o) => o.state === 'hidden'); if (q && !standing) wait(q); }
      }
      // move everyone
      const vis = dP < 330;
      for (const q of pool) q.p.root.visible = vis && q.state !== 'hidden';
      if (!this.near) { for (const q of pool) if (q.state === 'alight' || q.state === 'leave') { q.state = 'hidden'; q.p.root.visible = false; } return; }
      for (const q of pool) {
        if (q.state === 'hidden') continue;
        const dx = q.tx - q.x, dz = q.tz - q.z, d = Math.hypot(dx, dz);
        const sp = q.state === 'wait' ? 0 : 1.25;
        let moving = false;
        if (d > 0.08 && sp > 0) {
          const k = Math.min(1, (sp * dt) / d);
          q.x += dx * k; q.z += dz * k; moving = true;
          q.face = Math.atan2(dx, dz);
        } else if (q.state === 'board') {
          // in through the door
          q.state = 'hidden'; q.p.root.visible = false; tr.aboard = Math.min(CAPACITY, tr.aboard + 1);
          if (q.seat) { freeSeats.push(q.seat); q.seat = null; }
          continue;
        } else if (q.state === 'alight') {
          q.leg++;
          if (q.leg === 1) { const o = island2 ? at(h.avoidU ? h.avoidU[0] - 2 : 0, EDGE + W / 2) : h.passage ? at(h.passage.u + (Math.random() - 0.5) * 1.5, EDGE + W + 0.6) : at((Math.random() - 0.5) * 30, EDGE + W + 2.5); goTo(q, o.x, o.z); }
          else if (island2) { q.state = 'hidden'; q.p.root.visible = false; continue; }
          else { q.state = 'leave'; goTo(q, home.x + (Math.random() - 0.5) * 16, home.z + (Math.random() - 0.5) * 16); }
        } else if (q.state === 'leave') { q.state = 'hidden'; q.p.root.visible = false; continue; }
        if (q.state === 'board' && q.door) {
          // doors move with the train; keep aiming at the one picked
          let best = q.door, bd = 1e9;
          for (const dd of serve.doors) { const e = Math.hypot(dd.x - q.door.x, dd.z - q.door.z); if (e < bd) { bd = e; best = dd; } }
          q.door = best; goTo(q, best.x, best.z);
        }
        const y = (q.state === 'alight' && q.leg === 0) || q.state === 'board' ? TOP : groundHeight(q.x, q.z, TOP + 0.3);
        q.p.root.position.set(q.x, y, q.z);
        q.p.root.rotation.y += Math.atan2(Math.sin(q.face - q.p.root.rotation.y), Math.cos(q.face - q.p.root.rotation.y)) * Math.min(1, dt * 6);
        q.p.update(dt, moving ? sp : 0, moving ? 'walk' : q.seat ? 'sit' : 'idle');
      }
      if (h.chaiwala) h.chaiwala.update(dt, 0, 'pour');
    },
  };
  // the person rigs live in world space, not in the station group's frame
  for (const q of pool) { group.remove(q.p.root); scene.add(q.p.root); }
  return st;
}

export function buildStations(scene, railway, hooks = {}) {
  const stations = [];
  // one set of platforms per line, served by every train that runs on it
  const lines = new Map();
  for (const tr of railway.trains) {
    tr.aboard = tr.goods ? 0 : 12 + Math.floor(Math.random() * 14);
    if (!lines.has(tr.tk)) lines.set(tr.tk, []);
    lines.get(tr.tk).push(tr);
  }
  // trains whose loop runs over another line's stations (the outer trains round the ring) serve those too
  for (const tr of railway.trains) if (tr.halts.some((h) => h.shared)) for (const [T, line] of lines) if (T !== tr.tk && T.name === 'ring') line.push(tr);
  for (const line of lines.values()) for (const h of line[0].halts) if (!h.noStation && !h.shared) stations.push(buildStation(scene, line[0], h, hooks, line));
  return {
    stations,
    update(dt, player, night) { for (const s of stations) s.update(dt, player, night); },
    // the station a train is standing at, if any
    // (by name and place: two lines can each have a station of the same name, side by side)
    of(h) { return stations.find((s) => s.h.name === h.name && Math.abs(s.h.s - h.s) < 1) ?? stations.find((s) => s.h.name === h.name); },
  };
}
