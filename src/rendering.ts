import * as THREE from "three";

// A phone can be wider than a desktop window when turned sideways.
export const mobile = matchMedia("(pointer: coarse)").matches;

/** Replace a row of identical parts with one draw, keeping their parent's controls and local UVs. */
export function repeatPart(part: THREE.Mesh, count: number, place: (part: THREE.Mesh, i: number) => void) {
  const batch = new THREE.InstancedMesh(part.geometry, part.material, count);
  batch.castShadow = part.castShadow;
  batch.receiveShadow = part.receiveShadow;
  for (let i = 0; i < count; i++) {
    place(part, i);
    part.updateMatrix();
    batch.setMatrixAt(i, part.matrix);
  }
  part.parent!.add(batch);
  part.removeFromParent();
}

/** Compare against the last rendered pose, so even a slow movement eventually crosses the threshold. */
export function trackMotion(nodes: THREE.Object3D[]) {
  const poses = nodes.map(node => ({ node, matrix: new THREE.Matrix4(), visible: node.visible }));
  return () => {
    let changed = false;
    for (const pose of poses) {
      const { matrixWorld, visible } = pose.node;
      const a = matrixWorld.elements, b = pose.matrix.elements;
      // Ignore the last fraction of a pixel as a spring or the orbit controls settle.
      if (pose.visible === visible && !a.some((v, i) => Math.abs(v - b[i]) > 1e-5)) continue;
      pose.matrix.copy(matrixWorld);
      pose.visible = visible;
      changed = true;
    }
    return changed;
  };
}

/** Adjust only the 3D buffers on a sustained slowdown. Ignore one-off shader stalls and background tabs. */
export class RenderScale {
  value = 1;
  private elapsed = 0;
  private frames = 0;

  sample(seconds: number) {
    if (seconds <= 0 || seconds > 0.15) {
      this.frames = this.elapsed = 0;
      return false;
    }
    this.elapsed += seconds;
    this.frames++;
    if (this.elapsed < 2) return false;
    const fps = this.frames / this.elapsed;
    this.frames = this.elapsed = 0;
    // Deliberately wide gap. A 30 Hz display or battery saver should keep full detail.
    const previous = this.value;
    if (fps < 26) this.value = Math.max(0.75, previous - 0.125);
    if (fps > 52) this.value = Math.min(1, previous + 0.125);
    return previous !== this.value;
  }
}
