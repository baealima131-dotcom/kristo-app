import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiGet } from "@/src/lib/kristoApi";
import { getKristoHeaders } from "@/src/lib/kristoHeaders";
import { pushRecent, type BibleBookInfo } from "@/src/lib/bible/bibleNavigation";

/**
 * Kristo Bible API client. Texts come from our own backend (openly licensed translations hosted by
 * Kristo); there is no third-party key in the app.
 * Caching: the language list is kept on the phone (opens without network); recently read chapters
 * are kept in memory and on the phone (most recent CHAPTER_CACHE_MAX), so going back is instant.
 */

export type BibleLanguageCode = "sw" | "rn" | "fr" | "en" | "es";

export type BibleTranslationInfo = {
  id: string;
  abbreviation: string;
  name: string;
  available: boolean;
  license: string | null;
  licenseUrl: string | null;
  copyright: string | null;
  attribution: string | null;
  verseCount: number;
  books: BibleBookInfo[];
};

export type BibleLanguageInfo = {
  code: BibleLanguageCode;
  label: string;
  name: string;
  translation: BibleTranslationInfo | null;
};

export type BibleVerse = { verse: number; label: string; text: string; heading: string | null };

export type BibleChapter = {
  translation: { id: string; abbreviation: string; name: string; attribution: string };
  book: BibleBookInfo;
  chapter: number;
  verses: BibleVerse[];
  prev: { book: string; chapter: number } | null;
  next: { book: string; chapter: number } | null;
};

export type BibleSearchResult = { book: string; bookName: string; chapter: number; verse: number; label: string; text: string };

const LANGUAGES_KEY = "kristo.bible.languages.v1";
const CHAPTER_KEY_PREFIX = "kristo.bible.chapter.v1:";
const CHAPTER_INDEX_KEY = "kristo.bible.chapterIndex.v1";
export const CHAPTER_CACHE_MAX = 40;

let languagesMemory: BibleLanguageInfo[] | null = null;
const chapterMemory = new Map<string, BibleChapter>();

function headers() {
  return { headers: getKristoHeaders() as any };
}

export function chapterCacheKey(translationId: string, book: string, chapter: number) {
  return `${translationId}:${book}:${chapter}`;
}

/** Last known language list (memory, then phone), for an instant first paint. */
export async function peekBibleLanguages(): Promise<BibleLanguageInfo[] | null> {
  if (languagesMemory) return languagesMemory;
  try {
    const raw = await AsyncStorage.getItem(LANGUAGES_KEY);
    if (raw) languagesMemory = JSON.parse(raw);
  } catch {}
  return languagesMemory;
}

export async function fetchBibleLanguages(): Promise<BibleLanguageInfo[]> {
  const res: any = await apiGet("/api/bible/translations", headers());
  if (!res?.ok || !Array.isArray(res.languages)) {
    const cached = await peekBibleLanguages();
    if (cached) return cached;
    throw new Error(String(res?.error || "Bible is not available right now."));
  }
  languagesMemory = res.languages as BibleLanguageInfo[];
  void AsyncStorage.setItem(LANGUAGES_KEY, JSON.stringify(languagesMemory)).catch(() => {});
  return languagesMemory;
}

async function rememberChapter(key: string, data: BibleChapter) {
  chapterMemory.set(key, data);
  while (chapterMemory.size > CHAPTER_CACHE_MAX) {
    const oldest = chapterMemory.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    chapterMemory.delete(oldest);
  }
  try {
    const index: string[] = JSON.parse((await AsyncStorage.getItem(CHAPTER_INDEX_KEY)) || "[]");
    const next = pushRecent(index, key, (k) => k, CHAPTER_CACHE_MAX);
    const dropped = index.filter((k) => !next.includes(k));
    await AsyncStorage.setItem(CHAPTER_KEY_PREFIX + key, JSON.stringify(data));
    await AsyncStorage.setItem(CHAPTER_INDEX_KEY, JSON.stringify(next));
    if (dropped.length) await AsyncStorage.multiRemove(dropped.map((k) => CHAPTER_KEY_PREFIX + k));
  } catch {}
}

/** A chapter already on the phone (memory or storage), or null. */
export async function peekBibleChapter(translationId: string, book: string, chapter: number): Promise<BibleChapter | null> {
  const key = chapterCacheKey(translationId, book, chapter);
  const mem = chapterMemory.get(key);
  if (mem) return mem;
  try {
    const raw = await AsyncStorage.getItem(CHAPTER_KEY_PREFIX + key);
    if (raw) {
      const data = JSON.parse(raw) as BibleChapter;
      chapterMemory.set(key, data);
      return data;
    }
  } catch {}
  return null;
}

export async function fetchBibleChapter(translationId: string, book: string, chapter: number): Promise<BibleChapter> {
  const key = chapterCacheKey(translationId, book, chapter);
  const cached = await peekBibleChapter(translationId, book, chapter);
  if (cached) {
    // Recently read: keep it at the front of the recent list.
    void rememberChapter(key, cached);
    return cached;
  }
  const res: any = await apiGet(
    `/api/bible/${encodeURIComponent(translationId)}/${encodeURIComponent(book)}/${chapter}`,
    headers()
  );
  if (!res?.ok || !Array.isArray(res.verses)) throw new Error(String(res?.error || "This chapter could not be loaded."));
  const data = res as BibleChapter;
  await rememberChapter(key, data);
  return data;
}

export async function searchBible(translationId: string, query: string): Promise<{ total: number; results: BibleSearchResult[] }> {
  const q = query.trim();
  const res: any = await apiGet(
    `/api/bible/search?t=${encodeURIComponent(translationId)}&q=${encodeURIComponent(q)}`,
    headers()
  );
  if (!res?.ok) throw new Error(String(res?.error || "Search is not available right now."));
  return { total: Number(res.total || 0), results: Array.isArray(res.results) ? res.results : [] };
}

export type BibleTestimonyLimit = { used: number; limit: number; remaining: number; resetsAt: string; message: string | null };

/** Today's Bible testimony count (UTC day). The limit itself is enforced by the server when posting. */
export async function fetchBibleTestimonyLimit(): Promise<BibleTestimonyLimit | null> {
  const res: any = await apiGet("/api/bible/testimony-limit", headers());
  if (!res?.ok) return null;
  return {
    used: Number(res.used || 0),
    limit: Number(res.limit || 10),
    remaining: Number(res.remaining || 0),
    resetsAt: String(res.resetsAt || ""),
    message: res.message ? String(res.message) : null,
  };
}
