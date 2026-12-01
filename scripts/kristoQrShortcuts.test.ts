import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import * as qr from "../apps/mobile/src/lib/kristoQr.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// ---------------------------------------------------------------- QR payload (v1)

test("QR v1: church and user QR texts carry only the public ID in the exact Kristo format", () => {
  assert.equal(qr.buildKristoQrUrl("church", "ch7-2c0adb"), "https://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB");
  assert.equal(qr.buildKristoQrUrl("user", " KR7-58644CB "), "https://kristo-app.vercel.app/qr/v1/u/KR7-58644CB");
  // Not a public ID → no QR at all.
  for (const bad of ["", "u_2c93f5c95ab561a1f23da440", "peer@kristo.local", "+255700000000", "KR7-58644CB", "CH7-2C0ADB?token=x"]) {
    assert.equal(qr.buildKristoQrUrl("church", bad), null, `church ${bad}`);
  }
  for (const bad of ["", "u_2c93f5c95ab561a1f23da440", "peer@kristo.local", "CH7-2C0ADB", "KR7-1"]) {
    assert.equal(qr.buildKristoQrUrl("user", bad), null, `user ${bad}`);
  }
});

test("QR v1: no secret can be inside a Kristo QR (only host, version, type and an ID pattern)", () => {
  for (const [kind, id] of [["church", "CH7-2C0ADB"], ["user", "KR7-88448O1"]] as const) {
    const url = qr.buildKristoQrUrl(kind, id)!;
    assert.ok(url.length <= qr.KRISTO_QR_MAX_LENGTH);
    assert.doesNotMatch(url, /[?#@&=]|token|session|password|email|phone/i);
    assert.match(url, /^https:\/\/kristo-app\.vercel\.app\/qr\/v1\/[cu]\/[A-Z0-9-]+$/);
  }
});

test("QR v1: the parser accepts only the exact Kristo host / path / version / type / ID", () => {
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB"), { ok: true, kind: "church", id: "CH7-2C0ADB", version: 1 });
  assert.deepEqual(qr.parseKristoQr(" https://kristo-app.vercel.app/qr/v1/u/kr7-58644cb/ "), { ok: true, kind: "user", id: "KR7-58644CB", version: 1 });

  const rejected = [
    "",
    "hello",
    "CH7-2C0ADB",
    "http://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB", // not https
    "https://kristo-app.vercel.app.evil.com/qr/v1/c/CH7-2C0ADB", // look-alike host
    "https://evil.com/kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB",
    "https://user@kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB",
    "https://KRISTO-APP.vercel.app/qr/v1/c/CH7-2C0ADB",
    "https://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB?next=https://evil.com",
    "https://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB#x",
    "https://kristo-app.vercel.app/qr/v1/x/CH7-2C0ADB", // unknown type
    "https://kristo-app.vercel.app/qr/v1/c/../../post/1",
    "https://kristo-app.vercel.app/post/123",
    "javascript:alert(1)",
    "mobile://church-overview/CH7-2C0ADB",
    "https://kristo-app.vercel.app/qr/v1/c/" + "A".repeat(200),
  ];
  for (const raw of rejected) {
    const result = qr.parseKristoQr(raw);
    assert.equal(result.ok, false, raw);
  }
  assert.deepEqual(qr.parseKristoQr(null), { ok: false, reason: "not_kristo" });
  assert.deepEqual(qr.parseKristoQr(42), { ok: false, reason: "not_kristo" });
});

test("QR v1: malformed IDs and other versions are rejected with a clear reason", () => {
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/c/KR7-58644CB"), { ok: false, reason: "invalid_id" });
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/u/CH7-2C0ADB"), { ok: false, reason: "invalid_id" });
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/u/U-2C93F5C95AB5"), { ok: false, reason: "invalid_id" });
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/u/u_2c93f5c95ab5"), { ok: false, reason: "not_kristo" });
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v2/c/CH7-2C0ADB"), { ok: false, reason: "unsupported_version" });
  assert.deepEqual(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v0/c/CH7-2C0ADB"), { ok: false, reason: "unsupported_version" });
});

test("QR scan messages: invalid / wrong-kind QR give a clear message, valid of the right kind none", () => {
  const church = qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/c/CH7-2C0ADB");
  const user = qr.parseKristoQr("https://kristo-app.vercel.app/qr/v1/u/KR7-58644CB");
  assert.equal(qr.kristoQrScanError(church, "church"), null);
  assert.equal(qr.kristoQrScanError(user, "user"), null);
  assert.match(String(qr.kristoQrScanError(user, "church")), /user QR/);
  assert.match(String(qr.kristoQrScanError(church, "user")), /church QR/);
  assert.equal(qr.kristoQrScanError(qr.parseKristoQr("https://evil.com"), "church"), "This is not a Kristo church QR.");
  assert.equal(qr.kristoQrScanError(qr.parseKristoQr("nope"), "user"), "This is not a Kristo user QR.");
  assert.match(String(qr.kristoQrScanError(qr.parseKristoQr("https://kristo-app.vercel.app/qr/v9/u/KR7-58644CB"), "user")), /newer version/);
  // The message never repeats the scanned text.
  assert.doesNotMatch(String(qr.kristoQrScanError(qr.parseKristoQr("https://evil.com/x"), "user")), /evil/);
});

test("QR renderer: the pure-JS encoder (no native module) encodes a Kristo QR", () => {
  const requireMobile = createRequire(path.join(root, "apps/mobile/package.json"));
  const qrcode = requireMobile("qrcode-generator");
  const code = qrcode(0, "M");
  code.addData(qr.buildKristoQrUrl("user", "KR7-58644CB")!);
  code.make();
  const count = code.getModuleCount();
  assert.ok(count >= 21 && count <= 41, `module count ${count}`);
  // Finder pattern corner is dark.
  assert.equal(code.isDark(0, 0), true);
  const pkg = JSON.parse(read("apps/mobile/node_modules/qrcode-generator/package.json"));
  assert.equal(pkg.version, "2.0.4");
  assert.equal(pkg.scripts?.install ?? pkg.scripts?.postinstall ?? pkg.scripts?.preinstall, undefined);
  assert.equal(JSON.parse(read("apps/mobile/package.json")).dependencies["qrcode-generator"], "2.0.4");
  const renderer = read("apps/mobile/src/components/qr/QrCodeView.tsx");
  assert.doesNotMatch(renderer, /react-native-svg|requireNativeComponent/);
});

// ---------------------------------------------------------------- Tabs: long-press priority

test("Tabs: Church long-press keeps LIVE first, QR otherwise, nothing in Messages mode; tap unchanged", () => {
  const src = read("apps/mobile/app/(tabs)/_layout.tsx");
  const church = src.slice(src.indexOf('name="church"'), src.indexOf('name="profile"'));
  assert.match(church, /churchIsLive\s*\?\s*\(\) => \{[\s\S]*?openChurchLiveAsViewer\("longPress", gestureAt\);[\s\S]*?\}\s*:\s*!isMessagesMode\s*\?\s*\(\) => openQrShortcut\("church"\)\s*:\s*undefined/);
  assert.match(church, /delayLongPress=\{\s*churchIsLive \|\| !isMessagesMode \? LIVE_RING_LONG_PRESS_MS : undefined\s*\}/);
  // Normal tap still goes to the church overview.
  assert.match(church, /onPress=\{async \(\) => \{[\s\S]*router\.replace\("\/\(tabs\)\/church\/overview" as any\);/);
});

test("Tabs: Me long-press keeps the schedule ring first, QR otherwise; tap unchanged; Home untouched", () => {
  const src = read("apps/mobile/app/(tabs)/_layout.tsx");
  assert.match(src, /onLongPress=\{\s*personalScheduleTabAlert \? openPersonalScheduleAlert : \(\) => openQrShortcut\("user"\)\s*\}/);
  assert.match(src, /onPress=\{\(\) => router\.replace\("\/\(tabs\)\/profile" as any\)\}/);
  // The Me tab button exists only outside Messages mode, and the sheet is off in Messages mode.
  assert.match(src, /tabBarButton: isMessagesMode\s*\? undefined/);
  assert.match(src, /<QrShortcuts\s+kind=\{isMessagesMode \? null : qrShortcut\}/);
  // Home keeps its TikTok long-press.
  assert.match(src, /onLongPress=\{openTikTokLinkFeedFromHome\}/);
  assert.equal((src.match(/openQrShortcut\(/g) || []).length, 2);
});

// ---------------------------------------------------------------- Sheet / scanner

test("Church sheet: My Church QR only with a church; Scan Church QR always", () => {
  const src = read("apps/mobile/src/components/qr/QrShortcuts.tsx");
  assert.match(src, /const showMine = kind === "user" \|\| hasChurch;/);
  assert.match(src, /\{showMine \? \(\s*<SheetOption/);
  assert.match(src, /label=\{kind === "church" \? "Scan Church QR" : "Scan User QR"\}/);
});

test("Scanner: validates, asks the backend, then navigates; never opens a scanned URL", () => {
  const src = read("apps/mobile/src/components/qr/QrShortcuts.tsx");
  assert.doesNotMatch(src, /Linking\.openURL|WebBrowser|openBrowserAsync/);
  assert.match(src, /barcodeTypes: \["qr"\]/);
  const handler = src.slice(src.indexOf("const onScanned"), src.indexOf("// Frame geometry"));
  assert.ok(handler.length > 500);
  const order = ["parseKristoQr(result?.data)", "kristoQrScanError(parsed, expected)", "lookupKristoQrChurch(parsed.id)", 'pathname: "/church-overview/[churchId]"', "lookupKristoQrUser(parsed.id)", 'pathname: "/member-more-about/[userId]"'];
  let at = -1;
  for (const step of order) {
    const next = handler.indexOf(step);
    assert.ok(next > at, `${step} in order`);
    at = next;
  }
  // A failed lookup shows a message and does not navigate.
  assert.match(handler, /if \(!church\) \{\s*rejectAndRetry\("This church could not be found\.", "Church not found", "notFound"\);\s*return;/);
  // Unknown and blocked users are one and the same result (null) → one message, no difference shown.
  assert.match(handler, /if \(!user\) \{\s*rejectAndRetry\("This Kristo user could not be found\.", "User not found", "notFound"\);\s*return;/);
  // Navigation only after a valid lookup (short success check first).
  assert.ok(handler.indexOf("await celebrate()") > handler.indexOf("lookupKristoQrChurch(parsed.id)"));
  // In-app feedback, no plain alerts.
  assert.doesNotMatch(src, /Alert\.alert/);
  assert.doesNotMatch(read("apps/mobile/app/member-more-about/[userId].tsx"), /Alert\.alert/);
  // One scan at a time; close / cancel everywhere; permission flow with Settings when denied.
  assert.match(src, /if \(busyRef\.current\) return;/);
  assert.match(src, /onRequestClose=\{onClose\}/);
  assert.match(src, /accessibilityLabel="Close scanner"/);
  assert.match(src, /Linking\.openSettings\(\)/);
  // Asked automatically only once per open (no re-prompt loop after "Don't allow").
  assert.match(src, /if \(!permission \|\| permission\.granted \|\| !permission\.canAskAgain \|\| askedRef\.current\) return;\s*askedRef\.current = true;\s*void requestPermission\(\);/);
});

test("Lookups: church must match exactly; user lookup goes to the signed-in endpoint", () => {
  const src = read("apps/mobile/src/lib/kristoQrApi.ts");
  assert.match(src, /if \(!foundId \|\| foundId !== churchId\) return null;/);
  assert.match(src, /\/api\/users\/by-kristo-id\?id=\$\{encodeURIComponent\(kristoId\)\}/);
  assert.match(src, /headers: getKristoHeaders\(\)/);
});

// ---------------------------------------------------------------- Backend endpoint

test("GET /api/users/by-kristo-id: signed-in only, minimum fields, blocked = not found", () => {
  const src = read("app/api/users/by-kristo-id/route.ts");
  assert.match(src, /await resolveVerifiedUserId\(req\)/);
  assert.match(src, /data: \{ userId: targetUserId, displayName, avatarUrl, kristoId, isSelf \}/);
  assert.doesNotMatch(src.slice(src.indexOf("export async function GET")), /email|phone|churchId|sessionToken/);
  assert.match(src, /if \(!isSelf && \(await isBlockedEitherWay\(viewerUserId, targetUserId\)\)\) return notFound\(\);/);
  assert.match(src, /if \(accountKristoId !== kristoId && profileKristoId !== kristoId\) return notFound\(\);/);
  // Both directions, feed blocks and blocked conversations.
  assert.match(src, /viewerBlocks\.includes\(targetUserId\) \|\| targetBlocks\.includes\(viewerUserId\)/);
  assert.match(src, /blockedBy\?\.\[viewerUserId\] === true \|\| blockedBy\?\.\[targetUserId\] === true/);
  assert.match(src, /"Cache-Control": "no-store"/);
});

// ---------------------------------------------------------------- Profile → Message

test("Profile from a QR: Message reuses the DM thread API (no duplicate), hidden for yourself", () => {
  const src = read("apps/mobile/app/member-more-about/[userId].tsx");
  assert.match(src, /const fromQr = text\(params\.source\) === "qr";/);
  assert.match(src, /\{fromQr && userId && userId !== text\(getSessionSync\(\)\?\.userId\) \? \(/);
  assert.match(src, /await openDirectMessageThread\(\{ targetUserId: userId \}\)/);
  assert.match(src, /pathname: "\/\(tabs\)\/profile\/messages\/\[id\]"/);
  // The server builds one room id per pair of people, so an existing thread is reopened.
  const dm = read("app/api/_lib/directMessages.ts");
  assert.match(dm, /const roomId = buildDirectRoomId\(viewerUserId, targetUserId\);[\s\S]{0,200}const existing = findThreadEntryByRoomId\(store, roomId\);/);
});
