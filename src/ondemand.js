// Building things when they're needed. Most of an 8 km map is never visited in one session, so what lives far
// off — the jungle's animals, the people of the outer villages, the vehicles parked about them, the desert's
// plants — isn't made when the game loads: each is a job here, with a place and a distance, and is built once
// the boy comes within that distance of it. Every distance is well beyond where the thing can first be seen, and
// the work is done a small step at a time (a few milliseconds a frame), nearest first, so nothing pops in and
// nothing hitches. Suddenly somewhere else (a shared link, a plane patched up at the airstrip), everything
// there is built at once instead.
//
// A job's build is a function, or a generator that yields between steps. It must not put anything in the way
// that a player could reach before it runs: colliders and walkable surfaces belong at load, with the layout.
import { addTinyCull, freeStaticIn, uploadQueue, uploadStep } from './perf.js';
import { shareLate } from './mats.js';
import { warmUp } from './warm.js';

const jobs = []; // not begun yet, or part way through
let live = null; // { scene, renderer, camera, grain } once the game is running
let lastX = 0, lastZ = 0, look = 0;
// (testing: set log to an array and every step's name and milliseconds are noted in it)
export const demandStats = { built: 0, log: null, waiting: () => jobs.map((j) => j.name) };

// dist: how far it is from the boy (by default from x, z); r: build within this
export function onDemand({ name, x, z, r, dist, build }) {
  jobs.push({ name, r, dist: dist ?? ((px, pz) => Math.hypot(px - x, pz - z)), build, it: null, d: Infinity });
}

function step(j) {
  const t0 = performance.now();
  let done = true;
  try {
    if (!j.it) { const g = j.build(); if (g && typeof g.next === 'function') { j.it = g; done = false; } }
    else done = !!j.it.next().done;
  } catch (err) { console.error(`building ${j.name}:`, err); } // (dropped, rather than tried again every frame)
  const ms = performance.now() - t0;
  demandStats.log?.push([j.name, ms]);
  if (done) { jobs.splice(jobs.indexOf(j), 1); demandStats.built++; }
}
// everything within reach of a place, all at once (while loading, or after a jump across the map)
export function buildAround(x, z, k = 1) {
  for (const j of [...jobs]) if (j.dist(x, z) < j.r * k) while (jobs.includes(j)) step(j);
}

// Put something new in the world. While loading that's all there is to it (what follows is done for the whole
// scene once it's complete); later, each new thing gets the same finishing touches on its own.
export function adopt(scene, o, { tiny = true, parent = scene } = {}) {
  // (someone whose owner hasn't put them anywhere yet stays out of sight till it does, a moment later: not
  // standing on the road at the middle of the map for the traffic to run into)
  if (!o.isMesh && !o.position.x && !o.position.z) o.visible = false;
  if (!live) { parent.add(o); return o; }
  shareLate(o);
  live.grain?.(o);
  parent.updateWorldMatrix(true, false);
  parent.add(o); o.updateMatrixWorld(true);
  // (the tiniest pieces make no shadow worth drawing, as at load)
  o.traverse((m) => {
    if (!m.isMesh || !m.castShadow || m.isInstancedMesh || m.isBatchedMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere.radius * m.matrixWorld.getMaxScaleOnAxis() < 0.05) m.castShadow = false;
  });
  if (tiny) addTinyCull(o);
  freeStaticIn(o);
  // a kind of surface not drawn before: its shader is made in the background first
  const wait = warmUp(live.renderer, live.camera, live.scene, [o], live.target());
  if (wait) {
    o.removeFromParent();
    wait.then(() => { if (!o.parent) parent.add(o); });
  }
  uploadQueue(o);
  return o;
}

export function demandLive(opts) { live = opts; }

// once a frame: a little of whatever is wanted next
export function pumpDemand(px, pz, budget = 4) {
  if (!live) return;
  const jump = Math.hypot(px - lastX, pz - lastZ) > 150;
  lastX = px; lastZ = pz;
  if (jump) { buildAround(px, pz, 0.8); look = 0; }
  const t0 = performance.now();
  if (jobs.length && --look <= 0) { look = 8; for (const j of jobs) j.d = j.dist(px, pz) - j.r; jobs.sort((a, b) => a.d - b.d); }
  while (jobs.length && jobs[0].d < 0 && performance.now() - t0 < budget) step(jobs[0]);
  uploadStep(live.renderer, live.camera, Math.max(1, budget - (performance.now() - t0)));
}
