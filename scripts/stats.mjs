#!/usr/bin/env node
// A quick look at Marigold Vale's play logs in D1 (Cloudflare), printed as plain tables.
//
//   node scripts/stats.mjs            # today (UTC)
//   node scripts/stats.mjs 7          # the last 7 days
//   node scripts/stats.mjs 1 --test   # include test/preview sessions (left out by default)
//
// Needs `npx wrangler login` once on this machine. Read-only: it only runs SELECTs.
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const days = Math.max(1, parseInt(args.find((a) => /^\d+$/.test(a)) ?? '1', 10));
const withTest = args.includes('--test');
const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
const S = `day >= '${since}'${withTest ? '' : ' AND test = 0'}`; // filter for sessions/errors/feedback

function q(sql) {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'gaon-logs', '--remote', '--json', '--command', sql], {
    encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out.slice(out.indexOf('[')))[0].results;
}

function table(title, rows) {
  console.log(`\n== ${title}`);
  if (!rows.length) { console.log('  (nothing yet)'); return; }
  const cols = Object.keys(rows[0]);
  const cell = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').slice(0, 70);
  const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => cell(r[c]).length)));
  console.log('  ' + cols.map((c, i) => c.padEnd(w[i])).join('  '));
  for (const r of rows) console.log('  ' + cols.map((c, i) => (typeof r[c] === 'number' ? cell(r[c]).padStart(w[i]) : cell(r[c]).padEnd(w[i]))).join('  '));
}

console.log(`Marigold Vale stats since ${since} (UTC)${withTest ? ', including test sessions' : ''}`);

table('Sessions', q(`SELECT count(*) AS sessions, sum(funnel >= 1) AS loaded, sum(funnel >= 2) AS playing,
  round(avg(CASE WHEN play_s > 0 THEN play_s END) / 60.0, 1) AS avg_play_min, round(sum(play_s) / 3600.0, 1) AS total_play_h,
  round(avg(t_ready) / 1000.0, 1) AS avg_load_s, sum(errors > 0) AS with_errors FROM sessions WHERE ${S}`));

table('Funnel (how far sessions got)', q(`SELECT
  count(*) AS opened, sum(funnel >= 1) AS loaded, sum(funnel >= 2) AS first_key, sum(funnel >= 3) AS min_1, sum(funnel >= 4) AS min_5, sum(funnel >= 5) AS min_15,
  sum(funnel = 0 AND ended = 1) AS left_while_loading FROM sessions WHERE ${S}`));

table('Top regions (minutes played)', q(`SELECT j.key AS region, round(sum(j.value) / 60.0, 1) AS minutes, count(*) AS sessions
  FROM sessions, json_each(sessions.regions) AS j WHERE ${S} GROUP BY j.key ORDER BY minutes DESC LIMIT 12`));

table('Vehicles (minutes)', q(`SELECT j.key AS vehicle, round(sum(j.value) / 60.0, 1) AS minutes, count(*) AS sessions
  FROM sessions, json_each(sessions.vehicles) AS j WHERE ${S} GROUP BY j.key ORDER BY minutes DESC LIMIT 15`));

table('Actions', q(`SELECT j.key AS action, sum(j.value) AS times, count(*) AS sessions
  FROM sessions, json_each(sessions.actions) AS j WHERE ${S} GROUP BY j.key ORDER BY times DESC LIMIT 20`));

table('Where players are', q(`SELECT coalesce(country, '?') AS country, count(*) AS sessions, round(avg(play_s) / 60.0, 1) AS avg_min
  FROM sessions WHERE ${S} GROUP BY country ORDER BY sessions DESC LIMIT 10`));

table('Came from', q(`SELECT coalesce(utm, '') AS utm, coalesce(referrer, '(direct)') AS referrer, count(*) AS sessions, sum(funnel >= 3) AS played_1min
  FROM sessions WHERE ${S} GROUP BY utm, referrer ORDER BY sessions DESC LIMIT 10`));

table('Browsers and systems', q(`SELECT browser, os, count(*) AS sessions, round(avg(fps_med)) AS fps, round(avg(t_ready) / 1000.0, 1) AS load_s
  FROM sessions WHERE ${S} GROUP BY browser, os ORDER BY sessions DESC LIMIT 10`));

table('GPUs (slowest first among the common ones)', q(`SELECT substr(gpu, 1, 60) AS gpu, count(*) AS sessions, round(avg(fps_med)) AS fps, round(avg(fps_low)) AS fps_low,
  group_concat(DISTINCT quality) AS quality FROM sessions WHERE ${S} AND gpu IS NOT NULL GROUP BY gpu ORDER BY sessions DESC, fps LIMIT 12`));

table('Errors', q(`SELECT kind, substr(message, 1, 70) AS message, count(*) AS times, count(DISTINCT sid) AS sessions, max(build) AS latest_build
  FROM errors WHERE ${S} GROUP BY kind, message ORDER BY times DESC LIMIT 10`));

table('Latest feedback', q(`SELECT datetime(at / 1000, 'unixepoch') AS at_utc, substr(message, 1, 70) AS message, coalesce(contact, '') AS contact, country
  FROM feedback WHERE ${S} ORDER BY at DESC LIMIT 10`));
console.log('');
