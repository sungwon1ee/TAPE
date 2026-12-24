import * as THREE from "three";
import { finishes } from "./finish";
import { mobile, trackMotion } from "./rendering";
import { ROOM } from "./room";
import { daylight, Surroundings } from "./window";

// The studio environment still supplies diffuse light. Replace only part of the
// specular lobe, so the colour of a bright poster doesn't tint the whole room.
const localReflection = /* glsl */ `
  #if defined(USE_ENVMAP) && NUM_SPOT_LIGHTS > 0
    if (roomReady) {
      vec3 pos = ((vec4(geometryPosition,1.) - viewMatrix[3]) * viewMatrix).xyz;
      vec3 ray = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, radianceNormal), viewMatrix);
      // Box projection keeps the desk reflection attached to the desk as the
      // viewer moves. The probe is centred on the body at the world origin.
      vec3 bound = mix(boxLow, boxHigh, step(vec3(0.),ray));
      vec3 hit = abs(bound-pos) / max(abs(ray),vec3(.0001));
      vec3 dir = pos + ray * min(hit.x,min(hit.y,hit.z));
      float cone = max(.024, .52 * material.roughness * material.roughness);
      float lod = log2(float(textureSize(localRoom,0).x) * cone);
      vec3 nearby = textureLod(localRoom, dir, lod).rgb;
      radiance += localWeight * (nearby - iblRadiance);
      #ifdef USE_CLEARCOAT
        // On the door's clear plastic the top coat is the strongest reflection.
        float coat = 1. - smoothstep(.10, .32, material.clearcoatRoughness);
        clearcoatRadiance = mix(clearcoatRadiance, nearby, localWeight * coat);
      #endif
    }
  #endif`;

export class BodyReflections {
  private room = new Surroundings(daylight(9), mobile ? 64 : 128);
  private origin = new THREE.Vector3();
  private moved: () => boolean;
  private due = 0;
  private ready = { value: false };
  private map = { value: null as THREE.CubeTexture | null };

  constructor(tapes: THREE.Object3D[], sun: THREE.SpotLight) {
    this.moved = trackMotion(tapes);
    this.room.window.position.copy(sun.position).normalize().multiplyScalar(49);
    this.room.window.lookAt(this.origin);
    const f = finishes();
    for (const m of [f.body, f.dark, f.panel, f.key]) this.attach(m, .48, "shell");
    for (const m of [f.lcdPanel, f.lcdKey]) this.attach(m, .36, "lcd");
    for (const m of [f.gloss, f.smoke]) this.attach(m, .72);
    for (const m of [f.silver, f.alloy, f.anodised, f.steel, f.red]) this.attach(m, .3);
    // Several meshes on a cassette share the same worn shell material.
    const seen = new Set<THREE.Material>();
    for (const tape of tapes) tape.traverse(o => {
      if (!(o instanceof THREE.Mesh) || seen.has(o.material)) return;
      const m = o.material;
      seen.add(m);
      if (m.userData.cassette === "plastic") this.attach(m, .4, "tape");
      if (m.userData.cassette === "window") this.attach(m, .76);
    });
  }

  private attach(m: THREE.MeshPhysicalMaterial, weight: number, moulded?: "shell" | "lcd" | "tape") {
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + ":" + (moulded ?? "reflect");
    m.onBeforeCompile = (shader, renderer) => {
      compile.call(m, shader, renderer);
      Object.assign(shader.uniforms, {
        localRoom: this.map, roomReady: this.ready, localWeight: { value: weight },
        boxLow: { value: ROOM.min }, boxHigh: { value: ROOM.max },
      });
      if (moulded) {
        const grain = { shell: ".95", lcd: "1.65", tape: ".90" }[moulded];
        shader.vertexShader = shader.vertexShader
          .replace("#include <uv_vertex>", `#include <uv_vertex>
            vNormalMapUv *= ${grain};`);
        if (moulded === "tape") shader.fragmentShader = "#define CASSETTE_ABS\n" + shader.fragmentShader;
        if (moulded === "lcd") {
          shader.fragmentShader = "#define LCD_PRINT\n" + shader.fragmentShader.replace(
            "#include <map_fragment>", "vec2 ink = texture2D(map, vMapUv).rg;"
          );
        }
        shader.fragmentShader = "#define MOULDED_SHELL\n" + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform float localWeight;
          uniform samplerCube localRoom;
          uniform bool roomReady;
          uniform vec3 boxLow, boxHigh;`)
        .replace("#include <lights_fragment_end>", localReflection + "\n#include <lights_fragment_end>");
    };
  }

  // A change of viewpoint only changes the lookup direction. Wait for the
  // cassettes to settle before refreshing all six faces, including their shadows.
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[], now: number, changed: boolean) {
    if (this.moved() || changed) this.due = now + 160;
    if (this.map.value && now < this.due) return;
    // Tapes are visible to the probe. Unbind the cube while writing its faces
    // to avoid a feedback loop and use the studio reflection for that pass.
    this.map.value = null;
    this.ready.value = false;
    this.room.capture(renderer, scene, this.origin, hide);
    this.map.value = this.room.texture;
    this.ready.value = true;
    this.due = Infinity;
  }
}
