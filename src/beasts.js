// Animals in a vehicle's way. Nothing on four legs is a wall to a moving vehicle any more (except the really
// heavy ones): the small ones (dogs, goats, kids, cats, hens, peacocks, hares, sheep, monkeys…) are bowled over —
// flung, a roll or two, a moment lying there, then up and off at a run; the big ones (cows, buffaloes, camels,
// horses, donkeys, deer, zebras…) stagger, shoved aside, and trot off a few steps; the very heavy ones
// (elephants, rhinos, giraffes) hardly budge — they sway, turn to look, and complain. Crawled into slowly, any
// of them is just nudged out of the path. Nothing is ever hurt: they all get up and go about their business.
//
// It works on any animal without touching its own behaviour: whatever moves it (a.p / a.root / a.facing, or an
// adapter for the odd ones) is overridden for the short while a reaction lasts, after the animal's own update.
import { groundHeight, resolveCollisions } from './world.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// w: 0 small (bowled over), 1 big (staggers, shoved aside), 2 heavy (stands its ground: the vehicle bumps to a stop)
// m: mass (kg, full size), r: body radius on the ground (m), run: how fast it makes off afterwards (m/s)
export const BEAST = {
  dog: { w: 0, m: 25, r: 0.3, run: 5 }, cat: { w: 0, m: 4, r: 0.15, run: 4.5 }, goat: { w: 0, m: 40, r: 0.32, run: 3.5 },
  sheep: { w: 0, m: 45, r: 0.34, run: 3.2 }, hen: { w: 0, m: 2, r: 0.14, run: 2.6 }, peacock: { w: 0, m: 5, r: 0.25, run: 3 },
  rabbit: { w: 0, m: 2, r: 0.12, run: 5 }, squirrel: { w: 0, m: 0.3, r: 0.08, run: 3 }, monkey: { w: 0, m: 8, r: 0.25, run: 4 },
  jackal: { w: 0, m: 10, r: 0.28, run: 5 },
  wolf: { w: 1, m: 35, r: 0.32, run: 5 }, hyena: { w: 1, m: 50, r: 0.36, run: 4.5 }, leopard: { w: 1, m: 60, r: 0.35, run: 5 },
  cow: { w: 1, m: 400, r: 0.55, run: 1.8 }, buffalo: { w: 1, m: 600, r: 0.75, run: 1.6 }, camel: { w: 1, m: 500, r: 0.7, run: 2 },
  horse: { w: 1, m: 450, r: 0.6, run: 3 }, donkey: { w: 1, m: 200, r: 0.45, run: 2.2 }, deer: { w: 1, m: 60, r: 0.35, run: 6 },
  zebra: { w: 1, m: 350, r: 0.55, run: 4 }, bear: { w: 1, m: 150, r: 0.5, run: 2.5 }, tiger: { w: 1, m: 200, r: 0.5, run: 3.5 },
  lion: { w: 1, m: 190, r: 0.5, run: 3.5 }, lioness: { w: 1, m: 130, r: 0.45, run: 3.5 },
  elephant: { w: 2, m: 4000, r: 1.3, run: 0.8 }, rhino: { w: 2, m: 2200, r: 0.8, run: 1 }, giraffe: { w: 2, m: 1100, r: 0.6, run: 1.5 },
};

// One record per animal (made once, kept): a — the animal, pos — the {x, z} that places it, root — its
// Object3D, fk — the name of its heading field, kind — a key of BEAST, flee — (optional) tells its own
// behaviour to head off toward a point, so it carries on that way once the reaction is over.
export function beastEntry(a, kind, o = {}) {
  const spec = BEAST[kind] ?? BEAST.goat, s = o.scale ?? a.scale ?? 1;
  return {
    a, kind, spec, pos: o.pos ?? a.p, root: o.root ?? a.root, fk: o.fk ?? 'facing',
    r: o.r ?? (a.cr ? a.cr * s : spec.r * s),
    mass: spec.m * s * s * s,
    small: spec.w === 0 || (spec.w === 1 && s < 0.7), // (calves and foals go over like the small ones)
    heavy: spec.w === 2 && s >= 0.7,
    flee: o.flee ?? null,
    fx: null,
  };
}

