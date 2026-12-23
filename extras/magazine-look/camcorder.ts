import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { FONTS, noiseCanvas, wearCanvas, print, tapeLabel, type TapeStyle } from "./art";
import { Spring } from "./spring";

/** One unit is one centimetre. The lens points to -Z, the operator stands at +Z. */

export type PartName =
  | "rec" | "dial" | "zoom" | "eject" | "lcd" | "door"
  | "rew" | "play" | "ff" | "stop" | "volDown" | "volUp";

export interface Button {
  node: THREE.Object3D;
  spring: Spring;
  /** Local direction the part travels when pushed, times its travel in cm. */
  travel: THREE.Vector3;
  rest: THREE.Vector3;
}

const plasticGrain = () => {
  const t = new THREE.CanvasTexture(noiseCanvas(256, 70, 200));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.35, 0.35);
  t.anisotropy = 8;
  return t;
};

function materials() {
  const bump = plasticGrain();
  const fine = bump.clone();
  fine.repeat.set(3, 3);
  const worn = (repeat: number) => {
    const t = new THREE.CanvasTexture(wearCanvas());
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    return t;
  };
  const std = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
  return {
    body: std({ color: "#3b3c40", roughness: 0.68, roughnessMap: worn(0.13), metalness: 0.15, bumpMap: bump, bumpScale: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.6 }),
    dark: std({ color: "#1b1c1e", roughness: 0.62, bumpMap: fine, bumpScale: 0.5 }),
    silver: std({ color: "#b0a994", roughness: 0.52, roughnessMap: worn(1), metalness: 0.72, bumpMap: fine, bumpScale: 0.25 }),
    chrome: std({ color: "#d6d4cf", roughness: 0.16, metalness: 1 }),
    panel: std({ color: "#26272a", roughness: 0.78, roughnessMap: worn(0.2), bumpMap: bump, bumpScale: 0.35 }),
    rubber: std({ color: "#141415", roughness: 0.92 }),
    gloss: std({ color: "#08090a", roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.08 }),
    key: std({ color: "#35363a", roughness: 0.6, roughnessMap: worn(0.5), bumpMap: bump, bumpScale: 0.12 }),
    red: std({ color: "#c81e14", roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
    strap: std({ color: "#202124", roughness: 0.97, bumpMap: fine, bumpScale: 3 }),
    glass: std({ color: "#1a1230", roughness: 0.03, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 1, iridescenceIOR: 1.8, envMapIntensity: 2.2 }),
    smoke: std({ color: "#0b0b0d", roughness: 0.08, transparent: true, opacity: 0.55, clearcoat: 1 }),
    cavity: new THREE.MeshStandardMaterial({ color: "#050505", roughness: 1 }),
  };
}

export class Camcorder {
  readonly group = new THREE.Group();
  readonly buttons = {} as Record<PartName, Button>;
  readonly anchors: Record<string, THREE.Object3D> = {};
  readonly interactive: THREE.Object3D[] = [];

  readonly lcd = new THREE.Group();
  readonly lcdFace = new THREE.Group();
  readonly door = new THREE.Group();
  readonly dial = new THREE.Group();
  readonly lens = new THREE.Object3D();
  readonly screen: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
  /** Punches a transparent window in the canvas so the YouTube player behind shows through. */
  readonly hole: THREE.Mesh;
  readonly tally: THREE.MeshStandardMaterial;
  readonly powerLamp: THREE.MeshStandardMaterial;
  readonly reels: THREE.Object3D[] = [];
  private zoomRing!: THREE.Object3D;
  private m = materials();

  static readonly SCREEN_W = 6.4;
  static readonly SCREEN_H = 4.8;
  static readonly LCD_OPEN = THREE.MathUtils.degToRad(104);
  static readonly DOOR_OPEN = THREE.MathUtils.degToRad(38);
  /** Where a loaded cassette's centre sits, measured from the door hinge. */
  static readonly SEAT = [-0.66, 2.95, 0] as const;

  constructor(screenMaterial: THREE.Material) {
    this.tally = new THREE.MeshStandardMaterial({ color: "#3a0b08", emissive: "#ff2a12", emissiveIntensity: 0, roughness: 0.3 });
    this.powerLamp = new THREE.MeshStandardMaterial({ color: "#0c2a12", emissive: "#48ff6a", emissiveIntensity: 0, roughness: 0.3 });
    this.buildBody();
    this.buildLens();
    this.buildFinder();
    this.buildRear();
    this.buildTop();
    this.buildDoor();

    const S = Camcorder;
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(S.SCREEN_W, S.SCREEN_H), screenMaterial);
    this.hole = new THREE.Mesh(
      new THREE.PlaneGeometry(S.SCREEN_W, S.SCREEN_H),
      new THREE.MeshBasicMaterial({ color: 0, opacity: 0, transparent: false, blending: THREE.NoBlending }),
    );
    this.buildLcd();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o === this.screen || o === this.hole || o.material.transparent) return;
      o.castShadow = o.receiveShadow = true;
    });
  }

  private box(w: number, h: number, d: number, r: number, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.group) {
    const g = new RoundedBoxGeometry(w, h, d, 5, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /**
   * A moulded plate facing +Z, centred on its own depth. Openings are really cut
   * through it, and every edge, inside and out, is broken with a small bevel.
   */
  private plate(w: number, h: number, r: number, depth: number, bevel: number, mat: THREE.Material, holes: [x: number, y: number, w: number, h: number, r: number][] = []) {
    const outline = <T extends THREE.Path>(p: T, x: number, y: number, w: number, h: number, r: number) => {
      const l = x - w / 2, b = y - h / 2;
      p.moveTo(l + r, b);
      p.lineTo(l + w - r, b); p.absarc(l + w - r, b + r, r, -Math.PI / 2, 0, false);
      p.lineTo(l + w, b + h - r); p.absarc(l + w - r, b + h - r, r, 0, Math.PI / 2, false);
      p.lineTo(l + r, b + h); p.absarc(l + r, b + h - r, r, Math.PI / 2, Math.PI, false);
      p.lineTo(l, b + r); p.absarc(l + r, b + r, r, Math.PI, Math.PI * 1.5, false);
      return p;
    };
    // The bevel grows outward, and into the holes, so allow for it in the outline.
    const shape = outline(new THREE.Shape(), 0, 0, w - bevel * 2, h - bevel * 2, Math.max(0.01, r - bevel));
    shape.holes.push(...holes.map(([x, y, hw, hh, hr]) => outline(new THREE.Path(), x, y, hw + bevel * 2, hh + bevel * 2, hr + bevel)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, bevel - depth / 2);
    return new THREE.Mesh(g, mat);
  }

  private cyl(r1: number, r2: number, h: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group, axis: "x" | "y" | "z" = "z") {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 64), mat);
    if (axis === "z") mesh.rotation.x = Math.PI / 2;
    if (axis === "x") mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private label(w: number, h: number, draw: Parameters<typeof print>[2], pos: [number, number, number], face: "back" | "left" | "top" | "right" | "front", parent: THREE.Object3D = this.group) {
    const mesh = print(w, h, draw);
    mesh.position.set(...pos);
    if (face === "left") mesh.rotation.y = -Math.PI / 2;
    if (face === "right") mesh.rotation.y = Math.PI / 2;
    if (face === "front") mesh.rotation.y = Math.PI;
    if (face === "top") mesh.rotation.x = -Math.PI / 2;
    parent.add(mesh);
    return mesh;
  }

  private press(name: PartName, node: THREE.Object3D, travel: [number, number, number], stiffness = 1500, damping = 46) {
    node.traverse((o) => (o.userData.part = name));
    this.interactive.push(node);
    this.buttons[name] = { node, spring: new Spring(0, stiffness, damping), travel: new THREE.Vector3(...travel), rest: node.position.clone() };
  }

  private pad(w: number, h: number, d: number, parent: THREE.Object3D, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false, transparent: true }));
    mesh.position.z = z;
    parent.add(mesh);
  }

  private screw(x: number, y: number, z: number, axis: "x" | "z", parent: THREE.Object3D = this.group) {
    const g = new THREE.Group();
    this.cyl(0.17, 0.17, 0.06, this.m.chrome, 0, 0, 0, g);
    this.box(0.22, 0.045, 0.04, 0.01, this.m.cavity, 0, 0, 0.03, g);
    this.box(0.045, 0.22, 0.04, 0.01, this.m.cavity, 0, 0, 0.03, g);
    g.rotation.y = axis === "x" ? -Math.PI / 2 : 0;
    g.rotation.z = x + y * 2;
    g.position.set(x, y, z);
    parent.add(g);
  }

  private buildBody() {
    // Side silhouette drawn in (z, y), then given thickness.
    const s = new THREE.Shape();
    s.moveTo(-6.1, -3.0);
    s.quadraticCurveTo(-6.1, -3.65, -5.4, -3.65);
    s.lineTo(5.5, -3.65);
    s.quadraticCurveTo(6.2, -3.65, 6.2, -3.0);
    s.lineTo(6.2, 2.1);
    s.quadraticCurveTo(6.2, 2.9, 5.3, 2.95);
    s.lineTo(-2.2, 3.1);
    s.bezierCurveTo(-4.2, 3.1, -4.6, 2.9, -5.4, 2.3);
    s.quadraticCurveTo(-6.1, 1.8, -6.1, 1.0);
    s.closePath();
    const width = 5.1;
    const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.35, bevelSegments: 6, curveSegments: 20 });
    g.translate(0, 0, -width / 2);
    g.rotateY(-Math.PI / 2);
    this.group.add(new THREE.Mesh(g, this.m.body));

    // Mould seam running round the shell, and a silver waistline.
    for (const x of [-2.92, 2.92]) this.box(0.03, 0.05, 11.2, 0.01, this.m.cavity, x, -2.55, 0);
    this.box(5.9, 0.16, 0.12, 0.05, this.m.silver, 0, -2.55, 6.5);

    // Left flank, hidden until the LCD swings out.
    const L = -2.91;
    this.box(0.1, 5.4, 8.2, 0.05, this.m.dark, L, -0.15, 1.75);
    this.label(6, 1, (x) => {
      x.fillStyle = "#d9d5c8"; x.font = `.62px ${FONTS.display}`; x.textAlign = "left"; x.fillText("UNSEEN", -2.9 + 3, 0.5);
      x.font = `.26px ${FONTS.type}`; x.fillText("video Hi8  Handy Recorder", 1.95, 0.56);
    }, [L - 0.06, 1.7, 1.75], "left");
    this.label(5.5, 1.6, (x) => {
      x.fillStyle = "rgba(217,213,200,.72)"; x.font = `.2px ${FONTS.type}`; x.textAlign = "left";
      ["MODEL UN-8  DC 7.2V  4.1W", "SERIAL No. 0028026", "REC RESPONSIBLY. FORGET FREELY."].forEach((t, i) => x.fillText(t, 0.1, 0.3 + i * 0.4));
    }, [L - 0.06, -1.9, 2.1], "left");
    // Speaker.
    for (let a = 0; a < 5; a++) for (let b = 0; b < 9; b++) this.cyl(0.08, 0.08, 0.04, this.m.cavity, L - 0.05, 0.7 - a * 0.28, 0.2 + b * 0.28 + (a % 2) * 0.14, this.group, "x");
    this.screw(-2.98, -2.3, 5.4, "x");
    this.screw(-2.98, 2.15, 5.4, "x");
    this.anchors.body = this.anchor(0, 3, -4);
  }

  private anchor(x: number, y: number, z: number, parent: THREE.Object3D = this.group) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }

  private buildLens() {
    const x = 0.1, y = 0.1;
    this.cyl(2.55, 2.65, 1.2, this.m.dark, x, y, -6.9);
    this.cyl(2.35, 2.35, 2.4, this.m.dark, x, y, -8.4);
    const ring = new THREE.Group();
    ring.position.set(x, y, -8.3);
    this.cyl(2.46, 2.46, 1.0, this.m.rubber, 0, 0, 0, ring);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const rib = this.box(0.1, 0.12, 0.95, 0.03, this.m.rubber, Math.cos(a) * 2.48, Math.sin(a) * 2.48, 0, ring);
      rib.rotation.z = a;
    }
    this.group.add(ring);
    this.zoomRing = ring;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.24, 0.14, 24, 96), this.m.silver);
    rim.position.set(x, y, -9.62);
    this.group.add(rim);
    this.cyl(2.2, 1.6, 0.9, this.m.cavity, x, y, -9.25);
    const front = new THREE.Mesh(new THREE.RingGeometry(1.45, 2.16, 96), this.m.gloss);
    front.position.set(x, y, -9.72);
    front.rotation.y = Math.PI;
    this.group.add(front);
    this.label(4.3, 4.3, (c) => {
      c.translate(2.15, 2.15); c.fillStyle = "#cfcabb"; c.font = `.24px ${FONTS.type}`;
      const text = "UNSEEN VIDEO LENS  ø46  f=5.4-54mm 1:1.8  10x  ";
      [...text].forEach((ch, i) => { c.save(); c.rotate((i / text.length) * Math.PI * 2); c.fillText(ch, 0, -1.8); c.restore(); });
    }, [x, y, -9.74], "front");
    const glass = new THREE.Mesh(new THREE.SphereGeometry(2.6, 64, 32, 0, Math.PI * 2, 0, 0.6), this.m.glass);
    glass.rotation.x = -Math.PI / 2;
    glass.position.set(x, y, -7.5);
    this.group.add(glass);
    this.lens.position.set(x, y, -10.4);
    this.group.add(this.lens);

    // Front: tally lamp, microphone.
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), this.tally);
    lamp.position.set(-2.2, 2.35, -5.85);
    this.group.add(lamp);
    this.box(3.6, 0.9, 2.6, 0.35, this.m.dark, 0.1, 3.4, -4.1);
    for (let i = 0; i < 9; i++) this.box(3.0, 0.05, 0.1, 0.02, this.m.cavity, 0.1, 3.86, -5.0 + i * 0.22);
    this.label(1.6, 0.4, (c) => { c.fillStyle = "#d9d5c8"; c.font = `.24px ${FONTS.type}`; c.fillText("STEREO", 0.8, 0.2); }, [0.1, 3.87, -2.95], "top");
  }

  private buildFinder() {
    const f = new THREE.Group();
    f.position.set(-1.25, 4.05, 2.2);
    f.rotation.x = 0.07;
    this.box(2.5, 1.9, 7.6, 0.42, this.m.body, 0, 0, 0, f);
    this.box(2.52, 0.05, 7.0, 0.02, this.m.cavity, 0, 0.12, 0, f);
    this.box(2.2, 1.65, 0.6, 0.3, this.m.dark, 0, 0, 3.95, f);
    const cup = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.82, 0), new THREE.Vector2(1.0, 0.25), new THREE.Vector2(1.02, 0.7), new THREE.Vector2(1.3, 1.25),
      new THREE.Vector2(1.34, 1.36), new THREE.Vector2(1.22, 1.38), new THREE.Vector2(0.86, 0.9), new THREE.Vector2(0.78, 0.5),
    ], 64), this.m.rubber);
    cup.rotation.x = Math.PI / 2;
    cup.scale.set(1.05, 1, 0.82);
    cup.position.set(0, 0, 4.1);
    f.add(cup);
    this.cyl(0.8, 0.8, 0.1, this.m.gloss, 0, 0, 4.7, f).scale.z = 0.82;
    this.label(2.2, 0.5, (c) => { c.fillStyle = "#d9d5c8"; c.font = `.3px ${FONTS.display}`; c.fillText("Hi8 · 10x", 1.1, 0.25); }, [0, 0.96, -2.4], "top", f);
    this.group.add(f);
  }

  private buildRear() {
    // Battery with its release catch.
    const z = 6.5;
    this.box(2.4, 4.5, 1.1, 0.28, this.m.dark, -1.6, -0.75, z + 0.5);
    for (let i = 0; i < 6; i++) this.box(1.9, 0.06, 0.05, 0.02, this.m.cavity, -1.6, -2.0 - i * 0.14, z + 1.06);
    this.label(2.3, 1.7, (c) => {
      c.fillStyle = "#d9d5c8"; c.textAlign = "left"; c.font = `.36px ${FONTS.display}`; c.fillText("BATTERY PACK", 0.1, 0.35);
      c.font = `.19px ${FONTS.type}`; c.fillText("NP-28 Ni-Cd 7.2V", 0.1, 0.78); c.fillText("1500mAh", 0.1, 1.05);
      c.strokeStyle = "#d9d5c8"; c.lineWidth = 0.025; c.strokeRect(0.1, 1.28, 1.2, 0.26); c.fillStyle = "#7fbf6a"; c.fillRect(0.13, 1.31, 0.8, 0.2);
    }, [-1.6, 0.35, z + 1.07], "back");
    this.box(1.1, 0.34, 0.3, 0.1, this.m.silver, -1.6, 1.78, z + 0.1);

    // Power dial around the START/STOP button, as on real thumb controls.
    const cx = 1.5, cy = -0.55;
    this.cyl(1.32, 1.32, 0.12, this.m.gloss, cx, cy, z + 0.03);
    this.dial.position.set(cx, cy, z + 0.28);
    const ring = new THREE.Shape();
    ring.absarc(0, 0, 1.18, 0, Math.PI * 2, false);
    const inner = new THREE.Path();
    inner.absarc(0, 0, 0.74, 0, Math.PI * 2, true);
    ring.holes.push(inner);
    const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.3, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 4, curveSegments: 72 });
    rg.translate(0, 0, -0.15);
    this.dial.add(new THREE.Mesh(rg, this.m.silver));
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      const rib = this.box(0.08, 0.1, 0.3, 0.03, this.m.silver, Math.cos(a) * 1.23, Math.sin(a) * 1.23, 0, this.dial);
      rib.rotation.z = a;
    }
    this.box(0.12, 0.34, 0.06, 0.02, this.m.red, 0, 0.98, 0.2, this.dial);
    this.group.add(this.dial);
    this.press("dial", this.dial, [0, 0, -0.03]);

    const rec = new THREE.Group();
    rec.position.set(cx, cy, z + 0.42);
    this.cyl(0.62, 0.66, 0.44, this.m.red, 0, 0, 0, rec);
    const dish = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.07, 16, 64), this.m.red);
    dish.position.z = 0.2;
    rec.add(dish);
    this.label(0.9, 0.5, (c) => { c.fillStyle = "rgba(255,240,230,.92)"; c.font = `.24px ${FONTS.display}`; c.fillText("REC", 0.45, 0.25); }, [0, 0, 0.225], "back", rec);
    this.group.add(rec);
    // Soft at first, then it gives way: long travel, light damping.
    this.press("rec", rec, [0, 0, -0.27], 1150, 34);

    this.label(2.9, 1.15, (c) => {
      c.fillStyle = "#e4e0d3"; c.font = `.27px ${FONTS.display}`;
      c.fillText("VTR", 0.5, 0.83); c.fillText("OFF", 1.45, 0.42); c.fillText("CAMERA", 2.3, 0.83);
      c.fillStyle = "#e4553d"; for (const [a, b] of [[0.78, 1.03], [1.45, 0.72], [2.12, 1.03]]) { c.beginPath(); c.arc(a, b, 0.045, 0, 7); c.fill(); }
    }, [cx - 0.05, cy + 1.62, z + 0.02], "back");
    this.label(2.4, 0.35, (c) => { c.fillStyle = "#e4e0d3"; c.font = `.2px ${FONTS.type}`; c.fillText("START / STOP", 1.2, 0.18); }, [cx, cy - 1.52, z + 0.02], "back");
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), this.powerLamp);
    lamp.position.set(2.5, 1.95, z);
    this.group.add(lamp);
    this.label(1.1, 0.3, (c) => { c.fillStyle = "#e4e0d3"; c.font = `.19px ${FONTS.type}`; c.fillText("POWER", 0.55, 0.15); }, [1.85, 1.95, z + 0.02], "back");
    this.anchors.rec = this.anchor(cx + 0.5, cy - 0.35, z + 0.7);
    this.anchors.dial = this.anchor(cx + 1.0, cy + 0.6, z + 0.5);
    this.screw(-2.5, 2.3, z, "z");
  }

  private buildTop() {
    const y = 3.28;
    // One moulded surround, with the rocker and EJECT sunk into openings of their own.
    const top = this.plate(2.1, 4.85, 0.3, 0.22, 0.05, this.m.panel, [[0, -0.82, 1.32, 2.42, 0.24], [0, 1.72, 1.42, 0.74, 0.16]]);
    top.rotation.x = -Math.PI / 2;
    top.position.set(1.55, y + 0.05, 2.62);
    this.group.add(top);
    this.box(1.7, 0.02, 4.4, 0.005, this.m.cavity, 1.55, y - 0.02, 2.62);
    const rocker = new THREE.Group();
    rocker.position.set(1.55, y + 0.22, 3.44);
    this.box(1.2, 0.36, 2.3, 0.17, this.m.silver, 0, 0, 0, rocker);
    for (let i = -2; i <= 2; i++) this.box(0.8, 0.07, 0.09, 0.03, this.m.dark, 0, 0.18, i * 0.17, rocker);
    this.label(0.5, 0.5, (c) => { c.fillStyle = "#151515"; c.font = `.42px ${FONTS.display}`; c.fillText("T", 0.25, 0.27); }, [0, 0.185, -0.78], "top", rocker);
    this.label(0.5, 0.5, (c) => { c.fillStyle = "#151515"; c.font = `.42px ${FONTS.display}`; c.fillText("W", 0.25, 0.27); }, [0, 0.185, 0.78], "top", rocker);
    this.group.add(rocker);
    this.press("zoom", rocker, [0, 0, 0], 700, 30);

    const eject = this.box(1.32, 0.36, 0.64, 0.1, this.m.key, 1.55, y + 0.15, 0.9);
    this.pad(1.8, 0.4, 1.3, eject, 0);
    this.press("eject", eject, [0, -0.13, 0]);
    this.label(1.7, 0.4, (c) => { c.fillStyle = "#e9c25a"; c.font = `.28px ${FONTS.display}`; c.fillText("⏏ EJECT", 0.85, 0.22); }, [1.55, y + 0.165, 1.68], "top");
    this.anchors.zoom = this.anchor(1.9, y + 0.5, 3.4);
    this.anchors.eject = this.anchor(1.55, y + 0.45, 0.7);
  }

  private buildDoor() {
    // Dark well behind the door, where the cassette sits.
    this.box(0.1, 5.7, 8.7, 0.04, this.m.cavity, 2.9, -0.3, -0.4);
    this.door.position.set(3.0, -3.25, -0.4);
    this.box(0.72, 6.1, 9.1, 0.3, this.m.body, 0.32, 3.0, 0, this.door);
    this.box(0.1, 2.2, 5.6, 0.04, this.m.gloss, 0.66, 4.3, 0, this.door);
    for (const z of [-1.45, 1.45]) {
      const reel = new THREE.Group();
      this.cyl(0.8, 0.8, 0.04, new THREE.MeshStandardMaterial({ color: "#5a4030", roughness: 0.5 }), 0, 0, 0, reel, "x");
      this.cyl(0.36, 0.36, 0.06, new THREE.MeshStandardMaterial({ color: "#d9d4c6", roughness: 0.6 }), 0.01, 0, 0, reel, "x");
      for (let i = 0; i < 6; i++) {
        const tooth = this.box(0.08, 0.1, 0.14, 0.02, this.m.cavity, 0.03, Math.cos(i * 1.047) * 0.22, Math.sin(i * 1.047) * 0.22, reel);
        tooth.rotation.x = -i * 1.047;
      }
      reel.position.set(0.71, 4.3, z);
      this.door.add(reel);
      this.reels.push(reel);
    }
    const windowGlass = this.box(0.05, 2.1, 5.5, 0.02, this.m.smoke, 0.8, 4.3, 0, this.door);
    windowGlass.castShadow = false;
    this.label(5, 0.5, (c) => { c.fillStyle = "#d9d5c8"; c.font = `.24px ${FONTS.type}`; c.fillText("8mm VIDEO CASSETTE  PUSH TO CLOSE", 2.5, 0.25); }, [0.69, 5.7, 0], "right", this.door);

    // Cassette holder: a lip, two rails and guide tabs on the inside of the door.
    const steel = new THREE.MeshStandardMaterial({ color: "#a9a8a2", metalness: 0.8, roughness: 0.38 });
    this.box(1.3, 0.1, 8.4, 0.04, steel, -0.68, 0.28, 0, this.door);
    for (const z of [-4.12, 4.12]) {
      this.box(1.3, 4.4, 0.1, 0.04, steel, -0.68, 2.4, z, this.door);
      this.box(0.08, 4.4, 0.6, 0.03, steel, -1.3, 2.4, z * 0.94, this.door);
    }

    // Hand strap, a padded band bowed out from the door.
    const band = new THREE.Shape();
    const out = (r: number) => new THREE.EllipseCurve(0, 0, 4.1, r, 0, Math.PI, false, 0).getPoints(40);
    out(1.9).forEach((p, i) => (i ? band.lineTo(p.x, p.y) : band.moveTo(p.x, p.y)));
    out(1.62).reverse().forEach((p) => band.lineTo(p.x, p.y));
    const sg = new THREE.ExtrudeGeometry(band, { depth: 1.9, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.1, bevelSegments: 3 });
    sg.rotateX(Math.PI / 2);
    sg.rotateY(Math.PI / 2);
    const strap = new THREE.Mesh(sg, this.m.strap);
    strap.position.set(0.62, 2.75, 0);
    this.door.add(strap);
    this.group.add(this.door);
    this.press("door", this.door, [0, 0, 0]);
    this.anchors.door = this.anchor(0.7, 4.5, 0, this.door);
  }

  private buildLcd() {
    const f = this.lcdFace;
    this.lcd.position.set(-3.35, 0, -2.75);
    f.rotation.y = Math.PI / 2;
    f.position.set(0, -0.1, 4.75);
    this.lcd.add(f);
    // Hinge barrels.
    this.cyl(0.36, 0.36, 5.8, this.m.dark, 0, -0.1, 0, this.lcd, "y");
    for (const y of [-2.6, 2.4]) this.cyl(0.39, 0.39, 0.5, this.m.silver, 0, y, 0, this.lcd, "y");

    this.box(8.7, 6.9, 0.72, 0.34, this.m.silver, 0, 0, 0, f);
    const add = (mesh: THREE.Mesh, x: number, y: number, z: number) => { mesh.position.set(x, y, z); f.add(mesh); return mesh; };
    const keys: [PartName, number, string][] = [["rew", -3.1, "rew"], ["play", -1.75, "play"], ["ff", -0.4, "ff"], ["stop", 0.95, "stop"], ["volDown", 2.45, "-"], ["volUp", 3.35, "+"]];
    const KEY_Y = -2.68, KEY_H = 0.5, GAP = 0.045;
    const keyWidth = (icon: string) => (icon.length === 1 ? 0.78 : 1.18);
    // Silver rim, then a face plate with the glass and each key set into its own opening.
    add(this.plate(8.7, 6.9, 0.42, 0.34, 0.09, this.m.silver, [[0, 0, 8.1, 6.3, 0.2]]), 0, 0, 0.37);
    add(this.plate(8.09, 6.29, 0.19, 0.2, 0.035, this.m.panel, [
      [0, 0.42, 7.3, 5.3, 0.12],
      ...keys.map(([, x, icon]) => [x, KEY_Y, keyWidth(icon) + GAP * 2, KEY_H + GAP * 2, 0.15] as [number, number, number, number, number]),
    ]), 0, 0, 0.41);
    this.box(7.9, 1.0, 0.02, 0.005, this.m.cavity, 0, KEY_Y, 0.365, f);
    this.box(7.34, 5.34, 0.1, 0.05, this.m.gloss, 0, 0.42, 0.37, f);
    this.screen.position.set(0, 0.5, 0.432);
    this.hole.position.copy(this.screen.position);
    this.hole.visible = false;
    f.add(this.screen, this.hole);
    this.label(3, 0.4, (c) => { c.fillStyle = "#8d8a80"; c.font = `.15px ${FONTS.display}`; c.fillText("UNSEEN  COLOR LCD", 1.5, 0.2); }, [0, -2.065, 0.43], "back", f);
    this.label(4, 0.8, (c) => { c.fillStyle = "#33322e"; c.font = `.5px ${FONTS.display}`; c.fillText("UNSEEN", 2, 0.4); }, [0, 0.2, -0.365], "front", f);

    this.label(3.1, 1.7, (c) => {
      c.translate(1.55, 0.85); c.rotate(-0.05);
      c.fillStyle = "#e8b429"; c.beginPath(); c.roundRect(-1.42, -0.66, 2.84, 1.32, 0.16); c.fill();
      c.fillStyle = "#c62f1b"; c.beginPath(); c.roundRect(-1.34, -0.58, 1.12, 1.16, 0.1); c.fill();
      c.fillStyle = "#f6ecd2"; c.font = `.62px ${FONTS.display}`; c.fillText("10×", -0.78, -0.08);
      c.font = `.19px ${FONTS.display}`; c.fillText("POWER ZOOM", -0.78, 0.38);
      c.fillStyle = "#1d1b1a"; c.font = `.56px ${FONTS.display}`; c.fillText("Hi8", 0.6, -0.2);
      c.font = `.2px ${FONTS.type}`; c.fillText("HOME VIDEO", 0.6, 0.24); c.fillText("1994", 0.6, 0.46);
      // Lifted corner and rubbed-off patches.
      c.globalCompositeOperation = "destination-out";
      c.beginPath(); c.moveTo(1.5, 0.35); c.lineTo(1.5, 0.75); c.lineTo(1.0, 0.75); c.fill();
      for (let i = 0; i < 26; i++) { c.beginPath(); c.arc(Math.sin(i * 9.1) * 1.4, Math.cos(i * 5.3) * 0.64, 0.012 + (i % 5) * 0.008, 0, 7); c.fill(); }
    }, [-2.2, -2.1, -0.366], "front", f);
    for (const [name, x, icon] of keys) {
      const vol = icon.length === 1;
      const w = keyWidth(icon);
      const key = add(this.plate(w, KEY_H, 0.11, 0.3, 0.05, this.m.key), x, KEY_Y, 0.45);
      if (name === "play") this.box(0.16, 0.035, 0.03, 0.015, this.m.key, 0, -0.17, 0.155, key); // ridge to find by touch
      this.label(w, 0.5, (c) => {
        c.translate(w / 2, 0.25);
        c.fillStyle = name === "play" ? "#8fe07a" : "#e8e4d7";
        const tri = (a: number, d: number) => { c.beginPath(); c.moveTo(a, -0.12); c.lineTo(a + 0.19 * d, 0); c.lineTo(a, 0.12); c.fill(); };
        if (icon === "play") tri(-0.09, 1);
        if (icon === "ff") { tri(-0.19, 1); tri(0.01, 1); }
        if (icon === "rew") { tri(0.19, -1); tri(-0.01, -1); }
        if (icon === "stop") c.fillRect(-0.1, -0.1, 0.2, 0.2);
        if (vol) { c.fillRect(-0.11, -0.025, 0.22, 0.05); if (icon === "+") c.fillRect(-0.025, -0.11, 0.05, 0.22); }
      }, [0, 0, 0.153], "back", key);
      // Fingers are wider than keys: an invisible pad catches near misses.
      this.pad(w + 0.15, 0.95, 0.3, key, 0.05);
      this.press(name, key, [0, 0, -0.13]);
    }
    this.label(1.6, 0.26, (c) => { c.fillStyle = "#a5a197"; c.font = `.12px ${FONTS.type}`; c.fillText("VOLUME", 0.8, 0.13); }, [2.9, -2.31, 0.513], "back", f);
    this.group.add(this.lcd);

    f.traverse((o) => { if (!o.userData.part) o.userData.part = "lcd"; });
    this.interactive.push(f);
    this.buttons.lcd = { node: f, spring: new Spring(0), travel: new THREE.Vector3(), rest: f.position.clone() };
    this.anchors.lcd = this.anchor(-4.2, 2.6, 0.4, f);
    this.anchors.play = this.anchor(-1.75, -2.95, 0.5, f);
    this.anchors.screen = this.anchor(0, 0.5, 0.43, f);
  }

  /** Moves every pressed part to where its spring says it is. */
  update(dt: number) {
    for (const [name, b] of Object.entries(this.buttons)) {
      const t = b.spring.step(dt);
      if (name === "zoom") b.node.rotation.x = t * 0.16;
      else if (name !== "lcd" && name !== "door") b.node.position.copy(b.rest).addScaledVector(b.travel, Math.max(-0.12, t));
    }
  }

  turnZoomRing(a: number) {
    this.zoomRing.rotation.z = a;
  }
}

