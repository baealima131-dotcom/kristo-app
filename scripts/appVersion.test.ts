import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import * as server from "../app/api/_lib/appVersion/appVersionRules.ts";
import * as app from "../apps/mobile/src/lib/appVersion/appVersionRules.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const ANDROID_URL = "https://play.google.com/store/apps/details?id=com.princefariji.kristoapp.free";
const policy = (over: Partial<server.AppVersionPolicy> = {}): server.AppVersionPolicy => ({
  platform: "android",
  recommendedVersion: "1.0.9",
  minVersion: "1.0.9",
  minBuild: 0,
  forceUpdate: true,
  message: "",
  storeUrl: ANDROID_URL,
  ...over,
});

test("version comparison is numeric and identical on server and app", () => {
  for (const r of [server, app]) {
    assert.equal(r.compareVersions("1.0.10", "1.0.9"), 1, "1.0.10 is newer than 1.0.9");
    assert.equal(r.compareVersions("1.0.9", "1.0.10"), -1);
    assert.equal(r.compareVersions("1.1", "1.1.0"), 0);
    assert.equal(r.compareVersions("2.0.0", "1.99.99"), 1);
    assert.equal(r.compareVersions("1.0.x", "1.0.9"), null, "not a version → no decision");
    assert.equal(r.parseVersion(" 1.0.9 ")?.join("."), "1.0.9");
    assert.equal(r.parseVersion("v1.0"), null);
  }
});

test("block decision: version, build, force OFF, no policy — iOS and Android, server = app", () => {
  const cases: Array<[string, server.AppVersionPolicy | null, server.InstalledApp, boolean, string | null]> = [
    ["supported build → normal app", policy({ minVersion: "1.0.8", minBuild: 116 }), { version: "1.0.8", build: 116 }, false, null],
    ["unsupported version → blocked", policy({ minVersion: "1.0.9" }), { version: "1.0.8", build: 116 }, true, "version"],
    ["unsupported build → blocked", policy({ minVersion: "1.0.0", minBuild: 117 }), { version: "1.0.8", build: 116 }, true, "build"],
    ["force update OFF → allowed (even below minimum)", policy({ minVersion: "9.9.9", minBuild: 999, forceUpdate: false }), { version: "1.0.8", build: 116 }, false, null],
    ["no policy → allowed", null, { version: "1.0.8", build: 116 }, false, null],
    ["iOS build below min → blocked", policy({ platform: "ios", minVersion: "1.0.0", minBuild: 21, storeUrl: "https://apps.apple.com/app/id123" }), { version: "1.0.9", build: 18 }, true, "build"],
    ["iOS newer than min → allowed", policy({ platform: "ios", minVersion: "1.0.9", minBuild: 21 }), { version: "1.0.10", build: 22 }, false, null],
    ["unknown installed version/build → allowed (never lock out on missing data)", policy({ minVersion: "1.0.9", minBuild: 200 }), { version: null, build: null }, false, null],
  ];
  for (const [name, p, installed, blocked, reason] of cases) {
    for (const r of [server, app]) {
      const d = r.evaluateVersionPolicy(p, installed);
      assert.equal(d.blocked, blocked, name);
      assert.equal(d.reason, reason, name);
    }
  }
});

test("offline rules: cached block stays; no cache → allowed; only a server answer clears a block", () => {
  const installed = { version: "1.0.8", build: 116 };
  const blocking = { policy: policy({ minVersion: "1.0.9" }), fetchedAt: 1 };
  // cached blocking policy + backend offline → remains blocked
  let eff = app.effectivePolicy({ ok: false }, blocking);
  assert.equal(eff.source, "cache");
  assert.equal(app.evaluateVersionPolicy(eff.policy, installed).blocked, true);
  // no cached policy + backend offline → allowed
  eff = app.effectivePolicy({ ok: false }, null);
  assert.equal(eff.source, "none");
  assert.equal(app.evaluateVersionPolicy(eff.policy, installed).blocked, false);
  // server lowered the minimum → unlocks (fresh answer wins over the cached block)
  eff = app.effectivePolicy({ ok: true, policy: policy({ minVersion: "1.0.0" }) }, blocking);
  assert.equal(eff.source, "server");
  assert.equal(app.evaluateVersionPolicy(eff.policy, installed).blocked, false);
  // server says "no policy" → also clears
  eff = app.effectivePolicy({ ok: true, policy: null }, blocking);
  assert.equal(app.evaluateVersionPolicy(eff.policy, installed).blocked, false);
});

