/**
 * Church Video Links: public YouTube / TikTok / Facebook links a church Pastor or Trusted Host
 * adds from More → Media → Video Links.
 *
 * They are ordinary video-link feed rows (source "system-admin-video-link", so the Home Feed,
 * Watch, covers and counts treat them exactly like System Admin links) with:
 * - churchId / ownerChurchId = the church (kristo_church_feed.church_id; no schema change),
 * - linkOwnerType "church" (avatar / name open the Church Overview, not a Video Account),
 * - id "church-video-{churchId}-{provider}-{videoId}".
 */

export const CHURCH_VIDEO_LINK_ID_PREFIX = "church-video-";
export const CHURCH_VIDEO_LINK_OWNER_TYPE = "church";

const CHURCH_ID_PATTERN = /^[A-Za-z0-9_.-]{1,80}$/;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{5,25}$/;
const PROVIDERS = ["youtube", "tiktok", "facebook"] as const;

export function isValidChurchIdForVideoLinks(churchId: unknown): boolean {
  const value = String(churchId || "").trim();
  return CHURCH_ID_PATTERN.test(value) && value !== "system-admin-global";
}

export function churchVideoLinkId(churchId: string, provider: string, videoId: string): string {
  return `${CHURCH_VIDEO_LINK_ID_PREFIX}${churchId}-${provider}-${videoId}`;
}

/** True for an id built by churchVideoLinkId (any church). */
export function isChurchVideoLinkId(id: unknown): boolean {
  const value = String(id || "").trim();
  if (!value.startsWith(CHURCH_VIDEO_LINK_ID_PREFIX)) return false;
  const rest = value.slice(CHURCH_VIDEO_LINK_ID_PREFIX.length);
  for (const provider of PROVIDERS) {
    const marker = `-${provider}-`;
    const at = rest.lastIndexOf(marker);
    if (at <= 0) continue;
    const churchId = rest.slice(0, at);
    const videoId = rest.slice(at + marker.length);
    if (isValidChurchIdForVideoLinks(churchId) && VIDEO_ID_PATTERN.test(videoId)) return true;
  }
  return false;
}

/** A video-link feed row owned by a church (not a System Admin global link). */
export function isChurchVideoLinkItem(item: any): boolean {
  if (String(item?.source || "") !== "system-admin-video-link") return false;
  if (String(item?.linkOwnerType || "").trim().toLowerCase() !== CHURCH_VIDEO_LINK_OWNER_TYPE) return false;
  return isValidChurchIdForVideoLinks(item?.churchId);
}

export type ChurchVideoLinkRole = "pastor" | "host" | null;

/**
 * Who may manage a church's video links: the church Pastor (actual Pastor or pastor role) and
 * Trusted Hosts (listed media hosts whose Church Live Control is not suspended). Ordinary
 * members (and church admins who are neither) may not.
 */
export function churchVideoLinkRole(access: {
  isActualChurchPastor?: boolean;
  hasPastorRole?: boolean;
  isMediaHost?: boolean;
}): ChurchVideoLinkRole {
  if (access?.isActualChurchPastor || access?.hasPastorRole) return "pastor";
  if (access?.isMediaHost) return "host";
  return null;
}

/** Pastor: every link of the church. Trusted Host: the links they added. */
export function canManageChurchVideoLink(role: ChurchVideoLinkRole, item: any, userId: string): boolean {
  if (role === "pastor") return true;
  if (role === "host") {
    const uid = String(userId || "").trim().toLowerCase();
    return Boolean(uid) && String(item?.createdBy || "").trim().toLowerCase() === uid;
  }
  return false;
}
