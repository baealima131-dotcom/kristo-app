import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guardAuth } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import { BIBLE_BOOK_CODES, findBibleTranslation, isBibleBookCode } from "@/app/api/_lib/bible/bibleCatalog";
import { getBibleChapter, listBibleBooks, listImportedTranslations } from "@/app/api/_lib/bible/bibleDb";
import { bibleError, bibleJson, bookView } from "@/app/api/_lib/bible/bibleResponses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/bible/[translation]/[book]/[chapter] — one chapter: its verses (with section headings),
 * the book, the previous / next chapter (across books) and the translation's attribution.
 * Only approved, imported translations; anything else is 404.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ translation: string; book: string; chapter: string }> }
) {
  const auth = await guardAuth(req);
  if (auth instanceof NextResponse) return auth;
  const limit = await rateLimit(req, { name: "bible-chapter", limit: 240, windowMs: 60_000, key: `bible-chapter:${auth.viewer.userId}` });
  if (!limit.allowed) return bibleError(429, "Too many requests", "RATE_LIMITED");

  const params = await ctx.params;
  const translation = findBibleTranslation(params.translation);
  const book = String(params.book || "").toUpperCase();
  const chapter = Number(params.chapter);
  if (!translation || translation.status !== "approved") return bibleError(404, "Translation not available", "TRANSLATION_NOT_FOUND");
  if (!isBibleBookCode(book)) return bibleError(404, "Book not found", "BOOK_NOT_FOUND");
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > 200) return bibleError(404, "Chapter not found", "CHAPTER_NOT_FOUND");

  try {
    const imported = await listImportedTranslations();
    if (!imported.some((row) => row.id === translation.id)) return bibleError(404, "Translation not available", "TRANSLATION_NOT_FOUND");
    const books = await listBibleBooks([translation.id]);
    const index = books.findIndex((row) => row.book === book);
    const bookRow = books[index];
    if (!bookRow) return bibleError(404, "Book not found", "BOOK_NOT_FOUND");
    if (chapter > Number(bookRow.chapters)) return bibleError(404, "Chapter not found", "CHAPTER_NOT_FOUND");

    const verses = await getBibleChapter(translation.id, book, chapter);
    const prev =
      chapter > 1
        ? { book, chapter: chapter - 1 }
        : index > 0
          ? { book: books[index - 1].book, chapter: Number(books[index - 1].chapters) }
          : null;
    const next =
      chapter < Number(bookRow.chapters)
        ? { book, chapter: chapter + 1 }
        : index < books.length - 1 && BIBLE_BOOK_CODES.includes(books[index + 1].book)
          ? { book: books[index + 1].book, chapter: 1 }
          : null;

    return bibleJson(
      {
        ok: true,
        translation: { id: translation.id, abbreviation: translation.abbreviation, name: translation.name, attribution: translation.attribution },
        book: bookView(bookRow),
        chapter,
        verses: verses.map((v) => ({ verse: Number(v.verse), label: v.label, text: v.text, heading: v.heading || null })),
        prev,
        next,
      },
      { cacheSeconds: 3600 }
    );
  } catch (error) {
    console.error("KRISTO_BIBLE_CHAPTER_FAILED", { error: String((error as Error)?.message || error) });
    return bibleError(503, "Bible is not available right now.", "BIBLE_UNAVAILABLE");
  }
}
