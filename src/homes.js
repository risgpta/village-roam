// Homes you can walk into: a few houses in the main village with a real doorway and real rooms. The front room —
// a charpai with a quilt and a bolster, a tin trunk piled with folded razais, tall clay grain bins, a wall niche
// of brass and steel pots under a framed picture, a calendar, clothes on wooden pegs, a little mirror, a striped
// dari on the floor, a radio or a small TV, a ceiling fan turning slowly under a bare bulb; through a doorway in
// the partition, the kitchen — a mud chulha with live embers and a pot on it, a rack of shining steel plates, a
// stand of water pots, sacks of grain, firewood, a low stool, and in some homes a red gas cylinder by a little
// stove. Plastered walls, ochre below and lime-white above with a painted border, a lipa floor. Somebody's
// grandfather sits on the charpai in one of them.
// When the boy steps in, that house's roof lifts away (and the camera rises to look down into the rooms).
import * as THREE from 'three';
import { layout, heightAt, colliders, surfaces, localToWorld } from './world.js';
import { M } from './props.js';
import { toTexture, mudWallCanvas, wovenCanvas } from './textures.js';
import { rng } from './noise.js';
import { lathe } from './shapes.js';
import { Person } from './people.js';
import { consolidate } from './animals.js';

export const HOME = { W: 7.6, D: 6.2, H: 2.85, ph: 0.35, t: 0.22, doorX: -1.6, part: 1.0 };

