// World definition: terrain height, river, railway, paths, and the deterministic village layout.
import { fbm, noise2, rng, smoothstep, lerp } from './noise.js';
import { M_N, M_STEP, M_HALF, M_PAD, M_STAIRS, M_ROAD, M_HEIGHTS } from './mountain.data.js';
import { BAKE_N } from './bakesizes.js';

export const INNER_HALF = 4100; // detailed terrain half-size (m)
export const OUTER_HALF = 8000; // far hills / mountains
export const MID_HALF = 4900; // a mid-detail ring round the inner terrain
export const DATA_HALF = 4100; // grass data texture half-size (m)
export const WATER_Y = -0.4;
// the season can lower the river (summer): physics and swimmers use WATER_Y + WATER.off
export const WATER = { off: 0 };
export const RIVER_HALF = 45; // (a broad river: 90 m bank to bank)
export const SQUARE = { x: -2, z: 2, r: 12 };
// Ponds by the railway (found when each line is laid, see makeTrack): some right under the line, which then
// crosses them on a bridge; some just beside it. { x, z, r, level (the water), depth, bridge }
export const TRACK_PONDS = [];
// how far (x, z) is inside the nearest pond's edge (negative: inside), or a big number
export function pondDist(x, z) {
  let m = 1e9;
  for (const P of TRACK_PONDS) { const dx = x - P.x, dz = z - P.z; if (dx > P.r + 40 || dx < -P.r - 40 || dz > P.r + 40 || dz < -P.r - 40) continue; m = Math.min(m, Math.hypot(dx, dz) - P.r); }
  return m;
}
// the pond's bowl dug into the ground, its bank easing back up to the land round it
function pondCarve(x, z, h) {
  for (const P of TRACK_PONDS) {
    const dx = x - P.x, dz = z - P.z, R2 = P.r + 9;
    if (dx > R2 || dx < -R2 || dz > R2 || dz < -R2) continue;
    const d = Math.hypot(dx, dz);
    if (d >= R2) continue;
    const t = d / P.r, bowl = d < P.r ? P.level - 0.15 - P.depth * (1 - t * t) : P.level + 0.25;
    const w = 1 - smoothstep(P.r, R2, d);
    h = lerp(h, Math.min(h, bowl), w);
  }
  return h;
}
export const PLAY_RADIUS = 4050; // (half as much land again as it was) a wide belt of country outside the ring line, the land rising into the far mountains near the edge
export const TRACK_Y = 1.3;

// (its course has moved east each time it was widened, 25 m in all, so its west bank is still where it always was by
// the village; everything on the east bank moved over with it)
export const riverX = (z) => 97 + 22 * Math.sin(z * 0.011) + 8 * Math.sin(z * 0.027 + 1.3);
export const riverSlope = (z) => 22 * 0.011 * Math.cos(z * 0.011) + 8 * 0.027 * Math.cos(z * 0.027 + 1.3);
export const roadX = (z) => -2 + 5 * Math.sin(z * 0.018);
export const pathZ = (x) => 3 + 4 * Math.sin(x * 0.05 + 0.5);
export const riverDist = (x, z) => Math.abs(x - riverX(z));
// The world was spread out: the home village stays as it was, but everything beyond ~240 m now sits further
// away, so there's more open country between villages. warp() maps the old positions to the new ones.
const W_R0 = 240, W_K = 1.9375;
export const warpR = (r) => (r <= W_R0 ? r : W_R0 + (r - W_R0) * W_K);
export function warp(x, z) { const r = Math.hypot(x, z); if (r <= W_R0) return { x, z }; const f = warpR(r) / r; return { x: x * f, z: z * f }; }
export const trackZ = (x) => -118 + 12 * Math.sin(x * 0.006 + 0.4);
export const trackSlope = (x) => 12 * 0.006 * Math.cos(x * 0.006 + 0.4);
// a second line: runs alongside the first (7 m south) past the village, then curves away south into its own tunnels
const ss01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const off2 = (x) => 7.5 + 62 * ss01(110, 470, x) + 34 * ss01(205, 520, -x); // (side by side through the village station, west of the crossing)
export const trackZ2 = (x) => trackZ(x) - off2(x);
export const trackSlope2 = (x) => (trackZ2(x + 0.5) - trackZ2(x - 0.5));

export const EH = { x: riverX(80) + RIVER_HALF + 28, z: 80 }; // east hamlet across the river
export const HILLTOP = { x: roadX(-warpR(470)), z: -warpR(470) };
// Little Marigold: a smaller village up the road to the north-west, with a post office and a little hospital
export const NV = { x: -172, z: 178 };
// the school by the road north of the village, facing the road (front = -x)
export const SCHOOL = { x: 50, z: 118, rot: -Math.PI / 2 };
// a walled flower garden west of the road
export const GARDEN = { x: -40, z: 84, hw: 9, hd: 7 };
// fields: [type, x0, x1, z0, z1]   1 mustard, 2 wheat, 3 rice paddy, 4 sugarcane, 5 sunflower, 6 ploughed (tractor)
export const FIELDS = [
  [1, -112, -42, -58, 48], [2, 20, 54, -88, -24], [3, 152, 212, -90, -22], [4, -210, -140, -70, 10],
  [5, -125, -62, 66, 124], [6, -78, -16, -215, -150],
  // a harvested field by the road where the walk starts: just stubble left, ready to be burnt off (fire.js)
  [7, -50, -18, 190, 222],
];
export const STUBBLE = { x0: -50, x1: -18, z0: 190, z1: 222 };
export const PADDY_Y = 0.55;
// the weekly haat: two rows of stalls facing a lane that runs east off the road
export const MARKET = { x: 24, z: 88, x0: 8, x1: 38 };
MARKET.stalls = [];
for (const [i, x] of [13, 18.5, 24, 29.5, 35].entries()) {
  MARKET.stalls.push({ x, z: MARKET.z + 4.2, rot: Math.PI, i: i * 2 }, { x: x + 1.5, z: MARKET.z - 4.2, rot: 0, i: i * 2 + 1 });
}
// Bluestone: a Rajasthani desert village east of the river, reached by a road over a new bridge
export const RV = warp(305, 150);
export const RBRIDGE = { z: 150 };
RBRIDGE.x = riverX(RBRIDGE.z);
RBRIDGE.rot = Math.atan(riverSlope(RBRIDGE.z));
export const desertMask = (x, z) => Math.max(1 - smoothstep(55, 95, Math.hypot(x - RV.x, z - RV.z)), desertBig(x, z));
// Registan: a big sand desert out in the empty southern hills beyond the river — rolling dunes running across
// the west wind, khejri trees and cactus, an oasis, camels (see desert.js). Its edge wanders (noise on the
// radius); toward the far mountains it gives way to them.
export const DESERT = { x: 1560, z: 3010, r: 760 };
export function desertBig(x, z) {
  const dx = x - DESERT.x, dz = z - DESERT.z;
  if (Math.abs(dx) > DESERT.r + 160 || Math.abs(dz) > DESERT.r + 160) return 0;
  const d = Math.hypot(dx, dz) + fbm(x * 0.004 + 5, z * 0.004 - 3, 2) * 150;
  return (1 - smoothstep(DESERT.r * 0.7, DESERT.r, d)) * (1 - smoothstep(3650, 3900, Math.hypot(x, z)));
}
// the dunes' own shape: long ridges across the wind, a gentle windward slope and a steeper slip face, the crests
// rising and falling along their length
function duneHeight(x, z) {
  const ca = 0.94, sa = 0.34;
  const u = x * ca + z * sa + fbm(x * 0.0035 + 2, z * 0.0035 - 4, 2) * 140 + fbm(x * 0.012, z * 0.012 + 9, 2) * 18;
  const v = -x * sa + z * ca, ph = u / 92, f = ph - Math.floor(ph);
  const prof = f < 0.58 ? smoothstep(0, 0.58, f) : 1 - smoothstep(0.58, 1, f);
  const crest = Math.max(0, 0.5 + 0.6 * fbm(v * 0.005 + 7, ph * 0.7, 2));
  return 31 + fbm(x * 0.0022 + 1, z * 0.0022 + 2, 2) * 7 + prof * (2.5 + 6.5 * crest);
}
// Goldcrest: the ruins of a great old fort on a high, flat-topped hill at the desert's western edge. The hill's top
// is levelled (rTop) and the walls ring it at rWall; a road winds up round the hill to the gate (FORT_ROAD).
export const FORT = { x: 760, z: 3180, rTop: 96, rWall: 80, name: 'Goldcrest' };
// (inside: a stepped tank, a kund, sunk into the hilltop — the ground is dug out under its steps)
FORT.kund = { x: FORT.x + 5.3, z: FORT.z - 43.7, half: 10, rim: 13.8, depth: 6 };
// and in a hollow among the dunes, an oasis: a pool of sweet water ringed with date palms
export const OASIS = { x: 1700, z: 3080, r: 17 };
// two more bridges, and two more villages across the river: Lotus Pond (Bengal) and Palm Grove (Tamil Nadu)
const mkBridge = (z) => ({ z, x: riverX(z), rot: Math.atan(riverSlope(z)) });
export const BRIDGES = [RBRIDGE, mkBridge(-215), mkBridge(298), mkBridge(1600), mkBridge(-2866)]; // (the last two: the far north road, Greenleaf to Sunnymead, and the Frontier road in the far south, Harrowfield to Redrock)
// where the roads bend on the far bank, just off the ends of the bridges (and halfway up Farbank's lane)
export const EAST_BENDS = { b1: [188, 152], farbank: [172, 120], b2: [160, -228], b3: [181, 390] };
export const BV = warp(235, -238); // Bengal
export const TV = warp(205, 345); // Tamil
BV.pond = { x: BV.x + 2, z: BV.z + 22, r: 9 };
export const MH = { ...warp(-480, -60) }; MH.z += 40; // Maharashtra (moved a little north, clear of the station valley)
export const PG = warp(-40, 560); // Pinehill: a hill village of stone and slate
export const ROCKY = [[-40, -690, 75], [-330, -300, 60], [180, 455, 70], [-420, 255, 50], [430, -150, 60], [-90, 650, 55], [470, 420, 55], [-560, -260, 60]].map(([x, z, r]) => { const p = warp(x, z); return [p.x, p.z, r * 1.2]; });
export const NE = warp(235, -530); // the North-East (Assam)
export const NP = warp(640, -20); // Lanternfield: a Muslim village with a masjid and a kabristan
export const MP = warp(-330, 585); // Chapel Green: a Christian village with a church and a cemetery
export const PEAK = warp(-40, -690); // Shikhar: the highest mountain around, a shrine on its summit
// the wild places, spread out with the rest
export const WILD = {
  tiger: { ...warp(-300, -335), r: 30, area: 70 }, wolf: { ...warp(345, 300), r: 35, area: 75 }, elephant: { ...warp(-425, 140), r: 40, area: 85 },
  leopards: [{ ...warp(180, 455), r: 35, area: 45 }, { ...warp(430, -150), r: 35, area: 45 }],
  deer: [warp(-200, -470), warp(360, 420)],
};
// the railway station in its own valley beyond the western tunnel, and the Chapel line's halts
export const STATION = { x: -902, z: 0, name: 'Golden Hollow' };
// the haat: a little market on open ground between Golden Hollow and Chapel Green stations — two rows of stalls along a lane,
// the lane running on as a road to each station
export const HAAT = { x: -527, z: 325, r: 48 };
NE.tea = { x0: NE.x - 70, x1: NE.x - 22, z0: NE.z - 40, z1: NE.z + 30 };
// a hand pump (chapakal) on a little concrete apron, and the overhead water tank
export const PUMP = { x: 8, z: 47, rot: -0.4 };
export const TANK = { x: -32, z: -86 };
// an open patch where the village kids play cricket
export const CRICKET = { x: -24, z: 48, rot: 0.3 };
// the little chai stall by the road, facing the road (local +z points west, toward the road)
export const TEA = { z: -20, rot: -Math.PI / 2 };
TEA.x = roadX(TEA.z) + 5.8;
// The waterfall: far out in the high hills east of the river, nearly a kilometre south of the village. A stream
// runs across a high rock shelf, pours off its edge and drops 68 m into a deep plunge pool, then runs west down its own
// gorge to the river. The terrain is shaped here (heightAt → fallsHeight); falls.js builds the rock and water.
// u = distance downstream (toward the river, -x), v = across (+z).
export const WF = (() => {
  const z = -950, rx = riverX(z);
  const F = { x: rx + RIVER_HALF + 80, z, H: 68, yPool: 2.4 };
  F.lipX = F.x + 4.5;
  F.lipY = F.yPool + F.H;
  F.Lr = F.x - (rx + RIVER_HALF + 1); // the run of the stream from the pool to the river
  return F;
})();
export const fallsMeander = (u) => Math.sin(u * 0.06) * 4 * smoothstep(8, 30, u);
export const fallsFloor = (u, av = 0) => WF.yPool + 0.5 + (WATER_Y + 0.6 - WF.yPool - 0.5) * Math.max(0, Math.min(1, u / WF.Lr)) + Math.max(0, av - 6) * 0.16;
// how far out in the plunge pool's bowl (0 its middle, 1 its rim)
const fallsPool = (u, v) => Math.hypot((u - 7.5) / 9.5, v / 10.5) + noise2(u * 0.21 + 3, v * 0.21) * 0.2;
// the line of the cliff's foot, v metres to the side of the falls: curving forward round the pool, then running on
export const fallsFace = (v) => { const av = Math.abs(v); return 2.1 + 4.5 * Math.pow(Math.min(av, 36) / 36, 2.2) - 4 * smoothstep(36, 58, av); };
function fallsHeight(x, z, h) {
  if (x < WF.x - WF.Lr - 5 || x > WF.x + 195 || z < WF.z - 110 || z > WF.z + 110) return h;
  const u = WF.x - x, v = z - WF.z, av = Math.abs(v);
  // the rock shelf above the falls, with a sheer edge: a high escarpment that runs off to either side and
  // rises on behind into a wooded shoulder of hill, so the drop reads as part of the land, not a lone tower
  const hp = WF.lipY + noise2(x * 0.05, z * 0.05) * 1.2 + Math.max(0, -u - 20) * 0.1 - Math.max(0, av - 30) * 0.22;
  const wP = (1 - smoothstep(30, 105, av)) * smoothstep(-1.2, -4.5, u) * (1 - smoothstep(-95, -190, u));
  h = lerp(h, Math.max(h, hp), wP);
  // the gorge: a floor falling gently toward the river, its walls rising to the hills on either side
  const fl = fallsFloor(u, av) + noise2(x * 0.08, z * 0.08) * 0.35;
  const wF = (1 - smoothstep(30, 62, av)) * smoothstep(-1.0, 1.0, u);
  h = lerp(h, Math.min(h, fl), wF);
  // the plunge pool, no two sides of it alike
  const dp = fallsPool(u, v);
  if (dp < 1) h = Math.min(h, lerp(WF.yPool - 1.9, h, smoothstep(0.5, 1, dp)));
  // the stream bed below, and the channel across the shelf leading to the edge
  // (wide and flat-bottomed, so the terrain grid — a vertex every 2.5 m — really carries it and the water shows)
  if (u > 11) { const dv = Math.abs(v - fallsMeander(u)); if (dv < 5.6) h -= 1.0 * (1 - smoothstep(2.9, 5.6, dv)) * smoothstep(11, 16, u); }
  { const cw = 1 + 1.3 * smoothstep(-26, -8, u); if (u < -3 && u > -78 && av < 3.2 * cw) h -= 1.1 * (1 - smoothstep(1.5 * cw, 3.2 * cw, av)) * smoothstep(-78, -62, u); }
  return h;
}
// bare rock: the cliff face either side of the falls and the steep walls of the gorge just below them
export function fallsRock(x, z) {
  if (x < WF.x - 40 || x > WF.x + 14 || z < WF.z - 95 || z > WF.z + 95) return 0;
  const u = WF.x - x, av = Math.abs(z - WF.z);
  const face = smoothstep(-10, -7, u) * (1 - smoothstep(4, 7.5, u)) * (1 - smoothstep(70, 92, av));
  const walls = smoothstep(9, 15, av) * (1 - smoothstep(30, 44, av)) * smoothstep(-6, -2, u) * (1 - smoothstep(14, 32, u));
  return Math.max(face, walls * 0.85) * (0.75 + 0.25 * noise2(x * 0.3, z * 0.3));
}
// wet rock, mud and spray-darkened ground round the falls, the pool and the stream (for the terrain colours)
export function waterfallMask(x, z) {
  if (x < WF.x - WF.Lr - 5 || x > WF.x + 85 || z < WF.z - 40 || z > WF.z + 40) return 0;
  const u = WF.x - x, v = z - WF.z, av = Math.abs(v);
  let m = 1 - smoothstep(0.9, 1.35, fallsPool(u, v)); // pool and spray
  if (u > 6) m = Math.max(m, 1 - smoothstep(3.5, 6.5, Math.abs(v - fallsMeander(u)))); // stream bed and banks
  if (u < -3 && u > -78) m = Math.max(m, 1 - smoothstep(2.5, 4.5, av)); // the channel on the shelf
  return m;
}
export const FOOT = { z: 56 };
FOOT.x = riverX(FOOT.z);
FOOT.rot = Math.atan(riverSlope(FOOT.z));

const rotPt = (o, lx, lz) => {
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  return { x: o.x + lx * c + lz * s, z: o.z - lx * s + lz * c };
};
export const localToWorld = rotPt;

