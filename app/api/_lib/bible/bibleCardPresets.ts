/**
 * Bible testimony card — allowed styles (pure, shared shape with the app's src/lib/bible/bibleCardStyles.ts;
 * a test keeps both lists identical). Keys only: no free colours or fonts can be stored.
 */

export const BIBLE_CARD_BACKGROUND_PRESETS = ["midnight", "royal", "dawn", "forest", "crimson", "charcoal"] as const;
export type BibleCardBackgroundPreset = (typeof BIBLE_CARD_BACKGROUND_PRESETS)[number];

export const BIBLE_CARD_TEXT_STYLES = ["classic", "bold", "elegant", "serif", "clean"] as const;
export type BibleCardTextStyle = (typeof BIBLE_CARD_TEXT_STYLES)[number];

export const BIBLE_PASSAGE_MAX_VERSES = 12;

/** Overlay strength range for a background image (always on; stronger for bright photos). */
export const BIBLE_CARD_OVERLAY_MIN = 0.35;
export const BIBLE_CARD_OVERLAY_MAX = 0.7;

/**
 * "John 1:1–4", "John 1:1, 3, 5", "John 1:1–4, 6, 9–10" — runs of consecutive verses use an en dash.
 * `items` are the selected verses in Bible order (label as printed, e.g. a combined "4-5").
 */
export function formatPassageReference(bookName: string, chapter: number, items: ReadonlyArray<{ verse: number; label: string }>): string {
  const sorted = [...items].sort((a, b) => a.verse - b.verse);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].verse === sorted[j].verse + 1) j += 1;
    parts.push(j > i ? `${sorted[i].label.split("-")[0]}–${sorted[j].label.split("-").pop()}` : sorted[i].label);
    i = j + 1;
  }
  return `${bookName} ${chapter}:${parts.join(", ")}`;
}

/** The post's plain text: verses in order; a gap between non-consecutive verses is marked with " … ". */
export function joinPassageText(items: ReadonlyArray<{ verse: number; text: string }>): string {
  const sorted = [...items].sort((a, b) => a.verse - b.verse);
  return sorted.map((v, i) => (i > 0 && v.verse !== sorted[i - 1].verse + 1 ? `… ${v.text}` : v.text)).join(" ");
}
