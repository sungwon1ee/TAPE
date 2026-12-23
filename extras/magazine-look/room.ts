import * as THREE from "three";

/** Extent of the room in cm. Walls face inwards only, so the camera can stand behind one. */
export const ROOM = new THREE.Box3(new THREE.Vector3(-60, -3.96, -30.2), new THREE.Vector3(64, 106, 88));

/** Bare painted walls on the three sides that the magazine cover does not fill. */
export function bareWalls() {
  const paint = new THREE.MeshStandardMaterial({ color: "#e6dfcf", roughness: 0.95 });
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
