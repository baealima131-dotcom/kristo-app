import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Stack, router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { CINZEL_SEMIBOLD_FAMILY } from "@/src/lib/cinzelFont";
import { useKristoSession } from "@/src/lib/KristoSessionProvider";
import { queueHomeFeedWatchRequest } from "@/src/lib/homeFeedWatchRequest";
import { toRenderableImageUri } from "@/src/lib/brandedVideoPoster";
import {
  deleteChurchVideoLink,
  fetchChurchVideoLinks,
  previewChurchVideoLink,
  publishChurchVideoLink,
  setChurchVideoLinkHidden,
  type ChurchVideoLinkPreview,
  type ChurchVideoLinksList,
} from "@/src/lib/churchVideoLinksApi";

/**
 * More → Media → Video Links: the church's public YouTube / TikTok / Facebook video links.
 * Pastor: adds and manages every link. Trusted Host: adds links and manages their own.
 * Ordinary members never reach this screen (the Media card is hidden; the server answers 403).
 * A link goes to the Home Feed under the church's name and picture (→ Church Overview); a video
 * plays in the Home Watch. System Admin can still hide / delete any link (Video Link oversight).
 */

const BG = "#05070D";
const GOLD = "#D9B35F";
const TITLE_GOLD = "#F4D06F";
const TEXT_PRIMARY = "rgba(255,255,255,0.96)";
const TEXT_SECONDARY = "rgba(255,255,255,0.72)";

const PLATFORM_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  youtube: "logo-youtube",
  tiktok: "logo-tiktok",
  facebook: "logo-facebook",
};

/**
 * A link's thumbnail. "kristo:branded-poster" (the backend's marker for "no real poster") and other
 * kristo: markers are not image URLs: iOS's image loader fails on them with a red screen (Android
 * only skipped them silently). Those show Kristo's branded tile (the platform icon) instead.
 */
function LinkThumbnail({ uri, provider }: { uri: unknown; provider: string }) {
  const renderable = toRenderableImageUri(uri);
  if (renderable) {
    return <Image source={{ uri: renderable }} style={StyleSheet.absoluteFillObject} resizeMode="cover" />;
  }
  return (
    <View style={[StyleSheet.absoluteFillObject, { alignItems: "center", justifyContent: "center" }]}>
      <Ionicons name={PLATFORM_ICON[provider] || "play-circle-outline"} size={22} color="rgba(255,255,255,0.55)" />
    </View>
  );
}

