import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import * as metadata from "../app/api/_lib/videoLinkMetadata.ts";
import * as churchLinks from "../app/api/_lib/churchVideoLinks.ts";
import * as serverKey from "../app/api/_lib/videoAccountKey.ts";
import * as mobileKey from "../apps/mobile/src/lib/videoAccountKey.ts";
import * as player from "../apps/mobile/src/lib/externalVideoPlayerHtml.ts";
import * as creator from "../apps/mobile/src/lib/tiktokCreatorEmbed.ts";
import * as feedLoop from "../apps/mobile/src/lib/tiktokFeedLoop.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// ---------------------------------------------------------------- TikTok Watch (Embed Player)

test("TikTok link → post id; other links are not TikTok", () => {
  assert.equal(player.tiktokVideoIdFromUrl("https://www.tiktok.com/@scout2015/video/6718335390845095173"), "6718335390845095173");
  assert.equal(player.tiktokVideoIdFromUrl("https://m.tiktok.com/@a.b_c/video/12345678?lang=en"), "12345678");
  assert.equal(player.tiktokVideoIdFromUrl("http://www.tiktok.com/@a/video/12345678"), null);
  assert.equal(player.tiktokVideoIdFromUrl("https://evil.com/@a/video/12345678"), null);
  assert.equal(player.tiktokVideoIdFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);
});

test("Embed Player URL uses documented flags only (autoplay on, no loop)", () => {
  const url = new URL(player.tiktokEmbedPlayerUrl("6718335390845095173")!);
  assert.equal(url.origin + url.pathname, "https://www.tiktok.com/player/v1/6718335390845095173");
  const documented = new Set([
    "controls", "progress_bar", "play_button", "volume_control", "fullscreen_button", "timestamp",
    "loop", "autoplay", "music_info", "description", "rel", "native_context_menu", "closed_caption", "force_muted",
  ]);
  for (const key of url.searchParams.keys()) assert.ok(documented.has(key), `undocumented param ${key}`);
  assert.equal(url.searchParams.get("autoplay"), "1");
  assert.equal(url.searchParams.get("loop"), "0");
  assert.equal(player.tiktokEmbedPlayerUrl("abc"), null);
});

/** Runs the player page's script with a fake TikTok iframe and collects what it posts to the app. */
function runPlayerPage(html: string, extra: Record<string, unknown> = {}) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const posted: any[] = [];
  const sentToPlayer: any[] = [];
  const frameWindow = { postMessage: (msg: any, origin: string) => sentToPlayer.push({ msg, origin }) };
  const listeners: Array<(e: any) => void> = [];
  const win: any = {
    // Diagnostic {type:'dbg'} lines (dev only) are not part of the page's behavior.
    ReactNativeWebView: { postMessage: (s: string) => { const m = JSON.parse(s); if (m?.type !== "dbg") posted.push(m); } },
    addEventListener: (type: string, fn: any) => type === "message" && listeners.push(fn),
  };
  const sandbox: any = {
    window: win,
    document: { getElementById: () => ({ contentWindow: frameWindow }) },
    JSON,
    Number,
    setInterval: () => 0,
    clearInterval: () => {},
    ...extra,
  };
  vm.runInNewContext(scripts[0], sandbox);
  const fromPlayer = (data: any) => listeners.forEach((fn) => fn({ source: frameWindow, data }));
  const fromOther = (data: any) => listeners.forEach((fn) => fn({ source: {}, data }));
  return { posted, sentToPlayer, fromPlayer, fromOther, win };
}

test("player page: TikTok onStateChange / onPlayerError → playing / ended / error / blocked", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173")!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onPlayerReady" });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 3 }); // buffering
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 }); // playing
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 }); // duplicate ignored
  page.fromPlayer(JSON.stringify({ "x-tiktok-player": true, type: "onStateChange", value: 0 })); // string payload
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 0 }); // ended only once
  page.fromPlayer({ "x-tiktok-player": true, type: "onPlayerError", value: { errorCode: 3002, errorType: "AUTOPLAY_ERROR" } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onPlayerError", value: { errorCode: 1001, errorType: "INVALID_VIDEO" } });
  assert.deepEqual(page.posted, [
    { type: "playing" },
    { type: "ended" },
    { type: "blocked", code: 3002 },
    { type: "error", code: 1001 },
  ]);
});

test("player page: messages not from the TikTok frame (or without x-tiktok-player) are ignored", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173")!);
  page.fromOther({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.fromPlayer({ type: "onStateChange", value: 1 });
  assert.deepEqual(page.posted, []);
});

test("player page: pause / replay use TikTok's documented commands", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173")!);
  page.win.kristoPause();
  page.win.kristoReplay();
  assert.deepEqual(
    JSON.parse(JSON.stringify(page.sentToPlayer.map((s) => s.msg))),
    [
      { type: "pause", value: null, "x-tiktok-player": true },
      { type: "seekTo", value: 0, "x-tiktok-player": true },
      { type: "play", value: null, "x-tiktok-player": true },
    ]
  );
  assert.equal(player.parseExternalPlayerMessage(JSON.stringify({ type: "blocked", code: 3002 }))?.type, "blocked");
});