// the reactions under way
const active = new Set();
function begin(e, mode) {
  // (the pose it had before any of this, to put back at the end)
  const f = { mode, t: 0, rx0: e.fx ? e.fx.rx0 : e.root.rotation.x, rz0: e.fx ? e.fx.rz0 : e.root.rotation.z };
  e.fx = f; active.add(e);
  return f;
}
function end(e) {
  const f = e.fx;
  if (f) { e.root.rotation.x = f.rx0; e.root.rotation.z = f.rz0; }
  e.fx = null; active.delete(e);
}
// off at a run, away along (dx, dz), for a second or so; the animal's own behaviour is pointed that way too
function startFlee(e, dx, dz, k = 1) {
  const d = Math.hypot(dx, dz) || 1, f = begin(e, 'flee');
  f.dx = dx / d; f.dz = dz / d; f.sp = e.spec.run * k; f.T = 1.1 + Math.random() * 0.6; f.x = e.pos.x; f.z = e.pos.z;
  const want = Math.atan2(f.dx, f.dz);
  f.yaw = typeof e.a[e.fk] === 'number' ? e.a[e.fk] : want; f.want = want;
  try { e.flee?.(e.a, e.pos.x + f.dx * (3 + f.sp * 1.5), e.pos.z + f.dz * (3 + f.sp * 1.5), f.sp); } catch { /* its own business */ }
}

