import { Ionicons } from "@expo/vector-icons";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Share, StyleSheet, Text, View, type ViewToken } from "react-native";

import { BIBLE, BibleHeader, BibleLanguagePicker, BibleNotice, BibleScreen } from "@/src/components/bible/BibleChrome";
import {
  fetchBibleChapter,
  fetchBibleTestimonyLimit,
  peekBibleChapter,
  type BibleChapter,
  type BibleLanguageInfo,
  type BibleVerse,
} from "@/src/lib/bible/bibleApi";
import { formatBibleReference, formatVerseForSharing, resolvePositionInTranslation } from "@/src/lib/bible/bibleNavigation";
import {
  consumeBibleTestimonyPosted,
  isBibleBookmarked,
  setBibleLanguage,
  setBibleLastRead,
  toggleBibleBookmark,
  useBibleState,
} from "@/src/lib/bible/bibleStore";
import { useBibleLanguages } from "@/src/lib/bible/useBibleLanguages";
import { getSessionSync } from "@/src/lib/kristoSession";
import { userHasActiveChurchMembership } from "@/src/lib/homeFeedComments";

/** Shown when the server says the day's Bible testimonies are used up (same text as the server). */
const BIBLE_TESTIMONY_LIMIT_MESSAGE = "You have reached today's limit of 10 Bible posts.";

/**
 * Bible reader: one chapter. Tap a verse → Copy / Share / Save / Post (Post: church members only). The language
 * picker switches translation on the same book / chapter / verse. Where reading stopped is remembered.
 * The action bar sits above the tab bar (and the safe area), never under it.
 */
