// Shared helpers for the /api/* Pages Functions: same-origin checks, size-limited JSON bodies,
// a coarse browser/OS from the user agent, and Cloudflare's location fields (never the IP).

export const SID_RE = /^[a-z0-9]{16,32}$/;

// best-effort per-isolate rate limit: at most `max` requests per `win` ms for one key (a session id).
// (Isolates are short-lived and many, so this only stops a single tab or script hammering; the
// per-session caps in the database do the rest.)
const buckets = new Map();
export function rateLimited(key, max, win = 10_000) {
  const now = Date.now();
  if (buckets.size > 5000) for (const [k, b] of buckets) if (now - b.t > win) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || now - b.t > win) { buckets.set(key, { t: now, n: 1 }); return false; }
  return ++b.n > max;
}

export const reply = (status, body = null) => new Response(body ? JSON.stringify(body) : null, {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

// Same-origin only: a browser always sends Origin on a POST (fetch and sendBeacon alike); reject any
// other site. Requests with no Origin at all (curl, scripts) are let through to the other checks.
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

// Read a JSON body of at most `limit` bytes. Accepts text/plain (what sendBeacon sends) or application/json.
export async function readJson(request, limit) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > limit) return { error: 413 };
  const text = await request.text();
  if (text.length > limit) return { error: 413 };
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? { body: v } : { error: 400 };
  } catch { return { error: 400 }; }
}

// common entry for every endpoint: method, origin, size, session id, rate limit
export async function guard(request, { limit, rate = 12 }) {
  if (request.method === 'OPTIONS') return { res: new Response(null, { status: 204 }) }; // (no CORS headers: same-origin only)
  if (request.method !== 'POST') return { res: reply(405) };
  if (!sameOrigin(request)) return { res: reply(403) };
  const { body, error } = await readJson(request, limit);
  if (error) return { res: reply(error) };
  const sid = typeof body.sid === 'string' && SID_RE.test(body.sid) ? body.sid : null;
  if (!sid) return { res: reply(400) };
  if (rateLimited(sid, rate)) return { res: reply(429) };
  return { body, sid };
}

// helpers to clean values from the client
export const str = (v, max) => (typeof v === 'string' && v.length ? v.slice(0, max) : null);
export const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
export const int = (v, lo, hi) => { const n = num(v, lo, hi); return n === null ? null : Math.round(n); };
// a small {key: number} map: at most `maxKeys` entries, keys trimmed, values clamped
export function smallMap(v, maxKeys = 60, maxVal = 1e7) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {};
  let n = 0;
  for (const [k, x] of Object.entries(v)) {
    if (n >= maxKeys) break;
    const val = num(x, 0, maxVal);
    if (val === null || !k) continue;
    out[String(k).slice(0, 64)] = Math.round(val);
    n++;
  }
  return n ? JSON.stringify(out) : null;
}

export function where(request) {
  const cf = request.cf || {};
  return { country: str(cf.country, 8), region: str(cf.region, 64), city: str(cf.city, 64), timezone: str(cf.timezone, 64) };
}

// coarse browser and OS from the user agent (the UA string itself is not stored)
export function device(request) {
  const ua = request.headers.get('user-agent') || '';
  let browser = 'Other', m;
  if ((m = ua.match(/Edg\/(\d+)/))) browser = `Edge ${m[1]}`;
  else if ((m = ua.match(/OPR\/(\d+)/))) browser = `Opera ${m[1]}`;
  else if ((m = ua.match(/Firefox\/(\d+)/))) browser = `Firefox ${m[1]}`;
  else if ((m = ua.match(/Chrome\/(\d+)/))) browser = `Chrome ${m[1]}`;
  else if ((m = ua.match(/Version\/(\d+)[.\d]* .*Safari\//))) browser = `Safari ${m[1]}`;
  let os = 'Other';
  if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  if (/HeadlessChrome|bot|crawler|spider/i.test(ua)) browser = 'Bot ' + browser;
  return { browser, os };
}

export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

// test traffic: preview deployments (<hash or branch>.the-village-game.pages.dev), localhost, or ?log=test in the page
export function isTest(request, body) {
  const host = new URL(request.url).hostname;
  return body?.test === 1 || /^localhost$|^127\./.test(host) || (host.endsWith('.pages.dev') && host.split('.').length > 3) ? 1 : 0;
}