export const beastFx = {
  busy: (e) => !!e.fx && e.fx.mode !== 'flee' && e.fx.mode !== 'nudge',
  // bowled over: thrown along (vx, vz) and up (vy), rolling, then lying a moment before getting up
  knock(e, vx, vz, vy) {
    const f = begin(e, 'air');
    f.x = e.pos.x; f.z = e.pos.z; f.y = 0.05; f.vx = vx; f.vz = vz; f.vy = vy;
    const sp = Math.hypot(vx, vz);
    const fa = typeof e.a[e.fk] === 'number' ? e.a[e.fk] : 0;
    // rolling over sideways, the way it was hit (a hit from its left rolls it to the right)
    const side = Math.sin(Math.atan2(vx, vz) - fa) >= 0 ? -1 : 1;
    f.roll = 0; f.rollV = side * (5 + sp * 0.9); f.yaw = fa; f.yawV = (Math.random() - 0.5) * sp * 0.5;
    f.lieT = 0.9 + Math.random() * 0.8;
    f.hx = vx; f.hz = vz; // (it runs off the way it was thrown)
  },
  // staggered: shoved along (dx, dz) by `dist` metres, swaying, then off at a trot
  stagger(e, nx, nz, dist) {
    const f = begin(e, 'shove');
    f.vx = nx * dist * 5; f.vz = nz * dist * 5; f.amp = Math.min(0.35, 0.12 + dist * 0.1); f.T = 0.6;
    f.side = Math.random() < 0.5 ? -1 : 1; f.hx = nx; f.hz = nz;
  },
  // nudged: eased aside by (dx, dz) — no fuss
  nudge(e, dx, dz) {
    if (e.fx && e.fx.mode !== 'flee' && e.fx.mode !== 'nudge') return;
    const f = begin(e, 'nudge');
    f.vx = dx * 4; f.vz = dz * 4; f.T = 0.7;
    f.want = Math.atan2(dx, dz);
  },
  // a heavy animal bumped: it sways where it stands, turns toward whatever bumped it, and is shoved a hand's width
  brace(e, fromX, fromZ, strength) {
    if (e.fx && e.fx.mode === 'brace' && e.fx.t < 0.6) return;
    const f = begin(e, 'brace');
    const dx = e.pos.x - fromX, dz = e.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
    f.vx = (dx / d) * Math.min(1.2, strength * 0.12); f.vz = (dz / d) * Math.min(1.2, strength * 0.12);
    f.amp = Math.min(0.12, 0.04 + strength * 0.012); f.T = 1.3; f.side = Math.random() < 0.5 ? -1 : 1;
    f.want = Math.atan2(-dx, -dz);
  },
  update(dt) {
    if (!active.size || dt <= 0) return;
    for (const e of active) {
      const f = e.fx, R = e.root, P = e.pos;
      if (!f) { active.delete(e); continue; }
      f.t += dt;
      if (f.mode === 'air' || f.mode === 'slide') {
        // tumbling: our own trajectory (whatever its own behaviour wanted to do this frame is undone)
        f.x += f.vx * dt; f.z += f.vz * dt;
        const q = { x: f.x, z: f.z };
        resolveCollisions(q, e.r, undefined, true);
        if (Math.abs(q.x - f.x) + Math.abs(q.z - f.z) > 1e-4) { f.vx *= 0.35; f.vz *= 0.35; f.x = q.x; f.z = q.z; } // (off a wall)
        f.yaw += f.yawV * dt;
        if (f.mode === 'air') {
          f.vy -= 18 * dt; f.y += f.vy * dt; f.roll += f.rollV * dt;
          if (f.y <= 0 && f.vy < 0) {
            f.y = 0;
            if (f.vy < -2.5) { f.vy = -f.vy * 0.3; f.vx *= 0.6; f.vz *= 0.6; f.rollV *= 0.6; } // a bounce
            else f.mode = 'slide';
          }
        } else {
          const k = Math.exp(-dt * 5);
          f.vx *= k; f.vz *= k; f.yawV *= k;
          // coming to rest on its side
          const tgt = Math.round((f.roll - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
          f.roll += (tgt - f.roll) * (1 - Math.exp(-dt * 9));
          if (Math.hypot(f.vx, f.vz) < 0.25) { f.mode = 'lie'; f.t = 0; f.roll = tgt; }
        }
      } else if (f.mode === 'lie') {
        if (f.t > f.lieT) { f.mode = 'rise'; f.t = 0; f.roll0 = wrap(f.roll); }
      } else if (f.mode === 'rise') {
        const k = Math.min(1, f.t / 0.45);
        f.roll = f.roll0 * (1 - k * k * (3 - 2 * k));
        if (k >= 1) {
          const x = f.x, z = f.z, hx = f.hx, hz = f.hz;
          end(e); P.x = x; P.z = z;
          startFlee(e, hx + (Math.random() - 0.5) * 2, hz + (Math.random() - 0.5) * 2, 1);
          continue;
        }
      }
      if (f.mode === 'air' || f.mode === 'slide' || f.mode === 'lie' || f.mode === 'rise') {
        P.x = f.x; P.z = f.z;
        if (typeof e.a[e.fk] === 'number') e.a[e.fk] = f.yaw;
        if (typeof e.a.speed === 'number') e.a.speed = 0;
        const g = groundHeight(f.x, f.z);
        const lift = Math.abs(Math.sin(f.roll)) * e.r * 0.55; // (lying on its side, the body rests on the ground)
        R.position.set(f.x, g + f.y + lift, f.z);
        R.rotation.y = f.yaw; R.rotation.z = f.roll; R.rotation.x = f.rx0;
        continue;
      }
      if (f.mode === 'shove' || f.mode === 'nudge' || f.mode === 'brace') {
        const k = Math.exp(-dt * (f.mode === 'brace' ? 3 : 5));
        const q = { x: P.x + f.vx * dt, z: P.z + f.vz * dt };
        resolveCollisions(q, e.r, undefined, true);
        P.x = q.x; P.z = q.z;
        f.vx *= k; f.vz *= k;
        if (f.want !== undefined && typeof e.a[e.fk] === 'number') e.a[e.fk] += wrap(f.want - e.a[e.fk]) * (1 - Math.exp(-dt * (f.mode === 'nudge' ? 3 : 2.5)));
        R.position.x = P.x; R.position.z = P.z;
        if (typeof e.a[e.fk] === 'number') R.rotation.y = e.a[e.fk];
        // the sway: a quick wobble that dies away
        if (f.amp) R.rotation.z = f.rz0 + f.side * f.amp * Math.sin(f.t * 13) * Math.exp(-f.t * 3.5);
        if (f.t > f.T) {
          const mode = f.mode, hx = f.hx, hz = f.hz;
          end(e);
          if (mode === 'shove') startFlee(e, hx, hz, 0.6);
        }
        continue;
      }
      if (f.mode === 'flee') {
        // off at a run, slowing to a walk
        // (our own track again: its own walk this frame is undone, so it doesn't go at twice the pace)
        const k = Math.max(0, 1 - f.t / f.T), sp = f.sp * (0.35 + 0.65 * k);
        const q = { x: f.x + f.dx * sp * dt, z: f.z + f.dz * sp * dt };
        resolveCollisions(q, e.r, undefined, true);
        f.x = q.x; f.z = q.z; P.x = q.x; P.z = q.z;
        f.yaw += wrap(f.want - f.yaw) * (1 - Math.exp(-dt * 8));
        if (typeof e.a[e.fk] === 'number') e.a[e.fk] = f.yaw;
        if (typeof e.a.speed === 'number') e.a.speed = Math.max(e.a.speed, sp);
        R.position.x = P.x; R.position.z = P.z; R.rotation.y = f.yaw;
        if (f.t > f.T) end(e);
      }
    }
  },
  get active() { return active.size; },
};
