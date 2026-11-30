import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guardAuth } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import { bibleError, bibleJson } from "@/app/api/_lib/bible/bibleResponses";
import { bibleTestimonyQuota, BIBLE_TESTIMONY_LIMIT_MESSAGE } from "@/app/api/_lib/bible/bibleTestimony";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/bible/testimony-limit — how many Bible testimonies the viewer has posted today (UTC day)
 * out of the daily limit. Informational for the app; the limit itself is enforced when posting.
 */
export async function GET(req: NextRequest) {
  const auth = await guardAuth(req);
  if (auth instanceof NextResponse) return auth;
  const limit = await rateLimit(req, { name: "bible-testimony-limit", limit: 120, windowMs: 60_000, key: `bible-testimony-limit:${auth.viewer.userId}` });
  if (!limit.allowed) return bibleError(429, "Too many requests", "RATE_LIMITED");
  try {
    const quota = await bibleTestimonyQuota(auth.viewer.userId);
    return bibleJson({ ok: true, ...quota, message: quota.remaining > 0 ? null : BIBLE_TESTIMONY_LIMIT_MESSAGE });
  } catch (error) {
    console.error("KRISTO_BIBLE_TESTIMONY_LIMIT_FAILED", { error: String((error as Error)?.message || error) });
    return bibleError(503, "Not available right now.", "BIBLE_UNAVAILABLE");
  }
}
