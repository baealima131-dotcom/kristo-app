import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { BibleLanguageInfo } from "@/src/lib/bible/bibleApi";

/** Kristo premium theme for the Bible screens: Kristo purple header, deep navy page, soft gold accents. */
export const BIBLE = {
  bg: "#05070D",
  purple: "#241038",
  purpleDeep: "#170A26",
  goldRule: "rgba(245,215,120,0.38)",
  surface: "rgba(255,255,255,0.045)",
  surfaceStrong: "rgba(255,255,255,0.08)",
  border: "rgba(255,255,255,0.08)",
  gold: "#D9B35F",
  goldSoft: "#F3D98B",
  goldTint: "rgba(217,179,95,0.12)",
  goldBorder: "rgba(217,179,95,0.35)",
  text: "#FFFFFF",
  textSoft: "rgba(255,255,255,0.88)",
  muted: "rgba(255,255,255,0.58)",
  faint: "rgba(255,255,255,0.38)",
} as const;

export function BibleScreen({ children }: { children: React.ReactNode }) {
  return <View style={styles.screen}>{children}</View>;
}

/** Compact purple Kristo header: back, title (e.g. "Genèse 16"), secondary line, right-side controls. */
export function BibleHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={[BIBLE.purple, BIBLE.purpleDeep]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={[styles.header, { paddingTop: insets.top + 6 }]}
    >
      <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
        <Ionicons name="chevron-back" size={20} color={BIBLE.goldSoft} style={{ marginLeft: -2 }} />
      </Pressable>
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </LinearGradient>
  );
}

export function BibleIconButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, pressed ? { opacity: 0.75 } : null]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={17} color={BIBLE.goldSoft} />
    </Pressable>
  );
}

/**
 * The chosen language as one pill ("Français ▾"); tapping it opens a sheet with the five languages.
 * A language not available yet is listed with "Soon" and cannot be chosen.
 */
export function BibleLanguagePicker({
  languages,
  value,
  onChange,
  onUnavailable,
}: {
  languages: ReadonlyArray<BibleLanguageInfo>;
  value: BibleLanguageInfo | null;
  onChange: (language: BibleLanguageInfo) => void;
  onUnavailable?: (language: BibleLanguageInfo) => void;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.pill, pressed ? { opacity: 0.8 } : null]}
        accessibilityRole="button"
        accessibilityLabel={`Language: ${value?.name || "choose"}. Change language`}
      >
        <Text style={styles.pillText} numberOfLines={1}>
          {value?.name || "Language"}
        </Text>
        <Ionicons name="chevron-down" size={13} color={BIBLE.goldSoft} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.handle} />
            <Text style={styles.sheetTitle}>Bible language</Text>
            {languages.map((language) => {
              const available = Boolean(language.translation?.available);
              const selected = language.code === value?.code;
              return (
                <Pressable
                  key={language.code}
                  onPress={() => {
                    if (!available) {
                      onUnavailable?.(language);
                      return;
                    }
                    setOpen(false);
                    if (!selected) onChange(language);
                  }}
                  style={({ pressed }) => [styles.langRow, pressed && available ? { backgroundColor: BIBLE.surfaceStrong } : null]}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: !available }}
                  accessibilityLabel={`${language.name}${available ? "" : ", coming soon"}`}
                >
                  <View style={[styles.langCode, !available ? { opacity: 0.45 } : null]}>
                    <Text style={styles.langCodeText}>{language.label}</Text>
                  </View>
                  <View style={{ flex: 1, opacity: available ? 1 : 0.5 }}>
                    <Text style={styles.langName}>{language.name}</Text>
                    {language.translation ? (
                      <Text style={styles.langSub} numberOfLines={1}>
                        {language.translation.name}
                      </Text>
                    ) : null}
                  </View>
                  {!available ? (
                    <Text style={styles.soon}>Soon</Text>
                  ) : selected ? (
                    <Ionicons name="checkmark-circle" size={20} color={BIBLE.goldSoft} />
                  ) : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function BibleNotice({ text }: { text: string }) {
  return (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Ionicons name="information-circle-outline" size={15} color={BIBLE.goldSoft} />
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BIBLE.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: BIBLE.goldRule,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(245,215,120,0.45)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  headerText: { flex: 1, minWidth: 0 },
  title: { color: BIBLE.text, fontSize: 18, fontWeight: "800", letterSpacing: 0.2 },
  subtitle: { color: "rgba(255,255,255,0.62)", fontSize: 12, marginTop: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.goldBorder,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    maxWidth: 140,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.07)",
    borderWidth: 1,
    borderColor: BIBLE.goldBorder,
  },
  pillText: { color: BIBLE.goldSoft, fontSize: 13, fontWeight: "700" },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    backgroundColor: "#0A0F1C",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: "rgba(217,179,95,0.24)",
  },
  handle: { alignSelf: "center", width: 36, height: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)", marginBottom: 10 },
  sheetTitle: { color: BIBLE.text, fontSize: 16, fontWeight: "800", marginBottom: 6 },
  langRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 58,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  langCode: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BIBLE.goldTint,
    borderWidth: 1,
    borderColor: BIBLE.goldBorder,
  },
  langCodeText: { color: BIBLE.goldSoft, fontSize: 12, fontWeight: "800" },
  langName: { color: BIBLE.text, fontSize: 16, fontWeight: "700" },
  langSub: { color: BIBLE.muted, fontSize: 12, marginTop: 1 },
  soon: { color: BIBLE.goldSoft, fontSize: 12, fontWeight: "700", opacity: 0.8 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "#141A28",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.goldBorder,
  },
  noticeText: { flex: 1, color: BIBLE.textSoft, fontSize: 13, lineHeight: 18 },
});
