// How the ground reads the contact field (see contact.js): where things touch it, it goes a soft, muted slate. Kept on
// its own, with nothing but the uniforms, since the terrain is also imported by the bake workers.
export const CONTACT = { uContact: { value: null }, uContactAt: { value: [0, 0, 0, 0] } }; // (middle x, z · 1 / size · how strong)
// a floor that isn't the land itself but is driven and stood on (a bridge's road, a level crossing, the helipad): marked, its
// material gets the same darkness with its grain (see realism.js)
export const ground = (m) => { m.userData.ground = true; return m; };
export const contactGLSL = /* glsl */ `
  uniform sampler2D uContact; uniform vec4 uContactAt;
  float contactAt(vec2 xz) { return textureLod(uContact, (xz - uContactAt.xy) * uContactAt.z + 0.5, 0.0).r * uContactAt.w; }
  // darker, and part of the way from its own colour to blue-grey; snow only goes a pale blue-grey
  vec3 contactTint(vec3 c, float a, float snow) {
    a *= 1.0 - 0.32 * snow;
    float l = dot(c, vec3(0.3, 0.55, 0.15));
    return mix(c, mix(c, vec3(l), 0.45) * vec3(0.27, 0.305, 0.37) + vec3(0.005, 0.0065, 0.01), a);
  }
`;
