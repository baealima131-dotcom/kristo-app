import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { Linking, Platform } from "react-native";

import {
  ANDROID_DEFAULT_STORE_URL,
  ANDROID_PACKAGE,
  type AppPlatform,
  type AppVersionPolicy,
  type CachedPolicy,
  type InstalledApp,
} from "@/src/lib/appVersion/appVersionRules";

export { effectivePolicy } from "@/src/lib/appVersion/appVersionRules";

/**
 * App Version Control (client). The backend policy is the source of truth; this only reads it,
 * remembers the last good answer, and decides what the gate shows.
 *
 * Failure rules:
 * - server answered → that answer is used (and cached), even if it lifts an earlier block;
 * - server unreachable → the cached policy is used; a cached BLOCK stays a block;
 * - nothing cached and server unreachable → allowed (never lock users out by an outage).
 */

const CACHE_KEY = (platform: AppPlatform) => `kristo.appVersionPolicy.v1.${platform}`;
const FETCH_TIMEOUT_MS = 8000;

export function currentAppPlatform(): AppPlatform | null {
  return Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : null;
}

/** Installed native version + build (iOS CFBundleVersion / Android versionCode). */
export function readInstalledApp(): InstalledApp {
  const version = String(Application.nativeApplicationVersion || "").trim() || null;
  const buildNum = Number(String(Application.nativeBuildVersion || "").trim());
  return { version, build: Number.isFinite(buildNum) && buildNum > 0 ? buildNum : null };
}


export async function readCachedPolicy(platform: AppPlatform): Promise<CachedPolicy | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY(platform));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && "policy" in parsed ? (parsed as CachedPolicy) : null;
  } catch {
    return null;
  }
}

async function writeCachedPolicy(platform: AppPlatform, policy: AppVersionPolicy | null) {
  try {
    await AsyncStorage.setItem(CACHE_KEY(platform), JSON.stringify({ policy, fetchedAt: Date.now() } satisfies CachedPolicy));
  } catch {
    // best effort
  }
}

function apiBase() {
  return String(process.env.EXPO_PUBLIC_API_BASE || "").replace(/\/+$/, "");
}

/**
 * Fetches the platform policy. Returns { ok: true, policy } only for a real server answer
 * (policy may be null = no policy); { ok: false } for any failure (network, timeout, 5xx, bad JSON).
 */
export async function fetchPolicy(platform: AppPlatform): Promise<{ ok: true; policy: AppVersionPolicy | null } | { ok: false }> {
  const base = apiBase();
  if (!base) return { ok: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/api/app-version/policy?platform=${platform}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false };
    const json: any = await res.json();
    if (!json || json.ok !== true) return { ok: false };
    const p = json.policy;
    const policy: AppVersionPolicy | null = p
      ? {
          platform,
          recommendedVersion: String(p.recommendedVersion || ""),
          minVersion: String(p.minVersion || ""),
          minBuild: Number(p.minBuild) || 0,
          forceUpdate: p.forceUpdate === true,
          message: String(p.message || ""),
          storeUrl: String(p.storeUrl || ""),
          updatedAt: p.updatedAt || null,
        }
      : null;
    await writeCachedPolicy(platform, policy);
    return { ok: true, policy };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/** "Update Now": open the store app directly (Play / App Store), falling back to the web link. */
export async function openStoreListing(platform: AppPlatform, storeUrl: string) {
  const url = String(storeUrl || "").trim();
  if (platform === "android") {
    const id = url.match(/[?&]id=([\w.]+)/)?.[1] || ANDROID_PACKAGE;
    try {
      await Linking.openURL(`market://details?id=${id}`);
      return;
    } catch {
      await Linking.openURL(url || ANDROID_DEFAULT_STORE_URL).catch(() => {});
      return;
    }
  }
  if (!url) return;
  const direct = url.replace(/^https:\/\//, "itms-apps://");
  try {
    await Linking.openURL(direct);
  } catch {
    await Linking.openURL(url).catch(() => {});
  }
}
