import * as THREE from "three";

/** Everything printed or cut from paper is drawn here on canvases. */
type Ctx = CanvasRenderingContext2D;

export const FONTS = {
  display: '"Anton","Black Han Sans","Dela Gothic One",sans-serif',
  korean: '"Black Han Sans","Dela Gothic One",sans-serif',
  japanese: '"Dela Gothic One","Black Han Sans",sans-serif',
  type: '"Special Elite",monospace',
  hand: '"Nanum Pen Script",cursive',
  osd: '"VT323",monospace',
};
export const INK = "#1d1b1a", RED = "#d6361f", BLUE = "#1f4fa3", YELLOW = "#f2b62b", CREAM = "#efe5cd", GREEN = "#2f7a55";

export async function loadFonts() {
  const samples: [string, string][] = [
    ["Anton", "UNSEEN"], ["Special Elite", "Unseen"], ["VT323", "PLAY"],
    ["Nanum Pen Script", "눌러보세요 테이프"], ["Black Han Sans", "아무도 안 본 비디오 한국 홈"],
    ["Dela Gothic One", "誰も見ていないビデオ日本香港台湾の街角号"],
  ];
  await Promise.allSettled(samples.map(([f, t]) => document.fonts.load(`40px "${f}"`, t)));
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const jitter = (n: number) => (rand() - 0.5) * 2 * n;

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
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

/** One loose piece of paper: its cut outline and its print, in canvas pixels from its middle. */
export interface Scrap { kind: "paper" | "tape"; pts: [number, number][]; print: HTMLCanvasElement; x: number; y: number; rot: number }
/** While this is set, pieces are handed over one by one instead of being printed on the page. */
let loose: Scrap[] | null = null;
function lift(kind: Scrap["kind"], pts: [number, number][], x: number, y: number, rot: number, color: string, draw: (k: Ctx) => void) {
  const w = Math.ceil(Math.max(...pts.map((p) => Math.abs(p[0])))) * 2 + 8, h = Math.ceil(Math.max(...pts.map((p) => Math.abs(p[1])))) * 2 + 8;
  const [print, k] = canvas(w, h);
  k.fillStyle = color;
  k.fillRect(0, 0, w, h);
  k.translate(w / 2, h / 2);
  k.save();
  draw(k);
  k.restore();
  if (kind === "paper") {
    k.beginPath();
    pts.forEach(([a, b], i) => (i ? k.lineTo(a, b) : k.moveTo(a, b)));
    k.closePath();
    k.lineWidth = 5;
    k.strokeStyle = "rgba(255,252,240,.8)";
    k.stroke();
    k.setTransform(1, 0, 0, 1, 0, 0);
    grain(k, w, h, 0.22);
  }
  loose!.push({ kind, pts, print, x, y, rot });
}

export function halftone(x: Ctx, cx: number, cy: number, r: number, color: string, gap = 14) {
  x.fillStyle = color;
  for (let a = -r; a < r; a += gap)
    for (let b = -r; b < r; b += gap) {
      const u = (a + b) * 0.7071, v = (a - b) * 0.7071;
      if (u * u + v * v > r * r) continue;
      x.beginPath();
      x.arc(cx + u, cy + v, gap * 0.62 * (0.25 + 0.75 * ((v + r) / (2 * r))), 0, 7);
      x.fill();
    }
}

/** A piece of paper cut by hand: uneven straight snips, a pale edge and a shadow. */
export function cut(x: Ctx, cx: number, cy: number, w: number, h: number, rot: number, color: string, draw?: (x: Ctx) => void, rough = 0.04) {
  const j = Math.min(w, h) * rough;
  const pts: [number, number][] = [];
  const side = (ax: number, ay: number, bx: number, by: number) => {
    const n = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push([ax + (bx - ax) * t + jitter(j), ay + (by - ay) * t + jitter(j)]);
    }
  };
  side(-w / 2, -h / 2, w / 2, -h / 2);
  side(w / 2, -h / 2, w / 2, h / 2);
  side(w / 2, h / 2, -w / 2, h / 2);
  side(-w / 2, h / 2, -w / 2, -h / 2);
  const path = () => {
    x.beginPath();
    pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    x.closePath();
  };
  if (loose) return lift("paper", pts, cx, cy, rot, color, (k) => draw?.(k));
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.shadowColor = "rgba(40,25,10,.42)";
  x.shadowBlur = 16;
  x.shadowOffsetX = 6;
  x.shadowOffsetY = 9;
  path();
  x.fillStyle = color;
  x.fill();
  x.shadowColor = "transparent";
  x.lineWidth = 5;
  x.strokeStyle = "rgba(255,252,240,.75)";
  x.stroke();
  x.clip();
  draw?.(x);
  x.restore();
}

