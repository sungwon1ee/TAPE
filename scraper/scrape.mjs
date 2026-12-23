// node scrape.mjs collect [--searches=80] [--asia]
// node scrape.mjs channels [--pages=5] [--asia]
// node scrape.mjs import <old video_id.json>
// node scrape.mjs refresh
// node scrape.mjs look
// node scrape.mjs export
import fs from "node:fs";
import { IPHONE_SHARE, isRaw, lifeOf, lookReason, PATTERNS, RULES, rejectReason, toRow } from "./filters.mjs";
import { asiaQuery, regionOf } from "./asia.mjs";
import { lookAt, readLooks } from "./look.mjs";
import { api, fetchDetails, QuotaError } from "./youtube.mjs";

const POOL = new URL("./data/pool.json", import.meta.url);
const STATE = new URL("./data/state.json", import.meta.url);
const OUT = new URL("../public/tapes/", import.meta.url);
const SHARD = 1000;

const read = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback);
const write = (f, data, indent) => {
  const tmp = new URL(f.href + ".tmp");
  fs.writeFileSync(tmp, JSON.stringify(data, null, indent));
  fs.renameSync(tmp, f);
};

const pool = new Map(read(POOL, []).map((r) => [r.videoId, r]));
const state = read(STATE, { queries: {}, stats: {} });
state.countries ??= {}; // channelId -> country code, or "" when not set
state.channels ??= {}; // channelId -> clips added when its uploads were scanned
const perChannel = new Map();
for (const r of pool.values()) perChannel.set(r.channelId, (perChannel.get(r.channelId) ?? 0) + 1);

const region = (r) => regionOf(`${r.title} ${r.channelTitle}`, state.countries[r.channelId]);

function save() {
  const rows = [...pool.values()];
  write(POOL, rows, 1);
  write(STATE, state, 1);
}

const rawClips = () => [...pool.values()].filter((v) => v.durationSeconds >= 5 && isRaw(v.title, v.channelTitle));

// Leaves out clips whose preview frames show music, editing or nothing much. Where that is most
// of what someone filmed at concerts, the rest of their clips go too: same nights, same sound.
function sift(rows) {
  const looks = readLooks();
  const verdicts = new Map(rows.map((r) => [r, looks[r.videoId] ? lookReason(looks[r.videoId]) : "not looked at"]));
  const musical = new Map();
  for (const [r, why] of verdicts) {
    const n = musical.get(r.channelId) ?? { all: 0, music: 0 };
    n.all++;
    if (why === "music" || why === "stage") n.music++;
    musical.set(r.channelId, n);
  }
  const dropped = {};
  const good = rows.filter((r) => {
    const n = musical.get(r.channelId);
    const why = verdicts.get(r) ?? (n.music >= 3 && n.music / n.all >= 0.4 ? "music channel" : null);
    if (why) dropped[why] = (dropped[why] ?? 0) + 1;
    return !why;
  });
  return { good, dropped };
}

// Writes one tape per upload year, shuffled and split so the site loads a little at a time.
function exportTapes() {
  const tapes = {};
  // The pool keeps everything; only raw footage worth watching reaches the site.
  const { good, dropped } = sift(rawClips());
  if (!good.length) throw new Error("no clip has been looked at yet: run `scrape.mjs look` first");
  for (const r of good)
    (tapes[r.publishedAt.slice(0, 4)] ??= []).push(r);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const index = {}, looks = readLooks();
  for (const [name, rows] of Object.entries(tapes)) {
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    const files = [];
    for (let i = 0; i < rows.length; i += SHARD) {
      files.push(`${name}-${files.length}.json`);
      write(new URL(files.at(-1), OUT), rows.slice(i, i + SHARD).map(
        ({ videoId, title, channelTitle, publishedAt, durationSeconds }) =>
          ({ videoId, title, channelTitle, publishedAt, durationSeconds, life: lifeOf(looks[videoId]) })));
    }
    index[name] = { count: rows.length, files };
  }
  write(new URL("index.json", OUT), index, 1);
  return { clips: good.length, dropped };
}

function addItems(items, source, opts, tally) {
  let added = 0;
  for (const item of items) {
    let why = pool.has(item.id) ? "duplicate" : rejectReason(item, opts);
    const n = perChannel.get(item.snippet.channelId) ?? 0;
    if (!why && !opts.known && n >= RULES.maxPerChannel) why = "channel cap";
    if (why) { tally[why] = (tally[why] ?? 0) + 1; continue; }
    pool.set(item.id, toRow(item, source));
    perChannel.set(item.snippet.channelId, n + 1);
    added++;
  }
  return added;
}

// Mostly use the patterns that have been paying off, but keep trying the others.
function pickPattern() {
  if (Math.random() < IPHONE_SHARE) return "iphone";
  const names = Object.keys(PATTERNS).filter((n) => n !== "iphone");
  const untried = names.filter((n) => !state.stats[n]);
  if (untried.length) return untried[0];
  if (Math.random() < 0.3) return names[Math.floor(Math.random() * names.length)];
  const weights = names.map((n) => (state.stats[n].added + 1) / state.stats[n].searches);
  let x = Math.random() * weights.reduce((a, b) => a + b, 0);
  return names.find((_, i) => (x -= weights[i]) <= 0) ?? names[0];
}

