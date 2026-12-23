// Keeping the frame light: world matrices only for what moved, distance culling, streaming by size, and
// leaving out what's too small to see.
import * as THREE from 'three';

// World matrices, worked out only when something moved. Stock three.js recomposes every object's matrix and
// multiplies it into its parent's every frame — all ~75k of them, though most never move — and it walks into
// hidden or frozen subtrees too. Here each object remembers the position/rotation/scale its matrix was made
// from (in one shared array, a place each) and is only recomposed when one of them changed; an object whose
// parent didn't change keeps its world matrix as it is; and a subtree marked matrixWorldAutoUpdate = false
// (hidden this frame, or frozen terrain) is skipped unless its parent moved. Same results, a fraction of the work.
export let packMatrixCache;
{
  // (each object's place in the array is handed out the first time its matrix is made: `_tc`, less `base`)
  let tc = new Float64Array(10 * 65536).fill(NaN), next = 0, base = 0;
  const place = (o) => {
    const i = o._tc = next++, need = (i - base + 1) * 10;
    if (need > tc.length) { const t = new Float64Array(Math.ceil(tc.length * 1.5 / 10) * 10).fill(NaN); t.set(tc); tc = t; }
    return i;
  };
  // Building the world makes (and throws away) many times more objects than are left at the end: once it's done,
  // everything starts again with a small array, each thing taking a new place in it as its matrix is next made.
  packMatrixCache = () => { base = next; tc = new Float64Array(10 * 65536).fill(NaN); };
  const O = THREE.Object3D.prototype;
  const stock = { updateMatrix: O.updateMatrix, updateMatrixWorld: O.updateMatrixWorld };
  // (testing) __gaonStockMatrices(true) puts three's own back, to compare
  globalThis.__gaonStockMatrices = (on) => { if (on) { mine.updateMatrix = O.updateMatrix; mine.updateMatrixWorld = O.updateMatrixWorld; Object.assign(O, stock); } else if (mine.updateMatrix) Object.assign(O, mine); tc.fill(NaN); };
  const mine = {};
  // (also what getWorldPosition and friends call on every ancestor up to the scene: stock, that marks the whole
  // scene as needing a new world matrix, every frame anyone asks where something is)
  O.updateMatrix = function () {
    let i = this._tc;
    if (i === undefined || i < base) i = place(this);
    const k = (i - base) * 10;
    const p = this.position, q = this.quaternion, s = this.scale;
    if (tc[k] !== p.x || tc[k + 1] !== p.y || tc[k + 2] !== p.z || tc[k + 3] !== q._x || tc[k + 4] !== q._y || tc[k + 5] !== q._z || tc[k + 6] !== q._w || tc[k + 7] !== s.x || tc[k + 8] !== s.y || tc[k + 9] !== s.z) {
      tc[k] = p.x; tc[k + 1] = p.y; tc[k + 2] = p.z; tc[k + 3] = q._x; tc[k + 4] = q._y; tc[k + 5] = q._z; tc[k + 6] = q._w; tc[k + 7] = s.x; tc[k + 8] = s.y; tc[k + 9] = s.z;
      this.matrix.compose(p, q, s);
      this.matrixWorldNeedsUpdate = true;
    }
  };
  O.updateMatrixWorld = function (force) {
    // Called by the game itself on one thing (a coach, a cab) rather than walked into from the scene: then, as
    // stock, that thing and everything under it is worked out afresh from its parent — code that calls it
    // counts on that. (The walk below always passes true or false; the renderer's call on the scene passes
    // nothing, and the scene is the one place that mustn't force everything.)
    if (force === undefined && this.parent !== null) force = true;
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate === true) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const ch = this.children;
    const f = force === true;
    for (let i = 0, l = ch.length; i < l; i++) { const c = ch[i]; if (f || c.matrixWorldAutoUpdate === true) c.updateMatrixWorld(f); }
  };
  // an object put under a new parent needs its world matrix made afresh, even if its own transform didn't change
  const add = O.add, VIEW_M = new THREE.Matrix4().elements, NORMAL_M = new THREE.Matrix3().elements;
  O.add = function (...objs) {
    for (const o of objs) if (o && o.isObject3D) {
      o.matrixWorldNeedsUpdate = true;
      // Memory: the renderer works out each thing's place before the camera into the thing's own two matrices, uses
      // them at once to draw it, and never looks at them again — so everything can write into the same two.
      o.modelViewMatrix.elements = VIEW_M; o.normalMatrix.elements = NORMAL_M;
    }
    return add.apply(this, objs);
  };
}

