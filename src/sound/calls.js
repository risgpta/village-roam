// The things that can make a noise, by name: animals, horns, bells, splashes, thunder. The game says how loud each is
// from where the boy stands (v, 0–1, or d, how far) and, where it can, what made it (at), so it's heard from there.
import { Ambience } from '../audio.js';
const P = Ambience.prototype, R = Math.random;
const where = (a) => { if (!a) return null; const p = a.p ?? a.pos ?? a.root?.position ?? a; return Number.isFinite(p?.x) && Number.isFinite(p?.z) ? p : null; };
const many = (n, gap, a = [0.7, 1], r = [0.95, 1.05]) => { const o = []; let t = 0; for (let k = 0; k < n; k++) { o.push([t, a[0] + (a[1] - a[0]) * R(), r[0] + (r[1] - r[0]) * R()]); t += gap[0] + (gap[1] - gap[0]) * R(); } return o; };
// each animal keeps its own voice: a pitch of its own that it always speaks at
const own = new WeakMap(); const pitch = (a, spread = 0.1) => { if (!a || typeof a !== 'object') return 1 + (R() - 0.5) * spread; let k = own.get(a); if (!k) own.set(a, (k = 1 + (R() - 0.5) * 2 * spread)); return k; };
P._vol = (d, range) => Math.max(0, Math.min(1, 1 - d / range));
const beast = (name, spread = 0.1, more) => function (v = 1, a = null) { this.play(name, { v, at: where(a), rate: pitch(a, spread), ...(more?.(v, a) ?? {}) }); };

// ---------- farm and village animals ----------
P.moo = beast('moo', 0.1);
P.buffalo = function (v, calf = false, a = null) { this.play(calf ? 'calf' : 'buffalo', { v, at: where(a), rate: calf ? 0.92 : pitch(a, 0.08) }); };
P.bleat = beast('goat', 0.12, () => (R() < 0.3 ? { notes: many(2, [0.9, 1.6]) } : {}));
P.baa = beast('sheep', 0.1);
P.camel = beast('camel', 0.08);
P.cluck = beast('cluck', 0.1, () => { const n = many(2 + Math.floor(R() * 5), [0.16, 0.42], [0.5, 0.9]).map((x) => [...x, Math.floor(R() * 4)]); if (R() < 0.25) n.push([n[n.length - 1][0] + 0.25, 1, 1, 4]); return { notes: n }; });
P.rooster = beast('rooster', 0.1);
P.bark = function (v = 1, a = null) { const big = where(a) ? pitch(a, 0.14) : 0.86 + R() * 0.3; this.play('bark', { v, at: where(a), rate: big, notes: many(1 + Math.floor(R() * 4), [0.24, 0.5], [0.65, 1], [0.94, 1.07]) }); };
P.cat = beast('cat', 0.1);
P.neigh = beast('neigh', 0.08);
P.bray = beast('bray', 0.05, () => ({ notes: [[0, 0.7], [1.02, 1], [2.05, 1], [3.1, 0.9], [4.2, 0.6], [5.3, 0.35]].slice(0, 4 + Math.floor(R() * 3)) }));
P.caw = beast('crow', 0.12, () => ({ notes: many(1 + Math.floor(R() * 4), [0.42, 0.75], [0.7, 1], [0.95, 1.04]) }));
P.sparrow = beast('sparrow', 0.12, () => ({ notes: many(2 + Math.floor(R() * 7), [0.13, 0.42], [0.35, 1], [0.86, 1.14]) }));
P.peacock = beast('peacock', 0.06, () => ({ notes: many(2 + Math.floor(R() * 3), [1.15, 1.5], [0.8, 1], [0.97, 1.03]), wet: 1.4 }));

// ---------- the wild (d: how far off, metres) ----------
P.hiss = function (d, a) { this.play('hiss', { v: this._vol(d, 30), at: where(a) }); };
P.growl = function (d, kind = 'tiger', a) {
  const v = this._vol(d, kind === 'wolf' ? 40 : 60), at = where(a);
  if (kind === 'leopard') { const n = []; for (let k = 0; k < 6 + Math.floor(R() * 4); k++) n.push([k * 0.52, k % 2 ? 0.5 : 1, 1, k % 2 ? 1 : R() < 0.5 ? 0 : 2]); this.play('saw', { v, at, notes: n }); } // (it sounds just like sawing wood: out, in, out, in)
  else this.play(kind === 'wolf' ? 'snarl' : 'growl', { v, at });
};
P.roar = function (d, a) { this.play('roar', { v: this._vol(d, 200), at: where(a), wet: 1.5 }); };
P.howl = function (d, a) { this.play('howl', { v: this._vol(d, 350), at: where(a), wet: 1.8, notes: [[0, 1, 0.94 + R() * 0.1], ...(R() < 0.6 ? [[1.3 + R(), 0.6, 1.1 + R() * 0.12]] : [])] }); };
P.cackle = function (d, a) { const n = 6 + Math.floor(R() * 6), o = []; let t = 0; for (let k = 0; k < n; k++) { o.push([t, 0.6 + R() * 0.4, 0.9 + (0.28 * k) / n + R() * 0.08]); t += 0.14 + R() * 0.07; } this.play('cackle', { v: this._vol(d, 120), at: where(a), notes: o }); };
P.chatter = function (d, a) { this.play('chatter', { v: this._vol(d, 60), at: where(a), notes: many(4 + Math.floor(R() * 7), [0.08, 0.24], [0.4, 1], [0.8, 1.2]) }); };
P.snort = function (d, a) { this.play('snort', { v: this._vol(d, 70), at: where(a), rate: 0.85 }); };
P.trumpet = function (d, a) { const v = this._vol(d, 300); this.play('trumpet', { v, at: where(a), rate: pitch(a, 0.08), wet: 1.3 }); if (R() < 0.7) this.play('rumble', { v, at: where(a), t: 1.1 }); };
P.hoot = function (d = 20, a) { this.play('owl', { v: Math.max(0, 1 - d / 90), at: where(a), notes: [[0, 0.9], [0.95, 0.55, 1.03], [1.4, 1, 0.99]], wet: 1.6 }); };
P.screech = function (d = 40, a) { this.play('parakeet', { v: Math.max(0, 1 - d / 150), at: where(a), notes: many(4 + Math.floor(R() * 7), [0.09, 0.34], [0.35, 1], [0.88, 1.14]) }); };

