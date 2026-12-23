// Visitors out in the far country, which used to stand empty: people walking up the road to Sonagarh and about
// its ruins; a few folk resting by the oasis pool; and the desert safari — two open jeeps and a safari car
// full of tourists driving a sandy loop through the dunes round the oasis, pausing at a viewpoint over it.
// Everything is made only when the boy first comes near (most sessions never go there), only what's near him
// moves, and all of it keeps to its own ways: the vehicles stop for anyone (or any camel) in front of them.
import * as THREE from 'three';
import { Person } from './people.js';
import { Jeep, TrafficCar } from './vehicles.js';
import { consolidate } from './animals.js';
import { onDemand, adopt } from './ondemand.js';
import { layout, heightAt, groundHeight, FORT, FORT_ROAD, OASIS } from './world.js';
import { rng } from './noise.js';

const damp = (dt, r) => 1 - Math.exp(-dt * r);
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const SKIN = ['#6e4530', '#7a4c33', '#5e3a28', '#8a5a3c', '#80523a', '#b08060', '#e0b896'];
const SHIRT = ['#f4f1e8', '#2e8b57', '#1e6fa8', '#e0612b', '#f2c21a', '#c4241c', '#8fa6c4', '#ffffff'];

// a polyline walked to and fro (s along it)
function track(pts) {
  const segs = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); segs.push({ a, b, s0: L, l }); L += l; }
  const at = (s) => { s = Math.max(0, Math.min(L, s)); for (const g of segs) if (s <= g.s0 + g.l || g === segs[segs.length - 1]) { const t = g.l ? Math.max(0, Math.min(1, (s - g.s0) / g.l)) : 0; return { x: g.a.x + (g.b.x - g.a.x) * t, z: g.a.z + (g.b.z - g.a.z) * t, y: g.a.y !== undefined ? g.a.y + (g.b.y - g.a.y) * t : undefined }; } return { ...pts[0] }; };
  return { L, at };
}
// a closed loop (s wraps), with its tangent
function loopOf(pts) {
  const P = [...pts, pts[0]], S = [0];
  for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
  const L = S[S.length - 1];
  const at = (s, o = {}) => {
    s = ((s % L) + L) % L;
    let i = 0; while (S[i + 1] < s) i++;
    const a = P[i], b = P[i + 1], l = S[i + 1] - S[i] || 1, t = (s - S[i]) / l;
    o.x = a.x + (b.x - a.x) * t; o.z = a.z + (b.z - a.z) * t; o.tx = (b.x - a.x) / l; o.tz = (b.z - a.z) / l;
    return o;
  };
  return { L, at, sOf: (k) => S[k] };
}
// an open safari jeep: the canvas hood and its posts taken off, a roll bar and a painted board on the sides
class SafariJeep extends Jeep {
  constructor(color, label) {
    super({ color });
    const g = this.root.children[0], drop = [];
    g.traverse((o) => { if (o.isMesh && o.material?.color && o.material.color.getHexString() === '4a4636') drop.push(o); if (o.isMesh && o.position.y > 1.6 && o.position.y < 1.9 && o.geometry?.type === 'CylinderGeometry' && Math.abs(Math.abs(o.position.x) - 0.78) < 0.01) drop.push(o); });
    for (const o of drop) o.parent.remove(o);
    const bar = new THREE.MeshStandardMaterial({ color: '#d4d8dc', metalness: 0.9, roughness: 0.2 });
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    for (const z of [-0.35, -1.75]) {
      for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.035, 0.035, 1.0, 8), bar, sx * 0.74, 1.78, z);
      add(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8).rotateZ(Math.PI / 2), bar, 0, 2.28, z);
    }
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 8).rotateX(Math.PI / 2), bar, sx * 0.74, 2.28, -1.05);
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const q = c.getContext('2d');
    q.fillStyle = '#f2e6c8'; q.fillRect(0, 0, 256, 64); q.fillStyle = '#7a3a1a'; q.font = 'bold 34px Arial'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(label, 128, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const bm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
    for (const sx of [-1, 1]) { const p = add(new THREE.PlaneGeometry(1.2, 0.3), bm, sx * 0.805, 1.02, -0.6); p.rotation.y = sx * Math.PI / 2; }
  }
}

