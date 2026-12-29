// Villagers going about their chores, and two village dogs. All procedural rigs and animation.
import * as THREE from 'three';
import {
  layout, roadX, pathZ, groundHeight, heightAt, resolveCollisions, localToWorld, SQUARE, FOOT, EH, GHAT, TEA, MARKET, CRICKET, NV, BRIDGES, EAST_BENDS, RV, BV, TV, MH, NE, PG, riverX, RIVER_HALF, WATER_Y, WATER, SHRINE_ROAD, HILLTOP, squareCrossings
} from './world.js';
import { Moped } from './bicycle.js';
import { Scooter, VillageBus, Jeep, TrafficCar, RowBoat, poseRower, PoliceJeep, makeTractor, consolidateFlat } from './vehicles.js';
import { Bicycle, poseRider } from './bicycle.js';
import { sheet, rod, bar, pipe } from './bodywork.js';
import { makeCow, makeHorse } from './animals.js';
import { lathe as lathe0, limb as limb0, limbZ, ellipsoid as ellipsoid0 } from './shapes.js';
import { Dog, consolidate } from './animals.js';
import { figure, kindOf, paletteOf, traits, makeJoints, INVERSE, SLOTS } from './figure.js';
import { Gear } from './gear.js';
import { wheelRig, groundPose, settleWheels } from './suspension.js';
import { addTinyCull, dropTinyCull } from './perf.js';
import { addSurfaceGrain } from './realism.js';

// A material is shared by everyone who looks the same (nothing changes a person's materials once they're made):
// a few hundred instead of ~15,000, far less memory, and the renderer draws one person after another without
// switching between them
const MATS = new Map();
// Every person is built from the same few dozen shapes (a thigh, a sleeve, an eyelid…), and ~1,600 people are
// built at load: each shape is made once for its sizes and handed out as a copy after that (a plain copy of
// the arrays, far quicker than making it again). Copies, so a caller can still bend or move its own.
const SHAPES = new Map();
let _hid = 0;
const _hids = new WeakMap();
const shapeKey = (k, v) => (v && typeof v === 'object' && v.surf ? 'H' + (_hids.get(v) ?? (_hids.set(v, ++_hid), _hid)) : v);
const memoShape = (tag, fn) => (...a) => {
  const key = tag + JSON.stringify(a, shapeKey);
  let g = SHAPES.get(key);
  if (!g) { if (SHAPES.size > 4000) SHAPES.clear(); SHAPES.set(key, (g = fn(...a))); }
  const c = new THREE.BufferGeometry().copy(g);
  if (g.parameters) { c.parameters = g.parameters; c.type = g.type; } // (fixSeam reads a lathe's or sphere's parameters)
  return c;
};
// (drop them once the world is built: anyone made later just makes their shapes afresh)
export const dropShapeCache = () => { SHAPES.clear(); };
const lathe = memoShape('la', lathe0), limb = memoShape('li', limb0), ellipsoid = memoShape('el', ellipsoid0);
const sphereGeo = memoShape('sp', (...a) => new THREE.SphereGeometry(...a)), torusGeo = memoShape('to', (...a) => new THREE.TorusGeometry(...a));
const hex = (c) => (typeof c === 'string' ? c.toLowerCase() : '#' + new THREE.Color(c).getHexString());
function sharedMat(tag, Kind, p) {
  const key = tag + JSON.stringify(p);
  let m = MATS.get(key);
  if (!m) MATS.set(key, (m = new Kind(p)));
  return m;
}
const mat = (c, r = 0.85) => sharedMat('std', THREE.MeshStandardMaterial, { color: hex(c), roughness: r });
function part(geo, m, parent, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  parent.add(o);
  return o;
}
const cyl = memoShape('cy', (a, b, h, s = 10) => new THREE.CylinderGeometry(a, b, h, s));
const ss = (x) => x * x * (3 - 2 * x);
const _fallAxis = new THREE.Vector3();
const damp = (dt, r) => 1 - Math.exp(-dt * r);
// a vehicle in the traffic on its wheels: posed to the ground under all of them (see suspension.js), the body
// easing over the slope and every tyre on the earth. false if it has no rig (two-wheelers, carts).
const _tp = { y: 0, pitch: 0, roll: 0 };
function onWheels(t, x, z, yaw, dt) {
  if (t.rig === undefined) t.rig = t.veh?.wheels ? wheelRig(t.holder, t.veh.wheels) : null;
  const rig = t.rig;
  if (!rig) return false;
  groundPose(rig, x, z, yaw, (gx, gz) => groundHeight(gx, gz), _tp);
  // (just back in view, or never placed: straight there)
  if (t.wy === undefined || Math.abs(t.wy - _tp.y) > 2) { t.wy = _tp.y; t.pitch = _tp.pitch; t.roll = _tp.roll; }
  t.wy += (_tp.y - t.wy) * damp(dt, 10);
  t.pitch = (t.pitch ?? 0) + (_tp.pitch - (t.pitch ?? 0)) * damp(dt, 6);
  t.roll = (t.roll ?? 0) + (_tp.roll - (t.roll ?? 0)) * damp(dt, 6);
  t.wy += settleWheels(rig, t.wy, t.pitch, t.roll);
  t.holder.position.set(x, t.wy, z);
  t.holder.rotation.set(t.pitch, yaw, t.roll, 'YXZ');
  return true;
}

// ---------------- human rig ----------------
// What a body looks like is made in figure.js; this is the material it's drawn with, the kinds made so far, and the
// joints that wear them.
const SKIN_CACHE = new Map(); // each kind's shape: { hi, lo } (lo: the coarser one, for further off)
const _id4 = new THREE.Matrix4();
function palMaterial(pal) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPal = { value: pal };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aS;\nattribute vec4 aT;\nuniform vec4 uPal[${SLOTS * 2}];\nvarying vec4 vPal;\nvarying vec4 vTrim;\nvarying vec4 vTint;\nvarying vec2 vEdge;\nvarying vec3 vP;\nvarying vec3 vN0;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nint sl = int(aS.x * 255.0 + 0.5) * 2;\nvPal = uPal[sl]; vTrim = uPal[sl + 1];\nvTint = vec4(aT.rgb * 1.25, 1.0); vEdge = aS.yw; vP = position; vN0 = normal;');
    // Each point's colour from the palette, times the skin's tint (lips, cheeks, round the eyes…) and the shade of
    // its folds. What it's made of (skin, hair or cloth) rides on its roughness. Skin is lit as skin: light wraps a
    // little way round past where it falls off — redder the further it goes, as it does through the flesh — so faces
    // and arms are soft and warm at the edge of the shadow; a faint warm glow at the rim. Hair has its strands, and
    // a band of light across them. Cloth has a weave, small soft creases, its border and whatever is printed on it.
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vPal; varying vec4 vTrim; varying vec4 vTint; varying vec2 vEdge; varying vec3 vP; varying vec3 vN0;
float pH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float pN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pH(i), pH(i + vec3(1,0,0)), f.x), mix(pH(i + vec3(0,1,0)), pH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pH(i + vec3(0,0,1)), pH(i + vec3(1,0,1)), f.x), mix(pH(i + vec3(0,1,1)), pH(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 pBump(vec3 n, vec3 vp, float h) { vec3 sx = dFdx(vp), sy = dFdy(vp), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * n - g); }
float skinK, hairK, clothK, pBumpH;`)
      .replace('#include <color_fragment>', `
float kind = vPal.w < 0.0 ? 0.0 : floor(vPal.w * 0.5 + 0.01);
skinK = kind == 1.0 ? 1.0 : 0.0; hairK = kind == 2.0 ? 1.0 : 0.0; clothK = kind == 3.0 ? 1.0 : 0.0; pBumpH = 0.0;
float near = 1.0 - smoothstep(5.0, 16.0, length(vViewPosition));
vec3 col = vPal.rgb;
if (clothK > 0.5) {
  float pat = floor(vTrim.w), wide = fract(vTrim.w), e = vEdge.x;
  vec3 an = abs(vN0); float across = an.x > an.z ? vP.z : vP.x;
  if (pat == 2.0) { vec2 g = abs(fract(vec2(across, vP.y) * 17.0) - 0.5) * 2.0; col = mix(col, vTrim.rgb, (smoothstep(0.62, 0.72, g.x) + smoothstep(0.62, 0.72, g.y)) * 0.42); }
  else if (pat == 3.0) col = mix(col, vTrim.rgb, smoothstep(0.62, 0.74, abs(fract(across * 24.0) - 0.5) * 2.0) * 0.75);
  else if (pat == 4.0) { vec2 q = vec2(across, vP.y) * 15.0; q.x += 0.5 * mod(floor(q.y), 2.0); vec2 f = fract(q) - 0.5; col = mix(col, vTrim.rgb, smoothstep(0.17, 0.12, length(f * vec2(1.25, 0.85))) * (0.35 + 0.65 * near)); }
  if (wide > 0.0) { float w = smoothstep(wide + 0.012, wide, e); col = mix(col, vTrim.rgb, w * (1.0 - 0.5 * smoothstep(0.3, 0.2, abs(e / wide - 0.72) * 4.0) * step(0.1, wide))); col = mix(col, vTrim.rgb, step(0.1, wide) * smoothstep(0.012, 0.006, abs(e - wide * 1.28))); }
  float cr = pN(vec3(vP.x * 9.0, vP.y * 6.0, vP.z * 9.0) + 3.0) * 0.6 + pN(vP * vec3(26.0, 15.0, 26.0)) * 0.4, wv = sin(across * 1900.0) * sin(vP.y * 1900.0);
  pBumpH = cr * 0.009 * near; col *= 0.93 + 0.14 * cr + 0.035 * wv * (1.0 - smoothstep(1.5, 4.0, length(vViewPosition)));
} else if (hairK > 0.5) {
  float az = atan(vP.x, vP.z), st = pN(vec3(az * 26.0 + vP.y * 5.0, vP.y * 4.0, 1.0)) * 0.55 + pN(vec3(az * 62.0 - vP.y * 8.0, vP.y * 6.0, 5.0)) * 0.45;
  col *= 0.78 + 0.48 * st * mix(0.8, 1.0, near); pBumpH = st * 0.0014 * near;
} else if (skinK > 0.5) { float m = pN(vP * 38.0); col *= vec3(1.0) + vec3(0.035, 0.05, 0.05) * (m - 0.5) * 1.6; pBumpH = pN(vP * 420.0) * 0.00022 * (1.0 - smoothstep(1.0, 3.0, length(vViewPosition))); }
diffuseColor.rgb = col * vTint.rgb * (0.3 + 0.7 * vEdge.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPal.w < 0.0 ? 0.1 : vPal.w - 2.0 * kind;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (pBumpH > 0.0) normal = pBump(normal, -vViewPosition, pBumpH);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vPal.w < 0.0) totalEmissiveRadiance += vec3(0.6);')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Person( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float nl = dot( geometryNormal, directLight.direction );
  vec3 w = mix( vec3( 0.18 ), vec3( 0.5, 0.26, 0.18 ), skinK );
  vec3 wrapped = clamp( ( vec3( nl ) + w ) / ( 1.0 + w ), 0.0, 1.0 );
  reflectedLight.directDiffuse += max( wrapped - max( nl, 0.0 ), 0.0 ) * directLight.color * BRDF_Lambert( material.diffuseColor ) * mix( 0.6, 0.65, skinK );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Person`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ float rim = pow( 1.0 - clamp( dot( normal, geometryViewDir ), 0.0, 1.0 ), 3.0 );
  reflectedLight.indirectDiffuse *= 1.0 + 0.22 * skinK; reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * mix( vec3( 0.2 ), vec3( 0.26, 0.15, 0.11 ), skinK ); }`);
  };
  m.customProgramCacheKey = () => 'person-pal3';
  return m;
}
function kindFor(o) {
  const sig = kindOf(o);
  let C = SKIN_CACHE.get(sig);
  if (!C) SKIN_CACHE.set(sig, (C = { hi: figure(o), lo: figure(o, true) }));
  return C;
}
// (people dressed alike share one look: a kind, and their colours)
const LOOKS = new Map();
function lookOf(o) {
  const key = JSON.stringify([kindOf(o), o.top, o.bottom, o.skin, o.hair, o.turban, o.vest, o.hijab, o.eyes]);
  let L = LOOKS.get(key);
  if (!L) LOOKS.set(key, (L = { C: kindFor(o), pal: paletteOf(o) }));
  return L;
}
// The boy's own rig: the same body, but his head is a mesh of its own, on its joint, so it can be hidden for the
// views from his own eyes.
export function buildHuman(o) {
  const k = o.k ?? 1, root = new THREE.Group(), J = makeJoints(), m = palMaterial(paletteOf(o)), skel = new THREE.Skeleton(J.bones, INVERSE);
  J.body.scale.setScalar(k); J.head.scale.setScalar(o.headScale ?? 1);
  J.arms.forEach((a, i) => { a.shoulder.position.x = (i ? 1 : -1) * 0.163; }); // (a boy's shoulders)
  root.add(J.body);
  for (const [part, on] of [['body', root], ['head', J.head]]) {
    const mesh = new THREE.SkinnedMesh(figure(o, false, part), m);
    mesh.bind(skel, _id4); mesh.castShadow = true; mesh.userData.keep = true;
    mesh.frustumCulled = false; // (he's always in sight, or nearly)
    mesh.boundingSphere = mesh.geometry.boundingSphere; mesh.boundingBox = mesh.geometry.boundingBox;
    on.add(mesh);
  }
  return { root, body: J.body, torso: J.torso, head: J.head, legs: J.legs, arms: J.arms, lids: J.lids, hipY: 0.9 * k, k, skirt: null };
}
// Every kind's shared bodies on plain meshes, for the pass that hands static geometry to the GPU (uploadStatic
// in perf.js): most kinds have nobody near the boy at first, and would otherwise keep their arrays here and be
// sent the moment one of them comes into view.
export function kindMeshes() {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial();
  for (const C of SKIN_CACHE.values()) for (const k of ['hi', 'lo']) g.add(new THREE.Mesh(C[k], m));
  g.visible = false;
  return g;
}

// ---- bodies ----
// A body is the joints and one skinned mesh with its palette. They're all alike until they're dressed, so a body
// given back when someone is left behind is worn by the next one to come into reach: its skeleton's texture and its
// material stay on the GPU and nothing is made afresh.
const SHARED_DOT = new THREE.BufferGeometry(); // (what a spare body's mesh holds)
const POOL = [], POOL_MAX = 120;
const _sc = new THREE.Matrix4();
class Body {
  constructor() {
    Object.assign(this, makeJoints());
    this.body.userData.person = true; // (the tiny-mesh culling of whatever they're riding in leaves them to their own: see perf.js)
    this.skirt = null;
    this.pal = new Float32Array(SLOTS * 8);
    this.skel = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    const m = this.mesh = new THREE.SkinnedMesh(SHARED_DOT, palMaterial(this.pal));
    m.bind(this.skel, _id4);
    m.boundingSphere = new THREE.Sphere(); // (set, so it's never worked out afresh from the skinned vertices)
    this.meshes = [m];
    this.own = new Set(this.bones);
  }
  wear(L, P) {
    const { C, pal } = L, m = this.mesh, child = (P.opts.k ?? 1) < 0.8;
    this.pal.set(pal);
    this.C = C; this.far = null;
    m.geometry = C.hi; m.boundingSphere.copy(C.hi.boundingSphere); m.castShadow = !P.noShadow;
    // standing straight, as built; then their own size and face: a broader or finer nose, longer or shorter, a
    // wider or narrower jaw, a longer chin
    for (const b of this.bones) b.rotation.set(0, 0, 0, 'XYZ');
    this.body.position.set(0, 0, 0); this.body.scale.setScalar(P.k);
    this.torso.scale.set(1, 1, 1);
    const f = (k) => faceNo(P.face, k);
    this.noseB.scale.set(1 + 0.13 * f(1), 1 + 0.07 * f(2), 1 + 0.12 * f(3));
    this.jawB.scale.set(1 + 0.065 * f(4), 1 + 0.06 * f(5), 1 + 0.03 * f(6));
    this.head.scale.setScalar(P.opts.headScale ?? 1); this.head.scale.x *= 1 + 0.03 * f(7);
    // and their own build, slight or stout: each part made thicker or thinner about its own bone (in the skeleton's
    // resting place, so the joints themselves, and everything that depends on them, stay where they are)
    const stout = f(8), wide = 1 + 0.045 * stout + (child ? -0.07 : 0), deep = 1 + 0.06 * stout, limb = 1 + 0.075 * stout + (child ? -0.13 : 0);
    this.arms.forEach((a, i) => { a.shoulder.position.x = (i ? 1 : -1) * 0.178 * (child ? 0.9 : P.female ? 0.93 : 1 + 0.02 * stout); }); // (narrower across the shoulders)
    this.belly.scale.set(1 + 0.05 * Math.max(0, stout), 1, child ? 1.08 : 1 + 0.42 * Math.max(0, stout) + (P.old && !P.female ? 0.12 : 0));
    for (let i = 0; i < 17; i++) {
      const [x, y, z] = i < 2 || i === 16 ? [wide, 1, deep] : i === 3 || i === 5 || i === 4 || i === 6 || i === 7 || i === 8 || i === 10 || i === 11 ? [limb, 1, limb] : [1, 1, 1];
      this.skel.boneInverses[i].multiplyMatrices(_sc.makeScale(x, y, z), INVERSE[i]);
    }
  }
  // a good way off, drawn without the small things (eyelids, toes) and more coarsely
  lod(d2) {
    const far = this.far ? d2 > 400 : d2 > 576;
    if (far === this.far) return;
    this.far = far; this.mesh.geometry = far ? this.C.lo : this.C.hi;
  }
  dispose() { this.skel.dispose(); this.mesh.material.dispose(); }
}
// a person's own numbers, −1 … 1, always the same for the same face
const faceNo = (face, k) => (((Math.sin(face * 9301 + k * 4971) * 43758.5453) % 1 + 1) % 1) * 2 - 1;
// Whatever hangs on a body that was made after the world's materials were given their grain (and had the
// shadows of the tiniest pieces turned off) gets the same treatment when it's first put on.
let late = null;
export function peopleSettled(grained) {
  late = { grained, seen: new WeakSet() };
  for (const p of PRESENT) addTinyCull(p.root, p._b.body);
}
function grain(o) {
  if (!late || late.seen.has(o)) return;
  late.seen.add(o);
  if (late.grained) addSurfaceGrain(o);
  o.traverse((m) => { if (!m.isMesh || !m.castShadow) return; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); if (m.geometry.boundingSphere.radius < 0.05) m.castShadow = false; });
}

// every person in the world, for collisions
export const ALL_PEOPLE = [];
// ---------------- props ----------------
const PM = {
  wood: mat('#6a4a30'), woodDark: mat('#3e2b1d'), metal: mat('#7d8288', 0.4), straw: mat('#c9a95e', 1),
  clay: mat('#a6512e', 0.8), cloth: mat('#d9d1c0'), alu: new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.8, roughness: 0.3 }),
  chai: mat('#b07a4a', 0.3),
};
function matka(s = 1) {
  const prof = [[0, 0], [0.12, 0.01], [0.2, 0.08], [0.24, 0.2], [0.22, 0.32], [0.14, 0.4], [0.1, 0.43], [0.115, 0.47], [0.1, 0.48]].map(([x, y]) => [x * s, y * s]);
  const m = new THREE.Mesh(lathe(prof, 18), PM.clay);
  m.castShadow = true;
  return m;
}
const kulhad = (g, y) => {
  part(lathe([[0.0, 0], [0.024, 0.0], [0.032, 0.045], [0.034, 0.07]], 12), PM.clay, g, 0, y, 0.02);
  part(new THREE.CircleGeometry(0.03, 12).rotateX(-Math.PI / 2), PM.chai, g, 0, y + 0.058, 0.02);
};
// (each made once, and handed out as copies that share its shapes)
const PROPS = new Map();
function makeProp(kind) {
  if (!PROPS.has(kind)) PROPS.set(kind, makeProp0(kind));
  return PROPS.get(kind).clone();
}
function makeProp0(kind) {
  const g = new THREE.Group();
  if (kind === 'hoe') {
    part(cyl(0.02, 0.022, 1.3, 8), PM.wood, g, 0, -0.5, 0);
    part(new THREE.BoxGeometry(0.2, 0.03, 0.22), PM.metal, g, 0, -1.13, 0.09);
  } else if (kind === 'axe') {
    part(cyl(0.02, 0.022, 0.85, 8), PM.wood, g, 0, -0.32, 0);
    part(new THREE.BoxGeometry(0.03, 0.14, 0.2), PM.metal, g, 0, -0.68, 0.08);
  } else if (kind === 'broom') {
    part(cyl(0.025, 0.08, 0.6, 10), PM.straw, g, 0, -0.32, 0);
  } else if (kind === 'stick') {
    part(cyl(0.018, 0.022, 1.7, 6), PM.woodDark, g, 0, -0.25, 0.05);
  } else if (kind === 'pot') {
    const m = matka(0.7);
    m.position.y = -0.36;
    g.add(m);
  } else if (kind === 'potHead') {
    const m = matka(0.85);
    m.position.y = 0.11;
    g.add(m);
  } else if (kind === 'hay') {
    part(sphereGeo(0.45, 12, 8).scale(1.1, 0.45, 0.7), PM.straw, g, 0, 0.18, 0);
  } else if (kind === 'bundle') {
    part(sphereGeo(0.22, 12, 8).scale(1, 0.6, 1), PM.cloth, g, 0, 0.12, 0);
  } else if (kind === 'clothes') {
    part(new THREE.BoxGeometry(0.35, 0.03, 0.25), mat('#b8322b'), g, 0, -0.06, 0.05);
  } else if (kind === 'kettle') {
    // held by the handle, hangs upright; spout forward
    part(lathe([[0.0, 0], [0.085, 0.0], [0.1, 0.05], [0.092, 0.12], [0.05, 0.16], [0.025, 0.17]], 16), PM.alu, g, 0, -0.26, 0);
    part(limbZ(0.018, 0.01, 0.13, 8), PM.alu, g, 0, -0.2, 0.07).rotation.x = -0.7;
    part(torusGeo(0.06, 0.008, 5, 12, Math.PI), PM.woodDark, g, 0, -0.1, 0).rotation.y = Math.PI / 2;
    g.userData.upright = 0;
  } else if (kind === 'cup' || kind === 'cupL') {
    kulhad(g, -0.07);
    g.userData.upright = 0;
  } else if (kind === 'can') {
    const green = mat('#3f7a4a', 0.5);
    part(lathe([[0, 0], [0.09, 0], [0.1, 0.05], [0.09, 0.2], [0.0, 0.21]], 14), green, g, 0, -0.32, 0.04);
    part(limbZ(0.015, 0.01, 0.25, 6), green, g, 0, -0.22, 0.12).rotation.x = -0.6;
    part(torusGeo(0.07, 0.01, 5, 12, Math.PI), green, g, 0, -0.12, 0.04).rotation.y = Math.PI / 2;
    g.userData.upright = 0;
  } else if (kind === 'rod') {
    // a long bamboo rod held out over the water, its line hanging down to a float
    const rodG = new THREE.Group();
    rodG.rotation.x = -1.0;
    g.add(rodG);
    part(cyl(0.012, 0.02, 3.2, 6).translate(0, -1.5, 0), mat('#b89a5a', 0.6), rodG, 0, 0, 0.1);
    const line = part(cyl(0.003, 0.003, 2.6, 3).translate(0, -1.3, 0), mat('#e8e4d8', 0.5), rodG, 0, -3.05, 0.1);
    line.rotation.x = 1.0;
    part(sphereGeo(0.03, 6, 4), mat('#d8402a', 0.5), line, 0, -2.6, 0);
    g.userData.upright = 0;
  } else if (kind === 'ladle') {
    part(cyl(0.008, 0.008, 0.45, 5), PM.alu, g, 0, -0.2, 0.02);
    part(sphereGeo(0.035, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), PM.alu, g, 0, -0.42, 0.02);
  }
  return g;
}
const LEFT_PROPS = new Set(['cupL']);

// ---------------- animated person ----------------
const POSE_KEYS = ['hip0', 'hip1', 'knee0', 'knee1', 'sh0', 'sh1', 'shz0', 'shz1', 'el0', 'el1', 'torsoX', 'torsoY', 'headX', 'headY', 'bodyY'];
const _pose = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));

