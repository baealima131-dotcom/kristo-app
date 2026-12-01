import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BIBLE, BibleHeader, BibleScreen } from "@/src/components/bible/BibleChrome";
import { useBibleLanguages } from "@/src/lib/bible/useBibleLanguages";

/**
 * Translations and licences (required): each available translation's name, licence, copyright and
 * attribution exactly as recorded with its import; languages still waiting for licence confirmation
 * are listed as coming soon.
 */
export default function BibleAboutScreen() {
  const router = useRouter();
  // Space kept clear at the bottom: the tab bar when it is shown, else the system safe area
  // (Android hides the tab bar on detail screens and the page runs under the navigation bar).
  const tabBarHeightRaw = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const tabBarHeight = Math.max(tabBarHeightRaw, insets.bottom);
  const { languages } = useBibleLanguages();

  return (
    <BibleScreen>
      <BibleHeader title="Translations & licences" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + 24 }]}>
        <Text style={styles.intro}>
          Kristo shows each Bible text exactly as published by its source. Only openly licensed translations are used.
        </Text>
        {languages.map((language) => {
          const t = language.translation;
          const available = Boolean(t?.available);
          return (
            <View key={language.code} style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.lang}>{language.label}</Text>
                <Text style={styles.langName}>{language.name}</Text>
                {!available ? <Text style={styles.soon}>Coming soon</Text> : null}
              </View>
              {t ? <Text style={styles.name}>{t.name}</Text> : null}
              {available && t ? (
                <>
                  <Text style={styles.label}>Licence</Text>
                  <Text style={styles.value}>{t.license}</Text>
                  <Text style={styles.label}>Copyright</Text>
                  <Text style={styles.value}>{t.copyright}</Text>
                  <Text style={styles.label}>Attribution</Text>
                  <Text style={styles.value}>{t.attribution}</Text>
                  {t.licenseUrl ? (
                    <Pressable onPress={() => void Linking.openURL(t.licenseUrl as string).catch(() => {})} style={styles.link} accessibilityRole="link">
                      <Ionicons name="open-outline" size={14} color={BIBLE.goldSoft} />
                      <Text style={styles.linkText} numberOfLines={1}>
                        {t.licenseUrl}
                      </Text>
                    </Pressable>
                  ) : null}
                </>
              ) : (
                <Text style={styles.value}>Not available yet — waiting for licence confirmation.</Text>
              )}
            </View>
          );
        })}
      </ScrollView>
    </BibleScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingTop: 4 },
  intro: { color: BIBLE.muted, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  card: {
    padding: 14,
    marginBottom: 10,
    borderRadius: 16,
    backgroundColor: BIBLE.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BIBLE.border,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  lang: { color: BIBLE.bg, backgroundColor: BIBLE.goldSoft, fontSize: 11, fontWeight: "800", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
  langName: { flex: 1, color: BIBLE.text, fontSize: 15, fontWeight: "700" },
  soon: { color: BIBLE.goldSoft, fontSize: 11, fontWeight: "700" },
  name: { color: BIBLE.textSoft, fontSize: 14, fontWeight: "600", marginBottom: 4 },
  label: { color: BIBLE.faint, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase", marginTop: 8 },
  value: { color: BIBLE.textSoft, fontSize: 13, lineHeight: 19, marginTop: 2 },
  link: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  linkText: { flex: 1, color: BIBLE.goldSoft, fontSize: 12 },
});
