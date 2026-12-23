// The front door. This little script is all the page loads at first: it checks that the visitor is on a computer
// that can draw the village, and only then loads the game itself (src/main.js — Three.js, the bake workers and
// some 2.5 GB of world). A phone or tablet gets a friendly note to open the link on a computer instead (the
// game would only crash it), with a way to try anyway; a browser without WebGL 2 gets what to do about it.
import { showScreen, copyLink } from './screen.js';
import { startBakes } from './bakepool.js';
import { startSculpting } from './sculptpool.js';

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mq = (q) => { try { return matchMedia(q).matches; } catch { return false; } };

// A phone or a tablet? Its own name for itself first (iPads that call themselves a Mac give themselves away by
// their touch points), then — for anything else — how it is used: only a finger to point with, nothing that
// can hover, and a small screen. A touchscreen laptop has a trackpad or a mouse too (a fine pointer that
// hovers), so it is never caught.
export function detectDevice() {
  const ua = navigator.userAgent || '';
  const uaData = navigator.userAgentData;
  const phoneUA = /iPhone|iPod|Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini|Android.+Mobile|Mobile.+Firefox|webOS/i.test(ua) || uaData?.mobile === true;
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // (a real Mac reports no touch points)
  const tabletUA = /iPad|Tablet|Silk|Kindle|PlayBook|Android(?!.+Mobile)/i.test(ua) || iPadOS;
  const coarseOnly = mq('(pointer: coarse)') && !mq('(any-pointer: fine)') && !mq('(any-hover: hover)');
  const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height);
  const smallScreen = short < 820 && long < 1400;
  if (phoneUA) return 'phone';
  if (tabletUA) return 'tablet';
  if (coarseOnly && smallScreen) return short < 600 ? 'phone' : 'tablet';
  return 'desktop';
}

// WebGL 2, and which graphics chip draws it (the game picks its picture quality from that)
export function probeGL() {
  const out = { webgl2: false, gpu: '', vendor: '' };
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return out;
    out.webgl2 = true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    out.gpu = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    out.vendor = String((ext && gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // (let the probe's context go straight away)
  } catch { /* no WebGL at all */ }
  return out;
}

const HEAD = `<h1>Marigold Vale</h1><div class="gs-sub">a village game</div>`;
const PIC = `<img class="gs-pic" src="./start-bg.jpg" alt="The village from above: tiled and thatched houses, a dirt road, a bus and palm trees">`;

function phoneScreen(kind, go) {
  const url = location.href.split('#')[0];
  const el = showScreen(`${HEAD}${PIC}
    <h2>Marigold Vale is a desktop game</h2>
    <p>The village is a big 3D world that needs a computer — a keyboard, a mouse and a proper graphics chip.
    Open this link on a laptop or desktop computer to take the walk.</p>
    <div class="gs-btns"><button class="gs-main" id="gs-copy">Copy link</button>${navigator.share ? '<button class="gs-alt" id="gs-share">Send to my computer…</button>' : ''}</div>
    <div class="gs-url">${esc(url)}</div>
    <a class="gs-try" id="gs-try" role="button">Try anyway on this ${kind} (it may be very slow, or close the page)</a>`);
  const copy = el.querySelector('#gs-copy');
  copy.addEventListener('click', async () => {
    const ok = await copyLink(url);
    copy.textContent = ok ? 'Link copied ✓' : 'Press and hold the link below to copy it';
    setTimeout(() => { copy.textContent = 'Copy link'; }, 2600);
  });
  el.querySelector('#gs-share')?.addEventListener('click', () => {
    navigator.share({ title: 'Marigold Vale — a peaceful village game in your browser', text: 'Open this on a computer:', url }).catch(() => {});
  });
  el.querySelector('#gs-try').addEventListener('click', () => {
    try { sessionStorage.setItem('gaon.tryAnyway', '1'); } catch { /* fine */ }
    go();
  });
}

function noGLScreen() {
  const el = showScreen(`${HEAD}${PIC}
    <h2>Your browser can’t draw the village</h2>
    <p>Marigold Vale needs WebGL 2 — 3D graphics in the browser — and it’s switched off or not available here. Usually it’s an easy fix:</p>
    <ul>
      <li><b>Update your browser</b> to its latest version.</li>
      <li><b>Chrome or Edge:</b> Settings → System → turn on “Use graphics acceleration when available”, then relaunch.</li>
      <li><b>Firefox:</b> Settings → General → Performance → untick “Use recommended performance settings” and tick “Use hardware acceleration when available”.</li>
      <li><b>Try another browser:</b> a recent Chrome, Edge or Firefox, or Safari 15 or newer.</li>
      <li>Updating your computer’s graphics drivers can help too.</li>
    </ul>
    <div class="gs-btns"><button class="gs-main" id="gs-again">Try again</button><button class="gs-alt" id="gs-copy">Copy link</button></div>`);
  el.querySelector('#gs-again').addEventListener('click', () => location.reload());
  const copy = el.querySelector('#gs-copy');
  copy.addEventListener('click', async () => { copy.textContent = (await copyLink()) ? 'Link copied ✓' : 'Copy the address bar'; setTimeout(() => { copy.textContent = 'Copy link'; }, 2600); });
}

let launched = false;
function launch(gl) {
  if (launched) return;
  launched = true;
  document.getElementById('gscreen')?.remove();
  window.__gaonGate = { device, gpu: gl.gpu, vendor: gl.vendor, tried: device !== 'desktop' };
  // the terrain's bakes take longest of all: begun at once on the other cores, while the game itself loads
  window.__gaonBakes = startBakes(['height', 'color', 'ringA', 'ringB', 'grass', 'map']);
  startSculpting(); // (and the people and animals: see sculptpool.js)
  import('./main.js');
}

const device = detectDevice();
let tried = false;
try { tried = sessionStorage.getItem('gaon.tryAnyway') === '1'; } catch { /* private mode */ }
const check = () => { const gl = probeGL(); if (gl.webgl2) launch(gl); else noGLScreen(); };
if (device !== 'desktop' && !tried) phoneScreen(device, check);
else check();