export default function BibleReaderScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const params = useLocalSearchParams<{ book?: string; chapter?: string; t?: string; v?: string }>();
  const book = String(params.book || "").toUpperCase();
  const chapterNo = Math.max(1, Number(params.chapter) || 1);
  const translationId = String(params.t || "");
  const targetVerse = Math.max(0, Number(params.v) || 0);

  const { languages } = useBibleLanguages();
  useBibleState(); // re-render when bookmarks change
  const [data, setData] = useState<BibleChapter | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<BibleVerse | null>(null);
  const [toast, setToast] = useState("");
  const [checkingLimit, setCheckingLimit] = useState(false);
  const listRef = useRef<FlatList<BibleVerse>>(null);
  // Scroll stability: the list's bottom space never changes (no jump when the action card opens or
  // closes); a tapped verse is scrolled up only as much as needed to stay above the card.
  const scrollYRef = useRef(0);
  const listWrapRef = useRef<View>(null);
  const actionCardRef = useRef<View>(null);
  const verseRefs = useRef(new Map<number, View>());
  // Post is offered only to church members — the same membership truth the Testimony flow uses
  // (the server refuses posts without an active membership anyway).
  const [canPost, setCanPost] = useState(() => userHasActiveChurchMembership(getSessionSync()));
  const topVerseRef = useRef(targetVerse);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const language = languages.find((l) => l.translation?.id === translationId) || null;

  const showToast = useCallback((text: string, ms = 2200) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), ms);
  }, []);

  useEffect(() => {
    let alive = true;
    setError("");
    setSelected(null);
    topVerseRef.current = targetVerse;
    void (async () => {
      const cached = await peekBibleChapter(translationId, book, chapterNo);
      if (cached && alive) setData(cached);
      try {
        const fresh = await fetchBibleChapter(translationId, book, chapterNo);
        if (alive) setData(fresh);
      } catch (e: any) {
        if (alive && !cached) setError(String(e?.message || "This chapter could not be loaded."));
      }
    })();
    return () => {
      alive = false;
    };
  }, [translationId, book, chapterNo, targetVerse]);

  // Back from "Create Bible Post": confirm it. Membership is re-read on every focus.
  useFocusEffect(
    useCallback(() => {
      setCanPost(userHasActiveChurchMembership(getSessionSync()));
      if (consumeBibleTestimonyPosted()) {
        setSelected(null);
        showToast("Bible post published");
      }
    }, [showToast])
  );

  /** After a verse is selected: if the action card covers it, scroll just enough to show it above. */
  const revealAboveCard = useCallback((verse: number) => {
    setTimeout(() => {
      const node = verseRefs.current.get(verse);
      const card = actionCardRef.current;
      const wrap = listWrapRef.current;
      if (!node || !card || !wrap) return;
      card.measureInWindow((_cx, cardTop) => {
        wrap.measureInWindow((_wx, listTop) => {
          node.measureInWindow((_vx, vy, _vw, vh) => {
            const overlap = vy + vh + 14 - cardTop;
            if (overlap <= 0) return;
            // Never push the verse's first line above the top of the list.
            const delta = Math.min(overlap, Math.max(0, vy - listTop - 8));
            if (delta > 0) listRef.current?.scrollToOffset({ offset: scrollYRef.current + delta, animated: true });
          });
        });
      });
    }, 60);
  }, []);

  // Opened on a verse (search, saved, continue reading, language switch): bring it into view.
  const scrolledFor = useRef("");
  useEffect(() => {
    if (!data || !targetVerse) return;
    const key = `${data.translation.id}:${data.book.book}:${data.chapter}:${targetVerse}`;
    if (scrolledFor.current === key) return;
    const index = data.verses.findIndex((v) => v.verse === targetVerse);
    if (index < 0) return;
    scrolledFor.current = key;
    setSelected(data.verses[index]);
    setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.2, animated: false }), 60);
  }, [data, targetVerse]);

  // Continue reading: the verse at the top of the screen.
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable)?.item as BibleVerse | undefined;
    if (first) topVerseRef.current = first.verse;
  }).current;
  useEffect(() => {
    if (!data) return;
    const save = () =>
      setBibleLastRead({
        translationId: data.translation.id,
        book: data.book.book,
        chapter: data.chapter,
        verse: topVerseRef.current || 0,
        bookName: data.book.name,
        abbreviation: data.translation.abbreviation,
        at: Date.now(),
      });
    save();
    const timer = setInterval(save, 4000);
    return () => {
      clearInterval(timer);
      save();
    };
  }, [data]);

  const goTo = (target: { book: string; chapter: number } | null) => {
    if (!target || !data) return;
    router.replace({
      pathname: "/more/bible/[book]/[chapter]",
      params: { book: target.book, chapter: String(target.chapter), t: data.translation.id },
    } as any);
  };

  const onLanguage = (next: BibleLanguageInfo) => {
    const nextTranslation = next.translation;
    if (!nextTranslation?.available || nextTranslation.id === translationId) return;
    const verse = selected?.verse || topVerseRef.current || 0;
    const target = resolvePositionInTranslation({ book, chapter: chapterNo, verse }, nextTranslation.id, nextTranslation.books);
    if (!target) return;
    setBibleLanguage(next.code);
    router.replace({
      pathname: "/more/bible/[book]/[chapter]",
      params: { book: target.book, chapter: String(target.chapter), t: target.translationId, ...(target.verse ? { v: String(target.verse) } : {}) },
    } as any);
  };

  const shareText = (verse: BibleVerse) =>
    data
      ? formatVerseForSharing({ text: verse.text, bookName: data.book.name, chapter: data.chapter, label: verse.label, abbreviation: data.translation.abbreviation })
      : verse.text;

  const onCopy = async () => {
    if (!selected) return;
    await Clipboard.setStringAsync(shareText(selected));
    showToast("Copied");
  };
  const onShare = async () => {
    if (!selected) return;
    try {
      await Share.share({ message: shareText(selected) });
    } catch {}
  };
  const onSave = () => {
    if (!selected || !data) return;
    const saved = toggleBibleBookmark({
      translationId: data.translation.id,
      abbreviation: data.translation.abbreviation,
      book: data.book.book,
      bookName: data.book.name,
      chapter: data.chapter,
      verse: selected.verse,
      label: selected.label,
      text: selected.text,
    });
    showToast(saved ? "Saved" : "Removed from saved");
  };

  /** Bible → Post: the Bible post composer (a Testimony post internally), starting from this verse. */
  const onPostTestimony = async () => {
    if (!selected || !data || checkingLimit) return;
    if (!userHasActiveChurchMembership(getSessionSync())) {
      setCanPost(false); // not offered without a church (the button is hidden)
      return;
    }
    setCheckingLimit(true);
    try {
      const limit = await fetchBibleTestimonyLimit();
      if (limit && limit.remaining <= 0) {
        showToast(limit.message || BIBLE_TESTIMONY_LIMIT_MESSAGE, 3200);
        return;
      }
    } finally {
      setCheckingLimit(false);
    }
    const reference = formatBibleReference(data.book.name, data.chapter, selected.label);
    router.push({
      pathname: "/more/my-church-room/announcements/create",
      params: {
        kind: "testimony",
        source: "bible",
        title: reference,
        verseText: selected.text,
        translationId: data.translation.id,
        abbreviation: data.translation.abbreviation,
        book: data.book.book,
        chapter: String(data.chapter),
        verse: String(selected.verse),
      },
    } as any);
  };

  const selectedSaved = Boolean(selected && data && isBibleBookmarked(data.translation.id, data.book.book, data.chapter, selected.verse));
  // Constant: the space under the last verse is the same with or without the action card.
  const barSpace = 138;

  return (
    <BibleScreen>
      <BibleHeader
        title={data ? `${data.book.name} ${data.chapter}` : "Bible"}
        subtitle={data ? data.translation.name : undefined}
        onBack={() => router.back()}
        right={
          languages.length ? (
            <BibleLanguagePicker
              languages={languages}
              value={language}
              onChange={onLanguage}
              onUnavailable={(l) => showToast(`${l.name} is coming soon.`)}
            />
          ) : null
        }
      />

      {!data ? (
        <View style={styles.center}>
          {error ? <Text style={styles.muted}>{error}</Text> : <ActivityIndicator color={BIBLE.gold} />}
        </View>
      ) : (
        <View ref={listWrapRef} style={{ flex: 1 }} collapsable={false}>
        <FlatList
          ref={listRef}
          onScroll={(e) => {
            scrollYRef.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={32}
          data={data.verses}
          keyExtractor={(v) => String(v.verse)}
          contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: tabBarHeight + barSpace + 28 }}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.2, animated: false }), 120);
          }}
          renderItem={({ item }) => {
            const isSelected = selected?.verse === item.verse;
            return (
              <View>
                {item.heading ? <Text style={styles.heading}>{item.heading}</Text> : null}
                <Pressable
                  ref={(node) => {
                    if (node) verseRefs.current.set(item.verse, node as unknown as View);
                    else verseRefs.current.delete(item.verse);
                  }}
                  onPress={() => {
                    if (isSelected) {
                      setSelected(null);
                      return;
                    }
                    setSelected(item);
                    revealAboveCard(item.verse);
                  }}
                  style={[styles.verse, isSelected ? styles.verseSelected : null]}
                  accessibilityRole="button"
                  accessibilityLabel={`Verse ${item.label}. ${item.text}`}
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text style={styles.verseText}>
                    <Text style={styles.verseNo}>{item.label}  </Text>
                    {item.text}
                  </Text>
                </Pressable>
              </View>
            );
          }}
          ListFooterComponent={
            <View style={styles.footer}>
              <View style={styles.navRow}>
                <Pressable
                  onPress={() => goTo(data.prev)}
                  disabled={!data.prev}
                  style={[styles.navBtn, !data.prev ? styles.navBtnOff : null]}
                  accessibilityRole="button"
                  accessibilityLabel="Previous chapter"
                >
                  <Ionicons name="chevron-back" size={16} color={BIBLE.goldSoft} />
                  <Text style={styles.navText}>Previous</Text>
                </Pressable>
                <Pressable
                  onPress={() => goTo(data.next)}
                  disabled={!data.next}
                  style={[styles.navBtn, !data.next ? styles.navBtnOff : null]}
                  accessibilityRole="button"
                  accessibilityLabel="Next chapter"
                >
                  <Text style={styles.navText}>Next</Text>
                  <Ionicons name="chevron-forward" size={16} color={BIBLE.goldSoft} />
                </Pressable>
              </View>
              {data.translation.attribution ? <Text style={styles.attribution}>{data.translation.attribution}</Text> : null}
            </View>
          }
        />
        </View>
      )}

      {toast ? (
        <View style={[styles.toastWrap, { bottom: tabBarHeight + barSpace + 12 }]} pointerEvents="none">
          <BibleNotice text={toast} />
        </View>
      ) : null}

      {selected && data ? (
        <View ref={actionCardRef} collapsable={false} style={[styles.actionCard, { bottom: tabBarHeight + 10 }]}>
          <View style={styles.actionHead}>
            <Text style={styles.actionRef} numberOfLines={1}>
              {formatBibleReference(data.book.name, data.chapter, selected.label)}
            </Text>
            <Pressable onPress={() => setSelected(null)} hitSlop={10} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={15} color={BIBLE.muted} />
            </Pressable>
          </View>
          <View style={styles.actions}>
            <ActionButton icon="copy-outline" label="Copy" onPress={() => void onCopy()} />
            <ActionButton icon="share-outline" label="Share" onPress={() => void onShare()} />
            <ActionButton icon={selectedSaved ? "bookmark" : "bookmark-outline"} label={selectedSaved ? "Saved" : "Save"} onPress={onSave} active={selectedSaved} />
            {canPost ? (
              <ActionButton
                icon="create-outline"
                label="Post"
                onPress={() => void onPostTestimony()}
                busy={checkingLimit}
                a11y="Create Bible post"
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </BibleScreen>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  active = false,
  busy = false,
  a11y,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
  busy?: boolean;
  a11y?: string;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.actionBtn, pressed ? { opacity: 0.75 } : null]} accessibilityRole="button" accessibilityLabel={a11y || label}>
      <View style={[styles.actionCircle, active ? styles.actionCircleActive : null]}>
        {busy ? <ActivityIndicator size="small" color={BIBLE.goldSoft} /> : <Ionicons name={icon} size={18} color={active ? BIBLE.bg : BIBLE.goldSoft} />}
      </View>
      <Text style={styles.actionLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  muted: { color: BIBLE.muted, fontSize: 14, textAlign: "center" },
  heading: { color: BIBLE.goldSoft, fontSize: 13, fontWeight: "800", letterSpacing: 0.4, marginTop: 16, marginBottom: 6 },
  verse: { borderRadius: 10, paddingVertical: 5, paddingHorizontal: 6, marginHorizontal: -6 },
  verseSelected: { backgroundColor: "rgba(217,179,95,0.10)" },
  verseText: { color: BIBLE.textSoft, fontSize: 18, lineHeight: 29 },
  verseNo: { color: BIBLE.gold, fontSize: 12, fontWeight: "800" },
  footer: { marginTop: 22, gap: 16 },
  navRow: { flexDirection: "row", gap: 10 },
  navBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.goldBorder,
  },
  navBtnOff: { opacity: 0.35 },
  navText: { color: BIBLE.goldSoft, fontSize: 14, fontWeight: "700" },
  attribution: { color: BIBLE.faint, fontSize: 11, lineHeight: 16, textAlign: "center" },
  toastWrap: { position: "absolute", left: 0, right: 0 },
  actionCard: {
    position: "absolute",
    left: 12,
    right: 12,
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: "#0D1220",
    borderWidth: 1,
    borderColor: "rgba(217,179,95,0.24)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 10,
  },
  actionHead: { flexDirection: "row", alignItems: "center", marginBottom: 8, paddingHorizontal: 4 },
  actionRef: { flex: 1, color: BIBLE.goldSoft, fontSize: 12, fontWeight: "800", letterSpacing: 0.4 },
  closeBtn: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  actions: { flexDirection: "row", justifyContent: "space-around" },
  actionBtn: { width: 72, alignItems: "center", gap: 5 },
  actionCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(217,179,95,0.08)",
    borderWidth: 1,
    borderColor: BIBLE.goldBorder,
  },
  actionCircleActive: { backgroundColor: BIBLE.goldSoft },
  actionLabel: { color: BIBLE.textSoft, fontSize: 11.5, fontWeight: "600" },
});
