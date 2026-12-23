/** Damped spring. Used for every part a finger can move, so nothing stops dead. */
export class Spring {
  v = 0;
  target: number;
  constructor(public x = 0, private stiffness = 900, private damping = 38) {
    this.target = x;
  }
  step(dt: number) {
    // Small fixed steps keep stiff springs stable when a frame is slow.
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.stiffness * (this.target - this.x) - this.damping * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}
