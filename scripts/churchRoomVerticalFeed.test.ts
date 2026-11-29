import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

import * as server from "../app/api/_lib/churchRoomVerticalFeed.ts";
import * as visibility from "../app/api/_lib/feedVisibility.ts";
import * as client from "../apps/mobile/src/lib/churchRoomVerticalItem.ts";
import * as loop from "../apps/mobile/src/lib/tiktokFeedLoop.ts";
import * as branded from "../apps/mobile/src/lib/brandedVideoPoster.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const MY = "CH7-2C0ADB";
const OTHER = "CH7-OTHER1";

function row(id: string, extra: Record<string, unknown>) {
  return { id, churchId: MY, createdBy: "u_member", createdAt: "2026-11-27T10:00:00Z", text: "Hello", ...extra };
}

const testimony = row("t1", { type: "post", postType: "testimony", kind: "testimony", source: "testimony", visibility: "church" });
const announcement = row("a1", {
  type: "announcement",
  postType: "announcement",
  source: "announcement",
  visibility: "church",
  images: ["https://x.example/1.jpg", "https://x.example/2.jpg"],
  createdAt: "2026-11-27T11:00:00Z",
});
const status = row("s1", { type: "post", postType: "post", kind: "post", source: "post", visibility: "church" });
const otherChurchOnly = row("o1", { churchId: OTHER, type: "post", postType: "testimony", source: "testimony", visibility: "church" });
const otherChurchPublic = row("o2", { churchId: OTHER, type: "announcement", source: "announcement", visibility: "global" });
const tiktok = { id: "tt1", source: "system-admin-video-link", videoDisplayType: "tiktok", churchId: MY, visibility: "public" };

// ---------------------------------------------------------------- server selection + visibility

test("mixed feed: the current church's Testimony and Announcement appear (newest first)", () => {
  const picked = server.selectChurchRoomVerticalPosts([testimony, announcement, status, tiktok], { viewerChurchId: MY });
  assert.deepEqual(picked.map((x) => x.id), ["a1", "t1"]);
  assert.equal(picked[0].churchRoomKind, "announcement");
  assert.equal(picked[1].churchRoomKind, "testimony");
  assert.ok(picked.every((x) => x.verticalFeedType === "kristo"));
  // Status and TikTok rows are not Church Room vertical posts.
  assert.equal(server.churchRoomVerticalKind(status), null);
  assert.equal(server.churchRoomVerticalKind(tiktok), null);
});

test("mixed feed: another church's posts never appear (church-only or public), nor without a church", () => {
  const picked = server.selectChurchRoomVerticalPosts([otherChurchOnly, otherChurchPublic, testimony], { viewerChurchId: MY });
  assert.deepEqual(picked.map((x) => x.id), ["t1"]);
  assert.deepEqual(server.selectChurchRoomVerticalPosts([testimony, announcement], { viewerChurchId: "" }), []);
  // The other church's own members do get it (same rule, other viewer).
  assert.deepEqual(server.selectChurchRoomVerticalPosts([otherChurchOnly], { viewerChurchId: OTHER }).map((x) => x.id), ["o1"]);
});

test("mixed feed: deleted / report-hidden / church-hidden / blocked author / hidden church stay out", () => {
  const rows = [
    row("d1", { postType: "testimony", deleted: true }),
    row("d2", { postType: "testimony", status: "deleted" }),
    row("h1", { postType: "testimony", hiddenByReports: true }),
    row("h2", { type: "announcement", hiddenByChurch: true }),
    row("h3", { type: "announcement", hiddenBySystemAdmin: true }),
    row("b1", { postType: "testimony", createdBy: "u_blocked" }),
    row("ok", { postType: "testimony" }),
  ];
  const picked = server.selectChurchRoomVerticalPosts(rows, { viewerChurchId: MY, blockedUserIds: new Set(["u_blocked"]) });
  assert.deepEqual(picked.map((x) => x.id), ["ok"]);
  assert.deepEqual(
    server.selectChurchRoomVerticalPosts(rows, { viewerChurchId: MY, hiddenChurchIds: new Set([MY]) }),
    []
  );
});

