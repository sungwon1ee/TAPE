// Regenerates src/loading/ and public/loading/ from the site's own models (scripts/loading-art.ts). Needs a Mac with ffmpeg and cwebp, and `npm run dev` running.
// Start this, then paste the line it prints into the console of http://localhost:5188.
// `node scripts/loading-art.mjs flyer` makes the pictures of the introduction instead (scripts/flyer-art.ts).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 5199, OUT = new URL("../src/loading/", import.meta.url).pathname, FILM = new URL("../public/loading/", import.meta.url).pathname, FPS = 30;
const dir = mkdtempSync(join(tmpdir(), "tape-loading-"));
const flyer = process.argv[2] === "flyer";
console.log(flyer ? `{ const m = await import("/scripts/flyer-art.ts"); for (const [n, b] of Object.entries(await m.flyer())) await fetch("http://127.0.0.1:${PORT}/" + n, { method: "POST", body: b }); await fetch("http://127.0.0.1:${PORT}/done", { method: "POST" }); }` : `{ const m = await import("/scripts/loading-art.ts"), put = (n, b) => fetch("http://127.0.0.1:${PORT}/" + n, { method: "POST", body: b }); for (const [n, b] of Object.entries(await m.sheet())) await put(n, b); let i = 0; for (const f of m.film()) await put("f" + String(i++).padStart(3, "0"), f); await put("done", ""); }`);

function encode() {
  const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ["ignore", "inherit", "inherit"] });
  if (flyer) {
    run("cwebp", "-quiet", "-m", "6", "-q", "50", join(dir, "flyer-page.png"), "-o", join(OUT, "flyer-page.webp"));
    run("cwebp", "-quiet", "-m", "6", "-sharp_yuv", "-q", "80", "-alpha_q", "90", join(dir, "flyer-cut.png"), "-o", join(OUT, "flyer-cut.webp"));
    return;
  }
  const frames = ["-hide_banner", "-loglevel", "error", "-y", "-framerate", FPS, "-i", join(dir, "f%03d.png")].map(String);
  const colour = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
  const to709 = "scale=out_color_matrix=bt709:out_range=tv";
  // Safari only sees through HEVC, everyone else through VP9.
  run("ffmpeg", ...frames, "-vf", `${to709},format=yuva420p`, "-c:v", "libvpx-vp9", "-crf", "38", "-b:v", "0", "-deadline", "good", "-cpu-used", "1", "-row-mt", "1", "-auto-alt-ref", "0", ...colour, "-an", join(FILM, "cassette.webm"));
  run("ffmpeg", ...frames, "-vf", `premultiply=inplace=1,format=bgra`, "-c:v", "hevc_videotoolbox", "-allow_sw", "1", "-b:v", "900k", "-alpha_quality", "0.6", "-tag:v", "hvc1", ...colour, "-movflags", "+faststart", "-an", join(FILM, "cassette.mp4"));
  run("cwebp", "-quiet", "-m", "6", "-sharp_yuv", "-q", "80", "-alpha_q", "80", join(dir, "f000.png"), "-o", join(OUT, "cassette.webp"));
  run("cwebp", "-quiet", "-m", "6", "-q", "38", join(dir, "toner.png"), "-o", join(OUT, "toner.webp"));
  run("cwebp", "-quiet", "-m", "6", "-q", "50", "-alpha_q", "60", join(dir, "scuffs.png"), "-o", join(OUT, "scuffs.webp"));
}

const server = http.createServer((req, res) => {
  let body = "";
  req.setEncoding("utf8").on("data", (d) => (body += d)).on("end", () => {
    res.setHeader("Access-Control-Allow-Origin", "http://localhost:5188");
    res.end();
    const name = req.url.slice(1);
    if (req.method !== "POST" || !/^(toner|scuffs|title|done|flyer-page|flyer-cut|f\d{3})$/.test(name)) return;
    if (name === "title") return console.log(`\nThe title in index.html:\n${body}\n`);
    if (name !== "done") return writeFileSync(join(dir, `${name}.png`), Buffer.from(body.split(",")[1], "base64"));
    encode();
    rmSync(dir, { recursive: true });
    console.log("Done.");
    server.close();
    server.closeAllConnections();
  });
}).listen(PORT, "127.0.0.1");
