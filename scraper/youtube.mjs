const BASE = "https://www.googleapis.com/youtube/v3/";

export class QuotaError extends Error {}

export async function api(path, params) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY is not set (see README)");
  const url = BASE + path + "?" + new URLSearchParams(params);
  for (let attempt = 0; ; attempt++) {
    let res, body;
    try {
      res = await fetch(url, { headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(20000) });
      body = await res.json();
    } catch (e) {
      if (attempt >= 3) throw e;
    }
    if (res?.ok && body) return body;
    const reason = body?.error?.errors?.[0]?.reason ?? "";
    if (/quotaExceeded|dailyLimitExceeded/.test(reason)) throw new QuotaError(body.error.message);
    const retryable = !res || res.status >= 500 || /rateLimitExceeded/i.test(reason);
    if (!retryable || attempt >= 3) {
      if (/rateLimitExceeded/i.test(reason)) throw new QuotaError(body.error.message);
      throw new Error(`YouTube API ${res?.status}: ${body?.error?.message ?? "bad response"}`);
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

export async function fetchDetails(ids) {
  const items = [];
  for (let i = 0; i < ids.length; i += 50) {
    const body = await api("videos", {
      part: "snippet,contentDetails,statistics,status,topicDetails",
      id: ids.slice(i, i + 50).join(","),
      maxResults: 50,
    });
    items.push(...(body.items ?? []));
  }
  return items;
}
