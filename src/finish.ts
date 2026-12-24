import * as THREE from "three";
import { canvas, wearCanvas } from "./art";

/**
 * What things are made of. Every texture here is laid out in centimetres, so the
 * grain of a moulded part is the same size on a small key as on the whole shell.
 */

// ---------------------------------------------------------------- texture making
const tiled = <T extends THREE.Texture>(t: T, perCm: number) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(perCm, perCm);
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
};

/** Slopes of a height field that wraps at its edges. */
function normals(h: Float32Array, S: number, steep: number) {
  const px = new Uint8Array(S * S * 4), at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * steep, ny = (at(x, y - 1) - at(x, y + 1)) * steep, l = Math.hypot(nx, ny, 1);
    px.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, 127 / l + 128, 255], (y * S + x) * 4);
  }
  const t = new THREE.DataTexture(px, S, S);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Spark-eroded mould: the shell of nearly every camera is covered in these soft pebbles. */
function pebbles() {
  const S = 512, h = new Float32Array(S * S);
  for (let i = 0; i < 5200; i++) {
    const cx = rand() * S, cy = rand() * S, r = 4 + rand() * 6, top = 0.45 + rand() * 0.55;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
      if (d >= 1) continue;
      const k = ((y + S) % S) * S + ((x + S) % S);
      h[k] = Math.max(h[k], top * (1 - d) ** 0.8);
    }
  }
  return normals(h, S, 1.5);
}

/** Tool marks: ridges that run along U and change across V. */
function toolMarks() {
  const S = 512, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const line = rand() ** 2 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 24);
    let v = rand();
    for (let x = 0; x < S; x++) {
      if (rand() < 0.02) v = rand();
      h[y * S + x] = line * 0.8 + v * 0.35;
    }
  }
  return normals(h, S, 0.42);
}

/** Nylon webbing: threads passing over and under each other. */
function webbing() {
  const S = 256, N = 8, h = new Float32Array(S * S), [c, x] = canvas(S, S), img = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = (i / S) * N, v = (j / S) * N, over = (Math.floor(u) + Math.floor(v)) % 2;
    const a = Math.sin((u % 1) * Math.PI), b = Math.sin((v % 1) * Math.PI);
    const across = over ? b : a, along = over ? a : b, fibres = 0.12 * Math.sin((over ? v : u) * Math.PI * 10);
    const top = Math.sqrt(across) * (0.45 + 0.55 * along) + fibres * across;
    h[j * S + i] = top * 5;
    const k = (j * S + i) * 4, shade = 125 + 130 * Math.min(1, Math.max(0, top)) - rand() * 18;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = shade;
    img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  return { normal: normals(h, S, 0.5), color };
}

/** Handling, as a roughness map: scuffs and smears, with a few whole fingerprints left on shiny parts. */
function handled(prints: number) {
  const c = wearCanvas(), x = c.getContext("2d")!;
  x.lineWidth = 2.4;
  for (let i = 0; i < prints; i++) {
    x.save();
    x.translate(120 + rand() * 780, 120 + rand() * 780);
    x.rotate(rand() * 6.3);
    x.scale(0.72, 1);
    for (let r = 5; r < 86; r += 7.5) {
      x.strokeStyle = `rgba(255,255,255,${0.5 * (1 - r / 100)})`;
      x.setLineDash([12 + rand() * 60, 2 + rand() * 7]);
      x.beginPath();
      x.ellipse(Math.sin(r * 0.06) * 6, -r * 0.18, r, r * 1.05, 0, 0, 7);
      x.stroke();
    }
    x.restore();
  }
  return new THREE.CanvasTexture(c);
}

