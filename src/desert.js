// Registan, the desert: what grows and lives among the dunes. Khejri trees standing alone, candelabra cactus
// and prickly pear, dark ker bushes, tufts of pale sewan grass, a few weathered rocks and old bones; three
// little sandstone chhatris (cenotaphs) on a platform by the oasis; two herds of camels with their herders,
// and a camel caravan — a herder in a red turban leading a string of laden camels on a long loop through the
// dunes, stopping at the oasis to let them drink. Where everything stands (and what blocks the way) is settled at
// load; the plants themselves are made and merged tile by tile as the boy comes toward them, from further off than
// the haze lets anyone see (then streamed in and out by distance), and the animals the first time he comes near.
import * as THREE from 'three';
import { mergeGeometries } from './merge.js';
import { DESERT, OASIS, FORT, desertBig, dirtMask, heightAt, groundHeight, colliders, layout } from './world.js';
import { rng } from './noise.js';
import { khejriGeos } from './fort.js';
import { Goat } from './animals.js';
import { Person } from './people.js';
import { makeHerd, updateHerd } from './hillife.js';
import { addTinyCull, streamPiece } from './perf.js';
import { onDemand, adopt } from './ondemand.js';

const damp = (dt, r) => 1 - Math.exp(-dt * r);
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function cactusGeos(R) {
  // a candelabra euphorbia: a ribbed trunk branching into upturned arms, each with a rounded tip
  const out = [], h = 1.6 + R() * 1.6;
  const rib = (r0, r1, len) => new THREE.CylinderGeometry(r0, r1, len, 7);
  out.push(rib(0.16, 0.2, h).translate(0, h / 2, 0), new THREE.SphereGeometry(0.16, 7, 5).translate(0, h, 0));
  const n = 2 + Math.floor(R() * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R(), y = h * (0.35 + R() * 0.35), out1 = 0.35 + R() * 0.3, up = 0.6 + R() * 1.0;
    out.push(rib(0.1, 0.11, out1).rotateZ(Math.PI / 2).translate(out1 / 2, y, 0).rotateY(a));
    out.push(rib(0.1, 0.12, up).translate(out1, y + up / 2, 0).rotateY(a), new THREE.SphereGeometry(0.1, 6, 4).translate(out1, y + up, 0).rotateY(a));
  }
  return out;
}
function pearGeos(R) {
  // prickly pear: flat oval pads growing out of each other
  const out = [];
  const pad = (x, y, z, ry, rz, s) => out.push(new THREE.SphereGeometry(0.28 * s, 8, 6).scale(1, 1.25, 0.28).rotateZ(rz).rotateY(ry).translate(x, y, z));
  for (let i = 0; i < 3 + Math.floor(R() * 3); i++) { const a = R() * 6.28, d = R() * 0.4; pad(Math.cos(a) * d, 0.3, Math.sin(a) * d, R() * 3, (R() - 0.5) * 0.6, 1); pad(Math.cos(a) * d + (R() - 0.5) * 0.3, 0.75, Math.sin(a) * d, R() * 3, (R() - 0.5) * 0.9, 0.8); }
  return out;
}
function kerGeos(R, s) {
  const out = [];
  for (let k = 0; k < 4; k++) out.push(new THREE.IcosahedronGeometry((0.45 + R() * 0.35) * s, 0).scale(1.2, 0.75, 1.2).translate((R() - 0.5) * 0.9 * s, (0.35 + R() * 0.3) * s, (R() - 0.5) * 0.9 * s));
  return out;
}
function tuftGeos(R, s) {
  const out = [];
  for (let k = 0; k < 7; k++) { const a = R() * 6.28, l = (0.45 + R() * 0.4) * s, lean = 0.25 + R() * 0.35; out.push(new THREE.ConeGeometry(0.03 * s, l, 3).translate(0, l / 2, 0).rotateZ(lean).rotateY(a)); }
  return out;
}

