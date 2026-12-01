/**
 * Kristo Bible import (Phase 1) — turns one approved translation's USFM files into a SQL file that
 * loads it into Postgres with psql.
 *
 *   npx tsx scripts/bible/importUsfm.ts <translationId> <usfmDir> <outDir> [sourceSha256]
 *   psql -d <local test database> -v ON_ERROR_STOP=1 -f <outDir>/<translationId>.sql
 *
 * Safety:
 * - only translations whose catalog status is "approved" (licence confirmed) can be imported;
 * - the words of the text are stored exactly as published (see app/api/_lib/bible/usfm.ts);
 * - re-running replaces only that translation's rows (one transaction);
 * - all 66 books must be present, or nothing is written.
 */
import fs from "node:fs";
import path from "node:path";

import { BIBLE_BOOK_CODES, findBibleTranslation } from "../../app/api/_lib/bible/bibleCatalog.ts";
import { BIBLE_SCHEMA_SQL } from "../../app/api/_lib/bible/bibleSchemaSql.ts";
import { parseUsfmBook, type UsfmBook } from "../../app/api/_lib/bible/usfm.ts";

function tsv(value: unknown): string {
  if (value === null || value === undefined) return "\\N";
  return String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildImport(translationId: string, usfmDir: string, sourceSha256 = "") {
  const translation = findBibleTranslation(translationId);
  if (!translation) throw new Error(`Unknown translation: ${translationId}`);
  if (translation.status !== "approved") {
    throw new Error(`${translationId} is not approved for import (status: ${translation.status}). Confirm its licence first.`);
  }

  const books = new Map<string, UsfmBook>();
  for (const file of fs.readdirSync(usfmDir).filter((f) => f.toLowerCase().endsWith(".usfm")).sort()) {
    const book = parseUsfmBook(fs.readFileSync(path.join(usfmDir, file), "utf8"));
    if (BIBLE_BOOK_CODES.includes(book.code)) books.set(book.code, book);
  }
  const missing = BIBLE_BOOK_CODES.filter((code) => !books.has(code));
  if (missing.length) throw new Error(`${translationId}: missing books ${missing.join(", ")}`);

  const bookLines: string[] = [];
  const verseLines: string[] = [];
  let verseCount = 0;
  BIBLE_BOOK_CODES.forEach((code, ord) => {
    const book = books.get(code)!;
    bookLines.push([translation.id, code, ord + 1, book.name, book.longName, book.abbreviation, book.chapters].map(tsv).join("\t"));
    const seen = new Set<string>();
    for (const v of book.verses) {
      const key = `${v.chapter}:${v.verse}`;
      if (seen.has(key)) throw new Error(`${translationId} ${code} ${key}: duplicate verse`);
      seen.add(key);
      verseLines.push([translation.id, code, v.chapter, v.verse, v.label, v.text, v.heading].map(tsv).join("\t"));
      verseCount += 1;
    }
  });

  const t = translation;
  const sql = [
    "BEGIN;",
    ...BIBLE_SCHEMA_SQL.map((s) => `${s};`),
    `DELETE FROM bible_verses WHERE translation_id = ${sqlString(t.id)};`,
    `DELETE FROM bible_books WHERE translation_id = ${sqlString(t.id)};`,
    `DELETE FROM bible_translations WHERE id = ${sqlString(t.id)};`,
    `INSERT INTO bible_translations (id, language, abbreviation, name, license, license_url, copyright, attribution, source_id, source_url, source_sha256, book_count, verse_count) VALUES (${[
      t.id, t.language, t.abbreviation, t.name, t.license, t.licenseUrl, t.copyright, t.attribution, t.sourceId, t.sourceUrl, sourceSha256,
    ].map(sqlString).join(", ")}, ${books.size}, ${verseCount});`,
    `COPY bible_books (translation_id, book, ord, name, long_name, abbreviation, chapters) FROM STDIN;`,
    ...bookLines,
    "\\.",
    `COPY bible_verses (translation_id, book, chapter, verse, label, text, heading) FROM STDIN;`,
    ...verseLines,
    "\\.",
    "COMMIT;",
    "",
  ].join("\n");

  return { sql, bookCount: books.size, verseCount };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
  const [translationId, usfmDir, outDir, sourceSha256 = ""] = process.argv.slice(2);
  if (!translationId || !usfmDir || !outDir) {
    console.error("usage: importUsfm.ts <translationId> <usfmDir> <outDir> [sourceSha256]");
    process.exit(2);
  }
  const { sql, bookCount, verseCount } = buildImport(translationId, usfmDir, sourceSha256);
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `${translationId}.sql`);
  fs.writeFileSync(out, sql);
  console.log(JSON.stringify({ translationId, bookCount, verseCount, out }));
}
