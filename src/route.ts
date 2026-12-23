import * as THREE from "three";
import { OBB } from "three/examples/jsm/math/OBB.js";

/** Room the camcorder takes up on the desk, in cm, with everything that swings out of it. */
const SOLID = [
  [-3.1, 3.1, -4, 5.4, -9.9, 7.9], // body, lens and viewfinder
  [3, 5.7, -4, 2.8, -5, 4.2], // tape door and hand strap
  [-12.4, -3, -4, 3.5, -5.3, 2.7], // LCD panel, open
  [-8, -3, -4, 3.5, -5.3, 5.5], // LCD panel, on its way
].map(([x0, x1, y0, y1, z0, z1]) => new OBB(
  new THREE.Vector3(x0 + x1, y0 + y1, z0 + z1).multiplyScalar(0.5),
  new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).multiplyScalar(0.5),
));
const HALF = new THREE.Vector3(4.08, 2.68, 0.68); // of a cassette
const FAR = HALF.length() * 2;

export type Pose = { p: THREE.Vector3; q: THREE.Quaternion };
/** One sweep of the hand: a curve that leaves `a` towards `out` and arrives at `b` from `into`, without a corner in it. */
export type Route = { a: Pose; b: Pose; out: THREE.Vector3; into: THREE.Vector3; delay: number; time: number; ease: (t: number) => number };

const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** Puts a cassette where it is `now` seconds into its route. */
export function follow(r: Route, now: number, p: THREE.Vector3, q: THREE.Quaternion) {
  const t = r.ease(THREE.MathUtils.clamp((now - r.delay) / r.time, 0, 1)), u = 1 - t, s = t * t * (3 - 2 * t);
  p.lerpVectors(r.a.p, r.b.p, s).addScaledVector(r.out, 3 * u * u * t).addScaledVector(r.into, 3 * u * t * t);
  q.slerpQuaternions(r.a.q, r.b.q, s);
}

const turn = new THREE.Matrix4(), q = new THREE.Quaternion(), STEPS = 72;
const boxAt = (pose: Pose, box = new OBB(new THREE.Vector3(), HALF)) => {
  box.center.copy(pose.p);
  box.rotation.setFromMatrix4(turn.makeRotationFromQuaternion(pose.q));
  return box;
};
const meet = (a: OBB, b: OBB) => a.center.distanceToSquared(b.center) < FAR * FAR && a.intersectsOBB(b);

/** Every way worth trying, the plainest first: low, straight and prompt. */
const TRIES: { up: number; bow: number; delay: number }[] = [];
for (let up = 0; up <= 12; up += 1) for (let bow = 0; bow <= 28; bow += 2) for (let delay = 0; delay <= 0.4; delay += 0.08) TRIES.push({ up, bow, delay });
const cost = (t: (typeof TRIES)[number]) => t.up + t.bow * 0.35 + t.delay * 12;
TRIES.sort((a, b) => cost(a) - cost(b));

type Move = { a: Pose; b: Pose; out?: THREE.Vector3; into?: THREE.Vector3; ease?: (t: number) => number };

/** Whoever is planned first gets the plainest way. These orders between them settle every layout there is. */
const ORDERS = ["10342", "30214", "03214", "40213", "42301", "20143"];

/**
 * Finds each cassette a way that touches neither the camcorder nor another cassette, moving or at rest.
 * `into` fixes the direction it arrives from, for the rails of the door, and `out` the one it leaves by.
 */
export function plan(moves: Move[], time: number, resting: Pose[] = []): Route[] {
  let best: Route[] = [], fewest = Infinity;
  for (const order of ORDERS) {
    const ranks = [...order].map(Number).filter((i) => i < moves.length);
    const { routes, hits } = attempt(ranks.map((i) => moves[i]), time, resting);
    if (hits < fewest) { fewest = hits; best = moves.map((_, i) => routes[ranks.indexOf(i)]); }
    if (!hits || moves.length === 1) break;
  }
  return best;
}

function attempt(moves: Move[], time: number, resting: Pose[]) {
  const still = resting.map((r) => boxAt(r)), total = time + 0.4;
  const taken: OBB[][] = [];
  const box = new OBB(new THREE.Vector3(), HALF);
  let sum = 0;
  const routes = moves.map((m, n) => {
    const waiting = moves.slice(n + 1).map((o) => boxAt(o.a));
    let best: Route | undefined, fewest = Infinity;
    for (const { up, bow, delay } of TRIES) {
      const free = new THREE.Vector3(0, up, bow);
      const r: Route = { a: m.a, b: m.b, out: m.out ?? free, into: m.into ?? free, delay, time, ease: m.ease ?? ease };
      let hits = 0;
      for (let i = 0; i <= STEPS && hits < fewest; i++) {
        const now = (i / STEPS) * total;
        follow(r, now, box.center, q);
        box.rotation.setFromMatrix4(turn.makeRotationFromQuaternion(q));
        if (SOLID.some((s) => s.intersectsOBB(box))) hits++;
        if (still.some((s) => meet(s, box))) hits++;
        if (taken.some((path) => meet(path[i], box))) hits++;
        // Those still to be planned are known to stay put for a moment.
        if (now < 0.3 && waiting.some((s) => meet(s, box))) hits++;
      }
      if (hits < fewest) { fewest = hits; best = r; }
      if (!hits) break;
    }
    const route = best!;
    sum += fewest;
    taken.push(Array.from({ length: STEPS + 1 }, (_, i) => {
      const at = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
      follow(route, (i / STEPS) * total, at.p, at.q);
      return boxAt(at);
    }));
    return route;
  });
  return { routes, hits: sum };
}
