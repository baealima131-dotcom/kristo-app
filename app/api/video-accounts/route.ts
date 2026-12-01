import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { guardAuth } from "@/app/api/_lib/rbac";
import { listFeedItems } from "@/app/api/_lib/store/feedDb";
import { countDiscussionForPostIds, getPostLikeMeta } from "@/app/api/_lib/store/feedCommentDb";
import {
  isVisibleVideoLinkItem,
  normalizeVideoAccountName,
  videoAccountIdentity,
  videoAccountsMatch,
  type VideoAccountIdentity,
} from "@/app/api/_lib/videoAccountKey";
import { isChurchVideoLinkItem } from "@/app/api/_lib/churchVideoLinks";
import { getActiveMembership } from "@/app/api/_lib/memberships";
import { listBlockedUserIds } from "@/app/api/_lib/store/feedBlockDb";
import { listViewerChurchBlocks } from "@/app/api/_lib/store/feedChurchBlockDb";
import { selectChurchRoomVerticalPosts } from "@/app/api/_lib/churchRoomVerticalFeed";
import { getChurchById } from "@/app/api/_lib/churches";
import { resolveChurchAvatarFields } from "@/app/api/_lib/churchAvatar";

/**
 * Video account overview (YouTube / TikTok / Facebook account behind System Admin video links).
 *
 * READ ONLY: lists feed items and reads like/comment counts. It never writes, upserts or deletes
 * anything (unlike the Home Feed list, which may upsert generated posters).
 *
 * GET /api/video-accounts?key=<account key>&provider=<youtube|tiktok|facebook>&name=<channel name>
 * GET /api/video-accounts?feed=tiktok   TikTok-only video-link feed (Home long-press), newest first,
 *                                       System Admin and Church Video Links together.
 *     &include=kristo                   …plus the Testimony / Announcement posts of the viewer's own
 *                                       church (My Church Room), for the mixed vertical feed. The
 *                                       church comes from the viewer's active membership (server side).
 *
 * Church Video Links (linkOwnerType "church") belong to their church (Church Overview), so they are
 * never counted as videos of a YouTube / TikTok / Facebook account here.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 200;

function json(data: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

function cleanParam(value: string | null, max = 300) {
  return String(value || "").trim().slice(0, max);
}

function targetIdentity(key: string, provider: string, name: string): VideoAccountIdentity {
  const kind: VideoAccountIdentity["kind"] = key.includes(":name:") ? "name" : "strong";
  return { key, provider: provider || key.split(":")[0] || "video", name, kind };
}

/** Adds like / comment counts to feed rows (read only). */
async function withEngagement(page: any[], viewerUserId: string) {
  const postIds = page.map((item: any) => String(item?.id || "").trim()).filter(Boolean);
  const discussion = await countDiscussionForPostIds(postIds).catch(() => new Map());
  return Promise.all(
    page.map(async (item: any) => {
      const postId = String(item?.id || "").trim();
      const likeMeta = postId
        ? await getPostLikeMeta(String(item?.churchId || ""), postId, viewerUserId).catch(() => ({
            likeCount: 0,
            likedByMe: false,
          }))
        : { likeCount: 0, likedByMe: false };
      const counts = (postId && discussion.get(postId)) || { commentCount: 0, replyCount: 0 };
      return {
        ...item,
        likeCount: likeMeta.likeCount,
        likedByMe: likeMeta.likedByMe,
        commentCount: counts.commentCount,
        replyCount: counts.replyCount,
      };
    })
  );
}

