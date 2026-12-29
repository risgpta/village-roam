// The sun's soft shadows: crisp where a thing meets the ground, softer the further its shadow falls from it.
//
// three draws the sun's shadow map (how far the nearest thing toward the sun is, at each spot) and compares against it.
// Here that comparison is replaced, once and for every material, before any shader is made (the shared piece of shader
// all lit materials include), by a percentage-closer soft one:
//  - after the shadow map is drawn it is boiled down to a small one (NEAR × NEAR) that holds, for the patch round each
//    spot, how much of it is covered and how high above the ground the thing covering it is — smoothly blended, so a
//    single look says whether a shadow can fall here at all (most of the picture: done) and how far it has come;
//  - the width of the blur follows from that distance, and the shadow map's own depth buffer is compared at a fixed
//    set of points spread evenly over a disc that wide (the chip blends each comparison between its four nearest
//    texels for nothing). The points never turn or jitter: no grain, and nothing crawls.
// The far edge of the shadowed square is faded out, and what is left of the light in a shadow is a little cool.
// sun.shadow.map stays an ordinary three shadow map (packed depth), for anything else that wants to read it.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const NEAR = 256;
// how soft: metres of blur (its radius) per metre between the thing and where its shadow falls, and the most of it
const SPREAD = 0.024, WIDEST = 0.45;

// (textures and numbers shared by every material: three copies a material's own uniforms, but an array only shallowly,
// so what is in it stays the same object everywhere)
const depthTex = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
depthTex.compareFunction = THREE.LessEqualCompare;
depthTex.minFilter = depthTex.magFilter = THREE.LinearFilter;
const rt = () => new THREE.WebGLRenderTarget(NEAR, NEAR, { format: THREE.RGFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
const nearA = rt(), nearB = rt();
// soft: metres from the front to the back of the shadow map · the narrowest blur · blur per metre · the widest (all as a
// share of the map's width); soft2: how many points to compare · the share of the map faded out at its edge · bias per blur
const soft = new THREE.Vector4(319, 0.0006, 0.0003, 0.005), soft2 = new THREE.Vector4(20, 0.09, 0.2, 0);
const U = { uSunDepth: [depthTex], uSunNear: [nearA.texture], uSunSoft: [soft, soft2] };

const TAPS = 24, taps = Array.from({ length: TAPS }, (_, i) => { const a = i * 2.39996323, r = Math.sqrt(i + 0.5); return `vec2(${(Math.cos(a) * r).toFixed(5)}, ${(Math.sin(a) * r).toFixed(5)})`; });
const GLSL = /* glsl */ `
#if NUM_DIR_LIGHT_SHADOWS > 0
  uniform highp sampler2DShadow uSunDepth[1];
  uniform highp sampler2D uSunNear[1];
  uniform vec4 uSunSoft[2];
  const vec2 SUN_TAPS[${TAPS}] = vec2[${TAPS}](${taps.join(', ')});
  float sunShadow(vec3 c) {
    // (what's above this spot, toward the sun, blended over the patch round it)
    vec2 near = textureLod(uSunNear[0], c.xy, 0.0).rg;
    if (near.g < 0.00002) return 1.0;
    float gap = max(c.z - near.r / near.g, 0.0) * uSunSoft[0].x;
    float r = min(uSunSoft[0].y + gap * uSunSoft[0].z, uSunSoft[0].w);
    // (a narrow edge needs only a few points)
    #ifdef SUN_FEW
      int n = 6;
    #else
      int n = r < uSunSoft[0].y * 1.7 ? 8 : int(uSunSoft[1].x);
    #endif
    float k = r / sqrt(float(n)), s = 0.0;
    for (int i = 0; i < n; i++) {
      vec2 o = SUN_TAPS[i] * k;
      s += textureLod(uSunDepth[0], vec3(c.xy + o, c.z - (abs(o.x) + abs(o.y)) * uSunSoft[1].z), 0.0);
    }
    s /= float(n);
    vec2 e = min(c.xy, 1.0 - c.xy);
    return mix(1.0, s, smoothstep(0.0, uSunSoft[1].y, min(e.x, e.y)));
  }
#endif
`;

const C = THREE.ShaderChunk;
const swap = (name, from, to) => { if (!C[name].includes(from)) throw new Error('shadows.js: ' + name); C[name] = C[name].replace(from, to); };
swap('shadowmap_pars_fragment', 'float getShadow(', GLSL + '\n\tfloat getShadow(');
// (a shaded spot keeps a breath of the sky's own blue rather than going dead: how much, and its colour)
swap('lights_fragment_begin', /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*;/.exec(C.lights_fragment_begin)?.[0] ?? '?', /* glsl */ `
    if ( directLight.visible && receiveShadow ) {
      vec3 sunAt = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;
      sunAt.z += directionalLightShadow.shadowBias;
      if ( all( greaterThanEqual( sunAt.xy, vec2( 0.0 ) ) ) && all( lessThanEqual( sunAt, vec3( 1.0 ) ) ) )
        directLight.color *= mix( vec3( 0.045, 0.062, 0.095 ), vec3( 1.0 ), sunShadow( sunAt ) );
    }`);
for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon', 'shadow']) for (const u in U) THREE.ShaderLib[k].uniforms[u] = { value: U[u] };

// ---- the small map: 8 × 8 texels of the shadow map to one (the average height of what's there, and how much of it
// there is), then blurred a little each way so it reaches as far as the widest shadow edge ----
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const flat = (uniforms, fragmentShader, defines = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending }));
const reduce = flat({ tMap: { value: null }, uBlock: { value: 8 } }, /* glsl */ `
  #include <packing>
  uniform sampler2D tMap; uniform int uBlock;
  void main(){
    ivec2 p = ivec2(gl_FragCoord.xy) * uBlock; vec2 s = vec2(0.0);
    for (int j = 0; j < uBlock; j++) for (int i = 0; i < uBlock; i++) {
      float d = unpackRGBAToDepth(texelFetch(tMap, p + ivec2(i, j), 0));
      if (d < 0.9999) s += vec2(d, 1.0);
    }
    gl_FragColor = vec4(s / float(uBlock * uBlock), 0.0, 1.0);
  }`);
