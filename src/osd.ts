/**
 * The camcorder's character generator, modelled on Sony's 8 mm Handycams: a photo
 * of a CCD-TR91's finder (27 equal cells to the width, strokes a sixth of a cell,
 * rounded corners, a thin dark edge) and the "Operation indicators" page of the
 * CCD-TRV81 manual for what goes where. No typeface looks like this, so the shapes
 * are set by hand on the usual 5 x 7 matrix and rounded with half dots, as the chips did.
 */
const ROM = new Map<string, string[]>(), ICONS = new Map<string, string[]>();
/** Shapes side by side, separated by spaces, under the characters they stand for. */
const burn = (into: Map<string, string[]>, chars: string, art: string) => {
  const rows = art.trim().split("\n").map((r) => r.trim().split(/ +/));
  [...chars].forEach((ch, i) => into.set(ch, rows.map((r) => r[i])));
};

burn(ROM, "0123456789", `
  .###. ..#.. .###. .###. ...#. ##### .###. ##### .###. .###.
  #...# .##.. #...# #...# ..##. #.... #...# ....# #...# #...#
  #...# ..#.. ....# ....# .#.#. ####. #.... ...#. #...# #...#
  #...# ..#.. ...#. ..##. #..#. ....# ####. ...#. .###. .####
  #...# ..#.. ..#.. ....# ##### ....# #...# ..#.. #...# ....#
  #...# ..#.. .#... #...# ...#. #...# #...# ..#.. #...# #...#
  .###. ..#.. ##### .###. ...#. .###. .###. ..#.. .###. .###.`);
burn(ROM, "ABCDEFGHI", `
  .###. ####. .###. ####. ##### ##### .###. #...# .###.
  #...# #...# #...# #...# #.... #.... #...# #...# ..#..
  #...# #...# #.... #...# #.... #.... #.... #...# ..#..
  #...# ####. #.... #...# ####. ####. #.### ##### ..#..
  ##### #...# #.... #...# #.... #.... #...# #...# ..#..
  #...# #...# #...# #...# #.... #.... #...# #...# ..#..
  #...# ####. .###. ####. ##### #.... .###. #...# .###.`);
burn(ROM, "JKLMNOPQR", `
  ....# #...# #.... #...# #...# .###. ####. .###. ####.
  ....# #..#. #.... ##.## ##..# #...# #...# #...# #...#
  ....# #.#.. #.... #.#.# ##..# #...# #...# #...# #...#
  ....# ##... #.... #.#.# #.#.# #...# ####. #...# ####.
  ....# #.#.. #.... #...# #..## #...# #.... #.#.# #.#..
  #...# #..#. #.... #...# #..## #...# #.... #..#. #..#.
  .###. #...# ##### #...# #...# .###. #.... .##.# #...#`);
burn(ROM, "STUVWXYZ:.", `
  .###. ##### #...# #...# #...# #...# #...# ##### ..... .....
  #...# ..#.. #...# #...# #...# #...# #...# ....# ..#.. .....
  #.... ..#.. #...# #...# #...# .#.#. .#.#. ...#. ..... .....
  .###. ..#.. #...# #...# #.#.# ..#.. ..#.. ..#.. ..... .....
  ....# ..#.. #...# #...# #.#.# .#.#. ..#.. .#... ..#.. .....
  #...# ..#.. #...# .#.#. ##.## #...# ..#.. #.... ..... .....
  .###. ..#.. .###. ..#.. #...# #...# ..#.. ##### ..... .#...`);

// Signs are drawn dot by dot, twice as fine as the letters.
const wedge = (right: boolean) => Array.from({ length: 14 }, (_, r) => {
  const n = Math.round((r < 7 ? r + 1 : 14 - r) * 1.45), bar = "#".repeat(n), gap = ".".repeat(12 - n);
  return right ? bar + gap : gap + bar;
});
ICONS.set("▶", wedge(true));
ICONS.set("◀", wedge(false));
ICONS.set("■", Array.from({ length: 14 }, (_, r) => (r > 1 && r < 12 ? ".##########." : ".".repeat(12))));
ICONS.set("❙", Array(14).fill("..###..###.."));
ICONS.set("●", Array.from({ length: 14 }, (_, r) => Array.from({ length: 12 }, (_, c) => (Math.hypot(c - 5.5, r - 6.5) < 5.3 ? "#" : ".")).join("")));
// Steps of the volume scale take half a cell each.
ICONS.set("|", Array(14).fill(".##..."));
ICONS.set("·", Array.from({ length: 14 }, (_, r) => (r === 6 || r === 7 ? ".##..." : "......")));
burn(ICONS, "8▣", `
  ########################## ........................
  ########################## ........................
  ##.###.##..#####.....##### ..######################
  ##.###.##..####.#####.#### ..#....................#
  ##.###.########.#####.#### ..#.##################.#
  ##.....##..#####.....##### ###.##################.#
  ##.###.##..####.#####.#### ###.##################.#
  ##.###.##..####.#####.#### ###.##################.#
  ##.###.##..####.#####.#### ###.##################.#
  ##.###.##..#####.....##### ..#.##################.#
  ########################## ..#....................#
  ########################## ..######################`);
