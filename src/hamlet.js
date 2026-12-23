// Life in the two villages out by the ring line. Wheatfield: Punjabi farmers in bright turbans, cows by the
// haystacks. Whitesands: Kutchi herders, women in deep red and black, goats and a camel among the round huts.
// A handful of people in each go about the day: women fetching water in pots on their heads, men talking on
// charpais, an old man leaning on his stick, children chasing about, a farmer bringing in hay. Each village's
// people and animals are made when the boy first comes within reach of it (they're seen from 360 m).
import { Person } from './people.js';
import { Goat } from './animals.js';
import { groundHeight, resolveCollisions } from './world.js';
import { rng } from './noise.js';
import { onDemand, adopt } from './ondemand.js';

const damp = (dt, r) => 1 - Math.exp(-dt * r);
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const SKIN = ['#8a5a3c', '#7a4c33', '#6e4530', '#a06a48', '#93613f', '#7f5238'];
const LOOKS = {
  punjab: {
    man: (i) => ({ dress: 'kurta', top: ['#f4f2ec', '#e9dcc3', '#c9d8e8'][i % 3], bottom: '#f4f1e8', skin: SKIN[i % 6], beard: i % 2 === 0, mustache: true, headwear: 'turban', turban: ['#f2a41a', '#1e6fa8', '#c2185b', '#2e8b57'][i % 4] }),
    woman: (i) => ({ dress: 'saree', top: ['#e85fc8', '#f2b705', '#2eb84a'][i % 3], bottom: ['#7a2b6e', '#c4241c', '#1e6fa8'][i % 3], veil: true, skin: SKIN[(i + 2) % 6] }),
  },
  bihar: {
    man: (i) => ({ dress: 'dhoti', top: ['#f4f1e8', '#e9dcc3', '#dfe6ea'][i % 3], bottom: '#f4f1e8', skin: SKIN[(i + 2) % 6], mustache: true, headwear: i % 2 ? 'turban' : undefined, turban: ['#f2efe6', '#c4241c'][i % 2], sleeves: 'short' }),
    woman: (i) => ({ dress: 'saree', top: ['#f2b705', '#c4241c', '#2e8b57'][i % 3], bottom: ['#c4241c', '#f2b705', '#7a2b6e'][i % 3], veil: true, skin: SKIN[(i + 1) % 6] }),
  },
  bengal: {
    man: (i) => ({ dress: 'dhoti', top: ['#f4f1e8', '#dfe6ea', '#e9dcc3'][i % 3], bottom: '#f4f1e8', skin: SKIN[(i + 3) % 6], mustache: i % 2 === 0, sleeves: 'short' }),
    woman: (i) => ({ dress: 'saree', top: ['#f6f2e8', '#f6f2e8', '#e85fc8'][i % 3], bottom: ['#c4241c', '#c4241c', '#2a6aa8'][i % 3], veil: true, skin: SKIN[(i + 4) % 6] }), // the white saree with a red border
  },
  pahadi: {
    man: (i) => ({ dress: 'kurta', top: ['#6a5a4a', '#8a7a6a', '#4a4a52'][i % 3], bottom: '#3a3a42', skin: SKIN[(i + 3) % 6], mustache: true, headwear: 'topi', turban: '#2a5a3a' }),
    woman: (i) => ({ dress: 'saree', top: ['#7a2b6e', '#2a5a3a', '#c4241c'][i % 3], bottom: ['#3a2a4a', '#6a2a2a', '#2a3a5a'][i % 3], veil: true, skin: SKIN[(i + 5) % 6] }),
  },
  raj: {
    man: (i) => ({ dress: 'dhoti', top: ['#f4f1e8', '#f2efe6', '#e9dcc3'][i % 3], bottom: '#f4f1e8', skin: SKIN[(i + 2) % 6], mustache: true, beard: i % 3 === 2, headwear: 'turban', turban: ['#e0612b', '#c2185b', '#f2b705', '#c4241c'][i % 4] }),
    woman: (i) => ({ dress: 'saree', top: ['#e85fc8', '#f2b705', '#c4241c'][i % 3], bottom: ['#e0612b', '#7a2b6e', '#2e8b57'][i % 3], veil: true, skin: SKIN[(i + 4) % 6] }), // ghagra and odhni in bright colours
  },
  kutch: {
    man: (i) => ({ dress: 'dhoti', top: '#f4f1e8', bottom: '#f4f1e8', skin: SKIN[(i + 1) % 6], mustache: true, headwear: 'turban', turban: ['#ffffff', '#c4241c', '#f2efe6'][i % 3] }),
    woman: (i) => ({ dress: 'saree', top: ['#1a1a1a', '#c4241c', '#2a2a6a'][i % 3], bottom: ['#c4241c', '#1a1a1a', '#e0612b'][i % 3], veil: true, skin: SKIN[(i + 3) % 6] }),
  },
};
const kid = (i) => ({ dress: i % 2 ? 'saree' : 'shorts', k: 0.66, headScale: 1.22, top: ['#f2c21a', '#e0612b', '#2e8b57'][i % 3], bottom: ['#2a3a6a', '#c2185b'][i % 2], pallu: false, braids: i % 2 === 1, veil: false, skin: SKIN[(i + 4) % 6], sleeves: 'short' });

