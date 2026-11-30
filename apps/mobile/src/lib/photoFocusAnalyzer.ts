import * as FileSystem from "expo-file-system/legacy";
import { SaveFormat, manipulateAsync } from "expo-image-manipulator";
// Decoder only (pure JS, no native code). Typed arrays only: no Buffer needed on the phone.
const decodeJpeg: (data: Uint8Array, opts: Record<string, unknown>) => { width: number; height: number; data: Uint8Array } = require("jpeg-js/lib/decoder");

import { analyzePhotoFocus, base64ToBytes, type PhotoFocus } from "@/src/lib/photoFocus";

/**
 * On-device analysis for automatic photo framing. Per photo, once: download it to the app cache
 * (the image manipulator only reads local files), make a 48 px wide copy, decode that copy in JS,
 * analyse it, delete both temporary files. The result is cached per photo address.
 * Any failure, or taking longer than ANALYSIS_TIMEOUT_MS, gives null = the safe default framing.
 */

const TINY_WIDTH = 48;
/** Whole analysis (download included); beyond it the safe default framing is used for that photo. */
const ANALYSIS_TIMEOUT_MS = 1200;
/** The JS part alone (decode + analysis of the tiny copy); beyond it the result is discarded. */
const JS_BUDGET_MS = 40;
const CACHE_MAX = 120;

const cache = new Map<string, PhotoFocus | null>();
const inflight = new Map<string, Promise<PhotoFocus | null>>();

function remember(uri: string, value: PhotoFocus | null) {
  if (cache.has(uri)) cache.delete(uri);
  cache.set(uri, value);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** undefined = not analysed yet; null = analysed, use the safe default framing. */
export function peekPhotoFocus(uri: string): PhotoFocus | null | undefined {
  return cache.has(uri) ? (cache.get(uri) as PhotoFocus | null) : undefined;
}

function hashName(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

async function analyse(uri: string): Promise<PhotoFocus | null> {
  const temp: string[] = [];
  try {
    let source = uri;
    if (/^https?:\/\//i.test(uri)) {
      const dir = `${FileSystem.cacheDirectory}photo-focus/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const dest = `${dir}${hashName(uri)}-${Date.now()}`;
      const res = await FileSystem.downloadAsync(uri, dest);
      temp.push(dest);
      if (res.status < 200 || res.status >= 300) return null;
      source = res.uri;
    }
    const tiny = await manipulateAsync(source, [{ resize: { width: TINY_WIDTH } }], {
      base64: true,
      compress: 0.9,
      format: SaveFormat.JPEG,
    });
    if (tiny.uri) temp.push(tiny.uri);
    if (!tiny.base64) return null;

    const started = Date.now();
    const decoded = decodeJpeg(base64ToBytes(tiny.base64), {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 1,
      maxMemoryUsageInMB: 16,
    });
    const focus = analyzePhotoFocus(decoded.data, decoded.width, decoded.height);
    if (Date.now() - started > JS_BUDGET_MS) return null;
    return focus;
  } catch {
    return null;
  } finally {
    for (const path of temp) void FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
  }
}

/** Analyse a photo once (cached, shared while in flight); null on failure / timeout. */
export function analyzePhotoFocusFor(uri: string): Promise<PhotoFocus | null> {
  const known = peekPhotoFocus(uri);
  if (known !== undefined) return Promise.resolve(known);
  const running = inflight.get(uri);
  if (running) return running;
  const job = Promise.race<PhotoFocus | null>([
    analyse(uri),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ANALYSIS_TIMEOUT_MS)),
  ]).then((value) => {
    remember(uri, value);
    inflight.delete(uri);
    return value;
  });
  inflight.set(uri, job);
  return job;
}

/**
 * Average brightness (0–1) of a photo on the phone (file:// URI), from a 24 px wide copy. Used to make
 * the Bible card's overlay stronger for brighter background photos. null if it cannot be measured.
 */
export async function measureImageBrightness(localUri: string): Promise<number | null> {
  let tinyUri = "";
  try {
    const tiny = await manipulateAsync(localUri, [{ resize: { width: 24 } }], { base64: true, compress: 0.8, format: SaveFormat.JPEG });
    tinyUri = tiny.uri || "";
    if (!tiny.base64) return null;
    const decoded = decodeJpeg(base64ToBytes(tiny.base64), { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 8 });
    const d = decoded.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const pixels = d.length / 4;
    return pixels ? sum / pixels / 255 : null;
  } catch {
    return null;
  } finally {
    if (tinyUri) void FileSystem.deleteAsync(tinyUri, { idempotent: true }).catch(() => {});
  }
}
