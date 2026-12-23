// node review.mjs [count] [--asia]  -> scraper/data/review.html, a numbered sheet of random clips
import fs from "node:fs";
import { regionOf } from "./asia.mjs";
import { cameraOf } from "./filters.mjs";

const args = process.argv.slice(2);
const count = Number(args.find((a) => /^\d+$/.test(a)) ?? 48);
let pool = JSON.parse(fs.readFileSync(new URL("./data/pool.json", import.meta.url), "utf8"));
const statePath = new URL("./data/state.json", import.meta.url);
const countries = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")).countries ?? {} : {};
const region = (r) => regionOf(`${r.title} ${r.channelTitle}`, countries[r.channelId]);
if (args.includes("--asia")) pool = pool.filter(region);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Plain random channel, then random clip: the same way the site will pick.
const byChannel = Map.groupBy ? Map.groupBy(pool, (r) => r.channelId) : pool.reduce(
  (m, r) => m.set(r.channelId, [...(m.get(r.channelId) ?? []), r]), new Map());
const channels = [...byChannel.values()];
const picks = new Map();
while (picks.size < Math.min(count, channels.length)) {
  const clips = channels[Math.floor(Math.random() * channels.length)];
  if (!picks.has(clips[0].channelId)) picks.set(clips[0].channelId, clips[Math.floor(Math.random() * clips.length)]);
}

const cards = await Promise.all([...picks.values()].map(async (r, i) => {
  let src = "";
  try {
    const res = await fetch(`https://i.ytimg.com/vi/${r.videoId}/mqdefault.jpg`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) src = "data:image/jpeg;base64," + Buffer.from(await res.arrayBuffer()).toString("base64");
  } catch {}
  return `<a href="https://youtu.be/${r.videoId}" target="_blank" rel="noopener"><b>${i + 1}</b>` +
    (src ? `<img src="${src}" alt="">` : `<i>썸네일 없음</i>`) +
    `<p>${esc(r.title)}</p><small>${[region(r), cameraOf(r.title) ?? "mixed"].filter(Boolean).join(" · ")} · ${r.publishedAt.slice(0, 10)} · ${r.durationSeconds}초 · 조회 ${r.viewCount}</small></a>`;
}));

fs.writeFileSync(new URL("./data/review.html", import.meta.url), `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>영상 검토</title><style>
body{margin:24px;background:#efe9dc;color:#222;font:14px/1.4 -apple-system,sans-serif}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}
a{position:relative;background:#fff;padding:8px;color:inherit;text-decoration:none;box-shadow:0 1px 4px #0003}
img,i{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#222;color:#aaa}
b{position:absolute;left:0;top:0;background:#d8321f;color:#fff;padding:2px 9px;font-size:16px}
p{margin:8px 0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}small{color:#666}
</style><h1>랜덤 영상 ${cards.length}개 (전체 ${pool.length.toLocaleString()}개 중)</h1><main>${cards.join("\n")}</main></html>`);
console.log(cards.length, "clips,", cards.filter((c) => c.includes("<i>")).length, "without thumbnail");
