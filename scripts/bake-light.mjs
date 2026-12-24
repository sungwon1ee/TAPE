// Offline diffuse path tracer for TAPE, in cm and linear RGB. Run with npm run bake.
// The room is planar, so intersect its six planes analytically. No browser, GPU or
// external scene files required. Keep dimensions in sync with room.ts and sun.ts.
import { writeFileSync } from "node:fs";

const min = [-60, -3.96, -30.2], max = [64, 106, 88];
const sun = [-88, 64, 27], aim = [90, -63, -31];
const length = Math.hypot(...aim);
const outer = Math.cos(.42), inner = Math.cos(.42 * .75);
const wall = [.46, .385, .315], oak = [.218, .116, .052], paper = [.48, .42, .175];
const sky = [1.95, 2.48, 3.32], ceiling = [.57, .58, .59];
const PI = Math.PI;
let seed = 2839;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}

// Evaluate the spotlight at a *bounce*, never at the receiver. Average the leaf
// transmission outside the clear centre; no individual leaf goes into the bake.
function sunlight(x, y, z, nx, ny, nz) {
  const a = sun[0] - x, b = sun[1] - y, c = sun[2] - z;
  const facing = a * nx + b * ny + c * nz;
  if (facing <= 0) return 0;
  const inv = 1 / Math.sqrt(a * a + b * b + c * c);
  const cos = -(a * aim[0] + b * aim[1] + c * aim[2]) * inv / length;
  const t = Math.min(1, Math.max(0, (cos - outer) / (inner - outer)));
  const transmission = .47 + .47 * Math.max(0, (cos - .97) / .03);
  return 8.4 * facing * inv * transmission * t * t * (3 - 2 * t);
}

// Only the desk map includes the footprint of the fixed chassis. Leave the
// volume empty so a probe inside the machine can light an open door or a tape.
function blocked(x, z, u, v, w) {
  const a = (-2.78 - x) / u, b = (2.78 - x) / u;
  const c = (-6.1 - z) / w, d = (6.2 - z) / w;
  return Math.max(.09 / v, Math.min(a,b), Math.min(c,d)) <
         Math.min(6.65 / v, Math.max(a,b), Math.max(c,d));
}

const light = new Float64Array(3);
function trace(x, y, z, u, v, w) {
  let r = 1, g = 1, b = 1;
  light.fill(0);
  for (let bounce = 0; bounce < 5; bounce++) {
    const tx = ((u > 0 ? max : min)[0] - x) / u;
    const ty = ((v > 0 ? max : min)[1] - y) / v;
    const tz = ((w > 0 ? max : min)[2] - z) / w;
    const t = Math.min(tx, ty, tz);
    x += u * t; y += v * t; z += w * t;
    const nx = t === tx ? (u > 0 ? -1 : 1) : 0;
    const ny = t === ty ? (v > 0 ? -1 : 1) : 0;
    const nz = t === tz ? (w > 0 ? -1 : 1) : 0;
    if (nx === 1 && y > 12 && y < 67 && z > -4 && z < 51) {
      light[0] += r * sky[0]; light[1] += g * sky[1]; light[2] += b * sky[2];
      break;
    }
    const poster = nz === 1 && x > -23.4 && x < 38.6 && y > -3.55 && y < 22.05;
    const albedo = ny === 1 ? oak : ny === -1 ? ceiling : poster ? paper : wall;
    r *= albedo[0]; g *= albedo[1]; b *= albedo[2];
    const direct = sunlight(x, y, z, nx, ny, nz) / PI;
    light[0] += r * direct; light[1] += g * direct * .871; light[2] += b * direct * .716;
    // Lambertian bounce: cosine-weighted sampling cancels cos(theta)/pi.
    const radius = Math.sqrt(random()), angle = 2 * PI * random();
    const a = radius * Math.cos(angle), h = Math.sqrt(1 - radius * radius);
    const c = radius * Math.sin(angle);
    u = nx ? nx * h : a;
    v = ny ? ny * h : nx ? a : c;
    w = nz ? nz * h : c;
  }
}

const size = 64, X = 13, Y = 7, Z = 13, range = 11;
const data = [size, X, Y, Z, range];
let peak = 0;
function store(rgb, scale) {
  for (const value of rgb) {
    peak = Math.max(peak, value * scale);
    data.push(Math.round(255 * Math.sqrt(value * scale / range)));
  }
}
const spiral = PI * (3 - Math.sqrt(5));
function coord(t, axis) { return min[axis] + .01 + (max[axis] - min[axis] - .02) * t; }
// Spend more texels near the machine. Invert this mapping in bounce.ts.
function deskCoord(i, axis) {
  const f = 2 * i / (size - 1) - 1;
  return f * f * (f < 0 ? min[axis] + .01 : max[axis] - .01);
}
const deskSamples = 4096;
for (let iz = 0; iz < size; iz++) for (let ix = 0; ix < size; ix++) {
  const x = deskCoord(ix, 0), z = deskCoord(iz, 2), sum = [0, 0, 0];
  for (let i = 0; i < deskSamples; i++) {
    const f = (i + .5) / deskSamples, a = i * spiral + .1;
    const u = Math.sqrt(f) * Math.cos(a), v = Math.sqrt(1 - f), w = Math.sqrt(f) * Math.sin(a);
    if (blocked(x, z, u, v, w)) continue;
    trace(x, min[1], z, u, v, w);
    for (let k = 0; k < 3; k++) sum[k] += light[k];
  }
  store(sum, PI / deskSamples);
}

// Integrate six cosine lobes per probe on a Fibonacci sphere. Stack the six
// grids along texture Z, in +X, -X, +Y, -Y, +Z, -Z order.
const samples = 16384;
const grids = Array.from({ length: 6 }, () => []);
for (let iz = 0; iz < Z; iz++) for (let iy = 0; iy < Y; iy++) for (let ix = 0; ix < X; ix++) {
  const x = coord(ix / (X - 1), 0), y = coord((iy / (Y - 1)) ** 2, 1), z = coord(iz / (Z - 1), 2);
  const sums = Array.from({ length: 6 }, () => [0, 0, 0]);
  for (let i = 0; i < samples; i++) {
    const v = 2 * (i + .5) / samples - 1, a = i * spiral + .1, radius = Math.sqrt(1 - v * v);
    const u = radius * Math.cos(a), w = radius * Math.sin(a);
    trace(x, y, z, u, v, w);
    const sx = sums[u > 0 ? 0 : 1], sy = sums[v > 0 ? 2 : 3], sz = sums[w > 0 ? 4 : 5];
    for (let k = 0; k < 3; k++) {
      sx[k] += Math.abs(u) * light[k];
      sy[k] += Math.abs(v) * light[k];
      sz[k] += Math.abs(w) * light[k];
    }
  }
  sums.forEach((sum, i) => grids[i].push(...sum));
}
for (const grid of grids) store(grid, 4 * PI / samples);
if (!Number.isFinite(peak) || peak > range) throw new Error("Invalid irradiance or encoding overflow");
console.log(data.length, "bytes, peak irradiance", peak.toFixed(3));
writeFileSync(new URL("../src/materials/bounce.bin", import.meta.url), Uint8Array.from(data));