// a smooth line through knots (x ascending): cubic Hermite with Catmull-Rom slopes
function knotLine(K) {
  const m = K.map((k, i) => { const a = K[Math.max(0, i - 1)], b = K[Math.min(K.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  const f = (x) => {
    if (x <= K[0][0]) return K[0][1] + (x - K[0][0]) * m[0];
    const n = K.length - 1;
    if (x >= K[n][0]) return K[n][1] + (x - K[n][0]) * m[n];
    let i = 0; while (x > K[i + 1][0]) i++;
    const h = K[i + 1][0] - K[i][0], t = (x - K[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * K[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * K[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
  return f;
}
// ---------- the railway network ----------
// Every line is a polyline (points a couple of metres apart); s is the distance along it. A ring line circles
// the whole country near its edge (swinging wide round the great mountain). The main line (Golden Hollow — the
// village — Lantern Junction), the Chapel Green line and the old Mail line run across it and curve into it at
// junctions at both ends, so every line joins another and nothing dead-ends.
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const PEAK_ANG = Math.atan2(PEAK.z, PEAK.x);
export const ringR = (th) => 1450 + 45 * Math.sin(3 * th + 0.7) + 25 * Math.sin(5 * th + 2.1) + 200 * Math.exp(-((angDiff(th, PEAK_ANG) / 0.42) ** 2));
const ringPt = (th) => { const r = ringR(th); return { x: Math.cos(th) * r, z: Math.sin(th) * r }; };
const ringTan = (th, dir) => { const a = ringPt(th - 0.001), b = ringPt(th + 0.001), l = Math.hypot(b.x - a.x, b.z - a.z); return { x: (dir * (b.x - a.x)) / l, z: (dir * (b.z - a.z)) / l }; };
function makePath(raw, closed = false, lite = false, E = 36) {
  const pts = closed ? [...raw, raw[0]] : raw.slice();
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const L = S[S.length - 1];
  // each segment is listed in the 16 m cells within 36 m of it: quick nearest-point lookups from heightAt
  const G = 16, grid = new Map();
  for (let i = 0; i < (lite ? 0 : pts.length - 1); i++) {
    const a = pts[i], b = pts[i + 1];
    for (let gx = Math.floor((Math.min(a.x, b.x) - E) / G); gx <= Math.floor((Math.max(a.x, b.x) + E) / G); gx++)
      for (let gz = Math.floor((Math.min(a.z, b.z) - E) / G); gz <= Math.floor((Math.max(a.z, b.z) + E) / G); gz++) {
        const k = gx * 65536 + gz; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i);
      }
  }
  const wrap = (q) => (closed ? ((q % L) + L) % L : Math.max(0, Math.min(L, q)));
  const at = (q, out = {}) => {
    q = wrap(q);
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= q) lo = m; else hi = m; }
    const a = pts[lo], b = pts[hi], l = S[hi] - S[lo] || 1, t = (q - S[lo]) / l;
    out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t; out.tx = (b.x - a.x) / l; out.tz = (b.z - a.z) / l;
    return out;
  };
  const nr = { d: 0, s: 0 };
  const near = (x, z) => {
    const list = grid.get(Math.floor(x / G) * 65536 + Math.floor(z / G));
    if (!list) return null;
    let best = Infinity, bs = 0;
    for (const i of list) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const ex = x - a.x - dx * t, ez = z - a.z - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; bs = S[i] + t * (S[i + 1] - S[i]); }
    }
    nr.d = Math.sqrt(best); nr.s = bs;
    return nr;
  };
  const sOf = (x, z) => { let best = Infinity, bs = 0; for (let i = 0; i < pts.length; i++) { const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (d < best) { best = d; bs = S[i]; } } return bs; };
  return { pts, S, L, closed, at, near, sOf, wrap };
}
// a gentle curve from p0 (heading t0) to p1 (heading t1)
function bez(p0, t0, p1, t1, step = 3) {
  const d = Math.hypot(p1.x - p0.x, p1.z - p0.z), k = d * 0.42;
  const c0 = { x: p0.x + t0.x * k, z: p0.z + t0.z * k }, c1 = { x: p1.x - t1.x * k, z: p1.z - t1.z * k };
  const n = Math.max(4, Math.ceil((d * 1.2) / step)), out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({ x: u * u * u * p0.x + 3 * u * u * t * c0.x + 3 * u * t * t * c1.x + t * t * t * p1.x, z: u * u * u * p0.z + 3 * u * u * t * c0.z + 3 * u * t * t * c1.z + t * t * t * p1.z });
  }
  return out;
}
const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };
// how far a line z = f(x) runs (from xIn, west or east) before it nears the ring
function chordEnd(f, xIn, dir) { let x = xIn; while (Math.hypot(x, f(x)) < ringR(Math.atan2(f(x), x)) - 150) x += dir * 2; return x; }
// curve from a line's end into the ring, joining it heading `sense` (+1 anticlockwise, −1 clockwise)
function joinRing(E, tE, sense) {
  const thE = Math.atan2(E.z, E.x), th = thE + (sense * 165) / ringR(thE);
  return { pts: bez(E, tE, ringPt(th), ringTan(th, sense)), th };
}
// a line along z = f(x) between two x's, every 2 m
const along = (f, x0, x1) => { const o = []; for (let x = x0; x <= x1 + 1e-6; x += 2) o.push({ x, z: f(x) }); return o; };
// the outer line's arc, out in the new belt of country beyond the ring
export const OUTER_R = (th) => 2110 + 25 * Math.sin(5 * th + 0.4);
// the villages out by the ring line (just inside it), and three more out on the outer line
const NEWV = [
  { th: 0.785, name: 'Wheatfield', stn: 'Wheatfield', style: 'punjab', desc: 'a farming village of brick houses and haystacks', icon: '🌾' },
  { th: 3.93, name: 'Whitesands', stn: 'Whitesands', style: 'kutch', desc: 'a herders’ village of round mud huts', icon: '🛖' },
  { th: 2.02, name: 'Greenleaf', stn: 'Greenleaf', style: 'bihar', outer: true, desc: 'a village of mud houses and tiled roofs', icon: '🏡' },
  { th: 2.40, name: 'Riverbend', stn: 'Riverbend', style: 'bengal', outer: true, desc: 'a village of thatched huts, by the little river', icon: '🛶' },
  { th: 2.78, name: 'Stonecroft', stn: 'Stonecroft', style: 'pahadi', outer: true, desc: 'a hill village of stone and slate', icon: '🪨' },
];
for (const v of NEWV) { const r = v.outer ? OUTER_R(v.th) - 105 : ringR(v.th) - 112; v.x = Math.cos(v.th) * r; v.z = Math.sin(v.th) * r; }
export const NEW_VILLAGES = NEWV;
// ---------- the far south-west: three big villages on the Seemant line ----------
// Out in the new land beyond the ring in the south-west, a long arc of country with three big villages on it —
// Copperbell, Harrowfield and Redrock — each with its temple, shops, cattle and folk. A line of their own, the
// Seemant line, runs out to them from a bay platform beside the ring's Whitesands station (outside it, away from the
// village), sweeping out across the plain and round the arc to a terminus at Redrock. A train runs to and fro.
export const SEEM_R = (th) => 2960 + 35 * Math.sin(4 * th + 1.1);
export const SEEM_TH = { start: 3.91, out: 3.99, arc: 4.13, end: 4.985, kheri: 0.452 };
const SEEM_PTS = (() => {
  const pol = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
  const par = (th) => pol(th, ringR(th) + 13), arcP = (th) => pol(th, SEEM_R(th));
  const ccw = (f, th) => { const a = f(th - 0.001), b = f(th + 0.001), l = Math.hypot(b.x - a.x, b.z - a.z); return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; };
  const o = [];
  // off the ring at a junction before Whitesands, curving out onto the bay
  { const thJ = SEEM_TH.start - 170 / ringR(SEEM_TH.start); o.push(ringPt(thJ), ...bez(ringPt(thJ), ringTan(thJ, 1), par(SEEM_TH.start), ccw(par, SEEM_TH.start), 2)); }
  for (let th = SEEM_TH.start + 2 / ringR(SEEM_TH.start); th < SEEM_TH.out; th += 2 / ringR(th)) o.push(par(th));
  o.push(...bez(par(SEEM_TH.out), ccw(par, SEEM_TH.out), arcP(SEEM_TH.arc), ccw(arcP, SEEM_TH.arc), 2));
  for (let th = SEEM_TH.arc + 2 / SEEM_R(SEEM_TH.arc); th < 4.94; th += 2 / SEEM_R(th)) o.push(arcP(th));
  // and on beyond Redrock: round the far side of the jungle (under Tez Nadi in a tunnel through the hills), into
  // the canal country to a station across the canal from Lockgate, and on to a terminus near Sunnymead
  const ext = [arcP(4.94), arcP(4.985), pol(5.1, 3005), pol(5.32, 3020), pol(5.55, 3000), pol(5.8, 2955), pol(6.05, 2860), pol(6.25, 2750), pol(Math.PI * 2 + 0.12, 2668), pol(Math.PI * 2 + 0.3, 2680), pol(Math.PI * 2 + SEEM_TH.kheri, 2662), pol(Math.PI * 2 + 0.5, 2645)]; // (and on into the end of the Sunnymead line: the rails meet)
  o.push(...catmull(ext, 2).slice(1));
  return o;
})();
// the ring
const RING_PTS = [];
for (let th = 0; th < Math.PI * 2 - 2 / 1450; ) { RING_PTS.push(ringPt(th)); th += 3 / ringR(th); }
// the main line
const xMW = chordEnd(trackZ, -900, -1), xME = chordEnd(trackZ, 1100, 1);
const J_MW = joinRing({ x: xMW, z: trackZ(xMW) }, unit(-1, -trackSlope(xMW)), 1);
const J_ME = joinRing({ x: xME, z: trackZ(xME) }, unit(1, trackSlope(xME)), 1);
const MAIN_PTS = [...J_MW.pts.slice().reverse(), ...along(trackZ, xMW, xME), ...J_ME.pts];
// the old Mail line: alongside the main line through the village, then away into its own tunnels, and on to
// the ring (joining it on the far side of the main line's junctions)
const x2W = chordEnd(trackZ2, -900, -1), x2E = chordEnd(trackZ2, 1100, 1);
const J_2W = joinRing({ x: x2W, z: trackZ2(x2W) }, unit(-1, -trackSlope2(x2W)), 1);
const J_2E = joinRing({ x: x2E, z: trackZ2(x2E) }, unit(1, trackSlope2(x2E)), -1);
const MAIL_PTS = [...J_2W.pts.slice().reverse(), ...along(trackZ2, x2W, x2E), ...J_2E.pts];
// the Chapel Green line: from the ring past Chapel Green, across the plain and the river, alongside the main line
// through Lantern Junction, and into the main line just beyond it
export const XJ = 1065; // Lantern Junction
const grow = (x, z) => { const r = Math.hypot(x, z); if (r <= 240) return [x, z]; const f = (240 + (r - 240) * 1.25) / r; return [x * f, z * f]; };
const K3 = knotLine([[-1150, 760], [-760, 750], [-447, 735], [-250, 610], [0, 535], [200, 385], [450, 232], [620, 118], [740, -30], [820, -100], [1000, -106]].map(([x, z]) => grow(x, z)));
export const trackZ3 = (x) => { const k = ss01(XJ - 195, XJ - 75, x); return K3(x) * (1 - k) + (trackZ(x) + 12) * k; };
export const trackSlope3 = (x) => trackZ3(x + 0.5) - trackZ3(x - 0.5);
const x3W = chordEnd(trackZ3, MP.x - 100, -1), x3E = XJ + 90;
const J_3W = joinRing({ x: x3W, z: trackZ3(x3W) }, unit(-1, -trackSlope3(x3W)), 1);
const LINE3_PTS = [...J_3W.pts.slice().reverse(), ...along(trackZ3, x3W, x3E), ...bez({ x: x3E, z: trackZ3(x3E) }, unit(1, trackSlope3(x3E)), { x: XJ + 172, z: trackZ(XJ + 172) }, unit(1, trackSlope(XJ + 172)), 2)];
// The outer line: it leaves the ring north of Wheatfield and runs right alongside it (two tracks side by side,
// over the big river on twin bridges), then swings out into the new country, past Greenleaf, Riverbend and
// Stonecroft, and curves back into the ring before Westgate Junction
const outerPt = (th) => ({ x: Math.cos(th) * OUTER_R(th), z: Math.sin(th) * OUTER_R(th) });
const OUT_J1 = 0.98, OUT_P1 = 1.62, OUT_A0 = 1.92, OUT_A1 = 3.0, OUT_J2 = 3.22, PAR = 7.5;
const parPt = (th) => { const r = ringR(th) + PAR; return { x: Math.cos(th) * r, z: Math.sin(th) * r }; };
const tanOf = (f, th) => { const a = f(th - 0.001), b = f(th + 0.001), l = Math.hypot(b.x - a.x, b.z - a.z); return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; };
const OUTER_PTS = (() => {
  const o = [ringPt(OUT_J1)];
  const thP0 = OUT_J1 + 75 / ringR(OUT_J1);
  o.push(...bez(ringPt(OUT_J1), ringTan(OUT_J1, 1), parPt(thP0), tanOf(parPt, thP0)));
  for (let th = thP0 + 3 / ringR(thP0); th < OUT_P1; th += 3 / ringR(th)) o.push(parPt(th));
  o.push(...bez(parPt(OUT_P1), tanOf(parPt, OUT_P1), outerPt(OUT_A0), tanOf(outerPt, OUT_A0)));
  for (let th = OUT_A0 + 3 / OUTER_R(OUT_A0); th < OUT_A1; th += 3 / OUTER_R(th)) o.push(outerPt(th));
  o.push(...bez(outerPt(OUT_A1), tanOf(outerPt, OUT_A1), ringPt(OUT_J2), ringTan(OUT_J2, 1)));
  return o;
})();
const P_MAIN = makePath(MAIN_PTS), P_MAIL = makePath(MAIL_PTS), P_LINE3 = makePath(LINE3_PTS), P_RING = makePath(RING_PTS, true), P_OUTER = makePath(OUTER_PTS);
// The little river (Choti Nadi): out of the far hills in the south-west, along the edge of the new country,
// and into the big river south of the ring. Its water steps down from the hills, then runs level to the mouth.
function catmull(ctrl, step = 3) {
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}
const polarP = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
export const TRIB = (() => {
  const mouthZ = 1690, mouth = { x: riverX(mouthZ) - RIVER_HALF + 3, z: mouthZ };
  const ctrl = [[2.98, 2780], [2.84, 2470], [2.66, 2310], [2.46, 2262], [2.24, 2252], [2.04, 2240], [1.88, 2170], [1.76, 2030], [1.68, 1880]].map(([t, r]) => polarP(t, r));
  ctrl.push(mouth);
  const path = makePath(catmull(ctrl), false, false, 82);
  return { path, half: 10.2 }; // (20 m of water)
})();
export const tribLevel = (s) => WATER_Y + 0.05 + 9 * Math.pow(Math.max(0, 1 - s / TRIB.path.L / 0.6), 1.6);
export const tribDist = (x, z) => { const n = TRIB.path.near(x, z); const d = n ? n.d : Infinity; return Math.min(d, rapidDist(x, z) - (RAPID.half - TRIB.half)); }; // (measured so the wider Tez Nadi keeps the same margins)
// ---------- the canal country: out east beyond Lanternfield ----------
// A broad, level plain of fields watered by a long irrigation canal (a nahar) that sweeps round in a gentle
// arc: brick-lined water between raised banks with a dirt track along the top, rows of eucalyptus, little
// bridges. Two villages sit on it — Lockgate by the canal's middle and Sunnymead near its far end.
export const CANAL = (() => {
  const th0 = -0.3, th1 = 0.6, Rc = (th) => 2470 + 45 * Math.sin(th * 6 + 0.5) + 18 * Math.sin(th * 15);
  const pts = [];
  for (let th = th0; th <= th1 + 1e-9; th += 2 / 2470) pts.push({ x: Math.cos(th) * Rc(th), z: Math.sin(th) * Rc(th) });
  return { path: makePath(pts, false, false, 90), half: 3.2, th0, th1, Rc, level: 2.35 };
})();
const CANAL_PLAIN_Y = 2.6;
export const canalDist = (x, z) => { const n = CANAL.path.near(x, z); return n ? n.d : Infinity; };
// how far from the canal's arc (out to its ends), for the plain round it
function canalArcD(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(z, x);
  const tc = Math.max(CANAL.th0, Math.min(CANAL.th1, th));
  return Math.hypot(r - CANAL.Rc(tc), (th - tc) * r);
}
const CV = (() => {
  const at = (th, dr) => { const r = CANAL.Rc(th) + dr; return { x: Math.cos(th) * r, z: Math.sin(th) * r }; };
  return { nahar: { ...at(0.12, -95), th: 0.12 }, kheri: { ...at(0.5, 90), th: 0.5 } };
})();
export const CANAL_VILLAGES = CV;
export const canalPlain = (x, z) => 1 - smoothstep(240, 430, canalArcD(x, z));
// they join the other new villages (houses, folk, animals, the map, the region names)
NEWV.push(
  { th: CV.nahar.th, x: CV.nahar.x, z: CV.nahar.z, name: 'Lockgate', stn: 'Lockgate', style: 'punjab', canal: true, desc: 'a canal village of brick houses among the wheat and mustard', icon: '🌊' },
  { th: CV.kheri.th, x: CV.kheri.x, z: CV.kheri.z, name: 'Sunnymead', stn: 'Sunnymead', style: 'bihar', canal: true, desc: 'a farming village across the canal, sugarcane and sunflowers all round', icon: '🌻' },
);
// and the three big villages out on the Seemant line (just inside its arc, their main lanes along it)
for (const [th, name, stn, style, desc, icon] of [
  [4.2, 'Copperbell', 'Copperbell', 'bihar', 'a big market village of mud-and-brick houses and tiled roofs, its temple on the square', '🛕'],
  [4.585, 'Harrowfield', 'Harrowfield', 'punjab', 'a big village of brick houses, haystacks and tractors', '🚜'],
  [4.962, 'Redrock', 'Redrock', 'raj', 'a big village of carved sandstone mansions, out on the Frontier line', '🏰'],
]) { const r = SEEM_R(th) - 125; NEWV.push({ th, x: Math.cos(th) * r, z: Math.sin(th) * r, name, stn, style, desc, icon, big: true, seem: true }); }
// The Lockgate branch: a short line of its own from a bay platform beside the ring at Sunrise Junction
// ("Lockgate Road"), curving out east through a cutting to a terminus by Lockgate. A shuttle runs to and fro.
const BRANCH_PTS = (() => {
  const pol = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
  const par = (th) => pol(th, ringR(th) + 13);
  const o = [];
  const th0 = -0.1, th1 = -0.005, thE = 0.075, rQ = 2080, rE = 2335;
  // off the ring at a junction (not a dead end): a curve out from the ring onto the bay's own track
  { const thJ = th0 - 170 / ringR(th0), a = (() => { const p0 = par(th0 - 0.001), p1 = par(th0 + 0.001), l = Math.hypot(p1.x - p0.x, p1.z - p0.z); return { x: (p1.x - p0.x) / l, z: (p1.z - p0.z) / l }; })();
    o.push(ringPt(thJ), ...bez(ringPt(thJ), ringTan(thJ, 1), par(th0), a, 2)); }
  for (let th = th0 + 2 / ringR(th0); th < th1; th += 2 / ringR(th)) o.push(par(th));
  const tP = (() => { const a = par(th1 - 0.001), b = par(th1 + 0.001), l = Math.hypot(b.x - a.x, b.z - a.z); return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; })();
  o.push(...bez(par(th1), tP, pol(thE, rQ), { x: Math.cos(thE), z: Math.sin(thE) }, 2));
  for (let r = rQ + 2; r <= rE; r += 2) o.push(pol(thE, r));
  return o;
})();
// The Greenleaf–Sunnymead line: from a bay platform beside the outer line's Greenleaf station (outside it,
// away from the village), on round the far north of the country by itself — over the little river and then the
// big one on girder bridges — and past the end of the canal to a terminus by Sunnymead. A train runs to and fro.
const DK_PTS = (() => {
  const pol = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
  const rA = (th) => OUTER_R(th) + 13, cw = (th) => ({ x: Math.sin(th), z: -Math.cos(th) }); // (heading clockwise)
  const o = [];
  const th0 = 2.075, thA = 0.95, thB = 0.63, rK = 2645, thE = 0.5;
  // off the outer line at a junction beyond Greenleaf, curving out onto its own track
  { const thJ = th0 + 180 / OUTER_R(th0), oP = (th) => pol(th, OUTER_R(th));
    o.push(oP(thJ), ...bez(oP(thJ), cw(thJ), pol(th0, rA(th0)), cw(th0), 2)); }
  for (let th = th0 - 2 / rA(th0); th > thA; th -= 2 / rA(th)) o.push(pol(th, rA(th)));
  o.push(...bez(pol(thA, rA(thA)), cw(thA), pol(thB, rK), cw(thB), 2));
  for (let th = thB - 2 / rK; th > thE; th -= 2 / rK) o.push(pol(th, rK));
  return o;
})();
// where roads cross the canal: earth causeways over culverts, with low concrete parapets
CANAL.crossings = [-0.16, 0.12, 0.5].map((th) => { const r = CANAL.Rc(th); return CANAL.path.sOf(Math.cos(th) * r, Math.sin(th) * r); });
// the valleys the station lines and the ring run along: a coarse distance field, stamped once
// Tez Nadi's course down from the hills (see RAPID): the Seemant line passes under it in a tunnel, so its valley
// isn't carved flat there
const RAPID_HILL = [[-0.6, 4430], [-0.52, 4210], [-0.58, 3990], [-0.62, 3760], [-0.53, 3520], [-0.63, 3280], [-0.54, 3040], [-0.65, 2800], [-0.56, 2560], [-0.66, 2330], [-0.57, 2110], [-0.64, 1900]];
// its whole course (down the hills, then into the jungle and the watering hole from the east)
const RAPID_CTRL = (() => {
  const W = polarP(-0.7, ringR(-0.7) + 150), r = 19, ea = -0.12, ex = Math.cos(ea), ez = Math.sin(ea);
  return [...RAPID_HILL.map(([t, rr]) => polarP(t, rr)), { x: W.x + ex * 150, z: W.z + ez * 150 }, { x: W.x + ex * 70, z: W.z + ez * 70 }, { x: W.x + ex * (r + 1), z: W.z + ez * (r + 1) }];
})();
// below where the Seemant line crosses it, the river runs in a broad, low valley through the jungle to the
// watering hole (the line crosses it on a bridge, at rail height); above, it comes tumbling down the hills
const RAPID_LOW = catmull(RAPID_CTRL, 12).filter((q) => Math.hypot(q.x, q.z) < 3230);
const FLATD = (() => {
  const C = 8, H = INNER_HALF + 80, n = Math.ceil((2 * H) / C) + 1, R = 140, rc = Math.ceil(R / C);
  const d = new Float32Array(n * n).fill(999);
  const stamp = (p) => {
    const ci = Math.round((p.x + H) / C), cj = Math.round((p.z + H) / C);
    for (let j = Math.max(0, cj - rc); j <= Math.min(n - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(n - 1, ci + rc); i++) {
      const dd = Math.hypot(i * C - H - p.x, j * C - H - p.z); if (dd < d[j * n + i]) d[j * n + i] = dd;
    }
  };
  for (const P of [MAIN_PTS, LINE3_PTS, RING_PTS, OUTER_PTS, BRANCH_PTS, DK_PTS, SEEM_PTS]) for (let k = 0; k < P.length; k += 2) stamp(P[k]);
  for (const q of RAPID_LOW) stamp(q);
  return (x, z) => {
    const fx = (x + H) / C, fz = (z + H) / C, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 999;
    const tx = fx - i, tz = fz - j, a = d[j * n + i], b = d[j * n + i + 1], c = d[(j + 1) * n + i], e = d[(j + 1) * n + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
  };
})();

// Out in the quiet south-east, between the river and Sunrise Junction: a wooded hill the ring line tunnels
// through, and just beyond it a low valley it crosses on a tall viaduct
const RING_HILL = (() => { const q = P_RING.at(8100); return { x: q.x, z: q.z }; })();
const DIP = (() => { const q = P_RING.at(8650); return { x: q.x, z: q.z, tx: q.tx, tz: q.tz }; })();
export function dipMask(x, z) {
  const dx = x - DIP.x, dz = z - DIP.z, u = dx * DIP.tx + dz * DIP.tz, v = -dx * DIP.tz + dz * DIP.tx;
  if (Math.abs(u) > 200 || Math.abs(v) > 340) return 0;
  return Math.exp(-(u * u) / (2 * 40 * 40)) * (1 - smoothstep(180, 330, Math.abs(v)));
}
export const RING_SIGHTS = { hill: RING_HILL, dip: DIP };
// the jungle: dense forest out beyond the ring line in the south-east, a good way off the track
export const JUNGLE = { th0: -1.15, th1: -0.3, gap: 95, r1: 2240 }; // (out to 2.24 km: twice the forest it was)
export function jungleMask(x, z) {
  const th = Math.atan2(z, x);
  if (th < JUNGLE.th0 || th > JUNGLE.th1) return 0;
  const r = Math.hypot(x, z), rr = ringR(th) + JUNGLE.gap;
  if (r < rr) return 0;
  return smoothstep(JUNGLE.th0, JUNGLE.th0 + 0.08, th) * (1 - smoothstep(JUNGLE.th1 - 0.08, JUNGLE.th1, th)) * smoothstep(rr, rr + 45, r) * (1 - smoothstep(JUNGLE.r1 - 15, JUNGLE.r1 + 10, r));
}
const polar = (th, r) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r });
// where the jungle's animals keep, and the rhinos out on the open hills inside the ring
export const JUNGLE_HOMES = {
  // the jungle's life gathered in one core a little way in from its edge (it's a big place, and animals spread
  // all over it were never met): a shared clearing where the deer, zebras and giraffes graze, and round it the
  // elephants, rhinos, monkeys, lions, hyenas, jackals and a tiger in the deeper shade
  lions: { ...polar(-0.6, ringR(-0.6) + 250), r: 35 },
  hyenas: { ...polar(-0.53, ringR(-0.53) + 270), r: 40 },
  buffalo: { ...(() => { const v = 150; return { x: DIP.x + DIP.tz * v, z: DIP.z - DIP.tx * v }; })(), r: 35 }, // grazing the valley meadow
  monkeys: { ...polar(-0.8, ringR(-0.8) + 165), r: 22 },
  snakes: [polar(-0.76, ringR(-0.76) + 120), polar(-0.66, ringR(-0.66) + 205), polar(-0.84, ringR(-0.84) + 200)].map((p) => ({ ...p, r: 9 })),
  rhinos: { ...polar(1.12, ringR(1.12) - 200), r: 45 },
  deer: { ...polar(-0.74, ringR(-0.74) + 130), r: 35 },
  zebras: { ...polar(-0.65, ringR(-0.65) + 140), r: 35 },
  giraffes: { ...polar(-0.69, ringR(-0.69) + 118), r: 35 },
  jackals: { ...polar(-0.58, ringR(-0.58) + 200), r: 40 },
  tiger: { ...polar(-0.78, ringR(-0.78) + 260), r: 35, area: 70 },
  elephants: { ...polar(-0.81, ringR(-0.81) + 170), r: 40 },
  rhinos2: { ...polar(-0.88, ringR(-0.88) + 150), r: 35 },
  monkeys2: { ...polar(-0.7, ringR(-0.7) + 195), r: 20 },
  snakes2: [polar(-0.6, ringR(-0.6) + 150), polar(-0.72, ringR(-0.72) + 230)].map((p) => ({ ...p, r: 9 })),
  birds: { ...polar(-0.7, ringR(-0.7) + 170) },
  // further in, where the forest goes on now: a second herd of each, a second pride, leopards, wild buffalo,
  // peacocks and rabbits round the clearing, and another troop of langurs
  deer2: { ...polar(-0.95, ringR(-0.95) + 330), r: 35 },
  zebras2: { ...polar(-0.5, ringR(-0.5) + 330), r: 35 },
  giraffes2: { ...polar(-0.62, ringR(-0.62) + 360), r: 35 },
  lions2: { ...polar(-0.9, ringR(-0.9) + 430), r: 35 },
  leopardsJ: [polar(-0.68, ringR(-0.68) + 300), polar(-0.45, ringR(-0.45) + 430)].map((p) => ({ ...p, r: 30, area: 50 })),
  buffaloJ: { ...polar(-0.78, ringR(-0.78) + 390), r: 40 },
  peacocks: { ...polar(-0.71, ringR(-0.71) + 128), r: 22 },
  rabbits: { ...polar(-0.67, ringR(-0.67) + 135), r: 18 },
  monkeys3: { ...polar(-0.93, ringR(-0.93) + 250), r: 20 },
  birds2: { ...polar(-0.85, ringR(-0.85) + 420) },
  // near the jungle's edge, where you first walk in: a big herd of elephants, a crash of rhinos, a troop of
  // monkeys in the trees — and three big tigers lying in ambush in the undergrowth beside the way in
  elephants3: { ...polar(-0.5, ringR(-0.5) + 150), r: 45 },
  rhinos3: { ...polar(-0.99, ringR(-0.99) + 160), r: 40 },
  monkeys4: { ...polar(-0.46, ringR(-0.46) + 118), r: 22 },
  ambush: [polar(-1.04, ringR(-1.04) + 125), polar(-0.78, ringR(-0.78) + 112), polar(-0.4, ringR(-0.4) + 128)].map((p) => ({ ...p, r: 14, ambush: true })),
};
// The watering hole in the jungle's clearing: everything comes down to drink. Its herds live round its banks
// (their homes moved onto the shore, each facing the water), the lions lie up in the shade not far off.
export const WATERHOLE = { ...polar(-0.7, ringR(-0.7) + 150), r: 19 };
// Tez Nadi, the rushing river: born high in the far hills beyond the jungle, it comes tumbling down in long
// swinging bends — fast, white over the rocks where it drops steeply — through the forest, and spills into the
// watering hole. Its water level steps down all the way (never rising), cutting a gorge where the hills stand.
let SEEM_TRACK = null; // (the Seemant line, once it's laid: see the river's carving in heightAt)
export const RAPID = (() => {
  const W = WATERHOLE;
  const path = makePath(catmull(RAPID_CTRL), false, false, 92);
  // the level: the ground along it, smoothed, never rising downstream, ending at the watering hole's water
  const step = 3, n = Math.ceil(path.L / step) + 1, raw = new Float32Array(n), lv = new Float32Array(n), q = {};
  for (let i = 0; i < n; i++) { path.at(Math.min(path.L, i * step), q); raw[i] = rawHeight(q.x, q.z); }
  const end = rawHeight(W.x, W.z) - 0.9 + 0.08;
  for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = -12; k <= 12; k++) { const j = Math.max(0, Math.min(n - 1, i + k)); a += raw[j]; c++; } lv[i] = a / c - 2.2; }
  for (let i = 1; i < n; i++) lv[i] = Math.min(lv[i], lv[i - 1] - 0.004);
  for (let i = 0; i < n; i++) { const k = i / (n - 1); lv[i] = Math.max(lv[i], end) * (1 - k * k * k * k) + end * k * k * k * k; }
  for (let i = 1; i < n; i++) lv[i] = Math.min(lv[i], lv[i - 1]);
  return { path, half: 12.0, lv, step, speed: 5.5 }; // (a good broad river: 24 m of water bank to bank)
})();
export const rapidLevel = (s) => { const R = RAPID, f = Math.max(0, Math.min(R.lv.length - 1.001, s / R.step)), i = Math.floor(f), t = f - i; return R.lv[i] * (1 - t) + R.lv[i + 1] * t; };
export const rapidDist = (x, z) => { const n = RAPID.path.near(x, z); return n ? n.d : Infinity; };
{
  const W = WATERHOLE, J = JUNGLE_HOMES, bank = (a, extra = 5, r = 9) => ({ x: W.x + Math.cos(a) * (W.r + extra), z: W.z + Math.sin(a) * (W.r + extra), r, water: { x: W.x, z: W.z } });
  Object.assign(J.deer, bank(0.3)); Object.assign(J.zebras, bank(1.5)); Object.assign(J.giraffes, bank(2.6, 7));
  Object.assign(J.elephants, bank(3.8, 9, 12)); Object.assign(J.buffaloJ, bank(5.0, 6)); J.zebras3 = bank(4.4, 6, 8);
  J.sheep = bank(5.7, 14, 10); J.peacocks = bank(0.9, 16, 10); J.rabbits = bank(2.0, 18, 8);
  J.lions = { x: W.x + Math.cos(0.95) * 62, z: W.z + Math.sin(0.95) * 62, r: 12 };
  J.bears = { ...polar(-0.83, ringR(-0.83) + 230), r: 25 };
  // and scattered through the whole forest, small groups out on their own — so wherever you walk in, there's
  // something about every hundred metres or so
  const R = rng(6061), kinds = ['deer', 'deer', 'zebra', 'sheep', 'bear', 'peacock', 'rabbit', 'monkey', 'jackal', 'buffalo', 'deer', 'leopard', 'zebra', 'peacock'];
  J.roamers = [];
  for (let i = 0; i < 900 && J.roamers.length < 60; i++) {
    const th = JUNGLE.th0 + 0.06 + R() * (JUNGLE.th1 - JUNGLE.th0 - 0.12), rr = ringR(th) + JUNGLE.gap + 30 + R() * (JUNGLE.r1 - ringR(th) - JUNGLE.gap - 60);
    const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
    if (jungleMask(x, z) < 0.6 || dipMask(x, z) > 0.1 || Math.hypot(x - W.x, z - W.z) < 90 || rapidDist(x, z) < 22) continue;
    if (J.roamers.some((q) => Math.hypot(q.x - x, q.z - z) < 85)) continue;
    J.roamers.push({ x, z, r: 25, kind: kinds[J.roamers.length % kinds.length] });
  }
}
// tunnels: inside, the bore is about 8.8 m wide; the hill above is carved out a little wider and a strip of
// hillside (the lid, see terrain.js) laid back over the top so it looks untouched from outside
export const BORE_HALF = 4.4, BORE_RAMP = 7.5, LID_W = 11.5;

// ---------- the great mountain ----------
// Its shape comes from scripts/mountain.mjs (ridges worn down by rain, gullies, broken cliffs): heights on a 4 m
// grid round the summit, joined smoothly between. East of the river's near bank, and beyond about 400 m, the land is
// what it always was.
const M_H = (() => {
  const out = new Float32Array(M_N * M_N), code = new Uint8Array(128);
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-'.split('').forEach((c, i) => (code[c.charCodeAt(0)] = i));
  const q = new Int32Array(M_N * M_N);
  let o = 0;
  for (let j = 0, k = 0; j < M_N; j++) for (let i = 0; i < M_N; i++, k++) {
    let v = 0, sh = 0, c;
    do { c = code[M_HEIGHTS.charCodeAt(o++)]; v += (c & 31) << sh; sh += 5; } while (c & 32);
    q[k] = (v & 1 ? -(v + 1) / 2 : v / 2) + (i ? (j ? q[k - 1] + q[k - M_N] - q[k - M_N - 1] : q[k - 1]) : j ? q[k - M_N] : 0);
    out[k] = q[k] / 10;
  }
  return out;
})();
// how much of the ground at a place is the mountain's (0–1)
export function mountainW(x, z) {
  const r = Math.hypot(x - PEAK.x, z - PEAK.z);
  if (r > 415) return 0;
  const dr = riverX(z) - x;
  return dr < RIVER_HALF ? 0 : 1 - smoothstep(330, 415, r);
}
// The lie of the mountain at a place, for its colours and its grass: how steep, how sheltered (0 a crest, 0.5 even, 1 a
// gully), how high up (0–1). Null off the mountain.
let M_LIE = null;
export function mountainLie(x, z, out) {
  const w = mountainW(x, z);
  if (!w) return null;
  if (!M_LIE) {
    M_LIE = new Uint8Array(M_N * M_N * 2);
    for (let j = 4; j < M_N - 4; j++) for (let i = 4; i < M_N - 4; i++) {
      const k = j * M_N + i, H = M_H, e = 4;
      M_LIE[k * 2] = Math.min(255, Math.hypot(H[k + 1] - H[k - 1], H[k + M_N] - H[k - M_N]) / (2 * M_STEP) * 128);
      M_LIE[k * 2 + 1] = Math.max(0, Math.min(255, 127 + ((H[k + e] + H[k - e] + H[k + e * M_N] + H[k - e * M_N]) / 4 - H[k]) * 26));
    }
  }
  const fx = (x - PEAK.x + M_HALF) / M_STEP, fz = (z - PEAK.z + M_HALF) / M_STEP, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = (j * M_N + i) * 2, b = k + M_N * 2, A = M_LIE;
  const mix2 = (o) => (A[k + o] * (1 - u) + A[k + 2 + o] * u) * (1 - v) + (A[b + o] * (1 - u) + A[b + 2 + o] * u) * v;
  out.w = w; out.steep = mix2(0) / 128; out.hollow = mix2(1) / 255; out.up = smoothstep(40, 150, M_H[k / 2]);
  return out;
}
const cub = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
function mountainAt(x, z) {
  const fx = Math.max(1, Math.min(M_N - 2.001, (x - PEAK.x + M_HALF) / M_STEP)), fz = Math.max(1, Math.min(M_N - 2.001, (z - PEAK.z + M_HALF) / M_STEP));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = M_H, row = (k) => cub(H[k - 1], H[k], H[k + 1], H[k + 2], u), k0 = j * M_N + i;
  const h = cub(row(k0 - M_N), row(k0), row(k0 + M_N), row(k0 + 2 * M_N), v);
  // broken rock where it's steep: knuckles and ledges a few metres across
  const steep = smoothstep(0.55, 1.1, Math.hypot(H[k0 + 1] - H[k0], H[k0 + M_N] - H[k0]) / M_STEP);
  return h + steep * (Math.abs(fbm(x * 0.09, z * 0.09, 2)) * 3.2 - 0.7) + noise2(x * 0.13, z * 0.13) * 0.18;
}

// ---------- height ----------
// distance to the station valley's spine: a stretch of the main line between two x's
function segD(x, z, xa, xb) {
  const cx = Math.max(Math.min(xa, xb), Math.min(Math.max(xa, xb), x));
  return Math.hypot(x - cx, z - trackZ(cx));
}
function rawHeight(x, z) {
  const d = Math.hypot(x, z);
  let h = fbm(x * 0.006, z * 0.006, 4) * 4 + fbm(x * 0.03 + 7, z * 0.03 - 3, 2) * 0.6;
  const hill = smoothstep(440, 840, d);
  h += hill * (0.55 + 0.45 * fbm(x * 0.009 + 11, z * 0.009 + 5, 3)) * 55;
  h += smoothstep(3800, 4850, d) * (0.6 + 0.4 * fbm(x * 0.0025 + 3, z * 0.0025, 3)) * 160;
  // and all round the edge of the land the ground climbs into the foothills, so you never meet a wall on the flat
  h += smoothstep(3850, 4200, d) * (26 + 10 * fbm(x * 0.004 + 9, z * 0.004, 2));
  // the great mountain's far skirts, across the river (the mountain itself: at the end)
  { const dp2 = (x - PEAK.x) ** 2 + (z - PEAK.z) ** 2; h += Math.exp(-dp2 / (2 * 105 * 105)) * (140 + fbm(x * 0.02, z * 0.02, 3) * 10 * Math.min(1, Math.sqrt(dp2) / 40)); }
  const flat = Math.max(1 - smoothstep(160, 420, d), 1 - smoothstep(25, 55, Math.hypot(x - EH.x, z - EH.z)), 1 - smoothstep(35, 70, Math.hypot(x - NV.x, z - NV.z)), 1 - smoothstep(55, 105, Math.hypot(x - RV.x, z - RV.z)),
    1 - smoothstep(60, 110, Math.hypot(x - BV.x, z - BV.z)), 1 - smoothstep(60, 110, Math.hypot(x - TV.x, z - TV.z)),
    1 - smoothstep(65, 120, Math.hypot(x - MH.x, z - MH.z)), (1 - smoothstep(30, 70, Math.hypot(x - NE.x, z - NE.z))) * 0.9,
    (1 - smoothstep(35, 75, Math.hypot(x - PG.x, z - PG.z))) * 0.92,
    ...NEWV.map((v) => 1 - smoothstep(v.big ? 120 : 70, v.big ? 215 : 140, Math.hypot(x - v.x, z - v.z))));
  // the station valley beyond the western tunnel
  // Lanternfield and Chapel Green sit in broad, low valleys now rather than up on the hills
  const valley = Math.max(1 - smoothstep(100, 300, Math.hypot(x - NP.x, z - NP.z)), 1 - smoothstep(100, 300, Math.hypot(x - MP.x, z - MP.z)));
  const sv = 1 - smoothstep(60, 125, segD(x, z, STATION.x + 160, STATION.x - 150));
  const cor = 1 - smoothstep(38, 100, FLATD(x, z));
  h = lerp(h, 0.35 + fbm(x * 0.03, z * 0.03, 2) * 0.35, Math.max(flat * 0.85, valley * 0.97, sv * 0.98, cor * 0.97));
  // the canal plain: dead level farmland, just a few hand-spans of rise and fall
  { const cp = 1 - smoothstep(240, 430, canalArcD(x, z)); if (cp > 0) h = lerp(h, CANAL_PLAIN_Y + fbm(x * 0.02, z * 0.02, 2) * 0.25, cp * 0.985); }
  // a wooded ridge over the old Mail line west of the village: its train still vanishes into a tunnel there
  h += 30 * Math.exp(-(((x + 620) / 34) ** 2)) * (1 - smoothstep(12, 26, Math.abs(z - trackZ2(x))));
  // the ring's tunnel hill, and the low valley under its viaduct
  { const dh = (x - RING_HILL.x) ** 2 + (z - RING_HILL.z) ** 2; if (dh < 400 * 400) h += 30 * Math.exp(-dh / (2 * 95 * 95)) * (0.85 + 0.15 * fbm(x * 0.02, z * 0.02, 2)); }
  { const m = dipMask(x, z); if (m > 0) h = lerp(h, -9 + fbm(x * 0.05, z * 0.05, 2) * 0.8, m * 0.97); }
  // Registan: the hills give way to rolling dunes
  { const dm = desertBig(x, z); if (dm > 0) h = lerp(h, duneHeight(x, z), dm); }
  if (OASIS_Y != null) { const d = Math.hypot(x - OASIS.x, z - OASIS.z); if (d < 95) h = lerp(h, OASIS_Y + fbm(x * 0.05, z * 0.05, 2) * 0.15, 1 - smoothstep(OASIS.r + 16, 92, d)); }
  // Goldcrest: the fort's hill, steep-sided, its top levelled for the ruins
  if (FORT_Y != null) {
    const dF = Math.hypot(x - FORT.x, z - FORT.z);
    if (dF < FORT.rTop + 175) h = lerp(h, FORT_Y + fbm(x * 0.05, z * 0.05, 2) * 0.2, 1 - smoothstep(FORT.rTop, FORT.rTop + 165, dF));
    const K = FORT.kund; if (Math.abs(x - K.x) < K.half + 0.6 && Math.abs(z - K.z) < K.half + 0.6) h = FORT_Y - K.depth;
  }
  // the haat's ground: levelled into a gentle shelf on the hillside
  if (HAAT_Y != null) { const d = Math.hypot(x - HAAT.x, z - HAAT.z); if (d < 115) h = lerp(h, HAAT_Y + fbm(x * 0.04, z * 0.04, 2) * 0.2, 1 - smoothstep(HAAT.r + 6, 112, d)); }
  { const m = mountainW(x, z); if (m > 0) h = lerp(h, mountainAt(x, z), m); }
  return h;
}
var HAAT_Y; // (hoisted: rawHeight may run before this line; it's levelled once known)
HAAT_Y = rawHeight(HAAT.x, HAAT.z);
var OASIS_Y; // (the oasis hollow's level)
OASIS_Y = rawHeight(OASIS.x, OASIS.z) - 1.5;
var FORT_Y; // (the same: the fort's hilltop, 38 m above the land round it)
FORT_Y = rawHeight(FORT.x, FORT.z) + 38;
FORT.y = FORT_Y;
const HILLTOP_H = rawHeight(HILLTOP.x, HILLTOP.z);
HILLTOP.y = HILLTOP_H;
export function baseHeight(x, z) {
  let h = rawHeight(x, z);
  const dt = Math.hypot(x - HILLTOP.x, z - HILLTOP.z);
  if (dt < 14) h = lerp(HILLTOP_H, h, smoothstep(6, 14, dt));
  const dp = Math.hypot(x - PEAK.x, z - PEAK.z);
  if (dp < 16) h = lerp(PEAK_H, h, smoothstep(11, 16, dp));
  if (TRACK_PONDS.length) h = pondCarve(x, z, h);
  return h;
}
const PEAK_H = rawHeight(PEAK.x, PEAK.z) + 0.3;
PEAK.y = PEAK_H;

// ---------- the ways up the mountain ----------
// Both follow the land (their courses are found by scripts/mountain.mjs): a line smoothly drawn through its
// points, cut into short pieces filed in a grid, so the nearest piece is found at once.
function wayLine(pts0, step, reach) {
  const P = pts0.map(([u, v]) => ({ x: PEAK.x + u, z: PEAK.z + v })), pts = [];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)], n = Math.max(1, Math.round(Math.hypot(c.x - b.x, c.z - b.z) / step));
    for (let k = 0; k < n; k++) pts.push({ x: cub(a.x, b.x, c.x, d.x, k / n), z: cub(a.z, b.z, c.z, d.z, k / n) });
  }
  pts.push(P[P.length - 1]);
  const L = [0], G = 8, grid = new Map(), n = pts.length;
  for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  // the way it runs at each point (so its cross-sections fan out evenly round a bend)
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l; });
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    for (let gx = Math.floor((Math.min(a.x, b.x) - reach) / G); gx <= Math.floor((Math.max(a.x, b.x) + reach) / G); gx++)
      for (let gz = Math.floor((Math.min(a.z, b.z) - reach) / G); gz <= Math.floor((Math.max(a.z, b.z) + reach) / G); gz++) { const k = gx * 10007 + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  }
  const near = { s: 0, d: 0, v: 0 }, seg = (s) => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= s) lo = m; else hi = m; } return lo; };
  let most = 0, lastX = NaN, lastZ = NaN, last = null; for (let i = 1; i < n; i++) most = Math.max(most, L[i] - L[i - 1]);
  const find = (x, z) => {
    const list = grid.get(Math.floor(x / G) * 10007 + Math.floor(z / G));
    if (!list) return null;
    let best = reach * reach, bi = -1, bt = 0, far = reach, from = -1;
    for (const i of list) {
      if (i < from) continue;
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const ex = x - a.x - dx * t, ez = z - a.z - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; bi = i; bt = t; far = Math.sqrt(d2); }
      else if (d2 > 4 * best) from = i + Math.floor((Math.sqrt(d2) - far) / most); // (what comes next along it can't be near enough yet)
    }
    if (bi < 0) return null;
    const a = pts[bi], b = pts[bi + 1];
    near.s = L[bi] + (L[bi + 1] - L[bi]) * bt; near.d = Math.sqrt(best);
    const v = near.v = (x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x) > 0 ? -near.d : near.d;
    // (its corners are rounded: s runs on evenly past each, inside the bend and out, rather than skipping there)
    let s = near.s, i = bi;
    for (let k = 0; k < 3; k++) {
      while (i > 0 && s < L[i]) i--; while (i < n - 2 && s > L[i + 1]) i++;
      const p = pts[i], q = pts[i + 1], l = L[i + 1] - L[i] || 1, t = (s - L[i]) / l, tx = p.tx + (q.tx - p.tx) * t, tz = p.tz + (q.tz - p.tz) * t;
      const e = (x - p.x - (q.x - p.x) * t) * tx + (z - p.z - (q.z - p.z) * t) * tz, c = (p.tx * q.tz - p.tz * q.tx) / l;
      s = Math.max(0, Math.min(L[n - 1], s + e / Math.max(0.3, 1 - c * v)));
    }
    if (Math.abs(s - near.s) < 6) near.s = s;
    return near;
  };
  return {
    pts, L: L[n - 1], S: L, seg,
    // the nearest place on it: s along it, d away, v to which side (positive: to the right going up); null beyond reach
    // (asked again for the place it was last asked for, it has the answer still)
    near(x, z) { if (x === lastX && z === lastZ) return last; lastX = x; lastZ = z; return (last = find(x, z)); },
    // the place at s, and the way it runs there
    at(s, out = {}) {
      const i = Math.min(n - 2, seg(Math.max(0, Math.min(L[n - 1], s)))), a = pts[i], b = pts[i + 1], t = Math.max(0, Math.min(1, (s - L[i]) / (L[i + 1] - L[i] || 1)));
      out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t;
      const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t, l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l;
      return out;
    },
  };
}
// The stone stairway: an old pilgrims' path from the hilltop shrine up the mountain's long south spur. It is laid
// stone by stone as the ground asks: where the land climbs, steps (each 14 to 18 cm, their treads deep on easy
// ground and short where it is steep); where it barely does, trodden earth; flat flagged landings in the bends and
// every thirty steps or so, and a few longer level places to rest. Each piece of it is
// { s0, s1, y0, y1, kind: 'step' | 'flag' | 'earth', hw: half its width }.
export const STAIRS = (() => {
  const W = wayLine(M_STAIRS, 1, 10), R = rng(611), q = {}, L = W.L;
  // the ground along it, evened out over a few metres
  const n = Math.ceil(L) + 1, raw = [];
  for (let i = 0; i < n; i++) { W.at(Math.min(L, i), q); raw.push((baseHeight(q.x, q.z) * 2 + baseHeight(q.x - q.tz * 1.2, q.z + q.tx * 1.2) + baseHeight(q.x + q.tz * 1.2, q.z - q.tx * 1.2)) / 4); }
  const gs = raw.map((_, i) => { let a = 0, w = 0; for (let k = -5; k <= 5; k++) { const j = Math.max(0, Math.min(n - 1, i + k)), c = 6 - Math.abs(k); a += raw[j] * c; w += c; } return a / w; });
  const g = (s) => { const f = Math.max(0, Math.min(n - 1.001, s)), i = Math.floor(f); return gs[i] + (gs[i + 1] - gs[i]) * (f - i); };
  // how sharply it turns, and the landings in its bends
  const turn = (s) => { const a = W.at(s - 4), b = W.at(s + 4); return Math.acos(Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz))); };
  const flat = [];
  for (let s = 12; s < L - 8; s += 1) { const t = turn(s); if (t > 0.5 && t >= turn(s - 1) && t > turn(s + 1) && !flat.some((f) => s - f.s < 9)) flat.push({ s, r: 1.5 + Math.min(1.4, t) }); }
  // the resting places: where the land itself eases, spread along the way
  const rests = [];
  for (const f of [0.2, 0.41, 0.6, 0.79]) {
    let best = null, bv = 1e9;
    for (let s = L * f - 26; s < L * f + 26; s += 1) { const v = Math.abs(g(s + 4) - g(s - 4)) / 8 + turn(s) * 0.12; if (v < bv) { bv = v; best = s; } }
    // (which side of the path the land rises on: the seat goes there, its back to the slope, facing the view)
    W.at(best, q); rests.push({ s: best, r: 3.6, side: baseHeight(q.x - q.tz * 5, q.z + q.tx * 5) > baseHeight(q.x + q.tz * 5, q.z - q.tx * 5) ? 1 : -1 });
  }
  for (const r of rests) { for (let i = flat.length - 1; i >= 0; i--) if (Math.abs(flat[i].s - r.s) < 8) flat.splice(i, 1); flat.push({ ...r, rest: true }); }
  const zone = (s) => flat.find((f) => Math.abs(s - f.s) < f.r);
  const items = [];
  let s = 0, y = HILLTOP_H + 0.02, run = 0, N = 0, hw = 1.5;
  while (s < L - 0.05) {
    const slope = (g(s + 3) - g(s - 1)) / 4, want = slope + (g(s + 1.2) - y) * 0.22, z = zone(s);
    hw += ((z?.rest ? 2.0 : z ? 1.75 : 1.32 + 0.22 * noise2(s * 0.07, 3)) - hw) * 0.35;
    const it = { s0: s, y0: y, hw: hw + (R() - 0.5) * 0.14 };
    if (z || (run > 26 + (Math.floor(s) % 9) && want < 0.5)) {
      // a landing: big flags, laid a touch uphill
      const len = z ? 0.85 + R() * 0.5 : 1.7 + R() * 0.6;
      if (!z || Math.abs(s + len - z.s) >= z.r) run = 0;
      it.kind = 'flag'; it.s1 = s + len; it.y1 = y + len * Math.max(0, Math.min(0.045, want));
    } else if (want < 0.085) {
      it.kind = 'earth'; it.s1 = s + 0.9; it.y1 = y + 0.9 * Math.max(-0.09, want); run = 0;
    } else {
      const r = 0.14 + R() * 0.04;
      y += r; it.y0 = it.y1 = y; it.kind = 'step'; it.rise = r; it.s1 = s + Math.max(0.3, Math.min(1.15, r / want)) * (0.94 + R() * 0.12); run++; N++;
    }
    it.s1 = Math.min(L, it.s1); if (L - it.s1 < 0.25) it.s1 = L;
    s = it.s1; y = it.y1;
    items.push(it);
  }
  // (whatever is over or short at the top, shared out along the last stretch)
  { const e = PEAK_H + 0.02 - y; for (const it of items) { const k = (t) => e * smoothstep(L - 60, L, t); const a = k(it.s0), b = it.kind === 'step' ? a : k(it.s1); it.y0 += a; it.y1 += b; } }
  items.forEach((it, i) => { it.i = i; it.rise = i ? it.y0 - items[i - 1].y1 : 0; });
  // which piece is at s
  const idx = new Uint16Array(Math.ceil(L / 0.25) + 2);
  for (let i = 0, k = 0; k < idx.length; k++) { while (i < items.length - 1 && items[i].s1 <= k * 0.25) i++; idx[k] = i; }
  const itemAt = (t) => { let i = idx[Math.max(0, Math.min(idx.length - 1, Math.floor(t / 0.25)))]; while (i < items.length - 1 && items[i].s1 <= t) i++; return items[i]; };
  const steps = new Uint16Array(items.length); { let c = 0; items.forEach((it, i) => { if (it.kind === 'step') c++; steps[i] = c; }); }
  // a level place cut into the slope beside each resting place: how much wider the path is there, on that side
  // (and a little further on up, for a shade tree)
  const flare = (s, v) => { for (const r of rests) { const d = s - r.s; if (d > -3.7 && d < 6.4 && v * r.side > 0) return 2.1 * (1 - (d < 0 ? smoothstep(2.3, 3.7, -d) : smoothstep(5, 6.4, d))); } return 0; };
  // the little stone lamps beside the path (lit at night): one at each resting place, and between them every so often,
  // now on one side and now on the other
  const lamps = rests.map((r) => ({ s: r.s + 2.5, side: r.side, v: 0 }));
  for (let s = 9, k = 0; s < L - 6; s += 23, k++) if (!rests.some((r) => Math.abs(r.s - s) < 10)) lamps.push({ s, side: k % 2 ? 1 : -1, v: 0 });
  for (const l of lamps) { W.at(l.s, q); l.v = l.side * (itemAt(l.s).hw + 0.36); l.x = q.x - q.tz * l.v; l.z = q.z + q.tx * l.v; }
  return { ...W, items, rests, lamps, flare, flat, N, h0: HILLTOP_H, h1: PEAK_H, itemAt, steps, turn };
})();
const onItem = (it, s) => it.y0 + (it.y1 - it.y0) * Math.max(0, Math.min(1, (s - it.s0) / (it.s1 - it.s0)));
// how high a foot stands at s: on the slab, and coming up over the last hand's breadth before the next one, as a
// foot does (so nobody is jerked up from step to step)
const TOE = 0.15;
export function stepTop(s) {
  const it = STAIRS.itemAt(s), y = onItem(it, s), nx = STAIRS.items[it.i + 1];
  if (!nx || it.s1 - s > TOE) return y;
  return y + (nx.y0 - onItem(it, it.s1)) * smoothstep(0, 1, 1 - Math.max(0, it.s1 - s) / TOE);
}
// the line the steps climb along, evened out
export const stairLine = (s) => { let a = 0, w = 0; for (let k = -3; k <= 3; k++) { const t = Math.max(0, Math.min(STAIRS.L, s + k * 0.45)), c = 4 - Math.abs(k); a += onItem(STAIRS.itemAt(t), t) * c; w += c; } return a / w; };
export const stairAt = (x, z) => STAIRS.near(x, z);
export const stepNo = (s) => STAIRS.steps[STAIRS.itemAt(s).i];

