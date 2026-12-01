import { Platform } from "react-native";
import { feedRenderKey } from "./homeFeedRowKeys";
import {
  isFeedVideoItem,
  isOptimisticVideoUploadPost,
  isStandaloneAvatarFeedPost,
  isMediaScheduleFeedItem,
  resolveFeedItemAvatar,
} from "@/src/lib/homeFeedStore";
import { isHomeFeedReadyMediaItem } from "@/src/lib/mediaStatus";
import { avatarCacheBust, normalizeAvatarUpdatedAt } from "@/src/lib/avatarFreshness";
import {
  baseFeedId,
  parseSlotClockMs,
  parseSlotEndMs,
  parseSlotStartMs,
  resolveScheduleSlotVisualState,
} from "@/src/lib/scheduleSlotUtils";
import { isBrandedPosterUri, itemUsesBrandedVideoPoster } from "@/src/lib/brandedVideoPoster";
import { shouldRequestInferredPosterGuess } from "@/src/lib/posterGuessPolicy";
import { resolveCachedMediaPoster } from "@/src/lib/mediaPosterCache";
import { homeFeedAvatarUrlCacheKey } from "@/src/lib/homeFeedAvatarCache";
import { isKristoVerboseFeedDebug, isKristoVerboseFeedIdentityDebug, isKristoVerboseSlotTimeDebug } from "@/src/lib/kristoDebugFlags";
import { isChurchLiveControlScheduleFeedRow } from "@/src/lib/churchLiveControlSchedule";
import {
  logScheduleTopicTrace,
  resolveHomeFeedScheduleSlotLabels,
} from "@/src/lib/slotTopicUtils";
import {
  isHiddenInvalidHomeFeedSchedule,
  markHiddenInvalidHomeFeedSchedule,
} from "@/src/lib/homeFeedInvalidSchedules";
import {
  logHomeFeedScheduleExpired,
  logHomeFeedScheduleRemoved,
} from "@/src/lib/homeFeedScheduleLifecycle";
import { areAllScheduleSlotsExpired } from "@/src/lib/mediaScheduleSlotActive";
import {
  inferPosterUriFromVideoUrl,
  isInferredPosterUriForVideo,
  isLikelySyntheticPosterPath,
  isValidVideoPosterUri,
  resolveSavedFeedVideoPosterUri,
} from "@/src/lib/homeFeedPosterSavedUri";
import {
  homeFeedMediaUrl,
  resolveHomeFeedVideoUri,
  resolveStablePosterVideoUrl,
  resolveVideoUri,
} from "@/src/lib/homeFeedVideoUri";
import { resolveVideoDurationMs } from "@/src/lib/homeFeedVideoDuration";
import {
  logHomeFeedFirstRows,
  logHomeFeedPersonalOrder,
  logHomeFeedPersonalSeed,
  resetHomeFeedPersonalOrderIfNeeded,
  resolveHomeFeedPersonalOrderContext,
  sortRowsByPersonalSeed,
  arrangeHomeFeedVideoBlockFirst,
  homeFeedFreshnessSortMs,
  type HomeFeedPersonalOrderContext,
} from "@/src/lib/homeFeedPersonalOrder";
import { resolveMediaSlotTimeWindow } from "@/src/lib/mediaScheduleSlotTimes";
import { getSessionSync } from "@/src/lib/kristoSession";
import { peekProfileScreenCache } from "@/src/lib/screenDataCache";
import { tryRegisterStartupFirstVideoTarget } from "@/src/lib/homeFeedVideoPrime";
import { isHomeFeedInlineVideoAutoplayEnabled, type HomeFeedVideoOpenPayload } from "@/src/lib/homeFeedVideoMode";
import {
  getFrozenHomeFeedDisplayRows,
  isHomeFeedDisplayOrderFrozen,
} from "@/src/lib/homeFeedScrollStability";
import {
  peekHomeFeedDisplayOrderSync,
  saveHomeFeedDisplayOrderCache,
  isHomeFeedDisplayOrderCacheHydrateSettled,
} from "@/src/components/homeFeed/homeFeedDisplayOrderCache";
import { shouldRebuildHomeFeedDisplayOrder } from "@/src/lib/homeFeedRefreshReason";
import { resolveHomeFeedVideoDisplayType } from "@/src/lib/homeFeedVideoDisplayType";
import { facebookPagePictureUri } from "@/src/lib/facebookVideoLink";
import { isExternalVideoAccountLink } from "@/src/lib/videoAccountKey";

export {
  homeFeedMediaUrl,
  resolveHomeFeedVideoUri,
  resolveStablePosterVideoUrl,
  resolveVideoUri,
} from "@/src/lib/homeFeedVideoUri";
export { resolveVideoDurationMs } from "@/src/lib/homeFeedVideoDuration";
export {
  inferPosterUriFromVideoUrl,
  isInferredPosterUriForVideo,
  isLikelySyntheticPosterPath,
  isValidVideoPosterUri,
  resolveSavedFeedVideoPosterUri,
} from "@/src/lib/homeFeedPosterSavedUri";

const CHURCH_ROOM_MEMBER_SOURCES = new Set(["testimony", "post", "announcement", "counsel"]);

export type HomeFeedPostAccent = "default" | "testimony" | "announcement";

export function isChurchRoomMemberFeedPost(item: any) {
  const source = String(item?.source || "").trim().toLowerCase();
  const kind = String(item?.kind || "").trim().toLowerCase();
  return CHURCH_ROOM_MEMBER_SOURCES.has(source) || CHURCH_ROOM_MEMBER_SOURCES.has(kind);
}

export function resolveFeedPostKind(item: any): "testimony" | "announcement" | "post" | "counsel" | null {
  const source = String(item?.source || item?.kind || "").trim().toLowerCase();
  const type = String(item?.type || "").trim().toLowerCase();
  if (source === "testimony" || type === "testimony") return "testimony";
  if (source === "announcement" || type === "announcement") return "announcement";
  if (source === "counsel" || type === "counsel") return "counsel";
  if (isChurchRoomMemberFeedPost(item)) return "post";
  return null;
}

export function resolveFeedPostAccent(item: any): HomeFeedPostAccent {
  const kind = resolveFeedPostKind(item);
  if (kind === "testimony") return "testimony";
  if (kind === "announcement") return "announcement";
  return "default";
}

export type HomeFeedPostKindFilter = "testimony" | "announcement";

export function filterHomeFeedRowsByPostKind(
  rows: any[],
  kind: HomeFeedPostKindFilter | null
): any[] {
  if (!kind || !Array.isArray(rows)) return rows;
  return rows.filter((row) => resolveFeedPostKind(row) === kind);
}

const HOME_FEED_NON_VIDEO_SOURCES = new Set([
  "testimony",
  "announcement",
  "counsel",
  "prayer",
  "prayer_request",
  "prayer-request",
]);

/** Resolved playable video URL for Home Feed media-only rows (any upload shape). */
export function resolvePlayableHomeFeedMediaUrl(item: any): string {
  if (!item) return "";
  const fromVideoUri = resolveVideoUri(item);
  if (fromVideoUri) return fromVideoUri;

  for (const key of ["mediaVideoUrl", "playbackUrl"]) {
    const resolved = homeFeedMediaUrl(item?.[key]);
    if (resolved) return resolved;
  }

  const media = item?.media;
  if (media && typeof media === "object") {
    const mediaType = String(media.type || media.mediaType || "").trim().toLowerCase();
    if (mediaType === "video") {
      for (const key of ["url", "uri", "videoUrl", "playbackUrl", "mediaUrl"]) {
        const resolved = homeFeedMediaUrl(media[key]);
        if (resolved) return resolved;
      }
    }
  }

  for (const attachments of [item?.attachments, item?.payload?.attachments]) {
    if (!Array.isArray(attachments)) continue;
    for (const entry of attachments) {
      if (!entry || typeof entry !== "object") continue;
      const attType = String(entry.type || entry.mediaType || "").trim().toLowerCase();
      if (attType !== "video") continue;
      for (const key of ["url", "uri", "videoUrl", "playbackUrl", "mediaUrl"]) {
        const resolved = homeFeedMediaUrl(entry[key]);
        if (resolved) return resolved;
      }
    }
  }

  return "";
}