// where the camera is (set each frame by the game): people far from it animate at a lower rate
export const EYE = { x: 0, z: 0 };
// Someone in the world. There are well over a thousand, all over the map, and only the few within a few hundred
// metres are ever seen — so what's always there is only the light part: who they are, where they stand (root, an
// empty group their owner moves about as it likes), what they're doing, what they hold. The body itself is put on
// when they come near and handed back when they're left behind (updateFolk, below). Owners needn't care: asking
// for a joint (body, torso, head, arms, legs) gives them one at any time, with the body made for it if need be,
// and anything they hang on a joint is kept with the person and hung there again with the next body.
export class Person {
  constructor(opts) {
    this.opts = opts; // (kept: a friend who joins the boy is made afresh from the same look)
    this.root = new THREE.Group();
    this.face = opts.faceSeed ?? Math.random();
    this.k = (opts.k ?? 1) * (1 + 0.026 * faceNo(this.face, 9)); this.hipY = 0.9 * this.k; // (no two quite the same height)
    this.old = traits(opts).type.startsWith('old');
    if (!SKIN_CACHE.has(kindOf(opts))) kindFor(opts); // (the first of a kind: its shape made now, not when one walks into view)
    this._b = null; // the body, when they have one
    this.hung = null; // what their owner hung on their joints, while they have none
    ALL_PEOPLE.push(this);
    this.female = opts.dress === 'saree';
    this.phase = 0;
    this.walkB = 0;
    this.t = Math.random() * 20;
    this.cur = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));
    this.props = {};
    this.seatH = 0.55;
    this.gear = new Gear(this);
    this.gearB = 0;
    this.lift = 0;
  }
  get absent() { return this._b === null; }
  get body() { return (this._b ?? this.wake()).body; }
  get torso() { return (this._b ?? this.wake()).torso; }
  get head() { return (this._b ?? this.wake()).head; }
  get arms() { return (this._b ?? this.wake()).arms; }
  get legs() { return (this._b ?? this.wake()).legs; }
  // the body put on, just as it would be had it been there all along
  wake() {
    if (this._b) return this._b;
    const b = POOL.pop() ?? new Body();
    b.wear((this.look ??= lookOf(this.opts)), this);
    this._b = b; this._hidT = 0;
    PRESENT.push(this); FOLK.woken++;
    if (this.pose0) { // (how they were when it was taken off)
      const q = this.pose0;
      b.body.position.set(q[0], q[1], q[2]);
      for (let i = 0; i < 13; i++) b.bones[i].rotation.set(q[3 + i * 3], q[4 + i * 3], q[5 + i * 3]);
    }
    if (this.hung) { for (const [i, o] of this.hung) { b.bones[i].add(o); grain(o); } this.hung = null; }
    for (const [kind, p] of Object.entries(this.props)) if (p.visible) { this.props[kind] = null; this.prop(kind, true); }
    this.root.add(b.body, ...b.meshes);
    this.gear.wake();
    if (this._did) {
      // they've been up to something since: straight into it
      const [speed, action] = this._did;
      this._did = null; this._snap = true;
      this.update(1e-4, speed, action);
      this._snap = false;
    }
    // (whoever was left out of the last frame had their world matrix switched off, see main.js: on again, or the
    // body would be placed by wherever they were when it was last worked out)
    this.root.matrixWorldAutoUpdate = true;
    if (late) addTinyCull(this.root, b.body); // (at load, all at once: peopleSettled)
    return b;
  }
  // and handed back
  sleep() {
    const b = this._b;
    if (!b) return;
    dropTinyCull(this.root);
    if (this.dodgeV) { // (stepped aside: back to where their owner has them)
      const d = this.dodgeV, r = this.root.position;
      if (d.lx !== undefined && r.x === d.lx && r.z === d.lz) { r.x -= d.pox; r.z -= d.poz; }
      this.dodgeV = null; b.body.rotation.y = 0;
    }
    const q = (this.pose0 ??= new Float32Array(42));
    b.body.position.toArray(q, 0);
    for (let i = 0; i < 13; i++) { const r = b.bones[i].rotation; q[3 + i * 3] = r.x; q[4 + i * 3] = r.y; q[5 + i * 3] = r.z; }
    for (const [kind, p] of Object.entries(this.props)) if (p.parent) { p.parent.remove(p); this.props[kind] = { visible: p.visible }; }
    for (let i = 0; i < b.bones.length; i++) {
      const c = b.bones[i].children;
      for (let j = c.length - 1; j >= 0; j--) if (!b.own.has(c[j])) { (this.hung ??= []).unshift([i, c[j]]); b.bones[i].remove(c[j]); }
    }
    this.gear.sleep();
    this.root.remove(b.body, ...b.meshes);
    this._b = null;
    const i = PRESENT.indexOf(this); PRESENT[i] = PRESENT[PRESENT.length - 1]; PRESENT.pop();
    if (POOL.length < POOL_MAX) POOL.push(b); else b.dispose();
  }
  // gone for good
  dispose() {
    this.sleep();
    this.root.removeFromParent();
    const i = ALL_PEOPLE.indexOf(this); if (i >= 0) ALL_PEOPLE.splice(i, 1);
  }
  prop(kind, on) {
    if (on && !this.props[kind]?.parent) {
      if (!this._b) this.props[kind] = { visible: true }; // (made when there's a hand to put it in)
      else {
        const p = makeProp(kind);
        grain(p);
        (kind === 'potHead' || kind === 'hay' || kind === 'bundle' ? this.head : this.arms[LEFT_PROPS.has(kind) ? 0 : 1].hand).add(p);
        this.props[kind] = p;
      }
    }
    if (this.props[kind]) this.props[kind].visible = on;
  }
  showOnly(kinds) {
    for (const k of Object.keys(this.props)) if (!kinds.includes(k)) this.props[k].visible = false;
    for (const k of kinds) this.prop(k, true);
  }
  setGear(mode) {
    if (mode !== this.gear.mode) this.gear.set(mode);
  }

  // knocked over (hit by something): tip over away from the hit, lie there a few seconds, get back up
  knockDown(dx, dz, power = 1) {
    if (this.fallT > 0) return false;
    const l = Math.hypot(dx, dz) || 1;
    this.fallT = 0.001;
    this.fallA = Math.atan2(dx / l, dz / l);
    this.fallSlide = { x: (dx / l) * (0.8 + Math.min(1.5, power) * 1.6), z: (dz / l) * (0.8 + Math.min(1.5, power) * 1.6) };
    this.fallPos = this.root.position.clone();
    return true;
  }
  fallStep(dt) {
    this.fallT += dt;
    const t = this.fallT, DOWN = 0.38, LIE = 3.2, UP = 1.2;
    let f;
    if (t < DOWN) f = ss(t / DOWN);
    else if (t < DOWN + LIE) f = 1;
    else if (t < DOWN + LIE + UP) f = 1 - ss((t - DOWN - LIE) / UP);
    else { this.fallT = 0; this.body.quaternion.identity(); this.body.position.y = 0; return; }
    // stays where it fell, whatever its owner tries to do with it meanwhile
    if (t < DOWN + 0.35) { const k = 1 - t / (DOWN + 0.35); this.fallPos.x += this.fallSlide.x * k * dt; this.fallPos.z += this.fallSlide.z * k * dt; }
    this.root.position.x = this.fallPos.x; this.root.position.z = this.fallPos.z;
    const a = this.fallA - this.root.rotation.y;
    this.body.quaternion.setFromAxisAngle(_fallAxis.set(Math.cos(a), 0, -Math.sin(a)), f * 1.42);
    this.body.position.y = f * 0.11 * this.k;
    // arms flung out, legs bent, the head lolling; a little struggle as they get up
    const wob = t > DOWN + LIE - 0.6 ? Math.sin(t * 9) * 0.15 : 0;
    this.arms.forEach((A, i) => { const sd = i ? 1 : -1; A.shoulder.rotation.set(-0.9 * f + wob, 0, sd * 1.1 * f); A.elbow.rotation.set(-0.5 * f, 0, 0); });
    this.legs.forEach((Lg, i) => { Lg.hip.rotation.set(-0.25 * f - (i ? 0.3 : 0) * f, 0, (i ? 0.12 : -0.12) * f); Lg.knee.rotation.set(0.5 * f + (i ? 0.4 : 0) * f, 0, 0); });
    this.head.rotation.set(-0.35 * f, 0.4 * f, 0);
  }
  // step aside by (dx, dz) metres for `hold` seconds, then walk back (the owner keeps setting the root's
  // position; the offset rides on top of it). They really walk it: turning toward where they're stepping, at a
  // brisk walk with their legs going, easing to a stop, waiting, then strolling back. A second honk while
  // they're at it just keeps them out of the way a little longer — they carry on from where they are.
  dodge(dx, dz, hold = 3.5) {
    const d = this.dodgeV;
    if (d) { d.tx = dx; d.tz = dz; d.hold = Math.max(hold, d.phase === 'hold' ? d.hold - d.t : 0); d.t = 0; d.phase = 'go'; return; }
    this.dodgeV = { tx: dx, tz: dz, ox: 0, oz: 0, vx: 0, vz: 0, hold, t: 0, phase: 'go', turn: 0 };
  }
  update(dt, speed, action) {
    // gone off with the boy as his friend (a copy of them walks with him): whoever owned them carries on, unseen
    if (this.gone) { this.root.visible = false; return; }
    // nobody near enough to see them: no pose to work out, only the time (and what they're at, for when they're seen)
    if (!this._b) {
      this.t += dt; this.phase += (speed * dt * (this.female ? 5.8 : 5.0)) / this.k;
      if (this.fallT > 0) { this.fallT += dt; if (this.fallT > 4.78) this.fallT = 0; }
      if (this._did) { this._did[0] = speed; this._did[1] = action; } else this._did = [speed, action];
      return;
    }
    // far away, the pose needn't change every frame: every 2nd frame past 90 m, every 4th past 180 m (with the
    // time saved up, so they don't slow down)
    if (!(this.fallT > 0) && !this.dodgeV && !this._snap) {
      const e = this.root.matrixWorld.elements, dx = e[12] - EYE.x, dz = e[14] - EYE.z, d2 = dx * dx + dz * dz;
      const every = d2 > 32400 ? 4 : d2 > 8100 ? 2 : 1;
      if (every > 1) {
        this._acc = (this._acc ?? 0) + dt;
        this._n = ((this._n ?? 0) + 1) % every;
        if (this._n) return;
        dt = this._acc;
      }
      this._acc = 0;
    }
    if (this.dodgeV && this.root.parent?.isScene) {
      const d = this.dodgeV, back = d.phase === 'back';
      const ex = (back ? 0 : d.tx) - d.ox, ez = (back ? 0 : d.tz) - d.oz, dist = Math.hypot(ex, ez);
      // a brisk walk out of the way, an easy stroll back, slowing down over the last half metre
      const sp = dist > 1e-3 ? Math.min(back ? 0.8 : 1.15, dist * 1.8) : 0;
      const a = 1 - Math.exp(-dt * 4);
      d.vx += ((dist > 1e-3 ? (ex / dist) * sp : 0) - d.vx) * a; d.vz += ((dist > 1e-3 ? (ez / dist) * sp : 0) - d.vz) * a;
      d.ox += d.vx * dt; d.oz += d.vz * dt;
      const v = Math.hypot(d.vx, d.vz);
      // (whoever owns this person may set their position afresh each frame, or may not — someone waiting at a bus
      // stop isn't moved at all; so the step aside is applied once, not piled up frame after frame)
      if (d.lx !== undefined && this.root.position.x === d.lx && this.root.position.z === d.lz) { this.root.position.x -= d.pox; this.root.position.z -= d.poz; }
      if (d.phase === 'go' && dist < 0.06 && v < 0.2) { d.phase = 'hold'; d.t = 0; }
      else if (d.phase === 'hold') { d.t += dt; if (d.t > d.hold) d.phase = 'back'; }
      this.root.position.x += d.ox; this.root.position.z += d.oz;
      d.lx = this.root.position.x; d.lz = this.root.position.z; d.pox = d.ox; d.poz = d.oz;
      speed = Math.max(speed, v);
      // face the way they're walking; standing aside, turn back to how they were
      const want = v > 0.3 ? Math.atan2(d.vx, d.vz) - this.root.rotation.y : 0;
      const dw = Math.atan2(Math.sin(want - d.turn), Math.cos(want - d.turn));
      d.turn += dw * (1 - Math.exp(-dt * (v > 0.3 ? 9 : 4)));
      if (!(this.fallT > 0)) this.body.rotation.y = d.turn;
      if (back && dist < 0.03 && v < 0.05 && Math.abs(d.turn) < 0.05) { this.dodgeV = null; if (!(this.fallT > 0)) this.body.rotation.y = 0; }
    }
    if (this.fallT > 0) { this.fallStep(dt); return; }
    this.t += dt;
    const t = this.t;
    const P = _pose; // (one, reused: this runs for hundreds of people every frame)
    for (let i = 0; i < POSE_KEYS.length; i++) P[POSE_KEYS[i]] = 0;
    // at rest the arms hang relaxed: a little out from the body, a little forward, the elbows soft
    P.shz0 = -0.11; P.shz1 = 0.11; P.el0 = P.el1 = -0.22; P.sh0 = P.sh1 = -0.04;
    this.walkB += ((speed > 0.1 ? 1 : 0) - this.walkB) * (this._snap ? 1 : damp(dt, 6));
    const b = this.walkB;
    this.phase += (speed * dt * (this.female ? 5.8 : 5.0)) / this.k;
    const amp = this.female ? 0.3 : 0.42;
    const gait = (this.gait ??= 0.85 + Math.random() * 0.3); // everyone walks a little differently
    for (let i = 0; i < 2; i++) {
      const ph = this.phase + i * Math.PI;
      P['hip' + i] = Math.sin(ph) * amp * gait * b;
      P['knee' + i] = b * (0.06 + Math.max(0, -Math.cos(ph)) * 0.7);
      // the arm swings from the shoulder and bends a little at the elbow as it comes forward
      P['sh' + i] = -Math.sin(ph) * 0.32 * gait * b;
      P['el' + i] = -0.12 - Math.max(0, Math.sin(ph)) * 0.3 * b;
    }
    P.bodyY = Math.abs(Math.cos(this.phase)) * 0.025 * b;
    P.torsoY = Math.sin(this.phase) * 0.085 * b;
    P.torsoX = 0.035 * b;
    const idle = 1 - b;
    P.headY = idle * (Math.sin(t * 0.37) * 0.35 + Math.sin(t * 0.13) * 0.2);

    const A = idle;
    const cyc = (rate) => {
      const c = (t * rate) % 1;
      return c < 0.65 ? ss(c / 0.65) : c < 0.75 ? 1 - (c - 0.65) / 0.1 : 0;
    };
    let lift = 0;
    switch (action) {
      case 'carry':
        P.sh1 = -2.95; P.el1 = -0.35; P.shz1 = -0.15;
        break;
      case 'hoe': {
        const r = cyc(0.55);
        P.sh0 = P.sh1 = -0.45 - r * 2.0; P.el0 = P.el1 = -0.45 + r * 0.25;
        P.shz0 = 0.2; P.shz1 = -0.2;
        P.torsoX = 0.5 - r * 0.35; P.hip0 = -0.25; P.hip1 = 0.2; P.knee0 = 0.25; P.knee1 = 0.15; P.headX = -0.15; P.headY = 0;
        break;
      }
      case 'chop': {
        const r = cyc(0.6);
        P.sh0 = P.sh1 = -0.6 - r * 2.4; P.el0 = P.el1 = -0.3; P.shz0 = 0.25; P.shz1 = -0.25;
        P.torsoX = 0.35 - r * 0.35; P.hip0 = -0.2; P.hip1 = 0.15; P.knee0 = P.knee1 = 0.15; P.headY = 0;
        break;
      }
      case 'sweep': {
        const w = Math.sin(t * 2.6);
        P.torsoX = 1.0; P.sh1 = -1.0; P.shz1 = w * 0.5; P.el1 = -0.15;
        P.sh0 = -0.7; P.el0 = -1.1; P.hip0 = P.hip1 = -0.2; P.knee0 = P.knee1 = 0.4; P.bodyY = -0.06; P.headX = -0.4; P.headY = 0;
        break;
      }
      case 'draw': {
        const a = Math.sin(t * 2.4);
        P.torsoX = 0.25; P.sh0 = -1.7 + a * 0.6; P.sh1 = -1.7 - a * 0.6; P.el0 = P.el1 = -0.5; P.headY = 0; P.headX = 0.15;
        break;
      }
      case 'wash': {
        const r = cyc(0.75);
        P.hip0 = P.hip1 = -1.9; P.knee0 = P.knee1 = 2.5; P.bodyY = -(this.hipY - 0.24 * this.k);
        P.torsoX = 0.75; P.sh0 = P.sh1 = -0.5 - r * 1.3; P.el0 = P.el1 = -0.6; P.headX = -0.2; P.headY = 0;
        break;
      }
      case 'sit':
      case 'sip':
        P.hip0 = P.hip1 = -1.5; P.knee0 = P.knee1 = 1.5; P.bodyY = this.seatH + 0.06 - this.hipY;
        P.sh0 = P.sh1 = -0.55; P.el0 = P.el1 = -0.75; P.torsoX = 0.08;
        if (action === 'sip') {
          // bring the kulhad to the lips every few seconds
          const c = (t * 0.16 + this.k * 3) % 1;
          lift = c < 0.12 ? ss(c / 0.12) : c < 0.32 ? 1 : c < 0.44 ? 1 - ss((c - 0.32) / 0.12) : 0;
          P.sh1 = -0.6 - lift * 0.55; P.el1 = -0.8 - lift * 1.45; P.shz1 = 0.04 - lift * 0.32; P.headX = -lift * 0.12;
          P.headY *= 1 - lift;
        }
        break;
      case 'pour': {
        // the long pour: kettle raised high, cup held low
        const c = (t * 0.32) % 1;
        lift = c < 0.25 ? ss(c / 0.25) : c < 0.6 ? 1 : c < 0.8 ? 1 - ss((c - 0.6) / 0.2) : 0;
        P.sh1 = -0.9 - lift * 1.1; P.el1 = -0.9 + lift * 0.55; P.shz1 = -0.1;
        P.sh0 = -0.75; P.el0 = -0.75; P.shz0 = 0.1; P.torsoX = 0.08; P.headX = 0.25 - lift * 0.15; P.headY = 0;
        break;
      }
      case 'stir': {
        const w = t * 3.1;
        P.torsoX = 0.18; P.sh1 = -0.95 + Math.sin(w) * 0.12; P.shz1 = -0.15 + Math.cos(w) * 0.18; P.el1 = -0.55;
        P.sh0 = -0.5; P.el0 = -0.9; P.headX = 0.3; P.headY = -0.25;
        break;
      }
      case 'drive':
        P.hip0 = P.hip1 = -1.35; P.knee0 = P.knee1 = 1.25; P.bodyY = this.seatH + 0.06 - this.hipY;
        P.sh0 = P.sh1 = -1.05; P.el0 = P.el1 = -0.55; P.shz0 = 0.15; P.shz1 = -0.15; P.torsoX = 0.05;
        P.headY = Math.sin(t * 0.3) * 0.4;
        break;
      case 'swing':
        P.hip0 = P.hip1 = -1.4 - Math.sin(t * 2.2) * 0.3; P.knee0 = P.knee1 = 1.1 + Math.sin(t * 2.2) * 0.5; P.bodyY = this.seatH + 0.06 - this.hipY;
        P.sh0 = P.sh1 = -2.5; P.el0 = P.el1 = -0.25; P.torsoX = -0.1 - Math.sin(t * 2.2) * 0.12; P.headX = -0.1;
        break;
      case 'water':
        P.sh1 = -0.75; P.el1 = -0.25; P.torsoX = 0.2; P.headX = 0.35; P.headY = 0; P.sh0 = -0.3; P.el0 = -0.4;
        break;
      case 'play':
        // jumping about, arms flung up now and then
        P.bodyY += Math.max(0, Math.sin(t * 7)) * 0.12; P.sh0 = -1.2 - Math.sin(t * 3) * 0.9; P.sh1 = -1.2 + Math.sin(t * 3) * 0.9; P.knee0 = P.knee1 = Math.max(0, -Math.sin(t * 7)) * 0.5;
        break;
      case 'pump': {
        const w = Math.sin(t * 2.4);
        P.sh1 = -1.0 - w * 0.35; P.el1 = -0.35 + w * 0.15; P.sh0 = -0.9 - w * 0.3; P.el0 = -0.4; P.shz0 = 0.3;
        P.torsoX = 0.3 + w * 0.12; P.hip0 = -0.15; P.knee0 = P.knee1 = 0.15; P.headX = 0.1; P.headY = 0;
        this.pumpW = w;
        break;
      }
      case 'fish': {
        // sitting on the bank, rod held out; every so often a twitch, a strike and a pull
        P.hip0 = P.hip1 = -1.45; P.knee0 = P.knee1 = 1.6; P.bodyY = this.seatH + 0.06 - this.hipY;
        const c = (t * 0.07 + this.k) % 1;
        const strike = c > 0.9 ? Math.sin((c - 0.9) * 10 * Math.PI) : 0;
        P.sh1 = -1.05 - strike * 0.6; P.el1 = -0.35; P.sh0 = -0.9 - strike * 0.5; P.el0 = -0.5; P.shz0 = 0.25; P.torsoX = 0.15 - strike * 0.2;
        P.headX = 0.25; P.headY = 0;
        break;
      }
      case 'keeper':
        P.hip0 = P.hip1 = -1.6; P.knee0 = P.knee1 = 2.2; P.bodyY = -(this.hipY - 0.38 * this.k);
        P.torsoX = 0.55; P.sh0 = P.sh1 = -0.9; P.el0 = P.el1 = -0.6; P.headX = -0.4; P.headY = 0;
        break;
      case 'pray':
        P.sh0 = P.sh1 = -0.8; P.shz0 = 0.42; P.shz1 = -0.42; P.el0 = P.el1 = -1.5; P.headX = 0.2; P.headY = 0;
        break;
      case 'lean':
        P.sh1 = -0.35; P.el1 = -0.55;
        break;
      default:
        P.bodyY += Math.sin(t * 1.9) * 0.004 * A;
    }
    this.lift = lift;
    if (this.poseHook) this.poseHook(P, t);
    const f = this._snap ? 1 : damp(dt, this.poseRate ?? 7);
    for (const k of POSE_KEYS) this.cur[k] += (P[k] - this.cur[k]) * f;
    const c = this.cur;
    // standing about, the weight goes slowly from one foot to the other: the hips over the leg that bears it, the
    // shoulders tipping back the other way, the free knee loose
    const stand = speed < 0.1 && (!action || action === 'idle' || action === 'lean' || action === 'walk') ? idle : 0;
    const lw = Math.max(-1, Math.min(1, Math.sin(t * 0.21 + this.face * 40) * 1.9));
    this.shift = (this.shift ?? 0) + (lw * stand - (this.shift ?? 0)) * (this._snap ? 1 : damp(dt, 1.6));
    const sh = this.shift;
    this.legs[0].hip.rotation.z = this.legs[1].hip.rotation.z = -sh * 0.034;
    // a blink every few seconds (when there's someone near enough to see it)
    if (!this._b.far) { this.blink = (this.blink ?? t * 0.3) - dt; if (this.blink < -0.15) this.blink = 1.6 + ((t * 7.31) % 1) * 4; this._b.lids.rotation.x = this.blink < 0 ? Math.sin((-this.blink / 0.15) * Math.PI) * 0.92 : this.old ? 0.06 : 0; }
    c.stoop = this.old ? 0.085 * (Math.abs(c.torsoX) < 0.3 ? 1 : 0) : 0;
    this.legs[0].hip.rotation.x = c.hip0 - Math.max(0, sh) * 0.1; this.legs[1].hip.rotation.x = c.hip1 - Math.max(0, -sh) * 0.1;
    this.legs[0].knee.rotation.x = c.knee0 + Math.max(0, sh) * 0.2; this.legs[1].knee.rotation.x = c.knee1 + Math.max(0, -sh) * 0.2;
    this.arms[0].shoulder.rotation.x = c.sh0; this.arms[1].shoulder.rotation.x = c.sh1;
    this.arms[0].shoulder.rotation.z = c.shz0; this.arms[1].shoulder.rotation.z = c.shz1;
    this.arms[0].elbow.rotation.x = c.el0; this.arms[1].elbow.rotation.x = c.el1;
    this.torso.rotation.x = c.torsoX + c.stoop; this.torso.rotation.y = c.torsoY;
    // the head stays facing where they are going while the shoulders turn under it
    this.head.rotation.x = c.headX - c.stoop * 0.6; this.head.rotation.y = c.headY - c.torsoY * 0.7;
    this.body.position.y = c.bodyY;
    // weight shifting from foot to foot, and breathing when standing still
    const sway = Math.sin(this.phase) * b;
    this.torso.rotation.z = sway * 0.03 - sh * 0.03;
    this.head.rotation.z = -sway * 0.02 + sh * 0.035;
    this.body.position.x = sway * 0.012 * this.k + sh * 0.03 * this.k;
    const br = 1 + Math.sin(t * 1.7 + this.k * 9) * 0.007 * (1 - b);
    this.torso.scale.set(br, 1, br);
    // hand-held things that should hang or stand upright regardless of the arm
    for (const [kind, p] of Object.entries(this.props)) {
      if (!p.visible || p.userData.upright === undefined) continue;
      const side = LEFT_PROPS.has(kind) ? 0 : 1;
      let tilt = 0;
      if (kind === 'kettle') tilt = lift * 0.9;
      if (kind === 'cup') tilt = lift * 0.7;
      if (kind === 'can') tilt = 0.5 + Math.sin(this.t * 1.3) * 0.15;
      if (kind === 'rod') tilt = 0;
      p.rotation.x = -(c['sh' + side] + c['el' + side] + c.torsoX) + tilt;
    }
    // umbrella / lantern in the left hand
    const want = this.gear.mode !== 'none' ? 1 : 0;
    this.gearB += (want - this.gearB) * (this._snap ? 1 : damp(dt, 5));
    if (this.gear.mode !== 'none') {
      this.gear.pose(this.gearB);
      this.gear.update(dt);
    }
  }
}

// ---- who has a body ----
// Once a frame, before it's drawn: everyone the camera could soon see gets their body, nearest first, and those
// left well behind give theirs back. People are drawn out to `view` metres (260 on High: see main.js); bodies are
// put on some way beyond that, so nobody ever appears late, and kept until a good way further off, so nobody
// comes and goes at the edge. Only a couple of milliseconds' worth a frame, except for those who'd be drawn in
// this very frame (a bus coming into view, a jump across the map): they're never kept waiting.
const PRESENT = [];
export const FOLK = { woken: 0, ms: 0, worst: 0, get present() { return PRESENT.length; }, get spare() { return POOL.length; }, get looks() { return LOOKS.size; }, get kinds() { return SKIN_CACHE.size; } };
let folkFrame = 0;
const wanted = [];
export function updateFolk(scene, x, z, view, dt, hurry = false) {
  folkFrame++;
  const near2 = (view + 140) ** 2, away2 = (view + 260) ** 2, view2 = (view + 10) ** 2, t0 = performance.now();
  wanted.length = 0;
  for (let i = 0; i < ALL_PEOPLE.length; i++) {
    const p = ALL_PEOPLE[i], root = p.root;
    // shown at all? (themselves, and whatever they're riding in, right up to the scene)
    let o = root, top = root;
    while (o.visible && o.parent) { top = o; o = o.parent; }
    if (o !== scene) { if (p._b) p._hidT += dt; continue; }
    // (straight in the scene: their own position; riding in something: their world matrix, as of the last frame —
    // unless it wasn't shown then, when it may be long out of date)
    let px, pz;
    if (root.parent === scene) { px = root.position.x; pz = root.position.z; }
    else {
      if (p._shown !== folkFrame - 1) { top.matrixWorldAutoUpdate = true; root.updateWorldMatrix(true, false); }
      const e = root.matrixWorld.elements; px = e[12]; pz = e[14];
    }
    p._shown = folkFrame;
    p._d2 = (px - x) ** 2 + (pz - z) ** 2;
    if (p._b) { p._hidT = p._d2 > away2 ? 1e9 : 0; p._b.lod(p._d2); }
    else if (p._d2 < near2) wanted.push(p);
  }
  // back: far off, or out of sight for a while (in for the night, off the roads, taken out of the world)
  for (let i = PRESENT.length - 1, n = 12; i >= 0 && n > 0; i--) if (PRESENT[i]._hidT > 12) { PRESENT[i].sleep(); n--; }
  wanted.sort((a, b) => a._d2 - b._d2);
  for (const p of wanted) {
    if (!hurry && p._d2 > view2 && performance.now() - t0 > 2) break;
    p.wake().lod(p._d2);
  }
  FOLK.ms = performance.now() - t0; FOLK.worst = Math.max(FOLK.worst, FOLK.ms);
}

