/**
 * EXPERIMENTAL — TikTok REVIEW-ONLY variant of the TikTok-only feed (app/video-links.tsx).
 *
 * The default (and fallback) is the compliant official-embed layout: TikTok's logo, author header
 * and public counts stay visible and uncovered. This variant exists only so TikTok can review it
 * and decide whether it is acceptable (see docs/tiktok-review-variant.md). Owner decision 2026-12-02:
 * TestFlight testers only while TikTok's written approval is requested; no public release without it.
 *
 * What it changes (and nothing else):
 * - An opaque Kristo panel (bottom right) covers TikTok's native interaction area — its like /
 *   comment / share icons + counts and the settings gear shown when paused — and holds Kristo's own
 *   Comment, Share and Save; Kristo's Like (larger, soft "glass" liked state) stands above it at the
 *   level of the play / pause icon. A double tap on the video likes it (never unlikes).
 * - While paused (when TikTok's player shows its author header), a tap on that header opens the
 *   creator's profile on TikTok.
 * Not changed: the video itself (same official Embed Player, same TikTok source URL, never
 * downloaded / re-hosted / cropped / scaled), TikTok's logo and TikTok's author header (visible).
 *
 * On only when BOTH hold (dev and store builds alike):
 * 1. the build has it: EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT=1 at build time (Metro, or the EAS profile env);
 * 2. the server kill switch says ON: GET /api/app-config/tiktok-panel → tiktokReviewPanel: true, set by
 *    the Vercel env KRISTO_TIKTOK_REVIEW_PANEL=1 (src/lib/tiktokPanelSwitch.ts). OFF, an error or a
 *    timeout → the compliant layout.
 * Distribution (TestFlight / store) still needs the owner's decision; see docs/tiktok-review-variant.md.
 */

/** The build includes the panel (EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT is exactly "1"). */
export function tiktokReviewVariantBuildEnabled(flag: unknown): boolean {
  return String(flag ?? "").trim() === "1";
}

/** Shown only when the build has it AND the server kill switch is ON. */
export function tiktokReviewVariantActive(buildEnabled: unknown, serverOn: unknown): boolean {
  return buildEnabled === true && serverOn === true;
}

export const TIKTOK_REVIEW_VARIANT_BUILD = tiktokReviewVariantBuildEnabled(process.env.EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT);

/** Exactly what the variant covers / keeps (also listed in docs/tiktok-review-variant.md). */
export const TIKTOK_REVIEW_VARIANT_COVERS = [
  "TikTok native like icon + count (right edge, bottom)",
  "TikTok native comment icon + count (right edge, bottom)",
  "TikTok native share icon + count (right edge, bottom)",
  "TikTok settings gear shown when paused (bottom-right corner)",
] as const;

export const TIKTOK_REVIEW_VARIANT_KEEPS = [
  "TikTok logo (top right)",
  "TikTok author header shown when paused (avatar, name, @handle — top left); a tap on it opens the creator's TikTok profile",
] as const;

/** Kristo actions in the variant, top to bottom: Like (standalone), then the panel's actions. */
export const REVIEW_LIKE_ACTIONS = ["like"] as const;
export const REVIEW_PANEL_ACTIONS = ["comment", "share", "save"] as const;

/**
 * TikTok's native UI measured on the official player (Android 1080 × 2400, video 766 dp tall):
 * - like icon + count: 75.2–79.6 % of the height (157–190 dp above the bottom), 13–55 dp from the right;
 * - comment icon + count: 84.3–88.7 % (86–120 dp above the bottom), 20–48 dp from the right;
 * - share icon + count and the paused gear: 93.5–98.4 % (13–50 dp above the bottom), 13–49 dp from the right;
 * - author header: 12–58 dp from the top, from 12 dp to ~29 % of the width (short name; longer
 *   names reach further, so the cover is wider);
 * - logo: 18–53 dp from the top, 21–50 dp from the right (not covered).
 */
export const TIKTOK_NATIVE_UI = {
  columnTopAboveBottomDp: 190,
  columnBottomAboveBottomDp: 13,
  columnMaxFromRightDp: 55,
  columnMinFromRightDp: 13,
  columnTopRatio: 0.752,
  headerBottomDp: 58,
  headerMaxWidthRatio: 0.6,
} as const;

