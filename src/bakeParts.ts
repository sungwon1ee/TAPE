import * as THREE from "three";
import type { Camcorder } from "./camcorder";

// Shared traversal order for the offline tracer and the local viewer. Keep the
// glass, screen, painted decals and invisible hit areas out of the bake.
export function bakeParts(cam: Camcorder) {
  const parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  cam.group.traverse(o => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial &&
      o.material.visible && !o.material.transparent && o !== cam.screen && o !== cam.hole) parts.push(o);
  });
  return parts;
}
