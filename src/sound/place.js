// What's around you, as far as the ear is concerned: the trees overhead, whether there are palms or a standing crop,
// which way the water lies, the nearest roofs, what you're under. (Gone over afresh only as you move.)
import { layout, fieldType, heightAt, TRACK_PONDS, TEA, PUMP, tunnelAt } from '../world.js';
const near = { x: 1e9, z: 1e9, trees: [], homes: [], green: 0, palm: 0 }, out = {};
const HOMEY = 95;
function survey(x, z) {
  near.x = x; near.z = z; near.trees = []; near.homes = []; near.green = 0; near.palm = 0;
  for (const [list, palm] of [[layout.trees, 0], [layout.jungleGiants, 0], [layout.palms, 1]]) for (const o of list) {
    const dx = o.x - x, dz = o.z - z; if (dx > 70 || dx < -70 || dz > 70 || dz < -70) continue; const d = Math.hypot(dx, dz); if (d > 70) continue;
    if (palm) near.palm += Math.max(0, 1 - d / 28); else near.green += Math.max(0, 1 - d / 32); if (d > 7 && near.trees.length < 40) near.trees.push(o);
  }
  const b = layout.banyan; if (b) { const d = Math.hypot(b.x - x, b.z - z); if (d < 70) { near.trees.push(b); near.green += Math.max(0, 1 - d / 40) * 2; } }
  for (const h of layout.houses) { const d = Math.abs(h.x - x) + Math.abs(h.z - z); if (d < HOMEY * 1.4 && Math.hypot(h.x - x, h.z - z) < HOMEY) near.homes.push(h); }
}
// water(x, z): metres to running water there · o: { hour, night, rain, storm, season, jungle, space, roof, tin: [{x, z}], dv, village }
export function soundPlace(p, water, river, o) {
  if (Math.abs(p.x - near.x) + Math.abs(p.z - near.z) > 9) survey(p.x, p.z);
  Object.assign(out, o);
  out.trees = near.trees; out.homes = near.homes; out.green = Math.min(1, near.green / 2.2); out.palm = Math.min(1, near.palm / 1.5);
  const f = fieldType(p.x, p.z); out.crop = (o.season === 'winter' || o.season === 'autumn') ? 0 : f >= 1 && f <= 5 ? 1 : 0;
  let H = null, hd = 1e9; for (const h of near.homes) { const d = Math.hypot(h.x - p.x, h.z - p.z); if (d < hd) { hd = d; H = h; } } out.nearHome = H ? { x: H.x, z: H.z, d: hd } : null;
  // which way the water is: the way it gets nearer
  out.waterAt = null; if (river < 115) { const gx = water(p.x + 3, p.z) - water(p.x - 3, p.z), gz = water(p.x, p.z + 3) - water(p.x, p.z - 3), m = Math.hypot(gx, gz); if (m > 0.5) out.waterAt = { x: p.x - (gx / m) * Math.max(3, river), z: p.z - (gz / m) * Math.max(3, river) }; }
  out.pond = 999; out.pondAt = null; for (const P of TRACK_PONDS) { const d = Math.hypot(P.x - p.x, P.z - p.z) - P.r; if (d < out.pond) { out.pond = Math.max(0, d); out.pondAt = P; } } if (o.jungle > 0.3 || f === 3) out.pond = Math.min(out.pond, 25);
  out.tinAt = null; let td = 1e9; for (const s of o.tin ?? []) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < td) { td = d; out.tinAt = { x: s.x, z: s.z, d }; } }
  out.templeAt = layout.temple; out.pumpAt = Math.hypot(PUMP.x - p.x, PUMP.z - p.z) < 110 ? PUMP : null;
  out.cowAt = null; let cd = 60; for (const c of layout.cows) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < cd) { cd = d; out.cowAt = c; } }
  out.teaD = Math.hypot(TEA.x - p.x, TEA.z - p.z); out.teaAt = TEA;
  return out;
}
export function inTunnel(p) { return !!tunnelAt(p.x, p.z) && p.y < heightAt(p.x, p.z, false) - 2.5; }

