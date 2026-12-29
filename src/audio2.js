// The machines whose sound changes from moment to moment, layered onto the ambience engine (audio.js):
//  - train brakes: shoes squealing on steel tyres (loudest just before the stop), a grinding rumble, and the
//    long "pssshhh" of the air being let off once it halts
//  - the army helicopter: a heavy blade slap, the tail rotor's buzz, the turbines' whine and the roar of it
//  - sirens; a match, a fire, a fire hose
// (animals, horns, thunder and the rest are in sound/)
import { Ambience } from './audio.js';

const P = Ambience.prototype;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ---------- shared pieces ----------
P._soft = function (k = 2) {
  this._softC ??= new Map();
  if (!this._softC.has(k)) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    this._softC.set(k, c);
  }
  const s = this.ctx.createWaveShaper(); s.curve = this._softC.get(k); s.oversample = '2x';
  return s;
};
// a pulse wave (a narrow duty cycle buzzes like a diaphragm or a pair of vocal folds)
P._pulseWave = function (duty = 0.3, n = 48, tilt = 1) {
  this._pw ??= new Map();
  const key = duty + ':' + n + ':' + tilt;
  if (!this._pw.has(key)) {
    const re = new Float32Array(n + 1), im = new Float32Array(n + 1);
    for (let k = 1; k <= n; k++) im[k] = (Math.sin(Math.PI * k * duty) / k) * Math.pow(k, 1 - tilt);
    this._pw.set(key, this.ctx.createPeriodicWave(re, im));
  }
  return this._pw.get(key);
};
P._noise = function (t, dur, buf = this.white) {
  const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(t, Math.random() * 3); s.stop(t + dur);
  return s;
};
P._bp = function (f, q, type = 'bandpass') { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
P._g = function (v = 0) { const g = this.ctx.createGain(); g.gain.value = v; return g; };

// ---------- train brakes ----------
P._brakeGraph = function () {
  if (this._bk) return this._bk;
  const ctx = this.ctx, t = ctx.currentTime;
  const loopN = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(t, Math.random() * 3); return s; };
  const sq = this._g(0), grind = this._g(0);
  // the squeal: a few sharp resonances of the wheel ringing, each wandering and fluttering
  const flutter = this._g(0.7);
  const fl = ctx.createOscillator(); fl.frequency.value = 6.3; fl.connect(this._g(0.3)).connect(flutter.gain); fl.start();
  flutter.connect(sq);
  for (const [f, lvl, q] of [[2380, 1, 55], [3710, 0.6, 45], [5230, 0.3, 40], [1180, 0.25, 30]]) {
    const bp = this._bp(f, q);
    const w = ctx.createOscillator(); w.frequency.value = 0.25 + Math.random() * 0.9; w.connect(this._g(f * 0.018)).connect(bp.frequency); w.start();
    loopN(this.white).connect(bp).connect(this._g(lvl * 7)).connect(flutter);
  }
  const core = ctx.createOscillator(); core.type = 'triangle'; core.frequency.value = 2380;
  const cw = ctx.createOscillator(); cw.frequency.value = 0.4; cw.connect(this._g(40)).connect(core.frequency); cw.start();
  core.connect(this._g(0.12)).connect(flutter); core.start();
  // shoes grinding on the tyres
  const lpb = loopN(this._brownBuf ?? this.white);
  lpb.connect(this._bp(300, 0.8)).connect(this._g(1.2)).connect(grind);
  loopN(this.white).connect(this._bp(900, 1.4)).connect(this._g(0.15)).connect(grind);
  this._bk = { sq, grind };
  return this._bk;
};
// level 0..1 (how hard the brakes are on, already scaled for distance); speed in m/s
P.setTrainBrake = function (level, speed = 0) {
  if (!this.ctx) return;
  if (level <= 0.001 && !this._bk) return;
  const B = this._brakeGraph(), t = this.ctx.currentTime;
  this._live(B.sq, level > 0.001); this._live(B.grind, level > 0.001);
  const slow = clamp01(1 - speed / 14);
  B.sq.gain.setTargetAtTime(level * (0.012 + 0.03 * slow * slow) * (speed > 0.25 ? 1 : 0), t, 0.12);
  B.grind.gain.setTargetAtTime(level * 0.11 * clamp01(0.25 + speed / 12) * (speed > 0.2 ? 1 : 0), t, 0.15);
};
// the vacuum/air brakes let off once the train has stopped: a long "pssshhhh" and a soft clunk
P.brakeHiss = function (v = 1) {
  if (!this.ctx || v <= 0.02) return;
  const t = this.ctx.currentTime + 0.05;
  const n = this._noise(t, 2.6), hp = this._bp(1500, 0.5, 'highpass'), bp = this._bp(4200, 0.5), g = this._g(0);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11 * v, t + 0.04); g.gain.setValueAtTime(0.1 * v, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0005, t + 2.4);
  n.connect(hp).connect(bp).connect(g).connect(this.master);
  const k = this._noise(t, 0.2), kl = this._bp(180, 0.8, 'lowpass'), kg = this._g(0);
  kg.gain.setValueAtTime(0, t); kg.gain.linearRampToValueAtTime(0.3 * v, t + 0.005); kg.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
  k.connect(kl).connect(kg).connect(this.master);
};