// The hill road to the summit shrine: from the old hilltop shrine where the main road ends, round into the western
// gullies and out round the ridges between them, with hairpins where there is room for one, to a turning place
// beside the shrine. The ground is cut and banked to carry it, nowhere steeper than about one in eight.
export const SHRINE_ROAD = (() => {
  const W = wayLine(M_ROAD, 4, 15), n = W.pts.length, S = W.S, top = PEAK_H - 0.3;
  const raw = W.pts.map((p) => (baseHeight(p.x, p.z) * 2 + baseHeight(p.x - p.tz * 3, p.z + p.tx * 3) + baseHeight(p.x + p.tz * 3, p.z - p.tx * 3)) / 4);
  let y = raw.map((_, i) => { let a = 0, w = 0; for (let j = i; j >= 0 && S[i] - S[j] < 22; j--) { const c = 22 - S[i] + S[j]; a += raw[j] * c; w += c; } for (let j = i + 1; j < n && S[j] - S[i] < 22; j++) { const c = 22 - S[j] + S[i]; a += raw[j] * c; w += c; } return a / w; });
  // never steeper than it should be: cut where the ground is too high for that and banked where it's too low, by
  // about as much of the one as of the other
  const g = 0.118, hi = y.slice(), lo = y.slice();
  hi[0] = lo[0] = HILLTOP_H; hi[n - 1] = lo[n - 1] = top;
  for (let i = n - 2; i > 0; i--) { hi[i] = Math.max(hi[i], hi[i + 1] - g * (S[i + 1] - S[i])); lo[i] = Math.min(lo[i], lo[i + 1] + g * (S[i + 1] - S[i])); }
  for (let i = 1; i < n - 1; i++) { hi[i] = Math.max(hi[i], hi[i - 1] - g * (S[i] - S[i - 1])); lo[i] = Math.min(lo[i], lo[i - 1] + g * (S[i] - S[i - 1])); }
  y = hi.map((v, i) => (v + lo[i]) / 2);
  // (and near its two ends no steeper than will bring it to them)
  // (the turning place at the top is level, so the climb ends at its edge)
  const e = W.pts.findIndex((p) => Math.hypot(p.x - PEAK.x - M_PAD.u, p.z - PEAK.z - M_PAD.v) < M_PAD.r);
  y = y.map((v, i) => { const a = g * S[i], b = g * Math.max(0, S[e] - S[i]); return Math.max(HILLTOP_H - a, top - b, Math.min(HILLTOP_H + a, top + b, v)); });
  y[0] = HILLTOP_H; y[n - 1] = top;
  for (let pass = 0; pass < 6; pass++) for (let i = 1; i < e; i++) y[i] = (y[i - 1] + y[i] * 2 + y[i + 1]) / 4;
  W.pts.forEach((p, i) => { p.y = y[i]; p.g0 = raw[i]; });
  return { ...W, length: W.L, rise: y[n - 1] - y[0], half: 3.3, pad: { x: PEAK.x + M_PAD.u, z: PEAK.z + M_PAD.v, r: M_PAD.r, y: top },
    level: (s) => { const i = Math.min(n - 2, W.seg(s)); return y[i] + (y[i + 1] - y[i]) * Math.max(0, Math.min(1, (s - S[i]) / (S[i + 1] - S[i] || 1))); } };
})();

// ---------- the road up to Goldcrest ----------
// From the north foot of the fort's hill it winds up round the slope (anticlockwise seen from above, two-thirds of
// the way round) to the great gate on the east side, which looks out over the desert; level rising steadily,
// never steeper than ~11%, the hillside cut and filled to carry it. The last stretch runs straight in through the
// gate (rWall) onto the hilltop.
export const FORT_ROAD = (() => {
  const F = FORT, at = (th, r) => ({ x: F.x + Math.cos(th) * r, z: F.z + Math.sin(th) * r });
  const th0 = -2.0, th1 = 0.42, r0 = 300, r1 = F.rTop + 8;
  const pts = [];
  const n = 70;
  for (let k = 0; k <= n; k++) { const t = k / n, e = t * t * (3 - 2 * t) * 0.35 + t * 0.65; pts.push(at(th0 + (th1 - th0) * t, r0 + (r1 - r0) * e)); }
  for (const r of [F.rTop - 2, F.rWall + 6, F.rWall - 2, F.rWall - 14]) pts.push(at(th1, r));
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const raw = pts.map((p) => baseHeight(p.x, p.z));
  const g = 0.11, N = pts.length - 1, y = raw.slice();
  for (let i = N - 4; i <= N; i++) y[i] = FORT_Y; // (the hilltop, level through the gate)
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 1; i < N - 4; i++) { const l = L[i] - L[i - 1]; y[i] = Math.min(y[i - 1] + g * l, Math.max(y[i - 1] - g * l, y[i])); }
    for (let i = N - 5; i > 0; i--) { const l = L[i + 1] - L[i]; y[i] = Math.min(y[i + 1] + g * l, Math.max(y[i + 1] - g * l, y[i])); }
  }
  pts.forEach((p, i) => (p.y = y[i]));
  const segs = [], grid = new Map(), G = 24;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const sg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, l: Math.hypot(b.x - a.x, b.z - a.z) };
    segs.push(sg);
    for (let gx = Math.floor((Math.min(a.x, b.x) - 12) / G); gx <= Math.floor((Math.max(a.x, b.x) + 12) / G); gx++)
      for (let gz = Math.floor((Math.min(a.z, b.z) - 12) / G); gz <= Math.floor((Math.max(a.z, b.z) + 12) / G); gz++) {
        const k = gx * 10007 + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(sg);
      }
  }
  return { pts, segs, grid, G, gate: { ...at(th1, F.rWall), rot: th1 + Math.PI / 2, th: th1 }, length: L[N] };
})();
const _fr = { d: 0, y: 0 };
function fortRoadAt(x, z) {
  const R = FORT_ROAD, list = R.grid.get(Math.floor(x / R.G) * 10007 + Math.floor(z / R.G));
  if (!list) return null;
  let best = Infinity;
  for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (s.l * s.l || 1)));
    const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
    if (d < best) { best = d; _fr.y = s.ay + (s.by - s.ay) * t; }
  }
  _fr.d = best;
  return best < 12 ? _fr : null;
}

// Each line's open stretches: the station lines and the ring are open all the way (their valleys are carved);
// the Mail line goes into a tunnel wherever the hills rise over it.
const TRACKS_SO_FAR = [];
function makeTrack(path, forced = false, pondsWanted = true) {
  const lim = TRACK_Y + 8;
  let segs = [];
  if (forced) segs = [[0, path.L]];
  else {
    const raw = []; let a = null; const q = {};
    for (let t = 0; t <= path.L; t += 1) {
      path.at(t, q);
      const o = baseHeight(q.x, q.z) <= lim;
      if (o && a === null) a = t;
      else if (!o && a !== null) { raw.push([a, t - 1]); a = null; }
    }
    if (a !== null) raw.push([a, path.L]);
    for (const g of raw) { const last = segs[segs.length - 1]; if (last && g[0] - last[1] < 14) last[1] = g[1]; else segs.push([...g]); }
    segs = segs.filter((g) => g[1] - g[0] > 30);
  }
  // ponds along the open line, every half kilometre or so on the flat lowland: one under the line (it gets a
  // bridge, below), the next beside it, and so on — something to look out at from the train
  if (pondsWanted) {
    const R = rng(Math.round(path.L) * 7 + 13), q = {}, n2 = {};
    let under = R() < 0.5;
    const towns = [NV, RV, BV, TV, MH, NE, PG, STATION, ...NEWV, ...Object.values(CV)].filter((v) => v && Number.isFinite(v.x));
    const isOpen = (t) => segs.some((g) => t > g[0] + 30 && t < g[1] - 30);
    for (let t = 220 + R() * 200; t < path.L - 200; t += 560 + R() * 260) {
      if (!isOpen(t)) continue;
      path.at(t, q);
      const nx = -q.tz, nz = q.tx, side = R() < 0.5 ? -1 : 1, off = under ? 0 : side * (27 + R() * 8);
      const x = q.x + nx * off, z = q.z + nz * off, r = under ? 15 + R() * 6 : 10 + R() * 5;
      const g0 = baseHeight(x, z);
      if (g0 < TRACK_Y - 1.6 || g0 > TRACK_Y + 2.6) continue;
      if (Math.hypot(x, z) < 330 || towns.some((v) => Math.hypot(x - v.x, z - v.z) < 170)) continue;
      if (riverDist(x, z) < RIVER_HALF + 45 || tribDist(x, z) < TRIB.half + 30 || canalDist(x, z) < 40) continue;
      if (jungleMask(x, z) > 0 || dipMask(x, z) > 0.02 || desertMask(x, z) > 0.1) continue;
      if (Math.abs(z) < 900 && Math.abs(x - roadX(z)) < 40) continue;
      if (TRACK_PONDS.some((P) => Math.hypot(P.x - x, P.z - z) < 160)) continue;
      // (a pond beside the line mustn't reach under another one)
      if (!under && TRACKS_SO_FAR.some((T) => { const m = T.path.near(x, z, n2); return m && m.d < r + 10; })) continue;
      const level = g0 - 0.9;
      TRACK_PONDS.push({ x, z, r, level, depth: under ? Math.max(2.2, level - (TRACK_Y - 4.2)) : 1.8, bridge: under });
      under = !under;
    }
  }
  // where it crosses the river: bridges
  const bridges = []; { let b0 = null; const q = {};
    for (let t = 0; t <= path.L; t += 1) { path.at(t, q); const w = riverDist(q.x, q.z) < RIVER_HALF + 9 || tribDist(q.x, q.z) < TRIB.half + 8 || baseHeight(q.x, q.z) < TRACK_Y - 3; if (w && b0 === null) b0 = t; else if (!w && b0 !== null) { bridges.push([b0 - 2, t + 1]); b0 = null; } } }
  // the stretches between the open ones run through hills: real tunnels you can go through
  const tunnels = []; { let c = 0; for (const g of segs) { if (g[0] - c > 20) tunnels.push([c, g[0]]); c = g[1]; } if (path.L - c > 20) tunnels.push([c, path.L]); }
  const T = {
    path, segs, bridges, tunnels, L: path.L, closed: path.closed,
    openS: (t, m = 0) => { t = path.wrap(t); return segs.some((g) => t > g[0] - m && t < g[1] + m); },
    tunnelS: (t) => { t = path.wrap(t); return tunnels.some((g) => t >= g[0] && t <= g[1]); },
    bridgeS: (t) => { t = path.wrap(t); return bridges.some((g) => t > g[0] && t < g[1]); },
  };
  TRACKS_SO_FAR.push(T);
  return T;
}
export const TRACK = Object.assign(makeTrack(P_MAIN, true), { z: trackZ, slope: trackSlope, termini: true, name: 'main' });
export const TRACK2 = Object.assign(makeTrack(P_MAIL, false), { z: trackZ2, slope: trackSlope2, termini: true, name: 'mail' });
export const TRACK3 = Object.assign(makeTrack(P_LINE3, true), { z: trackZ3, slope: trackSlope3, termini: true, name: 'line3' });
export const RING = Object.assign(makeTrack(P_RING, false), { loop: true, name: 'ring' });
export const TRACK5 = Object.assign(makeTrack(P_OUTER, true), { name: 'outer' });
export const TRACK6 = Object.assign(makeTrack(makePath(BRANCH_PTS), true), { termini: true, name: 'nahar' });
export const TRACK7 = Object.assign(makeTrack(makePath(DK_PTS), true), { termini: true, name: 'dk' });
export const TRACK8 = Object.assign(makeTrack(makePath(SEEM_PTS), false), { termini: true, name: 'seemant' });
SEEM_TRACK = TRACK8;
export const TRACKS = [TRACK, TRACK2, TRACK3, RING, TRACK5, TRACK6, TRACK7, TRACK8];
// The route a driven train can take: its own line, and at each end on round the ring through the junction
// (a whole loop each way), so the boy can run through onto the ring line and on to its stations. The line's
// own stretch sits at s = off .. off + its length.
function ringArc(th0, th1) { const o = [], d = Math.sign(th1 - th0); for (let th = th0; d * (th1 - th) > 1e-9; th += (d * 3) / ringR(th)) o.push(ringPt(th)); return o; }
function driveRoute(Jw, chord, Je) {
  const pre = ringArc(Jw.th + Math.PI * 2 - 0.01, Jw.th + 0.5 / ringR(Jw.th));
  const post = ringArc(Je.th + 3 / ringR(Je.th), Je.th + Math.PI * 2 - 0.01);
  const path = makePath([...pre, ...chord, ...post], false, true);
  return { path, off: path.S[pre.length] };
}
TRACK.drive = driveRoute(J_MW, MAIN_PTS, J_ME);
// the Chapel Green line runs into the main line east of Lantern Junction: on along it to Sunrise Junction
TRACK3.drive = driveRoute(J_3W, [...LINE3_PTS, ...MAIN_PTS.slice(MAIN_PTS.findIndex((q) => q.x >= XJ + 174))], J_ME);
STATION.z = trackZ(STATION.x);
const sX = (T, x) => T.path.sOf(x, T.z(x));
const sTh = (th) => P_RING.sOf(ringPt(th).x, ringPt(th).z);
TRACK.halts = [
  { s: sX(TRACK, xMW + 75), name: 'Westgate Junction', side: 1, L: 110 },
  { s: sX(TRACK, STATION.x), name: STATION.name, side: 1, big: true, L: 170 },
  { s: sX(TRACK, XJ), name: 'Lantern Junction', side: 1, W: 8.5, L: 150, island: true },
];
TRACK3.halts = [
  { s: sX(TRACK3, x3W + 70), name: 'Chapel Road', side: 1, L: 100 },
  { s: sX(TRACK3, MP.x), name: 'Chapel Green', side: 1, L: 110 },
  { s: sX(TRACK3, XJ), name: 'Lantern Junction', side: -1, W: 8.5, L: 150 },
];
// the Mail line's two loops are proper little stations now, with a platform on the side away from any other line
TRACK2.halts = [[x2W + 45, 'Kestrel Loop'], [x2E - 45, 'Heron Loop']].map(([x, name]) => {
  const s0 = sX(TRACK2, x), q = TRACK2.path.at(s0);
  let side = 1;
  for (const U of [TRACK, TRACK3, RING]) { const n = U.path.near(q.x, q.z); if (n && n.d < 40) { const p = U.path.at(n.s); side = (p.x - q.x) * -q.tz + (p.z - q.z) * q.tx > 0 ? -1 : 1; } }
  return { s: s0, name, side, L: 90 };
});
// Routes a driven train can run on beyond its own line's ends, wherever the rails join another line: the Mail
// line onto the ring at both ends; the Nahar branch onto the ring; the Seemant line onto the ring at Whitesands and,
// at Sunnymead, on into the Greenleaf line and the outer line beyond; and the Greenleaf line the other way.
{
  const pathOf = (pts) => makePath(pts, false, true);
  const withOff = (pre, pts, post = []) => { const path = pathOf([...pre, ...pts, ...post]); return { path, off: path.S[pre.length] }; };
  const R2 = Math.PI * 2;
  const thJs = SEEM_TH.start - 170 / ringR(SEEM_TH.start), thJn = -0.1 - 170 / ringR(-0.1), thJd = 2.075 + 180 / OUTER_R(2.075);
  const jd = outerPt(thJd), iJ = OUTER_PTS.reduce((b, q, i) => (Math.hypot(q.x - jd.x, q.z - jd.z) < Math.hypot(OUTER_PTS[b].x - jd.x, OUTER_PTS[b].z - jd.z) ? i : b), 0);
  const outerOn = [...OUTER_PTS.slice(iJ + 1), ...ringArc(OUT_J2 + 3 / ringR(OUT_J2), OUT_J2 + R2 - 0.01)];
  const ringIn = (th) => ringArc(th - R2 + 0.01, th - 0.5 / ringR(th)), ringOutCw = (th) => ringArc(th - 3 / ringR(th), th - R2 + 0.01);
  TRACK8.drive = withOff(ringIn(thJs), SEEM_PTS, [...DK_PTS.slice().reverse().slice(1), ...outerOn]);
  TRACK7.drive = withOff(OUTER_PTS.slice(iJ + 1).reverse(), DK_PTS, [...SEEM_PTS.slice().reverse().slice(1), ...ringOutCw(thJs)]);
  TRACK6.drive = withOff(ringIn(thJn), BRANCH_PTS);
  TRACK2.drive = withOff(ringArc(J_2W.th + R2 - 0.01, J_2W.th + 0.5 / ringR(J_2W.th)), MAIL_PTS, ringOutCw(J_2E.th));
  TRACK8.driveLines = [TRACK8, TRACK7, TRACK5, RING]; TRACK7.driveLines = [TRACK7, TRACK8, TRACK5, RING];
  TRACK6.driveLines = [TRACK6, RING]; TRACK2.driveLines = [TRACK2, RING];
}
RING.halts = [
  { s: sTh(J_ME.th + 0.08), name: 'Sunrise Junction', side: -1, L: 100 },
  { s: sTh(NEWV[0].th), name: NEWV[0].stn, side: 1, L: 110, village: NEWV[0] },
  { s: sTh(J_3W.th + 0.08), name: 'Chapel Road', side: -1, L: 100 },
  { s: sTh(J_MW.th + 0.08), name: 'Westgate Junction', side: -1, L: 100 },
  { s: sTh(NEWV[1].th), name: NEWV[1].stn, side: 1, L: 110, village: NEWV[1] },
].sort((a, b) => a.s - b.s);
// the branch: the bay at Lockgate Road (platform on the outside, away from the ring), and Lockgate at the end
{
  const P = TRACK6.path, NH = NEWV.find((v) => v.name === 'Lockgate');
  TRACK6.halts = [
    { s: P.sOf(Math.cos(-0.054) * (ringR(-0.054) + 13), Math.sin(-0.054) * (ringR(-0.054) + 13)), name: 'Lockgate Road', side: -1, L: 100 },
    { s: P.L - 68, name: NH.stn, side: 1, L: 110, village: NH },
  ];
}
// the far north line: its bay at Greenleaf (platform on the outside, across the outer line from the village's
// own station), and the terminus at Sunnymead (platform on the village side)
TRACK7.halts = [
  { s: TRACK7.path.sOf(Math.cos(2.044) * (OUTER_R(2.044) + 13), Math.sin(2.044) * (OUTER_R(2.044) + 13)), name: 'Greenleaf', side: 1, L: 110 },
  { s: TRACK7.path.L - 66, name: 'Sunnymead', side: -1, L: 110, village: NEWV.find((v) => v.name === 'Sunnymead') },
];
// the Seemant line: its bay at Whitesands, then a station at each of the three big villages (platforms on the inside,
// toward the village), the last the terminus at Redrock
{
  const P = TRACK8.path, SV = NEWV.filter((v) => v.seem);
  TRACK8.halts = [
    { s: P.sOf(Math.cos(3.954) * (ringR(3.954) + 13), Math.sin(3.954) * (ringR(3.954) + 13)), name: 'Whitesands', side: -1, L: 110 },
    ...SV.map((v) => { const r = SEEM_R(v.th); return { s: P.sOf(Math.cos(v.th) * r, Math.sin(v.th) * r), name: v.stn, side: 1, L: 120, village: v }; }),
    // the canal country: across the canal from Lockgate (a lane over the causeway), and the terminus near Sunnymead
    { s: P.sOf(Math.cos(0.12) * 2668, Math.sin(0.12) * 2668), name: 'Causeway', side: 1, L: 110, canalStop: 0.12 },
    { s: P.sOf(Math.cos(0.442) * 2668, Math.sin(0.442) * 2668), name: 'Sunnymead Road', side: 1, L: 110, canalStop: 0.5 },
  ];
}
// the outer line's stations, one at each of its villages (platforms on the inside, toward the village)
TRACK5.halts = NEWV.filter((v) => v.outer).map((v) => { const p = outerPt(v.th); return { s: P_OUTER.sOf(p.x, p.z), name: v.stn, side: 1, L: 110, village: v }; });
// ---------- more stations, so every village has a train within reach ----------
// The home village's own station, out west of the level crossing where the main line and the Mail line run side by
// side: platform 1 on the village side of the main line, with the station house and its forecourt; an island
// platform between the two lines (platform 2 on the main line, platform 3 on the Mail line); a foot-over-bridge
// between them. Both lines' trains stop there.
export const VSTN = { x: -112, L: 150, name: 'Vale Central' };
VSTN.z = trackZ(VSTN.x);
VSTN.gap = off2(VSTN.x); // (the two lines' centres apart)
TRACK.halts.push({ s: sX(TRACK, VSTN.x), name: VSTN.name, side: 1, L: VSTN.L, W: 6.5, house: true, home: true, fob: true, fobGap: VSTN.gap, pf: '1' });
TRACK2.halts.push({ s: sX(TRACK2, VSTN.x), name: VSTN.name, side: 1, L: VSTN.L, W: VSTN.gap - 3.5, island2: true, pf: '2 | 3', avoidU: [32, 45] });
TRACK2.halts.sort((a, b) => a.s - b.s);
TRACK.halts.sort((a, b) => a.s - b.s);
// a halt on a line near a village: the nearest stretch of open line, clear of bridges and the line's ends, with the
// platform on the village's side
function haltNear(T, v, name, o = {}) {
  const L = o.L ?? 100, q = {};
  let best = null, bd = Infinity;
  for (const [a, b] of T.segs) for (let s = a + L / 2 + 40; s < b - L / 2 - 40; s += 4) {
    if (T.bridges.some(([b0, b1]) => s + L / 2 + 30 > b0 && s - L / 2 - 30 < b1)) continue;
    if ((T.halts ?? []).some((h) => Math.abs(h.s - s) < (o.gap ?? 430))) continue;
    T.path.at(s, q);
    if ((o.avoid ?? []).some(([ax, az]) => Math.hypot(q.x - ax, q.z - az) < L / 2 + 30)) continue; // (clear of the roads across the line)
    const d = Math.hypot(q.x - v.x, q.z - v.z) + (o.prefer ? Math.hypot(q.x - o.prefer.x, q.z - o.prefer.z) * 0.6 : 0);
    if (d < bd) { bd = d; best = s; }
  }
  if (best === null) return null;
  T.path.at(best, q);
  const side = (v.x - q.x) * -q.tz + (v.z - q.z) * q.tx > 0 ? 1 : -1;
  const h = { s: best, name, side, L, near: v, ...o.extra };
  T.halts.push(h);
  T.halts.sort((a, b) => a.s - b.s);
  return h;
}
// the Chapel Green line passes between Bluestone and Palm Grove: one halt for both; and close under Pinehill's hill
haltNear(TRACK3, { x: (RV.x + TV.x) / 2, z: (RV.z + TV.z) / 2 }, 'Bluestone Road', { L: 110, avoid: [[345, 345]], extra: { villages: [RV, TV] } });
haltNear(TRACK3, PG, 'Pinehill Road', { L: 100, extra: { villages: [PG] } });
// and the Mail line, out past the river, stops below Lotus Pond
haltNear(TRACK2, BV, 'Lotus Pond', { L: 100, avoid: [[326, -181], [292, -152]], extra: { villages: [BV] } });
// The outer trains run a loop: out along the outer line, back into the ring, and round it (the same way as
// the ring trains) to the junction again — stopping at the outer villages and at the ring's stations on the way
export const OUTER_LOOP = (() => {
  const pts = [...OUTER_PTS, ...ringArc(OUT_J2 + 3 / ringR(OUT_J2), OUT_J1 + Math.PI * 2 - 2 / ringR(OUT_J1))];
  const path = makePath(pts, true, true);
  const L5 = P_OUTER.L, q0 = ringPt(OUT_J2), ringS0 = P_RING.sOf(q0.x, q0.z), span = OUT_J1 + Math.PI * 2 - OUT_J2;
  const shared = RING.halts.filter((h) => { const q = P_RING.at(h.s), tt = (((Math.atan2(q.z, q.x) - OUT_J2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); return tt < span; })
    .map((h) => { const q = P_RING.at(h.s); return { name: h.name, side: h.side, L: h.L, s: path.sOf(q.x, q.z), shared: true }; });
  return {
    path, track: TRACK5,
    halts: [...TRACK5.halts, ...shared].sort((a, b) => a.s - b.s),
    open: (s) => { s = path.wrap(s); return s <= L5 ? TRACK5.openS(s) : RING.openS(ringS0 + (s - L5)); },
  };
})();
// both level crossings of the main road: the old one over the two lines south of the village, and the new one
const LEVEL_X = [];
// every level crossing (the main road's two and the country roads'): filled in once the roads are laid out
export const ROAD_X = [];
// where the new line crosses the main road north of the village
export const CROSSING3 = (() => {
  let z = 535;
  for (let i = 0; i < 12; i++) z = trackZ3(roadX(z));
  return { x: roadX(z), z };
})();
// level crossing of the village road
export const CROSSING = (() => {
  let z = -118;
  for (let i = 0; i < 8; i++) z = trackZ(roadX(z));
  return { x: roadX(z), z };
})();
LEVEL_X.push({ z: CROSSING.z, zc: (x) => (trackZ(x) + trackZ2(x)) / 2, half: 7.5 }, { z: CROSSING3.z, zc: (x) => trackZ3(x), half: 4 });

export function trackDist(x, z) {
  let m = Infinity;
  for (const T of TRACKS) { const n = T.path.near(x, z); if (n && n.d < m && T.openS(n.s, 1)) m = n.d; }
  return m;
}

// The two hill bridges: the road climbs away from each end through a cutting, at a slope a car can manage, till it
// meets the hillside. to: where the road goes next; y: its height at the deck's end.
export const GRADES = [[3, -1, [-82, 1651], 4.8], [3, 1, [236, 1599], 5.0], [4, -1, [-110, -2861], 5.4], [4, 1, [262, -2851], 4.3]].map(([i, side, to, y]) => {
  const B = BRIDGES[i], e = rotPt(B, side * (RIVER_HALF + 13), 0), a = rotPt(B, side * (RIVER_HALF + 21), 0), pts = [e, a, { x: to[0], z: to[1] }];
  return { pts, to, y, x0: Math.min(e.x, to[0]) - 40, x1: Math.max(e.x, to[0]) + 40, z0: Math.min(e.z, a.z, to[1]) - 40, z1: Math.max(e.z, a.z, to[1]) + 40 };
});
function gradeCut(x, z, h, fill = false) {
  for (const g of GRADES) {
    if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
    let s0 = 0, up = -Infinity, near = Infinity;
    for (let i = 0; i < 2; i++) {
      const a = g.pts[i], b = g.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (l * l))), d0 = Math.hypot(x - a.x - dx * t, z - a.z - dz * t), d = Math.max(0, d0 - 4), s = s0 + l * t;
      h = Math.min(h, g.y + s * 0.2 + d * 0.85 + d * d * 0.01);
      // (and where the river's bank falls away beside the bridge, the road is banked up to meet the deck)
      if (d0 < near) near = d0, up = g.y + s * 0.2 - Math.max(0, s - 25) * 0.5 - d * 0.6;
      s0 += l;
    }
    if (fill) h = Math.max(h, up);
  }
  return h;
}

