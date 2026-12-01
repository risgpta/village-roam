// Sonagarh Qila: the ruins of a great old sandstone fort on its flat-topped hill at the desert's edge.
// A ring of high curtain walls (rWall) with round bastions every ~28 m, battlements along the top, arrow slits,
// a sloping plinth — some stretches standing whole, some broken down to jagged stumps, a few breached right
// through with the rubble spilling out. The great gate on the east, between two tall towers with domed
// pavilions on top, looks out over the desert: an arched gateway, one spiked door hanging off its hinges, the
// other fallen. Inside: the palace (an arcade of arches below, jharokha balconies above, half of it fallen in),
// a temple whose spire has come down, a stepped tank sunk into the hilltop that you can walk down into, a
// pillared pavilion, an old well, cannons, khejri trees growing out of the rubble, and a tattered flag still
// flying over the palace. A stair inside the gate climbs to the wall walk.
// Everything is merged by material, chunk by chunk, so the whole fort is a handful of draw calls; the walls,
// the steps and the floors are real colliders and walkable surfaces.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FORT, FORT_ROAD, heightAt, colliders, surfaces } from './world.js';
import { rng } from './noise.js';
import { boulder } from './shapes.js';
import { applyClothWave } from './wind.js';

// ---- the stone: golden sandstone ashlar, course by course, each block its own shade, weathered ----
function ashlarCanvas(base, seed, { size = 512, course = 32 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), R = rng(seed), col = new THREE.Color(base), t = new THREE.Color();
  g.fillStyle = '#5a4630'; g.fillRect(0, 0, size, size); // mortar
  for (let y = 0; y < size; y += course) {
    let x = -R() * 60;
    while (x < size) {
      const w = 40 + R() * 80;
      t.copy(col).offsetHSL((R() - 0.5) * 0.02, (R() - 0.5) * 0.08, (R() - 0.5) * 0.12);
      g.fillStyle = `#${t.getHexString()}`;
      g.fillRect(x + 1.5, y + 1.5, w - 3, course - 3);
      // a chipped corner, a darker lower edge, a little grain
      g.fillStyle = 'rgba(40,25,10,0.18)'; g.fillRect(x + 1.5, y + course - 6, w - 3, 4.5);
      g.fillStyle = 'rgba(255,240,210,0.1)'; g.fillRect(x + 1.5, y + 1.5, w - 3, 3);
      if (R() < 0.25) { g.fillStyle = '#5a4630'; g.beginPath(); g.moveTo(x + w - 2, y + 1); g.lineTo(x + w - 2 - R() * 10, y + 1); g.lineTo(x + w - 2, y + 2 + R() * 10); g.fill(); }
      x += w;
    }
  }
  for (let i = 0; i < 2600; i++) { g.fillStyle = R() < 0.5 ? `rgba(60,40,20,${R() * 0.12})` : `rgba(255,245,220,${R() * 0.1})`; g.fillRect(R() * size, R() * size, 1 + R() * 2.5, 1 + R() * 2.5); }
  // rain streaks and dark weathering running down from the courses
  for (let i = 0; i < 60; i++) { const x = R() * size, y = R() * size, h = 30 + R() * 140; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, `rgba(50,35,20,${0.08 + R() * 0.12})`); gr.addColorStop(1, 'rgba(50,35,20,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + R() * 6, h); }
  // a crack or two
  g.strokeStyle = 'rgba(30,20,10,0.45)'; g.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) { let x = R() * size, y = R() * size; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (R() - 0.5) * 18; y += 6 + R() * 12; g.lineTo(x, y); } g.stroke(); }
  return c;
}
function tex(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let MAT = null;
function materials() {
  if (MAT) return MAT;
  const ta = tex(ashlarCanvas('#d4b07a', 9101));
  MAT = {
    // (one material for all the stone: the darker courses and the black of openings are vertex tints on it)
    stone: new THREE.MeshStandardMaterial({ map: ta, bumpMap: ta, bumpScale: 1.6, roughness: 0.92, vertexColors: true }),
    plaster: new THREE.MeshStandardMaterial({ color: '#e8dcc6', roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: '#5a3d24', roughness: 0.85 }),
    iron: new THREE.MeshStandardMaterial({ color: '#3b3632', roughness: 0.55, metalness: 0.6 }),
    rubble: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#6f7a3c', roughness: 0.9, flatShading: true }),
    bark: new THREE.MeshStandardMaterial({ color: '#5e4a36', roughness: 0.95 }),
    water: new THREE.MeshStandardMaterial({ color: '#30483c', roughness: 0.08, metalness: 0.25 }),
  };
  return MAT;
}

// UVs by box projection in the fort's own frame (4 m of wall to one repeat of the texture), so the courses run
// level and the blocks keep their size on every face of every piece, however big
function boxUV(geo, s = 0.25) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let u, v;
    if (ay >= ax && ay >= az) { u = x; v = z; } else if (ax >= az) { u = z; v = y; } else { u = x; v = y; }
    uv[i * 2] = u * s; uv[i * 2 + 1] = v * s;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// a gnarled khejri: a leaning, twisting trunk, a few crooked limbs and a thin, ragged crown (desert.js uses it too)
export function khejriGeos(R, s = 1) {
  const bark = [], leaf = [];
  const lean = (R() - 0.5) * 0.5, h = (2.4 + R() * 1.4) * s;
  bark.push(new THREE.CylinderGeometry(0.13 * s, 0.24 * s, h, 7).translate(0, h / 2, 0).rotateZ(lean));
  const top = new THREE.Vector3(-Math.sin(lean) * h, Math.cos(lean) * h, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + R(), L = (1.2 + R() * 1.2) * s, up = 0.5 + R() * 0.5;
    const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize();
    const limb = new THREE.CylinderGeometry(0.05 * s, 0.1 * s, L, 5).translate(0, L / 2, 0);
    limb.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)));
    limb.translate(top.x * 0.85, top.y * 0.85, top.z);
    bark.push(limb);
    const end = top.clone().multiplyScalar(0.85).addScaledVector(dir, L);
    for (let k = 0; k < 3; k++) leaf.push(new THREE.IcosahedronGeometry((0.55 + R() * 0.45) * s, 0).scale(1.3, 0.55, 1.3).translate(end.x + (R() - 0.5) * 0.8 * s, end.y + (R() - 0.3) * 0.4 * s, end.z + (R() - 0.5) * 0.8 * s));
  }
  return { bark, leaf };
}

