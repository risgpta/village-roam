// POST /api/feedback — a note from the About panel: the message, an optional contact the player chose
// to type, and where in the game they were. At most 5 per session; 8 KB per message.
import { guard, reply, str, where, device, today, isTest } from '../_shared/common.js';

const MAX_PER_SESSION = 5;

export async function onRequest({ request, env }) {
  const g = await guard(request, { limit: 8192, rate: 3 });
  if (g.res) return g.res;
  const { body: b, sid } = g;
  if (!env.DB) return reply(503);
  const message = str(typeof b.message === 'string' ? b.message.trim() : null, 3000);
  if (!message || message.length < 2) return reply(400, { error: 'empty' });
  const contact = str(typeof b.contact === 'string' ? b.contact.trim() : null, 200);
  const ctx = b.context && typeof b.context === 'object' ? b.context : {};
  const { browser, os } = device(request);
  const context = JSON.stringify({
    where: str(ctx.where, 20), region: str(ctx.region, 80), vehicle: str(ctx.vehicle, 30),
    play_s: typeof ctx.play_s === 'number' ? Math.round(ctx.play_s) : null, build: str(ctx.build, 40), browser, os,
  });
  const now = Date.now();
  try {
    await env.DB.prepare(
      `INSERT INTO feedback (sid, at, day, message, contact, context, country, test)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT count(*) FROM feedback WHERE sid = ?) < ${MAX_PER_SESSION}`,
    ).bind(sid, now, today(now), message, contact, context, where(request).country, isTest(request, b), sid).run();
  } catch (e) {
    console.error('feedback insert failed', e?.message);
    return reply(500);
  }
  return reply(204);
}
