import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BIBLE, BibleHeader, BibleScreen } from "@/src/components/bible/BibleChrome";
import { useBibleLanguages } from "@/src/lib/bible/useBibleLanguages";

/** More → Bible → a book: its chapters as a grid. */
export default function BibleBookScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const params = useLocalSearchParams<{ book?: string; t?: string }>();
  const { languages, current } = useBibleLanguages();
  const translation =
    languages.map((l) => l.translation).find((t) => Boolean(t && t.id === params.t && t.available)) || current?.translation || null;
  const book = translation?.books.find((b) => b.book === String(params.book || "").toUpperCase()) || null;

  return (
    <BibleScreen>
      <BibleHeader
        title={book?.name || "Bible"}
        subtitle={translation ? `${translation.abbreviation} · ${book ? `${book.chapters} chapters` : ""}` : undefined}
        onBack={() => router.back()}
      />
      {!translation || !book ? (
        <View style={styles.center}>
          <ActivityIndicator color={BIBLE.gold} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.grid, { paddingBottom: tabBarHeight + 24 }]} showsVerticalScrollIndicator={false}>
          {Array.from({ length: book.chapters }, (_, i) => i + 1).map((chapter) => (
            <Pressable
              key={chapter}
              onPress={() =>
                router.push({
                  pathname: "/more/bible/[book]/[chapter]",
                  params: { book: book.book, chapter: String(chapter), t: translation.id },
                } as any)
              }
              style={({ pressed }) => [styles.cell, pressed ? styles.cellPressed : null]}
              accessibilityRole="button"
              accessibilityLabel={`${book.name} chapter ${chapter}`}
            >
              <Text style={styles.cellText}>{chapter}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </BibleScreen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 14, paddingTop: 8 },
  cell: {
    width: "17.6%",
    aspectRatio: 1,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  cellPressed: { backgroundColor: BIBLE.goldTint, borderColor: BIBLE.goldBorder },
  cellText: { color: BIBLE.text, fontSize: 16, fontWeight: "700" },
});
