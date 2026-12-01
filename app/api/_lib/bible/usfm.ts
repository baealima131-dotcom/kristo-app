/**
 * USFM → verses (pure). Reads one USFM book file and returns its names and verses.
 *
 * The words of the text are kept exactly as published. Left out (not Bible text): footnotes (\f…\f*),
 * cross-references (\x…\x*), word attributes (\w word|strong="…"\w* → word), reference lines (\r),
 * book titles / table-of-contents lines and introductions. Editorial section headings (\s, \ms) are
 * kept separately as the heading shown before a verse. A Psalm title (\d) is Bible text: it starts
 * verse 1 (as in the publisher's own plain text); a closing title (e.g. Habakkuk 3:19) ends its verse.
 */

export type UsfmVerse = {
  chapter: number;
  /** First verse number (a combined "4-5" verse is stored under 4). */
  verse: number;
  /** As printed ("4" or "4-5"). */
  label: string;
  text: string;
  /** Section heading shown before this verse, if any. */
  heading: string | null;
};

export type UsfmBook = {
  code: string;
  name: string;
  longName: string;
  abbreviation: string;
  chapters: number;
  verses: UsfmVerse[];
};

const HEADING_MARKERS = new Set(["s", "s1", "s2", "s3", "s4", "ms", "ms1", "ms2", "ms3", "sp", "qa"]);
/** Metadata lines whose text is not verse text. */
const META_MARKERS = new Set([
  "id", "ide", "h", "h1", "h2", "h3", "toc1", "toc2", "toc3", "toca1", "toca2", "toca3",
  "mt", "mt1", "mt2", "mt3", "mt4", "mte", "mte1", "mte2", "imt", "imt1", "imt2", "is", "is1", "is2",
  "ip", "ipi", "im", "imi", "ipq", "imq", "ipr", "iq", "iq1", "iq2", "ib", "ili", "ili1", "ili2",
  "iot", "io", "io1", "io2", "ior", "iex", "ie", "rem", "sts", "restore", "r", "mr", "sr", "cl", "cd",
  "cp", "ca", "va", "vp", "periph", "usfm", "fig",
]);

/** Only whitespace runs become one space; punctuation spacing stays exactly as published. */
function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Removes notes and word attributes (multi-line safe), leaving the words themselves. */
export function stripUsfmNotes(source: string): string {
  return (
    source
      // Footnotes, endnotes, cross-references: each removed up to its OWN closing marker. If
      // punctuation follows directly, the gap before the note goes too (it was only markup spacing).
      .replace(/(\s*)\\(f|fe|ef|x|ex)\s[\s\S]*?\\\2\*/g, (match: string, gap: string, _tag: string, offset: number, all: string) =>
        /[,.;:!?”’»)\]]/.test(all.charAt(offset + match.length)) ? "" : gap
      )
      // Figures.
      .replace(/\\fig\s[\s\S]*?\\fig\*/g, " ")
      // \w word|attributes\w* (also nested \+w) → word.
      .replace(/\\\+?w\s([^|\\]*?)(?:\|[^\\]*?)?\\\+?w\*/g, "$1")
  );
}

