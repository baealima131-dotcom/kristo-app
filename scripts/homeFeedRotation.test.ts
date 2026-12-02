import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import * as rot from "../apps/mobile/src/lib/homeFeedRotation.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const R = rot.HOME_FEED_ROTATION;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse("2026-12-02T08:00:00Z");

// ---------------------------------------------------------------- penalty values

const lead1 = (at: number) => ({ at, penalty: 14 });

test("values: lead (#1 −14, #2 −9, #3 −5) fading to 0 over 3 days; watched −10 fading to 0 over 5 days", () => {
  assert.equal(R.leadPenalty, 14);
  assert.deepEqual([...R.leadPenaltyByPosition], [14, 9, 5]);
  assert.equal(R.leadFadeDays, 3);
  assert.equal(R.watchedPenalty, 10);
  assert.equal(R.watchedFadeDays, 5);
  const lead = (age: number) => rot.homeFeedRotationPenalty(["p"], { led: { p: lead1(T0 - age) }, watched: {} }, T0);
  const watched = (age: number) => rot.homeFeedRotationPenalty(["p"], { led: {}, watched: { p: T0 - age } }, T0);
  assert.equal(lead(0), 14);
  assert.ok(Math.abs(lead(1.5 * DAY) - 7) < 1e-9);
  assert.equal(lead(3 * DAY), 0);
  assert.equal(watched(0), 10);
  assert.ok(Math.abs(watched(2.5 * DAY) - 5) < 1e-9);
  assert.equal(watched(5 * DAY), 0);
  assert.ok(lead(1 * DAY) > lead(2 * DAY) && watched(1 * DAY) > watched(4 * DAY), "monotonic fade");
});

test("not permanently suppressed: every penalty reaches 0; nothing remembered → 0", () => {
  const both = { led: { p: lead1(T0) }, watched: { p: T0 } };
  assert.equal(rot.homeFeedRotationPenalty(["p"], both, T0 + 5 * DAY), 0);
  assert.equal(rot.homeFeedRotationPenalty(["p"], both, T0 + 30 * DAY), 0);
  assert.equal(rot.homeFeedRotationPenalty(["other"], both, T0), 0);
  assert.equal(rot.homeFeedRotationPenalty(["p"], null, T0), 0);
  // Fully faded entries are dropped from storage when anything new is recorded.
  const kept = rot.recordHomeFeedRotationTimes({ old: T0 - 6 * DAY, recent: T0 - DAY }, ["new"], T0, R.watchedFadeDays);
  assert.deepEqual(Object.keys(kept).sort(), ["new", "recent"]);
  const leads = rot.recordHomeFeedLeadEntries({ old: lead1(T0 - 4 * DAY), recent: lead1(T0 - DAY) }, ["a", "b", "c", "d"], T0);
  assert.deepEqual(Object.keys(leads).sort(), ["a", "b", "c", "recent"], "only the top 3 are recorded; faded entries dropped");
  assert.deepEqual([leads.a.penalty, leads.b.penalty, leads.c.penalty], [14, 9, 5]);
});

test("combined lead + watched is capped at 16 (never 24)", () => {
  assert.equal(R.combinedCap, 16);
  assert.ok(R.combinedCap >= Math.max(R.leadPenalty, R.watchedPenalty), "cap never weakens a single penalty");
  const both = (leadAge: number, watchAge: number) =>
    rot.homeFeedRotationPenalty(["p"], { led: { p: lead1(T0 - leadAge) }, watched: { p: T0 - watchAge } }, T0);
  assert.equal(both(0, 0), 16);
  for (const [l, w] of [[0, DAY], [DAY, 0], [2 * DAY, 2 * DAY], [HOUR, 3 * DAY]]) {
    assert.ok(both(l, w) <= 16, `${l}/${w}`);
  }
  // Partly faded: the sum, when under the cap.
  assert.ok(Math.abs(both(2 * DAY, 4 * DAY) - (14 / 3 + 2)) < 1e-9);
  // Looked up by any id of the row (post id or render key).
  assert.equal(rot.homeFeedRotationPenalty(["", "rk"], { led: { rk: lead1(T0) }, watched: {} }, T0), 14);
  // A stored penalty above the maximum is clamped.
  assert.equal(rot.homeFeedRotationPenalty(["p"], { led: { p: { at: T0, penalty: 99 } }, watched: {} }, T0), 14);
});

// ---------------------------------------------------------------- session simulation (real weights)

const mixSrc = read("apps/mobile/src/lib/homeFeedMix.ts");
const weight = (name: string) => Number(mixSrc.match(new RegExp(`\\b${name}: (-?\\d+)`))?.[1]);
const W = {
  viewerChurch: weight("viewerChurch"),
  languageMatch: weight("languageMatch"),
  countryMatch: weight("countryMatch"),
  views: weight("views"),
  trending: weight("trending"),
  freshness: weight("freshness"),
  sessionVariety: weight("sessionVariety"),
};