// ---------------- places & routes ----------------
const pt = (x, z) => ({ x, z });
function roadWalk(z0, z1) {
  const pts = [];
  const n = Math.max(1, Math.ceil(Math.abs(z1 - z0) / 8));
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    pts.push(pt(roadX(z), z));
  }
  return pts;
}
function route(from, to) {
  if (from.group && from.group === to.group) return from.hub && Math.hypot(from.pos.x - to.pos.x, from.pos.z - to.pos.z) > 6 ? [from.hub, to.pos] : [to.pos];
  const out = [...[...from.via].reverse()];
  if (from.roadZ !== undefined && to.roadZ !== undefined) out.push(...roadWalk(from.roadZ, to.roadZ));
  out.push(...to.via, to.pos);
  return out;
}
const faceTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

function places() {
  const P = {};
  const L = layout;
  P.house = (h) => {
    const yard = localToWorld(h, 0, 5);
    if (Math.hypot(h.x - EH.x, h.z - EH.z) < 35) {
      return { pos: yard, roadZ: FOOT.z, via: [FOOT.w, FOOT.e, pt(EH.x - 6, EH.z - 4)], face: h.rot + Math.PI };
    }
    return { pos: yard, roadZ: h.z, via: [], face: h.rot + Math.PI };
  };
  const w = L.well;
  P.well = { pos: pt(w.x - 1.6, w.z), roadZ: w.z, via: [], face: Math.PI / 2 };
  P.wheat = [pt(27, -40), pt(29, -53), pt(22, -80), pt(25, -66)].map((p, i) => ({ pos: p, roadZ: -30, via: [pt(19, -30)], group: 'wheat', face: 0.4 + i }));
  P.mustard = [pt(-55, 1), pt(-68, 19), pt(-88, -19), pt(-62, -30)].map((p, i) => ({ pos: p, roadZ: 5, via: [pt(-44, 5)], group: 'mustard', face: -1.2 + i }));
  {
    const g = GHAT;
    const st = g.steps[4];
    const pos = localToWorld(g, st.lx, 2.4);
    const via = [10, 25, 40, 55].filter((x) => x < g.x - 3).map((x) => pt(x, pathZ(x)));
    via.push(pt(g.x - 2, g.z));
    P.ghat = { pos, roadZ: pathZ(roadX(0)), via, face: Math.atan2(Math.cos(g.rot), -Math.sin(g.rot)), y: st.top };
  }
  {
    const bn = L.banyan;
    const a0 = Math.atan2(SQUARE.z - bn.z, SQUARE.x - bn.x);
    P.banyanSeats = [0, 0.55, -0.55].map((da) => {
      const a = a0 + da, dx = Math.cos(a), dz = Math.sin(a);
      return { pos: pt(bn.x + dx * 4.75, bn.z + dz * 4.75), roadZ: bn.z, via: [pt(bn.x + dx * 7.5, bn.z + dz * 7.5)], face: Math.atan2(dx, dz), sit: true };
    });
    P.banyan = P.banyanSeats[0];
  }
  {
    const tp = L.temple;
    const pos = localToWorld(tp, 0, 4.7);
    P.temple = { pos, roadZ: tp.z - 2, via: [], face: tp.rot + Math.PI };
  }
  P.square = [pt(SQUARE.x + 4, SQUARE.z + 3), pt(SQUARE.x - 3, SQUARE.z - 4), pt(SQUARE.x + 5, SQUARE.z - 3), pt(SQUARE.x - 4, SQUARE.z + 4)].map((p, i) => ({ pos: p, roadZ: p.z, via: [], face: [-1, 2, -2.3, 0.9][i] }));
  P.cows = L.cows.slice(0, 3).map((c, i) => ({ pos: pt(c.x - 2.6, c.z - 1), roadZ: 15, via: [pt(14, 16)], group: 'cows', face: faceTo(pt(c.x - 2.6, c.z - 1), c) }));
  if (L.woodpiles[0]) {
    const wp = L.woodpiles[0];
    const pos = localToWorld(wp, 1.2, 1.5);
    P.wood = { pos, roadZ: wp.house.z, via: [localToWorld(wp.house, 0, 5)], face: wp.rot + Math.PI };
  }
  {
    const hs = L.haystacks.find((h) => h.field && h.x < -30) || L.haystacks[0];
    const pos = pt(hs.x, hs.z - 2.4);
    P.hay = { pos, roadZ: 5, via: [pt(hs.x, 5)], face: 0 };
  }
  if (L.cart) {
    const c = L.cart;
    const pos = localToWorld(c, 1.7, 0);
    P.cart = { pos, roadZ: c.z, via: [], face: c.rot - Math.PI / 2 };
  }
  // chai stall: the chaiwala behind his counter, two seats on the bench under the awning
  P.teaVendor = { pos: localToWorld(TEA, -0.42, 0.08), roadZ: TEA.z, via: [], group: 'chaiwala', face: TEA.rot, sheltered: true };
  // Chhota Gaon
  {
    const hub = pt(L.nv.x, L.nv.z);
    const po = L.postOffice, hp = L.hospital;
    const nvPlace = (p, face, extra = {}) => ({ pos: p, group: 'nv', hub, face, ...extra });
    const nvHouses = L.houses.filter((h) => Math.hypot(h.x - L.nv.x, h.z - L.nv.z) < 26);
    P.nvHouse = nvHouses.map((h) => nvPlace(localToWorld(h, 0, 5.5), h.rot + Math.PI));
    P.postOffice = nvPlace(localToWorld(po, 0, 4.2), po.rot + Math.PI);
    P.postBox = nvPlace(localToWorld(po, 2.4, 5.4), po.rot + Math.PI);
    P.counter = nvPlace(localToWorld(po, -1.2, 3.4), po.rot, { sheltered: true });
    P.hospitalDoor = nvPlace(localToWorld(hp, 1.2, 4.0), hp.rot + Math.PI, { sheltered: true });
    P.hospitalBench = nvPlace(localToWorld(hp, -2.5, 4.4), hp.rot, { sit: true, seatH: 0.48, sheltered: true });
    P.nvSquare = [nvPlace(pt(hub.x + 3, hub.z + 2), 0.5), nvPlace(pt(hub.x - 4, hub.z - 2), 2.2)];
  }
  // the flower garden
  {
    const G = L.garden;
    const hub = pt(G.x + G.hw - 1.2, G.z);
    P.garden = [[-0.5, -0.55], [0.5, -0.55], [0.5, 0.55], [-0.5, 0.55]].map(([a, b]) => ({ pos: pt(G.x + a * G.hw, G.z + b * G.hd * 0.05 + b * 1.6), group: 'garden', hub, face: b > 0 ? 0 : Math.PI }));
  }
  // the haat: a vendor behind each stall, shoppers drifting between them
  {
    const hub = pt(MARKET.x, MARKET.z);
    P.vendor = MARKET.stalls.map((st) => ({ pos: localToWorld(st, 0, -1.0), group: 'market', hub, face: st.rot, sit: true, seatH: 0.3, sheltered: true }));
    P.shop = MARKET.stalls.map((st) => ({ pos: localToWorld(st, 0, 1.25), group: 'market', hub, face: st.rot + Math.PI, roadZ: MARKET.z, via: [pt(MARKET.x0, MARKET.z)] }));
  }
  // Marudhar
  {
    const RV = L.rv;
    const hub = pt(RV.x - 6, RV.z);
    const rvHouses = L.houses.filter((h) => h.type === 'raj');
    P.rvHouse = rvHouses.map((h) => ({ pos: localToWorld(h, 0, 4.2), group: 'rv', hub, face: h.rot + Math.PI }));
    P.baoli = [[0, -5.2, 0], [5.2, 0, -Math.PI / 2], [0, 5.2, Math.PI], [-5.2, 2, Math.PI / 2]].map(([dx, dz, f]) => ({ pos: pt(RV.x + dx, RV.z + dz), group: 'rv', hub, face: f }));
    P.chhatri = { pos: pt(RV.chhatri.x - 2.4, RV.chhatri.z + 1.2), group: 'rv', hub, face: 2.0, sit: true, seatH: 0.3 };
  }
  // Banglagram and Thennoor
  {
    const bh = pt(BV.x, BV.z), th = pt(TV.x, TV.z);
    const bHouses = L.houses.filter((h) => h.type === 'bengal'), tHouses = L.houses.filter((h) => h.type === 'tamil');
    P.bvHouse = bHouses.map((h) => ({ pos: localToWorld(h, 0, 4.0), group: 'bv', hub: bh, face: h.rot + Math.PI }));
    P.pondStep = { pos: pt(BV.pond.x, BV.pond.z - BV.pond.r + 1.6), group: 'bv', hub: bh, face: 0, sheltered: false };
    P.pondEdge = { pos: pt(BV.pond.x + BV.pond.r + 0.6, BV.pond.z), group: 'bv', hub: bh, face: -Math.PI / 2 };
    P.bvTemple = { pos: localToWorld(BV.temple, 0, 3.6), group: 'bv', hub: bh, face: BV.temple.rot + Math.PI };
    P.tvHouse = tHouses.map((h) => ({ pos: localToWorld(h, 0, 4.4), group: 'tv', hub: th, face: h.rot + Math.PI }));
    P.thinnai = tHouses.slice(0, 3).map((h) => ({ pos: localToWorld(h, 1.6, 3.0), group: 'tv', hub: th, face: h.rot, sit: true, seatH: 0.6, sheltered: true }));
    P.tvTemple = { pos: pt(TV.temple.x - 5, TV.temple.z), group: 'tv', hub: th, face: Math.PI / 2 };
    P.tvHorse = { pos: pt(TV.horses[0].x + 2, TV.horses[0].z + 3), group: 'tv', hub: th, face: Math.PI };
  }
  // Vitthalwadi and the North-East
  {
    const mh = pt(MH.x, MH.z), ne = pt(NE.x, NE.z);
    const mHouses = L.houses.filter((h) => h.type === 'maha'), nHouses = L.houses.filter((h) => h.type === 'ne');
    P.mhHouse = mHouses.map((h) => ({ pos: localToWorld(h, 0, 4.2), group: 'mh', hub: mh, face: h.rot + Math.PI }));
    P.mhTemple = { pos: pt(MH.temple.x + 4.5, MH.temple.z), group: 'mh', hub: mh, face: -Math.PI / 2 };
    P.deepmala = { pos: pt(MH.deepmala.x + 1.6, MH.deepmala.z + 1), group: 'mh', hub: mh, face: -2.2 };
    P.wada = { pos: localToWorld(MH.wada, 0, 6.2), group: 'mh', hub: mh, face: MH.wada.rot + Math.PI, sit: true, seatH: 0.3 };
    P.neHouse = nHouses.map((h) => ({ pos: localToWorld(h, 0, 4.0), group: 'ne', hub: ne, face: h.rot + Math.PI }));
    const T = NE.tea;
    P.tea = [0.25, 0.5, 0.75].map((f, i) => ({ pos: pt(T.x0 + (T.x1 - T.x0) * f, T.z0 + 6 + i * 16 + 0.8), group: 'ne', hub: pt(T.x1 + 2, (T.z0 + T.z1) / 2), face: Math.PI / 2 }));
  }
  // anglers' spots on both banks, and Pahadi Gaon
  P.fishing = [[24, -1], [-48, -1], [96, 1], [196, -1], [-128, 1]].map(([z, side]) => {
    const x = riverX(z) + side * (RIVER_HALF + 1.4);
    return { pos: pt(x, z), roadZ: z, via: [pt(x - side * 10, z)], face: side > 0 ? -Math.PI / 2 : Math.PI / 2, sit: true, seatH: 0.12 };
  });
  {
    const hub = pt(PG.x, PG.z);
    const pHouses = L.houses.filter((h) => h.type === 'pahadi');
    P.pgHouse = pHouses.map((h) => ({ pos: localToWorld(h, 0, 4.2), group: 'pg', hub, face: h.rot + Math.PI }));
    P.pgTemple = { pos: pt(PG.temple.x, PG.temple.z - 4), group: 'pg', hub, face: 0 };
  }
  P.pump = { pos: localToWorld(layout.pump, 0.32, -1.5), roadZ: layout.pump.z, via: [], face: layout.pump.rot };
  P.teaSeat = [-0.5, 0.5].map((lx) => ({ pos: localToWorld(TEA, lx, 2.55), roadZ: TEA.z, via: [], face: TEA.rot + Math.PI, sit: true, seatH: 0.48, sheltered: true }));
  return P;
}

