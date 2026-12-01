import { neon, neonConfig } from "@neondatabase/serverless";

import { getDatabaseUrl } from "@/app/api/_lib/store/authDb";
import type { AppPlatform, AppVersionPolicy } from "@/app/api/_lib/appVersion/appVersionRules";

/**
 * App Version Control storage: one policy row per platform + an append-only audit table.
 * Each change and its audit row are written by ONE SQL statement (data-modifying CTEs), so a
 * policy can never change without its audit entry.
 */

neonConfig.fetchConnectionCache = true;

let sqlClient: ReturnType<typeof neon> | null = null;
let schemaReady: Promise<void> | null = null;

function getSql() {
  if (!sqlClient) {
    const url = getDatabaseUrl();
    if (!url) throw new Error("DATABASE_URL not configured");
    sqlClient = neon(url);
  }
  return sqlClient;
}

export const APP_VERSION_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS kristo_app_version_policy (
    platform TEXT PRIMARY KEY CHECK (platform IN ('ios', 'android')),
    recommended_version TEXT NOT NULL DEFAULT '',
    min_version TEXT NOT NULL DEFAULT '',
    min_build INTEGER NOT NULL DEFAULT 0,
    force_update BOOLEAN NOT NULL DEFAULT FALSE,
    message TEXT NOT NULL DEFAULT '',
    store_url TEXT NOT NULL DEFAULT '',
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS kristo_app_version_policy_audit (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    actor_user_id TEXT NOT NULL,
    actor_name TEXT,
    old_value JSONB,
    new_value JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS kristo_app_version_policy_audit_created_idx ON kristo_app_version_policy_audit (created_at DESC)`,
];

async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of APP_VERSION_SCHEMA_SQL) await getSql().query(statement);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

async function rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  return (await getSql().query(text, params)) as T[];
}

type PolicyRow = {
  platform: AppPlatform;
  recommended_version: string;
  min_version: string;
  min_build: number;
  force_update: boolean;
  message: string;
  store_url: string;
  updated_by: string | null;
  updated_at: string | Date;
};

function toPolicy(row: PolicyRow): AppVersionPolicy {
  return {
    platform: row.platform,
    recommendedVersion: row.recommended_version || "",
    minVersion: row.min_version || "",
    minBuild: Number(row.min_build) || 0,
    forceUpdate: row.force_update === true,
    message: row.message || "",
    storeUrl: row.store_url || "",
    updatedBy: row.updated_by || null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function getAppVersionPolicy(platform: AppPlatform): Promise<AppVersionPolicy | null> {
  const found = await rows<PolicyRow>(`SELECT * FROM kristo_app_version_policy WHERE platform = $1`, [platform]);
  return found[0] ? toPolicy(found[0]) : null;
}

export async function listAppVersionPolicies(): Promise<AppVersionPolicy[]> {
  const found = await rows<PolicyRow>(`SELECT * FROM kristo_app_version_policy ORDER BY platform`);
  return found.map(toPolicy);
}

/** Saves a policy and its audit entry (old → new) atomically. */
export async function saveAppVersionPolicy(
  policy: AppVersionPolicy,
  actor: { userId: string; name?: string | null }
): Promise<{ policy: AppVersionPolicy; auditId: string }> {
  const auditId = `avp_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
  const found = await rows<PolicyRow & { audit_id: string }>(
    `WITH old AS (
       SELECT to_jsonb(p) - 'updated_by' - 'updated_at' AS v FROM kristo_app_version_policy p WHERE platform = $1
     ),
     upd AS (
       INSERT INTO kristo_app_version_policy
         (platform, recommended_version, min_version, min_build, force_update, message, store_url, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (platform) DO UPDATE SET
         recommended_version = EXCLUDED.recommended_version,
         min_version = EXCLUDED.min_version,
         min_build = EXCLUDED.min_build,
         force_update = EXCLUDED.force_update,
         message = EXCLUDED.message,
         store_url = EXCLUDED.store_url,
         updated_by = EXCLUDED.updated_by,
         updated_at = now()
       RETURNING *
     ),
     aud AS (
       INSERT INTO kristo_app_version_policy_audit (id, platform, actor_user_id, actor_name, old_value, new_value, created_at)
       SELECT $9, $1, $8, $10, (SELECT v FROM old), to_jsonb(upd) - 'updated_by' - 'updated_at', now() FROM upd
       RETURNING id
     )
     SELECT upd.*, (SELECT id FROM aud) AS audit_id FROM upd`,
    [
      policy.platform,
      policy.recommendedVersion,
      policy.minVersion,
      policy.minBuild,
      policy.forceUpdate,
      policy.message,
      policy.storeUrl,
      actor.userId,
      auditId,
      actor.name || null,
    ]
  );
  if (!found[0]) throw new Error("Policy was not saved.");
  return { policy: toPolicy(found[0]), auditId: found[0].audit_id };
}

export type AppVersionAuditEntry = {
  id: string;
  platform: AppPlatform;
  actorUserId: string;
  actorName: string | null;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown>;
  createdAt: string;
};

export async function listAppVersionAudit(limit = 30): Promise<AppVersionAuditEntry[]> {
  const found = await rows<any>(
    `SELECT * FROM kristo_app_version_policy_audit ORDER BY created_at DESC LIMIT $1`,
    [Math.max(1, Math.min(100, limit))]
  );
  return found.map((r) => ({
    id: r.id,
    platform: r.platform,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name || null,
    oldValue: r.old_value || null,
    newValue: r.new_value,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}
