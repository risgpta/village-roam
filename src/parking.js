// Where the parked vehicles stand: each one's whole body (its box on the ground, not just a circle round its
// middle) kept clear of walls, the plinths and verandahs round the houses, trees, posts, tall crops, water, the
// railway and the other vehicles. Run once the village is built, when everything solid is in the collider list.
import { forColliders, pushOut, groundHeight, heightAt, fieldType, dirtMask, layout, riverDist, canalDist, trackDist, RIVER_HALF, CANAL } from './world.js';

// the fair's parking lot is kept clear of the sunflowers it was cut out of
export function inFairParking(x, z) {
  const M = layout.mela;
  if (!M) return false;
  const dx = x - M.x, dz = z - M.z, c = Math.cos(M.rot), s = Math.sin(M.rot), lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < 9 && lz > M.r - 1 && lz < 37;
}
const tallCrop = (x, z) => { const f = fieldType(x, z); return (f === 4 || f === 5) && dirtMask(x, z) <= 0.2 && !inFairParking(x, z); };

const TWO = { bicycle: [0, 0, 0.32, 0.9], moped: [0, 0, 0.38, 0.95], scooter: [0, 0, 0.38, 0.95], camel: [0, 0, 0.6, 1.5], elephant: [0, 0, 1.0, 2.0] };
// a vehicle's body on the ground: [across, along] of its middle, half its width, half its length
export const bodyOf = (v) => v.box ?? TWO[v.name] ?? [0, 0, v.rad ?? 0.5, v.rad ?? 0.5];
const place = (v, x, z, rot) => { const [lx, lz, hw, hd] = bodyOf(v), c = Math.cos(rot), s = Math.sin(rot); return { x: x + lx * c + lz * s, z: z - lx * s + lz * c, hw, hd, c, s }; };

// do two bodies come within `gap` of each other? (separating axes)
function meet(a, b, gap) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [p, q] of [[a, b], [b, a]]) for (const [ux, uz, h] of [[p.c, -p.s, p.hw], [p.s, p.c, p.hd]]) {
    const r = Math.abs(ux * q.c - uz * q.s) * q.hw + Math.abs(ux * q.s + uz * q.c) * q.hd;
    if (Math.abs(dx * ux + dz * uz) > h + r + gap) return false;
  }
  return true;
}

const GAP = 0.45; // clear space round the body
const BOUGHS = 1.9; // (and from a tree's trunk to anything tall: its low branches lean out over the ground)
// does the vehicle fit here, its whole length?
export function fits(v, x, z, rot, vehicles) {
  const B = place(v, x, z, rot), y = heightAt(B.x, B.z), p = { x: 0, z: 0 }, tall = B.hw > 0.9;
  if (trackDist(B.x, B.z) < 5 + B.hd || riverDist(B.x, B.z) < RIVER_HALF + 1.5 + B.hd || canalDist(B.x, B.z) < CANAL.half + 1.5 + B.hd) return false;
  // circles as wide as the body, along its length
  const n = Math.max(1, Math.ceil((2 * (B.hd - B.hw)) / (B.hw * 0.8))), run = Math.max(0, B.hd - B.hw * 0.6);
  for (let i = 0; i <= n; i++) {
    const t = -run + (2 * run * i) / n, cx = B.x + B.s * t, cz = B.z + B.c * t;
    let hit = false;
    forColliders(cx, cz, B.hw + (tall ? BOUGHS : GAP), (o) => {
      if (hit || (o.height !== undefined && o.height < y - 0.3) || (o.minY !== undefined && y < o.minY)) return;
      p.x = cx; p.z = cz;
      if (pushOut(p, B.hw + (tall && o.kind === 'c' && o.r >= 0.25 ? BOUGHS : GAP), o)) hit = true;
    });
    if (hit) return false;
  }
  // level, dry ground under all of it: no plinth, step or platform, no steep bank, no tall crops
  let lo = Infinity, hi = -Infinity;
  const nx = 2 + Math.ceil(B.hw), nz = 2 + Math.ceil(B.hd * 1.5);
  for (let i = -nx; i <= nx; i++) for (let k = -nz; k <= nz; k++) {
    const lx = (i / nx) * (B.hw + 0.3), lz = (k / nz) * (B.hd + 0.3), wx = B.x + lx * B.c + lz * B.s, wz = B.z - lx * B.s + lz * B.c, h = heightAt(wx, wz);
    if (groundHeight(wx, wz) - h > 0.05 || tallCrop(wx, wz)) return false;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  if (hi - lo > 0.35 + 0.16 * B.hd) return false;
  for (const o of vehicles) {
    if (o === v || !o.park || Math.abs(o.park.x - x) + Math.abs(o.park.z - z) > 24) continue;
    if (meet(B, place(o, o.park.x, o.park.z, o.park.rot), 0.3)) return false;
  }
  return true;
}

// Every land vehicle that doesn't fit where it was put (or stands on a road: `onRoad(v, x, z)` > 0 says how far in)
// goes to the nearest place where it does.
export function settleParking(vehicles, onRoad) {
  let moved = 0; const stuck = [];
  for (const v of vehicles) {
    if (v.water || v.fly || !v.park) continue;
    const P = v.park, road = onRoad(v, P.x, P.z);
    if (road <= 0 && fits(v, P.x, P.z, P.rot, vehicles)) continue;
    let best = null;
    // (off the roads altogether if there's anywhere like that close by; else no further onto one than it was)
    for (const [allow, far] of [[0, 18], [Math.max(0, road), 18], [0, 40]]) {
      for (let r = 0; r <= far && !best; r += 0.75) {
        const n = r ? Math.min(28, Math.ceil(r * 5)) : 1;
        for (let i = 0; i < n && !best; i++) {
          const a = (i / n) * Math.PI * 2, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
          if (onRoad(v, x, z) > allow) continue;
          for (const rot of [P.rot, P.rot + Math.PI / 2]) if (fits(v, x, z, rot, vehicles)) { best = { x, z, rot }; break; }
        }
      }
      if (best) break;
    }
    if (best) { Object.assign(P, best); moved++; } else stuck.push(v.name);
  }
  return { moved, stuck };
}