const shellMaterials = () => {
  const bump = plasticGrain();
  bump.repeat.set(1.2, 1.2);
  const wear = new THREE.CanvasTexture(wearCanvas());
  wear.wrapS = wear.wrapT = THREE.RepeatWrapping;
  wear.repeat.set(0.14, 0.14);
  return {
    shell: new THREE.MeshPhysicalMaterial({ color: "#1d1d1f", roughness: 0.66, roughnessMap: wear, bumpMap: bump, bumpScale: 0.35 }),
    smooth: new THREE.MeshPhysicalMaterial({ color: "#161618", roughness: 0.4, roughnessMap: wear }),
    pit: new THREE.MeshStandardMaterial({ color: "#070708", roughness: 0.95 }),
    hub: new THREE.MeshPhysicalMaterial({ color: "#ded8c8", roughness: 0.45, clearcoat: 0.2 }),
    ribbon: new THREE.MeshPhysicalMaterial({ color: "#4a3022", roughness: 0.34, metalness: 0.2 }),
    window: new THREE.MeshPhysicalMaterial({ color: "#0a0a0a", roughness: 0.07, transparent: true, opacity: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false }),
    steel: new THREE.MeshStandardMaterial({ color: "#8d8a84", roughness: 0.35, metalness: 0.9 }),
  };
};
let cassetteParts: ReturnType<typeof shellMaterials> | undefined;