// The land's height as the terrain mesh takes it at its corners, 3 m apart. (heightAt, further down, is the ground
// itself: the same thing everywhere but on the mountain.)
export function landAt(x, z, bore = true) {
  let h = baseHeight(x, z);
  // the tightest cutting and the highest embankment the lines ask for here (the rivers' banks, shaped further
  // down, must not bury a line where it runs up to its bridge, nor leave its embankment hanging)
  let tCut = Infinity, tFill = -Infinity;
  for (const T of TRACKS) {
    const n = T.path.near(x, z);
    if (!n || n.d >= 34) continue;
    if (!T.openS(n.s)) {
      // in a tunnel: the hill is hollowed out round the bore (the lid covers it from above)
      if (bore && n.d < BORE_RAMP && T.tunnelS(n.s)) h = Math.min(h, lerp(TRACK_Y - 0.8, h, smoothstep(5.0, BORE_RAMP, n.d)));
      continue;
    }
    const dz = n.d;
    {
      const onB = T.bridgeS(n.s);
      const fill = onB ? -1e9 : TRACK_Y - Math.max(0, dz - 3.5) * 0.55; // under a bridge the valley stays open
      const cut = TRACK_Y + Math.max(0, dz - 4) * 0.8;
      if (h < fill) h = fill;
      else if (h > cut) h = cut;
      // (under a bridge's deck the ground is kept clear of its girders)
      const cut2 = onB ? TRACK_Y - 1.0 + Math.max(0, dz - 3.5) * 0.8 : cut;
      if (cut2 < tCut) tCut = cut2;
      if (fill > tFill) tFill = fill;
    }
  }
  // (the ground eased toward the mountain's stairway and its road: the rest of their shape is in heightAt)
  { const st = STAIRS.near(x, z); if (st) h = lerp(h, stairLine(st.s) - 0.05, 1 - smoothstep(1.6, 5.5, st.d)); }
  { const sr = SHRINE_ROAD.near(x, z); if (sr) { const y = SHRINE_ROAD.level(sr.s); h = lerp(h, y, (1 - smoothstep(3.6, 9, sr.d)) * (1 - smoothstep(1.4, 3, y - h)));
    // (where it is carried out over a fall in the ground, a shoulder of the hill comes up under it, and a wall no more than
    // twice a man's height stands on that: see roadWalls)
    h = lerp(h, Math.max(h, y - 2.7 - 1.2 * Math.max(0, sr.d - 5.2)), 1 - smoothstep(11.5, 15, sr.d)); } }
  { const fr = fortRoadAt(x, z); if (fr) h = lerp(h, fr.y, 1 - smoothstep(3.8, 10.5, fr.d)); }
  h = fallsHeight(x, z, h);
  h = gradeCut(x, z, h);
  // the main road runs level: no bumps along it, no tilt across it
  if (z > -700 && z < 840) {
    const rx = roadX(z), dxr = Math.abs(x - rx);
    if (dxr < 6) {
      const hc = (baseHeight(roadX(z - 5), z - 5) + baseHeight(rx, z) + baseHeight(roadX(z + 5), z + 5)) / 3;
      h = lerp(h, hc, 1 - smoothstep(3.2, 6, dxr));
    }
  }
  // level crossings: the road rises gently to rail height and runs flat across the line
  for (const C of LEVEL_X) {
    if (Math.abs(z - C.z) > 45) continue;
    const dxr = Math.abs(x - roadX(z));
    if (dxr > 6.5) continue;
    const dz = Math.abs(z - C.zc(x));
    const w = (1 - smoothstep(C.half, C.half + 22, dz)) * (1 - smoothstep(3.8, 6.5, dxr));
    const top = TRACK_Y + 0.39;
    if (top > h) h += (top - h) * w;
  }
  // the country roads' crossings: the lane rises gently to rail height too
  for (const X of ROAD_X) {
    if (X.main) continue;
    const dx = x - X.x, dz = z - X.z;
    if (Math.abs(dx) > 34 || Math.abs(dz) > 34) continue;
    const u = dx * X.rdx + dz * X.rdz, v = -dx * X.rdz + dz * X.rdx;
    const w = (1 - smoothstep(X.span + 3, X.span + 22, Math.abs(u))) * (1 - smoothstep(X.half + 0.6, X.half + 3.2, Math.abs(v)));
    const top = TRACK_Y + 0.39;
    if (w > 0 && top > h) h += (top - h) * w;
  }
  const hPre = h; // (before the rivers and the canal shape the banks)
  // the little river: a channel along its course, the land easing down to its banks
  { const n = TRIB.path.near(x, z); if (n && n.d < 66 + TRIB.half) {
    const ws = tribLevel(n.s), bank = ws + 0.75;
    h = lerp(bank, h, smoothstep(TRIB.half + 1.6, TRIB.half + 57, n.d));
    if (n.d < TRIB.half + 1.5) h = Math.min(h, lerp(ws - 1.0, bank, smoothstep(TRIB.half - 1.6, TRIB.half + 1.5, n.d)));
  } }
  // Tez Nadi: its channel and a gorge where it runs through the hills; near the watering hole it eases off so
  // the pool keeps its bowl
  { const n = RAPID.path.near(x, z); if (n && n.d < 70 + RAPID.half) {
    const ws = rapidLevel(n.s), bank = ws + 1.0, wd = RAPID.half - 3.8;
    let wE = n.s > RAPID.path.L - 60 ? smoothstep(0, 12, Math.hypot(x - WATERHOLE.x, z - WATERHOLE.z) - WATERHOLE.r) : 1;
    // (the railway's embankment up to its bridge keeps its own height)
    if (SEEM_TRACK) { const m = SEEM_TRACK.path.near(x, z); if (m && m.d < 9 && !SEEM_TRACK.bridgeS(m.s)) wE *= smoothstep(3.5, 9, m.d); }
    const hb = lerp(bank, h, smoothstep(6 + wd, 70 + wd, n.d));
    let hh = hb;
    if (n.d < RAPID.half + 1.8) hh = Math.min(hh, lerp(ws - 1.3 - noise2(x * 0.4, z * 0.4) * 0.25, bank, smoothstep(RAPID.half - 2.0, RAPID.half + 1.8, n.d)));
    h = lerp(h, hh, wE);
  } }
  // the canal: a brick-lined channel with raised banks either side, a track along the top, easing down to
  // the fields
  { const n = CANAL.path.near(x, z); if (n && n.d < CANAL.half + 12) {
    const lv = CANAL.level, top = lv + 0.85, hw = CANAL.half;
    const xing = CANAL.crossings.some((cs) => Math.abs(n.s - cs) < 3.6);
    if (xing) h = top; // the causeway
    else if (n.d < hw + 1.0) h = lerp(lv - 1.35, top, smoothstep(hw - 1.4, hw + 1.0, n.d));
    else if (n.d < hw + 6.2) h = top;
    else h = lerp(top, h, smoothstep(hw + 6.2, hw + 12, n.d));
  } }
  const dr = Math.abs(x - riverX(z));
  if (dr < RIVER_HALF) {
    const q = dr / RIVER_HALF;
    return WATER_Y - 0.15 - 2.4 * (1 - q * q);
  }
  const target = WATER_Y - 0.15 + (dr - RIVER_HALF) * 0.22;
  // (the mountain comes down to the water in its own way: only the last few metres are the river's bank)
  const hill = smoothstep(440, 840, Math.hypot(x, z)) * (1 - 0.85 * mountainW(x, z));
  const w = 1 - smoothstep(RIVER_HALF, RIVER_HALF + 14 + hill * 30, dr);
  h = lerp(h, target, w);
  h = gradeCut(x, z, h, true); // (the hill bridges' ramps, down through the banks)
  // a line running up to its bridge keeps its cutting and its embankment through the river banks
  if (tCut < Infinity) {
    if (h > hPre && h > tCut) h = Math.max(hPre <= tCut ? tCut : Math.min(hPre, h), tCut);
    if (h < hPre && h < tFill) h = Math.min(hPre, tFill);
  }
  // the waterfall's stream keeps its bed right down to the river (the bank shaping above would fill it in)
  {
    const u = WF.x - x;
    if (u > 9 && u < WF.Lr + 6) {
      const dv = Math.abs(z - WF.z - fallsMeander(u));
      if (dv < 5.6) { const bed = fallsFloor(u) - 1.0 + noise2(x * 0.3, z * 0.3) * 0.15; if (h > bed) h = bed + (h - bed) * smoothstep(2.9, 5.6, dv); }
    }
  }
  // so does the little river: its channel runs right on out through the big one's bank
  { const n = TRIB.path.near(x, z); if (n && n.s > TRIB.path.L - 110 && n.d < TRIB.half + 12) {
    const ws = tribLevel(n.s), bed = lerp(ws - 1.0, ws + 0.6, smoothstep(TRIB.half - 1.6, TRIB.half + 1.5, n.d));
    if (h > bed) h = lerp(bed, h, smoothstep(TRIB.half + 1.5, TRIB.half + 12, n.d));
  } }
  // Lotus Pond's pond
  { const dp = Math.hypot(x - BV.pond.x, z - BV.pond.z); if (dp < 10.5) h -= 1.4 * (1 - smoothstep(6, 10.5, dp)); }
  // the stepwell's pit in Bluestone's square
  if (Math.abs(x - RV.x) < 4.1 && Math.abs(z - RV.z) < 4.1) h -= 3.6;
  // rice paddies are levelled terraces, with raised bunds between the plots
  if (x > 150 && x < 214 && z > -92 && z < -20) {
    const e = Math.min(x - 150, 214 - x, z + 92, -20 - z);
    const lvl = PADDY_Y + (isBund(x, z) || e < 2 ? 0.28 : 0);
    h = lerp(h, lvl, smoothstep(0, 2, e));
  }
  return h;
}

// ---------- the mountain's ground, close to ----------
// On the mountain the ground is exactly the terrain mesh's own surface (so feet, wheels, trees and rocks sit on
// what is drawn, however rough it gets), but along the stairway and the road, where the mesh is far too coarse: there
// it has its proper shape, and is drawn as finely as that needs (see FINE below, and buildTerrain).
const HS = (INNER_HALF * 2) / (BAKE_N.height - 1), MR = 445;
const MI0 = Math.floor((PEAK.x - MR + INNER_HALF) / HS), MJ0 = Math.floor((PEAK.z - MR + INNER_HALF) / HS), MN = Math.ceil((MR * 2) / HS) + 2;
let mCorner = null; // (each corner's height, worked out the first time it's asked for)
function corner(i, j) {
  const a = i - MI0, b = j - MJ0;
  mCorner ??= new Float32Array(MN * MN).fill(NaN);
  const k = b * MN + a;
  if (mCorner[k] === mCorner[k]) return mCorner[k];
  return (mCorner[k] = landAt(-INNER_HALF + i * HS, -INNER_HALF + j * HS));
}
const onMountain = (x, z) => { const dx = x - PEAK.x, dz = z - PEAK.z; return dx * dx + dz * dz < (MR - 6) * (MR - 6) && riverX(z) - x > RIVER_HALF + 3; };
function meshAt(x, z) {
  const fx = (x + INNER_HALF) / HS, fz = (z + INNER_HALF) / HS, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h1 = corner(i + 1, j), h2 = corner(i, j + 1);
  if (u + v < 1) { const h0 = corner(i, j); return h0 + (h1 - h0) * u + (h2 - h0) * v; }
  const h3 = corner(i + 1, j + 1);
  return h3 + (h2 - h3) * (1 - u) + (h1 - h3) * (1 - v);
}
// how far from the middle of each its own shaping of the ground reaches
export const STAIR_REACH = 5.6, ROAD_REACH = 10.5;
function wayGround(x, z, G) {
  let h = G;
  const sr = SHRINE_ROAD.near(x, z);
  if (sr && sr.d < ROAD_REACH) {
    // the road: a bed with a slight camber and two worn ruts, a ditch on the uphill side, then the bank it's cut into;
    // on the other side a grassy lip and the slope of what was dug out
    const y = SHRINE_ROAD.level(sr.s), a = sr.d, hw = SHRINE_ROAD.half, rough = noise2(x * 0.45, z * 0.45);
    let r;
    if (a < hw) r = y + 0.05 * (1 - (a / hw) ** 2) - 0.055 * Math.exp(-(((a - 1.15) / 0.34) ** 2)) + rough * 0.012;
    else {
      const t = a - hw, up = G > y + 0.25;
      const ditch = up ? -0.16 * Math.exp(-(((t - 0.45) / 0.3) ** 2)) : 0.05 * Math.exp(-(((t - 0.3) / 0.3) ** 2));
      // (where the land falls well away the road is held up by a wall, not a bank: see roadWalls in mountain.js; and the
      // deeper the cutting, the steeper its sides will stand)
      const wall = smoothstep(1.3, 2.4, y - G), down = 0.85 + rough * 0.12 + 30 * wall, rise = 1.35 + rough * 0.35 + 0.16 * Math.max(0, Math.min(6, G - y));
      r = Math.max(y - Math.max(0, t - 0.66 + 0.5 * wall) * down + ditch, Math.min(y + Math.max(0, t - 0.75) * rise + ditch, G));
    }
    h = lerp(r, G, smoothstep(ROAD_REACH - 2, ROAD_REACH, a));
  }
  const st = STAIRS.near(x, z);
  if (st && st.d < STAIR_REACH) {
    const it = STAIRS.itemAt(st.s), a = st.d, hw0 = it.hw + 0.12, hw = hw0 + STAIRS.flare(st.s, st.v), rough = noise2(x * 0.8, z * 0.8), P = stairLine(st.s);
    let r;
    if (a >= hw0 && a < hw) r = P - 0.03 + 0.02 * rough; // the level place beside a seat
    else if (a < hw) {
      // under the stones, always a little lower than the lowest of them near by; bare earth where there are none
      let lo = Infinity, earth = true;
      for (let k = -2; k <= 2; k++) { const t = Math.max(0, Math.min(STAIRS.L, st.s + k * 0.24)), o = STAIRS.itemAt(t); lo = Math.min(lo, onItem(o, t)); if (o.kind !== 'earth') earth = false; }
      r = earth ? onItem(it, st.s) + 0.02 * (rough - 1) * smoothstep(0.3, hw0, a) : lo - 0.07;
      r = lerp(r, P - 0.1, smoothstep(hw0 - 0.14, hw0, a));
    } else {
      const t = a - hw, edge = P - 0.1 + rough * 0.04;
      r = Math.max(edge - Math.max(0, t - 0.3) * (2.1 + rough * 0.3), Math.min(edge + Math.max(0, t - 0.22) * (1.7 + rough * 0.5), h));
    }
    h = lerp(r, h, smoothstep(STAIR_REACH - 1.4, STAIR_REACH, a));
  }
  return h;
}
// The height of the ground at a place.
export function heightAt(x, z, bore = true) {
  if (!onMountain(x, z)) return landAt(x, z, bore);
  return wayGround(x, z, meshAt(x, z));
}
// Which squares of the terrain mesh the two ways cross, and into how many parts each side of one is cut there: a map
// from j * MESH_N + i to 8 (the stairway) or 4 (the road). buildTerrain leaves these squares out of the mesh and draws
// them finely.
export const MESH_N = BAKE_N.height;
export function fineSquares() {
  const out = new Map();
  const mark = (W, reach, n) => { for (const p of W.pts) {
    for (let i = Math.floor((p.x - reach + INNER_HALF) / HS); i <= Math.floor((p.x + reach + INNER_HALF) / HS); i++)
      for (let j = Math.floor((p.z - reach + INNER_HALF) / HS); j <= Math.floor((p.z + reach + INNER_HALF) / HS); j++) {
        const x = Math.max(-INNER_HALF + i * HS, Math.min(-INNER_HALF + (i + 1) * HS, p.x)), z = Math.max(-INNER_HALF + j * HS, Math.min(-INNER_HALF + (j + 1) * HS, p.z));
        if (Math.hypot(x - p.x, z - p.z) < reach) out.set(j * MESH_N + i, n);
      }
  } };
  mark(SHRINE_ROAD, ROAD_REACH + 0.6, 4);
  mark(STAIRS, STAIR_REACH + 0.2, 8);
  return out;
}

// ---------- fields ----------
// the canal plain's patchwork: plots of mustard, wheat, sugarcane, sunflower and fresh-ploughed earth on both
// sides of the canal, clear of the banks, the villages and the roads (checked once the layout is made)
const CANAL_FIELDS = [];
{
  const R = rng(9090), kinds = [1, 2, 2, 1, 4, 5, 6, 2, 1, 5];
  for (let th = CANAL.th0 + 0.03; th < CANAL.th1 - 0.02; th += 0.034) for (const side of [-1, 1]) {
    if (R() < 0.18) continue;
    const r = CANAL.Rc(th) + side * (34 + R() * 60), cx = Math.cos(th) * r, cz = Math.sin(th) * r;
    const w = 26 + R() * 30, d = 24 + R() * 28;
    if (Math.hypot(cx - CV.nahar.x, cz - CV.nahar.z) < 110 || Math.hypot(cx - CV.kheri.x, cz - CV.kheri.z) < 105) continue;
    CANAL_FIELDS.push([kinds[Math.floor(R() * kinds.length)], cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2]);
  }
  // keep each plot off the canal and its banks
  for (let i = CANAL_FIELDS.length - 1; i >= 0; i--) {
    const [, x0, x1, z0, z1] = CANAL_FIELDS[i];
    let bad = false;
    for (let u = 0; u <= 4 && !bad; u++) for (let v = 0; v <= 4 && !bad; v++) { const x = x0 + ((x1 - x0) * u) / 4, z = z0 + ((z1 - z0) * v) / 4; if (canalDist(x, z) < CANAL.half + 14) bad = true; }
    if (bad || CANAL_FIELDS.some((f, j) => j !== i && f[1] < x1 + 4 && f[2] > x0 - 4 && f[3] < z1 + 4 && f[4] > z0 - 4)) CANAL_FIELDS.splice(i, 1);
  }
  FIELDS.push(...CANAL_FIELDS);
}
const CF_BOX = (() => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const f of CANAL_FIELDS) { a = Math.min(a, f[1]); b = Math.max(b, f[2]); c = Math.min(c, f[3]); d = Math.max(d, f[4]); } return [a, b, c, d]; })();
const HOME_FIELDS = FIELDS.length - CANAL_FIELDS.length;
export function fieldType(x, z) {
  if (x > CF_BOX[0] && x < CF_BOX[1] && z > CF_BOX[2] && z < CF_BOX[3]) { for (const f of CANAL_FIELDS) if (x > f[1] && x < f[2] && z > f[3] && z < f[4]) return f[0]; return 0; }
  for (let i = 0; i < HOME_FIELDS; i++) { const f = FIELDS[i]; if (x > f[1] && x < f[2] && z > f[3] && z < f[4]) return f[0]; }
  return 0;
}
export const FIELD_NAMES = ['', 'Mustard fields', 'Wheat fields', 'Rice paddies', 'Sugarcane', 'Sunflower field', 'Ploughed field', 'Harvested field'];
export function isBund(x, z) {
  const a = ((x % 17) + 17) % 17, b = ((z % 17) + 17) % 17;
  return a < 0.9 || b < 0.9;
}

// ---------- dirt (paths, lanes, square, yards) ----------
export const dirtCircles = [];
export const lanes = []; // {ax,az,bx,bz,w}
function segDist(x, z, s) {
  const vx = s.bx - s.ax, vz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(x - s.ax - vx * t, z - s.az - vz * t);
}
// the nearest lane: each lane is listed in the 64 m cells its bounding box covers, and the cells are searched
// in rings outward from the point until no unsearched cell could hold anything nearer (the same answer as
// measuring to every lane; the layout asks this many thousands of times while it's laid out)
const LG = 64, laneCells = new Map();
let laneIdx = 0, lcx0 = Infinity, lcx1 = -Infinity, lcz0 = Infinity, lcz1 = -Infinity;
export const laneDist = (x, z) => {
  for (; laneIdx < lanes.length; laneIdx++) {
    const s = lanes[laneIdx];
    const i0 = Math.floor(Math.min(s.ax, s.bx) / LG), i1 = Math.floor(Math.max(s.ax, s.bx) / LG), k0 = Math.floor(Math.min(s.az, s.bz) / LG), k1 = Math.floor(Math.max(s.az, s.bz) / LG);
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) { const key = i * 65536 + k; let l = laneCells.get(key); if (!l) laneCells.set(key, (l = [])); l.push(s); }
    lcx0 = Math.min(lcx0, i0); lcx1 = Math.max(lcx1, i1); lcz0 = Math.min(lcz0, k0); lcz1 = Math.max(lcz1, k1);
  }
  if (!lanes.length) return Infinity;
  const cx = Math.floor(x / LG), cz = Math.floor(z / LG);
  const kMax = Math.max(Math.abs(cx - lcx0), Math.abs(cx - lcx1), Math.abs(cz - lcz0), Math.abs(cz - lcz1));
  let m = Infinity, looked = 0;
  for (let r = 0; r <= kMax; r++) {
    if (m <= (r - 1) * LG) return m; // (anything in ring r or beyond is at least (r − 1) cells away)
    if (looked > lanes.length) break; // (far from every lane: quicker to measure them all)
    const cell = (i, k) => { looked++; const l = laneCells.get(i * 65536 + k); if (l) for (const s of l) m = Math.min(m, segDist(x, z, s)); };
    if (!r) { cell(cx, cz); continue; }
    for (let i = cx - r; i <= cx + r; i++) { cell(i, cz - r); cell(i, cz + r); }
    for (let k = cz - r + 1; k < cz + r; k++) { cell(cx - r, k); cell(cx + r, k); }
  }
  if (looked > lanes.length) for (const s of lanes) m = Math.min(m, segDist(x, z, s));
  return m;
};

// spatial buckets so baking the big terrain stays quick
// (filled in as the circles and lanes are laid out, so the layout's own checks get the quick answer too)
const dirtGrid = new Map();
let dgC = 0, dgL = 0;
const DG = 16;
function buildDirtGrid() {
  const put = (k, kind, o) => { let b = dirtGrid.get(k); if (!b) dirtGrid.set(k, (b = { c: [], l: [] })); b[kind].push(o); };
  for (; dgC < dirtCircles.length; dgC++) {
    const c = dirtCircles[dgC];
    for (let i = Math.floor((c.x - c.r - 2) / DG); i <= Math.floor((c.x + c.r + 2) / DG); i++)
      for (let k = Math.floor((c.z - c.r - 2) / DG); k <= Math.floor((c.z + c.r + 2) / DG); k++) put(i + ',' + k, 'c', c);
  }
  for (; dgL < lanes.length; dgL++) {
    const s = lanes[dgL];
    for (let i = Math.floor((Math.min(s.ax, s.bx) - 5) / DG); i <= Math.floor((Math.max(s.ax, s.bx) + 5) / DG); i++)
      for (let k = Math.floor((Math.min(s.az, s.bz) - 5) / DG); k <= Math.floor((Math.max(s.az, s.bz) + 5) / DG); k++) put(i + ',' + k, 'l', s);
  }
}
const EMPTY = { c: [], l: [] };
export function dirtMask(x, z) {
  const j = noise2(x * 0.35, z * 0.35) * 0.5;
  let m = 0;
  if (dgC < dirtCircles.length || dgL < lanes.length) buildDirtGrid();
  const cell = dirtGrid.get(Math.floor(x / DG) + ',' + Math.floor(z / DG)) || EMPTY;
  if (z > -700 && z < 840 && Math.abs(x) < 200) {
    const d = Math.abs(x - roadX(z)) + j;
    m = Math.max(m, 1 - smoothstep(1.8, 3.0, d));
  }
  if (x > roadX(z) && x < GHAT.x + 1.5) {
    const d = Math.abs(z - pathZ(x)) + j;
    m = Math.max(m, 1 - smoothstep(1.0, 1.9, d));
  }
  for (const s of cell.l) {
    if (x < Math.min(s.ax, s.bx) - 4 || x > Math.max(s.ax, s.bx) + 4 || z < Math.min(s.az, s.bz) - 4 || z > Math.max(s.az, s.bz) + 4) continue;
    m = Math.max(m, 1 - smoothstep(s.w * 0.6, s.w, segDist(x, z, s) + j));
  }
  {
    const d = Math.hypot(x - SQUARE.x, z - SQUARE.z) + j * 2;
    m = Math.max(m, 1 - smoothstep(SQUARE.r - 3, SQUARE.r, d));
  }
  for (let i = 0; i < cell.c.length; i++) {
    const c = cell.c[i];
    const dx = x - c.x, dz = z - c.z;
    if (dx > c.r + 1 || dx < -c.r - 1 || dz > c.r + 1 || dz < -c.r - 1) continue;
    const d = Math.sqrt(dx * dx + dz * dz) + j * 1.5;
    m = Math.max(m, (1 - smoothstep(c.r * 0.55, c.r, d)) * c.s);
  }
  return m;
}

// ---------- collisions & walkable surfaces ----------
export const colliders = []; // {kind:'c',x,z,r} | {kind:'b',x,z,rot,hw,hd}
export const surfaces = []; // same shapes + top (+ optional reach: only usable from above)

function toLocal(px, pz, o) {
  const dx = px - o.x, dz = pz - o.z;
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  return [dx * c - dz * s, dx * s + dz * c];
}

export function archTop(B, lx) {
  const t = Math.max(0, Math.min(1, (lx + B.L / 2) / B.L));
  return B.h0 + (B.h1 - B.h0) * t + Math.sin(t * Math.PI) * B.rise + 0.05;
}
// fromY: current feet height. Bridges only count when you are already up near their deck.
// inside a tunnel's reach? (within the lid's width of a line, along a tunnel stretch)
const _tn = { T: null, s: 0, d: 0 };
// a box round each tunnel, for a quick "nowhere near one" answer
const TUNNEL_BOX = [];
for (const T of TRACKS) for (const [a, b] of T.tunnels) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; const q = {};
  for (let t = a; t <= b; t += 2) { T.path.at(t, q); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
  TUNNEL_BOX.push({ T, x0: x0 - LID_W - 1, x1: x1 + LID_W + 1, z0: z0 - LID_W - 1, z1: z1 + LID_W + 1 });
}
export function tunnelAt(x, z) {
  for (const B of TUNNEL_BOX) {
    if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) continue;
    const T = B.T, n = T.path.near(x, z);
    if (n && n.d < LID_W && T.tunnelS(n.s)) { _tn.T = T; _tn.s = n.s; _tn.d = n.d; return _tn; }
  }
  return null;
}
// 1 where the hill is hollowed out for a tunnel (no grass, trees or rocks there)
export function tunnelMask(x, z) { const t = tunnelAt(x, z); return t && t.d < BORE_RAMP + 1 ? 1 : 0; }
export function groundHeight(x, z, fromY) {
  // a tunnel: up on the hill you walk on the hillside; down in the bore, on its floor, with walls either side
  { const tn = tunnelAt(x, z); if (tn) {
    const lid = heightAt(x, z, false);
    if (fromY === undefined || fromY > lid - 2.5) return lid;
    return tn.d < BORE_HALF - 0.5 ? (tn.d < 1.6 ? TRACK_Y + 0.37 : TRACK_Y + 0.22) : lid;
  } }
  let h = heightAt(x, z);
  // the ballast: up on it you walk at rail height — but where the line is on a bridge, only once you're up on
  // the deck (underneath, by the pond or down in the valley, the ground is the ground: no invisible step)
  for (const T of TRACKS) {
    const n = T.path.near(x, z);
    if (!n || n.d >= 2.4 || !T.openS(n.s, 1)) continue;
    if (T.bridgeS(n.s) && (fromY === undefined ? h < TRACK_Y - 1.2 : fromY < TRACK_Y - 0.9)) continue;
    h = Math.max(h, TRACK_Y + 0.37 - Math.max(0, n.d - 1.5) * 0.5);
  }
  { const st = stairAt(x, z); if (st && st.d < STAIRS.itemAt(st.s).hw) h = Math.max(h, stepTop(st.s)); }
  // only the surfaces filed in this spot's cell (everyone on foot asks this every frame)
  if (surfIndexed !== surfaces.length) indexSurfaces();
  const cell = surfGrid.get(colKey(Math.floor(x / SURF_CELL), Math.floor(z / SURF_CELL)));
  if (cell) for (let i = 0; i < cell.length; i++) {
    const s = cell[i];
    if (s.kind === 'arch') {
      const dx = x - s.x, dz = z - s.z, c = Math.cos(s.rot), sn = Math.sin(s.rot), lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      if (Math.abs(lx) < s.hw && Math.abs(lz) < s.hd) {
        const top = archTop(s.B, lx);
        // in the water (swimming / rowing underneath) the deck doesn't count
        if (fromY !== undefined && fromY < WATER_Y + 0.6 && top > fromY + 1.0) continue;
        h = Math.max(h, top);
      }
      continue;
    }
    if (s.bridge && fromY !== undefined && fromY < s.top - 0.7) continue;
    if (s.kind === 'c') {
      const dx = x - s.x, dz = z - s.z;
      if (dx * dx + dz * dz < s.r * s.r) h = Math.max(h, s.top);
    } else {
      const dx = x - s.x, dz = z - s.z, c = Math.cos(s.rot), sn = Math.sin(s.rot);
      if (Math.abs(dx * c - dz * sn) < s.hw && Math.abs(dx * sn + dz * c) < s.hd) h = Math.max(h, s.top);
    }
  }
  return h;
}
// The walkable surfaces filed in a grid of 8 m cells, like the colliders below (they never move; new ones are
// filed the next time anyone asks, and the grid is rebuilt if the list ever shrinks)
const SURF_CELL = 8, surfGrid = new Map();
let surfIndexed = 0;
function indexSurfaces() {
  if (surfaces.length < surfIndexed) { surfGrid.clear(); surfIndexed = 0; }
  for (; surfIndexed < surfaces.length; surfIndexed++) {
    const o = surfaces[surfIndexed], r = o.kind === 'c' ? o.r : Math.hypot(o.hw, o.hd);
    for (let i = Math.floor((o.x - r) / SURF_CELL); i <= Math.floor((o.x + r) / SURF_CELL); i++)
      for (let j = Math.floor((o.z - r) / SURF_CELL); j <= Math.floor((o.z + r) / SURF_CELL); j++) {
        const k = colKey(i, j);
        let c = surfGrid.get(k);
        if (!c) surfGrid.set(k, (c = []));
        c.push(o);
      }
  }
}

export function pushOut(p, radius, o) {
  if (o.kind === 'c') {
    const dx = p.x - o.x, dz = p.z - o.z;
    const rr = o.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = o.x + (dx / d) * rr;
      p.z = o.z + (dz / d) * rr;
      return true;
    }
    return false;
  }
  let [lx, lz] = toLocal(p.x, p.z, o);
  const ex = o.hw + radius, ez = o.hd + radius;
  if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
    const px = ex - Math.abs(lx), pz = ez - Math.abs(lz);
    if (px < pz) lx = Math.sign(lx || 1) * ex;
    else lz = Math.sign(lz || 1) * ez;
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    p.x = o.x + lx * c + lz * s;
    p.z = o.z - lx * s + lz * c;
    return true;
  }
  return false;
}
// Things filed by number in a grid of cells: each cell a ring of entries in two shared number arrays, in the
// order they were filed (the map holds the last entry of each ring, whose next is the first).
class CellIndex {
  constructor(cell) { this.cell = cell; this.clear(); }
  clear() { this.last = new Map(); this.n = 0; this.item = new Int32Array(4096); this.next = new Int32Array(4096); }
  // file number i in every cell a box of half-size r round (x, z) touches
  add(i, x, z, r) {
    const C = this.cell;
    for (let a = Math.floor((x - r) / C); a <= Math.floor((x + r) / C); a++)
      for (let b = Math.floor((z - r) / C); b <= Math.floor((z + r) / C); b++) {
        const k = colKey(a, b), e = this.n++, t = this.last.get(k);
        if (e >= this.item.length) { this.item = grown(this.item); this.next = grown(this.next); }
        this.item[e] = i;
        if (t === undefined) this.next[e] = e; else { this.next[e] = this.next[t]; this.next[t] = e; }
        this.last.set(k, e);
      }
  }
  // (nothing more to come for a while: no room kept spare)
  trim() { this.item = this.item.slice(0, this.n); this.next = this.next.slice(0, this.n); }
}
const grown = (a, n = a.length * 2) => { const b = new a.constructor(Math.max(n, 64)); b.set(a); return b; };

// The colliders filed in a grid of 8 m cells (each in every cell its box touches), so a collision check only
// looks at what is nearby instead of all ~28,000 of them (every tree has one). New colliders — pushed by any
// module at any time — are filed the next time anyone asks; if the list ever shrinks, the grid is rebuilt.
const COL_CELL = 8;
let colIndexed = 0, colStamp = 0;
const colKey = (i, j) => i * 73856093 ^ j * 19349663;
let colGrid = null, colSeen = new Uint32Array(0);
// The plain round ones (the trees, nearly all of them) are kept as three numbers each once the world is built
// (packColliders): their places in the list are then empty, and one is only made an object again, for a while,
// when something comes near it.
let colPack = new Float64Array(0);
const colMade = new Map();
function indexColliders() {
  colGrid ??= new CellIndex(COL_CELL);
  if (colliders.length < colIndexed) { colGrid.clear(); colIndexed = 0; }
  if (colliders.length > colSeen.length) colSeen = grown(colSeen, colliders.length + 256);
  for (; colIndexed < colliders.length; colIndexed++) {
    const o = colliders[colIndexed];
    colGrid.add(colIndexed, o.x, o.z, o.kind === 'c' ? o.r : Math.hypot(o.hw, o.hd));
  }
}
export function packColliders() {
  indexColliders();
  colPack = new Float64Array(colliders.length * 3);
  for (let i = 0; i < colliders.length; i++) {
    const o = colliders[i];
    if (!o || o.kind !== 'c') continue;
    let plain = true;
    for (const k in o) if (k !== 'kind' && k !== 'x' && k !== 'z' && k !== 'r') { plain = false; break; }
    if (!plain) continue;
    colPack[i * 3] = o.x; colPack[i * 3 + 1] = o.z; colPack[i * 3 + 2] = o.r;
    colliders[i] = null;
  }
  colGrid.trim(); occGrid.trim();
  occX = occX.slice(0, occN); occZ = occZ.slice(0, occN); occR = occR.slice(0, occN);
}
function packedCollider(i) {
  let o = colMade.get(i);
  if (!o) {
    if (colMade.size > 1500) colMade.clear();
    colMade.set(i, (o = { kind: 'c', x: colPack[i * 3], z: colPack[i * 3 + 1], r: colPack[i * 3 + 2] }));
  }
  return o;
}
// call fn(o) once for every collider whose cell is within r of (x, z)
export function forColliders(x, z, r, fn) {
  indexColliders();
  const st = ++colStamp;
  for (let i = Math.floor((x - r) / COL_CELL); i <= Math.floor((x + r) / COL_CELL); i++)
    for (let j = Math.floor((z - r) / COL_CELL); j <= Math.floor((z + r) / COL_CELL); j++) {
      const last = colGrid.last.get(colKey(i, j));
      if (last === undefined) continue;
      for (let e = last; ;) {
        e = colGrid.next[e];
        const n = colGrid.item[e];
        if (colSeen[n] !== st) { colSeen[n] = st; fn(colliders[n] ?? packedCollider(n)); }
        if (e === last) break;
      }
    }
}
export function resolveCollisions(p, radius, y, npc = false) {
  forColliders(p.x, p.z, radius, (o) => {
    if (y !== undefined && o.height !== undefined && y > o.height) return;
    if (npc && o.npcPass) return;
    if (o.minY !== undefined && (y ?? groundHeight(p.x, p.z)) < o.minY) return; // (things up on a deck)
    pushOut(p, radius, o);
  });
}