export function buildFort(scene) {
  const M = materials();
  const R = rng(5150);
  const root = new THREE.Group();
  root.position.set(FORT.x, FORT.y, FORT.z);
  root.userData.stream = true; // (each chunk streamed in and out by size, see perf.js)
  scene.add(root);
  const Y0 = FORT.y;
  const gy = (lx, lz) => heightAt(FORT.x + lx, FORT.z + lz) - Y0; // the ground, in the fort's frame
  const W = (lx, lz) => ({ x: FORT.x + lx, z: FORT.z + lz });
  const P = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
  const bucket = () => ({ stone: [], dark: [], plaster: [], void: [], wood: [], iron: [], rubble: [], leaf: [], bark: [], water: [] });
  let cur = bucket();
  // drop a piece in: rotations (x, z, then y), then moved into place
  const put = (geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) => {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    cur[mat].push(g);
    return g;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const TINT = { stone: [1, 1, 1], dark: [0.74, 0.67, 0.58], void: [0.07, 0.05, 0.04] };
  const flush = () => {
    const grp = new THREE.Group();
    // the stone, the darker stone and the openings go into one mesh, told apart by a tint per vertex
    for (const k of ['dark', 'void']) { cur.stone.push(...cur[k]); for (const g of cur[k]) g.userData.tint = TINT[k]; cur[k] = []; }
    for (const [k, list] of Object.entries(cur)) {
      if (!list.length) continue;
      for (const g of list) {
        for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a) || (a === 'color' && k !== 'rubble') || (a === 'uv' && k === 'rubble')) g.deleteAttribute(a);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (k !== 'rubble') boxUV(g);
        if (k === 'stone') { const t = g.userData.tint ?? TINT.stone, n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set(t, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
      }
      const m = new THREE.Mesh(mergeGeometries(list), M[k]);
      m.castShadow = k !== 'water'; m.receiveShadow = true;
      grp.add(m);
    }
    root.add(grp);
    cur = bucket();
    return grp;
  };
  const rot = (ux, uz) => Math.atan2(-uz, ux); // the y-rotation that turns local +x onto (ux, uz)
  const coll = (lx, lz, o) => colliders.push({ ...o, ...W(lx, lz) });
  const surf = (lx, lz, o) => surfaces.push({ ...o, ...W(lx, lz) });
  const rubble = (lx, lz, n, spread, size = 1) => {
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * spread, x = lx + Math.cos(a) * d, z = lz + Math.sin(a) * d, r = (0.25 + R() * 0.7) * size;
      const g = boulder(r, Math.floor(R() * 1000), { moss: 0.05, base: R() < 0.6 ? '#c8a674' : '#9c7f56', detail: 0 });
      put(g, 'rubble', x, gy(x, lz) + r * 0.2, z, R() * 6);
      // a dressed block or two among the broken stone
      if (R() < 0.35) put(box(0.9 * size, 0.45 * size, 0.5 * size), 'stone', x + 0.6, gy(x, z) + 0.15, z, R() * 3, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5);
    }
  };

  // ---------------- the curtain wall and its bastions ----------------
  const H = 9, T = 3.2, RW = FORT.rWall;
  const thG = FORT_ROAD.gate.th, dG = 0.12; // the gate, between two towers
  const NT = 18; // towers round the rest of the ring
  const towerTh = [];
  for (let i = 0; i <= NT; i++) towerTh.push(thG + dG + (i / NT) * (Math.PI * 2 - 2 * dG));
  const tower = (th, r, h, { broken = false, chhatri = false, cannon = false } = {}) => {
    const c = P(th, RW), b = gy(c.x, c.z) - 1.2;
    put(new THREE.CylinderGeometry(r * 0.93, r * 1.06, h - b, 18), 'stone', c.x, b + (h - b) / 2, c.z);
    put(new THREE.CylinderGeometry(r * 1.14, r * 1.2, 2.4, 18), 'dark', c.x, b + 1.4, c.z); // the batter at its foot
    put(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.35, 18), 'dark', c.x, h - 0.4, c.z); // the cornice band
    const nm = Math.round((Math.PI * 2 * r) / 1.8);
    for (let k = 0; k < nm; k++) {
      if (broken && R() < 0.55) continue;
      const a = (k / nm) * Math.PI * 2, mx = c.x + Math.cos(a) * (r * 0.9), mz = c.z + Math.sin(a) * (r * 0.9);
      put(box(1.0, 1.25, 0.5), 'stone', mx, h + 0.6, mz, -a + Math.PI / 2);
    }
    // arrow slits round its waist
    for (let k = 0; k < 6; k++) { const a = th + (k / 6) * Math.PI * 2; put(box(0.18, 1.1, 0.2), 'void', c.x + Math.cos(a) * r * 1.0, h * 0.55, c.z + Math.sin(a) * r * 1.0, -a + Math.PI / 2); }
    if (chhatri) {
      // a little domed pavilion on four slender pillars
      for (const [px, pz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) put(new THREE.CylinderGeometry(0.16, 0.18, 2.6, 8), 'stone', c.x + px, h + 1.3, c.z + pz);
      put(box(3.4, 0.3, 3.4), 'dark', c.x, h + 2.75, c.z);
      put(new THREE.SphereGeometry(1.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'stone', c.x, h + 2.9, c.z);
      put(new THREE.CylinderGeometry(0.05, 0.14, 0.7, 6), 'iron', c.x, h + 4.6, c.z);
    }
    if (cannon) addCannon(c.x - Math.cos(th) * 1, h + 0.05, c.z - Math.sin(th) * 1, th);
    coll(c.x, c.z, { kind: 'c', r: r * 1.02, height: Y0 + h });
    return c;
  };
  function addCannon(x, y, z, th, onCarriage = true) {
    // an old bronze-dark cannon on a wooden carriage, its muzzle out over the wall
    const ux = Math.cos(th), uz = Math.sin(th), ry = rot(ux, uz);
    const barrel = new THREE.CylinderGeometry(0.17, 0.27, 2.6, 12).rotateZ(-Math.PI / 2);
    const ring = (o) => new THREE.TorusGeometry(0.25 - o * 0.03, 0.04, 6, 14).rotateY(Math.PI / 2).translate(-0.9 + o * 0.7, 0, 0);
    const parts = [barrel, ring(0), ring(1), ring(2), new THREE.SphereGeometry(0.2, 10, 8).translate(-1.38, 0, 0), new THREE.TorusGeometry(0.2, 0.05, 6, 14).rotateY(Math.PI / 2).translate(1.3, 0, 0)];
    for (const p of parts) { if (onCarriage) p.rotateZ(0.08); put(p, 'iron', x, y + (onCarriage ? 0.95 : 0.25), z, ry); }
    if (onCarriage) {
      for (const sd of [-1, 1]) {
        put(box(2.0, 0.55, 0.12), 'wood', x - ux * 0.3 - uz * sd * 0.33, y + 0.55, z - uz * 0.3 + ux * sd * 0.33, ry);
        put(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14).rotateX(Math.PI / 2), 'wood', x + ux * 0.3 - uz * sd * 0.48, y + 0.42, z + uz * 0.3 + ux * sd * 0.48, ry);
        put(new THREE.TorusGeometry(0.42, 0.035, 5, 16), 'iron', x + ux * 0.3 - uz * sd * 0.55, y + 0.42, z + uz * 0.3 + ux * sd * 0.55, ry);
      }
      put(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6).rotateX(Math.PI / 2), 'iron', x + ux * 0.3, y + 0.42, z + uz * 0.3, ry);
    }
  }
  const wallRun = (A, B, state, { stair = false } = {}) => {
    const dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, ry = rot(ux, uz);
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, ml = Math.hypot(mx, mz);
    let px = -uz, pz = ux; if (px * mx + pz * mz < 0) { px = -px; pz = -pz; } // pointing outward
    const n = Math.max(3, Math.round(L / 2)), w = L / n;
    const gapC = 0.3 + R() * 0.4, gapHalf = (3 + R() * 2.5) / L, dmgC = R(), dmgHalf = 0.2 + R() * 0.3;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, cx = A.x + ux * (t * L), cz = A.z + uz * (t * L), g0 = gy(cx, cz), b = g0 - 1.0;
      let top = H;
      if (state === 'damaged' && Math.abs(t - dmgC) < dmgHalf) top = H - (1.5 + R() * 3.5) * (1 - Math.abs(t - dmgC) / dmgHalf * 0.6);
      if (state === 'breach') {
        const e = Math.abs(t - gapC) / gapHalf;
        if (e < 1) top = g0 + 0.12 + R() * 0.4; // (down to a low heap you can scramble over)
        else if (e < 2.2) top = g0 + (H - g0) * Math.min(1, (e - 1) / 1.2) * (0.55 + R() * 0.45);
      }
      top = Math.max(top, g0 + 0.2);
      put(box(w + 0.02, top - b, T), 'stone', cx, b + (top - b) / 2, cz, ry);
      if (top - g0 > 2) put(box(w + 0.02, 2.2, T + 1.2), 'dark', cx, b + 1.1 + 0.4, cz, ry); // the sloping plinth (a step out at the foot)
      const whole = top >= H - 0.01;
      if (whole) {
        put(box(1.05, 1.3, 0.55), 'stone', cx + px * (T / 2 - 0.28), top + 0.65, cz + pz * (T / 2 - 0.28), ry);
        put(box(w + 0.02, 0.22, 0.75), 'dark', cx + px * (T / 2 - 0.1), top - 0.2, cz + pz * (T / 2 - 0.1), ry); // the coping
        coll(cx + px * (T / 2 - 0.28), cz + pz * (T / 2 - 0.28), { kind: 'b', rot: ry, hw: w / 2, hd: 0.3, height: Y0 + top + 1.3 });
      } else if (top - g0 > 1.2) {
        // a broken top: a few loose blocks sitting crooked on it
        if (R() < 0.5) put(box(0.8, 0.4, 0.6), 'stone', cx + (R() - 0.5) * w, top + 0.15, cz + (R() - 0.5) * 1.5, ry + (R() - 0.5), (R() - 0.5) * 0.4, (R() - 0.5) * 0.4);
      }
      if (i % 2 === 0 && top > H * 0.6) put(box(0.2, 1.2, 0.3), 'void', cx + px * (T / 2 + 0.01), Math.min(top, H) * 0.55, cz + pz * (T / 2 + 0.01), ry);
      if (top - g0 > 0.6) coll(cx, cz, { kind: 'b', rot: ry, hw: w / 2, hd: T / 2, height: Y0 + top - 0.05 });
      else surf(cx, cz, { kind: 'b', rot: ry, hw: w / 2, hd: T / 2, top: Y0 + top });
      if (top - g0 > 1.2) surf(cx, cz, { kind: 'b', rot: ry, hw: w / 2, hd: T / 2, top: Y0 + top });
      if (state === 'breach' && Math.abs(t - gapC) / gapHalf < 1.4 && i % 2 === 0) { rubble(cx + px * 3, cz + pz * 3, 5, 3.2, 1.2); rubble(cx - px * 2.5, cz - pz * 2.5, 3, 2.5, 1); }
    }
    if (stair) {
      // a flight of steps up the inside face to the wall walk, starting near the gate end
      const steps = 18, rise = H / steps, tread = 0.9, sw = 2.2, off = T / 2 + sw / 2;
      for (let k = 0; k < steps; k++) {
        const t0 = 3 + k * tread, cx = A.x + ux * t0 - px * off, cz = A.z + uz * t0 - pz * off, g0 = gy(cx, cz), top = Math.max(g0 + 0.2, rise * (k + 1));
        put(box(tread + 0.02, top - g0 + 0.8, sw), 'stone', cx, g0 - 0.8 + (top - g0 + 0.8) / 2, cz, ry);
        surf(cx, cz, { kind: 'b', rot: ry, hw: tread / 2 + 0.01, hd: sw / 2, top: Y0 + top });
        coll(cx - px * (sw / 2 + 0.1), cz - pz * (sw / 2 + 0.1), { kind: 'b', rot: ry, hw: tread / 2, hd: 0.08, height: Y0 + top - 0.5, minY: Y0 + top - 2.5 });
      }
    }
  };
  // which stretches stand, which are broken, which are breached through (never the two either side of the gate)
  const states = [];
  for (let i = 0; i < NT; i++) { const r = R(); states.push(i === 0 || i === NT - 1 ? 'whole' : r < 0.18 ? 'breach' : r < 0.48 ? 'damaged' : 'whole'); }
  // (the whole ring in one go: it's seen whole from anywhere near)
  for (let q = 0; q < 1; q++) {
    for (let i = 0; i < NT; i++) {
      const A = P(towerTh[i], RW), B = P(towerTh[i + 1], RW);
      // (start and end the run at the towers' faces)
      const L = Math.hypot(B.x - A.x, B.z - A.z), ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
      wallRun({ x: A.x + ux * 4.5, z: A.z + uz * 4.5 }, { x: B.x - ux * 4.5, z: B.z - uz * 4.5 }, states[i], { stair: i === 0 });
      if (i > 0) tower(towerTh[i], 5.2, 11, { broken: states[i - 1] === 'breach' || states[i] === 'breach' || R() < 0.25, chhatri: i % 6 === 3, cannon: i === 2 });
    }
    flush();
  }

  // ---------------- the great gate ----------------
  {
    const G = FORT_ROAD.gate, c = P(thG, RW), ux = -Math.sin(thG), uz = Math.cos(thG), ry = rot(ux, uz); // local x along the wall
    const rx = Math.cos(thG), rz = Math.sin(thG); // outward
    void G;
    tower(thG - dG, 7, 14, { chhatri: true });
    tower(thG + dG, 7, 14, { chhatri: true });
    const gw = 2.8, gh = 5.6, top = 12.5, depth = 9.5, half = 6.5, b = -1.2;
    for (const sd of [-1, 1]) {
      const ox = sd * (gw + (half - gw) / 2);
      put(box(half - gw, top - b, depth), 'stone', c.x + ux * ox, b + (top - b) / 2, c.z + uz * ox, ry);
      coll(c.x + ux * ox, c.z + uz * ox, { kind: 'b', rot: ry, hw: (half - gw) / 2, hd: depth / 2, height: Y0 + top });
    }
    // above the arch: the stone over a pointed arch, extruded through the wall's depth
    {
      const s = new THREE.Shape();
      s.moveTo(-gw, 0);
      for (let k = 0; k <= 24; k++) { const a = Math.PI - (k / 24) * Math.PI; const pointy = 1 + 0.25 * Math.sin(a) ** 6; s.lineTo(Math.cos(a) * gw, Math.sin(a) * gw * 1.25 * pointy); }
      s.lineTo(gw, top - gh); s.lineTo(-gw, top - gh); s.lineTo(-gw, 0);
      const eg = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
      put(eg, 'stone', c.x, gh, c.z, ry);
    }
    // the dark of the passage's roof, the cornice, battlements, and a balcony window over the arch
    put(box(gw * 2, 0.1, depth - 0.2), 'void', c.x, gh + gw * 1.3, c.z, ry);
    put(box(half * 2 + 0.6, 0.45, depth + 0.6), 'dark', c.x, top - 0.1, c.z, ry);
    for (let k = -5; k <= 5; k++) put(box(0.9, 1.3, 0.5), 'stone', c.x + ux * k * 1.2 + rx * (depth / 2 - 0.25), top + 0.75, c.z + uz * k * 1.2 + rz * (depth / 2 - 0.25), ry);
    {
      const jx = c.x + rx * (depth / 2 + 0.7), jz = c.z + rz * (depth / 2 + 0.7), jy = gh + gw * 1.6 + 1.0;
      put(box(3.2, 0.25, 1.6), 'dark', jx, jy, jz, ry);
      for (const sd of [-1, 1]) put(new THREE.CylinderGeometry(0.1, 0.1, 1.6, 8), 'stone', jx + ux * sd * 1.35, jy + 0.9, jz + uz * sd * 1.35);
      put(box(2.4, 1.4, 0.1), 'void', jx - rx * 0.6, jy + 0.85, jz - rz * 0.6, ry);
      put(new THREE.SphereGeometry(1.0, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.7, 0.8, 0.9), 'stone', jx, jy + 1.75, jz, ry);
      put(box(3.8, 0.12, 2.0), 'dark', jx, jy + 1.7, jz, ry, 0, 0);
    }
    // the doors: one hangs open off a single hinge, the other has fallen flat in the passage; both studded
    // with the iron spikes that kept war elephants from ramming them
    const door = (x, y, z, ryy, rxx = 0) => {
      put(box(gw - 0.1, gh + gw * 0.9, 0.22), 'wood', x, y, z, ryy, rxx);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
        const lx = -0.8 + i * 0.8, ly = -2.6 + j * 1.6;
        const sp = new THREE.ConeGeometry(0.07, 0.35, 6).rotateX(Math.PI / 2).translate(lx, ly, 0.28);
        sp.rotateX(rxx); sp.rotateY(ryy); sp.translate(x, y, z); cur.iron.push(sp.toNonIndexed());
      }
      for (const ly of [-2.2, 0, 2.2]) { const st = box(gw - 0.15, 0.12, 0.06).translate(0, ly, 0.14); st.rotateX(rxx); st.rotateY(ryy); st.translate(x, y, z); cur.iron.push(st.toNonIndexed()); }
    };
    const hingeX = c.x + ux * gw - rx * 1.5, hingeZ = c.z + uz * gw - rz * 1.5;
    const openA = ry + 1.75, hx = hingeX + Math.cos(openA) * (-(gw - 0.1) / 2), hz = hingeZ - Math.sin(openA) * (-(gw - 0.1) / 2);
    door(hx, (gh + gw * 0.9) / 2 - 0.1, hz, openA, 0);
    coll(hx, hz, { kind: 'b', rot: openA, hw: (gw - 0.1) / 2, hd: 0.2, height: Y0 + 8 });
    door(c.x - ux * 1.2 - rx * 6.5, gy(c.x - rx * 6.5, c.z - rz * 6.5) + 0.2, c.z - uz * 1.2 - rz * 6.5, ry + 0.3, -Math.PI / 2);
    // and a hitching ring and a cannon left by the inside of the gate
    addCannon(c.x - rx * 14 + ux * 7, gy(c.x - rx * 14, c.z - rz * 14), c.z - rz * 14 + uz * 7, thG + 0.4);
    coll(c.x - rx * 14 + ux * 7, c.z - rz * 14 + uz * 7, { kind: 'c', r: 1.2 });
    addCannon(c.x - rx * 18 - ux * 8, gy(c.x - rx * 18, c.z - rz * 18), c.z - rz * 18 - uz * 8, thG - 1.9, false);
    flush();
  }

  // ---------------- inside ----------------
  // a frame for each building: its own x across its front, z toward its back, centred on (cx, cz), front facing the
  // middle of the fort
  const frame = (th, r) => {
    const c = P(th, r), fx = -Math.cos(th), fz = -Math.sin(th); // facing in
    const ax = -fz, az = fx; // across
    const ry = rot(ax, az);
    const at = (lx, lz) => ({ x: c.x + ax * lx - fx * lz, z: c.z + az * lx - fz * lz });
    return {
      c, ry, at,
      put: (geo, mat, lx, y, lz, dry = 0, rx = 0, rz = 0) => { const p = at(lx, lz); return put(geo, mat, p.x, y, p.z, ry + dry, rx, rz); },
      coll: (lx, lz, o) => { const p = at(lx, lz); coll(p.x, p.z, o.kind === 'b' ? { ...o, rot: ry + (o.rot ?? 0) } : o); },
      surf: (lx, lz, o) => { const p = at(lx, lz); surf(p.x, p.z, o.kind === 'b' ? { ...o, rot: ry + (o.rot ?? 0) } : o); },
      gy: (lx, lz) => { const p = at(lx, lz); return gy(p.x, p.z); },
    };
  };
  const archPiece = (w, d) => {
    // the stone over a cusped arch, w wide, from its springing up to h (returned with it)
    const s = new THREE.Shape(), r = w / 2, h = r * 1.15 * 1.08 + 0.45;
    s.moveTo(-r, 0);
    for (let k = 0; k <= 20; k++) { const a = Math.PI - (k / 20) * Math.PI, cusp = 1 + 0.08 * Math.abs(Math.sin(a * 5)); s.lineTo(Math.cos(a) * r, Math.sin(a) * r * 1.15 * cusp); }
    s.lineTo(r, h); s.lineTo(-r, h); s.lineTo(-r, 0);
    return { geo: new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), h };
  };

  // the palace: three storeys once; the right side has fallen in
  {
    const F = frame(thG + Math.PI, 40), fw = 26, fd = 16, fh = 4.6, g0 = F.gy(0, 0);
    const pierW = 1.1, nArch = 7, span = (fw - pierW) / nArch;
    // plinth and floor
    F.put(box(fw + 1.6, 1.0, fd + 1.6), 'dark', 0, g0 - 0.3, 0);
    F.surf(0, 0, { kind: 'b', hw: fw / 2 + 0.8, hd: fd / 2 + 0.8, top: Y0 + g0 + 0.2 });
    // the ground-floor arcade: piers along the front, arches between, a back range of rooms
    for (let i = 0; i <= nArch; i++) {
      const lx = -fw / 2 + pierW / 2 + i * span;
      F.put(box(pierW, fh, 1.2), 'stone', lx, g0 + 0.2 + fh / 2, -fd / 2 + 0.6);
      F.coll(lx, -fd / 2 + 0.6, { kind: 'b', hw: pierW / 2, hd: 0.6 });
      if (i < nArch) { const ap = archPiece(span - pierW, 1.2); F.put(ap.geo, 'stone', lx + span / 2, g0 + 0.2 + fh - ap.h, -fd / 2 + 0.6); }
    }
    F.put(box(fw, 0.5, 1.4), 'dark', 0, g0 + 0.2 + fh + 0.05, -fd / 2 + 0.5); // the cornice over the arcade
    // the back range: solid rooms with doorways onto the arcade
    F.put(box(fw, fh, 8), 'stone', 0, g0 + 0.2 + fh / 2, fd / 2 - 4);
    for (let i = 0; i < 5; i++) F.put(box(1.4, 2.6, 0.12), 'void', -fw / 2 + 3 + i * 5, g0 + 1.5, fd / 2 - 8.05);
    F.coll(0, fd / 2 - 4, { kind: 'b', hw: fw / 2, hd: 4 });
    for (const sd of [-1, 1]) { F.put(box(1.0, fh, fd - 9.2), 'stone', sd * (fw / 2 - 0.5), g0 + 0.2 + fh / 2, -fd / 2 + 1.2 + (fd - 9.2) / 2); F.coll(sd * (fw / 2 - 0.5), -fd / 2 + 1.2 + (fd - 9.2) / 2, { kind: 'b', hw: 0.5, hd: (fd - 9.2) / 2 }); }
    // the arcade's ceiling
    F.put(box(fw, 0.45, fd), 'dark', 0, g0 + 0.2 + fh + 0.25, 0);
    // the first floor: whole on the left, broken stumps of wall on the right
    const f1 = g0 + 0.2 + fh + 0.5;
    for (let i = 0; i < 13; i++) {
      const lx = -fw / 2 + 1 + i * 2, fallen = lx > 3;
      const hgt = fallen ? (R() < 0.4 ? 0 : 0.6 + R() * 2.2) : fh;
      if (hgt > 0) F.put(box(2.02, hgt, 0.9), 'stone', lx, f1 + hgt / 2, -fd / 2 + 1.0);
      if (!fallen && i % 2 === 1) F.put(box(1.0, 1.7, 0.1), 'void', lx, f1 + 2.2, -fd / 2 + 0.5);
      if (hgt > 0) { const bk = fallen ? hgt * (0.4 + R() * 0.6) : fh; F.put(box(2.02, bk, 0.9), 'stone', lx, f1 + bk / 2, fd / 2 - 0.5); }
    }
    for (const sd of [-1]) F.put(box(0.9, fh, fd), 'stone', sd * (fw / 2 - 0.45), f1 + fh / 2, 0);
    F.put(box(0.9, 2.0, fd * 0.6), 'stone', fw / 2 - 0.45, f1 + 1.0, fd * 0.2);
    // two jharokhas on the whole side: projecting balconies on stone brackets, a curved eave, a little dome
    for (const lx of [-9, -3]) {
      const z0 = -fd / 2 - 0.4, y = f1 + 1.0;
      F.put(box(2.4, 0.25, 1.2), 'dark', lx, y, z0);
      for (const sd of [-1, 1]) F.put(box(0.25, 0.7, 0.9), 'dark', lx + sd * 0.9, y - 0.45, z0 + 0.1, 0, 0.5);
      F.put(box(2.4, 1.0, 0.12), 'stone', lx, y + 0.6, z0 - 0.55);
      for (const sd of [-1, 0, 1]) F.put(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6), 'stone', lx + sd * 1.05, y + 1.3, z0 - 0.5);
      F.put(box(2.9, 0.12, 1.6), 'dark', lx, y + 2.15, z0 - 0.1, 0, -0.18);
      F.put(new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.4, 0.9, 0.9), 'stone', lx, y + 2.2, z0);
      F.put(box(2.0, 0.9, 0.08), 'plaster', lx, y + 0.65, z0 - 0.62);
    }
    // the second floor: one room left at the far left, with a chhatri on its roof, and the flag
    const f2 = f1 + fh;
    F.put(box(10, 0.4, fd), 'dark', -fw / 2 + 5, f1 + fh + 0.2, 0);
    F.put(box(9, fh * 0.8, 9), 'stone', -fw / 2 + 5, f2 + 0.4 + fh * 0.4, 1);
    for (let i = 0; i < 3; i++) F.put(box(1.0, 1.5, 0.1), 'void', -fw / 2 + 2.5 + i * 2.6, f2 + 2.4, -3.55);
    F.put(box(9.6, 0.35, 9.6), 'dark', -fw / 2 + 5, f2 + 0.6 + fh * 0.8, 1);
    const ch = F.at(-fw / 2 + 5, 1), chY = f2 + 0.8 + fh * 0.8;
    for (const [px, pz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) put(new THREE.CylinderGeometry(0.18, 0.2, 2.8, 8), 'stone', ch.x + px, chY + 1.4, ch.z + pz);
    put(box(4.2, 0.3, 4.2), 'dark', ch.x, chY + 2.95, ch.z);
    put(new THREE.SphereGeometry(1.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'stone', ch.x, chY + 3.1, ch.z);
    put(new THREE.CylinderGeometry(0.06, 0.06, 4.5, 6), 'iron', ch.x, chY + 6.0, ch.z);
    // the fallen half: a great slope of rubble and broken floor slabs where the right side came down
    for (let k = 0; k < 6; k++) F.put(box(3 + R() * 2, 0.4, 2 + R() * 2), 'dark', 4 + R() * 8, g0 + 0.6 + R() * 1.4, -fd / 2 - 1.5 - R() * 3, R() - 0.5, (R() - 0.5) * 0.7, (R() - 0.5) * 0.7);
    { const p = F.at(9, -fd / 2 - 3); rubble(p.x, p.z, 26, 5.5, 1.3); }
    { const p = F.at(6, -fd / 2 - 6); rubble(p.x, p.z, 12, 4, 1); }
    // lime plaster still clinging to the arcade here and there
    for (let i = 0; i < 4; i++) F.put(box(1.5 + R(), 1 + R(), 0.05), 'plaster', -fw / 2 + 2 + i * 3.1, g0 + 1.6 + R() * 2, -fd / 2 - 0.02);
    // the flag
    {
      const flagM = new THREE.MeshStandardMaterial({ color: '#e8742a', roughness: 0.8, side: THREE.DoubleSide });
      applyClothWave(flagM, { mode: 1, size: 2.2 });
      const fg = new THREE.PlaneGeometry(2.2, 1.3, 12, 6).translate(1.1, 0, 0);
      // tattered: the free edge torn into ragged tongues
      const pp = fg.attributes.position;
      for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), y = pp.getY(i); if (x > 1.7) pp.setX(i, x - (Math.sin(y * 11) * 0.5 + 0.5) * (x - 1.7) * 0.9); }
      const flag = new THREE.Mesh(fg, flagM);
      flag.position.set(ch.x, chY + 7.6, ch.z); flag.castShadow = true;
      root.add(flag);
    }
  }

  // the temple: its mandapa of pillars, the sanctum, and the spire fallen to a stump (the amalaka from its top
  // lying in the grass where it came down)
  {
    const F = frame(thG + Math.PI / 2 + 0.25, 46), g0 = F.gy(0, 0), ph = 1.2;
    F.put(box(11, ph + 0.8, 15), 'dark', 0, g0 + ph / 2 - 0.4, 1);
    F.surf(0, 1, { kind: 'b', hw: 5.5, hd: 7.5, top: Y0 + g0 + ph });
    for (let k = 0; k < 3; k++) { F.put(box(4, (k + 1) * 0.4 + 0.5, 0.6), 'stone', 0, g0 - 0.5 + ((k + 1) * 0.4 + 0.5) / 2, -6.5 - 0.3 - (2 - k) * 0.6); F.surf(0, -6.8 - (2 - k) * 0.6, { kind: 'b', hw: 2, hd: 0.3, top: Y0 + g0 + (k + 1) * 0.4 }); }
    // the mandapa's pillars, two fallen
    for (let i = 0; i < 8; i++) {
      const lx = (i % 2 ? 1 : -1) * 3.6, lz = -5 + Math.floor(i / 2) * 2.6;
      if (i === 5 || i === 6) { F.put(new THREE.CylinderGeometry(0.32, 0.36, 3.6, 10), 'stone', lx + (i === 5 ? 2.2 : -2.4), g0 + ph + 0.3, lz + 0.4, 0.4, 0, Math.PI / 2); continue; }
      F.put(new THREE.CylinderGeometry(0.3, 0.34, 3.6, 10), 'stone', lx, g0 + ph + 1.8, lz);
      F.put(box(0.9, 0.35, 0.9), 'dark', lx, g0 + ph + 3.7, lz);
      F.put(box(0.9, 0.3, 0.9), 'dark', lx, g0 + ph + 0.15, lz);
      F.coll(lx, lz, { kind: 'c', r: 0.38, height: Y0 + g0 + ph + 4 });
    }
    F.put(box(8.2, 0.4, 3.0), 'dark', 0, g0 + ph + 4.05, -3.7); // a roof slab still up
    // the sanctum
    F.put(box(6, 5, 6), 'stone', 0, g0 + ph + 2.5, 4.5);
    F.put(box(1.2, 2.2, 0.1), 'void', 0, g0 + ph + 1.1, 1.45);
    F.coll(0, 4.5, { kind: 'b', hw: 3, hd: 3, height: Y0 + g0 + ph + 5 });
    // the spire: tier on tier, curving in, broken off a third of the way up
    for (let k = 0; k < 5; k++) { const s = 5.6 - k * 0.55; F.put(box(s, 0.9, s), k % 2 ? 'dark' : 'stone', 0, g0 + ph + 5.45 + k * 0.9, 4.5); }
    for (let k = 0; k < 6; k++) F.put(box(1 + R(), 0.6 + R() * 0.8, 1 + R()), 'stone', (R() - 0.5) * 2.4, g0 + ph + 9.9 + R() * 0.4, 4.5 + (R() - 0.5) * 2.4, R(), R() * 0.3, R() * 0.3);
    { const p = F.at(7.5, 6); put(new THREE.CylinderGeometry(1.6, 1.6, 0.9, 20), 'stone', p.x, F.gy(7.5, 6) + 0.6, p.z, 0, 0.35, 0.2); for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; put(box(0.3, 0.95, 0.3), 'dark', p.x + Math.cos(a) * 1.6, F.gy(7.5, 6) + 0.6, p.z + Math.sin(a) * 1.6, -a, 0.35, 0.2); } coll(p.x, p.z, { kind: 'c', r: 1.7 }); }
    { const p = F.at(-7, 5); rubble(p.x, p.z, 10, 3, 1); }
  }

  // the kund: a square stepped tank sunk into the hilltop (the ground is dug out under it, see world.js), seven
  // flights down to the green water, each tier a walkable step; a paved rim round the top
  {
    const K = FORT.kund, kx = K.x - FORT.x, kz = K.z - FORT.z, tiers = 7, tread = 1.05, rise = 0.55, bot = -K.depth - 0.5;
    const ring = (s0, s1, top, mat) => {
      // a square annulus from half-size s1 (inner) out to s0, top at `top`, down to the dug-out bottom
      const w = s0 - s1, hgt = top - bot;
      put(box(s0 * 2, hgt, w), mat, kx, bot + hgt / 2, kz - s1 - w / 2); put(box(s0 * 2, hgt, w), mat, kx, bot + hgt / 2, kz + s1 + w / 2);
      put(box(w, hgt, s1 * 2), mat, kx - s1 - w / 2, bot + hgt / 2, kz); put(box(w, hgt, s1 * 2), mat, kx + s1 + w / 2, bot + hgt / 2, kz);
      for (const [ox, oz, hw, hd] of [[0, -s1 - w / 2, s0, w / 2], [0, s1 + w / 2, s0, w / 2], [-s1 - w / 2, 0, w / 2, s1], [s1 + w / 2, 0, w / 2, s1]]) surf(kx + ox, kz + oz, { kind: 'b', rot: 0, hw, hd, top: Y0 + top });
    };
    ring(K.rim, K.half, 0.25, 'dark'); // the paved rim
    for (let k = 0; k < tiers; k++) ring(K.half - k * tread, K.half - (k + 1) * tread, -rise * (k + 1) + 0.25, k % 2 ? 'stone' : 'dark');
    const inner = K.half - tiers * tread;
    put(box(inner * 2 + 0.1, 0.3, inner * 2 + 0.1), 'dark', kx, -rise * tiers - 0.6, kz);
    surf(kx, kz, { kind: 'b', rot: 0, hw: inner, hd: inner, top: Y0 - rise * tiers - 0.45 });
    put(new THREE.PlaneGeometry((inner + tread * 2) * 2, (inner + tread * 2) * 2).rotateX(-Math.PI / 2), 'water', kx, -rise * (tiers - 2) + 0.25 - 0.18, kz);
    // little pavilions at two corners of the rim, and a low parapet round it
    for (const [sx, sz] of [[-1, -1], [1, 1]]) {
      const cx = kx + sx * (K.rim - 1.5), cz = kz + sz * (K.rim - 1.5);
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(new THREE.CylinderGeometry(0.13, 0.15, 2.4, 8), 'stone', cx + px, 0.25 + 1.2, cz + pz);
      put(box(2.6, 0.25, 2.6), 'dark', cx, 2.75, cz);
      put(new THREE.SphereGeometry(1.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 'stone', cx, 2.85, cz);
    }
    for (const [ox, oz, w, d] of [[0, -K.rim + 0.2, K.rim * 2, 0.4], [0, K.rim - 0.2, K.rim * 2, 0.4], [-K.rim + 0.2, 0, 0.4, K.rim * 2], [K.rim - 0.2, 0, 0.4, K.rim * 2]]) {
      // (an opening on the side toward the gate, to walk in by)
      if (ox > 0) { for (const sd of [-1, 1]) { put(box(w, 0.7, (K.rim - 2.2)), 'stone', kx + ox, 0.6, kz + sd * (K.rim / 2 + 1.1)); coll(kx + ox, kz + sd * (K.rim / 2 + 1.1), { kind: 'b', rot: 0, hw: w / 2, hd: (K.rim - 2.2) / 2, height: Y0 + 0.95 }); } continue; }
      put(box(w, 0.7, d), 'stone', kx + ox, 0.6, kz + oz);
      coll(kx + ox, kz + oz, { kind: 'b', rot: 0, hw: w / 2, hd: d / 2, height: Y0 + 0.95 });
    }
  }

  // the baradari: a pavilion of twelve pillars where the court once sat in the evening breeze; part of its roof
  // is down, two pillars broken; and an old well nearby with a broken pulley frame
  {
    const F = frame(thG + 2.35, 30), g0 = F.gy(0, 0);
    F.put(box(12, 0.9, 9), 'dark', 0, g0 - 0.15, 0);
    F.surf(0, 0, { kind: 'b', hw: 6, hd: 4.5, top: Y0 + g0 + 0.3 });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const lx = -4.8 + i * 3.2, lz = -3.2 + j * 3.2, broken = (i === 3 && j === 0) || (i === 1 && j === 2);
      const hgt = broken ? 1.2 + R() : 3.6;
      F.put(new THREE.CylinderGeometry(0.25, 0.28, hgt, 10), 'stone', lx, g0 + 0.3 + hgt / 2, lz);
      if (!broken) F.put(box(0.7, 0.3, 0.7), 'dark', lx, g0 + 0.3 + hgt + 0.15, lz);
      F.coll(lx, lz, { kind: 'c', r: 0.3, height: Y0 + g0 + 0.3 + hgt });
    }
    for (let i = 0; i < 3; i++) F.put(box(3.4, 0.35, 9.6), 'dark', -4.8 + 1.6 + i * 3.2 - (i === 2 ? 0 : 0), g0 + 4.25, 0, 0, 0, i === 2 ? 0 : 0);
    F.put(box(12.6, 0.3, 3.4), 'stone', 0, g0 + 4.6, -1.6);
    F.put(new THREE.CylinderGeometry(0.28, 0.28, 2.4, 10), 'stone', 7.5, g0 + 0.3, 2, 0.6, 0, Math.PI / 2);
    // the well
    const w = F.at(9, -6), wg = F.gy(9, -6);
    put(new THREE.CylinderGeometry(1.7, 1.8, 1.0, 20, 1, true), 'stone', w.x, wg + 0.45, w.z);
    put(new THREE.CylinderGeometry(1.3, 1.3, 0.95, 20, 1, true), 'dark', w.x, wg + 0.45, w.z);
    put(new THREE.RingGeometry(1.3, 1.8, 20).rotateX(-Math.PI / 2), 'dark', w.x, wg + 0.96, w.z);
    put(new THREE.CircleGeometry(1.3, 20).rotateX(-Math.PI / 2), 'void', w.x, wg + 0.2, w.z);
    for (const sd of [-1, 1]) put(box(0.25, 2.4, 0.25), 'stone', w.x + sd * 1.5, wg + 1.6, w.z);
    put(box(3.2, 0.2, 0.2), 'wood', w.x, wg + 2.7, w.z, 0, 0, 0.25);
    coll(w.x, w.z, { kind: 'c', r: 1.85, height: Y0 + wg + 1.0 });
  }

  // khejri trees growing up out of the ruins, and rubble lying all about the court
  {
    for (const [th, r] of [[thG + 0.9, 58], [thG - 0.8, 30], [thG + 3.6, 62], [thG + 2.8, 50], [thG - 2.2, 60], [thG + 1.6, 22]]) {
      const c = P(th, r), t = khejriGeos(R, 1.1 + R() * 0.5), ry = R() * 6, ty = gy(c.x, c.z);
      for (const g of t.bark) put(g, 'bark', c.x, ty, c.z, ry);
      for (const g of t.leaf) put(g, 'leaf', c.x, ty, c.z, ry);
      coll(c.x, c.z, { kind: 'c', r: 0.3 });
    }
    for (let i = 0; i < 16; i++) {
      const th = R() * Math.PI * 2, r = 20 + R() * 52, c = P(th, r);
      if (Math.abs(((th - thG + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.25) continue; // (keep the way in from the gate clear)
      rubble(c.x, c.z, 4 + Math.floor(R() * 5), 2.2, 0.8);
    }
    flush();
  }
  return { group: root };
}
