// The sound of the place. Everything is made here from arithmetic: there are no sound files.
//  - sound/recipes.js says how each sound is made (a bird's phrase, a bark, a horn, a clap of thunder), sound/bank.js
//    has them made in a worker and keeps them to hand
//  - this file is the listener's ear: it places each sound in the world — left or right, near or far (far sounds lose
//    their brightness as well as their loudness), out of doors, indoors, in a tunnel or a closed car — and mixes them
//  - sound/scape.js decides what is to be heard here and now: birds by the hour, the night, rain, the village, trains
//  - audio2.js: brakes, sirens, the army helicopter, fire and hoses
import { Bank } from './sound/bank.js';
// "Themes" (the sound menu) set the mix.
export const THEMES = {
  calm: { label: 'Calm afternoon', wind: 0.35, birds: 0.45, koel: 0.07, crickets: 0, cicada: 0.08, rain: 0, frogs: 0, owl: 0 },
  dawn: { label: 'Early-morning birds', wind: 0.08, birds: 1.8, koel: 1, crickets: 0, cicada: 0, rain: 0, frogs: 0, owl: 0 },
  insects: { label: 'Insects & crickets', wind: 0.15, birds: 0.05, koel: 0, crickets: 0.8, cicada: 0.25, rain: 0, frogs: 0.2, owl: 0.12 },
  wind: { label: 'Silence with wind', wind: 0.8, birds: 0.1, koel: 0, crickets: 0, cicada: 0, rain: 0, frogs: 0, owl: 0 },
  rain: { label: 'Rain & frogs', wind: 0.2, birds: 0, koel: 0, crickets: 0.1, cicada: 0, rain: 1, frogs: 0.8, owl: 0 },
  storm: { label: 'Wind & thunder', wind: 0.6, birds: 0, koel: 0, crickets: 0, cicada: 0, rain: 0, frogs: 0.1, owl: 0 },
  fog: { label: 'The hush of fog', wind: 0.04, birds: 0.12, koel: 0, crickets: 0, cicada: 0, rain: 0, frogs: 0, owl: 0.15 },
  heat: { label: 'Heat & cicadas', wind: 0.25, birds: 0.06, koel: 0.06, crickets: 0, cicada: 0.95, rain: 0, frogs: 0, owl: 0 },
  snow: { label: 'Snowy stillness', wind: 0.32, birds: 0.03, koel: 0, crickets: 0, cicada: 0, rain: 0, frogs: 0, owl: 0 },
};

// how loud each sound is when it's right beside you
const LV = {
  sparrow: 0.05, bulbul: 0.075, myna: 0.1, koel: 0.1, dove: 0.09, crow: 0.11, parakeet: 0.07, peacock: 0.13, rooster: 0.11, cluck: 0.07, barbet: 0.07, lapwing: 0.07, owl: 0.12,
  frog: 0.08, combfrog: 0.1, drip: 0.06, tap: 0.05, splash: 0.2,
  moo: 0.21, calf: 0.15, buffalo: 0.2, goat: 0.11, sheep: 0.11, bark: 0.27, cat: 0.12, neigh: 0.18, snort: 0.24, bray: 0.17, camel: 0.17, trumpet: 0.27, rumble: 0.1, langur: 0.14, chatter: 0.12,
  roar: 0.5, growl: 0.42, snarl: 0.38, saw: 0.42, howl: 0.12, jackal: 0.16, cackle: 0.16, deer: 0.2, hiss: 0.2,
  hoof: 0.14, clop: 0.2, step: 0.1, cowbell: 0.12, goatbell: 0.05, jingle: 0.05, bell: 0.2, gong: 0.14, cyclebell: 0.12,
  tock: 0.4, tink: 0.1, axe: 0.4, pot: 0.1, glass: 0.05, creak: 0.1, swing: 0.06, pump: 0.3, broom: 0.07, slap: 0.3, ball: 0.25,
  clack: 0.85, chuff: 0.36, whistle: 0.24,
  hornBike: 0.16, hornScooter: 0.13, hornCar: 0.19, hornJeep: 0.2, hornTractor: 0.15, hornErick: 0.11, hornBulb: 0.2, hornCart: 0.16, hornBus: 0.24, hornTruck: 0.24,
};
const STEADY = /^horn|^whistle|^cyclebell|^gong/; // (these keep their note: nothing wobbles their pitch)
// long steady sounds, each looped: [what, its colour ([filter, Hz, Q] in turn), playing speed, indoors-too]
const LOOPS = {
  windL: ['brown', [['lowpass', 400, 0.7]]], windR: ['brown', [['lowpass', 400, 0.7]]], rush: ['pink', [['bandpass', 900, 0.5]]],
  leafL: ['rustle', []], leafR: ['rustle', []], crop: ['rustle', [['highpass', 3200, 0.5]], 1.25], palm: ['rustle', [['lowpass', 4200, 0.7]], 0.62],
  wash: ['pink', [['highpass', 700, 0.5], ['lowpass', 6500, 0.5]]], dropsL: ['rainGround', []], dropsR: ['rainGround', []], pour: ['brown', [['lowpass', 260, 0.6]]],
  onLeaves: ['rainLeaves', []], onThatch: ['rainThatch', []], onTin: ['rainTin', []],
  crickA: ['cricketA', []], crickB: ['cricketB', []], crickC: ['cricketC', []], cicada: ['cicada', []], cicada2: ['cicada', [], 0.83],
  river: ['stream', []], riverLow: ['pink', [['lowpass', 420, 0.6]]],
  fallRoar: ['brown', [['lowpass', 220, 0.6]]], fallRush: ['falls', [['lowpass', 5200, 0.5]]], fallHiss: ['white', [['highpass', 3800, 0.4]]],
  roll: ['brown', [['lowpass', 160, 0.7]]], rail: ['pink', [['bandpass', 1400, 2.2]]], girder: ['brown', [['bandpass', 135, 3]]], steam: ['white', [['highpass', 2600, 0.6]]],
  stove: ['kettle', []], mot0: ['engDiesel', []], mot1: ['engPetrol', []], plough: ['engDiesel', [], 0.72],
  road: ['brown', [['bandpass', 260, 0.7]], 1, true], grit: ['pink', [['bandpass', 1400, 0.9]], 1, true], lap: ['pink', [['lowpass', 700, 1]], 1, true], chain: ['white', [['bandpass', 3800, 3]], 1, true], wood: ['brown', [['bandpass', 170, 1.1]], 1, true],
};
const MOST = 30; // one-off sounds at once