// ---------- layout ----------
// Everything placed so far, as circles, kept in a grid of 16 m cells (each circle is filed in every cell its
// box touches), so "is this spot free?" only looks at the few circles nearby instead of all of them.
const occGrid = new CellIndex(16);
let occN = 0, occX = new Float64Array(4096), occZ = new Float64Array(4096), occR = new Float64Array(4096);
const occupy = (x, z, r) => {
  if (occN >= occX.length) { occX = grown(occX); occZ = grown(occZ); occR = grown(occR); }
  occX[occN] = x; occZ[occN] = z; occR[occN] = r;
  occGrid.add(occN++, x, z, r);
};
export function isFree(x, z, r) {
  const C = occGrid.cell;
  for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++)
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) {
      const last = occGrid.last.get(colKey(i, j));
      if (last === undefined) continue;
      for (let e = last; ;) {
        e = occGrid.next[e];
        const n = occGrid.item[e], dx = x - occX[n], dz = z - occZ[n], rr = r + occR[n];
        if (dx * dx + dz * dz < rr * rr) return false;
        if (e === last) break;
      }
    }
  return true;
}

let gx = riverX(5) - RIVER_HALF - 3;
let gz = pathZ(gx);
gx = riverX(gz) - RIVER_HALF - 3;
gz = pathZ(gx);
export const GHAT = { x: gx, z: gz, rot: Math.atan(riverSlope(gz)) };

// Roads meet the railway square on, the way real level crossings are laid out: wherever a road would cross an
// open stretch of line at a slant, it swings round to cross at right angles (a short straight run either side),
// so no road ever runs along the rails or gets a skewed crossing with its gates half across the track. The
// points are changed in place, so the traffic driving a route follows exactly the road that was laid.
function firstCrossing(a, b) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 1) return null;
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  for (let d = 0.5; d <= L; d += 0.5) {
    const x = a[0] + dx * d, z = a[1] + dz * d;
    for (const T of TRACKS) {
      const n = T.path.near(x, z);
      if (!n || n.d > 0.5 || !T.openS(n.s) || T.bridgeS(n.s)) continue;
      const q = T.path.at(n.s);
      return { x: q.x, z: q.z, tx: q.tx, tz: q.tz, sin: Math.abs(dx * q.tz - dz * q.tx) };
    }
  }
  return null;
}
export function squareCrossings(pts, k = 16) {
  if (pts.squared) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    let a = out[out.length - 1];
    const b = pts[i];
    for (let guard = 0; guard < 4; guard++) {
      const c = firstCrossing(a, b);
      if (!c || c.sin > 0.82) break;
      const nx = -c.tz, nz = c.tx;
      const da = (a[0] - c.x) * nx + (a[1] - c.z) * nz, db = (b[0] - c.x) * nx + (b[1] - c.z) * nz;
      const sa = Math.sign(da) || -Math.sign(db) || 1;
      const ka = Math.max(5, Math.min(k, Math.abs(da))), kb = Math.max(5, Math.min(k, Math.abs(db)));
      const p1 = [c.x + nx * sa * ka, c.z + nz * sa * ka], p2 = [c.x - nx * sa * kb, c.z - nz * sa * kb];
      out.push(p1, p2);
      a = p2;
    }
    out.push(b);
  }
  pts.splice(0, pts.length, ...out);
  pts.squared = true;
  return pts;
}

export const layout = {
  houses: [], trees: [], palms: [], bushes: [], rocks: [], haystacks: [], cows: [],
  jungleGiants: [], ferns: [], bigLeaf: [], // (the jungle's tall trees and its undergrowth)
  pots: [], charpais: [], tulsis: [], woodpiles: [], banyan: null, temple: null, well: null, cart: null,
  nv: NV, school: SCHOOL, garden: GARDEN, postOffice: null, hospital: null,
  ghat: GHAT, foot: FOOT, eh: EH, hilltop: HILLTOP, crossing: CROSSING,
};

// The mountain, planted afresh: its two ways, and what grows and lies on it. Trees keep to the gullies and the easy
// lower slopes, bushes climb a little further, the crests and the steep faces are left to rock; under the cliffs lie
// boulders and scree.
function dressMountain(was, addLane) {
  lanes.splice(was.lane, was.lane1 - was.lane); dirtCircles.splice(was.circle, 1);
  laneCells.clear(); laneIdx = 0; lcx0 = lcz0 = Infinity; lcx1 = lcz1 = -Infinity;
  dirtGrid.clear(); dgC = dgL = 0;
  for (let i = was.occ; i < was.occ1; i++) occX[i] = 1e9;
  const line = (W, step, w) => { const n = Math.round(W.L / step), a = {}, b = {}; for (let i = 0; i < n; i++) { W.at((W.L * i) / n, a); W.at((W.L * (i + 1)) / n, b); addLane(a.x, a.z, b.x, b.z, w); } };
  line(SHRINE_ROAD, 9, 2.9); line(STAIRS, 4, 1.7);
  const pad = SHRINE_ROAD.pad;
  dirtCircles.push({ x: PEAK.x, z: PEAK.z, r: 12, s: 0.8 }, { x: pad.x, z: pad.z, r: pad.r + 1.5, s: 0.9 });
  occupy(PEAK.x, PEAK.z, 14); occupy(pad.x, pad.z, pad.r + 2);
  // what stood here before goes (the palms and stones along the river stay)
  const mine = (o) => {
    if (o.x > PEAK.x + 440 || o.x < PEAK.x - 440 || o.z > PEAK.z + 440 || o.z < PEAK.z - 440 || riverDist(o.x, o.z) < RIVER_HALF + 13) return false;
    if (mountainW(o.x, o.z) > 0.02) return true;
    const a = STAIRS.near(o.x, o.z), b = SHRINE_ROAD.near(o.x, o.z);
    return !!(a && a.d < 4) || !!(b && b.d < 5.5);
  };
  const gone = new Set();
  for (const k of ['trees', 'palms', 'bushes', 'crags', 'rocks']) { const l = layout[k]; let n = 0; for (const o of l) { if (mine(o)) gone.add(o.x + ',' + o.z); else l[n++] = o; } l.length = n; }
  { let n = 0; for (const c of colliders) if (!(c.kind === 'c' && gone.has(c.x + ',' + c.z))) colliders[n++] = c; colliders.length = n; }
  const R = rng(8848), g = (x, z) => (mountainW(x, z) > 0.999 && (x - PEAK.x) ** 2 + (z - PEAK.z) ** 2 > 300 ? mountainAt(x, z) : baseHeight(x, z)), spot = {}; // (the one is the other there, only quicker)
  // the lie of the land at a place: how steep, how high above the open country, how sheltered (below its surroundings)
  const lie = (x, z) => {
    const h = g(x, z), e = 4, gx = (g(x + e, z) - g(x - e, z)) / (2 * e), gz = (g(x, z + e) - g(x, z - e)) / (2 * e), f = 17;
    spot.h = h; spot.gx = gx; spot.gz = gz; spot.steep = Math.hypot(gx, gz); spot.hollow = (g(x + f, z) + g(x - f, z) + g(x, z + f) + g(x, z - f)) / 4 - h; spot.up = smoothstep(35, 140, h);
    return spot;
  };
  const clear = (x, z, s, r) => { const a = STAIRS.near(x, z), b = SHRINE_ROAD.near(x, z); return !(a && a.d < s) && !(b && b.d < r) && riverDist(x, z) > RIVER_HALF + 12; };
  const pick = () => { const a = R() * Math.PI * 2, r = 12 + Math.pow(R(), 0.62) * 400; return [PEAK.x + Math.cos(a) * r, PEAK.z + Math.sin(a) * r]; };
  const sink = (o, k) => { o.y = heightAt(o.x, o.z) - k; return o; };
  // a shade tree beside each seat, at the end of the level place cut for it
  STAIRS.rests.forEach(({ s, side }, i) => {
    const q = STAIRS.at(s + 4.1), v = side * (STAIRS.itemAt(s + 4.1).hw + 1.35), o = { x: q.x - q.tz * v, z: q.z + q.tx * v };
    layout.trees.push(sink({ ...o, s: 1.05 + 0.1 * i, rot: i * 1.7, v: i % 3 }, 0.4)); colliders.push({ kind: 'c', ...o, r: 0.42 }); occupy(o.x, o.z, 3);
  });
  layout.outcrops = [];
  // rocks on the crests and shoulders and where the ground breaks away
  for (let i = 0, n = 0; i < 9000 && n < 74; i++) {
    const [x, z] = pick(), L = lie(x, z);
    if (L.h < 34 || R() > smoothstep(0.35, 0.8, L.steep) * 0.6 + smoothstep(0.2, 2.2, -L.hollow) * 0.8) continue;
    const s = 1.1 + R() * R() * 3.4;
    if (!clear(x, z, 3.2 + s * 1.4, 6 + s * 1.4) || !isFree(x, z, s * 0.9)) continue;
    layout.outcrops.push({ x, z, s: s * 1.25, face: Math.atan2(-L.gx, -L.gz) + (R() - 0.5) * 1.6, steep: L.steep, v: Math.floor(R() * 4), t: R() }); occupy(x, z, s * 0.8); colliders.push({ kind: 'c', x, z, r: s * 0.72 }); n++;
  }
  // the bare rock standing out of the steep faces, lying the way the slope does (drawn in mountain.js)
  for (let i = 0; i < 24000 && layout.outcrops.length < 330; i++) {
    const [x, z] = pick(), L = lie(x, z);
    if (L.steep < 0.6 || L.h < 14 || R() > smoothstep(0.6, 1.0, L.steep)) continue;
    const s = 2.2 + R() * R() * 5.2;
    if (!clear(x, z, 3.4 + s * 1.1, 6 + s * 1.2) || !isFree(x, z, s * 0.62)) continue;
    const face = Math.atan2(-L.gx, -L.gz), put = (x, z, s) => { layout.outcrops.push({ x, z, s, face: face + (R() - 0.5) * 0.7, steep: L.steep, v: Math.floor(R() * 4), t: R() }); colliders.push({ kind: 'c', x, z, r: s * 0.5 }); };
    put(x, z, s); occupy(x, z, s * 0.62);
    // (seldom alone: the same bed of rock shows again beside it, along the slope)
    for (let k = 1, sd = R() < 0.5 ? 1 : -1; k < 5 && R() < 0.66; k++) {
      const a = sd * k * s * (0.62 + R() * 0.3), b = (R() - 0.5) * s * 0.7, x1 = x + Math.cos(face) * a + Math.sin(face) * b, z1 = z - Math.sin(face) * a + Math.cos(face) * b, s1 = s * (0.45 + R() * 0.5);
      if (lie(x1, z1).steep > 0.5 && clear(x1, z1, 3.4 + s1 * 1.1, 6 + s1 * 1.2)) put(x1, z1, s1); // (lie() writes over L)
    }
  }
  // scree and fallen stones: fans of them under the steep places, thinning out downhill, and a scatter everywhere
  layout.scree = [];
  for (let i = 0; i < 9000 && layout.scree.length < 2600; i++) {
    const [x0, z0] = pick(), L = lie(x0, z0);
    if (L.steep < 0.5 || R() > 0.75) continue;
    const l = L.steep, dx = -L.gx / l, dz = -L.gz / l, n = 8 + Math.floor(R() * 26), run = 9 + R() * 22;
    for (let k = 0; k < n; k++) {
      const t = R(), a = t * run, b = (R() - 0.5) * (2 + a * 0.45), x = x0 + dx * a - dz * b, z = z0 + dz * a + dx * b;
      if (!clear(x, z, 2.6, 4.6)) continue;
      layout.scree.push({ x, z, s: 0.1 + R() * R() * (0.25 + t * 0.55), rot: R() * 6.28, v: Math.floor(R() * 3) });
    }
  }
  for (let i = 0, n = 0; i < 40000 && n < 240; i++) {
    const [x, z] = pick(), L = lie(x, z);
    if (L.steep > 0.72 || R() > (0.08 + smoothstep(0.3, 3, L.hollow) * 0.9) * (1 - L.up * 0.85) + (L.h < 45 ? 0.16 : 0)) continue;
    if (!clear(x, z, 4.6, 7.4) || !isFree(x, z, 2.6)) continue;
    const s = (0.8 + R() * 0.55) * (1 - L.up * 0.35);
    layout.trees.push(sink({ x, z, s, rot: R() * 6.28, v: Math.floor(R() * 3) }, 0.15 + L.steep * 0.36 * s)); occupy(x, z, 2.2); colliders.push({ kind: 'c', x, z, r: 0.35 * s }); n++;
  }
  for (let i = 0, n = 0; i < 50000 && n < 520; i++) {
    const [x, z] = pick(), L = lie(x, z);
    if (L.steep > 0.95 || R() > (0.25 + smoothstep(0, 2.5, L.hollow) * 0.75) * (1 - L.up * 0.6)) continue;
    if (!clear(x, z, 2.9, 5.2) || !isFree(x, z, 0.9)) continue;
    layout.bushes.push(sink({ x, z, s: (0.5 + R() * 0.75) * (1 - L.up * 0.3), rot: R() * 6.28, v: Math.floor(R() * 3) }, 0.1 + L.steep * 0.3)); occupy(x, z, 0.8); n++;
  }
}