test("admin input validation (server)", () => {
  const v = (input: Record<string, unknown>, platform: unknown = "android") => server.validatePolicyInput(platform, input);
  assert.equal(v({ minVersion: "1.0.x" }).ok, false);
  assert.equal(v({ recommendedVersion: "1.0.9", minVersion: "1.1.0" }).ok, false, "min above recommended");
  assert.equal(v({ forceUpdate: true, storeUrl: ANDROID_URL }).ok, false, "force ON needs a minimum");
  assert.equal(v({ forceUpdate: true, minVersion: "1.0.9" }).ok, false, "force ON needs a store URL");
  assert.equal(v({ minVersion: "1.0.9", storeUrl: "https://example.com" }).ok, false);
  assert.equal(v({ minBuild: "12a" }).ok, false);
  assert.equal(v({}, "web").ok, false);
  assert.equal(v({ minVersion: "1.0.9", storeUrl: "https://apps.apple.com/app/kristo" }, "ios").ok, false, "iOS link needs the numeric id");
  const ok = v({ recommendedVersion: "1.0.9", minVersion: "1.0.8", minBuild: "116", forceUpdate: true, storeUrl: ANDROID_URL });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.policy.minBuild, 116);
  assert.equal(v({ minVersion: "1.0.9", forceUpdate: true, storeUrl: "https://apps.apple.com/us/app/kristo-app/id1234567890" }, "ios").ok, true);
  assert.equal(server.ANDROID_PACKAGE, "com.princefariji.kristoapp.free");
});

test("routes: public policy read, System Admin only writes, audit in the same statement", () => {
  const pub = read("app/api/app-version/policy/route.ts");
  assert.doesNotMatch(pub, /guardAuth|guardPlatform/, "public: works before login");
  assert.match(pub, /no-store/);
  assert.match(pub, /status: 503/, "failures are not a 'no policy' answer");
  const admin = read("app/api/system-admin/app-version/route.ts");
  assert.equal((admin.match(/guardPlatformOfflineActivation\(req, \["System_Admin"\]\)/g) || []).length, 2, "GET and PUT both System_Admin only");
  assert.match(admin, /export const PATCH = PUT;/);
  const db = read("app/api/_lib/appVersion/appVersionDb.ts");
  assert.match(db, /WITH old AS \([\s\S]*upd AS \([\s\S]*aud AS \([\s\S]*INSERT INTO kristo_app_version_policy_audit/, "policy + audit in one SQL statement");
  assert.match(db, /old_value JSONB/);
  assert.match(db, /new_value JSONB NOT NULL/);
});

test("gate: wraps the whole app (before login), no bypass, foreground re-check", () => {
  const layout = read("apps/mobile/app/_layout.tsx");
  assert.match(layout, /<AppVersionGate>\s*<KristoSessionProvider>/, "outside the session: applies before login");
  const gate = read("apps/mobile/src/components/AppVersionGate.tsx");
  assert.match(gate, /if \(blockedBy && platform\) \{\s*return \(\s*<UpdateRequiredScreen/, "when blocked, only the update screen is mounted (no routes/deep links)");
  assert.match(gate, /return <>\{children\}<\/>;/);
  assert.match(gate, /BackHandler\.addEventListener\("hardwareBackPress", \(\) => true\)/, "Android Back swallowed");
  assert.match(gate, /if \(state === "active"\) void check\(\);/, "foreground → re-check");
  assert.doesNotMatch(gate, /Skip|Later|Not now|onDismiss/, "no dismiss");
  const client = read("apps/mobile/src/lib/appVersion/appVersionPolicy.ts");
  assert.match(client, /market:\/\/details\?id=/);
  assert.match(client, /itms-apps:\/\//);
  assert.doesNotMatch(client, /apps\.apple\.com\/app\/id\d/, "no hardcoded iOS App Store id");
});

test("old app_update_required behaviour is untouched", () => {
  const head = execSync("git show HEAD:app/api/_lib/appUpdateRequired.ts", { cwd: root }).toString();
  assert.equal(read("app/api/_lib/appUpdateRequired.ts"), head);
  assert.match(head, /code: "app_update_required"/);
});