burn(ICONS, "▤▲", `
  ################################ ............
  ################################ ............
  ##............................## .....##.....
  ##............................## ....####....
  ##....#####..........#####....## ...######...
  ##...##...##........##...##...## ..########..
  ##...##...##........##...##...## .##########.
  ##...##...##........##...##...## ############
  ##....#####..........#####....## ............
  ##............................## ############
  ##......################......## ############
  ##.....##..............##.....## ............
  ################################ ............
  ################################ ............`);

/** A sign from ICONS is written after this mark, since some share a character with a letter. */
const SIGN = "\u0001";
export const sign = (s: string) => [...s].map((ch) => SIGN + ch).join("");

/** `col` counts cells from the left margin, or from the right one when aligned right; `row` runs from 0 to 10. */
export type Line = { col: number; row: number; s: string; align?: "left" | "right" | "center"; red?: boolean; bar?: number };

const W = 640, H = 480, DOT = 2, CELL = 12 * DOT, PITCH = 38, SIDE = 30, TOP = 30;

const parse = (s: string) => {
  const out: { ch: string; rows?: string[]; dot: number; width: number }[] = [], all = [...s];
  for (let i = 0; i < all.length; i++) {
    if (all[i] === SIGN) {
      const rows = ICONS.get(all[++i])!;
      out.push({ ch: all[i], rows, dot: DOT, width: rows[0].length * DOT });
    } else out.push({ ch: all[i], rows: ROM.get(all[i]), dot: DOT * 2, width: CELL });
  }
  return out;
};

/**
 * Writes the lines into a 640 x 480 canvas: red channel for the character, green for
 * its dark edge, blue where it is printed in red. `CHARACTERS` turns that into signal.
 */
export function generate(x: CanvasRenderingContext2D, lines: Line[]) {
  x.globalCompositeOperation = "source-over";
  x.fillStyle = "#000";
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = "lighter";
  for (const { col, row, s, align, red, bar } of lines) {
    const shapes = parse(s), wide = shapes.reduce((w, c) => w + c.width, 0), y = TOP + row * PITCH;
    let left = align === "right" ? W - SIDE - col * CELL - wide : align === "center" ? Math.round((W - wide) / 2 / DOT) * DOT : SIDE + col * CELL;
    // Edges may overlap, so they go down in one opaque path before being added.
    const edge = new Path2D(), ink = new Path2D();
    const dot = (px: number, py: number, w: number, h: number) => { ink.rect(px, py, w, h); edge.rect(px - DOT, py - DOT, w + DOT * 2, h + DOT * 2); };
    for (const { rows, dot: d, width } of shapes) {
      const on = (c: number, r: number) => rows?.[r]?.[c] === "#", half = d / 2;
      rows?.forEach((line, r) => [...line].forEach((v, c) => {
        const px = left + c * d, py = y + r * d;
        if (v === "#") dot(px, py, d > DOT ? d + 1 : d, d); // the beam lingers a little, as in the photo
        else if (d > DOT) for (const [h, k] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          if (on(c + h, r) && on(c, r + k) && !on(c + h, r + k)) dot(px + (h > 0 ? half : 0), py + (k > 0 ? half : 0), half, half);
        }
      }));
      left += width;
    }
    if (bar !== undefined) {
      // The zoom scale: a hollow bar with a block that slides along it.
      const w = CELL * 4, at = left + 4, b = y + 8;
      dot(at, b, w, DOT); dot(at, b + 12, w, DOT); dot(at, b, DOT, 14); dot(at + w - DOT, b, DOT, 14);
      dot(Math.round((at + (w - 12) * bar) / DOT) * DOT, b, 12, 14);
    }
    x.fillStyle = "#0f0";
    x.fill(edge);
    x.fillStyle = red ? "#f0f" : "#f00";
    x.fill(ink);
  }
}

/**
 * GLSL: lays the characters over a picture as part of the same video signal. They lean
 * with each line's timing, lose their edges to its narrow bandwidth, and the panel's
 * colour stripes leave them warm on the left and blue on the right.
 */
export const CHARACTERS = /* glsl */ `
  float grit(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  // Returns how much each colour is character; edge is how much the picture behind is dimmed.
  vec3 characters(sampler2D osd,vec2 uv,float time,float shake,out float edge,out vec3 color){
    float line=floor(uv.y*240.), D=.0021;
    vec2 at=uv+vec2((grit(vec2(line,floor(time*30.)+7.))-.5)*shake,0.);
    vec3 l=texture2D(osd,at-vec2(D,0.)).rgb, m=texture2D(osd,at).rgb, r=texture2D(osd,at+vec2(D,0.)).rgb;
    edge=(l.g+m.g*2.+r.g)*.25*.62;
    color=mix(vec3(.86,.89,.86),vec3(.88,.05,.03),step(.4,max(m.b,max(l.b,r.b))))*(.95+.1*grit(vec2(floor(uv.x*320.),line)+floor(time*30.)));
    return min(vec3(1.),1.12*vec3(mix(m.r,r.r,.4),m.r*.64+(l.r+r.r)*.18,mix(m.r,l.r,.4)));
  }`;
