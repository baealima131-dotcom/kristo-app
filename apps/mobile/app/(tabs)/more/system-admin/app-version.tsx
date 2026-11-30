import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ANDROID_DEFAULT_STORE_URL, type AppPlatform, type AppVersionPolicy } from "@/src/lib/appVersion/appVersionRules";
import { readInstalledApp } from "@/src/lib/appVersion/appVersionPolicy";
import { apiGet, apiPatch } from "@/src/lib/kristoApi";
import { getSessionSync } from "@/src/lib/kristoSession";
import { hasOfflineActivationRole } from "@/src/lib/offlineActivationCodes";
import { resolveSessionPlatformRole } from "@/src/lib/platformRole";

/**
 * System Admin → App Version Control. Per platform: recommended / minimum version, minimum build,
 * force update, message, store URL. Emergency OFF turns force update off at once. Every change is
 * audited on the server (who, old → new, when). System Admin only (the server enforces it too).
 */

type Form = { recommendedVersion: string; minVersion: string; minBuild: string; forceUpdate: boolean; message: string; storeUrl: string };
type AuditEntry = {
  id: string;
  platform: AppPlatform;
  actorUserId: string;
  actorName: string | null;
  oldValue: Record<string, any> | null;
  newValue: Record<string, any>;
  createdAt: string;
};

const GOLD = "#F3D98B";
const FIELD_LABELS: Record<string, string> = {
  recommended_version: "Recommended",
  min_version: "Min version",
  min_build: "Min build",
  force_update: "Force update",
  message: "Message",
  store_url: "Store URL",
};

function emptyForm(platform: AppPlatform): Form {
  return {
    recommendedVersion: "",
    minVersion: "",
    minBuild: "",
    forceUpdate: false,
    message: "",
    storeUrl: platform === "android" ? ANDROID_DEFAULT_STORE_URL : "",
  };
}

function formFrom(policy: AppVersionPolicy | undefined, platform: AppPlatform): Form {
  if (!policy) return emptyForm(platform);
  return {
    recommendedVersion: policy.recommendedVersion,
    minVersion: policy.minVersion,
    minBuild: policy.minBuild ? String(policy.minBuild) : "",
    forceUpdate: policy.forceUpdate,
    message: policy.message,
    storeUrl: policy.storeUrl || (platform === "android" ? ANDROID_DEFAULT_STORE_URL : ""),
  };
}

function describeChange(entry: AuditEntry): string {
  const oldV = entry.oldValue || {};
  const parts: string[] = [];
  for (const key of Object.keys(FIELD_LABELS)) {
    const a = oldV[key];
    const b = entry.newValue?.[key];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    const show = (v: any) => (v === true ? "ON" : v === false ? "OFF" : v === "" || v == null ? "—" : String(v));
    parts.push(`${FIELD_LABELS[key]}: ${show(a)} → ${show(b)}`);
  }
  return entry.oldValue ? parts.join("\n") || "No changes" : `Created · ${parts.join(" · ")}`;
}

