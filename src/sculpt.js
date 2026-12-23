// Sculpting living things. A body isn't assembled from balls and tubes: its bones, muscles and flesh are written
// down as a few dozen soft volumes that melt into one another (a "field": how far any point in space is from the
// skin), and one continuous skin is drawn over the lot. A shoulder flows into a neck and a thigh into a belly with
// no seam, and the shading comes from the field itself, so a fairly light mesh still looks smooth. Every point of
// the skin is tied to the joints nearest it, in proportion, so it bends softly at the knee instead of coming apart.
//
// The volumes:  cap — a tapered capsule between two points;  ell — an ellipsoid;  loft — a body with a drawn
// outline: its top line, its bottom line and its width at stations along an axis (a barrel, a skull, a torso).
import * as THREE from 'three';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------------- the volumes ----------------
// o: bone (index), k (how far it melts into its neighbours), j (how far its hold on the skin reaches past its joint),
// sub (carved out instead of added), s (squash [x, y, z] of the whole volume)
export function cap(a, b, ra, rb, o = {}) {
  const [sx, sy, sz] = o.s ?? [1, 1, 1], sc = Math.min(sx, sy, sz);
  const ax = a[0] / sx, ay = a[1] / sy, az = a[2] / sz, bx = b[0] / sx - ax, by = b[1] / sy - ay, bz = b[2] / sz - az;
  const ll = bx * bx + by * by + bz * bz || 1e-9, dr = rb - ra, R = Math.max(ra, rb);
  return {
    ...o, r: Math.min(ra, rb), s: undefined,
    f(x, y, z) {
      const px = x / sx - ax, py = y / sy - ay, pz = z / sz - az;
      let t = (px * bx + py * by + pz * bz) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
      return (Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + dr * t)) * sc;
    },
    box: [Math.min(a[0], b[0]) - R * sx, Math.min(a[1], b[1]) - R * sy, Math.min(a[2], b[2]) - R * sz, Math.max(a[0], b[0]) + R * sx, Math.max(a[1], b[1]) + R * sy, Math.max(a[2], b[2]) + R * sz],
  };
}
const _e = new THREE.Euler(), _m = new THREE.Matrix4();
export function ell(c, r, o = {}) {
  const [cx, cy, cz] = c, [rx, ry, rz] = r, m = Math.min(rx, ry, rz), R = Math.max(rx, ry, rz);
  const e = _m.makeRotationFromEuler(_e.set(...(o.rot ?? [0, 0, 0]))).elements;
  const a0 = e[0], a1 = e[1], a2 = e[2], a4 = e[4], a5 = e[5], a6 = e[6], a8 = e[8], a9 = e[9], a10 = e[10];
  return {
    ...o, r: m,
    f(x, y, z) {
      const px = x - cx, py = y - cy, pz = z - cz;
      const u = (a0 * px + a1 * py + a2 * pz) / rx, v = (a4 * px + a5 * py + a6 * pz) / ry, w = (a8 * px + a9 * py + a10 * pz) / rz;
      const q = Math.sqrt(u * u + v * v + w * w);
      // (scaled by the gradient, so a long thin one keeps honest distances along its length)
      const gu = u / rx, gv = v / ry, gw = w / rz, g = Math.sqrt(gu * gu + gv * gv + gw * gw);
      return g > 1e-6 ? (q * (q - 1)) / g : -m;
    },
    box: [cx - R, cy - R, cz - R, cx + R, cy + R, cz + R],
  };
}
// a smooth curve through the stations that never overshoots them (monotone cubic), as a table
function table(ts, vs, n) {
  const N = ts.length, d = [], m = [], out = new Float32Array(n + 1);
  for (let i = 0; i < N - 1; i++) d.push((vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i] || 1e-9));
  for (let i = 0; i < N; i++) {
    if (i === 0) m.push(d[0]); else if (i === N - 1) m.push(d[N - 2]);
    else if (d[i - 1] * d[i] <= 0) m.push(0);
    else { const h0 = ts[i] - ts[i - 1], h1 = ts[i + 1] - ts[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i])); }
  }
  let i = 0;
  for (let q = 0; q <= n; q++) {
    const t = ts[0] + ((ts[N - 1] - ts[0]) * q) / n;
    while (i < N - 2 && t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
    out[q] = (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * h * m[i + 1];
  }
  return out;
}
// st: [[t, top, bottom, half-width, (where it's widest: 0 bottom … 1 top)], …] along the axis. The axis runs from
// o along +z, turned by pitch about x (positive: down); or straight up (axis 'y': then top is the front, bottom
// the back). sq: how square the section is (2 an ellipse, more a rounded box).
export function loft(st, o = {}) {
  const [ox, oy, oz] = o.at ?? [0, 0, 0], vert = o.axis === 'y', pt = o.pitch ?? 0, c = Math.cos(pt), s = Math.sin(pt), sq = o.sq ?? 2;
  const ts = st.map((q) => q[0]), t0 = ts[0], t1 = ts[ts.length - 1], N = 72, K = N / (t1 - t0);
  const T = table(ts, st.map((q) => q[1]), N), B = table(ts, st.map((q) => q[2]), N), W = table(ts, st.map((q) => q[3]), N), M = table(ts, st.map((q) => q[4] ?? 0.5), N);
  let R = 0; for (const q of st) R = Math.max(R, Math.abs(q[1]), Math.abs(q[2]), q[3]);
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const q of st) for (const v of [q[1], q[2]]) {
    const p = vert ? [ox, oy + q[0], oz + v] : [ox, oy + v * c - q[0] * s, oz + v * s + q[0] * c];
    for (let i = 0; i < 3; i++) { const e = i === 0 ? q[3] : 0; box[i] = Math.min(box[i], p[i] - e); box[i + 3] = Math.max(box[i + 3], p[i] + e); }
  }
  return {
    ...o, r: Math.max(...st.map((q) => q[3])),
    f(x, y, z) {
      const px = x - ox, py = y - oy, pz = z - oz;
      const t = vert ? py : -py * s + pz * c, v = vert ? pz : py * c + pz * s;
      let q = (t - t0) * K, over = 0;
      if (q < 0) { over = -q / K; q = 0; } else if (q > N) { over = (q - N) / K; q = N; }
      const i = q >= N ? N - 1 : q | 0, h = q - i, g = 1 - h;
      const top = T[i] * g + T[i + 1] * h, bot = B[i] * g + B[i + 1] * h, w = W[i] * g + W[i + 1] * h, mid = bot + (top - bot) * (M[i] * g + M[i + 1] * h);
      const d = v - mid, hh = d > 0 ? top - mid : mid - bot;
      let a = Math.abs(px) / w, b = Math.abs(d) / hh, e;
      if (sq === 2) e = Math.sqrt(a * a + b * b); else e = Math.pow(Math.pow(a, sq) + Math.pow(b, sq), 1 / sq);
      const m = w < hh ? w : hh;
      // (scaled by the slope across the section, as for the ellipsoid)
      const ga = a / w, gb = b / hh, gl = Math.sqrt(ga * ga + gb * gb);
      let r = e > 1e-5 && gl > 1e-6 ? (e * (e - 1)) / gl : -m;
      if (r < -m) r = -m;
      if (over > 0) r = r > 0 ? Math.sqrt(r * r + over * over) : over;
      return r;
    },
    box,
  };
}
export const carve = (p, k = 0.01) => ({ ...p, sub: true, k });

