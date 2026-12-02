/**
 * Server kill switch for the TikTok purple panel (the review variant in apps/mobile/src/lib/tiktokReviewVariant.ts).
 *
 * Controlled ONLY by the Vercel environment variable KRISTO_TIKTOK_REVIEW_PANEL: exactly "1" = ON;
 * anything else (unset, "0", "true", empty) = OFF. No database, no user data.
 * Note: Vercel applies an environment-variable change to NEW deployments only — after changing it,
 * redeploy production (no code change needed).
 */

export const TIKTOK_PANEL_ENV = "KRISTO_TIKTOK_REVIEW_PANEL";

/** Clients and the CDN may reuse the answer this long (seconds). */
export const TIKTOK_PANEL_CACHE_SECONDS = 60;

export function tiktokReviewPanelEnabled(value: unknown): boolean {
  return String(value ?? "").trim() === "1";
}

export function tiktokPanelSwitchBody(env: Record<string, string | undefined> = process.env) {
  return { ok: true as const, tiktokReviewPanel: tiktokReviewPanelEnabled(env[TIKTOK_PANEL_ENV]) };
}
