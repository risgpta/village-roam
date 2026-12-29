// Memory: one of each. The world is built by some fifty modules, each making its own materials and shapes for
// each thing it builds, so most of them are exact copies: the same black rubber for every tyre, the same hen's
// body for every hen. Once everything is built (and before anything is drawn), shareLook goes over the scene and
// lets every identical material, and every identical geometry, be one object used by all. Nothing looks any
// different; there is just far less of it — on this side and on the graphics chip.
//
// What changes while the game runs must stay its own. That means:
//  - anything that glows (lamps, brake lights, sirens, windows, embers) is never shared here;
//  - anything with a shader of its own (onBeforeCompile: people's palettes, fur, waving cloth) is left alone;
//  - anything else written to later (snow on the roofs, a propeller's blur) is marked with own(material), and a
//    geometry whose vertices move with userData.dynamic.
// If you write to a material's colour, opacity or maps after the world is built, mark it with own().
import * as THREE from 'three';

// a texture (or anything else) that depends only on what it's asked for: drawn once, and handed out after that
export function kept(make) {
  const have = new Map();
  return (...a) => { const k = JSON.stringify(a); if (!have.has(k)) have.set(k, make(...a)); return have.get(k); };
}
export const own = (m) => { m.userData.own = true; return m; };

const HOOK = THREE.Material.prototype.onBeforeCompile;
const KINDS = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshLambertMaterial']);
const NOT_LOOK = new Set(['uuid', 'name', 'version', 'userData', '_listeners']);

// everything that says how a material looks, as one string; null for one that must stay its own
export function lookOf(m) {
  if (!KINDS.has(m.type) || Object.keys(m.userData).some((k) => k !== 'ground') || m.onBeforeCompile !== HOOK) return null;
  if (m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b)) return null;
  let k = m.type + (m.userData.ground ? '|ground' : '');
  for (const p in m) {
    if (NOT_LOOK.has(p)) continue;
    const v = m[p];
    if (typeof v === 'function') continue;
    if (v === null || typeof v !== 'object') k += '|' + p + '=' + v;
    else if (v.isTexture) k += '|' + p + '=' + v.uuid;
    else if (v.isColor) k += '|' + p + '=' + v.r + ',' + v.g + ',' + v.b;
    else if (v.isVector2) k += '|' + p + '=' + v.x + ',' + v.y;
    else if (p === 'defines') k += '|' + p + '=' + JSON.stringify(v);
    else if (v.isEuler) k += '|' + p + '=' + v.x + ',' + v.y + ',' + v.z;
    else if (Array.isArray(v) && v.every((x) => typeof x === 'number')) k += '|' + p + '=' + v;
    else return null; // (something out of the ordinary: left alone)
  }
  return k;
}
// the ways of drawing that need a shader of their own: a material used for two of them would be looked up again
// at every switch, every frame, so each way has its own copy
const wayOf = (o) => (o.isInstancedMesh ? (o.instanceColor ? 'I' : 'i') : o.isBatchedMesh ? 'b' : o.isSkinnedMesh ? 's' : 'm') + (o.geometry.attributes.color?.itemSize === 4 ? '4' : '') + (o.geometry.attributes.tangent ? 't' : '') + (Object.keys(o.geometry.morphAttributes).length ? 'p' : '');