export function parseUsfmBook(source: string): UsfmBook {
  const text = stripUsfmNotes(source.replace(/\r\n?/g, "\n"));
  const book: UsfmBook = { code: "", name: "", longName: "", abbreviation: "", chapters: 0, verses: [] };

  let chapter = 0;
  let current: { verse: number; label: string; parts: string[]; heading: string | null } | null = null;
  let pendingHeading: string[] = [];
  /** What the text after the current marker belongs to. */
  let sink: "verse" | "heading" | "title" | "meta" | "ignore" = "ignore";
  /** Psalm title (\d) waiting for the verse it starts. */
  let pendingTitle: string[] = [];
  let metaMarker = "";
  /** \h (running header) — used only when there is no \toc2 short name. */
  let headerName = "";

  const flush = () => {
    if (current && chapter > 0) {
      // Pieces keep their own spacing (the source's spaces and line breaks); nothing is inserted.
      const verseText = cleanText(current.parts.join(""));
      if (verseText) {
        book.verses.push({
          chapter,
          verse: current.verse,
          label: current.label,
          text: verseText,
          heading: current.heading,
        });
      }
    }
    current = null;
  };

  const takeHeading = () => {
    const heading = cleanText(pendingHeading.join(" "));
    pendingHeading = [];
    return heading || null;
  };

  // An opening marker's single following space is markup (USFM syntax), not text; a closing
  // marker's following space is real text and stays.
  const markerRe = /\\(\+?[a-z]+[0-9]*)(?:(\*)| ?)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  const consume = (chunk: string) => {
    if (!chunk) return;
    if (sink === "verse" && current) current.parts.push(chunk);
    else if (sink === "heading") pendingHeading.push(chunk);
    else if (sink === "title") pendingTitle.push(chunk);
    else if (sink === "meta") {
      const value = cleanText(chunk);
      if (!value) return;
      if (metaMarker === "id" && !book.code) book.code = value.split(/\s+/)[0].toUpperCase();
      else if (metaMarker === "toc2" && !book.name) book.name = value;
      else if (metaMarker === "h" && !headerName) headerName = value;
      else if (metaMarker === "toc1" && !book.longName) book.longName = value;
      else if (metaMarker === "toc3" && !book.abbreviation) book.abbreviation = value;
    }
  };

  while ((match = markerRe.exec(text))) {
    consume(text.slice(last, match.index));
    last = markerRe.lastIndex;
    const marker = match[1].replace(/^\+/, "");
    const closing = match[2] === "*";
    // Translator-supplied words (\add … \add*) keep their brackets, as in the published plain text.
    if (marker === "add" && sink === "verse" && current) {
      current.parts.push(closing ? "]" : "[");
      continue;
    }
    if (closing) {
      // End of a character style (\nd*, \wj* …): the words around it continue.
      continue;
    }

    if (marker === "c") {
      flush();
      const num = /^\s*(\d+)/.exec(text.slice(last));
      if (num) {
        chapter = Number(num[1]);
        book.chapters = Math.max(book.chapters, chapter);
        last += num[0].length;
        markerRe.lastIndex = last;
      }
      sink = "ignore";
      continue;
    }
    if (marker === "v") {
      flush();
      const num = /^\s*(\d+)([a-z]?(?:[-–]\d+[a-z]?)?)\s?/.exec(text.slice(last));
      if (num) {
        const label = (num[1] + (num[2] || "")).replace("–", "-");
        const title = cleanText(pendingTitle.join(" "));
        pendingTitle = [];
        current = { verse: Number(num[1]), label, parts: title ? [title, " "] : [], heading: takeHeading() };
        last += num[0].length;
        markerRe.lastIndex = last;
      }
      sink = "verse";
      continue;
    }
    if (marker === "d") {
      // Psalm title: starts the next verse; after verse text (a closing title) it continues that verse.
      if (current && chapter > 0) {
        current.parts.push(" ");
        sink = "verse";
      } else sink = chapter > 0 ? "title" : "ignore";
      continue;
    }
    if (HEADING_MARKERS.has(marker)) {
      // A heading never ends a verse: if words follow it before the next \v, they still belong to
      // the current verse (shown before the next verse). Only \v and \c end a verse.
      sink = chapter > 0 ? "heading" : "ignore";
      continue;
    }
    if (META_MARKERS.has(marker)) {
      sink = "meta";
      metaMarker = marker;
      continue;
    }
    // Paragraph / poetry / character markers: the verse continues. No space is added — paragraph
    // markers start a new line in the source (already whitespace); character markers (\add, \nd …)
    // sit inside the words exactly where the published text has them.
    if (sink === "heading" || sink === "meta" || sink === "title") {
      // A paragraph marker after a heading line: back to verse text (the next \v starts a verse).
      sink = current ? "verse" : "ignore";
    }
  }
  consume(text.slice(last));
  flush();

  if (!book.name) book.name = headerName || book.longName || book.code;
  if (!book.longName) book.longName = book.name;
  if (!book.abbreviation) book.abbreviation = book.code;
  return book;
}