// ---------- the army helicopter ----------
// A big four-bladed military helicopter: each blade passing slaps the air (a sharp pulse driving a burst of
// low noise — the "whop"), harder under load; the tail rotor buzzes several times faster; two turboshafts
// whine high above a broad roar. rpm 0..1, load 0..1.
P._heliGraph = function () {
  if (this._hg) return this._hg;
  const ctx = this.ctx, t = ctx.currentTime;
  const loopN = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(t, Math.random() * 3); return s; };
  const g = this._g(0);
  // blade slap: a pulse train opening a gate on low noise, plus the pulse itself as a thump
  const bp = ctx.createOscillator(); bp.setPeriodicWave(this._pulseWave(0.12, 32, 0.6)); bp.frequency.value = 12; bp.start();
  const gate = this._g(0.15);
  const depth = this._g(0.9); bp.connect(depth).connect(gate.gain);
  loopN(this.white).connect(this._bp(520, 0.7, 'lowpass')).connect(this._g(2.6)).connect(gate);
  loopN(this.white).connect(this._bp(1400, 1)).connect(this._g(0.35)).connect(gate);
  const slapLp = this._bp(1200, 0.6, 'lowpass');
  gate.connect(slapLp).connect(g);
  const thump = this._g(0.5); bp.connect(this._bp(160, 0.8, 'lowpass')).connect(thump).connect(g);
  // tail rotor buzz
  const tr = ctx.createOscillator(); tr.type = 'sawtooth'; tr.frequency.value = 62; tr.start();
  const trg = this._g(0); tr.connect(this._bp(420, 1.2)).connect(trg).connect(g);
  // turbines
  const whine = this._g(0);
  const w1 = ctx.createOscillator(); w1.type = 'sine'; w1.frequency.value = 1500; w1.connect(this._g(1)).connect(whine); w1.start();
  const w2 = ctx.createOscillator(); w2.type = 'sine'; w2.frequency.value = 3040; w2.connect(this._g(0.35)).connect(whine); w2.start();
  const w3 = ctx.createOscillator(); w3.type = 'triangle'; w3.frequency.value = 6100; w3.connect(this._g(0.12)).connect(whine); w3.start();
  loopN(this.white).connect(this._bp(5500, 0.9)).connect(this._g(0.25)).connect(whine);
  // the roar of the exhausts and the downwash
  const roar = this._g(0);
  loopN(this._brownBuf ?? this.white).connect(this._bp(260, 0.6, 'lowpass')).connect(this._g(1.5)).connect(roar);
  loopN(this.white).connect(this._bp(700, 0.5)).connect(this._g(0.12)).connect(roar);
  this._hg = { g, bp, depth, slapLp, thump, tr, trg, whine, w1, w2, w3, roar };
  return this._hg;
};
P.setHeli = function (on, rpm = 0, load = 0.5) {
  if (!this.ctx) return;
  if (!on && rpm <= 0.02 && !this._hg) return;
  const H = this._heliGraph(), t = this.ctx.currentTime;
  for (const k of ['g', 'whine', 'roar']) this._live(H[k], on || rpm > 0.02, this.out); // (it's yours, up there with you: it goes straight out, not with the sounds of the ground)
  const live = on || rpm > 0.03 ? 1 : 0;
  H.bp.frequency.setTargetAtTime(1 + rpm * 12.5, t, 0.25);
  H.depth.gain.setTargetAtTime(0.5 + load * 0.6, t, 0.3);
  H.slapLp.frequency.setTargetAtTime(500 + load * 1400, t, 0.3);
  H.g.gain.setTargetAtTime(live * rpm * (0.055 + load * 0.06), t, 0.3);
  H.thump.gain.setTargetAtTime(0.25 + load * 0.5, t, 0.3);
  H.tr.frequency.setTargetAtTime(8 + rpm * 62, t, 0.3);
  H.trg.gain.setTargetAtTime(live * rpm * 0.2, t, 0.3);
  H.w1.frequency.setTargetAtTime(500 + rpm * 1100, t, 0.6);
  H.w2.frequency.setTargetAtTime(1030 + rpm * 2210, t, 0.6);
  H.w3.frequency.setTargetAtTime(2000 + rpm * 4300, t, 0.6);
  H.whine.gain.setTargetAtTime(rpm > 0.02 ? 0.005 + rpm * 0.012 : 0, t, 0.5);
  H.roar.gain.setTargetAtTime(live * rpm * (0.05 + load * 0.06), t, 0.4);
};