test("Watch: TikTok gets its own surface; YouTube / Facebook / uploads untouched", () => {
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const surface = watch.slice(watch.indexOf("function WatchExternalVideoSurface("), watch.indexOf("/** Base origin of the local TikTok player page"));
  assert.match(surface, /isFacebookVideoLinkItem\(item\)\) \{\s*return <WatchFacebookVideoSurface item=\{item\} \/>/);
  assert.match(surface, /youtubeId\) \{\s*return <WatchYouTubeVideoSurface item=\{item\} videoId=\{youtubeId\} \/>/);
  assert.match(surface, /tiktokId\) \{\s*return <WatchTikTokVideoSurface item=\{item\} videoId=\{tiktokId\} engine=\{tiktok\} \/>/);
  const tiktok = watch.slice(watch.indexOf("function WatchTikTokVideoSurface("), watch.indexOf("function WatchVideoMeta("));
  // Cover until playing, end cover, background / focus pause, link-outs outside Kristo.
  assert.match(tiktok, /showPlayer && !started && !ended \? <ExternalVideoStartCover/);
  assert.match(tiktok, /showPlayer && ended \? <ExternalVideoEndCover/);
  assert.match(tiktok, /AppState\.addEventListener\("change"[\s\S]*?if \(next === "background"\) \{\s*playingWhenLeft = playbackRef\.current\.playing;\s*pause\(\)/);
  assert.match(tiktok, /if \(!screenFocused\) \{\s*playingWhenBlurredRef\.current = playbackRef\.current\.playing;\s*pause\(\);/);
  assert.match(tiktok, /onShouldStartLoadWithRequest=\{allowNavigation\}/);
  assert.match(tiktok, /onOpenWindow=\{\(event\) => openTikTokLinkOutside\(/);
  assert.doesNotMatch(watch, /tiktok\.com\/player\/v1/);
});

// ---------------------------------------------------------------- Creator Profile embed

test("Creator embed only for a valid tiktok:@handle key", () => {
  assert.equal(creator.tiktokHandleFromAccountKey("tiktok:@mchungaji.joe"), "mchungaji.joe");
  assert.equal(creator.tiktokHandleFromAccountKey("tiktok:@scout2015"), "scout2015");
  assert.equal(creator.tiktokHandleFromAccountKey("tiktok:name:joe"), "");
  assert.equal(creator.tiktokHandleFromAccountKey("youtube:@blender"), "");
  assert.equal(creator.tiktokHandleFromAccountKey('tiktok:@a"><script>'), "");
  assert.equal(creator.tiktokHandleFromAccountKey("tiktok:@" + "a".repeat(25)), "");
});

test("Creator embed HTML is TikTok's documented oEmbed blockquote + embed.js", () => {
  const html = creator.buildTikTokCreatorEmbedHtml("scout2015")!;
  assert.match(html, /<blockquote class="tiktok-embed" cite="https:\/\/www\.tiktok\.com\/@scout2015" data-unique-id="scout2015"/);
  assert.match(html, /data-embed-type="creator"/);
  assert.match(html, /<script async src="https:\/\/www\.tiktok\.com\/embed\.js"><\/script>/);
  assert.equal(creator.buildTikTokCreatorEmbedHtml("bad handle"), null);
  // No iframe from TikTok in time → the section is hidden (current fallback stays).
  assert.match(html, /if\(!document\.querySelector\('iframe'\)\)[\s\S]*type:'unavailable'/);
  assert.match(read("apps/mobile/src/components/videoLinks/TikTokCreatorEmbed.tsx"), /message\?\.type === "unavailable"\) \{\s*onUnavailable\?\.\(\);/);
  const screen = read("apps/mobile/app/video-account.tsx");
  assert.match(screen, /=== "tiktok" \? tiktokHandleFromAccountKey\(/);
  assert.match(screen, /tiktokHandle && !creatorEmbedFailed \?/);
});

test("No TikTok Login Kit / OAuth / client key or secret / Content Posting anywhere in the change", () => {
  const files = [
    "apps/mobile/src/lib/externalVideoPlayerHtml.ts",
    "apps/mobile/src/lib/tiktokCreatorEmbed.ts",
    "apps/mobile/src/components/videoLinks/TikTokCreatorEmbed.tsx",
    "apps/mobile/app/video-links/index.tsx",
    "app/api/church/video-links/route.ts",
  ];
  for (const file of files) {
    const src = read(file);
    assert.doesNotMatch(src, /open\.tiktokapis\.com|\/v2\/oauth|client_key|client_secret|TIKTOK_CLIENT|login\.kit|user\.info|video\.publish/i, file);
  }
});

// ---------------------------------------------------------------- Home long-press

test("Home tab: normal tap unchanged, long press (500 ms) opens the TikTok feed, ring is short", () => {
  const layout = read("apps/mobile/app/(tabs)/_layout.tsx");
  const home = layout.slice(layout.indexOf('name="index"'), layout.indexOf('name="more"'));
  assert.match(home, /onPress=\{onPress\}/);
  assert.match(home, /onLongPress=\{openTikTokLinkFeedFromHome\}/);
  assert.match(home, /delayLongPress=\{LIVE_RING_LONG_PRESS_MS\}/);
  assert.match(home, /<HomeTabIcon focused=\{homeFeedInFront\}/);
  assert.match(layout, /const homeFeedInFront = segments\[0\] === "\(tabs\)" && String\(segments\[1\] \|\| "index"\) === "index";/);
  assert.match(layout, /signalHomeTabLongPress\(\);[\s\S]*?router\.push\("\/video-links"/);
  const ring = read("apps/mobile/src/components/homeFeed/HomeTabRing.tsx");
  const hint = Number(ring.match(/HOME_RING_HINT_MS = (\d+)/)?.[1]);
  assert.ok(hint > 0 && hint <= 3000, "hint ring lasts a few seconds only");
  assert.match(ring, /iterations: Math\.ceil\(HOME_RING_HINT_MS \/ PULSE_MS\)/);
  assert.match(ring, /isReduceMotionEnabled/);
});

test("TikTok feed endpoint: read only, TikTok links only", () => {
  const route = read("app/api/video-accounts/route.ts");
  assert.match(route, /if \(feed !== "tiktok"\)/);
  assert.match(route, /=== "tiktok"\)/);
  assert.doesNotMatch(route, /upsertFeedItem|deleteFeedItem|INSERT|UPDATE /);
});

// ---------------------------------------------------------------- Church Video Links

test("church link ids and ownership", () => {
  const id = churchLinks.churchVideoLinkId("church_dev_default", "tiktok", "6718335390845095173");
  assert.equal(id, "church-video-church_dev_default-tiktok-6718335390845095173");
  assert.ok(churchLinks.isChurchVideoLinkId(id));
  assert.ok(churchLinks.isChurchVideoLinkId("church-video-KR-12.AB-youtube-dQw4w9WgXcQ"));
  assert.ok(!churchLinks.isChurchVideoLinkId("church-video--tiktok-123456789"));
  assert.ok(!churchLinks.isChurchVideoLinkId("system-admin-video-tiktok-123456789"));
  assert.ok(!churchLinks.isChurchVideoLinkId("church-video-system-admin-global-youtube-dQw4w9WgXcQ"));
  assert.ok(!churchLinks.isValidChurchIdForVideoLinks("system-admin-global"));

  const church = { source: "system-admin-video-link", linkOwnerType: "church", churchId: "church_dev_default" };
  const global = { source: "system-admin-video-link", churchId: "system-admin-global" };
  for (const [item, owned] of [[church, true], [global, false], [{ ...church, source: "media-upload" }, false]] as const) {
    assert.equal(churchLinks.isChurchVideoLinkItem(item), owned);
    // App and server agree.
    assert.equal(mobileKey.isChurchOwnedVideoLink(item), owned);
  }
  assert.equal(mobileKey.isExternalVideoAccountLink(global), true);
  assert.equal(mobileKey.isExternalVideoAccountLink(church), false);
});

test("roles: Pastor manages all, Trusted Host adds + manages own, member none", () => {
  assert.equal(churchLinks.churchVideoLinkRole({ isActualChurchPastor: true }), "pastor");
  assert.equal(churchLinks.churchVideoLinkRole({ hasPastorRole: true }), "pastor");
  assert.equal(churchLinks.churchVideoLinkRole({ isMediaHost: true }), "host");
  assert.equal(churchLinks.churchVideoLinkRole({}), null);
  const item = { createdBy: "u-host" };
  assert.ok(churchLinks.canManageChurchVideoLink("pastor", item, "u-pastor"));
  assert.ok(churchLinks.canManageChurchVideoLink("host", item, "u-host"));
  assert.ok(!churchLinks.canManageChurchVideoLink("host", item, "u-other-host"));
  assert.ok(!churchLinks.canManageChurchVideoLink(null, item, "u-host"));
});

test("church route: church from membership, 403 for members, same metadata helpers", () => {
  const route = read("app/api/church/video-links/route.ts");
  assert.match(route, /const ctx = await guard\(req\)/);
  assert.match(route, /evaluateChurchMediaAccess\(/);
  assert.match(route, /if \(!role\) return json\(\{ ok: false, error: FORBIDDEN \}, 403\)/);
  assert.doesNotMatch(route, /body\?\.churchId/);
  assert.match(route, /churchId: ctx\.churchId,\s*ownerChurchId: ctx\.churchId,\s*linkOwnerType: CHURCH_VIDEO_LINK_OWNER_TYPE/);
  assert.match(route, /source: "system-admin-video-link"/);
  // A church hide never clears a System Admin hide.
  assert.match(route, /hiddenBySystemAdmin: previous && !previous\.deleted \? previous\.hiddenBySystemAdmin === true : false/);
  assert.doesNotMatch(route, /CREATE TABLE|ALTER TABLE|POLICY/i);
});

test("System Admin oversight: list shows church links, hide / delete accept church ids", () => {
  const admin = read("app/api/system-admin/video-links/metadata/route.ts");
  assert.match(admin, /linkOwnerType: isChurchVideoLinkItem\(item\) \? "church" : "system-admin"/);
  assert.match(admin, /isChurchVideoLinkId\(id\);/);
  // Helpers moved out without a second copy.
  assert.doesNotMatch(admin, /function parseVideoUrl|async function youtubeMetadata|async function tiktokMetadata/);
});

test("moved metadata helper: parseVideoUrl behaves as before", () => {
  assert.equal(metadata.parseVideoUrl("https://youtu.be/dQw4w9WgXcQ")?.videoId, "dQw4w9WgXcQ");
  assert.equal(metadata.parseVideoUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")?.provider, "youtube");
  const tiktok = metadata.parseVideoUrl("https://www.tiktok.com/@scout2015/video/6718335390845095173?x=1");
  assert.equal(tiktok?.provider, "tiktok");
  assert.equal(tiktok?.url.toString(), "https://www.tiktok.com/@scout2015/video/6718335390845095173");
  assert.equal(metadata.parseVideoUrl("http://youtu.be/dQw4w9WgXcQ"), null);
  assert.equal(metadata.parseVideoUrl("https://example.com/v/1"), null);
});

test("Home Feed / church feed / Video Account handling of church links", () => {
  const feed = read("app/api/church/feed/route.ts");
  assert.match(feed, /if \(!isGlobalFeedScope && isExternalVideoLinkFeedItem\(x\)\) return false;/);
  // The visibility rules moved unchanged to a shared file (also used by the mixed vertical feed).
  assert.match(read("app/api/_lib/feedVisibility.ts"), /item\?\.hiddenByChurch === true/);
  const accounts = read("app/api/video-accounts/route.ts");
  assert.match(accounts, /\.filter\(\(item: any\) => !isChurchVideoLinkItem\(item\)\)/);
  assert.equal(serverKey.isVisibleVideoLinkItem({
    source: "system-admin-video-link", videoUrl: "https://www.tiktok.com/@a/video/12345678", hiddenByChurch: true,
  }), false);
  const brand = read("apps/mobile/src/components/homeFeed/FeedChurchBrandRow.tsx");
  assert.match(brand, /const externalVideoAccount = isExternalVideoAccountLink\(item\);/);
  assert.match(brand, /else openChurchOverviewFromFeedItem\(item, \{ source \}\);/);
  const media = read("apps/mobile/app/(tabs)/more/media.tsx");
  assert.match(media, /isActualChurchPastor \|\| isApprovedMediaHost \? \(\s*\/\/ Church Video Links/);
});

test("TikTok link without author_url: the @handle in the video link names the account (server = app)", () => {
  const item = { source: "system-admin-video-link", videoDisplayType: "tiktok", videoUrl: "https://www.tiktok.com/@Scout2015/video/6718335390845095173" };
  assert.equal(serverKey.videoAccountIdentity(item).key, "tiktok:@scout2015");
  assert.equal(mobileKey.videoAccountIdentity(item).key, "tiktok:@scout2015");
  assert.equal(creator.tiktokHandleFromAccountKey(mobileKey.videoAccountIdentity(item).key), "scout2015");
  // A saved profile link still wins; a non-TikTok video link gives no handle.
  assert.equal(serverKey.videoAccountIdentity({ ...item, creatorId: "https://www.tiktok.com/@other" }).key, "tiktok:@other");
  assert.equal(serverKey.videoAccountIdentity({ videoDisplayType: "tiktok", videoUrl: "https://evil.com/@x/video/1" }).key, "");
  assert.match(read("app/api/_lib/videoLinkMetadata.ts"), /`https:\/\/www\.tiktok\.com\/\$\{handle\}`/);
});

test("Home page cache keeps linkOwnerType so cached church link cards still open the Church Overview", async () => {
  const { slimHomeFeedPageCacheRows } = await import("../apps/mobile/src/components/homeFeed/homeFeedPageCacheRow.ts");
  const [row] = slimHomeFeedPageCacheRows([{
    id: "church-video-CH7-tiktok-6718335390845095173", churchId: "CH7", source: "system-admin-video-link",
    linkOwnerType: "church", ownerChurchId: "CH7", videoDisplayType: "tiktok",
    videoUrl: "https://www.tiktok.com/@scout2015/video/6718335390845095173",
  }]);
  assert.equal(row.linkOwnerType, "church");
  assert.equal(mobileKey.isChurchOwnedVideoLink(row), true);
});

test("player page: end reached by time (Android: TikTok reports buffering at the end) → ended once; replay re-arms", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173")!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 5.2, duration: 10.495011 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10.495011, duration: 10.495011 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 3 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10.495011, duration: 10.495011 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 }); // replay
  // A stale end position right after "playing" is not an end.
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10.495011, duration: 10.495011 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 0.4, duration: 10.495011 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10.4, duration: 10.495011 } });
  assert.deepEqual(JSON.parse(JSON.stringify(page.posted)), [
    { type: "playing" }, { type: "ended" }, { type: "playing" }, { type: "ended" },
  ]);
});

test("TikTok-only feed: TikTok player as video engine only; Kristo's own controls over the video", () => {
  const url = new URL(player.tiktokEmbedPlayerUrl("6718335390845095173", { engineOnly: true })!);
  for (const key of ["controls", "progress_bar", "play_button", "volume_control", "fullscreen_button", "timestamp", "music_info", "description"]) {
    assert.equal(url.searchParams.get(key), "0", key);
  }
  // Watch on Home keeps TikTok's controls.
  assert.equal(new URL(player.tiktokEmbedPlayerUrl("6718335390845095173")!).searchParams.get("controls"), "1");
  // Sound OFF: plays muted; tap while playing muted → sound on; tap again → pause.
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: true });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.win.kristoTap(); // playing + muted → sound on
  page.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: false });
  page.win.kristoSetSound(false); // Sound OFF re-sent on "playing" must not undo the viewer's tap
  page.win.kristoTap(); // playing with sound → pause
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 2 });
  page.win.kristoTap(); // paused → play
  assert.deepEqual(JSON.parse(JSON.stringify(page.sentToPlayer.map((x) => x.msg.type))), ["unMute", "pause", "play"]);
  // (Position reports {type:"pos"} are checked separately.)
  assert.deepEqual(JSON.parse(JSON.stringify(page.posted.filter((m: any) => m.type !== "pos"))), [
    { type: "muted", value: true }, { type: "playing" }, { type: "muted", value: false }, { type: "paused" },
  ]);
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /tiktok=\{\{\s*engineOnly: true,\s*autoplay: true,\s*sound,\s*tapSignal,\s*tapWasPlaying,\s*pauseSignal,\s*playSignal,\s*onPlaybackChange,/);
  // Autoplay Videos OFF: no player (nothing plays) until the viewer taps play.
  assert.match(screen, /const playerOpen = \(active && \(autoplay \|\| userStarted\)\) \|\| preloadNeighbour;/);
  assert.match(screen, /layout="rail"/);
  // Tap on the video uses raw touch events (no Pressable responder blocking the native swipe).
  assert.match(screen, /onTouchEnd=\{\(e\) => \{/);
  assert.match(screen, /if \(Math\.abs\(dx\) \+ Math\.abs\(dy\) > TAP_SLOP \|\| Date\.now\(\) - start\.at > TAP_MAX_MS\) return;/);
  assert.doesNotMatch(screen, /TEMP_DEBUG|KRISTO_TT_DEBUG/);
  // Swipe fallback when the native list scroll is blocked by a held JS responder.
  assert.match(screen, /if \(Math\.abs\(dy\) > SWIPE_MIN && Math\.abs\(dy\) > Math\.abs\(dx\)\) \{\s*if \(!IOS_FEED_TUNING\) onSwipe\(dy < 0 \? 1 : -1\);/);
  assert.match(screen, /listRef\.current\?\.scrollToIndex\(\{ index: next, animated: true \}\)/);
  assert.match(screen, /if \(Math\.abs\(dragged\) > pageHeight \* DRAG_PAGE_RATIO\) goToPost\(dragged > 0 \? 1 : -1\);/);
  // Default (compliant) layout: no second like / comment / share next to TikTok's own — Kristo keeps
  // only Save and Report. Kristo like / comment / share exist only behind the EXPERIMENTAL review flag.
  assert.match(screen, /\{\.\.\.\(TIKTOK_REVIEW_VARIANT\s*\? \{ onLike: handleLike, onComment: handleComment, onShare: handleShare, onDoubleTapLike: handleDoubleTapLike \}\s*: \{\}\)\}/);
  // Also mounted when the feed holds My Church Room posts (their pages always have Kristo's sheets).
  assert.match(screen, /\{TIKTOK_REVIEW_VARIANT \|\| hasChurchRoomPosts \? \(\s*<>\s*<HomeFeedShareSheet/);
  const defaultRail = screen.slice(screen.indexOf(") : (", screen.indexOf("{TIKTOK_REVIEW_VARIANT ? (\n        // EXPERIMENTAL")), screen.indexOf("{/* Bottom left"));
  assert.match(defaultRail, /onSave=\{\(\) => onSave\(item\)\}\s*onReport=\{\(\) => onReport\(item\)\}/);
  assert.doesNotMatch(defaultRail, /onLike|onComment|onShare/);
  // Plain paging (snapToInterval etc. blocked swiping back on Android).
  assert.doesNotMatch(screen, /snapToInterval=\{|^\s*disableIntervalMomentum\s*$/m);
  // Video layer takes no touches (swipe from the middle of the video must move the pager).
  assert.match(screen, /<View style=\{StyleSheet\.absoluteFill\} pointerEvents="none">\s*\{playerOpen \?/);
  assert.match(screen, /<WatchVideoMeta item=\{item\} fallbackTitle="" overlay \/>/);
  assert.doesNotMatch(screen, /PANEL_HEIGHT|s\.panel/);
});

test("Autoplay with sound: unmute tried right after start (max 3), choice applied without reload; Autoplay OFF", () => {
  assert.equal(new URL(player.tiktokEmbedPlayerUrl("6718335390845095173", { engineOnly: true, autoplay: false })!).searchParams.get("autoplay"), "0");
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, sound: true })!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  for (let i = 0; i < 5; i += 1) page.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: true });
  assert.equal(page.sentToPlayer.filter((x) => x.msg.type === "unMute").length, 3);
  // "Not Now" chosen later: sound off (mute) without reloading the page.
  const quiet = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, sound: true })!);
  quiet.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: false });
  quiet.win.kristoSetSound(false);
  assert.deepEqual(JSON.parse(JSON.stringify(quiet.sentToPlayer.map((x) => x.msg.type))), ["mute"]);
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /"Allow videos to autoplay with sound\?"/);
  assert.match(screen, /prefs\.autoplayWithSound !== null/);
  assert.match(screen, /onScrollBeginDrag=\{\(\) => \{[\s\S]{0,400}if \(!IOS_FEED_TUNING\) setPauseSignal\(\(n\) => n \+ 1\);/);
  const settings = read("apps/mobile/app/(tabs)/profile/settings.tsx");
  assert.match(settings, /title="Autoplay Videos"/);
  assert.match(settings, /title="Autoplay With Sound"/);
  const prefs = read("apps/mobile/src/lib/videoPlaybackPrefs.ts");
  assert.match(prefs, /autoplayVideos: true, autoplayWithSound: null/);
});