TRACK_PONDS.push({ x: WATERHOLE.x, z: WATERHOLE.z, r: WATERHOLE.r, level: baseHeight(WATERHOLE.x, WATERHOLE.z) - 0.9, depth: 1.6, bridge: false, hole: true });
(function generate() {
  const R = rng(20251103);
  // the railway's ponds: nothing built or planted in them, and nobody walks in (a train on the bridge above,
  // or the boy up on its deck, passes over)
  for (const P of TRACK_PONDS) { occupy(P.x, P.z, P.r + 3); colliders.push({ kind: 'c', x: P.x, z: P.z, r: P.r * 0.92, height: P.level + 0.6 }); }
  const addLane = (ax, az, bx, bz, w = 1.7) => {
    lanes.push({ ax, az, bx, bz, w });
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
    for (let i = 0; i <= n; i++) occupy(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, w + 0.5);
  };

  // lanes
  addLane(roadX(5) - 2, 5, -40, 5); // west to the mustard fields
  addLane(roadX(-30) + 2, -30, 17.5, -30); // east to the wheat field
  const fW = rotPt(FOOT, -(RIVER_HALF + 6), 0), fE = rotPt(FOOT, RIVER_HALF + 6, 0);
  FOOT.w = fW; FOOT.e = fE;
  addLane(roadX(FOOT.z) + 2, FOOT.z, fW.x, fW.z); // to the footbridge
  addLane(fE.x, fE.z, EH.x - 6, EH.z - 4); // footbridge to the east hamlet
  // country roads beyond the villages
  const road = (pts, w = 2.6) => { squareCrossings(pts); for (let i = 0; i < pts.length - 1; i++) addLane(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w); };
  // west: from the main road past the sugarcane and round to Little Marigold
  road([[roadX(-62) - 2, -62], [-60, -64], [-130, -80], [-222, -79], [-238, 10], [-232, 95], [-206, 160], [NV.x - 14, NV.z - 2]]);
  // east: out of the village, over the new road bridge and on to Bluestone
  const rbW = rotPt(RBRIDGE, -(RIVER_HALF + 8), 0), rbE = rotPt(RBRIDGE, RIVER_HALF + 8, 0);
  RBRIDGE.w = rbW; RBRIDGE.e = rbE;
  // every road bridge gets a straight run-up off each end, so the road meets the deck head-on, not from the side
  for (const B of BRIDGES) { B.aw = rotPt(B, -(RIVER_HALF + 21), 0); B.ae = rotPt(B, RIVER_HALF + 21, 0); }
  const RB = RBRIDGE;
  road([[roadX(150) + 2, 150], [40, 152], [RB.aw.x, RB.aw.z], [rbW.x, rbW.z]]);
  road([[rbE.x, rbE.z], [RB.ae.x, RB.ae.z], EAST_BENDS.b1, [210, 145], [313, 179], [RV.x - 16, RV.z]]);
  // south-east: down past the crossing, over the south bridge to Lotus Pond
  for (const B of BRIDGES.slice(1)) { B.w = rotPt(B, -(RIVER_HALF + 8), 0); B.e = rotPt(B, RIVER_HALF + 8, 0); }
  const [, B2, B3] = BRIDGES;
  road([[roadX(-150) + 2, -150], [20, -175], [B2.aw.x, B2.aw.z], [B2.w.x, B2.w.z]]);
  road([[B2.e.x, B2.e.z], [B2.ae.x, B2.ae.z], EAST_BENDS.b2, [221, -286], [BV.x - 16, BV.z]]);
  // north-east: up the main road, over the north bridge to Palm Grove
  road([[roadX(250) + 2, 250], [35, 328], [B3.aw.x, B3.aw.z], [B3.w.x, B3.w.z]]);
  road([[B3.e.x, B3.e.z], [B3.ae.x, B3.ae.z], EAST_BENDS.b3, [221, 456], [TV.x - 16, TV.z]]);
  // Farbank (across the footbridge) gets a proper road up to the eastern road
  road([[EH.x + 4, EH.z + 8], EAST_BENDS.farbank, EAST_BENDS.b1], 2.2);
  // north up the main road and the switchback into the hills to Pinehill
  road([[roadX(warpR(540)), warpR(540)], [-21, 845], [PG.x + 14, PG.z]]);
  // west: on from the country road out to the Maharashtrian village
  road([[-238, 10], [-356, 0], [-511, -40], [-629, -79], [MH.x + 16, MH.z]]);
  // up past Lotus Pond into the North-East hills
  road([[BV.x + 4, BV.z - 14], [346, -443], [350, -618], [NE.x, NE.z + 16]]);
  // and a river-side track joining the three villages across the river
  road([[BV.x + 14, BV.z + 6], [326, -181], [RV.x - 6, RV.z - 16]], 2.0);
  road([[RV.x - 6, RV.z + 16], [345, 345], [TV.x + 28, TV.z + 8], [TV.x + 12, TV.z]], 2.0);
  // south-west: a track from the crossing toward the tiger hills (with a warning on the map)
  road([[roadX(CROSSING.z - 30) - 2, CROSSING.z - 30], [-90, -162], [-203, -298], [-317, -404]], 2.2);
  // east past Bluestone over the hills to Lanternfield
  road([[RV.x + 14, RV.z + 10], [560, 179], [690, 132], [821, 45], [NP.x - 18, NP.z]]);
  // north-west from the main road to Chapel Green
  road([[roadX(warpR(470)) - 2, warpR(470)], [-180, 750], [-358, 848], [MP.x + 18, MP.z]]);
  // the hill road up to the summit shrine
  // Where the mountain's stairway and road used to run. The country round about was planted with these places kept
  // clear, so they still are while it is laid out: every tree, house and herd beyond the mountain stays just where it
  // always was. The mountain itself is planted afresh at the end (dressMountain), and these are forgotten.
  const was = { lane: lanes.length, occ: occN, circle: dirtCircles.length };
  {
    const cx = PEAK.x, cz = PEAK.z, r0 = Math.hypot(HILLTOP.x - cx, HILLTOP.z - cz), th0 = Math.atan2(HILLTOP.z - cz, HILLTOP.x - cx), A = th0 + 0.5, B = th0 + 2.3;
    const at = (th, r) => [cx + Math.cos(th) * r, cz + Math.sin(th) * r], P = [at(th0 + 0.06, r0 - 9)], radii = [r0 - 9, 230, 150, 118, 94, 74, 56, 40, 26];
    let from = th0 + 0.06;
    for (let i = 0; i < radii.length - 1; i++) {
      const to = i % 2 === 0 ? B : A, dir = Math.sign(to - from), rA = radii[i], rB = radii[i + 1] + 14, n = Math.max(4, Math.round((Math.abs(to - from) * (rA + rB)) / 2 / 8));
      for (let k = 1; k <= n; k++) P.push(at(from + ((to - from) * k) / n, rA + ((rB - rA) * k) / n));
      if (i < radii.length - 2) for (let k = 1; k <= 7; k++) { const f = (k / 7) * Math.PI, r = rB - 14 * (1 - Math.cos(f)) / 2; P.push(at(to + dir * Math.sin(f) * (9 / r), r)); }
      from = to;
    }
    P.push(at(from + 0.2, 20));
    for (let i = 0; i < P.length - 1; i++) addLane(...P[i], ...P[i + 1], 3.0);
    const ux = (cx - HILLTOP.x) / r0, uz = (cz - HILLTOP.z) / r0, a = [HILLTOP.x + ux * 11, HILLTOP.z + uz * 11], b = [cx - ux * 12, cz - uz * 12], Q = [a];
    for (let i = 1; i < 6; i++) { const t = i / 6, sd = i % 2 ? 20 : -20; Q.push([a[0] + (b[0] - a[0]) * t - uz * sd, a[1] + (b[1] - a[1]) * t + ux * sd]); }
    Q.push(b);
    for (let i = 0; i < Q.length - 1; i++) addLane(...Q[i], ...Q[i + 1], 2.4);
  }
  dirtCircles.push({ x: PEAK.x, z: PEAK.z, r: 13, s: 0.85 });
  occupy(PEAK.x, PEAK.z, 14);
  was.lane1 = lanes.length; was.occ1 = occN;
  // north-east: Bluestone's camel track toward the wolf hills
  road([[RV.x + 14, RV.z + 10], [449, 286], [480, 371]], 2.2);

  // track corridor and crossing kept clear
  { const q = {}; for (const T of TRACKS) { for (const [a, b] of T.segs) for (let t = a; t < b; t += 3) { T.path.at(t, q); occupy(q.x, q.z, 7); } for (const [a, b] of T.tunnels) for (let t = a; t < b; t += 3) { T.path.at(t, q); occupy(q.x, q.z, 9); } } }
  occupy(CROSSING.x, CROSSING.z, 9);
  occupy(CROSSING3.x, CROSSING3.z, 9);

  // Landmarks
  const banyan = { x: -15, z: -9 };
  layout.banyan = banyan;
  occupy(banyan.x, banyan.z, 13);
  dirtCircles.push({ x: banyan.x, z: banyan.z, r: 11, s: 0.85 });
  banyan.y = heightAt(banyan.x, banyan.z);
  surfaces.push({ kind: 'c', x: banyan.x, z: banyan.z, r: 5.0, top: banyan.y + 0.55 });
  colliders.push({ kind: 'c', x: banyan.x, z: banyan.z, r: 1.9 });
  banyan.pillars = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.6 + R() * 0.4, d = 7.5 + R() * 3;
    const p = { x: banyan.x + Math.cos(a) * d, z: banyan.z + Math.sin(a) * d };
    banyan.pillars.push(p);
    colliders.push({ kind: 'c', ...p, r: 0.4 });
  }

  const temple = { x: -22, z: 23 };
  temple.rot = Math.atan2(SQUARE.x - temple.x, SQUARE.z - temple.z);
  layout.temple = temple;
  occupy(temple.x, temple.z, 8);
  dirtCircles.push({ x: temple.x, z: temple.z, r: 8.5, s: 0.9 });
  {
    const base = heightAt(temple.x, temple.z);
    temple.y = base;
    surfaces.push({ kind: 'b', x: temple.x, z: temple.z, rot: temple.rot, hw: 3.5, hd: 3.5, top: base + 0.25 });
    surfaces.push({ kind: 'b', x: temple.x, z: temple.z, rot: temple.rot, hw: 3.1, hd: 3.1, top: base + 0.5 });
    surfaces.push({ kind: 'b', x: temple.x, z: temple.z, rot: temple.rot, hw: 2.7, hd: 2.7, top: base + 0.75 });
    colliders.push({ kind: 'b', x: temple.x, z: temple.z, rot: temple.rot, hw: 1.65, hd: 1.65 });
  }

  // Tea stall: kiosk walls, counter, awning poles and the customers' bench
  {
    const T = TEA;
    layout.tea = T;
    occupy(T.x, T.z, 5);
    occupy(...Object.values(rotPt(T, 0, 2.6)), 2.5);
    dirtCircles.push({ ...rotPt(T, 0, 1.2), r: 5, s: 0.95 });
    const box = (lx, lz, hw, hd, extra = {}) => colliders.push({ kind: 'b', ...rotPt(T, lx, lz), rot: T.rot, hw, hd, ...extra });
    box(0, -1.2, 1.4, 0.08);
    box(-1.32, -0.2, 0.08, 1.05);
    box(1.32, -0.2, 0.08, 1.05);
    box(0, 0.75, 1.4, 0.22);
    box(0, 2.55, 1.0, 0.18, { npcPass: true });
    for (const sx of [-1, 1]) colliders.push({ kind: 'c', ...rotPt(T, sx * 1.5, 3.4), r: 0.08 });
  }
  // Waterfall: boulders + pool, kept clear of trees
  {
    layout.waterfall = WF;
    WF.y = WF.yPool;
    // keep trees out of the pool, off the cliff edge and out of the stream; a trail down from the Lotus Pond road
    occupy(WF.x - 7, WF.z, 12);
    // and nothing grows on the face of the escarpment either side of the falls, or right along its rim
    for (let v = -96; v <= 96; v += 5) { occupy(WF.x - 1, WF.z + v, 8); occupy(WF.x + 8, WF.z + v, 4); }
    for (let u = -75; u <= -5; u += 6) occupy(WF.x - u, WF.z, 4);
    for (let u = 12; u <= WF.Lr; u += 6) occupy(WF.x - u, WF.z + fallsMeander(u), 4.5);
    // a rough trail from the road down to the viewpoint beside the pool
    road([[351, -629], [302, -641], [278, -760], [WF.x + 52, WF.z - 120], [WF.x + 30, WF.z - 36], [WF.x + 2, WF.z - 36], [WF.x - 14, WF.z - 16]], 1.6);
    // the cliff blocks walking through it: rocks along the face
    // (and its rim: nobody walks off the top)
    for (let v = -82; v <= 82; v += 3.5) {
      colliders.push({ kind: 'c', x: WF.x + 2.2, z: WF.z + v, r: 2.4 });
      const u = fallsFace(v) - 1.4; if (u > 0.6) colliders.push({ kind: 'c', x: WF.x - u, z: WF.z + v, r: 2.4 });
    }
  }

  // ----- Little Marigold: lane from the road, a dusty square, post office & hospital facing it -----
  {
    addLane(roadX(NV.z) - 2, NV.z, NV.x + 12, NV.z, 2.2);
    dirtCircles.push({ x: NV.x, z: NV.z, r: 14, s: 0.95 });
    occupy(NV.x, NV.z, 11);
    const face = (o) => Math.atan2(NV.x - o.x, NV.z - o.z);
    const po = { x: NV.x + 6, z: NV.z - 17 }; po.rot = face(po);
    const hp = { x: NV.x - 9, z: NV.z + 16 }; hp.rot = face(hp);
    layout.postOffice = po; layout.hospital = hp;
    for (const [b, hw, hd] of [[po, 3.2, 2.6], [hp, 5.2, 3.2]]) {
      occupy(b.x, b.z, Math.max(hw, hd) + 3);
      dirtCircles.push({ ...rotPt(b, 0, hd + 2.5), r: 4.5, s: 0.9 });
      colliders.push({ kind: 'b', x: b.x, z: b.z, rot: b.rot, hw, hd });
      surfaces.push({ kind: 'b', ...rotPt(b, 0, hd + 0.9), rot: b.rot, hw: hw + 0.2, hd: 1.0, top: heightAt(b.x, b.z) + 0.3 });
    }
    // red pillar post box in front of the post office
    po.box = rotPt(po, 2.4, 4.6);
    colliders.push({ kind: 'c', ...po.box, r: 0.3 });
    hp.bench = rotPt(hp, -2.5, 4.4);
    colliders.push({ kind: 'b', ...hp.bench, rot: hp.rot, hw: 0.95, hd: 0.2, npcPass: true });
  }
  // ----- school with a playground between it and the road -----
  {
    const S = SCHOOL;
    addLane(roadX(S.z) + 2, S.z, S.x - 12, S.z, 2.0);
    occupy(S.x, S.z, 9);
    occupy(S.x - 9, S.z, 9);
    dirtCircles.push({ x: S.x - 9, z: S.z, r: 10, s: 1 });
    dirtCircles.push({ x: S.x - 1, z: S.z, r: 7, s: 0.9 });
    colliders.push({ kind: 'b', x: S.x + 1, z: S.z, rot: S.rot, hw: 7, hd: 3 });
    surfaces.push({ kind: 'b', ...rotPt(S, 0, 3.9), rot: S.rot, hw: 7.2, hd: 1.0, top: heightAt(S.x, S.z) + 0.35 });
    S.flag = rotPt(S, 5.5, 8);
    colliders.push({ kind: 'c', ...S.flag, r: 0.25 });
  }
  // ----- flower garden: low fence with a gate facing the road -----
  {
    const G = GARDEN;
    addLane(roadX(G.z) - 2, G.z, G.x + G.hw + 1, G.z, 1.6);
    occupy(G.x, G.z, Math.hypot(G.hw, G.hd) + 1);
    dirtCircles.push({ x: G.x, z: G.z, r: 4, s: 0.7 });
    const fence = (x, z, hw, hd) => colliders.push({ kind: 'b', x, z, rot: 0, hw, hd, height: heightAt(G.x, G.z) + 0.9 });
    fence(G.x, G.z - G.hd, G.hw, 0.06); fence(G.x, G.z + G.hd, G.hw, 0.06); fence(G.x - G.hw, G.z, 0.06, G.hd);
    fence(G.x + G.hw, G.z - G.hd / 2 - 0.75, 0.06, G.hd / 2 - 0.75); fence(G.x + G.hw, G.z + G.hd / 2 + 0.75, 0.06, G.hd / 2 - 0.75);
  }
  // ----- the market -----
  {
    const M = MARKET;
    addLane(roadX(M.z) + 2, M.z, M.x1 + 2, M.z, 2.4);
    for (let x = M.x0; x <= M.x1; x += 5) dirtCircles.push({ x, z: M.z, r: 7.5, s: 0.95 });
    for (const st of M.stalls) {
      occupy(st.x, st.z, 3.2);
      colliders.push({ kind: 'b', ...rotPt(st, 0, -0.1), rot: st.rot, hw: 1.15, hd: 0.45 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) colliders.push({ kind: 'c', ...rotPt(st, sx * 1.3, sz * 0.9 - 0.2), r: 0.06 });
    }
  }
  // ----- cricket pitch -----
  {
    const C = CRICKET;
    occupy(C.x, C.z, 12);
    dirtCircles.push({ x: C.x, z: C.z, r: 11, s: 0.55 });
    for (let t = -10; t <= 10; t += 2.5) dirtCircles.push({ ...rotPt(C, 0, t), r: 1.6, s: 0.9 });
  }
  occupy(PUMP.x, PUMP.z, 3);
  dirtCircles.push({ x: PUMP.x, z: PUMP.z, r: 3.5, s: 0.9 });
  surfaces.push({ kind: 'b', x: PUMP.x, z: PUMP.z, rot: PUMP.rot, hw: 1.1, hd: 1.1, top: heightAt(PUMP.x, PUMP.z) + 0.12 });
  colliders.push({ kind: 'c', ...rotPt(PUMP, 0, -0.35), r: 0.18 });
  layout.pump = PUMP;
  occupy(TANK.x, TANK.z, 6);
  dirtCircles.push({ x: TANK.x, z: TANK.z, r: 5, s: 0.7 });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) colliders.push({ kind: 'c', ...rotPt({ ...TANK, rot: 0.3 }, sx * 2.1, sz * 2.1), r: 0.3 });
  layout.tank = TANK;
  layout.auto = { x: roadX(80) + 4.2, z: 80, rot: 0.2 };
  layout.boat = { ...rotPt(GHAT, 8.6, -5.5), rot: GHAT.rot + 0.4 };
  // ----- donkeys' grazing patch by the river, the moped's parking spot -----
  layout.donkeys = { x: riverX(140) - RIVER_HALF - 6, z: 140, r: 9 };
  layout.moped = { x: roadX(21) - 2.6, z: 21 };
  // ----- the tractor's field and a farmhouse shed at its corner -----
  {
    const f = FIELDS.find((q) => q[0] === 6);
    layout.tractorField = { x0: f[1], x1: f[2], z0: f[3], z1: f[4] };
  }

  const well = { x: 10, z: -11 };
  layout.well = well;
  occupy(well.x, well.z, 3);
  dirtCircles.push({ x: well.x, z: well.z, r: 4.5, s: 0.9 });
  colliders.push({ kind: 'c', x: well.x, z: well.z, r: 1.45 });
  layout.pots.push({ x: well.x + 1.9, z: well.z + 0.6, s: 1 }, { x: well.x + 2.2, z: well.z - 0.2, s: 0.8 });

  // Hilltop shrine
  occupy(HILLTOP.x, HILLTOP.z, 9);
  dirtCircles.push({ x: HILLTOP.x, z: HILLTOP.z, r: 7, s: 0.8 });
  colliders.push({ kind: 'b', x: HILLTOP.x + 3, z: HILLTOP.z - 2, rot: 0, hw: 0.9, hd: 0.9 });

  // Ghat steps (walkable)
  {
    const g = GHAT;
    const n = 6, depth = 0.9;
    const top0 = heightAt(g.x, g.z) + 0.15;
    const bottom = WATER_Y - 0.25;
    g.top0 = top0;
    g.steps = [];
    const L = rotPt(g, -1.5, 0);
    surfaces.push({ kind: 'b', x: L.x, z: L.z, rot: g.rot, hw: 1.5, hd: 4.5, top: top0 });
    g.steps.push({ lx: -1.5, hw: 1.5, top: top0 });
    for (let i = 0; i < n; i++) {
      const lx = i * depth + depth / 2;
      const top = top0 - ((i + 1) * (top0 - bottom)) / n;
      const P = rotPt(g, lx, 0);
      surfaces.push({ kind: 'b', x: P.x, z: P.z, rot: g.rot, hw: depth / 2, hd: 4, top });
      g.steps.push({ lx, hw: depth / 2, top });
    }
    occupy(g.x, g.z, 6);
    dirtCircles.push({ x: g.x - 2, z: g.z, r: 4, s: 0.8 });
  }

  // Footbridge and railway bridge decks (walkable from above)
  FOOT.top = WATER_Y + 1.15;
  surfaces.push({ kind: 'b', x: FOOT.x, z: FOOT.z, rot: FOOT.rot, hw: RIVER_HALF + 6, hd: 1.05, top: FOOT.top, bridge: true });
  for (const sz of [-1, 1]) colliders.push({ kind: 'b', ...rotPt(FOOT, 0, sz * 1.15), rot: FOOT.rot, hw: RIVER_HALF + 4, hd: 0.08, height: FOOT.top + 1.2 });
  occupy(fW.x, fW.z, 4); occupy(fE.x, fE.z, 4);
  {
    // railway bridge decks, walkable, wherever a line crosses the river
    { const q = {}; for (const T of TRACKS) for (const [b0, b1] of T.bridges) for (let t = b0; t <= b1; t += 3) { T.path.at(t, q); surfaces.push({ kind: 'b', x: q.x, z: q.z, rot: Math.atan2(q.tx, q.tz), hw: 2.4, hd: 1.8, top: TRACK_Y + 0.32, bridge: true }); } }
    // the road bridge: a concrete deck with parapets, wide enough for the car and the auto
    // road bridges: a smooth arched deck that ramps down to meet the banks at both ends
    for (const B of BRIDGES) {
      B.L = (RIVER_HALF + 13) * 2;
      const e0 = rotPt(B, -B.L / 2, 0), e1 = rotPt(B, B.L / 2, 0);
      B.h0 = heightAt(e0.x, e0.z); B.h1 = heightAt(e1.x, e1.z);
      B.rise = Math.max(0.5, WATER_Y + 1.7 - (B.h0 + B.h1) / 2);
      B.top = archTop(B, 0);
      surfaces.push({ kind: 'arch', x: B.x, z: B.z, rot: B.rot, hw: B.L / 2, hd: 2.7, B });
      // parapets: they only stop things up on the deck, not a swimmer or a boat passing underneath
      for (const sz of [-1, 1]) colliders.push({ kind: 'b', ...rotPt(B, 0, sz * 2.85), rot: B.rot, hw: B.L / 2 - 1.5, hd: 0.15, height: B.top + 1.2, minY: WATER_Y + 0.6 });
    }
  }

  // Houses along the road
  const addHouse = (x, z, rot, type, side = 0) => {
    const h = { type, x, z, rot, seed: Math.floor(R() * 1e9), side };
    layout.houses.push(h);
    occupy(x, z, 6);
    dirtCircles.push({ x, z, r: 6.5, s: 1 });
    dirtCircles.push({ x: x + Math.sin(rot) * 5.5, z: z + Math.cos(rot) * 5.5, r: 5.5, s: 0.85 });
    return h;
  };
  const okSpot = (x, z) => !fieldType(x, z) && trackDist(x, z) > 16 && laneDist(x, z) > 6 && riverDist(x, z) > RIVER_HALF + 12;
  // A small village laid out the way real ones grow: a little open square (the chaupal) in the middle, and
  // lanes running out of it — the main one along the way the road comes in, a cross lane at right angles — with
  // the houses in rows on both sides of each lane, their doors to it. The lanes are real roads: the country
  // roads come in at their ends (see trail below), and people walk them to and fro.
  // ang: the main lane's heading (0 = +z). Returns the lane ends and the homes.
  const villageLanes = (C, ang, o = {}) => {
    const { main = 46, cross = 34, type = () => 'rect', sq = 12, block = [], gap = 12.5, back = 8.6, onHouse, rows = [back] } = o;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const bad = (x, z) => fieldType(x, z) || trackDist(x, z) < 12 || riverDist(x, z) < RIVER_HALF + 6 || canalDist(x, z) < CANAL.half + 8 || tribDist(x, z) < TRIB.half + 6 || block.some((b) => Math.hypot(x - b.x, z - b.z) < b.r);
    const ends = [], homes = [], arms = [];
    for (const [ax, az, len0] of [[dx, dz, main], [-dx, -dz, main], [dz, -dx, cross], [-dz, dx, cross]]) {
      if (len0 <= 0) continue;
      let len = sq;
      while (len < len0 && !bad(C.x + ax * (len + 3), C.z + az * (len + 3))) len += 3;
      if (len < sq + 9) continue;
      const b = [C.x + ax * len, C.z + az * len];
      road([[C.x + ax * (sq - 2), C.z + az * (sq - 2)], b], 2.0);
      ends.push(b);
      arms.push([ax, az, len]);
    }
    for (const row of rows) for (const [ax, az, len] of arms) for (let u = sq + 6 + (row > back ? gap / 2 : 0); u <= len - 1; u += gap) for (const sd of [-1, 1]) {
      const uu = u + (R() - 0.5) * 1.6, bk = row + R() * 1.2;
      const x = C.x + ax * uu + az * sd * bk, z = C.z + az * uu - ax * sd * bk;
      if (bad(x, z) || trackDist(x, z) < 15 || !isFree(x, z, 5)) continue;
      const lx = C.x + ax * uu, lz = C.z + az * uu;
      const h = addHouse(x, z, Math.atan2(lx - x, lz - z) + (R() - 0.5) * 0.08, type());
      onHouse?.(h);
      homes.push(h);
    }
    return { ends, homes, arms };
  };
  layout.villageWalks = [];
  // a walk for the folk going to and fro: from the end of one lane through the square to the end of another
  const walkFor = (name, C, ends, extra = null) => {
    if (ends.length < 2) return;
    const pts = [ends[0], [C.x, C.z], ends[1]];
    if (extra) pts.push(extra);
    layout.villageWalks.push({ name, pts, x: C.x, z: C.z });
  };
  for (const side of [-1, 1]) {
    for (let z = -100; z <= 160; z += 14 + R() * 5) {
      const type = R() < 0.62 ? 'rect' : 'round';
      const x = roadX(z) + side * (10.5 + R() * 3.5);
      if (Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r + 6) continue;
      if (side > 0 && Math.abs(z - pathZ(x)) < 8) continue;
      if (!okSpot(x, z) || !isFree(x, z, 6)) continue;
      addHouse(x, z, (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (R() - 0.5) * 0.15, type, side);
    }
  }
  for (const side of [-1, 1]) {
    for (let z = -90; z <= 150; z += 16 + R() * 8) {
      if (R() < 0.3) continue;
      const x = roadX(z) + side * (26 + R() * 6);
      if (Math.abs(z - pathZ(x)) < 8 || !okSpot(x, z) || !isFree(x, z, 6)) continue;
      addHouse(x, z, (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (R() - 0.5) * 0.15, R() < 0.7 ? 'round' : 'rect', side);
    }
  }
  // A building site just outside the main village (two new pucca houses going up), and an open meadow
  // where the kids fly their kites. Both pick the flattest free patch near the village.
  {
    const flat = (x, z, r) => { let lo = 1e9, hi = -1e9; for (let a = 0; a < 8; a++) for (const d of [r * 0.5, r]) { const h = heightAt(x + Math.cos(a) * d, z + Math.sin(a) * d); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; };
    const find = (r, dmin, dmax, near, avoid) => {
      let best = null, bs = 1e9;
      for (let z = -80; z <= 150; z += 4) for (const side of [-1, 1]) for (let d = dmin; d <= dmax; d += 4) {
        const x = roadX(z) + side * d;
        if (!okSpot(x, z) || !isFree(x, z, r) || Math.abs(z - pathZ(x)) < r) continue;
        if (Math.hypot(x - CRICKET.x, z - CRICKET.z) < 20 + r || Math.hypot(x - GARDEN.x, z - GARDEN.z) < 14 + r) continue;
        if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 45) continue;
        const f = flat(x, z, r);
        if (f > 1.2) continue;
        const sc = Math.hypot(x - near.x, z - near.z) + f * 25;
        if (sc < bs) { bs = sc; best = { x, z, side }; }
      }
      return best;
    };
    const b = find(12, 34, 60, { x: 0, z: 40 });
    if (b) {
      layout.build = { x: b.x, z: b.z, rot: b.side > 0 ? -Math.PI / 2 : Math.PI / 2 };
      occupy(b.x, b.z, 13);
      dirtCircles.push({ x: b.x, z: b.z, r: 12, s: 1 });
    }
    const k = find(10, 30, 80, { x: 0, z: -20 }, b);
    if (k) { layout.kites = { x: k.x, z: k.z }; occupy(k.x, k.z, 10); }
    // the gaon ka mela: a big open ground out past the edge of the village (~170 m from the square, so the
    // village itself stays uncrowded), its gate facing the road and a parking lot of autos and bikes in front.
    // Every point of the ground, and a wide margin round it, must be clear of fields and houses.
    {
      const R0 = 24;
      const clear = (x, z) => {
        for (let a = 0; a < 12; a++) for (const d of [0, R0 * 0.5, R0]) {
          const px = x + Math.cos(a * 0.5236) * d, pz = z + Math.sin(a * 0.5236) * d;
          if (fieldType(px, pz) || trackDist(px, pz) < 10 || riverDist(px, pz) < RIVER_HALF + 8 || laneDist(px, pz) < 2.5) return false;
          if (Math.abs(px - roadX(pz)) < 9) return false;
        }
        return true;
      };
      let best = null, bs = 1e9;
      for (let z = -220; z <= 300; z += 4) for (const side of [-1, 1]) for (let d = 50; d <= 170; d += 4) {
        const x = roadX(z) + side * d;
        if (Math.hypot(x - SQUARE.x, z - SQUARE.z) < 135) continue;
        if (!clear(x, z) || !isFree(x, z, R0 + 12)) continue;
        if (Math.hypot(x - CRICKET.x, z - CRICKET.z) < 22 + R0 || Math.hypot(x - GARDEN.x, z - GARDEN.z) < 14 + R0 || Math.hypot(x - SCHOOL.x, z - SCHOOL.z) < 14 + R0) continue;
        if (b && Math.hypot(x - b.x, z - b.z) < R0 + 18) continue;
        if (k && Math.hypot(x - k.x, z - k.z) < R0 + 14) continue;
        const f = flat(x, z, R0);
        if (f > 3) continue;
        const sc = Math.abs(Math.hypot(x - SQUARE.x, z - SQUARE.z) - 170) + f * 18 + d * 0.1;
        if (sc < bs) { bs = sc; best = { x, z, side }; }
      }
      if (best) {
        // the gate (local +z) faces back toward the road
        const rot = Math.atan2(roadX(best.z) - best.x, 0);
        layout.mela = { x: best.x, z: best.z, rot, r: R0 };
        occupy(best.x, best.z, R0 + 2);
        dirtCircles.push({ x: best.x, z: best.z, r: R0 + 2, s: 0.9 });
        // the parking in front of the gate, toward the road
        const pk = rotPt(layout.mela, 0, R0 + 6);
        occupy(pk.x, pk.z, 7);
        dirtCircles.push({ x: pk.x, z: pk.z, r: 7, s: 0.8 });
      }
    }
  }
  // the charagah: the village's common grazing ground, a big open meadow with a bamboo pen at the edge nearest
  // the village. Herders bring their sheep, goats and cows out here to graze through the day.
  {
    const RP = 62;
    const clearAt = (x, z) => !fieldType(x, z) && trackDist(x, z) > 22 && riverDist(x, z) > RIVER_HALF + 18 && laneDist(x, z) > 5 && Math.abs(x - roadX(z)) > 14;
    let best = null, bs = 1e9;
    for (let a = 0; a < 48; a++) for (let d = 210; d <= 470; d += 15) {
      const x = Math.cos((a / 48) * Math.PI * 2) * d, z = Math.sin((a / 48) * Math.PI * 2) * d;
      if (!isFree(x, z, RP)) continue;
      let ok = true, lo = 1e9, hi = -1e9;
      for (let i = 0; i < 12 && ok; i++) for (const rr of [0, RP * 0.55, RP]) {
        const px = x + Math.cos(i * 0.5236) * rr, pz = z + Math.sin(i * 0.5236) * rr;
        if (!clearAt(px, pz)) { ok = false; break; }
        const hh = heightAt(px, pz); lo = Math.min(lo, hh); hi = Math.max(hi, hh);
      }
      if (!ok || hi - lo > 6) continue;
      const sc = (hi - lo) * 12 + Math.abs(d - 300) * 0.3;
      if (sc < bs) { bs = sc; best = { x, z }; }
    }
    if (best) {
      const P = { ...best, r: RP };
      // the pen sits on the side toward the village
      const dl = Math.hypot(P.x, P.z);
      P.pen = { x: P.x - (P.x / dl) * (RP + 4), z: P.z - (P.z / dl) * (RP + 4) };
      P.pen.rot = Math.atan2(P.x - P.pen.x, P.z - P.pen.z); // the gate faces the meadow
      layout.pasture = P;
      occupy(P.x, P.z, RP * 0.82);
      occupy(P.pen.x, P.pen.z, 9);
      dirtCircles.push({ x: P.pen.x, z: P.pen.z, r: 8, s: 0.85 });
      // a bamboo fence round the pen, open on the meadow side
      const n = 22, pr = 7;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const mid = (a0 + a1) / 2;
        // local angle 0 = toward the meadow (the gate)
        if (Math.abs(Math.atan2(Math.sin(mid), Math.cos(mid))) < 0.45) continue;
        const lx = Math.sin(mid) * pr, lz = Math.cos(mid) * pr;
        const q = rotPt(P.pen, lx, lz);
        colliders.push({ kind: 'b', x: q.x, z: q.z, rot: P.pen.rot + mid + Math.PI / 2, hw: 1.1, hd: 0.1, height: heightAt(q.x, q.z) + 1.3, npcPass: true });
      }
    }
  }
  // East hamlet: a ring of homes around a little courtyard
  dirtCircles.push({ x: EH.x, z: EH.z, r: 13, s: 0.9 });
  occupy(EH.x, EH.z, 9);
  { const V = villageLanes(EH, Math.atan2(EAST_BENDS.farbank[0] - EH.x, EAST_BENDS.farbank[1] - EH.z), { main: 36, cross: 26, type: () => (R() < 0.55 ? 'round' : 'rect') }); walkFor('Farbank', EH, V.ends); }

  // Bluestone: two rings of flat-roofed sandstone and Jodhpur-blue houses round the stepwell square
  {
    layout.rv = RV;
    dirtCircles.push({ x: RV.x, z: RV.z, r: 13, s: 1 });
    occupy(RV.x, RV.z, 10);
    // the baoli (stepwell) in the middle, a chhatri beside it
    colliders.push({ kind: 'b', x: RV.x, z: RV.z, rot: 0, hw: 4.2, hd: 4.2 });
    RV.chhatri = { x: RV.x + 9, z: RV.z - 7 };
    colliders.push({ kind: 'c', ...RV.chhatri, r: 1.9 });
    occupy(RV.chhatri.x, RV.chhatri.z, 3);
    { const V = villageLanes(RV, Math.PI / 2, { main: 50, cross: 42, type: () => 'raj', block: [{ ...RV.chhatri, r: 4 }], onHouse: (h) => { h.blue = R() < 0.45; h.storeys = R() < 0.35 ? 2 : 1; } }); walkFor('Bluestone', RV, V.ends); }
    // prickly-pear clumps and khejri trees on the sand around it
    layout.cacti = [];
    for (let i = 0; i < 70; i++) {
      const a = R() * Math.PI * 2, d = 38 + R() * 45;
      const x = RV.x + Math.cos(a) * d, z = RV.z + Math.sin(a) * d;
      if (dirtMask(x, z) > 0.2 || !isFree(x, z, 1.2)) continue;
      layout.cacti.push({ x, z, s: 0.7 + R() * 0.7, rot: R() * 6 });
      occupy(x, z, 1);
      colliders.push({ kind: 'c', x, z, r: 0.3 });
    }
    occupy(RV.x, RV.z, 60); // keep the leafy village trees off the sand
  }

  // Lotus Pond: curved-roof mud huts round a courtyard and the pond, a terracotta temple, banana groves
  {
    layout.bv = BV;
    dirtCircles.push({ x: BV.x, z: BV.z, r: 12, s: 0.95 });
    occupy(BV.x, BV.z, 9);
    occupy(BV.pond.x, BV.pond.z, 12);
    colliders.push({ kind: 'c', x: BV.pond.x, z: BV.pond.z, r: 8.6, npcPass: true });
    BV.temple = { x: BV.x - 14, z: BV.z - 8 }; BV.temple.rot = Math.atan2(BV.x - BV.temple.x, BV.z - BV.temple.z);
    occupy(BV.temple.x, BV.temple.z, 6);
    colliders.push({ kind: 'b', ...BV.temple, hw: 2.6, hd: 2.6 });
    dirtCircles.push({ x: BV.temple.x, z: BV.temple.z, r: 6, s: 0.9 });
    { const V = villageLanes(BV, Math.PI / 2, { main: 44, cross: 36, type: () => 'bengal', block: [{ ...BV.pond, r: 13 }, { ...BV.temple, r: 6 }] }); walkFor('Lotus Pond', BV, V.ends); }
    layout.bananas = [];
    for (let i = 0; i < 60; i++) {
      const a = R() * Math.PI * 2, d = 10 + R() * 50;
      const x = BV.x + Math.cos(a) * d, z = BV.z + Math.sin(a) * d;
      if (!isFree(x, z, 1.5) || dirtMask(x, z) > 0.3) continue;
      layout.bananas.push({ x, z, s: 0.8 + R() * 0.5, rot: R() * 6 });
      occupy(x, z, 1.2);
      colliders.push({ kind: 'c', x, z, r: 0.25 });
    }
    for (let i = 0; i < 30; i++) {
      const a = R() * Math.PI * 2, d = 25 + R() * 40;
      const x = BV.x + Math.cos(a) * d, z = BV.z + Math.sin(a) * d;
      if (!isFree(x, z, 2)) continue;
      layout.palms.push({ x, z, s: 0.8 + R() * 0.35, rot: R() * 6.28, v: Math.floor(R() * 3) });
      occupy(x, z, 1.5);
      colliders.push({ kind: 'c', x, z, r: 0.35 });
    }
  }
  // Palm Grove: tiled-roof houses with thinnai verandahs along two streets, a gopuram temple, Ayyanar horses
  {
    layout.tv = TV;
    dirtCircles.push({ x: TV.x, z: TV.z, r: 12, s: 0.95 });
    occupy(TV.x, TV.z, 9);
    TV.temple = { x: TV.x + 20, z: TV.z, rot: -Math.PI / 2 };
    occupy(TV.temple.x, TV.temple.z, 9);
    colliders.push({ kind: 'b', x: TV.temple.x + 1, z: TV.temple.z, rot: 0, hw: 3.2, hd: 3.2 });
    dirtCircles.push({ x: TV.temple.x - 3, z: TV.temple.z, r: 8, s: 0.95 });
    TV.horses = [{ x: TV.x - 4, z: TV.z - 24, rot: 0 }, { x: TV.x + 4, z: TV.z - 24, rot: 0 }];
    for (const hh of TV.horses) { occupy(hh.x, hh.z, 3); colliders.push({ kind: 'c', ...hh, r: 1.3 }); }
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      // two facing rows: an agraharam-style street running east-west through the village
      const x = TV.x - 22 + i * 8.5, z = TV.z + side * 11;
      if (!isFree(x, z, 4.2)) continue;
      addHouse(x, z, side > 0 ? Math.PI : 0, 'tamil');
    }
    for (let x = TV.x - 26; x <= TV.x + 24; x += 4) dirtCircles.push({ x, z: TV.z, r: 4.5, s: 0.9 });
    for (let i = 0; i < 45; i++) {
      const a = R() * Math.PI * 2, d = 22 + R() * 45;
      const x = TV.x + Math.cos(a) * d, z = TV.z + Math.sin(a) * d;
      if (!isFree(x, z, 2)) continue;
      layout.palms.push({ x, z, s: 0.85 + R() * 0.35, rot: R() * 6.28, v: Math.floor(R() * 3) });
      occupy(x, z, 1.5);
      colliders.push({ kind: 'c', x, z, r: 0.35 });
    }
  }

  // Maharashtra: basalt-and-tile houses round a lane, a wada with a courtyard, a Vitthal temple and its deepmala
  {
    layout.mh = MH;
    dirtCircles.push({ x: MH.x, z: MH.z, r: 13, s: 0.95 });
    occupy(MH.x, MH.z, 9);
    MH.temple = { x: MH.x - 18, z: MH.z, rot: Math.PI / 2 };
    MH.deepmala = { x: MH.x - 10, z: MH.z };
    occupy(MH.temple.x, MH.temple.z, 8); occupy(MH.deepmala.x, MH.deepmala.z, 3);
    colliders.push({ kind: 'b', x: MH.temple.x, z: MH.temple.z, rot: 0, hw: 3, hd: 3 });
    colliders.push({ kind: 'c', ...MH.deepmala, r: 1.0 });
    dirtCircles.push({ x: MH.temple.x + 4, z: MH.temple.z, r: 8, s: 0.95 });
    MH.wada = { x: MH.x + 6, z: MH.z + 22, rot: Math.PI };
    occupy(MH.wada.x, MH.wada.z, 9);
    for (const [lx, lz, hw, hd] of [[0, -4.4, 6, 0.4], [-5.6, 0, 0.4, 4.4], [5.6, 0, 0.4, 4.4], [3.5, 4.4, 2.5, 0.4], [-3.5, 4.4, 2.5, 0.4]]) colliders.push({ kind: 'b', ...rotPt(MH.wada, lx, lz), rot: MH.wada.rot, hw, hd });
    { const V = villageLanes(MH, Math.PI / 2, { main: 44, cross: 36, type: () => 'maha', block: [{ ...MH.temple, r: 9 }, { ...MH.wada, r: 10 }, { ...MH.deepmala, r: 3 }] }); walkFor('Emberwell', MH, V.ends); }
  }
  // North-East: bamboo stilt houses on the slope, bamboo groves, and a terraced tea garden
  {
    layout.ne = NE;
    dirtCircles.push({ x: NE.x, z: NE.z, r: 11, s: 0.9 });
    occupy(NE.x, NE.z, 8);
    occupy((NE.tea.x0 + NE.tea.x1) / 2, (NE.tea.z0 + NE.tea.z1) / 2, 40);
    { const V = villageLanes(NE, 0, { main: 40, cross: 32, type: () => 'ne', block: [{ x: (NE.tea.x0 + NE.tea.x1) / 2, z: (NE.tea.z0 + NE.tea.z1) / 2, r: 42 }] }); walkFor('Bamboo Hill', NE, V.ends); }
    layout.bamboo = [];
    for (let i = 0; i < 24; i++) {
      const a = R() * Math.PI * 2, d = 32 + R() * 30;
      const x = NE.x + Math.cos(a) * d, z = NE.z + Math.sin(a) * d;
      if (!isFree(x, z, 2.5) || dirtMask(x, z) > 0.2) continue;
      // (a grove of the same leafy broadleaf trees as everywhere else — fewer kinds of tree, all real-looking)
      layout.trees.push({ x, z, s: 0.75 + R() * 0.3, rot: R() * 6, v: i % 3 });
      occupy(x, z, 2.5);
      colliders.push({ kind: 'c', x, z, r: 0.65 });
    }
  }

  // Pinehill: two-storey stone-and-timber houses with slate roofs, a pagoda temple, apple trees
  {
    layout.pg = PG;
    dirtCircles.push({ x: PG.x, z: PG.z, r: 12, s: 0.9 });
    occupy(PG.x, PG.z, 9);
    PG.temple = { x: PG.x - 16, z: PG.z + 10 };
    occupy(PG.temple.x, PG.temple.z, 7);
    colliders.push({ kind: 'b', ...PG.temple, rot: 0, hw: 2.6, hd: 2.6 });
    dirtCircles.push({ x: PG.temple.x, z: PG.temple.z, r: 6, s: 0.9 });
    { const V = villageLanes(PG, Math.PI / 2, { main: 42, cross: 34, type: () => 'pahadi', block: [{ ...PG.temple, r: 7 }] }); walkFor('Pinehill', PG, V.ends); }
    layout.apples = [];
    for (let i = 0; i < 40; i++) {
      const a = R() * Math.PI * 2, d = 34 + R() * 30;
      const x = PG.x + Math.cos(a) * d, z = PG.z + Math.sin(a) * d;
      if (!isFree(x, z, 2.5) || dirtMask(x, z) > 0.2) continue;
      // an orchard: smaller broadleaf trees
      layout.trees.push({ x, z, s: 0.55 + R() * 0.2, rot: R() * 6, v: i % 3 });
      occupy(x, z, 2.2);
      colliders.push({ kind: 'c', x, z, r: 0.2 });
    }
  }
  // Lanternfield: whitewashed flat-roofed homes round a chowk, a masjid with dome and minarets, the kabristan
  {
    layout.np = NP;
    dirtCircles.push({ x: NP.x, z: NP.z, r: 13, s: 0.95 });
    occupy(NP.x, NP.z, 9);
    NP.masjid = { x: NP.x + 2, z: NP.z - 25, rot: 0 };
    occupy(NP.masjid.x, NP.masjid.z, 13);
    dirtCircles.push({ x: NP.masjid.x, z: NP.masjid.z + 7, r: 9, s: 0.9 });
    colliders.push({ kind: 'b', x: NP.masjid.x, z: NP.masjid.z - 3, rot: 0, hw: 6.2, hd: 4.2 });
    for (const sx of [-1, 1]) colliders.push({ kind: 'c', x: NP.masjid.x + sx * 6.6, z: NP.masjid.z + 1.6, r: 0.9 });
    colliders.push({ kind: 'b', x: NP.masjid.x, z: NP.masjid.z + 6, rot: 0, hw: 1.6, hd: 1.0 }); // wazu tank
    for (const sx of [-1, 1]) colliders.push({ kind: 'b', x: NP.masjid.x + sx * 4.4, z: NP.masjid.z + 9.8, rot: 0, hw: 2.6, hd: 0.15 });
    surfaces.push({ kind: 'b', x: NP.masjid.x, z: NP.masjid.z + 1, rot: 0, hw: 7, hd: 9, top: heightAt(NP.masjid.x, NP.masjid.z) + 0.4 });
    // the kabristan: a walled graveyard under neem trees, a gate on the chowk side
    NP.kab = { x: NP.x + 34, z: NP.z - 22, rot: 0, hw: 11, hd: 8 };
    occupy(NP.kab.x, NP.kab.z, 15);
    const K = NP.kab;
    colliders.push({ kind: 'b', x: K.x, z: K.z - K.hd, rot: 0, hw: K.hw, hd: 0.2 });
    colliders.push({ kind: 'b', x: K.x - K.hw, z: K.z, rot: 0, hw: 0.2, hd: K.hd });
    colliders.push({ kind: 'b', x: K.x + K.hw, z: K.z, rot: 0, hw: 0.2, hd: K.hd });
    colliders.push({ kind: 'b', x: K.x - K.hw / 2 - 1, z: K.z + K.hd, rot: 0, hw: K.hw / 2 - 1, hd: 0.2 });
    colliders.push({ kind: 'b', x: K.x + K.hw / 2 + 1, z: K.z + K.hd, rot: 0, hw: K.hw / 2 - 1, hd: 0.2 });
    K.graves = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if (R() < 0.85) K.graves.push({ x: K.x - 8.5 + i * 3.3 + (R() - 0.5) * 0.4, z: K.z - 5.5 + j * 3.4, rot: (R() - 0.5) * 0.1, s: 0.8 + R() * 0.35, v: Math.floor(R() * 3) });
    { const V = villageLanes(NP, Math.PI / 2, { main: 56, cross: 44, gap: 11.5, type: () => 'noor', block: [{ ...NP.masjid, r: 14 }, { ...NP.kab, r: 17 }] }); walkFor('Lanternfield', NP, V.ends); }
  }
  // Chapel Green: pastel tiled-roof cottages, a whitewashed church with a bell tower, a cross in the square, a cemetery
  {
    layout.mp = MP;
    dirtCircles.push({ x: MP.x, z: MP.z, r: 13, s: 0.95 });
    occupy(MP.x, MP.z, 9);
    MP.church = { x: MP.x - 2, z: MP.z + 26, rot: Math.PI };
    occupy(MP.church.x, MP.church.z, 13);
    dirtCircles.push({ x: MP.church.x, z: MP.church.z - 11, r: 8, s: 0.9 });
    colliders.push({ kind: 'b', x: MP.church.x, z: MP.church.z + 1, rot: 0, hw: 4.6, hd: 9 });
    colliders.push({ kind: 'c', x: MP.x, z: MP.z, r: 1.1 }); // the cross on its pedestal
    surfaces.push({ kind: 'b', x: MP.church.x, z: MP.church.z - 0.8, rot: 0, hw: 4.8, hd: 9.5, top: heightAt(MP.church.x, MP.church.z) + 0.5 });
    MP.cem = { x: MP.x - 32, z: MP.z + 18, rot: 0, hw: 10, hd: 8 };
    occupy(MP.cem.x, MP.cem.z, 14);
    const C = MP.cem;
    colliders.push({ kind: 'b', x: C.x, z: C.z + C.hd, rot: 0, hw: C.hw, hd: 0.2 });
    colliders.push({ kind: 'b', x: C.x - C.hw, z: C.z, rot: 0, hw: 0.2, hd: C.hd });
    colliders.push({ kind: 'b', x: C.x + C.hw, z: C.z - C.hd / 2 - 1, rot: 0, hw: 0.2, hd: C.hd / 2 - 1 });
    colliders.push({ kind: 'b', x: C.x + C.hw, z: C.z + C.hd / 2 + 1, rot: 0, hw: 0.2, hd: C.hd / 2 - 1 });
    colliders.push({ kind: 'b', x: C.x, z: C.z - C.hd, rot: 0, hw: C.hw, hd: 0.2 });
    C.graves = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) if (R() < 0.85) C.graves.push({ x: C.x - 7 + i * 3.6 + (R() - 0.5) * 0.3, z: C.z - 6 + j * 2.5, rot: Math.PI / 2 + (R() - 0.5) * 0.08, s: 0.85 + R() * 0.3, v: Math.floor(R() * 3) });
    { const V = villageLanes(MP, Math.PI / 2, { main: 56, cross: 44, gap: 11.5, type: () => 'goan', block: [{ ...MP.church, r: 14 }, { ...MP.cem, r: 15 }] }); walkFor('Chapel Green', MP, V.ends); }
  }
  // stations: keep each platform and station yard clear; Golden Hollow gets a little hamlet and a lane to Emberwell
  for (const T of TRACKS) for (const h of T.halts) {
    const q = T.path.at(h.s);
    h.x = q.x; h.z = q.z;
    if (h.noStation) continue;
    const len = (h.L ?? 110) + 10, p = {};
    for (let u = -len / 2; u <= len / 2; u += 6) {
      T.path.at(h.s + u, p);
      const nx = -p.tz * h.side, nz = p.tx * h.side;
      occupy(p.x + nx * 7, p.z + nz * 7, 6);
      if (h.big) occupy(p.x + nx * 18, p.z + nz * 18, 8);
    }
    if (h.house) for (let u = -len / 2; u <= len / 2; u += 6) { T.path.at(h.s + u, p); const nx = -p.tz * h.side, nz = p.tx * h.side; occupy(p.x + nx * 16, p.z + nz * 16, 7); }
    const nx = -q.tz * h.side, nz = q.tx * h.side, yo = h.W ? 1.75 + h.W / 2 : h.big ? 21 : 13;
    h.yard = { x: q.x + nx * yo, z: q.z + nz * yo };
    // (a station with its house behind the platform: a forecourt in front of the house, where the road comes in)
    if (h.house) { h.fore = { x: q.x + nx * 27, z: q.z + nz * 27 }; occupy(h.fore.x, h.fore.z, 9); dirtCircles.push({ ...h.fore, r: 11, s: 0.9 }); }
    if (!h.W) dirtCircles.push({ ...h.yard, r: h.big ? 12 : 7, s: 0.8 });
  }
  {
    const h = TRACK.halts.find((o) => o.name === STATION.name), Y = h.yard;
    layout.station = { ...STATION, yard: Y };
    // a lane from the station yard to Emberwell
    road([[Y.x, Y.z + 8], [Y.x + 40, Y.z + 40], [MH.x - 30, MH.z - 10], [MH.x - 14, MH.z]], 2.4);
    // a ring of homes north-west of the station
    const HC = { x: Y.x - 40, z: Y.z + 55 };
    layout.sonpur = HC;
    dirtCircles.push({ x: HC.x, z: HC.z, r: 11, s: 0.9 });
    occupy(HC.x, HC.z, 8);
    road([[Y.x, Y.z + 8], [HC.x + 8, HC.z - 6]], 2.0);
    { const V = villageLanes(HC, Math.atan2(HC.x + 8 - Y.x, HC.z - 6 - Y.z - 8), { main: 34, cross: 24, type: () => (R() < 0.5 ? 'round' : 'rect') }); walkFor('Golden Hollow', HC, V.ends, [Y.x, Y.z + 8]); }
  }
  // the home village's station: a road up from the west road to its forecourt, and folk walking out to it
  {
    const h = TRACK.halts.find((o) => o.home), F = h.fore;
    const j = [F.x, -80 + ((F.x + 130) / 70) * 16]; // (where it meets the west road, between [-130,-80] and [-60,-64])
    road([[F.x, F.z], [F.x + 1, (F.z + j[1]) / 2], j], 2.6);
    layout.vstation = { ...F, h };
    layout.villageWalks.push({ name: 'the station', pts: [[SQUARE.x - 6, SQUARE.z - 8], [roadX(-62) - 3, -62], [-60, -64], j, [F.x, F.z]], x: F.x, z: F.z });
  }
  // the new halts by the old villages: a lane from each one's yard to the village (or to the road that serves it)
  {
    const halts = TRACKS.flatMap((T) => T.halts).filter((h) => h.villages && h.yard);
    for (const h of halts) {
      const Y = h.yard;
      // the nearest point of an existing lane, off toward each village, and on to it
      for (const v of h.villages) {
        const dx = v.x - Y.x, dz = v.z - Y.z, d = Math.hypot(dx, dz);
        // in at the end of the village's lane nearest the halt (not through anyone's house)
        const w = layout.villageWalks.find((o) => Math.hypot(o.x - v.x, o.z - v.z) < 30);
        const ends = w ? w.pts.filter((p, i) => i !== 1) : [];
        const end = ends.length ? ends.reduce((b, e) => (Math.hypot(e[0] - Y.x, e[1] - Y.z) < Math.hypot(b[0] - Y.x, b[1] - Y.z) ? e : b)) : [v.x - (dx / d) * 14, v.z - (dz / d) * 14];
        // a village across the line: along the platform and over the line beyond its end, not through it
        const T = TRACKS.find((U) => U.halts.includes(h)), q = T.path.at(h.s), nx = -q.tz * h.side, nz = q.tx * h.side;
        const pre = [];
        if ((v.x - q.x) * nx + (v.z - q.z) * nz < 0) {
          const sg = (v.x - q.x) * q.tx + (v.z - q.z) * q.tz >= 0 ? 1 : -1, e = T.path.at(h.s + sg * ((h.L ?? 100) / 2 + 28));
          const ex = -e.tz * h.side, ez = e.tx * h.side;
          pre.push([e.x + ex * 13, e.z + ez * 13], [e.x - ex * 16, e.z - ez * 16]);
        }
        const from = pre.length ? pre[pre.length - 1] : [Y.x, Y.z];
        const mid = [(from[0] + end[0]) / 2 + (dz / d) * 6, (from[1] + end[1]) / 2 - (dx / d) * 6];
        road([[Y.x, Y.z], ...pre, mid, end], 2.2);
        (v.stationWalk ??= []).push([Y.x, Y.z]);
      }
      dirtCircles.push({ ...Y, r: 9, s: 0.85 });
    }
  }
  // the two new villages: Wheatfield, a Punjabi farming village of brick and flat-roofed houses with haystacks
  // and cattle; Whitesands, a Kutchi village of round thatched huts and a few sandstone houses. Each has a lane
  // to its station on the ring and a country road in to the nearest village.
  // where a road comes into a village laid out in lanes: the end of the lane nearest the way it comes from; and a
  // route through a list of points and villages (each village: in at one lane end, through the square, out at
  // the lane end nearest the next place)
  const gate = (v, p) => (v.ends?.length ? v.ends.reduce((b, e) => (Math.hypot(e[0] - p[0], e[1] - p[1]) < Math.hypot(b[0] - p[0], b[1] - p[1]) ? e : b)) : [v.x, v.z]);
  const trail = (items) => {
    const out = [], isV = (o) => !Array.isArray(o);
    items.forEach((it, i) => {
      if (!isV(it)) { out.push(it); return; }
      const prev = out[out.length - 1], nx = items[i + 1], np = nx ? (isV(nx) ? [nx.x, nx.z] : nx) : null;
      if (prev) out.push(gate(it, prev));
      out.push([it.x, it.z]);
      if (np) out.push(gate(it, np));
    });
    return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.5);
  };
  layout.newVillages = [];
  for (const v of NEWV) {
    dirtCircles.push({ x: v.x, z: v.z, r: v.big ? 17 : 13, s: 0.95 });
    occupy(v.x, v.z, v.big ? 14 : 10);
    const kutch = v.style === 'kutch';
    // the main lane: along the outer road for the villages on it (it runs round the arc right through them),
    // otherwise out toward the station
    const h = TRACKS.flatMap((T) => T.halts).find((o) => o.village === v);
    const ang = v.outer ? Math.atan2(-Math.sin(v.th), Math.cos(v.th)) : h?.yard ? Math.atan2(h.yard.x - v.x, h.yard.z - v.z) : Math.atan2(-v.x, -v.z);
    const TYPES = { kutch: () => (R() < 0.75 ? 'round' : 'raj'), bengal: () => (R() < 0.8 ? 'bengal' : 'rect'), pahadi: () => 'pahadi', bihar: () => (R() < 0.6 ? 'rect' : 'maha'), raj: () => (R() < 0.75 ? 'raj' : 'rect') };
    // the big villages: longer lanes, a second row of houses behind the first, a temple and shops on the square
    if (v.big) {
      const ta = ang + Math.PI / 2 + 0.6, td = 21;
      v.temple = { x: v.x + Math.sin(ta) * td, z: v.z + Math.cos(ta) * td };
      v.temple.rot = Math.atan2(v.x - v.temple.x, v.z - v.temple.z);
      occupy(v.temple.x, v.temple.z, 7);
      dirtCircles.push({ x: v.temple.x, z: v.temple.z, r: 7.5, s: 0.9 });
      colliders.push({ kind: 'b', x: v.temple.x, z: v.temple.z, rot: v.temple.rot, hw: 1.65, hd: 1.65 });
      const base = heightAt(v.temple.x, v.temple.z);
      v.temple.y = base;
      for (const [hw, top] of [[3.5, 0.25], [3.1, 0.5], [2.7, 0.75]]) surfaces.push({ kind: 'b', x: v.temple.x, z: v.temple.z, rot: v.temple.rot, hw, hd: hw, top: base + top });
    }
    const V = villageLanes(v, ang, { main: v.big ? 96 : 50, cross: v.big ? 74 : 40, gap: v.big ? 11.5 : 12.5, rows: v.big ? [8.6, 21.5] : undefined, block: v.temple ? [{ ...v.temple, r: 6 }] : [], type: TYPES[v.style] ?? (() => (R() < 0.55 ? 'rect' : 'raj')), onHouse: (hh) => { if (hh.type === 'raj') { hh.blue = !kutch && v.style !== 'raj' && R() < 0.25; hh.storeys = R() < (v.big ? 0.45 : 0.3) ? 2 : 1; } } });
    const homes = V.homes;
    v.ends = V.ends;
    // haystacks and cattle round Wheatfield's edge; Whitesands keeps goats and a camel (see hamlet.js)
    for (let i = 0; i < (kutch ? 2 : v.big ? 12 : 6); i++) {
      const a = R() * Math.PI * 2, d = (v.big ? 75 : 40) + R() * 14, x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
      if (!isFree(x, z, 2.5)) continue;
      layout.haystacks.push({ x, z, s: 0.9 + R() * 0.3 }); occupy(x, z, 2.5);
    }
    if (!kutch) for (let i = 0; i < (v.big ? 10 : 4); i++) { const a = R() * Math.PI * 2, d = (v.big ? 82 : 46) + R() * 12; layout.cows.push({ x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, rot: R() * 6.28, color: R() < 0.6 ? '#ece6da' : '#b98e64', phase: R() * 10 }); }
    // the lane out to the station, from the end of the village lane nearest it
    if (h && h.yard) { const g = gate(v, [h.yard.x, h.yard.z]); road([g, [(g[0] + h.yard.x) / 2, (g[1] + h.yard.z) / 2], [h.yard.x, h.yard.z]], 2.4); }
    walkFor(v.name, v, V.ends, h?.yard ? [h.yard.x, h.yard.z] : null);
    layout.newVillages.push({ ...v, homes });
  }
  // country roads in from the nearest villages
  {
    const K = NEWV[0], RN = NEWV[1];
    const kRoad = trail([[TV.x + 16, TV.z + 10], [(TV.x + K.x) / 2 + 40, (TV.z + K.z) / 2 + 30], K]);
    const rRoad = trail([[MH.x - 10, MH.z - 16], [MH.x - 120, (MH.z + RN.z) / 2], RN]);
    road(kRoad, 2.4); road(rRoad, 2.4);
    // out to the new country: from Chapel Green down to Greenleaf, along past Riverbend to Stonecroft, and in to
    // the ring's Chapel Road station
    const OV = NEWV.filter((v) => v.outer), mr = RING.halts.find((h) => h.name === 'Chapel Road');
    // (round the arc, the road runs in along each village's main lane and out of the far end)
    const oItems = [[MP.x - 10, MP.z + 18], [(MP.x + OV[0].x) / 2 - 40, (MP.z + OV[0].z) / 2 + 10], OV[0]];
    for (let th = OV[0].th + 0.05; th < OV[2].th - 0.02; th += 0.05) {
      if (Math.abs(th - OV[1].th) < 0.035) { if (!oItems.includes(OV[1])) oItems.push(OV[1]); continue; }
      if (Math.abs(th - OV[0].th) < 0.035 || Math.abs(th - OV[2].th) < 0.035) continue;
      const r = OUTER_R(th) - 112 + 6 * Math.sin(th * 23); oItems.push([Math.cos(th) * r, Math.sin(th) * r]);
    }
    if (!oItems.includes(OV[1])) oItems.splice(oItems.findIndex((p) => Array.isArray(p) && Math.atan2(p[1], p[0]) > OV[1].th), 0, OV[1]);
    oItems.push(OV[2]);
    if (mr?.yard) oItems.push([(OV[2].x + mr.yard.x) / 2, (OV[2].z + mr.yard.z) / 2 - 25], [mr.yard.x, mr.yard.z]);
    const oRoad = trail(oItems);
    road(oRoad, 2.4);
    // and a lane from Riverbend out across the line to a bathing ghat on the little river
    { const N = OV[1], sN = TRIB.path.sOf(N.x, N.z), q = TRIB.path.at(sN), d = Math.hypot(q.x - N.x, q.z - N.z) || 1;
      const ghat = { x: q.x + ((N.x - q.x) / d) * (TRIB.half + 3), z: q.z + ((N.z - q.z) / d) * (TRIB.half + 3) };
      const g = gate(N, [ghat.x, ghat.z]);
      road([g, [(g[0] + ghat.x) / 2, (g[1] + ghat.z) / 2], [ghat.x, ghat.z]], 2.0);
      layout.tribGhat = { ...ghat, rot: Math.atan2(q.x - N.x, q.z - N.z) }; }
    // the canal country: a road out from Lanternfield to Lockgate, then the track along the canal's inner bank,
    // over the causeway to Sunnymead
    const NH = CV.nahar, KH = CV.kheri, bank = (th, off) => { const r = CANAL.Rc(th) + off; return [Math.cos(th) * r, Math.sin(th) * r]; };
    const NHv = NEWV.find((v) => v.name === 'Lockgate'), KHv = NEWV.find((v) => v.name === 'Sunnymead');
    const bankOff = -(CANAL.half + 3.7);
    const cItems = [[NP.x + 16, NP.z + 6], [1190, 130], [1390, 300], [1720, 318], [2050, 312], [NH.x - 40, NH.z + 6], NHv, bank(0.12, -40), bank(0.12, bankOff)];
    for (let th = 0.15; th < 0.5; th += 0.03) cItems.push(bank(th, bankOff));
    cItems.push(bank(0.5, bankOff), bank(0.5, CANAL.half + 8), KHv);
    const cRoad = trail(cItems);
    road(cRoad, 2.4);
    // and the bank track the other way, past the first causeway to the canal's head
    const bRoad = [bank(0.12, bankOff)];
    for (let th = 0.09; th > CANAL.th0 + 0.02; th -= 0.03) bRoad.push(bank(th, bankOff));
    road(bRoad, 2.0);
    road([bank(-0.16, bankOff), bank(-0.16, CANAL.half + 10), bank(-0.16, CANAL.half + 60)], 2.0);
    // two more ways in to the canal country from home: the high road straight east from Bluestone, and a
    // lane out from Wheatfield to Sunnymead
    const mRoad = trail([[RV.x + 16, RV.z + 4], [700, 236], [1050, 268], [1390, 300], [1720, 318], [2050, 312], [NH.x - 40, NH.z + 6], NHv]);
    road(mRoad, 2.6);
    const xRoad = trail([K, [1300, 1010], [1640, 1090], [1960, 1170], [KH.x - 30, KH.z - 4], KHv]);
    road(xRoad, 2.4);
    // the far north road: out of Greenleaf across the outer line, between it and the little river, over the
    // big river on a new bridge, and on east round the outside of the ring to join the Wheatfield road into Sunnymead
    const B4 = BRIDGES[3], DV = OV[0];
    const dRoad = trail([DV, [-735, 1952], [-600, 2004], [-470, 1950], [-330, 1820], [-180, 1700], GRADES[0].to, [B4.aw.x, B4.aw.z], [B4.w.x, B4.w.z], [B4.e.x, B4.e.z], [B4.ae.x, B4.ae.z],
      GRADES[1].to, [300, 1612], [650, 1560], [1000, 1430], [1350, 1240], [1640, 1090], [1960, 1170], [KH.x - 30, KH.z - 4], KHv]);
    road(dRoad, 2.4);
    // the fort road: south off the far north road, over the Greenleaf–Sunnymead line, along the desert's western edge
    // to the foot of Goldcrest's hill, and up the winding road round it to the gate
    const FR = FORT_ROAD.pts, fRoad = [[650, 1560], [700, 1880], [712, 2240], [690, 2600], [FR[0].x - 8, FR[0].z - 30]];
    for (let i = 0; i < FR.length - 2; i += 2) fRoad.push([FR[i].x, FR[i].z]);
    fRoad.push([FR[FR.length - 2].x, FR[FR.length - 2].z]);
    road(fRoad, 2.6);
    // (the hilltop is kept clear for the ruins)
    occupy(FORT.x, FORT.z, FORT.rTop + 4);
    layout.newRoads = { khet: kRoad, rann: rRoad, outer: oRoad, canal: cRoad, canalBank: bRoad, nahar: mRoad, kheri: xRoad, dk: dRoad, fort: fRoad };
    // the Seemant road: out of Whitesands, over the ring line, across the plain and round the arc through the three
    // big villages to Redrock
    {
      const SV = NEWV.filter((v) => v.seem), pol = (th, r) => [Math.cos(th) * r, Math.sin(th) * r];
      const items = [RN, pol(3.84, ringR(3.84) - 70), pol(3.84, ringR(3.84) + 80), pol(3.87, 2000), pol(3.97, 2450), pol(4.09, SEEM_R(4.09) - 128), SV[0]];
      const B5 = BRIDGES[4];
      let over = false; // (the big river, on its own bridge)
      for (let th = SV[0].th + 0.06; th < SV[2].th - 0.04; th += 0.05) {
        { const [x] = pol(th, SEEM_R(th) - 128);
          if (!over && x > B5.x) { over = true; items.push(GRADES[2].to, [B5.aw.x, B5.aw.z], [B5.w.x, B5.w.z], [B5.e.x, B5.e.z], [B5.ae.x, B5.ae.z], GRADES[3].to); }
          if (Math.abs(x - B5.x) < RIVER_HALF + 165) continue; }
        if (Math.abs(th - SV[1].th) < 0.045) { if (!items.includes(SV[1])) items.push(SV[1]); continue; }
        items.push(pol(th, SEEM_R(th) - 128 + 6 * Math.sin(th * 23)));
      }
      if (!items.includes(SV[1])) items.splice(items.findIndex((p) => Array.isArray(p) && Math.atan2(p[1], p[0]) + (p[1] < 0 ? Math.PI * 2 : 0) > SV[1].th && Math.hypot(p[0], p[1]) > 2500), 0, SV[1]);
      items.push(SV[2]);
      const sRoad = trail(items);
      road(sRoad, 2.6);
      layout.newRoads.seem = sRoad;
    // lanes from the Seemant line's two canal-country stations: over the causeway to Lockgate, and in to Sunnymead
    for (const h of TRACK8.halts.filter((o) => o.canalStop !== undefined && o.yard)) {
      if (h.canalStop < 0.3) road([[h.yard.x, h.yard.z], bank(0.12, CANAL.half + 10), bank(0.12, bankOff)], 2.4);
      else road(trail([[h.yard.x, h.yard.z], [(h.yard.x + KH.x) / 2, (h.yard.z + KH.z) / 2], KHv]), 2.4);
    }
      // a lane out of the far side of Redrock, and between the villages' back lanes, carts and cattle
    }
    // Farm tracks out across the canal plain: off the bank track inward between the fields, where the farmers
    // walk and cycle out to their plots and the carts go; and a track along the canal's outer bank from the
    // Lockgate causeway past the Seemant line's station toward Sunnymead Road
    {
      const pol = (th, r) => [Math.cos(th) * r, Math.sin(th) * r];
      const clearTrack = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4); for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; if (fieldType(x, z) || (i > 0 && !isFree(x, z, 1.5) && laneDist(x, z) > 3) || trackDist(x, z) < 8) return false; } } return true; };
      const farm = [];
      for (const th of [-0.06, 0.03, 0.07, 0.2, 0.27, 0.34, 0.41]) {
        if (farm.length >= 4) break;
        for (const dth of [0, 0.008, -0.008, 0.016, -0.016]) {
          const t = th + dth, Rb = CANAL.Rc(t) + bankOff, pts = [pol(t, Rb), pol(t + 0.004, Rb - 70), pol(t - 0.003, Rb - 150), pol(t + 0.006, Rb - 230)];
          if (farm.some((f) => Math.abs(f.th - t) < 0.045) || !clearTrack(pts)) continue;
          road(pts, 2.0); farm.push({ th: t, pts }); break;
        }
      }
      const ob = [];
      for (let th = 0.135; th <= 0.4; th += 0.025) ob.push(bank(th, CANAL.half + 4.2));
      road([bank(0.12, CANAL.half + 10), ...ob], 2.0);
      layout.newRoads.farm = farm.map((f) => f.pts);
      layout.newRoads.canalOuter = [bank(0.12, CANAL.half + 10), ...ob];
    }
    // the jungle road: out from the canal's head round the outside of the ring line, along the edge of the
    // forest (far enough off it to walk in peace) — the way the woodcutters and herders take, and a lookout
    // over the valley the viaduct crosses
    {
      const pol = (th, r) => [Math.cos(th) * r, Math.sin(th) * r];
      const jr = [bank(-0.16, CANAL.half + 60), pol(-0.22, 2200), pol(-0.27, 1900)];
      for (let th = -0.31; th >= -1.1; th -= 0.025) jr.push(pol(th, ringR(th) + 52 + 8 * Math.sin(th * 37)));
      road(jr, 2.2);
      layout.newRoads.jungle = jr;
    }
    // a little shrine between Lockgate and the canal, under a big shade tree, beside the bank track
    for (let k = 0; k < 80 && !layout.naharShrine; k++) {
      const th = 0.085 + (k % 8) * 0.008, r = CANAL.Rc(th) - 26 - Math.floor(k / 8) * 4;
      const x = Math.cos(th) * r, z = Math.sin(th) * r;
      if (!isFree(x, z, 9) || laneDist(x, z) < 6.5 || canalDist(x, z) < CANAL.half + 12 || fieldType(x, z)) continue;
      const rot = Math.atan2(NH.x - x, NH.z - z) + Math.PI; // its door looks out over the canal, its back to the village
      layout.naharShrine = { x, z, rot, tree: { x: x - Math.sin(rot) * 9 + Math.cos(rot) * 6, z: z - Math.cos(rot) * 9 - Math.sin(rot) * 6 } };
      occupy(x, z, 7);
      colliders.push({ kind: 'b', x, z, rot, hw: 2.9, hd: 2.9 });
      colliders.push({ kind: 'c', ...layout.naharShrine.tree, r: 0.9 });
    }
    // and cattle out on the plain: cows, and dark buffaloes, grazing round both villages
    for (const V of [NH, KH]) for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4, d = 52 + (i % 3) * 9, x = V.x + Math.cos(a) * d, z = V.z + Math.sin(a) * d;
      if (!isFree(x, z, 2) || laneDist(x, z) < 3 || canalDist(x, z) < CANAL.half + 8) continue;
      layout.cows.push({ x, z, rot: a + 1.6, color: ['#ece6da', '#b98e64', '#2a2624', '#f2ede4', '#3a302a', '#8a6a4a', '#2a2624'][i], phase: i * 1.7 });
    }
  }
  // Police stations (thanas): one by the main village, one at Lanternfield, one at Lockgate. Each is a walled
  // compound on clear, level ground beside a road: the thana building at the back, a yard in front with the
  // police jeep and the flag, a gate onto a short drive to the road.
  layout.police = [];
  {
    const sites = [
      { name: 'Marigold', near: { x: roadX(205) + 30, z: 205 }, d0: 0, d1: 70 },
      { name: 'Lanternfield', near: { x: NP.x + 20, z: NP.z + 70 }, d0: 0, d1: 80 },
      { name: 'Lockgate', near: { x: CV.nahar.x - 110, z: CV.nahar.z + 40 }, d0: 0, d1: 90 },
    ];
    const flatEnough = (x, z) => { let lo = 1e9, hi = -1e9; for (let a = 0; a < 8; a++) { const h = heightAt(x + Math.cos(a) * 10, z + Math.sin(a) * 10); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo < 2.2; };
    for (const S of sites) {
      let best = null;
      for (let d = S.d0; d <= S.d1 && !best; d += 5) for (let a = 0; a < Math.PI * 2 && !best; a += 0.4) {
        const x = S.near.x + Math.cos(a) * d, z = S.near.z + Math.sin(a) * d;
        if (!isFree(x, z, 11) || fieldType(x, z) || trackDist(x, z) < 26 || riverDist(x, z) < RIVER_HALF + 16 || canalDist(x, z) < CANAL.half + 16 || laneDist(x, z) < 11 || laneDist(x, z) > 32 || !flatEnough(x, z)) continue;
        // face the nearest road
        let rp = null, rd = 1e9;
        for (const L of lanes) { const dx = L.bx - L.ax, dz = L.bz - L.az, l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - L.ax) * dx + (z - L.az) * dz) / l2)); const px = L.ax + dx * t, pz = L.az + dz * t, dd = Math.hypot(px - x, pz - z); if (dd < rd) { rd = dd; rp = { x: px, z: pz }; } }
        best = { ...S, x, z, rot: Math.atan2(rp.x - x, rp.z - z), road: rp };
      }
      if (!best) continue;
      const B = best;
      occupy(B.x, B.z, 12);
      dirtCircles.push({ x: B.x, z: B.z, r: 10, s: 0.95 });
      // the building at the back of the compound, and the compound wall with a gap for the gate at the front
      colliders.push({ kind: 'b', ...rotPt(B, 0, -3.2), rot: B.rot, hw: 5.2, hd: 3.4 });
      colliders.push({ kind: 'b', ...rotPt(B, 0, -8), rot: B.rot, hw: 9, hd: 0.2 });
      for (const sx of [-1, 1]) {
        colliders.push({ kind: 'b', ...rotPt(B, sx * 9, 0), rot: B.rot, hw: 0.2, hd: 8 });
        colliders.push({ kind: 'b', ...rotPt(B, sx * 5.75, 8), rot: B.rot, hw: 3.25, hd: 0.2 });
      }
      colliders.push({ kind: 'c', ...rotPt(B, -6, 5.5), r: 0.12 }); // the flagpole
      B.jeep = { ...rotPt(B, 5.2, 3.6), rot: B.rot + Math.PI / 2 };
      // a drive from the gate to the road
      const gate = rotPt(B, 0, 8.5);
      addLane(gate.x, gate.z, B.road.x, B.road.z, 2.0);
      layout.police.push(B);
    }
  }
  // bus stops: a shelter beside the road at each village
  layout.busStops = [];
  {
    const stops = [
      ['Marigold', roadX(70), 70, 0], ['Little Marigold', -196, 168, 0.75], ['Bluestone', 267, 166, Math.PI / 2],
      ['Lotus Pond', 246, -292, Math.PI / 2], ['Palm Grove', 240, 463, 1.37], ['Emberwell', -653, -82, 1.36],
      ['Pinehill', roadX(warpR(525)), warpR(525), 0], ['Lanternfield', 938, -9, 1.98], ['Chapel Green', -460, 913, -1.4], ['Bamboo Hill', 358, -710, 0],
      ['Lockgate', CV.nahar.x - 70, 298.7, 1.616], ['Sunnymead', 2190, 1218, 1.365],
    ];
    for (const [en, x0, z0, dir] of stops) {
      // dir: the road's heading (0 = along +z); try either side of it for a free spot
      const nx = Math.cos(dir), nz = -Math.sin(dir);
      for (const side of [1, -1, 1.4, -1.4]) {
        const x = x0 + nx * 4.2 * side, z = z0 + nz * 4.2 * side;
        if (!isFree(x, z, 2.2)) continue;
        const rot = Math.atan2(x0 - x, z0 - z); // the shelter faces the road
        layout.busStops.push({ en, x, z, rot, road: { x: x0, z: z0 } });
        occupy(x, z, 2.6);
        colliders.push({ kind: 'b', ...rotPt({ x, z, rot }, 0, -0.8), rot, hw: 1.4, hd: 0.12 });
        break;
      }
    }
  }
  // The airstrip and the helipad: out in the open country, well away from every village, the mela, the shrine
  // and the wild places — a long flat grass strip with a little hangar, the plane and the helicopter, and a
  // dirt track in from the nearest road. Every metre of the strip (and a margin either side) must be clear of
  // fields, lanes, the river and the railway.
  {
    const towns = [SQUARE, NV, RV, BV, TV, MH, NE, PG, NP, MP, EH, STATION, HILLTOP, PEAK, layout.sonpur, layout.mela, layout.build, layout.pasture, ...(layout.newVillages ?? [])].filter(Boolean);
    const wilds = [WILD.tiger, WILD.wolf, WILD.elephant, ...WILD.leopards, JUNGLE_HOMES.lions, JUNGLE_HOMES.hyenas, JUNGLE_HOMES.buffalo, JUNGLE_HOMES.monkeys, JUNGLE_HOMES.rhinos];
    const lonely = (x, z) => {
      let m = Infinity;
      for (const t of towns) m = Math.min(m, Math.hypot(x - t.x, z - t.z));
      if (m < 260) return -1;
      for (const w of wilds) if (Math.hypot(x - w.x, z - w.z) < (w.area ?? w.r) + 160) return -1;
      if (jungleMask(x, z) > 0 || dipMask(x, z) > 0.05) return -1;
      return m;
    };
    {
      const L = 230, HW = 9;
      let best = null, bs = 1e9;
      // a memo of 5 m cells: is this bit of ground usable?
      const memo = new Map();
      const ok = (x, z) => {
        const k = Math.round(x / 5) * 4096 + Math.round(z / 5);
        let v = memo.get(k);
        if (v === undefined) {
          const X = Math.round(x / 5) * 5, Z = Math.round(z / 5) * 5;
          v = !fieldType(X, Z) && Math.abs(X - roadX(Z)) > 10 && riverDist(X, Z) > RIVER_HALF + 10 && trackDist(X, Z) > 12 && laneDist(X, Z) > 3 && isFree(X, Z, 3);
          memo.set(k, v);
        }
        return v;
      };
      for (let cz = -1400; cz <= 1400; cz += 36) for (let cx = -1400; cx <= 1400; cx += 36) {
        const r = Math.hypot(cx, cz);
        if (r < 420 || r > 1350) continue;
        const dn = lonely(cx, cz);
        if (dn < 0) continue;
        for (let ai = 0; ai < 12; ai++) {
          const rot = (ai / 12) * Math.PI;
          const fx = Math.sin(rot), fz = Math.cos(rot), sx = Math.cos(rot), sz = -Math.sin(rot);
          // a quick look first: five heights down the middle; if those already differ too much, move on
          { let l = 1e9, h = -1e9; for (let t = -L / 2; t <= L / 2; t += L / 4) { const y = heightAt(cx + fx * t, cz + fz * t); l = Math.min(l, y); h = Math.max(h, y); } if (h - l > 5) continue; }
          let good = true, lo = 1e9, hi = -1e9, sum = 0, n = 0;
          for (let t = -L / 2; t <= L / 2 && good; t += 20) if (!ok(cx + fx * t, cz + fz * t)) good = false; // cheap reject
          for (let t = -L / 2; t <= L / 2 && good; t += 10) for (const w of [-HW, 0, HW]) {
            const x = cx + fx * t + sx * w, z = cz + fz * t + sz * w;
            if (!ok(x, z)) { good = false; break; }
            const h = heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h; n++;
          }
          if (!good || hi - lo > 5) continue;
          // flat ground first; then not too remote (a few hundred metres from the nearest village), and near a road
          const sc = (hi - lo) * 40 + Math.abs(dn - 330) * 0.3 + Math.min(400, laneDist(cx, cz)) * 0.6;
          if (sc < bs) { bs = sc; best = { x: cx, z: cz, rot, len: L, hw: HW, y: sum / n, flat: hi - lo }; }
        }
      }
      if (best) {
        layout.airstrip = best;
        const fx = Math.sin(best.rot), fz = Math.cos(best.rot);
        for (let t = -L / 2; t <= L / 2; t += 8) occupy(best.x + fx * t, best.z + fz * t, HW + 4);
        // a worn earth strip down the middle, where the wheels run
        for (let t = -L / 2; t <= L / 2; t += 5) dirtCircles.push({ x: best.x + fx * t, z: best.z + fz * t, r: 4.2, s: 0.55 });
        // the hangar beside the near end, its open front toward the strip
        // pick a side and spot near the near end where the shed sits on open ground, not in a crop
        let hs = -1, ht = 24;
        const ts = []; for (let t = 20; t <= L - 20; t += 8) ts.push(t); ts.sort((p, q) => Math.min(p, L - p) - Math.min(q, L - q)); // nearest an end first
        search: for (const t of ts) for (const side of [-1, 1]) {
          const c = rotPt(best, side * (HW + 11), -L / 2 + t);
          let okH = true;
          for (let a = 0; a < 10 && okH; a++) for (const d of [0, 5, 10]) {
            const x = c.x + Math.cos(a * 0.628) * d, z = c.z + Math.sin(a * 0.628) * d;
            if (fieldType(x, z) || trackDist(x, z) < 8 || laneDist(x, z) < 2 || riverDist(x, z) < RIVER_HALF + 4 || Math.abs(x - roadX(z)) < 6) { okH = false; break; }
          }
          if (okH) { hs = side; ht = t; break search; }
        }
        const hg = rotPt(best, hs * (HW + 11), -L / 2 + ht);
        layout.airstrip.hangar = { ...hg, rot: best.rot - hs * Math.PI / 2 };
        layout.airstrip.home = ht > L / 2 ? 1 : -1; // the plane parks at the end nearest the hangar
        occupy(hg.x, hg.z, 11);
        dirtCircles.push({ x: hg.x, z: hg.z, r: 9, s: 0.75 });
        for (let t = 0; t < 12; t += 3) dirtCircles.push({ ...rotPt(best, hs * (HW + 11 - 4 - t), -L / 2 + ht), r: 3.5, s: 0.6 });
        // walls of the hangar: back and both sides (front open)
        const H = layout.airstrip.hangar, hx = 7.5, hz = 6;
        for (const [lx, lz, hw, hd] of [[0, -hz, hx, 0.25], [-hx, 0, 0.25, hz], [hx, 0, 0.25, hz]]) {
          const q = rotPt(H, lx, lz);
          colliders.push({ kind: 'b', x: q.x, z: q.z, rot: H.rot, hw, hd, height: heightAt(q.x, q.z) + 5.5 });
        }
        // the helipad: across the strip from the hangar, near the end where the plane parks
        {
          const end = layout.airstrip.home, side = -hs;
          let pad = null;
          for (const along of [L / 2 - 30, L / 2 - 50, L / 2 - 70, L / 2 - 14]) for (const out of [HW + 13, HW + 18, HW + 24]) {
            const q = rotPt(best, side * out, end * along);
            if (fieldType(q.x, q.z) || !isFree(q.x, q.z, 8) || laneDist(q.x, q.z) < 9 || riverDist(q.x, q.z) < RIVER_HALF + 10) continue;
            pad = q; break;
          }
          if (!pad) pad = rotPt(best, side * (HW + 13), end * (L / 2 - 30));
          layout.airstrip.pad = { ...pad, rot: best.rot };
          occupy(pad.x, pad.z, 9);
          surfaces.push({ kind: 'c', x: pad.x, z: pad.z, r: 7.1, top: heightAt(pad.x, pad.z) + 0.15 });
        }
        // the windsock at the far end
        layout.airstrip.sock = rotPt(best, HW + 4, -layout.airstrip.home * (L / 2 - 20));
        colliders.push({ kind: 'c', ...layout.airstrip.sock, r: 0.15, height: heightAt(layout.airstrip.sock.x, layout.airstrip.sock.z) + 7 });
        // a dirt track in from the nearest road or lane that can be reached in a straight line (no river or
        // railway in the way)
        {
          const from = rotPt(H, 0, 12);
          let pick = null, pd = Infinity;
          for (const ln of lanes.slice()) {
            const dx = ln.bx - ln.ax, dz = ln.bz - ln.az, l2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((from.x - ln.ax) * dx + (from.z - ln.az) * dz) / l2));
            const q = { x: ln.ax + dx * t, z: ln.az + dz * t }, d = Math.hypot(q.x - from.x, q.z - from.z);
            if (d >= pd || d > 900) continue;
            let clearPath = true;
            for (let k = 1; k < d / 6; k++) { const f = (k * 6) / d, x = from.x + (q.x - from.x) * f, z = from.z + (q.z - from.z) * f; if (riverDist(x, z) < RIVER_HALF + 3 || trackDist(x, z) < 6 || jungleMask(x, z) > 0) { clearPath = false; break; } }
            if (clearPath) { pd = d; pick = q; }
          }
          if (pick) { road([[pick.x, pick.z], [from.x, from.z]], 2.4); layout.airstrip.track = { from, to: pick }; }
        }
      }
    }
  }
  // a small general shop (kirana) or two in each of the other villages: on open ground near the village's middle,
  // the counter facing in toward it
  layout.shops = [];
  {
    const vil = [[CV.nahar, 3, 'Lockgate', 12], [CV.kheri, 2, 'Sunnymead', 12], [RV, 2, 'Bluestone', 34], [BV, 1, 'Lotus Pond'], [TV, 2, 'Palm Grove'], [MH, 1, 'Emberwell'], [NE, 1, 'Bamboo Hill'], [PG, 1, 'Pinehill'], [NP, 2, 'Lanternfield'], [MP, 1, 'Chapel Green'], [NV, 1, 'Little Marigold'], [EH, 1, 'Farbank'], ...(layout.newVillages ?? []).map((v) => [v, v.big ? 4 : v.outer ? 1 : 2, v.name, v.big ? 15 : 10])];
    for (const [v, n, name, r0 = 10] of vil) {
      if (!v) continue;
      let placed = 0;
      for (let k = 0; k < 220 && placed < n; k++) {
        const a = k * 2.399 + (v.x * 0.01), d = r0 + (k % 16) * 2.4;
        const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
        if (fieldType(x, z) || riverDist(x, z) < RIVER_HALF + 4 || trackDist(x, z) < 8 || laneDist(x, z) < 2.2 || !isFree(x, z, 3.6)) continue;
        // not on a slope
        let lo = 1e9, hi = -1e9; for (const [ox, oz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) { const h = heightAt(x + ox, z + oz); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (hi - lo > 1.5) continue;
        const rot = Math.atan2(v.x - x, v.z - z); // the open front faces the middle of the village
        layout.shops.push({ x, z, rot, village: name, i: placed });
        occupy(x, z, 4);
        // the back and sides of the shed are solid; the front is the counter
        for (const [lx, lz, hw, hd] of [[0, -1.3, 1.7, 0.12], [-1.7, 0, 0.12, 1.3], [1.7, 0, 0.12, 1.3], [0, 1.05, 1.6, 0.35]]) {
          const q = rotPt({ x, z, rot }, lx, lz);
          colliders.push({ kind: 'b', x: q.x, z: q.z, rot, hw, hd });
        }
        placed++;
      }
    }
  }
  // the haat: stalls in two rows facing each other across a lane, the lane running on to Golden Hollow and Chapel Green
  // stations; charpais and a big shade tree at one end, a village walk through it
  {
    const Sy = TRACK.halts.find((h) => h.big)?.yard, My = TRACK3.halts.find((h) => h.name === 'Chapel Green')?.yard;
    if (Sy && My) {
      const ang = Math.atan2(My.x - Sy.x, My.z - Sy.z), dx = Math.sin(ang), dz = Math.cos(ang), H = HAAT;
      const at = (u, v) => [H.x + dx * u + dz * v, H.z + dz * u - dx * v];
      dirtCircles.push({ x: H.x, z: H.z, r: 30, s: 1 }, { ...(([x, z]) => ({ x, z }))(at(-22, 0)), r: 18, s: 0.9 }, { ...(([x, z]) => ({ x, z }))(at(22, 0)), r: 18, s: 0.9 });
      layout.haat = { x: H.x, z: H.z, ang };
      for (let k = -3; k <= 3; k++) for (const sd of [-1, 1]) {
        const [x, z] = at(k * 7.2, sd * 6.6), rot = Math.atan2(-dz * sd, dx * sd); // (open front toward the lane)
        if (!isFree(x, z, 3)) continue;
        layout.shops.push({ x, z, rot, village: 'Market', i: k + 3 + (sd > 0 ? 7 : 0) });
        occupy(x, z, 3.6);
        for (const [lx, lz, hw, hd] of [[0, -1.3, 1.7, 0.12], [-1.7, 0, 0.12, 1.3], [1.7, 0, 0.12, 1.3], [0, 1.05, 1.6, 0.35]]) {
          const q = rotPt({ x, z, rot }, lx, lz);
          colliders.push({ kind: 'b', x: q.x, z: q.z, rot, hw, hd });
        }
      }
      for (const [u, v] of [[30, 9], [33, -8]]) { const [x, z] = at(u, v); layout.charpais.push({ x, z, rot: ang + 0.4 }); occupy(x, z, 1.4); }
      { const [x, z] = at(-32, 10); layout.trees.push({ x, z, s: 1.6, rot: 0.3, v: 1 }); occupy(x, z, 3); colliders.push({ kind: 'c', x, z, r: 0.6 }); }
      const e0 = at(-34, 0), e1 = at(34, 0);
      road([[Sy.x, Sy.z + 8], [(Sy.x + e0[0]) / 2 - 30, (Sy.z + e0[1]) / 2], e0, [H.x, H.z], e1, [(My.x + e1[0]) / 2 + 20, (My.z + e1[1]) / 2 - 30], [My.x, My.z]], 2.6);
      layout.newRoads.haat = [[Sy.x, Sy.z + 8], [(Sy.x + e0[0]) / 2 - 30, (Sy.z + e0[1]) / 2], e0, [H.x, H.z], e1, [(My.x + e1[0]) / 2 + 20, (My.z + e1[1]) / 2 - 30], [My.x, My.z]];
      layout.villageWalks.push({ name: 'Market', pts: [e0, [H.x, H.z], e1], x: H.x, z: H.z });
      layout.villageWalks.push({ name: 'Market', pts: [e1, [H.x + dz * 3, H.z - dx * 3], e0], x: H.x, z: H.z });
    }
  }
  // rocky hills: clusters of big weathered boulders and crags on the slopes
  layout.crags = [];
  for (const [cx, cz, cr] of ROCKY) for (let i = 0; i < 26; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * cr;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    const sz = 1.6 + R() * R() * 6.5;
    if (!isFree(x, z, sz * 0.6) || dirtMask(x, z) > 0.1 || riverDist(x, z) < RIVER_HALF + 6) continue;
    layout.crags.push({ x, z, s: sz, rot: R() * 6, v: Math.floor(R() * 3) });
    occupy(x, z, sz * 0.7);
    colliders.push({ kind: 'c', x, z, r: sz * 0.72 });
  }
  for (let i = 0; i < 1100 && layout.crags.length < 520; i++) {
    const a = R() * Math.PI * 2, d = 520 + R() * 1250;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const sz = 1.2 + R() * 3;
    if (!isFree(x, z, sz) || dirtMask(x, z) > 0.1 || riverDist(x, z) < RIVER_HALF + 6) continue;
    layout.crags.push({ x, z, s: sz, rot: R() * 6, v: Math.floor(R() * 3) });
    occupy(x, z, sz * 0.7);
    colliders.push({ kind: 'c', x, z, r: sz * 0.72 });
  }

  // Little Marigold homes ring the square, leaving room for the post office, hospital and the lane in
  { const V = villageLanes(NV, Math.PI / 2, { main: 40, cross: 30, type: () => (R() < 0.5 ? 'round' : 'rect'), block: [...(layout.postOffice ? [{ ...layout.postOffice, r: 7 }] : []), ...(layout.hospital ? [{ ...layout.hospital, r: 8 }] : [])] }); walkFor('Little Marigold', NV, V.ends); }

  // Yard details per house
  for (const h of layout.houses) {
    const at = (f, r) => rotPt(h, r, f);
    if (R() < 0.45 && h.type !== 'noor' && h.type !== 'goan') layout.tulsis.push({ ...at(5.2, (R() - 0.5) * 2), rot: h.rot });
    if (R() < 0.4) layout.charpais.push({ ...at(5.0, 2.5 + R()), rot: h.rot + Math.PI / 2 + (R() - 0.5) * 0.4 });
    if (R() < 0.7) layout.pots.push({ ...at(3.6, -1.6 - R() * 0.6), s: 0.8 + R() * 0.4 });
    if (layout.woodpiles.length < 2 && h.type === 'rect' && h.side < 0) {
      const p = at(2, 5.2);
      if (isFree(p.x, p.z, 1.5)) {
        layout.woodpiles.push({ ...p, rot: h.rot, house: h });
        colliders.push({ kind: 'c', ...p, r: 0.8 });
        occupy(p.x, p.z, 1.5);
      }
    }
    if (R() < 0.35) {
      const p = at(-6, (R() - 0.5) * 4);
      if (isFree(p.x, p.z, 2)) {
        layout.haystacks.push({ ...p, s: 0.8 + R() * 0.4 });
        occupy(p.x, p.z, 2);
        colliders.push({ kind: 'c', x: p.x, z: p.z, r: 1.6 });
      }
    }
  }

  for (const [x, z] of [[-38, -20], [-37, 15], [-39, 35], [17, -40], [16, -60], [-120, 0]]) {
    if (!isFree(x, z, 2.5)) continue;
    layout.haystacks.push({ x, z, s: 1 + R() * 0.3, field: true });
    occupy(x, z, 2.5);
    colliders.push({ kind: 'c', x, z, r: 1.8 });
  }

  for (const [x, z] of [[24, 14], [31, 21], [21, 31], [-32, -28], [-30, 66], [42, -8], [EH.x - 10, EH.z + 26]]) {
    if (!isFree(x, z, 2.5) || dirtMask(x, z) > 0.4) continue;
    layout.cows.push({ x, z, rot: R() * Math.PI * 2, color: R() < 0.6 ? '#ece6da' : '#b98e64', phase: R() * 10 });
    occupy(x, z, 2.5);
    colliders.push({ kind: 'c', x, z, r: 1.1 });
  }

  for (const [x, z] of [[7, 38], [8, -36], [-11, 44]]) {
    if (isFree(x, z, 3)) {
      layout.cart = { x, z, rot: 0.3 + R() };
      occupy(x, z, 3);
      colliders.push({ kind: 'b', x, z, rot: layout.cart.rot, hw: 1.1, hd: 1.4 });
      break;
    }
  }

  for (let i = 0; i < 420; i++) {
    const z = (R() * 2 - 1) * 960;
    const side = R() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (RIVER_HALF - 1 + R() * 4);
    if (Math.abs(z - layout.donkeys.z) < 12 && side < 0) continue;
    if (Math.hypot(x - GHAT.x, z - GHAT.z) < 7 || Math.abs(z - FOOT.z) < 5 || trackDist(x, z) < 8) continue;
    layout.rocks.push({ x, z, s: 0.3 + R() * 0.9, rot: R() * 6.28 });
  }

  const treeOk = (x, z, r) => !fieldType(x, z) && trackDist(x, z) > 8 && dirtMask(x, z) < 0.2 && desertBig(x, z) < 0.25 && isFree(x, z, r);
  for (let z = -1150; z < 1150; z += 6 + R() * 11) {
    const side = R() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (RIVER_HALF + 3 + R() * 9);
    if (Math.hypot(x, z) > 1200 || !treeOk(x, z, 2.5)) continue;
    layout.palms.push({ x, z, s: 0.85 + R() * 0.35, rot: R() * 6.28, v: Math.floor(R() * 3) });
    occupy(x, z, 1.5);
    colliders.push({ kind: 'c', x, z, r: 0.35 });
  }
  for (let i = 0; i < 180 && layout.palms.length < 560; i++) {
    const h = layout.houses[Math.floor(R() * layout.houses.length)];
    const a = R() * Math.PI * 2, d = 7 + R() * 5;
    const x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
    if (!treeOk(x, z, 2) || riverDist(x, z) < RIVER_HALF + 3) continue;
    layout.palms.push({ x, z, s: 0.85 + R() * 0.35, rot: R() * 6.28, v: Math.floor(R() * 3) });
    occupy(x, z, 1.5);
    colliders.push({ kind: 'c', x, z, r: 0.35 });
  }

  // Broadleaf trees — village groves, hillsides and far slopes
  for (let i = 0; i < 600000 && layout.trees.length < 19500; i++) {
    const far = R() < 0.25;
    const rad = far ? PLAY_RADIUS + R() * 600 : Math.sqrt(R()) * PLAY_RADIUS;
    const a = R() * Math.PI * 2;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (rad < 12) continue;
    const grove = noise2(x * 0.02 + 3, z * 0.02 - 7) * 0.5 + 0.5;
    if (R() > grove * 1.4 - 0.15) continue;
    if (riverDist(x, z) < RIVER_HALF + 5 || tribDist(x, z) < TRIB.half + 4 || !treeOk(x, z, far ? 5 : 3.5)) continue;
    const s = 0.85 + R() * 0.6;
    layout.trees.push({ x, z, s, rot: R() * 6.28, v: Math.floor(R() * 3) });
    occupy(x, z, 2.5);
    colliders.push({ kind: 'c', x, z, r: 0.35 * s });
  }
  for (const [dx, dz] of [[-9, -6], [8, -6], [-9, 5]]) { layout.trees.push({ x: NP.kab.x + dx, z: NP.kab.z + dz, s: 1.2, rot: dx, v: 1 }); colliders.push({ kind: 'c', x: NP.kab.x + dx, z: NP.kab.z + dz, r: 0.4 }); }
  for (const [dx, dz] of [[-8, -6.5], [-8, 6.5]]) { layout.trees.push({ x: MP.cem.x + dx, z: MP.cem.z + dz, s: 1.1, rot: dz, v: 2 }); colliders.push({ kind: 'c', x: MP.cem.x + dx, z: MP.cem.z + dz, r: 0.4 }); }
  // a lone tree beside the hilltop shrine
  layout.trees.push({ x: HILLTOP.x - 6, z: HILLTOP.z + 3, s: 1.5, rot: 1, v: 0 });
  colliders.push({ kind: 'c', x: HILLTOP.x - 6, z: HILLTOP.z + 3, r: 0.5 });

  for (let i = 0; i < 300000 && layout.bushes.length < 17500; i++) {
    const x = (R() * 2 - 1) * PLAY_RADIUS, z = (R() * 2 - 1) * PLAY_RADIUS;
    if (Math.hypot(x, z) > PLAY_RADIUS || tribDist(x, z) < TRIB.half + 2.5) continue;
    if (fieldType(x, z) && !isBund(x, z)) continue;
    if (riverDist(x, z) < RIVER_HALF + 2 || trackDist(x, z) < 6 || dirtMask(x, z) > 0.15 || desertBig(x, z) > 0.45 || !isFree(x, z, 1.2)) continue;
    layout.bushes.push({ x, z, s: 0.6 + R() * 0.7, rot: R() * 6.28, v: Math.floor(R() * 3) });
    occupy(x, z, 0.8);
  }
  // the jungle: big old trees close together, thick undergrowth between; the valley meadow stays open
  {
    let nt = 0, nb = 0;
    const J = JUNGLE;
    for (let i = 0; i < 240000 && (nt < 4200 || nb < 6000); i++) {
      const th = J.th0 + R() * (J.th1 - J.th0), r = ringR(th) + J.gap + R() * (J.r1 - ringR(th) - J.gap);
      const x = Math.cos(th) * r, z = Math.sin(th) * r;
      const m = jungleMask(x, z);
      if (R() > m || dipMask(x, z) > 0.2 || riverDist(x, z) < RIVER_HALF + 6 || rapidDist(x, z) < RAPID.half + 5) continue;
      if (nt < 4200 && R() < 0.5) {
        if (!isFree(x, z, 2.3)) continue;
        const s2 = 1.05 + R() * 0.85;
        layout.trees.push({ x, z, s: s2, rot: R() * 6.28, v: Math.floor(R() * 3) });
        occupy(x, z, 2.1);
        colliders.push({ kind: 'c', x, z, r: 0.35 * s2 });
        nt++;
      } else if (nb < 6000) {
        if (!isFree(x, z, 0.9)) continue;
        layout.bushes.push({ x, z, s: 0.8 + R() * 0.9, rot: R() * 6.28, v: Math.floor(R() * 3) });
        occupy(x, z, 0.7);
        nb++;
      }
    }
    // keep the animals' own spots clear of trunks
    void nt;
    // the giants: tall straight trunks on buttress roots, their crowns spread high above everything else; and
    // underneath, ferns and big-leaved plants crowding every gap
    let ng = 0, nf = 0, nl = 0, nb2 = 0;
    const clearings = [{ x: WATERHOLE.x, z: WATERHOLE.z, r: WATERHOLE.r + 55 }];
    const inClearing = (x, z) => clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r);
    for (let i = 0; i < 520000 && (ng < 1300 || nf < 12000 || nl < 5000 || nb2 < 3000); i++) {
      const th = J.th0 + R() * (J.th1 - J.th0), r = ringR(th) + J.gap + R() * (J.r1 - ringR(th) - J.gap);
      const x = Math.cos(th) * r, z = Math.sin(th) * r;
      const m = jungleMask(x, z);
      if (R() > m || dipMask(x, z) > 0.2 || riverDist(x, z) < RIVER_HALF + 5 || rapidDist(x, z) < RAPID.half + (R() < 0.5 ? 1.5 : 4)) continue;
      const open = inClearing(x, z), k = R();
      if (k < 0.08 && ng < 1300 && !open) {
        if (!isFree(x, z, 3.2)) continue;
        const s2 = 0.85 + R() * 0.45;
        layout.jungleGiants.push({ x, z, s: s2, rot: R() * 6.28, v: Math.floor(R() * 3) });
        occupy(x, z, 3);
        colliders.push({ kind: 'c', x, z, r: 0.75 * s2 });
        ng++;
      } else if (k < 0.66 && nf < 12000) {
        if (!isFree(x, z, 0.35)) continue;
        layout.ferns.push({ x, z, s: (open ? 0.6 : 0.8) + R() * 0.7, rot: R() * 6.28, v: Math.floor(R() * 3) });
        nf++;
      } else if (k < 0.88 && nl < 5000 && !open) {
        if (!isFree(x, z, 0.6)) continue;
        layout.bigLeaf.push({ x, z, s: 0.8 + R() * 0.7, rot: R() * 6.28, v: Math.floor(R() * 3) });
        occupy(x, z, 0.5);
        nl++;
      } else if (nb2 < 3000 && !open) {
        if (!isFree(x, z, 0.9)) continue;
        layout.bushes.push({ x, z, s: 0.9 + R() * 1.0, rot: R() * 6.28, v: Math.floor(R() * 3) });
        occupy(x, z, 0.7);
        nb2++;
      }
    }
  }
  // avenues along the line: for a few hundred metres at a stretch, a row of trees down each side of the track
  {
    const R2 = rng(4471);
    for (const T of TRACKS) {
      const q = {};
      for (let s0 = 150 + R2() * 300; s0 < T.L - 300; s0 += 700 + R2() * 500) {
        const len = 200 + R2() * 220, kind = R2(), gap = kind < 0.25 ? 9 : 12;
        for (let s1 = s0; s1 < s0 + len && s1 < T.L; s1 += gap + R2() * 2.5) {
          if (!T.openS(s1) || T.bridgeS(s1)) continue;
          T.path.at(s1, q);
          for (const sd of [-1, 1]) {
            if (R2() < 0.12) continue; // (a gap here and there, as in any real row)
            const off = 12 + R2() * 2.5, x = q.x - q.tz * sd * off, z = q.z + q.tx * sd * off;
            if (trackDist(x, z) < 9 || riverDist(x, z) < RIVER_HALF + 4 || pondDist(x, z) < 3 || dirtMask(x, z) > 0.1 || jungleMask(x, z) > 0) continue;
            if (fieldType(x, z) && !isBund(x, z)) continue;
            if (!isFree(x, z, 2.2)) continue;
            const s = 0.9 + R2() * 0.4;
            if (kind < 0.25) layout.palms.push({ x, z, s: 0.85 + R2() * 0.3, rot: R2() * 6.28, v: Math.floor(R2() * 3) });
            else layout.trees.push({ x, z, s, rot: R2() * 6.28, v: Math.floor(R2() * 3) });
            occupy(x, z, 2);
            colliders.push({ kind: 'c', x, z, r: 0.35 * s });
          }
        }
      }
    }
  }
  // a pond by three of the villages: still water, lotus and reeds, egrets at the edge (see trackponds.js) —
  // chosen last, once every lane, house and tree is in place, so it lies clear of all of them
  {
    const R3 = rng(7171), made = [];
    const nearLane = (x, z, r) => lanes.some((L) => { const dx = L.bx - L.ax, dz = L.bz - L.az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - L.ax) * dx + (z - L.az) * dz) / l2)); return Math.hypot(x - L.ax - dx * t, z - L.az - dz * t) < r + L.w + 3; });
    // (and one by each of the three big villages out on the Seemant line)
    const spots = [{ x: 0, z: 10 }, NV, MH, TV, NE, PG, ...NEWV.filter((v) => v.big)].filter((v) => v && Number.isFinite(v.x));
    for (const V of spots) {
      if (!V.big && made.filter((p) => !p.big).length >= 3) continue;
      for (let k = 0; k < (V.big ? 80 : 40); k++) {
        const a = (k / 40) * Math.PI * 2 * 3 + R3() * 0.3, d = (V.big ? 112 : 70) + (k % 3) * 22 + R3() * 10, x = V.x + Math.cos(a) * d, z = V.z + Math.sin(a) * d, r = (V.big ? 12 : 10) + R3() * 3;
        const g0 = baseHeight(x, z), flat = [[r, 0], [-r, 0], [0, r], [0, -r]].every(([u, v]) => Math.abs(baseHeight(x + u, z + v) - g0) < 2.2);
        if (!flat || riverDist(x, z) < RIVER_HALF + 25 || trackDist(x, z) < 45 || canalDist(x, z) < 30 || (Math.abs(z) < 900 && Math.abs(x - roadX(z)) < 28)) continue;
        if (!isFree(x, z, r + 9) || nearLane(x, z, r + 9) || TRACK_PONDS.some((P) => Math.hypot(P.x - x, P.z - z) < r + P.r + 40) || fieldType(x, z)) continue;
        const P = { x, z, r, level: g0 - 0.9, depth: 1.7, bridge: false, village: true, big: !!V.big };
        TRACK_PONDS.push(P);
        occupy(x, z, r + 3);
        colliders.push({ kind: 'c', x, z, r: r * 0.92, height: P.level + 0.6 });
        made.push(P);
        break;
      }
    }
    layout.villagePonds = made;
    // the oasis pool, and its ring of date palms
    {
      const P = { x: OASIS.x, z: OASIS.z, r: OASIS.r, level: OASIS_Y - 0.9, depth: 1.7, bridge: false, village: true, oasis: true };
      TRACK_PONDS.push(P);
      colliders.push({ kind: 'c', x: P.x, z: P.z, r: P.r * 0.92, height: P.level + 0.6 });
      layout.oasis = { ...OASIS, y: OASIS_Y };
      for (let i = 0, n = 0; i < 300 && n < 38; i++) {
        const a = R3() * Math.PI * 2, d = OASIS.r + 4 + Math.pow(R3(), 1.6) * 34, x = OASIS.x + Math.cos(a) * d, z = OASIS.z + Math.sin(a) * d;
        if (!isFree(x, z, 2.2)) continue;
        layout.palms.push({ x, z, s: 0.85 + R3() * 0.4, rot: R3() * 6.28, v: Math.floor(R3() * 3) });
        occupy(x, z, 1.8); colliders.push({ kind: 'c', x, z, r: 0.35 }); n++;
      }
      occupy(OASIS.x, OASIS.z, OASIS.r + 3);
    }
    // the safari track: a sandy loop out through the dunes round the oasis, the jeeps' wheel ruts in the sand,
    // with a halt at a viewpoint looking over the pool and its palms
    {
      const pts = [];
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2, r = 165 + 55 * Math.sin(3 * a + 1.0) + 18 * Math.sin(7 * a);
        pts.push([OASIS.x + Math.cos(a) * r, OASIS.z + Math.sin(a) * r]);
      }
      // (the nearest point to the pool is the viewpoint)
      let vi = 0; pts.forEach((p, i) => { if (Math.hypot(p[0] - OASIS.x, p[1] - OASIS.z) < Math.hypot(pts[vi][0] - OASIS.x, pts[vi][1] - OASIS.z)) vi = i; });
      const loop = [...pts, pts[0]];
      for (let i = 0; i < loop.length - 1; i++) addLane(loop[i][0], loop[i][1], loop[i + 1][0], loop[i + 1][1], 2.6);
      layout.safari = { pts, view: vi };
      dirtCircles.push({ x: pts[vi][0], z: pts[vi][1], r: 9, s: 0.7 });
    }
  }
  // a few of the main village's houses are open to walk into (see homes.js): plain mud houses along the road,
  // the ones nearest the square
  {
    const cands = layout.houses.filter((h) => h.type === 'rect' && h.side !== 0).sort((a, b) => Math.hypot(a.x - SQUARE.x, a.z - SQUARE.z) - Math.hypot(b.x - SQUARE.x, b.z - SQUARE.z));
    for (const h of cands.slice(0, 4)) h.walkIn = true;
  }
  dressMountain(was, addLane);
  buildDirtGrid();
})();

