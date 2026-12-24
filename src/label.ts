import * as THREE from "three";
import { canvas, reliefTexture, toTexture } from "./art";
import { sheet } from "./collage";

type Point = [number, number];
let pulp: THREE.CanvasTexture | undefined;

/** Paper stock shared by the promotion sticker and the handwritten cassette labels. */
export function paperLabel(image: HTMLCanvasElement, w: number, h: number, outline: Point[],
  lift: (x: number, y: number) => number, reflectance: number, edgeOpacity = .72) {
  const thickness = 0.018;
  const geometry = sheet(outline, w, h, (x, y) => thickness + 0.002 + lift(x, y), 24, thickness);
  // Fibres and mottling follow the same physical scale across both labels.
  const fibre = (pulp ??= reliefTexture("paper")).clone();
  fibre.repeat.set(w / 5, h / 5);
  const c = image.getContext("2d")!;
  c.save();
  c.resetTransform();
  c.globalCompositeOperation = "overlay";
  c.globalAlpha = 0.45;
  const tile = image.width * 5 / w;
  for (let x = 0; x < image.width; x += tile) c.drawImage(fibre.image, x, 0, tile, tile);
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = 1;
  // A fine line of exposed paper where the die cut through the printed stock.
  c.scale(image.width / w, image.height / h);
  c.translate(w / 2, h / 2);
  c.beginPath();
  for (const [x, y] of outline) c.lineTo(x, -y);
  c.closePath();
  c.lineWidth = 0.029;
  c.strokeStyle = "#f4e0b8";
  c.globalAlpha = edgeOpacity;
  c.stroke();
  c.restore();

  const material = new THREE.MeshStandardMaterial({
    map: toTexture(image), roughness: 0.87, bumpMap: fibre, bumpScale: 0.56, side: THREE.DoubleSide,
    color: new THREE.Color().setScalar(reflectance),
  });
  const label = new THREE.Mesh(geometry, material);
  label.castShadow = label.receiveShadow = true;
  return label;
}

/** A soft contact shadow under the curled corner, below the sun shadow map's resolution. */
export function paperShadow(w: number, h: number, outline: Point[]) {
  const scale = 80, pad = 0.16;
  const [image, c] = canvas(Math.ceil((w + pad * 2) * scale), Math.ceil((h + pad * 2) * scale));
  c.translate(image.width / 2, image.height / 2);
  c.scale(scale, scale);
  c.beginPath();
  for (const [x, y] of outline) c.lineTo(x, -y);
  c.closePath();
  c.fillStyle = "#000";
  c.shadowColor = "rgba(0,0,0,.78)";
  c.shadowBlur = 4;
  c.shadowOffsetY = 2;
  c.fill();
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(image.width / scale, image.height / scale),
    new THREE.MeshBasicMaterial({ map: toTexture(image), transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  return shade;
}
