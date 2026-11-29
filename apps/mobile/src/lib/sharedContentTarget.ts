/** The fields of a shared message payload (messagesStore SharedContentPayload) read here. */
type SharedContentLike = { openIn?: string; provider?: string; postId?: string };

/**
 * Where a post shared into a chat opens. Pure helpers (no React Native), shared by the share
 * payload builder, the chat card and the chat's "Open" handler.
 */

/** TikTok video links have ids ending in "-tiktok-<video id>" (church and System Admin links). */
const TIKTOK_LINK_ID = /-tiktok-\d+$/;

/** "tiktok" for a TikTok post of the vertical feed (a public TikTok link), else "". */
export function sharedItemProvider(item: any): string {
  const display = String(item?.videoDisplayType || item?.provider || item?.platform || "").trim().toLowerCase();
  if (display === "tiktok") return "tiktok";
  const url = String(item?.videoUrl || item?.url || "").trim().toLowerCase();
  return /^https?:\/\/([a-z0-9-]+\.)*tiktok\.com\//.test(url) ? "tiktok" : "";
}

/** The shared post is a TikTok post (also messages saved before provider was stored). */
export function isTikTokSharedContent(shared: SharedContentLike | null | undefined): boolean {
  if (!shared) return false;
  if (String(shared.provider || "").toLowerCase() === "tiktok") return true;
  return TIKTOK_LINK_ID.test(String(shared.postId || "").trim());
}

/**
 * Opens in the full-screen vertical feed (on the exact post) instead of the Home Feed: anything shared
 * from that feed, and any TikTok post — also ones shared before the target was saved.
 */
export function isVerticalFeedSharedContent(shared: SharedContentLike | null | undefined): boolean {
  if (!shared) return false;
  if (shared.openIn === "vertical-feed") return true;
  return isTikTokSharedContent(shared);
}
