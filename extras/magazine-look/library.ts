import type { TapeStyle } from "./art";

export interface Clip {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  durationSeconds: number;
}

export interface TapeInfo extends TapeStyle {
  /** Name of the tape in public/tapes/index.json. */
  key: string;
}

export const TAPES: TapeInfo[] = [
  { key: "2008", name: "2008", sub: "2008년 홈비디오", color: "#d6361f", ink: "#fff4dd" },
  { key: "2009", name: "2009", sub: "2009년 홈비디오", color: "#1f4fa3", ink: "#fff4dd" },
  { key: "2010", name: "2010", sub: "2010년 홈비디오", color: "#2f7a55", ink: "#fff4dd" },
  { key: "2011", name: "2011", sub: "2011년 홈비디오", color: "#f2b62b", ink: "#1d1b1a" },
  { key: "2012", name: "2012", sub: "2012년 홈비디오", color: "#1d1b1a", ink: "#f2b62b" },
];

type Index = Record<string, { count: number; files: string[] }>;
let index: Promise<Index> | undefined;
export const loadIndex = () => (index ??= fetch("/tapes/index.json").then((r) => {
  if (!r.ok) throw new Error("tape index missing");
  return r.json() as Promise<Index>;
}));

const loaded = new Map<string, Clip[][]>();

/** Random person first, then one of their clips, so prolific uploaders do not take over. */
export async function randomClip(tape: string, avoid: Set<string>): Promise<Clip> {
  const { files } = (await loadIndex())[tape];
  const file = files[Math.floor(Math.random() * files.length)];
  let people = loaded.get(file);
  if (!people) {
    const clips: Clip[] = await fetch(`/tapes/${file}`).then((r) => r.json());
    const by = new Map<string, Clip[]>();
    for (const c of clips) {
      by.set(c.channelTitle, [...(by.get(c.channelTitle) ?? []), c]);
    }
    people = [...by.values()];
    loaded.set(file, people);
  }
  for (let i = 0; ; i++) {
    const own = people[Math.floor(Math.random() * people.length)];
    const clip = own[Math.floor(Math.random() * own.length)];
    if (!avoid.has(clip.videoId) || i > 30) return clip;
  }
}
