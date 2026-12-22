// Anonymous play logging and error reporting, sent to /api/log, /api/error and /api/feedback (Cloudflare
// Pages Functions + D1, see functions/ and migrations/).
//
// What it keeps: a random session id that lives only in this tab's memory (no cookie, nothing in
// localStorage), the screen, language, GPU, core count, memory and connection type, the referring site's
// name and a ?utm= tag, load times, frames per second, seconds in each vehicle and region, how often each
// small action is used, and errors. Cloudflare adds country, region, city and time zone; the IP address is
// never stored. Nothing is sent from localhost (add ?log=1 to test) or when the browser asks not to be
// tracked (Do Not Track / Global Privacy Control).
//
// Cost: one tiny requestAnimationFrame callback (a counter), a one-second timer, and about one small
// request a minute.

/* global __GAON_BUILD__ */
const BUILD = typeof __GAON_BUILD__ !== 'undefined' ? __GAON_BUILD__ : 'dev';
const query = new URLSearchParams(location.search);
const host = location.hostname;
const LOCAL = location.protocol === 'file:' || /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.)/.test(host);
const NO_API = /\.github\.io$/.test(host); // (the old GitHub Pages copy has no /api)
const DNT = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
const ON = !DNT && !NO_API && (!LOCAL || query.has('log'));
const TEST = query.get('log') === 'test' || LOCAL ? 1 : 0;
const API = '/api/';

const sid = (() => {
  const a = new Uint8Array(15);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-6);
})();

const S = {
  funnel: 0, play: 0, started: false, keyed: false,
  veh: Object.create(null), reg: Object.create(null), act: Object.create(null),
  nVeh: 0, nReg: 0, nAct: 0,
  t: {}, gpu: null, quality: null, qauto: null,
  fpsHist: new Uint16Array(241), fpsMin: [], minuteFps: [],
  lastSum: 0, dirty: true, friends: 0, errors: 0, errSeen: new Set(),
};
let watchFn = null;

// ---------------- sending ----------------
function post(path, data, beacon = false) {
  const body = JSON.stringify(data);
  try {
    if (beacon && navigator.sendBeacon && navigator.sendBeacon(API + path, body)) return Promise.resolve(true);
    return fetch(API + path, { method: 'POST', body, keepalive: body.length < 60000, headers: { 'content-type': 'text/plain;charset=UTF-8' }, credentials: 'omit' })
      .then((r) => r.ok, () => false);
  } catch { return Promise.resolve(false); }
}

function deviceInfo() {
  const c = navigator.connection;
  let ref = null;
  try { if (document.referrer) { const r = new URL(document.referrer); if (r.host !== location.host) ref = r.hostname; } } catch { /* fine */ }
  return {
    sw: screen.width, sh: screen.height, dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    lang: navigator.language, cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory,
    conn: c?.effectiveType, ref, utm: query.get('utm') || query.get('utm_source') || query.get('ref'), shared: query.has('at'),
  };
}

function gfxInfo() {
  const g = window.__gaon;
  const gfx = g?.gfx;
  if (gfx?.gpu) S.gpu = String(gfx.gpu);
  if (!S.gpu && g?.renderer) {
    try {
      const gl = g.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      S.gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 160);
    } catch { /* fine */ }
  }
  if (gfx?.preset) { S.quality = gfx.preset; S.qauto = !!gfx.auto; } else {
    try { S.quality = JSON.parse(localStorage.getItem('gaon.settings') || '{}').quality || 'high'; } catch { S.quality = 'high'; }
  }
  let pr = null;
  try { pr = Math.round(g.renderer.getPixelRatio() * 100) / 100; } catch { /* fine */ }
  return { gpu: S.gpu, quality: S.quality, qauto: S.qauto ?? undefined, pr };
}

function fpsStats() {
  let n = 0;
  for (let i = 0; i < S.fpsHist.length; i++) n += S.fpsHist[i];
  if (!n) return {};
  const at = (q) => { let k = 0; for (let i = 0; i < S.fpsHist.length; i++) { k += S.fpsHist[i]; if (k >= q * n) return i; } return 240; };
  return { fps_med: at(0.5), fps_low: at(0.05), fpsm: S.minuteFps };
}

function snapshot(t) {
  return {
    sid, t, build: BUILD, test: TEST || undefined, funnel: S.funnel, play_s: S.play,
    ...deviceInfo(), ...gfxInfo(), ...S.t, ...fpsStats(),
    veh: S.veh, reg: S.reg, act: S.act,
  };
}

function send(t, beacon = false) {
  if (!ON) return;
  S.dirty = false;
  post('log', snapshot(t), beacon);
}

const step = (n) => { if (n > S.funnel) { S.funnel = n; return true; } return false; };

// ---------------- counting ----------------
function bump(map, key, by, which) {
  if (!key) return;
  if (map[key] === undefined) { if (S[which] >= 60) return; S[which]++; map[key] = 0; }
  map[key] += by;
  S.dirty = true;
}

