import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as catalog from "../app/api/_lib/bible/bibleCatalog.ts";
import { parseUsfmBook, stripUsfmNotes } from "../app/api/_lib/bible/usfm.ts";
import * as search from "../app/api/_lib/bible/bibleSearch.ts";
import { buildImport } from "./bible/importUsfm.ts";
import * as nav from "../apps/mobile/src/lib/bible/bibleNavigation.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const SAMPLE = [
  "\\id JHN - Sample",
  "\\h JEAN",
  "\\toc1 Évangile selon Jean",
  "\\toc2 Jean",
  "\\toc3 Jn",
  "\\mt1 ÉVANGILE SELON JEAN",
  "\\ip An introduction that is not Bible text.",
  "\\c 1",
  "\\s1 The Word",
  "\\r (Genesis 1:1)",
  "\\p",
  "\\v 1 \\w In|strong=\"G1722\"\\w* \\w the|strong=\"G3588\"\\w* beginning \\f + \\fr 1:1 \\ft A note\\f* was the Word.",
  "\\v 2 He was \\add with\\add* God \\x - \\xo 1:2 \\xt Gen 1:1\\x* in the beginning.",
  "\\b",
  "\\pmo And it continued here.",
  "\\s2 Second heading",
  "\\q1",
  "\\v 4-5 A combined verse \\qs Selah\\qs*",
  "\\c 2",
  "\\d A Psalm title",
  "\\v 1 « Quoted » text ; with French spacing!",
  "",
].join("\n");

test("catalog: only FR / EN / ES approved; SW and RN wait for licence confirmation", () => {
  const approved = catalog.BIBLE_TRANSLATIONS.filter((t) => t.status === "approved").map((t) => t.id).sort();
  assert.deepEqual(approved, ["en-bsb", "es-rv1909", "fr-lsg"]);
  assert.equal(catalog.findBibleTranslation("sw-onmm")?.status, "pending-licence");
  assert.equal(catalog.findBibleTranslation("rn-okcb")?.status, "pending-licence");
  assert.equal(catalog.isServableTranslation("sw-onmm"), false);
  assert.equal(catalog.isServableTranslation("rn-okcb"), false);
  assert.equal(catalog.isServableTranslation("en-bsb"), true);
  assert.equal(catalog.BIBLE_BOOK_CODES.length, 66);
  assert.equal(catalog.BIBLE_NT_START, 39);
  assert.deepEqual(catalog.BIBLE_LANGUAGES.map((l) => l.label), ["SW", "RN", "FR", "EN", "ES"]);
  for (const t of catalog.BIBLE_TRANSLATIONS.filter((x) => x.status === "approved")) {
    assert.ok(t.license && t.licenseUrl && t.copyright && t.attribution, `${t.id} has licence + attribution metadata`);
  }
});

test("USFM: words kept exactly; notes, cross-references, word tags and intros left out; headings kept", () => {
  const book = parseUsfmBook(SAMPLE);
  assert.equal(book.code, "JHN");
  assert.equal(book.name, "Jean", "\\toc2 preferred over the all-caps \\h");
  assert.equal(book.longName, "Évangile selon Jean");
  assert.equal(book.abbreviation, "Jn");
  assert.equal(book.chapters, 2);
  const v = (c: number, n: number) => book.verses.find((x) => x.chapter === c && x.verse === n)!;
  assert.equal(v(1, 1).text, "In the beginning was the Word.");
  assert.equal(v(1, 1).heading, "The Word");
  assert.equal(v(1, 2).text, "He was [with] God in the beginning. And it continued here.", "supplied words keep their brackets");
  assert.equal(v(1, 4).label, "4-5");
  assert.equal(v(1, 4).text, "A combined verse Selah");
  assert.equal(v(1, 4).heading, "Second heading");
  assert.equal(v(2, 1).heading, null, "a Psalm title is Bible text, not an editorial heading");
  assert.equal(v(2, 1).text, "A Psalm title « Quoted » text ; with French spacing!", "title starts verse 1; French spacing kept");
  for (const x of book.verses) assert.doesNotMatch(x.text, /\\|strong=|introduction/);
  assert.doesNotMatch(stripUsfmNotes("a \\f + \\ft note\\f* b"), /note/);
});

