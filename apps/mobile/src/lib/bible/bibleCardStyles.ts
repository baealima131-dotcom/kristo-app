/**
 * Bible testimony card styles (pure data). Same keys as the server
 * (app/api/_lib/bible/bibleCardPresets.ts — a test keeps them identical).
 * Fonts: only ones the app already has — the system font, Cinzel (bundled, loaded at start) and the
 * platforms' built-in serif / light sans faces. Nothing is downloaded.
 */

export const BIBLE_CARD_BACKGROUND_PRESETS = ["midnight", "royal", "dawn", "forest", "crimson", "charcoal"] as const;
export type BibleCardBackgroundPreset = (typeof BIBLE_CARD_BACKGROUND_PRESETS)[number];

export const BIBLE_CARD_TEXT_STYLES = ["classic", "bold", "elegant", "serif", "clean"] as const;
export type BibleCardTextStyle = (typeof BIBLE_CARD_TEXT_STYLES)[number];

export const BIBLE_PASSAGE_MAX_VERSES = 12;

export const BIBLE_CARD_BACKGROUNDS: Record<BibleCardBackgroundPreset, { label: string; colors: readonly [string, string, string] }> = {
  midnight: { label: "Midnight", colors: ["#0B1A2E", "#0E2747", "#061021"] },
  royal: { label: "Kristo purple", colors: ["#3A1A5C", "#241038", "#120720"] },
  dawn: { label: "Gold dawn", colors: ["#5A4314", "#2E2109", "#140E04"] },
  forest: { label: "Forest", colors: ["#123A2C", "#0B261D", "#04120D"] },
  crimson: { label: "Crimson", colors: ["#5A1424", "#360B16", "#17040A"] },
  charcoal: { label: "Charcoal", colors: ["#2A2D35", "#1A1C22", "#0B0C10"] },
};

export type BibleCardFont = { fontFamily?: string; fontWeight?: "400" | "500" | "600" | "700" | "800"; fontStyle?: "normal" | "italic"; letterSpacing?: number };

/** Font per style and platform (iOS / Android built-ins; Cinzel is bundled with the app). */
export function bibleCardFont(style: BibleCardTextStyle, platform: "ios" | "android" | string, cinzelFamily: string): BibleCardFont {
  const ios = platform === "ios";
  switch (style) {
    case "bold":
      return { fontWeight: "800" };
    case "elegant":
      return { fontFamily: cinzelFamily, fontWeight: "600", letterSpacing: 0.4 };
    case "serif":
      return { fontFamily: ios ? "Georgia" : "serif", fontWeight: "400" };
    case "clean":
      return { fontFamily: ios ? "Avenir Next" : "sans-serif-light", fontWeight: ios ? "500" : "400" };
    default:
      return { fontWeight: "600" };
  }
}

export const BIBLE_CARD_TEXT_STYLE_LABELS: Record<BibleCardTextStyle, string> = {
  classic: "Classic",
  bold: "Bold",
  elegant: "Elegant",
  serif: "Serif",
  clean: "Clean",
};

/** Overlay over a background image: always on, stronger for brighter photos (brightness 0–1). */
export function overlayForBrightness(brightness: number | null | undefined): number {
  if (typeof brightness !== "number" || !Number.isFinite(brightness)) return 0.5;
  if (brightness >= 0.7) return 0.7;
  if (brightness >= 0.55) return 0.6;
  if (brightness >= 0.4) return 0.5;
  return 0.38;
}

/** "1–4, 6, 9–10": the selected verses in Bible order; consecutive runs use an en dash. */
export function formatVerseList(items: ReadonlyArray<{ verse: number; label: string }>): string {
  const sorted = [...items].sort((a, b) => a.verse - b.verse);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].verse === sorted[j].verse + 1) j += 1;
    parts.push(j > i ? `${sorted[i].label.split("-")[0]}–${sorted[j].label.split("-").pop()}` : sorted[i].label);
    i = j + 1;
  }
  return parts.join(", ");
}

/** "John 1:1–4", "John 1:1, 3, 5" — same rule as the server. */
export function formatPassageReference(bookName: string, chapter: number, items: ReadonlyArray<{ verse: number; label: string }>): string {
  return `${bookName} ${chapter}:${formatVerseList(items)}`;
}

/**
 * Card labels in the translation's language (the book name and reference are never translated here —
 * they come from the Bible text itself). Kirundi: Igice / Umurongo / Imirongo.
 */
export const BIBLE_CARD_LABELS = {
  en: { chapter: "Chapter", verse: "Verse", verses: "Verses" },
  fr: { chapter: "Chapitre", verse: "Verset", verses: "Versets" },
  es: { chapter: "Capítulo", verse: "Versículo", verses: "Versículos" },
  sw: { chapter: "Sura", verse: "Mstari", verses: "Mistari" },
  rn: { chapter: "Igice", verse: "Umurongo", verses: "Imirongo" },
} as const;
export type BibleCardLanguage = keyof typeof BIBLE_CARD_LABELS;