/** The Kristo panel over TikTok's native interaction column (holds Comment, Share, Save). */
export const REVIEW_PILL = {
  right: 2,
  width: 64,
  bottom: 4,
  /** Corner radius: small enough that the rounded bottom corner still covers TikTok's paused gear. */
  radius: 16,
  /** Reach at least this high (part of the video height)… */
  minTopRatio: 0.72,
  /** …and at least this tall (dp): TikTok's column tops out at 190 dp above the bottom, + margin. */
  minHeightDp: 206,
} as const;

/** Panel height: covers TikTok's whole native column whether its layout scales with the video or not. */
export function reviewPanelHeight(pageHeight: number): number {
  const byRatio = Math.ceil(pageHeight * (1 - REVIEW_PILL.minTopRatio)) - REVIEW_PILL.bottom;
  return Math.max(0, Math.max(byRatio, REVIEW_PILL.minHeightDp));
}

/**
 * Like (standalone, larger than the other 30 dp icons): centred on the play / pause icon's level (half
 * the video height); on short screens moved up just enough to stay clear of the panel.
 */
export const REVIEW_LIKE = {
  iconSize: 40,
  centerRatio: 0.5,
  /** Icon + count line, used to centre it. */
  blockHeight: 60,
  /** Smallest gap kept above the panel. */
  minPanelGap: 24,
} as const;

export function reviewLikeTop(pageHeight: number): number {
  const centred = Math.round(pageHeight * REVIEW_LIKE.centerRatio - REVIEW_LIKE.blockHeight / 2);
  const panelTop = pageHeight - REVIEW_PILL.bottom - reviewPanelHeight(pageHeight);
  return Math.max(0, Math.min(centred, panelTop - REVIEW_LIKE.minPanelGap - REVIEW_LIKE.blockHeight));
}

/** Liked state: soft, glass-like pink (translucent fill + a wider soft glow), never a solid heavy red. */
export const REVIEW_LIKED_GLASS = {
  color: "rgba(255,150,178,0.8)",
  glowColor: "rgba(255,107,138,0.85)",
  glowRadius: 16,
} as const;

/** Double tap on the video = Like (never unlike). A single tap waits this long before play / pause. */
export const DOUBLE_TAP = { maxMs: 260, maxDistance: 40 } as const;

export function isDoubleTap(
  previous: { at: number; x: number; y: number } | null | undefined,
  next: { at: number; x: number; y: number }
): boolean {
  if (!previous) return false;
  const dt = next.at - previous.at;
  return dt >= 0 && dt <= DOUBLE_TAP.maxMs && Math.hypot(next.x - previous.x, next.y - previous.y) <= DOUBLE_TAP.maxDistance;
}

/** A double tap likes a post that is not liked yet, and leaves an already-liked post liked. */
export function doubleTapShouldLike(likedByMe: boolean): boolean {
  return !likedByMe;
}

/**
 * Where TikTok's player draws its author header when paused (avatar, name, @handle): top left,
 * 12–58 dp below the top and up to ~29 % of the width for a short name (measured); longer names reach
 * further. A tap there (while paused) opens the creator on TikTok.
 */
export const TIKTOK_HEADER_ZONE = { maxXRatio: 0.6, maxYRatio: 0.11 } as const;

export function isTikTokHeaderTap(x: number, y: number, width: number, height: number): boolean {
  if (!(width > 0 && height > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  return x >= 0 && y >= 0 && x <= width * TIKTOK_HEADER_ZONE.maxXRatio && y <= height * TIKTOK_HEADER_ZONE.maxYRatio;
}

/** "@handle" from a TikTok video URL (https://www.tiktok.com/@handle/video/123), else null. */
export function tiktokHandleFromVideoUrl(raw: unknown): string | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== "tiktok.com" && !host.endsWith(".tiktok.com")) return null;
  const match = url.pathname.match(/^\/@([A-Za-z0-9._]{1,64})(?:\/|$)/);
  return match ? `@${match[1]}` : null;
}

/** The creator's TikTok profile from a TikTok video URL, else null. */
export function tiktokProfileUrlFromVideoUrl(raw: unknown): string | null {
  const handle = tiktokHandleFromVideoUrl(raw);
  return handle ? `https://www.tiktok.com/${handle}` : null;
}