test("mixed feed: the shared visibility rules are the Home Feed's own (moved, not changed)", () => {
  const route = read("app/api/church/feed/route.ts");
  assert.match(route, /from "@\/app\/api\/_lib\/feedVisibility";/);
  assert.doesNotMatch(route, /\nfunction isDiscoverableFeedItem\(/);
  assert.doesNotMatch(route, /\nfunction isStrictChurchFeedDiscoverable\(/);
  // Spot checks of the unchanged rules.
  assert.equal(visibility.isDiscoverableFeedItem({ churchId: OTHER, visibility: "church" }, MY), false);
  assert.equal(visibility.isDiscoverableFeedItem({ churchId: MY, visibility: "church" }, MY), true);
  assert.equal(visibility.isDiscoverableFeedItem({ churchId: OTHER, visibility: "global" }, ""), true);
  assert.equal(visibility.isDiscoverableFeedItem({ churchId: MY, visibility: "church", hiddenByReports: true }, MY), false);
  assert.equal(visibility.isStrictChurchFeedDiscoverable({ churchId: OTHER, visibility: "global" }, MY), false);
});

test("mixed feed endpoint: only with include=kristo, church from the server-side membership", () => {
  const src = read("app/api/video-accounts/route.ts");
  assert.match(src, /cleanParam\(url\.searchParams\.get\("include"\), 20\)\.toLowerCase\(\) === "kristo"/);
  assert.match(src, /const membership = await getActiveMembership\(viewerUserId\)/);
  assert.doesNotMatch(src.slice(src.indexOf("async function churchRoomPostsForViewer")), /x-kristo-church-id/);
  assert.match(read("apps/mobile/src/lib/videoAccountApi.ts"), /"\/api\/video-accounts\?feed=tiktok&include=kristo"/);
});

// ---------------------------------------------------------------- session order / duplicates / Back

test("mixed feed: no duplicates, stable session order, TikTok and Kristo posts mixed (not all on top)", () => {
  const ids = ["tt1", "tt2", "tt3", "tt4", "tt5", "a1", "t1", "a1", "tt2"];
  const session = loop.newTikTokFeedSession(424242, null);
  const order = loop.tiktokFeedSessionOrder(ids, session);
  assert.equal(new Set(order).size, order.length);
  assert.deepEqual([...order].sort(), ["a1", "t1", "tt1", "tt2", "tt3", "tt4", "tt5"]);
  assert.deepEqual(loop.tiktokFeedSessionOrder(ids, session), order);
  const kept = loop.tiktokFeedSessionOrder([...ids, "t2"], { ...session, order });
  assert.deepEqual(kept.slice(0, order.length), order);
  assert.equal(kept[kept.length - 1], "t2");
  // Across many sessions the church posts are not always the first two.
  let churchFirstTwo = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    const o = loop.tiktokFeedSessionOrder(ids, loop.newTikTokFeedSession(seed, null));
    if (["a1", "t1"].includes(o[0]) && ["a1", "t1"].includes(o[1])) churchFirstTwo += 1;
  }
  assert.ok(churchFirstTwo < 40, `church posts on top in ${churchFirstTwo}/200 sessions`);
});

test("mixed feed: Back from author / church returns to the same post by id (Kristo or TikTok)", () => {
  const items = [{ id: "tt1" }, { id: "a1" }, { id: "tt2" }, { id: "t1" }];
  assert.equal(loop.tiktokFeedStartIndex(items, "t1"), 3);
  assert.equal(loop.tiktokFeedStartIndex(items, "a1"), 1);
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /returnPostId = item \? String\(item\.id \|\| ""\) \|\| null : null;/);
});

// ---------------------------------------------------------------- renderers / TikTok unchanged

test("renderers: Kristo posts use Kristo's page (photo / text), TikTok posts keep TikTok's page", () => {
  assert.equal(client.isChurchRoomVerticalItem({ verticalFeedType: "kristo" }), true);
  assert.equal(client.isChurchRoomVerticalItem(tiktok), false);
  assert.equal(client.churchRoomVerticalLayout(["a.jpg"]), "photo");
  assert.equal(client.churchRoomVerticalLayout([]), "text");
  assert.equal(client.churchRoomVerticalKindOf({ churchRoomKind: "announcement" }), "announcement");
  assert.equal(client.churchRoomVerticalKindOf({ churchRoomKind: "testimony" }), "testimony");
  assert.equal(client.CHURCH_ROOM_ACCENT.testimony.color, "#3DA9FF");
  assert.equal(client.CHURCH_ROOM_ACCENT.announcement.color, "#E7C462");
  assert.deepEqual([...client.CHURCH_ROOM_ACTIONS], ["like", "comment", "share", "save", "report"]);

  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /isChurchRoomVerticalItem\(item\) \? \(\s*<ChurchRoomFeedPage/);
  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  // Kristo pages: no TikTok player / cover / 3-play loop / TikTok attribution.
  assert.doesNotMatch(page, /WatchExternalVideoSurface|FeedVideoCover|TIKTOK_FEED_MAX_PLAYS|tiktokProfileUrl|isTikTokHeaderTap/);
  assert.match(page, /<ScrollView\s+horizontal\s+pagingEnabled/);
  // Whole photo (contain) over a blurred copy of itself.
  assert.match(page, /resizeMode="contain"/);
  assert.match(page, /blurRadius=/);
  // Same church attribution rules and taps as the rest of the feed; kind label only once (badge).
  assert.match(page, /<FeedChurchBrandRow item=\{item\} variant="watch" part="avatar" source="tiktok-feed" \/>/);
  assert.match(page, /<FeedChurchBrandRow item=\{item\} variant="watch" part="name" source="tiktok-feed"/);
  assert.doesNotMatch(page, /WatchVideoMeta/);
  // Kristo pages: no purple TikTok review panel; standalone glass actions with live engagement state.
  assert.doesNotMatch(page, /reviewPanelHeight|reviewLikeTop|REVIEW_PILL|KRISTO_PURPLE|#241038|WatchPanelActions/);
  assert.match(page, /const engagement = useHomeFeedRowEngagement\(item\);/);
  assert.match(page, /CHURCH_ROOM_ACTIONS\.map\(/);
});

test("TikTok preload / player unchanged in the mixed feed", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /nearActive=\{Math\.abs\(index - activeIndex\) <= 1\}/);
  assert.match(screen, /const preloadNeighbour = IOS_FEED_TUNING && autoplay && nearActive && !active;/);
  assert.match(screen, /\.\.\.\(IOS_FEED_TUNING && autoplay \? \{ standbyCapable: true, standby: !active, resumeOnReturn: true \} : \{\}\)/);
  assert.match(screen, /maxPlays: TIKTOK_FEED_MAX_PLAYS/);
});

