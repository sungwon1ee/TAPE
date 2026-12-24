import * as THREE from "three";
import encoded from "./materials/bounce.bin?url&inline";
import cameraData from "./materials/camera-gi.bin?url&no-inline";
import { bakeParts } from "./bakeParts";
import type { Camcorder } from "./camcorder";
import { ROOM } from "./room";

// scripts/bake-light.mjs stores sqrt(irradiance / range) as RGB8. Inlining
// avoids a blocking fetch or a second material compile during startup.
const bytes = Uint8Array.from(atob(encoded.slice(encoded.indexOf(",") + 1)), c => c.charCodeAt(0));
const [size, nx, ny, nz, range] = bytes;
const split = 5 + size * size * 3;
if (bytes.length !== split + nx * ny * nz * 6 * 3) throw new Error("Invalid light bake");
const deskLight = new THREE.DataTexture(bytes.subarray(5, split), size, size);
const probes = new THREE.Data3DTexture(bytes.subarray(split), nx, ny, nz * 6);
for (const t of [deskLight, probes]) {
  t.format = THREE.RGBFormat;
  t.internalFormat = "RGB8"; // WebGL texStorage requires a sized format.
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
}

const deskShader = /* glsl */ `
  uniform sampler2D roomLight;
  vec3 bounce(vec3 p, vec3 n) {
    vec2 extent = mix(-roomMin.xz, roomMax.xz, step(vec2(0.),p.xz));
    vec2 uv = .5 + .5 * sign(p.xz) * sqrt(abs(p.xz) / extent);
    float side = float(textureSize(roomLight, 0).x);
    vec3 e = texture2D(roomLight, (uv * (side - 1.) + .5) / side).rgb;
    return e * e;
  }`;

// Three trilinear reads from a six-sided irradiance volume. Blend the
// appropriate hemispheres using the squared world-space normal components.
const volumeShader = /* glsl */ `
  uniform highp sampler3D roomLight;
  vec3 lobe(vec3 uv, float face) {
    vec3 e = texture(roomLight, vec3(uv.xy, (uv.z + face) / 6.)).rgb;
    return e * e;
  }
  vec3 bounce(vec3 p, vec3 n) {
    vec3 uv = clamp((p-roomMin)/(roomMax-roomMin),0.,1.);
    uv.y = sqrt(uv.y);
    vec3 res = vec3(textureSize(roomLight, 0)) / vec3(1.,1.,6.);
    uv = (uv * (res-1.) + .5) / res;
    vec3 faces = vec3(1.,3.,5.) - step(vec3(0.),n);
    vec3 w = n*n;
    return w.x*lobe(uv,faces.x) + w.y*lobe(uv,faces.y) + w.z*lobe(uv,faces.z);
  }`;

// One attribute per vertex. Flat faces carry an atlas coordinate, rounded
// edges and screws carry the actual RGB bounce and occlusion, interpolated
// across the existing triangles. No extra runtime meshes or render passes.
// It is by far the largest file here, so nothing waits for it: until it lands
// the machine is lit by the room alone, and `partShare` then brings it in.
const partAtlas = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
partAtlas.value.needsUpdate = true;
export const partShare = { value: 0 };
/** Two megabytes, so call it once nothing the first picture needs is still on its way. */
export async function loadCamera(cam: Camcorder) {
  const res = await fetch(cameraData, { priority: "low" });
  if (!res.ok || !res.body) throw Error("Missing camera bake");
  const bytes = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const [version, w, h, count] = new Uint32Array(bytes, 0, 4);
  const meshes = bakeParts(cam).filter(m => !(m instanceof THREE.InstancedMesh));
  const counts = new Uint32Array(bytes, 16, count);
  let offset = 16 + 4 * count;
  if (version !== 2 || count !== meshes.length || meshes.some((m,i) => m.geometry.attributes.position.count !== counts[i]) ||
      offset + counts.reduce((sum,n) => sum + n * 8, 0) + w * h * 4 !== bytes.byteLength)
    throw Error("Camera mesh changed. Run npm run bake:camera");
  const seen = new Set<THREE.BufferGeometry>();
  for (const [i, m] of meshes.entries()) {
    // Several copies of the same screw share a geometry, but not a location.
    if (seen.has(m.geometry)) m.geometry = m.geometry.clone();
    seen.add(m.geometry);
    m.geometry.setAttribute("partLight", new THREE.BufferAttribute(new Uint16Array(bytes, offset, counts[i] * 4), 4));
    offset += counts[i] * 8;
  }
  const atlas = new THREE.DataTexture(new Uint8Array(bytes, offset), w, h);
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  partAtlas.value = atlas;
}