export class Ambience {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.theme = THEMES.calm; this.auto = true;
    this.L = { x: 0, y: 0, z: 0, yaw: 0, c: 1, s: 0 };
    this.active = new Set(); this.beds = new Map(); this.place = {};
  }

  start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.bank = new Bank(ctx);
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    // the way out: mute and volume → a touch of warmth → a gentle levelling → a soft ceiling, so nothing ever clips
    this.master = gain(0);
    this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.9, ctx.currentTime + 3);
    const warm = filt('lowshelf', 220); warm.gain.value = 1.5;
    const tone = filt('lowpass', 12500, 0.4);
    const even = ctx.createDynamicsCompressor();
    even.threshold.value = -20; even.knee.value = 18; even.ratio.value = 3; even.attack.value = 0.012; even.release.value = 0.35;
    const lid = ctx.createWaveShaper(), curve = new Float32Array(2049); // (straight up to 0.7, then bending over to 0.97: ×2 headroom)
    for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }
    lid.curve = curve;
    this.master.connect(warm).connect(tone).connect(even).connect(gain(0.5)).connect(lid).connect(ctx.destination);
    // the sounds of the ground (the river, the village, animals, trains, traffic) all go through one more bus, so
    // they can fade away beneath you when you fly; the plane and the helicopter go straight out
    this.out = this.master;
    this.master = gain(1);
    this.master.connect(this.out);
    // what comes from the world around goes through "air": the walls of a house or a closed car shut some of it out
    this.air = gain(1); this.wall = filt('lowpass', 18000, 0.5); this.air.connect(this.wall).connect(this.master);
    // echoes: a light one out of doors (a few late returns off walls and trees, and a dim tail), and the close one of
    // a room or the long hard one of a tunnel, switched in only when you're inside
    const outdoors = this._echo(1.5, (R, t) => (t < 0.03 ? 0 : 0.5 * Math.exp(-t * 4.2)), 0.35, 14);
    this.echo = gain(0.42); this.echo.connect(outdoors).connect(this.wall);
    this.inEcho = gain(0); this.master.connect(this.inEcho);

    const len = ctx.sampleRate * 3, mk = (sr, n) => ctx.createBuffer(1, n, sr);
    this.white = mk(ctx.sampleRate, len); this.brown = mk(16000, 16000 * 5); this.pink = mk(32000, 32000 * 3);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0), pk = this.pink.getChannelData(0);
    for (let i = 0; i < len; i++) w[i] = Math.random() * 2 - 1;
    { let last = 0; for (let i = -4000; i < b.length; i++) { last = (last + 0.06 * (Math.random() * 2 - 1)) / 1.06; if (i >= 0) b[i] = last * 2.05; } this._join(b, 4000); }
    { let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < pk.length; i++) { const x = Math.random() * 2 - 1; b0 = 0.99765 * b0 + x * 0.099; b1 = 0.963 * b1 + x * 0.2965; b2 = 0.57 * b2 + x * 1.0526; pk[i] = (b0 + b1 + b2 + x * 0.1848) * 0.2; } this._join(pk, 6000); }
    this._brownBuf = this.brown;
    const white = this.white, brown = this.brown, pink = this.pink;
    const loop = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 3); return s; };

    // ---- ride sounds: a distinct engine voice per vehicle, each built the first time it's driven ----
    const voice = (o) => {
      const g = gain(0);
      const lp = filt('lowpass', o.cut, o.q);
      const am = gain(1 - o.depth / 2);
      const osc = [];
      for (const [type, mul, lvl] of o.osc) {
        const x = ctx.createOscillator(); x.type = type; x.frequency.value = o.base * mul;
        x.connect(gain(lvl)).connect(am); x.start(); osc.push({ x, mul });
      }
      const fire = ctx.createOscillator(); fire.type = o.fireType ?? 'square'; fire.frequency.value = o.base * o.fire;
      fire.connect(gain(o.depth / 2)).connect(am.gain); fire.start();
      if (o.noise) loop(brown).connect(filt('bandpass', o.noiseF, 1.2)).connect(gain(o.noise)).connect(am);
      am.connect(lp).connect(g);
      return { ...o, fireR: o.fire, g, lp, osc, fire };
    };
    // A diesel engine, built the way one actually makes its sound: a train of firing pulses (rich in low
    // harmonics, the beat slightly irregular, with a half-speed lump from the crank), a burst of combustion
    // noise on every firing, the metallic tick-tick of the injectors, and the whole lot shaped by the exhaust
    // and body resonances. base: firing rate at idle (Hz); res: the resonances [Hz, gain dB, Q].
    const diesel = (o) => {
      const g = gain(0);
      const lp = filt('lowpass', o.cut, 0.7);
      let node = lp;
      for (const [f, db, q] of o.res) { const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = f; pk.gain.value = db; pk.Q.value = q; node.connect(pk); node = pk; }
      node.connect(g);
      const sum = gain(1); sum.connect(lp);
      // the firing pulses: a waveform with strong, unevenly falling harmonics, like a real exhaust note
      const n = 24, re = new Float32Array(n), im = new Float32Array(n);
      for (let k = 1; k < n; k++) im[k] = (1 / Math.pow(k, 0.85)) * (k % 2 ? 1 : 0.7) * (k === 3 ? 1.3 : 1);
      const wave = ctx.createPeriodicWave(re, im);
      const osc = [];
      const main = ctx.createOscillator(); main.setPeriodicWave(wave); main.frequency.value = o.base;
      main.connect(gain(0.55)).connect(sum); osc.push({ x: main, mul: 1 });
      const lump = ctx.createOscillator(); lump.type = 'sine'; lump.frequency.value = o.base / 2;
      lump.connect(gain(o.lump ?? 0.35)).connect(sum); osc.push({ x: lump, mul: 0.5 });
      // the firing isn't perfectly even: a slow random wobble in its rate
      const jit = loop(brown); const jf = filt('lowpass', 9, 0.7); const jg = gain(o.base * 0.05);
      jit.connect(jf).connect(jg); jg.connect(main.frequency); jg.connect(lump.frequency);
      // combustion: a band of noise that bursts on each firing (the pulse train opens and closes it)
      const chuffG = gain(0.15); loop(pink).connect(filt('bandpass', o.chuffF ?? 500, 0.9)).connect(gain(o.chuff ?? 1.1)).connect(chuffG).connect(sum);
      const fire = ctx.createOscillator(); fire.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(10), new Float32Array([0, 1, 0.8, 0.6, 0.45, 0.3, 0.2, 0.12, 0.06, 0.03])));
      fire.frequency.value = o.base; fire.connect(gain(0.6)).connect(chuffG.gain);
      // the diesel clatter: short ticks of bright noise at the firing rate
      const clatG = gain(0); loop(white).connect(filt('bandpass', o.clatF ?? 2600, 2)).connect(gain(o.clatter ?? 0.25)).connect(clatG).connect(g);
      const tick = ctx.createOscillator(); const tr = new Float32Array(32), ti = new Float32Array(32); for (let k = 1; k < 32; k++) ti[k] = 1;
      tick.setPeriodicWave(ctx.createPeriodicWave(tr, ti)); tick.frequency.value = o.base; tick.connect(gain(0.5)).connect(clatG.gain);
      osc.push({ x: tick, mul: 1 });
      for (const x of [main, lump, fire, tick]) x.start();
      return { ...o, fireR: 1, g, lp, osc, fire };
    };
    this._engines = {
      moped: () => voice({ base: 48, osc: [['sawtooth', 1, 0.8], ['square', 2, 0.25]], fire: 1, depth: 0.7, cut: 1500, q: 3, noise: 0.5, noiseF: 1800, vol: 0.07, gears: [0, 8, 15, 40] }),
      scooter: () => voice({ base: 36, osc: [['sawtooth', 1, 0.7], ['triangle', 2, 0.35]], fire: 0.5, depth: 0.5, cut: 950, q: 1.6, noise: 0.35, noiseF: 900, vol: 0.075, gears: [0, 5, 10, 16, 40] }),
      auto: () => voice({ base: 24, osc: [['sawtooth', 1, 0.8], ['square', 1.5, 0.3]], fire: 0.5, depth: 0.9, cut: 520, q: 2, noise: 0.6, noiseF: 2200, vol: 0.11, gears: [0, 5, 10, 30] }),
      minibus: () => diesel({ base: 27, lump: 0.4, cut: 900, res: [[110, 6, 1.2], [340, 4, 1.5], [900, -3, 1]], chuffF: 420, chuff: 1.2, clatter: 0.22, clatF: 2300, vol: 0.16, gears: [0, 4, 8, 13, 30] }),
      // the e-rickshaw: no engine, just the hub motor's rising electric whine and a little gear hum
      erick: () => voice({ base: 95, osc: [['sine', 1, 0.7], ['triangle', 2.01, 0.25], ['sine', 3.02, 0.12]], fire: 0.25, fireType: 'sine', depth: 0.08, cut: 2600, q: 1.2, noise: 0.1, noiseF: 3000, vol: 0.035, gears: [0, 40] }),
      bus: () => diesel({ base: 24, lump: 0.45, cut: 780, res: [[90, 7, 1.1], [300, 4, 1.4], [800, -4, 1]], chuffF: 380, chuff: 1.3, clatter: 0.26, clatF: 2100, vol: 0.19, gears: [0, 3.5, 7, 11, 25] }),
      jeep: () => diesel({ base: 26, lump: 0.35, cut: 1100, res: [[130, 6, 1.3], [420, 5, 1.6], [1100, -2, 1]], chuffF: 520, chuff: 1.1, clatter: 0.3, clatF: 2800, vol: 0.15, gears: [0, 5, 10, 16, 40] }),
      // the tractor: a big, slow three-cylinder diesel — a deep thump at each firing, the exhaust barking up the
      // tall stack, a loose mechanical clatter; it hardly revs, it lugs
      tractor: () => diesel({ base: 15, lump: 0.8, cut: 640, res: [[62, 9, 1.1], [190, 6, 1.3], [520, 2, 1.4], [900, -4, 1]], chuffF: 300, chuff: 1.9, clatter: 0.42, clatF: 1650, vol: 0.24, gears: [0, 1.5, 3.0, 4.6, 6.2, 9] }),
      car: () => diesel({ base: 27, lump: 0.3, cut: 1150, res: [[140, 5, 1.3], [450, 4, 1.6], [1200, -2, 1]], chuffF: 540, chuff: 1.0, clatter: 0.26, clatF: 2900, vol: 0.14, gears: [0, 5, 10, 15, 21, 45] }),
    };
    this.voices = {};
    this._planeGraph = () => {
      const g = gain(0);
      const lp = filt('lowpass', 900, 1.1);
      const am = gain(0.65);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 40;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 80;
      o1.connect(gain(0.7)).connect(am); o2.connect(gain(0.16)).connect(am);
      const beat = ctx.createOscillator(); beat.frequency.value = 20; beat.connect(gain(0.35)).connect(am.gain);
      loop(brown).connect(filt('bandpass', 260, 0.8)).connect(gain(0.7)).connect(am);
      am.connect(lp).connect(g);
      o1.start(); o2.start(); beat.start();
      const wind = gain(0);
      const wf = filt('bandpass', 700, 0.5);
      loop(pink).connect(wf).connect(wind);
      const tyre = gain(0);
      loop(brown).connect(filt('bandpass', 180, 0.9)).connect(gain(1.2)).connect(tyre);
      const horn = gain(0);
      const ho = ctx.createOscillator(); ho.type = 'square'; ho.frequency.value = 440; ho.connect(filt('lowpass', 1500, 1)).connect(horn); ho.start();
      return { g, lp, o1, o2, beat, wind, wf, tyre, horn };
    };
    this.freewheel = 0;
    this.bank.prepare(['step', 'sparrow', 'bulbul', 'dove', 'crow', 'myna', 'cowbell', 'bark', 'hornBike']);
    this._scapeStart?.();
  }
  // (blend a noise's end into a mirror of its beginning, so it loops without a tick)
  _join(a, n) { for (let i = 0; i < n; i++) { const k = i / n, j = a.length - n + i; a[j] = a[j] * Math.sqrt(1 - k) + a[n - 1 - i] * Math.sqrt(k); } }
  // the shape of a place's echo: a dimming scatter of noise (level at time t), darkened, with a few plain returns
  _echo(dur, shape, dark, slaps = 0) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * dur), ir = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { const t = i / sr; lp += (Math.random() * 2 - 1 - lp) * (dark * (1 - (0.7 * i) / n)); d[i] = lp * shape(0, t) * (1 - i / n); }
      for (let k = 0; k < slaps; k++) { const t = 0.035 + Math.random() * 0.4, at = Math.floor(t * sr), a = (Math.random() < 0.5 ? -1 : 1) * 1.6 * Math.exp(-t * 6); let q = 0; for (let j = 0; j < 60 && at + j < n; j++) { q += ((j === 0 ? a : 0) - q) * 0.25; d[at + j] += q; } }
    }
    const c = ctx.createConvolver(); c.buffer = ir; return c;
  }
  // where you are: 'open', 'home', 'tunnel', or 'cab' (a closed vehicle or a carriage)
  setSpace(kind) {
    if (!this.ctx || this.space === kind) return;
    const t = this.ctx.currentTime; this.space = kind;
    this.wall.frequency.setTargetAtTime(kind === 'home' ? 1500 : kind === 'cab' ? 1900 : kind === 'tunnel' ? 2600 : 18000, t, 0.25);
    this.air.gain.setTargetAtTime(kind === 'home' ? 0.6 : kind === 'cab' ? 0.5 : kind === 'tunnel' ? 0.45 : 1, t, 0.25);
    this.inEcho.gain.setTargetAtTime(kind === 'home' ? 0.22 : kind === 'tunnel' ? 0.6 : kind === 'cab' ? 0.08 : 0, t, 0.2);
    if (kind === 'open') { const r = this._room; this._room = null; this._roomOff = r ? { r, t: t + 3 } : null; return; }
    if (this._room) { this.inEcho.disconnect(this._room); this._room.disconnect(); }
    if (this._roomOff) { this.inEcho.disconnect(this._roomOff.r); this._roomOff.r.disconnect(); this._roomOff = null; }
    this._room = kind === 'tunnel' ? this._echo(2.6, (R, s) => 0.55 * Math.exp(-s * 1.7), 0.5, 10) : this._echo(0.45, (R, s) => 0.8 * Math.exp(-s * 11), 0.6, 5);
    this.inEcho.connect(this._room).connect(this.out);
  }

  // auto: the menu is on "match the weather", so the hour and the weather decide the detail as well
  setTheme(name, auto = false) {
    this.theme = THEMES[name] || THEMES.calm; this.themeKey = THEMES[name] ? name : 'calm'; this.auto = auto;
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.3);
  }
  // 0 on the ground .. 1 high in the air: the ground's sounds fade out below you
  setAloft(k) {
    if (!this.ctx || this._aloft === k) return;
    this._aloft = k;
    this.master.gain.setTargetAtTime(1 - k, this.ctx.currentTime, 0.5);
  }
  get deaf() { return (this._aloft ?? 0) >= 1; } // (so high that nothing on the ground is worth making)

  // ---- one-off sounds ----
  // every frame: where your ears are, and anything that's moving as it sounds
  listen(x, y, z, yaw) {
    if (!Number.isFinite(x + z + yaw)) return;
    const L = this.L; L.x = x; L.y = y; L.z = z; if (yaw !== L.yaw) { L.yaw = yaw; L.c = Math.cos(yaw); L.s = Math.sin(yaw); }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - (this._lt ?? 0) < 0.06) return; this._lt = t;
    for (const V of this.active) if (V.at && V.end - t > 0.12) this._aim(V, t, false);
    if (this._roomOff && t > this._roomOff.t) { this.inEcho.disconnect(this._roomOff.r); this._roomOff.r.disconnect(); this._roomOff = null; }
    if (this._lives) for (const n of this._lives) if (n._quiet && t > n._quiet) { n.disconnect(); n._on = false; this._lives.delete(n); }
    for (const [k, B] of this.beds) if (B.off && t > B.off) { for (const s of B.src) { s.stop(); s.disconnect(); } B.gain.disconnect(); B.pan.disconnect(); this.beds.delete(k); this.bank.hold(LOOPS[k][0], false); }
  }
  // how a place sounds from here: how far, how much to the left or right, how much of the brightness is left
  _from(p) {
    const dx = p.x - this.L.x || 0, dz = p.z - this.L.z || 0, d = Math.hypot(dx, dz), side = d > 0.01 ? (dx * this.L.c - dz * this.L.s) / d : 0, ahead = d > 0.01 ? (-dx * this.L.s - dz * this.L.c) / d : 1;
    return { d, pan: side * 0.85 * Math.min(1, d / 5), cut: (16000 / (1 + d / 75)) * (ahead < 0 ? 1 + ahead * 0.3 : 1) };
  }
  _aim(V, t, now) {
    const p = typeof V.at === 'function' ? V.at() : V.at; if (!p) return;
    const f = this._from(p), v = V.fall ? V.fall(f.d) : 1, tc = 0.07;
    if (now) { V.pan.pan.value = f.pan; if (V.lp) V.lp.frequency.value = f.cut; V.far.gain.value = v; V.send.gain.value = V.wet * Math.min(1, 0.25 + f.d / 60); }
    else { V.pan.pan.setTargetAtTime(f.pan, t, tc); V.lp?.frequency.setTargetAtTime(f.cut, t, tc); if (V.fall) V.far.gain.setTargetAtTime(v, t, tc); }
    // moving toward you or away: the pitch rides up or down
    if (p.vx !== undefined && f.d > 1) { const vr = ((p.x - this.L.x) * p.vx + (p.z - this.L.z) * p.vz) / f.d, k = 343 / (343 + Math.max(-60, Math.min(60, vr))); for (const s of V.src) if (now) s.playbackRate.value = s._r * k; else s.playbackRate.setTargetAtTime(s._r * k, t, tc); }
  }
  // Play a sound. v: loudness 0–1 (as heard here, unless fall gives it by distance) · at: where ({x, z}, with vx, vz if it
  // moves, or a function giving that) · notes: [[seconds from now, loudness, speed, which variant], …] for a phrase
  // · rate: speed · wet: how much it echoes · own: it's yours (your horn, your feet), not out in the world
  play(name, o = {}) {
    if (!this.ctx || this.deaf || !(o.v ?? 1) || (o.v ?? 1) < 0.004) return;
    const list = this.bank.get(name);
    if (list) return this._sound(name, list, o);
    const t = this.ctx.currentTime;
    this.bank.want(name).then(() => { const l = this.bank.get(name); if (l && this.ctx.currentTime - t < 1) this._sound(name, l, o); });
  }
  _sound(name, list, { v = 1, at = null, notes = null, rate = 1, fall = null, wet = 1, own = false, i = null, t: later = 0, clear = false, level = LV[name] ?? 0.1 }) {
    const ctx = this.ctx, t = ctx.currentTime + 0.012 + later;
    if (!at && !own) { // (nobody said where: somewhere off to one side, as far away as it is faint)
      const a = Math.random() * 6.283, d = 4 + (1 - Math.min(1, v)) * 55; at = { x: this.L.x + Math.sin(a) * d, z: this.L.z + Math.cos(a) * d };
    }
    if (this.active.size >= MOST) { // full up: the faintest gives way, or this one isn't heard
      let low = null; for (const V of this.active) if (!low || V.loud < low.loud) low = V;
      if (low.loud >= v * level) return null; this._drop(low);
    }
    const g = ctx.createGain(); g.gain.value = v * level;
    const V = { src: [], at, fall, wet, g, far: ctx.createGain(), pan: ctx.createStereoPanner(), send: ctx.createGain(), lp: null, clear, loud: v * level, end: t, name };
    let node = g;
    if (at && !clear) { V.lp = ctx.createBiquadFilter(); V.lp.type = 'lowpass'; V.lp.Q.value = 0.5; node = node.connect(V.lp); }
    node.connect(V.far).connect(V.pan).connect(own ? this.master : this.air);
    V.send.gain.value = own ? 0.3 * wet : wet; V.far.connect(V.send).connect(this.echo);
    const wob = STEADY.test(name) ? 0.006 : 0.05;
    let last = null;
    for (const [dt, a = 1, r = 1, k = null] of notes ?? [[0]]) {
      const b = list[(k ?? i ?? Math.floor(Math.random() * list.length)) % list.length], s = ctx.createBufferSource(); s.buffer = b;
      s._r = rate * r * (1 + (Math.random() - 0.5) * 2 * wob); s.playbackRate.value = s._r;
      if (a !== 1) { s._g = ctx.createGain(); s._g.gain.value = a; s.connect(s._g).connect(g); } else s.connect(g);
      s.start(t + dt); const e = t + dt + b.duration / s._r; if (e > V.end || !last) { V.end = e; last = s; }
      V.src.push(s);
    }
    if (at) this._aim(V, t, true);
    last.onended = () => this._drop(V);
    this.active.add(V);
    if (Math.random() < 0.2) this.bank.freshen(name);
    return V;
  }
  _drop(V) {
    if (!this.active.delete(V)) return;
    for (const s of V.src) { s.onended = null; try { s.stop(); } catch { /* not begun */ } s.disconnect(); s._g?.disconnect(); }
    for (const n of [V.g, V.lp, V.far, V.pan, V.send]) n?.disconnect();
  }
  // how many sounds are going (for checking)
  get voicesNow() { return { calls: this.active.size, loops: this.beds.size, kept: this.bank?.bytes ?? 0 }; }

  // ---- steady sounds ----
  // set one's loudness (0: it fades, stops, and is taken down); opts: at (where) or pan, cut (Hz, its last filter), rate
  bed(key, level, { at = null, pan = 0, cut = 0, rate = 0, tc = 0.6, wet = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime; let B = this.beds.get(key);
    if (this.deaf || !(level > 0.0002)) level = 0;
    if (!B) {
      if (!level) return;
      const [what, colour, speed = 1, own] = LOOPS[key];
      let buf = this[what]; if (!(buf instanceof AudioBuffer)) { const l = this.bank.get(what); if (!l) return; buf = l[0]; this.bank.hold(what, true); }
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = speed * (0.97 + Math.random() * 0.06); s.start(t, Math.random() * buf.duration);
      let node = s; const f = colour.map(([type, hz, q]) => { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = hz; n.Q.value = q; node.connect(n); node = n; return n; });
      const far = this.ctx.createBiquadFilter(); far.type = 'lowpass'; far.frequency.value = 16000; far.Q.value = 0.5;
      B = { src: [s], speed, f: f[f.length - 1], far, gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner(), lv: 0, off: 0 };
      B.gain.gain.value = 0; node.connect(far).connect(B.gain).connect(B.pan).connect(own ? this.master : this.air);
      if (wet) { const e = this.ctx.createGain(); e.gain.value = wet; B.gain.connect(e).connect(this.echo); }
      this.beds.set(key, B);
    }
    if (level !== B.lv) { B.gain.gain.setTargetAtTime(level, t, tc); B.lv = level; }
    B.off = level ? 0 : B.off || t + tc * 6 + 1;
    if (!level) return;
    if (at) { const f = this._from(at); pan = f.pan; B.far.frequency.setTargetAtTime(f.cut, t, 0.3); }
    if (Math.abs(pan - (B.p ?? 9)) > 0.01) { B.pan.pan.setTargetAtTime(pan, t, 0.2); B.p = pan; }
    if (cut && B.f && Math.abs(cut - (B.c ?? 0)) > cut * 0.02) { B.f.frequency.setTargetAtTime(cut, t, 0.3); B.c = cut; }
    if (rate && Math.abs(rate - (B.r ?? 0)) > 0.004) { B.src[0].playbackRate.setTargetAtTime(rate * B.speed, t, 0.15); B.r = rate; }
  }
  // connect a standing piece of machinery only while it's making a noise (unconnected, it costs nothing)
  _live(node, on, to = this.master) {
    if (on) { node._quiet = 0; if (!node._on) { node.connect(to); node._on = true; (this._lives ??= new Set()).add(node); } }
    else if (node._on && !node._quiet) node._quiet = this.ctx.currentTime + 3;
  }

  // kind: bicycle | moped | scooter | auto | car | boat | null. speed in m/s; throttle: accelerating
  setRide(kind, speed, throttle, boost) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (kind && this._engines[kind]) this.voices[kind] ??= this._engines[kind]();
    for (const k in this.voices) {
      const v = this.voices[k];
      this._live(v.g, k === kind);
      if (k !== kind) { if (v._go !== 0) { v.g.gain.setTargetAtTime(0, t, 0.25); v._go = 0; } continue; }
      v._go = 1;
      // gears: rpm climbs through each gear's band and drops on the shift
      const G = v.gears;
      let gi = 1;
      while (gi < G.length - 1 && speed > G[gi]) gi++;
      const lo = G[gi - 1], hi = G[gi];
      let rpm = speed < 0.3 ? 0.12 : 0.25 + 0.75 * Math.min(1, (speed - lo) / (hi - lo));
      if (gi === G.length - 1) rpm = Math.min(1.2, 0.3 + (speed - lo) / 20);
      if (throttle) rpm += 0.08;
      if (boost) rpm += 0.2;
      const f = v.base * (1 + rpm * 2.4);
      for (const o of v.osc) o.x.frequency.setTargetAtTime(f * o.mul, t, 0.08);
      v.fire.frequency.setTargetAtTime(f * v.fireR, t, 0.08);
      v.lp.frequency.setTargetAtTime(v.cut * (0.8 + rpm * 1.8) * (boost ? 1.4 : 1), t, 0.1);
      v.g.gain.setTargetAtTime(v.vol * (0.55 + rpm * 0.5 + (throttle ? 0.15 : 0)), t, 0.12);
    }
    const land = kind && kind !== 'boat', feet = kind === 'camel' || kind === 'elephant', cart = kind === 'cart' || kind === 'tonga';
    this.bed('road', land && !feet ? Math.min(0.2, speed * 0.01) : 0, { tc: 0.2 });
    this.bed('grit', land && !feet ? Math.min(0.02, speed * 0.001) : 0, { tc: 0.2 });
    this.bed('lap', kind === 'boat' ? (0.03 + Math.min(0.08, speed * 0.04)) * (0.55 + 0.45 * Math.sin(t * 5.6)) : 0, { tc: 0.3 });
    // the cart's own noise: big wooden wheels rumbling, the axle's creak, hooves and the bells on the beasts' necks
    this.bed('wood', cart && speed > 0.15 ? Math.min(0.12, 0.04 + speed * 0.03) : 0, { tc: 0.25 });
    if ((cart || feet) && speed > 0.15 && !this.deaf) this._gait(kind, speed, t, null, 1);
    // bicycle: a soft chain whirr while pedalling, the tick-tick of the freewheel when coasting
    const bike = kind === 'bicycle';
    this.bed('chain', bike && throttle ? Math.min(0.012, speed * 0.002) : 0, { tc: 0.1 });
    if (bike && !throttle && speed > 0.8) {
      this.freewheel += speed * 0.06;
      while (this.freewheel > 1) { this.freewheel -= 1; this.play('tap', { v: 0.35, rate: 2.6, own: true, wet: 0, level: 0.05 }); }
    }
  }
  // the sound of something drawn or ridden by animals, step by step. (v is what was heard last time for this beast)
  _gait(kind, speed, t, at, v) {
    const G = (this.gaits ??= new Map()), key = at?.id ?? 'me'; let g = G.get(key); if (!g) G.set(key, (g = { step: 0, creak: 0, bell: 0 }));
    const o = at ? { at, v } : { own: true, wet: 0.5, v };
    if (g.step < t) {
      const gap = kind === 'tonga' ? 0.62 / Math.max(1.4, Math.min(3, speed / 1.7)) : kind === 'elephant' ? 1.3 / Math.max(0.6, speed) : 1.05 / Math.max(0.7, speed), n = [];
      g.step = t + gap * 2 * (0.95 + Math.random() * 0.1);
      if (kind === 'tonga') for (const u of [0, 0.5, 1, 1.5]) n.push([u * gap + Math.random() * 0.02, 0.6 + Math.random() * 0.4, 1]); // (a trot: two beats a stride)
      else for (const u of [0, 0.27, 1, 1.27]) n.push([u * gap + Math.random() * 0.05, 0.5 + Math.random() * 0.5, kind === 'cart' ? 1 : 0.7]);
      this.play(kind === 'tonga' ? 'clop' : 'hoof', { ...o, notes: n, v: v * (kind === 'elephant' ? 1 : 0.8) });
    }
    if (kind === 'camel' || kind === 'elephant') return;
    if (g.bell < t) { g.bell = t + (kind === 'tonga' ? 0.55 : 0.9) * (0.8 + Math.random() * 0.7); this.play('jingle', { ...o, v: v * (0.4 + Math.random() * 0.6), rate: 0.9 }); if (kind === 'cart' && Math.random() < 0.55) this.play('cowbell', { ...o, v: v * (0.25 + Math.random() * 0.35), rate: 1.15 }); }
    if (kind === 'cart' && g.creak < t) { g.creak = t + (4.5 / Math.max(0.6, speed)) * (0.7 + Math.random() * 0.8); this.play('creak', { ...o, v: v * (0.4 + Math.random() * 0.5) }); }
  }
  // the plane: engine rpm 0..1, airspeed (m/s), rolling on the ground, stall warning
  setPlane(on, rpm = 0, speed = 0, ground = false, stall = false) {
    if (!this.ctx || (!on && !this.planeV)) return;
    this.planeV ??= this._planeGraph();
    for (const k of ['g', 'wind', 'tyre', 'horn']) this._live(this.planeV[k], on, this.out);
    const t = this.ctx.currentTime, P = this.planeV;
    const f = 34 + rpm * 74;
    P.o1.frequency.setTargetAtTime(f, t, 0.15);
    P.o2.frequency.setTargetAtTime(f * 2, t, 0.15);
    P.beat.frequency.setTargetAtTime(f * 0.5, t, 0.15);
    P.lp.frequency.setTargetAtTime(420 + rpm * 1700, t, 0.15);
    P.g.gain.setTargetAtTime(on ? 0.035 + rpm * 0.085 : 0, t, on ? 0.25 : 0.6);
    P.wind.gain.setTargetAtTime(on ? Math.min(0.16, speed * speed * 0.00006) : 0, t, 0.3);
    P.wf.frequency.setTargetAtTime(380 + speed * 16, t, 0.3);
    P.tyre.gain.setTargetAtTime(on && ground ? Math.min(0.14, speed * 0.006) : 0, t, 0.15);
    P.horn.gain.setTargetAtTime(on && stall && Math.sin(t * 14) > 0 ? 0.035 : 0, t, 0.02);
  }
  // a crash: a low thump, a crunch of noise and, for metal, a clang; v 0..1 loudness, metal 0..1
  crash(v = 1, metal = 1) {
    if (!this.ctx || !(v > 0.02) || !Number.isFinite(metal)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (t - (this._crT ?? -1) < 0.08 && v <= this._crV * 1.2) return; this._crT = t; this._crV = v; // (several at the same moment are one crash)
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const g = ctx.createGain(); this.env(g, 0.35 * v, 0.003, 0.3, t);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + metal * 1400; f.Q.value = 0.7;
    const g2 = ctx.createGain(); this.env(g2, 0.22 * v, 0.002, 0.35 + metal * 0.2, t);
    s.connect(f).connect(g2).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.7);
    if (metal > 0.2) for (const [fr, d] of [[523, 0.6], [787, 0.45], [1240, 0.3]]) {
      const m = ctx.createOscillator(); m.type = 'triangle'; m.frequency.value = fr * (0.9 + Math.random() * 0.2);
      const gm = ctx.createGain(); this.env(gm, 0.035 * v * metal, 0.002, d, t + 0.01);
      m.connect(gm).connect(this.master); m.start(t); m.stop(t + d + 0.1);
    }
  }
  // the minibus door: a pneumatic hiss and a clunk
  busDoor() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.8);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(140, t + 0.55); o.frequency.exponentialRampToValueAtTime(60, t + 0.7);
    const g2 = ctx.createGain(); this.env(g2, 0.12, 0.005, 0.15, t + 0.55);
    o.connect(g2).connect(this.master); o.start(t + 0.55); o.stop(t + 0.8);
  }
  // reversing: the beep-beep of a reversing vehicle (soft, so it doesn't nag)
  setReverse(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on) { this.revT = 0; return; }
    if (t < (this.revT || 0)) return;
    this.revT = t + 0.9;
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1150;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.025, t + 0.01); g.gain.setValueAtTime(0.025, t + 0.38); g.gain.linearRampToValueAtTime(0, t + 0.4);
    o.connect(lp).connect(g).connect(this.master); o.start(t); o.stop(t + 0.42);
  }
  // nitro kicking in: a rising rush of air
  whoosh() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 1);
  }
  // No synthetic voices: what someone says is handed on as a line of text (a caption), and they act it out.
  say(text, { volume = 1 } = {}) {
    if (volume > 0.3) this.onSay?.(text);
  }

  env(node, peak, a, d, t0) {
    if (!Number.isFinite(peak) || !Number.isFinite(t0) || !Number.isFinite(a) || !Number.isFinite(d)) { peak = 0; a = Number.isFinite(a) ? a : 0.01; d = Number.isFinite(d) ? d : 0.1; }
    peak = Math.max(0, peak);
    node.gain.setValueAtTime(0, t0);
    node.gain.linearRampToValueAtTime(peak, t0 + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
}
