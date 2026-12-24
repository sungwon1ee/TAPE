import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { barcode, canvas, FONTS, grain, noiseCanvas, toTexture, wearCanvas, type TapeStyle } from "./art";
import { another, boxUV, finishes, life, screwHead } from "./finish";
import { repeatPart } from "./rendering";
import { paperLabel } from "./label";

/** An 8 mm cassette, in cm. It lies in X/Y with its printed face towards +Z. */
const W = 8, H = 5.2, TOP = 0.6;
const WINDOW = { x: 0, y: -0.72, w: 5.7, h: 1.72, r: 0.16 };
const LABEL = { x: 0, y: 1.36, w: 7.36, h: 2.02 };

const parts = () => {
  const repeat = (c: HTMLCanvasElement, n: number) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(n, n);
    t.anisotropy = 8;
    return t;
  };
  const wear = repeat(wearCanvas(), 0.13), { shell, lid, red, steel } = finishes();
  // Fine rings, because wound tape never lines up perfectly.
  const [c, x] = canvas(1024, 1024);
  x.fillStyle = "#4b3023";
  x.fillRect(0, 0, 1024, 1024);
  for (let r = 0; r < 512; r += 1.3) {
    const v = Math.random();
    x.strokeStyle = v > 0.5 ? `rgba(150,108,82,${(v - 0.5) * 0.55})` : `rgba(18,9,6,${(0.5 - v) * 0.8})`;
    x.lineWidth = 1.2;
    x.beginPath(); x.arc(512, 512, r, 0, 7); x.stroke();
  }
  // The flanges shade the innermost turns just outside each hub.
  const contact = x.createRadialGradient(512, 512, 178, 512, 512, 210);
  contact.addColorStop(0, "rgba(10,6,5,.74)");
  contact.addColorStop(1, "rgba(10,6,5,0)");
  x.fillStyle = contact;
  x.fillRect(0, 0, 1024, 1024);
  const smear = repeat(wearCanvas(), 0.21);
  return {
    shell, lid, red, steel,
    dark: new THREE.MeshStandardMaterial({ color: "#0b0b0c", roughness: 0.9 }),
    hub: new THREE.MeshPhysicalMaterial({ color: "#b8b3a7", roughness: 0.42, roughnessMap: wear }),
    wound: new THREE.MeshPhysicalMaterial({ map: toTexture(c), roughness: 0.36, metalness: 0.15 }),
    clear: new THREE.MeshPhysicalMaterial({ color: "#1b1713", roughness: 0.16, roughnessMap: smear, transparent: true, opacity: 0.30, clearcoat: 0.7, clearcoatRoughness: 0.08, depthWrite: false }),

  };
};
let shared: ReturnType<typeof parts> | undefined;

const rounded = <T extends THREE.Path>(p: T, x: number, y: number, w: number, h: number, r: number) => {
  const a = x - w / 2, b = y - h / 2;
  p.moveTo(a + r, b); p.lineTo(a + w - r, b); p.quadraticCurveTo(a + w, b, a + w, b + r); p.lineTo(a + w, b + h - r); p.quadraticCurveTo(a + w, b + h, a + w - r, b + h);
  p.lineTo(a + r, b + h); p.quadraticCurveTo(a, b + h, a, b + h - r); p.lineTo(a, b + r); p.quadraticCurveTo(a, b, a + r, b);
  return p;
};