/** An 8 mm cassette: moulded halves, screws, a paper label and two reels under a clear window. */
export function makeCassette(style: TapeStyle) {
  const g = new THREE.Group(), m = (cassetteParts ??= shellMaterials());
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = false) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = cast;
    o.receiveShadow = true;
    g.add(o);
    return o;
  };
  // Two halves with a parting line between them.
  for (const s of [-1, 1]) add(new RoundedBoxGeometry(8, 5.2, 0.56, 4, 0.12), m.shell, 0, 0, s * 0.295, true);
  add(new THREE.BoxGeometry(7.92, 5.12, 0.1), m.pit, 0, 0, 0);

  // The upper face, cut open for the label and the window.
  const outline = <T extends THREE.Path>(p: T, x: number, y: number, w: number, h: number, r: number) => {
    const a = x - w / 2, b = y - h / 2;
    p.moveTo(a + r, b); p.lineTo(a + w - r, b); p.quadraticCurveTo(a + w, b, a + w, b + r); p.lineTo(a + w, b + h - r); p.quadraticCurveTo(a + w, b + h, a + w - r, b + h);
    p.lineTo(a + r, b + h); p.quadraticCurveTo(a, b + h, a, b + h - r); p.lineTo(a, b + r); p.quadraticCurveTo(a, b, a + r, b);
    return p;
  };
  const face = outline(new THREE.Shape(), 0, 0, 7.55, 4.75, 0.14);
  face.holes.push(outline(new THREE.Path(), 0, 1.15, 7.1, 2.08, 0.06), outline(new THREE.Path(), 0, -1.15, 5.3, 1.78, 0.24));
  add(new THREE.ExtrudeGeometry(face, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2, curveSegments: 8 }), m.shell, 0, 0, 0.575, true);
  const label = add(new THREE.PlaneGeometry(7.0, 2.0), new THREE.MeshStandardMaterial({ map: tapeLabel(style), roughness: 0.82 }), 0, 1.15, 0.592);
  label.rotation.z = (style.name.length % 3 - 1) * 0.004; // nobody sticks one on straight

  add(new THREE.PlaneGeometry(5.3, 1.8), m.pit, 0, -1.15, 0.578);
  for (const [x, wound] of [[-1.35, 1.0], [1.35, 0.7]]) {
    // Wound tape, clipped by the window as in the real thing.
    const tape = new THREE.Shape();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const px = Math.cos(a) * wound, py = THREE.MathUtils.clamp(Math.sin(a) * wound, -0.85, 0.85);
      if (i) tape.lineTo(px, py); else tape.moveTo(px, py);
    }
    add(new THREE.ShapeGeometry(tape), m.ribbon, x, -1.15, 0.583);
    const hub = new THREE.Shape().absarc(0, 0, 0.46, 0, Math.PI * 2, false), bore = new THREE.Path();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2, r = i % 16 < 3 ? 0.17 : 0.26;
      if (i) bore.lineTo(Math.cos(a) * r, Math.sin(a) * r); else bore.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    hub.holes.push(bore);
    add(new THREE.ExtrudeGeometry(hub, { depth: 0.02, bevelEnabled: false, curveSegments: 40 }), m.hub, x, -1.15, 0.585);
  }
  add(new THREE.PlaneGeometry(5.3, 1.78), m.window, 0, -1.15, 0.624).renderOrder = 1;

  // Screws in their wells, grip ribs along the short sides, and the door over the tape.
  for (const [x, y] of [[-3.45, -0.35], [3.45, -0.35], [-3.45, -2.05], [3.45, -2.05]]) {
    add(new THREE.CircleGeometry(0.17, 28), m.pit, x, y, 0.6445);
    add(new THREE.CircleGeometry(0.13, 28), m.steel, x, y, 0.646);
    for (const r of [0.4, 0.4 + Math.PI / 2]) add(new THREE.PlaneGeometry(0.17, 0.035), m.pit, x, y, 0.6475).rotation.z = r;
  }
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) add(new THREE.BoxGeometry(0.05, 0.1, 0.8), m.smooth, s * 4.0, 0.9 - i * 0.26, 0);
  add(new THREE.BoxGeometry(7.3, 0.03, 0.95), m.smooth, 0, -2.605, 0);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.05, 1.0), m.pit, s * 3.7, -2.61, 0);

  // The underside, seen as the cassette goes into the camera.
  for (const x of [-1.5, 1.5]) {
    const ring = add(new THREE.RingGeometry(0.28, 0.62, 40), m.hub, x, 0, -0.581);
    ring.rotation.y = Math.PI;
  }
  return g;
}
