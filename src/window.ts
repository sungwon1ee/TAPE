import * as THREE from "three";
import { canvas } from "./art";

/**
 * The window that glass in this room reflects: overcast sky above blurred trees,
 * behind a sheer curtain, so a highlight has something in it instead of being a
 * white rectangle. It only exists while a reflection is being photographed.
 */
let pane: THREE.CanvasTexture | undefined;
export function daylight(power: number) {
  const map = pane ??= windowTexture();
  return new THREE.Mesh(new THREE.PlaneGeometry(27, 37), new THREE.MeshBasicMaterial({ map, color: new THREE.Color(power, power, power), side: THREE.DoubleSide }));
}

function windowTexture() {
  const W = 540, H = 740;
  const [c, x] = canvas(W, H);
  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#fffaf0"); sky.addColorStop(0.5, "#f1e6d2"); sky.addColorStop(0.72, "#a89f86"); sky.addColorStop(1, "#6d6a55");
  x.fillStyle = sky;
  x.fillRect(0, 0, W, H);
  x.filter = "blur(13px)";
  for (let i = 0; i < 70; i++) {
    const px = Math.random() * W, low = Math.random();
    x.fillStyle = `rgba(62,66,44,${0.1 + low * 0.24})`;
    x.beginPath(); x.ellipse(px, H * (0.56 + low * 0.44), 18 + Math.random() * 46, 14 + Math.random() * 34, 0, 0, 7); x.fill();
  }
  // Folds of the curtain, drawn to one side.
  x.filter = "blur(5px)";
  for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? "rgba(255,244,222,.34)" : "rgba(92,78,58,.32)"; x.fillRect(W * 0.7 + i * 11 + Math.random() * 6, 0, 8 + Math.random() * 7, H); }
  x.filter = "blur(1.5px)";
  x.strokeStyle = "#1d1812";
  x.lineWidth = 26; x.strokeRect(0, 0, W, H);
  x.lineWidth = 15;
  x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.moveTo(0, H * 0.42); x.lineTo(W, H * 0.42); x.stroke();
  x.filter = "none";
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/**
 * A cube photograph of the room from one point, leaving out whatever is in `hide`.
 * Lamps are turned down instead of hidden: one lamp fewer, and every material in
 * the room has to be compiled again, which held a phone up for seconds.
 */
export class Surroundings {
  private target: THREE.WebGLCubeRenderTarget;
  private eye: THREE.CubeCamera;
  constructor(readonly window: THREE.Mesh, size = 512) {
    this.target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.eye = new THREE.CubeCamera(0.5, 300, this.target);
  }
  get texture() { return this.target.texture; }

  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, hide: THREE.Object3D[]) {
    const shown = hide.map((o) => (o instanceof THREE.Light ? o.intensity : o.visible)), auto = renderer.shadowMap.autoUpdate;
    hide.forEach((o) => { if (o instanceof THREE.Light) o.intensity = 0; else o.visible = false; });
    renderer.shadowMap.autoUpdate = false; // last frame's shadows will do for all six sides
    scene.add(this.window);
    this.window.updateMatrixWorld();
    this.eye.position.copy(at);
    this.eye.updateMatrixWorld(true);
    this.eye.update(renderer, scene);
    scene.remove(this.window);
    renderer.shadowMap.autoUpdate = auto;
    hide.forEach((o, i) => { if (o instanceof THREE.Light) o.intensity = shown[i] as number; else o.visible = shown[i] as boolean; });
  }
}
