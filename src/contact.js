// Where things touch the ground: the soft darkness under a car and at each of its tyres, round the foot of a tree, along a
// wall, and in the ruts and tyre tracks on the dirt roads.
//
// All of it is drawn, from straight above, into one small picture of the land round the player (the field: SIZE metres
// across, one channel, how dark), which the ground and the grass look up as they are drawn (contactglsl.js). So nothing
// lies on the ground as a layer of its own: no edges, no flicker, it follows every slope, the grass goes dark with the
// earth, and it costs the same however many things there are. Four draws a frame, all instanced:
//  - ruts: the two worn wheel lines along the roads and lanes, and tracks: those left by wheels, fading as they age
//    (these two only ever darken to the deepest, never add up, so a line drawn in short pieces has no joints)
//  - still: trees, bushes, rocks, posts, walls, plinths — gathered once for each CELL of land as it comes near
//  - moving: vehicles (their body, and each wheel), people and animals, set out afresh each frame
import * as THREE from 'three';
import { colliders, surfaces, lanes, layout, forColliders, groundHeight, heightAt, dirtMask, roadX, desertMask, riverDist, RIVER_HALF, CANAL, canalDist } from './world.js';
import { noise2, smoothstep } from './noise.js';
import { CONTACT } from './contactglsl.js';

const SIZE = 96, N = 1024, AHEAD = 28, CELL = 32;
const F = 8; // numbers per mark: x, z, half width, half length · turn, reach (how far it fades out), strength, kind or time
const TRACKS = 6144, LIFE = 48, STEP = 0.55;

// ---- drawing ----
const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]);
const uAt = { value: new THREE.Vector4(0, 0, 1, 1) }, uTime = { value: 0 }, uHead = { value: 0 };
const VS = /* glsl */ `
  attribute vec4 aA, aB;
  uniform vec4 uAt; uniform float uTime, uHead;
  varying vec2 vP; varying vec2 vH; varying vec4 vB; varying vec2 vE;
  void main() {
    vH = aA.zw; vB = aB;
    #ifdef TRACK
      // (a track fades as it ages, and before its place in the list is wanted again)
      float n = mod(uHead - float(gl_InstanceID) + ${TRACKS}.0, ${TRACKS}.0) / ${TRACKS}.0;
      vB.z *= (1.0 - smoothstep(${(LIFE * 0.35).toFixed(1)}, ${LIFE.toFixed(1)}, uTime - aB.w)) * (1.0 - smoothstep(0.8, 0.98, n));
    #endif
    float c = cos(aB.x), s = sin(aB.x);
    vP = position.xy * (vB.z > 0.002 ? vH + aB.y : vec2(0.0));
    vec2 w = aA.xy + vec2(vP.x * c + vP.y * s, -vP.x * s + vP.y * c);
    vE = (w - uAt.xy) * uAt.z * 2.0;
    gl_Position = vec4(vE, 0.0, 1.0);
  }`;
const FS = /* glsl */ `
  varying vec2 vP; varying vec2 vH; varying vec4 vB; varying vec2 vE;
  void main() {
    vec2 q = abs(vP) - vH;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), v;
    #ifdef LINE
      // a worn line: a soft trough, round-ended
      vec2 e = vec2(vP.x, max(abs(vP.y) - vH.y, 0.0));
      v = 1.0 - smoothstep(vH.x * 0.35, vH.x + vB.y, length(e));
    #else
      // round something solid: deepest right against it; under something raised: deepest in the middle
      float t = clamp(d / vB.y, 0.0, 1.0);
      v = vB.w > 0.5 ? 1.0 - smoothstep(-vB.y * 1.3, vB.y, d) : (1.0 - t) * (1.0 - t);
    #endif
    vec2 m = 1.0 - smoothstep(0.82, 1.0, abs(vE));
    gl_FragColor = vec4(v * vB.z * m.x * m.y, 0.0, 0.0, 1.0);
  }`;
function marks(max, { line = false, track = false } = {}) {
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(max * F), F).setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(quad, 3));
  g.setAttribute('aA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  g.setAttribute('aB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({
    uniforms: { uAt, uTime, uHead }, defines: { ...(line && { LINE: 1 }), ...(track && { TRACK: 1 }) }, vertexShader: VS, fragmentShader: FS,
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false, blending: THREE.CustomBlending,
    // the lines: whichever is deeper; the rest: each takes its share of what light the others leave
    blendEquation: line ? THREE.MaxEquation : THREE.AddEquation, blendSrc: line ? THREE.OneFactor : THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor,
  });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false;
  return { o, g, buf, a: buf.array, max };
}