// Distance culling for big sets of small static things (sleepers, masts…): each is registered once with how far
// it can be seen from, and skipped beyond that. Things must sit still, in world space.
const items = [];
const _s = new THREE.Sphere();
const _b = new THREE.Box3();
export function cullBeyond(obj, dist) {
  obj.updateWorldMatrix(true, true);
  if (obj.isGroup || !obj.geometry) _b.setFromObject(obj).getBoundingSphere(_s); // a whole group (a lamp post…)
  else {
    const bs = obj.boundingSphere ?? (obj.geometry.boundingSphere ?? (obj.geometry.computeBoundingSphere(), obj.geometry.boundingSphere));
    _s.copy(bs).applyMatrix4(obj.matrixWorld);
  }
  items.push({ obj, c: _s.center.clone(), r: _s.radius, dist });
  return obj;
}
export function updateCull(camPos) {
  for (const it of items) it.obj.visible = camPos.distanceTo(it.c) - it.r < it.dist;
}

// Streaming by size: the pieces of a big static group (houses, stalls, platforms, masts…) are taken out of the
// scene beyond a distance that grows with their size — a 1 m pot by ~140 m, a house by ~400 m, a whole
// station much further — and put back as the camera comes near. Out of the scene they cost nothing at all:
// the renderer doesn't even visit them.
const streams = [];
const _box = new THREE.Box3(), _sph = new THREE.Sphere();
export function streamGroup(group) {
  streaming.add(group);
  group.updateMatrixWorld(true);
  for (const c of [...group.children]) streamPiece(group, c);
}
// (one piece: something built later, into a group that's streamed already — before then streamGroup sees to it)
const streaming = new Set();
export function streamPiece(group, c) {
  if (!streaming.has(group)) return;
  _box.setFromObject(c);
  if (_box.isEmpty()) return;
  _box.getBoundingSphere(_sph);
  streams.push({ c, g: group, x: _sph.center.x, z: _sph.center.z, r: _sph.radius, maxD: Math.min(2400, 220 + _sph.radius * 90), on: true });
}
let streamCursor = 0;
export function updateStream(camPos, haze = 2400) {
  const n = streams.length;
  for (let k = 0, per = Math.min(n, 1500); k < per; k++) {
    const s = streams[streamCursor]; streamCursor = (streamCursor + 1) % n;
    const d = Math.hypot(s.x - camPos.x, s.z - camPos.z) - s.r, on = d < Math.min(s.maxD, haze);
    if (on === s.on) continue;
    s.on = on;
    if (on) s.g.add(s.c); else s.g.remove(s.c);
  }
}

