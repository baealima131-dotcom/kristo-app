import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { QrCodeView } from "@/src/components/qr/QrCodeView";
import { fetchChurchPublicProfile } from "@/src/lib/churchProfileApi";
import { getApiBase } from "@/src/lib/kristoApi";
import { buildKristoQrUrl, kristoQrScanError, parseKristoQr, type KristoQrKind } from "@/src/lib/kristoQr";
import { lookupKristoQrChurch, lookupKristoQrUser } from "@/src/lib/kristoQrApi";
import { getSessionSync } from "@/src/lib/kristoSession";

/**
 * Kristo QR shortcuts (Phase 1, in-app only), opened by a long-press on the Church or Me tab.
 * - Church: My Church QR (only with a church) + Scan Church QR → Church Overview (Send Request
 *   follows the existing rules there).
 * - Me: My QR + Scan User QR → the member's public profile with Message (existing DM thread reused).
 * Everything is a modal over the tabs (the tabs stay mounted). The scanner accepts only the exact
 * Kristo QR format and asks the backend before navigating; it never opens a scanned URL.
 */

const GOLD = "#F4D06F";
const PURPLE_TOP = "#241038";
const PURPLE_BOTTOM = "#120A1E";
const TEXT = "#FFFFFF";
const MUTED = "rgba(255,255,255,0.66)";
const FAINT = "rgba(255,255,255,0.44)";
const CARD = "rgba(255,255,255,0.06)";
const CARD_BORDER = "rgba(255,255,255,0.10)";
const RETRY_AFTER_MS = 1600;
const SUCCESS_HOLD_MS = 420;
const FRAME = 256;

type Step = "menu" | "show" | "scan";

function absoluteMediaUrl(raw: unknown): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value) || /^data:image\//i.test(value)) return value;
  if (value.startsWith("/")) return `${getApiBase()}${value}`;
  return "";
}

function initialsOf(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || "K").toUpperCase() + (parts[1]?.[0] || "").toUpperCase();
}

export function QrShortcuts({
  kind,
  onClose,
  churchId,
  churchName,
  kristoId,
}: {
  kind: KristoQrKind | null;
  onClose: () => void;
  /** The viewer's church (empty when they have none: Scan Church QR only). */
  churchId?: string;
  churchName?: string;
  kristoId?: string;
}) {
  const [step, setStep] = useState<Step>("menu");
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);

  useEffect(() => {
    if (!kind) return;
    setStep("menu");
    closingRef.current = false;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [kind, progress]);

  if (!kind) return null;

  const hasChurch = Boolean(String(churchId || "").trim());
  const closeNow = () => {
    setStep("menu");
    onClose();
  };
  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(progress, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => closeNow());
  };

  if (step === "scan") {
    return <QrScannerModal expected={kind} onClose={closeNow} />;
  }

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [420, 0] });

  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close QR shortcuts" />
      </Animated.View>
      <View style={s.sheetHost} pointerEvents="box-none">
        <Animated.View style={[s.sheetShadow, { transform: [{ translateY }] }]}>
          <LinearGradient colors={[PURPLE_TOP, PURPLE_BOTTOM]} style={[s.sheet, { paddingBottom: 22 + insets.bottom }]}>
            <View style={s.handle} />
            {step === "menu" ? (
              <QrMenu kind={kind} hasChurch={hasChurch} onShow={() => setStep("show")} onScan={() => setStep("scan")} onClose={close} />
            ) : (
              <MyQr
                kind={kind}
                id={kind === "church" ? churchId : kristoId}
                churchName={churchName}
                onBack={() => setStep("menu")}
                onClose={close}
              />
            )}
          </LinearGradient>
        </Animated.View>
      </View>
    </Modal>
  );
}

