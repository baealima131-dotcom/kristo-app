import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import * as loop from "../apps/mobile/src/lib/tiktokFeedLoop.ts";
import * as searchRequest from "../apps/mobile/src/lib/homeFeedSearchRequest.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const R = loop.VERTICAL_FEED_RANKING;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-02T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** 12 posts from 12 different authors, all 10 days old (no freshness), none seen. */
function posts(n = 12, ageDays = 10) {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    source: "system-admin-video-link",
    creatorId: `https://www.tiktok.com/@creator${i + 1}`,
    createdAt: iso(NOW - ageDays * DAY),
  }));
}
const empty = { seen: {}, recentFirsts: [] };

// ---------------------------------------------------------------- order

test("session-stable: same seed, time and memory → the same order; every post exactly once", () => {
  const items = [...posts(), { id: "p3" }]; // a duplicate id appears once
  const a = loop.rankVerticalFeedOrder(items, { seed: 4242, nowMs: NOW, memory: empty });
  const b = loop.rankVerticalFeedOrder(items, { seed: 4242, nowMs: NOW, memory: empty });
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 12);
  assert.deepEqual([...a].sort(), posts().map((p) => p.id).sort());
  // Within a session the kept order wins (reload / Back): tiktokFeedSessionOrder with session.order.
  const kept = loop.tiktokFeedSessionOrder([...a, "p13"], { seed: 4242, order: a, avoidFirst: null });
  assert.deepEqual(kept, [...a, "p13"]);
});

test("fresh opens: different orders and varied first posts (not a fixed sequence)", () => {
  const items = posts();
  const firsts = new Set<string>();
  const orders = new Set<string>();
  for (let open = 0; open < 20; open += 1) {
    const order = loop.rankVerticalFeedOrder(items, { seed: 1000 + open * 7919, nowMs: NOW, memory: empty });
    firsts.add(order[0]);
    orders.add(order.join(","));
  }
  assert.ok(firsts.size >= 6, `first posts vary: ${[...firsts].join(",")}`);
  assert.equal(orders.size, 20, "every fresh open has its own order");
});

test("seen penalty: a just-seen post ranks below every unseen post", () => {
  const items = posts();
  for (let seed = 1; seed <= 50; seed += 1) {
    const order = loop.rankVerticalFeedOrder(items, { seed, nowMs: NOW, memory: { seen: { p1: { at: NOW - HOUR, count: 1 } }, recentFirsts: [] } });
    assert.equal(order[order.length - 1], "p1", `seed ${seed}`);
  }
  assert.equal(loop.verticalFeedSeenPenalty({ at: NOW - HOUR, count: 1 }, NOW), R.seenPenaltyMax);
  assert.equal(loop.verticalFeedSeenPenalty({ at: NOW - HOUR, count: 3 }, NOW), R.seenPenaltyMax + R.repeatSeenExtra);
  assert.ok(R.seenPenaltyMax >= R.jitter + R.freshnessMax, "penalty outweighs jitter + freshness");
});

test("seen penalty fades: full for 12 h, then linear to 0 at 5 days; older posts resurface", () => {
  const pen = (ageMs: number) => loop.verticalFeedSeenPenalty({ at: NOW - ageMs, count: 1 }, NOW);
  assert.equal(pen(11 * HOUR), R.seenPenaltyMax);
  const mid = pen(Math.round((12 * HOUR + 5 * DAY) / 2));
  assert.ok(mid > 0 && mid < R.seenPenaltyMax, `fading (${mid})`);
  assert.ok(pen(2 * DAY) > pen(3 * DAY) && pen(3 * DAY) > pen(4 * DAY), "monotonic fade");
  assert.equal(pen(5 * DAY), 0);
  assert.equal(pen(30 * DAY), 0);
  assert.equal(loop.verticalFeedSeenPenalty(null, NOW), 0);
  // Seen 6 days ago: no longer pushed down — it can lead again.
  let led = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    const order = loop.rankVerticalFeedOrder(posts(), { seed, nowMs: NOW, memory: { seen: { p1: { at: NOW - 6 * DAY, count: 5 } }, recentFirsts: [] } });
    if (order[0] === "p1") led += 1;
  }
  assert.ok(led >= 5, `resurfaced first ${led}/200`);
});

test("freshness: small and capped — a brand-new post does not pin the top", () => {
  assert.equal(loop.verticalFeedFreshnessPoints(iso(NOW), NOW), R.freshnessMax);
  assert.equal(loop.verticalFeedFreshnessPoints(iso(NOW - 3 * DAY), NOW), 0);
  assert.equal(loop.verticalFeedFreshnessPoints("not a date", NOW), 0);
  assert.ok(R.freshnessMax < R.jitter, "freshness smaller than the per-open jitter");
  const items = [{ ...posts(1)[0], id: "new", createdAt: iso(NOW - HOUR) }, ...posts(11)];
  let newFirst = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    if (loop.rankVerticalFeedOrder(items, { seed, nowMs: NOW, memory: empty })[0] === "new") newFirst += 1;
  }
  // Boosted (more often than 1/12 = 25 of 300) but far from always.
  assert.ok(newFirst > 25 && newFirst < 200, `new post first in ${newFirst}/300 opens`);
});

