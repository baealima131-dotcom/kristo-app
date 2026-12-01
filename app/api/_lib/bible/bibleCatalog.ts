/**
 * Kristo Bible — languages and translations (Phase 1). Pure data, shared by the import script, the
 * API routes and the tests.
 *
 * Only openly licensed texts are hosted (public domain / Creative Commons). A translation is imported
 * and served ONLY when `status` is "approved" — and only after its licence has been confirmed. The
 * Bible text itself is never modified: markup (footnotes, cross-references, word tags) is left out,
 * the words are stored exactly as published.
 */

export type BibleLanguageCode = "sw" | "rn" | "fr" | "en" | "es";

export type BibleTranslationStatus =
  /** Licence confirmed: may be imported and served. */
  | "approved"
  /** Not imported until the licence (and completeness) is confirmed. */
  | "pending-licence";

export type BibleTranslation = {
  /** Stable id used in URLs and the database (e.g. "en-bsb"). */
  id: string;
  language: BibleLanguageCode;
  /** Short label shown in the app (e.g. "BSB"). */
  abbreviation: string;
  name: string;
  status: BibleTranslationStatus;
  /** Licence as published by the source. */
  license: string;
  licenseUrl: string;
  copyright: string;
  /** Text the app shows on the licence / attribution screen. */
  attribution: string;
  /** eBible.org id of the source files (USFM). */
  sourceId: string;
  sourceUrl: string;
};

export const BIBLE_LANGUAGES: ReadonlyArray<{ code: BibleLanguageCode; label: string; name: string }> = [
  { code: "sw", label: "SW", name: "Kiswahili" },
  { code: "rn", label: "RN", name: "Ikirundi" },
  { code: "fr", label: "FR", name: "Français" },
  { code: "en", label: "EN", name: "English" },
  { code: "es", label: "ES", name: "Español" },
];

export const BIBLE_TRANSLATIONS: ReadonlyArray<BibleTranslation> = [
  {
    id: "fr-lsg",
    language: "fr",
    abbreviation: "LSG",
    name: "Louis Segond 1910",
    status: "approved",
    license: "Public Domain — « Cette Bible est dans le domaine public. Il n'est pas protégé par copyright. »",
    licenseUrl: "https://ebible.org/details.php?id=fraLSG",
    copyright: "Public Domain",
    attribution: "La Sainte Bible, Louis Segond 1910. Domaine public. Texte : eBible.org (fraLSG).",
    sourceId: "fraLSG",
    sourceUrl: "https://ebible.org/Scriptures/fraLSG_usfm.zip",
  },
  {
    id: "en-bsb",
    language: "en",
    abbreviation: "BSB",
    name: "Berean Standard Bible",
    status: "approved",
    license:
      "Public Domain — dedicated to the public domain as of April 30, 2023. All uses are freely permitted.",
    licenseUrl: "https://berean.bible/terms.htm",
    copyright: "Public Domain (BSB Publishing, LLC)",
    attribution:
      "The Holy Bible, Berean Standard Bible, BSB. Dedicated to the public domain (berean.bible). Text: eBible.org (engbsb).",
    sourceId: "engbsb",
    sourceUrl: "https://ebible.org/Scriptures/engbsb_usfm.zip",
  },
  {
    id: "es-rv1909",
    language: "es",
    abbreviation: "RV1909",
    name: "Reina-Valera 1909",
    status: "approved",
    license: "Public Domain — Dominio Público.",
    licenseUrl: "https://ebible.org/details.php?id=spaRV1909",
    copyright: "Dominio Público",
    attribution: "Santa Biblia, Reina-Valera 1909. Dominio público. Texto: eBible.org (spaRV1909).",
    sourceId: "spaRV1909",
    sourceUrl: "https://ebible.org/Scriptures/spaRV1909_usfm.zip",
  },
  {
    id: "sw-onmm",
    language: "sw",
    abbreviation: "NENO",
    name: "Biblica® Toleo Wazi Neno: Maandiko Matakatifu (2024)",
    // Not imported until the licence proof has been reviewed and approved by the owner.
    status: "pending-licence",
    license: "CC BY-SA 4.0 (to be confirmed before import)",
    licenseUrl: "https://ebible.org/details.php?id=swhonmm",
    copyright: "© Biblica, Inc.",
    attribution: "",
    sourceId: "swhonmm",
    sourceUrl: "https://ebible.org/Scriptures/swhonmm_usfm.zip",
  },
  {
    id: "rn-okcb",
    language: "rn",
    abbreviation: "OKCB",
    name: "Biblica® Open Kirundi Contemporary Bible™ 2025",
    // Not imported until licence and full-Bible status are confirmed.
    status: "pending-licence",
    license: "Open Access (licence and completeness to be confirmed before import)",
    licenseUrl: "https://api.bible/bibles",
    copyright: "© Biblica, Inc.",
    attribution: "",
    sourceId: "",
    sourceUrl: "",
  },
];

/** The translation a language opens with (one per language in Phase 1). */
export const DEFAULT_TRANSLATION_BY_LANGUAGE: Readonly<Record<BibleLanguageCode, string>> = {
  sw: "sw-onmm",
  rn: "rn-okcb",
  fr: "fr-lsg",
  en: "en-bsb",
  es: "es-rv1909",
};

export function findBibleTranslation(id: unknown): BibleTranslation | null {
  const clean = String(id || "").trim().toLowerCase();
  return BIBLE_TRANSLATIONS.find((t) => t.id === clean) || null;
}

/** May this translation be imported / served? Only an approved one. */
export function isServableTranslation(id: unknown): boolean {
  return findBibleTranslation(id)?.status === "approved";
}

/** Standard USFM book codes in canonical (Protestant, 66-book) order. */
export const BIBLE_BOOK_CODES: ReadonlyArray<string> = [
  "GEN", "EXO", "LEV", "NUM", "DEU", "JOS", "JDG", "RUT", "1SA", "2SA", "1KI", "2KI", "1CH", "2CH",
  "EZR", "NEH", "EST", "JOB", "PSA", "PRO", "ECC", "SNG", "ISA", "JER", "LAM", "EZK", "DAN", "HOS",
  "JOL", "AMO", "OBA", "JON", "MIC", "NAM", "HAB", "ZEP", "HAG", "ZEC", "MAL",
  "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL", "EPH", "PHP", "COL", "1TH", "2TH",
  "1TI", "2TI", "TIT", "PHM", "HEB", "JAS", "1PE", "2PE", "1JN", "2JN", "3JN", "JUD", "REV",
];

/** First New Testament book index (MAT). */
export const BIBLE_NT_START = BIBLE_BOOK_CODES.indexOf("MAT");

export function isBibleBookCode(code: unknown): boolean {
  return BIBLE_BOOK_CODES.includes(String(code || "").toUpperCase());
}
