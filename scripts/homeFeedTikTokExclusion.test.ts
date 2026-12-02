import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { isTikTokVideoLinkFeedItem } from "../app/api/_lib/homeFeedTikTokExclusion.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const LINK = "system-admin-video-link";

test("TikTok System Admin link is excluded from the Home Feed", () => {
  assert.equal(
    isTikTokVideoLinkFeedItem({
      id: "system-admin-video-tiktok-7711029529950555425",
      source: LINK,
      linkOwnerType: "system-admin",
      churchId: "system-admin-global",
      videoDisplayType: "tiktok",
      videoUrl: "https://www.tiktok.com/@life.quotes522/video/7711029529950555425",
    }),
    true
  );
});

test("TikTok church (Pastor / Trusted Host) link is excluded from the Home Feed", () => {
  assert.equal(
    isTikTokVideoLinkFeedItem({
      id: "church-video-CH7-8ST0D5-tiktok-7711029529950555425",
      source: LINK,
      linkOwnerType: "church",
      churchId: "CH7-8ST0D5",
      videoDisplayType: "tiktok",
    }),
    true
  );
});

test("detection via videoDisplayType (any case / spacing), with provider as the fallback", () => {
  assert.equal(isTikTokVideoLinkFeedItem({ source: LINK, videoDisplayType: " TikTok " }), true);
  assert.equal(isTikTokVideoLinkFeedItem({ source: LINK, provider: "tiktok" }), true, "provider fallback");
  assert.equal(isTikTokVideoLinkFeedItem({ source: ` ${LINK.toUpperCase()} `, videoDisplayType: "tiktok" }), true);
  // videoDisplayType wins over provider, exactly like the TikTok vertical feed's selection.
  assert.equal(isTikTokVideoLinkFeedItem({ source: LINK, videoDisplayType: "youtube", provider: "tiktok" }), false);
});

test("YouTube and Facebook links stay in the Home Feed", () => {
  for (const item of [
    { source: LINK, videoDisplayType: "youtube", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    { source: LINK, linkOwnerType: "church", videoDisplayType: "youtube" },
    { source: LINK, videoDisplayType: "facebook", videoUrl: "https://www.facebook.com/watch/?v=1234567890" },
    { source: LINK, provider: "facebook" },
    { source: LINK }, // a link row without a platform (treated as YouTube elsewhere) is kept
  ]) {
    assert.equal(isTikTokVideoLinkFeedItem(item), false, JSON.stringify(item));
  }
});

test("uploaded videos and non-link posts stay — even one that says provider: tiktok", () => {
  for (const item of [
    { source: "media-upload", type: "video", videoUrl: "https://videos.kristoapp.com/a.mp4" },
    { ownershipType: "media", type: "video" },
    { type: "announcement", text: "Sunday service" },
    { source: "media-upload", provider: "tiktok", videoDisplayType: "tiktok" }, // not a link row
    { type: "testimony", provider: "tiktok" },
    null,
    undefined,
    {},
  ]) {
    assert.equal(isTikTokVideoLinkFeedItem(item), false, JSON.stringify(item));
  }
});

test("Home Feed route: TikTok rows are dropped from the candidate list, once, next to the existing link rule", () => {
  const route = read("app/api/church/feed/route.ts");
  assert.match(route, /import \{ isTikTokVideoLinkFeedItem \} from "@\/app\/api\/_lib\/homeFeedTikTokExclusion";/);
  assert.match(
    route,
    /const allRows = rawRows\s*\.filter\(\(x: any\) => \{\s*if \(isDeletedFeedItem\(x\)\) return false;[\s\S]{0,200}if \(!isGlobalFeedScope && isExternalVideoLinkFeedItem\(x\)\) return false;\s*\/\/ TikTok link posts belong to the TikTok vertical feed only, never to the Home Feed\.\s*if \(isTikTokVideoLinkFeedItem\(x\)\) return false;/
  );
  assert.equal((route.match(/isTikTokVideoLinkFeedItem\(/g) || []).length, 1, "used only in the Home Feed candidate filter");
});

test("single-post lookup (comments / detail) is unchanged and runs before the Home Feed filter", () => {
  const route = read("app/api/church/feed/route.ts");
  const detail = route.indexOf("    if (id) {\n      const item = await getFeedItemById(id);");
  const detailReturn = route.indexOf("return ok(detail);", detail);
  const filter = route.indexOf("if (isTikTokVideoLinkFeedItem(x)) return false;");
  assert.ok(detail > 0 && detailReturn > detail && filter > detailReturn, "detail path returns before the candidate filter");
  assert.doesNotMatch(route.slice(detail, detailReturn), /isTikTokVideoLinkFeedItem/);
});

test("TikTok vertical feed and Video Account pages are unchanged (own source, still selects TikTok rows)", () => {
  const accounts = read("app/api/video-accounts/route.ts");
  assert.match(
    accounts,
    /\.filter\(isVisibleVideoLinkItem\)\s*\.filter\(\(item: any\) => String\(item\?\.videoDisplayType \|\| item\?\.provider \|\| ""\)\.trim\(\)\.toLowerCase\(\) === "tiktok"\)/
  );
  assert.doesNotMatch(accounts, /isTikTokVideoLinkFeedItem|homeFeedTikTokExclusion/);
  // The vertical feed and the Home Feed agree on what a TikTok post is.
  const rows = [
    { source: LINK, videoDisplayType: "tiktok" },
    { source: LINK, provider: "tiktok" },
    { source: LINK, videoDisplayType: "youtube" },
    { source: LINK, videoDisplayType: "facebook" },
  ];
  const verticalFeedPicks = (item: any) => String(item?.videoDisplayType || item?.provider || "").trim().toLowerCase() === "tiktok";
  for (const row of rows) assert.equal(isTikTokVideoLinkFeedItem(row), verticalFeedPicks(row), JSON.stringify(row));
});
