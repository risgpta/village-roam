// Flowing river: a ribbon along the river curve with a procedural normal-mapped water shader. (The waterfall is in
// falls.js.)
import * as THREE from 'three';
import { WATER_Y, RIVER_HALF, riverX, WF, fallsMeander, PLAY_RADIUS, TRIB, tribLevel, CANAL, WATER, RAPID, rapidLevel } from './world.js';
// a hash and a smooth value noise, for the water shaders here and in falls.js
export const NOISE = /* glsl */ `
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
  }
`;
// how far (x, z) is from the stream that runs from the plunge pool down the gorge to the river
export function streamDist(x, z) {
  const u = WF.x - x;
  if (u < 4 || u > WF.Lr + 2) return Infinity;
  return Math.abs(z - (WF.z + fallsMeander(u)));
}

export function buildRiver() {
  // the river runs right across the land, out to the hills beyond the edge of the country
  const zMax = PLAY_RADIUS + 450, zMin = -zMax, segs = Math.round((zMax - zMin) / 1.33), across = 10, half = RIVER_HALF + 2.5;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const z = zMin + ((zMax - zMin) * i) / segs;
    const cx = riverX(z);
    for (let j = 0; j <= across; j++) {
      const u = j / across;
      pos.push(cx + (u * 2 - 1) * half, WATER_Y, z);
      uv.push(u, z);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j, b = a + across + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uRain: { value: 0 },
        uNight: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color('#ffe2b0') },
        uSky: { value: new THREE.Color('#8fb3d6') },
        uHorizon: { value: new THREE.Color('#e8d6b8') },
        uDeep: { value: new THREE.Color('#1d5650') },
        uShallow: { value: new THREE.Color('#5d8a6a') },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform float uRain, uNight;
      uniform vec3 uSunDir, uSunColor, uSky, uHorizon, uDeep, uShallow;
      varying vec3 vWorld;
      varying vec2 vUv;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
      }
      float waves(vec2 p) {
        float t = uTime;
        float h = vnoise(p * vec2(0.55, 0.35) - vec2(0.0, t * 0.55)) * 0.5;
        h += vnoise(p * vec2(1.3, 0.9) - vec2(t * 0.1, t * 1.1) + 3.7) * 0.28;
        h += vnoise(p * vec2(3.1, 2.3) - vec2(-t * 0.2, t * 1.8) + 9.1) * 0.14;
        h += vnoise(p * vec2(7.0, 5.0) - vec2(0.0, t * 2.6) + 1.3) * 0.07;
        h += uRain * (vnoise(p * 9.0 + vec2(t * 3.1, -t * 2.3)) * 0.12 + vnoise(p * 17.0 - vec2(t * 4.0, t * 1.7)) * 0.08);
        return h;
      }
      void main() {
        vec2 p = vWorld.xz;
        float e = 0.06;
        float hc = waves(p);
        float hx = waves(p + vec2(e, 0.0));
        float hz = waves(p + vec2(0.0, e));
        vec3 N = normalize(vec3((hc - hx) / e * 0.35, 1.0, (hc - hz) / e * 0.35));
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 Rf = reflect(-V, N);
        vec3 refl = mix(uHorizon, uSky, smoothstep(-0.05, 0.25, Rf.y));
        // the banks and their trees mirrored in the water: a dark, broken band just above the horizon line
        float bankR = (1.0 - smoothstep(0.03, 0.2 + 0.1 * vnoise(vec2(Rf.x * 9.0 + p.x * 0.05, p.y * 0.02)), Rf.y)) * smoothstep(-0.02, 0.03, Rf.y);
        refl = mix(refl, vec3(0.09, 0.15, 0.08) * (0.5 + length(uSky)), bankR * 0.7);
        float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float depth = smoothstep(0.12, 0.7, edge);
        vec3 body = mix(uShallow, uDeep, depth);
        // looking straight down near the bank you see the sandy bed, rippled with light
        float bed = (1.0 - smoothstep(0.1, 0.42, edge)) * max(dot(N, V), 0.0);
        float caust = pow(vnoise(p * 2.3 + N.xz * 3.0 + uTime * 0.25) * vnoise(p * 3.1 - uTime * 0.3 + 5.0), 1.5) * 3.0;
        body = mix(body, vec3(0.52, 0.47, 0.33) * (0.75 + caust * 0.6), bed * 0.55);
        float streak = vnoise(vec2(p.x * 1.6, p.y * 0.12 - uTime * 0.9));
        body *= 0.9 + streak * 0.2;
        vec3 col = mix(body, refl, clamp(fres * 0.85, 0.0, 1.0));
        float sd = max(dot(Rf, uSunDir), 0.0);
        col += uSunColor * (pow(sd, 350.0) * 6.0 + pow(sd, 40.0) * 0.25);
        float foam = (1.0 - smoothstep(0.12, 0.2, edge)) * smoothstep(0.45, 0.8, vnoise(p * 2.0 + vec2(0.0, -uTime * 0.8)));
        col = mix(col, vec3(0.9, 0.9, 0.85), foam * 0.35);
        float alpha = mix(0.3, 0.8, smoothstep(0.08, 0.4, edge));
        col *= 1.0 - uRain * 0.25;
        col = mix(col, col * vec3(0.35, 0.42, 0.6), uNight);
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  // the little river: a narrower ribbon along its course, stepping down with its water level, same water
  {
    const P = TRIB.path, q = {}, w = TRIB.half + 1.2, n = Math.ceil(P.L / 2), acr = 6, tp = [], tu = [], ti = [];
    for (let i = 0; i <= n; i++) {
      const s = (P.L * i) / n; P.at(s, q);
      const y = tribLevel(s);
      // across the river toward its right bank, so the triangles face up (wound the same way as the big river's)
      for (let j = 0; j <= acr; j++) { const u = j / acr, o = (u * 2 - 1) * w; tp.push(q.x + q.tz * o, y, q.z - q.tx * o); tu.push(u, s); }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < acr; j++) { const a = i * (acr + 1) + j, b = a + acr + 1; ti.push(a, b, a + 1, a + 1, b, b + 1); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2));
    tg.setIndex(ti);
    tg.computeVertexNormals();
    const tm = new THREE.Mesh(tg, mat);
    tm.renderOrder = 2; // its levels are absolute; as a child it rises and falls with the river through the seasons
    mesh.add(tm);
  }
  // the canal: a level ribbon of water between its brick sides (fed from upstream, it doesn't drop with the
  // river in summer — its parent's seasonal offset is taken back out each frame)
  {
    const P = CANAL.path, q = {}, w = CANAL.half + 0.35, n = Math.ceil(P.L / 2.5), acr = 4, cp = [], cu = [], ci = [];
    for (let i = 0; i <= n; i++) {
      const s2 = (P.L * i) / n; P.at(s2, q);
      if (CANAL.crossings.some((cs) => Math.abs(s2 - cs) < 2.6)) { for (let j = 0; j <= acr; j++) { cp.push(q.x, CANAL.level - 3, q.z); cu.push(j / acr, s2); } continue; } // (under the causeways)
      for (let j = 0; j <= acr; j++) { const u = j / acr, o = (u * 2 - 1) * w; cp.push(q.x + q.tz * o, CANAL.level, q.z - q.tx * o); cu.push(u, s2); }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < acr; j++) { const a2 = i * (acr + 1) + j, b = a2 + acr + 1; ci.push(a2, b, a2 + 1, a2 + 1, b, b + 1); }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(cu, 2));
    cg.setIndex(ci);
    cg.computeVertexNormals();
    const cm = new THREE.Mesh(cg, mat);
    cm.renderOrder = 2;
    cm.onBeforeRender = () => { cm.position.y = -WATER.off; };
    mesh.add(cm);
  }
  mesh.add(rushingRiver(mat));
  return mesh;
}