/** Ten centimetres of an object's life. Red: scratches. Green: grease and grime from hands. */
const LIFE = 10;
let lived: THREE.Texture | undefined;
export function life() {
  if (lived) return lived;
  const S = 2048, [c, x] = canvas(S, S), k = S / LIFE;
  x.fillStyle = "#000";
  x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = "lighter";
  x.lineCap = "round";
  /** Whatever crosses an edge comes back in on the other side. */
  const wrap = (px: number, py: number, reach: number, draw: () => void) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (px + ox < -reach || px + ox > S + reach || py + oy < -reach || py + oy > S + reach) continue;
      x.save(); x.translate(px + ox, py + oy); draw(); x.restore();
    }
  };
  // Grime: broad greasy patches, then prints of whole fingers.
  for (let i = 0; i < 44; i++) {
    const r = (0.4 + rand() * 1.5) * k, a = 0.06 + rand() * 0.2, turn = rand() * 6.3, flat = 0.4 + rand() * 0.6;
    wrap(rand() * S, rand() * S, r, () => {
      x.rotate(turn); x.scale(1, flat);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(0,255,0,${a})`); g.addColorStop(0.6, `rgba(0,255,0,${a * 0.7})`); g.addColorStop(1, "rgba(0,255,0,0)");
      x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 9; i++) {
    const turn = rand() * 6.3, a = 0.2 + rand() * 0.25, drag = rand() * 0.25, gaps = Array.from({ length: 14 }, () => [k * (0.05 + rand() * 0.3), k * (0.01 + rand() * 0.05)]);
    wrap(rand() * S, rand() * S, k, () => {
      x.rotate(turn); x.scale(0.72, 1 + drag);
      x.lineWidth = k * 0.024;
      gaps.forEach((dash, n) => {
        const r = k * (0.05 + n * 0.052);
        x.strokeStyle = `rgba(0,255,0,${a * (1 - n / 17)})`;
        x.setLineDash(dash);
        x.beginPath(); x.ellipse(Math.sin(n * 0.5) * k * 0.05, -r * 0.2, r, r, 0, 0, 7); x.stroke();
      });
    });
  }
  // Scratches: mostly hairlines, few long; now and then something hard was dragged across.
  const scratch = (px: number, py: number, a: number, l: number, w: number, alpha: number) => {
    const bow = (rand() - 0.5) * l * 0.16, skip = rand() < 0.35 ? [l * (0.1 + rand() * 0.3), l * rand() * 0.08] : [];
    wrap(px, py, l, () => {
      x.rotate(a);
      const g = x.createLinearGradient(0, 0, l, 0);
      g.addColorStop(0, "rgba(255,0,0,0)"); g.addColorStop(0.15, `rgba(255,0,0,${alpha})`); g.addColorStop(0.7, `rgba(255,0,0,${alpha * 0.75})`); g.addColorStop(1, "rgba(255,0,0,0)");
      x.strokeStyle = g; x.lineWidth = w; x.setLineDash(skip);
      x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l / 2, bow, l, 0); x.stroke();
    });
  };
  for (let i = 0; i < 420; i++) scratch(rand() * S, rand() * S, rand() * 6.3, k * (0.1 + rand() ** 4 * 3.2), 0.8 + rand() * 0.9, 0.12 + rand() * 0.4);
  for (let i = 0; i < 16; i++) scratch(rand() * S, rand() * S, rand() * 6.3, k * (0.3 + rand() * 1.6), 2 + rand() * 2.4, 0.5 + rand() * 0.45);
  for (let i = 0; i < 9; i++) {
    const px = rand() * S, py = rand() * S, a = rand() * 6.3, l = k * (0.2 + rand() * 0.5);
    for (let j = 0; j < 16; j++) scratch(px + (rand() - 0.5) * k * 0.5, py + (rand() - 0.5) * k * 0.5, a + (rand() - 0.5) * 0.22, l * (0.4 + rand() * 0.8), 0.8 + rand(), 0.15 + rand() * 0.35);
  }
  // Small knocks.
  for (let i = 0; i < 60; i++) {
    const r = 1.5 + rand() ** 3 * 6, a = 0.4 + rand() * 0.5, f = 0.4 + rand() * 0.6;
    wrap(rand() * S, rand() * S, r, () => { x.scale(1, f); x.fillStyle = `rgba(255,0,0,${a})`; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); });
  }
  return (lived = tiled(new THREE.CanvasTexture(c), 1));
}

// ---------------------------------------------------------------- mapping
/** Maps a box in centimetres, each side from straight on. `RoundedBoxGeometry` keeps its six sides in order. */
export function boxUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position, uv = g.attributes.uv, side = p.count / 6;
  g.computeBoundingBox();
  const s = g.boundingBox!.max, shift = (s.x * 7.31 + s.y * 3.77 + s.z * 5.13) % 7;
  for (let i = 0; i < p.count; i++) {
    const f = Math.floor(i / side), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const [a, b] = f === 0 ? [-z, y] : f === 1 ? [z, y] : f === 2 ? [x, -z] : f === 3 ? [x, z] : f === 4 ? [x, y] : [-x, y];
    uv.setXY(i, a + shift, b + shift);
  }
  return g;
}

/** Maps a cylinder in centimetres: round the wall, and straight on at both ends. */
export function cylinderUV(g: THREE.BufferGeometry, radius: number, height: number) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) > 0.99) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, uv.getX(i) * Math.PI * 2 * radius, uv.getY(i) * height);
  }
  return g;
}

/** Turned on a lathe: U runs round the part, V along its profile, both in centimetres. */
export function turned(points: THREE.Vector2[], segments = 128) {
  const g = new THREE.LatheGeometry(points, segments), uv = g.attributes.uv, far = [0];
  points.forEach((p, i) => { if (i) far.push(far[i - 1] + p.distanceTo(points[i - 1])); });
  const round = Math.max(1, Math.round(Math.PI * 2 * Math.max(...points.map((p) => p.x))));
  // Exact tangents: worked out per triangle, a stretched highlight breaks into facets.
  const n = g.attributes.normal, N = points.length, tan = new Float32Array(uv.count * 4);
  const T = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
  for (let i = 0; i < uv.count; i++) {
    const a = uv.getX(i) * Math.PI * 2, j = i % N, p = points[Math.max(0, j - 1)], q = points[Math.min(N - 1, j + 1)];
    T.set(Math.cos(a), 0, -Math.sin(a));
    up.set((q.x - p.x) * Math.sin(a), q.y - p.y, (q.x - p.x) * Math.cos(a));
    out.fromBufferAttribute(n, i).cross(T);
    tan.set([T.x, T.y, T.z, out.dot(up) < 0 ? -1 : 1], i * 4);
    uv.setXY(i, uv.getX(i) * round, far[j]);
  }
  g.setAttribute("tangent", new THREE.BufferAttribute(tan, 4));
  return g;
}

// ---------------------------------------------------------------- ageing
type Age = {
  /** What shows where an edge has been rubbed, and how far it has got (0 to 1). */
  edge?: string; worn?: number;
  /** Below 1 the rubbed edge is shinier than the rest. */
  polish?: number;
  /** Dust lying on whatever faces up. */
  dust?: number;
  /** Scratches, and grime left by hands. */
  scratched?: number; grime?: number;
  /** Which part of `life` it lived, so that two of the same thing do not carry the same scars. */
  seed?: number;
};

/** Rubs the edges and lets dust settle. Edges are found from how fast the surface turns, so no part needs painting by hand. */
export function age<M extends THREE.MeshStandardMaterial>(m: M, { edge = "#77736c", worn = 0.4, polish = 0.6, dust = 0.12, scratched = 0.26, grime = 0.3, seed = 0 }: Age) {
  m.userData.age = { edge, worn, polish, dust, scratched, grime, seed };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { edgeColor: { value: new THREE.Color(edge) }, ageing: { value: new THREE.Vector3(worn, polish, dust) }, life: { value: life() }, lifeAt: { value: new THREE.Vector4(scratched, grime, seed * 0.377, seed * 0.619) } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPart; varying vec2 vLife;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPart=position; vLife=uv/${LIFE.toFixed(1)};`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying vec3 vPart; varying vec2 vLife; uniform vec3 edgeColor, ageing; uniform vec4 lifeAt; uniform sampler2D life;
        float ageHash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
        float ageNoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(ageHash(i),ageHash(i+vec3(1,0,0)),f.x),mix(ageHash(i+vec3(0,1,0)),ageHash(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(ageHash(i+vec3(0,0,1)),ageHash(i+vec3(1,0,1)),f.x),mix(ageHash(i+vec3(0,1,1)),ageHash(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace("#include <lights_physical_fragment>", /* glsl */ `{
          float bend=length(fwidth(nonPerturbedNormal))/max(length(fwidth(vViewPosition)),1e-4);
          float patchy=ageNoise(vPart*1.3+7.)*.65+ageNoise(vPart*7.)*.35, fine=ageNoise(vPart*34.);
          float rubbed=smoothstep(1.6,6.,bend)*smoothstep(.36,.62,patchy+(fine-.5)*.3);
          diffuseColor.rgb=mix(diffuseColor.rgb,edgeColor,rubbed*ageing.x);
          roughnessFactor*=mix(1.,ageing.y,rubbed);
          vec2 had=texture2D(life,vLife+lifeAt.zw).rg;
          // Skin grease shows pale on black and brown on pale. It is dull, not wet.
          float grease=clamp(had.g*lifeAt.y*(1.+.8*rubbed),0.,.8);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.115,.092,.066),grease*.62);
          metalnessFactor*=1.-grease*.45;
          roughnessFactor=mix(roughnessFactor,.72,grease*.6);
          // Wear gathers in places and round the edges; whole areas stay nearly clean.
          float cutIn=clamp(had.r*lifeAt.x*(.3+1.1*smoothstep(.35,.7,ageNoise(vPart*.55+3.))+.5*rubbed),0.,1.);
          diffuseColor.rgb=mix(diffuseColor.rgb,edgeColor*1.25+.03,cutIn);
          float up=smoothstep(.45,.95,inverseTransformDirection(nonPerturbedNormal,viewMatrix).y);
          float lying=ageing.z*up*(.35+.9*patchy)*(.6+.8*fine);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.45,.38),clamp(lying,0.,1.));
          metalnessFactor*=1.-clamp(lying*2.,0.,1.);
          roughnessFactor=min(1.,roughnessFactor+lying*1.2);
          #ifdef LCD_PRINT
            // The two masks are already filtered for distance. Ink follows the
            // key normal and wears through where the plastic has been scratched.
            float wear = clamp(.04 + .17*grease + .8*cutIn + .08*(fine-.5), 0., .8);
            float coverage = (ink.r + ink.g) * (1. - wear);
            vec3 paint = vec3(.32,.315,.29) * ink.r
                       + vec3(.11,.35,.145) * ink.g;
            diffuseColor.rgb = diffuseColor.rgb*(1.-coverage) + paint*(1.-wear);
            roughnessFactor = mix(roughnessFactor, .62, coverage);
          #endif
          #ifdef MOULDED_SHELL
            // Satin ABS. The high points and frequently handled edges polish
            // first. Keep cuts dull and avoid painting the grain into albedo.
            float polish = clamp(.52*rubbed + .85*grease + .3*(patchy-.5), 0., 1.);
            #ifdef LCD_PRINT
              // Fine satin tooling on the display surround and key caps.
              float satin = clamp(.85*roughnessFactor - .09*polish + .12*cutIn, .4, .8);
              float relief = .31 - .12*polish;
            #elif defined(CASSETTE_ABS)
              // A finer mould than the camera, with a smoother hinged cover.
              float relief = .74 - .35*polish;
              float satin = clamp(.76*roughnessFactor - .11*polish + .16*cutIn, .34, .74);
              diffuseColor.rgb *= 1. - .18*(1.-cutIn);
            #else
              float relief = .95 - .4*polish;
              // Where hands hold it the plastic has gone smooth, elsewhere it is still as moulded, and a
              // film of dust has settled into the rest. One even sheen all over is what gives a render away.
              float held = smoothstep(.30,.72,ageNoise(vPart*vec3(.42,.55,.42)+11.)*.68+ageNoise(vPart*1.5+4.)*.32);
              float satin = clamp(.80*roughnessFactor - .14*polish + .24*cutIn + .055*(fine-.5) - .24*held, .30, .84);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21,.19,.165), .055*(1.-held)*(.6+.8*fine)*(1.-cutIn));
            #endif
            roughnessFactor = satin;
            normal = normalize(mix(nonPerturbedNormal, normal, relief));
          #endif
        }
        #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => "aged";
  return m;
}

/** The same finish on another copy of a thing, with a history of its own. */
export function another<M extends THREE.MeshStandardMaterial>(m: M, seed: number, more: Age = {}): M {
  return age(m.clone() as M, { ...(m.userData.age as Age), ...more, seed });
}

// ---------------------------------------------------------------- the finishes
function build() {
  const std = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
  const grain = pebbles(), marks = toolMarks(), weave = webbing();
  const scuffs = handled(0), prints = handled(7);
  const at = (t: THREE.Texture, perCm: number) => tiled(t.clone(), perCm);
  const deep = (n: number) => new THREE.Vector2(n, n);
  // Turned and brushed metal stretches its highlights across the tool marks.
  const cut = { anisotropy: 0.75, anisotropyRotation: Math.PI / 2 };
  const panel = age(std({ color: "#242528", roughness: 1, roughnessMap: at(scuffs, 0.2), normalMap: at(grain, 0.8), normalScale: deep(0.35) }), { edge: "#55534f", worn: 0.35, polish: 0.8, dust: 0.14 });
  const key = age(std({ color: "#323336", roughness: 0.95, roughnessMap: at(scuffs, 0.4), normalMap: at(grain, 1.2), normalScale: deep(0.25) }), { edge: "#67645f", worn: 0.5, polish: 0.78, dust: 0.08 });
  return {
    body: age(std({ color: "#37383b", roughness: 1, roughnessMap: at(scuffs, 0.13), normalMap: at(grain, 1.05), normalScale: deep(0.42) }), { edge: "#5f5e5b", worn: 0.35, polish: 0.8, dust: 0.1 }),
    dark: age(std({ color: "#1a1b1c", roughness: 1, roughnessMap: at(scuffs, 0.17), normalMap: at(grain, 1.3), normalScale: deep(0.4) }), { edge: "#42413f", worn: 0.4, polish: 0.78, dust: 0.09 }),
    /** Metallic paint over plastic: flakes under a thin lacquer, rubbed through to the dark plastic at the corners. */
    silver: age(std({ color: "#827e74", roughness: 0.8, roughnessMap: at(scuffs, 0.12), metalness: 0.5, normalMap: at(grain, 2.2), normalScale: deep(0.14), clearcoat: 0.08, clearcoatRoughness: 0.6 }), { edge: "#4b4840", worn: 0.45, polish: 0.95, dust: 0.06, scratched: 0.35, grime: 0.6 }),
    /** Bare machined aluminium. */
    alloy: age(std({ color: "#a9a69e", roughness: 0.72, roughnessMap: at(scuffs, 0.3), metalness: 1, normalMap: at(marks, 1.6), normalScale: deep(0.4), ...cut }), { edge: "#c9c6be", worn: 0.4, polish: 0.8, dust: 0.05, scratched: 0.3, grime: 0.6 }),
    /** Nickel-plated steel, for the screws. */
    steel: std({ color: "#bdb8ae", roughness: 0.42, metalness: 1, normalMap: at(marks, 5), normalScale: deep(0.3), vertexColors: true, anisotropy: 0.6, anisotropyRotation: Math.PI / 2 }),
    /** Stamped sheet, as inside the cassette holder. */
    sheet: std({ color: "#94918a", roughness: 0.75, roughnessMap: at(scuffs, 0.2), metalness: 1, normalMap: at(marks, 0.9), normalScale: deep(0.35), ...cut }),
    panel, lcdPanel: another(panel, 3),
    rubber: age(std({ color: "#171718", roughness: 0.93, normalMap: at(grain, 1.4), normalScale: deep(0.35), sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color("#6d6a66") }), { edge: "#35332f", worn: 0.4, polish: 0.8, dust: 0.08, scratched: 0.12 }),
    gloss: std({ color: "#08090a", roughness: 0.4, roughnessMap: at(prints, 0.16), clearcoat: 0.3, clearcoatRoughness: 0.25, clearcoatRoughnessMap: at(prints, 0.16) }),
    key, lcdKey: another(key, 5),
    red: age(std({ color: "#a81a12", roughness: 0.8, roughnessMap: at(prints, 0.3), normalMap: at(grain, 1.6), normalScale: deep(0.1), clearcoat: 0.08, clearcoatRoughness: 0.5 }), { edge: "#d0584c", worn: 0.35, polish: 0.85, dust: 0.04, scratched: 0.25, grime: 0.6 }),
    strap: age(std({ color: "#3a3a3c", map: at(weave.color, 0.7), roughness: 0.94, normalMap: at(weave.normal, 0.7), normalScale: deep(0.7), sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color("#5c5a57") }), { worn: 0.15, polish: 1, dust: 0.18, scratched: 0, grime: 0.5 }),
    anodised: std({ color: "#17181a", roughness: 0.6, metalness: 0.7, normalMap: at(marks, 1.8), normalScale: deep(0.3), ...cut }),
    smoke: std({ color: "#0b0b0d", roughness: 0.13, roughnessMap: at(prints, 0.15), transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0.03 }),
    shell: age(std({ color: "#232325", roughness: 1, roughnessMap: at(scuffs, 0.13), normalMap: at(grain, 1.15), normalScale: deep(0.38) }), { edge: "#48474a", worn: 0.35, polish: 0.8, dust: 0.03 }),
    lid: age(std({ color: "#202022", roughness: 0.92, roughnessMap: at(scuffs, 0.13), normalMap: at(grain, 1.1), normalScale: deep(0.18) }), { edge: "#454447", worn: 0.3, polish: 0.8, dust: 0.025 }),
    cavity: new THREE.MeshStandardMaterial({ color: "#050505", roughness: 1 }),
  };
}
export type Finishes = ReturnType<typeof build>;
let made: Finishes | undefined;
/** One set for everything on the desk, made the first time it is asked for. */
export const finishes = () => (made ??= build());

// ---------------------------------------------------------------- screws
const HEAD = 0.19;
let head: THREE.BufferGeometry | undefined;

/** A pan head with a real Phillips recess, facing +Z: rolled edge, turned crown, walls that lean in to a point, grime in the corners. */
export function screwHead() {
  if (head) return head;
  // The head is only 3.8 mm across. Keep enough samples for the recessed cross even at full zoom.
  const RINGS = 36, ROUND = 112;
  const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /** Distance outside the cross; negative inside it. */
  const cross = (x: number, y: number) => {
    const a = Math.max(Math.abs(x), Math.abs(y)), b = Math.min(Math.abs(x), Math.abs(y));
    const arm = Math.max(b - 0.02, a - 0.118), hub = (a + b) * 0.7071 - 0.043;
    return Math.min(arm, hub);
  };
  const height = (x: number, y: number) => {
    const r = Math.min(1, Math.hypot(x, y) / HEAD), crown = 0.085 * Math.pow(1 - Math.pow(r, 3.2), 0.5);
    const d = cross(x, y), inside = Math.max(0, -d);
    // The lip is a little rounded from drivers slipping; below it the walls are steep.
    const pit = step(0.004, -0.007, d) * 0.03 + Math.min(0.055, inside * 3);
    return crown - pit;
  };
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], tan: number[] = [], col: number[] = [], index: number[] = [], e = 0.0012;
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= ROUND; j++) {
    // Rings crowd towards the rim, where the edge rolls over.
    const r = HEAD * Math.sin((i / RINGS) * Math.PI / 2), a = (j / ROUND) * Math.PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r;
    const n = new THREE.Vector3((height(x - e, y) - height(x + e, y)) / (2 * e), (height(x, y - e) - height(x, y + e)) / (2 * e), 1).normalize();
    if (i === RINGS) n.set(Math.cos(a), Math.sin(a), 0.15).normalize();
    pos.push(x, y, height(x, y));
    nor.push(n.x, n.y, n.z);
    uv.push((j / ROUND) * 1.2, r);
    tan.push(-Math.sin(a), Math.cos(a), 0, -1);
    const d = cross(x, y), dirt = 1 - 0.86 * step(0.002, -0.014, d) - 0.18 * step(0.012, 0, Math.abs(d)), rim = 1 - 0.55 * step(0.93, 1, r / HEAD);
    // Tarnish in soft blotches, and bright nicks where the driver slipped out of the cross.
    const blot = 0.82 + 0.18 * Math.sin(x * 41 + 1.3) * Math.sin(y * 37 + x * 19) - 0.1 * step(0.6, 1, r / HEAD);
    const nick = step(0.03, 0.004, d) * step(0.55, 0.95, Math.sin(a * 23 + Math.sin(a * 7) * 3)) * (d > 0 ? 0.3 : 0), tone = dirt * rim * (blot - nick);
    col.push(tone, tone * 0.975, tone * 0.92);
    if (i && j) { const w = ROUND + 1, k = i * w + j; index.push(k - w - 1, k - 1, k, k - w - 1, k, k - w); }
  }
  head = new THREE.BufferGeometry();
  head.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  head.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  head.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  head.setAttribute("tangent", new THREE.Float32BufferAttribute(tan, 4));
  head.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  head.setIndex(index);
  return head;
}

/** A screw driven into its moulded seat, facing +Z. No two stop at the same angle. */
export function screw(turn: number) {
  const m = finishes(), g = new THREE.Group();
  const seat = new THREE.Mesh(turned([[0.29, -0.03], [0.285, 0.012], [0.268, 0.026], [0.236, 0.026], [0.22, 0.014], [0.216, -0.03]].map(([r, z]) => new THREE.Vector2(r, z)), 64), m.dark);
  seat.rotation.x = Math.PI / 2;
  const well = new THREE.Mesh(new THREE.CircleGeometry(0.22, 48), m.cavity);
  well.position.z = 0.002;
  const steel = new THREE.Mesh(screwHead(), m.steel);
  steel.position.z = 0.004;
  steel.rotation.z = turn;
  g.add(seat, well, steel);
  return g;
}

// ---------------------------------------------------------------- the desk
/** Width of one strip of veneer in cm, and how much of the scan's light and dark figure is kept. */
const STRIP = 13, FIGURE = 0.5;

/** Oiled oak under thin, tired varnish: open pores along the grain, and a sheen that dulls where hands have been. */
export function lacquer(desk: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>) {
  const { map, normalMap, roughnessMap } = desk.material;
  const m = new THREE.MeshPhysicalMaterial({ map, normalMap, roughnessMap, color: "#c4beb2", clearcoat: 0.08, clearcoatRoughness: 0.6 });
  m.normalScale.set(0.8, 0.8);
  m.onBeforeCompile = (s) => {
    s.uniforms.scuffs = { value: tiled(handled(0), 1) };
    s.uniforms.life = { value: life() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vDesk;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDesk=position.xy;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying vec2 vDesk; uniform sampler2D scuffs, life; float used;
        float dHash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float dNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(dHash(i),dHash(i+vec2(1,0)),f.x),mix(dHash(i+vec2(0,1)),dHash(i+vec2(1,1)),f.x),f.y); }
        // The top is veneered in strips, each cut from another part of the scan, so its figure never
        // repeats across the desk. The gradients are taken before the cut, or every joint would shimmer.
        vec2 strip;
        vec4 veneer(sampler2D t, vec2 uv){ return textureGrad(t,uv+strip,dFdx(uv),dFdy(uv)); }`)
      .replace("#include <map_fragment>", /* glsl */ `
        {
          float row=vDesk.y/${STRIP.toFixed(1)}, n=floor(row), px=fwidth(row);
          strip=vec2(dHash(vec2(n,3.)),dHash(vec2(n,17.)));
          // Scans of veneer are lit to show off the figure. Under old varnish it sinks back into the wood.
          vec3 wood=veneer(map,vMapUv).rgb, around=textureLod(map,vMapUv+strip,6.).rgb;
          wood=around+(wood-around)*${FIGURE.toFixed(2)};
          wood=mix(vec3(dot(wood,vec3(.2126,.7152,.0722))),wood,.86);
          // No two strips take the stain alike, and the joints hold a little dirt.
          wood*=.95+.1*dHash(vec2(n,29.));
          float joint=min(fract(row),1.-fract(row)), wide=max(px,.0018);
          wood*=1.-.42*(.0018/wide)*(1.-smoothstep(0.,wide,joint));
          diffuseColor.rgb*=wood;
        }
        {
          // Pores: short dark dashes along the grain, fading out before they get finer than a pixel.
          float px=length(fwidth(vDesk)), near=1.-smoothstep(.006,.03,px);
          if(near>0.){
            float pore=smoothstep(.70,.86,dNoise(vDesk*vec2(3.4,64.)))*.6+smoothstep(.66,.9,dNoise(vDesk*vec2(7.,110.)+9.))*.45;
            diffuseColor.rgb*=1.-pore*.42*near;
          }
          // Boards age unevenly over a hand's breadth.
          diffuseColor.rgb*=.86+.26*dNoise(vDesk*vec2(.03,.13)+3.);
          used=texture2D(scuffs,vDesk*.045).g;
          // Years on a desk: scratches down to the pale wood, darker handled spots.
          vec2 had=texture2D(life,vDesk*.037+.21).rg;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.29,.16),had.r*.18);
          diffuseColor.rgb*=1.-had.g*.14;
        }`)
      .replace("#include <roughnessmap_fragment>", THREE.ShaderChunk.roughnessmap_fragment.replace("texture2D(", "veneer("))
      .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replaceAll("texture2D(", "veneer("))
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoatRoughness=clamp(material.clearcoatRoughness*mix(.55,1.5,used),.05,1.);");
  };
  desk.material.dispose();
  desk.material = m;
}

type Bulk = [min: number[], max: number[]][];
/** The parts of the machine that keep the room's light off the desk, in cm above it. */
const MACHINE: Bulk = [
  [[-2.6, 0.1, -5.7], [2.6, 0.5, 5.8]], // the flat of the base, on its feet
  [[-3, 0.35, -6.3], [3, 7, 6.5]], // shell
  [[-3.9, 0.41, -2.35], [-2.9, 7.3, 6.35]], // LCD, shut
  [[-2.8, 0.96, 6.4], [-0.4, 5.5, 7.6]], // battery
  [[-2.4, 1.4, -9.8], [2.6, 6.6, -6.1]], // lens
  [[2.9, 0.6, -4], [3.6, 6.5, 5]], // cassette door
];
const CASSETTE: Bulk = [[[-4, 0, -2.6], [4, 1.19, 2.6]]];
/** How far from its middle each of them dims the desk, and how far a tape's middle is above it at rest. */
const REACH = 24, TAPE_REACH = 9, TAPE_REST = 0.59;

/** How much of the room each point of the desk still sees past `bulk`, from 0 to 255. */
function openness(bulk: Bulk, reach: number, size: number) {
  const RAYS = 72, open = new Uint8Array(size * size);
  // One cosine-weighted set of directions for every texel leaves no speckle.
  const rays = Array.from({ length: RAYS }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / RAYS), a = i * 2.39996;
    return [r * Math.cos(a), Math.sqrt(1 - r * r), r * Math.sin(a)];
  });
  const hit = (x: number, z: number, d: number[]) => bulk.some(([lo, hi]) => {
    let near = 0, far = Infinity;
    for (let k = 0; k < 3; k++) {
      const from = k === 0 ? x : k === 1 ? 0 : z, a = (lo[k] - from) / d[k], b = (hi[k] - from) / d[k];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    return near < far;
  });
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = ((i + 0.5) / size * 2 - 1) * reach, z = ((j + 0.5) / size * 2 - 1) * reach;
    open[j * size + i] = 255 * (1 - rays.filter((d) => hit(x, z, d)).length / RAYS);
  }
  return open;
}

/**
 * Seats the machine and the tapes on the desk. Screen-space occlusion sees only the last
 * centimetre or so, while a thing this size dims the room's light a hand's breadth around it.
 * A tape carries its patch along, and the patch fades as it is lifted or tipped up.
 * Call it after any other lighting is installed, so light already baked with the
 * machine in place is not dimmed twice.
 */
export function ground(desk: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, tapes: THREE.Object3D[]) {
  const S = 96, machine = openness(MACHINE, REACH, S), cassette = openness(CASSETTE, TAPE_REACH, S);
  const both = new Uint8Array(S * S * 2);
  machine.forEach((v, i) => { both[i * 2] = v; both[i * 2 + 1] = cassette[i]; });
  const seat = new THREE.DataTexture(both, S, S, THREE.RGFormat);
  seat.minFilter = seat.magFilter = THREE.LinearFilter;
  seat.needsUpdate = true;
  // Where each tape lies and how firmly, then which way its long and short sides point.
  const lies = tapes.map(() => new THREE.Vector4()), turns = tapes.map(() => new THREE.Vector4());
  desk.onBeforeRender = () => tapes.forEach((tape, i) => {
    const e = tape.matrixWorld.elements, lift = Math.max(0, e[13] - desk.matrixWorld.elements[13] - TAPE_REST);
    let shown = true;
    for (let o: THREE.Object3D | null = tape; o; o = o.parent) shown &&= o.visible;
    lies[i].set(e[12], e[14], shown ? THREE.MathUtils.smoothstep(Math.abs(e[9]), 0.6, 1) * Math.exp(-lift / 1.6) : 0, 0);
    turns[i].set(e[0], e[2], e[4], e[6]);
  });
  const m = desk.material, compile = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + ":ground";
  m.onBeforeCompile = function (s, renderer) {
    compile.call(this, s, renderer);
    Object.assign(s.uniforms, { seat: { value: seat }, tapeLies: { value: lies }, tapeTurns: { value: turns } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSeat;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSeat=(modelMatrix*vec4(position,1.)).xz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying vec2 vSeat; uniform sampler2D seat; uniform vec4 tapeLies[${tapes.length}], tapeTurns[${tapes.length}];`)
      .replace("#include <lights_fragment_maps>", /* glsl */ `#include <lights_fragment_maps>
        {
          vec2 at=vSeat/${(REACH * 2).toFixed(1)}, rim=smoothstep(.5,.36,abs(at));
          float open=mix(1.,textureLod(seat,at+.5,0.).r,rim.x*rim.y);
          for(int i=0;i<${tapes.length};i++){
            vec2 d=vSeat-tapeLies[i].xy;
            if(tapeLies[i].z<.01||dot(d,d)>${(TAPE_REACH ** 2).toFixed(1)}) continue;
            at=vec2(dot(d,tapeTurns[i].xy),dot(d,tapeTurns[i].zw))/${(TAPE_REACH * 2).toFixed(1)};
            open*=mix(1.,textureLod(seat,at+.5,0.).g,tapeLies[i].z*smoothstep(.5,.36,length(at)));
          }
          irradiance*=open; radiance*=open; clearcoatRadiance*=open;
        }`);
  };
}
