import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

// the build's name in error reports and play stats: date + commit
const commit = (process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || (() => {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'local'; }
})()).slice(0, 7);

export default defineConfig({
  base: './',
  // the bake workers are ES modules (src/bakepool.js makes them from the worker's bundled URL)
  worker: { format: 'es' },
  define: { __GAON_BUILD__: JSON.stringify(`${new Date().toISOString().slice(0, 10)}-${commit}`) },
});
