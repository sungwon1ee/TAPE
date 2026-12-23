import { regionOf } from "./asia.mjs";

// Which videos count as a "found tape".
export const RULES = {
  publishedAfter: "2005-04-01T00:00:00Z",
  publishedBefore: "2013-01-01T00:00:00Z",
  minSeconds: 5,
  maxSeconds: 120,
  maxViews: 100,
  maxPerChannel: 30, // the site should pick a channel first, then a clip
};

// Default file names that cameras of the era gave their clips. Someone who
// uploads "M2U00012" never typed a title, so these are nearly always raw footage.
const pad = (n, w) => String(n).padStart(w, "0");
const rnd = (max) => 1 + Math.floor(Math.random() * max);
// Share of searches that go to iPhone clips; the rest go to camcorders and digicams.
export const IPHONE_SHARE = 0.5;

export const PATTERNS = {
  sonyHandycam: { make: () => `M2U${pad(rnd(900), 5)}`, re: /\bM2U\d{5}\b/i },
  sonyMah: { make: () => `MAH${pad(rnd(900), 5)}`, re: /\bMAH\d{5}\b/i },
  sonyMov: { make: () => `MOV${pad(rnd(900), 5)}`, re: /\bMOV\d{5}\b/i },
  canon: { make: () => `MVI ${pad(rnd(9999), 4)}`, re: /\bMVI[ _-]?\d{4}\b/i },
  sanyoXacti: { make: () => `SANY${pad(rnd(3000), 4)}`, re: /\bSANY\d{4}\b/i },
  nikon: { make: () => `DSCN${pad(rnd(9999), 4)}`, re: /\bDSCN\d{4}\b/i },
  dsc: { make: () => `DSC ${pad(rnd(9999), 4)}`, re: /\bDSC[ _-]?\d{4,5}\b/i },
  fuji: { make: () => `DSCF${pad(rnd(9999), 4)}`, re: /\bDSCF\d{4}\b/i },
  casio: { make: () => `CIMG${pad(rnd(9999), 4)}`, re: /\bCIMG\d{4}\b/i },
  panasonic: { make: () => `P10${rnd(6) - 1}${pad(rnd(999), 4)}`, re: /\bP1\d{6}\b/i },
  kodak: { make: () => `10${rnd(4) - 1} ${pad(rnd(9999), 4)}`, re: /^10\d[ _-]\d{4}\b/ },
  hp: { make: () => `HPIM${pad(rnd(5000), 4)}`, re: /\bHPIM\d{4}\b/i },
  pentax: { make: () => `IMGP${pad(rnd(9999), 4)}`, re: /\bIMGP\d{4}\b/i },
  // iPhone "Send to YouTube" (2009-2012) kept the IMG_1234 name as the title.
  // Search with a space: "IMG_1234" returns almost nothing. Inspired by walzr.com/IMG_0001.
  iphone: { make: () => `IMG ${pad(rnd(9999), 4)}`, re: /^IMG[ _]\d{4}(\.(MOV|MP4|M4V))?$/i },
  pict: { make: () => `PICT${pad(rnd(5000), 4)}`, re: /\bPICT\d{4}\b/i },
  samsung: { make: () => `SDC1${pad(rnd(3000), 4)}`, re: /\bSDC\d{5}\b/i },
};

// Which camera a title came from.
export const cameraOf = (title) =>
  Object.keys(PATTERNS).find((name) => PATTERNS[name].re.test(title)) ?? null;

// Words that point to editing, music or a performance rather than a raw clip.
const PRODUCED = /music|song|cover\b|remix|edit|vimeo|x264|\bhd\b|slide ?show|time-?lapse|trailer|promo|\bmv\b|\bpv\b|\bcm\b|concert|\blive\b|band\b|guitar|piano|danc|sing(ing|s)?\b|karaoke|montage|movie maker|animoto|official|뮤직|음악|노래|연주|공연|콘서트|밴드|커버|편집|댄스|합창|재롱잔치|홍보|音楽|音樂|音乐|演奏|ライブ|歌|唱|カラオケ|コンサート|発表会|編集|スライド|曲|ダンス|踊|バンド|ピアノ|ギター|演唱|表演|剪輯|舞|宣傳/i;
const BROADCASTER = /\btv\b|\bmusic\b|records|studio|production|official|방송|公式|テレビ|電視/i;