export default function AppVersionControlScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowed = hasOfflineActivationRole(resolveSessionPlatformRole(getSessionSync()) || "", "System_Admin");
  const [platform, setPlatform] = useState<AppPlatform>(Platform.OS === "ios" ? "ios" : "android");
  const [policies, setPolicies] = useState<AppVersionPolicy[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [form, setForm] = useState<Form>(emptyForm(platform));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const installed = readInstalledApp();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const res: any = await apiGet("/api/system-admin/app-version");
    if (res?.ok) {
      setPolicies(res.policies || []);
      setAudit(res.audit || []);
    } else {
      setError(String(res?.error || "Could not load the version policy."));
    }
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (allowed) void load();
    }, [allowed, load])
  );

  const serverPolicy = policies.find((p) => p.platform === platform);
  useEffect(() => {
    setForm(formFrom(serverPolicy, platform));
    setNotice("");
    setError("");
  }, [platform, serverPolicy?.updatedAt]);

  const save = async (next: Form, label: string) => {
    setSaving(true);
    setError("");
    setNotice("");
    const res: any = await apiPatch("/api/system-admin/app-version", {
      platform,
      recommendedVersion: next.recommendedVersion.trim(),
      minVersion: next.minVersion.trim(),
      minBuild: next.minBuild.trim(),
      forceUpdate: next.forceUpdate,
      message: next.message.trim(),
      storeUrl: next.storeUrl.trim(),
    });
    setSaving(false);
    if (!res?.ok) {
      setError(String(res?.error || "Could not save."));
      return;
    }
    setNotice(label);
    await load();
  };

  const onSave = () => {
    if (form.forceUpdate) {
      Alert.alert(
        "Force update ON",
        `Every ${platform === "ios" ? "iPhone" : "Android"} user below ${form.minVersion || "the minimum"}${
          form.minBuild ? ` / build ${form.minBuild}` : ""
        } will be blocked until they update. Continue?`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Save", style: "destructive", onPress: () => void save(form, "Saved. Force update is ON.") },
        ]
      );
      return;
    }
    void save(form, "Saved.");
  };

  const onEmergencyOff = () => {
    if (!serverPolicy) return;
    Alert.alert("Emergency: turn force update OFF?", "Nobody will be blocked on this platform until it is turned on again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Turn OFF",
        style: "destructive",
        onPress: () => void save({ ...formFrom(serverPolicy, platform), forceUpdate: false }, "Force update turned OFF."),
      },
    ]);
  };

  if (!allowed) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Ionicons name="lock-closed-outline" size={28} color="rgba(255,255,255,0.6)" />
        <Text style={styles.muted}>System Admin only.</Text>
      </View>
    );
  }

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const platformAudit = audit.filter((a) => a.platform === platform);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>App Version Control</Text>
          <Text style={styles.subtitle}>Force users on old versions to update</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={styles.segment}>
          {(["ios", "android"] as const).map((p) => (
            <Pressable
              key={p}
              onPress={() => setPlatform(p)}
              style={[styles.segmentBtn, platform === p ? styles.segmentOn : null]}
              accessibilityRole="button"
              accessibilityState={{ selected: platform === p }}
            >
              <Ionicons name={p === "ios" ? "logo-apple" : "logo-android"} size={16} color={platform === p ? "#1A1206" : "#FFFFFF"} />
              <Text style={[styles.segmentText, platform === p ? { color: "#1A1206" } : null]}>{p === "ios" ? "iOS" : "Android"}</Text>
            </Pressable>
          ))}
        </View>

        <View style={[styles.status, serverPolicy?.forceUpdate ? styles.statusOn : null]}>
          <Ionicons
            name={serverPolicy?.forceUpdate ? "alert-circle" : "checkmark-circle"}
            size={18}
            color={serverPolicy?.forceUpdate ? "#FCA5A5" : "#86EFAC"}
          />
          <Text style={styles.statusText}>
            {loading
              ? "Loading…"
              : serverPolicy?.forceUpdate
                ? `Force update ON · min ${serverPolicy.minVersion || "—"}${serverPolicy.minBuild ? ` / build ${serverPolicy.minBuild}` : ""}`
                : serverPolicy
                  ? "Force update OFF · nobody is blocked"
                  : "No policy yet · nobody is blocked"}
          </Text>
        </View>

        {serverPolicy?.forceUpdate ? (
          <Pressable onPress={onEmergencyOff} disabled={saving} style={styles.emergency} accessibilityRole="button" accessibilityLabel="Emergency disable force update">
            <Ionicons name="power" size={16} color="#FCA5A5" />
            <Text style={styles.emergencyText}>Emergency: turn force update OFF</Text>
          </Pressable>
        ) : null}

        <View style={styles.card}>
          <Field label="Recommended version" value={form.recommendedVersion} onChange={(v) => set({ recommendedVersion: v })} placeholder="1.0.9" keyboard="numbers-and-punctuation" />
          <Field label="Minimum supported version" value={form.minVersion} onChange={(v) => set({ minVersion: v })} placeholder="1.0.8" keyboard="numbers-and-punctuation" />
          <Field
            label={platform === "ios" ? "Minimum build (CFBundleVersion)" : "Minimum versionCode"}
            value={form.minBuild}
            onChange={(v) => set({ minBuild: v.replace(/[^\d]/g, "") })}
            placeholder={platform === "ios" ? "21" : "119"}
            keyboard="number-pad"
          />
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Force update</Text>
              <Text style={styles.help}>ON blocks every user below the minimum until they update.</Text>
            </View>
            <Switch value={form.forceUpdate} onValueChange={(v) => set({ forceUpdate: v })} trackColor={{ true: "#B45309", false: "rgba(255,255,255,0.2)" }} thumbColor={form.forceUpdate ? GOLD : "#E5E7EB"} />
          </View>
          <Field label="Update message (optional)" value={form.message} onChange={(v) => set({ message: v })} placeholder="Please update to continue." multiline />
          <Field
            label={platform === "ios" ? "App Store URL" : "Google Play URL"}
            value={form.storeUrl}
            onChange={(v) => set({ storeUrl: v })}
            placeholder={platform === "ios" ? "https://apps.apple.com/app/id…" : ANDROID_DEFAULT_STORE_URL}
            keyboard="url"
          />
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <Pressable onPress={onSave} disabled={saving || loading} style={[styles.save, saving || loading ? { opacity: 0.6 } : null]} accessibilityRole="button">
          {saving ? <ActivityIndicator color="#1A1206" /> : <Text style={styles.saveText}>Save {platform === "ios" ? "iOS" : "Android"} policy</Text>}
        </Pressable>

        <Text style={styles.small}>
          This device: {installed.version || "—"} (build {installed.build ?? "—"})
        </Text>

        <Text style={styles.section}>Change history</Text>
        {platformAudit.length === 0 ? <Text style={styles.small}>No changes yet.</Text> : null}
        {platformAudit.map((entry) => (
          <View key={entry.id} style={styles.auditRow}>
            <Text style={styles.auditMeta}>
              {new Date(entry.createdAt).toLocaleString()} · {entry.actorName || entry.actorUserId}
            </Text>
            <Text style={styles.auditText}>{describeChange(entry)}</Text>
          </View>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  keyboard,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboard?: "numbers-and-punctuation" | "number-pad" | "url";
  multiline?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="rgba(255,255,255,0.3)"
        style={[styles.input, multiline ? { minHeight: 72, textAlignVertical: "top" } : null]}
        keyboardType={keyboard === "url" ? "url" : keyboard || "default"}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0F17" },
  center: { alignItems: "center", justifyContent: "center", gap: 10 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 10 },
  back: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  title: { color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
  subtitle: { color: "rgba(255,255,255,0.55)", fontSize: 12.5, marginTop: 2 },
  segment: { flexDirection: "row", gap: 8, padding: 4, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.05)" },
  segmentBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: 40, borderRadius: 12 },
  segmentOn: { backgroundColor: GOLD },
  segmentText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: "rgba(134,239,172,0.08)",
    borderWidth: 1,
    borderColor: "rgba(134,239,172,0.25)",
  },
  statusOn: { backgroundColor: "rgba(252,165,165,0.08)", borderColor: "rgba(252,165,165,0.35)" },
  statusText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700", flex: 1 },
  emergency: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(252,165,165,0.55)",
    backgroundColor: "rgba(127,29,29,0.25)",
  },
  emergencyText: { color: "#FCA5A5", fontWeight: "800", fontSize: 14 },
  card: { gap: 14, padding: 16, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.04)", borderWidth: 1, borderColor: "rgba(217,179,95,0.18)" },
  label: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "700" },
  help: { color: "rgba(255,255,255,0.5)", fontSize: 12, marginTop: 2 },
  input: {
    color: "#FFFFFF",
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 12 : 8,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.35)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
  },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  error: { color: "#FCA5A5", fontSize: 13.5, fontWeight: "600" },
  notice: { color: "#86EFAC", fontSize: 13.5, fontWeight: "700" },
  save: { height: 50, borderRadius: 25, backgroundColor: "#E9C46A", alignItems: "center", justifyContent: "center" },
  saveText: { color: "#1A1206", fontWeight: "800", fontSize: 15.5 },
  small: { color: "rgba(255,255,255,0.45)", fontSize: 12 },
  muted: { color: "rgba(255,255,255,0.6)", fontSize: 14 },
  section: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", marginTop: 8 },
  auditRow: { padding: 12, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.035)", borderWidth: 1, borderColor: "rgba(255,255,255,0.06)", gap: 4 },
  auditMeta: { color: "rgba(255,255,255,0.5)", fontSize: 11.5 },
  auditText: { color: "rgba(255,255,255,0.88)", fontSize: 13, lineHeight: 19 },
});
