import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import { bookmarkId, type BiblePosition } from "@/src/lib/bible/bibleNavigation";
import type { BibleLanguageCode } from "@/src/lib/bible/bibleApi";

/**
 * Kristo Bible — the reader's own state, kept on this phone: chosen language, where reading stopped
 * (continue reading) and saved verses. Phase 1: per device (account sync can come later).
 */

export type BibleBookmark = {
  id: string;
  translationId: string;
  abbreviation: string;
  book: string;
  bookName: string;
  chapter: number;
  verse: number;
  label: string;
  text: string;
  savedAt: number;
};

export type BibleLastRead = BiblePosition & { bookName: string; abbreviation: string; at: number };

type BibleState = {
  language: BibleLanguageCode;
  lastRead: BibleLastRead | null;
  bookmarks: BibleBookmark[];
};

const STATE_KEY = "kristo.bible.state.v1";
export const BOOKMARKS_MAX = 500;

let state: BibleState = { language: "en", lastRead: null, bookmarks: [] };
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  void AsyncStorage.setItem(STATE_KEY, JSON.stringify(state)).catch(() => {});
}

function set(next: Partial<BibleState>) {
  state = { ...state, ...next };
  emit();
  persist();
}

export async function loadBibleState() {
  if (loaded) return state;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BibleState>;
      state = {
        language: (saved.language as BibleLanguageCode) || "en",
        lastRead: saved.lastRead || null,
        bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks.slice(0, BOOKMARKS_MAX) : [],
      };
      emit();
    }
  } catch {}
  return state;
}

export function useBibleState(): BibleState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state
  );
}

export function setBibleLanguage(language: BibleLanguageCode) {
  if (state.language !== language) set({ language });
}

export function setBibleLastRead(lastRead: BibleLastRead) {
  const prev = state.lastRead;
  if (
    prev &&
    prev.translationId === lastRead.translationId &&
    prev.book === lastRead.book &&
    prev.chapter === lastRead.chapter &&
    prev.verse === lastRead.verse
  ) {
    return;
  }
  set({ lastRead });
}

export function isBibleBookmarked(translationId: string, book: string, chapter: number, verse: number) {
  const id = bookmarkId(translationId, book, chapter, verse);
  return state.bookmarks.some((b) => b.id === id);
}

/** Save or unsave a verse; returns true when it is now saved. */
export function toggleBibleBookmark(entry: Omit<BibleBookmark, "id" | "savedAt">): boolean {
  const id = bookmarkId(entry.translationId, entry.book, entry.chapter, entry.verse);
  if (state.bookmarks.some((b) => b.id === id)) {
    set({ bookmarks: state.bookmarks.filter((b) => b.id !== id) });
    return false;
  }
  set({ bookmarks: [{ ...entry, id, savedAt: Date.now() }, ...state.bookmarks].slice(0, BOOKMARKS_MAX) });
  return true;
}

export function removeBibleBookmark(id: string) {
  set({ bookmarks: state.bookmarks.filter((b) => b.id !== id) });
}

/** "Post as Testimony" finished: the reader shows a short confirmation when it is back in front. */
let testimonyPostedAt = 0;
export function noteBibleTestimonyPosted() {
  testimonyPostedAt = Date.now();
}
export function consumeBibleTestimonyPosted(): boolean {
  const posted = testimonyPostedAt > 0 && Date.now() - testimonyPostedAt < 60_000;
  testimonyPostedAt = 0;
  return posted;
}