// Too small to see: every plain mesh smaller on screen than about a pixel is left out of the frame (and its
// shadow) — a villager's eyes and fingers at 60 m, the bunting at the far mela, the passengers in a bus across
// the fields. Each thing in the scene (a person, a bus, a stall, a coach) is one "root"; its meshes are sorted
// by size once, and each frame the root's distance says how many of the smallest are below a pixel. They're
// hidden by their layer mask, never by .visible, so whatever the game itself shows and hides is left alone.
// (A mesh is hidden below 1.2 px and only shown again above 1.5 px, so nothing flickers at the edge.)
const tinyRoots = [], byRoot = new Map(); // (each root's place in the list)
const _tv = new THREE.Vector3(), _tm = new THREE.Matrix4();
const TINY_MAX_R = 2; // (anything bigger is never under a pixel this side of the haze)
// every plain mesh under o, with its size and where it is, from the world matrices as they are (one pass, no
// bounding boxes: the bounding spheres are the ones the renderer needs anyway)
function meshesUnder(o) {
  const out = [];
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  // (someone riding in it is a thing of their own, with or without a body just now: see addTinyCull)
  const each = (m, f) => { f(m); for (const c of m.children) if (!c.userData.person) each(c, f); };
  each(o, (m) => {
    if (!m.isMesh || m.isInstancedMesh || m.isBatchedMesh || m.isSkinnedMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere, e = m.matrixWorld.elements;
    const sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    const r = bs.radius * sc;
    if (!(r < 1e6)) return; // (an empty or broken geometry)
    const c = bs.center, x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], y = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13], z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
    x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r);
    out.push({ o: m, r });
  });
  if (!out.length) return null;
  return { list: out, c: new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), R: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 };
}
function addTinyRoot(root, info, dynamic) {
  // (nothing that's scaled to almost nothing just now — a match flame before it's struck grows from zero)
  const meshes = info.list.filter((m) => m.r < TINY_MAX_R && m.r > 0.004).map((m) => ({ o: m.o, r: m.r, mask: m.o.layers.mask, cast: m.o.castShadow }));
  if (!meshes.length) return;
  meshes.sort((a, b) => a.r - b.r);
  // dynamic things are measured from where they are now: their centre kept in their own frame
  const local = dynamic ? info.c.clone().applyMatrix4(_tm.copy(root.matrixWorld).invert()) : null;
  if (byRoot.has(root)) dropTinyCull(root);
  byRoot.set(root, tinyRoots.length);
  tinyRoots.push({ root, c: info.c, local, R: info.R, rs: Float32Array.from(meshes, (m) => m.r), meshes, level: 0, slevel: 0 });
}
// once, when the world is built: every top-level thing small enough is a root; a big one at the origin (a
// whole train, all the stalls of a group) is looked inside instead, down to things that size
export function setupTinyCull(scene, { skip = [], streamed = [] } = {}) {
  scene.updateMatrixWorld(true);
  const visit = (o, depth, dynamic) => {
    const info = meshesUnder(o);
    if (!info) return;
    if (info.R <= 40 || depth >= 3 || !o.children.length || o.isMesh) {
      addTinyRoot(o, info, dynamic);
    } else for (const c of o.children) visit(c, depth + 1, dynamic);
  };
  for (const c of scene.children) {
    if (skip.includes(c) || c.isLight || c.isCamera) continue;
    // the streamed static groups: each piece is a root, fixed in place
    if (streamed.includes(c)) { for (const k of c.children) visit(k, 1, false); continue; }
    visit(c, 0, true);
  }
}
// something made later (a herd that appears as the boy comes near): its small parts are culled the same way
// (from: the part of it to look through, if not all of it — a person's body, whose root may carry others)
export function addTinyCull(o, from = o) {
  o.updateMatrixWorld(true);
  const info = meshesUnder(from);
  if (info) addTinyRoot(o, info, true);
}
// and when it's taken away again: everything shown as it was, and forgotten
export function dropTinyCull(o) {
  const i = byRoot.get(o);
  if (i === undefined) return;
  const t = tinyRoots[i], last = tinyRoots.pop();
  if (last !== t) { tinyRoots[i] = last; byRoot.set(last.root, i); }
  byRoot.delete(o);
  for (const m of t.meshes) { m.o.layers.mask = m.mask; m.o.castShadow = m.cast; }
}
// (px: how much bigger than usual a thing must be to be drawn — more than 1 on the Low picture)
export function updateTinyCull(camera, heightPx, px = 1) {
  const focal = (heightPx / 2) / Math.tan((camera.fov * Math.PI) / 360) / px;
  const kHide = 1.2 / (2 * focal), kShow = 1.5 / (2 * focal); // a mesh of radius r at distance d is 2·r·focal/d px across
  // and a little bigger than that, still drawn but its shadow left out: a shadow under 3 px (a hand, an ear at
  // 30 m) is lost in the soft edge of the bigger ones round it
  const sHide = 3 / (2 * focal), sShow = 3.6 / (2 * focal);
  const cp = camera.getWorldPosition(_tv), cx = cp.x, cy = cp.y, cz = cp.z;
  // (testing: __gaonTinyOff = true shows everything again, to compare)
  const off = globalThis.__gaonTinyOff === true;
  for (let i = 0; i < tinyRoots.length; i++) {
    const t = tinyRoots[i];
    let x = t.c.x, y = t.c.y, z = t.c.z;
    if (t.local) {
      const e = t.root.matrixWorld.elements, l = t.local;
      x = e[0] * l.x + e[4] * l.y + e[8] * l.z + e[12]; y = e[1] * l.x + e[5] * l.y + e[9] * l.z + e[13]; z = e[2] * l.x + e[6] * l.y + e[10] * l.z + e[14];
    }
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - t.R; // (from the nearest edge of the thing: never too eager)
    const rs = t.rs, n = rs.length;
    let lv = t.level, sl = t.slevel;
    if (d <= 0 || off) lv = sl = 0;
    else {
      const hideBelow = d * kHide, showAbove = d * kShow;
      while (lv < n && rs[lv] < hideBelow) lv++; // smaller than 1.2 px now: hide
      while (lv > 0 && rs[lv - 1] >= showAbove) lv--; // bigger than 1.5 px again: show
      const sBelow = d * sHide, sAbove = d * sShow;
      while (sl < n && rs[sl] < sBelow) sl++;
      while (sl > 0 && rs[sl - 1] >= sAbove) sl--;
    }
    const M = t.meshes;
    if (sl !== t.slevel) {
      if (sl > t.slevel) { for (let k = t.slevel; k < sl; k++) M[k].o.castShadow = false; }
      else for (let k = sl; k < t.slevel; k++) M[k].o.castShadow = M[k].cast;
      t.slevel = sl;
    }
    if (lv === t.level) continue;
    if (lv > t.level) for (let k = t.level; k < lv; k++) M[k].o.layers.mask = 0;
    else for (let k = lv; k < t.level; k++) M[k].o.layers.mask = M[k].mask;
    t.level = lv;
  }
}

