import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import * as server from "../app/api/_lib/tiktokPanelSwitch.ts";
import * as client from "../apps/mobile/src/lib/tiktokPanelSwitch.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const BASE = "https://kristo-app.vercel.app";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// ---------------------------------------------------------------- server

test("server: ON only for KRISTO_TIKTOK_REVIEW_PANEL exactly '1'", () => {
  assert.equal(server.TIKTOK_PANEL_ENV, "KRISTO_TIKTOK_REVIEW_PANEL");
  assert.deepEqual(server.tiktokPanelSwitchBody({ KRISTO_TIKTOK_REVIEW_PANEL: "1" }), { ok: true, tiktokReviewPanel: true });
  assert.deepEqual(server.tiktokPanelSwitchBody({ KRISTO_TIKTOK_REVIEW_PANEL: " 1 " }), { ok: true, tiktokReviewPanel: true });
  for (const value of [undefined, "", "0", "true", "on", "yes", "11"]) {
    assert.deepEqual(server.tiktokPanelSwitchBody({ KRISTO_TIKTOK_REVIEW_PANEL: value }), { ok: true, tiktokReviewPanel: false }, String(value));
  }
  assert.deepEqual(server.tiktokPanelSwitchBody({}), { ok: true, tiktokReviewPanel: false }, "unset → OFF");
});

test("server route: public GET only, no auth / DB / user data, briefly cacheable", () => {
  const route = read("app/api/app-config/tiktok-panel/route.ts");
  assert.match(route, /export async function GET\(\)/, "takes no request: nothing about the user is read");
  assert.doesNotMatch(route, /export (async )?function (POST|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(route, /guard|session|cookie|headers\(\)|neon|sql|Db\b|rateLimit/i);
  assert.match(route, /public, max-age=\$\{TIKTOK_PANEL_CACHE_SECONDS\}, s-maxage=\$\{TIKTOK_PANEL_CACHE_SECONDS\}/);
  assert.equal(server.TIKTOK_PANEL_CACHE_SECONDS, 60);
  const lib = read("app/api/_lib/tiktokPanelSwitch.ts");
  assert.doesNotMatch(lib, /import /, "no dependencies (no DB, no store)");
});

// ---------------------------------------------------------------- client fetch

test("client: server ON → on; server OFF → off", async () => {
  const calls: string[] = [];
  const on = await client.fetchTikTokPanelSwitch({
    base: `${BASE}/`,
    fetchImpl: async (url) => {
      calls.push(url);
      return json({ ok: true, tiktokReviewPanel: true });
    },
  });
  assert.deepEqual(on, { answered: true, on: true });
  assert.deepEqual(calls, [`${BASE}/api/app-config/tiktok-panel`]);
  const off = await client.fetchTikTokPanelSwitch({ base: BASE, fetchImpl: async () => json({ ok: true, tiktokReviewPanel: false }) });
  assert.deepEqual(off, { answered: true, on: false });
});

test("client: errors, bad answers, missing base → off (compliant layout)", async () => {
  const cases: Array<[string, () => Promise<Response>]> = [
    ["500", async () => json({ ok: true, tiktokReviewPanel: true }, 500)],
    ["404", async () => new Response("not found", { status: 404 })],
    ["ok:false", async () => json({ ok: false, tiktokReviewPanel: true })],
    ["string true", async () => json({ ok: true, tiktokReviewPanel: "true" })],
    ["not JSON", async () => new Response("<html>", { status: 200 })],
    ["network error", async () => {
      throw new TypeError("Network request failed");
    }],
  ];
  for (const [name, fetchImpl] of cases) {
    const result = await client.fetchTikTokPanelSwitch({ base: BASE, fetchImpl });
    assert.equal(result.on, false, name);
  }
  let called = false;
  const noBase = await client.fetchTikTokPanelSwitch({ base: "", fetchImpl: async () => ((called = true), json({ ok: true, tiktokReviewPanel: true })) });
  assert.deepEqual(noBase, { answered: false, on: false });
  assert.equal(called, false);
});

test("client: timeout → aborted → off", async () => {
  let aborted = false;
  const started = Date.now();
  const result = await client.fetchTikTokPanelSwitch({
    base: BASE,
    timeoutMs: 50,
    fetchImpl: (_url, init) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
  });
  assert.deepEqual(result, { answered: false, on: false });
  assert.equal(aborted, true);
  assert.ok(Date.now() - started < 2000);
  assert.equal(client.TIKTOK_PANEL_SWITCH_TIMEOUT_MS, 4000);
});

// ---------------------------------------------------------------- shared state (cache, fail closed)

test("state: starts OFF; ON answer cached for the TTL; OFF answer turns it off; failure → OFF and retried sooner", async () => {
  client.resetTikTokPanelSwitchForTests();
  assert.equal(client.tiktokPanelServerOn(), false, "fail closed before any answer");

  let calls = 0;
  let answer: () => Promise<Response> = async () => json({ ok: true, tiktokReviewPanel: true });
  const fetchImpl = async () => {
    calls += 1;
    return answer();
  };
  const t0 = 1_000_000;
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t0 }), true);
  assert.equal(client.tiktokPanelServerOn(), true);

  // Within the TTL: no new request.
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t0 + client.TIKTOK_PANEL_SWITCH_TTL_MS - 1 }), true);
  assert.equal(calls, 1);

  // After the TTL the server says OFF → off.
  answer = async () => json({ ok: true, tiktokReviewPanel: false });
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t0 + client.TIKTOK_PANEL_SWITCH_TTL_MS }), false);
  assert.equal(calls, 2);

  // Server ON again, then the endpoint fails → OFF (a failure never keeps an old ON), retried after 30 s.
  answer = async () => json({ ok: true, tiktokReviewPanel: true });
  const t1 = t0 + 2 * client.TIKTOK_PANEL_SWITCH_TTL_MS;
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t1 }), true);
  answer = async () => {
    throw new TypeError("Network request failed");
  };
  const t2 = t1 + client.TIKTOK_PANEL_SWITCH_TTL_MS;
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t2 }), false);
  assert.equal(client.tiktokPanelServerOn(), false);
  const before = calls;
  await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t2 + client.TIKTOK_PANEL_SWITCH_RETRY_MS - 1 });
  assert.equal(calls, before, "no retry before 30 s");
  answer = async () => json({ ok: true, tiktokReviewPanel: true });
  assert.equal(await client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: t2 + client.TIKTOK_PANEL_SWITCH_RETRY_MS }), true);
  client.resetTikTokPanelSwitchForTests();
});

