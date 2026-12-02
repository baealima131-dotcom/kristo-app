/**
 * TikTok video-link posts live only in the TikTok vertical feed (GET /api/video-accounts?feed=tiktok),
 * never in the Home Feed. A TikTok link post is a video-link row (source "system-admin-video-link":
 * System Admin links and Church Video Links alike) whose platform is TikTok — detected the same way
 * the TikTok vertical feed selects its posts (videoDisplayType, else provider).
 * YouTube / Facebook links, uploaded videos and every other post are not affected.
 */
export function isTikTokVideoLinkFeedItem(item: any): boolean {
  if (String(item?.source || "").trim().toLowerCase() !== "system-admin-video-link") return false;
  return String(item?.videoDisplayType || item?.provider || "").trim().toLowerCase() === "tiktok";
}
