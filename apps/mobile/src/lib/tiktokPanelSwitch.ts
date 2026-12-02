import { useEffect, useSyncExternalStore } from "react";

import { TIKTOK_REVIEW_VARIANT_BUILD, tiktokReviewVariantActive } from "./tiktokReviewVariant";

/**
 * Server kill switch for the TikTok purple panel (review variant). Server: GET /api/app-config/tiktok-panel
 * → { ok: true, tiktokReviewPanel: boolean }, set by the Vercel env KRISTO_TIKTOK_REVIEW_PANEL.
 *
 * Fail closed: until the server has answered `true`, and whenever it answers `false`, errors or times
 * out, the switch is OFF and the feed uses the compliant layout. Answers are kept in memory for a
 * short time (a cold start always asks again). No user data is sent.
 */

export const TIKTOK_PANEL_SWITCH_PATH = "/api/app-config/tiktok-panel";
export const TIKTOK_PANEL_SWITCH_TIMEOUT_MS = 4000;
/** Reuse a server answer this long before asking again. */
export const TIKTOK_PANEL_SWITCH_TTL_MS = 5 * 60 * 1000;
/** After a failure, ask again sooner. */
export const TIKTOK_PANEL_SWITCH_RETRY_MS = 30 * 1000;

/** Same source as the App Version gate (appVersionPolicy.ts): the build's API base; none → no request (OFF). */
function apiBase(): string {
  return String(process.env.EXPO_PUBLIC_API_BASE || "").replace(/\/+$/, "");
}

type SwitchFetch = (input: string, init: RequestInit) => Promise<Response>;

/** True only for a real `{ ok: true, tiktokReviewPanel: true }` answer; everything else is false. */
export async function fetchTikTokPanelSwitch(options: {
  base: string;
  fetchImpl?: SwitchFetch;
  timeoutMs?: number;
}): Promise<{ answered: boolean; on: boolean }> {
  const base = String(options.base || "").replace(/\/+$/, "");
  if (!base) return { answered: false, on: false };
  const fetchImpl: SwitchFetch = options.fetchImpl || ((input, init) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIKTOK_PANEL_SWITCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${base}${TIKTOK_PANEL_SWITCH_PATH}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return { answered: false, on: false };
    const json: any = await res.json();
    if (!json || json.ok !== true) return { answered: false, on: false };
    return { answered: true, on: json.tiktokReviewPanel === true };
  } catch {
    return { answered: false, on: false };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- shared in-memory state

let serverOn = false;
let nextCheckAt = 0;
let inFlight: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

function setServerOn(on: boolean) {
  if (on === serverOn) return;
  serverOn = on;
  listeners.forEach((listener) => listener());
}

export function tiktokPanelServerOn(): boolean {
  return serverOn;
}

/** Asks the server unless a recent answer is still fresh. Never throws; resolves to the switch state. */
export function refreshTikTokPanelSwitch(
  options: { base?: string; fetchImpl?: SwitchFetch; timeoutMs?: number; now?: number; force?: boolean } = {}
): Promise<boolean> {
  const now = options.now ?? Date.now();
  if (!options.force && now < nextCheckAt) return Promise.resolve(serverOn);
  if (inFlight) return inFlight;
  inFlight = fetchTikTokPanelSwitch({
    base: options.base ?? apiBase(),
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  })
    .then(({ answered, on }) => {
      nextCheckAt = (options.now ?? Date.now()) + (answered ? TIKTOK_PANEL_SWITCH_TTL_MS : TIKTOK_PANEL_SWITCH_RETRY_MS);
      setServerOn(answered && on);
      return serverOn;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Tests only. */
export function resetTikTokPanelSwitchForTests() {
  serverOn = false;
  nextCheckAt = 0;
  inFlight = null;
  listeners.clear();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The TikTok purple panel (review variant) is shown only when this build has it
 * (EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT=1) AND the server kill switch is ON. Builds without the flag
 * never ask the server.
 */
export function useTikTokReviewVariant(): boolean {
  const on = useSyncExternalStore(subscribe, tiktokPanelServerOn, tiktokPanelServerOn);
  useEffect(() => {
    if (TIKTOK_REVIEW_VARIANT_BUILD) void refreshTikTokPanelSwitch();
  }, []);
  return tiktokReviewVariantActive(TIKTOK_REVIEW_VARIANT_BUILD, on);
}
