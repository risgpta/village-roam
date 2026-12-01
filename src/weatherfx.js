// The three newer weathers' own effects, beyond the light and the haze daycycle.js paints:
//  - snow: flakes drifting down round the camera, and a cover that builds up on the ground, the grass, the
//    trees and the roofs the longer it falls (and melts away again after) — one shared uniform, uSnow (0–1)
//  - the heatwave: the far land shimmering in the heat (a screen pass that wobbles the picture in a band
//    round the horizon, strongest low down where the hot ground is) and a hot, bleached grade
//  - dense fog needs nothing here: the haze and the sky's own fading (see main.js) do it
import * as THREE from 'three';

export const WX = { uSnow: { value: 0 }, uHeat: { value: 0 } };

// a GLSL helper the snowy materials share: how white a surface facing `up` (its world normal's y) goes
export const snowGLSL = /* glsl */ `
  uniform float uSnow;
  float snowCover(float up, float grain) { return uSnow * smoothstep(0.55, 0.88, up) * (0.82 + 0.18 * grain); }
  const vec3 SNOW_COL = vec3(0.86, 0.89, 0.93);
`;

// Flakes: soft round points in a 70 m box that follows the camera, each falling at its own pace with a lazy
// sideways sway, wrapping round as the box moves. uAmount fades them in and out.
export function buildSnow() {
  const N = 9000, BOX = 70, H = 30;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = Math.random() * BOX; pos[i * 3 + 1] = Math.random() * H; pos[i * 3 + 2] = Math.random() * BOX;
    seed[i * 3] = Math.random(); seed[i * 3 + 1] = Math.random(); seed[i * 3 + 2] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uWind: { value: new THREE.Vector2(0.6, 0.3) }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime, uAmount, uPx; uniform vec3 uCenter; uniform vec2 uWind;
      varying float vA;
      void main(){
        float fall = 0.9 + aSeed.x * 0.9;
        vec3 p = position;
        p.y = mod(p.y - uTime * fall, ${H.toFixed(1)});
        float ph = uTime * (0.6 + aSeed.y) + aSeed.z * 30.0;
        p.x += sin(ph) * 0.6 + uWind.x * uTime * 1.5;
        p.z += cos(ph * 0.8) * 0.6 + uWind.y * uTime * 1.5;
        vec3 rel;
        rel.xz = mod(p.xz - uCenter.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        rel.y = p.y - 8.0;
        vec3 w = uCenter + rel;
        vec4 mv = viewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        vA = step(aSeed.y, uAmount) * (1.0 - smoothstep(22.0, 34.0, length(rel.xz))) * smoothstep(0.3, 1.5, d);
        gl_PointSize = (0.05 + aSeed.z * 0.05) * uPx * 600.0 / max(d, 0.5);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){
        if (vA < 0.01) discard;
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.15, length(c));
        gl_FragColor = vec4(vec3(0.97, 0.98, 1.0), a * vA * 0.9);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.visible = false;
  return pts;
}

// The heat shimmer, as a pass after the scene is drawn. uHorizon is where the horizon sits on the screen
// (0 bottom, 1 top), worked out each frame from the camera's pitch; the wobble is strongest just below it,
// fades upward into the sky and down toward the near ground. It also warms and bleaches the picture a little.
export function heatPassShader() {
  return {
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHeat: WX.uHeat, uHorizon: { value: 0.5 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime, uHeat, uHorizon; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
      void main(){
        vec2 uv = vUv;
        if (uHeat > 0.001) {
          float dy = uv.y - uHorizon;
          float band = smoothstep(-0.32, -0.02, dy) * (1.0 - smoothstep(0.0, 0.06, dy));
          float k = band * uHeat;
          vec2 q = vec2(uv.x * 38.0, uv.y * 90.0 - uTime * 2.6);
          float wob = n(q) + 0.5 * n(q * 2.1 + 7.0) - 0.75;
          uv.x += wob * 0.0036 * k;
          uv.y += (n(q * 1.3 + 3.0) - 0.5) * 0.0028 * k;
        }
        vec4 c = texture2D(tDiffuse, uv);
        if (uHeat > 0.001) {
          float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          vec3 warm = c.rgb * vec3(1.06, 1.0, 0.9);
          c.rgb = mix(c.rgb, mix(warm, vec3(l) * vec3(1.08, 1.02, 0.92), 0.18), uHeat * 0.8);
        }
        gl_FragColor = c;
      }`,
  };
}
