import * as THREE from "three";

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
export function sheet(outline: P[], w: number, h: number, height: (x: number, y: number) => number, N = 18) {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], e = 0.02;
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

