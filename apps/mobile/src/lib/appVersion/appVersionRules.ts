/**
 * App Version Control — pure rules (no I/O). Same rules as the server
 * (app/api/_lib/appVersion/appVersionRules.ts); a test keeps both identical in behaviour.
 *
 * A policy blocks an installed app only when force update is ON and the installed version is
 * below the minimum version, or the installed build is below the minimum build.
 * force update OFF never blocks. No policy never blocks.
 */

export type AppPlatform = "ios" | "android";
export const APP_PLATFORMS: readonly AppPlatform[] = ["ios", "android"] as const;

export type AppVersionPolicy = {
  platform: AppPlatform;
  recommendedVersion: string;
  minVersion: string;
  minBuild: number;
  forceUpdate: boolean;
  message: string;
  storeUrl: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

export const ANDROID_PACKAGE = "com.princefariji.kristoapp.free";
export const ANDROID_DEFAULT_STORE_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
export const APP_VERSION_MESSAGE_MAX = 500;

export function isAppPlatform(value: unknown): value is AppPlatform {
  return value === "ios" || value === "android";
}

/** "1.0.9" → [1, 0, 9]; anything else (empty, "1.0.x", "v1") → null. */
export function parseVersion(value: unknown): number[] | null {
  const text = String(value ?? "").trim();
  if (!/^\d{1,4}(\.\d{1,4}){0,3}$/.test(text)) return null;
  return text.split(".").map((part) => Number(part));
}

/** Numeric, segment by segment (1.0.10 > 1.0.9; 1.1 == 1.1.0). null if either is not a version. */
export function compareVersions(a: unknown, b: unknown): -1 | 0 | 1 | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export type InstalledApp = { version: string | null; build: number | null };
export type VersionDecision = { blocked: boolean; reason: "version" | "build" | null };

export function evaluateVersionPolicy(policy: AppVersionPolicy | null | undefined, installed: InstalledApp): VersionDecision {
  if (!policy || policy.forceUpdate !== true) return { blocked: false, reason: null };
  if (policy.minVersion && installed.version) {
    const cmp = compareVersions(installed.version, policy.minVersion);
    if (cmp === -1) return { blocked: true, reason: "version" };
  }
  const minBuild = Number(policy.minBuild) || 0;
  if (minBuild > 0 && typeof installed.build === "number" && Number.isFinite(installed.build) && installed.build < minBuild) {
    return { blocked: true, reason: "build" };
  }
  return { blocked: false, reason: null };
}

function isStoreUrl(platform: AppPlatform, url: string): boolean {
  if (platform === "android") {
    return /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[\w.]+/.test(url) || /^market:\/\/details\?id=[\w.]+/.test(url);
  }
  return /^https:\/\/apps\.apple\.com\/\S+\/id\d+|^https:\/\/apps\.apple\.com\/app\/id\d+/.test(url) || /^itms-apps:\/\/apps\.apple\.com\/\S*id\d+/.test(url);
}

/** Validates a System Admin edit. Returns the clean policy, or the first problem found. */
export function validatePolicyInput(
  platform: unknown,
  input: Record<string, unknown>
): { ok: true; policy: AppVersionPolicy } | { ok: false; error: string } {
  if (!isAppPlatform(platform)) return { ok: false, error: "Choose iOS or Android." };
  const recommendedVersion = String(input.recommendedVersion ?? "").trim();
  const minVersion = String(input.minVersion ?? "").trim();
  const minBuildRaw = String(input.minBuild ?? "").trim();
  const minBuild = minBuildRaw === "" ? 0 : Number(minBuildRaw);
  const forceUpdate = input.forceUpdate === true;
  const message = String(input.message ?? "").trim();
  const storeUrl = String(input.storeUrl ?? "").trim();

  if (recommendedVersion && !parseVersion(recommendedVersion)) return { ok: false, error: "Recommended version must look like 1.0.9." };
  if (minVersion && !parseVersion(minVersion)) return { ok: false, error: "Minimum version must look like 1.0.9." };
  if (!Number.isInteger(minBuild) || minBuild < 0 || minBuild > 1_000_000_000) {
    return { ok: false, error: "Minimum build must be a whole number." };
  }
  if (recommendedVersion && minVersion && compareVersions(minVersion, recommendedVersion) === 1) {
    return { ok: false, error: "Minimum version cannot be higher than the recommended version." };
  }
  if (message.length > APP_VERSION_MESSAGE_MAX) return { ok: false, error: `Message is too long (max ${APP_VERSION_MESSAGE_MAX}).` };
  if (storeUrl && !isStoreUrl(platform, storeUrl)) {
    return {
      ok: false,
      error: platform === "android" ? "Store URL must be a Google Play link for this app." : "Store URL must be an App Store link (apps.apple.com/…/id…).",
    };
  }
  if (forceUpdate && !minVersion && minBuild <= 0) return { ok: false, error: "Set a minimum version or build before turning force update ON." };
  if (forceUpdate && !storeUrl) return { ok: false, error: "Set the store URL before turning force update ON." };

  return { ok: true, policy: { platform, recommendedVersion, minVersion, minBuild, forceUpdate, message, storeUrl } };
}

// ── Client only: which policy applies after a check ───────────────────────────────────────────

export type CachedPolicy = { policy: AppVersionPolicy | null; fetchedAt: number };

/**
 * A fresh server answer always wins (it is the only thing that can clear a cached block);
 * otherwise the cached policy applies (a cached block stays a block); nothing cached → none (allowed).
 */
export function effectivePolicy(
  fresh: { ok: true; policy: AppVersionPolicy | null } | { ok: false },
  cached: CachedPolicy | null
): { policy: AppVersionPolicy | null; source: "server" | "cache" | "none" } {
  if (fresh.ok) return { policy: fresh.policy, source: "server" };
  if (cached) return { policy: cached.policy, source: "cache" };
  return { policy: null, source: "none" };
}
