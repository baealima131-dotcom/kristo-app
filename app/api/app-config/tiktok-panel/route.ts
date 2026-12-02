import { NextResponse } from "next/server";

import { TIKTOK_PANEL_CACHE_SECONDS, tiktokPanelSwitchBody } from "@/app/api/_lib/tiktokPanelSwitch";

/**
 * Public, read-only: is the TikTok purple panel allowed? { ok: true, tiktokReviewPanel: boolean }.
 * No sign-in, no user data, no database: the answer comes only from KRISTO_TIKTOK_REVIEW_PANEL.
 * The app shows the panel only when its build has the panel AND this says true; on false, an error
 * or a timeout it uses the compliant layout. Briefly cacheable (CDN + client).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(tiktokPanelSwitchBody(), {
    headers: {
      "Cache-Control": `public, max-age=${TIKTOK_PANEL_CACHE_SECONDS}, s-maxage=${TIKTOK_PANEL_CACHE_SECONDS}`,
    },
  });
}
