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
