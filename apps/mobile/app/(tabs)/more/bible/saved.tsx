import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BIBLE, BibleHeader, BibleScreen } from "@/src/components/bible/BibleChrome";
import { formatBibleReference } from "@/src/lib/bible/bibleNavigation";
import { loadBibleState, removeBibleBookmark, useBibleState } from "@/src/lib/bible/bibleStore";

/** Saved verses (kept on this phone), newest first. */
export default function BibleSavedScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const { bookmarks } = useBibleState();
  React.useEffect(() => {
    void loadBibleState();
  }, []);

  return (
    <BibleScreen>
      <BibleHeader title="Saved verses" subtitle={bookmarks.length ? `${bookmarks.length} saved` : undefined} onBack={() => router.back()} />
      <FlatList
        data={bookmarks}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: tabBarHeight + 24, flexGrow: 1 }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="bookmark-outline" size={28} color={BIBLE.gold} />
            <Text style={styles.emptyText}>Tap a verse while reading, then Save.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/more/bible/[book]/[chapter]",
                params: { book: item.book, chapter: String(item.chapter), t: item.translationId, v: String(item.verse) },
              } as any)
            }
            style={({ pressed }) => [styles.row, pressed ? { backgroundColor: BIBLE.surfaceStrong } : null]}
            accessibilityRole="button"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.ref}>
                {formatBibleReference(item.bookName, item.chapter, item.label)} · {item.abbreviation}
              </Text>
              <Text style={styles.text} numberOfLines={3}>
                {item.text}
              </Text>
            </View>
            <Pressable
              onPress={() => removeBibleBookmark(item.id)}
              hitSlop={10}
              style={styles.remove}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${formatBibleReference(item.bookName, item.chapter, item.label)} from saved`}
            >
              <Ionicons name="close" size={16} color={BIBLE.muted} />
            </Pressable>
          </Pressable>
        )}
      />
    </BibleScreen>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingTop: 80 },
  emptyText: { color: BIBLE.muted, fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  ref: { color: BIBLE.goldSoft, fontSize: 13, fontWeight: "800", marginBottom: 4 },
  text: { color: BIBLE.textSoft, fontSize: 15, lineHeight: 22 },
  remove: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
});
