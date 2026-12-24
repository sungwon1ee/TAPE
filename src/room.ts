import * as THREE from "three";
import { mobile } from "./rendering";
import wallColor from "./materials/wall-color.webp";
import wallNormal from "./materials/wall-normal.webp";
import wallRough from "./materials/wall-rough.webp";
import oakColor from "./materials/oak-color.webp";
import oakNormal from "./materials/oak-normal.webp";
import oakRough from "./materials/oak-rough.webp";
import oakMobileColor from "./materials/oak-mobile-color.webp";
import oakMobileNormal from "./materials/oak-mobile-normal.webp";
import oakMobileRough from "./materials/oak-mobile-rough.webp";

/** Extent of the room in cm. Walls face inwards only, so the camera can stand behind one. */
export const ROOM = new THREE.Box3(new THREE.Vector3(-60, -3.96, -30.2), new THREE.Vector3(64, 106, 88));

/** Bare painted walls on the three sides that the magazine cover does not fill. */
export function bareWalls(paint: THREE.Material) {
  const size = ROOM.getSize(new THREE.Vector3()), mid = ROOM.getCenter(new THREE.Vector3());
  const group = new THREE.Group();
  const wall = (length: number, px: number, pz: number, yaw: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(length, size.y), paint);
    m.position.set(px, mid.y, pz);
    m.rotation.y = yaw;
    m.receiveShadow = true;
    group.add(m);
  };
  wall(size.z, ROOM.min.x, mid.z, Math.PI / 2);
  wall(size.z, ROOM.max.x, mid.z, -Math.PI / 2);
  wall(size.x, mid.x, ROOM.max.z, Math.PI);
  return group;
}

const scans = {
  wall: { map: wallColor, normalMap: wallNormal, roughnessMap: wallRough },
  oak: mobile
    ? { map: oakMobileColor, normalMap: oakMobileNormal, roughnessMap: oakMobileRough }
    : { map: oakColor, normalMap: oakNormal, roughnessMap: oakRough },
};

/** Use each scan's average colour until the image arrives. Keeping all three maps
 * present also lets the renderer compile the final shader before the download ends. */
export function surface(kind: keyof typeof scans, w: number, h: number, repeat: [number, number], changed: () => void, turn = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial());
  mesh.receiveShadow = true;
  const loader = new THREE.TextureLoader();
  const load = (key: keyof typeof scans.wall, r: number, g: number, b: number) => {
    const pixel = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
    if (key === "map") pixel.colorSpace = THREE.SRGBColorSpace;
    pixel.needsUpdate = true;
    mesh.material[key] = pixel;
    loader.load(scans[kind][key], (texture) => {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(...repeat);
      texture.rotation = turn;
      texture.anisotropy = 16;
      texture.colorSpace = pixel.colorSpace;
      // The desk swaps its initial material for lacquer while the images load.
      mesh.material[key] = texture;
      pixel.dispose();
      changed();
    });
  };
  if (kind === "oak") load("map", 161, 127, 88);
  else load("map", 158, 140, 121);
  load("normalMap", 128, 128, 255);
  const rough = kind === "oak" ? 135 : 158;
  load("roughnessMap", rough, rough, rough);
  return mesh;
}