// Level crossings: wherever a road meets an open stretch of line (not on a bridge, not in a tunnel)
{
  const linesAt = (cx, cz, rdx, rdz) => {
    const out = [];
    for (const T of TRACKS) for (let u = -16; u <= 16; u += 0.25) {
      const n = T.path.near(cx + rdx * u, cz + rdz * u);
      if (n && n.d < 0.3 && T.openS(n.s) && !T.bridgeS(n.s)) { const q = T.path.at(n.s); out.push({ T, s: n.s, u, sin: Math.abs(rdx * q.tz - rdz * q.tx) }); break; }
    }
    return out;
  };
  const add = (cx, cz, rdx, rdz, half, main) => {
    const tracks = linesAt(cx, cz, rdx, rdz);
    if (!tracks.length) return;
    const us = tracks.map((t) => t.u), sin = Math.max(0.35, Math.min(...tracks.map((t) => t.sin)));
    const uc = (Math.min(...us) + Math.max(...us)) / 2;
    ROAD_X.push({ x: cx + rdx * uc, z: cz + rdz * uc, rdx, rdz, half, main, tracks: tracks.map((t) => ({ ...t, u: t.u - uc })), span: (Math.max(...us) - Math.min(...us)) / 2 + 2.5 / sin, sin });
  };
  for (const C of [CROSSING, CROSSING3]) { const d = unit(roadX(C.z + 1) - roadX(C.z - 1), 2); add(C.x, C.z, d.x, d.z, 3.2, true); }
  for (const T of TRACKS) for (const L of lanes) {
    const len = Math.hypot(L.bx - L.ax, L.bz - L.az), n = Math.ceil(len / 0.5);
    for (let i = 0; i <= n; i++) {
      const x = L.ax + ((L.bx - L.ax) * i) / n, z = L.az + ((L.bz - L.az) * i) / n, q = T.path.near(x, z);
      if (!(q && q.d < 0.5 && T.openS(q.s) && !T.bridgeS(q.s))) continue;
      if (!ROAD_X.some((X) => Math.hypot(X.x - x, X.z - z) < 18)) { const d = unit(L.bx - L.ax, L.bz - L.az); add(x, z, d.x, d.z, L.w + 0.3, false); }
      break;
    }
  }
  // clear trees and bushes from round each crossing, where the gates and the gateman's cabin go
  const clear = (list, r) => { for (let i = list.length - 1; i >= 0; i--) { const t = list[i]; if (ROAD_X.some((X) => Math.hypot(t.x - X.x, t.z - X.z) < r)) { list.splice(i, 1); const ci = colliders.findIndex((c) => c.kind === 'c' && c.x === t.x && c.z === t.z); if (ci >= 0) colliders.splice(ci, 1); } } };
  clear(layout.trees, 26); clear(layout.bushes, 20); clear(layout.palms, 26); clear(layout.rocks, 20);
}

