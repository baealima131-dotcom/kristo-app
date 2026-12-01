import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { guardPlatformOfflineActivation } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import {
  listAppVersionAudit,
  listAppVersionPolicies,
  saveAppVersionPolicy,
} from "@/app/api/_lib/appVersion/appVersionDb";
import { validatePolicyInput } from "@/app/api/_lib/appVersion/appVersionRules";

/**
 * System Admin → App Version Control. System_Admin platform role only (church admins / pastors get
 * 403). Every change is audited (who, old value, new value, when) in the same SQL statement.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await guardPlatformOfflineActivation(req, ["System_Admin"]);
  if (auth instanceof NextResponse) return auth;
  const [policies, audit] = await Promise.all([listAppVersionPolicies(), listAppVersionAudit(30)]);
  return NextResponse.json({ ok: true, policies, audit }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: NextRequest) {
  const auth = await guardPlatformOfflineActivation(req, ["System_Admin"]);
  if (auth instanceof NextResponse) return auth;
  const limit = await rateLimit(req, { name: "app-version-admin", limit: 30, windowMs: 60_000, key: `app-version-admin:${auth.viewer.userId}` });
  if (!limit.allowed) return NextResponse.json({ ok: false, error: "Too many changes. Try again in a moment." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const checked = validatePolicyInput(body.platform, body);
  if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error, code: "APP_VERSION_POLICY_INVALID" }, { status: 400 });

  const saved = await saveAppVersionPolicy(checked.policy, { userId: auth.viewer.userId, name: auth.viewer.name });
  console.log("KRISTO_APP_VERSION_POLICY_CHANGED", {
    platform: saved.policy.platform,
    by: auth.viewer.userId,
    forceUpdate: saved.policy.forceUpdate,
    minVersion: saved.policy.minVersion,
    minBuild: saved.policy.minBuild,
    auditId: saved.auditId,
  });
  return NextResponse.json({ ok: true, policy: saved.policy, auditId: saved.auditId });
}

/** Same handler (the mobile API client sends PATCH); same guard, validation and audit. */
export const PATCH = PUT;
