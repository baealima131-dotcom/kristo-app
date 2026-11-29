/**
 * Public metadata for a YouTube / TikTok / Facebook video link (official oEmbed / Data API /
 * Graph API only). Shared by the System Admin intake and Church Video Links; moved here from
 * app/api/system-admin/video-links/metadata/route.ts without behavior change.
 */
import {
  fetchFacebookOEmbedVideo,
  parseFacebookVideoUrl,
  type ParsedFacebookVideoLink,
} from "@/lib/facebookVideoLink";
import { fetchFacebookGraphVideoStats } from "@/lib/facebookGraphVideoStats";

export type Provider = "youtube" | "tiktok" | "facebook";

export function parseVideoUrl(
  raw: unknown
): { provider: Provider; url: URL; videoId: string; facebook?: ParsedFacebookVideoLink } | null {
  const facebook = parseFacebookVideoUrl(raw);
  if (facebook) {
    // The id is confirmed (and share links resolved) by Facebook's oEmbed response.
    return { provider: "facebook", url: new URL(facebook.url), videoId: facebook.videoId || "", facebook };
  }
  const value = String(raw || "").trim();
  if (!value || value.length > 2048) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be" || host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    let videoId = "";
    if (host === "youtu.be") videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (url.pathname === "/watch") videoId = url.searchParams.get("v") || "";
    else {
      const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
      videoId = match?.[1] || "";
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    return { provider: "youtube", url: new URL(`https://www.youtube.com/watch?v=${videoId}`), videoId };
  }

  if (host === "tiktok.com" || host === "m.tiktok.com") {
    const match = url.pathname.match(/^\/@[A-Za-z0-9._-]+\/video\/(\d+)(?:\/|$)/);
    if (!match) return null;
    return { provider: "tiktok", url: new URL(`https://www.tiktok.com${url.pathname}`), videoId: match[1] };
  }
  return null;
}

function safeCount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : null;
}

