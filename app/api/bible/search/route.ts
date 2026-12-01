import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guardAuth } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import { findBibleTranslation } from "@/app/api/_lib/bible/bibleCatalog";
import { listBibleBooks, listImportedTranslations, searchBibleVerses } from "@/app/api/_lib/bible/bibleDb";
import { BIBLE_SEARCH_LIMIT, normalizeBibleQuery } from "@/app/api/_lib/bible/bibleSearch";
import { bibleError, bibleJson } from "@/app/api/_lib/bible/bibleResponses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/bible/search?t=<translation>&q=<words> — case- and accent-insensitive phrase search in one
 * translation; up to 50 verses in canonical order, plus the total number of matches.
 */
export async function GET(req: NextRequest) {
  const auth = await guardAuth(req);
  if (auth instanceof NextResponse) return auth;
  const limit = await rateLimit(req, { name: "bible-search", limit: 60, windowMs: 60_000, key: `bible-search:${auth.viewer.userId}` });
  if (!limit.allowed) return bibleError(429, "Too many searches. Try again in a moment.", "RATE_LIMITED");

  const url = new URL(req.url);
  const translation = findBibleTranslation(url.searchParams.get("t"));
  if (!translation || translation.status !== "approved") return bibleError(404, "Translation not available", "TRANSLATION_NOT_FOUND");
  const query = normalizeBibleQuery(url.searchParams.get("q"));
  if (!query) return bibleError(400, "Type at least 2 letters.", "QUERY_TOO_SHORT");

  try {
    const imported = await listImportedTranslations();
    if (!imported.some((row) => row.id === translation.id)) return bibleError(404, "Translation not available", "TRANSLATION_NOT_FOUND");
    const [{ total, results }, books] = await Promise.all([
      searchBibleVerses(translation.id, query, BIBLE_SEARCH_LIMIT),
      listBibleBooks([translation.id]),
    ]);
    const names = new Map(books.map((b) => [b.book, b.name]));
    return bibleJson({
      ok: true,
      translationId: translation.id,
      total,
      limit: BIBLE_SEARCH_LIMIT,
      results: results.map((r) => ({
        book: r.book,
        bookName: names.get(r.book) || r.book,
        chapter: Number(r.chapter),
        verse: Number(r.verse),
        label: r.label,
        text: r.text,
      })),
    });
  } catch (error) {
    console.error("KRISTO_BIBLE_SEARCH_FAILED", { error: String((error as Error)?.message || error) });
    return bibleError(503, "Bible search is not available right now.", "BIBLE_UNAVAILABLE");
  }
}
