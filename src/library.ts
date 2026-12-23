import type { TapeStyle } from "./art";

export interface Clip {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  durationSeconds: number;
  /** Is a person or an animal in it? 2 plainly, 1 for much of it, 0 hardly (scraper/filters.mjs). */
  life: 0 | 1 | 2;
}

export interface TapeInfo extends TapeStyle {
  /** Name of the tape in public/tapes/index.json: the year its clips were uploaded. */
  key: string;
}

export const TAPES: TapeInfo[] = [
  { key: "2008", name: "2008", color: "#e8e01c", ink: "#161514" },
  { key: "2009", name: "2009", color: "#d9482b", ink: "#f3eee2" },
  { key: "2010", name: "2010", color: "#2f6f8f", ink: "#f3eee2" },
  { key: "2011", name: "2011", color: "#1c1c1d", ink: "#e8e01c" },
  { key: "2012", name: "2012", color: "#b9b7b0", ink: "#161514" },
];

type Index = Record<string, { count: number; files: string[] }>;
let index: Promise<Index> | undefined;
export const loadIndex = () => (index ??= fetch(`${import.meta.env.BASE_URL}tapes/index.json`).then((r) => {
  if (!r.ok) throw new Error("tape index missing");
  return r.json() as Promise<Index>;
}));

/** How many of the clips after the opening ones show a person or an animal. */
const LIVELY_SHARE = 0.9;

/** The clips of each file by who uploaded them: plainly alive, alive at all, and the rest. */
interface Pools { opening: Clip[][]; lively: Clip[][]; quiet: Clip[][] }
const loaded = new Map<string, Pools>();

function byPerson(clips: Clip[]) {
  const by = new Map<string, Clip[]>();
  for (const c of clips) by.set(c.channelTitle, [...(by.get(c.channelTitle) ?? []), c]);
  return [...by.values()];
}

/**
 * Random person first, then one of their clips, so prolific uploaders do not take over.
 * An `opening` clip always has a person or an animal plainly in view.
 */
export async function randomClip(tape: string, avoid: Set<string>, opening: boolean): Promise<Clip> {
  const { files } = (await loadIndex())[tape];
  const file = files[Math.floor(Math.random() * files.length)];
  let pools = loaded.get(file);
  if (!pools) {
    const clips: Clip[] = await fetch(`${import.meta.env.BASE_URL}tapes/${file}`).then((r) => r.json());
    pools = {
      opening: byPerson(clips.filter((c) => c.life === 2)),
      lively: byPerson(clips.filter((c) => c.life > 0)),
      quiet: byPerson(clips.filter((c) => !c.life)),
    };
    loaded.set(file, pools);
  }
  const people = opening ? pools.opening : Math.random() < LIVELY_SHARE ? pools.lively : pools.quiet;
  for (let i = 0; ; i++) {
    const own = people[Math.floor(Math.random() * people.length)];
    const clip = own[Math.floor(Math.random() * own.length)];
    if (!avoid.has(clip.videoId) || i > 30) return clip;
  }
}