export function buildOutLife(scene, hooks = {}) {
  const R = rng(7311);
  let night = false;
  const people = []; // { p, kind, ... }
  const looks = {
    tourist: (i) => (i % 3 === 1 ? { dress: 'saree', k: 0.92, top: ['#e85fc8', '#f2b705', '#1e6fa8', '#2e8b57'][i % 4], bottom: ['#7a2b6e', '#c4241c', '#f2efe6', '#f2b705'][i % 4], veil: false, skin: SKIN[i % 7] }
      : i % 3 === 2 ? { dress: 'shorts', k: 0.7, headScale: 1.2, top: SHIRT[(i + 2) % 8], bottom: '#2a3a6a', skin: SKIN[(i + 3) % 7], sleeves: 'short' }
      : { dress: 'pants', top: SHIRT[i % 8], bottom: ['#3a3a42', '#c9b27a', '#2a3a6a'][i % 3], skin: SKIN[(i + 1) % 7], sleeves: 'short', headwear: i % 2 ? 'cap' : undefined, turban: '#f2efe6', mustache: i % 4 === 0 }),
    local: (i) => (i % 2 ? { dress: 'saree', k: 0.92, top: ['#c4241c', '#f2b705', '#e0612b'][i % 3], bottom: ['#f2b705', '#c4241c', '#2e3fa8'][i % 3], veil: true, skin: SKIN[i % 5] }
      : { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', headwear: 'turban', turban: ['#e0612b', '#c4241c', '#f2b705'][i % 3], mustache: true, skin: SKIN[(i + 2) % 5] }),
  };
  const person = (look, carry) => { const p = new Person(look); if (carry) p.prop(carry, true); adopt(scene, p.root); return p; };

  // ---- Sonagarh: visitors up the fort road and round the ruins ----
  const fort = { made: false, walkers: [], x: FORT.x, z: FORT.z };
  function* makeFort() {
    const road = FORT_ROAD.pts.map((q) => ({ x: q.x, z: q.z, y: q.y }));
    // inside the walls: on from the gate past the stepped tank to the middle and round
    const K = FORT.kund, inner = [{ x: FORT.x + 18, z: FORT.z + 8 }, { x: K.x - 2, z: K.z + K.rim + 2.5 }, { x: K.x + K.rim + 3, z: K.z + 2 }, { x: FORT.x - 25, z: FORT.z - 12 }, { x: FORT.x - 32, z: FORT.z + 30 }, { x: FORT.x + 5, z: FORT.z + 40 }];
    const path = track([...road, ...inner]);
    const groups = [[0, 0.0], [1, 0.0], [2, 0.0], [3, 0.35], [4, 0.35], [5, 0.62], [6, 0.82], [7, 0.82]];
    for (const [i, f] of groups) {
      const p = person(looks.tourist(i + 1), i === 0 ? 'stick' : null);
      fort.walkers.push({ p, path, s: f * path.L + i * 1.6, dir: i % 2 ? -1 : 1, v: i % 3 === 2 ? 1.25 : 1.0 + R() * 0.15, wait: 0, y: FORT.y, x: 0, z: 0, facing: 0, kid: i % 3 === 2 });
      yield;
    }
    // and a guide waiting by the gate, and two sitting on the steps of the tank
    const G = FORT_ROAD.gate;
    const guide = person({ dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', headwear: 'turban', turban: '#e0612b', mustache: true, skin: '#6e4530' }, 'stick');
    const gp = { x: G.x - Math.cos(G.th) * 8 + Math.sin(G.th) * 3, z: G.z - Math.sin(G.th) * 8 - Math.cos(G.th) * 3 };
    fort.stand = [{ p: guide, x: gp.x, z: gp.z, face: G.th + Math.PI, act: 'idle' }];
    for (const [i, dx] of [[9, -1.2], [10, 1.2]].map(([i, dx]) => [i, dx])) {
      const p = person(looks.tourist(i)), x = K.x + dx, z = K.z + K.half + 0.35;
      fort.stand.push({ p, x, z, face: Math.PI, act: 'sit', y: groundHeight(x, z + 0.3) - 0.46 });
      yield;
    }
    fort.made = true;
  }

  // ---- the oasis: folk resting by the pool ----
  const oasis = { made: false, x: OASIS.x, z: OASIS.z, stand: [], walkers: [] };
  const slabs = new THREE.MeshStandardMaterial({ color: '#c8a874', roughness: 0.95 });
  function* makeOasis() {
    const O = layout.oasis ?? OASIS, r = O.r + 3.2;
    const spots = [[0.5, 'sit'], [0.75, 'sit'], [2.1, 'idle'], [2.25, 'idle'], [3.9, 'sit'], [5.2, 'idle']];
    for (const [i, [a, act]] of spots.entries()) {
      const x = O.x + Math.cos(a) * r, z = O.z + Math.sin(a) * r, y = groundHeight(x, z);
      const p = person(i < 3 ? looks.tourist(i + 20) : looks.local(i));
      if (act === 'sit') { const s = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.42, 0.6), slabs); s.position.set(x, y + 0.21, z); s.rotation.y = Math.atan2(O.x - x, O.z - z); s.castShadow = s.receiveShadow = true; adopt(scene, s); }
      oasis.stand.push({ p, x, z, y: act === 'sit' ? y - 0.04 : y, face: Math.atan2(O.x - x, O.z - z) + (act === 'idle' ? (i % 2 ? 0.9 : -0.9) : 0), act });
      yield;
    }
    // a woman carrying water from the pool back toward the caravan's camp, and back
    const a = 1.4, from = { x: O.x + Math.cos(a) * (O.r + 2), z: O.z + Math.sin(a) * (O.r + 2) }, to = { x: O.x + Math.cos(a) * (O.r + 70), z: O.z + Math.sin(a) * (O.r + 70) };
    const p = person(looks.local(1), 'potHead');
    oasis.walkers.push({ p, path: track([from, { x: (from.x + to.x) / 2 + 8, z: (from.z + to.z) / 2 }, to]), s: 0, dir: 1, v: 0.95, wait: 0, x: from.x, z: from.z, facing: 0, carry: true });
    oasis.made = true;
  }

  // ---- the desert safari ----
  const safari = { made: false, cars: [], x: OASIS.x, z: OASIS.z };
  function* makeSafari() {
    const S = layout.safari;
    if (!S) return;
    const loop = loopOf(S.pts.map(([x, z]) => ({ x, z })));
    const viewS = loop.sOf(S.view);
    const kinds = [() => new SafariJeep('#d8c8a0', 'DESERT SAFARI'), () => new SafariJeep('#4a6a3a', 'DESERT SAFARI'), () => new TrafficCar({ color: '#f2efe6' })];
    for (const [i, mk] of kinds.entries()) {
      const holder = new THREE.Group();
      const veh = mk(); yield;
      consolidate(veh.root); holder.add(veh.root); yield;
      const driver = new Person({ dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', headwear: 'turban', turban: ['#e0612b', '#c4241c', '#f2b705'][i], mustache: true, skin: '#6e4530' });
      driver.noHit = true; driver.seatH = 0; driver.root.position.copy(veh.driverSeat); holder.add(driver.root);
      const riders = veh.seats.map((q, k) => { const p = new Person(looks.tourist(i * 3 + k + 4)); p.noHit = true; p.seatH = 0; p.root.position.copy(q); holder.add(p.root); return p; });
      // (the open jeeps: two more on the back benches)
      if (veh instanceof Jeep) for (const q of [new THREE.Vector3(-0.55, 1.06, -1.55), new THREE.Vector3(0.55, 1.06, -0.75)]) { const p = new Person(looks.tourist(i + 30 + q.z * 10)); p.noHit = true; p.seatH = 0; p.root.position.copy(q); p.root.rotation.y = q.x < 0 ? Math.PI / 2 : -Math.PI / 2; holder.add(p.root); riders.push(p); }
      yield;
      adopt(scene, holder);
      safari.cars.push({ holder, veh, driver, riders, loop, s: (i / kinds.length) * loop.L + 5, v: 0, cruise: 6.2 - i * 0.4, viewS, wait: 0, done: -1, len: veh.len ?? 4.3, x: 0, z: 0, heading: 0, pitch: 0, roll: 0, steer: 0 });
      yield;
    }
    safari.made = true;
  }
  onDemand({ name: 'visitors at the fort', x: FORT.x, z: FORT.z, r: 900, build: makeFort });
  onDemand({ name: 'folk at the oasis', x: OASIS.x, z: OASIS.z, r: 800, build: makeOasis });
  onDemand({ name: 'the desert safari', x: OASIS.x, z: OASIS.z, r: 1100, build: makeSafari });

  const walk = (w, dt) => {
    let sp = 0;
    if (w.p.fallT > 0) { w.p.update(dt, 0, 'idle'); return; }
    if (w.wait > 0 || night) w.wait -= dt;
    else {
      w.s += w.dir * w.v * dt; sp = w.v;
      if (w.s >= w.path.L || w.s <= 0) { w.s = Math.max(0, Math.min(w.path.L, w.s)); w.dir = -w.dir; w.wait = 20 + Math.random() * 40; }
    }
    const q = w.path.at(w.s), ah = w.path.at(w.s + w.dir * 1.5);
    if (Math.abs(ah.x - q.x) + Math.abs(ah.z - q.z) > 1e-3) w.facing += wrapA(Math.atan2(ah.x - q.x, ah.z - q.z) - w.facing) * damp(dt, 5);
    w.x = q.x; w.z = q.z;
    w.y = q.y !== undefined ? q.y : groundHeight(q.x, q.z, (w.y ?? q.y ?? 0) + 0.6);
    w.p.root.position.set(w.x, w.y, w.z);
    w.p.root.rotation.y = w.facing;
    w.p.update(dt, sp, w.carry ? (sp > 0 ? 'carry' : 'idle') : sp > 0 ? 'walk' : 'idle');
  };
  const stand = (o, dt) => {
    if (o.p.fallT > 0) { o.p.update(dt, 0, 'idle'); return; }
    o.p.root.position.set(o.x, o.y ?? groundHeight(o.x, o.z), o.z);
    o.p.root.rotation.y = o.face;
    o.p.update(dt, 0, o.act);
  };
  const show = (list, on) => { for (const o of list) o.p.root.visible = on; };

  // a safari vehicle: along its loop, slowing for the bends, stopping for anything in front and at the viewpoint
  const tmp = {}, ahead = {};
  const driveCar = (c, dt, player, obstacles) => {
    const L = c.loop;
    L.at(c.s, tmp);
    let target = night ? 0 : c.cruise;
    // the bend ahead
    L.at(c.s + 12, ahead);
    const turn = Math.abs(wrapA(Math.atan2(ahead.tx, ahead.tz) - Math.atan2(tmp.tx, tmp.tz)));
    target = Math.min(target, c.cruise * (1 - Math.min(0.55, turn * 1.2)));
    // the viewpoint: a stop to look at the oasis (once a lap)
    const dv = (((c.viewS - c.s) % L.L) + L.L) % L.L;
    if (c.wait > 0) { c.wait -= dt; target = 0; }
    else if (dv < 14 && c.done !== Math.floor(c.s / L.L)) { target = Math.min(target, Math.sqrt(2 * 1.2 * Math.max(0, dv - 0.5))); if (dv < 0.8 && c.v < 0.6) { c.wait = 22; c.done = Math.floor(c.s / L.L); } }
    // anyone in the way: the boy, a camel, a herder, another safari car
    const fx = tmp.x + tmp.tx * (c.len / 2 + 1), fz = tmp.z + tmp.tz * (c.len / 2 + 1);
    const blocked = (x, z, r) => { const dx = x - fx, dz = z - fz, along = dx * tmp.tx + dz * tmp.tz, side = Math.abs(-dx * tmp.tz + dz * tmp.tx); return along > -1 && along < 9 && side < 1.6 + r; };
    let stop = blocked(player.x, player.z, 0.5);
    for (const o of safari.cars) if (o !== c && blocked(o.x, o.z, 1.0)) stop = true;
    if (!stop) for (const o of obstacles) if (o.kind === 'c' && Math.abs(o.x - fx) < 14 && Math.abs(o.z - fz) < 14 && blocked(o.x, o.z, o.r)) { stop = true; break; }
    if (stop) target = 0;
    c.v = c.v < target ? Math.min(target, c.v + 1.4 * dt) : Math.max(target, c.v - (stop ? 5 : 2) * dt);
    c.s += c.v * dt;
    L.at(c.s, tmp);
    c.x = tmp.x; c.z = tmp.z;
    const hd = Math.atan2(tmp.tx, tmp.tz);
    c.steer += (wrapA(Math.atan2(ahead.tx, ahead.tz) - hd) * 1.6 - c.steer) * damp(dt, 4);
    c.heading = hd;
    // sitting on the sand: pitched along the slope, rolled across it
    const h0 = heightAt(c.x, c.z), hf = heightAt(c.x + tmp.tx * 1.6, c.z + tmp.tz * 1.6), hb = heightAt(c.x - tmp.tx * 1.6, c.z - tmp.tz * 1.6);
    const hl = heightAt(c.x - tmp.tz * 0.9, c.z + tmp.tx * 0.9), hr = heightAt(c.x + tmp.tz * 0.9, c.z - tmp.tx * 0.9);
    c.pitch += (-Math.atan2(hf - hb, 3.2) - c.pitch) * damp(dt, 6);
    c.roll += (Math.atan2(hl - hr, 1.8) - c.roll) * damp(dt, 6);
    c.holder.position.set(c.x, Math.max(h0, (hf + hb) / 2), c.z);
    c.holder.rotation.set(c.pitch, hd, c.roll, 'YXZ');
    c.veh.update(dt, c.v, c.steer, false, night ? 1 : 0);
    c.driver.update(dt, 0, 'sit');
    for (const p of c.riders) p.update(dt, 0, 'sit');
  };

  let frame = 0;
  return {
    setNight(v) { night = v; },
    // (for a test: where things are)
    get state() { return { fortAt: fort.walkers.map((w) => [Math.round(w.x), Math.round(w.z)]), oasisAt: oasis.stand.map((o) => [Math.round(o.x), Math.round(o.z)]), fort: fort.made, oasis: oasis.made, safari: safari.cars.map((c) => ({ x: Math.round(c.x), z: Math.round(c.z), v: +c.v.toFixed(2), s: Math.round(c.s) })) }; },
    colliders() {
      const o = [];
      for (const c of safari.cars) if (c.holder.visible) o.push({ kind: 'b', x: c.x, z: c.z, rot: c.heading, hw: 0.95, hd: c.len / 2 + 0.1 });
      for (const list of [fort.walkers, fort.stand ?? [], oasis.stand, oasis.walkers]) for (const w of list) if (w.p.root.visible && !(w.p.fallT > 0)) o.push({ kind: 'c', x: w.p.root.position.x, z: w.p.root.position.z, r: 0.3, person: true });
      return o;
    },
    update(dt, player, obstacles = () => []) {
      frame++;
      const near = (o, r) => Math.abs(o.x - player.x) + Math.abs(o.z - player.z) < r;
      if (fort.made) {
        const on = near(fort, 650) && !night;
        show(fort.walkers, on); show(fort.stand, on);
        if (on) { for (const w of fort.walkers) walk(w, dt); for (const o of fort.stand) stand(o, dt); }
      }
      if (oasis.made) {
        const on = near(oasis, 500) && !night;
        show(oasis.stand, on); show(oasis.walkers, on);
        if (on) { for (const o of oasis.stand) stand(o, dt); for (const w of oasis.walkers) walk(w, dt); }
      }
      if (safari.made && safari.cars.length) {
        const on = near(safari, 900) && !night;
        for (const c of safari.cars) c.holder.visible = on;
        // (far off, they keep going at a lower rate: every 6th frame)
        if (on) { const obs = obstacles(); for (const c of safari.cars) driveCar(c, dt, player, obs); }
        else if (!night) { safari.acc = (safari.acc ?? 0) + dt; if (frame % 6 === 0) { for (const c of safari.cars) { c.v = c.cruise * 0.8; c.s += c.v * safari.acc; } safari.acc = 0; } }
      }
    },
  };
}
