import { findBibleTranslation, isBibleBookCode } from "@/app/api/_lib/bible/bibleCatalog";
import { bibleQuery } from "@/app/api/_lib/bible/bibleDb";
import {
  BIBLE_CARD_BACKGROUND_PRESETS,
  BIBLE_CARD_OVERLAY_MAX,
  BIBLE_CARD_OVERLAY_MIN,
  BIBLE_CARD_TEXT_STYLES,
  BIBLE_PASSAGE_MAX_VERSES,
  formatPassageReference,
  joinPassageText,
} from "@/app/api/_lib/bible/bibleCardPresets";

/**
 * Bible → "Post as Testimony" (server rules). A normal text Testimony created through the existing
 * POST /api/church/feed create_post flow; when it carries `bibleVerse`, the server checks:
 * - the verse exists in an approved, imported translation;
 * - the posted text is exactly that verse's text (the Bible text is never changed);
 * - the author has not already created BIBLE_TESTIMONY_DAILY_LIMIT Bible testimonies today.
 *
 * Day rule: the UTC calendar day (00:00–24:00 UTC) — one rule on every server.
 * Every Bible testimony created counts, even if deleted later (no delete-and-repost bypass).
 * Normal testimonies (no bibleVerse) are not counted and not limited.
 */

export const BIBLE_TESTIMONY_DAILY_LIMIT = 10;
export const BIBLE_TESTIMONY_LIMIT_MESSAGE = "You have reached today's limit of 10 Bible posts.";
export const BIBLE_TESTIMONY_LIMIT_CODE = "BIBLE_TESTIMONY_DAILY_LIMIT";

export type BibleVerseRef = {
  translationId: string;
  abbreviation: string;
  book: string;
  bookName: string;
  chapter: number;
  verse: number;
  label: string;
  /** "John 3:16" */
  reference: string;
};

/** Start of the current UTC day and the moment the limit resets. */
export function bibleTestimonyDay(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const resetsAt = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), resetsAt: resetsAt.toISOString() };
}

