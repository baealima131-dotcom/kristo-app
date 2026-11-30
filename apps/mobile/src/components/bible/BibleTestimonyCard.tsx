import { Ionicons } from "@expo/vector-icons";
import MaskedView from "@react-native-masked-view/masked-view";
import { LinearGradient } from "expo-linear-gradient";
import React, { useState } from "react";
import { Image, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  BIBLE_CARD_BACKGROUNDS,
  bibleCardFont,
  bibleCardMetaLabel,
  type BibleCardPassage,
} from "@/src/lib/bible/bibleCardStyles";
import { CINZEL_SEMIBOLD_FAMILY } from "@/src/lib/cinzelFont";

type CardSize = "preview" | "feed" | "page";

const SIZES: Record<CardSize, { book: number; meta: number; text: number; lines: number }> = {
  preview: { book: 26, meta: 12, text: 16, lines: 6 },
  feed: { book: 28, meta: 13, text: 17, lines: 6 },
  page: { book: 34, meta: 14, text: 19, lines: 7 },
};

/**
 * Bible testimony card (posts with origin "bible"), used by the composer preview, the Home Feed
 * row and the vertical Church Room feed.
 * Hierarchy: BOOK (large) → "Chapter 16 · Verses 1–10" → the verses as short paragraphs with subtle
 * numbers → a tiny translation tag. Long passages start folded (≈6–7 lines, faded bottom) with
 * Read more / Read less — local display state only; the post and the Bible text are never changed.
 */