async function collect(searches, asia) {
  const tally = {};
  const before = pool.size;
  for (let i = 0; i < searches; i++) {
    const name = asia ? "asia" : pickPattern();
    let query;
    do {
      const q = asia ? null : PATTERNS[name].make();
      query = asia ? asiaQuery() : { key: q, params: { q, publishedAfter: RULES.publishedAfter, publishedBefore: RULES.publishedBefore } };
    } while (state.queries[query.key] !== undefined);
    const found = await api("search", {
      part: "id", type: "video", maxResults: 50,
      videoDuration: "short", videoEmbeddable: "true", safeSearch: "strict",
      ...query.params,
    });
    const ids = (found.items ?? []).map((x) => x.id.videoId).filter(Boolean);
    const added = addItems(await fetchDetails(ids), name, { known: false }, tally);
    state.queries[query.key] = added;
    const s = (state.stats[name] ??= { searches: 0, found: 0, added: 0 });
    s.searches++; s.found += ids.length; s.added += added;
    save();
    console.log(`${i + 1}/${searches} ${query.key.padEnd(10)} found ${ids.length}, added ${added}, total ${pool.size}`);
  }
  return { added: pool.size - before, rejected: tally };
}

async function lookUpCountries() {
  const ids = [...new Set([...pool.values()].map((r) => r.channelId))].filter((c) => !(c in state.countries));
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const body = await api("channels", { part: "snippet", id: batch.join(","), maxResults: 50 });
    for (const id of batch) state.countries[id] = "";
    for (const c of body.items ?? []) state.countries[c.id] = c.snippet.country ?? "";
  }
  if (ids.length) save();
}

// People who uploaded one raw clip usually uploaded more. Reading a channel's
// uploads costs 1 quota unit per 50 videos and does not use up daily searches.
async function scanChannels(maxPages, asia) {
  await lookUpCountries();
  const asian = new Set([...pool.values()].filter(region).map((r) => r.channelId));
  const todo = [...new Set([...pool.values()].map((r) => r.channelId))].filter((c) => !(c in state.channels) && (!asia || asian.has(c)))
    .sort((a, b) => asian.has(a) - asian.has(b)); // taken from the end, so East Asia goes first
  const tally = {}, before = pool.size, total = todo.length;
  let done = 0, stop = null;
  const worker = async () => {
    while (todo.length && !stop) {
      const channel = todo.pop();
      try {
        const ids = [];
        let pageToken = "";
        for (let page = 0; page < maxPages; page++) {
          const body = await api("playlistItems", {
            part: "contentDetails", playlistId: "UU" + channel.slice(2), maxResults: 50,
            ...(pageToken && { pageToken }),
          });
          for (const { contentDetails: c } of body.items ?? []) {
            const inRange = c.videoPublishedAt >= RULES.publishedAfter && c.videoPublishedAt < RULES.publishedBefore;
            if (inRange && !pool.has(c.videoId)) ids.push(c.videoId);
          }
          pageToken = body.nextPageToken;
          if (!pageToken) break;
        }
        state.channels[channel] = addItems(await fetchDetails(ids), "channel", { known: false }, tally);
      } catch (e) {
        if (e instanceof QuotaError) { stop = e; break; }
        if (!/404/.test(e.message)) { stop = e; break; }
        state.channels[channel] = 0; // channel is gone or hides its uploads
      }
      if (++done % 250 === 0) { save(); console.log(`${done}/${total} channels, total ${pool.size}`); }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  save();
  if (stop) { exportTapes(); throw stop; }
  return { channels: done, added: pool.size - before, rejected: tally };
}

async function importOld(file) {
  const ids = [...new Set(JSON.parse(fs.readFileSync(file, "utf8")).map((v) => v.videoId))];
  const tally = {};
  const items = await fetchDetails(ids);
  const added = addItems(items, "unseen-v1", { known: true }, tally);
  save();
  return { input: ids.length, gone: ids.length - items.length, added, rejected: tally };
}

// Drops videos that have been deleted, made private or blocked from embedding.
async function refresh() {
  const items = new Map((await fetchDetails([...pool.keys()])).map((x) => [x.id, x]));
  const tally = {};
  for (const [id, row] of pool) {
    const item = items.get(id);
    const why = item ? rejectReason(item, { known: true }) : "gone";
    if (why) { pool.delete(id); tally[why] = (tally[why] ?? 0) + 1; }
    else pool.set(id, toRow(item, row.source));
  }
  save();
  return { kept: pool.size, removed: tally };
}

const [cmd, ...args] = process.argv.slice(2);
const asia = args.includes("--asia");
try {
  let result;
  if (cmd === "collect") {
    const n = Number(args.find((a) => a.startsWith("--searches="))?.split("=")[1] ?? 80);
    if (!Number.isInteger(n) || n < 1) throw new Error("--searches must be a positive whole number");
    result = await collect(n, asia);
  } else if (cmd === "channels") {
    const n = Number(args.find((a) => a.startsWith("--pages="))?.split("=")[1] ?? 5);
    if (!Number.isInteger(n) || n < 1) throw new Error("--pages must be a positive whole number");
    result = await scanChannels(n, asia);
  } else if (cmd === "import" && args[0]) result = await importOld(args[0]);
  else if (cmd === "refresh") result = await refresh();
  else if (cmd === "look") result = await lookAt(rawClips().map((r) => r.videoId));
  else if (cmd === "export") result = { pool: pool.size };
  else throw new Error("usage: scrape.mjs collect [--searches=N] [--asia] | channels [--pages=N] [--asia] | import <file> | refresh | look | export");
  console.log(result, exportTapes());
} catch (e) {
  console.error(e instanceof QuotaError ? `Quota used up; progress is saved. ${e.message}` : e.message);
  process.exitCode = 1;
}
