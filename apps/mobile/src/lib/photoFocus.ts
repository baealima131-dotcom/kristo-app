/**
 * Automatic framing for photo testimonies (pure math, no React Native): looks at a TINY copy of the
 * photo (about 48 px wide) and finds
 *  - blank bands at the top / bottom (screenshot margins, letterboxing): near-flat rows matching
 *    the edge colour;
 *  - where the detail is (contrast / edges), weighted towards the upper part of the photo.
 * No face or skin-colour detection (deliberately: skin-colour heuristics work poorly on darker skin).
 * The result only moves the photo inside its frame; the post and its photo are never changed.
 */

export type PhotoFocus = {
  /** First row of real content (0–1 of the photo height); 0 when there is no blank top band. */
  contentTop: number;
  /** Last row of real content (0–1); 1 when there is no blank bottom band. */
  contentBottom: number;
  /** Where the detail starts (0–1), at or below contentTop. */
  detailTop: number;
  /** Detail centre (0–1 of width / height), upper area weighted. */
  focusX: number;
  focusY: number;
  /** 0–1: how much detail there is to trust. Below PHOTO_FOCUS_MIN_CONFIDENCE → safe default framing. */
  confidence: number;
};

export type PhotoBox = { left: number; top: number; width: number; height: number };

export const PHOTO_FOCUS_MIN_CONFIDENCE = 0.35;
/** A blank band counts only when it is at least this share of the photo height. */
const MIN_BAND = 0.04;
/** Row is "blank": its brightness barely varies and matches the edge row. */
const BLANK_STD = 5;
const BLANK_EDGE_DIFF = 10;
/** Detail "starts" where this share of all detail lies above. */
const DETAIL_START_SHARE = 0.03;
/** Most the photo may be enlarged (beyond filling the frame) to drop blank bands. */
const MAX_BAND_ZOOM = 1.25;

