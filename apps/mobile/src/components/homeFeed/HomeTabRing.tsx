import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

/**
 * Home tab icon with a short ring hint for the Home long-press (TikTok video-link feed):
 * - coming back to the Home Feed: a small gold ring pulses around the icon for HOME_RING_HINT_MS,
 *   then stops (never a permanent animation);
 * - long press recognized: the ring turns TikTok cyan for HOME_RING_RECOGNIZED_MS.
 * Reduce Motion: the ring shows still (no pulse) for the same short time.
 */

export const HOME_RING_HINT_MS = 2400;
export const HOME_RING_RECOGNIZED_MS = 900;
const PULSE_MS = 1200;
const HINT_COLOR = "rgba(217,179,95,0.95)";
const RECOGNIZED_COLOR = "#25F4EE";

type RingSignal = "recognized";
const listeners = new Set<(signal: RingSignal) => void>();

/** Called by the Home tab button when its long press is recognized. */
export function signalHomeTabLongPress(): void {
  listeners.forEach((listener) => listener("recognized"));
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduce(Boolean(value));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => setReduce(Boolean(value)));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

export function HomeTabIcon({
  focused,
  color,
  size,
  ringEnabled = true,
}: {
  focused: boolean;
  color: string;
  size?: number;
  ringEnabled?: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const [ring, setRing] = useState<"off" | "hint" | "recognized">("off");
  const pulse = useRef(new Animated.Value(0)).current;
  const wasFocused = useRef(focused);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showRing = (kind: "hint" | "recognized", ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    setRing(kind);
    timer.current = setTimeout(() => {
      timer.current = null;
      setRing("off");
    }, ms);
  };

  // Back on the Home Feed (not the first mount): a short hint ring.
  useEffect(() => {
    const cameBack = focused && !wasFocused.current;
    wasFocused.current = focused;
    if (!ringEnabled) return;
    if (cameBack) showRing("hint", HOME_RING_HINT_MS);
    else if (!focused && ring === "hint") setRing("off");
  }, [focused, ringEnabled]);

  useEffect(() => {
    if (!ringEnabled) return;
    const listener = () => showRing("recognized", HOME_RING_RECOGNIZED_MS);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [ringEnabled]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Pulse only while the ring is on (and motion is allowed); it stops by itself with the ring.
  useEffect(() => {
    pulse.stopAnimation();
    pulse.setValue(0);
    if (ring === "off" || reduceMotion) return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: PULSE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      { iterations: Math.ceil(HOME_RING_HINT_MS / PULSE_MS) }
    );
    loop.start();
    return () => loop.stop();
  }, [ring, reduceMotion, pulse]);

  const ringColor = ring === "recognized" ? RECOGNIZED_COLOR : HINT_COLOR;
  const scale = reduceMotion ? 1 : pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.45] });
  const opacity = reduceMotion ? 0.9 : pulse.interpolate({ inputRange: [0, 1], outputRange: [0.95, 0] });

  return (
    <View style={{ width: 46, height: 38, alignItems: "center", justifyContent: "center" }}>
      {ring !== "off" ? (
        <>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: 34,
              height: 34,
              borderRadius: 999,
              borderWidth: ring === "recognized" ? 2 : 1.5,
              borderColor: ringColor,
            }}
          />
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: 34,
              height: 34,
              borderRadius: 999,
              borderWidth: 2,
              borderColor: ringColor,
              transform: [{ scale }],
              opacity,
            }}
          />
        </>
      ) : null}
      <Ionicons name="home" color={ring === "recognized" ? RECOGNIZED_COLOR : color} size={size ?? 22} />
    </View>
  );
}