// ---------- sirens ----------
// The ambulance's electronic wail sweeping up and down; the fire tender's slower, deeper mechanical wail with
// a growl in it. Both a bright, buzzy tone through a horn-shaped band, swept by a slow oscillator.
P.setSiren = function (kind, on = true) {
  if (!this.ctx || (!this._sir && !(kind && on))) return;
  const ctx = this.ctx, t = ctx.currentTime;
  if (!this._sir) {
    const g = this._g(0), o = ctx.createOscillator(); o.setPeriodicWave(this._pulseWave(0.45, 24, 1));
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; const depth = this._g(300);
    lfo.connect(depth).connect(o.frequency);
    const sh = this._soft(1.8), bp = this._bp(1100, 0.9), pk = this._bp(2400, 1.5, 'peaking'); pk.gain.value = 5;
    o.connect(sh).connect(bp).connect(pk).connect(g);
    o.start(); lfo.start();
    this._sir = { g, o, lfo, depth, bp };
  }
  const S = this._sir;
  this._live(S.g, !!(kind && on));
  if (kind && on) {
    const fire = kind === 'firetruck', pol = kind === 'police';
    // the fire tender: a slow, deep wail; the ambulance: a quicker, higher one; the police: a fast yelp
    S.o.frequency.setTargetAtTime(fire ? 720 : pol ? 880 : 980, t, 0.05);
    S.depth.gain.setTargetAtTime(fire ? 330 : pol ? 290 : 380, t, 0.05);
    S.lfo.frequency.setTargetAtTime(fire ? 0.2 : pol ? 2.6 : 0.42, t, 0.05);
    S.bp.frequency.setTargetAtTime(fire ? 850 : pol ? 1000 : 1150, t, 0.05);
    S.g.gain.setTargetAtTime(fire ? 0.06 : 0.05, t, 0.15);
  } else S.g.gain.setTargetAtTime(0, t, 0.2);
};

// ---------- fire ----------
// striking a match: a dry scrape, a flaring hiss as the head catches
P.matchStrike = function () {
  if (!this.ctx) return;
  const t = this.ctx.currentTime + 0.01;
  const sc = this._noise(t, 0.16), sf = this._bp(3200, 1.2), sg = this._g(0);
  sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.16, t + 0.02); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  sc.connect(sf).connect(sg).connect(this.master);
  const fl = this._noise(t + 0.08, 0.7), ff = this._bp(1400, 0.6), fg = this._g(0);
  fg.gain.setValueAtTime(0, t + 0.08); fg.gain.linearRampToValueAtTime(0.09, t + 0.13); fg.gain.exponentialRampToValueAtTime(0.002, t + 0.75);
  fl.connect(ff).connect(fg).connect(this.master);
};
// the fire tender's hose: the hiss of the spray over the low gush of water through the pump (0..1)
P.setHose = function (level = 0) {
  if (!this.ctx) return;
  const t = this.ctx.currentTime;
  if (!this._hoseG) {
    if (level <= 0.01) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.white; s.loop = true; s.start(t, Math.random());
    this._hoseG = this._g(0);
    const hiss = this._bp(2600, 0.7), hg = this._g(0.55);
    const gush = this._bp(380, 0.8, 'lowpass'), gg = this._g(1.1);
    s.connect(hiss).connect(hg).connect(this._hoseG);
    s.connect(gush).connect(gg).connect(this._hoseG);
    this._hoseG.connect(this.master);
  }
  this._hoseG.gain.setTargetAtTime(Math.min(0.2, level * 0.2), t, level > 0.02 ? 0.08 : 0.15);
};
// a fire's voice: a low roar that grows with the blaze, and the snap and pop of burning straw and wood
P.setFire = function (roar = 0, crackle = 0) {
  if (!this.ctx) return;
  const t = this.ctx.currentTime;
  if (!this._fireG) {
    if (roar <= 0.001) return;
    const s = this.ctx.createBufferSource(); s.buffer = this._brownBuf ?? this.white; s.loop = true; s.start(t, Math.random() * 3);
    this._fireG = this._g(0);
    s.connect(this._bp(420, 0.5, 'lowpass')).connect(this._fireG).connect(this.master);
  }
  this._fireG.gain.setTargetAtTime(Math.min(0.22, roar * 0.16), t, 0.3);
  // pops: a few a second, more the bigger the fire
  this._popT = (this._popT ?? 0) - 1 / 60;
  if (crackle > 0.02 && this._popT <= 0) {
    this._popT = 0.05 + Math.random() * 0.3 / Math.min(3, crackle + 0.3);
    const at = t + Math.random() * 0.02, n = this._noise(at, 0.05), f = this._bp(1800 + Math.random() * 3500, 2.5), g = this._g(0);
    const v = Math.min(0.2, 0.05 + crackle * 0.06) * (0.4 + Math.random() * 0.6);
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.0005, at + 0.02 + Math.random() * 0.04);
    n.connect(f).connect(g).connect(this.master);
  }
};