/** "fr-lsg" → "fr"; anything unknown → "en". */
export function bibleCardLanguage(translationId: unknown): BibleCardLanguage {
  const code = String(translationId || "").trim().toLowerCase().split("-")[0];
  return (code in BIBLE_CARD_LABELS ? code : "en") as BibleCardLanguage;
}

/** Card subtitle part: "Verse 16" / "Verses 1–10" (or "Versets 1–10", …). */
export function bibleCardVersesLabel(items: ReadonlyArray<{ verse: number; label: string }>, language: BibleCardLanguage = "en"): string {
  const labels = BIBLE_CARD_LABELS[language] || BIBLE_CARD_LABELS.en;
  const single = items.length === 1 && !String(items[0].label).includes("-");
  return `${single ? labels.verse : labels.verses} ${formatVerseList(items)}`;
}

/** "Chapter 16 · Verses 1–10", "Chapitre 1 · Versets 1–9", … */
export function bibleCardMetaLabel(chapter: number, items: ReadonlyArray<{ verse: number; label: string }>, language: BibleCardLanguage = "en"): string {
  const labels = BIBLE_CARD_LABELS[language] || BIBLE_CARD_LABELS.en;
  return `${labels.chapter} ${chapter} · ${bibleCardVersesLabel(items, language)}`;
}

/** "1 Corinthians 13:4–7" → { bookName: "1 Corinthians", chapter: 13 } (fallback for older posts). */
export function splitBibleReference(reference: string): { bookName: string; chapter: number } {
  const m = String(reference || "").trim().match(/^(.*\S)\s+(\d+):/);
  return m ? { bookName: m[1], chapter: Number(m[2]) } : { bookName: String(reference || ""), chapter: 0 };
}

export type BibleCardStyle = {
  text: BibleCardTextStyle;
  background: { type: "color"; preset: BibleCardBackgroundPreset } | { type: "image"; imageUrl: string; overlay: number };
};

export type BibleCardPassage = {
  reference: string;
  /** Book name as printed in this translation ("Genesis", "Jean"). */
  bookName: string;
  chapter: number;
  /** Language of the card labels (from the translation, e.g. "fr" for fr-lsg). */
  language?: BibleCardLanguage;
  abbreviation: string;
  passage: Array<{ verse: number; label: string; text: string }>;
  style: BibleCardStyle;
};

/**
 * The card data of a feed post with origin "bible": a passage post, or an older single-verse post
 * (bibleVerse) shown as a one-verse passage in the default style. null for any other post.
 */
export function bibleCardFromFeedItem(raw: any): BibleCardPassage | null {
  if (!raw || typeof raw !== "object") return null;
  // Rows can carry the post fields at the top level or under `payload`.
  const item = String(raw.origin || "") === "bible" ? raw : raw.payload && typeof raw.payload === "object" ? { ...raw.payload, ...raw, origin: raw.payload.origin, biblePassage: raw.biblePassage || raw.payload.biblePassage, bibleVerse: raw.bibleVerse || raw.payload.bibleVerse, text: raw.text || raw.payload.text } : raw;
  if (String(item.origin || "") !== "bible") return null;
  const p = item.biblePassage;
  if (p && Array.isArray(p.passage) && p.passage.length) {
    const style = p.style || {};
    const bg = style.background || {};
    const background: BibleCardStyle["background"] =
      bg.type === "image" && typeof bg.imageUrl === "string" && bg.imageUrl
        ? { type: "image", imageUrl: bg.imageUrl, overlay: Number(bg.overlay) || 0.5 }
        : { type: "color", preset: (BIBLE_CARD_BACKGROUND_PRESETS as readonly string[]).includes(bg.preset) ? bg.preset : "midnight" };
    const text = (BIBLE_CARD_TEXT_STYLES as readonly string[]).includes(style.text) ? style.text : "classic";
    const reference = String(p.reference || item.title || "");
    const split = splitBibleReference(reference);
    return {
      reference,
      bookName: String(p.bookName || split.bookName),
      chapter: Number(p.chapter) || split.chapter,
      language: bibleCardLanguage(p.translationId),
      abbreviation: String(p.abbreviation || ""),
      passage: p.passage.map((v: any) => ({ verse: Number(v.verse), label: String(v.label || v.verse), text: String(v.text || "") })),
      style: { text, background },
    };
  }
  const v = item.bibleVerse;
  if (v && item.text) {
    const reference = String(v.reference || item.title || "").replace(/\s*\([^)]*\)\s*$/, "");
    const split = splitBibleReference(reference);
    return {
      reference,
      bookName: String(v.bookName || split.bookName),
      chapter: Number(v.chapter) || split.chapter,
      language: bibleCardLanguage(v.translationId),
      abbreviation: String(v.abbreviation || ""),
      passage: [{ verse: Number(v.verse) || 0, label: String(v.label || v.verse || ""), text: String(item.text) }],
      style: { text: "classic", background: { type: "color", preset: "midnight" } },
    };
  }
  return null;
}