async function fetchJson(url: URL, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    const body = await response.json().catch(() => null);
    return { response, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Public YouTube video details from YouTube's official oEmbed endpoint (no API key needed).
 * Gives title, channel and thumbnail; date and counts need the YouTube Data API key.
 */
async function youtubeOEmbedMetadata(videoId: string) {
  const endpoint = new URL("https://www.youtube.com/oembed");
  endpoint.search = new URLSearchParams({
    url: `https://www.youtube.com/watch?v=${videoId}`,
    format: "json",
  }).toString();
  const { response, body } = await fetchJson(endpoint);
  if (response.status === 401 || response.status === 403) {
    throw Object.assign(new Error("Video hii ya YouTube haiwezi kuwekwa nje ya YouTube (embedding imezimwa au ni private)."), { status: 422 });
  }
  if (response.status === 404 || response.status === 400) {
    throw Object.assign(new Error("No public YouTube video was found at that link."), { status: 404 });
  }
  if (!response.ok || !body || typeof body !== "object") {
    throw Object.assign(new Error("YouTube metadata could not be loaded right now."), { status: 502 });
  }
  const authorUrl = typeof body.author_url === "string" && /^https:\/\/(www\.)?youtube\.com\//i.test(body.author_url)
    ? body.author_url
    : null;
  return {
    provider: "youtube" as const,
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: String(body.title || ""),
    creatorName: String(body.author_name || ""),
    creatorId: authorUrl,
    creatorProfileUrl: authorUrl,
    detectedLanguageCode: "",
    creatorAvatarUrl: null,
    thumbnailUrl: typeof body.thumbnail_url === "string" ? body.thumbnail_url : null,
    publishedAt: null,
    stats: { views: null, likes: null, comments: null },
    unavailableFields: ["publishedAt", "creatorAvatarUrl", "views", "likes", "comments"],
  };
}

export async function youtubeMetadata(videoId: string) {
  const key = String(process.env.YOUTUBE_DATA_API_KEY || "").trim();
  // Without the Data API key, fall back to oEmbed so links still work (no date or counts).
  if (!key) return youtubeOEmbedMetadata(videoId);

  const endpoint = new URL("https://www.googleapis.com/youtube/v3/videos");
  endpoint.search = new URLSearchParams({
    part: "snippet,statistics",
    id: videoId,
    key,
  }).toString();

  const { response, body } = await fetchJson(endpoint);
  if (!response.ok) {
    if (response.status === 403) {
      throw Object.assign(new Error("YouTube API imekataa ombi. Hakiki API key, API restrictions au quota."), { status: 503 });
    }
    throw Object.assign(new Error("YouTube metadata could not be loaded right now."), { status: 502 });
  }

  const item = Array.isArray(body?.items) ? body.items[0] : null;
  if (!item) throw Object.assign(new Error("No public YouTube video was found at that link."), { status: 404 });

  const snippet = item.snippet || {};
  const statistics = item.statistics || {};
  const stats = {
    views: safeCount(statistics.viewCount),
    likes: safeCount(statistics.likeCount),
    comments: safeCount(statistics.commentCount),
  };
  // YouTube answered but left a count out: the owner hid likes or turned comments off.
  const hiddenFields = (["likes", "comments"] as const).filter((field) => stats[field] === null);
  const channelId = String(snippet.channelId || "");
  let creatorAvatarUrl: string | null = null;

  if (channelId) {
    const channelsUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
    channelsUrl.search = new URLSearchParams({
      part: "snippet",
      id: channelId,
      key,
    }).toString();
    try {
      const channelResult = await fetchJson(channelsUrl, 6000);
      const channel = channelResult.body?.items?.[0];
      creatorAvatarUrl =
        channel?.snippet?.thumbnails?.high?.url ||
        channel?.snippet?.thumbnails?.medium?.url ||
        channel?.snippet?.thumbnails?.default?.url ||
        null;
    } catch {
      // Video metadata remains useful when the optional channel image is unavailable.
    }
  }

  return {
    provider: "youtube" as const,
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: String(snippet.title || ""),
    creatorName: String(snippet.channelTitle || ""),
    creatorId: channelId || null,
    creatorProfileUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : null,
    detectedLanguageCode: String(snippet.defaultAudioLanguage || snippet.defaultLanguage || "").slice(0, 16),
    creatorAvatarUrl,
    thumbnailUrl:
      item?.snippet?.thumbnails?.maxres?.url ||
      item?.snippet?.thumbnails?.standard?.url ||
      item?.snippet?.thumbnails?.high?.url ||
      item?.snippet?.thumbnails?.medium?.url ||
      item?.snippet?.thumbnails?.default?.url ||
      null,
    publishedAt: snippet.publishedAt ? String(snippet.publishedAt) : null,
    stats,
    unavailableFields: [
      ...(creatorAvatarUrl ? [] : ["creatorAvatarUrl"]),
      ...(snippet.publishedAt ? [] : ["publishedAt"]),
      ...(stats.views === null ? ["views"] : []),
      ...hiddenFields,
    ],
    hiddenFields,
  };
}

export async function tiktokMetadata(url: URL, videoId: string) {
  const endpoint = new URL("https://www.tiktok.com/oembed");
  endpoint.searchParams.set("url", url.toString());
  const { response, body } = await fetchJson(endpoint);
  if (!response.ok || !body || typeof body !== "object") {
    throw Object.assign(new Error("TikTok could not provide details for this public video link."), { status: 422 });
  }

  // TikTok's oEmbed may leave out author_url / author_name (it can answer with the player iframe
  // only). The public video link names the account (/@handle/video/{id}): use its profile page.
  const handle = url.pathname.match(/^\/(@[A-Za-z0-9._-]+)\/video\//)?.[1] || "";
  const authorUrl =
    typeof body.author_url === "string" && body.author_url
      ? body.author_url
      : handle
        ? `https://www.tiktok.com/${handle}`
        : null;
  return {
    provider: "tiktok" as const,
    videoId,
    url: url.toString(),
    title: String(body.title || ""),
    creatorName: String(body.author_name || handle || ""),
    creatorId: authorUrl,
    creatorProfileUrl: authorUrl,
    detectedLanguageCode: "",
    creatorAvatarUrl: null,
    thumbnailUrl: typeof body.thumbnail_url === "string" ? body.thumbnail_url : null,
    publishedAt: null,
    stats: { views: null, likes: null, comments: null },
    unavailableFields: ["publishedAt", "views", "likes", "comments"],
  };
}

export async function facebookMetadata(input: ParsedFacebookVideoLink, originalUrl: string) {
  const confirmed = await fetchFacebookOEmbedVideo(input, {
    accessToken: process.env.FACEBOOK_OEMBED_ACCESS_TOKEN,
  }).catch(() => null);
  if (!confirmed || !confirmed.videoId) {
    throw Object.assign(
      new Error("Facebook haikuthibitisha video hii kuwa ya umma. Video za private au zilizofutwa haziwezi kuongezwa."),
      { status: 422 }
    );
  }
  // Counts come only from Meta's Graph API, and only when the app's access allows it; a
  // missing value stays null (shown as unavailable) and never blocks the video.
  const graph = await fetchFacebookGraphVideoStats(confirmed.videoId, { timeoutMs: 5000 }).catch(() => null);
  const stats = { views: null, likes: graph?.likes ?? null, comments: graph?.comments ?? null };
  const publishedAt = graph?.publishedAt || confirmed.publishedAt;
  const unavailableFields = ["thumbnailUrl", "creatorAvatarUrl", "views"];
  if (stats.likes === null) unavailableFields.push("likes");
  if (stats.comments === null) unavailableFields.push("comments");
  if (!publishedAt) unavailableFields.push("publishedAt");
  return {
    provider: "facebook" as const,
    videoId: confirmed.videoId,
    url: confirmed.canonicalUrl,
    originalUrl,
    orientation: confirmed.vertical ? ("vertical" as const) : ("landscape" as const),
    title: confirmed.title,
    creatorName: confirmed.creatorName,
    creatorId: confirmed.creatorProfileUrl,
    creatorProfileUrl: confirmed.creatorProfileUrl,
    detectedLanguageCode: "",
    creatorAvatarUrl: null,
    // Facebook's oEmbed returns no thumbnail and no counts: never invent them.
    thumbnailUrl: null,
    publishedAt,
    stats,
    unavailableFields,
  };
}