export function tape(x: Ctx, cx: number, cy: number, w: number, h: number, rot: number, color: string) {
  if (loose) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 8; i++) pts.push([w / 2 + (i % 2 ? 6 : -3), -h / 2 + (h * i) / 8]);
    for (let i = 8; i >= 0; i--) pts.push([-w / 2 + (i % 2 ? 6 : -3), -h / 2 + (h * i) / 8]);
    return lift("tape", pts, cx, cy, rot, color, () => {});
  }
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.globalAlpha = 0.82;
  x.fillStyle = color;
  x.beginPath();
  x.moveTo(-w / 2, -h / 2);
  x.lineTo(w / 2, -h / 2);
  for (let i = 0; i <= 8; i++) x.lineTo(w / 2 + (i % 2 ? 6 : -3), -h / 2 + (h * i) / 8);
  x.lineTo(-w / 2, h / 2);
  for (let i = 8; i >= 0; i--) x.lineTo(-w / 2 + (i % 2 ? 6 : -3), -h / 2 + (h * i) / 8);
  x.fill();
  x.restore();
}

export function burst(x: Ctx, cx: number, cy: number, r: number, rot: number, color: string, lines: string[], font = FONTS.korean) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 36; i++) {
    const q = i % 2 ? r * 0.86 : r, a = (i / 36) * Math.PI * 2;
    pts.push([Math.cos(a) * q, Math.sin(a) * q]);
  }
  const words = (k: Ctx) => {
    k.fillStyle = "#fff8e6";
    k.textAlign = "center";
    k.textBaseline = "middle";
    const size = (r * 1.05) / lines.length;
    lines.forEach((l, i) => {
      k.font = `${size}px ${font}`;
      const s = Math.min(1, (r * 1.45) / k.measureText(l).width);
      k.font = `${size * s}px ${font}`;
      k.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.02);
    });
  };
  if (loose) return lift("paper", pts, cx, cy, rot, color, words);
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.shadowColor = "rgba(40,25,10,.4)";
  x.shadowBlur = 12;
  x.shadowOffsetY = 7;
  x.beginPath();
  pts.forEach(([a, b]) => x.lineTo(a, b));
  x.closePath();
  x.fillStyle = color;
  x.fill();
  x.shadowColor = "transparent";
  words(x);
  x.restore();
}

function columns(x: Ctx, left: number, top: number, w: number, lines: number, text: string, size = 21) {
  x.font = `${size}px ${FONTS.type}`;
  x.fillStyle = INK;
  x.textAlign = "left";
  x.textBaseline = "alphabetic";
  const words = text.split(" ");
  let i = 0;
  for (let l = 0; l < lines; l++) {
    let s = "";
    while (x.measureText(s + words[i % words.length]).width < w) s += words[i++ % words.length] + " ";
    x.fillText(s, left, top + l * size * 1.35);
  }
}

const COPY = "Back then nobody was performing. Someone pressed the red button, forgot about it, and left the file name alone. MVI_0123. A dog, a night market, a friend singing badly. Twenty two people have seen it. You are about to be number twenty three.";

