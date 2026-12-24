import * as THREE from "three";
import { mobile } from "./rendering";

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
  const search = mobile ? 10 : 14, filter = mobile ? 16 : 20;
  const range = `${(NEAR * FAR).toFixed(1)}/(${FAR.toFixed(1)}-DEPTH*${(FAR - NEAR).toFixed(1)})`;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, start) + `
    #define SUN_CM(DEPTH) (${range})
    float here = SUN_CM(shadowCoord.z), toMap = 1. / (here * ${SPREAD});
    float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    vec2 first = vec2(cos(spin), sin(spin)), dir = first;
    const mat2 turn = mat2(-.737369, .675490, -.675490, -.737369); // golden angle
    float gap = 0., found = 0.;
    for (int i = 0; i < ${search}; i++) {
      float r = sqrt((float(i) + .5) / ${search}.) * 1.7;
      float d = SUN_CM(textureLod(shadowMap, shadowCoord.xy + dir * r * toMap, 0.).r);
      dir = turn * dir;
      if (d < here - .07 - r * 2.) { gap += here - d; found += 1.; }
    }
    float mid = SUN_CM(textureLod(shadowMap, shadowCoord.xy, 0.).r);
    if (mid < here - .07) { gap += here - mid; found += 1.; }
    if (found > 0.) {
      dir = first;
      // Never narrower than a few texels of the map, or their square edges show as steps.
      float blur = clamp(gap / found * .055, .1, 1.7), open = 0.;
      for (int i = 0; i < ${filter}; i++) {
        float r = sqrt((float(i) + .5) / ${filter}.) * blur;
        float d = SUN_CM(textureLod(shadowMap, shadowCoord.xy + dir * r * toMap, 0.).r);
        dir = turn * dir;
        // A blocker only just in front fades in: on a surface edge-on to the sun a hard test flips from texel to texel.
        open += smoothstep(-.2, -.07, d - here + r * 2.);
      }
      shadow = open / ${filter}.;
    }
  ` + chunk.slice(last);
}
export const SUN_RANGE = { near: NEAR, far: FAR };
