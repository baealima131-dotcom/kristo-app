import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guardAuth } from "@/app/api/_lib/rbac";
import { rateLimit } from "@/app/api/_lib/rateLimit";
import { BIBLE_LANGUAGES, BIBLE_TRANSLATIONS, DEFAULT_TRANSLATION_BY_LANGUAGE } from "@/app/api/_lib/bible/bibleCatalog";
import { listBibleBooks, listImportedTranslations } from "@/app/api/_lib/bible/bibleDb";
import { bibleError, bibleJson, bookView } from "@/app/api/_lib/bible/bibleResponses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/bible/translations — the five Bible languages, each with its translation, licence /
 * attribution, whether it is available yet, and (when available) its books with chapter counts.
 * A translation is available only when it is approved (licence confirmed) AND imported.
 */
export async function GET(req: NextRequest) {
  const auth = await guardAuth(req);
  if (auth instanceof NextResponse) return auth;
  const limit = await rateLimit(req, { name: "bible-translations", limit: 120, windowMs: 60_000, key: `bible-translations:${auth.viewer.userId}` });
  if (!limit.allowed) return bibleError(429, "Too many requests", "RATE_LIMITED");

  try {
    const imported = new Map((await listImportedTranslations()).map((row) => [row.id, row]));
    const servable = BIBLE_TRANSLATIONS.filter((t) => t.status === "approved" && imported.has(t.id)).map((t) => t.id);
    const books = await listBibleBooks(servable);

    const languages = BIBLE_LANGUAGES.map((language) => {
      const t = BIBLE_TRANSLATIONS.find((x) => x.id === DEFAULT_TRANSLATION_BY_LANGUAGE[language.code]);
      const available = Boolean(t && servable.includes(t.id));
      return {
        code: language.code,
        label: language.label,
        name: language.name,
        translation: t
          ? {
              id: t.id,
              abbreviation: t.abbreviation,
              name: t.name,
              available,
              license: available ? t.license : null,
              licenseUrl: available ? t.licenseUrl : null,
              copyright: available ? t.copyright : null,
              attribution: available ? t.attribution : null,
              verseCount: available ? Number(imported.get(t.id)?.verse_count || 0) : 0,
              books: available ? books.filter((b) => b.translation_id === t.id).map(bookView) : [],
            }
          : null,
      };
    });

    return bibleJson({ ok: true, languages }, { cacheSeconds: 300 });
  } catch (error) {
    console.error("KRISTO_BIBLE_TRANSLATIONS_FAILED", { error: String((error as Error)?.message || error) });
    return bibleError(503, "Bible is not available right now.", "BIBLE_UNAVAILABLE");
  }
}
