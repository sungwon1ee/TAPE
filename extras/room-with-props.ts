import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BLUE, burst, canvas, CREAM, cut, FONTS, grain, GREEN, halftone, INK, RED, tape, toTexture, YELLOW } from "./art";

/**
 * The rest of the room, for when the view turns away from the magazine cover.
 * 1 unit is 1 cm. Walls face inwards only, so the camera can stand behind one,
 * and the things along a wall step aside when the camera is on their side.
 */
const LEFT = -60, RIGHT = 64, FRONT = 88, BACK = -30.2, TALL = 110;
const PX = 22;

const std = (color: string, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const plastic = std("#232224", 0.55), dark = std("#0d0d0e", 0.7), silver = std("#a9a599", 0.42, 0.35), paper = std("#e9dfc6", 0.95);

function solid(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, parent: THREE.Object3D) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const block = (w: number, h: number, d: number, r = 0.3) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const round = (r: number, h: number, r2 = r) => new THREE.CylinderGeometry(r2, r, h, 40);

function printed(w: number, h: number, draw: (x: CanvasRenderingContext2D, W: number, H: number) => void, px = 24) {
  const W = Math.round(w * px), H = Math.round(h * px);
  const [c, x] = canvas(W, H);
  draw(x, W, H);
  grain(x, W, H, 0.2);
  return toTexture(c);
}

// ------------------------------------------------------------------- posters
type Ctx = CanvasRenderingContext2D;
const line = (k: Ctx, text: string, y: number, size: number, color: string, font: string, max: number) => {
  k.fillStyle = color; k.textAlign = "center"; k.textBaseline = "middle"; k.font = `${size}px ${font}`; k.fillText(text, 0, y, max);
};

/** Each draws inside a w x h sheet whose middle is 0,0. */
const POSTERS: Record<string, [string, (k: Ctx, w: number, h: number) => void]> = {
  night: [INK, (k, w, h) => {
    halftone(k, 0, -h * 0.12, w * 0.36, RED, 15);
    line(k, "夜の録画", h * 0.27, w * 0.2, CREAM, FONTS.japanese, w * 0.86);
    line(k, "RECORDED AT NIGHT", h * 0.4, w * 0.09, YELLOW, FONTS.display, w * 0.8);
  }],
  summer: ["#e8a33c", (k, w, h) => {
    k.fillStyle = BLUE; k.fillRect(-w / 2, h * 0.08, w, h * 0.2);
    k.fillStyle = CREAM; k.beginPath(); k.arc(w * 0.08, h * 0.08, w * 0.27, Math.PI, 0); k.fill();
    line(k, "여름방학", -h * 0.34, w * 0.23, RED, FONTS.korean, w * 0.86);
    line(k, "1996  120 MIN", h * 0.38, w * 0.1, INK, FONTS.type, w * 0.8);
  }],
  tape: [CREAM, (k, w, h) => {
    k.fillStyle = RED; k.fillRect(-w / 2, -h / 2, w, h * 0.2);
    line(k, "BE KIND", -h * 0.4, w * 0.2, CREAM, FONTS.display, w * 0.84);
    k.fillStyle = INK; k.beginPath(); k.roundRect(-w * 0.38, -h * 0.17, w * 0.76, h * 0.34, 14); k.fill();
    k.fillStyle = CREAM; for (const s of [-1, 1]) { k.beginPath(); k.arc(s * w * 0.17, 0, w * 0.09, 0, 7); k.fill(); }
    k.fillStyle = INK; for (const s of [-1, 1]) { k.beginPath(); k.arc(s * w * 0.17, 0, w * 0.045, 0, 7); k.fill(); }
    line(k, "REWIND", h * 0.33, w * 0.27, BLUE, FONTS.display, w * 0.84);
  }],
  green: [GREEN, (k, w, h) => {
    halftone(k, 0, h * 0.06, w * 0.38, CREAM, 17);
    line(k, "夜市", -h * 0.33, w * 0.32, YELLOW, FONTS.japanese, w * 0.8);
    line(k, "NIGHT MARKET", h * 0.4, w * 0.13, CREAM, FONTS.display, w * 0.84);
  }],
  calendar: ["#f8f2e0", (k, w, h) => {
    k.fillStyle = BLUE; k.fillRect(-w / 2, -h / 2, w, h * 0.27);
    line(k, "8月", -h * 0.36, w * 0.2, CREAM, FONTS.japanese, w * 0.8);
    for (let i = 0; i < 31; i++) {
      const cx = ((i + 4) % 7 - 3) * w * 0.13, cy = -h * 0.12 + Math.floor((i + 4) / 7) * h * 0.12;
      k.fillStyle = (i + 4) % 7 ? INK : RED; k.textAlign = "center"; k.font = `${w * 0.075}px ${FONTS.type}`; k.fillText(String(i + 1), cx, cy);
      if (i === 15) { k.strokeStyle = RED; k.lineWidth = 5; k.beginPath(); k.arc(cx, cy - w * 0.01, w * 0.06, 0, 7); k.stroke(); }
    }
  }],
  note: [YELLOW, (k, w, h) => {
    line(k, "테이프 돌려주기!", -h * 0.14, w * 0.17, INK, FONTS.hand, w * 0.86);
    line(k, "토요일까지", h * 0.16, w * 0.17, RED, FONTS.hand, w * 0.86);
  }],
  // Snapshots are colour and light only: a sea, a street at dusk, a window.
  sea: ["#fbf7ea", (k, w, h) => snapshot(k, w, h, ["#a9cbd6", "#d8e2d4", "#3f7f94", "#28586b"])],
  dusk: ["#fbf7ea", (k, w, h) => snapshot(k, w, h, ["#33406e", "#e08a54", "#3a2b35", "#1f1a24"])],
  field: ["#fbf7ea", (k, w, h) => snapshot(k, w, h, ["#e9d9a4", "#efe7c6", "#8a9a4a", "#55692f"])],
};

function snapshot(k: Ctx, w: number, h: number, [sky, low, land, near]: string[]) {
  const W = w * 0.86, top = -h * 0.43, H = h * 0.7;
  k.save();
  k.beginPath(); k.rect(-W / 2, top, W, H); k.clip();
  const g = k.createLinearGradient(0, top, 0, top + H);
  g.addColorStop(0, sky); g.addColorStop(0.58, low); g.addColorStop(0.6, land); g.addColorStop(1, near);
  k.fillStyle = g; k.fillRect(-W / 2, top, W, H);
  k.fillStyle = "rgba(255,244,214,.85)"; k.beginPath(); k.arc(W * 0.2, top + H * 0.36, W * 0.07, 0, 7); k.fill();
  k.fillStyle = near; k.beginPath(); k.moveTo(-W / 2, top + H * 0.62); k.quadraticCurveTo(-W * 0.2, top + H * 0.42, W * 0.1, top + H * 0.62); k.fill();
  k.restore();
}

type Pin = [name: string, x: number, y: number, w: number, h: number, rot?: number];
/** Paper stuck to a stretch of wall; sizes in cm from the middle of the stretch. */
function pinned(w: number, h: number, pins: Pin[], extra?: (x: Ctx) => void) {
  const [c, x] = canvas(w * PX, h * PX);
  for (const [name, px, py, pw, ph, rot = 0] of pins) {
    const [color, draw] = POSTERS[name], W = pw * PX, H = ph * PX;
    const cx = (px + w / 2) * PX, cy = (h / 2 - py) * PX;
    cut(x, cx, cy, W, H, rot, color, (k) => draw(k, W, H), 0.008);
    tape(x, cx + Math.sin(rot) * H / 2, cy - (Math.cos(rot) * H) / 2, 4 * PX, 1.4 * PX, rot + 0.06, ph > 12 ? "#e8d9a6" : "#9fc0c9");
  }
  extra?.(x);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: toTexture(c), transparent: true, roughness: 0.92 }));
  m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------- objects