export default function ChurchVideoLinksScreen() {
  const { session } = useKristoSession() as any;
  const [list, setList] = useState<ChurchVideoLinksList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<ChurchVideoLinkPreview | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "publish" | string>("");
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setList(await fetchChurchVideoLinks());
    } catch (e: any) {
      setError(String(e?.message || "Video Links hazikupatikana."));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  useEffect(() => {
    setPreview(null);
    setFormError("");
  }, [url]);

  const onPreview = useCallback(async () => {
    const value = url.trim();
    if (!value) return;
    setBusy("preview");
    setFormError("");
    try {
      setPreview(await previewChurchVideoLink(value));
    } catch (e: any) {
      setFormError(String(e?.message || "Taarifa za video hazikupatikana."));
    } finally {
      setBusy("");
    }
  }, [url]);

  const onPublish = useCallback(async () => {
    setBusy("publish");
    setFormError("");
    try {
      await publishChurchVideoLink(url.trim());
      setUrl("");
      setPreview(null);
      await load();
    } catch (e: any) {
      setFormError(String(e?.message || "Video haikuongezwa."));
    } finally {
      setBusy("");
    }
  }, [url, load]);

  const onToggleHidden = useCallback(
    async (id: string, hidden: boolean) => {
      setBusy(id);
      try {
        await setChurchVideoLinkHidden(id, hidden);
        await load();
      } catch (e: any) {
        Alert.alert("Video Links", String(e?.message || "Haikuwezekana."));
      } finally {
        setBusy("");
      }
    },
    [load]
  );

  const onDelete = useCallback(
    (id: string) => {
      Alert.alert("Futa video?", "Video hii itaondolewa kwenye Home Feed ya Kristo App.", [
        { text: "Hapana", style: "cancel" },
        {
          text: "Futa",
          style: "destructive",
          onPress: async () => {
            setBusy(id);
            try {
              await deleteChurchVideoLink(id);
              await load();
            } catch (e: any) {
              Alert.alert("Video Links", String(e?.message || "Video haikufutwa."));
            } finally {
              setBusy("");
            }
          },
        },
      ]);
    },
    [load]
  );

  // Plays in the Home Watch: queue the feed row, then go to Home (which opens it once).
  const openInWatch = useCallback(
    (id: string) => {
      const item = list?.items.find((row: any) => String(row?.id || "") === id);
      if (!item || !queueHomeFeedWatchRequest(item, "church-video-links")) return;
      router.navigate("/(tabs)" as any);
    },
    [list]
  );

  const churchId = String(list?.churchId || session?.churchId || "").trim();
  const churchName = String(list?.churchName || session?.churchName || "").trim();
  const openChurchOverview = useCallback(() => {
    if (!churchId) return;
    router.push({
      pathname: "/church-overview/[churchId]",
      params: { churchId, churchName: churchName || undefined, source: "church-video-links" },
    } as any);
  }, [churchId, churchName]);

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={s.headerBtn} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={TEXT_PRIMARY} />
        </Pressable>
        <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          Video Links
        </Text>
        <View style={s.headerSpacer} />
      </View>

      {loading && !list ? (
        <View style={s.center}>
          <ActivityIndicator color={GOLD} />
        </View>
      ) : error && !list ? (
        <View style={s.center}>
          <Ionicons name="lock-closed-outline" size={26} color={GOLD} />
          <Text style={s.mutedText}>{error}</Text>
          <Pressable onPress={() => void load()} style={s.outlineBtn}>
            <Text style={s.outlineBtnText}>Jaribu tena</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={openChurchOverview} style={s.churchRow} accessibilityRole="button" accessibilityLabel="Church Overview">
            <View style={s.churchIcon}>
              <Ionicons name="business-outline" size={18} color={GOLD} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.eyebrow}>{list?.role === "pastor" ? "Pastor" : "Trusted Host"}</Text>
              <Text style={s.churchName} numberOfLines={1}>
                {churchName || churchId || "Kanisa"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={TEXT_SECONDARY} />
          </Pressable>

          <View style={s.card}>
            <Text style={s.sectionLabel}>Ongeza video</Text>
            <Text style={s.hint}>Bandika link ya video ya umma ya YouTube, TikTok au Facebook.</Text>
            <TextInput
              value={url}
              onChangeText={setUrl}
              placeholder="https://www.tiktok.com/@kanisa/video/…"
              placeholderTextColor="rgba(255,255,255,0.35)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={s.input}
              accessibilityLabel="Video link"
            />
            {formError ? <Text style={s.errorText}>{formError}</Text> : null}
            {preview ? (
              <View style={s.previewRow}>
                <View style={s.thumb}>
                  <LinkThumbnail uri={preview.thumbnailUrl} provider={preview.provider} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.providerRow}>
                    <Ionicons name={PLATFORM_ICON[preview.provider] || "play-circle-outline"} size={14} color={GOLD} />
                    <Text style={s.providerText}>{preview.creatorName || preview.provider}</Text>
                  </View>
                  <Text style={s.rowTitle} numberOfLines={2}>
                    {preview.title || "Video"}
                  </Text>
                </View>
              </View>
            ) : null}
            <Pressable
              onPress={preview ? onPublish : onPreview}
              disabled={!url.trim() || Boolean(busy)}
              style={({ pressed }) => [s.primaryBtn, !url.trim() || busy ? s.disabled : null, pressed ? s.pressed : null]}
              accessibilityRole="button"
            >
              {busy === "preview" || busy === "publish" ? (
                <ActivityIndicator color="#07101A" />
              ) : (
                <Text style={s.primaryBtnText}>{preview ? "Ongeza kwenye Home Feed" : "Angalia video"}</Text>
              )}
            </Pressable>
          </View>

          <Text style={s.sectionLabel}>Video za kanisa ({list?.links.length ?? 0})</Text>
          {list?.links.length ? (
            list.links.map((link) => {
              const visible = !link.hidden && !link.hiddenBySystemAdmin;
              return (
                <View key={link.id} style={s.linkCard}>
                  <Pressable
                    onPress={() => (visible ? openInWatch(link.id) : undefined)}
                    style={s.previewRow}
                    accessibilityRole="button"
                    accessibilityLabel={`Open video ${link.title}`}
                  >
                    <View style={s.thumb}>
                      <LinkThumbnail uri={link.thumbnailUrl} provider={link.provider} />
                      {visible ? (
                        <View style={s.playBadge}>
                          <Ionicons name="play" size={12} color="#07101A" />
                        </View>
                      ) : null}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={s.providerRow}>
                        <Ionicons name={PLATFORM_ICON[link.provider] || "play-circle-outline"} size={14} color={GOLD} />
                        <Text style={s.providerText}>{link.creatorName || link.provider}</Text>
                      </View>
                      <Text style={s.rowTitle} numberOfLines={2}>
                        {link.title || "Video"}
                      </Text>
                      {link.hiddenBySystemAdmin ? (
                        <Text style={s.badgeText}>Imefichwa na System Admin</Text>
                      ) : link.hidden ? (
                        <Text style={s.badgeText}>Imefichwa</Text>
                      ) : null}
                    </View>
                  </Pressable>
                  {link.canManage ? (
                    <View style={s.actions}>
                      <Pressable
                        onPress={() => void onToggleHidden(link.id, !link.hidden)}
                        disabled={Boolean(busy)}
                        style={s.outlineBtn}
                        accessibilityRole="button"
                      >
                        <Text style={s.outlineBtnText}>{link.hidden ? "Onyesha" : "Ficha"}</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => onDelete(link.id)}
                        disabled={Boolean(busy)}
                        style={[s.outlineBtn, s.dangerBtn]}
                        accessibilityRole="button"
                      >
                        <Text style={[s.outlineBtnText, s.dangerText]}>Futa</Text>
                      </Pressable>
                      {busy === link.id ? <ActivityIndicator color={GOLD} /> : null}
                    </View>
                  ) : null}
                </View>
              );
            })
          ) : (
            <View style={s.emptyCard}>
              <Text style={s.mutedText}>Bado hakuna video links za kanisa.</Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  headerBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(217,179,95,0.30)",
  },
  headerSpacer: { width: 44, height: 44 },
  title: {
    flex: 1,
    textAlign: "center",
    fontFamily: CINZEL_SEMIBOLD_FAMILY,
    color: TITLE_GOLD,
    fontSize: 22,
    lineHeight: 30,
    letterSpacing: 2.6,
    textTransform: "uppercase",
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 12 },
  churchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "rgba(232,196,110,0.55)",
    backgroundColor: "rgba(8,14,24,0.92)",
  },
  churchIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(232,196,110,0.55)",
  },
  eyebrow: { color: GOLD, fontSize: 11, fontWeight: "800", letterSpacing: 1, textTransform: "uppercase" },
  churchName: { color: TEXT_PRIMARY, fontSize: 16, fontWeight: "900", marginTop: 2 },
  card: {
    padding: 14,
    gap: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "rgba(232,196,110,0.55)",
    backgroundColor: "rgba(8,14,24,0.92)",
  },
  sectionLabel: { color: GOLD, fontSize: 12, fontWeight: "900", letterSpacing: 1.2, textTransform: "uppercase" },
  hint: { color: TEXT_SECONDARY, fontSize: 13 },
  input: {
    color: TEXT_PRIMARY,
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  errorText: { color: "#FCA5A5", fontSize: 13 },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: {
    width: 96,
    height: 56,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "rgba(217,179,95,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  playBadge: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(244,201,93,0.92)" },
  providerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  providerText: { color: TEXT_SECONDARY, fontSize: 12, fontWeight: "700", flexShrink: 1 },
  rowTitle: { color: TEXT_PRIMARY, fontSize: 14, fontWeight: "800", lineHeight: 19, marginTop: 2 },
  badgeText: { color: "#FCD34D", fontSize: 11, fontWeight: "800", marginTop: 3 },
  primaryBtn: { alignItems: "center", justifyContent: "center", height: 44, borderRadius: 22, backgroundColor: "#F4C95D" },
  primaryBtnText: { color: "#07101A", fontWeight: "900", fontSize: 14 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  linkCard: {
    padding: 10,
    gap: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(232,196,110,0.40)",
    backgroundColor: "rgba(8,14,24,0.92)",
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  outlineBtn: { borderWidth: 1, borderColor: GOLD, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  outlineBtnText: { color: GOLD, fontWeight: "800", fontSize: 13 },
  dangerBtn: { borderColor: "rgba(252,165,165,0.8)" },
  dangerText: { color: "#FCA5A5" },
  mutedText: { color: TEXT_SECONDARY, fontSize: 14, textAlign: "center" },
  emptyCard: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: "rgba(255,255,255,0.10)", backgroundColor: "rgba(255,255,255,0.03)" },
});
