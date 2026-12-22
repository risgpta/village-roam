// Making every shader before it's needed, without the waste. three's compile() prepares every material it is
// given: with thousands of materials sharing a few dozen shaders, each got its own private copy of a hundred
// or so settings — some 150 MB of them, most for things that are never in sight. Here only the first of each
// kind of surface is prepared (that's what makes the shader); any other gets its settings when it's first drawn.
const seen = new Set();
let lights = null, lit = null;
const ids = new Map(); // long strings (a shader's source, a hook's code) → a short number
const idOf = (s) => { let i = ids.get(s); if (i === undefined) ids.set(s, (i = ids.size)); return i; };
const MORE = ['anisotropy', 'clearcoat', 'dispersion', 'iridescence', 'sheen', 'transmission', 'alphaTest'];
const FLAGS = ['transparent', 'blending', 'alphaToCoverage', 'alphaHash', 'vertexColors', 'fog', 'flatShading', 'sizeAttenuation', 'dithering', 'toneMapped', 'premultipliedAlpha', 'side', 'depthPacking', 'combine', 'precision', 'forceSinglePass', 'wireframe', 'normalMapType', 'glslVersion', 'name'];

// everything about a surface that decides which shader it gets (see three's WebGLPrograms.getParameters)
const matKeys = new WeakMap();
function matKey(m) {
  let k = matKeys.get(m);
  if (k !== undefined) return k;
  k = m.type + '|' + idOf(m.customProgramCacheKey());
  if (m.isShaderMaterial) k += '|' + idOf(m.vertexShader) + ',' + idOf(m.fragmentShader);
  if (m.defines) k += '|' + JSON.stringify(m.defines);
  for (const f of FLAGS) k += ',' + (m[f] ?? '');
  for (const f of MORE) k += m[f] > 0 ? '+' : '-';
  for (const n in m) { const t = m[n]; if (t && t.isTexture) k += `|${n}${t.channel}${t.mapping}${t.colorSpace}${t.isVideoTexture ? 'v' : ''}`; }
  matKeys.set(m, k);
  return k;
}
function shapeKey(o) {
  const g = o.geometry, a = g?.attributes ?? {}, mo = g?.morphAttributes ?? {};
  return (o.isInstancedMesh ? 'i' + (o.instanceColor ? 1 : 0) + (o.morphTexture ? 1 : 0) : o.isBatchedMesh ? 'b' + (o._colorsTexture ? 1 : 0) : o.isSkinnedMesh ? 's' : o.isPoints ? 'p' : o.isLine ? 'l' : o.isSprite ? 'x' : 'm')
    + (a.tangent ? 't' : '') + (a.color?.itemSize === 4 ? 'a' : '') + (o.isPoints && a.uv ? 'u' : '')
    + (mo.position?.length ?? '') + (mo.normal ? 'n' : '') + (mo.color ? 'c' : '');
}

// Prepares the shaders for anything new under the given roots, for drawing into the given target. Returns a
// promise that's done when they're ready, or null if there was nothing new.
export function warmUp(renderer, camera, scene, roots, target) {
  const fresh = [];
  for (const r of roots) r.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
    let isNew = false;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const k = shapeKey(o) + matKey(m);
      if (!seen.has(k)) { seen.add(k); isNew = true; }
    }
    if (isNew) fresh.push(o);
  });
  if (!fresh.length) return null;
  // (what compile() asks of the thing it's given is only to be walked through)
  const list = { traverse: (fn) => fresh.forEach(fn), traverseVisible: () => {} };
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  // (the scene as compile() sees it: the lights, found once — there are the same ones all along, see the
  // headlight in main.js — rather than a walk through everything in it each time)
  if (!lights) { lights = []; scene.traverseVisible((o) => { if (o.isLight) lights.push(o); }); }
  lit ??= Object.create(scene, { traverseVisible: { value: (fn) => lights.forEach(fn) } });
  let done;
  try { done = renderer.compileAsync(list, camera, lit); } finally { renderer.setRenderTarget(was); }
  return done.catch(() => {});
}
