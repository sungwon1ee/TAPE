import * as THREE from "three";

/** Everything printed or cut from paper is drawn here on canvases. */
type Ctx = CanvasRenderingContext2D;

export const FONTS = {
  display: '"Anton",sans-serif',
  type: '"Special Elite",monospace',
  /** Ballpoint on the tape labels. */
  pen: '"Caveat",cursive',
};
export const INK = "#161514", PAPER = "#f3eee2";

export async function loadFonts() {
  const samples: [string, string][] = [
    ["Anton", "TAPE"], ["Special Elite", "Tape"],
    ["Caveat", "0123456789"],
  ];
  await Promise.allSettled(samples.map(([f, t]) => document.fonts.load(`40px "${f}"`, t)));
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const jitter = (n: number) => (rand() - 0.5) * 2 * n;

/** `read`: its pixels will be read back, which is slow from a canvas kept on the graphics chip. */
export function canvas(w: number, h: number, read = false): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: read })!];
}

export function toTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Fine speckle, for paper fibres and the grain of moulded plastic. */
export function noiseCanvas(size: number, low: number, high: number, alpha = 255) {
  const [c, x] = canvas(size, size);
  const img = x.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = low + rand() * (high - low);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = alpha;
  }
  x.putImageData(img, 0, 0);
  return c;
}