export class Villager {
  constructor(person, tasks, startPlace, nightTasks = null) {
    this.person = person;
    this.dayTasks = tasks;
    this.nightTasks = nightTasks;
    this.tasks = tasks;
    this.idx = 0;
    this.place = startPlace;
    this.p = { x: startPlace.pos.x, z: startPlace.pos.z };
    this.y = heightAt(this.p.x, this.p.z);
    this.facing = startPlace.face ?? 0;
    this.speed = person.female ? 1.05 : 1.15;
    this.state = 'act';
    this.timer = 2 + Math.random() * 8;
    this.task = { action: 'idle', props: [] };
    this.curSpeed = 0;
    this.weather = { rain: false, night: false };
    this.noGear = false;
  }
  setWeather(w) {
    const wasNight = this.weather.night;
    this.weather = w;
    if (this.nightTasks && w.night !== wasNight) {
      this.tasks = w.night ? this.nightTasks : this.dayTasks;
      this.idx = 0;
      if (this.state === 'act') this.timer = Math.min(this.timer, 2 + Math.random() * 4);
    }
  }
  next() {
    this.task = this.tasks[this.idx % this.tasks.length];
    this.idx++;
    this.route = route(this.place, this.task.place);
    this.state = 'walk';
    this.person.showOnly(this.task.walkProps || []);
  }
  update(dt, boy) {
    const P = this.person;
    if (P.fallT > 0) { P.update(dt, 0, 'idle'); this.p.x = P.root.position.x; this.p.z = P.root.position.z; return; }
    let speed = 0;
    if (this.greetT > 0) {
      // stop, turn to the boy and fold hands: namaste
      this.greetT -= dt;
      const want = Math.atan2(boy.x - this.p.x, boy.z - this.p.z);
      this.facing += ((((want - this.facing + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * damp(dt, 6);
      this.curSpeed += (0 - this.curSpeed) * damp(dt, 8);
      P.root.position.set(this.p.x, this.y, this.p.z);
      P.root.rotation.y = this.facing;
      P.update(dt, this.curSpeed, this.task.place?.sit && this.state === 'act' ? this.task.action : 'pray');
      return;
    }
    if (this.state === 'act') {
      this.timer -= dt;
      if (this.timer <= 0) this.next();
    } else {
      const tgt = this.route[0];
      const dx = tgt.x - this.p.x, dz = tgt.z - this.p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) {
        this.route.shift();
        if (!this.route.length) {
          this.state = 'act';
          this.place = this.task.place;
          this.timer = this.task.dur * (0.8 + Math.random() * 0.4);
          P.showOnly(this.task.props || []);
          P.seatH = this.place.seatH ?? 0.55;
        }
      } else {
        const bx = boy.x - this.p.x, bz = boy.z - this.p.z;
        const bd = Math.hypot(bx, bz);
        const ahead = (bx * dx + bz * dz) / (bd * d + 1e-6);
        if (!(bd < 1.4 && ahead > 0.3)) {
          speed = this.speed * (this.weather.rain ? 1.15 : 1);
          this.p.x += (dx / d) * speed * dt;
          this.p.z += (dz / d) * speed * dt;
          resolveCollisions(this.p, 0.28, undefined, true);
          const want = Math.atan2(dx, dz);
          this.facing += ((((want - this.facing + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * damp(dt, 6);
        }
      }
    }
    this.curSpeed += (speed - this.curSpeed) * damp(dt, 8);
    let action = this.state === 'walk' ? (this.task.walkAction || 'walk') : this.task.action;
    if (this.state === 'act') {
      const f = this.task.place.face;
      if (f !== undefined) this.facing += ((((f - this.facing + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * damp(dt, 3);
    }
    let gy = this.state === 'act' && this.task.place.sit ? heightAt(this.p.x, this.p.z) : groundHeight(this.p.x, this.p.z);
    if (this.state === 'act' && this.task.place.y !== undefined) gy = this.task.place.y;
    this.y += (gy - this.y) * damp(dt, 10);
    // weather gear: umbrella in the rain unless under a roof, a lantern after dark
    const sheltered = this.state === 'act' && this.task.place.sheltered;
    let gear = 'none';
    if (!this.noGear) {
      if ((this.weather.rain || this.weather.sun) && !sheltered) gear = 'umbrella';
      else if (this.weather.night) gear = 'lantern';
    }
    P.setGear(gear);
    P.root.position.set(this.p.x, this.y, this.p.z);
    P.root.rotation.y = this.facing;
    // the boy has the pump: she waits a step to the side with her pot till he's done
    if (action === 'pump' && layout.pump.boyPumping) {
      const r = layout.pump.rot ?? 0;
      P.root.position.x += Math.cos(r) * 1.4; P.root.position.z -= Math.sin(r) * 1.4;
      action = 'idle';
    }
    P.update(dt, this.curSpeed, action);
    if (action === 'pump' && layout.pump.handle && !layout.pump.boyPumping) layout.pump.handle.rotation.x = 0.1 + (P.pumpW ?? 0) * 0.4;
  }
}

// ---------------- population ----------------
export function buildPeople(scene, village, hooks = {}) {
  const P = places();
  const roadHouses = layout.houses.filter((h) => h.side !== 0).sort((a, b) => Math.abs(a.z) - Math.abs(b.z));
  const home = (i) => P.house(roadHouses[i % roadHouses.length]);
  const T = (place, action, dur, extra = {}) => ({ place, action, dur, ...extra });
  const cup = { props: ['cup'] };

  const roster = [
    // women
    { o: { dress: 'saree', k: 0.93, top: '#d4a017', bottom: '#b3202c', veil: true, skin: '#80523a' },
      start: P.well, tasks: [T(P.well, 'draw', 12, { props: ['pot'] }), T(home(0), 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] }), T(home(0), 'sweep', 18, { props: ['broom'] })] },
    { o: { dress: 'saree', k: 0.92, top: '#3c6e47', bottom: '#2e8b57', veil: false, skin: '#8c5c3e' },
      start: home(1), tasks: [T(home(1), 'sweep', 26, { props: ['broom'] }), T(P.temple, 'pray', 8), T(P.square[0], 'idle', 14), T(home(1), 'idle', 6)] },
    { o: { dress: 'saree', k: 0.94, top: '#7a2b6e', bottom: '#c2185b', veil: true, skin: '#7a4c33' },
      start: home(2), tasks: [T(P.ghat, 'wash', 34, { walkProps: ['bundle'], walkAction: 'carry', props: ['clothes'] }), T(home(2), 'idle', 12, { walkProps: ['bundle'], walkAction: 'carry' })],
      night: [T(P.temple, 'pray', 12), T(home(2), 'idle', 30)] },
    // men
    { o: { dress: 'dhoti', top: '#f1ece0', bottom: '#f4f1e8', headwear: 'turban', turban: '#e07a1e', mustache: true, skin: '#7d4f33' },
      start: P.wheat[0], tasks: [...P.wheat.map((w) => T(w, 'hoe', 20, { props: ['hoe'], walkProps: ['hoe'] }))],
      night: [T(P.square[2], 'idle', 25), T(P.temple, 'pray', 10), T(home(6), 'idle', 30)] },
    { o: { dress: 'dhoti', top: '#dfe6ea', bottom: '#efece4', headwear: 'turban', turban: '#f2efe6', mustache: true, skin: '#6e4530', sleeves: 'short' },
      start: P.mustard[0], tasks: [T(P.mustard[0], 'hoe', 18, { props: ['hoe'], walkProps: ['hoe'] }), T(P.mustard[1], 'idle', 7, { walkProps: ['hoe'] }), T(P.mustard[2], 'hoe', 18, { props: ['hoe'], walkProps: ['hoe'] }), T(P.mustard[3], 'idle', 6, { walkProps: ['hoe'] })],
      night: [T(P.banyanSeats[1], 'sit', 40), T(P.square[3], 'idle', 20)] },
    { o: { dress: 'pants', top: '#b9c7a5', bottom: '#5b5246', headwear: 'turban', turban: '#c0392b', skin: '#7a4a30' },
      start: P.cows[0], tasks: P.cows.map((c) => T(c, 'lean', 16, { props: ['stick'], walkProps: ['stick'] })),
      night: [T(P.square[1], 'idle', 20), T(P.cows[0], 'lean', 20, { props: ['stick'], walkProps: ['stick'] })] },
    { o: { dress: 'pants', top: '#8fa6c4', bottom: '#4a4a52', skin: '#83553a', sleeves: 'short' },
      start: P.wood || home(3), tasks: [T(P.wood || home(3), 'chop', 26, { props: ['axe'] }), T(home(3), 'idle', 10)],
      night: [T(home(3), 'idle', 30), T(P.square[0], 'idle', 15)] },
    { o: { dress: 'dhoti', top: '#e9dcc3', bottom: '#f0ebe0', headwear: 'cap', turban: '#f6f3ec', skin: '#86573b' },
      start: P.hay, tasks: P.cart ? [T(P.hay, 'idle', 4), T(P.cart, 'idle', 5, { walkProps: ['hay'], walkAction: 'carry' })] : [T(P.hay, 'idle', 10), T(P.square[1], 'idle', 10)],
      night: [T(P.banyanSeats[2], 'sit', 35), T(home(7), 'idle', 25)] },
    { o: { dress: 'dhoti', top: '#ffffff', bottom: '#ffffff', headwear: 'turban', turban: '#f4f0e6', mustache: true, skin: '#6f4834', hair: '#dcd6cc' },
      start: P.banyan, tasks: [T(P.banyan, 'sit', 45), T(P.temple, 'pray', 10), T(P.square[1], 'idle', 15), T(P.banyan, 'sit', 40)] },
    // the chai stall: the chaiwala and (at most) two customers on his bench
    { o: { dress: 'dhoti', top: '#efe8d6', bottom: '#e6dcc4', vest: '#6b4a2e', skin: '#7a4c33', sleeves: 'short', mustache: true },
      start: P.teaVendor, noGear: true,
      tasks: [T(P.teaVendor, 'pour', 9, { props: ['kettle', 'cupL'] }), T(P.teaVendor, 'stir', 12, { props: ['ladle'] }), T(P.teaVendor, 'idle', 5), T(P.teaVendor, 'pour', 8, { props: ['kettle', 'cupL'] })] },
    { o: { dress: 'dhoti', top: '#d8d2c4', bottom: '#efe9dc', headwear: 'cap', turban: '#f4f1ea', mustache: true, skin: '#7b4e34', hair: '#bdb6aa' },
      start: P.teaSeat[0], tasks: [T(P.teaSeat[0], 'sip', 45, cup), T(P.square[0], 'idle', 14), T(P.temple, 'pray', 8), T(P.teaSeat[0], 'sip', 32, cup), T(home(5), 'idle', 12)] },
    { o: { dress: 'pants', top: '#c9b27a', bottom: '#3e3a34', skin: '#86573b', sleeves: 'short', mustache: true },
      start: P.teaSeat[1], tasks: [T(P.teaSeat[1], 'sip', 55, cup), T(P.cart || P.square[2], 'idle', 10), T(P.well, 'idle', 8), T(P.teaSeat[1], 'sip', 40, cup)] },
    // Chhota Gaon: the postman on his rounds, the nurse, a patient waiting, a woman at her doorstep
    ...(P.nvHouse.length >= 3 ? [
      { o: { dress: 'pants', top: '#b8a06a', bottom: '#8a7448', headwear: 'cap', turban: '#b8a06a', mustache: true, skin: '#7a4c33', sleeves: 'short' },
        start: P.postOffice, tasks: [T(P.postOffice, 'idle', 10), T(P.nvHouse[0], 'idle', 4, { walkProps: ['bundle'], walkAction: 'carry' }), T(P.nvHouse[2], 'idle', 4, { walkProps: ['bundle'], walkAction: 'carry' }), T(P.postBox, 'lean', 6), T(P.nvHouse[1], 'idle', 4), T(P.postOffice, 'idle', 12)] },
      { o: { dress: 'saree', k: 0.92, top: '#f6f6f2', bottom: '#f2f2ee', veil: false, skin: '#86573b' },
        start: P.hospitalDoor, tasks: [T(P.hospitalDoor, 'idle', 18), T(P.nvSquare[0], 'idle', 6), T(P.hospitalDoor, 'idle', 20)] },
      { o: { dress: 'dhoti', top: '#d8d0bc', bottom: '#ece6d8', headwear: 'turban', turban: '#ffffff', mustache: true, skin: '#6e4530', hair: '#d6d0c6' },
        start: P.hospitalBench, tasks: [T(P.hospitalBench, 'sit', 80), T(P.nvSquare[1], 'idle', 10)] },
      { o: { dress: 'saree', k: 0.93, top: '#e08a1e', bottom: '#6a2a8a', veil: true, skin: '#7d4f33' },
        start: P.nvHouse[3] || P.nvHouse[0], tasks: [T(P.nvHouse[3] || P.nvHouse[0], 'sweep', 22, { props: ['broom'] }), T(P.counter, 'idle', 10), T(P.nvSquare[1], 'idle', 8)],
        night: [T(P.nvHouse[3] || P.nvHouse[0], 'idle', 40)] },
    ] : []),
    // at the hand pump
    { o: { dress: 'saree', k: 0.93, top: '#f2b705', bottom: '#1e6fa8', veil: true, skin: '#86573b' },
      start: P.pump, tasks: [T(P.pump, 'pump', 16, { props: ['pot'] }), T(home(4), 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] }), T(P.pump, 'pump', 14, { props: ['pot'] })],
      night: [T(home(4), 'idle', 40)] },
    // market vendors and shoppers
    ...P.vendor.map((v, i) => ({ local: true, noGear: true,
      o: i % 3 === 1 ? { dress: 'saree', k: 0.93, top: ['#7a2b6e', '#2e8b57', '#d4a017'][i % 3], bottom: ['#e0612b', '#c2185b', '#1e6fa8', '#b3202c'][i % 4], veil: i % 2 === 0, skin: ['#80523a', '#7a4c33', '#8c5c3e'][i % 3] }
        : { dress: i % 2 ? 'pants' : 'dhoti', top: ['#e9dcc3', '#c9b27a', '#dfe6ea', '#b9c7a5'][i % 4], bottom: '#efe9dc', headwear: i % 4 === 0 ? 'turban' : i % 4 === 2 ? 'cap' : undefined, turban: ['#e07a1e', '#ffffff', '#c0392b'][i % 3], mustache: true, skin: ['#7d4f33', '#6e4530', '#83553a'][i % 3], sleeves: 'short' },
      start: v, tasks: [T(v, 'sit', 999)] })),
    ...[0, 1, 2, 3, 4].map((i) => ({ local: true,
      o: i % 2 ? { dress: 'saree', k: 0.92, top: ['#c2185b', '#2e8b57', '#f2b705'][i % 3], bottom: ['#1e6fa8', '#7a2b6e', '#e0612b'][i % 3], veil: true, skin: '#80523a' }
        : { dress: 'dhoti', top: '#efe8d6', bottom: '#f4f1e8', headwear: 'turban', turban: ['#f2efe6', '#e07a1e', '#3f7a4a'][i % 3], mustache: true, skin: '#7a4c33' },
      start: P.shop[(i * 3) % P.shop.length],
      tasks: [0, 1, 2, 3, 4, 5].map((k) => T(P.shop[(i * 3 + k * 2 + 1) % P.shop.length], 'idle', 5 + k % 3 * 3, { walkProps: k > 2 ? ['bundle'] : [], walkAction: k > 2 ? 'carry' : 'walk' })),
      night: [T(P.square[i % 4], 'idle', 30)] })),
    // Marudhar: bright turbans and ghagra-odhni, water carried home from the baoli in stacked pots
    ...(P.rvHouse.length > 4 ? [
      { local: true, o: { dress: 'saree', k: 0.93, top: '#f2b705', bottom: '#d81b60', veil: true, skin: '#8a5a3c' },
        start: P.baoli[0], tasks: [T(P.baoli[0], 'draw', 10, { props: ['pot'] }), T(P.rvHouse[1], 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] }), T(P.rvHouse[1], 'sweep', 12, { props: ['broom'] })] },
      { local: true, o: { dress: 'saree', k: 0.92, top: '#e0612b', bottom: '#2e3fa8', veil: true, skin: '#80523a' },
        start: P.rvHouse[3], tasks: [T(P.rvHouse[3], 'idle', 10), T(P.baoli[1], 'draw', 10, { props: ['pot'] }), T(P.rvHouse[3], 'idle', 6, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] })] },
      { local: true, o: { dress: 'dhoti', top: '#ffffff', bottom: '#f4f1e8', headwear: 'turban', turban: '#e8261e', mustache: true, skin: '#7a4c33' },
        start: P.chhatri, tasks: [T(P.chhatri, 'sit', 50), T(P.baoli[2], 'idle', 10), T(P.rvHouse[5], 'idle', 10)] },
      { local: true, o: { dress: 'dhoti', top: '#f4ead4', bottom: '#f4f1e8', headwear: 'turban', turban: '#f08a12', mustache: true, skin: '#6e4530', hair: '#d6d0c6' },
        start: P.baoli[3], tasks: [T(P.baoli[3], 'lean', 20, { props: ['stick'] }), T(P.rvHouse[7] || P.rvHouse[0], 'idle', 15, { walkProps: ['stick'] })] },
      { local: true, o: { dress: 'saree', k: 0.9, top: '#2e8b57', bottom: '#f2b705', veil: true, skin: '#86573b' },
        start: P.rvHouse[6] || P.rvHouse[0], tasks: [T(P.rvHouse[6] || P.rvHouse[0], 'sweep', 16, { props: ['broom'] }), T(P.baoli[0], 'idle', 8)] },
    ] : []),
    // Banglagram: white sarees with red borders, a fisherman at the pond, an old man at the temple
    ...(P.bvHouse.length > 4 ? [
      { local: true, o: { dress: 'saree', k: 0.92, top: '#c4241c', bottom: '#f6f2e8', veil: true, skin: '#86573b' },
        start: P.pondStep, tasks: [T(P.pondStep, 'wash', 30, { walkProps: ['bundle'], walkAction: 'carry', props: ['clothes'] }), T(P.bvHouse[1], 'idle', 12, { walkProps: ['bundle'], walkAction: 'carry' })] },
      { local: true, o: { dress: 'saree', k: 0.93, top: '#2e6b4a', bottom: '#f2ead8', veil: false, skin: '#80523a' },
        start: P.bvHouse[3], tasks: [T(P.bvHouse[3], 'sweep', 16, { props: ['broom'] }), T(P.bvTemple, 'pray', 10), T(P.bvHouse[3], 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] })] },
      { local: true, o: { dress: 'dhoti', top: '#e8dcc4', bottom: '#f4f1e8', mustache: true, skin: '#7a4c33', sleeves: 'short' },
        start: P.pondEdge, tasks: [T(P.pondEdge, 'lean', 25, { props: ['stick'] }), T(P.bvHouse[5] || P.bvHouse[0], 'idle', 12, { walkProps: ['stick'] })] },
      { local: true, o: { dress: 'dhoti', top: '#ffffff', bottom: '#ffffff', mustache: true, skin: '#6f4834', hair: '#dcd6cc' },
        start: P.bvTemple, tasks: [T(P.bvTemple, 'pray', 20), T(P.bvHouse[0], 'idle', 20)] },
    ] : []),
    // Thennoor: veshti and towel on the shoulder, silk sarees, a kolam being drawn at the doorstep
    ...(P.tvHouse.length > 4 ? [
      { local: true, o: { dress: 'dhoti', top: '#ffffff', bottom: '#ffffff', mustache: true, skin: '#5f3a26', sleeves: 'short' },
        start: P.thinnai[0], tasks: [T(P.thinnai[0], 'sit', 60), T(P.tvTemple, 'pray', 10)] },
      { local: true, o: { dress: 'saree', k: 0.92, top: '#c2185b', bottom: '#2e8b57', veil: false, skin: '#6a4230' },
        start: P.tvHouse[2], tasks: [T(P.tvHouse[2], 'sweep', 14), T(P.tvTemple, 'pray', 12), T(P.tvHouse[2], 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] })] },
      { local: true, o: { dress: 'saree', k: 0.93, top: '#f2b705', bottom: '#7a1f6e', veil: false, skin: '#6e4530' },
        start: P.tvHouse[6] || P.tvHouse[0], tasks: [T(P.tvHouse[6] || P.tvHouse[0], 'sweep', 12), T(P.tvHorse, 'pray', 8), T(P.tvHouse[6] || P.tvHouse[0], 'idle', 10)] },
      { local: true, o: { dress: 'dhoti', top: '#f4efe4', bottom: '#f6f2e8', skin: '#5a3624', mustache: true, sleeves: 'short' },
        start: P.tvTemple, tasks: [T(P.tvTemple, 'pray', 25), T(P.thinnai[1] || P.tvHouse[1], 'sit', 30)] },
    ] : []),
    // Vitthalwadi: white dhoti and Gandhi cap, nine-yard nauvari sarees, a priest at the deepmala
    ...(P.mhHouse.length > 3 ? [
      { local: true, o: { dress: 'dhoti', top: '#ffffff', bottom: '#ffffff', headwear: 'cap', turban: '#ffffff', mustache: true, skin: '#6e4530' },
        start: P.wada, tasks: [T(P.wada, 'sit', 50), T(P.mhTemple, 'pray', 12)] },
      { local: true, o: { dress: 'saree', k: 0.92, top: '#7a2b6e', bottom: '#2e8b57', veil: false, skin: '#80523a' },
        start: P.mhHouse[1], tasks: [T(P.mhHouse[1], 'sweep', 15, { props: ['broom'] }), T(P.mhTemple, 'pray', 10), T(P.mhHouse[1], 'idle', 8, { walkProps: ['potHead'], walkAction: 'carry', props: ['potHead'] })] },
      { local: true, o: { dress: 'dhoti', top: '#f6e8c8', bottom: '#f4f1e8', skin: '#5f3a26', mustache: true, sleeves: 'short' },
        start: P.deepmala, tasks: [T(P.deepmala, 'pray', 18), T(P.mhTemple, 'idle', 12)] },
      { local: true, o: { dress: 'saree', k: 0.93, top: '#c2185b', bottom: '#f2b705', veil: true, skin: '#86573b' },
        start: P.mhHouse[4] || P.mhHouse[0], tasks: [T(P.mhHouse[4] || P.mhHouse[0], 'idle', 12), T(P.deepmala, 'pray', 8), T(P.mhHouse[2] || P.mhHouse[0], 'idle', 10)] },
    ] : []),
    // the North-East: cream mekhela chador with red, the white-and-red gamosa, tea pluckers with baskets
    ...(P.neHouse.length > 3 ? [
      ...P.tea.map((tp, i) => ({ local: true, o: { dress: 'saree', k: 0.9, top: ['#c4241c', '#2e6b4a', '#f2b705'][i], bottom: '#efe4c8', veil: true, skin: '#a8805e' },
        start: tp, tasks: [T(tp, 'water', 30, { props: ['bundle'] }), T(P.tea[(i + 1) % 3], 'water', 25, { walkProps: ['bundle'], props: ['bundle'] })] })),
      { local: true, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#efe8d6', skin: '#a07a58', sleeves: 'short' },
        start: P.neHouse[0], tasks: [T(P.neHouse[0], 'idle', 14), T(P.neHouse[3], 'idle', 10)] },
      { local: true, o: { dress: 'saree', k: 0.92, top: '#c4241c', bottom: '#efe4c8', veil: false, skin: '#b08a68' },
        start: P.neHouse[2], tasks: [T(P.neHouse[2], 'sweep', 14, { props: ['broom'] }), T(P.neHouse[5] || P.neHouse[1], 'idle', 12)] },
    ] : []),
    // anglers along the river
    ...P.fishing.map((f, i) => ({ o: { dress: i % 2 ? 'pants' : 'dhoti', top: ['#e9dcc3', '#8fa6c4', '#f4f1e8', '#b9c7a5', '#efe8d6'][i], bottom: i % 2 ? '#4a4a52' : '#f4f1e8', headwear: i % 3 === 0 ? 'turban' : i % 3 === 1 ? 'cap' : undefined, turban: '#e07a1e', mustache: true, skin: ['#7a4c33', '#6e4530', '#83553a', '#5f3a26', '#86573b'][i], sleeves: 'short' },
      start: f, noGear: false, tasks: [T(f, 'fish', 600, { props: ['rod'] })] })),
    // Pahadi Gaon: Himachali caps with a coloured band, warm pattu shawls and headscarves
    ...(P.pgHouse.length > 3 ? [
      { local: true, o: { dress: 'pants', top: '#8a5a3a', bottom: '#3a3a42', headwear: 'cap', turban: '#2e6b4a', mustache: true, skin: '#a07a58' },
        start: P.pgTemple, tasks: [T(P.pgTemple, 'pray', 15), T(P.pgHouse[1], 'idle', 15)] },
      { local: true, o: { dress: 'saree', k: 0.92, top: '#7a2b2b', bottom: '#3a4a6a', veil: true, skin: '#b08a68' },
        start: P.pgHouse[2], tasks: [T(P.pgHouse[2], 'sweep', 14, { props: ['broom'] }), T(P.pgHouse[4] || P.pgHouse[0], 'idle', 10, { walkProps: ['hay'], walkAction: 'carry' })] },
      { local: true, o: { dress: 'pants', top: '#e8dcc4', bottom: '#5a4a3a', headwear: 'cap', turban: '#7a1f2b', skin: '#a8805e', mustache: true, sleeves: 'short' },
        start: P.pgHouse[5] || P.pgHouse[0], tasks: [T(P.pgHouse[5] || P.pgHouse[0], 'chop', 20, { props: ['axe'] }), T(P.pgTemple, 'idle', 8)] },
    ] : []),
    // the gardener with his watering can
    { o: { dress: 'dhoti', top: '#7a8a5a', bottom: '#e9e2d0', headwear: 'turban', turban: '#3f7a4a', skin: '#6f4834', sleeves: 'short' },
      start: P.garden[0], tasks: P.garden.map((g) => T(g, 'water', 14, { props: ['can'], walkProps: ['can'] })),
      night: [T(P.garden[0], 'idle', 30)] },
  ];

  const villagers = roster.map((r) => {
    const person = new Person(r.o);
    scene.add(person.root);
    const v = new Villager(person, r.tasks, r.start, r.night);
    v.noGear = !!r.noGear;
    v.local = !!r.local;
    const first = r.tasks[0];
    if (first.place === r.start) {
      v.task = first;
      v.idx = 1;
      v.timer = first.dur * (0.3 + Math.random() * 0.7);
      person.showOnly(first.props || []);
    } else v.task = { action: r.start.sit ? 'sit' : 'idle', place: r.start, props: [] };
    person.seatH = r.start.seatH ?? 0.55;
    return v;
  });

  const kids = buildSchool(scene);
  const rowers = [[-90, 110, 0], [190, 380, 60]].map(([z0, z1, s0]) => {
    const boat = new RowBoat();
    const person = new Person({ dress: 'dhoti', top: '#efe8d6', bottom: '#f4f1e8', headwear: 'turban', turban: '#ffffff', mustache: true, skin: '#6e4530', sleeves: 'short' }); person.noHit = true;
    boat.root.add(person.root);
    scene.add(boat.root);
    return { boat, person, z0, z1, z: z0 + s0, dir: 1, lane: (Math.random() - 0.5) * RIVER_HALF * 0.6, pause: 0 };
  });
  const travellers = buildTravellers(scene, hooks);
  const play = buildPlay(scene, village, hooks);

  const dogs = [
    new Dog('#c8945a', '#e8d2b0', false, { x: roadX(10) + 3, z: 10 }),
    new Dog('#5b4030', '#d9c6a8', true, { x: roadX(34) - 3, z: 34 }),
  ];
  // every other village has its own dog or two
  const DOGC = [['#d8a868', '#f2e2c8'], ['#3a3230', '#c8b8a0'], ['#a8744a', '#e8d4b8'], ['#e8e0d0', '#f6f2ea'], ['#6a4a32', '#d8c4a8']];
  [layout.nv, layout.rv, layout.bv, layout.tv, layout.mh, layout.ne, layout.pg, EH].forEach((v, i) => { if (v) dogs.push(new Dog(...DOGC[i % DOGC.length], false, { x: v.x + 6, z: v.z + 4 }, { x: v.x, z: v.z })); });
  for (const d of dogs) scene.add(d.root);

  return {
    villagers,
    dogs,
    setWeather(w) { for (const v of villagers) v.setWeather(w); kids.setWeather(w); travellers.setWeather(w); play.setWeather(w); },
    travellers,
    cricket: play.cricket,
    update(dt, boy) {
      for (const v of villagers) {
        if (v.local) {
          const far = Math.abs(v.p.x - boy.x) + Math.abs(v.p.z - boy.z) > 170;
          v.person.root.visible = !far;
          if (far) continue;
        }
        v.update(dt, boy);
      }
      kids.update(dt, boy);
      for (const r of rowers) {
        const far = Math.abs(r.z - boy.z) > 220;
        r.boat.root.visible = !far;
        if (far) continue;
        r.pause -= dt;
        const speed = r.pause > 0 ? 0 : 1.3;
        r.z += r.dir * speed * dt;
        if (r.z > r.z1 || r.z < r.z0) { r.dir *= -1; r.pause = 6; r.z = Math.max(r.z0, Math.min(r.z1, r.z)); }
        const x = riverX(r.z) + r.lane, xa = riverX(r.z + r.dir) + r.lane;
        r.boat.root.position.set(x, WATER_Y + WATER.off, r.z);
        r.boat.root.rotation.y = Math.atan2(xa - x, r.dir);
        r.boat.update(dt, speed, 0, true);
        poseRower(r.person, r.boat);
      }
      travellers.update(dt, boy);
      play.update(dt, boy);
      for (const d of dogs) d.update(dt, boy);
    },
    // people a vehicle can knock over
    hittables() {
      const o = [];
      for (const v of villagers) if (v.person.root.visible) o.push({ x: v.p.x, z: v.p.z, person: v.person });
      for (const t of travellers.list) if (t.kind === 'walker' && t.holder.visible) o.push({ x: t.p.x, z: t.p.z, person: t.person });
      return o;
    },
    colliders() {
      return [...villagers.filter((v) => !(v.person.fallT > 0) && !v.person.gone).map((v) => ({ kind: 'c', x: v.p.x, z: v.p.z, r: 0.28, person: true })), ...dogs.map((d) => ({ kind: 'c', x: d.p.x, z: d.p.z, r: 0.3, beast: true })), ...travellers.colliders()];
    },
  };
}

// ---------------- the school: kids at play, two on the swings, a teacher watching ----------------
function buildSchool(scene) {
  const S = layout.school;
  const yard = { x: S.x - 9, z: S.z };
  const lw = (lx, lz) => localToWorld(S, lx, lz);
  const uniforms = [
    { dress: 'shorts', top: '#f4f4f0', bottom: '#2a3a6a', sleeves: 'short' },
    { dress: 'saree', top: '#f4f4f0', bottom: '#2a3a6a', pallu: false, braids: true, veil: false },
  ];
  const skins = ['#8a5a3c', '#7a4c33', '#93603f', '#6f4834', '#86573b'];
  const kids = [];
  for (let i = 0; i < 9; i++) {
    const u = uniforms[i % 2];
    const p = new Person({ ...u, k: 0.6 + (i % 3) * 0.05, headScale: 1.26, skin: skins[i % skins.length] });
    scene.add(p.root);
    kids.push({ p, x: yard.x + (Math.random() - 0.5) * 8, z: yard.z + (Math.random() - 0.5) * 8, face: Math.random() * 6, target: null, wait: Math.random() * 2, speed: 0, role: i < 2 ? 'swing' : 'play', i });
  }
  const teacher = new Person({ dress: 'saree', k: 0.94, top: '#2f5f8f', bottom: '#3c7a9a', veil: false, skin: '#80523a' });
  scene.add(teacher.root);
  const tPos = lw(2, 4.6);
  // swing pivots
  const sw = lw(-5, 12);
  const swingRot = S.rot + Math.PI / 2;
  const seatOff = (lx) => ({ x: sw.x + lx * Math.cos(swingRot), z: sw.z - lx * Math.sin(swingRot) });
  const verandah = [-5, -3, -1, 1, 3, 5].map((lx) => lw(lx, 4.4));
  let mode = 'day';
  return {
    setWeather(w) { mode = w.night ? 'night' : w.rain ? 'rain' : 'day'; },
    update(dt, boy) {
      const far = Math.abs(boy.x - yard.x) + Math.abs(boy.z - yard.z) > 180;
      const show = mode !== 'night';
      teacher.root.visible = show;
      for (const k of kids) k.p.root.visible = show;
      if (!show || far) return;
      teacher.root.position.set(tPos.x, groundHeight(tPos.x, tPos.z), tPos.z);
      teacher.root.rotation.y = S.rot + Math.PI;
      teacher.update(dt, 0, 'idle');
      for (const k of kids) {
        let action = 'walk', speed = 0;
        if (k.role === 'swing' && mode === 'day') {
          const seat = seatOff(k.i === 0 ? -0.75 : 0.75);
          const a = Math.sin(k.p.t * 2.2) * 0.55;
          const L = 1.95;
          const fx = Math.sin(swingRot + Math.PI / 2), fz = Math.cos(swingRot + Math.PI / 2);
          const gy = heightAt(seat.x, seat.z);
          k.p.root.position.set(seat.x + fx * Math.sin(a) * L, gy + 2.5 - Math.cos(a) * L + 0.05, seat.z + fz * Math.sin(a) * L);
          k.p.root.rotation.set(0, swingRot + Math.PI / 2, 0);
          k.p.seatH = 0;
          k.p.update(dt, 0, 'swing');
          k.x = seat.x; k.z = seat.z;
          continue;
        }
        if (mode === 'rain') {
          // wait under the verandah till it stops
          const v = verandah[k.i % verandah.length];
          const d = Math.hypot(v.x - k.x, v.z - k.z);
          if (d > 0.3) { speed = 2.2; k.x += ((v.x - k.x) / d) * speed * dt; k.z += ((v.z - k.z) / d) * speed * dt; k.face = Math.atan2(v.x - k.x, v.z - k.z); }
          else { action = 'idle'; k.face = S.rot + Math.PI * (k.i % 2 ? 1 : 0.8); }
        } else {
          k.wait -= dt;
          if (!k.target || k.wait > 0) {
            if (k.wait <= 0) {
              const a = Math.random() * 6.28, r = Math.random() * 7;
              k.target = { x: yard.x + Math.cos(a) * r, z: yard.z + Math.sin(a) * r };
            } else action = k.i % 3 === 0 ? 'play' : 'idle';
          }
          if (k.target && k.wait <= 0) {
            const d = Math.hypot(k.target.x - k.x, k.target.z - k.z);
            if (d < 0.4) { k.target = null; k.wait = 0.5 + Math.random() * 2.5; }
            else {
              speed = 2.6 + (k.i % 2) * 0.5;
              const p = { x: k.x + ((k.target.x - k.x) / d) * speed * dt, z: k.z + ((k.target.z - k.z) / d) * speed * dt };
              resolveCollisions(p, 0.2, undefined, true);
              const bx = p.x - boy.x, bz = p.z - boy.z, bd = Math.hypot(bx, bz);
              if (bd < 0.6) { p.x = boy.x + (bx / bd) * 0.6; p.z = boy.z + (bz / bd) * 0.6; }
              k.x = p.x; k.z = p.z;
              k.face = Math.atan2(k.target.x - k.x, k.target.z - k.z);
            }
          }
        }
        k.speed += (speed - k.speed) * damp(dt, 8);
        k.p.root.position.set(k.x, groundHeight(k.x, k.z), k.z);
        k.p.root.rotation.y = k.face;
        k.p.setGear('none');
        k.p.update(dt, k.speed, action);
      }
    },
  };
}