/** YouTube Home Feed: playable media only — excludes testimony, announcement, prayer, text-only posts. */
export function isHomeFeedYoutubeVideoMediaRow(item: any): boolean {
  if (!item) return false;
  // System admin video links: public YouTube, TikTok or Facebook pages played with official embeds.
  if (String(item?.source || "").trim().toLowerCase() === "system-admin-video-link") {
    try {
      const url = new URL(String(item?.videoUrl || item?.url || ""));
      return url.protocol === "https:" &&
        ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "tiktok.com", "www.tiktok.com", "m.tiktok.com", "www.facebook.com"].includes(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }
  if (isExplicitHomeFeedMediaScheduleRow(item)) return true;
  if (isMediaLiveSlotsHomeFeedRow(item)) return true;

  const source = String(item?.source || item?.kind || "")
    .trim()
    .toLowerCase();
  const type = String(item?.type || "")
    .trim()
    .toLowerCase();
  if (HOME_FEED_NON_VIDEO_SOURCES.has(source) || HOME_FEED_NON_VIDEO_SOURCES.has(type)) {
    return false;
  }

  return Boolean(resolvePlayableHomeFeedMediaUrl(item));
}

export function filterHomeFeedYoutubeStreamRows(rows: any[]): any[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(isHomeFeedYoutubeVideoMediaRow);
}

/** Align with backend `normalizeHomeFeedSearchQuery` (trim / lower / collapse spaces). */
export function normalizeHomeFeedSearchQuery(input: unknown): string {
  if (input == null || typeof input !== "string") return "";
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildHomeFeedSearchHaystack(item: any): string {
  const ministryName = String(
    item?.ministryName ||
      item?.ministry?.name ||
      item?.roomName ||
      item?.ministryTitle ||
      item?.ministryLabel ||
      ""
  ).trim();
  const parts = [
    resolvePostTitle(item),
    resolvePostBody(item),
    resolveChurchName(item),
    resolveMediaName(item),
    resolveFeedIdentityHeadline(item),
    resolveFeedPostTypeTitle(item),
    String(item?.authorName || item?.author?.name || ""),
    ministryName,
  ];
  return parts
    .map((part) => normalizeHomeFeedSearchQuery(part))
    .filter(Boolean)
    .join(" ");
}

export function filterHomeFeedRowsBySearchQuery(rows: any[], query: string): any[] {
  const needle = normalizeHomeFeedSearchQuery(query);
  if (!needle) return [];
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => buildHomeFeedSearchHaystack(row).includes(needle));
}

function looksLikeFeedAuthorId(value: unknown) {
  const v = String(value || "").trim();
  if (!v) return true;
  if (v === "Member" || v === "u-unknown") return true;
  if (/^u[-_]?/i.test(v)) return true;
  if (/^[a-f0-9-]{18,}$/i.test(v)) return true;
  if (v.length >= 20 && !v.includes(" ")) return true;
  return false;
}

function profileNameFromCache(userId: string) {
  const uid = String(userId || "").trim();
  if (!uid) return "";

  const cached = peekProfileScreenCache(uid);
  const profile = cached?.profile;
  if (!profile || typeof profile !== "object") return "";

  const candidates = [
    profile.fullName,
    profile.displayName,
    profile.name,
    profile.username,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    if (!looksLikeFeedAuthorId(candidate)) return candidate;
  }

  return "";
}

function resolveChurchRoomMemberAuthorName(item: any) {
  const createdBy = String(item?.createdBy || item?.authorUserId || "").trim();
  const candidates = [
    item?.authorName,
    item?.actorLabel,
    item?.postedByName,
    item?.displayName,
    item?.profileName,
    item?.fullName,
    item?.name,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    if (!looksLikeFeedAuthorId(candidate) && candidate !== createdBy) {
      return candidate;
    }
  }

  const cachedName = profileNameFromCache(createdBy);
  if (cachedName) return cachedName;

  const session = getSessionSync() as any;
  if (createdBy && createdBy === String(session?.userId || "").trim()) {
    const selfName = String(
      session?.displayName || session?.name || session?.fullName || ""
    ).trim();
    if (selfName && !looksLikeFeedAuthorId(selfName)) return selfName;
  }

  return "Member";
}

export function resolveFeedPostTypeTitle(item: any) {
  if (isBibleTestimonyPost(item)) return "BIBLE";
  const kind = resolveFeedPostKind(item);
  if (kind === "testimony") return "TESTIMONY";
  if (kind === "announcement") return "ANNOUNCEMENT";
  if (kind === "counsel") return "COUNSEL";
  if (kind === "post") return "POST";
  return "";
}

// Image URL keys a feed post may carry. Mirrors the backend's
// FEED_POST_IMAGE_FIELD_KEYS so announcement/testimony (and locally-merged /
// optimistic) image posts render regardless of which key holds the image URL,
// instead of falling back to the dark text card.
const POST_IMAGE_URI_KEYS = [
  "mediaUri",
  "imageUrl",
  "imageUri",
  "mediaUrl",
  "attachmentUrl",
  "photoUri",
  "photoUrl",
  "uploadedMediaUri",
  "coverImage",
  "coverImageUrl",
  "image",
  "photo",
  "url",
] as const;

function pushPostImageCandidate(values: string[], raw: unknown) {
  const v = String(raw || "").trim();
  if (v) values.push(v);
}

function collectAttachmentImageUris(attachments: unknown, values: string[]) {
  if (!Array.isArray(attachments)) return;
  for (const entry of attachments) {
    if (typeof entry === "string") {
      pushPostImageCandidate(values, entry);
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const att = entry as Record<string, unknown>;
    pushPostImageCandidate(values, att.url);
    pushPostImageCandidate(values, att.uri);
    pushPostImageCandidate(values, att.imageUrl);
    pushPostImageCandidate(values, att.mediaUrl);
    pushPostImageCandidate(values, att.publicUrl);
  }
}

/** Posts made from the Bible ("Post as Testimony"): payload origin "bible". */
export function isBibleTestimonyPost(row: any): boolean {
  if (!row || typeof row !== "object") return false;
  return String(row.origin || row.payload?.origin || "") === "bible";
}

function collectPostImageUriValues(row: any): string[] {
  const values: string[] = [];
  const roots = [row, row?.payload].filter((entry) => entry && typeof entry === "object");

  for (const root of roots) {
    for (const key of POST_IMAGE_URI_KEYS) {
      pushPostImageCandidate(values, root?.[key]);
    }
    if (Array.isArray(root?.images)) {
      for (const v of root.images) {
        pushPostImageCandidate(values, v);
      }
    }
    if (Array.isArray(root?.mediaUrls)) {
      for (const v of root.mediaUrls) {
        pushPostImageCandidate(values, v);
      }
    }
    collectAttachmentImageUris(root?.attachments, values);
  }

  return [...new Set(values)];
}

function isFeedPostImageUri(uri: unknown) {
  const value = String(uri || "").trim();
  if (!value) return false;
  if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(value)) return false;
  if (value.startsWith("data:image/")) return true;
  if (/^https?:\/\//i.test(value)) return true;
  if (value.includes("/uploads/media/")) return true;
  if (value.includes("/church-feed-images/")) return true;
  if (value.startsWith("/uploads/") && !/\/profile-avatars\//i.test(value)) return true;
  return false;
}

export function normalizeHomeFeedApiRow(row: any) {
  if (!row || typeof row !== "object") return row;

  const avatarUriCandidates = [
    row?.authorAvatarUri,
    row?.actorAvatarUri,
    row?.profileAvatarUri,
    row?.authorAvatar,
    row?.churchAvatarUri,
    row?.churchAvatarUrl,
    row?.avatarUri,
    row?.avatarUrl,
    row?.profileImage,
    row?.photoURL,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  const imageCandidates = collectPostImageUriValues(row).filter(
    (candidate) => !postImageUriMatchesAvatarCandidates(candidate, avatarUriCandidates)
  );

  let mediaUri = imageCandidates[0] || "";
  if (!mediaUri) {
    const rawPostMediaUri = collectPostImageUriValues(row).find(
      (candidate) =>
        candidate.includes("/uploads/media/") ||
        (/^https?:\/\//i.test(candidate) && !candidate.includes("/profile-avatars/"))
    );
    if (rawPostMediaUri) mediaUri = rawPostMediaUri;
  }
  const videoUrl = String(row?.videoUrl || "").trim();
  const next: any = {
    ...row,
    ...(Array.isArray(row?.images) ? { images: row.images } : {}),
    ...(Array.isArray(row?.mediaUrls) ? { mediaUrls: row.mediaUrls } : {}),
  };

  if (mediaUri) {
    next.mediaUri = mediaUri;
    if (!String(next?.imageUrl || "").trim()) next.imageUrl = mediaUri;
  }

  const mediaType = String(next?.mediaType || "").trim().toLowerCase();
  if (mediaUri && !videoUrl && mediaType !== "video" && !isFeedVideoItem(next)) {
    if (!mediaType || mediaType === "none") next.mediaType = "image";
  }

  if (isChurchRoomMemberFeedPost(next)) {
    if (!String(next?.type || "").trim()) next.type = "post";
    if (!String(next?.source || "").trim()) {
      next.source = String(next?.kind || "post").trim().toLowerCase() || "post";
    }
    if (mediaUri && !videoUrl && String(next?.mediaType || "").trim().toLowerCase() !== "video") {
      next.mediaType = "image";
    }
  }

  if (!String(next?.body || "").trim() && String(next?.text || "").trim()) {
    next.body = String(next.text).trim();
  }

  const authorName = String(
    next?.authorName || next?.actorLabel || next?.postedByName || next?.displayName || ""
  ).trim();
  const resolvedAuthorName = [
    next?.authorName,
    next?.actorLabel,
    next?.postedByName,
    next?.displayName,
  ]
    .map((value) => String(value || "").trim())
    .find((value) => value && !looksLikeFeedAuthorId(value));

  if (resolvedAuthorName) {
    next.authorName = resolvedAuthorName;
    next.actorLabel = resolvedAuthorName;
    next.postedByName = resolvedAuthorName;
    next.displayName = resolvedAuthorName;
  } else if (authorName && !looksLikeFeedAuthorId(authorName) && !String(next?.authorName || "").trim()) {
    next.authorName = authorName;
  }

  const authorAvatar = String(
    next?.authorAvatarUri ||
      next?.actorAvatarUri ||
      next?.profileAvatarUri ||
      next?.authorAvatar ||
      next?.avatarUri ||
      next?.avatarUrl ||
      next?.profileImage ||
      next?.photoURL ||
      ""
  ).trim();
  if (authorAvatar) {
    if (!String(next?.authorAvatarUri || "").trim()) next.authorAvatarUri = authorAvatar;
    // Video links: actorAvatarUri is the external creator's picture; never fill it (or the
    // profile picture) with the Kristo account that posted the link.
    if (String(next?.source || "").trim().toLowerCase() !== "system-admin-video-link") {
      if (!String(next?.actorAvatarUri || "").trim()) next.actorAvatarUri = authorAvatar;
      if (!String(next?.profileAvatarUri || "").trim()) next.profileAvatarUri = authorAvatar;
    }
  }

  const posterRaw = String(
    next?.posterUri ||
      next?.videoPosterUri ||
      next?.thumbnailUri ||
      next?.thumbnailUrl ||
      next?.posterUrl ||
      next?.coverUrl ||
      next?.firstFrameUrl ||
      next?.mediaPosterUri ||
      next?.previewUrl ||
      ""
  ).trim();
  if (posterRaw) {
    if (!String(next?.posterUri || "").trim()) next.posterUri = posterRaw;
    if (!String(next?.videoPosterUri || "").trim()) next.videoPosterUri = posterRaw;
    if (!String(next?.thumbnailUri || "").trim()) next.thumbnailUri = posterRaw;
  }

  return next;
}

export function resolveFeedIdentityHeadline(item: any) {
  if (isChurchRoomMemberFeedPost(item)) {
    return resolveChurchRoomMemberAuthorName(item);
  }
  return resolveChurchName(item);
}

export function resolveFeedIdentitySubline(item: any, whenLabel: string) {
  if (isChurchRoomMemberFeedPost(item)) {
    return whenLabel;
  }

  const mediaName = resolveMediaName(item);
  return [mediaName, whenLabel].filter(Boolean).join(" • ");
}

export type HomeFeedDisplayAvatar = {
  uri: string;
  backupUri: string;
  initial: string;
};

function homeFeedAvatarCacheBustAt(item: any) {
  return normalizeAvatarUpdatedAt(
    item?.churchAvatarUpdatedAt ?? item?.avatarUpdatedAt ?? item?.church?.avatarUpdatedAt
  );
}

function isHomeFeedChurchMediaPost(item: any) {
  if (isChurchRoomMemberFeedPost(item)) return false;

  const ownership = String(item?.ownershipType || "").trim().toLowerCase();
  if (ownership === "church" || ownership === "media") return true;

  const source = String(item?.source || "").toLowerCase();
  if (source.includes("media") || source === "media-upload") return true;

  if (String(item?.mediaName || "").trim() && String(item?.type || "").toLowerCase() === "video") {
    return true;
  }

  return false;
}

function homeFeedAvatarSourceFields(item: any, churchMediaFirst: boolean): unknown[] {
  const churchSources = [
    item?.churchAvatarUri,
    item?.churchAvatarUrl,
    item?.churchAvatar,
    item?.churchLogoUrl,
    item?.churchLogoUri,
    item?.churchLogo,
    item?.ownerChurchAvatarUri,
    item?.churchProfileImage,
    item?.churchImage,
    item?.church?.avatarUri,
    item?.church?.avatarUrl,
    item?.church?.logoUri,
    item?.church?.logoUrl,
    item?.church?.image,
  ];

  const mediaSources = [item?.mediaAvatarUri, item?.mediaLogoUrl, item?.mediaLogo];

  const authorSources = [
    item?.authorAvatarUri,
    item?.actorAvatarUri,
    item?.profileAvatarUri,
    item?.authorAvatar,
    item?.avatarUri,
    item?.avatarUrl,
    item?.profileImage,
    item?.photoURL,
  ];

  if (churchMediaFirst) {
    if (isChurchRoomMemberFeedPost(item)) {
      const authorHasAvatar = authorSources.some((raw) => String(raw || "").trim());
      if (authorHasAvatar) {
        return [...authorSources, ...churchSources, ...mediaSources];
      }
    }
    return [...churchSources, ...mediaSources, ...authorSources];
  }

  return [...authorSources, ...mediaSources, ...churchSources];
}

/** Comment avatars: keep data URLs and absolute http(s); only prefix relative upload paths. */
export function commentAvatarUrl(raw: unknown) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (v.startsWith("data:image/")) return v;
  if (/^https?:\/\//i.test(v)) return v;
  return homeFeedMediaUrl(v);
}

/** Active church media schedule row (media-live-slots) for Home Feed / Guest Claim / Live ring.
 *  Visible cross-church; claim eligibility uses the viewer's own church subscription. */
export function isMediaLiveSlotsHomeFeedRow(item: any): boolean {
  if (!item || isStandaloneAvatarFeedPost(item)) return false;
  if (isChurchLiveControlScheduleFeedRow(item)) return false;
  if (!isMediaScheduleFeedItem(item)) return false;

  const scheduleType = String(item?.scheduleType || "").toLowerCase();
  const source = String(item?.source || "").toLowerCase();
  const id = String(item?.id || "").toLowerCase();
  if (id.includes("__slot_") && !isHomeFeedExpandedScheduleSlotRow(item)) return false;
  if (id.startsWith("church-live-now-") || id.startsWith("media-live-now-")) return false;

  if (
    (item?.isLiveNow || item?.kind === "live") &&
    !scheduleType.includes("media-live-slots") &&
    !source.includes("media-schedule")
  ) {
    return false;
  }

  return true;
}

export function resolveHomeFeedActiveScheduleSlot(item: any, nowMs = Date.now()) {
  const slots = Array.isArray(item?.scheduleSlots) ? item.scheduleSlots : [];
  const active =
    slots.find((slot: any) => {
      const startMs = parseSlotStartMs(slot);
      if (!startMs || startMs <= 0) return false;

      const endMs = parseSlotEndMs(slot, startMs);
      return endMs > nowMs;
    }) || null;

  return active || slots[0] || null;
}

/** Schedule cards render outside the video autoplay pipeline. */
export function isHomeFeedScheduleCardRow(item: any, _nowMs = Date.now()): boolean {
  return isExplicitHomeFeedMediaScheduleRow(item) || isMediaLiveSlotsHomeFeedRow(item);
}

/** Phase-1 Home Feed rows: posts with media or text; media-live-slots schedule cards allowed. */
export function isPhase1HomeFeedPost(item: any): boolean {
  if (!item || isStandaloneAvatarFeedPost(item)) return false;
  if (isExplicitHomeFeedMediaScheduleRow(item)) return true;
  if (isMediaLiveSlotsHomeFeedRow(item)) return true;

  const scheduleType = String(item?.scheduleType || "").toLowerCase();
  if (scheduleType.includes("media-live-slots")) return true;

  if (isMediaScheduleFeedItem(item)) return false;

  const slots = Array.isArray(item?.scheduleSlots) ? item.scheduleSlots : [];
  if (slots.length > 0) return false;
  if (item?.isLiveNow || item?.kind === "live") return false;

  const id = String(item?.id || "");
  if (id.includes("__slot_")) return false;

  if (isOptimisticVideoUploadPost(item)) return true;

  const videoUrl = String(item?.videoUrl || "").trim();
  const mediaUri = String(item?.mediaUri || "").trim();
  const title = String(item?.title || "").trim();
  const body = String(item?.body || item?.text || "").trim();

  if (isFeedVideoItem(item) && videoUrl) return true;
  if (item?.mediaType === "video" && videoUrl) return true;
  if (item?.mediaType === "image" && mediaUri) return true;
  if (title || body) return true;

  return false;
}

function isLegacyScheduleFeedRow(item: any) {
  if (!item) return false;
  const slots = Array.isArray(item?.scheduleSlots) ? item.scheduleSlots : [];
  if (!slots.length && !isMediaScheduleFeedItem(item)) return false;
  return !isMediaLiveSlotsHomeFeedRow(item);
}

/** Church media schedule rows — bypass video upload / mediaStatus gates in Phase 1. */
export function isExplicitHomeFeedMediaScheduleRow(item: any): boolean {
  if (!item || isStandaloneAvatarFeedPost(item)) return false;
  if (isChurchLiveControlScheduleFeedRow(item)) return false;

  const scheduleType = String(item?.scheduleType || "").toLowerCase();
  const source = String(item?.source || "").toLowerCase();
  if (!scheduleType.includes("media-live-slots") || !source.includes("media-schedule")) {
    return false;
  }

  const id = String(item?.id || "").toLowerCase();
  if (id.includes("__slot_") && !isHomeFeedExpandedScheduleSlotRow(item)) return false;
  if (id.startsWith("church-live-now-") || id.startsWith("media-live-now-")) return false;

  return true;
}

export function filterPhase1FeedRows(rows: any[]) {
  const scheduleCandidates = rows.filter(
    (row) =>
      isExplicitHomeFeedMediaScheduleRow(row) ||
      isMediaLiveSlotsHomeFeedRow(row) ||
      isLegacyScheduleFeedRow(row)
  );
  const filtered = rows.filter((row) => {
    if (isExplicitHomeFeedMediaScheduleRow(row)) return true;
    if (isMediaLiveSlotsHomeFeedRow(row)) return true;
    if (!isHomeFeedReadyMediaItem(row)) return false;
    return isPhase1HomeFeedPost(row);
  });

  for (const row of scheduleCandidates) {
    const id = String(row?.id || "");
    if (filtered.some((item) => String(item?.id || "") === id)) continue;

    const reason = isLegacyScheduleFeedRow(row)
      ? "legacy_schedule_not_media_live_slots"
      : isExplicitHomeFeedMediaScheduleRow(row)
        ? "explicit_schedule_meta_but_not_in_filtered"
        : "phase1_home_feed_policy";

    console.log("KRISTO_SCHEDULE_FILTERED_OUT", {
      id,
      source: String(row?.source || ""),
      scheduleType: String(row?.scheduleType || ""),
      churchId: String(row?.churchId || ""),
      slotCount: Array.isArray(row?.scheduleSlots) ? row.scheduleSlots.length : 0,
      ownershipType: String(row?.ownershipType || ""),
      mediaStatus: String(row?.mediaStatus || row?.status || ""),
      reason,
      gate: "filterPhase1FeedRows",
    });
  }

  if (isKristoVerboseFeedDebug()) {
    const visibleSchedule = filtered.filter(
      (row) => isExplicitHomeFeedMediaScheduleRow(row) || isMediaLiveSlotsHomeFeedRow(row)
    );
    console.log("KRISTO_HOME_FEED_SCHEDULE_ROWS_VISIBLE", {
      visibleCount: visibleSchedule.length,
      feedCount: filtered.length,
      scheduleCandidateCount: scheduleCandidates.length,
      explicitScheduleCount: filtered.filter(isExplicitHomeFeedMediaScheduleRow).length,
      visibleScheduleIds: visibleSchedule.map((row) => String(row?.id || "")),
    });
  }

  return filtered;
}

/** Likes/comments API id — parent schedule for expanded slot cards. */
export function homeFeedScheduleEngagementId(item: any) {
  const parent = String(item?.parentScheduleId || item?.sourceScheduleId || "").trim();
  if (parent) return baseFeedId(parent);
  return baseFeedId(String(item?.id || item?.feedOriginId || ""));
}

/** Comment drawer / discussion API id — mirrors likes (parent schedule, not :slot:N row id). */
export function homeFeedCommentPostId(item: any) {
  return homeFeedScheduleEngagementId(item);
}

/** FlatList row key — unique per expanded slot card. */
export { feedRenderKey } from "./homeFeedRowKeys";

function resolveHomeFeedSlotNumber(slot: any, fallback: number) {
  const n = Number(slot?.slot || slot?.slotNumber || slot?.order || 0);
  return n > 0 ? n : fallback;
}

export function resolveHomeFeedSlotCardStatus(slot: any): "available" | "claimed" | "taken" {
  if (!slot) return "available";

  const slotStatus = String(slot?.status || "").toLowerCase().trim();
  if (slotStatus === "taken" || slotStatus === "closed") return "taken";
  if (slotStatus === "claimed") return "claimed";

  const claimedByObj =
    typeof slot?.claimedBy === "object" && slot?.claimedBy ? slot.claimedBy : null;
  const claimedByName = String(
    slot?.claimedByName || claimedByObj?.name || slot?.claimedBy || ""
  )
    .trim()
    .toLowerCase();

  const claimedByUserId = String(slot?.claimedByUserId || claimedByObj?.userId || "").trim();
  const isClaimed = Boolean(
    claimedByUserId ||
    slot?.claimed === true ||
    slot?.isClaimed === true ||
    (claimedByName && claimedByName !== "open")
  );

  if (!isClaimed) return "available";
  if (slotStatus === "live" || slot?.isLive === true) return "taken";
  return "claimed";
}

export function isHomeFeedExpandedScheduleSlotRow(item: any): boolean {
  return item?.homeFeedSlotExpanded === true || /:slot:\d+/i.test(String(item?.id || ""));
}

export function shouldExpandHomeFeedScheduleRow(row: any): boolean {
  if (!row || isHomeFeedExpandedScheduleSlotRow(row)) return false;
  return String(row?.scheduleType || "").toLowerCase().includes("media-live-slots");
}

function resolveHomeFeedSlotFeedIndex(slot: any, fallbackIndex: number) {
  const slotNumber = resolveHomeFeedSlotNumber(slot, fallbackIndex + 1);
  return Math.max(0, slotNumber - 1);
}

function logHomeFeedSlotExpiryDebug(
  scheduleId: string,
  slot: any,
  slotNumber: number,
  visual: NonNullable<ReturnType<typeof resolveScheduleSlotVisualState>>
) {
  if (!isKristoVerboseSlotTimeDebug()) return;
  console.log("KRISTO_HOME_SLOT_EXPIRY_DEBUG", {
    scheduleId,
    slotId: String(slot?.id || `${scheduleId}:slot:${slotNumber}`),
    slotNumber,
    startMs: visual.startMs,
    endMs: visual.endMs,
    phase: visual.phase,
    expired: visual.expired,
    rawStart: String(slot?.startTime || slot?.time || ""),
    rawEnd: String(slot?.endTime || ""),
    date: String(slot?.meetingDate || slot?.meetingDay || ""),
    startTime: String(slot?.startTime || slot?.time || ""),
    endTime: String(slot?.endTime || ""),
    durationMinutes: Number(slot?.durationMin || 0) || null,
  });
}

export function isHomeFeedMediaScheduleSourceRow(item: any) {
  return isExplicitHomeFeedMediaScheduleRow(item) || isMediaLiveSlotsHomeFeedRow(item);
}

export function homeFeedSlotHasValidTimeWindow(slot: any) {
  if (!slot) return false;
  const { startMs, endMs } = resolveMediaSlotTimeWindow(slot);
  return startMs > 0 && endMs > startMs;
}

/** Schedule rows need durable slot windows before Home Feed renders them. */
export function scheduleRowHasValidSlotTimes(row: any) {
  if (!isHomeFeedMediaScheduleSourceRow(row)) return true;
  const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots : [];
  if (!slots.length) return false;
  return slots.every((slot: any) => homeFeedSlotHasValidTimeWindow(slot));
}

function resolveHomeFeedScheduleSlotSortKey(row: any) {
  const slot = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots[0] : null;
  const slotNumber = Math.max(1, Number(row?.slotNumber || slot?.slot || slot?.slotNumber || 0));
  const { startMs } = resolveMediaSlotTimeWindow(slot);
  return { slotNumber, startMs: startMs > 0 ? startMs : Number.MAX_SAFE_INTEGER };
}

export function sortHomeFeedScheduleSlotRows(rows: any[]) {
  return [...rows].sort((a, b) => {
    const aKey = resolveHomeFeedScheduleSlotSortKey(a);
    const bKey = resolveHomeFeedScheduleSlotSortKey(b);
    if (aKey.slotNumber !== bKey.slotNumber) return aKey.slotNumber - bKey.slotNumber;
    return aKey.startMs - bKey.startMs;
  });
}

/** One Home Feed card per active/upcoming media-live-slots slot (expired slots omitted). */
export function expandHomeFeedScheduleIntoSlotRows(scheduleRow: any, nowMs = Date.now()): any[] {
  if (shouldExpandHomeFeedScheduleRow(scheduleRow) && !scheduleRowHasValidSlotTimes(scheduleRow)) {
    if (isKristoVerboseSlotTimeDebug()) {
      console.log("KRISTO_HOME_FEED_SCHEDULE_DEFERRED_INVALID_TIME", {
        scheduleId: String(scheduleRow?.id || ""),
        slotCount: Array.isArray(scheduleRow?.scheduleSlots) ? scheduleRow.scheduleSlots.length : 0,
      });
    }
    return [];
  }

  if (!shouldExpandHomeFeedScheduleRow(scheduleRow)) {
    if (isHomeFeedExpandedScheduleSlotRow(scheduleRow)) {
      const slot = Array.isArray(scheduleRow?.scheduleSlots)
        ? scheduleRow.scheduleSlots[0]
        : null;
      const slotFeedIndex = resolveHomeFeedSlotFeedIndex(
        slot,
        Math.max(0, Number(scheduleRow?.slotNumber || 1) - 1)
      );
      const visual =
        slot &&
        resolveScheduleSlotVisualState(slot, slotFeedIndex, nowMs, {
          slotId: String(slot?.id || scheduleRow?.id || ""),
        });
      if (visual?.expired) return [];
    }
    return [scheduleRow];
  }

  const scheduleId = baseFeedId(
    String(scheduleRow?.id || scheduleRow?.sourceScheduleId || "")
  );
  const slots = Array.isArray(scheduleRow?.scheduleSlots) ? scheduleRow.scheduleSlots : [];
  if (!scheduleId || !slots.length) return [];

  let expiryDebugLogged = 0;
  const activeSlots = slots
    .map((slot: any, index: number) => ({ slot, index }))
    .filter(({ slot, index }: { slot: any; index: number }) => {
      const slotNumber = resolveHomeFeedSlotNumber(slot, index + 1);
      const slotFeedIndex = resolveHomeFeedSlotFeedIndex(slot, index);
      const visual = resolveScheduleSlotVisualState(slot, slotFeedIndex, nowMs, {
        slotId: String(slot?.id || `${scheduleId}:slot:${slotNumber}`),
      });
      if (!visual) return false;
      if (expiryDebugLogged < 3) {
        logHomeFeedSlotExpiryDebug(scheduleId, slot, slotNumber, visual);
        expiryDebugLogged += 1;
      }
      return !visual.expired;
    });
  const removedCount = slots.length - activeSlots.length;
  if (removedCount > 0 && isKristoVerboseSlotTimeDebug()) {
    console.log("KRISTO_HOME_EXPIRED_SLOTS_FILTERED", {
      scheduleId,
      removedCount,
      keptCount: activeSlots.length,
    });
  }
  if (!activeSlots.length) return [];

  activeSlots.sort((a: any, b: any) => {
    const aNum = resolveHomeFeedSlotNumber(a.slot, a.index + 1);
    const bNum = resolveHomeFeedSlotNumber(b.slot, b.index + 1);
    if (aNum !== bNum) return aNum - bNum;
    const aStart = resolveMediaSlotTimeWindow(a.slot).startMs;
    const bStart = resolveMediaSlotTimeWindow(b.slot).startMs;
    return aStart - bStart;
  });

  const expanded = activeSlots.map(
    ({ slot, index }: { slot: any; index: number }, displayIndex: number) => {
    const displayNumber = displayIndex + 1;
    const slotFeedIndex = displayIndex;
    return {
      ...scheduleRow,
      id: `${scheduleId}:slot:${String(slot?.id || displayNumber)}`,
      feedOriginId: `${scheduleId}:slot:${String(slot?.id || displayNumber)}`,
      parentScheduleId: scheduleId,
      sourceScheduleId: scheduleId,
      scheduleSlots: [slot],
      slotNumber: displayNumber,
      homeFeedSlotExpanded: true,
      parentScheduleSlotCount: activeSlots.length,
      slotFeedIndex,
      source: String(scheduleRow?.source || "media-schedule"),
      scheduleType: String(scheduleRow?.scheduleType || "media-live-slots"),
    };
  });

  if (isKristoVerboseFeedDebug()) {
    console.log("KRISTO_HOME_FEED_SCHEDULE_EXPANDED", {
      scheduleId,
      slotCount: activeSlots.length,
      expandedCount: expanded.length,
      expiredFiltered: removedCount,
    });
  }

  if (expanded.length > 0) {
    const sample = expanded[0];
    const sampleSlot = Array.isArray(sample?.scheduleSlots) ? sample.scheduleSlots[0] : null;
    if (sampleSlot) {
      const mapped = resolveHomeFeedScheduleSlotLabels(sample, sampleSlot);
      logScheduleTopicTrace("home_feed_api_mapped", {
        scheduleId,
        itemTopic: String(sample?.topic || ""),
        itemScheduleTopic: String(sample?.scheduleTopic || ""),
        slotParentTopic: String(sampleSlot?.parentTopic || ""),
        slotScheduleTopic: String(sampleSlot?.scheduleTopic || ""),
        slotSlotTopic: String(sampleSlot?.slotTopic || ""),
        slotName: String(sampleSlot?.name || ""),
        mappedTitle: mapped.title,
        mappedSubtitle: mapped.subtitle,
        topicSource: mapped.topicSource,
      });
    }
  }

  return expanded;
}

export function readFeedItemLikedByMe(item: any) {
  return item?.likedByMe === true || item?.liked === true;
}

export function hydrateFeedRowLikes(
  rows: any[],
  serverLikeByPostId: Record<string, { likedByMe: boolean; likeCount: number }>
) {
  return rows.map((item) => {
    const postId = homeFeedScheduleEngagementId(item);
    const server = postId ? serverLikeByPostId[postId] : undefined;
    const itemLikedByMe = readFeedItemLikedByMe(item);
    const likedByMe = server?.likedByMe === true || itemLikedByMe;
    const likeCount = Math.max(Number(item?.likeCount || 0), Number(server?.likeCount || 0));

    if (
      item?.likedByMe === likedByMe &&
      item?.liked === likedByMe &&
      Number(item?.likeCount || 0) === likeCount
    ) {
      return item;
    }

    return {
      ...item,
      likedByMe,
      liked: likedByMe,
      likeCount,
    };
  });
}

function homeFeedScheduleSlotCount(item: any) {
  return Array.isArray(item?.scheduleSlots) ? item.scheduleSlots.length : 0;
}

function pickRicherHomeFeedRow(prev: any, next: any) {
  const prevImage = resolvePostImageUri(prev);
  const nextImage = resolvePostImageUri(next);
  if (nextImage && !prevImage) return next;
  if (prevImage && !nextImage) return prev;

  const prevIsSchedule = isHomeFeedMediaScheduleSourceRow(prev);
  const nextIsSchedule = isHomeFeedMediaScheduleSourceRow(next);
  if (prevIsSchedule || nextIsSchedule) {
    const prevValid = scheduleRowHasValidSlotTimes(prev);
    const nextValid = scheduleRowHasValidSlotTimes(next);
    if (prevValid !== nextValid) return nextValid ? next : prev;
  }

  const prevSlots = homeFeedScheduleSlotCount(prev);
  const nextSlots = homeFeedScheduleSlotCount(next);
  if (nextSlots !== prevSlots) return nextSlots > prevSlots ? next : prev;

  const prevTs = Date.parse(String(prev?.updatedAt || prev?.createdAt || "")) || 0;
  const nextTs = Date.parse(String(next?.updatedAt || next?.createdAt || "")) || 0;
  return nextTs >= prevTs ? next : prev;
}

function homeFeedPostSortMs(row: any) {
  return Date.parse(String(row?.createdAt || row?.updatedAt || "")) || 0;
}

type HomeFeedRowBucket = "global_media" | "church_media" | "church_post" | "schedule" | "live";

const HOME_FEED_POST_INTERLEAVE_PATTERN: Array<
  Exclude<HomeFeedRowBucket, "schedule" | "live">
> = ["global_media", "church_media", "church_post"];

export function homeFeedRowChurchId(row: any) {
  return String(row?.churchId || row?.ownerChurchId || "").trim();
}

export function isHomeFeedLivestreamRow(row: any) {
  if (!row) return false;
  const id = String(row?.id || "").toLowerCase();
  if (id.startsWith("church-live-now-") || id.startsWith("media-live-now-")) return true;
  return (
    Boolean(row?.isLiveNow || row?.kind === "live") && !isMediaLiveSlotsHomeFeedRow(row)
  );
}

function classifyHomeFeedPostRowBucket(row: any, viewerChurchId: string): HomeFeedRowBucket {
  if (isHomeFeedLivestreamRow(row)) return "live";
  if (isVideoPost(row)) {
    const cid = homeFeedRowChurchId(row);
    if (cid && viewerChurchId && cid !== viewerChurchId) return "global_media";
    return "church_media";
  }
  return "church_post";
}

function sortBucketByPersonalSeed(
  rows: any[],
  ctx: HomeFeedPersonalOrderContext,
  nowMs: number
) {
  return arrangeHomeFeedVideoBlockFirst(
    rows,
    ctx,
    (row) => feedRenderKey(row),
    (row) => homeFeedFreshnessSortMs(row, nowMs, isVideoPost(row)),
    10,
    4
  );
}

function pickInterleaveRow(
  bucket: Exclude<HomeFeedRowBucket, "schedule" | "live">,
  buckets: Record<Exclude<HomeFeedRowBucket, "schedule" | "live">, any[]>,
  lastChurchId: string
) {
  const list = buckets[bucket];
  if (!list.length) return null;

  if (!lastChurchId) {
    return list.shift() || null;
  }

  const altIdx = list.findIndex((row) => homeFeedRowChurchId(row) !== lastChurchId);
  const idx = altIdx >= 0 ? altIdx : 0;
  return list.splice(idx, 1)[0] || null;
}

/** User-seeded mix for normal posts (live handled in priority block). */
function interleaveHomeFeedPostRows(
  postRows: any[],
  viewerChurchId: string,
  personalCtx: HomeFeedPersonalOrderContext,
  nowMs: number
) {
  const sorted = sortBucketByPersonalSeed(postRows, personalCtx, nowMs);

  const videos = sorted.filter((row) => isVideoPost(row));
  const posts = sorted.filter((row) => !isVideoPost(row));

  const output = [...videos, ...posts];

  console.log("KRISTO_HOME_FEED_POST_ROWS_VIDEO_FIRST", {
    inputCount: postRows.length,
    outputCount: output.length,
    videos: videos.length,
    posts: posts.length,
    viewerChurchId: viewerChurchId || null,
    firstKinds: output.slice(0, 12).map((row) => isVideoPost(row) ? "video" : "post"),
    firstIds: output.slice(0, 12).map((row) => feedRenderKey(row) || String(row?.id || "")),
  });

  return output;
}


function sortHomeFeedLivePriorityRows(rows: any[]) {
  return [...rows].sort(
    (a, b) => homeFeedPostSortMs(b) - homeFeedPostSortMs(a)
  );
}

function buildHomeFeedPriorityLayout(
  liveRows: any[],
  scheduleRows: any[],
  personalizedPosts: any[],
  nowMs: number
) {
  return filterVisibleHomeFeedScheduleRows(
    [...liveRows, ...scheduleRows, ...personalizedPosts],
    nowMs
  );
}

let lastStableHomeFeedDisplayRows: any[] = [];

function isHomeFeedExpandedOrScheduleSlotRow(row: any) {
  return (
    isHomeFeedExpandedScheduleSlotRow(row) ||
    isHomeFeedScheduleCardRow(row) ||
    isHomeFeedMediaScheduleSourceRow(row)
  );
}

function mergePostsWithStableScheduleRows(
  liveRows: any[],
  personalizedPosts: any[],
  stableRows: any[],
  nowMs: number
) {
  const stableSchedules = sortHomeFeedScheduleSlotRows(
    filterVisibleHomeFeedScheduleRows(
      stableRows.filter(isHomeFeedExpandedOrScheduleSlotRow),
      nowMs
    )
  );
  if (!stableSchedules.length) {
    return buildHomeFeedPriorityLayout(liveRows, [], personalizedPosts, nowMs);
  }
  return buildHomeFeedPriorityLayout(liveRows, stableSchedules, personalizedPosts, nowMs);
}

function filterRenderableHomeFeedScheduleRows(rows: any[], source: "backend" | "local") {
  return rows.filter((row) => {
    if (!isHomeFeedMediaScheduleSourceRow(row)) return true;

    const scheduleId = String(row?.id || "").trim();
    if (scheduleId && isHiddenInvalidHomeFeedSchedule(scheduleId)) return false;
    if (scheduleRowHasValidSlotTimes(row)) return true;

    markHiddenInvalidHomeFeedSchedule(row, source);
    return false;
  });
}

/** Drop schedule slot rows whose shared visual helper resolves ended at build time. */
export function isHomeFeedScheduleSlotRowVisible(row: any, nowMs = Date.now()): boolean {
  if (!isHomeFeedScheduleCardRow(row)) return true;

  if (isHomeFeedExpandedScheduleSlotRow(row)) {
    const slot = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots[0] : null;
    if (!slot) return false;
    if (!homeFeedSlotHasValidTimeWindow(slot)) return false;
    const slotNumber = Math.max(1, Number(row?.slotNumber || 1));
    const slotFeedIndex = slotNumber - 1;
    const visual = resolveScheduleSlotVisualState(slot, slotFeedIndex, nowMs, {
      slotId: String(slot?.id || row?.id || ""),
    });
    return Boolean(visual && !visual.expired);
  }

  if (shouldExpandHomeFeedScheduleRow(row)) {
    return expandHomeFeedScheduleIntoSlotRows(row, nowMs).length > 0;
  }

  const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots : [];
  if (!slots.length) return false;

  return slots.some((slot: any, index: number) => {
    const slotNumber = resolveHomeFeedSlotNumber(slot, index + 1);
    const slotFeedIndex = resolveHomeFeedSlotFeedIndex(slot, index);
    const visual = resolveScheduleSlotVisualState(slot, slotFeedIndex, nowMs, {
      slotId: String(slot?.id || `${row?.id || ""}:slot:${slotNumber}`),
    });
    return Boolean(visual && !visual.expired);
  });
}

function resolveHomeFeedScheduleEndedAt(row: any): string | null {
  const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots : [];
  let lastEndMs = 0;
  for (const slot of slots) {
    const endMs = parseSlotEndMs(slot) || 0;
    if (endMs > lastEndMs) lastEndMs = endMs;
  }
  return lastEndMs > 0 ? new Date(lastEndMs).toISOString() : null;
}

function logHomeFeedScheduleRowExpired(row: any, nowMs: number, reason: string) {
  const scheduleId = String(
    row?.parentScheduleId || row?.sourceScheduleId || row?.id || ""
  ).trim();
  const churchId = homeFeedRowChurchId(row);
  if (!scheduleId) return;

  logHomeFeedScheduleExpired({
    scheduleId,
    churchId,
    reason,
    endedAt: resolveHomeFeedScheduleEndedAt(row),
  });
  logHomeFeedScheduleRemoved({
    scheduleId,
    churchId,
    source: "display_builder",
  });
}

export function filterVisibleHomeFeedScheduleRows(rows: any[], nowMs = Date.now()) {
  const filtered: any[] = [];

  for (const row of rows) {
    if (!isHomeFeedScheduleCardRow(row)) {
      filtered.push(row);
      continue;
    }

    if (isHomeFeedScheduleSlotRowVisible(row, nowMs)) {
      filtered.push(row);
      continue;
    }

    logHomeFeedScheduleRowExpired(
      row,
      nowMs,
      areAllScheduleSlotsExpired(row, nowMs) ? "all_slots_expired" : "no_visible_slots"
    );
  }

  if (rows.length !== filtered.length && isKristoVerboseSlotTimeDebug()) {
    console.log("KRISTO_HOME_EXPIRED_SLOTS_FILTERED", {
      removedCount: rows.length - filtered.length,
      keptCount: filtered.length,
      stage: "display_builder",
    });
  }

  return filtered;
}

const HOME_FEED_NEAR_LIVE_WINDOW_MS = 30 * 60 * 1000;

/** True when a church schedule slot is live now or starting within the near-live window. */
export function isHomeFeedActiveOrNearLiveChurchScheduleVisible(
  rows: any[],
  churchId: string,
  nowMs = Date.now()
): boolean {
  const cid = String(churchId || "").trim();
  if (!cid) return false;

  return rows.some((row) => {
    if (!isHomeFeedScheduleCardRow(row)) return false;

    const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots : [];
    const slot = slots[0];
    if (!slot) return false;

    const slotNumber = Math.max(
      1,
      Number(row?.slotNumber || slot?.slot || slot?.slotNumber || 1)
    );
    const visual = resolveScheduleSlotVisualState(slot, slotNumber - 1, nowMs, {
      slotId: String(slot?.id || row?.id || ""),
    });
    if (!visual || visual.expired) return false;
    if (visual.phase === "live") return true;

    const isLiveWindow =
      visual.startMs > 0 && visual.startMs <= nowMs && visual.endMs > nowMs;
    if (isLiveWindow) return true;

    if (visual.startMs > nowMs && visual.startMs - nowMs <= HOME_FEED_NEAR_LIVE_WINDOW_MS) {
      return true;
    }

    return false;
  });
}

function isHomeFeedClaimableScheduleSlot(
  slot: any,
  row: any,
  slotFeedIndex: number,
  nowMs: number
): boolean {
  if (!slot || !homeFeedSlotHasValidTimeWindow(slot)) return false;

  const locked = slot?.locked === true || slot?.isLocked === true;
  if (locked) return false;

  if (resolveHomeFeedSlotCardStatus(slot) !== "available") return false;

  const visual = resolveScheduleSlotVisualState(slot, slotFeedIndex, nowMs, {
    slotId: String(slot?.id || row?.id || ""),
  });
  if (!visual || visual.expired) return false;
  if (visual.phase === "ended") return false;

  return true;
}

/** Open media schedule slot rows a subscribed church member can claim (cross-church allowed). */
export function isHomeFeedClaimableSlotRow(
  row: any,
  viewerChurchId: string,
  _viewerUserId: string,
  nowMs = Date.now()
): boolean {
  if (!row || !isHomeFeedScheduleCardRow(row)) return false;

  if (!String(viewerChurchId || "").trim()) return false;
  if (!isHomeFeedScheduleSlotRowVisible(row, nowMs)) return false;

  const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots : [];
  if (!slots.length) return false;

  if (isHomeFeedExpandedScheduleSlotRow(row)) {
    const slot = slots[0];
    const slotNumber = Math.max(1, Number(row?.slotNumber || 1));
    return isHomeFeedClaimableScheduleSlot(slot, row, slotNumber - 1, nowMs);
  }

  return slots.some((slot: any, index: number) => {
    const slotFeedIndex = resolveHomeFeedSlotFeedIndex(slot, index);
    return isHomeFeedClaimableScheduleSlot(slot, row, slotFeedIndex, nowMs);
  });
}

export function filterHomeFeedClaimableSlotRows(
  rows: any[],
  targetChurchId: string,
  viewerUserId: string,
  nowMs = Date.now()
): any[] {
  return rows.filter((row) =>
    isHomeFeedClaimableSlotRow(row, targetChurchId, viewerUserId, nowMs)
  );
}

export function findFirstClaimableHomeFeedSlotIndex(
  rows: any[],
  targetChurchId: string,
  viewerUserId: string,
  nowMs = Date.now()
): number {
  return rows.findIndex((row) =>
    isHomeFeedClaimableSlotRow(row, targetChurchId, viewerUserId, nowMs)
  );
}

let lastHomeFeedBuildDigest = "";
let lastHomeFeedBuildResult: any[] = [];

let homeFeedViewerCanSeeMediaSlots: { churchId: string; value: boolean } | null = null;

/** Home Feed media slot visibility: viewer church member + active subscription. */
export function setHomeFeedViewerCanSeeMediaSlots(churchId: string, canSee: boolean) {
  homeFeedViewerCanSeeMediaSlots = {
    churchId: String(churchId || "").trim(),
    value: canSee,
  };
}

function resolveHomeFeedCanSeeMediaSlots(viewerChurchId: string): boolean {
  const cid = String(viewerChurchId || "").trim();
  if (!cid) return false;
  if (homeFeedViewerCanSeeMediaSlots?.churchId === cid) {
    return homeFeedViewerCanSeeMediaSlots.value;
  }
  return false;
}

function isHomeFeedMediaScheduleSlotDisplayRow(row: any): boolean {
  return (
    isHomeFeedScheduleCardRow(row) ||
    isHomeFeedExpandedScheduleSlotRow(row) ||
    isExplicitHomeFeedMediaScheduleRow(row) ||
    isMediaLiveSlotsHomeFeedRow(row)
  );
}

function homeFeedBuildDigest(
  backendRows: any[],
  localRows: any[],
  nowMs: number,
  personalSeedKey: string
) {
  const summarize = (rows: any[]) =>
    rows
      .map((row) => {
        const id = String(row?.id || "").trim();
        const slots = Array.isArray(row?.scheduleSlots) ? row.scheduleSlots.length : 0;
        const valid = isHomeFeedMediaScheduleSourceRow(row)
          ? scheduleRowHasValidSlotTimes(row)
            ? 1
            : 0
          : 2;
        return `${id}:${slots}:${valid}`;
      })
      .join("|");
  const scheduleTick = Math.floor(nowMs / 30_000);
  return `${personalSeedKey}::${summarize(backendRows)}::${summarize(localRows)}::${scheduleTick}`;
}

export function filterSameChurchHomeFeedScheduleRows(
  rows: any[],
  viewerChurchId: string
): any[] {
  const viewerCid = String(viewerChurchId || "").trim();
  if (!viewerCid) return rows;

  for (const row of rows) {
    if (!isHomeFeedScheduleCardRow(row) && !isHomeFeedExpandedScheduleSlotRow(row)) continue;

    const rowCid = homeFeedRowChurchId(row);
    if (rowCid && rowCid !== viewerCid) {
      console.log("KRISTO_HOME_FEED_CROSS_CHURCH_SLOT_VISIBLE", {
        viewerChurchId: viewerCid,
        scheduleChurchId: rowCid,
        scheduleId: String(row?.parentScheduleId || row?.sourceScheduleId || row?.id || ""),
        reason: "cross_church_claim_slot_v2",
      });
    }
  }

  return rows;
}

export function mergeCachedHomeFeedDisplayOrder(
  cachedDisplay: any[],
  backendRows: any[],
  localRows: any[],
  nowMs = Date.now()
) {
  const sanitizedBackendRows = filterRenderableHomeFeedScheduleRows(backendRows, "backend");
  const sanitizedLocalRows = filterRenderableHomeFeedScheduleRows(localRows, "local");
  return mergeCachedHomeFeedDisplayOrderInternal(
    cachedDisplay,
    sanitizedBackendRows,
    sanitizedLocalRows,
    nowMs
  );
}

function mergeCachedHomeFeedDisplayOrderInternal(
  cachedDisplay: any[],
  backendRows: any[],
  localRows: any[],
  nowMs: number
) {
  const freshById = new Map<string, any>();
  for (const row of [...backendRows, ...localRows]) {
    if (!row) continue;
    const id = feedRenderKey(row) || String(row?.id || "").trim();
    if (!id) continue;
    const prev = freshById.get(id);
    freshById.set(id, prev ? pickRicherHomeFeedRow(prev, row) : row);
  }

  const merged = cachedDisplay
    .map((row) => {
      const id = feedRenderKey(row) || String(row?.id || "").trim();
      if (!id) return row;
      const fresh = freshById.get(id);
      return fresh ? pickRicherHomeFeedRow(row, fresh) : row;
    })
    .filter((row) => {
      const id = feedRenderKey(row) || String(row?.id || "").trim();
      return Boolean(id && (freshById.has(id) || String(row?.localOnly || "").trim() === "1"));
    });

  return merged.length ? merged : cachedDisplay;
}

/** Merged Home Feed list: video/posts first, then active schedule slot cards. */
export function buildHomeFeedDisplayRows(
  backendRows: any[],
  localRows: any[],
  nowMs = Date.now(),
  opts?: { rebuildPersonalOrder?: boolean; rebuildReason?: string; force?: boolean }
) {
  if (isHomeFeedDisplayOrderFrozen()) {
    return getFrozenHomeFeedDisplayRows();
  }

  const rebuildPersonalOrder =
    opts?.rebuildPersonalOrder === true ||
    shouldRebuildHomeFeedDisplayOrder(String(opts?.rebuildReason || ""), opts?.force);

  const cachedDisplay = peekHomeFeedDisplayOrderSync();
  if (!rebuildPersonalOrder && cachedDisplay.length) {
    const sanitizedBackendRows = filterRenderableHomeFeedScheduleRows(backendRows, "backend");
    const sanitizedLocalRows = filterRenderableHomeFeedScheduleRows(localRows, "local");
    return mergeCachedHomeFeedDisplayOrderInternal(
      cachedDisplay,
      sanitizedBackendRows,
      sanitizedLocalRows,
      nowMs
    );
  }

  if (!isHomeFeedDisplayOrderCacheHydrateSettled()) {
    if (cachedDisplay.length) {
      const sanitizedBackendRows = filterRenderableHomeFeedScheduleRows(backendRows, "backend");
      const sanitizedLocalRows = filterRenderableHomeFeedScheduleRows(localRows, "local");
      return mergeCachedHomeFeedDisplayOrderInternal(
        cachedDisplay,
        sanitizedBackendRows,
        sanitizedLocalRows,
        nowMs
      );
    }
    return [];
  }

  if (!rebuildPersonalOrder && !cachedDisplay.length) {
    return [];
  }

  const sanitizedBackendRows = filterRenderableHomeFeedScheduleRows(backendRows, "backend");
  const sanitizedLocalRows = filterRenderableHomeFeedScheduleRows(localRows, "local");
  const personalCtx = resolveHomeFeedPersonalOrderContext(nowMs);
  resetHomeFeedPersonalOrderIfNeeded(personalCtx.seedKey);
  logHomeFeedPersonalSeed(personalCtx);

  const viewerChurchId = String((getSessionSync() as any)?.churchId || "").trim();
  const canSeeMediaSlots = resolveHomeFeedCanSeeMediaSlots(viewerChurchId);

  const digest = `${canSeeMediaSlots ? 1 : 0}::${homeFeedBuildDigest(
    sanitizedBackendRows,
    sanitizedLocalRows,
    nowMs,
    personalCtx.seedKey
  )}`;
  if (digest === lastHomeFeedBuildDigest && lastHomeFeedBuildResult.length) {
    return lastHomeFeedBuildResult;
  }

  const byId = new Map<string, any>();

  for (const row of [...sanitizedBackendRows, ...sanitizedLocalRows]) {
    if (!row) continue;
    const id = String(row?.id || "").trim();
    if (!id) continue;
    const prev = byId.get(id);
    byId.set(id, prev ? pickRicherHomeFeedRow(prev, row) : row);
  }

  const filtered = filterPhase1FeedRows(Array.from(byId.values()));

  // Stable schedule rows power More > Live Slots — never mixed into Home Feed display.
  if (canSeeMediaSlots) {
    const scheduleRows = filtered.filter(
      (row) => isExplicitHomeFeedMediaScheduleRow(row) || isMediaLiveSlotsHomeFeedRow(row)
    );
    const expandedScheduleRows = scheduleRows.flatMap((row) =>
      expandHomeFeedScheduleIntoSlotRows(row, nowMs)
    );
    const orderedScheduleRows = filterSameChurchHomeFeedScheduleRows(
      sortHomeFeedScheduleSlotRows(expandedScheduleRows),
      viewerChurchId
    );
    lastStableHomeFeedDisplayRows = orderedScheduleRows.filter((row) =>
      isHomeFeedScheduleSlotRowVisible(row, nowMs)
    );
  } else {
    lastStableHomeFeedDisplayRows = [];
  }

  const contentRows = filtered.filter(
    (row) =>
      !isExplicitHomeFeedMediaScheduleRow(row) &&
      !isMediaLiveSlotsHomeFeedRow(row) &&
      !isLegacyScheduleFeedRow(row) &&
      !isHomeFeedExpandedScheduleSlotRow(row) &&
      !isHomeFeedLivestreamRow(row)
  );
  const sortedContentRows = [...contentRows].sort(
    (a, b) => homeFeedPostSortMs(b) - homeFeedPostSortMs(a)
  );
  const personalizedPosts = interleaveHomeFeedPostRows(
    sortedContentRows,
    viewerChurchId,
    personalCtx,
    nowMs
  );
  let display = personalizedPosts.filter(
    (row) =>
      !isHomeFeedMediaScheduleSlotDisplayRow(row) && !isHomeFeedLivestreamRow(row)
  );

  const scheduleSlotCount = 0;

  logHomeFeedPersonalOrder(display, personalCtx, feedRenderKey);
  logHomeFeedFirstRows(display, feedRenderKey);

  const firstVideoRow = display.find((row) => isVideoPost(row));
  if (firstVideoRow && isHomeFeedInlineVideoAutoplayEnabled()) {
    const rowId = feedRenderKey(firstVideoRow) || String(firstVideoRow?.id || "").trim();
    const original = resolveVideoUri(firstVideoRow);
    const url = homeFeedMediaUrl(original) || original;
    if (rowId && url) tryRegisterStartupFirstVideoTarget(rowId, url);
  }

  if (canSeeMediaSlots) {
    display = display.filter((row) => !isHomeFeedMediaScheduleSlotDisplayRow(row));
  } else {
    display = display.filter((row) => !isHomeFeedMediaScheduleSlotDisplayRow(row));
  }

  lastHomeFeedBuildDigest = digest;
  lastHomeFeedBuildResult = display;

  if (display.length) {
    void saveHomeFeedDisplayOrderCache(display);
  }

  if (isKristoVerboseFeedDebug()) {
    const videoCount = display.filter((row) => isVideoPost(row)).length;
    console.log("KRISTO_HOME_FEED_ORDER_DEBUG", {
      videoCount,
      scheduleSlotCount,
      firstIds: display.slice(0, 8).map((row) => String(row?.id || "")),
      scheduleOrder: lastStableHomeFeedDisplayRows
        .slice(0, 12)
        .map((row) => Number(row?.slotNumber || 0) || null),
    });

    console.log("KRISTO_HOME_FEED_VISIBLE_DATA", {
      backendCount: backendRows.length,
      localCount: localRows.length,
      sanitizedLocalCount: sanitizedLocalRows.length,
      mergedCount: byId.size,
      filteredCount: filtered.length,
      scheduleSourceCount: lastStableHomeFeedDisplayRows.length,
      scheduleCount: lastStableHomeFeedDisplayRows.length,
      displayCount: display.length,
      videoCount,
      scheduleSlotCount,
      scheduleIds: lastStableHomeFeedDisplayRows.map((row) => String(row?.id || "")),
      scheduleSlotCounts: lastStableHomeFeedDisplayRows.map((row) =>
        homeFeedScheduleSlotCount(row)
      ),
      expandedScheduleIds: lastStableHomeFeedDisplayRows.map((row) => String(row?.id || "")),
    });
  }

  return display;
}

export function mergeFeedRowsDeterministic(backendRows: any[], localRows: any[]) {
  return buildHomeFeedDisplayRows(backendRows, localRows);
}

export function formatActionCount(value?: number) {
  const n = Math.max(0, Math.floor(Number(value || 0)));
  if (n >= 1_000_000) {
    const compact = n / 1_000_000;
    const digits = n >= 10_000_000 ? 0 : 1;
    return `${compact.toFixed(digits).replace(/\.0$/, "")}M`;
  }
  if (n >= 1000) {
    const compact = n / 1000;
    const digits = n >= 10_000 ? 0 : 1;
    return `${compact.toFixed(digits).replace(/\.0$/, "")}K`;
  }
  return String(n);
}

export function resolveFeedViewCount(item: any): number {
  const n = Number(
    item?.viewCount ?? item?.views ?? item?.stats?.views ?? item?.playCount ?? 0
  );
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function formatFeedViewLabel(item: any): string {
  const count = resolveFeedViewCount(item);
  if (count <= 0) return "";
  return `${formatActionCount(count)} views`;
}

export function formatFeedMetaLine(_item: any, whenLabel: string): string {
  return whenLabel;
}

export function resolveFeedChurchVerified(item: any): boolean {
  if (item?.churchVerified === true || item?.church?.verified === true) return true;
  if (item?.verified === true) return true;

  const ownership = String(item?.ownershipType || "").trim().toLowerCase();
  if (ownership === "church" || ownership === "media") return true;

  const source = String(item?.source || "").toLowerCase();
  return source.includes("media") || source === "media-upload";
}

export function formatFeedTimestamp(createdAt?: string) {
  const ms = Date.parse(String(createdAt || ""));
  if (!Number.isFinite(ms)) return "";

  const then = new Date(ms);
  const now = new Date();
  const sameCalendarDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameCalendarDay(then, now)) return "Today";

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameCalendarDay(then, yesterday)) return "Yesterday";

  const diff = Date.now() - ms;
  const days = Math.floor(diff / 86_400_000);
  if (days < 7) return `${days}d ago`;

  return then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function resolveChurchName(item: any) {
  return String(
    item?.churchName ||
      item?.churchLabel ||
      item?.church?.name ||
      item?.mediaChurchName ||
      "My Church"
  ).trim();
}

export function resolveMediaName(item: any) {
  return String(
    item?.mediaName ||
      item?.actorLabel ||
      item?.authorName ||
      item?.postedByName ||
      item?.displayName ||
      ""
  ).trim();
}

export function resolvePostTitle(item: any) {
  return String(item?.title || item?.postTitle || "").trim();
}

/** Video posts use title only — never fall back to caption/body text. */
export function resolveHomeFeedVideoTitle(item: any): string {
  const title = resolvePostTitle(item);
  if (title) return title;
  if (isVideoPost(item)) return "";
  return resolvePostBody(item);
}

export function resolvePostBody(item: any) {
  return String(item?.body || item?.text || item?.description || item?.caption || "").trim();
}

export function resolvePostAuthorName(item: any) {
  return resolveMediaName(item) || resolveChurchName(item);
}

export function resolvePostCaption(item: any) {
  const title = resolvePostTitle(item);
  const body = resolvePostBody(item);
  if (title && body && title !== body) return `${title}\n${body}`;
  return title || body;
}

export function resolveChurchRoomFeedCaption(item: any) {
  return resolvePostCaption(item);
}

function pickHomeFeedAvatarUri(raw: unknown, cacheBustAt?: number) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const base = commentAvatarUrl(trimmed);
  if (!base) return "";
  if (base.startsWith("file://") || base.startsWith("data:image/")) return base;
  const bust = Number(cacheBustAt || 0);
  return bust > 0 ? avatarCacheBust(base, bust) : base;
}

function isFacebookLinkRow(item: any) {
  return (
    String(item?.videoDisplayType || item?.provider || "").trim().toLowerCase() === "facebook" ||
    String(item?.id || "").startsWith("system-admin-video-facebook-")
  );
}

/** Church/media posts: church logo first; Church Room posts always use church avatar. */
/**
 * Video link: actorAvatarUri is saved as a copy of the creator's picture; older app builds copied
 * the posting account's picture into it (still in cached rows), so a value equal to
 * authorAvatarUri is not the creator's and is ignored.
 */
function externalCreatorAvatarCopy(item: any): string {
  const copy = String(item?.actorAvatarUri || "").trim();
  if (!copy) return "";
  const author = String(item?.authorAvatarUri || "").trim();
  return author && copy === author ? "" : copy;
}

export function resolveHomeFeedDisplayAvatar(item: any): HomeFeedDisplayAvatar {
  const churchRoomPost = isChurchRoomMemberFeedPost(item);
  const initial = String(resolveChurchName(item) || "K").trim().charAt(0).toUpperCase() || "K";
  const churchMediaFirst = churchRoomPost || isHomeFeedChurchMediaPost(item);
  const cacheBustAt = homeFeedAvatarCacheBustAt(item);
  // Church Video Links show their church (picture, name) like other church posts.
  const isExternalVideoAccount = isExternalVideoAccountLink(item);
  const sources = isExternalVideoAccount
    ? [
        // The creator's own picture only (actorAvatarUri is saved as a copy of it). Never the
        // Kristo account that posted the link (authorAvatarUri / avatarUri: the System Admin):
        // with no creator picture the creator's initial shows instead.
        item?.creatorAvatarUrl,
        externalCreatorAvatarCopy(item),
        // Facebook links: the Page's own public picture when the link names the Page; otherwise
        // the video's cover (admin upload, else saved thumbnail) stands in. Never an invented
        // picture; with none of these the initial of the real name shows.
        ...(isFacebookLinkRow(item)
          ? [facebookPagePictureUri(item), item?.facebookCoverUrl, item?.thumbnailUrl, item?.posterUrl]
          : []),
      ]
    : homeFeedAvatarSourceFields(item, churchMediaFirst);

  const uris: string[] = [];
  for (const raw of sources) {
    const uri = pickHomeFeedAvatarUri(raw, cacheBustAt);
    if (!uri || uris.includes(uri)) continue;
    uris.push(uri);
  }

  return {
    uri: uris[0] || "",
    backupUri: uris[1] || "",
    initial,
  };
}

export function resolveHomeFeedAvatarCacheKey(item: any): string {
  const churchRoomPost = isChurchRoomMemberFeedPost(item);
  const authorUserId = String(item?.createdBy || item?.authorUserId || "").trim();
  if (isExternalVideoAccountLink(item)) {
    const creatorKey = String(item?.creatorId || item?.creatorProfileUrl || item?.creatorName || "").trim();
    if (creatorKey) return `external-video-account:${creatorKey.toLowerCase()}`;
  }

  if (churchRoomPost && authorUserId) {
    return `user:${authorUserId}`;
  }

  const churchId = homeFeedRowChurchId(item);
  if (churchId) return `church:${churchId.toUpperCase()}`;

  if (authorUserId) return `user:${authorUserId}`;

  const { uri, backupUri } = resolveHomeFeedDisplayAvatar(item);
  const primary = String(uri || backupUri || "").trim();
  return primary ? homeFeedAvatarUrlCacheKey(primary) : "";
}

export type HomeFeedAvatarCacheContext = HomeFeedDisplayAvatar & {
  cacheKey: string;
  remoteUris: string[];
  avatarUpdatedAt: number;
};

export function resolveHomeFeedAvatarCacheContext(item: any): HomeFeedAvatarCacheContext {
  const display = resolveHomeFeedDisplayAvatar(item);
  const remoteUris = [display.uri, display.backupUri].filter(Boolean);
  // External video accounts (YouTube/TikTok/Facebook links) all share the system admin church id.
  // Without the creator's own picture, show the initial instead of any cached picture.
  if (remoteUris.length === 0 && isExternalVideoAccountLink(item)) {
    return { ...display, cacheKey: "", remoteUris, avatarUpdatedAt: homeFeedAvatarCacheBustAt(item) };
  }
  const cacheKey =
    resolveHomeFeedAvatarCacheKey(item) ||
    (display.uri ? homeFeedAvatarUrlCacheKey(display.uri) : "") ||
    (display.backupUri ? homeFeedAvatarUrlCacheKey(display.backupUri) : "");

  return {
    ...display,
    cacheKey,
    remoteUris,
    avatarUpdatedAt: homeFeedAvatarCacheBustAt(item),
  };
}

function summarizeFeedAvatarUri(uri: string, fallbackSource = "unknown") {
  const trimmed = String(uri || "").trim();
  if (!trimmed) {
    return { hasAvatar: false, avatarLength: 0, source: "none" as const };
  }
  if (trimmed.startsWith("data:image/")) {
    return { hasAvatar: true, avatarLength: trimmed.length, source: "data-url" as const };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { hasAvatar: true, avatarLength: trimmed.length, source: "remote" as const };
  }
  return { hasAvatar: true, avatarLength: trimmed.length, source: fallbackSource as "relative" };
}

export function logHomeFeedIdentityAvatarResolve(
  item: any,
  authorName: string,
  finalAvatarUri: string,
  backupAvatarUri?: string
) {
  if (!isKristoVerboseFeedIdentityDebug()) return;

  const final = summarizeFeedAvatarUri(finalAvatarUri, "final");
  const backup = summarizeFeedAvatarUri(backupAvatarUri || "", "backup");
  console.log("KRISTO_FEED_IDENTITY_AVATAR_RESOLVE", {
    postId: feedRenderKey(item),
    authorName,
    hasAuthorAvatarUri: Boolean(String(item?.authorAvatarUri || "").trim()),
    hasChurchAvatarUri: Boolean(String(item?.churchAvatarUri || "").trim()),
    hasMediaLogoUrl: Boolean(String(item?.mediaLogoUrl || item?.mediaLogo || "").trim()),
    churchAvatarUpdatedAt: item?.churchAvatarUpdatedAt ?? item?.avatarUpdatedAt ?? null,
    finalAvatar: final,
    backupAvatar: backup,
  });
}

export function resolvePostAvatar(item: any) {
  return resolveHomeFeedDisplayAvatar(item).uri;
}

function homeFeedAvatarUriCandidates(item: any): string[] {
  return [
    item?.authorAvatarUri,
    item?.actorAvatarUri,
    item?.profileAvatarUri,
    item?.authorAvatar,
    item?.churchAvatarUri,
    item?.churchAvatarUrl,
    item?.avatarUri,
    item?.avatarUrl,
    item?.profileImage,
    item?.photoURL,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function postImageUriMatchesAvatarCandidates(candidate: string, avatarCandidates: string[]) {
  const trimmed = String(candidate || "").trim();
  if (!trimmed) return true;
  if (
    trimmed.includes("/uploads/media/") ||
    trimmed.includes("/church-feed-images/") ||
    /\/feed-images\//i.test(trimmed)
  ) {
    return false;
  }
  if (/\/profile-avatars\//i.test(trimmed)) return true;
  const resolvedCandidate = homeFeedMediaUrl(trimmed);
  return avatarCandidates.some((avatar) => {
    if (!avatar) return false;
    if (avatar === trimmed) return true;
    return homeFeedMediaUrl(avatar) === resolvedCandidate;
  });
}

function isExplicitPostImageCandidate(row: any, candidate: string) {
  const trimmed = String(candidate || "").trim();
  if (!trimmed) return false;
  const resolved = homeFeedMediaUrl(trimmed);
  const keys = ["mediaUri", "imageUrl", "imageUri", "mediaUrl", "photoUrl"] as const;
  const roots = [row, row?.payload].filter((entry) => entry && typeof entry === "object");

  for (const root of roots) {
    for (const key of keys) {
      const value = String(root?.[key] || "").trim();
      if (!value) continue;
      if (value === trimmed || homeFeedMediaUrl(value) === resolved) return true;
    }
    if (Array.isArray(root?.images)) {
      for (const value of root.images) {
        const next = String(value || "").trim();
        if (next && (next === trimmed || homeFeedMediaUrl(next) === resolved)) return true;
      }
    }
  }

  return false;
}

function resolveExplicitPostImageUri(row: any): string {
  const mediaType = String(row?.mediaType || "").trim().toLowerCase();
  const churchRoomPost = isChurchRoomMemberFeedPost(row);
  if (mediaType === "video") return "";

  const candidates = collectPostImageUriValues(row);
  for (const raw of candidates) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) continue;
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(trimmed)) continue;
    if (/\/profile-avatars\//i.test(trimmed)) continue;

    const uri = homeFeedMediaUrl(trimmed);
    if (!uri) continue;
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(uri)) continue;

    if (
      mediaType === "image" ||
      churchRoomPost ||
      isExplicitPostImageCandidate(row, trimmed)
    ) {
      return uri;
    }
  }

  return "";
}

export function logImagePostRenderDiag(item: any, resolvedImageUri: string, isVideo: boolean) {
  const hasImageField = Boolean(
    String(item?.imageUrl || item?.imageUri || item?.mediaUri || item?.mediaUrl || item?.photoUrl || "").trim() ||
      (Array.isArray(item?.images) && item.images.length > 0) ||
      (Array.isArray(item?.attachments) && item.attachments.length > 0)
  );
  const shouldLog =
    isChurchRoomMemberFeedPost(item) ||
    String(item?.mediaType || "").trim().toLowerCase() === "image" ||
    hasImageField;

  if (!shouldLog) return;

  console.log("KRISTO_IMAGE_POST_RENDER_DIAG", {
    id: String(item?.id || "").trim() || null,
    kind: String(item?.kind || item?.source || "").trim() || null,
    type: String(item?.type || "").trim() || null,
    hasImageUrl: Boolean(String(item?.imageUrl || "").trim()),
    imageUrl: String(item?.imageUrl || "").trim() || null,
    imageUri: String(item?.imageUri || "").trim() || null,
    mediaUrl: String(item?.mediaUrl || "").trim() || null,
    photoUrl: String(item?.photoUrl || "").trim() || null,
    attachmentsCount: Array.isArray(item?.attachments) ? item.attachments.length : 0,
    imagesCount: Array.isArray(item?.images) ? item.images.length : 0,
    resolvedImageUri: resolvedImageUri || null,
    isVideo,
  });
}

function postImageUriMatchesAvatar(item: any, candidate: string) {
  if (isExplicitPostImageCandidate(item, candidate)) return false;
  return postImageUriMatchesAvatarCandidates(candidate, homeFeedAvatarUriCandidates(item));
}

export function resolvePostImageUri(item: any) {
  if (isBibleTestimonyPost(item) || isBibleTestimonyPost(normalizeHomeFeedApiRow(item))) return "";
  const uris = resolvePostImageUris(item, 1);
  if (uris.length) return uris[0];

  const row = normalizeHomeFeedApiRow(item);

  const explicit = resolveExplicitPostImageUri(row);
  if (explicit) return explicit;

  for (const raw of collectPostImageUriValues(row)) {
    if (!isFeedPostImageUri(raw) && !isExplicitPostImageCandidate(row, raw)) continue;
    if (postImageUriMatchesAvatar(row, raw)) continue;
    const uri = homeFeedMediaUrl(raw);
    if (!uri) continue;
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(uri)) continue;
    return uri;
  }
  return "";
}

export function resolvePostImageUris(item: any, maxImages = 5): string[] {
  const row = normalizeHomeFeedApiRow(item);
  const mediaType = String(row?.mediaType || "").trim().toLowerCase();
  if (mediaType === "video") return [];
  // Bible testimony card: its optional background photo (biblePassage.style.background) is part of
  // the card, never post media — the post renders as the Bible card, not as a photo post.
  if (isBibleTestimonyPost(row) || isBibleTestimonyPost(item)) return [];

  const seen = new Set<string>();
  const uris: string[] = [];
  const churchRoomPost = isChurchRoomMemberFeedPost(row);

  const tryPush = (raw: unknown) => {
    if (uris.length >= maxImages) return;
    const trimmed = String(raw || "").trim();
    if (!trimmed) return;
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(trimmed)) return;
    if (/\/profile-avatars\//i.test(trimmed)) return;
    if (
      !isFeedPostImageUri(trimmed) &&
      !isExplicitPostImageCandidate(row, trimmed) &&
      !churchRoomPost &&
      mediaType !== "image"
    ) {
      return;
    }
    if (postImageUriMatchesAvatar(row, trimmed)) return;
    const uri = homeFeedMediaUrl(trimmed);
    if (!uri || seen.has(uri)) return;
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(uri)) return;
    seen.add(uri);
    uris.push(uri);
  };

  const roots = [row, row?.payload].filter((entry) => entry && typeof entry === "object");

  for (const root of roots) {
    if (!Array.isArray(root?.images)) continue;
    for (const value of root.images) tryPush(value);
  }
  for (const root of roots) {
    if (!Array.isArray(root?.attachments)) continue;
    for (const entry of root.attachments) {
      if (typeof entry === "string") {
        tryPush(entry);
        continue;
      }
      if (!entry || typeof entry !== "object") continue;
      const att = entry as Record<string, unknown>;
      for (const key of ["url", "uri", "imageUrl", "mediaUrl", "publicUrl"]) {
        tryPush(att[key]);
      }
    }
  }
  for (const root of roots) {
    if (!Array.isArray(root?.mediaUrls)) continue;
    for (const value of root.mediaUrls) tryPush(value);
  }
  for (const raw of collectPostImageUriValues(row)) {
    tryPush(raw);
  }

  if (!uris.length) {
    const explicit = resolveExplicitPostImageUri(row);
    if (explicit) uris.push(explicit);
  }

  return uris;
}

export function resolveImageUri(item: any) {
  return resolvePostImageUri(item);
}

/** Infer upload/R2 poster path from video URL (matches server poster conventions). */
function resolvePosterSeedForVideo(videoUrl: string): string {
  try {
    const seed = (globalThis as any).__KRISTO_FEED_VIDEO_POSTER_SEED__;
    if (!seed || typeof seed !== "object") return "";
    const seedVideo = String(seed.videoUrl || "").trim().split("?")[0];
    const seedPoster = String(seed.posterUri || "").trim();
    const normalized = String(videoUrl || "").trim().split("?")[0];
    if (!seedVideo || !seedPoster || !normalized || seedVideo !== normalized) return "";
    if (isBrandedPosterUri(seedPoster)) return "";
    return homeFeedMediaUrl(seedPoster);
  } catch {
    return "";
  }
}

/** Ordered poster candidates for Home Feed — cache + metadata (+ inferred off Android), never branded. */
export function collectFeedVideoPosterCandidates(item: any, postId = ""): string[] {
  const video = resolveVideoUri(item);
  if (!video) return [];

  const seen = new Set<string>();
  const out: string[] = [];
  const pid = String(postId || item?.id || "").trim();

  const push = (raw: unknown) => {
    const resolved = homeFeedMediaUrl(raw);
    if (!resolved || isBrandedPosterUri(resolved)) return;
    if (!isValidVideoPosterUri(resolved, video)) return;
    const key = resolved.split("?")[0];
    if (seen.has(key)) return;
    seen.add(key);
    out.push(resolved);
  };

  const cached = resolveCachedMediaPoster(pid, video);
  if (cached) push(cached);

  for (const raw of [
    item?.posterUri,
    item?.videoPosterUri,
    item?.thumbnailUri,
    item?.thumbnailUrl,
    item?.mediaPosterUri,
    item?.posterUrl,
    item?.coverUrl,
    item?.firstFrameUrl,
    item?.coverImage,
    item?.coverImageUrl,
    item?.previewUrl,
    item?.thumbnail,
    item?.poster,
  ]) {
    push(raw);
  }

  push(resolvePosterSeedForVideo(video));
  if (shouldRequestInferredPosterGuess(Platform.OS)) {
    push(inferPosterUriFromVideoUrl(video));
  }

  return out;
}

/**
 * True when the post itself carries a saved cover (the cover chosen or uploaded with the video).
 * Decided from the post data alone, so it is known on the first render without loading or
 * measuring any image. Frames pulled from the video, inferred URLs and branded placeholders
 * do not count.
 */
export function itemHasStoredFeedVideoCover(item: any): boolean {
  if (!item || typeof item !== "object") return false;
  const video = resolveVideoUri(item);
  for (const raw of [
    item?.posterUri,
    item?.videoPosterUri,
    item?.thumbnailUri,
    item?.thumbnailUrl,
    item?.mediaPosterUri,
    item?.posterUrl,
    item?.coverUrl,
    item?.coverImage,
    item?.coverImageUrl,
    item?.previewUrl,
    item?.thumbnail,
    item?.poster,
  ]) {
    const resolved = homeFeedMediaUrl(raw);
    if (!resolved || isBrandedPosterUri(resolved)) continue;
    if (video && isInferredPosterUriForVideo(resolved, video)) continue;
    return true;
  }
  return false;
}

export function resolveBestFeedPosterUri(item: any, postId = ""): string {
  return collectFeedVideoPosterCandidates(item, postId)[0] || "";
}

/** YouTube Home Feed: backend metadata + in-memory cache only (no inferred/frame URLs). */
export function resolveYouTubeFeedMetadataPosterUri(
  item: any,
  postId = "",
  videoUrl = ""
): string {
  const pid = String(postId || item?.id || "").trim();
  const video = String(videoUrl || resolveVideoUri(item) || "").trim();
  if (!video) return "";

  const cached = resolveCachedMediaPoster(pid, video);
  if (cached && !isInferredPosterUriForVideo(cached, video)) {
    return cached;
  }

  for (const raw of [
    item?.posterUri,
    item?.videoPosterUri,
    item?.thumbnailUri,
    item?.thumbnailUrl,
    item?.mediaPosterUri,
    item?.posterUrl,
    item?.coverUrl,
    item?.firstFrameUrl,
    item?.coverImage,
    item?.coverImageUrl,
    item?.previewUrl,
    item?.thumbnail,
    item?.poster,
  ]) {
    const resolved = homeFeedMediaUrl(raw);
    if (!resolved || isBrandedPosterUri(resolved)) continue;
    if (!isValidVideoPosterUri(resolved, video)) continue;
    if (isInferredPosterUriForVideo(resolved, video)) continue;
    return resolved;
  }

  return "";
}

export type HomeFeedPosterSourceKind =
  | "cache"
  | "metadata"
  | "inferred"
  | "generated-frame"
  | "branded-fallback"
  | "video-preview";

export function classifyHomeFeedPosterUriSource(
  item: any,
  posterUri: string,
  postId: string,
  videoUrl: string
): "cache" | "metadata" | "inferred" {
  const normalized = String(posterUri || "").trim().split("?")[0];
  if (!normalized) return "inferred";

  const cached = resolveCachedMediaPoster(postId, videoUrl);
  if (cached && cached.split("?")[0] === normalized) return "cache";

  const resolution = describePosterResolution(item, posterUri);
  if (String(resolution.source).startsWith("metadata:")) return "metadata";
  if (resolution.source === "inferred-from-video-url" || resolution.source === "seed") {
    return "inferred";
  }

  return "metadata";
}

export function resolvePosterUri(item: any) {
  return resolveBestFeedPosterUri(item, String(item?.id || "").trim());
}

export type PosterMetadataSnapshot = {
  posterUri: string | null;
  videoPosterUri: string | null;
  thumbnailUri: string | null;
  thumbnailUrl: string | null;
  posterUrl: string | null;
  brandedPoster: boolean;
};

export function snapshotPosterMetadata(item: any): PosterMetadataSnapshot {
  return {
    posterUri: String(item?.posterUri || "").trim() || null,
    videoPosterUri: String(item?.videoPosterUri || "").trim() || null,
    thumbnailUri: String(item?.thumbnailUri || "").trim() || null,
    thumbnailUrl: String(item?.thumbnailUrl || "").trim() || null,
    posterUrl: String(item?.posterUrl || "").trim() || null,
    brandedPoster: hasBrandedVideoPoster(item),
  };
}

/** Stable fingerprint for poster-related useMemo deps (immune to feed poll object churn). */
export function posterMetadataFingerprint(item: any): string {
  const metadata = snapshotPosterMetadata(item);
  const video = resolveVideoUri(item);
  return [
    metadata.posterUri,
    metadata.videoPosterUri,
    metadata.thumbnailUri,
    metadata.thumbnailUrl,
    metadata.posterUrl,
    metadata.brandedPoster ? "1" : "0",
    video.split("?")[0],
  ].join("|");
}

export function describePosterResolution(item: any, resolvedPoster: string) {
  const video = resolveVideoUri(item);
  const normalized = String(resolvedPoster || "").trim().split("?")[0];
  const metadata = snapshotPosterMetadata(item);
  const metaFields: Array<[string, string | null]> = [
    ["posterUri", metadata.posterUri],
    ["videoPosterUri", metadata.videoPosterUri],
    ["thumbnailUri", metadata.thumbnailUri],
    ["thumbnailUrl", metadata.thumbnailUrl],
    ["posterUrl", metadata.posterUrl],
  ];

  for (const [field, raw] of metaFields) {
    const resolved = homeFeedMediaUrl(raw);
    if (resolved && resolved.split("?")[0] === normalized) {
      return {
        source: `metadata:${field}`,
        metadata,
        generatedPosterUrl: resolvedPoster,
        videoUrl: video,
        posterExistsInMetadata: true,
      };
    }
  }

  const seeded = resolvePosterSeedForVideo(video);
  if (seeded && seeded.split("?")[0] === normalized) {
    return {
      source: "seed",
      metadata,
      generatedPosterUrl: resolvedPoster,
      videoUrl: video,
      posterExistsInMetadata: false,
    };
  }

  const inferred = inferPosterUriFromVideoUrl(video);
  if (inferred && inferred.split("?")[0] === normalized) {
    return {
      source: "inferred-from-video-url",
      metadata,
      generatedPosterUrl: resolvedPoster,
      videoUrl: video,
      posterExistsInMetadata: false,
    };
  }

  return {
    source: normalized ? "unknown" : "empty",
    metadata,
    generatedPosterUrl: resolvedPoster,
    videoUrl: video,
    posterExistsInMetadata: Boolean(
      metadata.posterUri ||
        metadata.videoPosterUri ||
        metadata.thumbnailUri ||
        metadata.thumbnailUrl ||
        metadata.posterUrl
    ),
  };
}

/**
 * Inferred low-res preview URLs were guessed from the full video URL (e.g.
 * /church-video-previews/* or /uploads/media/previews/*). Many of those objects
 * do not exist in storage, so the player hit 404s → player errors → failed
 * prewarm → unnecessary fallback retries. We no longer invent preview URLs:
 * only an explicit backend-provided previewUrl is used as the low-res startup
 * source, otherwise playback falls back to the full video URL. Backend preview
 * generation is unchanged.
 */
export function inferPreviewVideoUriFromVideoUrl(_videoUrl: string): string {
  return "";
}

export function hasBrandedVideoPoster(item: any) {
  return itemUsesBrandedVideoPoster(item);
}

export function hasHomeFeedVideoPoster(item: any, videoUri?: string) {
  const video = String(videoUri || resolveVideoUri(item) || "").trim();
  if (!video) return false;
  const poster = resolveBestFeedPosterUri(item, String(item?.id || "").trim());
  if (isValidVideoPosterUri(poster, video)) return true;
  if (resolveCachedMediaPoster(String(item?.id || "").trim(), video)) return true;
  return hasBrandedVideoPoster(item);
}

export function isVideoPost(item: any) {
  const uri = resolveVideoUri(item);
  return Boolean(uri) && (item?.mediaType === "video" || isFeedVideoItem(item));
}

export function buildHomeFeedVideoOpenPayload(item: any): HomeFeedVideoOpenPayload | null {
  if (!item || !isVideoPost(item)) return null;
  const postId = String(item?.id || "").trim();
  const videoUri = resolveVideoUri(item);
  if (!postId || !videoUri) return null;

  const churchRoomPost = isChurchRoomMemberFeedPost(item);
  const postTitle = resolveHomeFeedVideoTitle(item);
  const title = churchRoomPost ? resolveFeedPostTypeTitle(item) : postTitle;
  const playbackUri = resolveHomeFeedVideoUri(item) || videoUri;
  const videoDisplayType = resolveHomeFeedVideoDisplayType(item);

  return {
    postId,
    title,
    videoUri: playbackUri,
    posterUri: resolveBestFeedPosterUri(item, postId),
    videoDurationMs: resolveVideoDurationMs(item),
    videoDisplayType,
    item,
  };
}

export function isImagePost(item: any) {
  if (isVideoPost(item)) return false;
  const uri = resolvePostImageUri(item);
  if (!uri) return false;

  const mediaType = String(item?.mediaType || "").trim().toLowerCase();
  if (mediaType === "image") return true;
  if (mediaType === "video") return false;
  if (isChurchRoomMemberFeedPost(item)) return true;

  return !/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(uri);
}
