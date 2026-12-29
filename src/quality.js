// Picture quality chosen for the computer, on a first visit: a first guess from the graphics chip (its name, as
// the browser reports it), the processor's cores, the memory and how many pixels the screen asks for — then,
// in the first stretch of the walk, a look at how fast the frames really come, stepping down one level if they're
// very slow (or up once, if there is plenty to spare). A choice made in Settings is never overridden.
export const ORDER = ['low', 'medium', 'high'];
export const LABEL = { low: 'Low', medium: 'Medium', high: 'High' };

// the chip's name, from the renderer's own context
export function gpuName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  } catch { return ''; }
}

const step = (p, d) => ORDER[Math.max(0, Math.min(ORDER.length - 1, ORDER.indexOf(p) + d))];
const cap = (p, max) => (ORDER.indexOf(p) > ORDER.indexOf(max) ? max : p);

// The first guess. Returns { preset, tier } — tier is the chip's own class before the other limits.
export function pickPreset({ gpu = '', cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory, w = screen.width, h = screen.height, dpr = devicePixelRatio || 1 } = {}) {
  const g = gpu.replace(/\(R\)|\(TM\)|®|™/gi, '').replace(/\s+/g, ' ');
  let tier, strong = false;
  if (!g) tier = 'medium';
  // drawn on the processor, not a graphics chip: as light as it gets
  else if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen|vmware|virtualbox|parallels/i.test(g)) tier = 'low';
  // phone and tablet chips (someone who chose to try anyway)
  else if (/mali|adreno|powervr|apple a\d+|videocore/i.test(g)) tier = 'low';
  // Apple silicon: the Pro / Max / Ultra chips are strong; the base chips do well at modest sizes
  else if (/apple m\d+ (pro|max|ultra)/i.test(g)) { tier = 'high'; strong = true; }
  else if (/apple m\d+/i.test(g)) tier = /apple m[3-9]/i.test(g) ? 'high' : 'medium';
  else if (/apple gpu|apple/i.test(g)) tier = cores >= 8 ? 'medium' : 'low'; // (Safari hides which chip)
  // NVIDIA: the gaming and workstation cards are strong; MX and old GT chips are laptop-weak
  else if (/nvidia|geforce|quadro|rtx|gtx/i.test(g)) {
    if (/\bmx\s?\d|geforce (gt|9\d\d|8\d\d|7\d\d|6\d\d|4\d\d|3\d\d)\b|gt \d{3}\b|nvs|quadro (k|fx)/i.test(g)) tier = 'low';
    else if (/gtx (9[5-9]0|1050)|quadro (p|m)\d/i.test(g)) tier = 'medium';
    else { tier = 'high'; strong = /rtx|gtx (10[6-8]0|16[5-6]0)/i.test(g); }
  }
  // AMD: discrete RX cards are strong (the small ones middling); integrated Vega and "Radeon Graphics" are not
  else if (/radeon|amd|ati/i.test(g)) {
    if (/rx ?(5[5-9]00|6[4-9]00|7[6-9]00|9\d{3})|rx ?(vega|5[6-9]\d\b)|radeon pro (5[3-9]\d\d|w\d)|radeon vii/i.test(g)) { tier = 'high'; strong = /rx ?(6[7-9]00|7[7-9]00|9\d{3})/i.test(g); }
    else if (/rx ?(4[6-9]0|5[5-9]0|6[0-5]00)|radeon pro (5\d\d|4\d\d|5[0-2]\d\d)|radeon (6[6-9]0|7[6-9]0|8[6-9]0)m/i.test(g)) tier = 'medium';
    else tier = 'low'; // Vega 3–11, "Radeon Graphics" (the APUs), older R5/R7/HD
  }
  // Intel: Arc cards are strong, Iris Xe middling, the older HD / UHD / Iris chips light
  else if (/intel|iris|uhd|hd graphics/i.test(g)) {
    if (/arc a[5-7]\d\d|arc\(?\s?b/i.test(g)) tier = 'high';
    else if (/iris xe|arc|xe graphics|iris plus graphics 6\d\d/i.test(g)) tier = 'medium';
    else tier = 'low';
  } else tier = 'medium';

  let preset = tier;
  // a few cores or little memory hold even a good chip back (the world is built and run on the processor)
  if (cores <= 2) preset = 'low'; else if (cores <= 4) preset = cap(preset, 'medium');
  if (mem && mem <= 2) preset = 'low'; else if (mem && mem <= 4) preset = cap(preset, 'medium');
  // a big, sharp screen asks the chip for many more pixels (each level draws at up to its own sharpness: the
  // same caps as QUALITY in main.js)
  const PR = { high: 1.5, medium: 1.15, low: 0.85 };
  if (!strong && w * h * Math.min(dpr, PR[preset]) ** 2 > 5.2e6) preset = step(preset, -1);
  return { preset, tier };
}

// The look at the real frame rate, early in the walk. Frames are measured in windows of a few seconds, once the
// world has settled (shaders, uploads and the first streaming make the first moments slow on any computer). The
// picture is what the game is about, so it's only ever lowered for a computer that is really struggling — two
// windows running with a median under ~24 fps (a steady 30 is fine) — and by one level at most from the first
// guess: a good computer never ends up on Low. A guessed level can also go up once, with plenty to spare, and back
// down if that proves too much. Nothing measured here is kept: the next visit starts from the guess again, so a busy
// moment can't spoil the picture for good.
const SETTLE = 9, WINDOW = 5000, SLOW = 42, UNTIL = 40;
export class AutoTune {
  constructor({ get, set, enabled }) {
    this.get = get; this.set = set; this.on = enabled;
    this.t = 0; this.win = []; this.cpu = []; this.wasUp = false; this.downs = 0; this.slow = 0;
  }
  stop() { this.on = false; }
  // dt: seconds since the last frame (real, unclamped); cpuMs: the frame's own work; atMaxRes: not scaled down
  frame(dtReal, cpuMs, atMaxRes) {
    if (!this.on) return;
    if (dtReal > 0.5) { this.win.length = 0; this.cpu.length = 0; return; } // (a hitch or a pause: start the window again)
    this.t += dtReal;
    if (this.t < SETTLE) return;
    this.win.push(dtReal * 1000); this.cpu.push(cpuMs); this.atMax = (this.atMax ?? true) && atMaxRes;
    const span = this.win.reduce((a, b) => a + b, 0);
    if (span < WINDOW) return;
    const s = [...this.win].sort((a, b) => a - b), med = s[s.length >> 1], p90 = s[Math.floor(s.length * 0.9)];
    const cpu = [...this.cpu].sort((a, b) => a - b)[this.cpu.length >> 1];
    this.win.length = 0; this.cpu.length = 0; const atMax = this.atMax; this.atMax = true;
    const cur = this.get();
    this.last = { med: +med.toFixed(1), p90: +p90.toFixed(1), cpu: +cpu.toFixed(1), preset: cur };
    this.slow = med > SLOW ? this.slow + 1 : 0;
    if (this.slow >= 2 && cur !== 'low') {
      this.set(step(cur, -1), 'down');
      this.downs++; this.on = false; // (one level, and no more changes)
    } else if (!this.slow && !this.wasUp && cur !== 'high' && atMax && p90 < 17.8 && cpu < 6) {
      this.wasUp = true; // (at the screen's full rate with the frame's own work small: one level up, then watch)
      this.set(step(cur, 1), 'up');
    } else if (this.t > UNTIL) this.on = false;
  }
}
