import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

import * as rules from "../apps/mobile/src/lib/ongoingCallBarRules.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const require = createRequire(import.meta.url);
const BAR = "apps/mobile/src/components/calls/OngoingCallTopBar.tsx";
const HOST = "apps/mobile/src/components/PrivateCallOngoingHost.tsx";
const SCREEN = "apps/mobile/app/(tabs)/more/private-call/[callId].tsx";

// ---------------------------------------------------------------- visibility

test("bar shows while a call is connected and the call screen is not in front; hidden on the call screen", () => {
  assert.equal(rules.shouldShowOngoingCallBar({ call: { callId: "c1" }, focusedCallId: "" }), true);
  assert.equal(rules.shouldShowOngoingCallBar({ call: { callId: "c1" }, focusedCallId: "other" }), true);
  assert.equal(rules.shouldShowOngoingCallBar({ call: { callId: "c1" }, focusedCallId: "c1" }), false, "on the call screen");
  assert.equal(rules.shouldShowOngoingCallBar({ call: null, focusedCallId: "" }), false, "no call");
  assert.equal(rules.shouldShowOngoingCallBar(null), false);
  // The call screen reports focus (unchanged), which is what hides the bar.
  assert.match(read(SCREEN), /setPrivateCallScreenFocused\(callId, true\);[\s\S]{0,300}setPrivateCallScreenFocused\(callId, false\);/);
});

// ---------------------------------------------------------------- return only

test("return target and singular id: the same call screen route for the same call", () => {
  assert.deepEqual(rules.ongoingCallReturnHref({ callId: "c1" }), { pathname: "/(tabs)/more/private-call/[callId]", params: { callId: "c1" } });
  assert.deepEqual(rules.ongoingCallReturnHref({ callId: "c1", returnTo: "/(tabs)/more" }).params, { callId: "c1", returnTo: "/(tabs)/more" });
  assert.equal(rules.ongoingCallSingularId("private-call/[callId]", { callId: "c1" }), "private-call:c1");
  assert.equal(rules.ongoingCallSingularId("private-call/[callId]", { callId: "c1", returnTo: "/x" }), "private-call:c1", "same call → same id (reused)");
  assert.notEqual(rules.ongoingCallSingularId("private-call/[callId]", { callId: "c2" }), "private-call:c1");
  assert.equal(rules.ongoingCallSingularId("index", { callId: "c1" }), undefined, "other routes untouched");
  assert.equal(rules.ongoingCallSingularId("(tabs)", {}), undefined);
});

