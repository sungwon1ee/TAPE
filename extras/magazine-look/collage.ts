import * as THREE from "three";
import { reliefTexture, toTexture, type Scrap } from "./art";

/** How each piece sits, in the order the cover lays them: height off the page, then how far
 * the top left, top right, bottom right and bottom left corners have come away. In cm. */
const SEAT: [z: number, tl: number, tr: number, br: number, bl: number][] = [
  [0.11, 0.1, 0.35, 0.15, 0.75], [0.13, 0.15, 0.1, 0.7, 0.2], [0.11, 0.5, 0.05, 0.25, 0.4], [0.12, 0.05, 0.3, 0.9, 0.2], [0.11, 0.2, 0.55, 0.1, 0.5], [0.13, 0.1, 0.2, 0.75, 0.3], // UnSeEn
  [0.11, 0.35, 0.5, 0, 0], [0.26, 0, 0.1, 0.55, 0.3], [0.12, 0.1, 0.45, 0.3, 0.1], // cover lines
  [0.11, 0, 0, 0.65, 0.45], [0.15, 0, 0, 0, 0], [0.15, 0, 0, 0, 0], [0.3, 0.1, 0.15, 0.2, 0.4], [0.12, 0.3, 0.1, 0.25, 0.15], // contents, tapes, stickers
  [0.11, 0.1, 0.2, 0.8, 0.35], [0.12, 0.3, 0.1, 0.3, 0.85], [0.11, 0, 0, 0.5, 0.75], [0.15, 0, 0, 0, 0],
];

type P = [number, number];
/** Trims a polygon to one side of a line parallel to an axis. */
function trim(poly: P[], axis: 0 | 1, at: number, sign: 1 | -1) {
  const out: P[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], da = (a[axis] - at) * sign, db = (b[axis] - at) * sign;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  });
  return out;
}

/** Cuts the outline into small cells, so a sheet with ragged edges can bend. */
function sheet(outline: P[], w: number, h: number, height: (x: number, y: number) => number) {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], N = 18, e = 0.02;
  const put = ([x, y]: P) => {
    pos.push(x, y, height(x, y));
    uv.push(x / w + 0.5, y / h + 0.5);
    const n = new THREE.Vector3((height(x - e, y) - height(x + e, y)) / (2 * e), (height(x, y - e) - height(x, y + e)) / (2 * e), 1).normalize();
    nor.push(n.x, n.y, n.z);
  };
  for (let i = 0; i < N; i++) {
    const column = trim(trim(outline, 0, (i / N - 0.5) * w, 1), 0, ((i + 1) / N - 0.5) * w, -1);
    if (column.length < 3) continue;
    for (let j = 0; j < N; j++) {
      const cell = trim(trim(column, 1, (j / N - 0.5) * h, 1), 1, ((j + 1) / N - 0.5) * h, -1);
      if (cell.length < 3) continue;
      const v = cell.map(([x, y]) => new THREE.Vector2(x, y));
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v, [])) {
        const facing = THREE.ShapeUtils.area([v[a], v[b], v[c]]) > 0; // printed side to the room
        for (const k of facing ? [a, b, c] : [a, c, b]) put(cell[k]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** The cut-outs as real sheets stuck to the page, curling where the glue has let go. */
export function collage(scraps: Scrap[], pageWidth: number, pageHeight: number, px: number) {
  const group = new THREE.Group(), relief = reliefTexture("paper");
  relief.repeat.set(0.5, 0.5);
  scraps.forEach((s, i) => {
    const w = s.print.width * px, h = s.print.height * px, [z, ...corners] = SEAT[i] ?? [0.12, 0.1, 0.2, 0.4, 0.3];
    const flat = s.kind === "tape", reach = Math.min(w, h) * 0.85, phase = i * 1.9;
    const bend = (x: number, y: number) => {
      if (flat) return 0;
      let up = 0.022 * Math.sin(x * 1.3 + phase) * Math.sin(y * 1.1 + phase * 0.7); // glue never dries flat
      [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([sx, sy], k) => {
        const away = Math.hypot(sx * w / 2 - x, sy * h / 2 - y), t = Math.max(0, 1 - away / reach);
        up += corners[k] * t * t * (1.6 - 0.6 * t);
      });
      return up;
    };
    const map = toTexture(s.print);
    const material = flat
      ? new THREE.MeshPhysicalMaterial({ map, roughness: 0.38, transparent: true, opacity: 0.72, depthWrite: false })
      : new THREE.MeshStandardMaterial({ map, roughness: 0.8, bumpMap: relief, bumpScale: 0.5, side: THREE.DoubleSide });
    const m = new THREE.Mesh(sheet(s.pts.map(([x, y]) => [x * px, -y * px] as P), w, h, bend), material);
    m.position.set(s.x * px - pageWidth / 2, pageHeight / 2 - s.y * px, z);
    m.rotation.z = -s.rot;
    m.castShadow = !flat;
    m.receiveShadow = true;
    m.renderOrder = flat ? 1 : 0;
    group.add(m);
  });
  return group;
}
