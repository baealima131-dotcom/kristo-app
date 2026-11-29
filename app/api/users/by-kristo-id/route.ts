import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { resolveCanonicalUserIdentity } from "@/app/api/auth/_lib/profile";
import { resolveVerifiedUserId } from "@/app/api/_lib/verifiedChurchActor";
import { listBlockedUserIds } from "@/app/api/_lib/store/feedBlockDb";
import { readDirectMessageThreadStore } from "@/app/api/_lib/store/directMessageThreadDb";
import { findThreadEntryByRoomId } from "@/app/api/_lib/directMessageRequestLogic";
import { buildDirectRoomId } from "@/app/api/_lib/directMessages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/users/by-kristo-id?id=KR7-XXXXXXX — Kristo QR shortcuts (Scan User QR).
 *
 * Signed-in viewers only. Returns the minimum public data needed to open a profile and offer
 * Message: userId, display name, avatar, the Kristo ID that was asked for, and isSelf. Never the
 * email, phone, church or any other field. A blocked user (either direction: feed block or a
 * blocked conversation) gets exactly the same 404 as an unknown Kristo ID, so the answer does not
 * reveal that the account exists. Messaging rules are still enforced by the direct-messages API.
 */

const KRISTO_ID_PATTERN = /^KR\d-[A-Z0-9]{4,12}$/;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers || {}) },
  });
}

function notFound() {
  return json({ ok: false, error: "User not found", code: "USER_NOT_FOUND" }, { status: 404 });
}

async function isBlockedEitherWay(viewerUserId: string, targetUserId: string): Promise<boolean> {
  const [viewerBlocks, targetBlocks] = await Promise.all([
    listBlockedUserIds(viewerUserId).catch(() => [] as string[]),
    listBlockedUserIds(targetUserId).catch(() => [] as string[]),
  ]);
  if (viewerBlocks.includes(targetUserId) || targetBlocks.includes(viewerUserId)) return true;

  const roomId = buildDirectRoomId(viewerUserId, targetUserId);
  if (!roomId) return false;
  const store = await readDirectMessageThreadStore<Record<string, any>>({}).catch(() => ({}) as Record<string, any>);
  const entry = findThreadEntryByRoomId(store && typeof store === "object" ? store : {}, roomId);
  const blockedBy = (entry?.record as any)?.blockedByUserId || {};
  return blockedBy?.[viewerUserId] === true || blockedBy?.[targetUserId] === true;
}

export async function GET(req: NextRequest) {
  const viewerOrRes = await resolveVerifiedUserId(req);
  if (viewerOrRes instanceof NextResponse) return viewerOrRes;
  const viewerUserId = text(viewerOrRes);

  const kristoId = text(new URL(req.url).searchParams.get("id")).toUpperCase();
  if (!KRISTO_ID_PATTERN.test(kristoId)) {
    return json({ ok: false, error: "Invalid Kristo ID", code: "INVALID_KRISTO_ID" }, { status: 400 });
  }

  const resolved = await resolveCanonicalUserIdentity(kristoId).catch(() => null);
  const targetUserId = text(resolved?.userId);
  if (!resolved || !targetUserId) return notFound();

  // Only an exact Kristo ID match counts (the resolver also accepts other identifiers).
  const profile: any = resolved.profile || {};
  const accountKristoId = text(resolved.account?.kristoId).toUpperCase();
  const profileKristoId = text(profile.userCode).toUpperCase();
  if (accountKristoId !== kristoId && profileKristoId !== kristoId) return notFound();

  const isSelf = targetUserId === viewerUserId;
  if (!isSelf && (await isBlockedEitherWay(viewerUserId, targetUserId))) return notFound();

  const displayName = text(profile.fullName || profile.displayName || profile.name) || "Kristo member";
  const avatarUrl = text(profile.avatarUrl || profile.avatarUri);

  return json({
    ok: true,
    data: { userId: targetUserId, displayName, avatarUrl, kristoId, isSelf },
  });
}
