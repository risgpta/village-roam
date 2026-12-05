// Life out on the open hills between the villages, which used to stand empty: herds grazing with their herders
// (cows, goats, sheep, and camels nearer the desert), packs of village dogs that lie about and then suddenly
// go racing off across the slopes after each other, cats round a shepherd's hut, and people walking the hill
// paths from one grazing ground to the next — a woman with a pot on her head, a man with a bundle, a boy with a
// stick. Everything is made only when the boy first comes within reach of it (most of the land is never visited
// in a session), and only what's near him moves.
import * as THREE from 'three';
import { Goat, Dog } from './animals.js';
import { Person } from './people.js';
import {
  layout, heightAt, groundHeight, resolveCollisions, trackDist, riverDist, tribDist, rapidDist, canalDist, jungleMask, dirtMask, fieldType, desertBig,
  isFree, FORT, PEAK, DESERT, RIVER_HALF, PLAY_RADIUS,
} from './world.js';
import { rng } from './noise.js';
import { addTinyCull } from './perf.js';

const damp = (dt, r) => 1 - Math.exp(-dt * r);
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const SKIN = ['#6e4530', '#7a4c33', '#5e3a28', '#8a5a3c', '#80523a', '#6a4430'];

// ---- a herd and its herder (shared with desert.js) ----
// The herder leads the animals to a patch of grass, stands leaning on a stick while they graze about him, then
// moves them on to the next patch; the animals trail him in a loose bunch. At night they lie down where they are.
export const HERD_KINDS = {
  cow: { coats: [['#ece6da'], ['#b98e64'], ['#f2ede4'], ['#8a6a4a'], ['#d8cfc0'], ['#5a4a3e']], n: [4, 6], young: 1, roam: 13, spread: [6, 5] },
  goat: { coats: [['#1d1a19', '#2a2524'], ['#5a3a26', '#e8e0d2'], ['#efe9dd', '#d9cdb8'], ['#7a5236', '#2a1f1a'], ['#2a2422', '#e9e2d6']], n: [6, 9], young: 2, roam: 10, spread: [4, 4] },
  sheep: { coats: [['#ece6d6', '#2a2420'], ['#f2ede2', '#3a302a'], ['#e2d9c4', '#1e1a18'], ['#d8cdb4', '#efe9dc']], n: [8, 12], young: 2, roam: 10, spread: [4, 4] },
  camel: { coats: [['#c49a62', '#e2c89a', 0], ['#b08454', '#e2c89a', 0], ['#d2aa72', '#e2c89a', 0], ['#a87a4a', '#e2c89a', 1]], n: [3, 5], young: 1, roam: 18, spread: [8, 6] },
};
export function makeHerd(scene, { kind, at, R, herder, patches, rangeM = 70 }) {
  const K = HERD_KINDS[kind];
  const man = new Person(herder);
  man.prop('stick', true);
  scene.add(man.root);
  const lead = { x: at.x, z: at.z, facing: R() * 6.28, moving: false, home: { x: at.x, z: at.z, r: K.roam } };
  const animals = [];
  const n = K.n[0] + Math.floor(R() * (K.n[1] - K.n[0] + 1));
  for (let i = 0; i < n; i++) {
    const coat = K.coats[Math.floor(R() * K.coats.length)];
    const scale = kind === 'cow' ? 0.92 + R() * 0.12 : kind === 'camel' ? 0.95 + R() * 0.1 : 0.9 + R() * 0.18;
    const a = new Goat(coat, scale, lead.home, R, null, kind);
    a.leader = lead; a.slot = { b: R() * K.spread[0], s: (R() - 0.5) * K.spread[1] };
    animals.push(a);
  }
  for (let i = 0; i < K.young; i++) { const y = new Goat(K.coats[(i + 1) % K.coats.length], kind === 'camel' ? 0.62 : kind === 'cow' ? 0.6 : 0.55, lead.home, R, animals[i], kind); animals.push(y); }
  for (const a of animals) scene.add(a.root);
  for (const o of [man.root, ...animals.map((a) => a.root)]) { o.position.set(at.x, heightAt(at.x, at.z), at.z); addTinyCull(o); } // (their tiny parts left out at a distance)
  // the patches it moves between: a few spots round where it lives
  const P = patches ?? Array.from({ length: 4 }, () => { const a = R() * 6.28, d = 15 + R() * rangeM; return { x: at.x + Math.cos(a) * d, z: at.z + Math.sin(a) * d }; });
  return { kind, man, lead, animals, patches: P, spot: 0, target: null, timer: 20 + R() * 60, callT: 10 + R() * 20, soundT: 4 + R() * 6, R };
}
export function updateHerd(h, dt, player, night, hooks) {
  const L = h.lead, man = h.man;
  if (man.fallT > 0) { L.moving = false; man.update(dt, 0, 'idle'); for (const a of h.animals) { a.night = false; a.update(dt, player); } return; }
  h.timer -= dt;
  if (!h.target && h.timer <= 0 && !night) { h.target = h.patches[h.spot++ % h.patches.length]; }
  let speed = 0;
  if (h.target) {
    const dx = h.target.x - L.x, dz = h.target.z - L.z, d = Math.hypot(dx, dz);
    let lag = 0;
    for (const a of h.animals) lag = Math.max(lag, Math.hypot(a.p.x - L.x, a.p.z - L.z));
    speed = lag > 15 ? 0.35 : 0.95;
    if (d < 0.8) {
      h.target = null; h.timer = 70 + h.R() * 80;
      L.home = { x: L.x, z: L.z, r: HERD_KINDS[h.kind].roam };
      speed = 0;
    } else {
      L.x += (dx / d) * speed * dt; L.z += (dz / d) * speed * dt;
      const p = { x: L.x, z: L.z }; resolveCollisions(p, 0.3, undefined, true); L.x = p.x; L.z = p.z;
      L.facing += wrapA(Math.atan2(dx, dz) - L.facing) * damp(dt, 4);
    }
  } else {
    let cx = 0, cz = 0;
    for (const a of h.animals) { cx += a.p.x; cz += a.p.z; }
    cx /= h.animals.length; cz /= h.animals.length;
    if (Math.hypot(cx - L.x, cz - L.z) > 1) L.facing += wrapA(Math.atan2(cx - L.x, cz - L.z) - L.facing) * damp(dt, 0.6);
  }
  L.moving = speed > 0;
  man.root.position.set(L.x, groundHeight(L.x, L.z), L.z);
  man.root.rotation.y = L.facing;
  man.update(dt, speed, speed > 0 ? 'walk' : 'lean');
  for (const a of h.animals) { a.night = night && !h.target; a.update(dt, player); }
  // the herder's call now and then, and the animals' own voices
  const dH = Math.hypot(player.x - L.x, player.z - L.z);
  h.callT -= dt;
  if (h.callT <= 0) {
    h.callT = (L.moving ? 12 : 30) + h.R() * 15;
    const calls = { cow: [['हो… हो… गैया!', 'Ho… ho… gaiya!']], goat: [['हट… हट!', 'Hat… hat!'], ['चलो चलो!', 'Chalo chalo!']], sheep: [['हुर्र्र… चल!', 'Hurrr… chal!']], camel: [['हुर्र… ऊँट!', 'Hurr… oont!']] }[h.kind];
    if (dH < 40 && !night && calls) { const [hi, ro] = calls[Math.floor(h.R() * calls.length)]; hooks.say?.(hi, ro, dH, man.female ? 1.5 : 0.85); }
  }
  h.soundT -= dt;
  if (h.soundT <= 0) {
    h.soundT = 4 + h.R() * 7;
    const a = h.animals[Math.floor(h.R() * h.animals.length)], dA = Math.hypot(player.x - a.p.x, player.z - a.p.z);
    if (dA < 60) {
      const v = Math.max(0, 1 - dA / 60);
      if (h.kind === 'cow') { if (h.R() < 0.4) hooks.moo?.(v); else hooks.cowbell?.(v); }
      else if (h.kind === 'camel') { if (h.R() < 0.35) hooks.camel?.(v * 0.7); }
      else hooks.bleat?.(v);
    }
  }
}
const herdVisible = (h, on) => { h.man.root.visible = on; for (const a of h.animals) a.root.visible = on; };
const herdColliders = (h, o) => {
  if (!(h.man.fallT > 0)) o.push({ kind: 'c', x: h.lead.x, z: h.lead.z, r: 0.3, person: true });
  for (const a of h.animals) o.push({ kind: 'c', x: a.p.x, z: a.p.z, r: a.cr * a.scale * 0.8 });
};

