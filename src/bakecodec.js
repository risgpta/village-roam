// The prebaked terrain heights: scripts/bake.mjs works out heightAt (by far the costliest part of every bake)
// once, at build time, over the three grids the bakes need — the terrain mesh's (BAKE.height) and the two outer
// rings' (BAKE.ringA, BAKE.ringB) — and writes them to one small gzipped file. At load, the bake workers fetch
// it and only do the cheap part (colours, grass, the map) themselves.
//
// Format (all gzipped): a header of uint32s — magic, version, then per grid: N, scale, byte length of its
// stream, patch count — then each grid's stream, then each grid's patches.
// Heights are stored as whole multiples of 1/scale m, each one as its difference from a guess made from its
// left, upper and upper-left neighbours (the "gradient" predictor), zig-zagged into a varint. Vertices that no
// triangle uses (deep in a ring's hole) are not stored: they take the guess as their value. Patches: the few
// vertices whose height differs with the tunnel bores left out (heightAt(x, z, false), which the ground colour
// uses), as (index, value) pairs.
export const MAGIC = 0x4e4f4147, VERSION = 1;
export const GRIDS = ['height', 'ringA', 'ringB'];
// metres per step: 1/256 m (4 mm at most off) where you walk; the rings, only ever seen from afar, coarser
export const SCALE = { height: 256, ringA: 100, ringB: 50 };

// a ring vertex in its hole (no triangle uses it: see ringRows in bakers.js)
export function holeTest(b) {
  if (!b.hole) return null;
  return (i, j) => { const x = -b.half + i * b.S, z = -b.half + j * b.S, S = b.S, h = b.hole; return x - S >= -h && x + S <= h && z - S >= -h && z + S <= h; };
}

const guess = (q, k, i, j, N) => (i && j ? q[k - 1] + q[k - N] - q[k - N - 1] : i ? q[k - 1] : j ? q[k - N] : 0);

// q: Int32Array of N × N quantised heights (changed in place where skip() says so). Returns the varint bytes.
export function encodeGrid(q, N, skip) {
  const out = new Uint8Array(N * N * 5);
  let o = 0;
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const p = guess(q, k, i, j, N);
    if (skip && skip(i, j)) { q[k] = p; continue; }
    const e = q[k] - p;
    let z = e >= 0 ? 2 * e : -2 * e - 1;
    while (z >= 128) { out[o++] = (z & 127) | 128; z = Math.floor(z / 128); }
    out[o++] = z;
  }
  return out.slice(0, o);
}

// Decodes one grid. keep(j): which rows to hand back (all of them, as one Float32Array, when keep is null);
// only two rows are held while decoding, so a worker that needs a slice of the land keeps only that slice.
export function decodeGrid(bytes, N, scale, skip, keep) {
  const all = keep ? null : new Float32Array(N * N), rows = new Map(), inv = 1 / scale;
  let prev = new Int32Array(N), cur = new Int32Array(N), o = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const p = i && j ? cur[i - 1] + prev[i] - prev[i - 1] : i ? cur[i - 1] : j ? prev[i] : 0;
      if (skip && skip(i, j)) { cur[i] = p; continue; }
      let z = 0, m = 1, b;
      do { b = bytes[o++]; z += (b & 127) * m; m *= 128; } while (b & 128);
      cur[i] = p + (z & 1 ? -(z + 1) / 2 : z / 2);
    }
    if (all) for (let i = 0, k = j * N; i < N; i++) all[k + i] = cur[i] * inv;
    else if (keep(j)) { const r = new Float32Array(N); for (let i = 0; i < N; i++) r[i] = cur[i] * inv; rows.set(j, r); }
    const t = prev; prev = cur; cur = t;
  }
  return all ?? rows;
}

