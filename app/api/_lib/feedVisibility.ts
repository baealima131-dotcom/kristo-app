import { isMediaScheduleFeedItem } from "@/lib/mediaScheduleLock";

/**
 * Feed visibility rules shared by the church / Home Feed route and the vertical video feed.
 * Moved unchanged from app/api/church/feed/route.ts (same behavior, now in one place).
 */

export function feedItemVisibility(item: any) {
  return String(item?.visibility || item?.audience || "public").toLowerCase();
}

/** Church tab/room: only the viewer's church (+ discoverability rules). */
export function isStrictChurchFeedDiscoverable(item: any, viewerChurchId: string) {
  const itemChurchId = String(item?.churchId || "").trim();
  const ownerCid = String(item?.ownerChurchId || "").trim();
  const viewerCid = String(viewerChurchId || "").trim();
  if (!viewerCid) return false;

  if (itemChurchId && itemChurchId !== viewerCid) {
    if (!ownerCid || ownerCid !== viewerCid) return false;
  }

  return isDiscoverableFeedItem(item, viewerChurchId);
}

export function isDeletedFeedItem(item: any) {
  if (item?.deleted === true) return true;
  if (String(item?.deletedAt || "").trim()) return true;
  const status = String(item?.status || item?.scheduleStatus || "").trim().toLowerCase();
  return status === "deleted";
}

export function isHiddenByReportsFeedItem(item: any) {
  // Also leaves out video links a System Admin hid from the Home Feed, and Church Video Links
  // the church itself hid (More → Media → Video Links).
  return item?.hiddenByReports === true || item?.hiddenBySystemAdmin === true || item?.hiddenByChurch === true;
}

export function isDiscoverableFeedItem(item: any, viewerChurchId: string) {
  if (isDeletedFeedItem(item)) return false;
  if (isHiddenByReportsFeedItem(item)) return false;

  const itemChurchId = String(item?.churchId || "").trim();
  const viewerCid = String(viewerChurchId || "").trim();

  if (isMediaScheduleFeedItem(item)) {
    return Boolean(viewerCid);
  }

  const visibility = feedItemVisibility(item);
  const member = Boolean(String(viewerChurchId || "").trim());

  if (visibility.includes("church")) {
    return member && itemChurchId === viewerCid;
  }

  if (member) {
    if (
      visibility.includes("public") ||
      visibility.includes("global") ||
      visibility.includes("members")
    ) {
      return true;
    }

    return itemChurchId === viewerCid;
  }

  return visibility.includes("public") || visibility.includes("global");
}