export function buildHamlets(scene, villages) {
  const R = rng(4417);
  const all = [];
  for (const [vi, v] of villages.entries()) {
    const L = LOOKS[v.style] ?? LOOKS.punjab;
    const homes = v.homes.length ? v.homes : [{ x: v.x + 10, z: v.z, rot: 0 }];
    const doorOf = (h) => ({ x: h.x + Math.sin(h.rot) * 4.2, z: h.z + Math.cos(h.rot) * 4.2 });
    const centre = { x: v.x, z: v.z };
    const folk = [], animals = [];
    all.push({ v, folk, animals, homes, doorOf, centre });
    onDemand({ name: `the people of ${v.name}`, x: v.x, z: v.z, r: 820, *build() {
      const R = rng(4418 + vi);
      const add = (o, role, extra = {}) => {
        const p = new Person(o);
        adopt(scene, p.root);
        const h = homes[Math.floor(R() * homes.length)], d = doorOf(h);
        const f = { p, role, x: d.x, z: d.z, tx: d.x, tz: d.z, face: R() * 6.28, timer: R() * 8, speed: 0, ...extra };
        folk.push(f);
        return f;
      };
      // women fetching water, a woman at her door, men on a charpai, an old man with his stick, children, a farmer
      for (let i = 0; i < 2; i++) { const f = add(L.woman(i), 'water'); f.p.prop('potHead', true); yield; }
      add(L.woman(2), 'door'); yield;
      for (let i = 0; i < 2; i++) { const f = add(L.man(i), 'talk'); f.x = centre.x + (i ? 1.6 : -1.6); f.z = centre.z + 3; f.face = i ? -Math.PI / 2 : Math.PI / 2; yield; }
      { const f = add(L.man(2), 'elder'); f.p.prop('stick', true); yield; }
      for (let i = 0; i < 2; i++) { add(kid(i + (v.style === 'kutch' ? 2 : 0)), 'kid'); yield; }
      { const f = add(L.man(3), 'farmer'); f.p.prop('hay', true); yield; }
      // the canal villages are big, busy places: more of everyone
      if (v.canal || v.big) {
        for (let i = 0; i < 3; i++) { const f = add(L.woman(i + 3), 'water'); f.p.prop(i === 1 ? 'bundle' : 'potHead', true); yield; }
        for (let i = 0; i < 2; i++) { add(L.woman(i + 1), 'door'); yield; }
        for (let i = 0; i < 3; i++) { add(kid(i), 'kid'); yield; }
        for (let i = 0; i < 2; i++) { const f = add(L.man(i + 4), 'farmer'); f.p.prop(i ? 'stick' : 'hay', true); yield; }
        for (let i = 0; i < 2; i++) { const f = add(L.man(i + 1), 'talk'); f.x = centre.x + (i ? 1.6 : -1.6); f.z = centre.z - 3; f.face = i ? -Math.PI / 2 : Math.PI / 2; yield; }
        { const f = add(L.man(5), 'elder'); f.p.prop('stick', true); yield; }
      }
      // the big villages are bigger still: more women at the well and in the doorways, more children, men at the
      // tea stall, farmers going out to the fields
      if (v.big) {
        for (let i = 0; i < 3; i++) { const f = add(L.woman(i + 6), 'water'); f.p.prop('potHead', true); yield; }
        for (let i = 0; i < 3; i++) { add(L.woman(i + 4), 'door'); yield; }
        for (let i = 0; i < 3; i++) { add(kid(i + 1), 'kid'); yield; }
        for (let i = 0; i < 3; i++) { const f = add(L.man(i + 6), 'farmer'); f.p.prop(['hay', 'stick', 'bundle'][i], true); yield; }
        for (let i = 0; i < 2; i++) { const f = add(L.man(i + 3), 'talk'); f.x = centre.x + 4 + (i ? 1.6 : -1.6); f.z = centre.z; f.face = i ? -Math.PI / 2 : Math.PI / 2; yield; }
        for (let i = 0; i < 2; i++) { const f = add(L.man(i + 7), 'elder'); f.p.prop('stick', true); yield; }
      }
      // the animals: cows at Wheatfield; goats and a decorated camel at Whitesands
      const beast = (a) => { animals.push(a); adopt(scene, a.root); };
      const pen = { x: v.x + Math.cos(v.th + Math.PI) * 44, z: v.z + Math.sin(v.th + Math.PI) * 44, r: 14 };
      if (v.style === 'kutch') {
        for (let i = 0; i < 5; i++) yield beast(new Goat([['#1d1a19', '#2a2524'], ['#5a3a26', '#e8e0d2'], ['#efe9dd', '#d9cdb8']][i % 3], 0.95 + R() * 0.1, pen, R));
        yield beast(new Goat(['#c49a62', '#e2c89a', 1], 1, { ...pen, r: 10 }, R, null, 'camel'));
      } else for (let i = 0; i < 2; i++) yield beast(new Goat([['#ece6da'], ['#b98e64']][i], 0.95, pen, R, null, 'cow'));
      // and in the big villages a flock of goats, a buffalo or two, and (in Redrock) a camel
      if (v.big) {
        const pen2 = { x: v.x + Math.cos(v.th) * 60, z: v.z + Math.sin(v.th) * 60, r: 14 };
        for (let i = 0; i < 6; i++) yield beast(new Goat([['#1d1a19', '#2a2524'], ['#5a3a26', '#e8e0d2'], ['#efe9dd', '#d9cdb8']][i % 3], 0.95 + R() * 0.1, pen2, R));
        for (let i = 0; i < 2; i++) yield beast(new Goat([['#2a2624'], ['#ece6da']][i], 1.0, pen, R, null, 'cow'));
        if (v.style === 'raj') yield beast(new Goat(['#c49a62', '#e2c89a', 1], 1, { ...pen2, r: 10 }, R, null, 'camel'));
      }
    } });
  }

  const pickTarget = (H, f) => {
    if (f.role === 'water') { // to the village centre (the well) and back to a door
      f.toCentre = !f.toCentre;
      if (f.toCentre) { f.tx = H.centre.x + (R() - 0.5) * 4; f.tz = H.centre.z - 4 + (R() - 0.5) * 2; }
      else { const d = H.doorOf(H.homes[Math.floor(R() * H.homes.length)]); f.tx = d.x; f.tz = d.z; }
      f.timer = 6 + R() * 6;
    } else if (f.role === 'kid') { const a = R() * 6.28, d = 4 + R() * 14; f.tx = H.centre.x + Math.cos(a) * d; f.tz = H.centre.z + Math.sin(a) * d; f.timer = 1 + R() * 3; }
    else if (f.role === 'farmer') {
      f.out = !f.out;
      const a = H.v.th + Math.PI + (R() - 0.5), d = f.out ? (H.v.big ? 70 : 42) : 8;
      f.tx = H.centre.x + Math.cos(a) * d; f.tz = H.centre.z + Math.sin(a) * d; f.timer = 8 + R() * 8;
    } else if (f.role === 'elder') { const d = H.doorOf(H.homes[Math.floor(R() * H.homes.length)]); f.tx = (d.x + H.centre.x) / 2; f.tz = (d.z + H.centre.z) / 2; f.timer = 20 + R() * 20; }
  };
  let night = false;
  return {
    hamlets: all,
    setNight(n) { night = n; },
    update(dt, player) {
      for (const H of all) {
        const d = Math.hypot(player.x - H.v.x, player.z - H.v.z);
        const vis = d < 360;
        for (const f of H.folk) f.p.root.visible = vis;
        for (const a of H.animals) a.root.visible = vis;
        if (d > 230) continue;
        for (const a of H.animals) { a.night = night; a.update(dt, player); }
        for (const f of H.folk) {
          if (f.p.fallT > 0) { f.p.update(dt, 0, 'idle'); continue; }
          const moves = f.role === 'water' || f.role === 'kid' || f.role === 'farmer' || f.role === 'elder';
          let speed = 0, action = 'idle';
          if (moves && !night) {
            const dx = f.tx - f.x, dz = f.tz - f.z, dd = Math.hypot(dx, dz);
            if (dd > 0.3) {
              speed = f.role === 'kid' ? 2.4 : f.role === 'elder' ? 0.7 : 1.1;
              const k = Math.min(1, (speed * dt) / dd);
              const q = { x: f.x + dx * k, z: f.z + dz * k };
              resolveCollisions(q, 0.3, undefined, true);
              f.x = q.x; f.z = q.z;
              f.face += wrapA(Math.atan2(dx, dz) - f.face) * damp(dt, 6);
            } else { f.timer -= dt; if (f.timer <= 0) pickTarget(H, f); }
          }
          if (f.role === 'talk') action = 'sit';
          else if (f.role === 'door') action = night ? 'idle' : 'sit';
          else if (f.role === 'elder' && speed === 0) action = 'lean';
          else if (speed > 0) action = f.role === 'water' || f.role === 'farmer' ? 'carry' : 'walk';
          f.p.root.position.set(f.x, groundHeight(f.x, f.z) + (action === 'sit' ? 0 : 0), f.z);
          f.p.root.rotation.y = f.face;
          f.p.update(dt, speed, action);
        }
      }
    },
  };
}
