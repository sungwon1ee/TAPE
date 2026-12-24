import * as THREE from "three";
import { canvas, grain, PAPER, reliefTexture, toner, toTexture } from "./art";
import { sheet } from "./collage";
import { mobile } from "./rendering";

/** Offset ink on cheap paper, a few summers old. Purer than this and it glows like a screen. */
const YELLOW = "#d9cb42";
/** The poster in cm: where it hangs, and how many canvas pixels print one cm. */
const W = 62, H = 25.6, LEFT = -23.4, BOTTOM = -3.55, PX = mobile ? 48 : 64;
const WALL = -30.1;

let seed = 41;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => {
  const i = new Image();
  i.crossOrigin = "anonymous";
  i.fetchPriority = "low";
  i.onload = () => ok(i);
  i.onerror = no;
  i.src = src;
});
const frames = new Map<string, Promise<HTMLImageElement | null>>();
/** A frame from one of the clips, straight from YouTube, however long it takes. Null once every try has failed. */
export function frame(id: string, size: string) {
  const path = `vi/${id}/${size}.jpg`;
  let f = frames.get(path);
  if (!f) frames.set(path, f = (async () => {
    for (const [host, wait] of [["i.ytimg.com", 0], ["img.youtube.com", 500], ["i.ytimg.com", 3000]] as const) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const img = await load(`https://${host}/${path}`).catch(() => null);
      if (img) return img;
    }
    return null;
  })());
  return f;
}
/** The same for those who cannot wait: the room must open even if it never arrives. */
export const still = (id: string, size: string, timeout = 4000) => Promise.race([frame(id, size), new Promise<null>((r) => setTimeout(r, timeout, null))]);
type P = [number, number];

/** Polygon with rounded corners, sampled finely enough to be warped afterwards. */
function round(v: [number, number, number][]) {
  const o: P[] = [], n = v.length;
  v.forEach(([x, y, radius], i) => {
    const a = v[(i + n - 1) % n], b = v[(i + 1) % n], la = Math.hypot(a[0] - x, a[1] - y), lb = Math.hypot(b[0] - x, b[1] - y);
    const r = Math.min(radius, la / 2, lb / 2);
    const p = [x + (a[0] - x) / la * r, y + (a[1] - y) / la * r], q = [x + (b[0] - x) / lb * r, y + (b[1] - y) / lb * r];
    for (let k = 0; k <= 10; k++) { const t = k / 10, s = 1 - t; o.push([s * s * p[0] + 2 * s * t * x + t * t * q[0], s * s * p[1] + 2 * s * t * y + t * t * q[1]]); }
  });
  return o.flatMap((p, i) => {
    const q = o[(i + 1) % o.length], m = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02));
    return Array.from({ length: m }, (_, k) => [p[0] + (q[0] - p[0]) * k / m, p[1] + (q[1] - p[1]) * k / m] as P);
  });
}

/** Letters in a unit box, all weight, with slots for counters. */
const LETTERS: Record<string, [number, number, number][][]> = {
  T: [[[0, 0, .05], [1, 0, .05], [1, .36, .12], [.78, .3, .06], [.72, .3, .04], [.76, 1, .06], [.24, 1, .06], [.28, .3, .04], [.22, .3, .06], [0, .36, .12]]],
  A: [[[.2, 0, .2], [.8, 0, .2], [1, 1, .06], [.58, 1, .05], [.55, .74, .05], [.45, .74, .05], [.42, 1, .05], [0, 1, .06]], [[.455, .24, .045], [.545, .24, .045], [.55, .52, .045], [.45, .52, .045]]],
  P: [[[0, 0, .05], [.7, 0, .3], [1, .1, .3], [1, .62, .3], [.7, .7, .2], [.56, .7, .04], [.6, 1, .06], [.03, 1, .06]], [[.5, .22, .05], [.6, .22, .05], [.6, .46, .05], [.5, .46, .05]]],
  E: [[[0, 0, .06], [1, 0, .06], [.97, .31, .08], [.52, .27, .04], [.52, .36, .04], [.88, .38, .06], [.88, .6, .06], [.52, .62, .04], [.52, .71, .04], [1, .67, .08], [1, 1, .06], [0, 1, .06]]],
};