// Memory: every merged static geometry (marked by merge.js and by consolidate) keeps its vertex arrays on this
// side only until the GPU has them — after that nothing reads them (their bounds are worked out first, and
// kept). freeStatic hooks them all, once the world is built (before anything is drawn); uploadStatic then hands
// them all to the GPU in idle moments — even the ones out of sight or streamed out — without drawing a thing,
// so their arrays go now rather than whenever the boy first comes near.
const noop = () => {};
// An array nothing will read again: its memory handed back at once (an ArrayBuffer transferred away is freed
// on the spot, rather than whenever the garbage collector next comes round). Only for an array that is the
// whole of its buffer: a view into a bigger, shared one is just let go.
export function releaseArray(a) {
  try { if (a && a.byteOffset === 0 && a.byteLength === a.buffer.byteLength && a.byteLength > 4096) a.buffer.transfer?.(0); } catch { /* (not transferable: let go) */ }
}
const usedBy = new WeakMap(); // (each array's geometries)
function hookFree(geo) {
  if (geo.userData.freeHooked || geo.userData.dynamic || Object.keys(geo.morphAttributes).length) return false;
  const at = Object.values(geo.attributes);
  if (!at.length || at.some((a) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute || a.usage !== THREE.StaticDrawUsage)) return false;
  // (before the first of its arrays goes, its bounds are worked out, while the positions are still here, and
  // kept — nothing can be worked out from the arrays after this)
  let bounded = false;
  const bound = () => {
    if (bounded) return;
    bounded = true;
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    geo.computeBoundingBox = geo.computeBoundingSphere = geo.computeVertexNormals = noop;
  };
  for (const a of geo.index ? [...at, geo.index] : at) {
    // (an array can belong to more than one geometry: each has its say first)
    if (usedBy.has(a)) { usedBy.get(a).push(bound); continue; }
    usedBy.set(a, [bound]);
    a.onUpload(function () {
      for (const f of usedBy.get(this)) f();
      const old = this.array;
      this.array = new old.constructor(0);
      releaseArray(old);
    });
  }
  geo.userData.freeHooked = true;
  return true;
}
const freeMeshes = new Set();
const allRoots = (scene) => [...new Set([...scene.children, ...streams.filter((s) => !s.on).map((s) => s.c)])];
export function freeStaticIn(root) {
  root.traverse((o) => {
    if (o.isMesh && !o.isBatchedMesh && o.geometry?.userData.freeable && hookFree(o.geometry)) freeMeshes.add(o);
  });
}
export function freeStatic(scene) { for (const r of allRoots(scene)) freeStaticIn(r); }

