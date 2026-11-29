import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

import * as target from "../apps/mobile/src/lib/sharedContentTarget.ts";
import * as loop from "../apps/mobile/src/lib/tiktokFeedLoop.ts";
import * as branded from "../apps/mobile/src/lib/brandedVideoPoster.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const FEED = "apps/mobile/app/video-links/index.tsx";
const CHAT = "apps/mobile/app/(tabs)/more/my-church-room/messages/[id].tsx";
const SHARE = "apps/mobile/src/lib/homeFeedShare.ts";
const TO_CHAT = "apps/mobile/src/lib/homeFeedShareToChat.ts";
const SHEET = "apps/mobile/src/components/homeFeed/ShareToChatSheet.tsx";
const MAIN_SHEET = "apps/mobile/src/components/homeFeed/HomeFeedShareSheet.tsx";
const CARD = "apps/mobile/src/components/messages/SharedContentCard.tsx";
const ROOM_MESSAGES = "app/api/church/room-messages/route.ts";

const TIKTOK_ID = "system-admin-video-tiktok-7679483952507276558";
const CHURCH_TIKTOK_ID = "church-video-CH7-2C0ADB-tiktok-7676868860749827342";
const KRISTO_ID = "feed_1795837315309_37662e77b8f0e";

test("open target: vertical-feed shares, TikTok posts (also old messages) → vertical feed; Home posts stay Home", () => {
  assert.equal(target.isVerticalFeedSharedContent({ type: "testimony", postId: KRISTO_ID, openIn: "vertical-feed" }), true);
  assert.equal(target.isVerticalFeedSharedContent({ type: "video", postId: TIKTOK_ID, provider: "tiktok" }), true);
  // Message sent before this fix (no openIn / provider): still recognised by its TikTok link id.
  assert.equal(target.isVerticalFeedSharedContent({ type: "video", postId: TIKTOK_ID }), true);
  assert.equal(target.isVerticalFeedSharedContent({ type: "video", postId: CHURCH_TIKTOK_ID }), true);
  // Home Feed posts keep opening the Home Feed.
  assert.equal(target.isVerticalFeedSharedContent({ type: "video", postId: "feed_123", videoUri: "https://x/v.mp4" }), false);
  assert.equal(target.isVerticalFeedSharedContent({ type: "testimony", postId: KRISTO_ID }), false);
  assert.equal(target.isVerticalFeedSharedContent(null), false);
});

test("provider: TikTok items by display type or tiktok.com URL only", () => {
  assert.equal(target.sharedItemProvider({ videoDisplayType: "tiktok" }), "tiktok");
  assert.equal(target.sharedItemProvider({ videoUrl: "https://www.tiktok.com/@nasa/video/1" }), "tiktok");
  assert.equal(target.sharedItemProvider({ videoUrl: "https://evil.example/tiktok.com/x" }), "");
  assert.equal(target.sharedItemProvider({ videoUrl: "https://youtu.be/abc" }), "");
  assert.equal(target.sharedItemProvider({ verticalFeedType: "kristo" }), "");
});

test("vertical feed shares carry openIn (TikTok and Kristo posts, Ministry and DM alike)", () => {
  const feed = read(FEED);
  assert.match(feed, /<ShareToChatSheet[\s\S]*?openIn="vertical-feed"[\s\S]*?\/>/);
  const sheet = read(SHEET);
  assert.match(sheet, /sendSharedContentToRoom\(room, payload, sourceItem, openIn \? \{ openIn \} : undefined\)/);
  const toChat = read(TO_CHAT);
  assert.match(toChat, /buildSharedContentPayload\(feedPayload, sourceItem, options\)/);
  const share = read(SHARE);
  assert.match(share, /options\?\.openIn \? \{ openIn: options\.openIn \} : \{\}/);
  assert.match(share, /item\?\.churchRoomKind \|\| item\?\.mediaKind/, "Kristo posts keep their Testimony / Announcement type");
});

