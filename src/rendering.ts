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

const STEP = 0.125, LOWEST = 0.625;

/**
 * Finds the sharpest picture the device can move smoothly, one level down at a time.
 * A display only shows whole frames, so a level can help without showing it yet. If the
 * lowest is no faster than the first, it was never the pixels (a 30 Hz display, a battery
 * saver, a busy page): full detail comes back and stays.
 */
export class RenderScale {
  value = 1;
  private frames: number[] = [];
  /** Milliseconds a frame took in full detail. */
  private full = 0;
  private settled = false;

  /** `drawn`: how many frames in a row were drawn before this one. At rest the scene skips some on purpose, which says nothing. */
  sample(seconds: number, drawn: number) {
    // Nor do one-off stalls and background tabs.
    if (this.settled || drawn < 2 || seconds <= 0 || seconds > 0.15) return false;
    this.frames.push(seconds * 1000);
    if (this.frames.length < 40) return false;
    const usual = this.frames.sort((a, b) => a - b).slice(0, 36), typical = usual.reduce((a, b) => a + b) / usual.length;
    this.frames = [];
    // About 50 frames a second. A picture that is only just late need not give anything up.
    if (typical < 20) return false;
    this.full ||= typical;
    if (this.value > LOWEST) this.value -= STEP;
    else {
      this.settled = true;
      if (typical < this.full * 0.93) return false;
      this.value = 1;
    }
    return true;
  }
}