function magazines() {
  const g = new THREE.Group();
  const colors = [RED, "#e9dfc6", BLUE, YELLOW, "#e9dfc6", GREEN, INK];
  let y = 0;
  colors.forEach((c, i) => {
    const t = 0.7 + ((i * 37) % 5) * 0.14;
    const m = solid(new THREE.BoxGeometry(21, t, 28), [paper, std(c, 0.6), paper, paper, std(c, 0.6), paper], ((i * 13) % 5) * 0.25 - 0.5, y + t / 2, ((i * 7) % 4) * 0.3, g);
    m.rotation.y = (((i * 29) % 7) - 3) * 0.035;
    y += t;
  });
  const cover = printed(21, 28, (x, W, H) => {
    x.fillStyle = "#e7dcc0"; x.fillRect(0, 0, W, H);
    halftone(x, W / 2, H * 0.6, W * 0.38, BLUE, 16);
    x.save(); x.translate(W / 2, 0);
    line(x, "HOME VIDEO", H * 0.13, W * 0.24, RED, FONTS.display, W * 0.9);
    line(x, "특집 | 버려진 테이프", H * 0.25, W * 0.08, INK, FONTS.korean, W * 0.85);
    x.restore();
    burst(x, W * 0.76, H * 0.82, W * 0.13, 0.2, RED, ["창간", "4호"]);
  });
  const top = solid(new THREE.PlaneGeometry(21, 28), new THREE.MeshStandardMaterial({ map: cover, roughness: 0.5 }), 0.1, y + 0.02, 0.2, g);
  top.rotation.set(-Math.PI / 2, 0, 0.1);
  top.castShadow = false;
  return g;
}

