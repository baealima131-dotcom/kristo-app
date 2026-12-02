/**
 * Home Feed rotation (pure, dependency-free): temporary score penalties so the same post does not
 * lead the Home Feed on every app open. Nothing is removed and no boost changes; the penalty only
 * lowers a post for a while after it led a session or was watched, then fades to 0, so the post can
 * rank strongly again.
 *
 * - recent lead: the post was in the top 3 of a Home Feed session → #1 −14, #2 −9, #3 −5, fading to 0
 *   over leadFadeDays (the time restarts if it leads again). Position-weighted on purpose: a flat
 *   penalty on all three lowers the strongest post's rivals as much as the post itself, so it would
 *   keep leading (measured: top-2 in 41 of 48 sessions vs 34 position-weighted);
 * - watched: the post was opened in Watch (3 s) → watchedPenalty, fading to 0 over watchedFadeDays;
 * - both: capped at combinedCap, so one post is never pushed unrealistically far down.
 */

export const HOME_FEED_ROTATION = {
  /** Largest lead penalty (the session's #1). */
  leadPenalty: 14,
  /** Lead penalty by position in the session's top 3. */
  leadPenaltyByPosition: [14, 9, 5],
  leadFadeDays: 3,
  watchedPenalty: 10,
  watchedFadeDays: 5,
  /** Lead + watched together never exceed this (just above the larger single penalty). */
  combinedCap: 16,
  /** A session's top N posts count as having led it. */
  leadTopCount: 3,
  /** At most this many posts are remembered per list (newest kept). */
  maxEntries: 300,
} as const;

export type HomeFeedLeadEntry = { at: number; penalty: number };

export type HomeFeedRotationMemory = {
  /** post id → when it last led a session (ms) and the penalty for its position then. */
  led: Readonly<Record<string, HomeFeedLeadEntry>>;
  /** post id → when it was last opened in Watch (ms). */
  watched: Readonly<Record<string, number>>;
};

export const EMPTY_HOME_FEED_ROTATION: HomeFeedRotationMemory = { led: {}, watched: {} };

const DAY_MS = 24 * 60 * 60 * 1000;

/** max at the moment it happened, linearly down to 0 after fadeDays. */
export function homeFeedFadingPenalty(max: number, atMs: unknown, fadeDays: number, nowMs: number): number {
  const at = Number(atMs);
  if (!Number.isFinite(at) || at <= 0) return 0;
  const age = Math.max(0, nowMs - at);
  const span = fadeDays * DAY_MS;
  if (age >= span) return 0;
  return max * (1 - age / span);
}

function firstFound<V>(map: Readonly<Record<string, V>>, ids: ReadonlyArray<string>): V | undefined {
  for (const id of ids) {
    const key = String(id || "").trim();
    if (key && map[key] !== undefined) return map[key];
  }
  return undefined;
}

/** Rotation penalty for a post (looked up by any of its ids), capped. */
export function homeFeedRotationPenalty(
  ids: ReadonlyArray<string>,
  memory: HomeFeedRotationMemory | null | undefined,
  nowMs: number
): number {
  if (!memory) return 0;
  const R = HOME_FEED_ROTATION;
  const led = firstFound(memory.led, ids);
  const leadMax = Math.min(R.leadPenalty, Math.max(0, Number(led?.penalty) || 0));
  const lead = homeFeedFadingPenalty(leadMax, led?.at, R.leadFadeDays, nowMs);
  const watched = homeFeedFadingPenalty(R.watchedPenalty, firstFound(memory.watched, ids), R.watchedFadeDays, nowMs);
  return Math.min(R.combinedCap, lead + watched);
}

/** Records `ids` at `nowMs`; drops entries whose penalty has fully faded and keeps the newest max. */
export function recordHomeFeedRotationTimes(
  map: Readonly<Record<string, number>>,
  ids: ReadonlyArray<string>,
  nowMs: number,
  fadeDays: number,
  max: number = HOME_FEED_ROTATION.maxEntries
): Record<string, number> {
  const next: Record<string, number> = {};
  const span = fadeDays * DAY_MS;
  for (const [key, at] of Object.entries(map)) {
    if (Number.isFinite(at) && nowMs - at < span) next[key] = at;
  }
  for (const id of ids) {
    const key = String(id || "").trim();
    if (key) next[key] = nowMs;
  }
  const keys = Object.keys(next);
  if (keys.length > max) {
    keys.sort((a, b) => next[b] - next[a]);
    for (const key of keys.slice(max)) delete next[key];
  }
  return next;
}

/** Records a session's top posts (in order) with their position penalty; prunes faded entries. */
export function recordHomeFeedLeadEntries(
  map: Readonly<Record<string, HomeFeedLeadEntry>>,
  orderedIds: ReadonlyArray<string>,
  nowMs: number,
  max: number = HOME_FEED_ROTATION.maxEntries
): Record<string, HomeFeedLeadEntry> {
  const R = HOME_FEED_ROTATION;
  const span = R.leadFadeDays * DAY_MS;
  const next: Record<string, HomeFeedLeadEntry> = {};
  for (const [key, entry] of Object.entries(map)) {
    if (entry && Number.isFinite(entry.at) && nowMs - entry.at < span) next[key] = entry;
  }
  orderedIds
    .map((id) => String(id || "").trim())
    .filter(Boolean)
    .slice(0, R.leadPenaltyByPosition.length)
    .forEach((key, index) => {
      next[key] = { at: nowMs, penalty: R.leadPenaltyByPosition[index] };
    });
  const keys = Object.keys(next);
  if (keys.length > max) {
    keys.sort((a, b) => next[b].at - next[a].at);
    for (const key of keys.slice(max)) delete next[key];
  }
  return next;
}