// the road's traffic as the ear needs it, nearest first
const road = []; let rid = 0;
export function soundRoad(list, p) {
  road.length = 0;
  for (const t of list) {
    if (!t.holder?.visible || t.taken || t.crash || t.kind === 'walker') continue; const d = Math.hypot(t.p.x - p.x, t.p.z - p.z); if (d > 95) continue;
    const kind = roadKind(t); if (kind === 'bicycle') continue; const S = (t._snd ??= { id: ++rid }), sp = t.speed ?? 0;
    S.kind = kind; S.x = t.p.x; S.z = t.p.z; S.d = d; S.speed = sp; S.vx = Math.sin(t.heading) * sp; S.vz = Math.cos(t.heading) * sp; S.diesel = kind === 'bus' || kind === 'jeep' || kind === 'tractor'; S.toots = kind !== 'cart' && kind !== 'tonga' && kind !== 'tractor'; road.push(S);
  }
  return road.sort((a, b) => a.d - b.d);
}
// what a traveller on the road is, for its horn
export function roadKind(t) {
  if (t.kind === 'cart') return t.tractor ? 'tractor' : t.tonga ? 'tonga' : 'cart';
  if (t.kind === 'bike') return t.motor ? (t.bike?.kind === 'scooter' ? 'scooter' : 'moped') : 'bicycle';
  return t.label === 'Car' ? 'car' : t.kind;
}

// the trains within earshot, nearest first: the nearest part of each, how it's moving, and how far along the line it is
const RUN = [];
export function soundTrains(trains, p, mine) {
  RUN.length = 0;
  for (const tr of trains) {
    const B = tr.boxes; if (!B.length) continue; if (tr !== mine && Math.abs(B[0].x - p.x) + Math.abs(B[0].z - p.z) > 1100) continue;
    let nd = 1e9, n = null, e = null; for (const b of B) { const d = Math.max(0, Math.hypot(b.x - p.x, b.z - p.z) - b.hd); if (d < nd) { nd = d; n = b; } if (b.loco) e = b; }
    if (nd > 430 || (tr.mode === 'wait' && tr !== mine)) { tr._sx = undefined; continue; }
    // the nearest point along that coach
    const dir = tr.dir ?? 1, ux = Math.sin(n.rot), uz = Math.cos(n.rot), s = Math.max(-n.hd, Math.min(n.hd, (p.x - n.x) * ux + (p.z - n.z) * uz)), A = (tr._at ??= {});
    A.x = n.x + ux * s; A.z = n.z + uz * s; A.vx = n.vx; A.vz = n.vz; tr.nAt = A; tr.nd = Math.hypot(A.x - p.x, A.z - p.z); tr.eAt = e;
    if (!tr.axles) { tr.axles = []; for (const c of tr.cars) { const bo = c.L / 2 - (c.coach ? 2.6 : 1.9); for (const q of c.L > 7 ? [-bo - 1, -bo + 1, bo - 1, bo + 1] : [-1, 1]) tr.axles.push(c.off + q); } }
    // along the line in the direction of travel: the head, and the place on the line nearest you (from the coach it's level with)
    tr.along = tr.travel ?? 0; const k = B.indexOf(n), off = tr.cars[k]?.off ?? 0, sg = tr.cars[k]?.rev ? -1 : 1; tr.tx = ux * sg; tr.tz = uz * sg; const j = tr.along - off + s * sg; if (!(Math.abs(j - (tr.nJoint ?? 1e9)) < 9) || tr === mine) tr.nJoint = j; tr.myOff = off - s * sg; // (held still while the train goes by)
    try { const q = (tr.head ?? 0) - (tr.sOff ?? 0) - dir * off; tr.onBridge = !tr.svcOpen && !!tr.tk?.bridgeS?.(q); } catch { tr.onBridge = false; }
    RUN.push(tr);
  }
  return RUN.sort((a, b) => (b === mine) - (a === mine) || a.nd - b.nd);
}