function mug() {
  const g = new THREE.Group();
  const glaze = new THREE.MeshPhysicalMaterial({ color: "#d9cdb2", roughness: 0.3, clearcoat: 0.6, side: THREE.DoubleSide });
  solid(new THREE.LatheGeometry([[0, 0], [3.7, 0], [4, 0.4], [4, 9.3], [3.8, 9.5], [3.6, 9.2], [3.6, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 48), glaze, 0, 0, 0, g);
  const band = solid(new THREE.CylinderGeometry(4.03, 4.03, 1.3, 48, 1, true), std(RED, 0.35), 0, 6.4, 0, g);
  band.castShadow = false;
  solid(new THREE.TorusGeometry(2.5, 0.5, 12, 32, Math.PI), glaze, 4, 4.8, 0, g).rotation.z = -Math.PI / 2;
  [YELLOW, BLUE, RED, "#2a2a2c"].forEach((c, i) => {
    const a = i * 1.7, pen = new THREE.Group();
    solid(round(0.36, 15), std(c, 0.45), 0, 8.5, 0, pen);
    solid(round(0.36, 1.2, 0.05), std("#caa577", 0.8), 0, 16.6, 0, pen);
    pen.position.set(Math.cos(a) * 1.3, 0.6, Math.sin(a) * 1.3);
    pen.rotation.set(Math.sin(a) * 0.13, 0, -Math.cos(a) * 0.13);
    g.add(pen);
  });
  return g;
}

function plant() {
  const g = new THREE.Group();
  solid(new THREE.LatheGeometry([[0, 0], [4.4, 0], [5.6, 8], [6.1, 8], [6.1, 10], [5.4, 10], [5.2, 8.6], [0, 8.6]].map(([a, b]) => new THREE.Vector2(a, b)), 48), std("#b4623c", 0.9), 0, 0, 0, g);
  const leaf = new THREE.PlaneGeometry(4.6, 15, 6, 14);
  const p = leaf.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 7.5) / 15, u = p.getX(i) / 2.3;
    p.setXYZ(i, u * 2.3 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.05)), 0.8), t * 15 - t * t * 5, t * t * 9 - Math.abs(u) * 0.5);
  }
  leaf.computeVertexNormals();
  for (let i = 0; i < 17; i++) {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color("#4d7040").offsetHSL(((i * 7) % 5) * 0.008 - 0.016, 0, ((i * 11) % 6) * 0.012 - 0.03), roughness: 0.5, side: THREE.DoubleSide });
    const l = solid(leaf, m, 0, 8.4, 0, g);
    l.rotation.set(((i * 5) % 7) * 0.09 - 0.35, i * 2.4, 0, "YXZ");
    l.scale.setScalar(0.65 + ((i * 3) % 6) * 0.09);
  }
  return g;
}

