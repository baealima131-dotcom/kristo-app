import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { guard } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import { evaluateChurchMediaAccess } from "@/app/api/_lib/churchMediaAccess";
import { getChurchById } from "@/app/api/_lib/churches";
import { resolveChurchAvatarFields } from "@/app/api/_lib/churchAvatar";
import { getFeedItemById, listFeedItemsForChurch, upsertFeedItem } from "@/app/api/_lib/store/feedDb";
import {
  facebookMetadata,
  parseVideoUrlResolvingTikTokShortLinks,
  tiktokMetadata,
  youtubeMetadata,
} from "@/app/api/_lib/videoLinkMetadata";
import {
  CHURCH_VIDEO_LINK_OWNER_TYPE,
  canManageChurchVideoLink,
  churchVideoLinkId,
  churchVideoLinkRole,
  isChurchVideoLinkId,
  isChurchVideoLinkItem,
  isValidChurchIdForVideoLinks,
} from "@/app/api/_lib/churchVideoLinks";

/**
 * Church Video Links (More → Media → Video Links).
 *
 * GET  /api/church/video-links            the viewer's church links (Pastor / Trusted Host only)
 * POST /api/church/video-links {url}                   preview public metadata (no write)
 * POST /api/church/video-links {action:"publish",url}  save the link for the viewer's church
 * POST /api/church/video-links {action:"hide",id,hidden} / {action:"delete",id}
 *
 * The church always comes from the viewer's active membership (never from the body). Ordinary
 * members get 403. System Admin oversight stays in /api/system-admin/video-links/metadata.
 * Rows go to the existing kristo_church_feed table (church_id = the church): no schema change.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const FORBIDDEN = "Pastor au Trusted Host wa kanisa pekee ndiye anayeweza kusimamia Video Links.";

async function resolveContext(req: NextRequest) {
  const ctx = await guard(req);
  if (ctx instanceof NextResponse) return ctx;
  const churchId = String(ctx.churchId || "").trim();
  const userId = String(ctx.viewer?.userId || "").trim();
  if (!isValidChurchIdForVideoLinks(churchId) || !userId) return json({ ok: false, error: FORBIDDEN }, 403);
  const access = await evaluateChurchMediaAccess({ churchId, userId, headers: req.headers });
  const role = churchVideoLinkRole(access);
  if (!role) return json({ ok: false, error: FORBIDDEN }, 403);
  return { churchId, userId, role };
}

function listRow(item: any, role: ReturnType<typeof churchVideoLinkRole>, userId: string) {
  return {
    id: String(item?.id || ""),
    hidden: item?.hiddenByChurch === true,
    hiddenBySystemAdmin: item?.hiddenBySystemAdmin === true,
    provider: String(item?.videoDisplayType || "youtube"),
    url: String(item?.videoUrl || item?.url || ""),
    title: String(item?.title || ""),
    creatorName: String(item?.creatorName || ""),
    thumbnailUrl: String(item?.thumbnailUrl || item?.thumbnailUri || item?.posterUri || ""),
    createdAt: String(item?.createdAt || ""),
    createdBy: String(item?.createdBy || ""),
    createdByName: String(item?.createdByName || ""),
    canManage: canManageChurchVideoLink(role, item, userId),
  };
}

export async function GET(req: NextRequest) {
  const ctx = await resolveContext(req);
  if (ctx instanceof NextResponse) return ctx;

  const items = (await listFeedItemsForChurch(ctx.churchId))
    .filter((item: any) => isChurchVideoLinkItem(item) && String(item?.churchId || "") === ctx.churchId && !item?.deleted)
    .sort((a: any, b: any) => String(b?.createdAt || "").localeCompare(String(a?.createdAt || "")))
    .slice(0, 300);

  const church: any = await getChurchById(ctx.churchId).catch(() => undefined);
  return json({
    ok: true,
    churchId: ctx.churchId,
    churchName: String(church?.name || ""),
    role: ctx.role,
    // Raw feed rows for "open in Watch"; list rows for the manage screen.
    links: items.map((item) => listRow(item, ctx.role, ctx.userId)),
    items: items.filter((item: any) => item?.hiddenByChurch !== true && item?.hiddenBySystemAdmin !== true),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await resolveContext(req);
  if (ctx instanceof NextResponse) return ctx;

  const limit = await rateLimit(req, {
    name: "church-video-links",
    limit: 60,
    windowMs: 60 * 60 * 1000,
    key: `church-video-links:${ctx.churchId}:${ctx.userId}`,
  });
  if (!limit.allowed) return json({ ok: false, error: "Jaribu tena baada ya muda mfupi." }, 429);

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return json({ ok: false, error: "Ombi ni kubwa mno." }, 413);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ ok: false, error: "Ombi si sahihi." }, 400);
  }

  const action = String(body?.action || "").trim().toLowerCase();

  if (action === "hide" || action === "delete") {
    const id = String(body?.id || "").trim();
    if (!isChurchVideoLinkId(id)) return json({ ok: false, error: "Video haikutambuliwa." }, 400);
    const existing: any = await getFeedItemById(id);
    // Only this church's own links; another church's id is "not found".
    if (!existing || !isChurchVideoLinkItem(existing) || String(existing.churchId || "") !== ctx.churchId || existing.deleted) {
      return json({ ok: false, error: "Video haikupatikana." }, 404);
    }
    if (!canManageChurchVideoLink(ctx.role, existing, ctx.userId)) {
      return json({ ok: false, error: "Unaweza kusimamia video ulizoongeza wewe tu." }, 403);
    }
    const now = new Date().toISOString();
    if (action === "delete") {
      await upsertFeedItem({ ...existing, deleted: true, deletedAt: now, deletedBy: ctx.userId });
      return json({ ok: true, deleted: true });
    }
    // The church's own hide; a System Admin hide (hiddenBySystemAdmin) is never cleared here.
    const hidden = body?.hidden === true;
    await upsertFeedItem({
      ...existing,
      hiddenByChurch: hidden,
      hiddenByChurchAt: hidden ? now : null,
      hiddenByChurchBy: hidden ? ctx.userId : null,
    });
    return json({ ok: true, hidden });
  }

  // TikTok short links (Share → Copy link) are resolved to their /@handle/video/<id> link first.
  const parsedOrShort = await parseVideoUrlResolvingTikTokShortLinks(body?.url);
  if (parsedOrShort && "shortLinkUnresolved" in parsedOrShort) {
    return json(
      { ok: false, error: "Link hii fupi ya TikTok haikuelekea video ya umma. Bandika link kamili ya video (tiktok.com/@…/video/…)." },
      422
    );
  }
  const parsed = parsedOrShort;
  if (!parsed) return json({ ok: false, error: "Weka link sahihi ya video ya umma ya YouTube, TikTok au Facebook." }, 400);

  try {
    const metadata: any =
      parsed.provider === "youtube"
        ? await youtubeMetadata(parsed.videoId)
        : parsed.provider === "facebook" && parsed.facebook
          ? await facebookMetadata(parsed.facebook, String(body?.url || "").trim())
          : await tiktokMetadata(parsed.url, parsed.videoId);

    if (action !== "publish") return json({ ok: true, metadata });

    const videoId = String(metadata.videoId || parsed.videoId || "");
    if (!/^[A-Za-z0-9_-]{5,25}$/.test(videoId)) return json({ ok: false, error: "Video haikutambuliwa." }, 422);
    const id = churchVideoLinkId(ctx.churchId, parsed.provider, videoId);

    const previous: any = await getFeedItemById(id).catch(() => null);
    if (previous && !previous.deleted && !canManageChurchVideoLink(ctx.role, previous, ctx.userId)) {
      return json({ ok: false, error: "Video hii tayari imeongezwa na kanisa lako." }, 409);
    }

    const church: any = await getChurchById(ctx.churchId).catch(() => undefined);
    const churchName = String(church?.name || "").trim() || "Kanisa";
    const churchAvatarUri = church ? resolveChurchAvatarFields(church).finalAvatarUri : "";
    const now = new Date().toISOString();

    const feedItem = await upsertFeedItem({
      id,
      churchId: ctx.churchId,
      ownerChurchId: ctx.churchId,
      linkOwnerType: CHURCH_VIDEO_LINK_OWNER_TYPE,
      ...(parsed.provider === "facebook"
        ? { originalUrl: metadata.originalUrl, videoOrientation: metadata.orientation }
        : {}),
      type: "video",
      source: "system-admin-video-link",
      visibility: "public",
      mediaType: "video",
      videoDisplayType: parsed.provider,
      videoUrl: metadata.url,
      url: metadata.url,
      title: metadata.title || "Video",
      text: metadata.creatorName || "",
      creatorName: metadata.creatorName,
      creatorId: metadata.creatorId,
      creatorProfileUrl: metadata.creatorProfileUrl,
      creatorAvatarUrl: metadata.creatorAvatarUrl,
      thumbnailUrl: metadata.thumbnailUrl,
      thumbnailUri: metadata.thumbnailUrl,
      posterUri: metadata.thumbnailUrl,
      // The church is the face of the post: its name and picture, opening the Church Overview.
      churchName,
      churchAvatarUri: churchAvatarUri || undefined,
      actorLabel: churchName,
      countryName: String(church?.country || "").slice(0, 80),
      publishedAt: metadata.publishedAt || undefined,
      platformStats: metadata.stats,
      platformStatsUpdatedAt: now,
      platformUnavailableFields: metadata.unavailableFields || [],
      platformHiddenFields: metadata.hiddenFields || [],
      createdAt: previous && !previous.deleted ? String(previous.createdAt || now) : now,
      createdBy: previous && !previous.deleted ? String(previous.createdBy || ctx.userId) : ctx.userId,
      // Kept from before so a re-publish never undoes a System Admin hide.
      hiddenBySystemAdmin: previous && !previous.deleted ? previous.hiddenBySystemAdmin === true : false,
      updatedBy: ctx.userId,
    } as any);

    console.log("KRISTO_CHURCH_VIDEO_LINK_PUBLISHED", {
      id: feedItem.id,
      churchId: ctx.churchId,
      provider: parsed.provider,
      role: ctx.role,
    });
    return json({ ok: true, metadata, published: true, feedItemId: feedItem.id });
  } catch (error: any) {
    const status = Number(error?.status) || 502;
    return json(
      { ok: false, error: String(error?.message || "Taarifa za video hazikupatikana.") },
      status >= 400 && status <= 599 ? status : 502
    );
  }
}
