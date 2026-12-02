import React, { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { formatOngoingCallDuration, useOngoingCallElapsed } from "@/src/components/PrivateCallOngoingHost";
import { ongoingCallReturnHref, ongoingCallSingularId, shouldShowOngoingCallBar } from "@/src/lib/ongoingCallBarRules";
import { useOngoingPrivateCallState, type OngoingPrivateCall } from "@/src/lib/privateCallOngoingStore";

/**
 * The connected private call's persistent bar at the TOP of the app (iPhone-style): Kristo purple,
 * a thin gold rule, a pulsing green live dot, a call icon and "Simu inaendelea · Name · 03:12".
 *
 * - Mounted once around the root navigator (app/_layout.tsx), so it shows on every screen (tabs and
 *   root screens such as the vertical feed). While it shows, the screens below receive a zero top
 *   inset and start under the bar: nothing is covered. The tree is the same with or without the bar.
 * - Watch is a full-screen modal above everything, so it renders the same bar itself (WatchCallBar).
 * - Return only: tapping it opens the existing call screen for the SAME call (no reconnect: the Room
 *   belongs to PrivateCallOngoingHost). It never hangs up — ending stays on the call screen, CallKit
 *   and the Android call notification.
 */

export const ONGOING_CALL_BAR_HEIGHT = 44;
const KRISTO_PURPLE = "#241038";
const GOLD_RULE = "rgba(245,215,120,0.38)";
const GOLD_SOFT = "#F3D98B";
const LIVE_GREEN = "#4ADE80";

/** The device's real top inset (the frame gives the screens a zero top inset while the bar shows). */
const RawTopInsetContext = createContext<number>(0);

export function OngoingCallTopBarFrame({ children }: { children: React.ReactNode }) {
  const ongoing = useOngoingPrivateCallState();
  const insets = useSafeAreaInsets();
  const show = shouldShowOngoingCallBar(ongoing);
  const contentInsets = useMemo(() => (show ? { ...insets, top: 0 } : insets), [show, insets]);

  return (
    <RawTopInsetContext.Provider value={insets.top}>
      <View style={styles.frame}>
        {show && ongoing.call ? (
          <OngoingCallTopBar call={ongoing.call} startedAt={ongoing.startedAt} connected={Boolean(ongoing.room)} topInset={insets.top} />
        ) : null}
        <SafeAreaInsetsContext.Provider value={contentInsets}>{children}</SafeAreaInsetsContext.Provider>
      </View>
    </RawTopInsetContext.Provider>
  );
}

/** The same bar inside the Watch modal; `onBeforeReturn` closes Watch before the call screen opens. */
export function WatchCallBar({ onBeforeReturn }: { onBeforeReturn: () => void }) {
  const ongoing = useOngoingPrivateCallState();
  const rawTop = useContext(RawTopInsetContext);
  if (!shouldShowOngoingCallBar(ongoing) || !ongoing.call) return null;
  return (
    <OngoingCallTopBar
      call={ongoing.call}
      startedAt={ongoing.startedAt}
      connected={Boolean(ongoing.room)}
      topInset={rawTop}
      onBeforeReturn={onBeforeReturn}
    />
  );
}

function OngoingCallTopBar({
  call,
  startedAt,
  connected,
  topInset,
  onBeforeReturn,
}: {
  call: OngoingPrivateCall;
  startedAt: number;
  connected: boolean;
  topInset: number;
  onBeforeReturn?: () => void;
}) {
  const router = useRouter();
  const seconds = useOngoingCallElapsed(startedAt);
  const elapsed = connected ? formatOngoingCallDuration(seconds) : "Inaunganisha…";
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const returnToCall = () => {
    console.log("KRISTO_PRIVATE_CALL_TOP_BAR_RETURN", { callId: call.callId });
    onBeforeReturn?.();
    // Navigation only (never a hang-up, never a reconnect). The singular id makes the stack reuse an
    // existing call screen for this call instead of stacking a second one.
    router.navigate(ongoingCallReturnHref(call) as any, { dangerouslySingular: ongoingCallSingularId });
  };

  return (
    <View style={[styles.bar, { paddingTop: topInset }]}>
      <Pressable
        onPress={returnToCall}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
        accessibilityRole="button"
        accessibilityLabel={`Simu inaendelea na ${call.peerName}, ${elapsed}. Gusa kurudi kwenye simu`}
        hitSlop={4}
      >
        <View style={styles.dotWrap}>
          <Animated.View
            style={[
              styles.dotHalo,
              { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.55] }) },
              { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.6] }) }] },
            ]}
          />
          <View style={styles.dot} />
        </View>
        <Ionicons name="call" size={15} color={GOLD_SOFT} />
        <Text style={styles.label} numberOfLines={1}>
          Simu inaendelea · {call.peerName} · {elapsed}
        </Text>
        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.7)" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  bar: {
    backgroundColor: KRISTO_PURPLE,
    borderBottomWidth: 1,
    borderBottomColor: GOLD_RULE,
    zIndex: 1000,
    elevation: 30,
  },
  row: {
    height: ONGOING_CALL_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  pressed: { opacity: 0.75 },
  dotWrap: { width: 14, height: 14, alignItems: "center", justifyContent: "center" },
  dotHalo: { position: "absolute", width: 14, height: 14, borderRadius: 7, backgroundColor: LIVE_GREEN },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: LIVE_GREEN },
  label: { flexShrink: 1, color: "#FFFFFF", fontSize: 14, fontWeight: "800", letterSpacing: 0.2 },
});