// what's still to be sent: each a thing to walk through, or a bunch of streamed-out pieces (held for the pass by
// a stand-in group, without being adopted by it: out of the scene, they have no parent of their own)
const toSend = [];
let sendRT = null, sendMat = null;
export function uploadQueue(root) { if (freeMeshes.size) toSend.push(root); }
export function uploadStatic(renderer, scene, camera, done = () => {}) {
  // (a big group — a whole village, a railway — a bunch of its pieces at a time)
  for (const g of scene.children) {
    if (g.isLight || g.isCamera) continue;
    if (g.children.length < 60 || g.isMesh) toSend.push(g);
    else for (let i = 0; i < g.children.length; i += 60) toSend.push({ g, list: g.children.slice(i, i + 60) });
  }
  const out = streams.filter((s) => !s.on).map((s) => s.c);
  for (let i = 0; i < out.length; i += 200) toSend.push(out.slice(i, i + 200));
  const idle = () => {
    if (uploadStep(renderer, camera, 8)) { setTimeout(idle, 0); return; }
    // all sent: the plain material goes, and with it what the renderer had noted down for each of those
    // thousands of meshes drawn in it. (A new one stands ready, its shader made, for what's built later.)
    sendMat?.dispose(); sendMat = null;
    const one = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    freeMeshes.add(one); toSend.push(one); uploadStep(renderer, camera, 1);
    done();
  };
  setTimeout(idle, 0);
}
// send for up to so many milliseconds; true if there's more to do
export function uploadStep(renderer, camera, ms) {
  if (!toSend.length) return false;
  sendRT ??= new THREE.WebGLRenderTarget(1, 1);
  // Each mesh is "drawn" with none of its triangles, in one plain material that writes nothing: that alone
  // sends all its arrays to the GPU, the index with them.
  sendMat ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, fog: false });
  const t0 = performance.now();
  while (toSend.length && performance.now() - t0 < ms) {
    const next = toSend.shift(), holder = new THREE.Scene();
    // (one streamed back in meanwhile is in its group again, and one not in the scene yet comes round later: left be)
    const pieces = Array.isArray(next) ? next.filter((c) => !c.parent) : next.list ? next.list.filter((c) => c.parent === next.g) : [next];
    holder.overrideMaterial = sendMat;
    for (const c of pieces) holder.children.push(c);
    const undo = [], sent = [];
    for (const c of pieces) c.traverse((o) => {
      if (o.isLight) return;
      if (!o.visible) { undo.push(() => { o.visible = false; }); o.visible = true; }
      if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
      const mask = o.layers.mask;
      if (freeMeshes.has(o)) {
        const fc = o.frustumCulled, g = o.geometry, { start, count } = g.drawRange; // (its geometry as it is now: an animal may take up its coarser one as it's drawn)
        undo.push(() => { o.layers.mask = mask; o.frustumCulled = fc; g.setDrawRange(start, count); });
        o.layers.mask = camera.layers.mask; o.frustumCulled = false; g.setDrawRange(0, 0);
        sent.push(o);
      } else { undo.push(() => { o.layers.mask = mask; }); o.layers.mask = 0; } // (everything else left out of it)
    });
    if (sent.length) {
      const sh = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, target = renderer.getRenderTarget();
      renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(sendRT);
      try { renderer.render(holder, camera); } catch (err) { console.warn('upload pass:', err); }
      renderer.setRenderTarget(target);
      renderer.shadowMap.autoUpdate = sh; renderer.shadowMap.needsUpdate = need;
      for (const o of sent) freeMeshes.delete(o);
    }
    for (let i = undo.length - 1; i >= 0; i--) undo[i]();
    // (world matrices worked out afresh next time, from their real parents)
    holder.children.length = 0;
    for (const c of pieces) c.matrixWorldNeedsUpdate = true;
  }
  return toSend.length > 0;
}