// ---------------------------------------------------------------- 3-play repeat (TikTok feed)

/** Plays one open player through `ends` endings; returns the decisions. */
function runLoop(ends: number, canAutoReplay = true) {
  let playsDone = 0; // a newly opened player starts a new cycle
  const actions: string[] = [];
  for (let i = 0; i < ends; i += 1) {
    const d = feedLoop.feedVideoEnded(playsDone, { maxPlays: feedLoop.TIKTOK_FEED_MAX_PLAYS, canAutoReplay });
    playsDone = d.playsDone;
    actions.push(d.action);
    if (d.action === "stop") break;
  }
  return { playsDone, actions };
}

test("repeat: first end → replay, second end → replay, third end → stop (end cover)", () => {
  assert.equal(feedLoop.TIKTOK_FEED_MAX_PLAYS, 3);
  assert.deepEqual(feedLoop.feedVideoEnded(0, { canAutoReplay: true }), { playsDone: 1, action: "replay" });
  assert.deepEqual(feedLoop.feedVideoEnded(1, { canAutoReplay: true }), { playsDone: 2, action: "replay" });
  assert.deepEqual(feedLoop.feedVideoEnded(2, { canAutoReplay: true }), { playsDone: 3, action: "stop" });
  assert.deepEqual(runLoop(5), { playsDone: 3, actions: ["replay", "replay", "stop"] });
});

test("repeat: swipe away resets the count; returning starts a new 3-play cycle", () => {
  // The count lives in the open player (a ref initialised to 0); only the post in front has a
  // player, so swiping away closes it and coming back opens a fresh one.
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const surface = watch.slice(watch.indexOf("function WatchTikTokVideoSurface("), watch.indexOf("function WatchVideoMeta("));
  assert.match(surface, /const playsDoneRef = useRef\(0\);/);
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /const playerOpen = \(active && \(autoplay \|\| userStarted\)\) \|\| preloadNeighbour;/);
  assert.match(screen, /\{playerOpen \? \(\s*<WatchExternalVideoSurface/);
  assert.match(screen, /maxPlays: TIKTOK_FEED_MAX_PLAYS,/);
  // Post A: 2 plays, swipe away (player closed) → back to A: a full new cycle.
  const first = runLoop(1);
  assert.equal(first.playsDone, 1);
  assert.deepEqual(runLoop(3).actions, ["replay", "replay", "stop"]);
  // A replay started by the viewer from the end cover also begins a new cycle.
  assert.match(surface, /if \(ended \|\| loopStoppedRef\.current\) \{\s*playsDoneRef\.current = 0;/);
  // Any playback after a stopped cycle (tap, play after swipe-back) starts a new cycle.
  assert.match(surface, /if \(message\?\.type === "playing" && loopStoppedRef\.current\) \{\s*loopStoppedRef\.current = false;\s*playsDoneRef\.current = 0;/);
  assert.match(surface, /if \(decision\.action === "stop"\) \{\s*loopStoppedRef\.current = true;/);
});

test("repeat: Autoplay OFF never replays before the viewer starts; background never replays", () => {
  // Autoplay OFF: no player at all until the viewer taps play (so nothing can end / replay).
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /if \(!playerOpen\) setUserStarted\(true\);/);
  // App in background or feed not focused: the end shows the cover instead of replaying.
  assert.deepEqual(runLoop(3, false), { playsDone: 1, actions: ["stop"] });
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /canAutoReplay: AppState\.currentState === "active" && focusedRef\.current,/);
  // Home Watch / other providers: no repeat (maxPlays defaults to 1, engine-only feed only).
  assert.match(watch, /const maxPlays = engineOnly \? Math\.max\(1, Math\.floor\(engine\?\.maxPlays \|\| 1\)\) : 1;/);
});

test("repeat: replay uses the player page's documented seekTo 0 + play, end cover skipped in between", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 1, duration: 10 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10, duration: 10 } });
  page.win.kristoReplay(); // what the surface injects on "replay"
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 1, duration: 10 } });
  page.fromPlayer({ "x-tiktok-player": true, type: "onCurrentTime", value: { currentTime: 10, duration: 10 } });
  assert.deepEqual(JSON.parse(JSON.stringify(page.posted)), [
    { type: "playing" }, { type: "ended" }, { type: "playing" }, { type: "ended" },
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(page.sentToPlayer.map((x) => x.msg.type).filter((t) => t !== "mute"))),
    ["seekTo", "play"]
  );
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /if \(decision\.action === "replay"\) \{[\s\S]{0,200}window\.kristoReplay[\s\S]{0,80}return;/);
});

// ---------------------------------------------------------------- Option A: TikTok UI never covered

