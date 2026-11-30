import { NextResponse } from "next/server";

import { BIBLE_BOOK_CODES, BIBLE_NT_START } from "@/app/api/_lib/bible/bibleCatalog";
import type { BibleBookRow } from "@/app/api/_lib/bible/bibleDb";

/** Bible text never changes for a given import: signed-in clients may keep it for a while. */
export function bibleJson(data: unknown, init?: ResponseInit & { cacheSeconds?: number }) {
  const { cacheSeconds, ...rest } = init || {};
  return NextResponse.json(data, {
    ...rest,
    headers: {
      "Cache-Control": cacheSeconds ? `private, max-age=${cacheSeconds}` : "no-store",
      ...(rest.headers || {}),
    },
  });
}

export function bibleError(status: number, error: string, code: string) {
  return bibleJson({ ok: false, error, code }, { status });
}

export function testamentOf(book: string): "OT" | "NT" {
  return BIBLE_BOOK_CODES.indexOf(book) >= BIBLE_NT_START ? "NT" : "OT";
}

export function bookView(row: BibleBookRow) {
  return {
    book: row.book,
    name: row.name,
    longName: row.long_name,
    abbreviation: row.abbreviation,
    chapters: Number(row.chapters),
    testament: testamentOf(row.book),
  };
}