// grids: [{ N, scale, q: Int32Array (quantised, N × N), skip, patches: [[index, height], ...] }] in GRIDS order
export function encodeFile(grids) {
  const streams = grids.map((g) => encodeGrid(g.q, g.N, g.skip));
  const head = [MAGIC, VERSION];
  grids.forEach((g, n) => head.push(g.N, g.scale, streams[n].length, g.patches.length));
  const total = head.length * 4 + streams.reduce((s, b) => s + b.length, 0) + grids.reduce((s, g) => s + g.patches.length * 8, 0);
  const buf = new Uint8Array(total), dv = new DataView(buf.buffer);
  let o = 0;
  for (const v of head) { dv.setUint32(o, v, true); o += 4; }
  for (const s of streams) { buf.set(s, o); o += s.length; }
  for (const g of grids) for (const [k, h] of g.patches) { dv.setUint32(o, k, true); dv.setInt32(o + 4, Math.round(h * g.scale), true); o += 8; }
  return buf;
}

// buf: the un-gzipped file. bakes: BAKE (from bakers.js). want: grid → keep(j) | null (all rows) | undefined
// (not needed). Returns grid → { N, rows: Map | full: Float32Array, nb: Map(row → [[i, height], ...]) }.
export function decodeFile(buf, bakes, want) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint32(4, true) !== VERSION) throw new Error('not a terrain bake');
  let o = 8;
  const hd = GRIDS.map(() => { const h = { N: dv.getUint32(o, true), scale: dv.getUint32(o + 4, true), len: dv.getUint32(o + 8, true), np: dv.getUint32(o + 12, true) }; o += 16; return h; });
  const out = {};
  GRIDS.forEach((g, n) => {
    const h = hd[n], b = bakes[g];
    if (h.N !== b.N) throw new Error('terrain bake is for another world');
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset + o, h.len);
    o += h.len;
    if (want[g] === undefined) return;
    const res = decodeGrid(bytes, h.N, h.scale, holeTest(b), want[g]);
    out[g] = { N: h.N, scale: h.scale, ...(res instanceof Map ? { rows: res } : { full: res }), nb: new Map() };
  });
  GRIDS.forEach((g, n) => {
    const h = hd[n];
    for (let p = 0; p < h.np; p++, o += 8) {
      if (!out[g]) continue;
      const k = dv.getUint32(o, true), v = dv.getInt32(o + 4, true) / h.scale, j = Math.floor(k / h.N);
      let l = out[g].nb.get(j);
      if (!l) out[g].nb.set(j, (l = []));
      l.push([k - j * h.N, v]);
    }
  });
  return out;
}

// what a decoded file looks like to the bakers (usePrebaked in bakers.js): a row of a grid, with the tunnel
// bores (bore = true) or without them (the patches laid over it)
export function prebakedRows(dec) {
  const patched = new Map();
  return {
    row(g, j, bore) {
      const G = dec[g], r = G?.full ? G.full.subarray(j * G.N, (j + 1) * G.N) : G?.rows.get(j);
      if (!r) throw new Error(`prebaked ${g} row ${j} not kept`);
      if (bore) return r;
      const l = G.nb.get(j);
      if (!l) return r;
      const key = g + j;
      let p = patched.get(key);
      if (!p) { p = r.slice(); for (const [i, v] of l) p[i] = v; patched.set(key, p); }
      return p;
    },
  };
}

// fetch the file, as it is (gzipped)
export async function fetchPrebaked(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`terrain bake: HTTP ${res.status}`);
  return res.arrayBuffer();
}
// and unzip it (the browser does that off this thread)
export async function gunzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
// decode just the rows a list of bands [{ kind, j0, j1 }] reads. needs(kind, j0, j1) → [grid, r0, r1]
// (bandNeeds in bakers.js)
export function decodePrebaked(buf, list, bakes, needs) {
  const ranges = {};
  for (const { kind, j0, j1 } of list) { const [g, r0, r1] = needs(kind, j0, j1); (ranges[g] ??= []).push([r0, r1]); }
  const want = {};
  for (const [g, rs] of Object.entries(ranges)) want[g] = (j) => rs.some(([a, b]) => j >= a && j <= b);
  return prebakedRows(decodeFile(buf, bakes, want));
}
