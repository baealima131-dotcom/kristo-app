/**
 * TikTok-only full-screen feed: a video that ends while it is still in front plays again by
 * itself, up to TIKTOK_FEED_MAX_PLAYS plays in total; after the last play it stops on the end /
 * replay cover. The count belongs to one open player: swiping away closes the player (count gone),
 * coming back opens a new one (new cycle). A replay the viewer starts from the end cover also
 * starts a new cycle. Never replays by itself when the app is not in front / the feed is not
 * focused (the end cover shows instead).
 */

export const TIKTOK_FEED_MAX_PLAYS = 3;

export type FeedLoopDecision = { playsDone: number; action: "replay" | "stop" };

/**
 * Called when a play ends. `playsDone` = plays finished before this end (0 for the first play).
 * Returns the new count and whether to play again by itself or stop on the end cover.
 */
export function feedVideoEnded(
  playsDone: number,
  options: { maxPlays?: number; canAutoReplay: boolean }
): FeedLoopDecision {
  const maxPlays = Math.max(1, Math.floor(options.maxPlays ?? TIKTOK_FEED_MAX_PLAYS));
  const done = Math.max(0, Math.floor(playsDone)) + 1;
  return { playsDone: done, action: done < maxPlays && options.canAutoReplay ? "replay" : "stop" };
}

/**
 * TikTok-only feed, returning with Back (author → Video Account / Church Overview → Back re-creates
 * the feed screen): the post to start on, found by its id (the list may have been reloaded / reordered
 * meanwhile). No remembered post, or the post is gone → the first post.
 */
export function tiktokFeedStartIndex(items: ReadonlyArray<{ id?: unknown } | null | undefined>, postId: string | null | undefined): number {
  const wanted = String(postId || "").trim();
  if (!wanted) return 0;
  const index = items.findIndex((item) => String(item?.id || "") === wanted);
  return index >= 0 ? index : 0;
}

/**
 * TikTok-only feed session order. A fresh open (Home long-press) starts a session with a seed; the
 * session's order is a deterministic shuffle of the post ids (same seed → same order, never a new
 * random order per render), avoiding the previous session's first post when there is another one.
 * Within the session the order stays as it is: posts already known keep their relative positions,
 * new posts are appended at the end, removed posts drop out. (A real recommendation algorithm —
 * language, region, new / older mix, engagement, creator diversity — can replace the shuffle later.)
 */
export type TikTokFeedSession = { seed: number; order: string[] | null; avoidFirst: string | null };

