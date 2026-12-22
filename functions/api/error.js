// POST /api/error — a JavaScript error, an unhandled promise rejection, an error inside the game's
// frame loop, or a lost WebGL context. At most 25 rows per session; 16 KB per message.
import { guard, reply, str, device, today, isTest } from '../_shared/common.js';

const MAX_PER_SESSION = 25;
const KINDS = new Set(['error', 'rejection', 'frame', 'webgl', 'test']);

export async function onRequest({ request, env }) {
  const g = await guard(request, { limit: 16384, rate: 8 });
  if (g.res) return g.res;
  const { body: b, sid } = g;
  if (!env.DB) return reply(503);
  const message = str(b.message, 500);
  if (!message) return reply(400);
  const kind = KINDS.has(b.kind) ? b.kind : 'error';
  const now = Date.now();
  const { browser, os } = device(request);
  // (the stack: first lines only, and without the page's own address, which is the same for everyone)
  const origin = new URL(request.url).origin;
  const stack = str(b.stack, 4000)?.split(origin).join('').split('\n').slice(0, 12).join('\n').slice(0, 2000) ?? null;
  try {
    const r = await env.DB.prepare(
      `INSERT INTO errors (sid, at, day, kind, message, stack, build, gpu, browser, os, test)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT count(*) FROM errors WHERE sid = ?) < ${MAX_PER_SESSION}`,
    ).bind(sid, now, today(now), kind, message, stack, str(b.build, 40), str(b.gpu, 160), browser, os, isTest(request, b), sid).run();
    if (r.meta?.changes) await env.DB.prepare('UPDATE sessions SET errors = errors + 1 WHERE sid = ?').bind(sid).run();
  } catch (e) {
    console.error('error insert failed', e?.message);
    return reply(500);
  }
  return reply(204);
}
