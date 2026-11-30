/**
 * Kristo Bible storage (Postgres). Three additive tables; nothing else in the database is touched.
 * Texts are loaded once by scripts/bible/importUsfm.ts (only approved, openly licensed translations).
 */
export const BIBLE_SCHEMA_SQL: ReadonlyArray<string> = [
  `CREATE TABLE IF NOT EXISTS bible_translations (
    id TEXT PRIMARY KEY,
    language TEXT NOT NULL,
    abbreviation TEXT NOT NULL,
    name TEXT NOT NULL,
    license TEXT NOT NULL,
    license_url TEXT NOT NULL,
    copyright TEXT NOT NULL,
    attribution TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_url TEXT NOT NULL,
    source_sha256 TEXT NOT NULL DEFAULT '',
    book_count INTEGER NOT NULL DEFAULT 0,
    verse_count INTEGER NOT NULL DEFAULT 0,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS bible_books (
    translation_id TEXT NOT NULL,
    book TEXT NOT NULL,
    ord INTEGER NOT NULL,
    name TEXT NOT NULL,
    long_name TEXT NOT NULL,
    abbreviation TEXT NOT NULL,
    chapters INTEGER NOT NULL,
    PRIMARY KEY (translation_id, book)
  )`,
  `CREATE TABLE IF NOT EXISTS bible_verses (
    translation_id TEXT NOT NULL,
    book TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    heading TEXT,
    PRIMARY KEY (translation_id, book, chapter, verse)
  )`,
];
