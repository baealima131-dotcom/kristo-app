/**
 * A screen outside the Home Feed (the vertical TikTok / Testimony / Bible feed's Search button) asks
 * Home to open its existing search sheet. Same pattern as homeFeedWatchRequest: consumed once by
 * HomeFeedScreen when it is focused again, expires after a few seconds. No second search system.
 */

export const HOME_FEED_SEARCH_REQUEST_TTL_MS = 10_000;

let pendingAt = 0;

export function queueHomeFeedSearchRequest(source: string, now = Date.now()): void {
  pendingAt = now;
  console.log("KRISTO_HOME_SEARCH_REQUEST_QUEUED", { source });
}

/** True once (and clears it) when a fresh request is waiting. */
export function consumeHomeFeedSearchRequest(now = Date.now()): boolean {
  const at = pendingAt;
  pendingAt = 0;
  return at > 0 && now - at <= HOME_FEED_SEARCH_REQUEST_TTL_MS;
}