export function buildDesert(scene, hooks = {}) {
  const R = rng(6640);
  const mats = {
    bark: new THREE.MeshStandardMaterial({ color: '#5e4a36', roughness: 0.95 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#7a8040', roughness: 0.9, flatShading: true }),
    cactus: new THREE.MeshStandardMaterial({ color: '#4f6e3c', roughness: 0.75, flatShading: true }),
    ker: new THREE.MeshStandardMaterial({ color: '#56602f', roughness: 0.95, flatShading: true }),
    grass: new THREE.MeshStandardMaterial({ color: '#d2bd84', roughness: 1, side: THREE.DoubleSide }),
    rock: new THREE.MeshStandardMaterial({ color: '#b8996c', roughness: 0.95, flatShading: true }),
    bone: new THREE.MeshStandardMaterial({ color: '#e8e0cc', roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: '#d0aa72', roughness: 0.9 }),
  };
  // the plants and rocks, tile by tile (600 m tiles), each tile one mesh: every kind of thing in it told apart by
  // its colour per vertex (one draw for a whole tile of desert). Each thing is noted down here as where it stands
  // and how to make it, from its own seed.
  const TILE = 600, tiles = new Map();
  let nThings = 0;
  const add = (x, z, make, sink = 0.05) => {
    const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = i * 1000 + j;
    if (!tiles.has(k)) tiles.set(k, { x: (i + 0.5) * TILE, z: (j + 0.5) * TILE, things: [] });
    tiles.get(k).things.push({ x, z, make, sink, seed: 6641 + 131 * nThings++ });
  };
  const _c = new THREE.Color();
  // (parts: [material, geometries, turned by])
  const buildThing = (t, out) => {
    const R = rng(t.seed), y = heightAt(t.x, t.z) - t.sink;
    for (const [mat, geos, ry = 0] of t.make(R)) {
      _c.copy(mats[mat].color).offsetHSL(0, 0, (R() - 0.5) * 0.06);
      for (const g of geos) {
        const q = g.index ? g.toNonIndexed() : g; q.rotateY(ry); q.translate(t.x, y, t.z);
        for (const a of Object.keys(q.attributes)) if (a !== 'position' && a !== 'normal') q.deleteAttribute(a);
        const n = q.attributes.position.count, c = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b; }
        q.setAttribute('color', new THREE.BufferAttribute(c, 3));
        out.push(q);
      }
    }
  };
  const vegMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
  const open = (x, z, r) => desertBig(x, z) > 0.55 && dirtMask(x, z) < 0.05 && Math.hypot(x - OASIS.x, z - OASIS.z) > OASIS.r + 5 + r && Math.hypot(x - FORT.x, z - FORT.z) > FORT.rTop + 170;
  const placed = [];
  const free = (x, z, r) => !placed.some((p) => Math.abs(p.x - x) < p.r + r && Math.abs(p.z - z) < p.r + r);
  const rnd = () => { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * DESERT.r * 1.05; return { x: DESERT.x + Math.cos(a) * d, z: DESERT.z + Math.sin(a) * d }; };
  const scatter = (n, r, fn) => { for (let i = 0, k = 0; i < n * 12 && k < n; i++) { const { x, z } = rnd(); if (!open(x, z, r) || !free(x, z, r)) continue; placed.push({ x, z, r }); fn(x, z); k++; } };
  scatter(80, 3, (x, z) => { add(x, z, (R) => { const t = khejriGeos(R, 0.9 + R() * 0.6), ry = R() * 6.28; return [['bark', t.bark, ry], ['leaf', t.leaf, ry]]; }); colliders.push({ kind: 'c', x, z, r: 0.3 }); });
  scatter(130, 1.2, (x, z) => { add(x, z, (R) => [['cactus', R() < 0.6 ? cactusGeos(R) : pearGeos(R), R() * 6.28]]); colliders.push({ kind: 'c', x, z, r: 0.45 }); });
  scatter(340, 1.0, (x, z) => add(x, z, (R) => [['ker', kerGeos(R, 0.7 + R() * 0.7), R() * 6.28]], 0.15));
  scatter(1500, 0.4, (x, z) => add(x, z, (R) => [['grass', tuftGeos(R, 0.8 + R() * 0.6), R() * 6.28]], 0.02));
  scatter(45, 2, (x, z) => { const s = 0.6 + R() * 1.4; add(x, z, (R) => [['rock', [new THREE.IcosahedronGeometry(s, 0).scale(1.3, 0.6, 1)], R() * 6.28]], s * 0.25); if (s > 1.2) colliders.push({ kind: 'c', x, z, r: s * 1.1 }); });
  // bleached bones half sunk in the sand: a camel's skull, a few ribs
  scatter(6, 2, (x, z) => add(x, z, (R) => { const g = [new THREE.SphereGeometry(0.22, 8, 6).scale(1, 0.7, 1.7).translate(0, 0.12, 0)]; for (let k = 0; k < 5; k++) g.push(new THREE.TorusGeometry(0.4, 0.03, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(0.9 + k * 0.18, 0.02, 0)); return [['bone', g, R() * 6.28]]; }, 0.04));
  // the chhatris by the oasis: three domed cenotaphs on a low sandstone platform
  {
    const a = 2.4, cx = OASIS.x + Math.cos(a) * (OASIS.r + 34), cz = OASIS.z + Math.sin(a) * (OASIS.r + 34);
    const make = () => {
      const g = [];
      g.push(new THREE.BoxGeometry(16, 1.0, 7).translate(0, 0.3, 0));
      for (const [dx, s] of [[-5, 1], [0, 1.25], [5, 1]]) {
        for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.push(new THREE.CylinderGeometry(0.13 * s, 0.15 * s, 2.3 * s, 8).translate(dx + px * 1.2 * s, 0.8 + 1.15 * s, pz * 1.2 * s));
        g.push(new THREE.BoxGeometry(3.2 * s, 0.28, 3.2 * s).translate(dx, 0.8 + 2.4 * s, 0));
        g.push(new THREE.SphereGeometry(1.35 * s, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(dx, 0.8 + 2.5 * s, 0));
        g.push(new THREE.ConeGeometry(0.12 * s, 0.6 * s, 6).translate(dx, 0.8 + 4.0 * s, 0));
      }
      return [['stone', g, a + Math.PI / 2]];
    };
    add(cx, cz, make, 0.3);
    colliders.push({ kind: 'c', x: cx, z: cz, r: 1.0 });
    layout.chhatris = { x: cx, z: cz };
  }
  const root = new THREE.Group();
  root.userData.stream = true;
  for (const t of tiles.values()) onDemand({ name: 'desert plants', x: t.x, z: t.z, r: 2050, *build() {
    const geos = [];
    for (let i = 0; i < t.things.length; i++) { buildThing(t.things[i], geos); if (i % 24 === 23) yield; }
    yield;
    const m = new THREE.Mesh(mergeGeometries(geos), vegMat); m.castShadow = m.receiveShadow = true;
    t.things = null;
    m.geometry.computeBoundingSphere();
    yield;
    streamPiece(root, adopt(scene, m, { parent: root, tiny: false }));
  } });
  scene.add(root);

  // ---- the animals ----
  const raj = (i) => ({ dress: 'dhoti', top: ['#f4f1e8', '#f2efe6', '#e9dcc3'][i % 3], bottom: '#f4f1e8', skin: ['#6e4530', '#7a4c33', '#5e3a28'][i % 3], mustache: true, beard: i % 2 === 1, headwear: 'turban', turban: ['#c4241c', '#e0612b', '#f2b705'][i % 3] });
  const herdSpots = [{ x: OASIS.x - 60, z: OASIS.z + 45 }, { x: DESERT.x - 230, z: DESERT.z - 260 }, { x: DESERT.x + 260, z: DESERT.z + 160 }];
  const herds = [];
  let made = false, night = false;
  // the caravan's loop: from the desert's north-west edge (near the fort road) east over the dunes, down to the
  // oasis, round the south and back
  const loopPts = [[880, 2830], [1180, 2760], [1480, 2800], [1660, 2930], [OASIS.x - 18, OASIS.z - 22], [1880, 3170], [1700, 3420], [1380, 3460], [1100, 3300], [930, 3050]].map(([x, z]) => ({ x, z }));
  const loop = (() => { const S = [0]; for (let i = 1; i <= loopPts.length; i++) { const a = loopPts[i - 1], b = loopPts[i % loopPts.length]; S.push(S[i - 1] + Math.hypot(b.x - a.x, b.z - a.z)); } return { S, L: S[S.length - 1] }; })();
  const at = (s) => { s = ((s % loop.L) + loop.L) % loop.L; let i = 0; while (loop.S[i + 1] < s) i++; const a = loopPts[i], b = loopPts[(i + 1) % loopPts.length], t = (s - loop.S[i]) / (loop.S[i + 1] - loop.S[i]); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; };
  const oasisS = loop.S[4];
  let caravan = null;
  function make() {
    made = true;
    const R2 = rng(6650);
    herdSpots.forEach((sp, i) => { const h = makeHerd(scene, { kind: 'camel', at: sp, R: R2, herder: raj(i), rangeM: 90 }); herds.push(h); });
    // the caravan: the herder on foot leading four camels in a string, the first ridden-saddled, the others laden
    const man = new Person({ ...raj(3), turban: '#c4241c', vest: '#5a3a26' });
    man.prop('stick', true); scene.add(man.root);
    const lead = { x: loopPts[0].x, z: loopPts[0].z, facing: 0, moving: true, home: { x: loopPts[0].x, z: loopPts[0].z, r: 10 } };
    const camels = [];
    const packM = [new THREE.MeshStandardMaterial({ color: '#d8c8a0', roughness: 0.95 }), new THREE.MeshStandardMaterial({ color: '#b8322b', roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#2a5a8a', roughness: 0.9 })];
    for (let i = 0; i < 4; i++) {
      const c = new Goat([['#c49a62', '#e2c89a', 1], ['#b08454', '#e2c89a', 0], ['#d2aa72', '#e2c89a', 0], ['#a87a4a', '#e2c89a', 0]][i], 1.0 + R2() * 0.06, lead.home, R2, null, 'camel');
      c.leader = lead; c.slot = { b: 1.6 + i * 3.9, s: 0 };
      if (i > 0) for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 7).scale(0.8, 1, 1.15), packM[(i + (sx > 0 ? 1 : 0)) % 3]); b.position.set(sx * 0.42, 0.25, -0.05); b.castShadow = true; c.body.add(b); }
      scene.add(c.root); c.root.position.set(lead.x, heightAt(lead.x, lead.z), lead.z); addTinyCull(c.root); camels.push(c);
    }
    man.root.position.set(lead.x, heightAt(lead.x, lead.z), lead.z); addTinyCull(man.root);
    caravan = { man, lead, camels, s: 0, wait: 0, drank: false };
  }
  return {
    get caravan() { return caravan; },
    setNight(v) { night = v; },
    // the animals a vehicle can run into (see beasts.js)
    beasts(out) {
      for (const h of herds) for (const a of h.animals) out.push({ a, kind: a.species });
      if (caravan) for (const a of caravan.camels) out.push({ a, kind: 'camel' });
      return out;
    },
    colliders() {
      const o = [];
      for (const h of herds) if (h.man.root.visible) { if (!(h.man.fallT > 0)) o.push({ kind: 'c', x: h.lead.x, z: h.lead.z, r: 0.3, person: true }); for (const a of h.animals) o.push({ kind: 'c', x: a.p.x, z: a.p.z, r: a.cr * a.scale * 0.8 }); }
      if (caravan && caravan.man.root.visible) { if (!(caravan.man.fallT > 0)) o.push({ kind: 'c', x: caravan.lead.x, z: caravan.lead.z, r: 0.3, person: true }); for (const a of caravan.camels) o.push({ kind: 'c', x: a.p.x, z: a.p.z, r: a.cr * a.scale * 0.8 }); }
      return o;
    },
    update(dt, player) {
      const dD = Math.hypot(player.x - DESERT.x, player.z - DESERT.z);
      if (!made) { if (dD < DESERT.r + 900) make(); else return; }
      for (const h of herds) {
        const d = Math.hypot(h.lead.x - player.x, h.lead.z - player.z), on = d < 450;
        h.man.root.visible = on; for (const a of h.animals) a.root.visible = on;
        if (d < 380) updateHerd(h, dt, player, night, hooks);
      }
      if (caravan) {
        const C = caravan, L = C.lead, man = C.man;
        const d = Math.hypot(L.x - player.x, L.z - player.z), on = d < 550;
        man.root.visible = on; for (const a of C.camels) a.root.visible = on;
        if (man.fallT > 0) { L.moving = false; man.update(dt, 0, 'idle'); }
        else {
          // walking the loop (far off it keeps going without the animation); a long halt at the oasis to drink
          let sp = 0;
          if (C.wait > 0) { C.wait -= dt; if (C.wait <= 0) L.home = { x: L.x, z: L.z, r: 10 }; }
          else if (!night) {
            let lag = 0;
            for (const a of C.camels) lag = Math.max(lag, Math.hypot(a.p.x - L.x, a.p.z - L.z));
            sp = d > 420 ? 1.0 : lag > 22 ? 0.4 : 1.0;
            const before = C.s;
            C.s += sp * dt;
            if (before < oasisS && C.s >= oasisS) { C.wait = 45; L.home = { x: OASIS.x - (OASIS.r + 3) * 0.7, z: OASIS.z - (OASIS.r + 3) * 0.7, r: 6 }; } // (down to the water's edge to drink)
            if (C.s > loop.L) C.s -= loop.L;
          }
          const p = at(C.s), q = at(C.s + 2);
          L.x = p.x; L.z = p.z;
          if (sp > 0) L.facing += wrapA(Math.atan2(q.x - p.x, q.z - p.z) - L.facing) * damp(dt, 3);
          L.moving = sp > 0;
          if (on) {
            man.root.position.set(L.x, groundHeight(L.x, L.z), L.z); man.root.rotation.y = L.facing;
            man.update(dt, sp, sp > 0 ? 'walk' : 'lean');
          }
        }
        if (d < 420) for (const a of C.camels) { a.night = night && C.wait <= 0; a.update(dt, player); }
        else if (d < 2000) for (const a of C.camels) { a.p.x = L.x - Math.sin(L.facing) * (2.6 + a.slot.b); a.p.z = L.z - Math.cos(L.facing) * (2.6 + a.slot.b); } // (far off: keep the string together)
      }
    },
  };
}