test("state: concurrent refreshes share one request", async () => {
  client.resetTikTokPanelSwitchForTests();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return json({ ok: true, tiktokReviewPanel: true });
  };
  const [a, b] = await Promise.all([
    client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: 1 }),
    client.refreshTikTokPanelSwitch({ base: BASE, fetchImpl, now: 1 }),
  ]);
  assert.equal(a && b, true);
  assert.equal(calls, 1);
  client.resetTikTokPanelSwitchForTests();
});

test("hook: shows the panel only for build flag AND server ON; builds without the flag never ask", () => {
  const src = read("apps/mobile/src/lib/tiktokPanelSwitch.ts");
  assert.match(src, /if \(TIKTOK_REVIEW_VARIANT_BUILD\) void refreshTikTokPanelSwitch\(\);/);
  assert.match(src, /return tiktokReviewVariantActive\(TIKTOK_REVIEW_VARIANT_BUILD, on\);/);
  assert.match(src, /setServerOn\(answered && on\)/, "anything but a real ON answer is OFF");
  // No user data in the request.
  assert.doesNotMatch(src, /getKristoHeaders|Authorization|session|userId/);
});

test("panel and controls themselves are unchanged: same branches, same props, same styles", () => {
  const screen = read("apps/mobile/app/video-links/index.tsx");
  for (const piece of [
    /\{TIKTOK_REVIEW_VARIANT \? \(\n\s+\/\/ EXPERIMENTAL review-only variant/,
    /<View style=\{\[s\.reviewLike, \{ top: reviewLikeTop\(height\) \}\]\} pointerEvents="box-none">/,
    /<View style=\{\[s\.reviewPill, \{ minHeight: reviewPanelHeight\(height\) \}\]\}>/,
    /railActions=\{REVIEW_PANEL_ACTIONS\}/,
    /railActions=\{REVIEW_LIKE_ACTIONS\}/,
    /style=\{\[s\.rail, \{ top: railTop\(height, railHeight\) \}\]\}/,
    /backgroundColor: KRISTO_PURPLE,/,
    /if \(TIKTOK_REVIEW_VARIANT && onDoubleTapLike\) \{/,
  ]) {
    assert.match(screen, piece, String(piece));
  }
});
