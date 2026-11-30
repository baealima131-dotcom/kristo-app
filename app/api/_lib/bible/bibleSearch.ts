/**
 * Bible search helpers (pure). Matching is case- and accent-insensitive ("jehova" finds "JEHOVÁ",
 * "genese" finds "Genèse"); the stored text is never changed — only the comparison folds accents.
 */

/** Letters folded for matching (same table on both sides: SQL translate() and the query). */
export const ACCENT_FROM = "áàâäãåāéèêëēíìîïīóòôöõøōúùûüūñçýÿœæ’‘";
export const ACCENT_TO = "aaaaaaaeeeeeiiiiiooooooouuuuuncyyoa''";

export const BIBLE_SEARCH_MIN = 2;
export const BIBLE_SEARCH_MAX = 80;
export const BIBLE_SEARCH_LIMIT = 50;

/** Lowercase + fold accents, exactly as the SQL side does. */
export function foldForSearch(value: string): string {
  const lower = String(value || "").toLowerCase();
  let out = "";
  for (const ch of lower) {
    const i = ACCENT_FROM.indexOf(ch);
    out += i >= 0 ? ACCENT_TO[i] : ch;
  }
  return out;
}

/**
 * The search phrase as it will be matched: trimmed, single spaces, bounded length, accents folded;
 * LIKE wildcards are escaped. null when too short.
 */
export function normalizeBibleQuery(raw: unknown): string | null {
  const clean = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, BIBLE_SEARCH_MAX);
  if (clean.length < BIBLE_SEARCH_MIN) return null;
  return foldForSearch(clean).replace(/[\\%_]/g, (c) => `\\${c}`);
}