// ---------------------------------------------------------------- Share Control / Announcement / TikTok screen

test("Share Control: TikTok · Status · Testimony; Announcement pill opens the existing composer", () => {
  const room = read("apps/mobile/app/(tabs)/more/my-church-room/index.tsx");
  const control = room.slice(room.indexOf("function ChurchShareControl"), room.indexOf("export default function MyChurchRoom"));
  const labels = [...control.matchAll(/label="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(labels, ["TikTok", "Status", "Testimony"]);
  assert.match(room, /onTikTok=\{\(\) =>\s*router\.push\(\s*"\/more\/my-church-room\/tiktok" as any/);
  assert.match(room, /accessibilityLabel="Create announcement"/);
  const pill = room.slice(room.indexOf("s.activityHeaderRow"), room.indexOf('accessibilityLabel="Create announcement"'));
  assert.match(pill, /"\/more\/my-church-room\/announcements\/create" as any/);
  // The Announcement feature itself is still there.
  assert.ok(fs.existsSync(path.join(root, "apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx")));
});

test("TikTok screen: honest status, Connect disabled, no OAuth / Login Kit / secret / scopes", () => {
  const screen = read("apps/mobile/app/(tabs)/more/my-church-room/tiktok.tsx");
  assert.match(screen, /export const TIKTOK_ACCOUNT_CONNECTION_ENABLED = false;/);
  assert.match(screen, />Not connected</);
  assert.match(screen, /accessibilityState=\{\{ disabled: true \}\}/);
  // The Connect "button" has no press handler at all.
  const connect = screen.slice(screen.indexOf("style={s.connectButton}"), screen.indexOf("</View>", screen.indexOf("style={s.connectButton}")));
  assert.doesNotMatch(connect, /onPress/);
  assert.doesNotMatch(screen, /open\.tiktokapis|v2\/auth\/authorize|client_secret|client_key|access_token|openAuthSessionAsync|user\.info|video\.list/);
  assert.match(screen, /"\/more\/media\/video-links"/);
  assert.match(screen, /router\.push\("\/video-links" as any\)/);
});

// ---------------------------------------------------------------- kristo:branded-poster (iOS crash)

test("branded poster marker never reaches <Image>: Video Links, share payload, shared chat card", () => {
  assert.equal(branded.toRenderableImageUri("kristo:branded-poster"), null);
  assert.equal(branded.toRenderableImageUri("https://i.ytimg.com/vi/x/hqdefault.jpg"), "https://i.ytimg.com/vi/x/hqdefault.jpg");
  assert.equal(branded.toRenderableImageUri("http://192.168.12.151:9000/b/p.jpg"), "http://192.168.12.151:9000/b/p.jpg");
  assert.equal(branded.toRenderableImageUri("file:///var/x.jpg"), "file:///var/x.jpg");
  assert.equal(branded.toRenderableImageUri("data:image/jpeg;base64,AAAA"), "data:image/jpeg;base64,AAAA");
  assert.equal(branded.toRenderableImageUri(""), null);

  const links = read("apps/mobile/app/(tabs)/more/media/video-links.tsx");
  assert.match(links, /const renderable = toRenderableImageUri\(uri\);/);
  assert.equal((links.match(/<LinkThumbnail uri=/g) || []).length, 2);
  assert.doesNotMatch(links, /source=\{\{ uri: (link|preview)\.thumbnailUrl \}\}/);

  const share = read("apps/mobile/src/lib/homeFeedShare.ts");
  assert.match(share, /const posterUri =\s*toRenderableImageUri\(/);
  const card = read("apps/mobile/src/components/messages/SharedContentCard.tsx");
  assert.match(card, /const posterUri = homeFeedMediaUrl\(toRenderableImageUri\(shared\.posterUri\) \|\| ""\);/);
});
