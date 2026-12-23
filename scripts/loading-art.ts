/**
 * Films the loading sheet from the site's own cassette and poster, so it is made of the same things as the room it covers.
 * `node scripts/loading-art.mjs` runs it and encodes the result into src/loading/ and public/loading/.
 */
import * as THREE from "three";
import { canvas, grain, loadFonts, toner as wear } from "../src/art";
import { makeCassette } from "../src/cassette";
import { TAPES } from "../src/library";
import { cracks, photocopy, title } from "../src/poster";
import { softShadows, SUN_RANGE } from "../src/shadow";
import { roomScene } from "../src/sun";

export const FRAMES = 150;

/** The first tape hanging in the light with its reels turning, one loop of FRAMES pictures. Its shadow is the only thing behind it. */
export function* film(width = 960, height = 800) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width * 2, height * 2, false);
  renderer.setClearAlpha(0);
  softShadows(renderer);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(roomScene(), 0.02).texture;
  scene.environmentIntensity = 0.95;
  // The room's own sun, at the distance its soft shadows are written for.
  const sun = new THREE.SpotLight("#fff6ea", 5, 0, 0.42, 0.25, 0);
  sun.position.set(-46, 62, 104);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, SUN_RANGE);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.5, color: "#120c08" }));
  wall.position.z = -4;
  wall.receiveShadow = true;
  const tape = makeCassette(TAPES[0], 0), held = new THREE.Group();
  held.add(tape);
  scene.add(sun, sun.target, wall, held);
  const hubs = tape.children.filter((o) => o instanceof THREE.Mesh && o.position.z === 0.3 && o.geometry.type === "ExtrudeGeometry");
  const lens = new THREE.PerspectiveCamera(24, width / height, 1, 200);
  lens.position.set(0.6, -1.05, 27);
  lens.lookAt(0.6, -1.05, 0);
  const [c, x] = canvas(width, height);
  x.imageSmoothingQuality = "high";
  for (let i = 0; i < FRAMES; i++) {
    const t = (i / FRAMES) * Math.PI * 2;
    held.rotation.set(-0.3 + Math.cos(t) * 0.13, Math.sin(t) * 0.46, 0.07 + Math.sin(t + 0.5) * 0.03);
    held.position.y = Math.sin(t * 2) * 0.09;
    // A hub looks the same every sixth of a turn. The emptier reel has to turn faster.
    hubs.forEach((hub, k) => (hub.rotation.z = (-i / FRAMES) * (Math.PI / 3) * (k ? 14 : 9)));
    renderer.render(scene, lens);
    x.clearRect(0, 0, width, height);
    x.drawImage(renderer.domElement, 0, 0, width, height);
    yield c.toDataURL();
  }
}

/** Grass, near enough: only its photocopy is ever seen. */
function toner(w: number, h: number) {
  const [g, x] = canvas(356, Math.round((356 * h) / w));
  x.fillStyle = "#777";
  x.fillRect(0, 0, g.width, g.height);
  const blades = (n: number, long: number, wide: number, ink: number) => {
    for (let i = 0; i < n; i++) {
      const px = Math.random() * g.width, py = Math.random() * g.height, l = long * (0.3 + Math.random() ** 2), a = -1.57 + (Math.random() - 0.5) * 2.4;
      x.strokeStyle = Math.random() > 0.5 ? `rgba(255,255,255,${ink})` : `rgba(0,0,0,${ink})`;
      x.lineWidth = wide * (0.3 + Math.random());
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.3 + 2, py + Math.sin(a) * l * 0.7, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
  };
  // Clumps first, then the blades that break them up.
  blades(700, 46, 26, 0.12);
  blades(2600, 20, 4, 0.16);
  blades(15000, 9, 0.9, 0.34);
  const [c, y] = canvas(w, h);
  y.fillStyle = "#6a6966";
  y.fillRect(0, 0, w, h);
  y.globalAlpha = 0.72; // a tired drum, so the title keeps the page to itself
  y.drawImage(photocopy(g as unknown as HTMLImageElement, [0, 0, g.width, g.height], w, h), 0, 0, w, h);
  y.globalAlpha = 1;
  cracks(y, w, h, 3, 2);
  grain(y, w, h, 0.12);
  return c.toDataURL();
}

/** The poster's hand-drawn title as an SVG path, with every point that adds nothing left out. */
function outline(w: number, h: number) {
  const runs: [number, number][][] = [];
  title({ beginPath() {}, closePath() {}, fill() {}, moveTo: (a: number, b: number) => runs.push([[a, b]]), lineTo: (a: number, b: number) => runs.at(-1)!.push([a, b]) } as unknown as CanvasRenderingContext2D, 0, 0, w, h);
  const thin = (p: [number, number][]): [number, number][] => {
    const [a, b] = [p[0], p.at(-1)!], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let far = 0, at = 0;
    p.forEach((q, i) => { const d = Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / l; if (d > far) { far = d; at = i; } });
    return far < 0.35 ? [a, b] : [...thin(p.slice(0, at + 1)).slice(0, -1), ...thin(p.slice(at))];
  };
  return runs.map((r) => {
    const half = r.length >> 1;
    return `M${[...thin(r.slice(0, half + 1)).slice(0, -1), ...thin(r.slice(half))].map((q) => q.map((v) => +v.toFixed(1)).join(" ")).join("L")}Z`;
  }).join("");
}

/** What years on a wall did to the ink: marks in the colour of the page, to lie over the yellow. */
function scuffs(w: number, h: number) {
  const [ink, x] = canvas(w, h), [c, y] = canvas(w, h);
  x.fillRect(0, 0, w, h);
  wear(x, w, h, 0.4);
  y.fillStyle = "#6f6e6b";
  y.fillRect(0, 0, w, h);
  y.globalCompositeOperation = "destination-out";
  y.drawImage(ink, 0, 0);
  return c.toDataURL();
}

export async function sheet() {
  await loadFonts();
  return { toner: toner(1600, 1000), scuffs: scuffs(1600, 1000), title: outline(1000, 348) };
}