test("USFM regressions: note before a quote, heading mid-verse, supplied words, notes never swallow verses", () => {
  const src = [
    "\\id GEN",
    "\\toc2 Genesis",
    "\\c 1",
    "\\v 1 He said, “Light.\\f + \\ft A note\\f*” And there was light.",
    "\\v 2 The first part.",
    "\\s1 A heading inside verse 2",
    "\\r (see 1:1)",
    "\\p And the rest of verse two.",
    "\\v 3 Waters \\add were\\add* gathered.\\f + \\ft note A\\f*",
    "\\v 4 Next verse stays.\\f + \\ft note B\\f*",
    "\\v 5 Done (the Salt Sea\\f + \\ft note C\\f*) here.",
    "",
  ].join("\n");
  const book = parseUsfmBook(src);
  const t = (n: number) => book.verses.find((x) => x.verse === n)!.text;
  assert.equal(t(1), "He said, “Light.” And there was light.");
  assert.equal(t(2), "The first part. And the rest of verse two.");
  assert.equal(book.verses.find((x) => x.verse === 3)!.heading, "A heading inside verse 2", "shown before the next verse");
  assert.equal(t(3), "Waters [were] gathered.");
  assert.equal(t(4), "Next verse stays.");
  assert.equal(t(5), "Done (the Salt Sea) here.");
  assert.equal(book.verses.length, 5);
});

test("import: refuses unapproved translations and incomplete books; never writes SW / RN", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bible-test-"));
  fs.writeFileSync(path.join(dir, "73-JHN.usfm"), SAMPLE);
  assert.throws(() => buildImport("sw-onmm", dir), /not approved for import/);
  assert.throws(() => buildImport("rn-okcb", dir), /not approved for import/);
  assert.throws(() => buildImport("en-bsb", dir), /missing books/);
  assert.throws(() => buildImport("xx-unknown", dir), /Unknown translation/);
  const script = read("scripts/bible/importUsfm.ts");
  assert.match(script, /BEGIN;/);
  assert.match(script, /DELETE FROM bible_verses WHERE translation_id = /, "re-import replaces only that translation");
});

test("search: accent / case folding identical to SQL; LIKE wildcards escaped; bounded", () => {
  assert.equal([...search.ACCENT_FROM].length, [...search.ACCENT_TO].length);
  assert.equal(search.foldForSearch("JEHOVÁ Genèse Ñandú"), "jehova genese nandu");
  assert.equal(search.normalizeBibleQuery("a"), null);
  assert.equal(search.normalizeBibleQuery("  Mon   Berger "), "mon berger");
  assert.equal(search.normalizeBibleQuery("100%_x"), "100\\%\\_x");
  assert.equal((search.normalizeBibleQuery("x".repeat(500)) || "").length, search.BIBLE_SEARCH_MAX);
  const db = read("app/api/_lib/bible/bibleDb.ts");
  assert.match(db, /translate\(lower\(v\.text\), \$2, \$3\) LIKE \$4 ESCAPE '\\\\'/);
});

test("language switch keeps book / chapter / verse, with safe fallbacks", () => {
  const books: nav.BibleBookInfo[] = [
    { book: "GEN", name: "Genèse", chapters: 50, testament: "OT" },
    { book: "MAL", name: "Malachie", chapters: 4, testament: "OT" },
    { book: "JHN", name: "Jean", chapters: 21, testament: "NT" },
  ];
  assert.deepEqual(nav.resolvePositionInTranslation({ book: "JHN", chapter: 3, verse: 16 }, "fr-lsg", books), {
    translationId: "fr-lsg", book: "JHN", chapter: 3, verse: 16,
  });
  // Malachi has 3 chapters in some Bibles and 4 in others.
  assert.deepEqual(nav.resolvePositionInTranslation({ book: "MAL", chapter: 6, verse: 2 }, "fr-lsg", books), {
    translationId: "fr-lsg", book: "MAL", chapter: 4, verse: 0,
  });
  assert.deepEqual(nav.resolvePositionInTranslation({ book: "XYZ", chapter: 2, verse: 1 }, "fr-lsg", books), {
    translationId: "fr-lsg", book: "GEN", chapter: 1, verse: 0,
  });
  assert.equal(nav.resolvePositionInTranslation({ book: "JHN", chapter: 1, verse: 1 }, "fr-lsg", []), null);
  assert.equal(nav.formatBibleReference("John", 3, "16"), "John 3:16");
  assert.equal(nav.formatBibleReference("John", 3, 0), "John 3");
  assert.equal(
    nav.formatVerseForSharing({ text: "For God so loved", bookName: "John", chapter: 3, label: "16", abbreviation: "BSB" }),
    "“For God so loved”\n— John 3:16 (BSB)"
  );
  assert.deepEqual(nav.pushRecent(["a", "b", "c"], "b", (x) => x, 3), ["b", "a", "c"]);
  assert.deepEqual(nav.pushRecent(["a", "b", "c"], "d", (x) => x, 3), ["d", "a", "b"]);
});