function luminance(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i += 1, p += 4) {
    lum[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return lum;
}

/** Analyse an RGBA pixel buffer (row major, 4 bytes per pixel) of a tiny copy of the photo. */
export function analyzePhotoFocus(rgba: ArrayLike<number>, w: number, h: number): PhotoFocus | null {
  if (!(w >= 4 && h >= 4) || rgba.length < w * h * 4) return null;
  const lum = luminance(rgba, w, h);

  const rowMean = new Float32Array(h);
  const rowStd = new Float32Array(h);
  for (let y = 0; y < h; y += 1) {
    let sum = 0;
    for (let x = 0; x < w; x += 1) sum += lum[y * w + x];
    const mean = sum / w;
    let v = 0;
    for (let x = 0; x < w; x += 1) {
      const d = lum[y * w + x] - mean;
      v += d * d;
    }
    rowMean[y] = mean;
    rowStd[y] = Math.sqrt(v / w);
  }

  const blankRun = (from: number, step: 1 | -1) => {
    const edge = rowMean[from];
    let y = from;
    while (y >= 0 && y < h && rowStd[y] < BLANK_STD && Math.abs(rowMean[y] - edge) < BLANK_EDGE_DIFF) y += step;
    return Math.abs(y - from);
  };
  const topRun = blankRun(0, 1);
  const bottomRun = blankRun(h - 1, -1);
  let top = topRun / h >= MIN_BAND ? topRun : 0;
  let bottom = bottomRun / h >= MIN_BAND ? h - bottomRun : h;
  if (bottom - top < h * 0.1) {
    // Almost everything looks blank: nothing reliable to frame.
    top = 0;
    bottom = h;
  }

  // Detail map (simple gradient) inside the content rows.
  const rowEnergy = new Float64Array(h);
  const colEnergy = new Float64Array(w);
  let total = 0;
  let count = 0;
  for (let y = top; y < bottom - 1; y += 1) {
    for (let x = 0; x < w - 1; x += 1) {
      const i = y * w + x;
      const g = Math.abs(lum[i + 1] - lum[i]) + Math.abs(lum[i + w] - lum[i]);
      rowEnergy[y] += g;
      colEnergy[x] += g;
      total += g;
      count += 1;
    }
  }
  const meanGrad = count ? total / count : 0;
  const confidence = Math.max(0, Math.min(1, (meanGrad - 3) / 7));

  let detailTopRow = top;
  if (total > 0) {
    let acc = 0;
    for (let y = top; y < bottom; y += 1) {
      acc += rowEnergy[y];
      if (acc >= total * DETAIL_START_SHARE) {
        detailTopRow = y;
        break;
      }
    }
  }

  // Detail centre, upper area weighted (heads / titles are usually in the upper part).
  const span = Math.max(1, bottom - top);
  let wy = 0;
  let wsum = 0;
  for (let y = top; y < bottom; y += 1) {
    const prior = 1.3 - 0.6 * ((y - top) / span);
    const e = rowEnergy[y] * prior;
    wy += (y + 0.5) * e;
    wsum += e;
  }
  let wx = 0;
  let csum = 0;
  for (let x = 0; x < w; x += 1) {
    wx += (x + 0.5) * colEnergy[x];
    csum += colEnergy[x];
  }

  return {
    contentTop: top / h,
    contentBottom: bottom / h,
    detailTop: detailTopRow / h,
    focusX: csum > 0 ? wx / csum / w : 0.5,
    focusY: wsum > 0 ? wy / wsum / h : 0.5,
    confidence,
  };
}

/**
 * Where the photo goes inside its frame. Always fills the frame (cover).
 * - No focus / low confidence / failed analysis: the safe default — anchored to the top, centred
 *   sideways (exactly the framing used before automatic framing).
 * - Confident focus: blank bands above the content (and empty rows above the detail) are trimmed
 *   first, never anything below that start, so the top of the real content stays; the bottom goes
 *   first. Sideways, the detail centre is kept in view. A photo with large blank bands may be
 *   enlarged a little (at most MAX_BAND_ZOOM) so the content fills more of the frame.
 */
export function photoFocusPlacement(args: {
  ratio: number;
  frameW: number;
  frameH: number;
  focus: PhotoFocus | null | undefined;
}): PhotoBox {
  const { ratio, frameW, frameH, focus } = args;
  let dispW = Math.max(frameW, frameH * ratio);
  let dispH = dispW / ratio;
  const confident = Boolean(focus) && (focus as PhotoFocus).confidence >= PHOTO_FOCUS_MIN_CONFIDENCE;
  if (!confident) {
    return { left: Math.round((frameW - dispW) / 2), top: 0, width: Math.round(dispW), height: Math.round(dispH) };
  }
  const f = focus as PhotoFocus;
  const contentShare = Math.max(0.1, f.contentBottom - f.contentTop);
  if (contentShare < 0.92 && contentShare * dispH < frameH) {
    const k = Math.min(MAX_BAND_ZOOM, frameH / (contentShare * dispH));
    dispW *= k;
    dispH *= k;
  }
  const overX = dispW - frameW;
  const overY = dispH - frameH;
  // Vertical: drop what is above the start of the content / detail, never more.
  const anchor = Math.max(f.contentTop, f.detailTop - 0.02, 0);
  const shiftY = Math.max(0, Math.min(overY, anchor * dispH));
  // Sideways: keep the detail centre in view.
  const left = Math.max(-overX, Math.min(0, frameW / 2 - f.focusX * dispW));
  return { left: Math.round(left) + 0, top: Math.round(-shiftY) + 0, width: Math.round(dispW), height: Math.round(dispH) };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i += 1) t[B64.charCodeAt(i)] = i;
  t["-".charCodeAt(0)] = 62;
  t["_".charCodeAt(0)] = 63;
  return t;
})();

/** Base64 (as returned by the image manipulator) to bytes; tolerant of whitespace and padding. */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = String(base64 || "").replace(/^data:[^,]*,/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let n = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const v = B64_LOOKUP[clean.charCodeAt(i) & 255];
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n] = (buffer >> bits) & 255;
      n += 1;
    }
  }
  return out.subarray(0, n);
}