export function regionName(x, z) {
  if (rapidDist(x, z) < 26) return 'The rushing river, down from the hills';
  if (Math.hypot(x - HAAT.x, z - HAAT.z) < 45) return 'The little market between Golden Hollow and Chapel Green';
  { const dF = Math.hypot(x - FORT.x, z - FORT.z); if (dF < FORT.rTop + 4) return 'Goldcrest Fort — the ruins of a great old fort'; if (dF < FORT.rTop + 160) return 'Goldcrest hill — the road winds up to the fort'; }
  if (desertBig(x, z) > 0.5) return layout.oasis && Math.hypot(x - layout.oasis.x, z - layout.oasis.z) < layout.oasis.r + 25 ? 'The oasis — palms and fresh water in the sand' : 'The desert — dunes as far as you can see';
  { const tn = tunnelAt(x, z); if (tn && tn.d < BORE_HALF + 1) return tn.T.name === 'ring' ? 'The ring line\'s tunnel under the hill' : 'In the Mail line\'s tunnel'; }
  if (dipMask(x, z) > 0.35) return 'The valley under the viaduct';
  if (jungleMask(x, z) > 0.5) return 'The jungle — lions, hyenas, monkeys and snakes live here';
  if (Math.hypot(x - JUNGLE_HOMES.rhinos.x, z - JUNGLE_HOMES.rhinos.z) < 90) return 'Rhino hills — the rhinos graze here';
  for (const v of NEWV) if (Math.hypot(x - v.x, z - v.z) < 55) return `${v.name} — ${v.desc}`;
  if (tribDist(x, z) < 14) return 'The little river';
  if (canalDist(x, z) < 30) return 'The canal';
  if (layout.pasture && Math.hypot(x - layout.pasture.x, z - layout.pasture.z) < layout.pasture.r + 6) return 'The village grazing ground';
  if (layout.pasture && Math.hypot(x - layout.pasture.pen.x, z - layout.pasture.pen.z) < 10) return 'The cattle pen';
  for (const T of TRACKS) for (const h of T.halts) if (h.yard && Math.hypot(x - h.yard.x, z - h.yard.z) < (h.big ? 70 : 40)) return h.big ? `${h.name} railway station` : h.W ? h.name : `${h.name} halt`;
  if (layout.sonpur && Math.hypot(x - layout.sonpur.x, z - layout.sonpur.z) < 35) return 'Golden Hollow — the station hamlet';
  const A = layout.airstrip;
  if (A) {
    const dx = x - A.x, dz = z - A.z, c = Math.cos(A.rot), sn = Math.sin(A.rot);
    if (Math.abs(dx * c - dz * sn) < A.hw + 26 && Math.abs(dx * sn + dz * c) < A.len / 2 + 12) return 'Marigold airstrip — the flying club';
  }
  if (Math.hypot(x - WILD.tiger.x, z - WILD.tiger.z) < WILD.tiger.area) return 'Tiger country — the wild hills';
  if (WILD.leopards.some((l) => Math.hypot(x - l.x, z - l.z) < l.area)) return 'Leopard rocks';
  if (Math.hypot(x - WILD.wolf.x, z - WILD.wolf.z) < WILD.wolf.area) return 'Wolf hills';
  if (Math.hypot(x - WILD.elephant.x, z - WILD.elephant.z) < WILD.elephant.area) return 'Elephant forest';
  if (Math.abs(z) > 470 && riverDist(x, z) < RIVER_HALF + 25) return 'Crocodile banks — keep clear of the water';
  if (Math.hypot(x - HILLTOP.x, z - HILLTOP.z) < 22) return 'Hilltop shrine — the steps begin here';
  if (Math.hypot(x - PEAK.x, z - PEAK.z) < 26) return 'The summit shrine — the highest point around';
  { const st = stairAt(x, z); if (st && st.d < 4) return `The stone stairway — step ${Math.max(1, stepNo(st.s))} of ${STAIRS.N}`; }
  if (Math.hypot(x - PEAK.x, z - PEAK.z) < 140) return 'The great mountain';
  if (NP.kab && Math.abs(x - NP.kab.x) < NP.kab.hw + 1 && Math.abs(z - NP.kab.z) < NP.kab.hd + 1) return 'The Lanternfield graveyard';
  if (NP.masjid && Math.hypot(x - NP.masjid.x, z - NP.masjid.z) < 13) return 'Lanternfield Mosque';
  if (Math.hypot(x - NP.x, z - NP.z) < 60) return 'Lanternfield — a Muslim village';
  if (MP.cem && Math.abs(x - MP.cem.x) < MP.cem.hw + 1 && Math.abs(z - MP.cem.z) < MP.cem.hd + 1) return 'The Chapel Green cemetery';
  if (MP.church && Math.hypot(x - MP.church.x, z - MP.church.z) < 13) return "St. Mary's Church";
  if (Math.hypot(x - MP.x, z - MP.z) < 60) return 'Chapel Green — a Christian village';
  for (const b of layout.busStops) if (Math.hypot(x - b.x, z - b.z) < 5) return `Bus stop — ${b.en}`;
  if (trackDist(x, z) < 9) return Math.hypot(x - CROSSING.x, z - CROSSING.z) < 14 ? 'Railway crossing' : 'The railway line';
  if (Math.hypot(x - WF.x + 10, z - WF.z) < 45) return 'The waterfall in the hills';
  if (Math.hypot(x - TEA.x + 1.5, z - TEA.z) < 6) return 'Tea stall';
  if (layout.postOffice && Math.hypot(x - layout.postOffice.x, z - layout.postOffice.z) < 8) return 'The post office';
  if (layout.hospital && Math.hypot(x - layout.hospital.x, z - layout.hospital.z) < 9) return 'The village hospital';
  if (Math.hypot(x - NV.x, z - NV.z) < 30) return 'Little Marigold';
  if (Math.hypot(x - SCHOOL.x + 5, z - SCHOOL.z) < 16) return 'Village school';
  if (Math.abs(x - GARDEN.x) < GARDEN.hw + 1 && Math.abs(z - GARDEN.z) < GARDEN.hd + 1) return 'The flower garden';
  if (Math.hypot(x - layout.donkeys.x, z - layout.donkeys.z) < 14) return 'Donkey meadow';
  if (Math.hypot(x - RV.x, z - RV.z) < 60) return 'Bluestone — a village of blue-washed sandstone houses';
  if (Math.hypot(x - BV.x, z - BV.z) < 60) return 'Lotus Pond — curved-roof huts round a pond';
  if (Math.hypot(x - MH.x, z - MH.z) < 60) return 'Emberwell — a village of dark stone and tile';
  if (Math.hypot(x - PG.x, z - PG.z) < 60) return 'Pinehill — the hill village';
  for (const [cx, cz, cr] of ROCKY) if (Math.hypot(x - cx, z - cz) < cr) return 'Rocky hills';
  if (x > NE.tea.x0 && x < NE.tea.x1 && z > NE.tea.z0 && z < NE.tea.z1) return 'The tea garden';
  if (Math.hypot(x - NE.x, z - NE.z) < 60) return 'Bamboo Hill — a village of bamboo stilt houses';
  if (Math.hypot(x - TV.x, z - TV.z) < 60) return 'Palm Grove — tiled roofs and a towered temple';
  for (const B of BRIDGES.slice(1)) if (Math.hypot(x - B.x, z - B.z) < RIVER_HALF + 8) return 'The road bridge';
  if (Math.hypot(x - RBRIDGE.x, z - RBRIDGE.z) < RIVER_HALF + 8) return 'The road bridge';
  if (x > MARKET.x0 - 3 && x < MARKET.x1 + 3 && Math.abs(z - MARKET.z) < 8) return 'The village market';
  if (Math.hypot(x - CRICKET.x, z - CRICKET.z) < 12) return 'The cricket ground';
  if (Math.hypot(x - PUMP.x, z - PUMP.z) < 5) return 'The hand pump';
  if (Math.hypot(x - TANK.x, z - TANK.z) < 8) return 'Under the water tank';
  if (Math.hypot(x - FOOT.x, z - FOOT.z) < RIVER_HALF + 6) return 'The footbridge';
  if (riverDist(x, z) < RIVER_HALF + 9) return Math.hypot(x - GHAT.x, z - GHAT.z) < 12 ? 'The bathing steps' : 'Riverbank';
  if (Math.hypot(x - EH.x, z - EH.z) < 30) return 'Farbank — across the river';
  if (Math.hypot(x - layout.temple.x, z - layout.temple.z) < 11) return 'Village temple';
  if (Math.hypot(x - layout.banyan.x, z - layout.banyan.z) < 14) return 'Under the old banyan';
  if (Math.hypot(x - layout.well.x, z - layout.well.z) < 7) return 'The village well';
  if (Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r + 2) return 'The village square';
  const f = fieldType(x, z);
  if (f) return FIELD_NAMES[f];
  if (heightAt(x, z) > 12) return 'The hills';
  return Math.hypot(x, z) > 160 ? 'Open countryside' : 'Village lanes';
}
