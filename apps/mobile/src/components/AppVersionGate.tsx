import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  currentAppPlatform,
  effectivePolicy,
  fetchPolicy,
  openStoreListing,
  readCachedPolicy,
  readInstalledApp,
} from "@/src/lib/appVersion/appVersionPolicy";
import { evaluateVersionPolicy, type AppVersionPolicy } from "@/src/lib/appVersion/appVersionRules";

/**
 * App Version Control gate (root of the app, before login too).
 * While an update is required, ONLY the Update Required screen is mounted: the app's screens,
 * session, deep-link and notification targets are not rendered at all, so nothing can open behind
 * it. No dismiss. Android Back is swallowed. Every return to the foreground re-checks the policy.
 */
export function AppVersionGate({ children }: { children: React.ReactNode }) {
  const platform = currentAppPlatform();
  const installed = useRef(readInstalledApp()).current;
  const [ready, setReady] = useState(platform === null); // web/unknown platform: never gated
  const [blockedBy, setBlockedBy] = useState<AppVersionPolicy | null>(null);
  const [checking, setChecking] = useState(false);
  const inFlight = useRef(false);

  const check = useCallback(async () => {
    if (!platform || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    try {
      const [cached, fresh] = await Promise.all([readCachedPolicy(platform), fetchPolicy(platform)]);
      const { policy, source } = effectivePolicy(fresh, cached);
      const decision = evaluateVersionPolicy(policy, installed);
      console.log("KRISTO_APP_VERSION_CHECK", {
        platform,
        source,
        installed,
        minVersion: policy?.minVersion || null,
        minBuild: policy?.minBuild || 0,
        forceUpdate: policy?.forceUpdate === true,
        blocked: decision.blocked,
        reason: decision.reason,
      });
      setBlockedBy(decision.blocked ? policy : null);
    } finally {
      inFlight.current = false;
      setChecking(false);
      setReady(true);
    }
  }, [platform, installed]);

  // Start: a cached block applies at once (no flash of the app), then the server is asked.
  useEffect(() => {
    if (!platform) return;
    let alive = true;
    void readCachedPolicy(platform).then((cached) => {
      if (!alive) return;
      const decision = evaluateVersionPolicy(cached?.policy ?? null, installed);
      if (decision.blocked) setBlockedBy(cached!.policy);
      setReady(true);
      void check();
    });
    return () => {
      alive = false;
    };
  }, [platform, installed, check]);

  // Back in the foreground (e.g. after visiting the store): re-check immediately.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => sub.remove();
  }, [check]);

  // Android Back can never leave the Update Required screen into the app.
  useEffect(() => {
    if (!blockedBy) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [blockedBy]);

  if (!ready) return <View style={styles.blank} />;
  if (blockedBy && platform) {
    return (
      <UpdateRequiredScreen
        policy={blockedBy}
        installedVersion={installed.version}
        installedBuild={installed.build}
        checking={checking}
        onUpdate={() => void openStoreListing(platform, blockedBy.storeUrl)}
      />
    );
  }
  return <>{children}</>;
}

function UpdateRequiredScreen({
  policy,
  installedVersion,
  installedBuild,
  checking,
  onUpdate,
}: {
  policy: AppVersionPolicy;
  installedVersion: string | null;
  installedBuild: number | null;
  checking: boolean;
  onUpdate: () => void;
}) {
  const insets = useSafeAreaInsets();
  const required = [
    policy.minVersion ? `${policy.minVersion} or newer` : "",
    policy.minBuild > 0 ? `build ${policy.minBuild}+` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const installedText = `${installedVersion || "Unknown"}${installedBuild ? ` (build ${installedBuild})` : ""}`;

  return (
    <View style={styles.screen} accessibilityViewIsModal>
      <LinearGradient colors={["#24103A", "#130A22", "#07050C"]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={["rgba(217,179,95,0.18)", "transparent"]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.content, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 28 }]}>
        <View style={styles.iconWrap}>
          <Image source={require("../../assets/icon.png")} style={styles.icon} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Update Required
        </Text>
        <Text style={styles.message}>
          {policy.message || "A newer version of Kristo App is required to continue. Please update to keep using the app."}
        </Text>

        <View style={styles.versions}>
          <View style={styles.versionRow}>
            <Text style={styles.versionLabel}>Installed</Text>
            <Text style={styles.versionValue}>{installedText}</Text>
          </View>
          <View style={styles.rule} />
          <View style={styles.versionRow}>
            <Text style={styles.versionLabel}>Required</Text>
            <Text style={[styles.versionValue, styles.required]}>{required || "Latest version"}</Text>
          </View>
        </View>

        <View style={{ flex: 1 }} />

        <Pressable
          onPress={onUpdate}
          style={({ pressed }) => [styles.button, pressed ? { opacity: 0.9, transform: [{ scale: 0.99 }] } : null]}
          accessibilityRole="button"
          accessibilityLabel="Update Now"
        >
          <Ionicons name="download-outline" size={20} color="#1A1206" />
          <Text style={styles.buttonText}>Update Now</Text>
        </Pressable>
        <View style={styles.hintRow}>
          {checking ? <ActivityIndicator size="small" color="rgba(243,217,139,0.8)" /> : null}
          <Text style={styles.hint}>After updating, return to Kristo App — it checks again automatically.</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: "#07050C" },
  screen: { flex: 1, backgroundColor: "#07050C" },
  content: { flex: 1, paddingHorizontal: 26, alignItems: "center" },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: 26,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(243,217,139,0.45)",
    marginBottom: 26,
  },
  icon: { width: "100%", height: "100%" },
  title: { color: "#FFFFFF", fontSize: 28, fontWeight: "800", letterSpacing: 0.2, textAlign: "center" },
  message: { color: "rgba(255,255,255,0.78)", fontSize: 16, lineHeight: 24, textAlign: "center", marginTop: 12 },
  versions: {
    alignSelf: "stretch",
    marginTop: 30,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 6,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(217,179,95,0.22)",
  },
  versionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  versionLabel: { color: "rgba(255,255,255,0.6)", fontSize: 14, fontWeight: "600" },
  versionValue: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  required: { color: "#F3D98B" },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: "rgba(255,255,255,0.12)" },
  button: {
    alignSelf: "stretch",
    height: 54,
    borderRadius: 27,
    backgroundColor: "#E9C46A",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  buttonText: { color: "#1A1206", fontSize: 17, fontWeight: "800", letterSpacing: 0.3 },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  hint: { color: "rgba(255,255,255,0.5)", fontSize: 12.5, textAlign: "center", flexShrink: 1 },
});