/** The sticker that came in the box, filled in by hand with a ballpoint. */
function sticker(t: TapeStyle, n: number) {
  const k = 200, w = LABEL.w * k, h = LABEL.h * k, [c, x] = canvas(w, h);
  x.fillStyle = "#f1ede1";
  x.fillRect(0, 0, w, h);
  x.fillStyle = t.color;
  x.fillRect(0, 0, w, 122);
  x.fillStyle = t.ink;
  x.textBaseline = "middle";
  x.font = `italic 78px ${FONTS.display}`;
  x.fillText("TAPE", 40, 66);
  x.font = `600 30px "Helvetica Neue", Arial, sans-serif`;
  x.fillText("8 mm VIDEO CASSETTE", 220, 52);
  x.font = `500 24px "Helvetica Neue", Arial, sans-serif`;
  x.fillText("PAL 90  /  NTSC 120", 220, 87);
  x.textAlign = "right";
  x.font = `76px ${FONTS.display}`;
  x.fillText("120", w - 40, 66);
  x.textAlign = "left";
  x.fillStyle = "rgba(30,34,48,.36)";
  for (const y of [248, 356]) x.fillRect(40, y, w - 80, 2);
  x.fillStyle = "#3b3b3b";
  x.font = `500 19px "Helvetica Neue", Arial, sans-serif`;
  x.fillText("TITLE", 40, 150);
  x.fillText("DATE", 40, 272);
  x.fillStyle = "#1d1d1d";
  barcode(x, t.name, w - 260, 268, 220, 76);
  // Ballpoint: thin, slightly uneven, a touch transparent.
  const [p, y] = canvas(w, h);
  y.fillStyle = "#1f2f74";
  y.textBaseline = "alphabetic";
  y.translate(120, 350);
  y.rotate(-0.012 + n * 0.006);
  // Just the year, written large across both lines. No hand makes the same figure twice.
  y.font = `310px ${FONTS.pen}`;
  let left = 0;
  [...t.name].forEach((ch, i) => {
    const wobble = (k: number) => Math.sin((n + 1) * 12.9 + i * 4.7 + k * 2.3);
    y.save();
    y.translate(left, wobble(0) * 7);
    y.rotate(wobble(1) * 0.045);
    y.scale(1 + wobble(2) * 0.05, 1 + wobble(3) * 0.06);
    y.fillText(ch, 0, 0);
    y.restore();
    left += y.measureText(ch).width + wobble(4) * 5;
  });
  y.setTransform(1, 0, 0, 1, 0, 0);
  y.globalCompositeOperation = "destination-out";
  y.globalAlpha = 0.3;
  y.fillStyle = y.createPattern(noiseCanvas(256, 0, 0, 90), "repeat")!;
  for (let i = 0; i < 2600; i++) y.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2);
  x.globalAlpha = 0.9;
  x.drawImage(p, 0, 0);
  x.globalAlpha = 1;
  // Thumbed corners.
  for (const [px, py, r, a] of [[0, h, 240, 0.16], [w, h, 300, 0.2], [w, 0, 160, 0.12]]) {
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(96,74,44,${a})`);
    g.addColorStop(1, "rgba(96,74,44,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
  // Handled for years, each by a different hand: rubbed ink, bare paper where it caught on the box, old damp.
  const R = Math.random;
  x.lineCap = "round";
  for (let i = 0; i < 7 + (n * 3) % 8; i++) {
    const px = R() * w, py = R() * h, a = (R() - 0.5) * (R() < 0.7 ? 0.7 : 6.3), l = 20 + R() ** 3 * 520;
    x.strokeStyle = R() < 0.75 ? `rgba(246,241,228,${0.12 + R() * 0.3})` : `rgba(74,60,42,${0.06 + R() * 0.12})`;
    x.lineWidth = 0.7 + R() ** 3 * 1.6;
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5, py + Math.sin(a) * l * 0.5 + (R() - 0.5) * 14, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  for (let i = 0; i < 110; i++) { // edges worn to the fibre, most of it at the corners
    const near = R() ** 2 * 0.16, along = R() < 0.75 ? (R() < 0.5 ? near : 1 - near) : R(), side = Math.floor(R() * 4), depth = R() ** 3 * 6, s = 1 + R() ** 3 * 5;
    x.fillStyle = `rgba(236,229,212,${0.25 + R() * 0.4})`;
    x.beginPath(); x.ellipse(side < 2 ? along * w : side === 2 ? depth : w - depth, side === 0 ? depth : side === 1 ? h - depth : along * h, side < 2 ? s * 1.7 : s * 0.6, side < 2 ? s * 0.6 : s * 1.7, 0, 0, 7); x.fill();
  }
  for (let i = 0; i < 6; i++) { // thumbs
    const px = R() * w, py = h * (0.35 + R() * 0.65), r = 60 + R() * 90, g = x.createRadialGradient(px, py, 0, px, py, r), a = 0.04 + R() * 0.06;
    g.addColorStop(0, `rgba(88,68,42,${a})`); g.addColorStop(0.7, `rgba(88,68,42,${a * 0.6})`); g.addColorStop(1, "rgba(88,68,42,0)");
    x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  if (n === 4) { // a drop of something, dried from the outside in
    x.strokeStyle = "rgba(112,78,38,.13)"; x.fillStyle = "rgba(140,104,58,.05)"; x.lineWidth = 3;
    x.beginPath(); x.ellipse(w * 0.79, h * 0.52, 62, 54, 0.4, 0, 7); x.fill(); x.stroke();
  }
  x.globalCompositeOperation = "multiply"; // paper yellows
  x.fillStyle = ["#f6eedd", "#fbf6ea", "#f5ecd9", "#faf4e6", "#f8f1e2"][n % 5];
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = "source-over";
  grain(x, w, h, 0.11);
  return c;
}

export function makeCassette(style: TapeStyle, n = 0) {
  const all = (shared ??= parts());
  // Same mould, different lives: some have been in and out of bags, others hardly left the drawer.
  const rough = [0.6, 0.95, 0.7, 1, 0.8][n % 5], seed = n * 1.7 + 0.6;
  const g = new THREE.Group(), m = { ...all, shell: another(all.shell, seed, { scratched: rough * 0.36, grime: rough * 0.5, worn: 0.2 + rough * 0.18 }), lid: another(all.lid, seed + 3.1, { scratched: rough * 0.36, grime: rough * 0.45, worn: 0.18 + rough * 0.15 }) };
  m.shell.userData.cassette = m.lid.userData.cassette = "plastic";
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = false) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = cast;
    o.receiveShadow = true;
    g.add(o);
    return o;
  };

  // Everything of one plastic goes into one mesh.
  const shells: THREE.BufferGeometry[] = [], lids: THREE.BufferGeometry[] = [], darks: THREE.BufferGeometry[] = [];
  const put = (list: THREE.BufferGeometry[], geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    list.push((geo.index ? geo.toNonIndexed() : geo).translate(x, y, z));
  };
  const block = (w: number, h: number, d: number, r: number, segments = 4) => boxUV(new RoundedBoxGeometry(w, h, d, segments, r));

  // Lower half, a dark seam, and an upper half with a real opening in it. The upper half
  // is cut back at both front corners, where the arms of the lid reach round it.
  put(shells, block(W, H, 0.6, 0.1), 0, 0, -0.29);
  put(darks, new THREE.BoxGeometry(W - 0.07, H - 0.07, 0.06), 0, 0, 0.02);
  const ARM = { in: 3.49, y: -1.19 }, L = W / 2 - 0.05, B = -1.95, R = 2.55, c = 0.1, inner = ARM.in - 0.08, back = ARM.y + 0.08;
  const face = new THREE.Shape();
  face.moveTo(-inner + c, B); face.lineTo(inner - c, B); face.quadraticCurveTo(inner, B, inner, B + c);
  face.lineTo(inner, back - 0.04); face.quadraticCurveTo(inner, back, inner + 0.04, back);
  face.lineTo(L - 0.04, back); face.quadraticCurveTo(L, back, L, back + 0.04);
  face.lineTo(L, R - c); face.quadraticCurveTo(L, R, L - c, R); face.lineTo(-L + c, R); face.quadraticCurveTo(-L, R, -L, R - c);
  face.lineTo(-L, back + 0.04); face.quadraticCurveTo(-L, back, -L + 0.04, back);
  face.lineTo(-inner - 0.04, back); face.quadraticCurveTo(-inner, back, -inner, back - 0.04);
  face.lineTo(-inner, B + c); face.quadraticCurveTo(-inner, B, -inner + c, B);
  face.holes.push(rounded(new THREE.Path(), WINDOW.x, WINDOW.y, WINDOW.w, WINDOW.h, WINDOW.r));
  put(shells, new THREE.ExtrudeGeometry(face, { depth: TOP - 0.13, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 4, curveSegments: 10 }), 0, 0, 0.08);
  // A raised arrow says which way it goes in.
  const arrow = new THREE.Shape([new THREE.Vector2(-0.13, 0.06), new THREE.Vector2(0, -0.09), new THREE.Vector2(0.13, 0.06)]);
  put(shells, new THREE.ExtrudeGeometry(arrow, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1 }), 0, -1.79, TOP - 0.004);

  // The door over the tape: its own piece, a little smoother. It lies a hair lower than
  // the two arms that carry it, and turns on a pin at the end of each.
  put(lids, block(W - 0.06, 0.6, 1.13, 0.09), 0, -H / 2 + 0.29, -0.02);
  for (const side of [-1, 1]) {
    const wide = W / 2 - 0.01 - ARM.in, long = ARM.y + H / 2;
    put(lids, block(wide, long, 0.535, 0.05), side * (ARM.in + wide / 2), ARM.y - long / 2, TOP - 0.2825);
    put(darks, new THREE.RingGeometry(0.1, 0.125, 32).rotateY(side * Math.PI / 2), side * (W / 2 - 0.0085), ARM.y - 0.3, 0.3);
    put(darks, new THREE.CircleGeometry(0.035, 16).rotateY(side * Math.PI / 2), side * (W / 2 - 0.0085), ARM.y - 0.3, 0.3);
  }
  for (let i = 0; i < 3; i++) put(lids, block(1.5, 0.035, 0.03, 0.012, 2), 0, -H / 2 + 0.17 + i * 0.1, 0.548);

  // On the spine, the slider that guards a recording: red shows when it can no longer be taped over.
  put(darks, new THREE.BoxGeometry(0.92, 0.02, 0.27), -2.9, H / 2 - 0.006, -0.29);
  add(block(0.4, 0.05, 0.21, 0.015, 2), m.red, -2.9 + (n % 2 ? 0.22 : -0.22), H / 2, -0.29);
  // Underneath: one screw, and the holes that a machine finds it by.
  const under = -0.5915;
  for (const [x, y, r] of [[0, -1.55, 0.24], [0, -1.15, 0.1], [0, -0.55, 0.15], [-3.05, -1.75, 0.1], [3.05, -1.75, 0.1], [3.3, 2.2, 0.1], [3.65, 1.85, 0.1], [3.68, 2.28, 0.1], [-1.55, WINDOW.y, 0.5], [1.55, WINDOW.y, 0.5]])
    put(darks, new THREE.CircleGeometry(r, 32).rotateY(Math.PI), x, y, under);
  put(darks, new THREE.PlaneGeometry(0.26, 0.42).rotateY(Math.PI), 0, 1.1, under);
  const head = add(screwHead(), m.steel, 0, -0.55, under - 0.001);
  head.rotation.set(0, Math.PI, n * 1.3);
  head.scale.setScalar(0.55);

  add(mergeGeometries(shells), m.shell, 0, 0, 0, true);
  add(mergeGeometries(lids), m.lid, 0, 0, 0, true);
  add(mergeGeometries(darks), m.dark, 0, 0, 0);

  // Two reels down inside, one fuller than the other.
  add(new THREE.PlaneGeometry(WINDOW.w + 0.3, WINDOW.h + 0.3), m.dark, WINDOW.x, WINDOW.y, 0.09);
  for (const [x, wound] of [[-1.55, 1.3 - n * 0.05], [1.55, 0.86 + n * 0.05]]) {
    const pack = new THREE.Shape();
    for (let i = 0; i <= 90; i++) {
      const a = (i / 90) * Math.PI * 2, px = Math.cos(a) * wound, py = THREE.MathUtils.clamp(Math.sin(a) * wound, -WINDOW.h / 2 - 0.1, WINDOW.h / 2 + 0.1);
      if (i) pack.lineTo(px, py); else pack.moveTo(px, py);
    }
    pack.holes.push(new THREE.Path().absarc(0, 0, .42, 0, Math.PI * 2, true));
    const disc = new THREE.ShapeGeometry(pack), at = disc.attributes.position, uv = disc.attributes.uv;
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / 2.8 + 0.5, at.getY(i) / 2.8 + 0.5);
    add(disc, m.wound, x, WINDOW.y, 0.3);
    const hub = new THREE.Shape().absarc(0, 0, 0.5, 0, Math.PI * 2, false), bore = new THREE.Path();
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2 + n * 0.4 + x, r = i % 16 < 3 ? 0.2 : 0.3;
      if (i) bore.lineTo(Math.cos(a) * r, Math.sin(a) * r); else bore.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    hub.holes.push(bore);
    add(new THREE.ExtrudeGeometry(hub, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2, curveSegments: 48 }), m.hub, x, WINDOW.y, 0.3);
  }
  // The transparent insert sits just inside the opening. Round the lip so
  // a sliver of window light stays visible even looking straight at the reels.
  const shape = rounded(new THREE.Shape(), 0, 0, WINDOW.w - .16, WINDOW.h - .16, WINDOW.r - .08);
  const pane = new THREE.ExtrudeGeometry(shape, {
    depth: .024, bevelSize: .04, bevelThickness: .022, bevelSegments: 3, curveSegments: 5,
  });
  const { position, uv } = pane.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i), position.getY(i));
  const clear = m.clear.clone();
  const scars = life().clone();
  scars.repeat.set(.1, .1);
  scars.offset.set(n * .377 + .13, n * .619 + .4);
  clear.userData.cassette = "window";
  clear.alphaMap = scars;
  clear.onBeforeCompile = s => {
    s.uniforms.wear = { value: rough };
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float wear;")
      .replace("#include <alphamap_fragment>", `
        vec2 marks = texture2D(alphaMap, vAlphaMapUv).rg;
        float scratch = wear * max(marks.r, .22 * marks.g);
        diffuseColor.rgb += vec3(.29,.27,.24) * scratch;
        diffuseColor.a += .15 * scratch;`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = min(1., roughnessFactor + .5 * scratch);`)
      .replace("#include <opaque_fragment>", `
        // Alpha blending attenuates the reflection as well as the tint.
        // Restore part of the front surface reflection in the same pass.
        outgoingLight += (.55 / diffuseColor.a - 1.) * totalSpecular;
        #include <opaque_fragment>`);
  };
  add(pane, clear, WINDOW.x, WINDOW.y, TOP - .065).renderOrder = 1;

  // The label: paper, stuck on by hand, one corner starting to lift.
  const hw = LABEL.w / 2, hh = LABEL.h / 2, r = 0.09;
  const lift = (x: number, y: number) => {
    const curl = Math.max(0, x + y - hw - hh + 1);
    const ripple = Math.cos(x * 6 + y * 3 + seed) * Math.sin(y * 9 + seed);
    return .16 * curl ** 2 * (n % 2 ? 1 : .35) + .005 * (1 + ripple);
  };
  const label = paperLabel(sticker(style, n), LABEL.w, LABEL.h,
    [[-hw + r, -hh], [hw - r, -hh], [hw, -hh + r], [hw, hh - r], [hw - r, hh], [-hw + r, hh], [-hw, hh - r], [-hw, -hh + r]], lift, .56);
  label.position.set(LABEL.x, LABEL.y, TOP);
  g.add(label);
  label.rotation.z = ((n * 7) % 5 - 2) * 0.0028;

  // Grip ribs on the short sides.
  repeatPart(add(boxUV(new RoundedBoxGeometry(0.06, 0.09, 0.95, 2, 0.02)), m.lid, 0, 0, 0), 16, (rib, i) => {
    rib.position.set(i < 8 ? -W / 2 : W / 2, 1 - (i % 8) * 0.2, 0);
  });
  // Seen from below, a hub is a wide ring with six teeth for the spindle to turn.
  const socket = new THREE.Shape().absarc(0, 0, 0.6, 0, Math.PI * 2, false), teeth = new THREE.Path();
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2 + n * 0.4, r = i % 16 < 4 ? 0.27 : 0.43;
    if (i) teeth.lineTo(Math.cos(a) * r, Math.sin(a) * r); else teeth.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  socket.holes.push(teeth);
  add(mergeGeometries([-1.55, 1.55].map((x) => new THREE.ShapeGeometry(socket, 48).rotateY(Math.PI).translate(x, WINDOW.y, -0.592))), m.hub, 0, 0, 0);
  return g;
}