/** The backdrop is an invented magazine cover, with the camcorder as cover star. */
export function magazineCover(clips: number): { page: THREE.CanvasTexture; scraps: Scrap[] } {
  const scraps: Scrap[] = (loose = []);
  const W = 4096, H = 2304;
  const [c, x] = canvas(W, H);
  x.fillStyle = CREAM;
  x.fillRect(0, 0, W, H);

  // Big flat colour shapes, slightly misregistered like cheap offset printing.
  x.globalAlpha = 0.95;
  halftone(x, 2070, 1180, 620, "#e2553a", 26);
  x.globalAlpha = 1;
  x.fillStyle = BLUE;
  x.fillRect(0, 0, W, 74);
  x.fillStyle = CREAM;
  x.font = `40px ${FONTS.type}`;
  x.textBaseline = "middle";
  x.textAlign = "left";
  x.fillText("MAGAZINE FOR PEOPLE WHO WATCH OTHER PEOPLE'S TAPES", 900, 40);
  x.textAlign = "right";
  x.fillText("No. 04  /  FREE", 3200, 40);

  // Masthead: one cut-out letter per scrap.
  const letters: [string, string, string, string][] = [
    ["U", RED, CREAM, FONTS.display], ["n", "#c79a63", INK, FONTS.type], ["S", INK, YELLOW, FONTS.display],
    ["e", CREAM, BLUE, FONTS.type], ["E", BLUE, CREAM, FONTS.display], ["n", YELLOW, INK, FONTS.type],
  ];
  letters.forEach(([ch, bg, fg, font], i) => {
    const w = 330 + (i % 2) * 30, h = 420 + ((i * 53) % 70);
    cut(x, 1060 + i * 395, 345 + (i % 2 ? 24 : -14), w, h, jitter(0.09), bg, (k) => {
      if (i === 3) for (let n = -h / 2; n < h / 2; n += 34) { k.fillStyle = "rgba(31,79,163,.16)"; k.fillRect(-w / 2, n, w, 5); }
      k.fillStyle = fg;
      k.textAlign = "center";
      k.textBaseline = "middle";
      k.font = `${font === FONTS.type ? 440 : 390}px ${font}`;
      k.fillText(ch, 0, font === FONTS.type ? 40 : 14);
    }, 0.05);
  });

  // Left: Korean and Japanese cover lines.
  cut(x, 900, 850, 640, 150, -0.05, INK, (k) => {
    k.fillStyle = CREAM; k.font = `96px ${FONTS.korean}`; k.textAlign = "center"; k.textBaseline = "middle";
    k.fillText("아무도 안 본", 0, 6);
  });
  cut(x, 940, 1010, 560, 180, 0.03, RED, (k) => {
    k.fillStyle = "#fff6df"; k.font = `132px ${FONTS.korean}`; k.textAlign = "center"; k.textBaseline = "middle";
    k.fillText("비디오", 0, 8);
  });
  cut(x, 860, 1220, 620, 105, -0.025, YELLOW, (k) => {
    k.fillStyle = INK; k.font = `56px ${FONTS.japanese}`; k.textAlign = "center"; k.textBaseline = "middle";
    k.fillText("誰も見ていないビデオ", 0, 2);
  });
  columns(x, 600, 1360, 560, 9, COPY);

  // Right: contents card and stickers.
  cut(x, 3190, 1130, 600, 760, 0.045, "#f8f2e0", (k) => {
    k.fillStyle = BLUE; k.fillRect(-300, -380, 600, 120);
    k.fillStyle = CREAM; k.font = `84px ${FONTS.display}`; k.textAlign = "center"; k.textBaseline = "middle";
    k.fillText("THIS MONTH'S TAPES", 0, -315, 540);
    const rows = [["JAPAN", "日本の街角"], ["KOREA", "한국 홈비디오"], ["TAIWAN / HK", "台湾・香港"], ["iPHONE", "IMG_0001"], ["HANDYCAM", "M2U00012"]];
    rows.forEach(([a, b], i) => {
      const y = -205 + i * 112;
      k.textAlign = "left"; k.fillStyle = RED; k.font = `62px ${FONTS.display}`; k.fillText(a, -260, y);
      k.textAlign = "right"; k.fillStyle = INK; k.font = `36px ${FONTS.japanese}`; k.fillText(b, 260, y + 6);
      k.fillStyle = "rgba(0,0,0,.25)"; k.fillRect(-260, y + 48, 520, 3);
    });
  }, 0.02);
  tape(x, 3010, 745, 230, 66, -0.5, "#e8d9a6");
  tape(x, 3420, 790, 210, 62, 0.55, "#9fc0c9");
  burst(x, 2790, 760, 165, 0.16, RED, [clips.toLocaleString("en-US"), "편 수록"]);
  burst(x, 1290, 1560, 150, -0.2, GREEN, ["조회수", "22회"]);

  // Outer edges, seen on wide screens.
  cut(x, 330, 620, 420, 560, -0.07, BLUE, (k) => {
    halftone(k, 0, -40, 180, YELLOW, 20);
    k.fillStyle = CREAM; k.font = `92px ${FONTS.display}`; k.textAlign = "center"; k.fillText("REC & FORGET", 0, 235, 380);
  });
  cut(x, 3800, 640, 430, 540, 0.08, YELLOW, (k) => {
    k.fillStyle = INK; k.font = `190px ${FONTS.display}`; k.textAlign = "center"; k.textBaseline = "middle";
    k.fillText("8", 0, -90); k.font = `96px ${FONTS.display}`; k.fillText("MILLIMETER", 0, 80, 370);
    k.font = `40px ${FONTS.type}`; k.fillText("small tape, big life", 0, 180, 370);
  });
  cut(x, 300, 1330, 440, 360, 0.05, "#c79a63", (k) => {
    k.fillStyle = INK; k.font = `62px ${FONTS.type}`; k.textAlign = "center";
    ["DSCF3770", "MVI_0123", "M2U00012", "IMG_0416"].forEach((s, i) => k.fillText(s, 0, -85 + i * 72));
  });
  tape(x, 300, 1140, 200, 60, -0.1, "#e9b9a8");
  columns(x, 3560, 1080, 440, 14, COPY);

  grain(x, W, H, 0.22);
  loose = null;
  return { page: toTexture(c), scraps };
}

