import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BIBLE, BibleHeader, BibleIconButton, BibleLanguagePicker, BibleNotice, BibleScreen } from "@/src/components/bible/BibleChrome";
import type { BibleLanguageInfo } from "@/src/lib/bible/bibleApi";
import { formatBibleReference, resolvePositionInTranslation } from "@/src/lib/bible/bibleNavigation";
import { setBibleLanguage } from "@/src/lib/bible/bibleStore";
import { useBibleLanguages } from "@/src/lib/bible/useBibleLanguages";

/**
 * More → Bible (Phase 1): language bar, continue reading, books (Old / New Testament).
 * Native Kristo screens; texts come from Kristo's own backend (openly licensed translations).
 */
export default function BibleHomeScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const { languages, current, loading, error, reload, bible } = useBibleLanguages();
  const [testament, setTestament] = useState<"OT" | "NT">("OT");
  const [notice, setNotice] = useState("");

  const translation = current?.translation || null;
  const books = useMemo(() => (translation?.books || []).filter((b) => b.testament === testament), [translation, testament]);

  // Continue reading, in the chosen language (same book / chapter / verse).
  const lastRead = bible.lastRead;
  const continueTarget =
    lastRead && translation
      ? resolvePositionInTranslation(lastRead, translation.id, translation.books)
      : null;
  const continueBook = continueTarget ? translation?.books.find((b) => b.book === continueTarget.book) : null;

  const onLanguage = (language: BibleLanguageInfo) => {
    if (!language.translation?.available) {
      setNotice(`${language.name} is coming soon.`);
      return;
    }
    setNotice("");
    setBibleLanguage(language.code);
  };

  const openChapter = (book: string, chapter: number, verse = 0) => {
    if (!translation) return;
    router.push({
      pathname: "/more/bible/[book]/[chapter]",
      params: { book, chapter: String(chapter), t: translation.id, ...(verse ? { v: String(verse) } : {}) },
    } as any);
  };

  return (
    <BibleScreen>
      <BibleHeader
        title="Bible"
        subtitle={translation ? translation.name : undefined}
        onBack={() => router.back()}
        right={
          languages.length ? (
            <BibleLanguagePicker
              languages={languages}
              value={current}
              onChange={onLanguage}
              onUnavailable={(l) => setNotice(`${l.name} is coming soon.`)}
            />
          ) : null
        }
      />

      <View style={styles.toolRow}>
        <Pressable
          onPress={() => router.push("/more/bible/search" as any)}
          style={({ pressed }) => [styles.searchButton, pressed ? { opacity: 0.85 } : null]}
          accessibilityRole="button"
          accessibilityLabel="Search the Bible"
        >
          <Ionicons name="search" size={15} color={BIBLE.muted} />
          <Text style={styles.searchPlaceholder}>Search the Bible</Text>
        </Pressable>
        <BibleIconButton icon="bookmark-outline" label="Saved verses" onPress={() => router.push("/more/bible/saved" as any)} />
        <BibleIconButton icon="information-circle-outline" label="Translations and licences" onPress={() => router.push("/more/bible/about" as any)} />
      </View>
      {notice ? <BibleNotice text={notice} /> : null}

      {!translation ? (
        <View style={styles.center}>
          {loading ? (
            <ActivityIndicator color={BIBLE.gold} />
          ) : (
            <>
              <Text style={styles.muted}>{error || "Bible is not available right now."}</Text>
              <Pressable onPress={() => void reload()} style={styles.retry} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + 24 }]} showsVerticalScrollIndicator={false}>
          {continueTarget && continueBook ? (
            <Pressable
              onPress={() => openChapter(continueTarget.book, continueTarget.chapter, continueTarget.verse)}
              style={({ pressed }) => [styles.continueCard, pressed ? { opacity: 0.85 } : null]}
              accessibilityRole="button"
              accessibilityLabel={`Continue reading ${formatBibleReference(continueBook.name, continueTarget.chapter, continueTarget.verse || null)}`}
            >
              <View style={styles.continueIcon}>
                <Ionicons name="book" size={18} color={BIBLE.bg} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.continueLabel}>Continue reading</Text>
                <Text style={styles.continueRef} numberOfLines={1}>
                  {formatBibleReference(continueBook.name, continueTarget.chapter, continueTarget.verse || null)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={BIBLE.goldSoft} />
            </Pressable>
          ) : null}

          <View style={styles.tabs} accessibilityRole="tablist">
            {(["OT", "NT"] as const).map((t) => (
              <Pressable
                key={t}
                onPress={() => setTestament(t)}
                style={[styles.tab, testament === t ? styles.tabActive : null]}
                accessibilityRole="tab"
                accessibilityState={{ selected: testament === t }}
              >
                <Text style={[styles.tabText, testament === t ? styles.tabTextActive : null]}>
                  {t === "OT" ? "Old Testament" : "New Testament"}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.bookList}>
            {books.map((b) => (
              <Pressable
                key={b.book}
                onPress={() =>
                  router.push({ pathname: "/more/bible/[book]", params: { book: b.book, t: translation.id } } as any)
                }
                style={({ pressed }) => [styles.bookRow, pressed ? { backgroundColor: BIBLE.surfaceStrong } : null]}
                accessibilityRole="button"
                accessibilityLabel={`${b.name}, ${b.chapters} chapters`}
              >
                <Text style={styles.bookName} numberOfLines={1}>
                  {b.name}
                </Text>
                <Text style={styles.bookChapters}>{b.chapters}</Text>
                <Ionicons name="chevron-forward" size={16} color={BIBLE.faint} />
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </BibleScreen>
  );
}

const styles = StyleSheet.create({
  toolRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 12 },
  searchButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  searchPlaceholder: { color: BIBLE.faint, fontSize: 14 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  muted: { color: BIBLE.muted, fontSize: 14, textAlign: "center" },
  retry: { borderWidth: 1, borderColor: BIBLE.gold, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 8 },
  retryText: { color: BIBLE.gold, fontWeight: "800" },
  content: { paddingHorizontal: 14, paddingTop: 14 },
  continueCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: BIBLE.goldTint,
    borderWidth: 1,
    borderColor: BIBLE.goldBorder,
    marginBottom: 14,
  },
  continueIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: BIBLE.goldSoft },
  continueLabel: { color: BIBLE.goldSoft, fontSize: 11, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  continueRef: { color: BIBLE.text, fontSize: 17, fontWeight: "800", marginTop: 2 },
  tabs: { flexDirection: "row", gap: 8, marginBottom: 10 },
  tab: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  tabActive: { borderColor: BIBLE.goldBorder, backgroundColor: BIBLE.goldTint },
  tabText: { color: BIBLE.muted, fontSize: 13, fontWeight: "700" },
  tabTextActive: { color: BIBLE.goldSoft },
  bookList: { borderRadius: 18, overflow: "hidden", backgroundColor: BIBLE.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: BIBLE.border },
  bookRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BIBLE.border,
  },
  bookName: { flex: 1, color: BIBLE.text, fontSize: 16, fontWeight: "600" },
  bookChapters: { color: BIBLE.faint, fontSize: 13, fontWeight: "700" },
});
