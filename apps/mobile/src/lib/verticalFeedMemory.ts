import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  markVerticalFeedSeenEntry,
  rememberVerticalFeedFirst,
  type VerticalFeedMemory,
  type VerticalFeedSeenEntry,
} from "./tiktokFeedLoop";

/**
 * On-device memory for the vertical feed's order (TikTok / Testimony / Bible): which posts were seen
 * and when, and the last few sessions' first posts. Kept across restarts (AsyncStorage), read into
 * memory once; storage failures never break the feed (the order then just has less memory).
 */

const SEEN_KEY = "kristo.verticalFeed.seen.v1";
const FIRSTS_KEY = "kristo.verticalFeed.recentFirsts.v1";

let seen: Record<string, VerticalFeedSeenEntry> = {};
let recentFirsts: string[] = [];
let loaded: Promise<void> | null = null;

function cleanSeen(raw: unknown): Record<string, VerticalFeedSeenEntry> {
  const out: Record<string, VerticalFeedSeenEntry> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, any>)) {
    const at = Number(value?.at);
    const count = Number(value?.count);
    if (id && Number.isFinite(at) && at > 0) out[id] = { at, count: Number.isFinite(count) && count > 0 ? count : 1 };
  }
  return out;
}

/** Reads the stored memory once (call early; the feed works without it). */
export function loadVerticalFeedMemory(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      try {
        const [rawSeen, rawFirsts] = await Promise.all([AsyncStorage.getItem(SEEN_KEY), AsyncStorage.getItem(FIRSTS_KEY)]);
        // Keep anything recorded while the read was in flight.
        seen = { ...cleanSeen(rawSeen ? JSON.parse(rawSeen) : null), ...seen };
        const stored = rawFirsts ? JSON.parse(rawFirsts) : [];
        if (Array.isArray(stored)) {
          recentFirsts = [...recentFirsts, ...stored.map(String).filter((id) => id && !recentFirsts.includes(id))];
        }
      } catch {
        // No memory available: the order is still varied by the per-open jitter.
      }
    })();
  }
  return loaded;
}

export function peekVerticalFeedMemory(): VerticalFeedMemory {
  return { seen, recentFirsts };
}

function persist(key: string, value: unknown) {
  void AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}

/** The post was in front long enough: remember it (penalised in the next sessions' order). */
export function markVerticalFeedPostSeen(id: string, nowMs = Date.now()) {
  if (!id) return;
  seen = markVerticalFeedSeenEntry(seen, id, nowMs);
  persist(SEEN_KEY, seen);
}

/** A new session started with this post first. */
export function rememberVerticalFeedSessionFirst(id: string) {
  if (!id || recentFirsts[0] === id) return;
  recentFirsts = rememberVerticalFeedFirst(recentFirsts, id);
  persist(FIRSTS_KEY, recentFirsts);
}