// ---- geometries ----
const words = (a) => (a.byteLength % 4 === 0 && a.byteOffset % 4 === 0 ? new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
// a quick look at an array: some sixty of its values, spread evenly (enough to tell almost any two apart; the
// ones that agree are then compared in full)
function glance(a) {
  const w = words(a), n = w.length, step = Math.max(1, n / 61);
  let h = 0x811c9dc5 ^ n;
  for (let f = 0; f < n; f += step) h = Math.imul(h ^ w[Math.floor(f)], 0x01000193) ^ (h >>> 15);
  return h >>> 0;
}
const same = (a, b) => {
  if (a === b) return true;
  if (a.constructor !== b.constructor || a.length !== b.length) return false;
  const x = words(a), y = words(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
};
const plain = (a) => a.isBufferAttribute && !a.isInstancedBufferAttribute && a.usage === THREE.StaticDrawUsage && a.array.length > 0;
// a geometry's arrays, or null for one that moves or is out of the ordinary
function arraysOf(g) {
  if (g.isInstancedBufferGeometry || Object.keys(g.morphAttributes).length) return null;
  for (const k in g.userData) if (k !== 'freeable') return null; // (dynamic, or something the game keeps on it)
  const names = Object.keys(g.attributes).sort(), out = [];
  if (!g.attributes.position) return null;
  for (const n of names) { const a = g.attributes[n]; if (!plain(a)) return null; out.push([n, a]); }
  if (g.index) { if (!plain(g.index)) return null; out.push(['#', g.index]); }
  return out;
}
function shapeOf(g, arrays) {
  let k = (g.userData.freeable ? 'f' : '') + g.drawRange.start + ':' + g.drawRange.count;
  for (const r of g.groups) k += '/' + r.start + ',' + r.count + ',' + r.materialIndex;
  for (const [n, a] of arrays) k += '|' + n + a.itemSize + a.normalized + a.array.length + '#' + glance(a.array);
  return k;
}

// geometries seen so far, each kept once: sameShape(g) gives back the one to use. (While the world is being built
// each freshly merged piece goes through here at once — see consolidate in animals.js — so the copies never pile
// up; dropShapes lets the list go when it's done.)
let shapes = new Map(), saved = 0;
export function sameShape(g) {
  if (!shapes) return g;
  const arrays = arraysOf(g);
  if (!arrays) return g;
  const k = shapeOf(g, arrays), list = shapes.get(k);
  if (!list) { shapes.set(k, [{ g, arrays }]); return g; }
  for (const c of list) {
    if (c.g === g) return g;
    if (c.arrays.every(([, a], i) => same(a.array, arrays[i][1].array))) { for (const [, a] of arrays) saved += a.array.byteLength; return c.g; }
  }
  list.push({ g, arrays });
  return g;
}
export function dropShapes() { shapes = null; }

const looks = new Map(); // each look, and the one material that has it
// Every mesh under root: identical materials and geometries made one. Called once, before anything is drawn.
export function shareLook(root) {
  const was = new Set(), now = new Set(), meshes = [], ways = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    meshes.push(o);
    const w = wayOf(o);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const h = ways.get(m);
      if (!h) ways.set(m, w); else if (!h.split(' ').includes(w)) ways.set(m, h + ' ' + w);
    }
  });
  // materials
  const swap = new Map();
  for (const [m, w] of ways) {
    was.add(m);
    const look = lookOf(m);
    let to = m;
    if (look) { const k = w.split(' ').sort().join(' ') + '|' + look; to = looks.get(k) ?? (looks.set(k, m), m); }
    swap.set(m, to); now.add(to);
    if (to !== m) globalThis.__shared?.add(to); // (testing: none of these may change while the game runs)
  }
  for (const o of meshes) {
    if (Array.isArray(o.material)) { for (let i = 0; i < o.material.length; i++) o.material[i] = swap.get(o.material[i]) ?? o.material[i]; } else o.material = swap.get(o.material);
  }
  // geometries
  const to = new Map();
  for (const o of meshes) {
    if (o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh) continue;
    if (!to.has(o.geometry)) to.set(o.geometry, sameShape(o.geometry));
    o.geometry = to.get(o.geometry);
  }
  return { materials: [was.size, now.size], geometries: [to.size, new Set(to.values()).size], savedMB: Math.round(saved / 1e6) };
}

// The same for something built later on (see ondemand.js), before its materials get their grain: it takes the
// materials the world already has, where they look the same, and shares its shapes with whatever else was built
// late. The arrays of those have usually gone by then, so shapes are told apart by a fingerprint of all of it.
const late = new Map();
function print(arrays, g) {
  let a = 0x811c9dc5, b = 0x9e3779b9, k = (g.userData.freeable ? 'f' : '') + g.drawRange.start + ':' + g.drawRange.count + g.groups.map((r) => `/${r.start},${r.count},${r.materialIndex}`).join('');
  for (const [n, t] of arrays) {
    k += '|' + n + t.itemSize + t.normalized + t.array.constructor.name + t.array.length;
    const w = words(t.array);
    for (let i = 0, l = w.length; i < l; i++) { a = Math.imul(a ^ w[i], 0x01000193); b = Math.imul((b ^ w[i]) + (b << 7 | b >>> 25), 0x85ebca6b); }
  }
  return k + '#' + (a >>> 0) + '.' + (b >>> 0);
}
export function shareLate(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || Array.isArray(o.material)) return;
    const look = lookOf(o.material);
    if (look) { const k = wayOf(o) + '|' + look, m = looks.get(k); if (m) o.material = m; else looks.set(k, o.material); }
    if (o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh) return;
    const arrays = arraysOf(o.geometry);
    if (!arrays) return;
    const k = print(arrays, o.geometry), g = late.get(k);
    if (g) o.geometry = g; else late.set(k, o.geometry);
  });
}