test("Option A: Kristo rail stays between TikTok's logo and TikTok's counts; back / sound chip in a top bar above the video", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  const num = (name: string) => Number(screen.match(new RegExp(`const ${name} = ([0-9.]+);`))?.[1]);
  const minTop = num("RAIL_MIN_TOP_RATIO");
  const maxBottom = num("RAIL_MAX_BOTTOM_RATIO");
  const centre = num("RAIL_CENTER_RATIO");
  // Measured TikTok UI (parts of the video height): logo down to 7 %, header down to 8 %, counts from 77 %.
  // Centred in that free space (owner's choice), and never on TikTok's logo or counts.
  assert.ok(Math.abs(centre - (0.07 + 0.77) / 2) < 0.005, "rail centred between TikTok's logo and counts");
  for (const pageHeight of [560, 640, 711, 760, 842, 1000]) {
    for (const railHeight of [90, 120, 160]) {
      const railTopPx = Math.max(Math.round(pageHeight * minTop), Math.min(Math.round(pageHeight * centre - railHeight / 2), Math.round(pageHeight * maxBottom) - railHeight));
      assert.ok(railTopPx >= pageHeight * 0.07, `rail under the logo at ${pageHeight}/${railHeight}`);
      assert.ok(railTopPx + railHeight <= pageHeight * 0.77, `rail above TikTok counts at ${pageHeight}/${railHeight}`);
      if (pageHeight >= 640 && railHeight <= 120) {
        assert.ok(Math.abs(railTopPx + railHeight / 2 - pageHeight * centre) <= 1, `rail centred at ${pageHeight}/${railHeight}`);
      }
    }
  }
  assert.match(screen, /style=\{\[s\.rail, \{ top: railTop\(height, railHeight\) \}\]\}/);
  assert.match(screen, /function railTop\(pageHeight: number, railHeight: number = RAIL_EST_HEIGHT\): number \{\s*const centred = Math\.round\(pageHeight \* RAIL_CENTER_RATIO - railHeight \/ 2\);\s*const minTop = Math\.round\(pageHeight \* RAIL_MIN_TOP_RATIO\);\s*const maxTop = Math\.round\(pageHeight \* RAIL_MAX_BOTTOM_RATIO\) - railHeight;\s*return Math\.max\(minTop, Math\.min\(centred, maxTop\)\);/);
  assert.match(screen, /<Text style=\{s\.railLabel\}>KRISTO<\/Text>/);
  // No system bar and no Kristo control over TikTok's UI: the video starts below Kristo's top bar,
  // which holds back + the sound chip (high on the screen, never over TikTok's author header / logo).
  assert.match(screen, /style=\{\[s\.pager, \{ marginTop: insets\.top \+ TOP_BAR, marginBottom: insets\.bottom \}\]\}/);
  assert.match(screen, /<View style=\{\[s\.topBar, \{ top: insets\.top \}\]\} pointerEvents="box-none">/);
  assert.match(screen, /topBar: \{\s*position: "absolute",\s*left: 0,\s*right: 0,\s*height: TOP_BAR,/);
  assert.ok(num("TOP_BAR") >= 40 && num("TOP_BAR") <= 56, "top bar keeps a 9:16 video full width on iPhone 15");
  assert.ok((852 - 59 - 34 - num("TOP_BAR")) >= Math.ceil(393 * 16 / 9), "iPhone 15: 9:16 video still full width");
  // No page counter; exact page height (a rounded height drifts and shows a line of the next video).
  assert.doesNotMatch(screen, /activeIndex \+ 1\} \/ \{items\.length\}|s\.counter/);
  assert.doesNotMatch(screen, /Math\.round\(event\.nativeEvent\.layout\.height\);\s*if \(h > 0 && h !== pageHeight\)/);
  assert.match(screen, /const h = event\.nativeEvent\.layout\.height;\s*if \(h > 0 && h !== pageHeight\) setPageHeight\(h\);/);
  // Fade behind Kristo's bottom-left text: diagonal (no straight edge), fully transparent before the
  // right edge where TikTok's counts are (x ≥ 0.8 of the width, any height of the fade).
  assert.match(screen, /colors=\{\["rgba\(0,0,0,0\.6\)", "rgba\(0,0,0,0\.22\)", "transparent"\]\}\s*locations=\{\[0, 0\.5, 0\.85\]\}\s*start=\{\{ x: 0, y: 1 \}\}\s*end=\{\{ x: 0\.45, y: 0\.55 \}\}/);
  const [sx, sy, ex, ey, clear] = [0, 1, 0.45, 0.55, 0.85];
  const along = (x: number, y: number) => ((x - sx) * (ex - sx) + (y - sy) * (ey - sy)) / ((ex - sx) ** 2 + (ey - sy) ** 2);
  for (const y of [0, 0.25, 0.5, 0.75, 1]) assert.ok(along(0.8, y) >= clear, `fade transparent over TikTok counts (y=${y})`);
  // Pure black page and screen: no seam between the top bar and the video.
  assert.match(screen, /safe: \{ flex: 1, backgroundColor: "#000000" \}/);
  // No hiding of TikTok UI: no crop / mask / scaling / off-screen tricks on the player.
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const html = read("apps/mobile/src/lib/externalVideoPlayerHtml.ts");
  for (const src of [screen, html]) {
    assert.doesNotMatch(src, /scale\(|clip-path|mask-image|translateX\(-|left:\s*-\d|hide_author/);
  }
  assert.doesNotMatch(watch, /hide_author/);
});

// ---------------------------------------------------------------- iOS only: snap gesture + ±1 preload

test("iOS-only tuning: native paging is the single navigation source; Android unchanged", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /const IOS_FEED_TUNING = Platform\.OS === "ios";/);
  // Temporary iOS diagnostics are gone (no tuning switch, no gesture / timing logs).
  assert.doesNotMatch(screen, /IOS_TUNING_ON|TT_DEBUG|TEMP_IOS_TUNING_LOG|KRISTO_TT_/);
  assert.doesNotMatch(read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx"), /TEMP_IOS_TUNING_LOG|KRISTO_TT_/);
  // Plain native paging on both platforms (no snap props).
  assert.match(screen, /^\s*pagingEnabled\s*$/m);
  assert.doesNotMatch(screen, /(snapToInterval|decelerationRate|disableIntervalMomentum)(=|:)/);
  // iOS: release never navigates in JS (native paging decides); Android keeps the 15 % rule.
  assert.match(screen, /if \(IOS_FEED_TUNING\) \{[\s\S]{0,300}return;\s*\}\s*if \(Math\.abs\(dragged\) > pageHeight \* DRAG_PAGE_RATIO\) goToPost/);
  // iOS: the raw-touch swipe fallback is off (taps only); no pause at drag start; no auto-resume.
  assert.match(screen, /if \(!IOS_FEED_TUNING\) onSwipe\(/);
  assert.match(screen, /if \(!IOS_FEED_TUNING\) setPauseSignal\(/);
  assert.match(screen, /else if \(!IOS_FEED_TUNING && prefs\?\.autoplayVideos !== false\)/);
  // No double navigation: the raw-touch fallback is ignored while the list moves (iOS).
  assert.match(screen, /if \(IOS_FEED_TUNING && listMovingRef\.current\) return;/);
  assert.match(screen, /listMovingRef\.current = true;/);
  // Active post changes only when the list settles.
  assert.match(screen, /onMomentumScrollEnd=\{onScrollEnd\}/);
  assert.match(screen, /removeClippedSubviews=\{!IOS_FEED_TUNING\}/);
});

test("iOS-only preload: active ±1 (max 3 players), neighbours in standby, Autoplay OFF = no preload", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /nearActive=\{Math\.abs\(index - activeIndex\) <= 1\}/);
  assert.match(screen, /const preloadNeighbour = IOS_FEED_TUNING && autoplay && nearActive && !active;/);
  assert.match(screen, /\.\.\.\(IOS_FEED_TUNING && autoplay \? \{ standbyCapable: true, standby: !active, resumeOnReturn: true \} : \{\}\)/);
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const surface = watch.slice(watch.indexOf("function WatchTikTokVideoSurface("), watch.indexOf("function WatchVideoMeta("));
  // Standby messages never drive repeat / sound / overlay; a lost switch is re-sent.
  assert.match(surface, /if \(message\.standby && !standbyRef\.current\) \{\s*webViewRef\.current\?\.injectJavaScript\("window\.kristoActivate/);
  assert.match(surface, /\} else if \(!message\.standby && standbyRef\.current\) \{\s*webViewRef\.current\?\.injectJavaScript\("window\.kristoStandby/);
  assert.match(surface, /if \(message\.standby \|\| standbyRef\.current\) \{\s*if \(message\.type === "playing"\) onPlayerMessage\(event\);\s*return;/);
  // Activation / standby resets the 3-play cycle.
  assert.match(surface, /standbySent\.current = standbyWanted;\s*playsDoneRef\.current = 0;\s*loopStoppedRef\.current = false;/);
});

test("standby page: muted on ready, stopped at 0 when it starts, never unmuted; activate plays with sound", () => {
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, sound: true, standbyCapable: true, standby: true })!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onPlayerReady" });
  page.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: false });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 }); // TikTok autoplay
  const sent = () => JSON.parse(JSON.stringify(page.sentToPlayer.map((x) => x.msg.type)));
  assert.deepEqual(sent(), ["mute", "mute", "pause", "seekTo"]);
  assert.ok(!sent().includes("unMute"), "a standby player is never unmuted");
  // Messages carry the standby state.
  assert.ok(JSON.parse(JSON.stringify(page.posted)).every((m: any) => m.standby === true));
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 2 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onMute", value: true });
  page.sentToPlayer.length = 0;
  page.win.kristoActivate();
  assert.deepEqual(sent(), ["seekTo", "play", "unMute"]);
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  const last = JSON.parse(JSON.stringify(page.posted)).pop();
  assert.deepEqual(last, { type: "playing", standby: false });
  page.sentToPlayer.length = 0;
  page.win.kristoStandby();
  assert.deepEqual(sent(), ["pause", "mute"]);
  // Android / Watch pages (not standby-capable) keep their exact messages (no standby field).
  const android = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  android.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(android.posted)), [{ type: "playing" }]);
  assert.equal(typeof android.win.kristoActivate, "undefined");
});

// ---------------------------------------------------------------- iOS only: activation recovery