const blur = flat({ tMap: { value: null }, uStep: { value: new THREE.Vector2() } }, /* glsl */ `
  uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
  void main(){
    vec2 s = texture2D(tMap, vUv).rg * 0.36;
    s += (texture2D(tMap, vUv + uStep).rg + texture2D(tMap, vUv - uStep).rg) * 0.24 + (texture2D(tMap, vUv + uStep * 2.0).rg + texture2D(tMap, vUv - uStep * 2.0).rg) * 0.08;
    gl_FragColor = vec4(s, 0.0, 1.0);
  }`);

export function setupSunShadows(renderer, sun) {
  const S = sun.shadow, cam = S.camera, draw = renderer.shadowMap.render;
  // the sharpness of the map (a side, in texels), and how many points to compare
  const setSize = (n, points) => {
    soft2.x = points;
    if (S.map && S.map.width === n) return;
    S.mapSize.set(n, n);
    S.map?.dispose();
    // (made here rather than by three, to keep its depth buffer where the shaders can compare against it)
    S.map = new THREE.WebGLRenderTarget(n, n, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depthTex });
    S.map.texture.name = 'sun.shadowMap';
    fit();
  };
  // the numbers that follow from the size of the shadowed square (again whenever that changes)
  const fit = () => {
    cam.updateProjectionMatrix();
    const w = cam.right - cam.left;
    soft.set(cam.far - cam.near, 1.3 / S.mapSize.x, SPREAD / w, WIDEST / w);
    soft2.z = (w / (cam.far - cam.near)) * 0.6;
  };
  renderer.shadowMap.render = function (lights, scene, camera) {
    const due = this.needsUpdate && lights.includes(sun);
    draw.call(this, lights, scene, camera);
    if (!due || !S.map) return;
    const was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    reduce.material.uniforms.tMap.value = S.map.texture; reduce.material.uniforms.uBlock.value = S.mapSize.x / NEAR;
    renderer.setRenderTarget(nearA); reduce.render(renderer);
    const step = blur.material.uniforms.uStep.value;
    blur.material.uniforms.tMap.value = nearA.texture; step.set(1 / NEAR, 0);
    renderer.setRenderTarget(nearB); blur.render(renderer);
    // (and down, back into the first: which is the one that's looked at)
    blur.material.uniforms.tMap.value = nearB.texture; step.set(0, 1 / NEAR);
    renderer.setRenderTarget(nearA); blur.render(renderer);
    renderer.autoClear = auto;
    renderer.setRenderTarget(was);
  };
  return { setSize, fit, NEAR, soft, soft2 };
}