// ---- what a vehicle stands on: its box and its wheels, measured once, in its own frame ----
const SHAPES = new WeakMap();
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _b = new THREE.Box3(), _bb = new THREE.Box3(), _v = new THREE.Vector3();
function shapeOf(root, wheels) {
  let S = SHAPES.get(root);
  if (S) return S;
  root.updateWorldMatrix(true, true);
  _inv.copy(root.matrixWorld).invert(); _bb.makeEmpty();
  const walk = (o) => {
    if (o.userData.person || !o.visible || o.isSprite || o.isLight) return;
    if (o.isMesh && o.castShadow && o.geometry?.attributes.position) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (Number.isFinite(o.geometry.boundingBox.min.x)) _bb.union(_b.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld)));
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  if (_bb.isEmpty()) _bb.set(_v.set(-0.4, 0, -0.8).clone(), new THREE.Vector3(0.4, 1, 0.8));
  const c = _bb.getCenter(new THREE.Vector3()), e = _bb.getSize(new THREE.Vector3()).multiplyScalar(0.5), W = [];
  for (const w of wheels ?? []) {
    const g = w?.isObject3D ? w : w?.g; if (!g) continue;
    _b.makeEmpty();
    g.traverse((o) => { if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); _b.union(new THREE.Box3().copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld))); } });
    if (_b.isEmpty()) continue;
    W.push({ x: (_b.min.x + _b.max.x) / 2, z: (_b.min.z + _b.max.z) / 2, y: _b.min.y, r: (_b.max.y - _b.min.y) / 2, w: Math.min(0.16, Math.max(0.03, (_b.max.x - _b.min.x) * 0.36)) });
  }
  // (the wheels that leave a line of their own: the hindmost of those running one behind another)
  for (const w of W) w.line = !W.some((o) => o !== w && Math.abs(o.x - w.x) < 0.14 && (o.z < w.z || (o.z === w.z && W.indexOf(o) < W.indexOf(w))));
  // (a body narrower than its mirrors, its axle caps and its bumpers)
  const slim = W.length ? Math.max(...W.map((w) => Math.abs(w.x - c.x) + w.w)) : e.x;
  const two = W.length === 2 && Math.abs(W[0].x - W[1].x) < 0.2, high = W.some((w) => w.r > 0.45); // (one behind the other; a cart, its floor well off the ground)
  S = { c, e, hw: two ? Math.min(e.x, 0.14) : W.length ? Math.min(e.x * 0.94, slim + 0.12) : Math.min(e.x * 0.5, 0.8), wheels: W, two, deep: two ? 0.46 : !W.length ? 0.5 : high ? 0.62 : 0.8, last: null };
  SHAPES.set(root, S);
  return S;
}