test("chat Open: vertical-feed content opens /video-links on the exact post; Home fallback unchanged", () => {
  const chat = read(CHAT);
  const handler = chat.slice(chat.indexOf("const handleOpenSharedPost = useCallback("));
  const verticalAt = handler.indexOf("isVerticalFeedSharedContent(shared)");
  const homeAt = handler.indexOf("queueOpenSharedHomeFeedPost(shared)");
  assert.ok(verticalAt > 0 && homeAt > verticalAt, "vertical-feed branch runs before the Home Feed fallback");
  const branch = handler.slice(verticalAt, homeAt);
  assert.match(branch, /openTikTokFeedAtPost\(postId\)/);
  assert.match(branch, /router\.push\("\/video-links"/, "push (Back returns to the chat), not replace");
  assert.match(branch, /return;/);
  assert.match(handler.slice(homeAt, homeAt + 600), /pathname: "\/\(tabs\)\/"/, "Home Feed shares still open Home");
});

test("feed opener: starts a session on the shared post by id (same start-by-id as Back)", () => {
  const feed = read(FEED);
  const fn = feed.slice(feed.indexOf("export function openTikTokFeedAtPost"), feed.indexOf("function TikTokFeedPage"));
  assert.match(fn, /returnPostId = id \|\| null/);
  assert.match(fn, /returnPlayback = null/);
  assert.match(fn, /feedSession = null/);
  // Start index resolves by id anywhere in the session order (not first post).
  const items = [{ id: "a" }, { id: KRISTO_ID }, { id: TIKTOK_ID }];
  assert.equal(loop.tiktokFeedStartIndex(items, TIKTOK_ID), 2);
  assert.equal(loop.tiktokFeedStartIndex(items, KRISTO_ID), 1);
  // Not available (removed / another church): honest notice instead of pretending.
  assert.equal(loop.tiktokFeedStartIndex(items, "gone"), 0);
  assert.match(feed, /This shared post is no longer available/);
  assert.match(feed, /if \(!found\) setSharedMissing\(true\)/);
});

test("DM destinations: existing dm: threads from the inbox, recent first, deduped, sent as roomKind direct", () => {
  const toChat = read(TO_CHAT);
  const fn = toChat.slice(toChat.indexOf("export async function loadShareToDirectThreads"), toChat.indexOf("export async function sendSharedContentToRoom"));
  assert.match(fn, /fetchDirectMessageInbox\(\)/);
  assert.match(fn, /Number\(b\.timestampMs \|\| 0\) - Number\(a\.timestampMs \|\| 0\)/, "recent first");
  assert.match(fn, /!roomId\.startsWith\("dm:"\) \|\| seen\.has\(roomId\)/, "only existing dm: rooms, no duplicates");
  assert.match(fn, /roomKind: "direct"/);
  // Sharing never opens/creates a thread: it posts into the existing room id.
  assert.doesNotMatch(fn, /openDirectMessageThread|apiPost/);
  const send = toChat.slice(toChat.indexOf("export async function sendSharedContentToRoom"));
  assert.match(send, /"\/api\/church\/room-messages"/);
  assert.match(send, /ensureThread\(roomId,/, "local thread reused by its room id");
});

test("backend: shared_content is accepted in DMs with the normal DM gates (participant, block, request limit)", () => {
  const route = read(ROOM_MESSAGES);
  assert.match(route, /messageKind === "shared_content"\) return false/);
  assert.match(route, /isParticipantInDirectRoom\(roomId, userId\)/);
  assert.match(route, /dmSendGate = await assertDirectMessageSendAllowed\(/);
});

test("share sheet: one short sheet — Send to friends first, then Church / Ministries / Outside / Copy link", () => {
  const main = read(MAIN_SHEET);
  const sendTo = main.indexOf(">Send to<");
  const dest = main.indexOf('label="Ministries"');
  assert.ok(sendTo > 0 && dest > sendTo, "friends row comes before the destinations");
  assert.match(main, /loadShareToDirectThreads\(\)/);
  assert.match(main, /loadShareToChatRooms\(\)/);
  assert.match(main, /accessibilityLabel="More friends and search"/, "More opens search / full list");
  assert.match(main, /firstName\(room\.title\)/, "first name under each avatar");
  for (const label of ['"Church"', 'label="Ministries"', 'label="Outside"', '"Copy link"']) assert.ok(main.includes(label), label);
  assert.match(main, /sentRoomIds\.has\(roomId\)\) return;/, "same destination is not sent twice");
  assert.match(main, /sendSharedContentToRoom\(room, payload, sourceItem, openIn \? \{ openIn \} : undefined\)/);
  assert.match(main, /shareHomeFeedPostExternally\(payload\)/);
  assert.match(main, /copyHomeFeedPostShareLink\(payload\)/);
  // No technical URLs or long subtitles, no required intermediate menu.
  assert.doesNotMatch(main, /payload\.shareUrl|Messages, Mail, and other apps|Friends, church and ministries|Send in Kristo/);
  const feed = read(FEED);
  assert.match(feed, /<HomeFeedShareSheet[\s\S]*?sourceItem=\{shareSourceItem\}[\s\S]*?openIn="vertical-feed"[\s\S]*?\/>/);
});

test("chat card: markers never reach <Image>; TikTok badge; Kristo text preview", () => {
  assert.equal(branded.toRenderableImageUri("kristo:branded-poster"), null);
  const card = read(CARD);
  assert.match(card, /homeFeedMediaUrl\(toRenderableImageUri\(shared\.posterUri\) \|\| ""\)/);
  assert.doesNotMatch(card, /uri: shared\.posterUri/);
  const images = card.match(/<Image\s+source=\{\{ uri: \w+ \}\}/g) || [];
  assert.equal(images.length, 1);
  assert.match(images[0], /uri: shownPosterUri/);
  // A cover that fails (expired signed URL) falls back to the placeholder.
  assert.match(card, /onError=\{\(\) => \{[\s\S]*?setPosterFailed\(true\)/);
  assert.match(card, /const shownPosterUri = posterFailed \? "" : posterUri;/);
  assert.match(card, /<Text style=\{styles\.tiktokBadgeText\}>TikTok<\/Text>/);
  assert.match(card, /styles\.textPreview/);
  assert.match(card, /Shared from Home Feed/, "Home Feed shares keep their label");
});