test("tapping the bar only navigates (singular → no second call screen); it never hangs up or reconnects", () => {
  const bar = read(BAR);
  assert.match(bar, /router\.navigate\(ongoingCallReturnHref\(call\) as any, \{ dangerouslySingular: ongoingCallSingularId \}\);/);
  assert.doesNotMatch(bar, /router\.push\(/, "push could stack a second call screen");
  assert.doesNotMatch(bar, /endOngoingPrivateCall|disconnect\(|Hang up|Kata simu|hangUp|new Room|startOngoingPrivateCall|setMicrophoneEnabled/);
  assert.equal((bar.match(/<Pressable/g) || []).length, 1, "one control: return");
  // Kristo look: purple, thin gold rule, pulsing green dot, call icon, "Simu inaendelea · Name · time".
  assert.match(bar, /const KRISTO_PURPLE = "#241038";/);
  assert.match(bar, /borderBottomWidth: 1,\s*borderBottomColor: GOLD_RULE,/);
  assert.match(bar, /Animated\.loop\(/);
  assert.match(bar, /<Ionicons name="call"/);
  assert.match(bar, /Simu inaendelea · \{call\.peerName\} · \{elapsed\}/);
  assert.match(bar, /const elapsed = connected \? formatOngoingCallDuration\(seconds\) : "Inaunganisha…";/);
});

test("same Room/session on return: the call screen reattaches to the host's call (no second join)", () => {
  const screen = read(SCREEN);
  assert.match(screen, /const ongoingCall = getOngoingPrivateCallState\(\)\.call;\s*if \(ongoingCall\?\.callId === joinSession\.id\) \{[\s\S]{0,200}commitLiveKitBinding\(joinSession, \{ url: ongoingCall\.serverUrl, token: ongoingCall\.token \}\);\s*return;/);
  // The host remains the only owner of the connected Room and its disconnect.
  const host = read(HOST);
  assert.match(host, /const nextRoom = preconnected\?\.room \|\| new Room\(buildLiveKitRoomOptions\(\)\);/);
  assert.match(host, /setOngoingPrivateCallRoom\(call\.callId, nextRoom\);/);
});

// ---------------------------------------------------------------- root mount (no unmount = no disconnect)

test("host and bar are mounted at the root (the root is a Slot: a tabs-level host was unmounted by root screens)", () => {
  const rootLayout = read("apps/mobile/app/_layout.tsx");
  assert.match(rootLayout, /<OngoingCallTopBarFrame>\s*\{Platform\.OS === "android" \? \(\s*<ThemeProvider value=\{ANDROID_NAV_THEME\}>\s*<Slot \/>/);
  assert.match(rootLayout, /<\/OngoingCallTopBarFrame>\s*<PrivateCallOngoingHost \/>/);
  // Inside the session provider (the host ends a call when the account signs out / changes).
  assert.ok(rootLayout.indexOf("<KristoSessionProvider>") < rootLayout.indexOf("<PrivateCallOngoingHost />"));
  assert.ok(rootLayout.indexOf("</KristoSessionProvider>") > rootLayout.indexOf("<PrivateCallOngoingHost />"));
  const tabs = read("apps/mobile/app/(tabs)/_layout.tsx");
  assert.doesNotMatch(tabs, /<PrivateCallOngoingHost/, "no second host in the tabs layout");
  const host = read(HOST);
  assert.match(host, /export function PrivateCallOngoingHost\(\) \{/);
  assert.match(host, /if \(sessionUserId && sessionUserId === call\.currentUserId\) return;[\s\S]{0,200}endOngoingPrivateCall\("session-changed", \{ notifyServer: true \}\);/);
  // The old bottom bar (with its hang-up button) is gone.
  assert.doesNotMatch(host, /function OngoingCallBar|ongoing-bar-hangup/);
});

test("content shifts down: while the bar shows, the screens below get a zero top inset (nothing covered)", () => {
  const bar = read(BAR);
  assert.match(bar, /const contentInsets = useMemo\(\(\) => \(show \? \{ \.\.\.insets, top: 0 \} : insets\), \[show, insets\]\);/);
  assert.match(bar, /<SafeAreaInsetsContext\.Provider value=\{contentInsets\}>\{children\}<\/SafeAreaInsetsContext\.Provider>/);
  // The bar itself sits in normal flow above the content and covers the status-bar area.
  assert.match(bar, /<View style=\{\[styles\.bar, \{ paddingTop: topInset \}\]\}>/);
  assert.doesNotMatch(bar.slice(bar.indexOf("const styles")), /bar: \{[^}]*position: "absolute"/);
});

test("Watch shows the same bar; tapping closes Watch, then returns to the call", () => {
  const watch = read("apps/mobile/src/components/homeFeed/HomeFeedWatchScreen.tsx");
  assert.match(watch, /<StatusBar barStyle="light-content" \/>[\s\S]{0,300}<WatchCallBar onBeforeReturn=\{onClose\} \/>\s*<View style=\{styles\.headerChrome\}>/);
  const bar = read(BAR);
  assert.match(bar, /export function WatchCallBar\(\{ onBeforeReturn \}/);
  assert.match(bar, /onBeforeReturn\?\.\(\);\s*\/\/[^\n]*\n[^\n]*\n\s*router\.navigate\(/, "Watch closes first");
  // Watch still blocks autoplay during a call (unchanged).
  assert.match(watch, /Boolean\(getOngoingPrivateCallState\(\)\.call\)/);
});

// ---------------------------------------------------------------- unchanged behavior

test("End Call, mic, CallKit / foreground service and voice notes are unchanged", () => {
  const head = (p: string) => execSync(`git show "HEAD:${p}"`, { cwd: root }).toString();
  const screen = read(SCREEN);
  assert.match(screen, /await endOngoingPrivateCall\("call-screen-end", \{ notifyServer \}\);/);
  const block = (src: string, a: string, b: string) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  // The whole call engine (Room, CallKit, Android foreground service, hang-up sync, mic sync) is byte-identical.
  for (const range of [
    ["function OngoingCallEngine(", "function OngoingMicSync("],
    ["function OngoingMicSync(", "\n}\n"],
    ["function UnavailablePromptBanner(", "\n}\n"],
  ] as const) {
    const cur = block(read(HOST), ...range);
    assert.ok(cur.length > 100, range[0]);
    assert.equal(cur, block(head(HOST), ...range), `unchanged: ${range[0]}`);
  }
  const store = "apps/mobile/src/lib/privateCallOngoingStore.ts";
  assert.equal(read(store), head(store), "call store unchanged");
  const voice = "apps/mobile/src/components/churchRoom/ChurchVoiceNote.tsx";
  assert.equal(read(voice), head(voice), "voice notes unchanged");
  // The call screen changed only in one comment.
  const diff = execSync(`git diff --numstat HEAD -- "${SCREEN}"`, { cwd: root }).toString().trim();
  assert.ok(diff === "" || diff.startsWith("1\t1\t"), `call screen: ${diff}`);
});

// ---------------------------------------------------------------- Android plugin

test("Android plugin: the generated manifest gets FOREGROUND_SERVICE_MICROPHONE and notifee's microphone type", () => {
  const plugin = require("../apps/mobile/plugins/withAndroidCallForegroundService.js");
  const manifest: any = {
    manifest: {
      $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
      "uses-permission": [{ $: { "android:name": "android.permission.RECORD_AUDIO" } }],
      application: [{ $: { "android:name": ".MainApplication" }, activity: [] }],
    },
  };
  plugin.applyCallForegroundService(manifest);
  const m = manifest.manifest;
  const perms = m["uses-permission"].map((p: any) => p.$["android:name"]);
  assert.ok(perms.includes("android.permission.FOREGROUND_SERVICE_MICROPHONE"));
  assert.ok(perms.includes("android.permission.FOREGROUND_SERVICE"));
  assert.ok(perms.includes("android.permission.RECORD_AUDIO"), "existing permissions kept");
  const svc = m.application[0].service.find((s: any) => s.$["android:name"] === "app.notifee.core.ForegroundService");
  assert.equal(svc.$["android:foregroundServiceType"], "microphone");
  assert.equal(svc.$["tools:replace"], "android:foregroundServiceType");
  assert.equal(m.$["xmlns:tools"], "http://schemas.android.com/tools");
  // Idempotent: running it again adds nothing twice.
  plugin.applyCallForegroundService(manifest);
  assert.equal(m["uses-permission"].filter((p: any) => p.$["android:name"] === "android.permission.FOREGROUND_SERVICE_MICROPHONE").length, 1);
  assert.equal(m.application[0].service.length, 1);
  // An existing notifee entry with another type is switched to microphone, keeping other tools:replace values.
  const other: any = { manifest: { $: {}, application: [{ service: [{ $: { "android:name": "app.notifee.core.ForegroundService", "android:foregroundServiceType": "shortService", "tools:replace": "android:exported" } }] }] } };
  plugin.applyCallForegroundService(other);
  const s2 = other.manifest.application[0].service[0].$;
  assert.equal(s2["android:foregroundServiceType"], "microphone");
  assert.equal(s2["tools:replace"], "android:exported,android:foregroundServiceType");
  // Registered in the app config (EAS prebuild uses it; android/ is not uploaded).
  assert.match(read("apps/mobile/app.config.js"), /"\.\/plugins\/withAndroidCallForegroundService",/);
  // The call code starts the service with the microphone type it declares.
  assert.match(read("apps/mobile/src/lib/push/kristoCallNotifications.ts"), /foregroundServiceTypes: \[AndroidForegroundServiceType\.FOREGROUND_SERVICE_TYPE_MICROPHONE\]/);
});