const TITLES = ["한강 97", "운동회", "旅行", "NO.12", "여름", "春節", "제주", "TV 녹화", "結婚式", "MIX", "생일", "花火", "졸업", "街角"];
function vhs(i: number) {
  const base = ["#1c1c1e", "#262427", "#1c1c1e", "#d8ccb0", "#1c1c1e", "#7c2a20", "#22304f"][i % 7];
  const spine = printed(2.6, 18.8, (x, W, H) => {
    x.fillStyle = base; x.fillRect(0, 0, W, H);
    x.fillStyle = "#efe6cf"; x.fillRect(W * 0.12, H * 0.14, W * 0.76, H * 0.6);
    x.fillStyle = [RED, BLUE, YELLOW, GREEN][i % 4]; x.fillRect(W * 0.12, H * 0.14, W * 0.76, H * 0.07);
    x.translate(W / 2, H * 0.48); x.rotate(Math.PI / 2);
    line(x, TITLES[i % TITLES.length], 0, W * 0.72, "#26356b", i % 3 ? FONTS.hand : FONTS.japanese, H * 0.48);
  });
  const m = std(base, 0.5);
  return new THREE.Mesh(new THREE.BoxGeometry(2.6, 18.8, 10.4), [m, m, m, m, new THREE.MeshStandardMaterial({ map: spine, roughness: 0.55 }), m]);
}
function vhsRow(n: number, from = 0) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const t = vhs(from + i);
    t.position.set(i * 2.68, 9.4, ((i * 17) % 5) * 0.12);
    if (i === n - 1) { t.rotation.z = 0.2; t.position.x += 2; t.position.y = 9.5; }
    t.castShadow = t.receiveShadow = true;
    g.add(t);
  }
  return g;
}
function vhsStack(n: number, from = 0) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const t = vhs(from + i);
    t.rotation.set(0, 0, Math.PI / 2);
    const turn = new THREE.Group();
    turn.add(t);
    turn.position.y = 1.3 + i * 2.62;
    turn.rotation.y = (((i * 23) % 7) - 3) * 0.05;
    t.castShadow = t.receiveShadow = true;
    g.add(turn);
  }
  return g;
}

function television() {
  const g = new THREE.Group();
  // The recorder it stands on.
  solid(block(38, 8.6, 30, 0.5), std("#1b1b1c", 0.45), 0, 4.9, 0, g);
  solid(new THREE.BoxGeometry(17, 2.5, 0.3), dark, -8, 6.3, 15, g);
  const clock = printed(9, 2.4, (x, W, H) => {
    x.fillStyle = "#030807"; x.fillRect(0, 0, W, H); x.translate(W / 2, 0);
    line(x, "12:00", H * 0.54, H * 1.05, "#58f0bd", FONTS.osd, W);
  }, 40);
  solid(new THREE.PlaneGeometry(9, 2.4), new THREE.MeshBasicMaterial({ map: clock }), 11, 6.3, 15.04, g).castShadow = false;
  for (let i = 0; i < 6; i++) solid(block(2.4, 0.9, 0.5, 0.12), silver, 5 + i * 2.7, 2.8, 15, g);

  // The set: deep cabinet, tapered back, a bulging tube in a dark surround.
  const y = 9.4 + 15.5, shell = std("#57504a", 0.6);
  solid(block(37, 31, 16, 1.2), shell, 0, y, 6, g);
  const back = solid(new THREE.CylinderGeometry(12, 23, 17, 4, 1), shell, 0, y, -10, g);
  back.rotation.set(-Math.PI / 2, Math.PI / 4, 0, "XYZ");
  back.scale.z = 0.8;
  solid(block(27.5, 24, 1.2, 1), std("#141314", 0.5), -3.6, y + 1.4, 14, g);
  const tube = new THREE.PlaneGeometry(23.6, 18.6, 24, 20), p = tube.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 1.1 * (1 - (p.getX(i) / 11.8) ** 2 * 0.5 - (p.getY(i) / 9.3) ** 2 * 0.5));
  tube.computeVertexNormals();
  const picture = printed(23.6, 18.6, (x, W, H) => {
    x.fillStyle = "#1a36c8"; x.fillRect(0, 0, W, H);
    x.fillStyle = "#eef2ff"; x.font = `${H * 0.13}px ${FONTS.osd}`; x.textBaseline = "top";
    x.fillText("VIDEO 1", W * 0.08, H * 0.08); x.fillText("▶ --:--", W * 0.08, H * 0.8);
    x.fillStyle = "rgba(0,0,10,.28)"; for (let i = 0; i < H; i += 4) x.fillRect(0, i, W, 1.6);
    const v = x.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.85);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,12,.75)"); x.fillStyle = v; x.fillRect(0, 0, W, H);
  });
  const glass = new THREE.MeshPhysicalMaterial({ color: "#050506", emissive: "#ffffff", emissiveMap: picture, emissiveIntensity: 0.85, roughness: 0.12, clearcoat: 1 });
  solid(tube, glass, -3.6, y + 1.4, 14.3, g).castShadow = false;
  for (const [ky, r] of [[8.5, 1.9], [3, 1.9]]) {
    solid(round(r, 1.6), std("#201f20", 0.4), 14.2, y + ky, 14.6, g).rotation.x = Math.PI / 2;
    solid(new THREE.BoxGeometry(0.35, r * 1.7, 0.3), silver, 14.2, y + ky, 15.5, g).rotation.z = ky;
  }
  for (let i = 0; i < 9; i++) solid(new THREE.BoxGeometry(5.2, 0.35, 0.2), dark, 14.2, y - 2.5 - i * 1.1, 14.05, g);
  const badge = solid(new THREE.BoxGeometry(5, 0.8, 0.15), silver, -3.6, y - 13.2, 14.1, g);
  badge.castShadow = false;
  solid(round(2.6, 1.6, 2.1), plastic, 0, y + 16.2, 2, g);
  for (const s of [-1, 1]) {
    const rod = solid(round(0.17, 34), silver, s * 9.2, y + 30, 2, g);
    rod.rotation.z = -s * 0.56;
  }
  return g;
}

