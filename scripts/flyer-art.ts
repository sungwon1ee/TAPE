/**
 * Photographs the camcorder for the introduction, so newcomers get a finished picture and not a wait for the engine.
 * `node scripts/loading-art.mjs flyer` runs it and saves the result in src/loading/.
 */
import * as THREE from "three";
import { canvas, grain } from "../src/art";
import type { Camcorder } from "../src/camcorder";
import { cracks, develop, frame, photocopy } from "../src/poster";

type P = [number, number];

/** A fairground ride for the photocopy, and on the LCD a baby walking by herself, the one who also walks along the poster. */
const BEHIND = ["4XYeZvk7S7w", "sddefault"] as const, ON_LCD = ["S1xaMPlMt54", "sd1"] as const;
const CROP = [70, 62, 453, 340] as const;

let seed = 97;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** The camcorder itself, photographed against nothing, with `picture` on its panel. */
function shoot(renderer: THREE.WebGLRenderer, cam: Camcorder, environment: THREE.Texture | null, picture: HTMLImageElement) {
  const w = 1200, h = 1000, set = new THREE.Scene(), home = cam.group.parent!, angle = cam.lcd.rotation.y, dial = cam.dial.rotation.z, lamp = cam.powerLamp.emissiveIntensity;
  set.environment = environment;
  set.environmentIntensity = 1.5;
  const flash = new THREE.DirectionalLight("#fff6e4", 4);
  flash.position.set(-6, 14, 20);
  const material = cam.screen.material, hidden = [cam.hole, ...cam.screen.children].filter((o) => o.visible), seen = cam.screen.visible;
  const [lcd, k] = canvas(640, 480), map = new THREE.CanvasTexture(lcd);
  k.imageSmoothingQuality = "high";
  k.drawImage(picture, ...CROP, 0, 0, 640, 480);
  develop(k, 1, 1, 0.8);
  map.colorSpace = THREE.SRGBColorSpace;
  cam.screen.material = new THREE.MeshBasicMaterial({ map }) as unknown as typeof material;
  hidden.forEach((o) => (o.visible = false));
  cam.screen.visible = true;
  cam.lcd.rotation.y = -1.45;
  // Switched on and playing.
  cam.dial.rotation.z = THREE.MathUtils.degToRad(40);
  cam.powerLamp.emissiveIntensity = 3;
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
  cam.dial.rotation.z = dial;
  cam.powerLamp.emissiveIntensity = lamp;
  cam.screen.material = material;
  cam.screen.visible = seen;
  hidden.forEach((o) => (o.visible = true));
  target.dispose();
  map.dispose();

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
function cutOut(photo: HTMLCanvasElement) {
  const w = photo.width, h = photo.height, [out, x] = canvas(w, h);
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
  return out;
}

/** The two pictures of the introduction: a photocopied frame of one clip, and the camcorder pasted over its edge. Needs the site open, for its camcorder. */
export async function flyer() {
  const { renderer, cam } = (window as unknown as { unseen: { renderer: THREE.WebGLRenderer; cam: Camcorder } }).unseen;
  const [behind, baby] = await Promise.all([frame(...BEHIND), frame(...ON_LCD)]);
  if (!behind || !baby) throw new Error("YouTube did not send the frames");
  const cut = cutOut(shoot(renderer, cam, (cam.group.parent as THREE.Scene).environment, baby));
  const w = 1000, h = 620, [page, x] = canvas(w, h);
  x.fillStyle = "#6f6e6b";
  x.fillRect(0, 0, w, h);
  x.drawImage(photocopy(behind, [30, 62, 574, 356], w, h), 0, 0, w, h);
  cracks(x, w, h, 2, 1);
  grain(x, w, h, 0.22);
  return { "flyer-page": page.toDataURL(), "flyer-cut": cut.toDataURL() };
}
