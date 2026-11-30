import { neon, neonConfig } from "@neondatabase/serverless";

import { getDatabaseUrl } from "@/app/api/_lib/store/authDb";
import { ACCENT_FROM, ACCENT_TO, BIBLE_SEARCH_LIMIT } from "@/app/api/_lib/bible/bibleSearch";
import { BIBLE_SCHEMA_SQL } from "@/app/api/_lib/bible/bibleSchemaSql";

neonConfig.fetchConnectionCache = true;

let sqlClient: ReturnType<typeof neon> | null = null;
let schemaReady: Promise<void> | null = null;

function getSql() {
  if (!sqlClient) {
    const url = getDatabaseUrl();
    if (!url) throw new Error("DATABASE_URL not configured");
    sqlClient = neon(url);
  }
  return sqlClient;
}

export async function ensureBibleSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = getSql();
      for (const statement of BIBLE_SCHEMA_SQL) await sql.query(statement);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

export async function bibleQuery<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return rows<T>(text, params);
}

async function rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureBibleSchema();
  return (await getSql().query(text, params)) as T[];
}

export type ImportedTranslationRow = {
  id: string;
  book_count: number;
  verse_count: number;
  imported_at: string;
};

export type BibleBookRow = {
  translation_id: string;
  book: string;
  ord: number;
  name: string;
  long_name: string;
  abbreviation: string;
  chapters: number;
};

export type BibleVerseRow = {
  verse: number;
  label: string;
  text: string;
  heading: string | null;
};

export type BibleSearchRow = {
  book: string;
  chapter: number;
  verse: number;
  label: string;
  text: string;
};

export function listImportedTranslations() {
  return rows<ImportedTranslationRow>(
    `SELECT id, book_count, verse_count, imported_at FROM bible_translations ORDER BY id`
  );
}

export function listBibleBooks(translationIds: string[]) {
  if (!translationIds.length) return Promise.resolve([] as BibleBookRow[]);
  return rows<BibleBookRow>(
    `SELECT translation_id, book, ord, name, long_name, abbreviation, chapters
       FROM bible_books WHERE translation_id = ANY($1) ORDER BY translation_id, ord`,
    [translationIds]
  );
}

export function getBibleChapter(translationId: string, book: string, chapter: number) {
  return rows<BibleVerseRow>(
    `SELECT verse, label, text, heading FROM bible_verses
      WHERE translation_id = $1 AND book = $2 AND chapter = $3 ORDER BY verse`,
    [translationId, book, chapter]
  );
}

/** Case- and accent-insensitive phrase search in one translation (canonical order, bounded). */
export async function searchBibleVerses(translationId: string, foldedQuery: string, limit = BIBLE_SEARCH_LIMIT) {
  const max = Math.max(1, Math.min(BIBLE_SEARCH_LIMIT, limit));
  const pattern = `%${foldedQuery}%`;
  const found = await rows<BibleSearchRow & { total: number }>(
    `SELECT v.book, v.chapter, v.verse, v.label, v.text, COUNT(*) OVER () AS total
       FROM bible_verses v JOIN bible_books b ON b.translation_id = v.translation_id AND b.book = v.book
      WHERE v.translation_id = $1 AND translate(lower(v.text), $2, $3) LIKE $4 ESCAPE '\\'
      ORDER BY b.ord, v.chapter, v.verse
      LIMIT $5`,
    [translationId, ACCENT_FROM, ACCENT_TO, pattern, max]
  );
  const total = found.length ? Number(found[0].total) : 0;
  return { total, results: found.map(({ total: _t, ...row }) => row) };
}
