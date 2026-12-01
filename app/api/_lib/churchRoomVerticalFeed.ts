import { isMediaScheduleFeedItem } from "@/lib/mediaScheduleLock";
import { isStrictChurchFeedDiscoverable } from "@/app/api/_lib/feedVisibility";

/**
 * My Church Room posts in the full-screen vertical feed (Home long-press), mixed with TikTok posts.
 * Phase 1: only Testimony and Announcement posts of the viewer's OWN church (no public posts of
 * other churches yet). Visibility uses the existing church-feed rule unchanged
 * (isStrictChurchFeedDiscoverable: own church only, deleted / report-hidden / church-hidden out),
 * plus the Home Feed's viewer moderation: authors the viewer blocked and churches the viewer hid.
 */

export type ChurchRoomVerticalKind = "testimony" | "announcement";

const MAX_CHURCH_ROOM_POSTS = 100;

function lower(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

/** Testimony / Announcement created in My Church Room, else null (Status and others stay out). */
export function churchRoomVerticalKind(item: any): ChurchRoomVerticalKind | null {
  const kinds = [lower(item?.postType), lower(item?.kind), lower(item?.source)];
  if (kinds.includes("testimony")) return "testimony";
  if (lower(item?.type) === "announcement" || kinds.includes("announcement")) return "announcement";
  return null;
}

/** The author of a feed row, read the same way the Home Feed does for blocked authors. */
export function churchRoomPostAuthorId(item: any): string {
  return String(item?.createdBy || item?.authorUserId || item?.ownerUserId || item?.postedByUserId || "").trim();
}

function postImages(item: any): string[] {
  const raw = Array.isArray(item?.images) && item.images.length ? item.images : Array.isArray(item?.mediaUrls) ? item.mediaUrls : [];
  const list = raw.map((u: unknown) => String(u || "").trim()).filter(Boolean);
  if (!list.length) {
    const single = String(item?.imageUrl || (lower(item?.mediaType) === "image" ? item?.mediaUri : "") || "").trim();
    if (single) list.push(single);
  }
  return list;
}

export function selectChurchRoomVerticalPosts(
  items: ReadonlyArray<any>,
  options: {
    viewerChurchId: string;
    blockedUserIds?: ReadonlySet<string>;
    hiddenChurchIds?: ReadonlySet<string>;
    limit?: number;
  }
): any[] {
  const viewerChurchId = String(options.viewerChurchId || "").trim();
  if (!viewerChurchId) return [];
  const blocked = options.blockedUserIds || new Set<string>();
  const hiddenChurches = options.hiddenChurchIds || new Set<string>();
  const seen = new Set<string>();
  const picked: any[] = [];
  for (const item of items) {
    const id = String(item?.id || "").trim();
    if (!id || seen.has(id)) continue;
    const kind = churchRoomVerticalKind(item);
    if (!kind) continue;
    if (isMediaScheduleFeedItem(item)) continue;
    // Own church only, with the existing church-feed visibility rules.
    if (String(item?.churchId || "").trim() !== viewerChurchId) continue;
    if (!isStrictChurchFeedDiscoverable(item, viewerChurchId)) continue;
    if (hiddenChurches.has(viewerChurchId.toUpperCase())) continue;
    const author = churchRoomPostAuthorId(item);
    if (author && blocked.has(author)) continue;
    const images = postImages(item);
    const text = String(item?.text || item?.body || item?.title || "").trim();
    if (!images.length && !text) continue;
    seen.add(id);
    picked.push({ ...item, verticalFeedType: "kristo", churchRoomKind: kind, verticalImages: images });
  }
  picked.sort((a, b) => String(b?.createdAt || "").localeCompare(String(a?.createdAt || "")));
  return picked.slice(0, Math.max(0, options.limit ?? MAX_CHURCH_ROOM_POSTS));
}