/** Base scores (before variety) as homeFeedMix computes them; see the report for the breakdown. */
function basePosts() {
  const church = W.viewerChurch + W.languageMatch + W.countryMatch; // own church, same language / country
  return [
    // The church-posted YouTube link: church signals + YouTube's public views (views signal, max) +
    // Kristo-only trending (same small Kristo activity as an upload) + freshness.
    { id: "churchLink", base: church + 2.6 + W.views + 2 + 0.7 * W.freshness },
    // The church's own uploads: church signals, small Kristo views / trending.
    ...[1, 2, 3, 4].map((i) => ({ id: `upload${i}`, base: church + 2.6 + 1.6 + 2 + 0.7 * W.freshness - i * 0.5 })),
    // System Admin / other links: language match only, YouTube views (views signal), Kristo-only trending.
    ...[1, 2, 3, 4, 5, 6].map((i) => ({ id: `global${i}`, base: W.languageMatch + 2.6 + W.views + 2 + 0.5 * W.freshness - i * 0.3 })),
  ];
}

function variety(seed: number, id: string) {
  let h = 0x811c9dc5;
  for (const ch of `${seed}:${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) / 0xffffffff) * W.sessionVariety;
}

/** One Home session: rank by base + variety − rotation; the top 3 are recorded as leads. */
function session(seed: number, nowMs: number, memory: rot.HomeFeedRotationMemory, useRotation = true) {
  const ranked = basePosts()
    .map((p) => ({ id: p.id, score: p.base + variety(seed, p.id) - (useRotation ? rot.homeFeedRotationPenalty([p.id], memory, nowMs) : 0) }))
    .sort((a, b) => b.score - a.score)
    .map((p) => p.id);
  const next = { ...memory, led: rot.recordHomeFeedLeadEntries(memory.led, ranked.slice(0, R.leadTopCount), nowMs) };
  return { ranked, memory: next };
}

test("trending counts Kristo activity only; YouTube's public views stay in the views signal (counted once)", () => {
  assert.ok(W.viewerChurch === 16 && W.sessionVariety === 14, "weights read from homeFeedMix.ts");
  const trending = mixSrc.slice(mixSrc.indexOf("export function homeFeedTrendingPoints("), mixSrc.indexOf("/** Church membership"));
  assert.match(trending, /const perDay = \(interactions\(row\) \+ kristoViewCount\(row\) \/ 50\) \/ Math\.max\(1, ageDays\);/);
  assert.doesNotMatch(trending, /platformStats|viewCount\(row\)[^;]*platform/);
  assert.match(mixSrc, /function kristoViewCount\(row: any\) \{\s*return count\(row\?\.viewCount \?\? row\?\.views\);\s*\}/);
  // The views signal (quality) still includes the platform's public views.
  assert.match(mixSrc, /function viewCount\(row: any\) \{\s*return count\(row\?\.viewCount \?\? row\?\.views \?\? row\?\.platformStats\?\.views\);\s*\}/);
  assert.match(mixSrc, /logPoints\(viewCount\(row\), HOME_FEED_MIX_WEIGHTS\.views, 10_000\)/);
});

test("without rotation the church link still leads most sessions (strong boost kept)", () => {
  let top2 = 0;
  for (let s = 0; s < 48; s += 1) {
    if (session(1000 + s, T0 + s * 2 * HOUR, rot.EMPTY_HOME_FEED_ROTATION, false).ranked.indexOf("churchLink") < 2) top2 += 1;
  }
  assert.ok(top2 >= 24, `without rotation: top-2 in ${top2}/48 sessions`);
});

test("with rotation: after leading it rotates lower next session, is not #1/#2 every open, and stays strong", () => {
  let memory: rot.HomeFeedRotationMemory = rot.EMPTY_HOME_FEED_ROTATION;
  const ranks: number[] = [];
  for (let s = 0; s < 48; s += 1) {
    // App opened every 2 hours for 4 days.
    const result = session(1000 + s, T0 + s * 2 * HOUR, memory);
    ranks.push(result.ranked.indexOf("churchLink"));
    memory = result.memory;
  }
  const top2 = ranks.filter((r) => r < 2).length;
  const avg = ranks.reduce((a, b) => a + b, 0) / ranks.length;
  let baseline = 0;
  for (let s = 0; s < 48; s += 1) {
    if (session(1000 + s, T0 + s * 2 * HOUR, rot.EMPTY_HOME_FEED_ROTATION, false).ranked.indexOf("churchLink") < 2) baseline += 1;
  }
  assert.ok(ranks[0] <= 2, `first session: near the top (position ${ranks[0] + 1}; boost kept)`);
  const firstLead = ranks.indexOf(0);
  assert.ok(firstLead >= 0 && ranks[firstLead + 1] > 0, `next session after leading: rotated lower (1 → ${ranks[firstLead + 1] + 1})`);
  assert.ok(top2 <= baseline - 5, `less pinned: top-2 in ${top2}/48 sessions (without rotation ${baseline}/48)`);
  assert.ok(ranks.some((r, i) => i > 0 && r >= 2 && ranks[i - 1] < 2), "drops out of the top 2 after leading");
  assert.ok(avg <= 3, `church link still strong on average (mean position ${(avg + 1).toFixed(1)} of 11)`);
  assert.ok(Math.max(...ranks) <= 6, `never buried (worst position ${Math.max(...ranks) + 1} of 11)`);
});

test("resurfacing: after the 3-day fade the church link ranks at the top again", () => {
  const ledLongAgo = { led: { churchLink: lead1(T0 - 3 * DAY - HOUR) }, watched: { churchLink: T0 - 5 * DAY - HOUR } };
  let after = 0;
  let baseline = 0;
  for (let s = 0; s < 40; s += 1) {
    if (session(5000 + s, T0, ledLongAgo).ranked.indexOf("churchLink") < 2) after += 1;
    if (session(5000 + s, T0, rot.EMPTY_HOME_FEED_ROTATION, false).ranked.indexOf("churchLink") < 2) baseline += 1;
  }
  assert.equal(after, baseline, `after the fade it ranks exactly as without rotation (top-2 in ${after}/40)`);
  assert.ok(after >= 20, `strong again: top-2 in ${after}/40`);
});

test("a watched post (and lead + watched) is lowered but stays within reach (cap)", () => {
  const watchedNow = { led: {}, watched: { churchLink: T0 } };
  const both = { led: { churchLink: lead1(T0) }, watched: { churchLink: T0 } };
  const positions: number[] = [];
  for (let s = 0; s < 40; s += 1) {
    const w = session(9000 + s, T0, watchedNow).ranked.indexOf("churchLink");
    const b = session(9000 + s, T0, both).ranked.indexOf("churchLink");
    positions.push(b);
    assert.ok(b <= 8, `capped: even just led + just watched it stays above the weakest posts (position ${b + 1} of 11)`);
    assert.ok(w <= b, "lead + watched is at least as low as watched only");
  }
  const mean = positions.reduce((a, b) => a + b, 0) / positions.length;
  assert.ok(mean <= 5.5, `on average still in the top half right after (mean ${(mean + 1).toFixed(1)})`);
});

// ---------------------------------------------------------------- wiring + unchanged behavior

test("wiring: score subtracts the rotation penalty; snapshot per mix session; leads = top 3; Watch marks after 3 s", () => {
  assert.match(mixSrc, /const rotation = homeFeedRotationPenalty\(\[String\(row\?\.id \|\| ""\), rowKey\], ctx\.rotation, ctx\.nowMs\);/);
  assert.match(mixSrc, /total: personal \+ formatAffinity \+ quality \+ trending \+ freshness \+ variety - rotation,/);
  assert.match(mixSrc, /if \(sessionRotation\.seedKey !== seedKey \|\| !sessionRotation\.loaded\) \{/);
  const order = read("apps/mobile/src/lib/homeFeedPersonalOrder.ts");
  assert.match(order, /if \(opts\?\.remember !== false\) \{[\s\S]{0,400}recordHomeFeedLeads\(\s*ranked\.slice\(0, HOME_FEED_ROTATION\.leadTopCount\)/);
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /const timer = setTimeout\(\(\) => markHomeFeedPostWatched\(postId\), 3000\);/);
  const memory = read("apps/mobile/src/lib/homeFeedRotationMemory.ts");
  assert.match(memory, /AsyncStorage\.getItem\(STORAGE_KEY\)/);
  assert.match(memory, /\.catch\(\(\) => \{\}\)/);
});

test("unchanged: boosts / weights, freshness, quality, personal signals and the variety placement rules", () => {
  const head = execSync("git show HEAD:apps/mobile/src/lib/homeFeedMix.ts", { cwd: root }).toString();
  const block = (src: string, a: string, b: string) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  for (const [a, b] of [
    ["export const HOME_FEED_MIX_WEIGHTS = {", "/** Rows held back"],
    ["export function homeFeedQualityPoints(", "\n}\n"],
    ["export function homeFeedFreshnessPoints(", "\n}\n"],
    ["export function homeFeedPersonalPoints(", "\n}\n"],
    ["function mixKeys(", "export function mixHomeFeedRows<T>("],
    ["export function mixHomeFeedRows<T>(", "/**\n * Places"],
  ] as const) {
    const cur = block(mixSrc, a, b);
    assert.ok(cur.length > 50, `found ${a}`);
    assert.equal(cur, block(head, a, b), `unchanged: ${a}`);
  }
});