export function title(x: CanvasRenderingContext2D, left: number, top: number, w: number, h: number) {
  const widths = [0.25, 0.27, 0.25, 0.23], gap = 0.006;
  let at = 0;
  [..."TAPE"].forEach((ch, i) => {
    x.beginPath();
    for (const poly of LETTERS[ch]) {
      round(poly).forEach(([a, b], k) => {
        // Swells in the middle and flares at both ends, the way hand-drawn mastheads do.
        const u = at + a * widths[i], c = u * 2 - 1;
        const y0 = 0.1 * c * c, y1 = 1 - 0.13 * (1 - c * c);
        const px = left + (u + 0.012 * Math.sin(b * 5 + i)) * w, py = top + (y0 + (y1 - y0) * b) * h;
        if (k) x.lineTo(px, py); else x.moveTo(px, py);
      });
      x.closePath();
    }
    x.fill("evenodd");
    at += widths[i] + gap;
  });
}

/** Running-average blur. Canvas filters would do, but Safari ignores them. */
function blur(src: Float32Array, w: number, h: number, r: number) {
  let a = src;
  for (let pass = 0; pass < 2; pass++) for (const across of [true, false]) {
    const b = new Float32Array(a.length), [lines, n, step, next] = across ? [h, w, 1, w] : [w, h, w, 1];
    for (let l = 0; l < lines; l++) {
      const o = l * next, at = (i: number) => a[o + Math.min(n - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) { b[o + i * step] = sum / (r * 2 + 1); sum += at(i + r + 1) - at(i - r); }
    }
    a = b;
  }
  return a;
}

/** Brightness, contrast and colour of a photograph, as multipliers. */
export function develop(x: CanvasRenderingContext2D, light: number, contrast: number, colour: number) {
  const d = x.getImageData(0, 0, x.canvas.width, x.canvas.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const grey = p[i] * 0.21 + p[i + 1] * 0.72 + p[i + 2] * 0.07;
    for (let k = 0; k < 3; k++) p[i + k] = ((grey + (p[i + k] - grey) * colour) * light - 128) * contrast + 128;
  }
  x.putImageData(d, 0, 0);
}

/** Enlarges a small photograph until only toner is left of it. */
export function photocopy(img: HTMLImageElement, crop: number[], width: number, height: number) {
  const w = Math.round(width / 2), h = Math.round(height / 2), [c, x] = canvas(w, h, true);
  x.imageSmoothingQuality = "high";
  x.drawImage(img, crop[0], crop[1], crop[2], crop[3], 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), p = d.data, grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = p[i * 4] * 0.21 + p[i * 4 + 1] * 0.72 + p[i * 4 + 2] * 0.07;
  // Measured against its surroundings, every part of the page gets both ink and paper.
  const near = blur(grey, w, h, 2), around = blur(near, w, h, 78);
  let drag = 0;
  for (let i = 0; i < grey.length; i++) {
    drag = drag * 0.72 + (rand() - 0.5) * 0.3;
    const v = (near[i] - around[i]) / 20 + drag * 2.6 + (rand() - 0.5) * 0.9, s = Math.min(1, Math.max(0, v * 1.5 + 0.5));
    p[i * 4] = 62 + s * 104; p[i * 4 + 1] = 62 + s * 103; p[i * 4 + 2] = 61 + s * 100;
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** Height of a sheet that was folded for the post and has been handled since. */
function crumple(w: number, h: number, cols: number, rows: number, amount: number) {
  const [c, x] = canvas(w, h);
  x.fillStyle = "#808080";
  x.fillRect(0, 0, w, h);
  const cloud = (n: number, alpha: number) => {
    const [s, k] = canvas(n, Math.max(2, Math.round((n * h) / w)));
    const img = k.createImageData(s.width, s.height);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = img.data[i + 1] = img.data[i + 2] = rand() * 255; img.data[i + 3] = 255; }
    k.putImageData(img, 0, 0);
    x.globalAlpha = alpha;
    x.imageSmoothingQuality = "high";
    x.drawImage(s, 0, 0, w, h);
  };
  cloud(9, 0.3 * amount); cloud(23, 0.14 * amount); cloud(700, 0.05);
  // Soft dents: one side of each line is lit, the other falls away.
  for (let i = 0; i < 90 * amount; i++) {
    const px = rand() * w, py = rand() * h, a = rand() * 6.3, l = (0.03 + rand() ** 2 * 0.16) * w, r = 8 + rand() * 26;
    x.save();
    x.translate(px, py);
    x.rotate(a);
    const g = x.createLinearGradient(0, -r, 0, r), up = rand() > 0.5 ? "255,255,255" : "0,0,0";
    g.addColorStop(0, `rgba(${up},0)`); g.addColorStop(0.48, `rgba(${up},.34)`); g.addColorStop(0.56, `rgba(${up},0)`); g.addColorStop(1, `rgba(${up},0)`);
    x.globalAlpha = 0.25 + rand() * 0.5;
    x.fillStyle = g;
    x.beginPath(); x.ellipse(0, 0, l, r, 0, 0, 7); x.fill();
    x.restore();
  }
  x.globalAlpha = 1;
  const fold = (vertical: boolean, at: number, out: boolean) => {
    const r = 34, g = vertical ? x.createLinearGradient(at - r, 0, at + r, 0) : x.createLinearGradient(0, at - r, 0, at + r), v = out ? "255,255,255" : "0,0,0";
    g.addColorStop(0, `rgba(${v},0)`); g.addColorStop(0.5, `rgba(${v},.5)`); g.addColorStop(1, `rgba(${v},0)`);
    x.fillStyle = g;
    if (vertical) x.fillRect(at - r, 0, r * 2, h); else x.fillRect(0, at - r, w, r * 2);
  };
  for (let i = 1; i < cols; i++) fold(true, (w * i) / cols, i % 2 === 0);
  for (let i = 1; i < rows; i++) fold(false, (h * i) / rows, i % 2 === 1);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

/** Ink never lies evenly: the roller starves in places, and the sheet has yellowed and faded in patches. */
function uneven(x: CanvasRenderingContext2D, w: number, h: number) {
  const cloud = (n: number, low: number[], high: number[], mode: GlobalCompositeOperation) => {
    const [s, k] = canvas(n, Math.max(2, Math.round((n * h) / w))), img = k.createImageData(s.width, s.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const t = rand();
      for (let c = 0; c < 3; c++) img.data[i + c] = low[c] + (high[c] - low[c]) * t;
      img.data[i + 3] = 255;
    }
    k.putImageData(img, 0, 0);
    x.save();
    x.globalCompositeOperation = mode;
    x.imageSmoothingQuality = "high";
    x.drawImage(s, 0, 0, w, h);
    x.restore();
  };
  cloud(7, [236, 230, 219], [255, 255, 255], "multiply");
  cloud(38, [242, 239, 233], [255, 255, 255], "multiply");
  cloud(420, [246, 245, 243], [255, 255, 255], "multiply");
  cloud(16, [0, 0, 0], [20, 19, 24], "screen");
}

/** Ink cracks and flakes where the paper was folded. */
export function cracks(x: CanvasRenderingContext2D, w: number, h: number, cols: number, rows: number) {
  x.fillStyle = "#e9e5da";
  const run = (vertical: boolean, at: number, length: number) => {
    for (let i = 0; i < length; i += 2) {
      if (rand() < 0.42) continue;
      const s = 0.6 + rand() ** 5 * 7, off = (rand() - 0.5) * 5;
      x.globalAlpha = 0.25 + rand() * 0.6;
      if (vertical) x.fillRect(at + off, i, s, 2 + rand() * 4); else x.fillRect(i, at + off, 2 + rand() * 4, s);
    }
  };
  for (let i = 1; i < cols; i++) run(true, (w * i) / cols, h);
  for (let i = 1; i < rows; i++) run(false, (h * i) / rows, w);
  x.globalAlpha = 1;
}

/** Scissor lines, in pixels of a frame 640 wide. */
const TODDLER: P[] = [[246, 54], [278, 43], [308, 52], [322, 84], [332, 112], [364, 112], [364, 144], [340, 178], [318, 184], [320, 250], [326, 298], [308, 322], [282, 334], [278, 370], [236, 370], [230, 316], [210, 304], [222, 240], [200, 168], [205, 110], [230, 96], [234, 70]];
const DAISY: P[] = [[440, 246], [432, 301], [389, 335], [342, 365], [288, 351], [249, 316], [213, 274], [219, 219], [238, 166], [290, 145], [342, 133], [396, 147], [425, 195]];

const FRAMES = [
  ["cBTxMxKprB8", "sddefault"], ["S1xaMPlMt54", "sddefault"], ["YPnn8Ms6naw", "hqdefault"], ["8N5wQeTcxDE", "maxresdefault"],
  ["me1mDncrXQc", "hqdefault"], ["jPEaSiOp4OY", "maxresdefault"], ["4XYeZvk7S7w", "maxresdefault"], ["fplrBxQLAHg", "sddefault"],
];

/** The poster, printed again if frames turn up after the room has opened. `hang` gets every print ready, and only then it goes up. */
export function poster(hang: (print: THREE.Group) => Promise<unknown>, up: () => void) {
  const wall = new THREE.Group();
  const put = async (images: (HTMLImageElement | null)[]) => {
    const print = paste(images);
    await hang(print);
    for (const old of [...wall.children]) {
      wall.remove(old);
      old.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        for (const t of [o.material.map, o.material.bumpMap]) t?.dispose();
        o.geometry.dispose();
        o.material.dispose();
      });
    }
    wall.add(print);
    up();
  };
  // Return the mount immediately. Print the title even if some photos are slow or unavailable.
  void Promise.all(FRAMES.map(([id, size]) => still(id, size, 1200))).then(async (first) => {
    await put(first);
    if (!first.includes(null)) return;
    const all = await Promise.all(FRAMES.map(([id, size]) => frame(id, size)));
    if (all.some((img, i) => img && !first[i])) await put(all);
  });
  return wall;
}

function paste([grass, toddler, daisy, sunset, blossom, balloons, ride, shiba]: (HTMLImageElement | null)[]) {
  const group = new THREE.Group();
  const w = W * PX, h = H * PX, [c, x] = canvas(w, h);
  x.fillStyle = "#6f6e6b";
  x.fillRect(0, 0, w, h);
  if (grass) x.drawImage(photocopy(grass, [142, 4, 356, 147], w, h), 0, 0, w, h);

  const [ink, k] = canvas(w, h);
  k.fillStyle = YELLOW;
  title(k, 13.2 * PX, 4.7 * PX, 39.6 * PX, 13.8 * PX);
  toner(k, w, h, 0.35);
  x.drawImage(ink, 0, 0);

  // A plain yellow foot, the road the toddler walks along.
  const foot = 21.6 * PX;
  x.fillStyle = YELLOW;
  x.fillRect(0, foot, w, h - foot);

  uneven(x, w, h);
  cracks(x, w, h, 4, 2);
  grain(x, w, h, 0.2);
  const face = new THREE.MeshStandardMaterial({ map: toTexture(c), roughness: 0.62, bumpMap: crumple(2048, 846, 4, 2, 1), bumpScale: 5 });
  const curl = (px: number, py: number) => 0.06 + 0.05 * Math.sin(px * 0.21) * Math.sin(py * 0.3 + 1) + 0.9 * Math.max(0, (px - W / 2 + 5) / 5) ** 2 * Math.max(0, (-py - H / 2 + 7) / 7) ** 2;
  const page = new THREE.Mesh(sheet([[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]], W, H, curl, 40), face);
  page.position.set(LEFT + W / 2, BOTTOM + H / 2, WALL);
  page.castShadow = page.receiveShadow = true;
  group.add(page);

  const fibre = reliefTexture("paper");
  fibre.repeat.set(0.4, 0.4);
  const place = (m: THREE.Mesh, cx: number, cy: number, z: number, rot: number) => {
    m.position.set(LEFT + cx, BOTTOM + H - cy, WALL + z);
    m.rotation.z = rot;
    m.receiveShadow = true;
    group.add(m);
  };

  /** A figure cut out of its photograph with scissors, white edge and all, `tall` cm high. */
  const cutting = (img: HTMLImageElement | null, line: P[], tall: number, cx: number, cy: number, z: number, rot: number, light = 1.12) => {
    if (!img) return;
    const xs = line.map((q) => q[0]), ys = line.map((q) => q[1]), pad = 6;
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, iw = Math.max(...xs) + pad - x0, ih = Math.max(...ys) + pad - y0;
    const cm = tall / ih, K = 72 * cm, s = img.width / 640, edge = 0.13 * 72;
    const [d, y] = canvas(Math.round(iw * K), Math.round(ih * K), true);
    y.fillStyle = PAPER;
    y.fillRect(0, 0, d.width, d.height);
    y.imageSmoothingQuality = "high";
    y.drawImage(img, x0 * s, y0 * s, iw * s, ih * s, 0, 0, d.width, d.height);
    develop(y, light, 1.15, 1.08);
    y.beginPath();
    line.forEach(([a, b]) => y.lineTo((a - x0) * K, (b - y0) * K));
    y.closePath();
    y.lineWidth = edge * 2;
    y.lineJoin = "miter";
    y.strokeStyle = "#f7f4ea";
    y.stroke();
    grain(y, d.width, d.height, 0.14);
    const pw = iw * cm, ph = ih * cm, pts = line.map(([a, b]) => [(a - x0 - iw / 2) * cm, -(b - y0 - ih / 2) * cm] as P);
    const lift = (a: number, b: number) => 0.05 + 0.3 * Math.max(0, Math.abs(a) / pw - 0.2) ** 2 + 0.7 * Math.max(0, b / ph - 0.15) ** 2;
    const m = new THREE.Mesh(sheet(pts, pw, ph, lift, 20), new THREE.MeshStandardMaterial({ map: toTexture(d), roughness: 0.5, bumpMap: fibre, bumpScale: 0.4, side: THREE.DoubleSide }));
    m.castShadow = true;
    place(m, cx, cy, z, rot);
  };

  // Ordinary prints, glossy and a little bowed, held up with masking tape.
  const print = (img: HTMLImageElement | null, crop: number[], cx: number, cy: number, pw: number, ph: number, rot: number, z: number) => {
    if (!img) return;
    const [d, y] = canvas(pw * 110, ph * 110, true), b = 0.32 * 110;
    y.fillStyle = "#f4f1e8";
    y.fillRect(0, 0, d.width, d.height);
    y.imageSmoothingQuality = "high";
    const k = img.width / 640;
    y.drawImage(img, crop[0] * k, crop[1] * k, crop[2] * k, crop[3] * k, b, b, d.width - b * 2, d.height - b * 2);
    develop(y, 1.0, 0.95, 0.88);
    grain(y, d.width, d.height, 0.07);
    const bow = (a: number, e: number) => 0.05 + 0.3 * ((e - ph / 2) / ph) ** 2 + 0.12 * (a / pw) ** 2;
    const m = new THREE.Mesh(sheet([[-pw / 2, -ph / 2], [pw / 2, -ph / 2], [pw / 2, ph / 2], [-pw / 2, ph / 2]], pw, ph, bow, 14), new THREE.MeshPhysicalMaterial({ map: toTexture(d), roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.16, side: THREE.DoubleSide }));
    m.castShadow = true;
    place(m, cx, cy, z, rot);
    const [e, t] = canvas(256, 90);
    t.fillStyle = "rgba(226,208,158,.86)";
    t.beginPath();
    t.moveTo(6, 4);
    for (let i = 0; i <= 12; i++) t.lineTo(248 + (rand() - 0.5) * 9, 4 + i * 6.8);
    for (let i = 12; i >= 0; i--) t.lineTo(7 + (rand() - 0.5) * 9, 4 + i * 6.8);
    t.fill();
    t.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 70; i++) { t.fillStyle = rand() > 0.5 ? "rgba(255,248,220,.13)" : "rgba(120,95,50,.10)"; t.fillRect(rand() * 256, 0, 1 + rand() * 4, 90); }
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.88), new THREE.MeshStandardMaterial({ map: toTexture(e), transparent: true, roughness: 0.75, bumpMap: fibre, bumpScale: 0.5, depthWrite: false }));
    strip.renderOrder = 2;
    const up = ph / 2 - 0.12;
    place(strip, cx - Math.sin(rot) * up, cy - Math.cos(rot) * up, z + 0.14, rot + 0.07);
  };
  print(sunset, [170, 100, 310, 195], 6.4, 4.5, 8.4, 5.5, 0.07, 0.12);
  print(blossom, [190, 40, 262, 354], 11, 9.3, 5.2, 6.8, -0.07, 0.24);
  print(balloons, [300, 112, 205, 240], 57.3, 5.4, 6.2, 7.2, -0.06, 0.12);
  print(ride, [180, 32, 330, 226], 55.7, 12.9, 7.6, 5.4, 0.05, 0.24);
  print(shiba, [187, 170, 266, 250], 57.2, 19.4, 6, 6, -0.08, 0.36);

  // One figure walks out of the album, along the yellow road.
  cutting(toddler, TODDLER, 12.6, 6.6, 17.4, 0.4, 0.05, 0.92);
  cutting(daisy, DAISY, 3.4, 12.9, 22.2, 0.2, 0.2, 1);
  return group;
}