test("recent first posts are avoided for the first position (memory survives restarts)", () => {
  const recentFirsts = ["p1", "p2", "p3", "p4", "p5"];
  for (let seed = 1; seed <= 100; seed += 1) {
    const order = loop.rankVerticalFeedOrder(posts(), { seed, nowMs: NOW, memory: { seen: {}, recentFirsts } });
    assert.ok(!recentFirsts.includes(order[0]), `seed ${seed} starts with ${order[0]}`);
  }
  // Only remembered posts left → still a first post (never an empty feed).
  assert.equal(loop.rankVerticalFeedOrder(posts(2), { seed: 1, nowMs: NOW, memory: { seen: {}, recentFirsts: ["p1", "p2"] } }).length, 2);
  // The remembered list: most recent first, unique, capped.
  let list: string[] = [];
  for (const id of ["a", "b", "a", "c", "d", "e", "f", "g"]) list = loop.rememberVerticalFeedFirst(list, id);
  assert.deepEqual(list, ["g", "f", "e", "d", "c"]);
  assert.equal(R.recentFirstsKept, 5);
  // Persisted on the device (AsyncStorage), read early, never breaking the feed.
  const memory = read("apps/mobile/src/lib/verticalFeedMemory.ts");
  assert.match(memory, /AsyncStorage\.getItem\(SEEN_KEY\)/);
  assert.match(memory, /AsyncStorage\.getItem\(FIRSTS_KEY\)/);
  assert.match(memory, /\.catch\(\(\) => \{\}\)/);
});

test("author spread: no two posts from the same creator / author in a row when avoidable", () => {
  const items = [
    ...["a1", "a2", "a3", "a4"].map((id) => ({ id, source: "system-admin-video-link", creatorId: "https://www.tiktok.com/@same" })),
    ...["b1", "b2", "b3", "b4"].map((id) => ({ id, authorUserId: `u_${id}` })),
    ...["c1", "c2", "c3", "c4"].map((id) => ({ id, source: "system-admin-video-link", videoUrl: `https://www.tiktok.com/@c${id}/video/1` })),
  ];
  for (let seed = 1; seed <= 100; seed += 1) {
    const order = loop.rankVerticalFeedOrder(items, { seed, nowMs: NOW, memory: empty });
    const byId = new Map(items.map((i) => [i.id, loop.verticalFeedAuthorKey(i)]));
    for (let i = 1; i < order.length; i += 1) {
      assert.notEqual(byId.get(order[i]), byId.get(order[i - 1]), `seed ${seed} at ${i}: ${order.join(",")}`);
    }
  }
  assert.equal(loop.verticalFeedAuthorKey({ id: "x", source: "system-admin-video-link", videoUrl: "https://www.tiktok.com/@Abc/video/9" }), "creator:@abc");
  assert.equal(loop.verticalFeedAuthorKey({ id: "x" }), "post:x", "unknown author → its own key");
  // Only one author left → a run is allowed rather than hiding posts.
  assert.equal(loop.rankVerticalFeedOrder(items.slice(0, 4), { seed: 1, nowMs: NOW, memory: empty }).length, 4);
});

test("seen marking: count + time recorded, newest kept when capped", () => {
  let seen = loop.markVerticalFeedSeenEntry({}, "p1", NOW - 10);
  seen = loop.markVerticalFeedSeenEntry(seen, "p1", NOW);
  assert.deepEqual(seen.p1, { at: NOW, count: 2 });
  let many = {};
  for (let i = 0; i < 5; i += 1) many = loop.markVerticalFeedSeenEntry(many, `x${i}`, NOW + i, 3);
  assert.deepEqual(Object.keys(many).sort(), ["x2", "x3", "x4"]);
});