// ---------------- the skin over them ----------------
const DK = 0.03;
function blend(P, L, n, x, y, z) {
  let d = 1e3;
  for (let i = 0; i < n; i++) {
    const p = P[L[i]], e = p.f(x, y, z), k = p.k ?? DK;
    if (p.sub) { const q = -e, h = k - Math.abs(d - q); d = d > q ? d : q; if (h > 0) d += (h * h) / (4 * k); }
    else { const h = k - Math.abs(d - e); d = d < e ? d : e; if (h > 0) d -= (h * h) / (4 * k); }
  }
  return d;
}
const all = (P) => P.map((_, i) => i);
export class Field {
  // disp(x, y, z): a little more or less, on top (folds in cloth, a lumpy fleece)
  constructor(prims, disp = null) { this.P = prims; this.all = all(prims); this.disp = disp; }
  at(x, y, z) { return blend(this.P, this.all, this.all.length, x, y, z) - (this.disp ? this.disp(x, y, z) : 0); }
  normal(x, y, z, h = 0.003) {
    const n = [this.at(x + h, y, z) - this.at(x - h, y, z), this.at(x, y + h, z) - this.at(x, y - h, z), this.at(x, y, z + h) - this.at(x, y, z - h)], l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  }
  // the nearest point of the skin to (x, y, z), or along a direction from it
  onto(x, y, z) { for (let i = 0; i < 6; i++) { const d = this.at(x, y, z), n = this.normal(x, y, z); x -= n[0] * d; y -= n[1] * d; z -= n[2] * d; } return [x, y, z]; }
  hit(o, d, far = 3) { let t = 0; for (let i = 0; i < 90 && t < far; i++) { const e = this.at(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t); if (e < 4e-4) break; t += Math.max(4e-4, e * 0.8); } return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; }
}

