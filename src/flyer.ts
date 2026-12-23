import * as THREE from "three";
import { canvas, grain } from "./art";
import type { Camcorder } from "./camcorder";
import { cracks, develop, frame, photocopy, still } from "./poster";

type P = [number, number];

const CLIP = ["4XYeZvk7S7w", "sddefault"] as const;
if (document.querySelector<HTMLDialogElement>("#intro")?.open) void frame(...CLIP);

let seed = 97;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** A small tile of paper: fibres and specks, close to white, to be multiplied over flat colour. */
export function paperTile() {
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

/** The camcorder itself, photographed against nothing, with `picture` on its panel. */
function shoot(renderer: THREE.WebGLRenderer, cam: Camcorder, environment: THREE.Texture | null, picture: HTMLImageElement | null) {
  const w = 1200, h = 1000, set = new THREE.Scene(), home = cam.group.parent!, angle = cam.lcd.rotation.y;
  set.environment = environment;
  set.environmentIntensity = 1.5;
  const flash = new THREE.DirectionalLight("#fff6e4", 4);
  flash.position.set(-6, 14, 20);
  const material = cam.screen.material, hidden = [cam.hole, ...cam.screen.children].filter((o) => o.visible), seen = cam.screen.visible;
  let map: THREE.CanvasTexture | undefined;
  if (picture) {
    const [c, x] = canvas(640, 480), k = picture.width / 640;
    x.drawImage(picture, 90 * k, 62 * k, 470 * k, 352 * k, 0, 0, 640, 480);
    develop(x, 1, 1, 0.8);
    map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    cam.screen.material = new THREE.MeshBasicMaterial({ map }) as unknown as typeof material;
  }
  hidden.forEach((o) => (o.visible = false));
  cam.screen.visible = true;
  cam.lcd.rotation.y = -1.45;
  set.add(cam.group, flash);
  set.updateMatrixWorld(true);

  const lens = new THREE.PerspectiveCamera(21.5, w / h, 1, 200);
  lens.position.set(-17, 11, 44);
  lens.lookAt(-3.2, 0.2, 0);
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
  const clear = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(set, lens);
  const raw = new Uint16Array(w * h * 4);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, raw);
  renderer.setRenderTarget(null);
  renderer.setClearAlpha(clear);

  home.add(cam.group);
  cam.lcd.rotation.y = angle;
  cam.screen.material = material;
  cam.screen.visible = seen;
  hidden.forEach((o) => (o.visible = true));
  target.dispose();
  map?.dispose();

  const [c, x] = canvas(w, h), d = x.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const from = ((h - 1 - y) * w + i) * 4, to = (y * w + i) * 4;
    for (let k = 0; k < 3; k++) d.data[to + k] = Math.pow(Math.min(1, Math.max(0, THREE.DataUtils.fromHalfFloat(raw[from + k]))), 1 / 2.2) * 255;
    d.data[to + 3] = Math.min(1, THREE.DataUtils.fromHalfFloat(raw[from + 3])) * 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** Cut out in a hurry: straight snips that keep well clear of the subject. */
function cutOut(photo: HTMLCanvasElement, out: HTMLCanvasElement) {
  const w = (out.width = photo.width), h = (out.height = photo.height), x = out.getContext("2d")!;
  const alpha = photo.getContext("2d")!.getImageData(0, 0, w, h).data, SNIPS = 19;
  let cx = 0, cy = 0;
  const solid: P[] = [];
  for (let y = 0; y < h; y += 4) for (let i = 0; i < w; i += 4) if (alpha[(y * w + i) * 4 + 3] > 90) { solid.push([i, y]); cx += i; cy += y; }
  cx /= solid.length; cy /= solid.length;
  const far = new Float32Array(SNIPS);
  for (const [a, b] of solid) {
    const s = ((Math.atan2(b - cy, a - cx) / (Math.PI * 2) + 1) % 1) * SNIPS, r = Math.hypot(a - cx, b - cy);
    for (const k of [Math.floor(s), Math.ceil(s)]) far[k % SNIPS] = Math.max(far[k % SNIPS], r);
  }
  x.beginPath();
  far.forEach((r, i) => {
    const a = (i / SNIPS) * Math.PI * 2, d = r * 1.05 + 10 + rand() * 30;
    x.lineTo(Math.min(w - 8, Math.max(8, cx + Math.cos(a) * d)), Math.min(h - 8, Math.max(8, cy + Math.sin(a) * d)));
  });
  x.closePath();
  x.save();
  x.clip();
  x.fillStyle = "#e4dfd1";
  x.fillRect(0, 0, w, h);
  x.drawImage(photo, 0, 0);
  develop(x, 1.12, 1.25, 1);
  grain(x, w, h, 0.28);
  x.restore();
  x.lineWidth = 8;
  x.strokeStyle = "#f7f4ea";
  x.stroke();
}

/** Prints the sheet newcomers are handed: a photocopied frame of one clip, and the camcorder pasted over its edge. */
export async function flyer(page: HTMLCanvasElement, cut: HTMLCanvasElement, renderer: THREE.WebGLRenderer, cam: Camcorder, environment: THREE.Texture | null) {
  const picture = await still(...CLIP);
  const print = (img: HTMLImageElement | null) => compose(page, cut, renderer, cam, environment, img);
  print(picture);
  if (!picture) void frame(...CLIP).then((late) => { if (late) print(late); });
}

function compose(page: HTMLCanvasElement, cut: HTMLCanvasElement, renderer: THREE.WebGLRenderer, cam: Camcorder, environment: THREE.Texture | null, picture: HTMLImageElement | null) {
  cutOut(shoot(renderer, cam, environment, picture), cut);
  const w = (page.width = 1000), h = (page.height = 620), x = page.getContext("2d")!;
  x.fillStyle = "#6f6e6b";
  x.fillRect(0, 0, w, h);
  if (picture) x.drawImage(photocopy(picture, [30, 62, 574, 356], w, h), 0, 0, w, h);
  cracks(x, w, h, 2, 1);
  grain(x, w, h, 0.22);
  page.parentElement?.classList.add("printed");
}