test("screen wiring: seen after ~2 s, record_view with the server's minimums, shared post starts first", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /const VERTICAL_FEED_SEEN_MS = 2000;/);
  assert.match(screen, /setTimeout\(\(\) => markVerticalFeedPostSeen\(activeItemId\), VERTICAL_FEED_SEEN_MS\)/);
  assert.match(screen, /const viewMs = activeIsKristo \? 2000 : 3000;/);
  assert.match(screen, /recordQualifiedHomeFeedPostView\(\{\s*postId: activeItemId,\s*dwellMs: viewMs,\s*mediaKind: activeIsKristo \? \(activeHasImages \? "image" : "text"\) : "video",\s*\}\)/);
  assert.match(screen, /void loadVerticalFeedMemory\(\);/);
  // Shared post / Back: the start is found by id in whatever order the session has.
  assert.match(screen, /const start = tiktokFeedStartIndex\(items, resumePostId\);/);
  assert.equal(loop.tiktokFeedStartIndex([{ id: "a" }, { id: "shared" }, { id: "c" }], "shared"), 1);
  // Only a new session remembers its first post (Back into the same session does not).
  assert.match(screen, /const \[freshSession\] = useState\(\(\) => !feedSession\?\.order\);/);
});

// ---------------------------------------------------------------- header

test("header: Home's own pieces — Back, PremiumSearchButton, KristoBrandLogo, HeaderInboxIcons", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /import \{ KristoBrandLogo \} from "@\/src\/components\/homeFeed\/KristoBrandLogo";/);
  assert.match(screen, /import \{ HEADER_INBOX_ROUTES, HeaderInboxIcons \} from "@\/src\/components\/homeFeed\/HeaderInboxIcons";/);
  assert.match(screen, /import \{ PremiumSearchButton \} from "@\/src\/components\/homeFeed\/HomeFeedTopBar";/);
  assert.match(read("apps/mobile/src/components/homeFeed/HomeFeedTopBar.tsx"), /export function PremiumSearchButton\(/);
  const bar = screen.slice(screen.indexOf("<View style={[s.topBar, { top: insets.top }]}"), screen.indexOf("<View style={[s.belowBar"));
  const order = ['accessibilityLabel="Go back"', "<PremiumSearchButton", "<KristoBrandLogo />", "<HeaderInboxIcons"].map((x) => bar.indexOf(x));
  assert.ok(order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]), `order ${order}`);
  // Bar height unchanged (video area and panel position stay as they were).
  assert.match(screen, /const TOP_BAR = 40;/);
  // Sound / shared-post chip moved just below the bar.
  assert.match(screen, /<View style=\{\[s\.belowBar, \{ top: insets\.top \+ TOP_BAR \+ 8 \}\]\} pointerEvents="none">/);
  assert.match(screen.slice(screen.indexOf("<View style={[s.belowBar")), /Gusa kuwasha sauti/);
});

test("header: Messages and Call route exactly like Home", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  const home = read("apps/mobile/src/components/homeFeed/HomeFeedTopBar.tsx");
  const routeExpr = /target === "messages" \? openMessagesInbox\(navigation as any\) : router\.push\(HEADER_INBOX_ROUTES\[target\] as any\)/;
  assert.match(screen, routeExpr);
  assert.match(home, routeExpr);
  const routes = read("apps/mobile/src/components/homeFeed/HeaderInboxIcons.tsx");
  assert.match(routes, /calls: "\/\(tabs\)\/more\/my-church-room\/messages\/calls"/);
});

test("Search: queues one request and goes to Home, which opens its existing search sheet once", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /queueHomeFeedSearchRequest\("vertical-feed"\);\s*router\.navigate\("\/\(tabs\)" as any\);/);
  const homeScreen = read("apps/mobile/src/components/homeFeed/HomeFeedScreen.tsx");
  assert.match(homeScreen, /if \(!screenFocused\) return;\s*if \(consumeHomeFeedSearchRequest\(\)\) setSearchSheetOpen\(true\);/);
  // Consumed once; expires.
  const t = 1_000_000;
  searchRequest.queueHomeFeedSearchRequest("test", t);
  assert.equal(searchRequest.consumeHomeFeedSearchRequest(t + 100), true);
  assert.equal(searchRequest.consumeHomeFeedSearchRequest(t + 200), false, "only once");
  searchRequest.queueHomeFeedSearchRequest("test", t);
  assert.equal(searchRequest.consumeHomeFeedSearchRequest(t + searchRequest.HOME_FEED_SEARCH_REQUEST_TTL_MS + 1), false, "expired");
  assert.equal(searchRequest.consumeHomeFeedSearchRequest(t), false, "nothing queued");
});

test("purple panel regression: the TikTok page component and panel styles are byte-identical to HEAD", async () => {
  const { execSync } = await import("node:child_process");
  const head = execSync("git show HEAD:apps/mobile/app/video-links/index.tsx", { cwd: root }).toString();
  const cur = read("apps/mobile/app/video-links/index.tsx");
  const block = (src: string, a: string, b: string) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  assert.equal(block(cur, "function TikTokFeedPage({", "function HeartBurst("), block(head, "function TikTokFeedPage({", "function HeartBurst("));
  const styles = ["  // EXPERIMENTAL review variant: Like at the play / pause level", "  topBarBg: {"] as const;
  assert.equal(block(cur, ...styles), block(head, ...styles));
});
