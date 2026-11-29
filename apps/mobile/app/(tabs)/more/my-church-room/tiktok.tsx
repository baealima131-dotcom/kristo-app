import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { clearTikTokFeedReturnPost } from "../../../video-links/index";

/**
 * My Church Room → Share Control → TikTok (Phase 1, honest status screen).
 *
 * Kristo App uses TikTok only through public embeds today (official Embed Player and creator embed).
 * A real TikTok account connection needs TikTok Login Kit (OAuth), a server-side client secret and
 * TikTok's integration approval — none of which is enabled. So this screen shows the true status
 * ("Not connected"), a Connect button that is visibly disabled with the reason, and the TikTok tools
 * that work today. No OAuth, no Login Kit, no scopes, no tokens, no fake connection.
 */

const BG = "#05070D";
const GOLD = "#D9B35F";
const TEXT = "#FFFFFF";
const MUTED = "rgba(255,255,255,0.66)";

/** Account connection is off until TikTok approves the integration (no OAuth in this build). */
export const TIKTOK_ACCOUNT_CONNECTION_ENABLED = false;

export default function ChurchTikTokScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={s.backButton} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={TEXT} />
        </Pressable>
        <Text style={s.headerTitle} accessibilityRole="header">
          TikTok
        </Text>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={["#161229", "#0B0A16"]} style={s.statusCard}>
          <View style={s.logoCircle}>
            <Ionicons name="logo-tiktok" size={30} color={TEXT} />
          </View>
          <Text style={s.statusLabel}>TIKTOK ACCOUNT</Text>
          <View style={s.statusRow} accessible accessibilityLabel="TikTok account status: not connected">
            <View style={s.statusDot} />
            <Text style={s.statusValue}>Not connected</Text>
          </View>

          <View
            style={s.connectButton}
            accessible
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
            accessibilityLabel="Connect TikTok, not available yet"
          >
            <Ionicons name="link" size={18} color="rgba(255,255,255,0.45)" />
            <Text style={s.connectText}>Connect TikTok</Text>
            <View style={s.soonChip}>
              <Text style={s.soonText}>Soon</Text>
            </View>
          </View>

          <Text style={s.explain}>
            Connecting a TikTok account will be enabled after TikTok approves Kristo App's integration. Until
            then Kristo only shows public TikTok videos through TikTok's official embed — nothing is connected
            and no TikTok login is requested.
          </Text>
        </LinearGradient>

        <Text style={s.sectionTitle}>Available now</Text>

        <ToolRow
          icon="link-outline"
          title="Church Video Links"
          subtitle="Add public TikTok, YouTube or Facebook videos for your church (Pastors and Trusted Hosts)."
          onPress={() => router.push("/more/media/video-links" as any)}
        />
        <ToolRow
          icon="play-circle-outline"
          title="Open video feed"
          subtitle="Full-screen feed with TikTok videos and your church's testimonies and announcements."
          onPress={() => {
            clearTikTokFeedReturnPost();
            router.push("/video-links" as any);
          }}
        />
      </ScrollView>
    </View>
  );
}

function ToolRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.toolRow, pressed ? { opacity: 0.85 } : null]}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
    >
      <View style={s.toolIcon}>
        <Ionicons name={icon} size={22} color={GOLD} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.toolTitle}>{title}</Text>
        <Text style={s.toolSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={MUTED} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 10 },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  headerTitle: { color: TEXT, fontSize: 18, fontWeight: "800" },
  content: { paddingHorizontal: 16, paddingTop: 10 },
  statusCard: {
    alignItems: "center",
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 22,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#000000",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  statusLabel: { color: MUTED, fontSize: 11, fontWeight: "800", letterSpacing: 1.4, marginTop: 16 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  statusDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "rgba(255,255,255,0.35)" },
  statusValue: { color: TEXT, fontSize: 20, fontWeight: "800" },
  connectButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "stretch",
    minHeight: 52,
    borderRadius: 16,
    marginTop: 20,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  connectText: { color: "rgba(255,255,255,0.45)", fontSize: 16, fontWeight: "800" },
  soonChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: "rgba(217,179,95,0.16)" },
  soonText: { color: GOLD, fontSize: 11, fontWeight: "800" },
  explain: { color: MUTED, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 14 },
  sectionTitle: { color: "rgba(255,255,255,0.62)", fontSize: 11, fontWeight: "800", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 26, marginBottom: 10, marginLeft: 4 },
  toolRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 76,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  toolIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(217,179,95,0.10)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(217,179,95,0.30)" },
  toolTitle: { color: TEXT, fontSize: 16, fontWeight: "700" },
  toolSubtitle: { color: MUTED, fontSize: 13, lineHeight: 18, marginTop: 2 },
});