/** Years of handling: fine scratches and thumb smears, as a roughness map. */
export function wearCanvas() {
  const [c, x] = canvas(1024, 1024);
  x.fillStyle = "#b8b8b8";
  x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 46; i++) {
    const px = rand() * 1024, py = rand() * 1024, r = 40 + rand() * 150;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    const v = rand() > 0.5 ? 255 : 105;
    g.addColorStop(0, `rgba(${v},${v},${v},.34)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    x.fillStyle = g;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  for (let i = 0; i < 260; i++) {
    const px = rand() * 1024, py = rand() * 1024, a = rand() * 6.3, l = 8 + rand() ** 3 * 220;
    x.strokeStyle = `rgba(${rand() > 0.3 ? "255,255,255" : "60,60,60"},${0.15 + rand() * 0.45})`;
    x.lineWidth = 0.5 + rand() * 0.9;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + rand() * 9, py + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  return c;
}

export function grain(x: Ctx, w: number, h: number, strength = 0.12) {
  x.save();
  x.globalCompositeOperation = "multiply";
  x.globalAlpha = strength;
  x.fillStyle = x.createPattern(noiseCanvas(256, 90, 255), "repeat")!;
  x.fillRect(0, 0, w, h);
  x.restore();
}

/** A small tile of paper: fibres and specks, close to white, to be multiplied over flat colour. */
export function paperTile() {
  let seed = 97;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const S = 256, [c, x] = canvas(S, S), d = x.createImageData(S, S);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 255 - rand() ** 2 * 20; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0);
  for (let i = 0; i < 90; i++) {
    const px = rand() * S, py = rand() * S, a = rand() * 6.3, l = 5 + rand() * 14;
    x.strokeStyle = rand() > 0.4 ? "rgba(90,75,45,.12)" : "rgba(255,255,255,.6)";
    x.lineWidth = 0.7;
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + rand() * 4, py + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  return `url(${c.toDataURL()})`;
}

/** What a tired photocopier does to solid ink: pinholes, scratches and pale streaks. Cuts into whatever is on the canvas. */
export function toner(x: Ctx, w: number, h: number, amount = 1) {
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = "destination-out";
  for (let i = 0; i < (w * h * amount) / 1500; i++) {
    const r = 0.5 + rand() ** 9 * 6;
    x.globalAlpha = 0.35 + rand() * 0.6;
    x.fillRect(rand() * w, rand() * h, r * (0.6 + rand()), r * (0.6 + rand()));
  }
  for (let i = 0; i < 60 * amount; i++) {
    x.globalAlpha = 0.05 + rand() * 0.16;
    x.fillRect(rand() * w, 0, 0.8 + rand() * 2.4, h);
  }
  x.lineCap = "round";
  for (let i = 0; i < 42 * amount; i++) {
    const px = rand() * w, py = rand() * h, a = rand() * 6.3, l = 20 + rand() ** 3 * w * 0.12;
    x.globalAlpha = 0.25 + rand() * 0.5;
    x.lineWidth = 0.6 + rand() * 1.4;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + jitter(10), py + Math.sin(a) * l * 0.5 + jitter(10), px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  x.restore();
}

/** Bars of uneven weight; the same text always gives the same code. */
export function barcode(x: Ctx, text: string, left: number, top: number, w: number, h: number) {
  const bits = [...text].flatMap((ch) => [1, 2, 4, 8, 16, 32].map((b) => 1 + ((ch.charCodeAt(0) & b) > 0 ? 1.6 : 0)));
  const unit = w / bits.reduce((a, b) => a + b, 0);
  let at = left;
  bits.forEach((b, i) => { if (i % 2 === 0) x.fillRect(at, top, b * unit, h); at += b * unit; });
}

/** Height maps, light is high: pressed paper with slight cockling, and rolled wall paint. */
export function reliefTexture(kind: "paper" | "paint") {
  const S = 1024;
  const [c, x] = canvas(S, S);
  x.fillStyle = "#808080";
  x.fillRect(0, 0, S, S);
  const cloud = (cells: number, alpha: number) => {
    const n = noiseCanvas(cells, 0, 255), [w, k] = canvas(cells * 2, cells * 2);
    for (const a of [0, 1]) for (const b of [0, 1]) k.drawImage(n, a * cells, b * cells);
    x.globalAlpha = alpha;
    x.imageSmoothingQuality = "high";
    x.drawImage(w, 0, 0, cells, cells, 0, 0, S, S); // wraps closely enough at these sizes
  };
  if (kind === "paper") {
    cloud(9, 0.3); cloud(150, 0.12); cloud(512, 0.2);
    x.globalAlpha = 0.16;
    for (let i = 0; i < 2600; i++) {
      const px = rand() * S, py = rand() * S, a = rand() * 6.3, l = 6 + rand() * 20;
      x.strokeStyle = rand() > 0.5 ? "#fff" : "#000";
      x.lineWidth = 0.8;
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + jitter(4), py + Math.sin(a) * l * 0.5 + jitter(4), px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
  } else { cloud(7, 0.04); cloud(180, 0.3); cloud(400, 0.26); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

let rub = 23;
/** Printing that fingers have passed over for years: pinholes, nicks and a few scratches through the ink. */
function chafe(x: Ctx, w: number, h: number) {
  const r = () => (rub = (rub * 16807) % 2147483647) / 2147483647;
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = "destination-out";
  x.lineCap = "round";
  for (let i = 0; i < (w * h) / 2600; i++) { x.globalAlpha = 0.25 + r() * 0.6; const s = 0.6 + r() ** 8 * 3; x.fillRect(r() * w, r() * h, s, s * (0.5 + r())); }
  for (let i = 0; i < (w * h) / 32000; i++) {
    const px = r() * w, py = r() * h, a = r() * 6.3, l = 8 + r() ** 2 * 70;
    x.globalAlpha = 0.3 + r() * 0.5; x.lineWidth = 0.7 + r() * 1.3;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  x.restore();
}

/** Silk-screened lettering on the camera body. */
export function print(w: number, h: number, draw: (x: Ctx, w: number, h: number) => void, options: { glow?: boolean } = {}) {
  const k = 160;
  const [c, x] = canvas(Math.ceil(w * k), Math.ceil(h * k));
  x.scale(k, k);
  x.textAlign = "center";
  x.textBaseline = "middle";
  draw(x, w, h);
  if (!options.glow) chafe(x, c.width, c.height);
  const map = toTexture(c);
  const common = { map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    options.glow ? new THREE.MeshBasicMaterial(common) : new THREE.MeshStandardMaterial({ ...common, roughness: 0.55 }),
  );
  mesh.receiveShadow = !options.glow;
  return mesh;
}

export type TapeStyle = { name: string; color: string; ink: string };
