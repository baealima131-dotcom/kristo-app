/**
 * Kristo Bible — where to open (pure, no React Native).
 *
 * Switching language keeps the same book / chapter / verse. If the other translation numbers a
 * passage differently: a missing chapter → that book's last chapter; a missing book → the first book;
 * a missing verse → the top of the chapter (the reader scrolls to the verse only if it exists).
 */

export type BibleBookInfo = {
  book: string;
  name: string;
  longName?: string;
  abbreviation?: string;
  chapters: number;
  testament: "OT" | "NT";
};

export type BiblePosition = {
  translationId: string;
  book: string;
  chapter: number;
  /** 0 = top of the chapter. */
  verse: number;
};

export function resolvePositionInTranslation(
  position: Pick<BiblePosition, "book" | "chapter" | "verse">,
  targetTranslationId: string,
  targetBooks: ReadonlyArray<BibleBookInfo>
): BiblePosition | null {
  if (!targetBooks.length) return null;
  const book = targetBooks.find((b) => b.book === position.book);
  if (!book) return { translationId: targetTranslationId, book: targetBooks[0].book, chapter: 1, verse: 0 };
  const chapter = Math.min(Math.max(1, Math.floor(position.chapter) || 1), Math.max(1, book.chapters));
  const verse = chapter === position.chapter ? Math.max(0, Math.floor(position.verse) || 0) : 0;
  return { translationId: targetTranslationId, book: book.book, chapter, verse };
}

/** "John 3:16" / "John 3" (label may be a combined verse like "4-5"). */
export function formatBibleReference(bookName: string, chapter: number, verseLabel?: string | number | null): string {
  const v = verseLabel === undefined || verseLabel === null || verseLabel === "" || verseLabel === 0 ? "" : `:${verseLabel}`;
  return `${bookName} ${chapter}${v}`;
}

/** Text copied / shared for a verse: the words exactly as published, then the reference. */
export function formatVerseForSharing(args: {
  text: string;
  bookName: string;
  chapter: number;
  label: string;
  abbreviation: string;
}): string {
  return `“${args.text}”\n— ${formatBibleReference(args.bookName, args.chapter, args.label)} (${args.abbreviation})`;
}

export function bookmarkId(translationId: string, book: string, chapter: number, verse: number): string {
  return `${translationId}:${book}:${chapter}:${verse}`;
}

/** Keeps the newest N entries of a recency list (most recent first), unique by key. */
export function pushRecent<T>(list: ReadonlyArray<T>, item: T, keyOf: (x: T) => string, max: number): T[] {
  const key = keyOf(item);
  return [item, ...list.filter((x) => keyOf(x) !== key)].slice(0, Math.max(1, max));
}
