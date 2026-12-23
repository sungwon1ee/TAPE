import * as THREE from "three";

/**
 * Shadows that behave: crisp where a thing touches the desk, softer the further
 * it stands from what it shades. First look for what blocks the sun, then blur by
 * the gap. Replaces three's plain shadow test; written for the one SpotLight here.
 */
const NEAR = 50, FAR = 210, SPREAD = 0.9; // SPREAD: shadow map width per unit of distance

export function softShadows(renderer: THREE.WebGLRenderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const start = chunk.indexOf("float depth = textureLod( shadowMap, shadowCoord.xy, 0.0 ).r;");
  const last = chunk.indexOf("#endif", start) + "#endif".length;
  if (start < 0) return console.warn("three changed its shadow shader; shadows will be hard-edged");
  const range = `${(NEAR * FAR).toFixed(1)}/(${FAR.toFixed(1)}-DEPTH*${(FAR - NEAR).toFixed(1)})`;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, start) + `
    #define SUN_CM(DEPTH) (${range})
    float here = SUN_CM(shadowCoord.z), toMap = 1. / (here * ${SPREAD});
    float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float gap = 0., found = 0.;
    for (int i = 0; i < 18; i++) {
      float r = sqrt((float(i) + .5) / 18.) * 1.7, a = float(i) * 2.3999632 + spin;
      float d = SUN_CM(textureLod(shadowMap, shadowCoord.xy + vec2(cos(a), sin(a)) * r * toMap, 0.).r);
      if (d < here - .07 - r * 2.) { gap += here - d; found += 1.; }
    }
    float mid = SUN_CM(textureLod(shadowMap, shadowCoord.xy, 0.).r);
    if (mid < here - .07) { gap += here - mid; found += 1.; }
    if (found > 0.) {
      float blur = clamp(gap / found * .055, .035, 1.7), open = 0.;
      for (int i = 0; i < 26; i++) {
        float r = sqrt((float(i) + .5) / 26.) * blur, a = float(i) * 2.3999632 + spin;
        float d = SUN_CM(textureLod(shadowMap, shadowCoord.xy + vec2(cos(a), sin(a)) * r * toMap, 0.).r);
        open += step(here - .07 - r * 2., d);
      }
      shadow = open / 26.;
    }
  ` + chunk.slice(last);
}
export const SUN_RANGE = { near: NEAR, far: FAR };