// an E-action's label ("make a pan of tea · ₹10", "sit and fish in the canal") as a short stable name
function actionName(ask) {
  const s = String(ask).replace(/ ·.*$/, '').replace(/\(.*?\)/g, '').replace(/[^a-z' -]/gi, '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (/tea|chai/.test(s)) return 'chai';
  if (/cricket/.test(s)) return 'cricket';
  if (/puffed rice/.test(s)) return 'feed the fish';
  if (/fish/.test(s)) return 'fishing';
  if (/giant wheel|swinging boat/.test(s)) return 'mela ride';
  if (/^buy /.test(s)) return 'buy a snack';
  return s.slice(0, 40) || 'other';
}

// frames: a counter per frame, read once a second (the tab's own frame loop keeps going as long as it's visible)
let frames = 0;
const countFrame = () => { frames++; requestAnimationFrame(countFrame); };

let lastTick = performance.now();
function tick() {
  const now = performance.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  const f = frames; frames = 0;
  if (!S.started || document.hidden || dt > 3) return; // (a throttled background timer: not play)
  S.play++;
  S.dirty = true;
  const fps = Math.min(240, Math.round(f / dt));
  S.fpsHist[fps]++;
  S.fpsMin.push(fps);
  if (S.fpsMin.length >= 60) {
    const a = S.fpsMin.slice().sort((x, y) => x - y);
    if (S.minuteFps.length < 120) S.minuteFps.push([a[a.length >> 1], a[0]]);
    S.fpsMin.length = 0;
  }
  if (watchFn) {
    try {
      const w = watchFn();
      bump(S.veh, w.vehicle, 1, 'nVeh');
      bump(S.reg, w.region, 1, 'nReg');
      if (w.friends > S.friends) bump(S.act, 'friend made', w.friends - S.friends, 'nAct');
      S.friends = w.friends ?? S.friends;
    } catch { /* never let logging break anything */ }
  }
  const milestone = (S.play === 60 && step(3)) || (S.play === 300 && step(4)) || (S.play === 900 && step(5));
  if (milestone || S.play - S.lastSum >= 60) { S.lastSum = S.play; send('sum'); }
}

// ---------------- errors ----------------
function reportError(kind, err, extra) {
  if (!ON || S.errors >= 10) return;
  const message = String((err && (err.message || err.reason)) || err || 'unknown').slice(0, 500);
  if (/^Script error\.?$|ResizeObserver loop/.test(message)) return; // (no detail / harmless browser noise)
  const key = kind + '|' + message.slice(0, 200);
  if (S.errSeen.has(key)) return;
  S.errSeen.add(key);
  S.errors++;
  const stack = (err && err.stack ? String(err.stack) : extra || '').slice(0, 4000);
  post('error', { sid, kind, message, stack, build: BUILD, gpu: S.gpu, test: TEST || undefined });
}

// ---------------- the public face ----------------
export const tele = {
  get on() { return ON; },
  sid,
  build: BUILD,
  // main.js gives a function returning { vehicle, region, friends } — read once a second while playing
  watch(fn) { watchFn = fn; },
  // the start button is ready: load times
  ready({ loadTimes } = {}) {
    const t = Math.round(performance.now());
    const mod = loadTimes?.[0]?.[1];
    S.t.t_ready = t;
    if (typeof mod === 'number') { S.t.t_modules = mod; S.t.t_world = t - mod; }
    step(1);
    send('ready');
  },
  // the player pressed start
  begin() {
    if (S.started) return;
    S.started = true;
    S.t.t_begin = Math.round(performance.now());
    step(1);
    lastTick = performance.now(); frames = 0;
    send('begin');
  },
  // an E-action, by its label
  act(ask) { bump(S.act, actionName(ask), 1, 'nAct'); },
  // a named counter: 'crash', 'honk', 'map open', 'share', 'photo', 'postcard found'…
  count(name) { bump(S.act, name, 1, 'nAct'); },
  error: reportError,
  // what the feedback form sends; resolves true when it arrived (sent even if logging is off: the player asked)
  feedback(message, contact, where) {
    const w = (() => { try { return watchFn?.() ?? {}; } catch { return {}; } })();
    return post('feedback', { sid, message, contact, test: TEST || undefined, context: { where, region: w.region, vehicle: w.vehicle, play_s: S.play, build: BUILD } });
  },
  get stats() { return snapshot('peek'); },
};

if (ON) {
  send('open');
  requestAnimationFrame(countFrame);
  setInterval(tick, 1000);
  addEventListener('keydown', () => { if (S.started && !S.keyed) { S.keyed = true; if (step(2)) send('key'); } }, { passive: true });
  // leaving (closing the tab, switching away): one last summary, by beacon so it survives the page going away
  const leave = () => { if (S.dirty) send('end', true); };
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
  addEventListener('error', (e) => reportError('error', e.error || e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : ''));
  addEventListener('unhandledrejection', (e) => reportError('rejection', e.reason));
  // (the event doesn't bubble, so listen on the way down)
  addEventListener('webglcontextlost', () => reportError('webgl', 'WebGL context lost'), true);
  if (query.has('log')) window.__gaonTele = tele;
}