/** The viewer's own church Testimony / Announcement posts (empty without an active membership). */
async function churchRoomPostsForViewer(viewerUserId: string): Promise<any[]> {
  if (!viewerUserId) return [];
  const membership = await getActiveMembership(viewerUserId).catch(() => undefined);
  const viewerChurchId = String(membership?.churchId || "").trim();
  if (!viewerChurchId) return [];
  const [all, blocked, churchBlocks] = await Promise.all([
    listFeedItems(),
    listBlockedUserIds(viewerUserId).catch(() => [] as string[]),
    listViewerChurchBlocks(viewerUserId).catch(() => [] as Array<{ churchId: string }>),
  ]);
  const posts = selectChurchRoomVerticalPosts(all, {
    viewerChurchId,
    blockedUserIds: new Set(blocked),
    hiddenChurchIds: new Set(churchBlocks.map((row) => String(row.churchId || "").trim().toUpperCase()).filter(Boolean)),
  });
  if (!posts.length) return posts;
  // Same church name / picture the Home Feed attaches to a church post (one church: the viewer's).
  const church: any = await getChurchById(viewerChurchId).catch(() => undefined);
  const avatar = resolveChurchAvatarFields(church);
  const churchName = String(church?.name || "").trim();
  return posts.map((item) => ({
    ...item,
    churchName: churchName || item.churchName,
    churchAvatarUri: avatar.churchAvatarUri || item.churchAvatarUri || "",
    churchLogoUrl: avatar.churchLogoUrl || item.churchLogoUrl || "",
  }));
}

export async function GET(req: NextRequest) {
  const ctxOrRes = await guardAuth(req);
  if (ctxOrRes instanceof NextResponse) return ctxOrRes;
  const ctx = ctxOrRes as any;
  const viewerUserId = String(ctx?.viewer?.userId || ctx?.viewer?.id || "").trim();

  const url = new URL(req.url);
  const feed = cleanParam(url.searchParams.get("feed"), 20).toLowerCase();
  if (feed) {
    if (feed !== "tiktok") return json({ ok: false, error: "Feed hii haipo." }, { status: 400 });
    const tiktok = (await listFeedItems())
      .filter(isVisibleVideoLinkItem)
      .filter((item: any) => String(item?.videoDisplayType || item?.provider || "").trim().toLowerCase() === "tiktok")
      .sort((a: any, b: any) => String(b?.createdAt || "").localeCompare(String(a?.createdAt || "")));
    const includeKristo = cleanParam(url.searchParams.get("include"), 20).toLowerCase() === "kristo";
    const churchRoomPosts = includeKristo ? await churchRoomPostsForViewer(viewerUserId) : [];
    const items = await withEngagement([...tiktok.slice(0, MAX_ITEMS), ...churchRoomPosts], viewerUserId);
    console.log("KRISTO_TIKTOK_LINK_FEED", {
      videoCount: tiktok.length,
      churchRoomCount: churchRoomPosts.length,
      returned: items.length,
    });
    return json({ ok: true, provider: "tiktok", videoCount: tiktok.length, churchRoomCount: churchRoomPosts.length, items });
  }

  const key = cleanParam(url.searchParams.get("key"));
  const provider = cleanParam(url.searchParams.get("provider"), 20).toLowerCase();
  const name = cleanParam(url.searchParams.get("name"), 200);
  if (!key) return json({ ok: false, error: "Akaunti haijatajwa." }, { status: 400 });

  const target = targetIdentity(key, provider, name);
  const matched = (await listFeedItems())
    .filter(isVisibleVideoLinkItem)
    .filter((item: any) => !isChurchVideoLinkItem(item))
    .filter((item: any) => videoAccountsMatch(videoAccountIdentity(item), target))
    .sort((a: any, b: any) => String(b?.createdAt || "").localeCompare(String(a?.createdAt || "")));

  const page = matched.slice(0, MAX_ITEMS);
  const items = await withEngagement(page, viewerUserId);

  // Account header from its posts: newest name, and the newest saved avatar if any.
  const withAvatar = matched.find((item: any) => String(item?.creatorAvatarUrl || "").trim());
  const newest = matched[0];
  const account = {
    key,
    provider: target.provider,
    name: String(newest?.creatorName || name || "").trim(),
    avatarUrl: String(withAvatar?.creatorAvatarUrl || "").trim(),
  };

  console.log("KRISTO_VIDEO_ACCOUNT_OVERVIEW", {
    key,
    provider: account.provider,
    nameKey: normalizeVideoAccountName(account.name),
    videoCount: matched.length,
    returned: items.length,
  });

  return json({ ok: true, account, videoCount: matched.length, items });
}