const detail = /* glsl */ `
  {
    vec4 local = vPartLight.w < 0. ? texture2D(partAtlas, (vPartLight.xy + .5) / vec2(textureSize(partAtlas, 0))) : vPartLight;
    // Replace the portion of the environment blocked by nearby parts with
    // light returned by their pigments. Leave direct sun and LCD spill live.
    vec3 returned = local.rgb * local.rgb * partShare;
    local.a *= partShare;
    irradiance = irradiance * (1. - .85 * local.a) + PI * returned;
    radiance = radiance * (1. - .74 * local.a) + returned;
  }`;

const lit = new WeakSet<THREE.Material>();

// Leave room for the baked bounce in the existing studio fill. Keep a soft
// side reflection on the controls without washing out the black shell.
const cameraFill = /* glsl */ `
  irradiance = .90 * irradiance + .68 * bounced;
  vec3 eyeRoom = transformNormalByInverseViewMatrix(geometryViewDir, viewMatrix);
  vec3 reflected = reflect(-eyeRoom, nRoom);
  float facing = max(dot(reflected, normalize(vec3(.48,.35,.80))), 0.);
  float spread = material.roughness * material.roughness;
  float card = smoothstep(.90 - .55 * spread, 1., facing);
  radiance += .72 * vec3(.90,.93,.96) * card * (1. - .65 * spread) * (1. - .7 * metalnessFactor);
`;

/** The separate flyer studio has no sun. Shared materials are installed once. */
export function lightRoom(root: THREE.Object3D, target: "camera" | "desk" | "room" = "room") {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material;
    if (!(m instanceof THREE.MeshStandardMaterial) || lit.has(m)) return;
    lit.add(m);
    const floor = target === "desk";
    const surface = target === "camera" && m.visible && !m.transparent;
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + ":bounce:" + target + (surface ? ":part" : "");
    m.onBeforeCompile = function (s, renderer) {
      compile.call(this, s, renderer);
      if (surface) {
        Object.assign(s.uniforms, { partAtlas, partShare });
        s.vertexShader = "attribute vec4 partLight; varying vec4 vPartLight;\n" + s.vertexShader.replace(
          "#include <begin_vertex>", `#include <begin_vertex>
            #ifdef USE_INSTANCING
              vPartLight = vec4(0.);
            #else
              vPartLight = partLight.w > 255. ? vec4(partLight.xy / 16., 0., -1.) : partLight / 255.;
            #endif`);
        s.fragmentShader = "varying vec4 vPartLight; uniform sampler2D partAtlas; uniform float partShare;\n" + s.fragmentShader.replace(
          "#include <lights_fragment_end>", `#if NUM_SPOT_LIGHTS > 0
            ${detail}
          #endif
          #include <lights_fragment_end>`);
      }
      s.uniforms.roomLight = { value: floor ? deskLight : probes };
      s.uniforms.roomMin = { value: ROOM.min };
      s.uniforms.roomMax = { value: ROOM.max };
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
          #if NUM_SPOT_LIGHTS > 0
            uniform vec3 roomMin, roomMax;
            ${floor ? deskShader : volumeShader}
          #endif`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          #if NUM_SPOT_LIGHTS > 0
            vec3 pRoom = ((vec4(geometryPosition,1.) - viewMatrix[3]) * viewMatrix).xyz;
            vec3 nRoom = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
            vec3 bounced = ${range.toFixed(1)} * bounce(pRoom,nRoom);
            ${target === "camera" ? cameraFill : "irradiance = irradiance * .56 + .8 * bounced;"}
          #endif`);
    };
  });
}