/** Kraft-paper desk with a few scraps, seen under and in front of the camera. */
export function deskTexture() {
  const S = 2048;
  const [c, x] = canvas(S, S);
  x.fillStyle = "#e2d8c2";
  x.fillRect(0, 0, S, S);
  x.strokeStyle = "rgba(31,79,163,.22)";
  x.lineWidth = 2;
  for (let i = 0; i < S; i += 64) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, S); x.moveTo(0, i); x.lineTo(S, i); x.stroke();
  }
  grain(x, S, S, 0.25);
  return toTexture(c);
}

export type TapeStyle = { name: string; sub: string; color: string; ink: string };

/** The paper label of a cassette, handled and written on. */
export function tapeLabel(t: TapeStyle) {
  const W = 1024, H = 340;
  const [c, x] = canvas(W, H);
  x.fillStyle = "#ece3cc";
  x.fillRect(0, 0, W, H);
  x.fillStyle = t.color;
  x.fillRect(0, 0, W, 92);
  x.fillStyle = t.ink;
  x.font = `68px ${FONTS.display}`;
  x.textBaseline = "middle";
  x.fillText(t.name, 28, 49);
  x.textAlign = "right";
  x.font = `40px ${FONTS.type}`;
  x.fillText("Hi 120", W - 28, 52);
  x.textAlign = "left";
  x.fillStyle = "rgba(60,70,110,.3)";
  for (const y of [186, 274]) x.fillRect(28, y, W - 56, 2);
  x.fillStyle = "#27356a";
  x.font = `128px ${FONTS.hand}`;
  x.fillText(t.sub, 34, 200, W - 80);
  // Thumbed corners and yellowed edges.
  for (const [px, py, r, a] of [[0, H, 260, 0.2], [W, H, 330, 0.24], [W, 0, 200, 0.12], [W * 0.45, H, 180, 0.08]]) {
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(108,78,38,${a})`);
    g.addColorStop(1, "rgba(108,78,38,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  x.lineWidth = 5;
  x.strokeStyle = "rgba(120,95,60,.35)";
  x.strokeRect(0, 0, W, H);
  grain(x, W, H, 0.22);
  return toTexture(c);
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

/** Silk-screened lettering on the camera body. */
export function print(w: number, h: number, draw: (x: Ctx, w: number, h: number) => void, options: { glow?: boolean } = {}) {
  const k = 160;
  const [c, x] = canvas(Math.ceil(w * k), Math.ceil(h * k));
  x.scale(k, k);
  x.textAlign = "center";
  x.textBaseline = "middle";
  draw(x, w, h);
  const map = toTexture(c);
  const common = { map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    options.glow ? new THREE.MeshBasicMaterial(common) : new THREE.MeshStandardMaterial({ ...common, roughness: 0.55 }),
  );
  mesh.receiveShadow = !options.glow;
  return mesh;
}