// A title that is nothing but a camera's file name: nobody edited or named this clip.
export const isBareFilename = (title) => {
  const name = cameraOf(title);
  if (!name) return false;
  const rest = title.replace(PATTERNS[name].re, "").replace(/\.?(avi|mov|mp4|m4v|mpe?g|wmv|3gp|mts|m2ts|asf)\b/i, "");
  return /^[\s\d()._-]{0,6}$/.test(rest);
};

// Raw camera clips, plus East Asian titles with no sign of editing or music.
export const isRaw = (title, channel = "") =>
  isBareFilename(title) || (!!regionOf(title) && !PRODUCED.test(title) && !BROADCASTER.test(channel));

// Why a clip should stay off the tapes, judging by its preview frames (see look.mjs), or null.
// Someone or some animal in the picture outweighs a dull background.
export function lookReason(look) {
  if (look.bright < 60 || look.mean < 7) return "dark";
  if (look.change < 2.5) return "still picture";
  if (look.music >= 0.12) return "music";
  if (look.stage >= 0.25) return "stage";
  if (look.captions) return "captions";
  if (look.living || look.life >= 0.3) return null;
  if (look.screen >= 0.25) return "screen or paper";
  if (look.sharp < 4.5 && look.scene < 0.25) return "blur";
  if (look.life < 0.12 && look.utility >= 2) return "object";
  if (look.life < 0.08 && look.scene < 0.12) return "nothing to see";
  return null;
}

// How surely a person or an animal is in the clip: 2 plainly, all the way through; 1 for
// much of it; 0 hardly or not at all. The site plays the clips by this (see src/library.ts).
export function lifeOf(look) {
  if (look.life >= 0.6 || look.living === 3) return 2;
  return look.life >= 0.45 || look.living === 2 ? 1 : 0;
}

const MUSIC_CATEGORY = "10";
// YouTube's own guess at the subject, from the video itself: "Music", "Rock_music", "Performing_arts"...
const MUSIC_TOPIC = /music|performing_arts/i;

export function isoToSeconds(iso = "") {
  const m = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

// Returns null when usable, otherwise the reason it was rejected.
// `known` videos were already accepted once, so only playability is checked:
// a clip should not disappear because our own visitors pushed it past 100 views.
export function rejectReason(item, { known }) {
  const { status, snippet, contentDetails, statistics } = item;
  const seconds = isoToSeconds(contentDetails?.duration);
  if (status?.privacyStatus !== "public" || status?.uploadStatus !== "processed") return "unavailable";
  if (!status.embeddable) return "not embeddable";
  if (status.madeForKids) return "made for kids";
  if (contentDetails.contentRating?.ytRating === "ytAgeRestricted") return "age restricted";
  if (contentDetails.regionRestriction) return "region restricted";
  if (seconds < 1) return "duration";
  // YouTube's own category, tags and description catch clips whose title looks raw.
  if (snippet.categoryId === MUSIC_CATEGORY || contentDetails.licensedContent) return "music or licensed";
  if (item.topicDetails?.topicCategories?.some((url) => MUSIC_TOPIC.test(url))) return "music topic";
  if (PRODUCED.test([snippet.description?.slice(0, 500), ...(snippet.tags ?? [])].join(" "))) return "edited or music";
  if (known) return null;
  if (seconds < RULES.minSeconds || seconds > RULES.maxSeconds) return "duration";
  if (statistics?.viewCount === undefined) return "views hidden";
  if (Number(statistics.viewCount) > RULES.maxViews) return "too many views";
  if (snippet.publishedAt < RULES.publishedAfter || snippet.publishedAt >= RULES.publishedBefore) return "date";
  if (!isRaw(snippet.title, snippet.channelTitle)) return "title";
  return null;
}

export const toRow = (item, source) => ({
  videoId: item.id,
  title: item.snippet.title,
  channelId: item.snippet.channelId,
  channelTitle: item.snippet.channelTitle,
  publishedAt: item.snippet.publishedAt,
  durationSeconds: isoToSeconds(item.contentDetails.duration),
  viewCount: Number(item.statistics.viewCount),
  source,
  checkedAt: new Date().toISOString(),
});