// ---------- horns and bells. (v < 1, with at: someone else's, out in the traffic) ----------
const horn = (name) => function (v = 1, a = null) { const at = where(a); this.play(name, at || v < 1 ? { v, at } : { own: true, wet: 0.6 }); };
P.carHorn = horn('hornCar'); P.scooterHorn = horn('hornScooter'); P.mopedHorn = horn('hornBike'); P.jeepHorn = horn('hornJeep');
P.tractorHorn = horn('hornTractor'); P.erickHorn = horn('hornErick'); P.bulbHorn = horn('hornBulb'); P.busHorn = horn('hornBus'); P.truckHorn = horn('hornTruck');
P.cycleBell = horn('cyclebell');
// the carter squeezes his brass bulb horn, and the bullocks shake their bells
P.cartHorn = function (v = 1, a = null) { const at = where(a), o = at || v < 1 ? { at } : { own: true, wet: 0.6 }; this.play('hornCart', { ...o, v }); this.play('jingle', { ...o, v, t: 0.35, notes: many(3, [0.25, 0.5]) }); this.play('cowbell', { ...o, v: v * 0.6, t: 0.5 }); };
P.hornOf = function (kind, v = 1, a = null) { (P[{ moped: 'mopedHorn', scooter: 'scooterHorn', bus: 'busHorn', minibus: 'busHorn', truck: 'truckHorn', jeep: 'jeepHorn', car: 'carHorn', auto: 'bulbHorn', erick: 'erickHorn', tractor: 'tractorHorn', cart: 'cartHorn', tonga: 'cartHorn', bicycle: 'cycleBell' }[kind]] ?? P.mopedHorn).call(this, v, a); };
// somebody in the traffic. (Not a din: after one, the rest hold back a while, longer the further off they are; and the
// same one doesn't go on and on. Anyone right behind you is always heard.)
P.roadHorn = function (d, kind, v, p) {
  if (!this.ctx) return; const t = this.ctx.currentTime, same = p === this._hornBy;
  if (t < (this._hornT ?? 0) + (d < 12 ? 1.5 : 5 + d / 5) * (same ? 1.8 : 1)) return;
  this._hornT = t; this._hornBy = p; this.hornOf(kind, v, p);
};
P.cowbell = beast('cowbell', 0.16, () => ({ notes: many(1 + Math.floor(R() * 4), [0.14, 0.7], [0.3, 1], [0.985, 1.015]) }));
P.goatbell = beast('goatbell', 0.16, () => ({ notes: many(2 + Math.floor(R() * 4), [0.09, 0.4], [0.3, 1], [0.985, 1.015]) }));
P.bell = function (v = 1, a = null) { this.play('bell', { v, at: where(a), own: !where(a) }); };
P.gong = function (v, a) { this.play('gong', { v, at: where(a) }); };
P.horn = function (v = 1, a = null, more) { if (v <= 0) return; this.play('whistle', { v, at: typeof a === 'function' ? a : where(a), own: !a, wet: 1.6, notes: [[0, 1, 1, 0], [2.0, 0.95, 1, 1]], ...more }); };

// ---------- small things ----------
P.tock = function (v = 1, a) { this.play('tock', { v, at: where(a) }); };
P.tink = function (v = 1, a) { this.play('tink', { v, at: where(a), own: !where(a) }); };
P.pump = function (v = 1, a) { this.play('pump', { v, at: where(a), own: !where(a) }); };
P.splash = function (v = 1, a) { this.play('splash', { v: Math.min(1.6, v), at: where(a), own: !where(a), wet: 0.5, rate: v > 0.8 ? 0.8 : 1 }); };
P.footstep = function (run = 0, land = false) {
  const water = this.place.wade; if (water) { this.play('splash', { v: 0.22 + run * 0.2, own: true, wet: 0.3, rate: 1.25 }); return; }
  const inside = this.space === 'home'; this.play('step', { v: land ? 1.5 : 0.62 + run * 0.4, own: true, wet: 0.2, rate: (land ? 0.75 : 0.92 + R() * 0.16) * (inside ? 0.85 : 1) });
};

// Thunder: each clap is worked out afresh from its own bolt while the sound is still on its way to you.
P.thunder = function (dist, a) {
  if (!this.ctx || this.deaf) return;
  const t0 = this.ctx.currentTime + dist / 343;
  this.bank.one('thunder', 0, { d: dist }).then((b) => {
    if (!b || this.deaf) return;
    const near = 1 / (1 + dist / 900);
    this._sound('thunder', [b], { v: Math.max(0.1, near), level: 0.6, own: !where(a), t: Math.max(0, t0 - this.ctx.currentTime), wet: 0.5, clear: true, at: where(a) ? { x: a.x, z: a.z } : null });
  });
};