function boombox() {
  const g = new THREE.Group(), shell = std("#8f8b82", 0.42, 0.25);
  solid(block(46, 20, 11, 0.8), shell, 0, 10.4, 0, g);
  solid(block(44, 4.6, 0.6, 0.2), plastic, 0, 17.2, 5.5, g);
  const dialPlate = printed(24, 2.4, (x, W, H) => {
    x.fillStyle = "#15120d"; x.fillRect(0, 0, W, H); x.fillStyle = "#f0d9a0"; x.font = `${H * 0.42}px ${FONTS.type}`; x.textBaseline = "middle"; x.textAlign = "center";
    ["88", "92", "96", "100", "104", "108"].forEach((t, i) => x.fillText(t, W * (0.09 + i * 0.165), H * 0.34));
    for (let i = 0; i < 60; i++) x.fillRect((i / 60) * W, H * 0.72, 2, H * (i % 5 ? 0.12 : 0.24));
    x.fillStyle = RED; x.fillRect(W * 0.38, 0, 4, H);
  });
  solid(new THREE.PlaneGeometry(24, 2.4), new THREE.MeshStandardMaterial({ map: dialPlate, roughness: 0.3 }), -4, 17.2, 5.85, g).castShadow = false;
  for (const kx of [12.5, 16, 19.5]) solid(round(1.2, 1.3), silver, kx, 17.2, 6.2, g).rotation.x = Math.PI / 2;
  const mesh = printed(13, 13, (x, W, H) => {
    x.fillStyle = "#1b1b1c"; x.fillRect(0, 0, W, H); x.fillStyle = "#050505";
    for (let a = 0; a < H; a += 8) for (let b = 0; b < W; b += 8) { x.beginPath(); x.arc(b + ((a / 8) % 2) * 4, a, 2.4, 0, 7); x.fill(); }
  });
  for (const s of [-1, 1]) {
    solid(new THREE.CircleGeometry(6.2, 64), new THREE.MeshStandardMaterial({ map: mesh, roughness: 0.6 }), s * 15, 7.8, 5.54, g).castShadow = false;
    solid(new THREE.TorusGeometry(6.3, 0.45, 14, 72), silver, s * 15, 7.8, 5.5, g);
    solid(new THREE.SphereGeometry(2, 32, 16, 0, 7, 0, 1), dark, s * 15, 7.8, 4.5, g).rotation.x = Math.PI / 2;
  }
  solid(block(12.6, 8.4, 0.8, 0.3), plastic, 0, 7.4, 5.5, g);
  solid(new THREE.PlaneGeometry(9.6, 5), new THREE.MeshPhysicalMaterial({ color: "#16130f", roughness: 0.1, clearcoat: 1 }), 0, 8, 5.92, g).castShadow = false;
  for (const s of [-1, 1]) solid(new THREE.RingGeometry(0.35, 0.85, 32), std("#ddd6c4"), s * 2, 8, 5.94, g).castShadow = false;
  for (let i = 0; i < 6; i++) solid(block(1.75, 0.8, 1.6, 0.12), i ? silver : std(RED, 0.4), (i - 2.5) * 2, 2.5, 5.8, g);
  for (const s of [-1, 1]) solid(block(1.2, 7, 2, 0.3), plastic, s * 20, 22.5, 0, g);
  solid(block(41, 1.5, 2.2, 0.5), plastic, 0, 26, 0, g);
  return g;
}

