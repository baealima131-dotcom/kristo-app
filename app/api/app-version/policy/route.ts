import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { rateLimit } from "@/app/api/_lib/rateLimit";
import { getAppVersionPolicy } from "@/app/api/_lib/appVersion/appVersionDb";
import { isAppPlatform } from "@/app/api/_lib/appVersion/appVersionRules";

/**
 * Public: the app's version policy for one platform. No sign-in needed (the app checks before
 * login too). Never cached, so a System Admin change (or an emergency OFF) applies on the next check.
 * Separate from the old `app_update_required` 401 text (appUpdateRequired.ts), which is unchanged.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET(req: NextRequest) {
  const limit = await rateLimit(req, { name: "app-version-policy", limit: 120, windowMs: 60_000 });
  if (!limit.allowed) return NextResponse.json({ ok: false, error: "Too many requests" }, { status: 429, headers: NO_STORE });

  const platform = new URL(req.url).searchParams.get("platform");
  if (!isAppPlatform(platform)) {
    return NextResponse.json({ ok: false, error: "platform must be ios or android" }, { status: 400, headers: NO_STORE });
  }
  try {
    const policy = await getAppVersionPolicy(platform);
    return NextResponse.json(
      {
        ok: true,
        platform,
        policy: policy
          ? {
              recommendedVersion: policy.recommendedVersion,
              minVersion: policy.minVersion,
              minBuild: policy.minBuild,
              forceUpdate: policy.forceUpdate,
              message: policy.message,
              storeUrl: policy.storeUrl,
              updatedAt: policy.updatedAt,
            }
          : null,
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.warn("KRISTO_APP_VERSION_POLICY_READ_FAILED", { message: error instanceof Error ? error.message : String(error) });
    // 503 (not ok): the app keeps its last known policy and never treats this as "unblocked".
    return NextResponse.json({ ok: false, error: "Policy unavailable" }, { status: 503, headers: NO_STORE });
  }
}