// ---------------- travellers on the road: cyclists and a bullock cart ----------------
// out along a list of points (keeping to the left side of the road) and back again
// the shrine bus's finery: tall saffron pennants on the roof corners, a string of little flags along the roof,
// and a marigold garland swagged across the front, so it's known from a long way off
function shrineDress(veh) {
  const roof = 3.32, L = veh.len, W = veh.half * 2;
  const saffron = new THREE.MeshStandardMaterial({ color: '#f07a12', roughness: 0.8, side: THREE.DoubleSide });
  const pole = new THREE.MeshStandardMaterial({ color: '#d8c8a0', roughness: 0.6 });
  const tri = (w, h) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -h, 0, 0, -h / 2, -w], 3)); g.computeVertexNormals(); return g; };
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const ph = sz > 0 ? 1.5 : 1.1;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, ph, 6), pole); p.position.set(sx * (W / 2 - 0.15), roof + ph / 2, sz * (L / 2 - 0.5)); veh.root.add(p);
    const f = new THREE.Mesh(tri(0.9, 0.55), saffron); f.position.set(sx * (W / 2 - 0.15), roof + ph, sz * (L / 2 - 0.5)); veh.root.add(f);
  }
  // bunting along each side of the roof, between the poles
  const bunt = new THREE.MeshStandardMaterial({ color: '#f2b21a', roughness: 0.8, side: THREE.DoubleSide });
  const flag = new THREE.PlaneGeometry(0.22, 0.2);
  for (const sx of [1, -1]) for (let i = 0; i < 10; i++) {
    const z = -(L / 2 - 0.5) + ((L - 1) * (i + 0.5)) / 10, y = roof + 0.95 - Math.sin(((i + 0.5) / 10) * Math.PI) * 0.35;
    const f = new THREE.Mesh(flag, i % 2 ? saffron : bunt);
    f.position.set(sx * (W / 2 - 0.15), y - 0.1, z); f.rotation.y = Math.PI / 2; veh.root.add(f);
  }
  // the marigold garland: orange and yellow flowers in a swag across the front, under the windscreen
  const mari = [new THREE.MeshStandardMaterial({ color: '#f28a0e', roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: '#f6c21a', roughness: 0.9 })];
  const bead = new THREE.IcosahedronGeometry(0.075, 0);
  for (let i = 0; i <= 18; i++) {
    const u = i / 18, x = (u - 0.5) * (W - 0.2), y = 1.95 - Math.sin(u * Math.PI) * 0.35;
    const b = new THREE.Mesh(bead, mari[i % 2]); b.position.set(x, y, L / 2 + 0.06); veh.root.add(b);
  }
}
// (round: a turning place at the far end, { x, z, r }: it's driven round there rather than turned on the spot)
function polyLoop(points, off, round = null) {
  const P = points.map(([x, z]) => pt(x, z));
  const side = (list, o) => list.map((p, i) => {
    const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return pt(p.x + (dz / l) * o, p.z - (dx / l) * o);
  });
  const go = side(P, off), back = side([...P].reverse(), off);
  if (round) {
    const out = (p) => Math.hypot(p.x - round.x, p.z - round.z) > round.r, ang = (p) => Math.atan2(p.z - round.z, p.x - round.x);
    while (go.length > 2 && !out(go[go.length - 1])) go.pop();
    while (back.length > 2 && !out(back[0])) back.shift();
    // round the far side of it, whichever way that is
    const a = ang(go[go.length - 1]), full = Math.PI * 2, d = (((ang(back[0]) - a) % full) + full) % full, sweep = d > Math.PI ? d : d - full;
    const arc = []; for (let i = 1; i < 14; i++) arc.push(pt(round.x + Math.cos(a + (sweep * i) / 14) * round.r, round.z + Math.sin(a + (sweep * i) / 14) * round.r));
    go.push(...arc.slice(0, 7)); back.unshift(...arc.slice(7));
  }
  const pts = [...go, ...back];
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const total = seg[seg.length - 1] + Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z);
  const half = seg[go.length - 1];
  pts.push(pts[0]); seg.push(total);
  return {
    total, half, pts: go,
    at(s, out) {
      s = ((s % total) + total) % total;
      let lo = 0, hi = seg.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (seg[m] < s) lo = m; else hi = m; }
      const a = pts[lo], b = pts[hi], t = (s - seg[lo]) / (seg[hi] - seg[lo] || 1);
      out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t;
      return out;
    },
  };
}
function roadLoop(off) {
  const go = [];
  for (let z = -104; z <= NV.z - 3; z += 6) go.push(pt(roadX(z) + off, z));
  for (let x = roadX(NV.z) - 3; x > NV.x + 14; x -= 6) go.push(pt(x, NV.z - off));
  const back = [];
  for (let x = NV.x + 14; x < roadX(NV.z) - 3; x += 6) back.push(pt(x, NV.z + off));
  for (let z = NV.z - 3; z >= -104; z -= 6) back.push(pt(roadX(z) - off, z));
  const pts = [...go, pt(NV.x + 12, NV.z), ...back, pt(roadX(-106), -106)];
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const total = seg[seg.length - 1] + Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z);
  pts.push(pts[0]); seg.push(total);
  return {
    total,
    at(s, out) {
      s = ((s % total) + total) % total;
      let i = 1;
      while (i < seg.length - 1 && seg[i] < s) i++;
      const a = pts[i - 1], b = pts[i], t = (s - seg[i - 1]) / (seg[i] - seg[i - 1] || 1);
      out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t;
      return out;
    },
  };
}
// the bullocks' walk: a slow, heavy four-beat stride, heads nodding with each step, the bells swinging
function bullStep(b, speed, dt) {
  const sp = Math.abs(speed);
  b.ph = (b.ph ?? Math.random() * 6) + sp * dt * 4.6;
  const amp = Math.min(1, sp * 1.5) * 0.36;
  for (const l of b.legs) {
    const ph = b.ph + l.ph;
    l.hip.rotation.x = (l.front ? 0.03 : -0.03) + Math.sin(ph) * amp;
    l.knee.rotation.x = Math.max(0, -Math.cos(ph)) * 0.8 * Math.min(1, sp * 2);
  }
  b.neck.rotation.x = 0.14 + Math.sin(b.ph * 2) * 0.05 * Math.min(1, sp);
  b.body.position.y = (b.body.userData.y0 ??= b.body.position.y) + Math.abs(Math.sin(b.ph)) * 0.015 * Math.min(1, sp);
  b.tail.rotation.z = Math.sin(performance.now() * 0.002 + b.ph) * 0.3;
}
// the horse's trot: quick, springy, the diagonal pairs together, head bobbing
function horseStep(h, speed, dt) {
  const sp = Math.abs(speed);
  h.ph = (h.ph ?? 0) + sp * dt * 3.4;
  const amp = Math.min(1, sp * 0.7) * 0.42;
  h.legs.forEach((l, i) => {
    const diag = (l.front ? 0 : 1) ^ (i % 2) ? Math.PI : 0;
    const ph = h.ph + diag;
    l.hip.rotation.x = (l.front ? 0.03 : -0.03) + Math.sin(ph) * amp;
    l.knee.rotation.x = Math.max(0, -Math.cos(ph)) * 1.1 * Math.min(1, sp);
  });
  h.neck.rotation.x = 0.1 + Math.sin(h.ph * 2) * 0.06 * Math.min(1, sp);
  h.body.position.y = (h.body.userData.y0 ??= h.body.position.y) + Math.abs(Math.sin(h.ph)) * 0.05 * Math.min(1, sp / 2);
  h.tail.rotation.x = 0.2 + Math.sin(performance.now() * 0.003) * 0.08;
}
// a bullock cart the boy can drive, parked: the same cart and pair of bullocks as on the roads (see addCart)
export function makeBullockCart(coat = '#ece6da') {
  const vroot = new THREE.Group();
  const cart = cartModel();
  cart.g.position.z = -2.2;
  vroot.add(cart.g);
  const bulls = [-0.55, 0.55].map((x) => { const c = makeCow(coat); c.g.position.set(x, 0, 2.0); c.g.scale.setScalar(0.92); vroot.add(c.g); return c; });
  return {
    kind: 'cart', root: vroot, tyres: cart.wheels, driverSeat: new THREE.Vector3(0, 1.0, -1.35), seats: [], len: 6.6, half: 0.95, wheelR: 0.72,
    update(dt, speed) {
      for (const w of cart.wheels) w.rotation.x += (speed * dt) / 0.72;
      for (const b of bulls) bullStep(b, speed, dt);
    },
  };
}
// a tonga: a light two-wheeled carriage under a canopy, drawn by one horse at a brisk trot — the driver up
// front, passengers sitting back to back behind him
export function makeTonga(coat = '#7a4a2a', hood = '#2a2a2a') {
  const vroot = new THREE.Group();
  const g = new THREE.Group(); g.position.z = -1.0; vroot.add(g);
  const wood = mat('#7a5232'), dark = mat('#3e2b1d'), brass = sharedMat('std', THREE.MeshStandardMaterial, { color: hex('#c8a04a'), metalness: 0.8, roughness: 0.3 }), cloth = mat(hood, 0.9), cushion = mat('#a8322a', 0.8);
  const steel = mat('#8a8c90', 0.4), red = mat('#8a2a22', 0.5);
  part(new THREE.BoxGeometry(1.2, 0.06, 1.7), wood, g, 0, 1.0, 0);
  // the seats: buttoned cushions with a rolled front edge, back to back against a slatted rest with a brass rail
  for (const [z, d] of [[0.45, 0.6], [-0.45, 0.55]]) {
    part(new THREE.BoxGeometry(1.1, 0.1, d), cushion, g, 0, 1.11, z); part(rod([-0.55, 1.13, z + Math.sign(z) * d / 2], [0.55, 1.13, z + Math.sign(z) * d / 2], 0.045, 8), cushion, g);
    for (const x of [-0.36, -0.12, 0.12, 0.36]) for (const o of [-0.12, 0.1]) part(sphereGeo(0.016, 8, 6), brass, g, x, 1.163, z + o);
  }
  for (const y of [1.24, 1.36, 1.48]) part(new THREE.BoxGeometry(1.1, 0.08, 0.03), wood, g, 0, y, 0);
  for (const x of [-0.54, 0, 0.54]) part(new THREE.BoxGeometry(0.05, 0.44, 0.05), dark, g, x, 1.24, 0);
  part(rod([-0.56, 1.56, 0], [0.56, 1.56, 0], 0.016, 8), brass, g);
  // the footboard behind on its iron straps, the splashboard curving up in front of the driver's feet
  part(new THREE.BoxGeometry(1.0, 0.035, 0.4), wood, g, 0, 0.7, -1.05); for (const x of [-0.4, 0.4]) part(pipe([[x, 0.98, -0.82], [x, 0.76, -0.86], [x, 0.68, -0.9], [x, 0.68, -1.22]], 0.014, 6), steel, g);
  part(sheet(6, 1, (i, j) => { const t = i / 6; return [(j ? 0.5 : -0.5), 0.74 + t * t * 0.42, 0.86 + t * 0.34]; }, { flip: true }), sharedMat('std', THREE.MeshStandardMaterial, { color: hex('#5a3a24'), roughness: 0.7, side: THREE.DoubleSide }), g);
  for (const sx of [-1, 1]) {
    // the sides: a painted board under a dark rail, a line of brass studs, a lamp, the hood's posts
    part(new THREE.BoxGeometry(0.035, 0.2, 1.66), red, g, sx * 0.6, 1.12, 0); part(new THREE.BoxGeometry(0.05, 0.035, 1.74), dark, g, sx * 0.605, 1.24, 0); part(new THREE.BoxGeometry(0.05, 0.03, 1.74), dark, g, sx * 0.605, 1.02, 0);
    for (let k = 0; k < 9; k++) part(sphereGeo(0.014, 6, 5), brass, g, sx * 0.62, 1.13, -0.72 + k * 0.18);
    for (const z of [-0.75, 0.75]) part(new THREE.CylinderGeometry(0.016, 0.018, 1.02, 8), brass, g, sx * 0.58, 1.74, z);
    part(new THREE.BoxGeometry(0.09, 0.13, 0.09), brass, g, sx * 0.66, 1.4, 0.8); part(new THREE.BoxGeometry(0.095, 0.08, 0.06), mat('#f2e2b0', 0.3), g, sx * 0.66, 1.4, 0.81); part(new THREE.ConeGeometry(0.06, 0.06, 4).rotateY(Math.PI / 4), brass, g, sx * 0.66, 1.495, 0.8);
    // leaf springs between the body and the axle
    for (let k = 0; k < 3; k++) part(pipe([[sx * 0.5, 0.94 - k * 0.022, -0.45 + k * 0.1], [sx * 0.5, 0.84 - k * 0.018, 0], [sx * 0.5, 0.94 - k * 0.022, 0.45 - k * 0.1]], 0.014, 4, 10), dark, g);
  }
  // the canopy: an arched hood right over both seats on brass hoops, with a scalloped fringe along each side
  const hoop = (a, k = 1) => [Math.cos(a) * 0.63 * k, 2.2 + Math.sin(a) * 0.3 * k];
  part(sheet(6, 14, (i, j) => { const [x, y] = hoop((j / 14) * Math.PI), z = -0.86 + i * (1.72 / 6); return [x, y + Math.abs(Math.sin((i / 3) * Math.PI)) * -0.012, z]; }), sharedMat('std', THREE.MeshStandardMaterial, { color: hex(hood), roughness: 0.9, side: THREE.DoubleSide }), g);
  for (const z of [-0.84, -0.28, 0.28, 0.84]) part(pipe(Array.from({ length: 9 }, (_, i) => [...hoop((i / 8) * Math.PI, Math.abs(z) > 0.5 ? 1.012 : 0.985), z]), 0.013, 6, 24), brass, g);
  const frill = ['#a8322a', '#d8a83a'].map((c) => sharedMat('std', THREE.MeshStandardMaterial, { color: hex(c), roughness: 0.8, side: THREE.DoubleSide }));
  for (const sx of [-1, 1]) for (let k = 0; k < 12; k++) part(new THREE.CircleGeometry(0.07, 8, Math.PI, Math.PI).rotateY(sx * Math.PI / 2), frill[k % 2], g, sx * 0.635, 2.2, -0.77 + k * 0.14);
  const wheels = [];
  for (const sx of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(sx * 0.72, 0.78, 0); g.add(w);
    part(torusGeo(0.735, 0.035, 6, 36).rotateY(Math.PI / 2), dark, w);
    part(new THREE.CylinderGeometry(0.774, 0.774, 0.045, 36, 1, true).rotateZ(Math.PI / 2), steel, w); // the iron tyre
    // tapered spokes, turned a little out to the rim, round a brass-capped hub
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; part(rod([sx * 0.05, Math.cos(a) * 0.08, Math.sin(a) * 0.08], [0, Math.cos(a) * 0.72, Math.sin(a) * 0.72], 0.022, 7, 0.015), k % 2 ? wood : red, w); }
    part(new THREE.CylinderGeometry(0.075, 0.1, 0.2, 14).rotateZ(-sx * Math.PI / 2), dark, w); part(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12).rotateZ(Math.PI / 2), brass, w, sx * 0.11, 0, 0); part(torusGeo(0.098, 0.01, 5, 16).rotateY(Math.PI / 2), brass, w, -sx * 0.07, 0, 0);
    wheels.push(w);
  }
  part(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8).rotateZ(Math.PI / 2), steel, g, 0, 0.78, 0);
  // the shafts: bent wood from under the seat forward either side of the horse to its harness, and the traces
  for (const sx of [-1, 1]) { part(pipe([[sx * 0.42, 0.98, 0.5], [sx * 0.4, 1.0, 1.0], [sx * 0.36, 1.12, 1.9], [sx * 0.36, 1.16, 3.0], [sx * 0.3, 1.14, 3.25]], 0.028, 7, 30), wood, g); part(rod([sx * 0.37, 1.1, 1.75], [sx * 0.37, 1.1, 1.82], 0.036, 8), brass, g); }
  part(new THREE.BoxGeometry(0.8, 0.05, 0.05), wood, g, 0, 1.0, 1.0);
  consolidateFlat(g, 'tonga'); wheels.forEach((w, i) => consolidateFlat(w, `tongaW${i}`)); // (few draws, and every tonga shares the shapes)
  const horse = makeHorse(coat);
  horse.g.position.set(0, 0, 1.75); vroot.add(horse.g);
  return {
    kind: 'cart', tonga: true, root: vroot, tyres: wheels, driverSeat: new THREE.Vector3(0, 1.1, -0.55), seats: [], len: 4.8, half: 0.85, wheelR: 0.78,
    update(dt, speed) {
      for (const w of wheels) w.rotation.x += (speed * dt) / 0.78;
      horseStep(horse, speed, dt);
    },
  };
}
function cartModel() {
  // a country bullock cart: a slatted wooden bed with low side rails and upright stakes, a curved straw hood
  // over the back, two tall spoked wheels with iron tyres on a wooden axle, and the long pole running forward
  // between the bullocks to the yoke across their necks (just in front of the humps)
  const g = new THREE.Group();
  const wood = mat('#7a5232'), dark = mat('#3e2b1d'), iron = mat('#4a4846', 0.5), straw = mat('#c9a95e', 1);
  const straw2 = mat('#b08c44', 1), pale = mat('#8a6240');
  // the bed: planks of uneven colour laid over two long sills and cross-pieces, a carved board across the back
  for (let i = -3; i <= 3; i++) part(new THREE.BoxGeometry(0.19, 0.045, 2.3 + ((i * 7) % 3) * 0.02), i % 2 ? pale : wood, g, i * 0.2, 0.965, 0);
  for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.09, 0.1, 2.5), dark, g, sx * 0.5, 0.89, 0.05); for (const z of [-1.05, -0.35, 0.35, 1.05]) part(new THREE.BoxGeometry(1.5, 0.05, 0.08), dark, g, 0, 0.92, z);
  for (const sx of [-1, 1]) {
    part(rod([sx * 0.72, 1.34, -1.2], [sx * 0.7, 1.32, 1.18], 0.03, 7), dark, g); part(rod([sx * 0.71, 1.16, -1.15], [sx * 0.7, 1.15, 1.15], 0.02, 6), wood, g);
    for (let k = 0; k < 6; k++) part(rod([sx * 0.69, 0.96, -1.05 + k * 0.42], [sx * 0.72, 1.39 + (k % 2) * 0.03, -1.05 + k * 0.42], 0.024, 6, 0.02), wood, g);
    for (const z of [-0.6, 0.65]) part(torusGeo(0.034, 0.01, 5, 10), straw2, g, sx * 0.71, 1.33, z); // rope lashings
  }
  // the hood: a mat of straw arched right over the back on three bent bamboo hoops, its edge bound
  const arch = (a, k = 1) => [Math.cos(a) * 0.72 * k, 1.36 + Math.sin(a) * 0.56 * k];
  part(sheet(9, 16, (i, j) => { const [x, y] = arch((j / 16) * Math.PI, 1 + ((i + j) % 2) * 0.008), z = -1.16 + i * 0.145; return [x, y, z]; }), sharedMat('std', THREE.MeshStandardMaterial, { color: hex('#c0a058'), roughness: 1, side: THREE.DoubleSide }), g);
  for (const z of [-1.16, -0.51, 0.145]) part(pipe(Array.from({ length: 9 }, (_, i) => [...arch((i / 8) * Math.PI, z === -0.51 ? 0.975 : 1.015), z]), 0.02, 6, 26), z === -0.51 ? wood : straw2, g);
  for (const a of [0.5, 1.05, Math.PI / 2, Math.PI - 1.05, Math.PI - 0.5]) { const [x, y] = arch(a, 1.015); part(rod([x, y, -1.18], [x, y, 0.16], 0.011, 5), straw2, g); }
  // a load of hay up front, and a water pot slung under the bed
  part(sphereGeo(0.4, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.4, 0.46, 1.05), straw, g, 0.02, 0.98, 0.62); part(sphereGeo(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.3, 0.6, 1.1), straw2, g, -0.25, 1.08, 0.5);
  part(sphereGeo(0.13, 14, 10).scale(1, 0.9, 1), mat('#9a5230', 0.9), g, 0.25, 0.68, -0.85); part(new THREE.CylinderGeometry(0.05, 0.045, 0.06, 12), mat('#9a5230', 0.9), g, 0.25, 0.81, -0.85);
  const wheels = [];
  for (const sx of [-1, 1]) {
    const w = new THREE.Group();
    w.position.set(sx * 0.9, 0.72, 0);
    g.add(w);
    // felloes in six pieces with their joints, an iron tyre, twelve tapered spokes, a banded hub and its linchpin
    const rim = [[0.6, -0.045], [0.6, 0.045], [0.695, 0.05], [0.695, -0.05], [0.6, -0.045]].map(([a, b]) => new THREE.Vector2(a, b));
    part(new THREE.LatheGeometry(rim, 30).rotateZ(Math.PI / 2), wood, w);
    part(new THREE.CylinderGeometry(0.72, 0.72, 0.075, 34, 1, true).rotateZ(Math.PI / 2), iron, w); for (const o of [-1, 1]) part(new THREE.RingGeometry(0.692, 0.72, 34).rotateY(o * Math.PI / 2), iron, w, o * 0.0375, 0, 0);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.26; part(new THREE.BoxGeometry(0.102, 0.1, 0.012).translate(0, 0.647, 0).rotateX(a), dark, w); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; part(rod([sx * 0.03, Math.cos(a) * 0.1, Math.sin(a) * 0.1], [0, Math.cos(a) * 0.62, Math.sin(a) * 0.62], 0.034, 6, 0.024), k % 3 ? wood : pale, w); }
    part(new THREE.CylinderGeometry(0.1, 0.15, 0.32, 14).rotateZ(-sx * Math.PI / 2), dark, w); for (const [x, r] of [[0.13, 0.112], [-0.12, 0.147]]) part(torusGeo(r, 0.012, 5, 18).rotateY(Math.PI / 2), iron, w, sx * x, 0, 0);
    part(rod([sx * 0.18, -0.09, 0], [sx * 0.18, 0.09, 0], 0.012), iron, w);
    wheels.push(w);
  }
  part(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 8).rotateZ(Math.PI / 2), dark, g, 0, 0.72, 0);
  // the pole, up from the front of the bed between the bullocks to the yoke (cart z + 2.2 = the bullocks' frame)
  const p0 = new THREE.Vector3(0, 0.98, 1.1), p1 = new THREE.Vector3(0, 1.08, 4.85), mid = p0.clone().add(p1).multiplyScalar(0.5), len = p0.distanceTo(p1);
  const pole = part(new THREE.CylinderGeometry(0.045, 0.065, len, 8).rotateX(Math.PI / 2), wood, g, mid.x, mid.y, mid.z);
  pole.rotation.x = -Math.atan2(p1.y - p0.y, p1.z - p0.z);
  part(pipe([[-0.9, 1.08, 4.85], [-0.55, 1.17, 4.85], [-0.2, 1.1, 4.85], [0.2, 1.1, 4.85], [0.55, 1.17, 4.85], [0.9, 1.08, 4.85]], 0.05, 8, 30), wood, g); part(torusGeo(0.09, 0.022, 6, 14), straw2, g, 0, 1.1, 4.83); // the yoke, carved to sit on each neck, lashed to the pole
  for (const sx of [-0.3, -0.8, 0.3, 0.8]) part(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 5), dark, g, sx, 0.98, 4.85); // yoke pins
  consolidateFlat(g, 'cart'); wheels.forEach((w, i) => consolidateFlat(w, `cartW${i}`));
  return { g, wheels };
}
function buildTravellers(scene, hooks) {
  const list = [];
  const riders = [
    { o: { dress: 'dhoti', top: '#f1ece0', bottom: '#f4f1e8', headwear: 'turban', turban: '#ffffff', mustache: true, skin: '#6f4834' }, milk: true, v: 3.6, off: 1.2, s0: 0 },
    { o: { dress: 'pants', top: '#8fa6c4', bottom: '#3a3a42', skin: '#83553a', sleeves: 'short' }, v: 4.4, off: 1.0, s0: 180 },
    { o: { dress: 'saree', k: 0.92, top: '#7a2b6e', bottom: '#e0612b', veil: false, skin: '#80523a' }, v: 3.4, off: 1.3, s0: 360 },
    { o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#f4f4f0', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.8, off: 0.9, s0: 520, bag: true },
  ];
  for (const r of riders) {
    const holder = new THREE.Group();
    scene.add(holder);
    const bike = new Bicycle();
    holder.add(bike.root);
    const person = new Person(r.o); person.noHit = true;
    holder.add(person.root);
    if (r.milk) for (const sx of [-1, 1]) part(lathe([[0, 0], [0.12, 0], [0.13, 0.25], [0.08, 0.34], [0.06, 0.4]], 12), new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.8, roughness: 0.3 }), bike.frame, sx * 0.2, 0.3, -0.34);
    if (r.bag) part(new THREE.BoxGeometry(0.22, 0.26, 0.1), mat('#b8322b'), person.torso, 0, 0.3, -0.16);
    list.push({ kind: 'bike', holder, bike, person, loop: roadLoop(r.off), s: r.s0, v: r.v, speed: r.v, heading: 0, p: { x: 0, z: 0 }, bellCool: 0 });
  }
  // bullock carts creaking along, each with a farmer and his stick
  const addCart = (loop, s0, coat = '#ece6da', look = {}) => {
    const holder = new THREE.Group();
    scene.add(holder);
    const cart = cartModel();
    cart.g.position.z = -2.2;
    const vroot = new THREE.Group();
    vroot.add(cart.g);
    holder.add(vroot);
    const bulls = [-0.55, 0.55].map((x) => {
      const c = makeCow(coat);
      c.g.position.set(x, 0, 2.0);
      c.g.scale.setScalar(0.92);
      vroot.add(c.g);
      return c;
    });
    // the cart as a vehicle: its seat, size, and wheels and bullocks that move with its speed
    const veh = {
      kind: 'cart', root: vroot, tyres: cart.wheels, driverSeat: new THREE.Vector3(0, 1.0, -1.35), seats: [], len: 6.6, half: 0.95, wheelR: 0.72,
      update(dt, speed) {
        for (const w of cart.wheels) w.rotation.x += (speed * dt) / 0.72;
        for (const b of bulls) bullStep(b, speed, dt);
      },
    };
    const driver = new Person({ dress: 'dhoti', top: '#e9dcc3', bottom: '#f0ebe0', headwear: 'turban', turban: '#e07a1e', mustache: true, skin: '#6e4530', sleeves: 'short', ...look }); driver.noHit = true;
    driver.seatH = 0;
    driver.root.position.set(0, 1.0, -1.1);
    cart.g.add(driver.root);
    driver.root.position.z = 0.85;
    driver.prop('stick', true);
    list.push({ kind: 'cart', holder, cart, bulls, veh, riders: [], person: driver, loop, s: s0, v: 1.15, speed: 1.15, heading: 0, p: { x: 0, z: 0 } });
  };
  addCart(roadLoop(1.6), 260);
  // tongas: a horse at a brisk trot, the driver with his whip, a couple of passengers sitting back to back
  const addTonga = (loop, s0, coat = '#7a4a2a', hood = '#2a2a2a', look = {}) => {
    const holder = new THREE.Group();
    scene.add(holder);
    const veh = makeTonga(coat, hood);
    holder.add(veh.root);
    const driver = new Person({ dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', headwear: 'turban', turban: '#c4241c', mustache: true, skin: '#6e4530', ...look }); driver.noHit = true;
    driver.seatH = 0; driver.root.position.set(-0.22, 1.18, -0.5); veh.root.add(driver.root); driver.prop('stick', true);
    const riders = [0.25, -0.25].map((x, i) => {
      const q = new Person(i ? { dress: 'saree', k: 0.92, top: SAREES[(s0 | 0) % 6][0], bottom: SAREES[(s0 | 0) % 6][1], veil: true, skin: '#80523a' } : { dress: 'dhoti', top: SHIRTS[(s0 | 0) % 7], bottom: '#f4f1e8', headwear: 'cap', turban: '#f2efe6', mustache: true, skin: '#7a4c33' });
      q.noHit = true; q.seatH = 0; q.root.position.set(x, 1.18, -1.48); q.root.rotation.y = Math.PI; veh.root.add(q.root); return q;
    });
    list.push({ kind: 'cart', tonga: true, holder, cart: null, bulls: [], veh, riders, person: driver, loop, s: s0, v: 3.6, speed: 3.6, heading: 0, p: { x: 0, z: 0 } });
  };
  // tractors with trolleys trundling between the villages and the fields: hay, sugarcane, bricks
  const addTractor = (loop, s0, o, look = {}) => {
    const holder = new THREE.Group();
    scene.add(holder);
    const veh = makeTractor(o);
    veh.root.position.z = -veh.mid; // (centred on its place on the road, trolley and all)
    holder.add(veh.root);
    const driver = new Person({ dress: 'kurta', top: '#e9dcc3', bottom: '#f4f1e8', headwear: 'turban', turban: '#f2a41a', mustache: true, skin: '#6e4530', sleeves: 'short', ...look }); driver.noHit = true;
    driver.seatH = 0; driver.root.position.set(0, 1.26, -0.62); veh.root.add(driver.root);
    list.push({ kind: 'cart', tractor: true, holder, cart: null, bulls: [], veh, riders: [], person: driver, loop, s: s0, v: 4.6, speed: 4.6, heading: 0, p: { x: 0, z: 0 } });
  };
  // the new roads out to the far villages: cyclists, motorbikes and scooters, and people walking
  const along = (z0, z1, step = 10) => { const o = []; for (let z = z0; Math.sign(z1 - z0) * (z1 - z) > 0; z += Math.sign(z1 - z0) * step) o.push([roadX(z), z]); return o; };
  const [B1, B2, B3] = BRIDGES;
  const routes = {
    east: [...along(40, 150), [roadX(150) + 2, 150], [40, 152], [B1.aw.x, B1.aw.z], [B1.w.x, B1.w.z], [B1.e.x, B1.e.z], [B1.ae.x, B1.ae.z], EAST_BENDS.b1, [210, 145], [313, 179], [RV.x - 16, RV.z]],
    south: [...along(0, -150), [roadX(-150) + 2, -150], [20, -175], [B2.aw.x, B2.aw.z], [B2.w.x, B2.w.z], [B2.e.x, B2.e.z], [B2.ae.x, B2.ae.z], EAST_BENDS.b2, [221, -286], [BV.x - 16, BV.z]],
    north: [...along(150, 250), [roadX(250) + 2, 250], [35, 328], [B3.aw.x, B3.aw.z], [B3.w.x, B3.w.z], [B3.e.x, B3.e.z], [B3.ae.x, B3.ae.z], EAST_BENDS.b3, [221, 456], [TV.x - 16, TV.z]],
    main: along(-100, 175, 8),
    west: [...along(20, 175), [roadX(178) - 2, 178], [NV.x + 12, NV.z], [NV.x - 14, NV.z - 2], [-206, 160], [-232, 95], [-238, 10], [-356, 0], [-511, -40], [-629, -79], [MH.x + 16, MH.z]],
    ne: [[BV.x - 16, BV.z], [BV.x + 4, BV.z - 14], [346, -443], [350, -618], [NE.x, NE.z + 16]],
  };
  // the long lanes out to the new villages by the ring line
  if (layout.newRoads?.khet) routes.khet = layout.newRoads.khet;
  if (layout.newRoads?.rann) routes.rann = layout.newRoads.rann;
  if (layout.newRoads?.outer) routes.outer = layout.newRoads.outer;
  if (layout.newRoads?.canal) { routes.canal = layout.newRoads.canal; routes.canalBank = layout.newRoads.canalBank; }
  // the two new roads in to the canal country, and the long runs from home along them (round the edge of
  // Marudhar's square, clear of its stepwell; through Khetpura)
  if (layout.newRoads?.nahar) {
    routes.nahar = layout.newRoads.nahar; routes.kheri = layout.newRoads.kheri;
    routes.busN = [...routes.east, [RV.x - 6, RV.z - 16], [RV.x + 10, RV.z - 14], ...layout.newRoads.nahar];
    if (routes.khet) routes.jeepK = [...routes.north, ...routes.khet, ...layout.newRoads.kheri];
  }
  // the far north road, Dhaniyapur to Kheri Kalan
  if (layout.newRoads?.dk) routes.dk = layout.newRoads.dk;
  // the Seemant road, out from Rannvas to the three big villages
  if (layout.newRoads?.seem) routes.seem = layout.newRoads.seem;
  if (layout.newRoads?.haat) routes.haat = layout.newRoads.haat;
  // the farm tracks out across the canal plain, the canal's outer bank, and the jungle road
  (layout.newRoads?.farm ?? []).forEach((pts, i) => { routes['farm' + i] = pts; });
  if (layout.newRoads?.canalOuter) routes.canalOuter = layout.newRoads.canalOuter;
  if (layout.newRoads?.jungle) routes.jungle = layout.newRoads.jungle;
  const farmRoutes = Object.keys(routes).filter((k) => k.startsWith('farm'));
  // the shrine shuttle: from the village bus stop down the main road to the hilltop shrine, then all the way
  // up the hill road to the summit; it waits a while at each end and comes back
  routes.shrine = [...along(66, HILLTOP.z + 14, 10), ...SHRINE_ROAD.pts.map((q) => [q.x, q.z])];
  // the buses and jeeps take longer runs, linking several villages
  routes.busA = [...along(30, 150), [roadX(150) + 2, 150], [40, 152], [B1.aw.x, B1.aw.z], [B1.w.x, B1.w.z], [B1.e.x, B1.e.z], [B1.ae.x, B1.ae.z], EAST_BENDS.b1, [210, 145], [313, 179], [RV.x - 16, RV.z], [RV.x - 6, RV.z - 16], [326, -181], [BV.x + 14, BV.z + 6], [BV.x - 16, BV.z], [221, -286], EAST_BENDS.b2, [B2.ae.x, B2.ae.z], [B2.e.x, B2.e.z], [B2.w.x, B2.w.z], [B2.aw.x, B2.aw.z], [20, -175], [roadX(-150) + 2, -150], ...along(-150, 10)];
  routes.busB = routes.west;
  routes.jeepA = [...along(60, 250), [roadX(250) + 2, 250], [35, 328], [B3.aw.x, B3.aw.z], [B3.w.x, B3.w.z], [B3.e.x, B3.e.z], [B3.ae.x, B3.ae.z], EAST_BENDS.b3, [221, 456], [TV.x - 16, TV.z], [TV.x + 12, TV.z], [TV.x + 28, TV.z + 8], [345, 345], [RV.x - 6, RV.z + 16]];
  routes.jeepB = [...along(0, -150), [roadX(-150) + 2, -150], [20, -175], [B2.aw.x, B2.aw.z], [B2.w.x, B2.w.z], [B2.e.x, B2.e.z], [B2.ae.x, B2.ae.z], EAST_BENDS.b2, [221, -286], ...routes.ne];
  // every route crosses the railway square on, the way the roads were laid (see squareCrossings in world.js)
  for (const k of Object.keys(routes)) squareCrossings(routes[k]);
  const motorRiders = [
    { route: 'east', kind: Moped, o: { dress: 'pants', top: '#c8323a', bottom: '#3a3a42', skin: '#7a4c33', sleeves: 'short', mustache: true }, v: 8, s0: 30 },
    { route: 'south', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#1e6fa8', bottom: '#f2b705', veil: false, skin: '#80523a' }, v: 7, s0: 90 },
    { route: 'north', kind: Moped, o: { dress: 'pants', top: '#f2efe6', bottom: '#5b5246', skin: '#6f4834', sleeves: 'short', mustache: true, headwear: 'cap', turban: '#f2efe6' }, v: 8.5, s0: 50 },
    { route: 'east', kind: Scooter, o: { dress: 'pants', top: '#8fa6c4', bottom: '#2a2a32', skin: '#83553a', sleeves: 'short' }, v: 7.5, s0: 260 },
    { route: 'south', kind: Bicycle, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'turban', turban: '#e07a1e', mustache: true }, v: 3.8, s0: 200 },
    { route: 'north', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#e0612b', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.4, s0: 120 },
    { route: 'east', kind: Bicycle, o: { dress: 'saree', k: 0.92, top: '#2e8b57', bottom: '#c2185b', veil: false, skin: '#86573b' }, v: 3.4, s0: 150 },
    ...(routes.khet ? [{ route: 'khet', kind: Moped, o: { dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', skin: '#7a4c33', beard: true, mustache: true, headwear: 'turban', turban: '#f2a41a' }, v: 8, s0: 200 }] : []),
    ...(routes.outer ? [{ route: 'outer', kind: Moped, o: { dress: 'kurta', top: '#c9d8e8', bottom: '#f4f1e8', skin: '#7f5238', mustache: true, headwear: 'cap', turban: '#f2efe6' }, v: 7.5, s0: 600 }, { route: 'outer', kind: Bicycle, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#2e8b57', skin: '#6e4530', sleeves: 'short', mustache: true }, v: 3.6, s0: 1500 }] : []),
    ...(routes.rann ? [{ route: 'rann', kind: Bicycle, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'turban', turban: '#c4241c', mustache: true }, v: 3.8, s0: 300 }] : []),
    // out round the far villages and on the country roads
    ...(routes.outer ? [
      { route: 'outer', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#2e8b57', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.2 },
      { route: 'outer', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#f6f2e8', bottom: '#c4241c', veil: false, skin: '#80523a' }, v: 7 },
      { route: 'outer', kind: Bicycle, o: { dress: 'dhoti', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#6f4834', mustache: true, sleeves: 'short' }, v: 3.6 },
    ] : []),
    ...(routes.khet ? [{ route: 'khet', kind: Bicycle, o: { dress: 'kurta', top: '#c9d8e8', bottom: '#f4f1e8', skin: '#7a4c33', beard: true, mustache: true, headwear: 'turban', turban: '#1e6fa8' }, v: 4 }] : []),
    ...(routes.rann ? [{ route: 'rann', kind: Moped, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'turban', turban: '#ffffff', mustache: true }, v: 8 }] : []),
    // the canal country: cyclists along the bank track, motorbikes and a scooter on the road in from Noorpur
    ...(routes.canal ? [
      { route: 'canal', kind: Bicycle, o: { dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', skin: '#7a4c33', mustache: true, headwear: 'turban', turban: '#f2a41a' }, v: 4.2 },
      { route: 'canal', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#ffffff', bottom: '#1e3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.6 },
      { route: 'canal', kind: Bicycle, o: { dress: 'saree', k: 0.92, top: '#e85fc8', bottom: '#7a2b6e', veil: false, skin: '#86573b' }, v: 3.5 },
      { route: 'canal', kind: Moped, o: { dress: 'pants', top: '#8fa6c4', bottom: '#2a2a32', skin: '#83553a', sleeves: 'short', mustache: true }, v: 8 },
      { route: 'canal', kind: Moped, o: { dress: 'kurta', top: '#c9d8e8', bottom: '#f4f1e8', skin: '#7f5238', beard: true, headwear: 'turban', turban: '#1e6fa8' }, v: 7.5 },
      { route: 'canal', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#f2b705', bottom: '#c4241c', veil: false, skin: '#80523a' }, v: 7 },
      { route: 'canalBank', kind: Bicycle, o: { dress: 'dhoti', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#6f4834', mustache: true, sleeves: 'short' }, v: 3.8 },
      { route: 'canalBank', kind: Bicycle, o: { dress: 'pants', top: '#c8323a', bottom: '#3a3a42', skin: '#7a4c33', sleeves: 'short' }, v: 4.4 },
      { route: 'canalBank', kind: Moped, o: { dress: 'pants', top: '#f2efe6', bottom: '#5b5246', skin: '#6f4834', sleeves: 'short', headwear: 'cap', turban: '#f2efe6' }, v: 7.5 },
    ] : []),
    ...(routes.nahar ? [
      { route: 'nahar', kind: Moped, o: { dress: 'pants', top: '#2e8b57', bottom: '#3a3a42', skin: '#7a4c33', sleeves: 'short', mustache: true }, v: 8.5 },
      { route: 'nahar', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#e85fc8', bottom: '#7a2b6e', veil: false, skin: '#86573b' }, v: 7.5 },
      { route: 'nahar', kind: Bicycle, o: { dress: 'kurta', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#6f4834', headwear: 'turban', turban: '#e07a1e', mustache: true }, v: 4 },
      { route: 'nahar', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#1e6fa8', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.5 },
      { route: 'kheri', kind: Moped, o: { dress: 'kurta', top: '#c9d8e8', bottom: '#f4f1e8', skin: '#7f5238', beard: true, headwear: 'turban', turban: '#c4241c' }, v: 8 },
      { route: 'kheri', kind: Bicycle, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'cap', turban: '#f2efe6' }, v: 3.8 },
      { route: 'kheri', kind: Bicycle, o: { dress: 'saree', k: 0.92, top: '#f2b705', bottom: '#c4241c', veil: false, skin: '#80523a' }, v: 3.6 },
    ] : []),
    // the far north road: a motorbike, a scooter, two cyclists
    ...(routes.dk ? [
      { route: 'dk', kind: Moped, o: { dress: 'kurta', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#7a4c33', mustache: true, headwear: 'turban', turban: '#e07a1e' }, v: 8.5 },
      { route: 'dk', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#2e8b57', bottom: '#f2b705', veil: false, skin: '#86573b' }, v: 7.5 },
      { route: 'dk', kind: Bicycle, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'cap', turban: '#f2efe6', mustache: true }, v: 3.8 },
      { route: 'dk', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#c4241c', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.4 },
    ] : []),
    // the Seemant road: busy, it links three big villages
    ...(routes.seem ? [
      { route: 'seem', kind: Moped, o: { dress: 'kurta', top: '#f4f2ec', bottom: '#f4f1e8', skin: '#7a4c33', beard: true, mustache: true, headwear: 'turban', turban: '#f2a41a' }, v: 8.5 },
      { route: 'seem', kind: Moped, o: { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'turban', turban: '#e0612b', mustache: true }, v: 8 },
      { route: 'seem', kind: Scooter, o: { dress: 'saree', k: 0.92, top: '#e85fc8', bottom: '#f2b705', veil: false, skin: '#86573b' }, v: 7.5 },
      { route: 'seem', kind: Scooter, o: { dress: 'pants', top: '#8fa6c4', bottom: '#2a2a32', skin: '#83553a', sleeves: 'short', mustache: true }, v: 7.5 },
      { route: 'seem', kind: Bicycle, o: { dress: 'dhoti', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#6f4834', mustache: true, sleeves: 'short', headwear: 'turban', turban: '#c4241c' }, v: 3.8 },
      { route: 'seem', kind: Bicycle, o: { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#f2c21a', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, v: 4.5 },
      { route: 'seem', kind: Bicycle, o: { dress: 'saree', k: 0.92, top: '#2e8b57', bottom: '#c2185b', veil: false, skin: '#80523a' }, v: 3.5 },
      { route: 'seem', kind: Bicycle, post: true, o: { dress: 'pants', top: '#b8a06a', bottom: '#8a7448', headwear: 'cap', turban: '#b8a06a', mustache: true, skin: '#7a4c33', sleeves: 'short' }, v: 3.7 },
    ] : []),
    // the postmen on their rounds: khaki, a cap, a satchel, a red India Post bag on the carrier
    { route: 'west', kind: Bicycle, post: true, o: { dress: 'pants', top: '#b8a06a', bottom: '#8a7448', headwear: 'cap', turban: '#b8a06a', mustache: true, skin: '#7a4c33', sleeves: 'short' }, v: 3.6 },
    { route: 'east', kind: Bicycle, post: true, o: { dress: 'pants', top: '#b8a06a', bottom: '#8a7448', headwear: 'cap', turban: '#b8a06a', skin: '#6e4530', sleeves: 'short' }, v: 3.6 },
    ...(routes.canal ? [{ route: 'canal', kind: Bicycle, post: true, o: { dress: 'pants', top: '#b8a06a', bottom: '#8a7448', headwear: 'cap', turban: '#b8a06a', mustache: true, skin: '#83553a', sleeves: 'short' }, v: 3.8 }] : []),
    { route: 'ne', kind: Moped, o: { dress: 'pants', top: '#e0612b', bottom: '#3a3a42', skin: '#7a4c33', sleeves: 'short' }, v: 8 },
    { route: 'ne', kind: Bicycle, o: { dress: 'saree', k: 0.92, top: '#1e6fa8', bottom: '#f2b705', veil: false, skin: '#86573b' }, v: 3.4 },
    { route: 'west', kind: Scooter, o: { dress: 'pants', top: '#f2efe6', bottom: '#4a4a52', skin: '#83553a', sleeves: 'short', mustache: true }, v: 7.5 },
    { route: 'west', kind: Bicycle, o: { dress: 'dhoti', top: '#dfe6ea', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'cap', turban: '#f2efe6' }, v: 3.8 },
  ];
  // and more on every road, so the way between villages is never deserted: a cyclist or two each way, a motorbike
  {
    const CY = [
      { dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: '#6e4530', headwear: 'turban', turban: '#e07a1e', mustache: true, sleeves: 'short' },
      { dress: 'shorts', k: 0.72, headScale: 1.2, top: '#2e8b57', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' },
      { dress: 'saree', k: 0.92, top: '#c4241c', bottom: '#f2b705', veil: false, skin: '#80523a' },
      { dress: 'kurta', top: '#e9dcc3', bottom: '#f4f1e8', skin: '#7a4c33', mustache: true, headwear: 'cap', turban: '#f2efe6' },
      { dress: 'pants', top: '#8fa6c4', bottom: '#3a3a42', skin: '#83553a', sleeves: 'short' },
    ];
    let i = 0;
    for (const route of ['main', 'east', 'south', 'north', 'west', 'ne', 'khet', 'rann', 'outer', 'outer', 'dk', 'nahar', 'kheri', 'canal', 'seem', 'seem', 'haat', 'haat', 'haat', ...farmRoutes, 'canalOuter', 'jungle', 'jungle']) {
      if (!routes[route]) continue;
      motorRiders.push({ route, kind: Bicycle, o: CY[i % CY.length], v: 3.4 + (i % 4) * 0.35 });
      if (i % 3 === 0) motorRiders.push({ route, kind: i % 2 ? Scooter : Moped, o: CY[(i + 3) % CY.length], v: 7.5 + (i % 3) * 0.5 });
      i++;
    }
  }
  for (const r of motorRiders) {
    const holder = new THREE.Group();
    scene.add(holder);
    const bike = new r.kind();
    consolidate(bike.root);
    holder.add(bike.root);
    const person = new Person(r.o); person.noHit = true;
    holder.add(person.root);
    if (r.post) {
      // the mail bag strapped on behind, and a satchel on the hip
      const bagT = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#c4241c'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#f2d23a'; g.font = 'bold 18px Arial'; g.textAlign = 'center'; g.fillText('POST', 64, 28); g.font = '16px Arial'; g.fillText('MAIL', 64, 50); return c; })());
      bagT.colorSpace = THREE.SRGBColorSpace;
      part(new THREE.BoxGeometry(0.36, 0.28, 0.42), new THREE.MeshStandardMaterial({ map: bagT, roughness: 0.8 }), bike.root, 0, 0.98, -0.5);
      part(new THREE.BoxGeometry(0.22, 0.24, 0.08), mat('#6a4a2a'), person.torso, 0.18, 0.12, 0.02);
    }
    const loop = polyLoop(routes[r.route], 1.2);
    list.push({ kind: 'bike', motor: r.kind !== Bicycle, holder, bike, person, loop, s: ((motorRiders.indexOf(r) * 0.618 + 0.11) % 1) * loop.total, v: r.v, speed: r.v, heading: 0, p: { x: 0, z: 0 }, bellCool: 0 });
  }
  const walkers = [
    { route: 'east', o: { dress: 'saree', k: 0.93, top: '#d4a017', bottom: '#b3202c', veil: true, skin: '#80523a' }, carry: 'potHead', s0: 40 },
    { route: 'east', o: { dress: 'dhoti', top: '#efe8d6', bottom: '#f4f1e8', headwear: 'turban', turban: '#ffffff', mustache: true, skin: '#6f4834', hair: '#dcd6cc' }, stick: true, s0: 210 },
    { route: 'south', o: { dress: 'dhoti', top: '#dfe6ea', bottom: '#efece4', headwear: 'turban', turban: '#c0392b', mustache: true, skin: '#7a4a30' }, carry: 'hay', s0: 60 },
    { route: 'south', o: { dress: 'saree', k: 0.92, top: '#c4241c', bottom: '#f6f2e8', veil: true, skin: '#86573b' }, carry: 'bundle', s0: 230 },
    { route: 'north', o: { dress: 'saree', k: 0.92, top: '#7a2b6e', bottom: '#2e8b57', veil: false, skin: '#6a4230' }, s0: 80 },
    { route: 'north', o: { dress: 'pants', top: '#b9c7a5', bottom: '#5b5246', skin: '#7a4a30', sleeves: 'short' }, carry: 'bundle', s0: 200 },
    { route: 'east', o: { dress: 'shorts', k: 0.66, headScale: 1.25, top: '#f4f4f0', bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }, s0: 100, kid: true },
  ];
  // more folk on foot: off to the market, the fields, the next village
  const SHIRTS = ['#efe8d6', '#dfe6ea', '#b9c7a5', '#8fa6c4', '#e9dcc3', '#c9b27a', '#f4f1e8'];
  const SAREES = [['#d4a017', '#b3202c'], ['#3c6e47', '#2e8b57'], ['#7a2b6e', '#c2185b'], ['#c4241c', '#f6f2e8'], ['#1e6fa8', '#f2b705'], ['#e0612b', '#2e3fa8']];
  const extra = ['main', 'main', 'main', 'west', 'west', 'west', 'west', 'ne', 'ne', 'ne', 'east', 'east', 'east', 'south', 'south', 'south', 'north', 'north', 'north'];
  if (routes.khet) extra.push('khet', 'khet', 'khet');
  if (routes.rann) extra.push('rann', 'rann', 'rann');
  if (routes.outer) extra.push('outer', 'outer', 'outer', 'outer', 'outer', 'outer', 'outer');
  if (routes.nahar) extra.push('nahar', 'nahar', 'nahar', 'nahar', 'kheri', 'kheri', 'kheri');
  if (routes.canal) extra.push('canal', 'canal', 'canal', 'canal', 'canal', 'canal', 'canalBank', 'canalBank', 'canalBank', 'canalBank');
  if (routes.seem) for (let i = 0; i < 12; i++) extra.push('seem');
  if (routes.haat) for (let i = 0; i < 10; i++) extra.push('haat'); // (folk walking to and from the market, with bundles)
  extra.push('main', 'east', 'south', 'north', 'west', 'ne');
  for (const r of ['outer', 'dk', 'nahar', 'kheri', 'khet', 'rann', 'canal']) if (routes[r]) extra.push(r, r);
  // and more on the long country roads between the villages, so the open country is never empty
  extra.push('main', 'main', 'east', 'east', 'south', 'south', 'north', 'north', 'west', 'west', 'ne', 'ne');
  // out to the plots on the canal plain (two on each farm track), along the outer bank, and on the jungle road
  for (const r of farmRoutes) extra.push(r, r);
  if (routes.canalOuter) extra.push('canalOuter', 'canalOuter', 'canalOuter');
  if (routes.jungle) extra.push('jungle', 'jungle', 'jungle', 'jungle', 'jungle');
  if (routes.outer) extra.push('outer', 'outer', 'outer', 'outer');
  if (routes.dk) extra.push('dk', 'dk', 'dk', 'dk', 'dk', 'dk');
  if (routes.khet) extra.push('khet', 'khet');
  if (routes.rann) extra.push('rann', 'rann');
  if (routes.nahar) extra.push('nahar', 'nahar', 'kheri', 'kheri');
  extra.forEach((route, i) => {
    const female = i % 2 === 0;
    const [top, bottom] = SAREES[i % SAREES.length];
    const o = female ? { dress: 'saree', k: 0.9 + (i % 3) * 0.02, top, bottom, veil: i % 4 === 0, skin: ['#80523a', '#86573b', '#7a4c33', '#6a4230'][i % 4] }
      : { dress: ['dhoti', 'pants', 'dhoti'][i % 3], top: SHIRTS[i % SHIRTS.length], bottom: ['#f4f1e8', '#4a4a52', '#efece4'][i % 3], headwear: ['turban', 'cap', undefined][i % 3], turban: ['#e07a1e', '#f2efe6', '#c0392b', '#ffffff'][i % 4], mustache: i % 3 !== 2, skin: ['#7d4f33', '#6e4530', '#83553a', '#5f3a26'][i % 4], sleeves: i % 2 ? 'short' : undefined };
    walkers.push({ route, o, carry: [null, 'potHead', 'bundle', null, 'hay', null][i % 6], stick: !female && i % 5 === 1, s0: (i * 97) % 600 });
  });
  // folk coming and going at every small village: along its lanes, through the square, and out (to the
  // station, or the next lane); after dark only one of them is still about, with a lantern
  for (const [vi, V] of (layout.villageWalks ?? []).entries()) {
    const key = 'v_' + vi;
    routes[key] = V.pts;
    const n = 3 + (vi % 2);
    for (let i = 0; i < n; i++) {
      const female = (i + vi) % 2 === 0;
      const [top, bottom] = SAREES[(i + vi) % SAREES.length];
      const o = female ? { dress: 'saree', k: 0.9 + (i % 3) * 0.02, top, bottom, veil: i % 2 === 0, skin: ['#80523a', '#86573b', '#7a4c33', '#6a4230'][(i + vi) % 4] }
        : i === 3 ? { dress: 'shorts', k: 0.68, headScale: 1.24, top: SHIRTS[vi % SHIRTS.length], bottom: '#2a3a6a', skin: '#8a5a3c', sleeves: 'short' }
        : { dress: ['dhoti', 'pants', 'kurta'][(i + vi) % 3], top: SHIRTS[(i * 3 + vi) % SHIRTS.length], bottom: ['#f4f1e8', '#4a4a52', '#efece4'][i % 3], headwear: ['turban', 'cap', undefined][(i + vi) % 3], turban: ['#e07a1e', '#f2efe6', '#c0392b', '#ffffff'][(i + vi) % 4], mustache: true, skin: ['#7d4f33', '#6e4530', '#83553a', '#5f3a26'][(i + vi) % 4], sleeves: i % 2 ? 'short' : undefined };
      walkers.push({ route: key, o, carry: [null, 'potHead', 'bundle', null][(i + vi) % 4], s0: 0, frac: (i + 0.3) / n, kid: o.dress === 'shorts', nightStay: i === 0 });
    }
  }
  for (const w of walkers) {
    const person = new Person(w.o);
    scene.add(person.root);
    if (w.carry) person.prop(w.carry, true);
    if (w.stick) person.prop('stick', true);
    const loop = polyLoop(routes[w.route], 2.0);
    // after dark the lanes empty: on the long roads only one walker in four is still out, at each village only one
    const wi = walkers.indexOf(w);
    const nightHide = w.nightStay !== undefined ? !w.nightStay : wi % 4 !== 0;
    list.push({ kind: 'walker', holder: person.root, person, carry: w.carry, loop, s: (w.frac !== undefined ? w.frac : (wi * 0.618 + 0.37) % 1) * loop.total, v: w.kid ? 1.6 : 1.1 + Math.random() * 0.2, speed: 1, heading: 0, p: { x: 0, z: 0 }, nightHide });
  }
  // what the map calls each bus and jeep
  const JEEP_RUN = { jeepA: 'Marigold – Palm Grove', jeepB: 'Marigold – Bamboo Hill', outer: 'the outer road', rann: 'the Whitesands road', khet: 'the farm road', jeepK: 'Marigold – Sunnymead', west: 'the west road', dk: 'Greenleaf – Sunnymead', seem: 'the frontier road' };
  const title = (w) => w.toLowerCase().split('-').map((x) => x[0].toUpperCase() + x.slice(1)).join(' – ');
  const trafficName = (tr) => tr.Kind === VillageBus ? `Bus · ${title(tr.opt.dest ?? 'MARIGOLD')}` : tr.Kind === Jeep ? `Jeep · ${JEEP_RUN[tr.route] ?? 'country roads'}` : 'Car';
  // buses and jeeps: a driver at the wheel and passengers aboard, pausing at each end of the run
  const traffic = [
    { Kind: VillageBus, opt: { color: '#b8322b', band: '#e8e2d0', dest: 'MARIGOLD-BLUESTONE' }, route: 'busA', v: 7.5, s0: 0 },
    { Kind: VillageBus, opt: { color: '#2e6aa8', band: '#f2e6c8', dest: 'MARIGOLD-EMBERWELL' }, route: 'busB', v: 7, s0: 200 },
    { Kind: Jeep, opt: { color: '#f2efe6' }, route: 'jeepA', v: 9, s0: 50 },
    { Kind: Jeep, opt: { color: '#4a5a3a' }, route: 'jeepB', v: 9.5, s0: 120 },
    // out to the far villages, unhurried
    ...(routes.outer ? [{ Kind: Jeep, opt: { color: '#2e4a6a' }, route: 'outer', v: 8, s0: 900 }] : []),
    ...(routes.rann ? [{ Kind: Jeep, opt: { color: '#8a2a22' }, route: 'rann', v: 8, s0: 200 }] : []),
    // cars, another jeep and a bus out on the far roads
    ...(routes.outer ? [{ Kind: TrafficCar, opt: { color: '#e8e6e0' }, route: 'outer', v: 10, frac: 0.5 }, { Kind: VillageBus, opt: { color: '#2e7a4a', band: '#f2e6c8', dest: 'GREENLEAF-RIVERBEND' }, route: 'outer', v: 7, frac: 0.15 }] : []),
    ...(routes.khet ? [{ Kind: TrafficCar, opt: { color: '#c0392b' }, route: 'khet', v: 10, frac: 0.6 }, { Kind: Jeep, opt: { color: '#3a5a8a' }, route: 'khet', v: 8.5, frac: 0.2 }] : []),
    // the long runs out to the canal country: a bus to Naharpur, a jeep to Kheri Kalan, a car on the high road
    ...(routes.busN ? [{ Kind: VillageBus, opt: { color: '#1f7a7a', band: '#f4e6b8', dest: 'MARIGOLD-LOCKGATE' }, route: 'busN', v: 7.5, frac: 0.3 }] : []),
    ...(routes.jeepK ? [{ Kind: Jeep, opt: { color: '#b0402a' }, route: 'jeepK', v: 8.5, frac: 0.55 }] : []),
    ...(routes.nahar ? [{ Kind: TrafficCar, opt: { color: '#f2efe6' }, route: 'nahar', v: 10, frac: 0.2 }] : []),
    { Kind: TrafficCar, opt: { color: '#2a5aa8' }, route: 'ne', v: 9.5, frac: 0.4 },
    { Kind: Jeep, opt: { color: '#c9a95e' }, route: 'west', v: 8.5, frac: 0.7 },
    // the far north road: a bus between the two villages, a jeep
    ...(routes.dk ? [{ Kind: VillageBus, opt: { color: '#5a3a7a', band: '#f2e2c0', dest: 'GREENLEAF-SUNNYMEAD' }, route: 'dk', v: 7.5, frac: 0.25 }, { Kind: Jeep, opt: { color: '#e8e2d0' }, route: 'dk', v: 8.5, frac: 0.7 }] : []),
    // the Seemant road: a bus through the three big villages, a jeep, two cars
    ...(routes.seem ? [
      { Kind: VillageBus, opt: { color: '#c46a1a', band: '#f6e2b0', dest: 'WHITESANDS-REDROCK' }, route: 'seem', v: 7.5, frac: 0.1 },
      { Kind: Jeep, opt: { color: '#6a4a2a' }, route: 'seem', v: 8.5, frac: 0.45 },
      { Kind: TrafficCar, opt: { color: '#e8e6e0' }, route: 'seem', v: 10, frac: 0.7 },
      { Kind: TrafficCar, opt: { color: '#8a2a2a' }, route: 'seem', v: 9.5, frac: 0.9 },
    ] : []),
    // the police on patrol: round the main village and out over the bridge to Marudhar and Banglagram
    { Kind: PoliceJeep, opt: {}, route: 'busA', v: 8, frac: 0.55, police: true, allNight: true, icon: '🚓', label: 'Police patrol' },
    // the shrine shuttle runs from morning to night
    // (two of them: one leaves the village bus stop as the other leaves the summit, so there's always one on the
    // hill road; saffron flags on the roof and a marigold garland across the front)
    ...[0, 0.5].map((frac) => ({ Kind: VillageBus, opt: { color: '#e07a1e', band: '#fff2d0', dest: 'SUMMIT TEMPLE', name: 'TEMPLE SERVICE' }, route: 'shrine', v: 9, frac, stopWait: 22, allNight: true, shrine: true, icon: '🛕', label: 'Temple Service — the shrine bus' })),
  ];
  for (const tr of traffic) {
    const holder = new THREE.Group();
    scene.add(holder);
    const veh = new tr.Kind(tr.opt);
    if (tr.shrine) shrineDress(veh);
    consolidate(veh.root); // fixed parts merged by material: far fewer draws
    holder.add(veh.root);
    const driver = tr.police ? new Person({ dress: 'pants', top: '#bfa26a', bottom: '#a88c58', headwear: 'cap', turban: '#3a3a5a', mustache: true, skin: '#6e4530', sleeves: 'short' })
      : new Person({ dress: 'pants', top: tr.Kind === VillageBus ? '#8a9aa8' : '#e9dcc3', bottom: '#4a4a52', mustache: true, skin: '#6e4530', sleeves: 'short', headwear: tr.Kind === Jeep ? 'cap' : undefined, turban: '#f2efe6' });
    driver.noHit = true;
    driver.seatH = 0;
    driver.root.position.copy(veh.driverSeat);
    holder.add(driver.root);
    const riders = veh.seats.map((p, i) => {
      if (tr.police && i > 0) return null;
      const q = tr.police ? new Person({ dress: 'pants', top: '#bfa26a', bottom: '#a88c58', headwear: 'cap', turban: '#3a3a5a', skin: '#7a4c33', sleeves: 'short' }) : new Person(i % 2 ? { dress: 'saree', k: 0.92, top: SAREES[i % 6][0], bottom: SAREES[i % 6][1], veil: true, skin: '#80523a' } : { dress: 'dhoti', top: SHIRTS[i % 7], bottom: '#f4f1e8', headwear: i % 4 ? 'turban' : undefined, turban: '#e07a1e', mustache: true, skin: '#7a4c33' }); q.noHit = true;
      q.seatH = 0;
      q.root.position.copy(p);
      holder.add(q.root);
      return q;
    }).filter(Boolean);
    const loop = polyLoop(routes[tr.route], tr.Kind === VillageBus ? 1.8 : 1.5, tr.route === 'shrine' ? { x: SHRINE_ROAD.pad.x, z: SHRINE_ROAD.pad.z, r: 5.4 } : null);
    list.push({ kind: tr.Kind === VillageBus ? 'bus' : 'jeep', icon: tr.icon, label: tr.label ?? trafficName(tr), color: tr.opt.color ?? '#e8e2d0', track: tr.Kind === VillageBus || tr.Kind === Jeep || tr.Kind === PoliceJeep, holder, veh, person: driver, riders, loop, s: tr.frac !== undefined ? tr.frac * loop.total : tr.s0, v: tr.v, speed: tr.v, heading: 0, p: { x: 0, z: 0 }, wait: 0, pitch: 0, bellCool: 0, stopWait: tr.stopWait, nightOff: !tr.allNight && traffic.indexOf(tr) % 2 === 1 });
  }
  // more bullock carts out on the country roads, plodding at walking pace
  if (routes.outer) addCart(polyLoop(routes.outer, 1.6), 300, '#b98e64', { turban: '#c4241c', skin: '#7a4c33' });
  if (routes.outer) addCart(polyLoop(routes.outer, 1.6), 2200, '#d8cfc0', { headwear: 'cap', turban: '#f2efe6', top: '#dfe6ea' });
  if (routes.khet) addCart(polyLoop(routes.khet, 1.6), 150, '#ece6da', { turban: '#f2a41a', beard: true });
  if (routes.west) addCart(polyLoop(routes.west, 1.6), 400, '#8a6a4a', { turban: '#ffffff' });
  for (const [route, coat, look, frac] of [['ne', '#ece6da', { turban: '#2e8b57' }, 0.5], ['south', '#b98e64', { headwear: 'cap', turban: '#f2efe6' }, 0.6], ['north', '#d8cfc0', { turban: '#c4241c' }, 0.55], ['rann', '#ece6da', { turban: '#ffffff', top: '#f4f1e8' }, 0.4]]) {
    if (!routes[route]) continue;
    const loop = polyLoop(routes[route], 1.6);
    addCart(loop, frac * loop.total, coat, look);
  }
  // more bullock carts plodding the far roads and to the market
  for (const [route, frac, coat, look] of [['haat', 0.2, '#ece6da', { turban: '#e07a1e' }], ['haat', 0.7, '#b98e64', { turban: '#ffffff' }], ['east', 0.35, '#d8cfc0', { turban: '#c4241c' }], ['seem', 0.25, '#ece6da', { turban: '#f2a41a' }], ['seem', 0.65, '#8a6a4a', {}], ['dk', 0.4, '#ece6da', { headwear: 'cap', turban: '#f2efe6' }], ['nahar', 0.35, '#b98e64', {}], ['kheri', 0.5, '#d8cfc0', { turban: '#2e8b57' }], ['farm0', 0.5, '#ece6da', { turban: '#f2a41a' }], ['farm2', 0.2, '#b98e64', {}], ['jungle', 0.3, '#d8cfc0', { headwear: 'cap', turban: '#f2efe6' }], ['jungle', 0.75, '#8a6a4a', { turban: '#c4241c' }]]) {
    if (!routes[route]) continue;
    const loop = polyLoop(routes[route], 1.6);
    addCart(loop, frac * loop.total, coat, look);
  }
  // and the tongas, trotting between the villages much quicker than the carts
  for (const [route, frac, coat, hood] of [['haat', 0.5, '#3a2a22', '#7a2a22'], ['north', 0.4, '#7a4a2a', '#1e3a5a'], ['ne', 0.6, '#efe8dc', '#2a2a2a'], ['khet', 0.7, '#8a5a3a', '#6a2a5a'], ['dk', 0.75, '#5a3a2a', '#2a4a2a'], ['nahar', 0.8, '#7a4a2a', '#2a2a2a'], ['canal', 0.6, '#3a2a22', '#3a2a5a'],['main', 0.3, '#7a4a2a', '#2a2a2a'], ['east', 0.6, '#3a2a22', '#7a2a22'], ['west', 0.2, '#efe8dc', '#1e3a5a'], ['south', 0.15, '#8a5a3a', '#2a4a2a'], ['seem', 0.35, '#5a3a2a', '#6a2a5a'], ['seem', 0.8, '#d8cfc0', '#2a2a2a'], ['outer', 0.45, '#7a4a2a', '#3a2a5a']]) {
    if (!routes[route]) continue;
    const loop = polyLoop(routes[route], 1.6);
    addTonga(loop, frac * loop.total, coat, hood);
  }
  // tractors and trolleys out on the roads
  for (const [route, frac, o, look] of [
    ['main', 0.7, { color: '#c0281e', trolley: true, load: 'hay', trolleyColor: '#2f6a9a' }, {}],
    ['khet', 0.4, { color: '#2a5a9a', trolley: true, load: 'cane', trolleyColor: '#c4241c' }, { beard: true, turban: '#1e6fa8' }],
    ['seem', 0.55, { color: '#2e7a3a', trolley: true, load: 'bricks', trolleyColor: '#6a6a6a' }, { turban: '#e0612b' }],
    ['seem', 0.15, { color: '#c0281e', trolley: false }, { turban: '#c2185b' }],
    ['nahar', 0.5, { color: '#e07a1e', trolley: true, load: 'cane', trolleyColor: '#3a5a3a' }, {}],
    ['canal', 0.3, { color: '#2a5a9a', trolley: true, load: 'hay', trolleyColor: '#c4241c' }, { headwear: 'cap', turban: '#f2efe6' }],
    ['outer', 0.65, { color: '#c0281e', trolley: true, load: 'hay', trolleyColor: '#2f6a9a' }, {}],
    ['west', 0.5, { color: '#2e7a3a', trolley: false }, { turban: '#ffffff' }],
    ['haat', 0.3, { color: '#c0281e', trolley: true, load: 'bricks', trolleyColor: '#2f6a9a' }, {}],
    ['farm1', 0.5, { color: '#2a5a9a', trolley: true, load: 'cane', trolleyColor: '#c4241c' }, { turban: '#2e8b57' }],
    ['canalOuter', 0.4, { color: '#c0281e', trolley: true, load: 'hay', trolleyColor: '#2f6a9a' }, {}],
  ]) {
    if (!routes[route]) continue;
    const loop = polyLoop(routes[route], 1.7);
    addTractor(loop, frac * loop.total, o, look);
  }
  list.forEach((t, i) => { t.idx = i; });
  let weather = { rain: false, night: false };
  const tmp = { x: 0, z: 0 }, ahead = { x: 0, z: 0 };
  // a quiet start: only cyclists, people on foot and the bullock cart are about at first. The motorbikes,
  // scooters, buses and jeeps join the roads one by one over the first several minutes of play.
  {
    let i = 0;
    for (const t of list) {
      const motor = (t.kind === 'bike' && t.motor) || t.kind === 'bus' || t.kind === 'jeep';
      if (!motor || t.icon) continue; // (the shrine bus and the police patrol are out from the start: they're on the map)
      t.hold = 40 + i * 14 + Math.random() * 10;
      t.holder.visible = false;
      i++;
    }
  }
  return {
    list,
    get night() { return weather.night; },
    setWeather(w) {
      weather = w;
      // after dark only one bus and one jeep keep running; the others wait in the village till morning
      for (const t of list) if ((t.nightOff || t.nightHide) && !t.taken) t.holder.visible = !w.night && !(t.hold > 0);
    },
    colliders() {
      return list.filter((t) => t.holder.visible && !t.taken && !((t.nightOff || t.nightHide) && weather.night) && !t.crash && !(t.kind === 'walker' && (t.person.fallT > 0 || t.person.gone))).map((t) => ({ kind: 'b', x: t.p.x, z: t.p.z, rot: t.heading, hw: t.veh ? t.veh.half + 0.05 : t.kind === 'cart' ? 0.9 : 0.25, hd: t.veh ? t.veh.len / 2 : t.kind === 'cart' ? 2.6 : 0.8, person: t.kind === 'walker' }));
    },
    update(dtAll, boy) {
      const dt = dtAll;
      const sizeOf = (t) => (t.veh ? t.veh.len / 2 : t.kind === 'cart' ? 2.6 : t.kind === 'walker' ? 0.3 : 0.9);
      const obstacles = hooks.obstacles?.() ?? [];
      for (const t of list) {
        // far from the boy (out of sight anyway) a traveller is moved along only every sixth frame, with the time
        // saved up: the roads stay busy where you are, and the far ones cost next to nothing
        const dt = (() => {
          if (t.taken || t.crash || Math.abs(t.p.x - boy.x) + Math.abs(t.p.z - boy.z) < 520) { const a = (t._acc ?? 0) + dtAll; t._acc = 0; return Math.min(a, 0.5); }
          t._acc = (t._acc ?? 0) + dtAll; t._k = ((t._k ?? 0) + 1) % 6;
          if (t._k) return 0;
          const a = Math.min(t._acc, 0.5); t._acc = 0; return a;
        })();
        if (dt === 0) continue;
        const big = t.kind === 'bus' || t.kind === 'jeep';
        if (t.crash || t.taken) continue; // knocked over (the crash physics has it) or taken by the boy
        if (t.kind === 'walker' && t.person.fallT > 0) { t.person.update(dt, 0, 'idle'); continue; }
        if (t.hold > 0) {
          // not on the road yet; the clock only runs once the game has started, and nothing pops into view
          if (hooks.started?.()) t.hold -= dt;
          t.holder.visible = false;
          if (t.hold <= 0) {
            t.loop.at(t.s, tmp);
            if (Math.hypot(boy.x - tmp.x, boy.z - tmp.z) < 90) t.hold = 4;
            else t.holder.visible = !(t.nightOff && weather.night);
          }
          continue;
        }
        if ((t.nightOff || t.nightHide) && weather.night) { t.holder.visible = false; continue; }
        t.loop.at(t.s + (t.kind === 'cart' ? 3.5 : big ? t.veh.len / 2 + 3 : t.motor ? 4 : 1.6), ahead);
        // (looking ahead along its own line: if it has pulled over or out, that's where it's going)
        if (t.lat) { ahead.x += Math.cos(t.heading) * t.lat; ahead.z -= Math.sin(t.heading) * t.lat; }
        // the boy standing in the road: wait for him a moment (and toot), then go round him. (Only if he's really
        // in its path — standing on the verge beside the lane, as he does at the start, he holds nobody up.)
        const boyBlock = !(t.squeezeT > 0) && !t.thin && (() => {
          const hx = Math.sin(t.heading), hz = Math.cos(t.heading), bdx = boy.x - t.p.x, bdz = boy.z - t.p.z;
          const along = bdx * hx + bdz * hz, side = Math.abs(bdx * hz - bdz * hx);
          const half = t.veh ? t.veh.half : t.kind === 'cart' ? 0.9 : t.kind === 'walker' ? 0.3 : 0.4;
          const look = sizeOf(t) + (t.kind === 'walker' ? 1.3 : t.kind === 'cart' ? 2.4 : big ? 3.4 : t.motor ? 2.6 : 1.8);
          return along > 0 && along < look && side < half + (boy.halfW ?? 0.3) + 0.35;
        })();
        // (people on foot just wait a couple of seconds, then step round him)
        if (t.kind === 'walker') t.boyWait = boyBlock ? (t.boyWait ?? 0) + dt : 0;
        let blocked = boyBlock && !(t.kind === 'walker' && t.boyWait > 2);
        // and they brake for anyone on foot in the road ahead (but not while already easing round someone: then
        // they keep going, and anyone still in the way gets bumped)
        t.personBlock = null;
        const pa = !blocked && !t.thin && t.kind !== 'walker' && !(t.squeezeT > 0) ? hooks.personAhead?.(ahead.x, ahead.z, big ? 2.6 : 1.6) : null;
        if (pa) {
          blocked = true;
          t.personBlock = { x: pa.x, z: pa.z }; // (someone who won't move — waiting at a stop, a friend — is driven round, see below)
          // held up by someone standing in the road: after a moment, a toot of the horn and they step aside
          t.honkT = (t.honkT ?? 0) + dt;
          if (t.honkT > 1.2) { t.honkT = -2.5; hooks.clearWay?.(t, ahead); hooks.onHorn?.(Math.hypot(boy.x - ahead.x, boy.z - ahead.z), t); }
        } else if ((t.honkT ?? 0) > 0) t.honkT = 0;
        // everyone waits at the level crossing while a train goes through
        if (hooks.trainNear?.(ahead.x, ahead.z)) blocked = true;
        // give way to other traffic: anything in our lane just ahead holds us up; overtake slower things
        // going our way when the road ahead is clear of oncoming traffic
        if (t.kind !== 'walker') {
          const fx = Math.sin(t.heading), fz = Math.cos(t.heading);
          const reach = sizeOf(t) + 3.5 + t.speed * 0.6;
          let slowAhead = null, oncoming = false, blocker = boyBlock ? { x: boy.x, z: boy.z, boy: true } : t.personBlock;
          const squeezing = t.squeezeT > 0;
          for (const o of list) {
            // (anything not out on the road yet has no position: it mustn't block anyone)
            if (o === t || o.crash || o.taken || o.thin || o.hold > 0 || ((o.nightOff || o.nightHide) && weather.night)) continue;
            const dx = o.p.x - t.p.x, dz = o.p.z - t.p.z;
            const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
            const same = Math.sin(o.heading) * fx + Math.cos(o.heading) * fz > 0.3;
            if (!same && along > 0 && along < 30 && side < 4.5) oncoming = true;
            if (along <= 0 || along > reach + sizeOf(o) || side > (t.veh ? t.veh.half : 0.6) + (o.veh ? o.veh.half : 0.5) + 0.3 - (t.passT > 0 ? 2.6 : 0)) continue;
            if (o.kind === 'walker' && !same) continue; // walkers step aside for oncoming vehicles
            if (squeezing) continue; // already easing out round whatever was in the way
            // two stuck on each other (head-on, or nose to nose at a crossing): the one with right of way goes
            if (o.blocker === t && t.idx < o.idx) continue;
            if (same && o.v < t.v - 0.4) slowAhead = o;
            else { blocked = true; blocker = o.p; }
          }
          if (!squeezing) for (const ob of obstacles) {
            const dx = ob.x - t.p.x, dz = ob.z - t.p.z;
            if (Math.abs(dx) + Math.abs(dz) > reach + ob.r * 2 + 4) continue;
            const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
            // (its half-size along our way and across it: a box turned to suit, or a circle)
            let ea = ob.r, es = ob.r;
            if (ob.hw !== undefined) { const da = ob.rot - t.heading, ca = Math.abs(Math.cos(da)), sa = Math.abs(Math.sin(da)); es = ob.hw * ca + ob.hd * sa; ea = ob.hw * sa + ob.hd * ca; }
            if (along > 0 && along - ea < reach && side < (t.veh ? t.veh.half : 0.6) + es) { blocked = true; blocker = ob; }
          }
          // held up by something that isn't moving off: after a couple of seconds, pull out to the side away
          // from it and creep past (whatever it is, a stopped bus, a parked scooter, a jam at a crossing)
          t.blocker = null;
          if (blocked && blocker) {
            t.blocker = list.find((o) => o.p === blocker) ?? null;
            t.stuckT = (t.stuckT ?? 0) + dt;
            if (blocker.boy && t.stuckT > 1 && !(t.tootT > 0)) { t.tootT = 6; hooks.onHorn?.(Math.hypot(boy.x - t.p.x, boy.z - t.p.z), t); }
            if (t.stuckT > 2.2) {
              const lx = Math.cos(t.heading), lz = -Math.sin(t.heading); // the direction t.lat moves in
              const b = (blocker.x - t.p.x) * lx + (blocker.z - t.p.z) * lz;
              t.squeezeSide = b > 0.2 ? -1 : b < -0.2 ? 1 : (t.idx % 2 ? 1 : -1);
              t.squeezeT = 4.5; t.stuckT = 0; blocked = false;
            }
          } else t.stuckT = 0;
          t.squeezeT = Math.max(0, (t.squeezeT ?? 0) - dt);
          t.tootT = Math.max(0, (t.tootT ?? 0) - dt);
          if (slowAhead) { if (!oncoming && !(t.passT > 0)) t.passT = 3.5; else if (!(t.passT > 0)) blocked = true; }
          t.passT = Math.max(0, (t.passT ?? 0) - dt);
          // swing out to pass, then tuck back in; or pull over to the side of the road when the boy honks behind
          t.yieldT = Math.max(0, (t.yieldT ?? 0) - dt);
          // A vehicle can only move sideways by steering while it rolls: the sideways speed is limited by how
          // fast it's going (none at all when stopped), eased in and out like a steering wheel, and the nose
          // turns into the move (see yawOff below) — no more sliding across the road.
          const latWant = t.yieldT > 0 ? 2.4 : t.squeezeT > 0 ? t.squeezeSide * 2.7 : t.passT > 0 ? -2.6 : 0;
          t.lat = t.lat ?? 0;
          const maxRate = Math.min(1.8, t.speed * (t.kind === 'bike' ? 0.5 : 0.42));
          const rateWant = Math.max(-maxRate, Math.min(maxRate, (latWant - t.lat) * 1.6));
          t.latV = (t.latV ?? 0) + (rateWant - (t.latV ?? 0)) * damp(dt, 3);
          t.latV = Math.max(-maxRate, Math.min(maxRate, t.latV)); // never faster sideways than the wheels allow
          t.lat += t.latV * dt;
        }
        // buses and jeeps pause at the villages at each end of their run
        if (big) {
          if (t.wait > 0) t.wait -= dt;
          for (const stop of [0, t.loop.half]) {
            const ds = (((t.s - stop) % t.loop.total) + t.loop.total) % t.loop.total;
            if (ds < t.speed * dt + 0.01 && t.wait <= 0 && t.lastStop !== stop) { t.wait = t.stopWait ?? 7; t.lastStop = stop; }
          }
        }
        // pulling over for a horn: keep rolling while easing across to the side, then slow right down there
        const yieldSp = Math.abs((t.lat ?? 0) - 2.4) > 0.4 ? t.v * 0.55 : t.v * 0.22;
        const target = blocked || t.wait > 0 ? 0 : t.yieldT > 0 ? yieldSp : t.squeezeT > 0 ? Math.min(t.v, 2.5 + t.v * 0.25) : t.v;
        t.speed += (target - t.speed) * damp(dt, blocked ? 6 : big ? 0.8 : 1.5);
        t.s += t.speed * dt;
        t.loop.at(t.s, tmp);
        t.loop.at(t.s + 1.2, ahead);
        const want = Math.atan2(ahead.x - tmp.x, ahead.z - tmp.z);
        const dh = ((want - t.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        t.heading += dh * damp(dt, 4);
        if (t.lat) { tmp.x += Math.cos(t.heading) * t.lat; tmp.z -= Math.sin(t.heading) * t.lat; }
        t.p.x = tmp.x; t.p.z = tmp.z;
        const far = Math.abs(tmp.x - boy.x) + Math.abs(tmp.z - boy.z) > 200;
        // (on the Low picture setting the lanes are quieter: one in three of those on foot or on two wheels is
        // left out — settled only while they're out of sight, so nobody comes or goes before your eyes)
        if (far) t.thin = (t.kind === 'walker' || t.kind === 'bike') && t.idx % 3 === 1 && !!hooks.quiet?.();
        t.holder.visible = !far && !t.thin;
        if (far || t.thin) continue;
        t.holder.position.set(tmp.x, groundHeight(tmp.x, tmp.z), tmp.z);
        // pointing the way it's really going: along the road, plus the angle of any sideways move
        const yawOff = t.latV ? Math.max(-0.45, Math.min(0.45, Math.atan2(t.latV, Math.max(t.speed, 0.8)))) : 0;
        t.holder.rotation.y = t.heading + yawOff;
        if (big) {
          t.veh.update(dt, t.speed, Math.max(-0.45, Math.min(0.45, dh * 6 + (t.latV ?? 0) * 0.5)), false, weather.night ? 1 : 0); // wheels into the bends (and into a pull-over); headlights on after dark
          // tilt with the road: on its wheels, or (no wheels to go by) along its length
          if (!onWheels(t, tmp.x, tmp.z, t.heading + yawOff, dt)) {
            const back = { x: 0, z: 0 }; t.loop.at(t.s - t.veh.len / 2, back);
            const hf = groundHeight(ahead.x, ahead.z), hb = groundHeight(back.x, back.z);
            t.pitch += (-Math.atan2(hf - hb, Math.hypot(ahead.x - back.x, ahead.z - back.z) || 1) - t.pitch) * damp(dt, 4);
            t.holder.rotation.set(t.pitch, t.heading + yawOff, 0, 'YXZ');
          }
          t.person.update(dt, 0, 'drive');
          for (const q of t.riders) q.update(dt, 0, 'sit');
          t.bellCool -= dt;
          if (blocked && t.bellCool <= 0) { t.bellCool = 3.5; hooks.onHorn?.(Math.hypot(boy.x - tmp.x, boy.z - tmp.z), t); }
          continue;
        }
        if (t.kind === 'walker') {
          t.person.setGear(weather.rain || weather.sun ? 'umbrella' : weather.night ? 'lantern' : 'none');
          t.person.update(dt, t.speed, t.carry === 'potHead' || t.carry === 'hay' || t.carry === 'bundle' ? 'carry' : 'walk');
          continue;
        }
        if (t.kind === 'bike') {
          t.bike.update(dt, t.speed, dh * 0.8 + (t.latV ?? 0) * 0.25, true, weather.night ? 1 : 0);
          poseRider(t.person, t.bike, t.motor ? 0.18 : 0.3);
          t.person.head.rotation.y = Math.sin(performance.now() * 0.0004 + t.s) * 0.4;
          t.person.setGear(weather.rain || weather.sun ? 'umbrella' : weather.night ? 'lantern' : 'none');
          if (t.person.gear.mode !== 'none') { t.person.gear.pose(1); t.person.gear.update(dt); }
          t.bellCool -= dt;
          if (blocked && t.bellCool <= 0) { t.bellCool = 4; hooks.onHorn?.(Math.hypot(boy.x - tmp.x, boy.z - tmp.z), t); }
          if (t.motor) hooks.onEngine?.(t, Math.hypot(boy.x - tmp.x, boy.z - tmp.z));
        } else {
          t.veh.update(dt, t.speed);
          if (!onWheels(t, tmp.x, tmp.z, t.heading + yawOff, dt)) {
            // tilt with the road under the bullocks and the back of the cart
            const fr = { x: 0, z: 0 }, bk = { x: 0, z: 0 }; t.loop.at(t.s + 3.2, fr); t.loop.at(t.s - 3.2, bk);
            const hf = groundHeight(fr.x, fr.z), hb = groundHeight(bk.x, bk.z);
            t.pitch = (t.pitch ?? 0) + (-Math.atan2(hf - hb, 6.4) - (t.pitch ?? 0)) * damp(dt, 4);
            t.holder.rotation.set(t.pitch, t.heading + yawOff, 0, 'YXZ');
            t.holder.position.y = Math.max(t.holder.position.y, (hf + hb) / 2);
          }
          t.person.update(dt, 0, 'drive');
          for (const q of t.riders) q.update(dt, 0, 'sit');
          t.person.setGear(weather.rain || weather.sun ? 'umbrella' : weather.night ? 'lantern' : 'none');
        }
      }
    },
  };
}

// ---------------- kids at play: a cricket match and a kite flyer ----------------
function buildPlay(scene, village, hooks) {
  const C = CRICKET;
  const lw = (lx, lz) => localToWorld(C, lx, lz);
  const kid = (o) => { const p = new Person({ k: 0.64 + Math.random() * 0.08, headScale: 1.24, ...o }); scene.add(p.root); return p; };
  const shirts = ['#e0612b', '#2e8b57', '#1e6fa8', '#f2b705', '#c2185b', '#7a2b6e', '#e9dcc3'];
  const boyKid = (i) => kid({ dress: 'shorts', top: shirts[i % shirts.length], bottom: ['#3f5a7a', '#5b5246', '#2a3a6a'][i % 3], skin: ['#8a5a3c', '#7a4c33', '#93603f'][i % 3], sleeves: 'short' });
  const bat = new THREE.Group();
  part(new THREE.BoxGeometry(0.1, 0.55, 0.025).translate(0, -0.42, 0.02), mat('#d9c08a'), bat);
  part(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6).translate(0, -0.06, 0.02), mat('#3a2a1a'), bat);
  const ball = new THREE.Mesh(sphereGeo(0.045, 10, 8), mat('#d8e05a', 0.5));
  ball.castShadow = true;
  scene.add(ball);
  const R = {
    bat: boyKid(0), bowl: boyKid(1), keep: boyKid(2), f1: boyKid(3), f2: kid({ dress: 'saree', top: '#f2b705', bottom: '#c2185b', pallu: false, braids: true, skin: '#80523a' }),
  };
  R.bat.arms[1].hand.add(bat);
  const spots = { bat: [0.35, 8.4], bowl: [0, -13], keep: [0, 10.4], f1: [6, 1], f2: [-7, -3] };
  const st = {};
  for (const [k, p] of Object.entries(R)) st[k] = { p, home: lw(...spots[k]), x: 0, z: 0, face: 0, speed: 0, action: 'idle' };
  for (const k of Object.keys(st)) { st[k].x = st[k].home.x; st[k].z = st[k].home.z; }
  const face = (a, x, z) => Math.atan2(x - a.x, z - a.z);
  let phase = 'wait', T = 0, from = null, to = null, flight = 1, peak = 1, chaser = null, swingT = -1;
  const crease = lw(0, -9.6), batPt = lw(0.15, 8.2), stumps = lw(0, 9.0);
  const ballAt = (x, y, z) => ball.position.set(x, y, z);
  // ---- the boy joins in ----
  // A little match: he bats first (the kid batsman goes out to field) — Space to swing as the ball comes, A / D
  // to place the shot — three wickets or three overs; then he bowls (Space when the marker is in the middle of
  // the bar for a good ball) and the kids chase his score. H.boy says where he stands and what he's doing;
  // main.js puts him there and poses him.
  const H = { mode: null, innings: 1, runs: 0, balls: 0, wkts: 0, kRuns: 0, kBalls: 0, kWkts: 0, last: '', lastT: 0, pressK: -1, aim: 0, meter: 0, quality: 0.5, go: false,
    boy: { x: 0, z: 0, face: 0, speed: 0, anim: 'stance', swing: -1, bowl: -1 } };
  const boyBat = new THREE.Group();
  part(new THREE.BoxGeometry(0.1, 0.55, 0.025).translate(0, -0.42, 0.02), mat('#d9c08a'), boyBat);
  part(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6).translate(0, -0.06, 0.02), mat('#3a2a1a'), boyBat);
  H.bat = boyBat;
  const fieldSpot = { bat: lw(-6, 4), bowl: lw(7, -5) };
  const say = (text, kind) => { H.last = text; H.lastT = 2.6; hooks.onCricket?.(kind, text); };
  R.bat.poseHook = (P) => {
    if (H.mode === 'bat') return; // (he's out in the field while the boy bats)
    // stance: bat down by the right foot; swing: a big pull across the body
    const s = swingT >= 0 ? Math.min(1, swingT / 0.35) : 0;
    P.sh1 = -0.5 - Math.sin(s * Math.PI) * 1.4; P.shz1 = -0.35 + s * 0.6; P.el1 = -0.4;
    P.sh0 = -0.7 - Math.sin(s * Math.PI) * 1.2; P.shz0 = 0.5; P.el0 = -0.6;
    P.torsoY = -0.4 + s * 1.3; P.torsoX = 0.25; P.knee0 = P.knee1 = 0.2; P.headY = -0.6 + s * 0.6;
  };
  R.bat.poseRate = 16;
  R.bowl.poseHook = (P) => {
    if (H.mode === 'bowl') return;
    if (phase === 'bowl') { const a = Math.min(1, T / 0.35); P.sh1 = -0.5 - a * 3.6; P.el1 = -0.1; P.sh0 = -1.4 + a * 1.2; P.torsoX = 0.1 + a * 0.4; }
  };
  R.bowl.poseRate = 18;
  // what happens to a ball: runs off the bat, or out, or nothing
  const resolve = (x, z) => {
    let runs = 0, out = null;
    if (H.mode === 'bat') {
      const k = H.pressK;
      if (k >= 0.62 && k <= 1.04) {
        const q = Math.max(0, 1 - Math.abs(k - 0.86) / 0.2);
        runs = q > 0.8 ? 6 : q > 0.58 ? 4 : q > 0.36 ? 2 : 1;
        if ((runs === 6 && Math.random() < 0.1) || (q < 0.25 && Math.random() < 0.35)) out = 'caught';
      } else if (Math.random() < 0.42) out = 'bowled';
    } else if (H.mode === 'bowl') {
      const q = H.quality, r = Math.random();
      if (q > 0.75) { if (r < 0.42) out = 'bowled'; else if (r < 0.78) runs = 0; else runs = 1; }
      else if (q > 0.4) { if (r < 0.14) out = Math.random() < 0.5 ? 'bowled' : 'caught'; else if (r < 0.42) runs = 0; else if (r < 0.78) runs = Math.random() < 0.5 ? 1 : 2; else runs = 4; }
      else { if (r < 0.05) out = 'caught'; else if (r < 0.22) runs = 0; else if (r < 0.62) runs = 4; else runs = 6; }
    } else return Math.random() < 0.65 ? { runs: 1 + Math.floor(Math.random() * 4), out: null } : { runs: 0, out: null };
    return { runs, out };
  };
  const score = (runs, out) => {
    if (H.mode === 'bat') {
      H.balls++; H.runs += runs; if (out) H.wkts++;
      say(out ? (out === 'bowled' ? 'Bowled! The stumps go flying' : 'Caught! Out!') : runs === 6 ? 'SIX! Over the houses!' : runs === 4 ? 'FOUR!' : runs ? `${runs} run${runs > 1 ? 's' : ''}` : 'Missed — dot ball', out ? 'out' : runs >= 4 ? 'boundary' : runs ? 'runs' : 'dot');
      if (H.wkts >= 3 || H.balls >= 18) setTimeout(() => { if (H.mode !== 'bat') return; say(`Innings over — you made ${H.runs}. Now bowl! The kids need ${H.runs + 1}`, 'innings'); setMode('bowl'); }, 1600);
    } else if (H.mode === 'bowl') {
      H.kBalls++; H.kRuns += runs; if (out) H.kWkts++;
      say(out ? (out === 'bowled' ? 'Bowled him! Stumps everywhere' : 'Caught! You got him!') : runs === 6 ? 'Six! He smashed that one' : runs === 4 ? 'Four to the kids' : runs ? `${runs} run${runs > 1 ? 's' : ''} to the kids` : 'Beaten! Dot ball', out ? 'wicket' : runs >= 4 ? 'boundary' : runs ? 'runs' : 'dot');
      const done = H.kRuns > H.runs ? 'lost' : H.kWkts >= 3 || H.kBalls >= 18 ? (H.kRuns === H.runs ? 'tie' : 'won') : null;
      if (done) setTimeout(() => {
        if (H.mode !== 'bowl') return;
        say(done === 'won' ? `You won by ${H.runs - H.kRuns} runs! 🏆` : done === 'tie' ? 'A tie! Everyone cheers' : 'The kids won this time — another match?', 'result');
        setTimeout(() => { if (H.mode) { H.runs = H.balls = H.wkts = H.kRuns = H.kBalls = H.kWkts = 0; setMode('bat'); say('New match — you bat first', 'innings'); } }, 3500);
      }, 1600);
    }
  };
  const setMode = (m) => {
    H.mode = m; phase = 'wait'; T = 0; swingT = -1; H.go = false; H.pressK = -1;
    if (m === 'bat') { const p = lw(...spots.bat); H.boy.x = p.x; H.boy.z = p.z; H.boy.face = face(p, crease.x, crease.z); H.boy.anim = 'stance'; R.bat.prop?.('none', false); bat.visible = false; boyBat.visible = true; }
    if (m === 'bowl') { const p = lw(...spots.bowl); H.boy.x = p.x; H.boy.z = p.z; H.boy.face = face(p, batPt.x, batPt.z); H.boy.anim = 'idle'; bat.visible = true; boyBat.visible = false; }
    if (!m) { bat.visible = true; boyBat.visible = false; }
  };
  H.start = () => { H.runs = H.balls = H.wkts = H.kRuns = H.kBalls = H.kWkts = 0; setMode('bat'); say('Street cricket! You bat first — Space to swing', 'start'); };
  H.stop = () => { setMode(null); };
  H.swap = () => { setMode(H.mode === 'bat' ? 'bowl' : 'bat'); say(H.mode === 'bat' ? 'You take the bat' : 'You take the ball', 'innings'); };
  H.action = () => {
    if (H.mode === 'bat' && phase === 'flight' && swingT < 0) { H.pressK = Math.min(1, T / 0.75); swingT = 0; H.boy.swing = 0; }
    else if (H.mode === 'bowl' && phase === 'wait' && !H.go) { H.go = true; H.quality = 1 - Math.abs(H.meter); }
  };
  // the kite flyer, string up to the kite
  const kiteKid = kid({ dress: 'shorts', top: '#f4f4f0', bottom: '#5b5246', skin: '#86573b', sleeves: 'short' });
  const kitePos = { x: 15, z: -42 };
  kiteKid.poseHook = (P, t) => { P.sh1 = -2.2 + Math.sin(t * 1.3) * 0.25; P.el1 = -0.3; P.sh0 = -1.3; P.el0 = -0.6; P.headX = -0.6; P.headY = 0; };
  const stringGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const string = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: '#f4f0e6', transparent: true, opacity: 0.6 }));
  string.frustumCulled = false;
  scene.add(string);
  let mode = 'day';
  const all = [...Object.values(R), kiteKid];
  const _v = new THREE.Vector3();
  const move = (s, x, z, v, dt) => {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < 0.25) { s.speed = 0; return true; }
    s.x += ((x - s.x) / d) * Math.min(d, v * dt); s.z += ((z - s.z) / d) * Math.min(d, v * dt);
    s.face = Math.atan2(x - s.x, z - s.z); s.speed = v;
    return false;
  };
  return {
    cricket: H,
    setWeather(w) { mode = w.night ? 'night' : w.rain ? 'rain' : 'day'; },
    update(dt, boy) {
      const show = mode !== 'night';
      for (const p of all) p.root.visible = show;
      ball.visible = string.visible = show;
      if (!show) return;
      const nearC = Math.abs(boy.x - C.x) + Math.abs(boy.z - C.z) < 160;
      if (nearC) {
        T += dt;
        if (swingT >= 0) swingT += dt;
        if (H.mode && mode !== 'day') { setMode(null); hooks.onCricket?.('stop', mode === 'rain' ? 'Rain stops play!' : 'Too dark to see the ball'); }
        if (H.lastT > 0) H.lastT -= dt;
        if (H.boy.swing >= 0) { H.boy.swing += dt; if (H.boy.swing > 0.6) H.boy.swing = -1; }
        if (H.boy.bowl >= 0) { H.boy.bowl += dt; if (H.boy.bowl > 0.5) H.boy.bowl = -1; }
        H.meter = Math.sin(performance.now() * 0.0042);
        if (mode === 'rain') {
          // monsoon! everyone jumps about in the rain
          for (const s of Object.values(st)) { s.speed = 0; s.action = 'play'; }
          ball.visible = false;
        } else {
          for (const s of Object.values(st)) s.action = 'idle';
          st.keep.action = 'keeper';
          // the kid whose place the boy has taken goes out to field
          const out = H.mode === 'bat' ? st.bat : H.mode === 'bowl' ? st.bowl : null;
          if (out) move(out, fieldSpot[H.mode].x, fieldSpot[H.mode].z, 2.2, dt);
          else { if (phase === 'wait' || phase === 'runup') move(st.bat, st.bat.home.x, st.bat.home.z, 2.2, dt); }
          const humanBowl = H.mode === 'bowl', B = humanBowl ? H.boy : st.bowl;
          const moveB = (x, z, v) => {
            if (!humanBowl) return move(st.bowl, x, z, v, dt);
            const d = Math.hypot(x - H.boy.x, z - H.boy.z);
            if (d < 0.25) { H.boy.speed = 0; return true; }
            H.boy.x += ((x - H.boy.x) / d) * Math.min(d, v * dt); H.boy.z += ((z - H.boy.z) / d) * Math.min(d, v * dt); H.boy.face = Math.atan2(x - H.boy.x, z - H.boy.z); H.boy.speed = v;
            return false;
          };
          if (phase === 'wait') {
            const home = humanBowl ? lw(...spots.bowl) : st.bowl.home;
            const back = moveB(home.x, home.z, 2.2);
            if (humanBowl && back) H.boy.face = face(H.boy, batPt.x, batPt.z);
            ballAt(B.x, groundHeight(B.x, B.z) + 0.9, B.z);
            if (humanBowl ? H.go && back : T > 2.5 && st.bowl.speed === 0) { phase = 'runup'; T = 0; }
          } else if (phase === 'runup') {
            const done = moveB(crease.x, crease.z, 4.2);
            ballAt(B.x, groundHeight(B.x, B.z) + 0.95, B.z);
            if (done) { phase = 'bowl'; T = 0; if (humanBowl) H.boy.bowl = 0; }
          } else if (phase === 'bowl') {
            if (humanBowl) H.boy.face = face(H.boy, batPt.x, batPt.z); else st.bowl.face = face(st.bowl, batPt.x, batPt.z);
            if (T > 0.35) { phase = 'flight'; T = 0; from = { x: crease.x, y: groundHeight(crease.x, crease.z) + 2.0, z: crease.z }; H.pressK = -1; }
          } else if (phase === 'flight') {
            const k = Math.min(1, T / 0.75);
            const bounce = 0.62;
            const x = from.x + (batPt.x - from.x) * k, z = from.z + (batPt.z - from.z) * k;
            const gy = groundHeight(x, z);
            const y = k < bounce ? gy + from.y - gy - (from.y - gy) * (k / bounce) ** 2 : gy + Math.sin(((k - bounce) / (1 - bounce)) * Math.PI * 0.55) * 0.75;
            ballAt(x, y, z);
            if (H.mode !== 'bat' && k > 0.85 && swingT < 0) swingT = 0;
            if (k >= 1) {
              const r = resolve(x, z);
              if (r.runs > 0 && !r.out) {
                // hit! off it goes, and the nearest fielder chases
                hooks.onBat?.(Math.hypot(boy.x - x, boy.z - z));
                const a = (H.mode === 'bat' ? H.aim * 0.9 + (H.pressK - 0.86) * 5 : 0) + (Math.random() - 0.5) * (H.mode === 'bat' ? 0.6 : 2.4);
                const d = r.runs >= 6 ? 34 + Math.random() * 8 : r.runs >= 4 ? 26 + Math.random() * 6 : r.runs === 2 ? 14 + Math.random() * 4 : 7 + Math.random() * 4;
                const L = lw(Math.sin(a) * d, 8 - Math.cos(a) * d);
                from = { x, y, z }; to = { x: L.x, y: groundHeight(L.x, L.z) + 0.05, z: L.z };
                flight = r.runs >= 6 ? 2.6 : r.runs >= 4 ? 1.6 : 1.3 + Math.random() * 0.5; peak = r.runs >= 6 ? 11 : r.runs >= 4 ? 1.2 : 2 + Math.random() * 3;
                const fielders = [st.f1, st.f2, out].filter(Boolean);
                chaser = fielders.sort((p, q) => Math.hypot(p.x - L.x, p.z - L.z) - Math.hypot(q.x - L.x, q.z - L.z))[0];
                phase = 'hit';
              } else if (r.out === 'caught') {
                const L = lw((Math.random() - 0.5) * 12, -2 - Math.random() * 6);
                hooks.onBat?.(Math.hypot(boy.x - x, boy.z - z));
                from = { x, y, z }; to = { x: L.x, y: groundHeight(L.x, L.z) + 1.4, z: L.z }; flight = 1.6; peak = 7;
                chaser = [st.f1, st.f2].sort((p, q) => Math.hypot(p.x - L.x, p.z - L.z) - Math.hypot(q.x - L.x, q.z - L.z))[0];
                phase = 'hit';
              } else if (r.out === 'bowled') { from = { x, y, z }; phase = 'stumps'; hooks.onStumps?.(Math.hypot(boy.x - x, boy.z - z)); }
              else { from = null; phase = 'keep'; }
              if (H.mode) score(r.runs, r.out);
              T = 0;
            }
          } else if (phase === 'stumps') {
            // through the batsman and into the stumps, then the keeper picks it up
            const k = Math.min(1, T / 0.25);
            ballAt(from.x + (stumps.x - from.x) * k, groundHeight(stumps.x, stumps.z) + 0.3, from.z + (stumps.z - from.z) * k);
            if (T > 0.9) { phase = 'keep'; T = 0; }
          } else if (phase === 'hit') {
            const k = Math.min(1, T / flight);
            ballAt(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(k * Math.PI) * peak, from.z + (to.z - from.z) * k);
            const got = move(chaser, to.x, to.z, 3.6, dt);
            if (k >= 1 && got) { phase = 'throw'; T = 0; from = { x: chaser.x, y: groundHeight(chaser.x, chaser.z) + 1.2, z: chaser.z }; }
          } else if (phase === 'keep' || phase === 'throw') {
            const k = Math.min(1, T / 1.0);
            const src = phase === 'keep' ? { x: st.keep.x, y: groundHeight(st.keep.x, st.keep.z) + 0.6, z: st.keep.z } : from;
            const dst = { x: B.x, y: groundHeight(B.x, B.z) + 1.0, z: B.z };
            ballAt(src.x + (dst.x - src.x) * k, src.y + (dst.y - src.y) * k + Math.sin(k * Math.PI) * 2.5, src.z + (dst.z - src.z) * k);
            if (k >= 1) { phase = 'wait'; T = 0; swingT = -1; H.go = false; }
          }
          if (phase !== 'hit' && phase !== 'throw') { move(st.f1, st.f1.home.x, st.f1.home.z, 2.0, dt); move(st.f2, st.f2.home.x, st.f2.home.z, 2.0, dt); }
          else if (chaser !== st.f1) move(st.f1, st.f1.home.x, st.f1.home.z, 2.0, dt);
          else move(st.f2, st.f2.home.x, st.f2.home.z, 2.0, dt);
          if (swingT > 0.6) swingT = -1;
          if (H.mode === 'bat') H.boy.face = face(H.boy, crease.x, crease.z);
          for (const k of ['bat', 'keep', 'f1', 'f2', 'bowl']) if (st[k].speed === 0 && (k !== 'bowl' || H.mode === 'bowl')) st[k].face = face(st[k], ball.position.x, ball.position.z);
          H.phase = phase;
        }
        for (const s of Object.values(st)) {
          s.p.root.position.set(s.x, groundHeight(s.x, s.z), s.z);
          s.p.root.rotation.y = s.face;
          s.p.setGear('none');
          s.p.update(dt, s.speed, s.speed > 0 ? 'walk' : s.action);
        }
      }
      // kite flyer
      const kgy = groundHeight(kitePos.x, kitePos.z);
      kiteKid.root.position.set(kitePos.x, kgy, kitePos.z);
      const kp = village.kite.position;
      kiteKid.root.rotation.y = Math.atan2(kp.x - kitePos.x, kp.z - kitePos.z);
      kiteKid.setGear(mode === 'rain' ? 'umbrella' : 'none');
      kiteKid.update(dt, 0, 'idle');
      string.visible = mode !== 'rain' && !kiteKid.absent;
      village.kite.visible = mode !== 'rain';
      if (kiteKid.absent) return; // (too far off to be seen: no hand to tie the string to)
      kiteKid.arms[1].hand.getWorldPosition(_v);
      const pos = stringGeo.attributes.position;
      pos.setXYZ(0, _v.x, _v.y, _v.z); pos.setXYZ(1, kp.x, kp.y, kp.z); pos.needsUpdate = true;
    },
  };
}
