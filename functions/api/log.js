// POST /api/log — one anonymous session row, upserted by each message from src/telemetry.js
// (page opened, loaded, started, first key, a summary every minute, and on leaving).
// Body: text/plain or application/json, at most 8 KB. Each message carries the running totals, so a
// lost message costs nothing and a repeated one changes nothing.
import { guard, reply, str, num, int, smallMap, where, device, today, isTest } from '../_shared/common.js';

const MAX_HITS = 400; // messages per session (about 6 hours of play at one a minute)

// column -> how a later message updates it: 'new' (latest non-null wins), 'old' (first non-null wins), 'max'
const COLS = {
  build: 'new', country: 'old', region: 'old', city: 'old', timezone: 'old', browser: 'old', os: 'old',
  screen_w: 'new', screen_h: 'new', dpr: 'new', lang: 'old', gpu: 'new', cores: 'old', memory: 'old', connection: 'new',
  referrer: 'old', utm: 'old', shared_link: 'max', quality: 'new', quality_auto: 'new', pixel_ratio: 'new',
  t_modules: 'old', t_ready: 'old', t_world: 'old', t_begin: 'old',
  fps_med: 'new', fps_low: 'new', fps_minutes: 'new', funnel: 'max', vehicles: 'new', regions: 'new', actions: 'new', test: 'max',
};

function fpsMinutes(v) {
  if (!Array.isArray(v)) return null;
  const out = v.slice(-120).filter((p) => Array.isArray(p) && p.length === 2).map(([a, b]) => [num(a, 0, 300) ?? 0, num(b, 0, 300) ?? 0].map((x) => Math.round(x)));
  return out.length ? JSON.stringify(out) : null;
}

export async function onRequest({ request, env }) {
  const g = await guard(request, { limit: 8192 });
  if (g.res) return g.res;
  const { body: b, sid } = g;
  if (!env.DB) return reply(503);
  const now = Date.now();
  const kind = str(b.t, 8);
  const v = {
    build: str(b.build, 40),
    ...where(request), ...device(request),
    screen_w: int(b.sw, 0, 20000), screen_h: int(b.sh, 0, 20000), dpr: num(b.dpr, 0, 8), lang: str(b.lang, 24),
    gpu: str(b.gpu, 160), cores: int(b.cores, 0, 256), memory: num(b.mem, 0, 1024), connection: str(b.conn, 12),
    referrer: str(b.ref, 100), utm: str(b.utm, 60), shared_link: b.shared ? 1 : 0,
    quality: str(b.quality, 16), quality_auto: typeof b.qauto === 'boolean' ? +b.qauto : null, pixel_ratio: num(b.pr, 0, 8),
    t_modules: int(b.t_modules, 0, 6e5), t_ready: int(b.t_ready, 0, 6e5), t_world: int(b.t_world, 0, 6e5), t_begin: int(b.t_begin, 0, 864e5),
    fps_med: num(b.fps_med, 0, 300), fps_low: num(b.fps_low, 0, 300), fps_minutes: fpsMinutes(b.fpsm),
    funnel: int(b.funnel, 0, 5) ?? 0,
    vehicles: smallMap(b.veh, 40, 864e5), regions: smallMap(b.reg, 60, 864e5), actions: smallMap(b.act, 60, 1e5),
    test: isTest(request, b),
  };
  const play = int(b.play_s, 0, 864e5) ?? 0;
  const ended = kind === 'end' ? 1 : 0;
  const names = Object.keys(COLS);
  const sql = `INSERT INTO sessions (sid, first_seen, last_seen, day, play_s, ended, hits, ${names.join(', ')})
    VALUES (?, ?, ?, ?, ?, ?, 1, ${names.map(() => '?').join(', ')})
    ON CONFLICT(sid) DO UPDATE SET
      last_seen = excluded.last_seen,
      ended = excluded.ended,
      hits = hits + 1,
      -- (never more play than the time since the session began, plus a little slack)
      play_s = max(play_s, min(excluded.play_s, (excluded.last_seen - first_seen) / 1000 + 90)),
      ${names.map((c) => `${c} = ${COLS[c] === 'new' ? `coalesce(excluded.${c}, ${c})` : COLS[c] === 'old' ? `coalesce(${c}, excluded.${c})` : `max(${c}, excluded.${c})`}`).join(',\n      ')}
    WHERE sessions.hits < ${MAX_HITS} AND excluded.last_seen - sessions.first_seen < 172800000`;
  // a brand-new session can't claim much play yet
  const params = [sid, now, now, today(now), Math.min(play, 120), ended, ...names.map((c) => v[c])];
  try {
    await env.DB.prepare(sql).bind(...params).run();
  } catch (e) {
    console.error('log insert failed', e?.message);
    return reply(500);
  }
  return reply(204);
}