/** A standby-capable page (sound wanted) that was prepared muted + paused, then activated. */
function activatedPage(clock = { now: 1_000_000 }) {
  const FakeDate = { now: () => clock.now };
  const timers: Array<() => void> = [];
  const page = runPlayerPage(
    player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, sound: true, standbyCapable: true, standby: true })!,
    { Date: FakeDate, setTimeout: (fn: () => void) => timers.push(fn) }
  );
  const tt = (type: string, value?: unknown) => page.fromPlayer({ "x-tiktok-player": true, type, value });
  tt("onPlayerReady");
  tt("onStateChange", 1); // TikTok autoplay → stopped at 0
  tt("onStateChange", 2);
  tt("onMute", true);
  page.sentToPlayer.length = 0;
  page.posted.length = 0;
  page.win.kristoActivate();
  const sent = () => page.sentToPlayer.map((x) => x.msg.type as string);
  const posted = () => JSON.parse(JSON.stringify(page.posted)).map((m: any) => m.type as string);
  const runTimers = () => timers.splice(0).forEach((fn) => fn());
  return { page, tt, sent, posted, clock, runTimers };
}

test("activation recovery: playing → auto-paused → play again, no paused reported (no play-icon flash)", () => {
  assert.equal(player.TIKTOK_ACTIVATE_RECOVERY_MS, 1500);
  assert.equal(player.TIKTOK_ACTIVATE_RECOVERY_TRIES, 2);
  const { tt, sent, posted, page } = activatedPage();
  tt("onStateChange", 1);
  page.sentToPlayer.length = 0;
  tt("onStateChange", 2); // TikTok pauses by itself after unMute
  assert.deepEqual(sent(), ["play"]);
  assert.ok(!posted().includes("paused"), "the automatic pause never reaches the overlay");
  tt("onStateChange", 1);
  assert.deepEqual(posted().filter((x: string) => x === "playing").length, 2);
});

test("activation recovery: at most 2 retries, then the pause is reported; window ends after 1.5 s", () => {
  const a = activatedPage();
  for (let i = 0; i < 2; i++) {
    a.tt("onStateChange", 1);
    a.tt("onStateChange", 2);
  }
  a.tt("onStateChange", 1);
  a.page.sentToPlayer.length = 0;
  a.tt("onStateChange", 2); // third automatic pause: give up (no endless loop)
  assert.deepEqual(a.sent(), []);
  assert.equal(a.posted().pop(), "paused");
  // Outside the window a pause is a normal pause.
  const b = activatedPage();
  b.tt("onStateChange", 1);
  b.clock.now += 1600;
  b.page.sentToPlayer.length = 0;
  b.tt("onStateChange", 2);
  assert.deepEqual(b.sent(), []);
  assert.equal(b.posted().pop(), "paused");
});

test("activation recovery: the viewer's own pause / tap closes the window at once (stays paused)", () => {
  const a = activatedPage();
  a.tt("onStateChange", 1);
  a.page.win.kristoPause();
  a.page.sentToPlayer.length = 0;
  a.tt("onStateChange", 2);
  assert.deepEqual(a.sent(), []);
  assert.equal(a.posted().pop(), "paused");
  const b = activatedPage();
  b.tt("onStateChange", 1);
  b.tt("onMute", false); // sound on → the tap pauses
  b.page.win.kristoTap();
  assert.equal(b.sent().pop(), "pause");
  b.page.sentToPlayer.length = 0;
  b.tt("onStateChange", 2);
  assert.deepEqual(b.sent(), []);
  assert.equal(b.posted().pop(), "paused");
  // Standby again also closes it.
  const c = activatedPage();
  c.page.win.kristoStandby();
  c.page.sentToPlayer.length = 0;
  c.tt("onStateChange", 2);
  assert.ok(!c.sent().includes("play"));
});

test("activation: soundTries reset each activation; only the active player can be audible", () => {
  const a = activatedPage();
  assert.deepEqual(a.sent(), ["seekTo", "play", "unMute"]);
  a.tt("onStateChange", 1);
  a.tt("onMute", true);
  a.tt("onMute", true); // sound attempts used up
  a.page.win.kristoStandby();
  a.tt("onMute", true);
  a.page.sentToPlayer.length = 0;
  // In standby: nothing ever unmutes it.
  a.page.win.kristoSetSound(true);
  a.page.win.kristoPlay();
  a.runTimers();
  a.tt("onMute", true);
  a.tt("onStateChange", 1);
  assert.ok(!a.sent().includes("unMute"), "a standby player is never unmuted");
  assert.ok(!a.sent().includes("play"), "a standby player is never started");
  // Activated again: a fresh sound attempt.
  a.page.sentToPlayer.length = 0;
  a.page.win.kristoActivate();
  assert.deepEqual(a.sent(), ["seekTo", "play", "unMute"]);
  // Android / Watch pages have no recovery code at all.
  const android = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  android.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  android.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(android.posted.filter((m: any) => m.type !== "pos"))), [{ type: "playing" }, { type: "paused" }]);
  assert.doesNotMatch(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!, /recoverUntil/);
});

test("iOS-only background/return: resumes only if it was playing, feed in front, not standby; Android unchanged", () => {
  const surface = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const screen = read("apps/mobile/app/video-links/index.tsx");
  // Only the iOS feed with Autoplay ON asks for it (Android / Autoplay OFF / Home Watch never do).
  assert.match(screen, /IOS_FEED_TUNING && autoplay \? \{[^}]*resumeOnReturn: true[^}]*\}/);
  assert.equal((screen.match(/resumeOnReturn/g) || []).length, 1);
  assert.match(surface, /const resumeOnReturn = engineOnly && engine\?\.resumeOnReturn === true;/);
  // Background: remember whether it was playing (a viewer's own pause = not playing), then pause.
  assert.match(surface, /if \(next === "background"\) \{\s*playingWhenLeft = playbackRef\.current\.playing;\s*pause\(\);/);
  // Return: resume only when asked for, it was playing, the feed is in front and it is the active post.
  assert.match(surface, /else if \(next === "active" && resumeOnReturn\) \{\s*const resume = playingWhenLeft && focusedRef\.current && !standbyRef\.current;\s*playingWhenLeft = false;\s*if \(resume\) inject\("window\.kristoPlay && window\.kristoPlay\(\)"\);/);
});

// ---------------------------------------------------------------- Back from author / Church Overview

test("return to the same post: id → position; missing / no id → first post", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }];
  assert.equal(feedLoop.tiktokFeedStartIndex(items, "d"), 3); // 4 / 5
  // Found by id even when the list was reloaded in another order.
  assert.equal(feedLoop.tiktokFeedStartIndex([{ id: "d" }, { id: "a" }], "d"), 0);
  assert.equal(feedLoop.tiktokFeedStartIndex([{ id: "x" }, { id: "y" }, { id: "d" }], "d"), 2);
  // Gone / nothing remembered → 0.
  assert.equal(feedLoop.tiktokFeedStartIndex(items, "gone"), 0);
  assert.equal(feedLoop.tiktokFeedStartIndex(items, null), 0);
  assert.equal(feedLoop.tiktokFeedStartIndex(items, ""), 0);
  assert.equal(feedLoop.tiktokFeedStartIndex([], "d"), 0);
  assert.equal(feedLoop.tiktokFeedStartIndex([null, { id: "d" }], "d"), 1);
});