/** Small deterministic PRNG (mulberry32): the same seed always gives the same sequence. */
export function seededRandom(seed: number): () => number {
  let a = Math.floor(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newTikTokFeedSession(seed: number, previousFirst: string | null): TikTokFeedSession {
  return { seed: Math.floor(seed) >>> 0, order: null, avoidFirst: previousFirst || null };
}

/** The session's order for these post ids (unique, every id present once). */
export function tiktokFeedSessionOrder(ids: ReadonlyArray<string>, session: TikTokFeedSession): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = String(raw || "");
    if (id && !seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  if (session.order) {
    const kept = session.order.filter((id) => seen.has(id));
    const keptSet = new Set(kept);
    return [...kept, ...unique.filter((id) => !keptSet.has(id))];
  }
  const shuffled = [...unique];
  const random = seededRandom(session.seed);
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (shuffled.length > 1 && session.avoidFirst && shuffled[0] === session.avoidFirst) {
    [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  }
  return shuffled;
}

/** The items in the session's order. */
export function orderTikTokFeedItems<T extends { id?: unknown }>(items: ReadonlyArray<T>, order: ReadonlyArray<string>): T[] {
  const byId = new Map<string, T>();
  for (const item of items) {
    const id = String(item?.id || "");
    if (id && !byId.has(id)) byId.set(id, item);
  }
  return order.map((id) => byId.get(id)).filter((item): item is T => Boolean(item));
}

// ---------------------------------------------------------------- weighted order for a fresh open
//
// A fresh open no longer uses a plain shuffle. Each post gets a score:
//   per-open jitter (0..10, seeded: same session → same order)
// + a small freshness bonus (max 4, fades to 0 over 3 days — never enough to pin new posts on top)
// − a seen penalty (14 while just seen, fading to 0 over 5 days, so older posts come back)
// Posts are then placed best-first, avoiding the same creator / author twice in a row when another
// is available, and the first post avoids the last few sessions' first posts (remembered across
// restarts). Within a session the order is kept (tiktokFeedSessionOrder with session.order).

export const VERTICAL_FEED_RANKING = {
  jitter: 10,
  freshnessMax: 4,
  freshnessDays: 3,
  seenPenaltyMax: 14,
  /** Full penalty for this long after a post was seen… */
  seenFullHours: 12,
  /** …then it fades linearly to 0 at this age. */
  seenFadeDays: 5,
  /** Seen 3+ times: a little extra (fades the same way). */
  repeatSeenExtra: 4,
  /** How many recent first posts are avoided for the first position. */
  recentFirstsKept: 5,
} as const;

export type VerticalFeedSeenEntry = { at: number; count: number };
export type VerticalFeedMemory = {
  seen: Readonly<Record<string, VerticalFeedSeenEntry>>;
  recentFirsts: ReadonlyArray<string>;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Final avalanche (MurmurHash3 fmix32): every input bit affects the high bits used below.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * Can these remaining posts (author → count) still be placed with no author twice in a row, given
 * that the next post must not be by `blocked`? Possible iff the largest group fits in every other slot.
 */
function canSpread(counts: Map<string, number>, total: number, blocked: string): boolean {
  for (const [author, count] of counts) {
    const limit = author === blocked ? Math.floor(total / 2) : Math.ceil(total / 2);
    if (count > limit) return false;
  }
  return true;
}

/** 0..jitter, fixed for (session seed, post id). */
export function verticalFeedJitter(seed: number, id: string): number {
  return (hashString(`${Math.floor(seed) >>> 0}:${id}`) / 0xffffffff) * VERTICAL_FEED_RANKING.jitter;
}

/** Small new-post bonus: freshnessMax at 0 days, 0 from freshnessDays on. */
export function verticalFeedFreshnessPoints(createdAt: unknown, nowMs: number): number {
  const created = Date.parse(String(createdAt || ""));
  if (!Number.isFinite(created)) return 0;
  const ageDays = Math.max(0, (nowMs - created) / DAY_MS);
  if (ageDays >= VERTICAL_FEED_RANKING.freshnessDays) return 0;
  return VERTICAL_FEED_RANKING.freshnessMax * (1 - ageDays / VERTICAL_FEED_RANKING.freshnessDays);
}

/** Penalty for a post seen before: full for seenFullHours, then fading to 0 at seenFadeDays. */
export function verticalFeedSeenPenalty(entry: VerticalFeedSeenEntry | null | undefined, nowMs: number): number {
  if (!entry || !Number.isFinite(entry.at) || entry.at <= 0) return 0;
  const age = Math.max(0, nowMs - entry.at);
  const full = VERTICAL_FEED_RANKING.seenFullHours * HOUR_MS;
  const end = VERTICAL_FEED_RANKING.seenFadeDays * DAY_MS;
  if (age >= end) return 0;
  const factor = age <= full ? 1 : 1 - (age - full) / (end - full);
  const extra = (Number(entry.count) || 0) >= 3 ? VERTICAL_FEED_RANKING.repeatSeenExtra : 0;
  return (VERTICAL_FEED_RANKING.seenPenaltyMax + extra) * factor;
}

/** Who made the post: the TikTok creator for links, the author for Kristo posts; else the post itself. */
export function verticalFeedAuthorKey(item: any): string {
  const isLink = String(item?.source || "").trim().toLowerCase() === "system-admin-video-link";
  if (isLink) {
    const creator = String(item?.creatorId || item?.creatorProfileUrl || "").trim().toLowerCase();
    if (creator) return `creator:${creator}`;
    const handle = String(item?.videoUrl || item?.url || "").match(/tiktok\.com\/(@[A-Za-z0-9._-]+)\//i)?.[1];
    if (handle) return `creator:${handle.toLowerCase()}`;
  } else {
    const author = String(item?.authorUserId || item?.createdBy || item?.userId || "").trim().toLowerCase();
    if (author) return `author:${author}`;
  }
  return `post:${String(item?.id || "")}`;
}

/** The fresh-open order (post ids, unique). Deterministic for the same seed, time and memory. */
export function rankVerticalFeedOrder(
  items: ReadonlyArray<any>,
  options: { seed: number; nowMs: number; memory?: VerticalFeedMemory | null }
): string[] {
  const memory = options.memory || { seen: {}, recentFirsts: [] };
  const seenIds = new Set<string>();
  const pool: Array<{ id: string; author: string; score: number; index: number }> = [];
  items.forEach((item, index) => {
    const id = String(item?.id || "");
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    const score =
      verticalFeedJitter(options.seed, id) +
      verticalFeedFreshnessPoints(item?.createdAt, options.nowMs) -
      verticalFeedSeenPenalty(memory.seen[id], options.nowMs);
    pool.push({ id, author: verticalFeedAuthorKey(item), score, index });
  });
  pool.sort((a, b) => b.score - a.score || a.index - b.index);

  const recentFirsts = new Set(memory.recentFirsts.slice(0, VERTICAL_FEED_RANKING.recentFirstsKept));
  const counts = new Map<string, number>();
  for (const entry of pool) counts.set(entry.author, (counts.get(entry.author) || 0) + 1);
  const order: string[] = [];
  let previousAuthor = "";
  while (pool.length) {
    // Best score whose author differs from the previous post and that still leaves the rest
    // spreadable; the first post also skips recent first posts. Relax the rules only when needed.
    const fits = (entry: (typeof pool)[number], first: boolean) => {
      if (entry.author === previousAuthor) return false;
      if (first && recentFirsts.has(entry.id)) return false;
      counts.set(entry.author, (counts.get(entry.author) || 0) - 1);
      const ok = canSpread(counts, pool.length - 1, entry.author);
      counts.set(entry.author, (counts.get(entry.author) || 0) + 1);
      return ok;
    };
    let pick = pool.findIndex((entry) => fits(entry, !order.length));
    if (pick < 0 && !order.length) pick = pool.findIndex((entry) => fits(entry, false));
    if (pick < 0) pick = pool.findIndex((entry) => entry.author !== previousAuthor);
    if (pick < 0) pick = 0;
    const [entry] = pool.splice(pick, 1);
    counts.set(entry.author, (counts.get(entry.author) || 0) - 1);
    order.push(entry.id);
    previousAuthor = entry.author;
  }
  return order;
}

/** Adds a first post to the remembered list (most recent first, unique, capped). */
export function rememberVerticalFeedFirst(recentFirsts: ReadonlyArray<string>, id: string): string[] {
  const clean = String(id || "");
  if (!clean) return [...recentFirsts].slice(0, VERTICAL_FEED_RANKING.recentFirstsKept);
  return [clean, ...recentFirsts.filter((x) => x !== clean)].slice(0, VERTICAL_FEED_RANKING.recentFirstsKept);
}

/** Records a post as seen now (count + 1); keeps at most `max` most recent entries. */
export function markVerticalFeedSeenEntry(
  seen: Readonly<Record<string, VerticalFeedSeenEntry>>,
  id: string,
  nowMs: number,
  max = 500
): Record<string, VerticalFeedSeenEntry> {
  const clean = String(id || "");
  const next: Record<string, VerticalFeedSeenEntry> = { ...seen };
  if (!clean) return next;
  next[clean] = { at: nowMs, count: (seen[clean]?.count || 0) + 1 };
  const keys = Object.keys(next);
  if (keys.length > max) {
    keys.sort((a, b) => next[b].at - next[a].at);
    for (const key of keys.slice(max)) delete next[key];
  }
  return next;
}