// ---- where the life goes: open hill ground, away from everything else ----
function pickSpots() {
  const R = rng(8813);
  // the houses, filed on a coarse grid, to keep clear of the villages
  const G = 150, houses = new Map();
  for (const h of layout.houses) { const k = Math.floor(h.x / G) * 4096 + Math.floor(h.z / G); houses.set(k, (houses.get(k) ?? 0) + 1); }
  const nearHouses = (x, z) => { const i = Math.floor(x / G), j = Math.floor(z / G); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (houses.get((i + a) * 4096 + j + b)) return true; return false; };
  const ok = (x, z) => {
    const r = Math.hypot(x, z);
    if (r < 620 || r > PLAY_RADIUS - 330) return false;
    if (nearHouses(x, z) || trackDist(x, z) < 45 || riverDist(x, z) < RIVER_HALF + 40 || tribDist(x, z) < 25 || rapidDist(x, z) < 30 || canalDist(x, z) < 50) return false;
    if (jungleMask(x, z) > 0 || dirtMask(x, z) > 0.05 || fieldType(x, z) || desertBig(x, z) > 0.15) return false;
    if (Math.hypot(x - FORT.x, z - FORT.z) < 290 || Math.hypot(x - PEAK.x, z - PEAK.z) < 220) return false;
    return isFree(x, z, 3);
  };
  const spots = [];
  for (let i = 0; i < 6000 && spots.length < 30; i++) {
    const a = R() * Math.PI * 2, r = 620 + Math.sqrt(R()) * (PLAY_RADIUS - 950), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!ok(x, z) || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 420)) continue;
    spots.push({ x, z, y: heightAt(x, z) });
  }
  return spots;
}