function QrMenu({
  kind,
  hasChurch,
  onShow,
  onScan,
  onClose,
}: {
  kind: KristoQrKind;
  hasChurch: boolean;
  onShow: () => void;
  onScan: () => void;
  onClose: () => void;
}) {
  const showMine = kind === "user" || hasChurch;
  return (
    <View>
      <Text style={s.eyebrow}>KRISTO QR</Text>
      <Text style={s.sheetTitle} accessibilityRole="header">
        {kind === "church" ? "Church shortcuts" : "Connect with people"}
      </Text>
      <Text style={s.sheetSubtitle}>
        {kind === "church" ? "Share your church or open one without typing a Church ID." : "Share your profile or open someone's without typing a Kristo ID."}
      </Text>
      <View style={{ gap: 12, marginTop: 18 }}>
        {showMine ? (
          <SheetOption
            icon={kind === "church" ? "qr-code" : "person-circle-outline"}
            label={kind === "church" ? "My Church QR" : "My QR"}
            hint={kind === "church" ? "Let others open your church and send a request" : "Let others view your profile and message you"}
            onPress={onShow}
          />
        ) : null}
        <SheetOption
          icon="scan"
          label={kind === "church" ? "Scan Church QR" : "Scan User QR"}
          hint={kind === "church" ? "Open a church and send a request" : "Open a profile and start a chat"}
          onPress={onScan}
        />
      </View>
      <Pressable style={({ pressed }) => [s.cancel, pressed && { opacity: 0.7 }]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel">
        <Text style={s.cancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

function SheetOption({ icon, label, hint, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [s.option, pressed && { transform: [{ scale: 0.985 }], backgroundColor: "rgba(255,255,255,0.09)" }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
    >
      <LinearGradient colors={["rgba(244,208,111,0.22)", "rgba(244,208,111,0.06)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.optionIcon}>
        <Ionicons name={icon} size={28} color={GOLD} />
      </LinearGradient>
      <View style={{ flex: 1 }}>
        <Text style={s.optionLabel}>{label}</Text>
        <Text style={s.optionHint}>{hint}</Text>
      </View>
      <View style={s.chevron}>
        <Ionicons name="chevron-forward" size={16} color={MUTED} />
      </View>
    </Pressable>
  );
}

function MyQr({
  kind,
  id,
  churchName,
  onBack,
  onClose,
}: {
  kind: KristoQrKind;
  id?: string;
  churchName?: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const value = buildKristoQrUrl(kind, id);
  const shownId = String(id || "").trim().toUpperCase();
  const session: any = getSessionSync() || {};
  const [church, setChurch] = useState<{ name: string; logo: string } | null>(null);
  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [appear]);

  // Church QR: the church's public name and logo (display only).
  useEffect(() => {
    if (kind !== "church" || !shownId) return;
    let alive = true;
    void fetchChurchPublicProfile(shownId)
      .then((profile: any) => {
        if (!alive || !profile) return;
        setChurch({
          name: String(profile.name || "").trim(),
          logo: absoluteMediaUrl(profile.logoUrl || profile.avatarUrl || profile.avatarUri),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [kind, shownId]);

  const name =
    kind === "church"
      ? church?.name || String(churchName || "").trim() || "My church"
      : String(session.displayName || session.fullName || session.name || "").trim() || "Kristo member";
  const avatar = kind === "church" ? church?.logo || "" : absoluteMediaUrl(session.avatarUrl || session.avatarUri);

  return (
    <View>
      <View style={s.showHeader}>
        <Pressable onPress={onBack} hitSlop={12} style={s.roundButton} accessibilityRole="button" accessibilityLabel="Back to QR shortcuts">
          <Ionicons name="chevron-back" size={20} color={TEXT} />
        </Pressable>
        <Text style={s.showHeaderTitle}>{kind === "church" ? "My Church QR" : "My QR"}</Text>
        <Pressable onPress={onClose} hitSlop={12} style={s.roundButton} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={20} color={TEXT} />
        </Pressable>
      </View>

      <Animated.View
        style={{
          alignItems: "center",
          opacity: appear,
          transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
        }}
      >
        <View style={s.identity}>
          <View style={s.avatarRing}>
            {avatar ? (
              <Image source={{ uri: avatar }} style={s.avatar} accessibilityIgnoresInvertColors />
            ) : (
              <View style={[s.avatar, s.avatarFallback]}>
                {kind === "church" ? (
                  <Ionicons name="business" size={26} color={GOLD} />
                ) : (
                  <Text style={s.initials}>{initialsOf(name)}</Text>
                )}
              </View>
            )}
          </View>
          <Text style={s.identityName} numberOfLines={2} accessibilityRole="header">
            {name}
          </Text>
        </View>

        {value ? (
          <>
            <View style={s.qrCard} accessible accessibilityLabel={kind === "church" ? `QR code for ${name}` : `Your Kristo QR code, ${name}`}>
              <QrCodeView value={value} size={236} />
              <Text style={s.qrCardLabel}>{kind === "church" ? "Scan to view church" : "Scan to connect on Kristo"}</Text>
            </View>
            <Text style={s.idText} accessibilityLabel={kind === "church" ? `Church ID ${shownId}` : `Kristo ID ${shownId}`}>
              {kind === "church" ? "Church ID" : "Kristo ID"} · {shownId}
            </Text>
            <Text style={s.showHint}>
              {kind === "church" ? "Scan to open this church and send a request." : "Scan to view profile and start a chat."}
            </Text>
          </>
        ) : (
          <View style={[s.feedbackCard, { marginTop: 18 }]}>
            <Ionicons name="information-circle-outline" size={22} color={GOLD} />
            <Text style={s.feedbackText}>
              {kind === "church" ? "Your Church ID is not available yet." : "Your Kristo ID is not available yet."}
            </Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

type ScanFeedback = { tone: "error" | "notFound"; title: string; text: string } | null;

function QrScannerModal({ expected, onClose }: { expected: KristoQrKind; onClose: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const [checking, setChecking] = useState(false);
  const [success, setSuccess] = useState(false);
  const [torch, setTorch] = useState(false);
  const busyRef = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);
  const scanLine = useRef(new Animated.Value(0)).current;
  const successPop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  // Ask automatically once per scanner open; after a "Don't allow" the viewer decides (button).
  const askedRef = useRef(false);
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || askedRef.current) return;
    askedRef.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  const granted = permission?.granted === true;
  const denied = permission ? !permission.granted && !permission.canAskAgain : false;

  // A light scan line moving inside the frame (native driver, stops with the scanner).
  useEffect(() => {
    if (!granted) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLine, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(scanLine, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [granted, scanLine]);

  const rejectAndRetry = useCallback((text: string, title = "Not a Kristo QR", tone: "error" | "notFound" = "error") => {
    setFeedback({ tone, title, text });
    setChecking(false);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(() => {
      busyRef.current = false;
    }, RETRY_AFTER_MS);
  }, []);

  /** A valid result: a short check in the frame, then the screen behind opens. */
  const celebrate = useCallback(async () => {
    setChecking(false);
    setSuccess(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    successPop.setValue(0);
    Animated.spring(successPop, { toValue: 1, friction: 6, tension: 140, useNativeDriver: true }).start();
    await new Promise((resolve) => setTimeout(resolve, SUCCESS_HOLD_MS));
  }, [successPop]);

  const onScanned = useCallback(
    async (result: BarcodeScanningResult) => {
      if (busyRef.current) return;
      busyRef.current = true;
      const parsed = parseKristoQr(result?.data);
      const problem = kristoQrScanError(parsed, expected);
      if (problem || !parsed.ok) {
        rejectAndRetry(problem || "This is not a Kristo QR.", parsed.ok ? "Wrong QR type" : "Not a Kristo QR");
        return;
      }
      setChecking(true);
      setFeedback(null);
      if (parsed.kind === "church") {
        const church = await lookupKristoQrChurch(parsed.id);
        if (!aliveRef.current) return;
        if (!church) {
          rejectAndRetry("This church could not be found.", "Church not found", "notFound");
          return;
        }
        await celebrate();
        if (!aliveRef.current) return;
        onClose();
        router.push({
          pathname: "/church-overview/[churchId]",
          params: { churchId: church.churchId, churchName: church.name || undefined, source: "qr" },
        } as any);
        return;
      }
      const user = await lookupKristoQrUser(parsed.id);
      if (!aliveRef.current) return;
      if (!user) {
        rejectAndRetry("This Kristo user could not be found.", "User not found", "notFound");
        return;
      }
      await celebrate();
      if (!aliveRef.current) return;
      onClose();
      if (user.isSelf) {
        router.replace("/(tabs)/profile" as any);
        return;
      }
      router.push({
        pathname: "/member-more-about/[userId]",
        params: { userId: user.userId, name: user.displayName, avatarUrl: user.avatarUrl || undefined, source: "qr" },
      } as any);
    },
    [celebrate, expected, onClose, rejectAndRetry, router]
  );

  // Frame geometry: centred a little above the middle; the rest of the camera is dimmed.
  const frameTop = Math.max(insets.top + 120, Math.round(height * 0.42 - FRAME / 2));
  const frameLeft = Math.round((width - FRAME) / 2);
  const lineY = scanLine.interpolate({ inputRange: [0, 1], outputRange: [10, FRAME - 14] });

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.scanScreen}>
        {granted ? (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={checking || success ? undefined : onScanned}
            />
            {/* Dimmed camera around the frame. */}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={[s.dim, { top: 0, left: 0, right: 0, height: frameTop }]} />
              <View style={[s.dim, { top: frameTop + FRAME, left: 0, right: 0, bottom: 0 }]} />
              <View style={[s.dim, { top: frameTop, left: 0, width: frameLeft, height: FRAME }]} />
              <View style={[s.dim, { top: frameTop, right: 0, width: width - frameLeft - FRAME, height: FRAME }]} />
              <View style={[s.frame, { top: frameTop, left: frameLeft }]}>
                <View style={[s.corner, s.cornerTL]} />
                <View style={[s.corner, s.cornerTR]} />
                <View style={[s.corner, s.cornerBL]} />
                <View style={[s.corner, s.cornerBR]} />
                {success ? (
                  <Animated.View
                    style={[
                      s.successBadge,
                      { opacity: successPop, transform: [{ scale: successPop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] },
                    ]}
                  >
                    <Ionicons name="checkmark" size={44} color="#10240F" />
                  </Animated.View>
                ) : (
                  <Animated.View style={[s.scanLineWrap, { transform: [{ translateY: lineY }] }]}>
                    <LinearGradient
                      colors={["rgba(244,208,111,0)", "rgba(244,208,111,0.95)", "rgba(244,208,111,0)"]}
                      start={{ x: 0, y: 0.5 }}
                      end={{ x: 1, y: 0.5 }}
                      style={s.scanLine}
                    />
                  </Animated.View>
                )}
              </View>
              <Text style={[s.frameHint, { top: frameTop + FRAME + 20 }]}>Place the Kristo QR inside the frame</Text>
            </View>
          </>
        ) : (
          <LinearGradient colors={[PURPLE_TOP, "#05030A"]} style={StyleSheet.absoluteFill} />
        )}

        <View style={[s.scanTop, { paddingTop: insets.top + 10 }]}>
          <Pressable onPress={onClose} style={s.glassButton} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close scanner">
            <Ionicons name="close" size={24} color={TEXT} />
          </Pressable>
          <View style={{ alignItems: "center", flex: 1 }}>
            <Text style={s.scanTitle}>{expected === "church" ? "Scan Church QR" : "Scan User QR"}</Text>
            <Text style={s.scanSubtitle}>{expected === "church" ? "Open a church on Kristo" : "Open a Kristo profile"}</Text>
          </View>
          {granted ? (
            <Pressable
              onPress={() => setTorch((on) => !on)}
              style={[s.glassButton, torch && { backgroundColor: "rgba(244,208,111,0.9)" }]}
              hitSlop={10}
              accessibilityRole="switch"
              accessibilityState={{ checked: torch }}
              accessibilityLabel="Flashlight"
            >
              <Ionicons name={torch ? "flashlight" : "flashlight-outline"} size={22} color={torch ? "#1A1205" : TEXT} />
            </Pressable>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>

        {!granted ? (
          <View style={s.permissionWrap}>
            <View style={s.permissionCard}>
              <LinearGradient colors={["rgba(244,208,111,0.25)", "rgba(244,208,111,0.06)"]} style={s.permissionIcon}>
                <Ionicons name="camera-outline" size={34} color={GOLD} />
              </LinearGradient>
              <Text style={s.permissionTitle} accessibilityRole="header">
                {denied ? "Camera access is off" : "Allow camera access"}
              </Text>
              <Text style={s.permissionText}>
                {denied
                  ? "Turn on the camera for Kristo App in Settings to scan a QR code."
                  : "Kristo App uses the camera only to scan a QR code."}
              </Text>
              <Pressable
                style={({ pressed }) => [s.primaryButton, pressed && { opacity: 0.85 }]}
                onPress={() => (denied ? void Linking.openSettings() : void requestPermission())}
                accessibilityRole="button"
                accessibilityLabel={denied ? "Open Settings" : "Allow camera"}
              >
                <Ionicons name={denied ? "settings-outline" : "camera"} size={18} color="#1A1205" />
                <Text style={s.primaryButtonText}>{denied ? "Open Settings" : "Allow camera"}</Text>
              </Pressable>
              <Pressable onPress={onClose} style={s.secondaryButton} accessibilityRole="button" accessibilityLabel="Not now">
                <Text style={s.secondaryButtonText}>Not now</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {granted ? (
          <View style={[s.scanBottom, { paddingBottom: insets.bottom + 22 }]} pointerEvents="box-none">
            {checking ? (
              <View style={s.feedbackCard} accessibilityLiveRegion="polite">
                <ActivityIndicator color={GOLD} size="small" />
                <Text style={s.feedbackText}>Checking with Kristo…</Text>
              </View>
            ) : success ? (
              <View style={[s.feedbackCard, s.feedbackSuccess]} accessibilityLiveRegion="polite">
                <Ionicons name="checkmark-circle" size={22} color="#8FE3A0" />
                <Text style={s.feedbackText}>Kristo QR found. Opening…</Text>
              </View>
            ) : feedback ? (
              <View style={[s.feedbackCard, s.feedbackError]} accessibilityLiveRegion="assertive">
                <View style={s.feedbackIcon}>
                  <Ionicons name={feedback.tone === "notFound" ? "search-outline" : "alert-circle-outline"} size={20} color="#FFC9C9" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.feedbackTitle}>{feedback.title}</Text>
                  <Text style={s.feedbackText}>{feedback.text}</Text>
                </View>
              </View>
            ) : null}
            <Pressable onPress={onClose} style={s.scanCancel} accessibilityRole="button" accessibilityLabel="Cancel scanning">
              <Text style={s.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const CORNER = 34;
const CORNER_W = 4;

const s = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(5,2,10,0.62)" },
  sheetHost: { flex: 1, justifyContent: "flex-end" },
  sheetShadow: {
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 24,
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(244,208,111,0.35)",
    paddingHorizontal: 20,
    paddingTop: 10,
    overflow: "hidden",
  },
  handle: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.22)", marginBottom: 16 },
  eyebrow: { color: GOLD, fontSize: 11, fontWeight: "700", letterSpacing: 2 },
  sheetTitle: { color: TEXT, fontSize: 22, fontWeight: "800", marginTop: 6 },
  sheetSubtitle: { color: MUTED, fontSize: 14, lineHeight: 20, marginTop: 6 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 84,
    backgroundColor: CARD,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  optionIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(244,208,111,0.25)",
  },
  optionLabel: { color: TEXT, fontSize: 17, fontWeight: "700" },
  optionHint: { color: MUTED, fontSize: 13, lineHeight: 18, marginTop: 3 },
  chevron: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.07)" },
  cancel: { alignItems: "center", justifyContent: "center", minHeight: 50, marginTop: 14, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.05)" },
  cancelText: { color: TEXT, fontSize: 16, fontWeight: "600" },
  showHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  showHeaderTitle: { color: TEXT, fontSize: 17, fontWeight: "700" },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.08)" },
  identity: { alignItems: "center", marginTop: 8 },
  avatarRing: { padding: 3, borderRadius: 40, borderWidth: 2, borderColor: "rgba(244,208,111,0.7)" },
  avatar: { width: 64, height: 64, borderRadius: 32 },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(244,208,111,0.12)" },
  initials: { color: GOLD, fontSize: 22, fontWeight: "800" },
  identityName: { color: TEXT, fontSize: 20, fontWeight: "800", marginTop: 10, textAlign: "center", paddingHorizontal: 24 },
  qrCard: {
    marginTop: 16,
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 26,
    paddingTop: 14,
    paddingBottom: 14,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  qrCardLabel: { color: "#2A1846", fontSize: 13, fontWeight: "700", letterSpacing: 0.3, marginTop: 4 },
  idText: { color: FAINT, fontSize: 13, fontWeight: "600", letterSpacing: 0.8, marginTop: 14 },
  showHint: { color: MUTED, fontSize: 14, textAlign: "center", marginTop: 6, paddingHorizontal: 24, lineHeight: 20 },
  scanScreen: { flex: 1, backgroundColor: "#000000" },
  dim: { position: "absolute", backgroundColor: "rgba(4,2,8,0.62)" },
  frame: { position: "absolute", width: FRAME, height: FRAME, borderRadius: 24, overflow: "hidden" },
  corner: { position: "absolute", width: CORNER, height: CORNER, borderColor: GOLD },
  cornerTL: { top: 0, left: 0, borderTopWidth: CORNER_W, borderLeftWidth: CORNER_W, borderTopLeftRadius: 24 },
  cornerTR: { top: 0, right: 0, borderTopWidth: CORNER_W, borderRightWidth: CORNER_W, borderTopRightRadius: 24 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: CORNER_W, borderLeftWidth: CORNER_W, borderBottomLeftRadius: 24 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: CORNER_W, borderRightWidth: CORNER_W, borderBottomRightRadius: 24 },
  scanLineWrap: { position: "absolute", left: 14, right: 14, top: 0 },
  scanLine: { height: 3, borderRadius: 2 },
  successBadge: {
    position: "absolute",
    top: FRAME / 2 - 40,
    left: FRAME / 2 - 40,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#8FE3A0",
    alignItems: "center",
    justifyContent: "center",
  },
  frameHint: { position: "absolute", left: 24, right: 24, textAlign: "center", color: TEXT, fontSize: 15, fontWeight: "600" },
  scanTop: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 8 },
  glassButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,12,32,0.6)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.25)",
  },
  scanTitle: { color: TEXT, fontSize: 17, fontWeight: "800" },
  scanSubtitle: { color: MUTED, fontSize: 12, marginTop: 2 },
  permissionWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  permissionCard: {
    alignSelf: "stretch",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 26,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    paddingHorizontal: 22,
    paddingVertical: 28,
  },
  permissionIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 16 },
  permissionTitle: { color: TEXT, fontSize: 20, fontWeight: "800", textAlign: "center" },
  permissionText: { color: MUTED, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8 },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "stretch",
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: GOLD,
    marginTop: 22,
  },
  primaryButtonText: { color: "#1A1205", fontSize: 16, fontWeight: "800" },
  secondaryButton: { alignSelf: "stretch", alignItems: "center", justifyContent: "center", minHeight: 48, marginTop: 8 },
  secondaryButtonText: { color: MUTED, fontSize: 15, fontWeight: "600" },
  scanBottom: { position: "absolute", left: 16, right: 16, bottom: 0, alignItems: "stretch", gap: 12 },
  feedbackCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(20,12,32,0.88)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  feedbackSuccess: { borderColor: "rgba(143,227,160,0.45)" },
  feedbackError: { borderColor: "rgba(255,140,140,0.45)", backgroundColor: "rgba(40,10,18,0.9)" },
  feedbackIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,120,120,0.16)" },
  feedbackTitle: { color: TEXT, fontSize: 15, fontWeight: "700" },
  feedbackText: { color: "rgba(255,255,255,0.82)", fontSize: 14, lineHeight: 19, flexShrink: 1 },
  scanCancel: {
    alignSelf: "center",
    minWidth: 160,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    borderRadius: 24,
    backgroundColor: "rgba(20,12,32,0.7)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.25)",
  },
});
