import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BIBLE, BibleHeader, BibleScreen } from "@/src/components/bible/BibleChrome";
import { searchBible, type BibleSearchResult } from "@/src/lib/bible/bibleApi";
import { formatBibleReference } from "@/src/lib/bible/bibleNavigation";
import { useBibleLanguages } from "@/src/lib/bible/useBibleLanguages";

/** Search the Bible in the chosen language (case- and accent-insensitive). */
export default function BibleSearchScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const { current } = useBibleLanguages();
  const translation = current?.translation || null;
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [results, setResults] = useState<BibleSearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const run = async () => {
    const q = query.trim();
    if (!translation || q.length < 2) {
      setError(q.length < 2 ? "Type at least 2 letters." : "");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await searchBible(translation.id, q);
      setResults(res.results);
      setTotal(res.total);
      setSearched(q);
    } catch (e: any) {
      setError(String(e?.message || "Search is not available right now."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <BibleScreen>
      <BibleHeader
        title="Search"
        subtitle={translation ? `${translation.name} · ${translation.abbreviation}` : undefined}
        onBack={() => router.back()}
      />
      <View style={styles.searchBox}>
        <Ionicons name="search" size={16} color={BIBLE.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void run()}
          placeholder="Search words or phrases"
          placeholderTextColor={BIBLE.faint}
          style={styles.input}
          returnKeyType="search"
          autoCorrect={false}
          autoFocus
          accessibilityLabel="Search the Bible"
        />
        {loading ? <ActivityIndicator color={BIBLE.gold} size="small" /> : null}
      </View>

      {error ? <Text style={styles.info}>{error}</Text> : null}
      {searched && !loading && !error ? (
        <Text style={styles.info}>
          {total === 0 ? `No verses found for “${searched}”.` : total > results.length ? `First ${results.length} of ${total} verses` : `${total} verse${total === 1 ? "" : "s"}`}
        </Text>
      ) : null}

      <FlatList
        data={results}
        keyExtractor={(r) => `${r.book}:${r.chapter}:${r.verse}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: tabBarHeight + 24 }}
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              translation &&
              router.push({
                pathname: "/more/bible/[book]/[chapter]",
                params: { book: item.book, chapter: String(item.chapter), t: translation.id, v: String(item.verse) },
              } as any)
            }
            style={({ pressed }) => [styles.result, pressed ? { backgroundColor: BIBLE.surfaceStrong } : null]}
            accessibilityRole="button"
          >
            <Text style={styles.ref}>{formatBibleReference(item.bookName, item.chapter, item.label)}</Text>
            <Text style={styles.text} numberOfLines={4}>
              {item.text}
            </Text>
          </Pressable>
        )}
      />
    </BibleScreen>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: BIBLE.surfaceStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.goldBorder,
  },
  input: { flex: 1, color: BIBLE.text, fontSize: 15, paddingVertical: 0 },
  info: { color: BIBLE.muted, fontSize: 13, marginHorizontal: 16, marginTop: 10, marginBottom: 4 },
  result: {
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  ref: { color: BIBLE.goldSoft, fontSize: 13, fontWeight: "800", marginBottom: 4 },
  text: { color: BIBLE.textSoft, fontSize: 15, lineHeight: 22 },
});