/** Sashes, sill and a bright, blown-out garden behind the glass. */
function windowFrame() {
  const g = new THREE.Group(), wood = std("#d9cbab", 0.7), W = 50, H = 52;
  const outside = printed(W, H, (x, w, h) => {
    const s = x.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, "#fff6dc"); s.addColorStop(0.7, "#ffeec4"); s.addColorStop(1, "#e4d9a4");
    x.fillStyle = s; x.fillRect(0, 0, w, h);
    x.filter = "blur(14px)";
    for (let i = 0; i < 120; i++) {
      x.fillStyle = `rgba(${120 + (i % 5) * 14},${140 + (i % 7) * 8},80,.34)`;
      x.beginPath(); x.ellipse(((i * 97) % 100) / 100 * w, h * (0.55 + ((i * 41) % 50) / 100), 34, 18, i, 0, 7); x.fill();
    }
    x.filter = "none";
  }, 14);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: outside, color: new THREE.Color(1.15, 1.1, 1) }));
  glow.position.z = 0.1;
  g.add(glow);
  const bar = (w: number, h: number, d: number, x: number, y: number) => { const b = solid(block(w, h, d, 0.25), wood, x, y, d / 2, g); b.castShadow = false; };
  for (const s of [-1, 1]) { bar(3.4, H + 6, 3, s * (W / 2 + 0.6), 0); bar(W + 4, 3.4, 3, 0, s * (H / 2 + 0.6)); }
  bar(3, H, 2.6, 0, 0);
  for (const y of [-H / 6, H / 6]) bar(W, 1.5, 1.8, 0, y);
  bar(W + 12, 1.8, 7.5, 0, -H / 2 - 2.4);
  // Thin curtains pushed to each side.
  const cloth = new THREE.MeshStandardMaterial({ color: "#efe3c6", roughness: 1, side: THREE.DoubleSide, emissive: "#c9ab74", emissiveIntensity: 0.22 });
  for (const s of [-1, 1]) {
    const c = new THREE.PlaneGeometry(13, H + 13, 90, 1), p = c.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.9 + s) * 0.75 + Math.sin(p.getX(i) * 1.3) * 0.5);
    c.computeVertexNormals();
    const m = solid(c, cloth, s * (W / 2 + 3), 1, 5.4, g);
    m.castShadow = false;
  }
  const rod = solid(round(0.55, W + 26), std("#6b4a30", 0.5), 0, H / 2 + 7.8, 5.4, g);
  rod.rotation.z = Math.PI / 2;
  rod.castShadow = false;
  return g;
}

// ---------------------------------------------------------------------- room
export class Room {
  readonly group = new THREE.Group();
  private sides: { things: THREE.Group; away: (c: THREE.Vector3) => boolean }[] = [];

