import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import * as focus from "../apps/mobile/src/lib/photoFocus.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const requireMobile = createRequire(path.join(root, "apps/mobile/package.json"));
const decodeJpeg = requireMobile("jpeg-js/lib/decoder");
const { encode: encodeJpeg } = requireMobile("jpeg-js");

const W = 48;

/** Deterministic noise (busy content). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function image(h: number, fill: (x: number, y: number, r: () => number) => number): Uint8Array {
  const r = rng(7);
  const px = new Uint8Array(W * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const v = Math.max(0, Math.min(255, Math.round(fill(x, y, r))));
      const p = (y * W + x) * 4;
      px[p] = v;
      px[p + 1] = v;
      px[p + 2] = v;
      px[p + 3] = 255;
    }
  }
  return px;
}

const busy = (_x: number, _y: number, r: () => number) => 40 + r() * 170;

test("screenshot with a large blank top: band found, content start kept, photo moved up only by the band", () => {
  const h = 100;
  const px = image(h, (x, y, r) => (y < 30 ? 250 : busy(x, y, r)));
  const f = focus.analyzePhotoFocus(px, W, h)!;
  assert.ok(Math.abs(f.contentTop - 0.3) < 0.02, `contentTop ${f.contentTop}`);
  assert.equal(f.contentBottom, 1);
  assert.ok(f.confidence >= focus.PHOTO_FOCUS_MIN_CONFIDENCE);
  const box = focus.photoFocusPlacement({ ratio: 0.48, frameW: 381, frameH: 659, focus: f });
  const shown = -box.top / box.height;
  assert.ok(shown > 0.2 && shown <= f.contentTop + 0.001, `blank top trimmed (${shown}), never past the content start`);
});

test("screenshot with a large blank bottom: band found; top kept (no shift), bottom goes first", () => {
  const h = 100;
  const px = image(h, (x, y, r) => (y >= 62 ? 8 : busy(x, y, r)));
  const f = focus.analyzePhotoFocus(px, W, h)!;
  assert.equal(f.contentTop, 0);
  assert.ok(Math.abs(f.contentBottom - 0.62) < 0.02, `contentBottom ${f.contentBottom}`);
  const box = focus.photoFocusPlacement({ ratio: 0.48, frameW: 381, frameH: 659, focus: f });
  assert.equal(box.top, 0, "top of the content stays at the top of the frame");
  assert.ok(box.height * f.contentBottom >= 659 * 0.99 || box.width / 381 >= 1.24, "content fills the frame or max enlargement");
});

test("busy photo (e.g. a person against a busy background): upper-weighted focus, top protected", () => {
  const h = 100;
  const px = image(h, busy);
  const f = focus.analyzePhotoFocus(px, W, h)!;
  assert.ok(f.confidence >= focus.PHOTO_FOCUS_MIN_CONFIDENCE);
  assert.ok(f.focusY < 0.5, `upper weighting pulls focus up (${f.focusY})`);
  const box = focus.photoFocusPlacement({ ratio: 0.47, frameW: 381, frameH: 659, focus: f });
  assert.ok(-box.top <= Math.max(f.contentTop, f.detailTop) * box.height + 1, "never trims above the content / detail start");
});

test("low-detail photo: low confidence → the safe top-anchored default", () => {
  const h = 80;
  const px = image(h, (_x, _y, r) => 128 + (r() - 0.5) * 2);
  const f = focus.analyzePhotoFocus(px, W, h)!;
  assert.ok(f.confidence < focus.PHOTO_FOCUS_MIN_CONFIDENCE, `confidence ${f.confidence}`);
  const box = focus.photoFocusPlacement({ ratio: 0.6, frameW: 381, frameH: 659, focus: f });
  const safe = focus.photoFocusPlacement({ ratio: 0.6, frameW: 381, frameH: 659, focus: null });
  assert.deepEqual(box, safe);
  assert.equal(safe.top, 0);
});

test("landscape / square: fills the frame; sideways the detail stays in view (left subject)", () => {
  const h = 27;
  const px = image(h, (x, y, r) => (x < 16 ? busy(x, y, r) : 120));
  const f = focus.analyzePhotoFocus(px, W, h)!;
  assert.ok(f.focusX < 0.4, `focusX ${f.focusX}`);
  const box = focus.photoFocusPlacement({ ratio: 16 / 9, frameW: 381, frameH: 659, focus: f });
  const centred = focus.photoFocusPlacement({ ratio: 16 / 9, frameW: 381, frameH: 659, focus: null });
  assert.ok(box.left > centred.left, "moved towards the subject on the left");
  assert.ok(box.left <= 0 && box.left + box.width >= 381, "still covers the frame");
  const square = focus.photoFocusPlacement({ ratio: 1, frameW: 381, frameH: 659, focus: null });
  assert.ok(square.width >= 381 && square.height >= 659 && square.top === 0);
});

test("failure / decode failure / nothing analysed: safe default framing", () => {
  assert.equal(focus.analyzePhotoFocus(new Uint8Array(10), 48, 100), null);
  assert.throws(() => decodeJpeg(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), { useTArray: true }));
  const safe = focus.photoFocusPlacement({ ratio: 0.75, frameW: 381, frameH: 659, focus: null });
  assert.equal(safe.top, 0);
  assert.ok(Math.abs(safe.left - (381 - safe.width) / 2) <= 1, "centred sideways");
});

test("real decoder round trip on a tiny JPEG (as on the phone): typed arrays only, no Buffer", () => {
  const h = 60;
  const raw = image(h, (x, y, r) => (y < 15 ? 245 : busy(x, y, r)));
  const jpeg = encodeJpeg({ data: Buffer.from(raw), width: W, height: h }, 90).data as Buffer;
  const bytes = focus.base64ToBytes(jpeg.toString("base64"));
  const decoded = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 1 });
  assert.ok(decoded.data instanceof Uint8Array && !(decoded.data instanceof Buffer));
  const f = focus.analyzePhotoFocus(decoded.data, decoded.width, decoded.height)!;
  assert.ok(Math.abs(f.contentTop - 0.25) < 0.05, `contentTop ${f.contentTop}`);
});

test("guards: tiny copy only, cache cap, time limits, temp files deleted, no face / skin heuristics", () => {
  const analyzer = read("apps/mobile/src/lib/photoFocusAnalyzer.ts");
  assert.match(analyzer, /const TINY_WIDTH = 48;/);
  assert.match(analyzer, /resize: \{ width: TINY_WIDTH \}/);
  assert.match(analyzer, /const CACHE_MAX = 120;/);
  assert.match(analyzer, /while \(cache\.size > CACHE_MAX\)/);
  assert.match(analyzer, /ANALYSIS_TIMEOUT_MS/);
  assert.match(analyzer, /if \(Date\.now\(\) - started > JS_BUDGET_MS\) return null;/);
  assert.match(analyzer, /FileSystem\.deleteAsync\(path, \{ idempotent: true \}\)/);
  assert.match(analyzer, /useTArray: true/);
  const lib = read("apps/mobile/src/lib/photoFocus.ts");
  for (const src of [analyzer, lib]) assert.doesNotMatch(src, /skinTone|skin_tone|isSkin|faceDetect|detectFaces/i);
  const pkg = JSON.parse(read("apps/mobile/package.json"));
  assert.equal(pkg.dependencies["jpeg-js"], "0.4.4");
  assert.equal(pkg.dependencies["expo-face-detector"], undefined);
});

test("page: analyses only near the post in front, after a pause; never applies a new framing while zoomed", () => {
  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  assert.match(page, /analyse=\{nearActive && Math\.abs\(index - photoIndex\) <= 1\}/);
  assert.match(page, /const FOCUS_ANALYSE_DELAY_MS = 350;/);
  assert.match(page, /if \(!zoomed && !touched && analysed !== undefined\) setFocus\(analysed\);/);
  // Zoom is a separate layer: reset clears only the user transform; UI returns after the photo settles.
  assert.match(page, /scale\.value = withTiming\(1, \{ duration: ZOOM_SETTLE_MS \}, \(finished\) => \{[\s\S]*?scale\.value = 1;\s*tx\.value = 0;\s*ty\.value = 0;[\s\S]*?runOnJS\(onZoomChange\)\(false\);/);
  assert.match(page, /if \(!uiHidden\.value && Math\.abs\(next - 1\) > UI_HIDE_DELTA\)/);
  assert.match(page, /<Reanimated\.View style=\{\[s\.photoInner, inner\]\}[^>]*>\s*<Reanimated\.View style=\{\[StyleSheet\.absoluteFill, zoomStyle\]\}>/);
  const feed = read("apps/mobile/app/video-links/index.tsx");
  assert.match(feed, /nearActive=\{Math\.abs\(index - activeIndex\) <= 1\}/);
});

test("zoom state machine: always back to exactly 1× unless clearly zoomed in; no rest below 1×", () => {
  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  // Snap rules on release (onFinalize also runs when a pinch is cancelled; onEnd did not).
  assert.match(page, /\.onFinalize\(\(\) => \{\s*if \(!pinching\.value\) return;/);
  assert.doesNotMatch(page, /\.onEnd\(/);
  assert.match(page, /if \(s0 < ZOOM_SNAP_BACK_BELOW \|\| s0 < startScale\.value \* ZOOM_PINCH_BACK_SHARE\) settleToIdle\(\);/);
  assert.doesNotMatch(page, /TEMP_ZOOM_DIAG|KRISTO_ZOOM/);
  assert.doesNotMatch(page, /zoomMin|WHOLE_PHOTO_SNAP/, "no 'whole photo below 1×' rest state");
  // Pan never fights the settle animation.
  assert.match(page, /if \(!settling\.value && scale\.value > 1\.01\) manager\.activate\(\);/);
  assert.match(page, /if \(settling\.value \|\| pinching\.value\) return;/);
  // A pinch is never a tap / double-tap Like.
  assert.match(page, /multiTouchRef\.current = true;\s*lastTapRef\.current = null;/);
  // Swipes are locked while zoomed and released at idle.
  assert.match(page, /scrollEnabled=\{!zoomed\}/);
  const feed = read("apps/mobile/app/video-links/index.tsx");
  assert.match(feed, /scrollEnabled=\{!photoZooming\}/);
});
