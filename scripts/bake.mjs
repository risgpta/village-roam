// Bakes the terrain heights once, at build time (npm run build and npm run dev run this first), into
// src/generated/terrain.bin: the game fetches it at load instead of working out ~10 million heightAt calls on
// every visit (see src/bakecodec.js for the format, src/bakers.js for how it is used). Skipped when nothing it
// depends on (world.js and everything it imports, the codec, this script) has changed since the last bake.
// `node scripts/bake.mjs --force` bakes regardless.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const OUT = join(SRC, 'generated', 'terrain.bin'), STAMP = join(SRC, 'generated', 'terrain.stamp');
const mod = (f) => pathToFileURL(join(SRC, f)).href;

if (isMainThread) {
  // everything the heights depend on: world.js and its imports, followed through
  const seen = new Set(), todo = ['world.js', 'bakecodec.js', 'bakers.js'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (f === 'bakers.js') continue; // (only its BAKE sizes matter; its imports are the colour side)
    for (const m of readFileSync(join(SRC, f), 'utf8').matchAll(/from\s+['"]\.\/([\w.-]+\.js)['"]/g)) todo.push(m[1]);
  }
  const hash = createHash('sha256');
  for (const f of [...seen].sort()) hash.update(f).update(readFileSync(join(SRC, f)));
  hash.update(readFileSync(fileURLToPath(import.meta.url)));
  const stamp = hash.digest('hex');
  if (!process.argv.includes('--force') && existsSync(OUT) && existsSync(STAMP) && readFileSync(STAMP, 'utf8') === stamp) {
    console.log('terrain bake: up to date');
    process.exit(0);
  }
  const t0 = Date.now();
  const { BAKE } = await import(mod('bakers.js'));
  const { GRIDS, SCALE, encodeFile, holeTest } = await import(mod('bakecodec.js'));
  const jobs = [];
  for (const g of GRIDS) for (let j = 0; j < BAKE[g].N; j += 32) jobs.push({ g, j0: j, j1: Math.min(BAKE[g].N, j + 32) });
  const res = Object.fromEntries(GRIDS.map((g) => [g, { h: new Float64Array(BAKE[g].N ** 2), patches: [] }]));
  const n = Math.max(1, Math.min(16, os.availableParallelism?.() ?? os.cpus().length));
  console.log(`terrain bake: ${jobs.length} bands on ${n} threads…`);
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((ok, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url));
    const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.terminate().then(ok); };
    w.on('message', (m) => {
      if (m.ready) return feed();
      const r = res[m.g];
      r.h.set(new Float64Array(m.h), m.j0 * BAKE[m.g].N);
      r.patches.push(...m.patches);
      feed();
    });
    w.on('error', fail);
  })));
  const grids = GRIDS.map((g) => {
    const q = new Int32Array(BAKE[g].N ** 2), h = res[g].h;
    for (let k = 0; k < q.length; k++) q[k] = Math.round(h[k] * SCALE[g]);
    return { N: BAKE[g].N, scale: SCALE[g], q, skip: holeTest(BAKE[g]), patches: res[g].patches.sort((a, b) => a[0] - b[0]) };
  });
  const gz = gzipSync(encodeFile(grids), { level: 9 });
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT + '.tmp', gz);
  renameSync(OUT + '.tmp', OUT);
  writeFileSync(STAMP, stamp);
  console.log(`terrain bake: ${(gz.length / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s (${grids.map((g, i) => `${GRIDS[i]} ${g.patches.length} bore patches`).join(', ')})`);
} else {
  const { landAt: heightAt, TRACKS } = await import(mod('world.js'));
  const { BAKE } = await import(mod('bakers.js'));
  const { holeTest } = await import(mod('bakecodec.js'));
  // the bores only change heightAt next to a line where it isn't open (see heightAt): look again only there
  const nearBore = (x, z) => TRACKS.some((T) => { const m = T.path.near(x, z); return m && m.d < 34 && !T.openS(m.s); });
  parentPort.on('message', ({ g, j0, j1 }) => {
    const b = BAKE[g], N = b.N, hole = holeTest(b), h = new Float64Array((j1 - j0) * N), patches = [];
    // the terrain mesh: N vertices across INNER_HALF × 2; the rings: S metres apart
    const step = g === 'height' ? (b.half * 2) / (N - 1) : b.S;
    for (let j = j0; j < j1; j++) for (let i = 0; i < N; i++) {
      if (hole && hole(i, j)) continue;
      const x = -b.half + i * step, z = -b.half + j * step, k = (j - j0) * N + i;
      h[k] = heightAt(x, z);
      if (nearBore(x, z)) { const h2 = heightAt(x, z, false); if (h2 !== h[k]) patches.push([j * N + i, h2]); }
    }
    parentPort.postMessage({ g, j0, h: h.buffer, patches }, [h.buffer]);
  });
  parentPort.postMessage({ ready: true });
}