export function buildHillLife(scene, hooks = {}) {
  const spots = pickSpots();
  const R = rng(9021);
  const groups = spots.map((s, i) => {
    const nearDesert = Math.hypot(s.x - DESERT.x, s.z - DESERT.z) < DESERT.r + 1300;
    const herd = nearDesert && i % 2 === 0 ? 'camel' : ['cow', 'goat', 'sheep', 'cow', 'goat'][i % 5];
    return { ...s, i, herd, dogs: i % 3 !== 1, cats: i % 4 === 2, walkers: i % 2 === 0 ? 2 : 1, made: false, R: rng(9100 + i) };
  });
  const herds = [], packs = [], cats = [], walkers = [], huts = [];
  let night = false;
  const looks = {
    man: (i) => ({ dress: 'dhoti', top: ['#f4f1e8', '#e9dcc3', '#dfe6ea', '#c9b27a'][i % 4], bottom: '#f4f1e8', skin: SKIN[i % 6], mustache: true, headwear: i % 3 ? 'turban' : undefined, turban: ['#e0612b', '#f2efe6', '#c4241c', '#f2b705'][i % 4], sleeves: 'short', vest: i % 2 ? '#5a3a26' : undefined }),
    woman: (i) => ({ dress: 'saree', top: ['#f2b705', '#c4241c', '#2e8b57', '#e85fc8'][i % 4], bottom: ['#c4241c', '#7a2b6e', '#f2b705', '#1e6fa8'][i % 4], veil: true, skin: SKIN[(i + 2) % 6] }),
    kid: (i) => ({ dress: 'shorts', k: 0.68, headScale: 1.2, top: ['#f2c21a', '#e0612b', '#2e8b57'][i % 3], bottom: '#2a3a6a', skin: SKIN[(i + 4) % 6], sleeves: 'short' }),
  };
  // a shepherd's hut: a round mud hut under thatch, a charpai outside, a thorn fence
  const hutMats = { mud: new THREE.MeshStandardMaterial({ color: '#b98a5e', roughness: 0.95 }), thatch: new THREE.MeshStandardMaterial({ color: '#b89a5a', roughness: 1 }), wood: new THREE.MeshStandardMaterial({ color: '#5a3e26', roughness: 0.9 }), dark: new THREE.MeshStandardMaterial({ color: '#1c1612', roughness: 1 }), thorn: new THREE.MeshStandardMaterial({ color: '#6a5a3a', roughness: 1, flatShading: true }) };
  function hut(x, z, rotY) {
    const g = new THREE.Group(), y = heightAt(x, z);
    const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    add(new THREE.CylinderGeometry(2.1, 2.2, 2.2, 18), hutMats.mud, 0, 1.0, 0);
    add(new THREE.ConeGeometry(2.9, 2.2, 18), hutMats.thatch, 0, 3.15, 0);
    add(new THREE.BoxGeometry(0.8, 1.6, 0.1), hutMats.dark, 0, 0.8, 2.15);
    add(new THREE.BoxGeometry(0.9, 0.12, 1.9), hutMats.wood, 3.4, 0.45, 0.8).rotation.y = 0.3;
    for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < 0.5) continue; add(new THREE.IcosahedronGeometry(0.55, 0).scale(1.2, 0.7, 1), hutMats.thorn, Math.cos(a) * 6.5, 0.35, Math.sin(a) * 6.5); }
    g.position.set(x, y, z); g.rotation.y = rotY;
    scene.add(g);
    return { g, x, z };
  }
  function make(G) {
    G.made = true;
    const R2 = G.R;
    const h = makeHerd(scene, { kind: G.herd, at: G, R: R2, herder: G.herd === 'goat' && R2() < 0.5 ? looks.woman(G.i) : looks.man(G.i) });
    h.G = G; herds.push(h); G.herdObj = h;
    if (G.dogs) {
      const n = 2 + Math.floor(R2() * 3), home = { x: G.x + (R2() - 0.5) * 30, z: G.z + (R2() - 0.5) * 30 };
      const cols = [['#c89a5a', '#efe2c8'], ['#2a2420', '#d8c8a8'], ['#e8dcc4', '#f4ece0'], ['#8a5a32', '#e2c8a0'], ['#5a4a3a', '#c8b498']];
      const dogs = [];
      for (let k = 0; k < n; k++) { const c = cols[(G.i + k) % cols.length], d = new Dog(c[0], c[1], false, { x: home.x + (R2() - 0.5) * 6, z: home.z + (R2() - 0.5) * 6 }, home); scene.add(d.root); d.root.position.set(d.p.x, d.y, d.p.z); addTinyCull(d.root); dogs.push(d); }
      const pack = { G, home, dogs, playT: 8 + R2() * 25, R: R2 };
      packs.push(pack); G.pack = pack;
    }
    if (G.cats) {
      const a = R2() * 6.28, hx = G.x + Math.cos(a) * 40, hz = G.z + Math.sin(a) * 40;
      const H = hut(hx, hz, R2() * 6.28); huts.push(H); G.hut = H;
      const cc = [['#d8893a', '#f2e2c8'], ['#2a2420', '#efe6d8'], ['#9a8a7a', '#e8e0d4'], ['#f2ece0', '#d8893a']];
      G.catList = [];
      for (let k = 0; k < 2 + Math.floor(R2() * 2); k++) { const c = new Goat(cc[(G.i + k) % cc.length], 1, { x: hx + 3, z: hz + 3, r: 9 }, R2, null, 'cat'); scene.add(c.root); c.root.position.set(c.p.x, c.y, c.p.z); addTinyCull(c.root); cats.push(c); G.catList.push(c); }
      const wmn = new Person({ ...looks.woman(G.i + 1) }); wmn.prop('pot', true); scene.add(wmn.root);
      wmn.root.position.set(hx + 3.2, heightAt(hx + 3.2, hz + 2.5), hz + 2.5); wmn.root.rotation.y = R2() * 6.28; addTinyCull(wmn.root);
      G.hutWoman = wmn;
    }
    // walkers: along a hill path from here to the nearest other grazing ground and back, pausing at each end
    const others = groups.filter((o) => o !== G).sort((a, b) => Math.hypot(a.x - G.x, a.z - G.z) - Math.hypot(b.x - G.x, b.z - G.z));
    for (let k = 0; k < G.walkers && k < others.length; k++) {
      const O = others[k], mx = (G.x + O.x) / 2 + (R2() - 0.5) * 120, mz = (G.z + O.z) / 2 + (R2() - 0.5) * 120;
      const kind = (G.i + k) % 4, look = kind === 0 ? looks.woman(G.i + k) : kind === 3 ? looks.kid(G.i + k) : looks.man(G.i + k + 1);
      const p = new Person(look);
      const carry = kind === 0 ? 'potHead' : kind === 1 ? 'bundle' : kind === 2 ? 'stick' : 'stick';
      p.prop(carry, true);
      scene.add(p.root);
      p.root.position.set(G.x, heightAt(G.x, G.z), G.z); addTinyCull(p.root);
      const pts = [{ x: G.x + (R2() - 0.5) * 20, z: G.z + (R2() - 0.5) * 20 }, { x: mx, z: mz }, { x: O.x + (R2() - 0.5) * 20, z: O.z + (R2() - 0.5) * 20 }];
      const segs = []; let L = 0;
      for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z); segs.push({ a: pts[i], b: pts[i + 1], s0: L, l }); L += l; }
      walkers.push({ G, p, carry, segs, L, s: R2() * L, dir: R2() < 0.5 ? 1 : -1, wait: 0, v: kind === 3 ? 1.35 : 1.0 + R2() * 0.2, x: pts[0].x, z: pts[0].z, facing: 0 });
    }
  }
  // a point along a walker's path (a fresh object each time: callers read two of them at once)
  const along = (w, s) => { for (const g of w.segs) if (s <= g.s0 + g.l || g === w.segs[w.segs.length - 1]) { const t = Math.max(0, Math.min(1, (s - g.s0) / g.l)); return { x: g.a.x + (g.b.x - g.a.x) * t, z: g.a.z + (g.b.z - g.a.z) * t }; } return { x: w.x, z: w.z }; };
  let frame = 0;
  return {
    get count() { return groups.length; },
    groups,
    setNight(v) { night = v; },
    // the animals a vehicle can run into (see beasts.js): grows as the groups are made
    beasts(out) {
      for (const h of herds) for (const a of h.animals) out.push({ a, kind: a.species });
      for (const P of packs) for (const d of P.dogs) out.push({ a: d, kind: 'dog' });
      for (const c of cats) out.push({ a: c, kind: 'cat' });
      return out;
    },
    colliders() {
      const o = [];
      for (const h of herds) if (h.man.root.visible) herdColliders(h, o);
      for (const P of packs) if (P.dogs[0].root.visible) for (const d of P.dogs) o.push({ kind: 'c', x: d.p.x, z: d.p.z, r: 0.3 });
      return o;
    },
    update(dt, player) {
      frame++;
      // make what's coming near (one group a frame at most, so nothing hitches)
      for (const G of groups) if (!G.made && Math.abs(G.x - player.x) + Math.abs(G.z - player.z) < 900) { make(G); break; }
      for (const h of herds) {
        const d = Math.hypot(h.lead.x - player.x, h.lead.z - player.z), on = d < 400;
        if (on !== h.man.root.visible) herdVisible(h, on);
        if (d < 300) updateHerd(h, dt, player, night, hooks);
      }
      for (const P of packs) {
        const d = Math.hypot(P.home.x - player.x, P.home.z - player.z), on = d < 320;
        for (const g of P.dogs) g.root.visible = on;
        if (d > 260) continue;
        // a game of chase: one dog bolts off across the slope and the rest race after it
        P.playT -= dt;
        const lead = P.dogs[0];
        if (P.playT <= 0 && !night) {
          P.playT = 25 + P.R() * 40;
          const a = P.R() * 6.28, r = 18 + P.R() * 35;
          lead.state = 'wander'; lead.target = { x: P.home.x + Math.cos(a) * r, z: P.home.z + Math.sin(a) * r }; lead.rush = 5.2; lead.stuck = 0;
          for (const g of P.dogs.slice(1)) { g.state = 'wander'; g.rush = 5.0; g.stuck = 0; g.chasing = true; }
        }
        if (lead.rush && (lead.state !== 'wander' || !lead.target)) { lead.rush = 0; for (const g of P.dogs) { g.rush = 0; g.chasing = false; } }
        for (const g of P.dogs) {
          if (g.chasing && lead.rush) { g.target = { x: lead.p.x - Math.sin(lead.facing) * 1.5 + (g.p.x > lead.p.x ? 0.8 : -0.8), z: lead.p.z - Math.cos(lead.facing) * 1.5 }; g.state = 'wander'; }
          else if (g.chasing) { g.chasing = false; g.rush = 0; }
          g.update(dt, player);
          // a stranger close by: a bark or two
          g.barkCool -= dt;
          const dd = Math.hypot(g.p.x - player.x, g.p.z - player.z);
          if (dd < 9 && g.barkCool <= 0) { g.bark(); hooks.bark?.(Math.max(0, Math.min(1, 1.1 - dd / 30))); }
        }
      }
      for (const c of cats) {
        const d = Math.abs(c.p.x - player.x) + Math.abs(c.p.z - player.z), on = d < 160;
        c.root.visible = on;
        if (on) { c.night = false; c.update(dt, player); }
      }
      for (const G of groups) if (G.hutWoman) { const on = Math.abs(G.hut.x - player.x) + Math.abs(G.hut.z - player.z) < 260; G.hutWoman.root.visible = on; if (on) G.hutWoman.update(dt, 0, 'idle'); }
      for (const w of walkers) {
        const d = Math.abs(w.x - player.x) + Math.abs(w.z - player.z), near = d < 360;
        // far off they keep walking, just updated less often (every 8th frame, with the time saved up)
        let wdt = dt;
        if (!near) { w.acc = (w.acc ?? 0) + dt; if ((frame + w.G.i) % 8) continue; wdt = w.acc; w.acc = 0; }
        if (w.p.fallT > 0) { w.p.update(wdt, 0, 'idle'); continue; }
        let sp = 0;
        if (w.wait > 0 || night) { w.wait -= wdt; }
        else {
          w.s += w.dir * w.v * wdt; sp = w.v;
          if (w.s >= w.L || w.s <= 0) { w.s = Math.max(0, Math.min(w.L, w.s)); w.dir = -w.dir; w.wait = 15 + Math.random() * 30; }
        }
        const pos = along(w, w.s), px = pos.x, pz = pos.z;
        const ah = along(w, Math.max(0, Math.min(w.L, w.s + w.dir * 1.5)));
        if (Math.abs(ah.x - px) + Math.abs(ah.z - pz) > 1e-3) w.facing += wrapA(Math.atan2(ah.x - px, ah.z - pz) - w.facing) * damp(wdt, 5);
        w.x = px; w.z = pz;
        w.p.root.visible = d < 340;
        if (!w.p.root.visible) continue;
        w.p.root.position.set(w.x, groundHeight(w.x, w.z), w.z);
        w.p.root.rotation.y = w.facing;
        w.p.update(wdt, sp, w.carry === 'potHead' || w.carry === 'bundle' ? (sp > 0 ? 'carry' : 'idle') : sp > 0 ? 'walk' : 'idle');
      }
    },
  };
}