  constructor(floor: number) {
    const paint = printed(40, 40, (x, W, H) => {
      x.fillStyle = "#eadfc4"; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 60; i++) {
        const px = (i * 389) % W, py = (i * 577) % H, r = 90 + (i * 31) % 160, g = x.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, i % 2 ? "rgba(160,130,85,.045)" : "rgba(255,250,232,.07)"); g.addColorStop(1, "rgba(200,180,140,0)");
        x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
      }
    });
    const wall = (length: number, x: number, z: number, yaw: number) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(length, TALL), new THREE.MeshStandardMaterial({ map: paint, roughness: 0.95 }));
      m.position.y = TALL / 2;
      m.receiveShadow = true;
      g.add(m);
      g.position.set(x, floor, z);
      g.rotation.y = yaw;
      this.group.add(g);
      return g;
    };
    const depth = FRONT - BACK, middle = (FRONT + BACK) / 2, width = RIGHT - LEFT, centre = (LEFT + RIGHT) / 2;
    const left = wall(depth, LEFT, middle, Math.PI / 2), right = wall(depth, RIGHT, middle, -Math.PI / 2), front = wall(width, centre, FRONT, Math.PI);
    const stick = (parent: THREE.Object3D, m: THREE.Mesh, x: number, y: number, z = 0.15) => { m.position.set(x, y, z); parent.add(m); };

    // Bare wall either side of the magazine cover.
    stick(this.group, pinned(25, 46, [["tape", 0, 9, 18, 25, -0.04], ["sea", -5, -12, 9, 10.5, 0.08], ["note", 6, -11, 9, 9, -0.07]]), -46.5, floor + 25, BACK + 0.2);
    stick(this.group, pinned(18, 46, [["night", 0, 8, 15, 21, 0.03], ["dusk", 0, -11, 9, 10.5, -0.06]]), 54.5, floor + 25, BACK + 0.2);

    const win = windowFrame();
    win.position.set(12, 39, 0.2);
    left.add(win);
    stick(left, pinned(24, 46, [["green", 0, 6, 17, 24, 0.03], ["field", -4, -15, 9, 10.5, -0.08]]), 46, 25);
    stick(left, pinned(24, 46, [["calendar", 0, 5, 16, 19, -0.02], ["note", 4, -12, 8, 8, 0.09]]), -35, 25);

    stick(right, pinned(108, 50, [
      ["summer", -38, 8, 20, 28, -0.03], ["night", -14, 11, 17, 24, 0.03], ["sea", 1, 16, 9, 10.5, -0.07], ["dusk", 12, 13, 9, 10.5, 0.05], ["field", 4, 2, 9, 10.5, 0.1],
      ["tape", 28, 9, 19, 27, 0.02], ["note", 44, 14, 9, 9, -0.09], ["calendar", 45, -1, 14, 17, 0.03],
    ], (x) => burst(x, 17 * PX * 4, 25 * PX, 4.4 * PX, 0.2, RED, ["조회수", "22회"])), 0, 28);

    stick(front, pinned(118, 54, [
      ["green", -44, 10, 19, 27, 0.03], ["calendar", -24, 14, 15, 18, -0.03], ["sea", -26, -3, 9, 10.5, 0.07],
      ["night", 27, 11, 19, 27, -0.03], ["summer", 48, 9, 18, 25, 0.04], ["dusk", 36, -9, 9, 10.5, 0.09],
    ]), 0, 30);

    const along = (away: (c: THREE.Vector3) => boolean) => {
      const things = new THREE.Group();
      this.group.add(things);
      this.sides.push({ things, away });
      return (o: THREE.Object3D, x: number, z: number, yaw: number) => { o.position.set(x, floor, z); o.rotation.y = yaw; things.add(o); };
    };
    // Low things only by the window: they throw long shadows across the desk.
    const byWindow = along((c) => c.x > -26);
    byWindow(magazines(), -42, -7, 1.25);
    byWindow(mug(), -40, 17, 0.6);
    byWindow(plant(), -50, 38, 0);
    byWindow(vhsStack(3, 4), -46, 57, 1.4);

    const byRight = along((c) => c.x < 28);
    byRight(boombox(), 52, 16, -Math.PI / 2 - 0.08);
    byRight(vhsStack(5, 1), 50, -12, -1.35);
    byRight(vhsRow(8, 3), 53, 48, -Math.PI / 2);

    const byFront = along((c) => c.z < 30);
    byFront(television(), -2, 69, Math.PI - 0.1);
    byFront(vhsRow(11), 52, 74, Math.PI);
    byFront(vhsStack(6, 6), -32, 72, Math.PI + 0.25);
    byFront(magazines(), -49, 66, Math.PI - 0.3);
  }

  update(camera: THREE.Vector3) {
    for (const s of this.sides) s.things.visible = s.away(camera);
  }
}