test("return to the same post: saved when the feed goes away, read once, cleared by a fresh Home open", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  const tabs = read("apps/mobile/app/(tabs)/_layout.tsx");
  // Module-level memory in the feed screen, saved by post id when the screen unmounts.
  assert.match(screen, /^let returnPostId: string \| null = null;/m);
  assert.match(screen, /useEffect\(\s*\(\) => \(\) => \{\s*const item = itemsRef\.current\[activeIndexRef\.current\];\s*returnPostId = item \? String\(item\.id \|\| ""\) \|\| null : null;/);
  // Read once (then forgotten) when the feed is created.
  assert.match(screen, /const \[resumePostId\] = useState\(\(\) => \{\s*const id = returnPostId;\s*returnPostId = null;\s*return id;/);
  // Fresh open from the Home long-press clears it before navigating (→ always 1 / 5).
  assert.match(screen, /export function clearTikTokFeedReturnPost\(\) \{\s*returnPostId = null;\s*returnPlayback = null;\s*feedSession = null;\s*sharedOpenPostId = null;\s*\}/);
  assert.match(tabs, /clearTikTokFeedReturnPost\(\);\s*\/\/[^\n]*\n\s*setTimeout\(\(\) => router\.push\("\/video-links" as any\), 180\);/);
  // Not added on purpose: no route-param sync, no root Stack change.
  assert.doesNotMatch(screen, /setParams/);
  assert.match(read("apps/mobile/app/_layout.tsx"), /<Slot \/>/);
});

test("return to the same post: start index applied before the list / any player mounts", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  // Resolved in the render where posts first exist (active index set in the same render).
  assert.match(screen, /if \(startIndex === null && items\.length\) \{\s*const start = tiktokFeedStartIndex\(items, resumePostId\);\s*setStartIndex\(start\);\s*setActiveIndex\(start\);\s*\/\/[^\n]*\n\s*if \(freshSession\) rememberVerticalFeedSessionFirst\(String\(items\[start\]\?\.id \|\| ""\)\);\s*\}/);
  // The list (which owns every player) waits for it, then opens at that page.
  assert.match(screen, /\{pageHeight && prefs && startIndex !== null \? \(\s*<FlatList\s*ref=\{listRef\}\s*data=\{items\}\s*initialScrollIndex=\{startIndex\}/);
  assert.match(screen, /getItemLayout=\{\(_, index\) => \(\{ length: pageHeight, offset: pageHeight \* index, index \}\)\}/);
  // The ref used by swipe handlers follows it; preload (±1) and the active player derive from activeIndex.
  assert.match(screen, /useLayoutEffect\(\(\) => \{\s*if \(startIndex !== null\) activeIndexRef\.current = startIndex;\s*\}, \[startIndex\]\);/);
  assert.match(screen, /nearActive=\{Math\.abs\(index - activeIndex\) <= 1\}/);
  assert.match(screen, /active=\{index === activeIndex\}/);
});

test("UI polish: Kristo purple top bar, Save + Report only on the rail, refined meta; Home long-press hit area", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const tabs = read("apps/mobile/app/(tabs)/_layout.tsx");
  // Top bar in Kristo's header purple with the thin gold rule (same as the Home header), status bar included.
  assert.match(screen, /const KRISTO_PURPLE = "#241038";/);
  assert.match(read("apps/mobile/src/components/homeFeed/homeFeedPremiumStyles.ts"), /headerSolid: \{\s*backgroundColor: "#241038",\s*borderBottomWidth: 1,\s*borderBottomColor: "rgba\(245,215,120,0\.38\)"/);
  assert.match(screen, /<View style=\{\[s\.topBarBg, \{ height: insets\.top \+ TOP_BAR \}\]\} pointerEvents="none" \/>/);
  assert.match(screen, /topBarBg: \{[\s\S]{0,120}backgroundColor: KRISTO_PURPLE,\s*borderBottomWidth: 1,\s*borderBottomColor: GOLD_RULE,/);
  // Back: thin gold ring, soft-gold chevron. Still no page counter.
  assert.match(screen, /<Ionicons name="chevron-back" size=\{20\} color=\{GOLD_SOFT\} style=\{s\.backIcon\} \/>/);
  assert.doesNotMatch(screen, /s\.counter|\/ \{items\.length\}/);
  // Rail: no box; small KRISTO mark; only Save and Report (icons only, labelled for screen readers).
  assert.match(screen, /rail: \{\s*position: "absolute",\s*right: 6,\s*alignItems: "center",\s*\}/);
  const railBlock = watch.slice(watch.indexOf("if (rail) {"), watch.indexOf("return (\n    <View style={styles.watchActionsRow}>"));
  assert.ok(railBlock.length > 0);
  assert.match(railBlock, /bookmark/);
  assert.match(railBlock, /flag/);
  // Like / comment / share only when asked for AND handlers are passed (review variant); the default
  // rail list is Save + Report and passes no handlers.
  assert.match(railBlock, /\{has\("like"\) && onLike \? \(/);
  assert.match(railBlock, /\{has\("comment"\) && onComment \? \(/);
  assert.match(railBlock, /\{has\("share"\) && onShare \? \(/);
  assert.match(railBlock, /accessibilityLabel=\{engagement\.saved \? "Saved" : "Save"\}/);
  // The Watch bar keeps every action.
  assert.match(watch, /<View style=\{styles\.watchActionsRow\}>\s*<WatchPanelAction\s*icon=\{engagement\.likedByMe \|\| engagement\.liked \? "heart" : "heart-outline"\}/);
  // Meta (bottom-left): refined only in the feed overlay; Watch styles unchanged.
  assert.match(watch, /overlayAvatarRing: \{ borderWidth: 2, borderColor: "rgba\(244,208,111,0\.7\)" \}/);
  assert.match(watch, /<View style=\{\[styles\.avatarRing, overlay \? styles\.overlayAvatarRing : null\]\}>/);
  // Home: same tap and long press; bigger vertical hit area; drifting finger keeps the long press.
  assert.match(tabs, /onPress=\{onPress\}\s*\/\/[^\n]*\n[\s\S]{0,200}onLongPress=\{openTikTokLinkFeedFromHome\}\s*delayLongPress=\{LIVE_RING_LONG_PRESS_MS\}/);
  assert.match(tabs, /hitSlop=\{\{ top: 12, bottom: 44, left: 0, right: 0 \}\}/);
  assert.match(tabs, /pressRetentionOffset=\{\{ top: 40, bottom: 60, left: 24, right: 24 \}\}/);
});

// ---------------------------------------------------------------- EXPERIMENTAL TikTok review variant

test("review variant: build flag (any build) AND server kill switch; iOS production profile only", async () => {
  const variant = await import("../apps/mobile/src/lib/tiktokReviewVariant.ts");
  assert.equal(variant.tiktokReviewVariantBuildEnabled("1"), true);
  for (const flag of ["0", "", undefined, "true", "yes", " 0 "]) {
    assert.equal(variant.tiktokReviewVariantBuildEnabled(flag), false, String(flag));
  }
  // Shown only when the build has it AND the server says ON.
  assert.equal(variant.tiktokReviewVariantActive(true, true), true);
  for (const [build, server] of [[true, false], [false, true], [false, false], [true, undefined], ["true", true], [true, "true"]]) {
    assert.equal(variant.tiktokReviewVariantActive(build, server), false, `${build}/${server}`);
  }
  // In node the env flag is absent: the build flag is off.
  assert.equal(variant.TIKTOK_REVIEW_VARIANT_BUILD, false);
  const src = read("apps/mobile/src/lib/tiktokReviewVariant.ts");
  assert.match(src, /TIKTOK_REVIEW_VARIANT_BUILD = tiktokReviewVariantBuildEnabled\(process\.env\.EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT\)/);
  assert.doesNotMatch(src, /export const TIKTOK_REVIEW_VARIANT =/, "no always-on constant: the screen asks the hook");
  // Build config: only the iOS production build carries the flag (Android production and other profiles do not).
  assert.doesNotMatch(read("apps/mobile/app.json"), /TIKTOK_REVIEW_VARIANT/);
  const eas = JSON.parse(read("apps/mobile/eas.json"));
  assert.equal(eas.build.production.ios.env.EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT, "1");
  assert.equal(eas.build.production.env.EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT, undefined);
  assert.equal(eas.build.production.android?.env?.EXPO_PUBLIC_TIKTOK_REVIEW_VARIANT, undefined);
  for (const profile of ["development", "preview", "app-store-review"]) {
    assert.equal(JSON.stringify(eas.build[profile] || {}).includes("TIKTOK_REVIEW_VARIANT"), false, profile);
  }
  // Both feed components read the value from the hook (build flag AND server switch), nothing else.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.equal((screen.match(/const TIKTOK_REVIEW_VARIANT = useTikTokReviewVariant\(\);/g) || []).length, 2);
  assert.match(screen, /if \(TIKTOK_REVIEW_VARIANT_BUILD\) void refreshTikTokPanelSwitch\(\);/);
});

test("review variant: panel covers TikTok's whole native column (measured) + paused gear; logo untouched", async () => {
  const variant = await import("../apps/mobile/src/lib/tiktokReviewVariant.ts");
  const ui = variant.TIKTOK_NATIVE_UI;
  const pill = variant.REVIEW_PILL;
  // Horizontal: TikTok's column sits 13–55 dp from the right edge.
  assert.ok(pill.right <= ui.columnMinFromRightDp && pill.right + pill.width >= ui.columnMaxFromRightDp + 8, "panel spans the column's width");
  // Vertical: TikTok's column spans 13–190 dp above the bottom (and 75.2 %+ of the height) — the
  // panel covers it whether TikTok's layout scales with the video or stays fixed in dp.
  for (const h of [560, 640, 711, 766, 842, 1000]) {
    const panelTop = pill.bottom + variant.reviewPanelHeight(h); // dp above the bottom
    assert.ok(pill.bottom <= ui.columnBottomAboveBottomDp - 4, `panel reaches the gear at ${h}`);
    assert.ok(panelTop >= ui.columnTopAboveBottomDp + 10, `panel above TikTok's column (dp) at ${h}`);
    assert.ok(panelTop >= h * (1 - ui.columnTopRatio) + 8, `panel above TikTok's column (ratio) at ${h}`);
  }
  // Rounded bottom-right corner still covers the whole gear disc (centre 15 / 20 dp, radius 10).
  const corner = { x: pill.right + pill.radius, y: pill.bottom + pill.radius };
  const coveredByPill = (gx: number, gy: number) => {
    if (gx < pill.right || gy < pill.bottom || gx > pill.right + pill.width) return false;
    const inCornerSquare = gx < corner.x && gy < corner.y;
    return !inCornerSquare || Math.hypot(corner.x - gx, corner.y - gy) <= pill.radius;
  };
  for (let a = 0; a < 360; a += 15) {
    for (const r of [0, 5, 10]) {
      assert.ok(coveredByPill(15 + r * Math.cos((a * Math.PI) / 180), 20 + r * Math.sin((a * Math.PI) / 180)), "gear covered");
    }
  }
  // Covers only TikTok's interaction column + gear; TikTok's logo and author header stay visible.
  assert.equal([...variant.TIKTOK_REVIEW_VARIANT_COVERS].length, 4);
  assert.ok(!variant.TIKTOK_REVIEW_VARIANT_COVERS.some((x: string) => /author header/i.test(x)));
  assert.ok(variant.TIKTOK_REVIEW_VARIANT_KEEPS.some((x: string) => /logo/i.test(x)));
  assert.ok(variant.TIKTOK_REVIEW_VARIANT_KEEPS.some((x: string) => /author header/i.test(x)));
  // The video is untouched in both layouts: same player, no crop / scale / mask on the player.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  const html = read("apps/mobile/src/lib/externalVideoPlayerHtml.ts");
  for (const src of [screen, html, read("apps/mobile/src/lib/tiktokReviewVariant.ts")]) {
    assert.doesNotMatch(src, /scale\(|clip-path|mask-image|translateX\(-|left:\s*-\d|hide_author/);
  }
  assert.doesNotMatch(screen, /TikTok · |s\.attribution/);
});

test("review variant layout: Like (standalone, 40 dp, glass liked) at the play / pause level + panel Comment / Share / Save; header tap opens the creator", async () => {
  const variant = await import("../apps/mobile/src/lib/tiktokReviewVariant.ts");
  assert.deepEqual([...variant.REVIEW_LIKE_ACTIONS], ["like"]);
  assert.deepEqual([...variant.REVIEW_PANEL_ACTIONS], ["comment", "share", "save"]);
  assert.ok(variant.REVIEW_LIKE.iconSize > 36 && variant.REVIEW_LIKE.iconSize <= 44, "Like larger than the 30 dp icons, not oversized");
  // Like Y: centred on the play / pause icon (half the video height) where there is room; never
  // below it; always clear of the panel.
  for (const h of [520, 560, 600, 640, 711, 766, 842]) {
    const top = variant.reviewLikeTop(h);
    const centre = top + variant.REVIEW_LIKE.blockHeight / 2;
    const panelTop = h - variant.REVIEW_PILL.bottom - variant.reviewPanelHeight(h);
    if (h >= 600) assert.ok(Math.abs(centre - h / 2) <= 1, `Like at the play / pause level (${h})`);
    assert.ok(centre <= h / 2 + 1, `never below the play / pause level (${h})`);
    assert.ok(panelTop - (top + variant.REVIEW_LIKE.blockHeight) >= variant.REVIEW_LIKE.minPanelGap, `clear of the panel (${h})`);
    assert.ok(top > 53 + 20, `below TikTok's logo (${h})`);
  }
  // Header tap zone (TikTok's author header when paused, top left) — and nowhere else.
  assert.equal(variant.isTikTokHeaderTap(40, 30, 393, 711), true);
  assert.equal(variant.isTikTokHeaderTap(300, 30, 393, 711), false);
  assert.equal(variant.isTikTokHeaderTap(40, 300, 393, 711), false);
  assert.equal(variant.tiktokProfileUrlFromVideoUrl("https://www.tiktok.com/@nasa/video/1"), "https://www.tiktok.com/@nasa");
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /<View style=\{\[s\.reviewLike, \{ top: reviewLikeTop\(height\) \}\]\} pointerEvents="box-none">\s*<WatchPanelActions[\s\S]{0,80}railActions=\{REVIEW_LIKE_ACTIONS\}\s*railLikeIconSize=\{REVIEW_LIKE\.iconSize\}\s*railLikedGlass=\{REVIEW_LIKED_GLASS\}/);
  assert.match(screen, /<View style=\{\[s\.reviewPill, \{ minHeight: reviewPanelHeight\(height\) \}\]\}>\s*<WatchPanelActions[\s\S]{0,80}railActions=\{REVIEW_PANEL_ACTIONS\}/);
  assert.doesNotMatch(screen, /reviewHeaderCover|ReviewCreatorMeta|pauseRequested|Shared by/);
  // Bottom left: usual presentation, higher, no generic "Video", refined typography.
  assert.match(screen, /<View style=\{\[s\.meta, \{ bottom: bottomInset \+ 34 \}\]\} pointerEvents="box-none">\s*<WatchVideoMeta item=\{item\} fallbackTitle="" overlay hideGenericTitle refined \/>/);
  assert.match(screen, /<View style=\{\[s\.meta, \{ bottom: bottomInset \+ 18 \}\]\} pointerEvents="box-none">\s*<WatchVideoMeta item=\{item\} fallbackTitle="" overlay \/>/);
  assert.match(read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx"), /railActions = \["save", "report"\],/);
});

test("review variant: liked state is a soft translucent pink with a wider glow (no solid red)", async () => {
  const variant = await import("../apps/mobile/src/lib/tiktokReviewVariant.ts");
  const g = variant.REVIEW_LIKED_GLASS;
  const alpha = Number(g.color.match(/^rgba\(\d+,\d+,\d+,(0\.\d+)\)$/)?.[1]);
  assert.ok(alpha > 0.5 && alpha < 1, "translucent fill");
  assert.ok(g.glowRadius >= 14, "glow wider than before (10)");
  assert.ok(Number(g.glowColor.match(/,(0\.\d+)\)$/)?.[1]) >= 0.7, "glow clearly visible");
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /activeColor=\{railLikedGlass \? railLikedGlass\.color : "#FF6B8A"\}/);
  assert.match(watch, /textShadowColor: railLikedGlass\.glowColor,\s*textShadowOffset: \{ width: 0, height: 0 \},\s*textShadowRadius: railLikedGlass\.glowRadius,/);
});

test("review variant: double tap = Like (never unlike); single tap still play / pause", async () => {
  const variant = await import("../apps/mobile/src/lib/tiktokReviewVariant.ts");
  const t0 = { at: 1000, x: 100, y: 300 };
  assert.equal(variant.isDoubleTap(null, t0), false);
  assert.equal(variant.isDoubleTap(t0, { at: 1200, x: 110, y: 310 }), true);
  assert.equal(variant.isDoubleTap(t0, { at: 1000 + variant.DOUBLE_TAP.maxMs + 1, x: 100, y: 300 }), false, "too slow = two single taps");
  assert.equal(variant.isDoubleTap(t0, { at: 1100, x: 300, y: 300 }), false, "too far apart");
  assert.equal(variant.doubleTapShouldLike(false), true);
  assert.equal(variant.doubleTapShouldLike(true), false, "already liked stays liked");
  const screen = read("apps/mobile/app/video-links/index.tsx");
  // Double tap: like, heart feedback, and no play / pause (the pending single tap is cancelled).
  assert.match(screen, /if \(isDoubleTap\(lastTapRef\.current, tap\)\) \{\s*lastTapRef\.current = null;\s*if \(singleTapTimerRef\.current\) clearTimeout\(singleTapTimerRef\.current\);\s*singleTapTimerRef\.current = null;\s*onDoubleTapLike\(item\);\s*setHeartBurst\(/);
  // A lone tap runs the usual single tap (play / pause, header link) once the double-tap time passed.
  assert.match(screen, /singleTapTimerRef\.current = setTimeout\(\(\) => \{\s*singleTapTimerRef\.current = null;\s*lastTapRef\.current = null;\s*singleTap\(\);\s*\}, DOUBLE_TAP\.maxMs\);/);
  assert.match(screen, /const singleTap = \(\) => \{[\s\S]*?if \(!playerOpen\) setUserStarted\(true\);\s*else \{\s*setTapWasPlaying\(sawPlaying\);\s*setTapSignal\(\(n\) => n \+ 1\);\s*\}\s*\};/);
  // Default layout (no double-tap handler): single tap acts at once, unchanged.
  assert.match(screen, /if \(TIKTOK_REVIEW_VARIANT && onDoubleTapLike\) \{/);
  assert.match(screen, /\n\s*singleTap\(\);\n\s*\}\}/);
  // The screen's handler: likes only when not liked yet; works playing or paused (no state check).
  assert.match(screen, /if \(!doubleTapShouldLike\(Boolean\(resolveHomeFeedLikeState\(item, postId\)\.likedByMe\)\)\) return;\s*handleLike\(item\);/);
});

test("3-play end (TikTok feed): rests paused on the video's first frame with Kristo's play icon — no empty end cover; tap = new cycle", () => {
  // The page: rest = back to the first frame, paused (fresh end detection).
  const page = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 0 });
  page.sentToPlayer.length = 0;
  page.win.kristoRest();
  assert.deepEqual(JSON.parse(JSON.stringify(page.sentToPlayer.map((x: any) => x.msg.type))), ["seekTo", "pause"]);
  // A tap on the paused player plays again.
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 2 });
  page.sentToPlayer.length = 0;
  page.win.kristoTap();
  assert.ok(page.sentToPlayer.some((x: any) => x.msg.type === "play"));
  // The surface: on "stop" in the engine-only feed it rests and reports "not playing" (play icon),
  // and returns before the end cover; the next playback starts a new cycle (loopStoppedRef).
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const surface = watch.slice(watch.indexOf("function WatchTikTokVideoSurface("), watch.indexOf("function WatchVideoMeta("));
  assert.match(surface, /if \(decision\.action === "stop"\) \{\s*loopStoppedRef\.current = true;[\s\S]{0,300}if \(engineOnly\) \{\s*webViewRef\.current\?\.injectJavaScript\("window\.kristoRest && window\.kristoRest\(\); true;"\);\s*if \(onPlaybackChange\) \{\s*playbackRef\.current = \{ \.\.\.playbackRef\.current, playing: false \};\s*onPlaybackChange\(playbackRef\.current\);\s*\}\s*return;/);
  assert.match(surface, /if \(message\?\.type === "playing" && loopStoppedRef\.current\) \{\s*loopStoppedRef\.current = false;\s*playsDoneRef\.current = 0;/);
  // The feed shows its play icon on a paused active post that has played.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /\{active && !playback\.playing && \(seenPlaying \|\| !autoplay\) \? \(/);
});

test("feed avatar sits centred in its ring; refined name / date only in the review variant", () => {
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  const brand = read("apps/mobile/src/components/homeFeed/FeedChurchBrandRow.tsx");
  // The brand row's watch avatar is 44 dp; the feed overlay clip circle is 44 dp and centres it.
  assert.match(brand, /const avatarSize = isWatch \? 44 : 40;/);
  assert.match(watch, /overlayAvatarGlow: \{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" \}/);
  assert.match(watch, /<View style=\{\[styles\.avatarGlow, overlay \? styles\.overlayAvatarGlow : null\]\}>/);
  // Refined typography is opt-in (variant passes `refined`); the brand row takes an optional name style.
  assert.match(watch, /nameStyle=\{refined \? styles\.refinedName : undefined\}/);
  assert.match(brand, /<Text style=\{nameStyle \? \[churchNameStyle, nameStyle\] : churchNameStyle\} numberOfLines=\{1\}>/);
});

// ---------------------------------------------------------------- Taps never restart; Back continues

test("single tap = the viewer's intent: playing → pause only (never a seek, even right after an end / while buffering); paused → resume in place", () => {
  const tt = (page: any, type: string, value?: unknown) => page.fromPlayer({ "x-tiktok-player": true, type, value });
  const sent = (page: any) => JSON.parse(JSON.stringify(page.sentToPlayer.map((x: any) => [x.msg.type, x.msg.value])));
  // Playing on screen, TikTok already reported the end (the tap was on its way): pause, no seekTo 0.
  const a = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  tt(a, "onStateChange", 1);
  tt(a, "onStateChange", 0);
  a.sentToPlayer.length = 0;
  a.win.kristoTapAs(true);
  assert.deepEqual(sent(a), [["pause", null]]);
  // …and the automatic replay that follows rests at the start, paused (no restart playing).
  a.sentToPlayer.length = 0;
  a.win.kristoReplay();
  assert.deepEqual(sent(a), [["seekTo", 0], ["pause", null]]);
  // Playing on screen while TikTok says "buffering": still a pause (it used to send play).
  const b = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  tt(b, "onStateChange", 1);
  tt(b, "onStateChange", 3);
  b.sentToPlayer.length = 0;
  b.win.kristoTapAs(true);
  assert.deepEqual(sent(b), [["pause", null]]);
  // Paused mid-video → resume in place (no seek).
  tt(b, "onStateChange", 2);
  b.sentToPlayer.length = 0;
  b.win.kristoTapAs(false);
  assert.deepEqual(sent(b).map((x: any) => x[0]), ["play"]);
  // After a real end (3-play stop / end) → from 0 (the agreed new cycle).
  tt(b, "onStateChange", 1);
  tt(b, "onStateChange", 0);
  b.sentToPlayer.length = 0;
  b.win.kristoTapAs(false);
  assert.deepEqual(sent(b).map((x: any) => x[0]), ["seekTo", "play"]);
  // A replay with no pause asked for plays on as before.
  const c = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  c.win.kristoReplay();
  assert.deepEqual(sent(c), [["seekTo", 0], ["play", null]]);
  // The intent is fixed at the touch (the single tap acts later) and passed to the player.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /const sawPlaying = playback\.playing;\s*const singleTap = \(\) => \{/);
  assert.match(screen, /setTapWasPlaying\(sawPlaying\);\s*setTapSignal\(\(n\) => n \+ 1\);/);
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /window\.kristoTapAs \? window\.kristoTapAs\(\$\{sawPlaying \? "true" : "false"\}\)/);
});

test("a repeated activation never seeks a playing video back to 0 (iOS standby page)", () => {
  const page = runPlayerPage(
    player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, sound: true, standbyCapable: true, standby: true })!,
    { setTimeout: () => 0 }
  );
  page.win.kristoActivate();
  page.fromPlayer({ "x-tiktok-player": true, type: "onStateChange", value: 1 });
  page.sentToPlayer.length = 0;
  page.win.kristoActivate();
  assert.deepEqual(page.sentToPlayer.length, 0);
});

test("back from an author: position reported, saved with the post, restored (playing → continues; paused → stays paused, muted)", () => {
  // Position messages (TikTok engine page → app).
  assert.deepEqual(player.parseExternalPlayerMessage(JSON.stringify({ type: "pos", value: 20.2 })), { type: "pos", code: undefined, position: 20.2 });
  // Restore: seek to the saved second once ready; stay paused (muted) when it was paused.
  const tt = (page: any, type: string, value?: unknown) => page.fromPlayer({ "x-tiktok-player": true, type, value });
  const playing = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, startAt: 20.2 })!);
  tt(playing, "onPlayerReady");
  assert.deepEqual(JSON.parse(JSON.stringify(playing.sentToPlayer.map((x: any) => [x.msg.type, x.msg.value]))), [["seekTo", 20.2]]);
  const paused = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true, startAt: 24.5, startPaused: true })!);
  tt(paused, "onPlayerReady");
  assert.deepEqual(JSON.parse(JSON.stringify(paused.sentToPlayer.map((x: any) => x.msg.type))), ["seekTo", "mute", "pause"]);
  // If TikTok starts playing anyway, it is paused again.
  paused.sentToPlayer.length = 0;
  tt(paused, "onStateChange", 1);
  assert.ok(paused.sentToPlayer.some((x: any) => x.msg.type === "pause"));
  // No restore → nothing extra on ready.
  const fresh = runPlayerPage(player.buildTikTokPlayerHtml("6718335390845095173", { engineOnly: true })!);
  tt(fresh, "onPlayerReady");
  assert.equal(fresh.sentToPlayer.length, 0);
  // Feed: snapshot frozen once the screen loses focus; saved with the post; read once; cleared by a
  // fresh Home open; given only to the restored post until the viewer moves on.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /if \(!screenFocusedRef\.current \|\| !postId\) return;\s*snapshotRef\.current = \{ postId, time, playing \};/);
  assert.match(screen, /returnPlayback = snap && returnPostId && snap\.postId === returnPostId \? snap : null;/);
  assert.match(screen, /const \[resumePlayback\] = useState\(\(\) => \{\s*const saved = returnPlayback;\s*returnPlayback = null;\s*return saved;/);
  assert.match(screen, /resumeActive && index === startIndex && resumePlayback && String\(item\?\.id \|\| ""\) === resumePlayback\.postId/);
  assert.match(screen, /if \(resumeActive && startIndex !== null && activeIndex !== startIndex\) setResumeActive\(false\);/);
  assert.match(screen, /\.\.\.\(resume \? \{ startAt: resume\.time, startPaused: !resume\.playing \} : \{\}\),/);
  assert.match(screen, /const \[seenPlaying, setSeenPlaying\] = useState\(\(\) => Boolean\(resume && !resume\.playing\)\);/);
});

// ---------------------------------------------------------------- Feed's own stack + session order

test("feed session order: varies across fresh sessions, avoids repeating the first post, stable within a session", () => {
  const ids = ["a", "b", "c", "d", "e"];
  // 10 fresh sessions (different seeds): the first post is not always the same.
  const firsts = new Set<string>();
  let prevFirst: string | null = null;
  for (let i = 0; i < 10; i += 1) {
    const session = feedLoop.newTikTokFeedSession(1000 + i * 7919, prevFirst);
    const order = feedLoop.tiktokFeedSessionOrder(ids, session);
    // Every post once (no duplicates, all reachable).
    assert.deepEqual([...order].sort(), ids);
    // No immediate first-post repeat when there is an alternative.
    if (prevFirst) assert.notEqual(order[0], prevFirst);
    firsts.add(order[0]);
    prevFirst = order[0];
  }
  assert.ok(firsts.size >= 3, `first posts vary (${[...firsts].join(",")})`);
  // Deterministic: the same session gives the same order (no new random order per render).
  const s = feedLoop.newTikTokFeedSession(424242, null);
  assert.deepEqual(feedLoop.tiktokFeedSessionOrder(ids, s), feedLoop.tiktokFeedSessionOrder(ids, s));
  // A single post: nothing to avoid.
  assert.deepEqual(feedLoop.tiktokFeedSessionOrder(["only"], feedLoop.newTikTokFeedSession(1, "only")), ["only"]);
  // Duplicated ids in the data appear once.
  assert.deepEqual(feedLoop.tiktokFeedSessionOrder(["a", "a", "b"], { seed: 1, order: ["b", "a"], avoidFirst: null }), ["b", "a"]);
});

test("feed session order: a reload keeps the session's positions; new posts appended; removed posts drop out", () => {
  const session = { seed: 7, order: ["c", "a", "e", "b", "d"], avoidFirst: null };
  assert.deepEqual(feedLoop.tiktokFeedSessionOrder(["a", "b", "c", "d", "e", "f"], session), ["c", "a", "e", "b", "d", "f"]);
  assert.deepEqual(feedLoop.tiktokFeedSessionOrder(["a", "b", "d", "e"], session), ["a", "e", "b", "d"]);
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(feedLoop.orderTikTokFeedItems(items, ["c", "a", "b"]).map((x: any) => x.id), ["c", "a", "b"]);
  // Wiring: session created on a fresh open only, kept at module level, cleared by the Home long-press.
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /if \(!feedSession\) \{\s*feedSession = newTikTokFeedSession\(Date\.now\(\), lastSessionFirst\);\s*feedSessionStartedAt = Date\.now\(\);\s*\}/);
  // Fresh open → weighted order; afterwards the session's order is kept.
  assert.match(screen, /if \(!feedSession\.order && rawItems\?\.length\) \{\s*return rankVerticalFeedOrder\(rawItems, \{ seed: feedSession\.seed, nowMs: feedSessionStartedAt, memory: peekVerticalFeedMemory\(\) \}\);\s*\}\s*return tiktokFeedSessionOrder\(ids, feedSession\);/);
  assert.match(screen, /const sessionOrder = useMemo\(\(\) => feedSessionOrderFor\(rawItems\), \[rawItems\]\);/);
  assert.match(screen, /feedSession = \{ \.\.\.feedSession, order: sessionOrder \};\s*lastSessionFirst = sessionOrder\[0\];/);
  assert.match(screen, /const items = useMemo\(\(\) => orderTikTokFeedItems\(rawItems \|\| \[\], sessionOrder\), \[rawItems, sessionOrder\]\);/);
  // The restored post is found by id, so Back keeps the same post in the same order; preload ±1 and
  // the active post follow `items` (the session order).
  assert.match(screen, /const start = tiktokFeedStartIndex\(items, resumePostId\);/);
  assert.match(screen, /nearActive=\{Math\.abs\(index - activeIndex\) <= 1\}/);
});

test("feed's own stack: author / Church Overview from the feed open inside it (feed stays mounted); root stays a Slot", () => {
  const layout = read("apps/mobile/app/video-links/_layout.tsx");
  assert.match(layout, /return <Stack screenOptions=\{\{ headerShown: false \}\} \/>;/);
  assert.match(read("apps/mobile/app/video-links/video-account.tsx"), /export \{ default \} from "\.\.\/video-account";/);
  assert.match(read("apps/mobile/app/video-links/church-overview/[churchId].tsx"), /export \{ default \} from "\.\.\/\.\.\/church-overview\/\[churchId\]";/);
  assert.match(read("apps/mobile/app/_layout.tsx"), /<Slot \/>/);
  const church = read("apps/mobile/src/lib/churchProfileNavigation.ts");
  const account = read("apps/mobile/src/lib/videoAccountNavigation.ts");
  assert.match(church, /return String\(source \|\| ""\)\.trim\(\)\.startsWith\("tiktok-feed"\);/);
  assert.match(church, /pathname: isTikTokFeedSource\(params\?\.source\) \? "\/video-links\/church-overview\/\[churchId\]" : "\/church-overview\/\[churchId\]",/);
  assert.match(account, /pathname: isTikTokFeedSource\(params\?\.source\) \? "\/video-links\/video-account" : "\/video-account",/);
  // The feed's author / church taps carry the "tiktok-feed" source; elsewhere the old routes stay.
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /source=\{overlay \? "tiktok-feed" : "watch-screen"\}/);
  // The Home long-press still opens the feed at /video-links and imports from the feed module.
  const tabs = read("apps/mobile/app/(tabs)/_layout.tsx");
  assert.match(tabs, /import \{ clearTikTokFeedReturnPost \} from "\.\.\/video-links\/index";/);
});

test("back in focus (feed's stack): continues only if it was playing when it left; paused stays paused; fallback kept", () => {
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /const resumeOnFocus = engineOnly && engine\?\.resumeOnFocus === true;/);
  assert.match(watch, /if \(!screenFocused\) \{\s*playingWhenBlurredRef\.current = playbackRef\.current\.playing;\s*pause\(\);\s*\} else if \(resumeOnFocus && playingWhenBlurredRef\.current\) \{\s*playingWhenBlurredRef\.current = false;\s*if \(!standbyRef\.current\) inject\("window\.kristoPlay && window\.kristoPlay\(\)"\);/);
  const screen = read("apps/mobile/app/video-links/index.tsx");
  assert.match(screen, /resumeOnFocus: true,/);
  // The saved-position fallback (feed really unmounted) is still there.
  assert.match(screen, /returnPlayback = snap && returnPostId && snap\.postId === returnPostId \? snap : null;/);
  assert.match(screen, /\.\.\.\(resume \? \{ startAt: resume\.time, startPaused: !resume\.playing \} : \{\}\),/);
});