export async function countBibleTestimoniesToday(userId: string, now = new Date()): Promise<number> {
  const { start } = bibleTestimonyDay(now);
  const found = await bibleQuery<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM kristo_church_feed
      WHERE created_by = $1 AND created_at >= $2::timestamptz AND payload->>'origin' = 'bible'`,
    [userId, start]
  );
  return Number(found[0]?.n || 0);
}

export async function bibleTestimonyQuota(userId: string, now = new Date()) {
  const used = await countBibleTestimoniesToday(userId, now);
  return {
    used,
    limit: BIBLE_TESTIMONY_DAILY_LIMIT,
    remaining: Math.max(0, BIBLE_TESTIMONY_DAILY_LIMIT - used),
    resetsAt: bibleTestimonyDay(now).resetsAt,
  };
}

type CheckResult =
  | { ok: true; verse: BibleVerseRef }
  | { ok: false; status: number; code: string; error: string };

/** Validates a Bible testimony before it is created (see the rules above). */
export async function checkBibleTestimony(args: {
  input: unknown;
  text: string;
  source: string;
  userId: string;
}): Promise<CheckResult> {
  const input = (args.input || {}) as Record<string, unknown>;
  const translation = findBibleTranslation(input.translationId);
  const book = String(input.book || "").toUpperCase();
  const chapter = Number(input.chapter);
  const verse = Number(input.verse);
  if (String(args.source || "").toLowerCase() !== "testimony") {
    return { ok: false, status: 400, code: "BIBLE_TESTIMONY_INVALID", error: "A Bible verse can only be posted as a Testimony." };
  }
  if (!translation || translation.status !== "approved" || !isBibleBookCode(book) || !Number.isInteger(chapter) || !Number.isInteger(verse)) {
    return { ok: false, status: 400, code: "BIBLE_TESTIMONY_INVALID", error: "This Bible verse could not be found." };
  }

  const found = await bibleQuery<{ text: string; label: string; name: string }>(
    `SELECT v.text, v.label, b.name FROM bible_verses v
       JOIN bible_books b ON b.translation_id = v.translation_id AND b.book = v.book
      WHERE v.translation_id = $1 AND v.book = $2 AND v.chapter = $3 AND v.verse = $4`,
    [translation.id, book, chapter, verse]
  );
  const row = found[0];
  if (!row) return { ok: false, status: 400, code: "BIBLE_TESTIMONY_INVALID", error: "This Bible verse could not be found." };
  if (String(args.text || "").trim() !== row.text) {
    return { ok: false, status: 400, code: "BIBLE_TESTIMONY_TEXT_CHANGED", error: "The Bible verse text cannot be changed." };
  }

  if ((await countBibleTestimoniesToday(args.userId)) >= BIBLE_TESTIMONY_DAILY_LIMIT) {
    return { ok: false, status: 429, code: BIBLE_TESTIMONY_LIMIT_CODE, error: BIBLE_TESTIMONY_LIMIT_MESSAGE };
  }

  return {
    ok: true,
    verse: {
      translationId: translation.id,
      abbreviation: translation.abbreviation,
      book,
      bookName: row.name,
      chapter,
      verse,
      label: row.label,
      reference: `${row.name} ${chapter}:${row.label}`,
    },
  };
}

// ── Bible passage testimonies (1–12 verses of one chapter, with a card style) ──────────────────


export type BiblePassageStyle = {
  text: (typeof BIBLE_CARD_TEXT_STYLES)[number];
  background:
    | { type: "color"; preset: (typeof BIBLE_CARD_BACKGROUND_PRESETS)[number] }
    | { type: "image"; imageUrl: string; overlay: number };
};

export type BiblePassage = {
  version: 1;
  translationId: string;
  abbreviation: string;
  book: string;
  bookName: string;
  chapter: number;
  verses: number[];
  reference: string;
  passage: Array<{ verse: number; label: string; text: string }>;
  style: BiblePassageStyle;
};

type PassageResult =
  | { ok: true; passage: BiblePassage; title: string; text: string }
  | { ok: false; status: number; code: string; error: string };

const invalid = (error: string, code = "BIBLE_PASSAGE_INVALID"): PassageResult => ({ ok: false, status: 400, code, error });

/** A background image must be one of our own uploaded files (never an outside link). */
export type OwnMediaCheck = (url: string) => boolean;

function parseStyle(input: unknown, isOwnMedia: OwnMediaCheck): BiblePassageStyle | null {
  const raw = (input || {}) as Record<string, any>;
  const text = String(raw.text || "classic");
  if (!(BIBLE_CARD_TEXT_STYLES as readonly string[]).includes(text)) return null;
  const bg = (raw.background || { type: "color", preset: "midnight" }) as Record<string, any>;
  if (bg.type === "image") {
    const imageUrl = String(bg.imageUrl || "").trim();
    if (!imageUrl || !isOwnMedia(imageUrl)) return null;
    const overlay = Math.min(BIBLE_CARD_OVERLAY_MAX, Math.max(BIBLE_CARD_OVERLAY_MIN, Number(bg.overlay) || 0.5));
    return { text: text as BiblePassageStyle["text"], background: { type: "image", imageUrl, overlay: Math.round(overlay * 100) / 100 } };
  }
  const preset = String(bg.preset || "midnight");
  if (!(BIBLE_CARD_BACKGROUND_PRESETS as readonly string[]).includes(preset)) return null;
  return { text: text as BiblePassageStyle["text"], background: { type: "color", preset: preset as any } };
}

/**
 * Validates a Bible passage testimony and REBUILDS its text from the database (whatever text the app
 * sent is ignored): one approved translation, one book, one chapter, 1–12 distinct verses that all
 * exist, a known style, and the daily limit.
 */
export async function checkBiblePassageTestimony(args: {
  input: unknown;
  source: string;
  userId: string;
  isOwnMedia: OwnMediaCheck;
}): Promise<PassageResult> {
  const input = (args.input || {}) as Record<string, any>;
  if (String(args.source || "").toLowerCase() !== "testimony") return invalid("A Bible passage can only be posted as a Testimony.");
  const translation = findBibleTranslation(input.translationId);
  const book = String(input.book || "").toUpperCase();
  const chapter = Number(input.chapter);
  if (!translation || translation.status !== "approved" || !isBibleBookCode(book) || !Number.isInteger(chapter) || chapter < 1) {
    return invalid("This Bible passage could not be found.");
  }
  const rawVerses: unknown[] = Array.isArray(input.verses) ? input.verses : [];
  const verses = [...new Set(rawVerses.map((v) => Number(v)))].sort((a, b) => a - b);
  if (!verses.length || verses.some((v) => !Number.isInteger(v) || v < 1) || verses.length !== rawVerses.length) {
    return invalid("Choose the verses to post.");
  }
  if (verses.length > BIBLE_PASSAGE_MAX_VERSES) {
    return invalid(`You can post up to ${BIBLE_PASSAGE_MAX_VERSES} verses at a time.`, "BIBLE_PASSAGE_TOO_MANY");
  }
  const style = parseStyle(input.style, args.isOwnMedia);
  if (!style) return invalid("This card style is not available.");

  const found = await bibleQuery<{ verse: number; label: string; text: string; name: string }>(
    `SELECT v.verse, v.label, v.text, b.name FROM bible_verses v
       JOIN bible_books b ON b.translation_id = v.translation_id AND b.book = v.book
      WHERE v.translation_id = $1 AND v.book = $2 AND v.chapter = $3 AND v.verse = ANY($4::int[])
      ORDER BY v.verse`,
    [translation.id, book, chapter, verses]
  );
  if (found.length !== verses.length) return invalid("Some of these verses could not be found.");

  if ((await countBibleTestimoniesToday(args.userId)) >= BIBLE_TESTIMONY_DAILY_LIMIT) {
    return { ok: false, status: 429, code: BIBLE_TESTIMONY_LIMIT_CODE, error: BIBLE_TESTIMONY_LIMIT_MESSAGE };
  }

  const items = found.map((r) => ({ verse: Number(r.verse), label: r.label, text: r.text }));
  const bookName = found[0].name;
  const reference = formatPassageReference(bookName, chapter, items);
  return {
    ok: true,
    title: reference,
    text: joinPassageText(items),
    passage: {
      version: 1,
      translationId: translation.id,
      abbreviation: translation.abbreviation,
      book,
      bookName,
      chapter,
      verses,
      reference,
      passage: items,
      style,
    },
  };
}
