import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { barcode, canvas, FONTS, grain, noiseCanvas, reliefTexture, toTexture, wearCanvas, type TapeStyle } from "./art";
import { another, boxUV, finishes, life } from "./finish";
import { repeatPart } from "./rendering";
import { sheet } from "./collage";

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
  const wear = repeat(wearCanvas(), 0.13), { shell, lid } = finishes();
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
  const smear = repeat(wearCanvas(), 0.21);
  return {
    shell, lid,
    dark: new THREE.MeshStandardMaterial({ color: "#0b0b0c", roughness: 0.9 }),
    hub: new THREE.MeshPhysicalMaterial({ color: "#e4dfd2", roughness: 0.42, roughnessMap: wear }),
    wound: new THREE.MeshPhysicalMaterial({ map: toTexture(c), roughness: 0.36, metalness: 0.15 }),
    rim: new THREE.MeshPhysicalMaterial({ color: "#3a241a", roughness: 0.3, metalness: 0.15 }),
    clear: new THREE.MeshPhysicalMaterial({ color: "#1b1713", roughness: 0.16, roughnessMap: smear, transparent: true, opacity: 0.24, clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false }),
    fibre: reliefTexture("paper"),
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
  return toTexture(c);
}

export function makeCassette(style: TapeStyle, n = 0) {
  const all = (shared ??= parts());
  // Same mould, different lives: some have been in and out of bags, others hardly left the drawer.
  const rough = [0.6, 0.95, 0.7, 1, 0.8][n % 5], seed = n * 1.7 + 0.6;
  const g = new THREE.Group(), m = { ...all, shell: another(all.shell, seed, { scratched: rough * 0.36, grime: rough * 0.5, worn: 0.2 + rough * 0.18 }), lid: another(all.lid, seed + 3.1, { scratched: rough * 0.36, grime: rough * 0.45, worn: 0.18 + rough * 0.15 }) };
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = false) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = cast;
    o.receiveShadow = true;
    g.add(o);
    return o;
  };

  // Lower half, a dark seam, and an upper half with a real opening in it.
  add(boxUV(new RoundedBoxGeometry(W, H, 0.6, 4, 0.1)), m.shell, 0, 0, -0.29, true);
  add(new THREE.BoxGeometry(W - 0.07, H - 0.07, 0.06), m.dark, 0, 0, 0.02);
  const face = rounded(new THREE.Shape(), 0, 0.3, W - 0.1, H - 0.7, 0.1);
  face.holes.push(rounded(new THREE.Path(), WINDOW.x, WINDOW.y, WINDOW.w, WINDOW.h, WINDOW.r));
  add(new THREE.ExtrudeGeometry(face, { depth: TOP - 0.13, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 4, curveSegments: 10 }), m.shell, 0, 0, 0.08, true);

  // The door over the tape: its own piece, a little smoother, hinged at both ends.
  add(boxUV(new RoundedBoxGeometry(W - 0.04, 0.6, 1.17, 4, 0.09)), m.lid, 0, -H / 2 + 0.29, 0, true);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.5, 0.01), m.dark, s * 3.55, -H / 2 + 0.29, 0.586);
  for (let i = 0; i < 3; i++) add(boxUV(new RoundedBoxGeometry(1.5, 0.035, 0.03, 2, 0.012)), m.lid, 0, -H / 2 + 0.17 + i * 0.1, 0.588);

  // Two reels down inside, one fuller than the other.
  add(new THREE.PlaneGeometry(WINDOW.w + 0.3, WINDOW.h + 0.3), m.dark, WINDOW.x, WINDOW.y, 0.09);
  for (const [x, wound] of [[-1.55, 1.3 - n * 0.05], [1.55, 0.86 + n * 0.05]]) {
    const pack = new THREE.Shape();
    for (let i = 0; i <= 90; i++) {
      const a = (i / 90) * Math.PI * 2, px = Math.cos(a) * wound, py = THREE.MathUtils.clamp(Math.sin(a) * wound, -WINDOW.h / 2 - 0.1, WINDOW.h / 2 + 0.1);
      if (i) pack.lineTo(px, py); else pack.moveTo(px, py);
    }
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
  const pane = new THREE.ShapeGeometry(rounded(new THREE.Shape(), 0, 0, WINDOW.w + 0.02, WINDOW.h + 0.02, WINDOW.r));
  add(pane, m.clear, WINDOW.x, WINDOW.y, TOP - 0.035).renderOrder = 1;

  // Scratches in the clear plastic catch the light on their own.
  const scars = life().clone();
  scars.repeat.set(0.1, 0.1);
  scars.offset.set(n * 0.377 + 0.13, n * 0.619 + 0.4);
  const scratched = add(pane.clone(), new THREE.MeshStandardMaterial({ color: "#cfc8ba", alphaMap: scars, transparent: true, opacity: 0.17 * rough, roughness: 0.7, depthWrite: false }), WINDOW.x, WINDOW.y, TOP - 0.03);
  scratched.renderOrder = 2;
  (scratched.material as THREE.MeshStandardMaterial).onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <alphamap_fragment>", "vec2 had=texture2D(alphaMap,vAlphaMapUv).rg; diffuseColor.a*=max(had.r,had.g*.22);"); };

  // The label: paper, stuck on by hand, one corner starting to lift.
  const hw = LABEL.w / 2, hh = LABEL.h / 2, r = 0.09;
  const lift = (x: number, y: number) => 0.007 + 0.16 * Math.max(0, (x + y - hw - hh + 1.0) / 1.0) ** 2 * (n % 2 ? 1 : 0.35);
  const label = add(sheet([[-hw + r, -hh], [hw - r, -hh], [hw, -hh + r], [hw, hh - r], [hw - r, hh], [-hw + r, hh], [-hw, hh - r], [-hw, -hh + r]], LABEL.w, LABEL.h, lift, 24),
    new THREE.MeshStandardMaterial({ map: sticker(style, n), roughness: 0.58, bumpMap: m.fibre, bumpScale: 0.25, side: THREE.DoubleSide }), LABEL.x, LABEL.y, TOP, true);
  label.rotation.z = ((n * 7) % 5 - 2) * 0.0028;

  // Grip ribs on the short sides, and the sockets on the underside.
  repeatPart(add(boxUV(new RoundedBoxGeometry(0.06, 0.09, 0.95, 2, 0.02)), m.lid, 0, 0, 0), 16, (rib, i) => {
    rib.position.set(i < 8 ? -W / 2 : W / 2, 1 - (i % 8) * 0.2, 0);
  });
  for (const x of [-1.55, 1.55]) add(new THREE.RingGeometry(0.28, 0.6, 40), m.hub, x, WINDOW.y, -0.592).rotation.y = Math.PI;
  return g;
}