export function BibleTestimonyCard({
  card,
  size = "feed",
  style,
  maxExpandedHeight,
  onInnerScrollTouch,
  onToggle,
}: {
  card: BibleCardPassage;
  size?: CardSize;
  style?: any;
  /** Vertical feed: the expanded passage scrolls inside this height (the page itself never grows). */
  maxExpandedHeight?: number;
  /** Vertical feed: tells the page a touch belongs to the inner scroll, not to a page swipe. */
  onInnerScrollTouch?: () => void;
  /** Read more / Read less pressed (e.g. the composer keeps the folded card in view). */
  onToggle?: (expanded: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [fullHeight, setFullHeight] = useState(0);
  const dims = SIZES[size];
  const lineHeight = Math.round(dims.text * 1.55);
  const collapsedHeight = lineHeight * dims.lines;
  const foldable = fullHeight > collapsedHeight + 4;

  const font = bibleCardFont(card.style.text, Platform.OS, CINZEL_SEMIBOLD_FAMILY);
  const multi = card.passage.length > 1;
  const bg = card.style.background;
  const preset = bg.type === "color" ? BIBLE_CARD_BACKGROUNDS[bg.preset] || BIBLE_CARD_BACKGROUNDS.midnight : null;
  const meta = bibleCardMetaLabel(card.chapter, card.passage, card.language || "en");

  const verses = (
    <View
      onLayout={(e) => {
        const h = Math.ceil(e.nativeEvent.layout.height);
        if (Math.abs(h - fullHeight) > 1) setFullHeight(h);
      }}
    >
      {card.passage.map((v, i) => (
        <Text
          key={`${v.verse}-${i}`}
          style={[styles.verse, font, { fontSize: dims.text, lineHeight }, i < card.passage.length - 1 ? { marginBottom: Math.round(lineHeight * 0.35) } : null]}
        >
          {multi ? <Text style={[styles.verseNo, { fontSize: Math.max(9, Math.round(dims.text * 0.58)) }]}>{v.label}  </Text> : null}
          {v.text}
        </Text>
      ))}
    </View>
  );

  return (
    <View style={[styles.card, size === "preview" ? styles.cardPreview : size === "feed" ? styles.cardFeed : null, style]}>
      {bg.type === "image" ? (
        <>
          <Image source={{ uri: bg.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          {/* Always-on overlay (stronger for brighter photos) so the words stay readable. */}
          <LinearGradient
            colors={[`rgba(0,0,0,${Math.max(0.2, bg.overlay - 0.15)})`, `rgba(0,0,0,${bg.overlay})`, `rgba(0,0,0,${Math.min(0.85, bg.overlay + 0.15)})`]}
            locations={[0, 0.5, 1]}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <LinearGradient colors={preset!.colors} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 1 }} style={StyleSheet.absoluteFill} />
      )}

      <View style={[styles.content, size === "page" ? styles.contentPage : null]} pointerEvents="box-none">
        <Text
          style={[styles.book, font, { fontSize: dims.book, lineHeight: Math.round(dims.book * 1.15), fontWeight: card.style.text === "clean" ? "600" : "800" }]}
          numberOfLines={2}
          accessibilityRole="header"
          accessibilityLabel={card.reference}
        >
          {card.bookName.toUpperCase()}
        </Text>
        <Text style={[styles.meta, { fontSize: dims.meta }]} numberOfLines={1}>
          {meta}
        </Text>
        <View style={styles.rule} />

        {expanded && size === "page" && maxExpandedHeight ? (
          <ScrollView style={{ maxHeight: maxExpandedHeight }} nestedScrollEnabled showsVerticalScrollIndicator={false} onTouchStart={onInnerScrollTouch}>
            {verses}
          </ScrollView>
        ) : (
          <View style={!expanded ? { maxHeight: collapsedHeight, overflow: "hidden" } : null} pointerEvents="none">
            {!expanded && foldable ? (
              // Folded: the last lines fade out (alpha mask, so it works on any colour or photo).
              <MaskedView
                maskElement={
                  <LinearGradient
                    colors={["#000", "#000", "transparent"]}
                    locations={[0, Math.max(0, 1 - (lineHeight * 1.8) / collapsedHeight), 1]}
                    style={{ height: collapsedHeight }}
                  />
                }
              >
                {verses}
              </MaskedView>
            ) : (
              verses
            )}
          </View>
        )}

        <View style={styles.footer} pointerEvents="box-none">
          {foldable ? (
            <Pressable
              onPress={() => {
                // Smooth open/close (the card grows or shrinks in place; nothing else is moved).
                LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
                const next = !expanded;
                setExpanded(next);
                onToggle?.(next);
              }}
              hitSlop={10}
              style={styles.readMore}
              accessibilityRole="button"
              accessibilityLabel={expanded ? "Read less" : "Read more"}
            >
              <Text style={styles.readMoreText}>{expanded ? "Read less" : "Read more"}</Text>
              <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={14} color="#F3D98B" />
            </Pressable>
          ) : (
            <View />
          )}
          {card.abbreviation ? <Text style={styles.abbr}>{card.abbreviation}</Text> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, overflow: "hidden", backgroundColor: "#0B1A2E" },
  cardPreview: { flex: 0, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.14)" },
  cardFeed: { flex: 0, minHeight: 300 },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: 22, paddingVertical: 24 },
  contentPage: { paddingLeft: 28, paddingRight: 84, paddingTop: 84, paddingBottom: 150 },
  book: { color: "#FFFFFF", letterSpacing: 1.6 },
  meta: { color: "#F3D98B", fontWeight: "700", letterSpacing: 0.6, marginTop: 6 },
  rule: { width: 34, height: 2, borderRadius: 1, backgroundColor: "rgba(243,217,139,0.75)", marginTop: 14, marginBottom: 16 },
  verse: {
    color: "rgba(255,255,255,0.94)",
    textShadowColor: "rgba(0,0,0,0.3)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  verseNo: { color: "rgba(243,217,139,0.6)", fontWeight: "700", fontFamily: undefined, letterSpacing: 0 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, minHeight: 22 },
  readMore: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  readMoreText: { color: "#F3D98B", fontSize: 14, fontWeight: "800", letterSpacing: 0.3 },
  abbr: { color: "rgba(255,255,255,0.35)", fontSize: 10, fontWeight: "700", letterSpacing: 1 },
});