// Tez Nadi: a ribbon down its course, stepping down with its level. Its water races downstream — streaks and
// churning white foam carried along fast, whiter where it drops steeply, foam along the banks — and it doesn't
// rise or fall with the seasons (it's fed by the hills).
function rushingRiver(riverMat) {
  const P = RAPID.path, q = {}, w = RAPID.half + 1.1, n = Math.ceil(P.L / 2), acr = 6, pos = [], uv = [], sl = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const s = (P.L * i) / n; P.at(s, q);
    const y = rapidLevel(s) + 0.03, slope = Math.max(0, (rapidLevel(s - 8) - rapidLevel(s + 8)) / 16);
    for (let j = 0; j <= acr; j++) { const u = j / acr, o = (u * 2 - 1) * w; pos.push(q.x + q.tz * o, y, q.z - q.tx * o); uv.push(u, s); sl.push(Math.min(0.4, slope)); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < acr; j++) { const a = i * (acr + 1) + j, b = a + acr + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSlope', new THREE.Float32BufferAttribute(sl, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uSky: { value: new THREE.Color('#9fbad0') }, uSpeed: { value: RAPID.speed } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute float aSlope;
      varying vec2 vUv; varying float vSlope; varying vec3 vWorld;
      void main() {
        vUv = uv; vSlope = aSlope;
        vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime, uNight, uSpeed; uniform vec3 uSky;
      varying vec2 vUv; varying float vSlope; varying vec3 vWorld;
      ${NOISE}
      void main() {
        float t = uTime * uSpeed;
        float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
        // the water carried downstream: broad swirls, quick ripples, long streaks
        float f1 = vnoise(vec2(vUv.x * 5.0, vUv.y * 0.45 - t * 0.45));
        float f2 = vnoise(vec2(vUv.x * 13.0 + 3.0, vUv.y * 1.5 - t * 1.5));
        float f3 = vnoise(vec2(vUv.x * 27.0 + 7.0, vUv.y * 3.2 - t * 3.2));
        float streak = vnoise(vec2(vUv.x * 18.0, vUv.y * 0.18 - t * 0.18));
        float churn = f1 * 0.5 + f2 * 0.35 + f3 * 0.25;
        float white = smoothstep(0.62 - vSlope * 1.6, 0.95 - vSlope * 1.2, churn) * (0.55 + vSlope * 5.0);
        white += (1.0 - smoothstep(0.0, 0.2, edge)) * smoothstep(0.35, 0.75, f3) * 0.7; // foam against the banks
        white = clamp(white, 0.0, 1.0);
        vec3 deep = vec3(0.10, 0.27, 0.27), shallow = vec3(0.32, 0.46, 0.38);
        vec3 col = mix(shallow, deep, smoothstep(0.08, 0.6, edge));
        col *= 0.82 + streak * 0.32 + f2 * 0.1;
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(V.y, 0.0), 3.0);
        col = mix(col, uSky, fres * 0.45 + (f2 - 0.5) * 0.08);
        col = mix(col, vec3(0.93, 0.96, 0.95), white * 0.9);
        float alpha = mix(0.5, 0.93, smoothstep(0.04, 0.28, edge)) + white * 0.2;
        col = mix(col, col * vec3(0.35, 0.42, 0.6), uNight);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <fog_fragment>
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 2;
  m.onBeforeRender = () => {
    m.position.y = -WATER.off; // (a child of the big river's mesh, which rises and falls with the seasons: undo that)
    mat.uniforms.uTime.value = performance.now() / 1000;
    if (riverMat.uniforms.uNight) mat.uniforms.uNight.value = riverMat.uniforms.uNight.value;
    if (riverMat.uniforms.uSky) mat.uniforms.uSky.value.copy(riverMat.uniforms.uSky.value);
  };
  return m;
}