test("routes: signed-in, rate-limited, approved + imported translations only", () => {
  for (const p of [
    "app/api/bible/translations/route.ts",
    "app/api/bible/[translation]/[book]/[chapter]/route.ts",
    "app/api/bible/search/route.ts",
  ]) {
    const src = read(p);
    assert.match(src, /await guardAuth\(req\)/, `${p} requires sign-in`);
    assert.match(src, /await rateLimit\(req,/, `${p} is rate-limited`);
  }
  assert.match(read("app/api/bible/[translation]/[book]/[chapter]/route.ts"), /translation\.status !== "approved"/);
  assert.match(read("app/api/bible/search/route.ts"), /translation\.status !== "approved"/);
  const list = read("app/api/bible/translations/route.ts");
  assert.match(list, /t\.status === "approved" && imported\.has\(t\.id\)/);
  assert.match(list, /license: available \? t\.license : null/);
});

test("mobile: More → Bible row, native screens, phone share, no third-party key, frozen areas untouched", () => {
  const more = read("apps/mobile/app/(tabs)/more/index.tsx");
  assert.match(more, /key: "bible",[\s\S]*?href: "\/more\/bible",/);
  assert.ok(!fs.existsSync(path.join(root, "apps/mobile/app/(tabs)/more/bible.tsx")), "placeholder replaced by the bible/ folder");
  for (const f of ["index.tsx", "[book]/index.tsx", "[book]/[chapter].tsx", "search.tsx", "saved.tsx", "about.tsx"]) {
    assert.ok(fs.existsSync(path.join(root, "apps/mobile/app/(tabs)/more/bible", f)), f);
  }
  const reader = read("apps/mobile/app/(tabs)/more/bible/[book]/[chapter].tsx");
  assert.match(reader, /Share\.share\(\{ message: shareText\(selected\) \}\)/, "phone share");
  assert.doesNotMatch(reader, /HomeFeedShareSheet|ShareToChatSheet/, "frozen Kristo share sheet not used");
  assert.match(reader, /resolvePositionInTranslation\(/);
  assert.match(reader, /Clipboard\.setStringAsync/);
  const api = read("apps/mobile/src/lib/bible/bibleApi.ts");
  assert.doesNotMatch(api, /api-key|api\.bible|apiKey/i);
  assert.match(api, /CHAPTER_CACHE_MAX = 40/);
  assert.match(read("apps/mobile/app/(tabs)/more/bible/about.tsx"), /Translations & licences/);
});

test("Bible → Post as Testimony: server limit (10 per UTC day), exact verse text, only Bible posts counted", async () => {
  const lib = read("app/api/_lib/bible/bibleTestimony.ts");
  assert.match(lib, /export const BIBLE_TESTIMONY_DAILY_LIMIT = 10;/);
  assert.match(lib, /You have reached today's limit of 10 Bible posts\./);
  assert.match(lib, /payload->>'origin' = 'bible'/, "only Bible-flow posts are counted");
  assert.match(lib, /created_at >= \$2::timestamptz/);
  const countSql = lib.slice(lib.indexOf("SELECT COUNT(*)"), lib.indexOf("[userId, start]"));
  assert.doesNotMatch(countSql, /deleted/, "deleted Bible testimonies still count (no delete-and-repost)");
  assert.match(lib, /String\(args\.text \|\| ""\)\.trim\(\) !== row\.text/, "posted text must be exactly the verse");
  assert.match(lib, /toLowerCase\(\) !== "testimony"/, "only as a Testimony");
  assert.match(lib, /translation\.status !== "approved"/);
  // UTC day boundaries.
  const day = (await import("../app/api/_lib/bible/bibleTestimony.ts")).bibleTestimonyDay;
  assert.deepEqual(day(new Date("2026-11-29T23:59:59Z")), { start: "2026-11-29T00:00:00.000Z", resetsAt: "2026-11-30T00:00:00.000Z" });
  assert.deepEqual(day(new Date("2026-11-30T00:00:00Z")), { start: "2026-11-30T00:00:00.000Z", resetsAt: "2026-12-01T00:00:00.000Z" });
  // Hooked into the existing create_post flow (no second posting system); normal posts untouched.
  const feed = read("app/api/church/feed/route.ts");
  assert.match(feed, /if \(body\?\.bibleVerse\) \{[\s\S]*?checkBibleTestimony\(/);
  assert.match(feed, /\.\.\.\(bibleVerseRef \? \{ origin: "bible", bibleVerse: bibleVerseRef \} : \{\}\)/);
  assert.match(read("app/api/bible/testimony-limit/route.ts"), /await guardAuth\(req\)/);
});

test("composer Bible mode: existing Testimony composer, verse read-only, no photos, normal mode unchanged", () => {
  const c = read("apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx");
  assert.match(c, /const bibleMode = kind === "testimony" && String\(\(params as any\)\?\.source \|\| ""\) === "bible";/);
  assert.match(c, /editable=\{!bibleMode\}/);
  assert.match(c, /\{bibleMode \? null : \(\s*<View style=\{\[s\.card/, "images card hidden only in Bible mode");
  assert.match(c, /\.\.\.\(biblePassagePayload \? \{ biblePassage: biblePassagePayload \} : \{\}\)/);
  assert.match(c, /router\.replace\("\/\(tabs\)"\);/, "normal composer still returns Home");
  assert.match(c, /\} else if \(wasBibleModeRef\.current\) \{\s*setTitle\(""\);\s*setBody\(""\);/, "a reused composer never carries the verse into a normal testimony");
});

test("reader: action card above the tab bar; language picker sheet; Post as Testimony opens the composer", () => {
  const r = read("apps/mobile/app/(tabs)/more/bible/[book]/[chapter].tsx");
  assert.match(r, /const tabBarHeightRaw = useBottomTabBarHeight\(\);/);
  assert.match(r, /const tabBarHeight = Math\.max\(tabBarHeightRaw, insets\.bottom\);/, "above the tab bar, or the safe area when the tab bar is hidden");
  assert.match(r, /style=\{\[styles\.actionCard, \{ bottom: tabBarHeight \+ 10 \}\]\}/);
  assert.match(r, /paddingBottom: tabBarHeight \+ barSpace \+ 28/);
  assert.match(r, /pathname: "\/more\/my-church-room\/announcements\/create",[\s\S]*?source: "bible",/);
  assert.match(r, /fetchBibleTestimonyLimit\(\)/);
  assert.match(r, /<BibleLanguagePicker/);
  const chrome = read("apps/mobile/src/components/bible/BibleChrome.tsx");
  assert.match(chrome, /export function BibleLanguagePicker/);
  assert.match(chrome, /colors=\{\[BIBLE\.purple, BIBLE\.purpleDeep\]\}/, "purple Kristo header");
  assert.doesNotMatch(chrome, /BibleLanguageBar/, "the 5-in-a-row bar is gone");
});

test("Bible passage: server and app style keys match; reference + text formatting", async () => {
  const server = await import("../app/api/_lib/bible/bibleCardPresets.ts");
  const app = await import("../apps/mobile/src/lib/bible/bibleCardStyles.ts");
  assert.deepEqual([...server.BIBLE_CARD_BACKGROUND_PRESETS], [...app.BIBLE_CARD_BACKGROUND_PRESETS]);
  assert.deepEqual([...server.BIBLE_CARD_TEXT_STYLES], [...app.BIBLE_CARD_TEXT_STYLES]);
  assert.equal(server.BIBLE_PASSAGE_MAX_VERSES, 12);
  assert.equal(app.BIBLE_PASSAGE_MAX_VERSES, 12);
  assert.deepEqual(Object.keys(app.BIBLE_CARD_BACKGROUNDS), [...app.BIBLE_CARD_BACKGROUND_PRESETS]);
  const v = (...n: number[]) => n.map((x) => ({ verse: x, label: String(x) }));
  for (const f of [server.formatPassageReference, app.formatPassageReference]) {
    assert.equal(f("John", 1, v(1)), "John 1:1");
    assert.equal(f("John", 1, v(1, 2, 3, 4)), "John 1:1–4");
    assert.equal(f("John", 1, v(1, 3, 5)), "John 1:1, 3, 5");
    assert.equal(f("John", 1, v(10, 9, 1, 2, 3, 4, 6)), "John 1:1–4, 6, 9–10", "Bible order, whatever the tap order");
  }
  assert.equal(server.joinPassageText([{ verse: 3, text: "C" }, { verse: 1, text: "A" }, { verse: 2, text: "B" }]), "A B C");
  assert.equal(server.joinPassageText([{ verse: 1, text: "A" }, { verse: 5, text: "E" }]), "A … E");
  // Overlay always on, stronger for brighter photos.
  assert.ok(app.overlayForBrightness(0.9) > app.overlayForBrightness(0.5));
  assert.ok(app.overlayForBrightness(0.5) > app.overlayForBrightness(0.1));
  assert.ok(app.overlayForBrightness(0.05) >= server.BIBLE_CARD_OVERLAY_MIN);
  assert.ok(app.overlayForBrightness(1) <= server.BIBLE_CARD_OVERLAY_MAX);
  assert.equal(app.overlayForBrightness(null), 0.5);
});

test("Bible passage server rules: ≤12 verses of one chapter, all must exist, text rebuilt from DB, own media only", () => {
  const lib = read("app/api/_lib/bible/bibleTestimony.ts");
  assert.match(lib, /if \(verses\.length > BIBLE_PASSAGE_MAX_VERSES\)/);
  assert.match(lib, /verses\.length !== rawVerses\.length/, "duplicates rejected");
  assert.match(lib, /v\.verse = ANY\(\$4::int\[\]\)/);
  assert.match(lib, /if \(found\.length !== verses\.length\) return invalid/, "every selected verse must exist");
  assert.match(lib, /if \(!imageUrl \|\| !isOwnMedia\(imageUrl\)\) return null;/);
  assert.match(lib, /title: reference,\s*text: joinPassageText\(items\)/, "title + text built from the database");
  assert.match(lib, /BIBLE_TESTIMONY_DAILY_LIMIT\) \{\s*return \{ ok: false, status: 429/);
  const feed = read("app/api/church/feed/route.ts");
  assert.match(feed, /if \(body\?\.biblePassage\) \{[\s\S]*?checkBiblePassageTestimony\(/);
  assert.match(feed, /isOwnMedia: \(url\) => Boolean\(extractPublicVideoStorageKey\(url\)\)/);
  assert.match(feed, /\{ origin: "bible", biblePassage, title: biblePassageText\.title, text: biblePassageText\.text \}/);
  assert.match(feed, /\} else if \(body\?\.bibleVerse\) \{/, "old single-verse form still accepted");
});

test("feed display: shared Bible card only for origin 'bible'; old single-verse posts still render", async () => {
  const app = await import("../apps/mobile/src/lib/bible/bibleCardStyles.ts");
  assert.equal(app.bibleCardFromFeedItem({ source: "testimony", text: "A normal testimony" }), null);
  assert.equal(app.bibleCardFromFeedItem({ origin: "other", biblePassage: { passage: [{ verse: 1, text: "x" }] } }), null);
  const old = app.bibleCardFromFeedItem({ origin: "bible", text: "For God so loved", title: "John 3:16 (BSB)", bibleVerse: { verse: 16, label: "16", reference: "John 3:16", abbreviation: "BSB" } })!;
  assert.equal(old.reference, "John 3:16");
  assert.equal(old.passage[0].text, "For God so loved");
  assert.deepEqual(old.style, { text: "classic", background: { type: "color", preset: "midnight" } });
  const card = app.bibleCardFromFeedItem({
    origin: "bible",
    biblePassage: { reference: "John 1:1–2", abbreviation: "BSB", passage: [{ verse: 1, label: "1", text: "A" }, { verse: 2, label: "2", text: "B" }], style: { text: "serif", background: { type: "color", preset: "nope" } } },
  })!;
  assert.equal(card.style.text, "serif");
  assert.deepEqual(card.style.background, { type: "color", preset: "midnight" }, "unknown preset falls back safely");
  const row = read("apps/mobile/src/components/homeFeed/FeedRow.tsx");
  assert.match(row, /\) : bibleCard \? \(\s*<BibleTestimonyCard card=\{bibleCard\} size="feed" \/>\s*\) : churchRoomTextCard \? \(/);
  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  assert.match(page, /const bibleCard = layout === "text" \? bibleCardFromFeedItem\(item\) : null;/);
});

test("composer passage UI: preview, Add Verse (≤12, same chapter), Background + Add Image, Text Style; no (BSB) in title", () => {
  const c = read("apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx");
  assert.match(c, /<BibleTestimonyCard\s+card=\{bibleCard\}\s+size="preview"/);
  assert.match(c, /if \(prev\.length >= BIBLE_PASSAGE_MAX_VERSES\) \{\s*setBibleSheetNote\(`You can add up to \$\{BIBLE_PASSAGE_MAX_VERSES\} verses\.`\);/);
  assert.match(c, /fetchBibleChapter\(bibleVerse\.translationId, bibleVerse\.book, bibleVerse\.chapter\)/, "verses come from the same chapter");
  assert.match(c, /BIBLE_CARD_BACKGROUND_PRESETS\.map/);
  assert.match(c, /pickBibleBackground/);
  assert.match(c, /overlayForBrightness\(brightness\)/);
  assert.match(c, /BIBLE_CARD_TEXT_STYLES\.map/);
  assert.match(c, /verses: \[\.\.\.bibleSelected\]\.sort\(\(a, b\) => a - b\),/);
  assert.doesNotMatch(c, /shown exactly as published/);
  const r = read("apps/mobile/app/(tabs)/more/bible/[book]/[chapter].tsx");
  assert.match(r, /title: reference,/);
  assert.doesNotMatch(r, /title: `\$\{reference\} \(/);
});

test("Bible card background photo is never treated as post media (renders as the Bible card)", async () => {
  const app = await import("../apps/mobile/src/lib/bible/bibleCardStyles.ts");
  const nested = app.bibleCardFromFeedItem({ id: "x", payload: { origin: "bible", biblePassage: { reference: "John 1:1", abbreviation: "BSB", passage: [{ verse: 1, label: "1", text: "A" }], style: { text: "bold", background: { type: "image", imageUrl: "http://h/x.jpg", overlay: 0.6 } } } } })!;
  assert.equal(nested.reference, "John 1:1");
  assert.deepEqual(nested.style.background, { type: "image", imageUrl: "http://h/x.jpg", overlay: 0.6 });
  const utils = read("apps/mobile/src/components/homeFeed/homeFeedUtils.ts");
  assert.match(utils, /if \(isBibleTestimonyPost\(row\) \|\| isBibleTestimonyPost\(item\)\) return \[\];/);
  assert.match(utils, /export function resolvePostImageUri\(item: any\) \{\s*if \(isBibleTestimonyPost\(item\)/);
});

test("Bible card redesign: book/chapter hierarchy, verse label, older posts get book + chapter", async () => {
  const app = await import("../apps/mobile/src/lib/bible/bibleCardStyles.ts");
  const v = (...n: number[]) => n.map((x) => ({ verse: x, label: String(x) }));
  assert.equal(app.bibleCardVersesLabel(v(16)), "Verse 16");
  assert.equal(app.bibleCardVersesLabel(v(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)), "Verses 1–10");
  assert.equal(app.bibleCardVersesLabel(v(1, 3, 5)), "Verses 1, 3, 5");
  assert.deepEqual(app.splitBibleReference("1 Corinthians 13:4–7"), { bookName: "1 Corinthians", chapter: 13 });
  const old = app.bibleCardFromFeedItem({ origin: "bible", text: "For God so loved", title: "John 3:16 (BSB)", bibleVerse: { verse: 16, label: "16" } })!;
  assert.equal(old.reference, "John 3:16", "(BSB) never shown as part of the reference");
  assert.equal(old.bookName, "John");
  assert.equal(old.chapter, 3);
  const p = app.bibleCardFromFeedItem({ origin: "bible", biblePassage: { bookName: "Genesis", chapter: 16, reference: "Genesis 16:1–2", passage: [{ verse: 1, label: "1", text: "A" }, { verse: 2, label: "2", text: "B" }] } })!;
  assert.equal(p.bookName, "Genesis");
  assert.equal(p.chapter, 16);

  const card = read("apps/mobile/src/components/bible/BibleTestimonyCard.tsx");
  assert.match(card, /\{card\.bookName\.toUpperCase\(\)\}/, "book name is the main heading");
  assert.match(card, /const meta = bibleCardMetaLabel\(card\.chapter, card\.passage, card\.language \|\| "en"\);/);
  assert.match(card, /const \[expanded, setExpanded\] = useState\(false\);/, "Read more is local state only");
  assert.match(card, /const foldable = fullHeight > collapsedHeight \+ 4;/, "short passages get no Read more");
  assert.match(card, /\{expanded \? "Read less" : "Read more"\}/);
  assert.match(card, /<MaskedView/, "folded passage fades out at the bottom");
  assert.match(card, /preview: \{ book: 26, meta: 12, text: 16, lines: 6 \}/);
  assert.match(card, /page: \{ book: 34, meta: 14, text: 19, lines: 7 \}/);
  assert.match(card, /abbr: \{ color: "rgba\(255,255,255,0\.35\)", fontSize: 10/, "translation stays a tiny tag");
  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  assert.match(page, /size="page"[\s\S]{0,160}maxExpandedHeight=\{Math\.round\(height \* 0\.5\)\}[\s\S]{0,80}innerScrollTouchRef\.current = true;/, "expanded passage scrolls inside the card, same rule as text posts");
});

test("composer redesign: Bible text shown once (preview), compact Passage controls, no Title card in Bible mode", () => {
  const c = read("apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx");
  assert.doesNotMatch(c, /bibleCard\.passage\.map\(\(v\) => \(\s*<Text key=\{v\.verse\} style=\{\[s\.input/, "no second full copy of the verses");
  assert.match(c, /\{bibleMode \? null : \(\s*<View style=\{\[s\.card, \{ borderColor: accentBorder, shadowColor: accent \}\]\} >\s*<Text style=\{t\.label\}>Title<\/Text>/);
  assert.match(c, /\{bibleMode \? "Passage" : kind === "testimony" \? "Testimony"/);
  assert.match(c, /`\$\{bibleSelected\.length\} verses selected`/);
  assert.match(c, /accessibilityLabel="Add verse"/);
  assert.match(c, /accessibilityLabel="Edit selection"/);
  // Order: Preview → Passage → Background → Text Style.
  const iPreview = c.search(/<BibleTestimonyCard\s+card=\{bibleCard\}\s+size="preview"/);
  const iPassage = c.indexOf('{bibleMode ? "Passage"');
  const iBackground = c.indexOf("<Text style={t.label}>Background</Text>");
  const iStyle = c.indexOf("<Text style={t.label}>Text Style</Text>");
  assert.ok(iPreview > 0 && iPreview < iPassage && iPassage < iBackground && iBackground < iStyle);
});

test("round 5: Post only for church members (same membership truth), Create Bible Post, BIBLE badge, server keeps Bible posts photo-free", () => {
  const r = read("apps/mobile/app/(tabs)/more/bible/[book]/[chapter].tsx");
  assert.match(r, /const \[canPost, setCanPost\] = useState\(\(\) => userHasActiveChurchMembership\(getSessionSync\(\)\)\);/, "same membership helper as Testimony/comments");
  assert.match(r, /\{canPost \? \(\s*<ActionButton\s*icon="create-outline"\s*label="Post"/, "Post hidden without a church");
  assert.doesNotMatch(r, /label="Testimony"/);
  assert.doesNotMatch(r, /Join a church to post testimonies/, "no after-tap 'join a church' message: the button is simply not there");
  assert.match(r, /setCanPost\(userHasActiveChurchMembership\(getSessionSync\(\)\)\);/, "re-read on focus");
  // Scroll stability in the reader.
  assert.match(r, /const barSpace = 138;/, "bottom space constant: no jump when the action card opens/closes");
  assert.match(r, /const overlap = vy \+ vh \+ 14 - cardTop;/);
  assert.match(r, /listRef\.current\?\.scrollToOffset\(\{ offset: scrollYRef\.current \+ delta, animated: true \}\)/);
  assert.match(r, /showToast\("Bible post published"\)/);

  const c = read("apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx");
  assert.match(c, /\{bibleMode \? "Create Bible Post" : `Create/);
  assert.doesNotMatch(c, /Post as Testimony/);
  assert.match(c, /const bibleBlocked = bibleMode && !userHasActiveChurchMembership\(getSessionSync\(\)\);/, "no composer by direct link without a church");
  assert.match(c, /if \(bibleBlocked\) return <View/);
  assert.match(c, /if \(composerScrollYRef\.current > top\) composerScrollRef\.current\?\.scrollTo\(\{ y: top, animated: true \}\);/, "Read less keeps the preview in view");

  const page = read("apps/mobile/src/components/videoLinks/ChurchRoomFeedPage.tsx");
  assert.match(page, /const badge = bibleCard \? \{ label: "BIBLE", color: "#D9B35F" \} : \{ label: accent\.label, color: accent\.color \};/, "normal posts keep their badge");
  const utils = read("apps/mobile/src/components/homeFeed/homeFeedUtils.ts");
  assert.match(utils, /if \(isBibleTestimonyPost\(item\)\) return "BIBLE";\s*const kind = resolveFeedPostKind\(item\);\s*if \(kind === "testimony"\) return "TESTIMONY";/);
  const card = read("apps/mobile/src/components/bible/BibleTestimonyCard.tsx");
  assert.match(card, /LayoutAnimation\.configureNext\(/, "smooth Read more / Read less");

  const feed = read("app/api/church/feed/route.ts");
  assert.match(feed, /if \(isBibleOriginFeedItem\(item\)\) return \{ repaired: false as const \};/, "server image repair never turns a Bible background into post media");
  assert.match(feed, /function applyFeedPostImageEnrichment\(item: any\) \{\s*if \(isBibleOriginFeedItem\(item\)\)/);
  // No church = no post: create_post goes through guard() → requireActiveMembership.
  assert.match(feed, /: await guard\(req\);/);
  const rbac = read("app/api/_lib/rbac.ts");
  assert.match(rbac, /export async function guard\(req: NextRequest, roles\?: Role\[\]\): Promise<GuardContext \| NextResponse> \{\s*const ctxOrRes = await requireActiveMembership\(req\);/);
});

test("card labels follow the translation language; book name/reference unchanged", async () => {
  const app = await import("../apps/mobile/src/lib/bible/bibleCardStyles.ts");
  const v = (...n: number[]) => n.map((x) => ({ verse: x, label: String(x) }));
  assert.equal(app.bibleCardLanguage("en-bsb"), "en");
  assert.equal(app.bibleCardLanguage("fr-lsg"), "fr");
  assert.equal(app.bibleCardLanguage("es-rv1909"), "es");
  assert.equal(app.bibleCardLanguage("sw-onmm"), "sw");
  assert.equal(app.bibleCardLanguage("rn-okcb"), "rn");
  assert.equal(app.bibleCardLanguage("xx-unknown"), "en");
  assert.equal(app.bibleCardMetaLabel(16, v(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), "en"), "Chapter 16 · Verses 1–10");
  assert.equal(app.bibleCardMetaLabel(1, v(1, 2, 3, 4, 5, 6, 7, 8, 9), "fr"), "Chapitre 1 · Versets 1–9");
  assert.equal(app.bibleCardMetaLabel(3, v(16), "fr"), "Chapitre 3 · Verset 16");
  assert.equal(app.bibleCardMetaLabel(3, v(16, 17), "es"), "Capítulo 3 · Versículos 16–17");
  assert.equal(app.bibleCardMetaLabel(3, v(16), "sw"), "Sura 3 · Mstari 16");
  assert.equal(app.bibleCardMetaLabel(3, v(1, 3), "sw"), "Sura 3 · Mistari 1, 3");
  assert.equal(app.bibleCardMetaLabel(3, v(1, 2), "rn"), "Igice 3 · Imirongo 1–2");
  const fr = app.bibleCardFromFeedItem({ origin: "bible", biblePassage: { translationId: "fr-lsg", bookName: "Genèse", chapter: 1, reference: "Genèse 1:1–2", passage: [{ verse: 1, label: "1", text: "A" }, { verse: 2, label: "2", text: "B" }] } })!;
  assert.equal(fr.language, "fr");
  assert.equal(fr.bookName, "Genèse", "book name kept as printed");
  assert.equal(fr.reference, "Genèse 1:1–2");
  const en = app.bibleCardFromFeedItem({ origin: "bible", biblePassage: { translationId: "en-bsb", bookName: "John", chapter: 1, reference: "John 1:1", passage: [{ verse: 1, label: "1", text: "A" }] } })!;
  assert.equal(en.language, "en");
  const c = read("apps/mobile/app/(tabs)/more/my-church-room/announcements/create.tsx");
  assert.match(c, /language: bibleCardLanguage\(bibleVerse\?\.translationId\),/, "composer preview uses the same labels");
});
