// Looks at the three preview frames YouTube keeps of every clip (25%, 50% and 75% in) and
// notes what they show. The pictures are read on this Mac by look.swift and then deleted.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FILE = new URL("./data/looks.json", import.meta.url);
const BATCH = 1500;

// Apple's scene labels, grouped by what they say about a clip.
const LABELS = {
  music: "music musical_instrument concert singer guitar drum piano deejay orchestra nightclub microphone string_instrument speakers_music spotlight",
  stage: "performance dancing breakdancing ballet ballet_dancer theater entertainer auditorium cheerleading",
  screen: "screenshot television computer_monitor illustrations document handwriting",
  life: "people adult child baby teen crowd animal mammal canine feline dog cat bird fish ungulates horse reptile insect",
  scene: "outdoor land sky water liquid sport recreation vehicle automobile celebration fireworks pyrotechnics snow plant building street road amusement_park train aircraft fire underwater",
};
const GROUPS = Object.entries(LABELS).map(([name, words]) => [name, words.split(" ")]);

// Lettering low in the middle of the picture, where captions go. Fences and nets read as
// text too, but only as the same few characters over and over.
const isCaption = ({ s, x, y, w }) =>
  w > 0.25 && Math.abs(x - 0.5) < 0.08 && y < 0.25 && new Set(s.toLowerCase().match(/\p{L}/gu)).size >= 5;

export function summarise({ frames, change }) {
  const look = {};
  for (const [name, words] of GROUPS) {
    const total = frames.reduce((sum, f) => sum + Math.max(...words.map((w) => f.labels[w] ?? 0)), 0);
    look[name] = Math.round((total / 3) * 100) / 100;
  }
  const middle = (key) => frames.map((f) => f[key]).sort((a, b) => a - b)[1];
  return {
    ...look,
    living: frames.filter((f) => f.living > 0).length, // frames with a face, a body, a dog or a cat
    utility: frames.filter((f) => f.utility).length, // frames that look like a note or a receipt, not a memory
    captions: frames.filter((f) => f.text.some(isCaption)).length,
    bright: middle("bright"),
    mean: middle("mean"),
    sharp: middle("sharp"),
    change: Math.max(...change),
  };
}

export const readLooks = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {});

export function writeLooks(looks) {
  const tmp = new URL(FILE.href + ".tmp");
  fs.writeFileSync(tmp, "{\n" + Object.entries(looks).map(([id, l]) => `${JSON.stringify(id)}:${JSON.stringify(l)}`).join(",\n") + "\n}");
  fs.renameSync(tmp, FILE);
}

async function download(ids, dir) {
  const todo = ids.flatMap((id) => [1, 2, 3].map((k) => [id, k]));
  let failed = 0;
  await Promise.all(Array.from({ length: 100 }, async () => {
    while (todo.length) {
      const [id, k] = todo.pop();
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await fetch(`https://i.ytimg.com/vi/${id}/mq${k}.jpg`, { signal: AbortSignal.timeout(15000) });
          if (res.ok) fs.writeFileSync(path.join(dir, `${id}_${k}.jpg`), Buffer.from(await res.arrayBuffer()));
          else if (res.status !== 404) throw new Error(res.status);
          break;
        } catch {
          if (attempt >= 2) { failed++; break; }
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        }
      }
    }
  }));
  return failed;
}

const analyse = (tool, dir, ids) => new Promise((resolve, reject) => {
  const child = spawn(tool, [dir], { stdio: ["pipe", "pipe", "inherit"] });
  let out = "";
  child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
  child.on("error", reject);
  child.on("close", (code) => (code === 0
    ? resolve(out.split("\n").filter(Boolean).map((l) => JSON.parse(l)))
    : reject(new Error(`look.swift stopped with code ${code}`))));
  child.stdin.end(ids.join("\n") + "\n");
});

/** Looks at every clip that has not been looked at yet; progress is saved after each batch. */
export async function lookAt(ids) {
  const looks = readLooks();
  const todo = ids.filter((id) => !looks[id]);
  if (!todo.length) return { looked: 0, unseen: 0 };
  if (process.platform !== "darwin") throw new Error("look needs a Mac: look.swift uses Apple's Vision framework");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tape-look-"));
  let looked = 0, failed = 0;
  try {
    const tool = path.join(dir, "look");
    execFileSync("swiftc", ["-O", new URL("./look.swift", import.meta.url).pathname, "-o", tool], { stdio: ["ignore", "ignore", "inherit"] });
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      failed += await download(batch, dir);
      const parts = Array.from({ length: 5 }, (_, n) => batch.filter((_, j) => j % 5 === n)).filter((p) => p.length);
      for (const row of (await Promise.all(parts.map((p) => analyse(tool, dir, p)))).flat()) {
        looks[row.id] = summarise(row);
        looked++;
      }
      for (const f of fs.readdirSync(dir)) if (f.endsWith(".jpg")) fs.unlinkSync(path.join(dir, f));
      writeLooks(looks);
      console.log(`${Math.min(i + BATCH, todo.length)}/${todo.length} looked at`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { looked, unseen: todo.length - looked, failedDownloads: failed };
}