function innerWallCanvas(seed) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'), R = rng(seed);
  g.fillStyle = '#ece6d8'; g.fillRect(0, 0, 512, 256); // lime-wash above
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(140,120,90,${R() * 0.05})`; g.beginPath(); g.arc(R() * 512, R() * 170, 4 + R() * 22, 0, 7); g.fill(); }
  const band = 256 - 82; // the dado: ochre earth plaster up to about a metre
  g.fillStyle = ['#b9743c', '#9a5a32', '#7a8a9a'][seed % 3]; g.fillRect(0, band, 512, 82);
  for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(60,30,10,${R() * 0.08})`; g.fillRect(R() * 512, band + R() * 82, 2 + R() * 10, 2 + R() * 6); }
  g.fillStyle = '#f4efe2'; g.fillRect(0, band - 6, 512, 4); // a white line along its top
  // a painted border of little triangles and dots
  g.fillStyle = '#c4241c';
  for (let x = 0; x < 512; x += 16) { g.beginPath(); g.moveTo(x, band - 6); g.lineTo(x + 8, band - 16); g.lineTo(x + 16, band - 6); g.fill(); }
  g.fillStyle = '#2e6b4a'; for (let x = 8; x < 512; x += 16) { g.beginPath(); g.arc(x, band - 22, 2.2, 0, 7); g.fill(); }
  return c;
}
function floorCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), R = rng(77);
  g.fillStyle = '#a8784a'; g.fillRect(0, 0, 256, 256);
  // the arcs a hand leaves smoothing a cow-dung-and-clay floor
  g.strokeStyle = 'rgba(70,40,20,0.12)'; g.lineWidth = 2;
  for (let i = 0; i < 90; i++) { g.beginPath(); g.arc(R() * 256, R() * 256, 10 + R() * 30, R() * 6, R() * 6 + 1.6); g.stroke(); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '60,35,15' : '220,190,150'},${R() * 0.07})`; g.fillRect(R() * 256, R() * 256, 2, 2); }
  return c;
}
function dariCanvas(seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d'), R = rng(seed);
  const cols = [['#2a4a8a', '#e8d8b8', '#c4241c'], ['#7a2b2b', '#e9c46a', '#2a2a2a'], ['#2e6b4a', '#efe6d0', '#d8742a']][seed % 3];
  for (let y = 0; y < 128; y += 8) { g.fillStyle = cols[(y / 8) % 3]; g.fillRect(0, y, 256, 8); }
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let x = 0; x < 256; x += 3) g.fillRect(x, 0, 1, 128);
  void R;
  return c;
}
function calendarCanvas(seed) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const g = c.getContext('2d'), R = rng(seed);
  g.fillStyle = '#fbf6ea'; g.fillRect(0, 0, 128, 192);
  // a bright picture: a sun over hills and a temple, in the colours of a shop calendar
  const gr = g.createLinearGradient(0, 8, 0, 110); gr.addColorStop(0, '#f2a41a'); gr.addColorStop(1, '#e85a2a'); g.fillStyle = gr; g.fillRect(8, 8, 112, 100);
  g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(64, 50, 16, 0, 7); g.fill();
  g.fillStyle = '#2e6b4a'; g.beginPath(); g.moveTo(8, 108); g.lineTo(40, 70); g.lineTo(70, 108); g.fill(); g.beginPath(); g.moveTo(50, 108); g.lineTo(90, 64); g.lineTo(120, 108); g.fill();
  g.fillStyle = '#c4241c'; g.fillRect(56, 80, 16, 28); g.beginPath(); g.moveTo(52, 80); g.lineTo(64, 64); g.lineTo(76, 80); g.fill();
  g.fillStyle = '#b8322b'; g.font = 'bold 12px serif'; g.textAlign = 'center'; g.fillText('२०२६', 64, 124);
  g.fillStyle = '#333'; for (let r = 0; r < 5; r++) for (let k = 0; k < 7; k++) g.fillRect(12 + k * 15, 132 + r * 11, 9, 7);
  void R;
  return c;
}
function frameCanvas(seed) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = ['#2a4a8a', '#7a2b6e', '#1e6f5a'][seed % 3]; g.fillRect(0, 0, 96, 128);
  g.fillStyle = '#f2b705'; g.beginPath(); g.arc(48, 46, 26, 0, 7); g.fill(); // a halo
  g.fillStyle = '#e8b48a'; g.beginPath(); g.arc(48, 46, 14, 0, 7); g.fill();
  g.fillStyle = ['#e0612b', '#f2efe6', '#c4241c'][seed % 3]; g.beginPath(); g.moveTo(26, 120); g.lineTo(48, 62); g.lineTo(70, 120); g.fill();
  return c;
}

export function buildHomes(scene) {
  const list = layout.houses.filter((h) => h.walkIn);
  const { W, D, H, ph, t, doorX, part } = HOME;
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
  const mats = {
    floor: std('#ffffff', { map: toTexture(floorCanvas(), { repeat: [2, 2] }), roughness: 0.95 }),
    wood: std('#6a4a30'), woodDark: std('#3e2b1d'), woodLight: std('#9a7a50'),
    jute: std('#ffffff', { map: toTexture(wovenCanvas(), { repeat: [2, 4] }) }),
    steel: std('#d6d9dc', { metalness: 0.85, roughness: 0.22 }), brass: std('#c9993a', { metalness: 0.8, roughness: 0.3 }),
    clay: std('#a6512e', { roughness: 0.8 }), clayWet: std('#7a3a20', { roughness: 0.6 }), mud: std('#9a6a44', { roughness: 0.95 }),
    tin: std('#2f5f8f', { metalness: 0.4, roughness: 0.5 }), black: std('#1a1816', { roughness: 0.5 }), soot: std('#2a2420', { roughness: 1 }),
    ember: std('#3a1205', { emissive: '#ff5a1a', emissiveIntensity: 1.4 }), bulb: std('#fff6dd', { emissive: '#ffd890', emissiveIntensity: 0.2 }),
    glass: std('#a8c8d8', { metalness: 0.9, roughness: 0.05 }), red: std('#c4201c', { roughness: 0.45 }), white: std('#f2efe6'), sack: std('#c9b088', { roughness: 1 }),
    cloth: ['#c4241c', '#2a6aa8', '#f2b705', '#2e8b57', '#7a2b6e', '#e0612b'].map((c) => std(c, { roughness: 0.95, side: THREE.DoubleSide })),
    inner: [0, 1, 2].map((s) => std('#ffffff', { map: toTexture(innerWallCanvas(s)), roughness: 0.95 })),
    outer: [std('#ffffff', { map: toTexture(mudWallCanvas('#c98f5c', 31)), roughness: 0.95 }), std('#ffffff', { map: toTexture(mudWallCanvas('#d8b48a', 41)), roughness: 0.95 })],
    dari: [0, 1, 2].map((s) => std('#ffffff', { map: toTexture(dariCanvas(s)), roughness: 1 })),
    cal: std('#ffffff', { map: toTexture(calendarCanvas(1)), roughness: 0.8 }),
    pics: [0, 1, 2].map((s) => std('#ffffff', { map: toTexture(frameCanvas(s)), roughness: 0.6 })),
  };
  const homes = [];
  list.forEach((h, i) => {
    const R = rng(h.seed ^ 0x5151);
    const g = new THREE.Group(), y0 = heightAt(h.x, h.z) - 0.05;
    g.position.set(h.x, y0, h.z); g.rotation.y = h.rot;
    scene.add(g);
    const inner = mats.inner[i % 3], outer = mats.outer[i % 2];
    const add = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
    const box = (w, hh, d) => new THREE.BoxGeometry(w, hh, d);
    const W2 = (lx, lz) => localToWorld(h, lx, lz);
    const coll = (lx, lz, hw, hd, rot = 0) => colliders.push({ kind: 'b', ...W2(lx, lz), rot: h.rot + rot, hw, hd });
    const F = ph + 0.04; // the floor's top
    // the plinth, a step at the door, the floor
    add(box(W + 0.8, ph + 0.6, D + 0.8), M.plinth, 0, (ph - 0.6) / 2, 0);
    add(box(1.8, 0.2, 0.6), M.plinth, doorX, 0.1, D / 2 + 0.7);
    add(box(W - 2 * t, 0.05, D - 2 * t), mats.floor, 0, ph + 0.02, 0);
    surfaces.push({ kind: 'b', ...W2(0, 0), rot: h.rot, hw: W / 2 + 0.4, hd: D / 2 + 0.4, top: y0 + F });
    surfaces.push({ kind: 'b', ...W2(doorX, D / 2 + 0.7), rot: h.rot, hw: 0.9, hd: 0.3, top: y0 + 0.2 });
    // a wall run along x (front/back) or z (sides), from a to b at height y0..y1, with its inner face toward `inSide`
    // (+1/-1 along the wall's normal): an outer skin of mud plaster and an inner one of lime and ochre
    // (only a piece that stands on the floor stops anyone: the stretch over a door or a window is left open)
    const wallX = (z, a, b, y1, yb = ph, outSign = Math.sign(z)) => {
      const w = b - a, cx = (a + b) / 2, hh = y1 - yb;
      if (w <= 0.01 || hh <= 0.01) return;
      add(box(w, hh, t / 2), outer, cx, yb + hh / 2, z + outSign * t / 4);
      add(box(w, hh, t / 2), inner, cx, yb + hh / 2, z - outSign * t / 4);
      if (yb <= ph + 0.01) coll(cx, z, w / 2, t / 2);
    };
    const wallZ = (x, a, b, y1, yb = ph, outSign = Math.sign(x), skin = outer) => {
      const w = b - a, cz = (a + b) / 2, hh = y1 - yb;
      if (w <= 0.01 || hh <= 0.01) return;
      add(box(t / 2, hh, w), skin, x + outSign * t / 4, yb + hh / 2, cz);
      add(box(t / 2, hh, w), inner, x - outSign * t / 4, yb + hh / 2, cz);
      if (yb <= ph + 0.01) coll(x, cz, t / 2, w / 2);
    };
    const zf = D / 2 - t / 2, zb = -D / 2 + t / 2, xl = -W / 2 + t / 2, xr = W / 2 - t / 2;
    const top = ph + H;
    // front: the door (1.1 m) in the front room, a barred window in the kitchen
    const dw = 1.1, dh = 2.05, winX = 2.4, ww = 0.9, sill = ph + 0.95, wtop = ph + 1.85;
    wallX(zf, -W / 2, doorX - dw / 2, top); wallX(zf, doorX + dw / 2, winX - ww / 2, top); wallX(zf, winX + ww / 2, W / 2, top);
    wallX(zf, doorX - dw / 2, doorX + dw / 2, top, ph + dh);
    wallX(zf, winX - ww / 2, winX + ww / 2, sill); wallX(zf, winX - ww / 2, winX + ww / 2, top, wtop);
    // back: a window in the front room
    const bwX = -1.8;
    wallX(zb, -W / 2, bwX - ww / 2, top); wallX(zb, bwX + ww / 2, W / 2, top);
    wallX(zb, bwX - ww / 2, bwX + ww / 2, sill); wallX(zb, bwX - ww / 2, bwX + ww / 2, top, wtop);
    // the two ends
    wallZ(xl, -D / 2 + t, D / 2 - t, top); wallZ(xr, -D / 2 + t, D / 2 - t, top);
    // the partition between the front room and the kitchen, a doorway through its middle
    wallZ(part, -D / 2 + t, -0.45, top, ph, 1, inner); wallZ(part, 0.45, D / 2 - t, top, ph, 1, inner); wallZ(part, -0.45, 0.45, top, ph + 2.0, 1, inner);
    // window bars and open wooden shutters; the door frame and its two leaves standing open inward
    for (const [wx, wz, s] of [[winX, zf, 1], [bwX, zb, -1]]) {
      for (let k = 1; k < 5; k++) add(new THREE.CylinderGeometry(0.012, 0.012, wtop - sill, 5), mats.woodDark, wx - ww / 2 + (k * ww) / 5, (sill + wtop) / 2, wz);
      for (const sd of [-1, 1]) { const sh = add(box(ww / 2, wtop - sill, 0.04), M.doors[(i + 1) % 4], wx + sd * (ww / 2 + ww / 4), (sill + wtop) / 2, wz + s * (t / 2 + 0.03)); sh.rotation.y = sd * s * 0.15; }
    }
    add(box(dw + 0.2, 0.12, t + 0.06), mats.woodDark, doorX, ph + dh + 0.06, zf);
    for (const sd of [-1, 1]) { add(box(0.1, dh, t + 0.06), mats.woodDark, doorX + sd * (dw / 2 + 0.05), ph + dh / 2, zf); const leaf = add(box(dw / 2 - 0.02, dh - 0.05, 0.05), M.doors[i % 4], 0, 0, 0); const piv = new THREE.Group(); piv.position.set(doorX + sd * dw / 2, ph + dh / 2, zf - t / 2); piv.rotation.y = sd * 1.35; g.add(piv); piv.add(leaf); leaf.position.set(-sd * (dw / 4 - 0.01), 0, -0.03); }
    // the roof: a gable of tiles (or thatch) over the rooms, its beams, and the mud gable ends — all one group, so
    // it can be lifted off when the boy is inside
    const roof = new THREE.Group(); g.add(roof);
    {
      const roofH = 1.5, L = Math.hypot(D / 2, roofH) + 0.65, ang = Math.atan2(roofH, D / 2), ridgeY = top + roofH, mat = i % 2 ? M.thatch : M.tile;
      for (const s of [-1, 1]) { const r = add(box(W + 0.9, 0.14, L), mat, 0, ridgeY - (Math.sin(ang) * L) / 2, (s * Math.cos(ang) * L) / 2, roof); r.rotation.x = s * ang; }
      const sh = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, roofH)]);
      for (const sx of [-1, 1]) { const ge = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false }).rotateY(Math.PI / 2).translate(sx * (W / 2) - (sx > 0 ? t : 0), top, 0); add(ge, M.mudPlain, 0, 0, 0, roof); }
      add(box(W + 1.0, 0.16, 0.3), mat === M.thatch ? M.woodDark : M.terracotta, 0, ridgeY + 0.02, 0, roof);
      for (const bz of [-1.6, 0, 1.6]) add(box(W - 0.2, 0.14, 0.14), mats.woodDark, 0, top - 0.05, bz, roof);
    }
    // ---- the front room ----
    const fx0 = -W / 2 + t, fx1 = part - t / 2;
    // the charpai along the back wall: a wooden frame, woven jute, a quilt and a bolster
    {
      const cx = -2.35, cz = -D / 2 + t + 0.62, cw = 1.95, cd = 0.95, sy = F + 0.42;
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.CylinderGeometry(0.045, 0.035, 0.42, 6), mats.wood, cx + lx * (cw / 2 - 0.06), F + 0.21, cz + lz * (cd / 2 - 0.06));
      for (const sd of [-1, 1]) { add(box(cw, 0.07, 0.07), mats.wood, cx, sy, cz + sd * (cd / 2 - 0.04)); add(box(0.07, 0.07, cd), mats.wood, cx + sd * (cw / 2 - 0.04), sy, cz); }
      add(box(cw - 0.1, 0.03, cd - 0.1), mats.jute, cx, sy + 0.02, cz);
      add(box(cw * 0.75, 0.08, cd - 0.15), mats.cloth[(i + 2) % 6], cx + 0.2, sy + 0.08, cz);
      add(new THREE.CylinderGeometry(0.11, 0.11, cd - 0.25, 10).rotateX(Math.PI / 2), mats.cloth[(i + 4) % 6], cx - cw / 2 + 0.2, sy + 0.15, cz);
      coll(cx, cz, cw / 2, cd / 2);
      if (i === 0) {
        // somebody's dada, resting on the charpai
        const dadi = new Person({ dress: 'kurta', k: 0.95, top: '#f4f2ec', bottom: '#efe9dc', headwear: 'cap', turban: '#f2efe6', mustache: true, beard: true, skin: '#6e4530' });
        dadi.seatH = 0.47; dadi.noGear = true;
        const p = W2(cx + 0.4, cz + cd / 2 - 0.1);
        dadi.root.position.set(p.x, y0 + F, p.z); dadi.root.rotation.y = h.rot;
        scene.add(dadi.root);
        homes.dadi = dadi;
      }
    }
    // the tin trunk with folded quilts piled on it, by the side wall
    {
      const bx = fx0 + 0.36, bz = 0.55;
      add(box(0.6, 0.48, 0.95), mats.tin, bx, F + 0.24, bz);
      add(box(0.62, 0.04, 0.97), mats.black, bx, F + 0.48, bz);
      for (let k = 0; k < 4; k++) add(box(0.56, 0.1, 0.85), mats.cloth[(i + k) % 6], bx, F + 0.55 + k * 0.1, bz);
      coll(bx, bz, 0.32, 0.5);
      // a radio (or in one house, a little TV on a stool in the corner)
      if (i % 2) add(box(0.32, 0.18, 0.12), mats.black, bx, F + 1.0, bz + 0.1);
      else {
        const tx = fx1 - 0.45, tz = D / 2 - t - 0.45;
        add(box(0.5, 0.5, 0.5), mats.woodLight, tx, F + 0.25, tz);
        add(box(0.55, 0.42, 0.45), mats.black, tx, F + 0.72, tz);
        add(box(0.42, 0.32, 0.02), mats.glass, tx, F + 0.73, tz - 0.23).rotation.y = 0;
        add(box(0.58, 0.02, 0.48), mats.white, tx, F + 0.94, tz);
        coll(tx, tz, 0.3, 0.3);
      }
    }
    // the grain bins: tall clay kothis in the back corner
    for (const [bx, bz, s] of [[part - t / 2 - 0.42, -D / 2 + t + 0.42, 1], [part - t / 2 - 1.12, -D / 2 + t + 0.38, 0.85]]) {
      add(lathe([[0, 0], [0.3 * s, 0], [0.36 * s, 0.25], [0.37 * s, 0.9], [0.32 * s, 1.25], [0.2 * s, 1.35], [0.0, 1.36]], 14), mats.mud, bx, F, bz);
      add(new THREE.CylinderGeometry(0.16 * s, 0.16 * s, 0.05, 12), mats.clay, bx, F + 1.38, bz);
      colliders.push({ kind: 'c', ...W2(bx, bz), r: 0.37 * s });
    }
    // the wall niche on the partition: a shelf of brass and steel, a framed picture over it, a clock
    {
      const sx = fx1 - 0.08, sy = F + 1.45;
      add(box(0.16, 0.04, 1.2), mats.wood, sx, sy, 1.4);
      for (let k = 0; k < 5; k++) { const v = add(lathe([[0, 0], [0.06, 0], [0.075, 0.06], [0.06, 0.12], [0.04, 0.14]], 10), k % 2 ? mats.brass : mats.steel, sx - 0.02, sy + 0.02, 0.9 + k * 0.24); v.scale.setScalar(0.8 + (k % 3) * 0.2); }
      const pic = add(new THREE.PlaneGeometry(0.38, 0.5), mats.pics[i % 3], sx - 0.01, sy + 0.55, 1.4); pic.rotation.y = -Math.PI / 2;
      add(box(0.03, 0.56, 0.44), mats.woodDark, sx + 0.01, sy + 0.55, 1.4);
      const gar = add(new THREE.TorusGeometry(0.2, 0.025, 5, 16, Math.PI), mats.cloth[5], sx - 0.04, sy + 0.42, 1.4); gar.rotation.set(Math.PI, Math.PI / 2, 0); // a marigold garland
      add(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 16).rotateZ(Math.PI / 2), mats.white, sx - 0.01, sy + 0.9, 0.55);
    }
    // the calendar over the charpai, clothes on pegs, the mirror by the door
    { const c = add(new THREE.PlaneGeometry(0.42, 0.62), mats.cal, -2.35, F + 1.75, -D / 2 + t + 0.01); void c; }
    for (let k = 0; k < 3; k++) {
      const pz = -1.5 + k * 0.55;
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 5).rotateZ(Math.PI / 2), mats.woodDark, fx0 + 0.07, F + 1.75, pz);
      const cl = add(new THREE.PlaneGeometry(0.42, 0.7), mats.cloth[(i + k + 1) % 6], fx0 + 0.13, F + 1.4, pz); cl.rotation.set(0, Math.PI / 2, 0.06 * (k - 1));
    }
    add(box(0.03, 0.4, 0.3), mats.woodDark, fx0 + 0.01, F + 1.55, D / 2 - t - 0.9); add(box(0.01, 0.34, 0.24), mats.glass, fx0 + 0.03, F + 1.55, D / 2 - t - 0.9);
    // the dari on the floor
    { const r = add(new THREE.PlaneGeometry(2.0, 1.25).rotateX(-Math.PI / 2), mats.dari[i % 3], -1.7, F + 0.012, 0.1); r.receiveShadow = true; r.castShadow = false; }
    // the fan, and the bulb
    const fan = new THREE.Group(); fan.position.set(-1.6, top - 0.1, -0.2); g.add(fan);
    add(new THREE.CylinderGeometry(0.015, 0.015, 0.45, 5), mats.white, 0, -0.22, 0, fan);
    const rotor = new THREE.Group(); rotor.position.y = -0.48; fan.add(rotor);
    add(new THREE.CylinderGeometry(0.1, 0.12, 0.1, 14), mats.white, 0, 0, 0, rotor);
    for (let k = 0; k < 3; k++) { const b = add(box(0.62, 0.012, 0.11), mats.white, 0.38, -0.02, 0, rotor); b.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (k / 3) * Math.PI * 2); b.rotation.y = (k / 3) * Math.PI * 2; b.rotation.x = 0.08; }
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 4), mats.black, -0.2, top - 0.3, 1.5);
    add(new THREE.SphereGeometry(0.06, 10, 8), mats.bulb, -0.2, top - 0.58, 1.5);
    // ---- the kitchen ----
    const kx0 = part + t / 2, kx1 = W / 2 - t;
    {
      // the chulha: a U of mud with the embers glowing inside, a black kadhai on it, soot on the wall above
      const cx = kx1 - 0.5, cz = -D / 2 + t + 0.4;
      for (const sd of [-1, 1]) add(box(0.14, 0.3, 0.55), mats.mud, cx + sd * 0.2, F + 0.15, cz);
      add(box(0.54, 0.3, 0.12), mats.mud, cx, F + 0.15, cz - 0.22);
      add(box(0.26, 0.06, 0.4), mats.ember, cx, F + 0.05, cz);
      add(new THREE.SphereGeometry(0.24, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mats.black, cx, F + 0.42, cz);
      add(new THREE.PlaneGeometry(0.9, 1.2), mats.soot, cx, F + 1.0, -D / 2 + t + 0.005);
      coll(cx, cz, 0.32, 0.32);
      // firewood, a low stool, the rolling board and pin, the round spice box
      for (let k = 0; k < 6; k++) add(new THREE.CylinderGeometry(0.035, 0.04, 0.9, 6).rotateZ(Math.PI / 2), mats.woodLight, cx - 0.95, F + 0.05 + Math.floor(k / 3) * 0.075, cz - 0.05 + (k % 3) * 0.08);
      add(box(0.36, 0.08, 0.28), mats.wood, cx - 0.55, F + 0.1, cz + 0.65);
      add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 16), mats.woodLight, cx - 0.1, F + 0.03, cz + 0.75);
      add(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6).rotateZ(Math.PI / 2), mats.woodLight, cx - 0.1, F + 0.07, cz + 0.75);
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 14), mats.steel, cx + 0.15, F + 0.04, cz + 0.6);
    }
    {
      // the rack of steel on the end wall: plates standing on edge, glasses and a lota
      const rx = kx1 - 0.1;
      for (const sy of [F + 1.25, F + 1.75]) add(box(0.22, 0.03, 1.4), mats.wood, rx - 0.05, sy, 0.8);
      for (let k = 0; k < 6; k++) { const p = add(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 18).rotateZ(Math.PI / 2), mats.steel, rx - 0.08, F + 1.42, 0.25 + k * 0.2); p.rotation.y = 0.05 * k; }
      for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.035, 0.03, 0.11, 10), mats.steel, rx - 0.08, F + 1.82, 0.3 + k * 0.18);
      add(lathe([[0, 0], [0.06, 0.01], [0.08, 0.07], [0.05, 0.13], [0.04, 0.17], [0.05, 0.19]], 12), mats.brass, rx - 0.08, F + 1.77, 1.3);
    }
    {
      // water pots stacked on a wooden stand by the front corner, a steel bucket
      const mx = kx1 - 0.45, mz = D / 2 - t - 0.45;
      for (const [lx, lz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) add(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 5), mats.wood, mx + lx, F + 0.22, mz + lz);
      add(box(0.55, 0.04, 0.55), mats.wood, mx, F + 0.45, mz);
      const mk = (y, s, m) => add(lathe([[0, 0], [0.12 * s, 0.01], [0.2 * s, 0.08], [0.24 * s, 0.2], [0.22 * s, 0.32], [0.14 * s, 0.4], [0.1 * s, 0.43], [0.115 * s, 0.47]], 14), m, mx, y, mz);
      mk(F + 0.47, 1, mats.clayWet); mk(F + 0.94, 0.85, mats.clay); mk(F + 1.33, 0.7, mats.clay);
      add(lathe([[0, 0], [0.13, 0], [0.16, 0.3], [0.155, 0.31]], 14), mats.steel, mx - 0.7, F, mz);
      colliders.push({ kind: 'c', ...W2(mx, mz), r: 0.34 });
      // sacks of grain against the partition
      for (let k = 0; k < 2; k++) add(new THREE.SphereGeometry(0.3, 10, 8).scale(0.9, 1.25, 0.75), mats.sack, kx0 + 0.32, F + 0.36, D / 2 - t - 0.4 - k * 0.55);
      colliders.push({ kind: 'b', ...W2(kx0 + 0.32, D / 2 - t - 0.65), rot: h.rot, hw: 0.3, hd: 0.6 });
      // in some homes, the red gas cylinder and a little two-burner stove on a ledge
      if (i % 2 === 0) {
        add(new THREE.CylinderGeometry(0.15, 0.15, 0.55, 14), mats.red, kx0 + 0.3, F + 0.3, -1.2);
        add(new THREE.SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.red, kx0 + 0.3, F + 0.57, -1.2);
        add(box(0.6, 0.06, 0.45), mats.mud, kx0 + 0.95, F + 0.65, -D / 2 + t + 0.25);
        for (const sd of [-1, 1]) add(new THREE.CylinderGeometry(0.06, 0.07, 0.04, 12), mats.black, kx0 + 0.95 + sd * 0.15, F + 0.7, -D / 2 + t + 0.25);
        colliders.push({ kind: 'c', ...W2(kx0 + 0.3, -1.2), r: 0.18 });
      }
    }
    consolidate(g); // (each house's pieces merged by material: a handful of draw calls)
    homes.push({ h, g, roof, rotor, y0, F, fan: i % 3 !== 2 });
  });
  const _l = { x: 0, z: 0 };
  const toLocal = (H, x, z) => { const dx = x - H.h.x, dz = z - H.h.z, c = Math.cos(H.h.rot), s = Math.sin(H.h.rot); _l.x = dx * c - dz * s; _l.z = dx * s + dz * c; return _l; };
  let inHome = null;
  return {
    list: homes,
    // the house the boy is standing in (on its floor, inside its walls), or null
    inside(p) {
      for (const H of homes) {
        if (Math.abs(p.x - H.h.x) + Math.abs(p.z - H.h.z) > 8) continue;
        const l = toLocal(H, p.x, p.z);
        if (Math.abs(l.x) < W / 2 - 0.1 && Math.abs(l.z) < D / 2 - 0.1 && (p.y ?? 0) < H.y0 + 2.4) return H;
      }
      return null;
    },
    update(dt, player, night) {
      const now = this.inside(player);
      if (now !== inHome) { if (inHome) inHome.roof.visible = true; if (now) now.roof.visible = false; inHome = now; }
      for (const H of homes) {
        if (Math.abs(player.x - H.h.x) + Math.abs(player.z - H.h.z) > 90) continue;
        if (H.fan) H.rotor.rotation.y += dt * 7;
      }
      mats.bulb.emissiveIntensity = night ? 3.2 : 0.2;
      mats.ember.emissiveIntensity = 1.1 + Math.sin(performance.now() * 0.011) * 0.25 + Math.sin(performance.now() * 0.037) * 0.15;
      if (homes.dadi) { const d = homes.dadi; if (Math.abs(player.x - d.root.position.x) + Math.abs(player.z - d.root.position.z) < 80) d.update(dt, 0, d.fallT > 0 ? 'idle' : 'sit'); }
      return now;
    },
  };
}