export function buildContact(renderer) {
  const target = new THREE.WebGLRenderTarget(N, N, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  CONTACT.uContact.value = target.texture;
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  scene.matrixWorldAutoUpdate = false;
  const ruts = marks(3000, { line: true }), tracks = marks(TRACKS, { line: true, track: true }), still = marks(9000), moving = marks(700);
  [ruts, tracks, still, moving].forEach((k, i) => { k.o.renderOrder = i; scene.add(k.o); });
  let head = 0, laid = 0, time = 0, cx = 0, cz = 0;

  // ---- the still things and the ruts, a cell of land at a time ----
  const cells = new Map(), low = new Map(), key = (i, j) => i * 4096 + j;
  // (bushes, rocks and the like stand in no one's way, so they aren't among the colliders)
  for (const [list, r, s] of [[layout.bushes, 0.5, 0.42], [layout.rocks, 0.75, 0.5], [layout.jungleGiants, 1.2, 0.5]]) for (const o of list ?? []) {
    const k = key(Math.floor(o.x / CELL), Math.floor(o.z / CELL)); if (!low.has(k)) low.set(k, []); low.get(k).push([o.x, o.z, r * (o.s ?? 1), s]);
  }
  const plain = (x, z) => groundHeight(x, z) - heightAt(x, z) < 0.12; // (bare ground, not a deck or a platform)
  function gather(i, j) {
    const S = [], L = [], x0 = i * CELL, z0 = j * CELL, x1 = x0 + CELL, z1 = z0 + CELL, inside = (o) => o.x >= x0 && o.x < x1 && o.z >= z0 && o.z < z1;
    const add = (o, reach, s) => { if (o.kind === 'c') S.push(o.x, o.z, Math.max(0.02, o.r * 0.5), Math.max(0.02, o.r * 0.5), 0, reach + o.r * 0.5, s, 0); else S.push(o.x, o.z, o.hw, o.hd, o.rot, reach, s, 0); };
    forColliders(x0 + CELL / 2, z0 + CELL / 2, CELL / 2, (o) => {
      if (!inside(o)) return;
      if (o.kind === 'c') { if (o.r < 3.2) add(o, Math.min(2.4, 0.4 + o.r * 3.6), 0.4 + Math.min(0.24, o.r * 0.7)); }
      else if (o.hw < 14 && o.hd < 14) add(o, 0.7, Math.min(o.hw, o.hd) < 0.2 ? 0.4 : 0.55);
    });
    for (const o of surfaces) if (o.kind !== 'arch' && !o.bridge && inside(o) && (o.r ?? Math.max(o.hw, o.hd)) < 14) { const h = o.top - heightAt(o.x, o.z); if (h > 0.08 && h < 2.2) add(o.kind === 'c' ? { ...o, kind: 'b', hw: o.r * 0.75, hd: o.r * 0.75, rot: 0.4 } : o, 0.6, 0.45); }
    for (const [x, z, r, s] of low.get(key(i, j)) ?? []) S.push(x, z, r * 0.5, r * 0.5, 0, 0.4 + r, s, 0);
    // the ruts: a line either side of the middle of each road, coming and going a little along its length
    const rut = (ax, az, bx, bz, half, s) => {
      const l = Math.hypot(bx - ax, bz - az); if (l < 0.01) return;
      const nx = -(bz - az) / l, nz = (bx - ax) / l;
      // (each end worked out from where it is, so the pieces meet; the wheels have wandered a hand's width either way)
      const lie = (x, z, sd) => { const o = half * sd + 0.14 * noise2(x * 0.09 + sd * 5, z * 0.09); return [x + nx * o, z + nz * o]; };
      for (const sd of [-1, 1]) {
        const [x0, z0] = lie(ax, az, sd), [x1, z1] = lie(bx, bz, sd), x = (x0 + x1) / 2, z = (z0 + z1) / 2, k = s * (0.62 + 0.38 * noise2(x * 0.13 + sd * 9, z * 0.13)) * smoothstep(0.35, 0.8, dirtMask(x, z));
        if (k > 0.04 && plain(x, z)) L.push(x, z, 0.15, Math.hypot(x1 - x0, z1 - z0) / 2, Math.atan2(x1 - x0, z1 - z0), 0.2, k, 0);
      }
    };
    if (z1 > -700 && z0 < 840 && roadX(z0 + CELL / 2) > x0 - 8 && roadX(z0 + CELL / 2) < x1 + 8) for (let z = z0; z < z1; z += 2) { const a = roadX(z); if (a >= x0 && a < x1) rut(a, z, roadX(z + 2), z + 2, 0.86, 0.5); }
    for (const q of lanes) {
      if (q.w < 2.2 || Math.max(q.ax, q.bx) < x0 || Math.min(q.ax, q.bx) > x1 || Math.max(q.az, q.bz) < z0 || Math.min(q.az, q.bz) > z1) continue;
      const l = Math.hypot(q.bx - q.ax, q.bz - q.az), n = Math.max(1, Math.round(l / 2.5));
      for (let k = 0; k < n; k++) {
        const x = q.ax + ((q.bx - q.ax) * k) / n, z = q.az + ((q.bz - q.az) * k) / n; if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
        rut(x, z, q.ax + ((q.bx - q.ax) * (k + 1)) / n, q.az + ((q.bz - q.az) * (k + 1)) / n, 0.8, 0.46);
      }
    }
    return { S: Float32Array.from(S), L: Float32Array.from(L), n: colliders.length, m: surfaces.length };
  }
  let window_ = '', todo = [];
  function stillThings() {
    const i0 = Math.floor((cx - SIZE / 2 - 3) / CELL), i1 = Math.floor((cx + SIZE / 2 + 3) / CELL), j0 = Math.floor((cz - SIZE / 2 - 3) / CELL), j1 = Math.floor((cz + SIZE / 2 + 3) / CELL);
    const w = `${i0},${i1},${j0},${j1},${colliders.length},${surfaces.length}`;
    if (w !== window_) {
      window_ = w; todo = [];
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = cells.get(key(i, j)); if (!c || c.n !== colliders.length || c.m !== surfaces.length) todo.push([i, j, Math.hypot((i + 0.5) * CELL - cx, (j + 0.5) * CELL - cz)]); }
      todo.sort((a, b) => b[2] - a[2]);
    } else if (!todo.length) return;
    // (a cell or two a frame: they come into the edge of the field, where it's faded out)
    for (let k = laid ? 2 : 99; k > 0 && todo.length; k--) { const [i, j] = todo.pop(); cells.delete(key(i, j)); cells.set(key(i, j), gather(i, j)); }
    laid = 1;
    while (cells.size > 120) cells.delete(cells.keys().next().value);
    for (const [k, part] of [[still, 'S'], [ruts, 'L']]) {
      let n = 0;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = cells.get(key(i, j))?.[part]; if (a && n + a.length <= k.a.length) { k.a.set(a, n); n += a.length; } }
      k.g.instanceCount = n / F; k.buf.clearUpdateRanges(); k.buf.addUpdateRange(0, n); k.buf.needsUpdate = true;
    }
  }

  // ---- what moves ----
  let mn = 0;
  const put = (x, z, hw, hd, rot, reach, s, kind) => {
    if (mn >= moving.max || !(s > 0.01)) return;
    const a = moving.a, o = mn++ * F; a[o] = x; a[o + 1] = z; a[o + 2] = hw; a[o + 3] = hd; a[o + 4] = rot; a[o + 5] = reach; a[o + 6] = s; a[o + 7] = kind;
  };
  const near = (x, z, r = 4) => Math.abs(x - cx) < SIZE / 2 + r && Math.abs(z - cz) < SIZE / 2 + r;
  let first = -1, count = 0; // (the tracks laid this frame)
  const lay = (x0, z0, x1, z1, w, s) => {
    const o = head * F, a = tracks.a; if (first < 0) first = head;
    a[o] = (x0 + x1) / 2; a[o + 1] = (z0 + z1) / 2; a[o + 2] = w; a[o + 3] = Math.hypot(x1 - x0, z1 - z0) / 2; a[o + 4] = Math.atan2(x1 - x0, z1 - z0); a[o + 5] = 0.09; a[o + 6] = s; a[o + 7] = time;
    head = (head + 1) % TRACKS; count++; if (tracks.g.instanceCount < TRACKS) tracks.g.instanceCount = Math.max(tracks.g.instanceCount, head || TRACKS);
  };
  // how deep a wheel marks this ground: soft dirt, sand, wet mud, snow; barely the grass; nothing on a deck, a floor or in water
  let wetK = 0, snowK = 0;
  const give = (x, z, g) => {
    if (g - heightAt(x, z) > 0.06 || riverDist(x, z) < RIVER_HALF + 1 || canalDist(x, z) < CANAL.half + 1) return 0;
    const soft = Math.max(smoothstep(0.25, 0.7, dirtMask(x, z)), desertMask(x, z));
    return Math.max(0.16 + soft * (0.3 + 0.14 * wetK), snowK * 0.62);
  };
  const _e = new THREE.Vector3();
  // root: the thing itself; wheels: its wheels, if it leaves tracks
  function vehicle(root, wheels, isRide = false) {
    const p = root.matrixWorld.elements;
    if (!isRide && !near(p[12], p[14], 6)) return;
    root.updateWorldMatrix(true, false);
    const S = shapeOf(root, wheels), m = root.matrixWorld.elements, L = S.last;
    // (parked: nothing to work out again)
    if (L && L.x === m[12] && L.y === m[13] && L.z === m[14] && L.a === m[8] && L.b === m[4] && L.c === m[6]) { for (const q of L.put) put(...q); return; }
    const out = [], c = _v.copy(S.c).applyMatrix4(root.matrixWorld);
    // its box laid on the ground, whichever way up it is
    const upX = m[4], upY = m[5], upZ = m[6], sx = m[0], sz = m[2], fx = m[8], fz = m[10], lie = Math.hypot(upX, upZ);
    const rot = Math.atan2(fx, fz), low_ = c.y - (Math.abs(m[1]) * S.e.x + Math.abs(upY) * S.e.y + Math.abs(m[9]) * S.e.z), g = groundHeight(c.x, c.z, c.y + 0.5);
    const k = 1 - smoothstep(0.15, 1.3, low_ - g);
    if (k > 0) out.push([c.x, c.z, S.hw * Math.hypot(sx, sz) + lie * S.e.y * 0.5, S.e.z * 0.93 * Math.hypot(fx, fz) + lie * S.e.y * 0.2, rot, S.two ? 0.36 : 0.6, S.deep * k, 1]);
    for (const w of S.wheels) {
      _e.set(w.x, w.y, w.z).applyMatrix4(root.matrixWorld);
      const gy = groundHeight(_e.x, _e.z, _e.y + 0.6), h = _e.y - gy, s = (1 - smoothstep(0.12, 0.5, h)) * Math.max(0, upY * 1.6 - 0.6);
      if (s > 0) out.push([_e.x, _e.z, w.w, w.r * 0.42, rot, S.two ? 0.16 : 0.24, 0.55 * s, 0]);
      if (!w.line) continue;
      if (!w.at || s < 0.5) { w.at = s < 0.5 ? null : [_e.x, _e.z]; continue; }
      const d = Math.hypot(_e.x - w.at[0], _e.z - w.at[1]);
      const along = Math.abs((_e.x - w.at[0]) * fx + (_e.z - w.at[1]) * fz);
      // (moved elsewhere, or turned round where it stood: no wheel rolled there)
      if (d > 4 || (d > STEP && along < d * 0.8 * Math.hypot(fx, fz))) { w.at[0] = _e.x; w.at[1] = _e.z; } else if (d > STEP) { const t = give(_e.x, _e.z, gy); if (t > 0) lay(w.at[0], w.at[1], _e.x, _e.z, w.w * 0.9, S.two ? t * 0.8 : t); w.at[0] = _e.x; w.at[1] = _e.z; }
    }
    S.last = { x: m[12], y: m[13], z: m[14], a: m[8], b: m[4], c: m[6], put: out };
    for (const q of out) put(...q);
  }
  // something on its feet
  const feet = (x, z, r = 0.2, s = 0.42) => { if (near(x, z, 1)) put(x, z, r * 0.4, r * 0.4, 0, r * 2.1, s, 0); };

  const at = CONTACT.uContactAt.value, black = new THREE.Color(0), was = new THREE.Color();
  return {
    vehicle, feet, SIZE, target, tracks: () => head,
    // (eye: the camera; dir: the way it looks, flat) — then the vehicles and people, then draw()
    begin(eye, dir, t, wet, snow) {
      const px = SIZE / N; time = t; wetK = wet; snowK = snow;
      cx = Math.round((eye.x + dir.x * AHEAD) / px) * px; cz = Math.round((eye.z + dir.z * AHEAD) / px) * px;
      mn = 0; first = -1; count = 0;
      stillThings();
    },
    draw(k = 1) {
      moving.g.instanceCount = mn; moving.buf.clearUpdateRanges(); moving.buf.addUpdateRange(0, mn * F); moving.buf.needsUpdate = true;
      if (count) {
        tracks.buf.clearUpdateRanges();
        const n = Math.min(count, TRACKS - first); tracks.buf.addUpdateRange(first * F, n * F); if (n < count) tracks.buf.addUpdateRange(0, (count - n) * F);
        tracks.buf.needsUpdate = true;
      }
      at[0] = cx; at[1] = cz; at[2] = 1 / SIZE; at[3] = k;
      uAt.value.set(cx, cz, 1 / SIZE, k); uTime.value = time; uHead.value = (head + TRACKS - 1) % TRACKS;
      const rt = renderer.getRenderTarget(), al = renderer.getClearAlpha(); renderer.getClearColor(was);
      renderer.setRenderTarget(target); renderer.setClearColor(black, 0); renderer.clear(true, false, false);
      const auto = renderer.autoClear; renderer.autoClear = false;
      renderer.render(scene, cam);
      renderer.autoClear = auto; renderer.setClearColor(was, al); renderer.setRenderTarget(rt);
    },
  };
}
