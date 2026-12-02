import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  HOME_FEED_ROTATION,
  recordHomeFeedLeadEntries,
  recordHomeFeedRotationTimes,
  type HomeFeedLeadEntry,
  type HomeFeedRotationMemory,
} from "./homeFeedRotation";

/**
 * On-device memory for the Home Feed rotation (homeFeedRotation.ts): which posts recently led a
 * session and which were opened in Watch. Kept across restarts; read once at start-up (this module
 * is imported by the Home mixing code). Storage failures never break the feed.
 */

const STORAGE_KEY = "kristo.homeFeedRotation.v2";

let memory: HomeFeedRotationMemory = { led: {}, watched: {} };
let loaded = false;

function cleanLeads(raw: unknown): Record<string, HomeFeedLeadEntry> {
  const out: Record<string, HomeFeedLeadEntry> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, any>)) {
    const at = Number(value?.at);
    const penalty = Number(value?.penalty);
    if (key && Number.isFinite(at) && at > 0 && Number.isFinite(penalty)) out[key] = { at, penalty };
  }
  return out;
}

function clean(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const at = Number(value);
    if (key && Number.isFinite(at) && at > 0) out[key] = at;
  }
  return out;
}

const loading: Promise<void> = (async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : null;
    // Keep anything recorded while the read was in flight.
    memory = {
      led: { ...cleanLeads(stored?.led), ...memory.led },
      watched: { ...clean(stored?.watched), ...memory.watched },
    };
  } catch {
    // No memory: the feed simply has no rotation penalties this time.
  } finally {
    loaded = true;
  }
})();

export function loadHomeFeedRotationMemory(): Promise<void> {
  return loading;
}

export function homeFeedRotationMemoryLoaded(): boolean {
  return loaded;
}

export function peekHomeFeedRotationMemory(): HomeFeedRotationMemory {
  return memory;
}

function persist() {
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory)).catch(() => {});
}

/** These posts led a Home Feed session (its top HOME_FEED_ROTATION.leadTopCount, in order). */
export function recordHomeFeedLeads(ids: ReadonlyArray<string>, nowMs = Date.now()) {
  const top = ids.map((id) => String(id || "").trim()).filter(Boolean).slice(0, HOME_FEED_ROTATION.leadTopCount);
  if (!top.length) return;
  memory = { ...memory, led: recordHomeFeedLeadEntries(memory.led, top, nowMs) };
  persist();
}

/** The post was opened in Watch (qualified: 3 s). */
export function markHomeFeedPostWatched(id: string, nowMs = Date.now()) {
  const key = String(id || "").trim();
  if (!key) return;
  memory = { ...memory, watched: recordHomeFeedRotationTimes(memory.watched, [key], nowMs, HOME_FEED_ROTATION.watchedFadeDays) };
  persist();
}