// what the pieces are gathered into: one mesh's arrays
export class Skin {
  constructor() { this.pos = []; this.nor = []; this.si = []; this.sw = []; this.col = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  // the skin of a field. regions: [{ box: [x0, y0, z0, x1, y1, z1] (any may be null), cell }] — finer where it
  // matters; they're cut from the same field, so where they meet nothing shows.
  // paint(x, y, z, n, bone) → [slot, b, c, shade]; weigh(x, y, z, weights) may change the hold of the joints
  field(F, regions, paint, weigh = null) {
    const P = F.P, all = F.all, A = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const p of P) if (!p.sub) for (let i = 0; i < 3; i++) { A[i] = Math.min(A[i], p.box[i]); A[i + 3] = Math.max(A[i + 3], p.box[i + 3]); }
    const kmax = Math.max(...P.map((p) => p.k ?? DK)), pos = this.pos, nor = this.nor, idx = this.idx;
    for (const g of regions) {
      const c = g.cell, lo = [], n = [], pad = c * 1.6 + kmax * 0.25 + (g.pad ?? 0);
      for (let i = 0; i < 3; i++) {
        const b0 = g.box?.[i], b1 = g.box?.[i + 3];
        const a = b0 == null || b0 < A[i] - pad ? A[i] - pad : b0 - c, z = b1 == null || b1 > A[i + 3] + pad ? A[i + 3] + pad : b1 + c;
        lo.push(a); n.push(Math.max(2, Math.ceil((z - a) / c) + 1));
      }
      const [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz), S = 4, bx = Math.ceil(nx / S), by = Math.ceil(ny / S), bz = Math.ceil(nz / S), lists = new Array(bx * by * bz);
      const R = c * S * 0.87, L = new Int16Array(P.length), E = new Float32Array(P.length);
      for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
        const cx = lo[0] + (i * S + 1.5) * c, cy = lo[1] + (j * S + 1.5) * c, cz = lo[2] + (k * S + 1.5) * c;
        let near = 1e9;
        for (let q = 0; q < P.length; q++) { const e = (E[q] = P[q].f(cx, cy, cz)); if (!P[q].sub && e < near) near = e; }
        let m = 0; const lim = Math.max(near, -R) + kmax + R * 2.2;
        for (let q = 0; q < P.length; q++) if (P[q].sub ? E[q] < R * 1.6 + kmax : E[q] < lim) L[m++] = q;
        const d = blend(P, L, m, cx, cy, cz), i1 = Math.min(nx, (i + 1) * S), j1 = Math.min(ny, (j + 1) * S), k1 = Math.min(nz, (k + 1) * S);
        const skip = Math.abs(d) > R * 1.5 + (F.disp ? 0.02 : 0);
        if (!skip) lists[i + bx * (j + by * k)] = L.slice(0, m);
        for (let z = k * S; z < k1; z++) for (let y = j * S; y < j1; y++) for (let x = i * S, o = x + nx * (y + ny * z); x < i1; x++, o++) {
          if (skip) { D[o] = d; continue; }
          const X = lo[0] + x * c, Y = lo[1] + y * c, Z = lo[2] + z * c;
          D[o] = blend(P, L, m, X, Y, Z) - (F.disp ? F.disp(X, Y, Z) : 0);
        }
      }
      const V = new Int32Array(nx * ny * nz).fill(-1), sxy = nx * ny, co = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1];
      const ED = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      const at = (LL, x, y, z) => blend(P, LL, LL.length, x, y, z) - (F.disp ? F.disp(x, y, z) : 0);
      // (only the blocks the skin runs through)
      const cells = [];
      for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
        const LL = lists[i + bx * (j + by * k)];
        if (!LL) continue;
        const i1 = Math.min(nx - 1, (i + 1) * S), j1 = Math.min(ny - 1, (j + 1) * S), k1 = Math.min(nz - 1, (k + 1) * S);
        for (let z = k * S; z < k1; z++) for (let y = j * S; y < j1; y++) for (let x = i * S; x < i1; x++) {
        const o = x + nx * (y + ny * z), n0 = D[o] < 0;
        if (n0 === D[o + 1] < 0 && n0 === D[o + nx] < 0 && n0 === D[o + nx + 1] < 0 && n0 === D[o + sxy] < 0 && n0 === D[o + sxy + 1] < 0 && n0 === D[o + sxy + nx] < 0 && n0 === D[o + sxy + nx + 1] < 0) continue;
        let inside = 0;
        for (let q = 0; q < 8; q++) if (D[o + co[q]] < 0) inside |= 1 << q;
        cells.push(x, y, z, o);
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        for (const [a, b] of ED) {
          if ((inside >> a & 1) === (inside >> b & 1)) continue;
          const da = D[o + co[a]], db = D[o + co[b]], t = da / (da - db);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; cnt++;
        }
        let X = lo[0] + (x + sx / cnt) * c, Y = lo[1] + (y + sy / cnt) * c, Z = lo[2] + (z + sz / cnt) * c;
        // on to the skin itself: a step along the slope of the grid's own values, then the slope measured there (from
        // four points round it, enough to tell which way it faces)
        const h = c * 0.35, a0 = D[o], a1 = D[o + 1], a2 = D[o + nx], a3 = D[o + nx + 1], a4 = D[o + sxy], a5 = D[o + sxy + 1], a6 = D[o + sxy + nx], a7 = D[o + sxy + nx + 1];
        let NX = a1 + a3 + a5 + a7 - a0 - a2 - a4 - a6, NY = a2 + a3 + a6 + a7 - a0 - a1 - a4 - a5, NZ = a4 + a5 + a6 + a7 - a0 - a1 - a2 - a3, l = Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1;
        { const m = Math.max(-c * 0.7, Math.min(c * 0.7, at(LL, X, Y, Z) / Math.max(0.35, l / (4 * c)))); X -= (NX / l) * m; Y -= (NY / l) * m; Z -= (NZ / l) * m; }
        const e1 = at(LL, X + h, Y - h, Z - h), e2 = at(LL, X - h, Y - h, Z + h), e3 = at(LL, X - h, Y + h, Z - h), e4 = at(LL, X + h, Y + h, Z + h);
        NX = e1 - e2 - e3 + e4; NY = -e1 - e2 + e3 + e4; NZ = -e1 + e2 - e3 + e4; l = Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1; NX /= l; NY /= l; NZ /= l;
        V[o] = this.n;
        pos.push(X, Y, Z); nor.push(NX, NY, NZ);
        this.hold(P, LL, X, Y, Z, weigh);
        const w = this.top, cl = paint(X, Y, Z, [NX, NY, NZ], w);
        this.col.push(cl[0], cl[1] ?? 0, cl[2] ?? 0, cl[3] ?? 1);
        }
      }
      const quad = (a, b, d, e, flip) => { if (a < 0 || b < 0 || d < 0 || e < 0) return; if (flip) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d); };
      for (let q = 0; q < cells.length; q += 4) {
        const x = cells[q], y = cells[q + 1], z = cells[q + 2], o = cells[q + 3], s0 = D[o] < 0;
        if (y > 0 && z > 0 && s0 !== (D[o + 1] < 0)) quad(V[o - nx - sxy], V[o - sxy], V[o - nx], V[o], !s0);
        if (x > 0 && z > 0 && s0 !== (D[o + nx] < 0)) quad(V[o - 1 - sxy], V[o - 1], V[o - sxy], V[o], !s0);
        if (x > 0 && y > 0 && s0 !== (D[o + sxy] < 0)) quad(V[o - 1 - nx], V[o - nx], V[o - 1], V[o], !s0);
      }
    }
    return this;
  }
  // which joints hold this point, and how firmly: by how near each one's flesh is
  hold(P, LL, x, y, z, weigh) {
    const W = (this._w ??= new Map()), E = (this._e ??= []); W.clear();
    let near = 1e9;
    for (let i = 0; i < LL.length; i++) { const p = P[LL[i]]; if (p.sub || p.bone === undefined) { E[i] = 1e9; continue; } const e = (E[i] = p.f(x, y, z)); if (e < near) near = e; }
    for (let i = 0; i < LL.length; i++) if (E[i] < 1e8) { const p = P[LL[i]], u = (E[i] - near) / (p.j ?? Math.max(0.004, p.r * 0.3)); if (u < 4.6) { const w = Math.exp(-u), h = W.get(p.bone) ?? 0; if (w > h) W.set(p.bone, w); } }
    if (weigh) weigh(x, y, z, W);
    this.put(W);
  }
  put(W) {
    const L = [...W].sort((a, b) => b[1] - a[1]).slice(0, 4), t = L.reduce((s, q) => s + q[1], 0) || 1;
    this.top = L[0]?.[0] ?? 0;
    for (let i = 0; i < 4; i++) { this.si.push(L[i]?.[0] ?? 0); this.sw.push(L[i] ? L[i][1] / t : 0); }
  }
  // a ready-made shape (an eye, a horn, an ear): on one joint (or bone(x, y, z) → weights), all one colour (or
  // paint(x, y, z, i) → a colour). m: where it goes.
  geo(g, { bone = 0, m = null, paint = null, slot = 0, b = 0, c = 0, shade = 1 } = {}) {
    if (m) g = g.clone().applyMatrix4(m);
    const p = g.attributes.position, nn = g.attributes.normal, o = this.n;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      this.pos.push(x, y, z); this.nor.push(nn.getX(i), nn.getY(i), nn.getZ(i));
      if (typeof bone === 'function') this.put(bone(x, y, z)); else { this.si.push(bone, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
      const q = paint ? paint(x, y, z, i) : null;
      this.col.push(q ? q[0] : slot, q ? q[1] ?? 0 : b, q ? q[2] ?? 0 : c, q ? q[3] ?? 1 : shade);
    }
    const flip = m && m.determinant() < 0;
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) this.idx.push(a[i] + o, a[i + (flip ? 2 : 1)] + o, a[i + (flip ? 1 : 2)] + o); }
    else for (let i = 0; i < p.count; i += 3) this.idx.push(o + i, o + i + (flip ? 2 : 1), o + i + (flip ? 1 : 2));
    return this;
  }
  // a line drawn on the skin (the line of a mouth, a fold, a stripe on a face): a thin ribbon laid on the field
  // through pts, w wide in the middle and w1 at its ends
  stroke(F, pts, w, { w1 = 0, lift = 0.0008, n = pts.length * 4, ...o } = {}) {
    const C = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), P = [], N = [];
    for (let i = 0; i <= n; i++) { const v = C.getPoint(i / n), q = F.onto(v.x, v.y, v.z); P.push(new THREE.Vector3(...q)); N.push(new THREE.Vector3(...F.normal(...q))); }
    const pos = [], nor = [], idx = [], T = new THREE.Vector3(), S = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      T.copy(P[Math.min(n, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize(); S.crossVectors(N[i], T).normalize();
      const u = i / n, ww = w1 + (w - w1) * Math.sin(u * Math.PI) ** 0.7;
      for (const e of [-0.5, 0, 0.5]) { const q = F.onto(P[i].x + S.x * ww * e, P[i].y + S.y * ww * e, P[i].z + S.z * ww * e), h = e ? 0.15 : 1; pos.push(q[0] + N[i].x * lift * h, q[1] + N[i].y * lift * h, q[2] + N[i].z * lift * h); nor.push(N[i].x, N[i].y, N[i].z); }
      if (i) { const a = (i - 1) * 3, b = a + 3; idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    return this.geo(g, o);
  }
  // done: the arrays of a skinned mesh. aS: which colour (a number), how much of the second and of the dark colour,
  // and how shaded it is
  arrays() {
    const n = this.n;
    const normal = Int8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 0 : Math.round(this.nor[(i >> 2) * 3 + (i % 4)] * 127)));
    // (each point's holds must come to exactly one: the joints are placed out in the world, thousands of metres
    // from its middle, and a hair's breadth short of one would move the point by metres)
    const sw = Uint8Array.from(this.sw, (v) => Math.round(v * 255));
    for (let i = 0; i < n * 4; i += 4) sw[i] += 255 - sw[i] - sw[i + 1] - sw[i + 2] - sw[i + 3];
    return { position: new Float32Array(this.pos), normal, skinIndex: new Uint8Array(this.si), skinWeight: sw, aS: Uint8Array.from(this.col, (v, i) => (i % 4 === 0 ? v : Math.max(0, Math.min(255, Math.round(v * 255))))), index: n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx) };
  }
}
const SIZES = { position: 3, normal: 4, skinIndex: 4, skinWeight: 4, aS: 4, aT: 4 };
let settled = false;
export const shapesSettled = () => { settled = true; };
// arrays put into a mesh's (so far empty) geometry
export function fill(g, q) {
  for (const k in SIZES) if (q[k]) g.setAttribute(k, new THREE.BufferAttribute(q[k], SIZES[k], k !== 'position' && k !== 'skinIndex'));
  g.setIndex(new THREE.BufferAttribute(q.index, 1));
  g.userData.freeable = true;
  // (one that comes after the world's arrays were handed over to the graphics chip lets its own go as they're sent)
  if (settled) for (const a of [...Object.values(g.attributes), g.index]) a.onUpload(function () { this.array = new this.array.constructor(0); });
}
// where a shape goes: at p, turned by the angles, sized
export const place = (p, r = [0, 0, 0], s = [1, 1, 1], order = 'XYZ') => new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], order)), new THREE.Vector3(...(typeof s === 'number' ? [s, s, s] : s)));
