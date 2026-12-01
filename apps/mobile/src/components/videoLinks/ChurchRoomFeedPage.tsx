import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";

import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, { LinearTransition, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { BibleTestimonyCard } from "@/src/components/bible/BibleTestimonyCard";
import { bibleCardFromFeedItem } from "@/src/lib/bible/bibleCardStyles";
import { FeedChurchBrandRow } from "@/src/components/homeFeed/FeedChurchBrandRow";
import { formatFeedTimestamp, resolvePostBody, resolvePostImageUris } from "@/src/components/homeFeed/homeFeedUtils";
import {
  CHURCH_ROOM_ACCENT,
  CHURCH_ROOM_ACTIONS,
  churchRoomVerticalKindOf,
  churchRoomVerticalLayout,
} from "@/src/lib/churchRoomVerticalItem";
import { useHomeFeedRowEngagement } from "@/src/lib/homeFeedEngagement";
import { photoFocusPlacement, type PhotoFocus } from "@/src/lib/photoFocus";
import { analyzePhotoFocusFor, peekPhotoFocus } from "@/src/lib/photoFocusAnalyzer";
import { REVIEW_LIKED_GLASS, isDoubleTap } from "@/src/lib/tiktokReviewVariant";

/**
 * A My Church Room post (Testimony / Announcement of the viewer's church) as one page of the
 * full-screen vertical feed, between TikTok posts. Kristo-owned content with its own identity:
 * no TikTok player, cover logic, 3-play loop or TikTok attribution, and no purple TikTok review
 * panel (there is nothing of TikTok's to cover here).
 * - Photos: the whole photo over a soft blurred copy of itself (uses the full screen, nothing
 *   cropped); several photos swipe sideways.
 * - Text only: a full-screen Kristo card (Testimony blue, Announcement gold); same structure.
 * - Like / Comment / Share / Save / Report: standalone glass buttons on the right, low enough not
 *   to sit over the middle of the photo; double tap = Like (same handlers and APIs as before).
 * - Bottom left: title / text, then the church (same FeedChurchBrandRow rules and taps) and date.
 */

const IOS = Platform.OS === "ios";
const TAP_SLOP = 12;
const TAP_MAX_MS = 350;
const SWIPE_MIN = 60;
const ACTION_SIZE = 46;

const KIND_THEME = {
  testimony: {
    // Soft light from the top left, fading into deep blue (no hard-edged shapes).
    textGradient: ["#0E3463", "#082343", "#04101F", "#02070F"] as const,
    cardIcon: "sparkles-outline" as const,
  },
  announcement: {
    textGradient: ["#3A2A0D", "#211708", "#0C0803", "#050302"] as const,
    cardIcon: "megaphone-outline" as const,
  },
};

export function ChurchRoomFeedPage({
  item,
  active,
  height,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
  onDoubleTapLike,
  onSwipe,
  onZoomChange,
  nearActive = false,
}: {
  item: any;
  active: boolean;
  /** This post or a neighbour of it is in front: its photos may be analysed for automatic framing. */
  nearActive?: boolean;
  height: number;
  onLike: (item: any) => void;
  onComment: (item: any) => void;
  onShare: (item: any) => void;
  onSave: (item: any) => void;
  onReport: (item: any) => void;
  /** Double tap = Like (never unlike; the screen checks the current like state). */
  onDoubleTapLike: (item: any) => void;
  /** Android only: a vertical swipe the list did not take moves one post (same as TikTok pages). */
  onSwipe: (direction: 1 | -1) => void;
  /** A photo is zoomed in (the feed must not move while the viewer zooms / pans). */
  onZoomChange?: (zoomed: boolean) => void;
}) {
  const { width } = useWindowDimensions();
  const kind = churchRoomVerticalKindOf(item);
  const accent = CHURCH_ROOM_ACCENT[kind];
  const theme = KIND_THEME[kind];
  const images = resolvePostImageUris(item, 10);
  const layout = churchRoomVerticalLayout(images);
  const bibleCard = layout === "text" ? bibleCardFromFeedItem(item) : null;
  // Bible posts carry a small, quiet "BIBLE" label instead of the TESTIMONY badge.
  const badge = bibleCard ? { label: "BIBLE", color: "#D9B35F" } : { label: accent.label, color: accent.color };
  const title = String(item?.title || "").trim();
  const rawBody = resolvePostBody(item);
  const body = rawBody && rawBody !== title ? rawBody : "";
  const when = formatFeedTimestamp(item?.createdAt);
  const [photoIndex, setPhotoIndex] = useState(0);
  const touchRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTapRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const [heart, setHeart] = useState<{ key: number; x: number; y: number } | null>(null);
  /** A touch that started in the expanded text (it scrolls the text, it is not a post swipe or tap). */
  const innerScrollTouchRef = useRef(false);
  /** The current touch sequence had two or more fingers (a pinch). */
  const multiTouchRef = useRef(false);
  // Pinch zoom on a photo (local only): while zoomed, everything but the photo fades away and
  // neither the photo pager nor the feed moves; back near normal size, everything returns.
  const [zoomed, setZoomed] = useState(false);
  const zoomedRef = useRef(false);
  const uiOpacity = useRef(new Animated.Value(1)).current;
  // Locks (photo pager + feed) follow the gesture; the UI hides only once the photo really changes
  // size, and comes back only after the photo has settled at its framed size (no flash).
  const handleZoomChange = useCallback(
    (next: boolean) => {
      if (zoomedRef.current === next) return;
      zoomedRef.current = next;
      setZoomed(next);
      onZoomChange?.(next);
      if (!next) Animated.timing(uiOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    },
    [onZoomChange, uiOpacity]
  );
  const handleUiHidden = useCallback(() => {
    Animated.timing(uiOpacity, { toValue: 0, duration: 140, useNativeDriver: true }).start();
  }, [uiOpacity]);
  // Leaving the post (or the screen) never leaves the feed locked.
  useEffect(() => {
    if (!active && zoomedRef.current) handleZoomChange(false);
  }, [active, handleZoomChange]);
  useEffect(() => () => onZoomChange?.(false), [onZoomChange]);

  const onPhotoScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!width) return;
      setPhotoIndex(Math.max(0, Math.min(images.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))));
    },
    [images.length, width]
  );

  return (
    <View
      style={[s.page, { height }]}
      onTouchStart={(e) => {
        // A second finger (pinch): this touch sequence is never a tap / double-tap Like.
        if ((e.nativeEvent.touches?.length || 0) > 1) {
          multiTouchRef.current = true;
          lastTapRef.current = null;
        }
        if (multiTouchRef.current) return;
        touchRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, at: Date.now() };
      }}
      onTouchEnd={(e) => {
        const start = touchRef.current;
        touchRef.current = null;
        if (innerScrollTouchRef.current) {
          innerScrollTouchRef.current = false;
          return;
        }
        // Zooming / panning a photo, or any multi-finger sequence: not a post swipe and not a Like tap.
        if ((e.nativeEvent.touches?.length || 0) > 0) return;
        if (multiTouchRef.current) {
          multiTouchRef.current = false;
          return;
        }
        if (zoomedRef.current) return;
        if (!start || !active) return;
        const dx = e.nativeEvent.pageX - start.x;
        const dy = e.nativeEvent.pageY - start.y;
        if (Math.abs(dy) > SWIPE_MIN && Math.abs(dy) > Math.abs(dx)) {
          if (!IOS) onSwipe(dy < 0 ? 1 : -1);
          return;
        }
        if (Math.abs(dx) + Math.abs(dy) > TAP_SLOP || Date.now() - start.at > TAP_MAX_MS) return;
        const tap = { at: Date.now(), x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        if (isDoubleTap(lastTapRef.current, tap)) {
          lastTapRef.current = null;
          onDoubleTapLike(item);
          setHeart({ key: tap.at, x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
          return;
        }
        lastTapRef.current = tap;
      }}
      onTouchCancel={() => {
        touchRef.current = null;
        innerScrollTouchRef.current = false;
        multiTouchRef.current = false;
      }}
    >
      {layout === "photo" ? (
        <>
          <ScrollView
            horizontal
            pagingEnabled
            scrollEnabled={!zoomed}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onPhotoScroll}
            style={StyleSheet.absoluteFill}
            accessibilityLabel={`${accent.label.toLowerCase()} photos, ${images.length}`}
          >
            {images.map((uri, index) => (
              <FittedPhoto
                key={`${uri}-${index}`}
                uri={uri}
                width={width}
                height={height}
                label={`Photo ${index + 1} of ${images.length}`}
                zoomEnabled={active && index === photoIndex}
                onZoomChange={handleZoomChange}
                onUiHidden={handleUiHidden}
                analyse={nearActive && Math.abs(index - photoIndex) <= 1}
                zoomed={zoomed}
              />
            ))}
          </ScrollView>
          {images.length > 1 ? (
            <Animated.View style={[s.dots, { opacity: uiOpacity }]} pointerEvents="none">
              {images.map((uri, index) => (
                <View key={`${uri}-dot-${index}`} style={[s.dot, index === photoIndex ? [s.dotActive, { backgroundColor: accent.color }] : null]} />
              ))}
            </Animated.View>
          ) : null}
        </>
      ) : bibleCard ? (
        // Bible testimony (origin "bible"): the shared Bible card (folded by default; Read more expands
        // inside the card and scrolls there — the page's swipe handling is the same as for text posts).
        <BibleTestimonyCard
          card={bibleCard}
          size="page"
          style={StyleSheet.absoluteFill}
          maxExpandedHeight={Math.round(height * 0.5)}
          onInnerScrollTouch={() => {
            innerScrollTouchRef.current = true;
          }}
        />
      ) : (
        <LinearGradient
          colors={theme.textGradient}
          locations={[0, 0.35, 0.75, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={StyleSheet.absoluteFill}
        >
          <View style={[s.textCard, { paddingBottom: Math.round(height * 0.22) }]} pointerEvents="box-none">
            <Text style={[s.quoteMark, { color: accent.color }]} pointerEvents="none">
              {kind === "testimony" ? "\u201C" : ""}
            </Text>
            {kind === "announcement" ? (
              <Ionicons name={theme.cardIcon} size={22} color={accent.color} style={s.announceIcon} />
            ) : null}
            {title ? (
              <Text style={s.textTitle} numberOfLines={3} accessibilityRole="header" pointerEvents="none">
                {title}
              </Text>
            ) : null}
            <View style={[s.textRule, { backgroundColor: accent.color }]} pointerEvents="none" />
            {body ? (
              <FoldedBody
                body={body}
                accentColor={accent.color}
                maxExpandedHeight={Math.round(height * 0.5)}
                onInnerScrollTouch={() => {
                  innerScrollTouchRef.current = true;
                }}
              />
            ) : null}
          </View>
        </LinearGradient>
      )}

      {heart ? <ChurchRoomHeart key={heart.key} x={heart.x} y={heart.y} onDone={() => setHeart(null)} /> : null}

      {/* Everything over the photo: hidden while a photo is zoomed. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: uiOpacity }]} pointerEvents={zoomed ? "none" : "box-none"}>
      {/* Kind badge, small and refined (top left: no TikTok header on Kristo pages). */}
      <View
        style={[s.kindBadge, { borderColor: badge.color + "40", shadowColor: badge.color }, bibleCard ? s.kindBadgeQuiet : null]}
        pointerEvents="none"
        accessibilityLabel={badge.label.toLowerCase()}
      >
        {/* Dark glass with a faint light along the top edge. */}
        <LinearGradient
          colors={["rgba(255,255,255,0.10)", "rgba(255,255,255,0.015)"]}
          style={[StyleSheet.absoluteFill, s.kindGlass]}
          pointerEvents="none"
        />
        <View style={[s.kindMark, { backgroundColor: badge.color }]} />
        <Text style={[s.kindText, { color: badge.color }, bibleCard ? s.kindTextQuiet : null]}>{badge.label}</Text>
      </View>

      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.82)"]}
        locations={[0, 0.45, 1]}
        style={[s.bottomFade, { height: Math.round(height * (layout === "photo" ? 0.46 : 0.3)) }]}
        pointerEvents="none"
      />

      <ChurchRoomActions
        item={item}
        accentColor={accent.color}
        onLike={() => onLike(item)}
        onComment={() => onComment(item)}
        onShare={() => onShare(item)}
        onSave={() => onSave(item)}
        onReport={() => onReport(item)}
      />

      {/* Bottom left: title / text (photo posts), then the church and the date. */}
      <View style={s.meta} pointerEvents="box-none">
        {layout === "photo" && title ? (
          <Text style={s.captionTitle} numberOfLines={2} pointerEvents="none">
            {title}
          </Text>
        ) : null}
        {layout === "photo" && body ? (
          <Text style={s.captionBody} numberOfLines={3} pointerEvents="none">
            {body}
          </Text>
        ) : null}
        <View style={s.attribution}>
          <View style={[s.avatarRing, { borderColor: accent.color + "B3" }]}>
            <FeedChurchBrandRow item={item} variant="watch" part="avatar" source="tiktok-feed" />
          </View>
          <View style={{ flexShrink: 1 }}>
            <FeedChurchBrandRow item={item} variant="watch" part="name" source="tiktok-feed" nameStyle={s.churchName} />
            {when ? <Text style={s.when}>{when}</Text> : null}
          </View>
        </View>
      </View>
      </Animated.View>
    </View>
  );
}

/**
 * The photo frame starts a small clean gap under the purple header (same as the side margins); the
 * glass badge sits on the photo's top-left corner.
 */
const PHOTO_TOP_RESERVE = 8;
/** Very small side margins and bottom gap: one large frame over almost the whole page. */
const PHOTO_SIDE_INSET = 6;
const PHOTO_BOTTOM_INSET = 10;
/** Zoom range (in: up to 4×; out: down to the whole photo) and the "back to normal" band. */
const ZOOM_MAX = 4;
/** While pinching, a little below 1× is allowed (elastic); it always springs back to exactly 1×. */
const ZOOM_ELASTIC_MIN = 0.85;
/** Released below this scale: back to exactly 1×. */
const ZOOM_SNAP_BACK_BELOW = 1.25;
/** A pinch that made the photo this much smaller (towards normal): back to exactly 1×. */
const ZOOM_PINCH_BACK_SHARE = 0.9;
const ZOOM_SETTLE_MS = 200;
/** The UI hides once the photo is this far from its framed size (a two-finger touch alone does not). */
const UI_HIDE_DELTA = 0.03;

type Box = { left: number; top: number; width: number; height: number };

/**
 * One post photo, one frame, one rule (no variants, nothing generated, post data untouched):
 * a large rounded frame below the badge; the photo fills it (cover), anchored to the TOP and centred
 * sideways — the head / top always stays, and when the photo must be trimmed the bottom goes first.
 * Pinch in to zoom; pinch out down to the whole photo (the soft blurred copy shows around it).
 */
function FittedPhoto({
  uri,
  width,
  height,
  label,
  zoomEnabled,
  onZoomChange,
  onUiHidden,
  analyse,
  zoomed,
}: {
  uri: string;
  width: number;
  height: number;
  label: string;
  /** Only the photo in front of an active post can be zoomed. */
  zoomEnabled: boolean;
  onZoomChange: (zoomed: boolean) => void;
  /** The photo has visibly left its framed size: hide the UI. */
  onUiHidden: () => void;
  /** Near the post in front: allowed to analyse this photo for automatic framing. */
  analyse: boolean;
  /** A photo of this post is zoomed: a new framing waits until it is back at normal size. */
  zoomed: boolean;
}) {
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (alive && w > 0 && h > 0) setRatio(w / h);
      },
      () => {
        if (alive) setRatio(0);
      }
    );
    return () => {
      alive = false;
    };
  }, [uri]);

  const frame: Box = {
    left: PHOTO_SIDE_INSET,
    top: PHOTO_TOP_RESERVE,
    width: Math.round(width - PHOTO_SIDE_INSET * 2),
    height: Math.round(Math.max(160, height - PHOTO_TOP_RESERVE - PHOTO_BOTTOM_INSET)),
  };
  // Automatic framing (analysed on the phone from a tiny copy; null / low confidence = the safe
  // top-anchored default). A new framing is applied only while the photo is not zoomed.
  const analysed = usePhotoFocus(uri, analyse);
  const [focus, setFocus] = useState<PhotoFocus | null>(() => peekPhotoFocus(uri) || null);
  // The base framing changes only before the viewer touches the photo (or once it is no longer in
  // front), never during or right after a zoom: the zoom layer and the base framing never fight.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!zoomEnabled) setTouched(false);
  }, [zoomEnabled]);
  useEffect(() => {
    if (!zoomed && !touched && analysed !== undefined) setFocus(analysed);
  }, [analysed, zoomed, touched]);
  // The photo inside the frame: always covers it.
  const inner: Box | null = ratio
    ? photoFocusPlacement({ ratio, frameW: frame.width, frameH: frame.height, focus })
    : null;
  const fw = frame.width;
  const fh = frame.height;
  const iw = inner?.width || fw;
  const ih = inner?.height || fh;
  const cx0 = (inner?.left || 0) + iw / 2;
  const cy0 = (inner?.top || 0) + ih / 2;

  // User zoom / pan: a temporary layer on top of the base framing (smart crop / top anchor), which it
  // never changes. States: idle (exactly 1×, 0, 0) → pinching → zoomed (pan allowed) → settling → idle.
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);
  const focalX = useSharedValue(0);
  const focalY = useSharedValue(0);
  const uiHidden = useSharedValue(false);
  const pinching = useSharedValue(false);
  const settling = useSharedValue(false);

  // Not zoomable any more (swiped away / post left): back to idle at once.
  useEffect(() => {
    if (zoomEnabled) return;
    scale.value = 1;
    tx.value = 0;
    ty.value = 0;
    uiHidden.value = false;
    pinching.value = false;
    settling.value = false;
  }, [zoomEnabled, scale, tx, ty, uiHidden, pinching, settling]);

  /** Keeps the photo covering the frame when larger than it, or inside it when smaller. */
  const clampAxis = (t: number, size: number, frameSize: number, center: number) => {
    "worklet";
    const half = size / 2;
    const a = frameSize - center - half;
    const b = half - center;
    return size >= frameSize ? Math.max(a, Math.min(b, t)) : Math.max(b, Math.min(a, t));
  };

  const markTouched = () => setTouched(true);

  /** Back to idle: user scale exactly 1, translation exactly 0; base framing untouched. */
  const settleToIdle = () => {
    "worklet";
    settling.value = true;
    tx.value = withTiming(0, { duration: ZOOM_SETTLE_MS });
    ty.value = withTiming(0, { duration: ZOOM_SETTLE_MS });
    scale.value = withTiming(1, { duration: ZOOM_SETTLE_MS }, (finished) => {
      if (!finished || pinching.value) return; // a new pinch took over; it settles itself
      scale.value = 1;
      tx.value = 0;
      ty.value = 0;
      settling.value = false;
      uiHidden.value = false;
      runOnJS(onZoomChange)(false);
    });
  };

  const pinch = Gesture.Pinch()
    .enabled(zoomEnabled && Boolean(inner))
    .onStart((e) => {
      pinching.value = true;
      settling.value = false;
      startScale.value = scale.value;
      startTx.value = tx.value;
      startTy.value = ty.value;
      // Fingers' midpoint in frame coordinates (the gesture area is the whole page).
      focalX.value = e.focalX - frame.left;
      focalY.value = e.focalY - frame.top;
      runOnJS(markTouched)();
      runOnJS(onZoomChange)(true);
    })
    .onUpdate((e) => {
      const next = Math.max(ZOOM_ELASTIC_MIN, Math.min(ZOOM_MAX, startScale.value * e.scale));
      // Zoom around the fingers: the point under them stays under them.
      const k = 1 - next / startScale.value;
      scale.value = next;
      tx.value = clampAxis(startTx.value + (focalX.value - cx0 - startTx.value) * k, iw * next, fw, cx0);
      ty.value = clampAxis(startTy.value + (focalY.value - cy0 - startTy.value) * k, ih * next, fh, cy0);
      if (!uiHidden.value && Math.abs(next - 1) > UI_HIDE_DELTA) {
        uiHidden.value = true;
        runOnJS(onUiHidden)();
      }
    })
    // onFinalize always runs (also when the pinch is cancelled / interrupted), unlike onEnd.
    .onFinalize(() => {
      if (!pinching.value) return; // never became a pinch
      pinching.value = false;
      const s0 = scale.value;
      // Near / below 1×, or pinched back towards normal: exactly 1×. Clearly zoomed in: stays.
      if (s0 < ZOOM_SNAP_BACK_BELOW || s0 < startScale.value * ZOOM_PINCH_BACK_SHARE) settleToIdle();
    });

  // Pan only while zoomed in (never while pinching or settling); at 1× the touch is left to the
  // photo pager and the feed.
  const pan = Gesture.Pan()
    .enabled(zoomEnabled && Boolean(inner))
    .manualActivation(true)
    .onTouchesMove((_e, manager) => {
      if (!settling.value && scale.value > 1.01) manager.activate();
      else manager.fail();
    })
    .onStart(() => {
      startTx.value = tx.value;
      startTy.value = ty.value;
    })
    .onUpdate((e) => {
      if (settling.value || pinching.value) return;
      tx.value = clampAxis(startTx.value + e.translationX, iw * scale.value, fw, cx0);
      ty.value = clampAxis(startTy.value + e.translationY, ih * scale.value, fh, cy0);
    });

  const gesture = Gesture.Simultaneous(pinch, pan);
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));
  // While zoomed (in or out) the background goes dark, so only the photo is seen.
  const darkStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(0.92, Math.abs(scale.value - 1) * 3)),
  }));

  return (
    <View style={{ width, height }}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={IOS ? 40 : 18} />
      <View style={[StyleSheet.absoluteFill, s.photoDim]} />
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.zoomDark, darkStyle]} />
      <GestureDetector gesture={gesture}>
        <Reanimated.View style={StyleSheet.absoluteFill} collapsable={false}>
          {inner ? (
            <View style={[s.photoFrame, frame]}>
              {/* Position (eases into the automatic framing) and zoom are on separate layers. */}
              <Reanimated.View style={[s.photoInner, inner]} layout={LinearTransition.duration(220)}>
                <Reanimated.View style={[StyleSheet.absoluteFill, zoomStyle]}>
                  <Image source={{ uri }} style={s.photoFrameImage} resizeMode="cover" accessibilityLabel={label} />
                </Reanimated.View>
              </Reanimated.View>
            </View>
          ) : ratio === 0 ? (
            // Size unknown (could not be read): the whole photo, as before.
            <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={label} />
          ) : null}
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

/** Delay before analysing (a photo merely passed while swiping is never analysed). */
const FOCUS_ANALYSE_DELAY_MS = 350;

/** Automatic framing result for a photo: undefined while unknown, null = safe default framing. */
function usePhotoFocus(uri: string, enabled: boolean): PhotoFocus | null | undefined {
  const [result, setResult] = useState<PhotoFocus | null | undefined>(() => peekPhotoFocus(uri));
  useEffect(() => {
    const known = peekPhotoFocus(uri);
    if (known !== undefined) {
      setResult(known);
      return;
    }
    if (!enabled) return;
    let alive = true;
    const timer = setTimeout(() => {
      void analyzePhotoFocusFor(uri).then((value) => {
        if (alive) setResult(value);
      });
    }, FOCUS_ANALYSE_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [uri, enabled]);
  return result;
}

const BODY_FOLD_LINES = 6;

/**
 * Text testimony body: folded to a few lines with "Read more"; "Read less" folds it again. A very
 * long text scrolls inside its area when open (the feed is not moved by that scroll).
 */
function FoldedBody({
  body,
  accentColor,
  maxExpandedHeight,
  onInnerScrollTouch,
}: {
  body: string;
  accentColor: string;
  maxExpandedHeight: number;
  onInnerScrollTouch: () => void;
}) {
  const [lineCount, setLineCount] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const foldable = lineCount > BODY_FOLD_LINES;

  return (
    <View>
      {/* Invisible copy, used only to count the lines of the full text. */}
      <Text
        style={[s.textBody, s.measure]}
        onTextLayout={(e) => setLineCount(e.nativeEvent.lines.length)}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        {body}
      </Text>
      {expanded ? (
        <ScrollView
          style={{ maxHeight: maxExpandedHeight }}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          onTouchStart={onInnerScrollTouch}
        >
          <Text style={s.textBody}>{body}</Text>
        </ScrollView>
      ) : (
        <Text style={s.textBody} numberOfLines={BODY_FOLD_LINES} pointerEvents="none">
          {body}
        </Text>
      )}
      {foldable ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          hitSlop={10}
          style={s.readMore}
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Read less" : "Read more"}
        >
          <Text style={[s.readMoreText, { color: accentColor }]}>{expanded ? "Read less" : "Read more"}</Text>
          <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={14} color={accentColor} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Kristo's own actions for Kristo posts: standalone dark glass buttons with counts underneath. */
function ChurchRoomActions({
  item,
  accentColor,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
}: {
  item: any;
  accentColor: string;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onReport: () => void;
}) {
  const engagement = useHomeFeedRowEngagement(item);
  const liked = Boolean(engagement.likedByMe || engagement.liked);
  const count = (n: number) => (n > 0 ? (n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n)) : "");
  const config = {
    like: { icon: liked ? "heart" : "heart-outline", label: liked ? "Unlike" : "Like", count: count(engagement.likeCount), on: onLike, color: liked ? REVIEW_LIKED_GLASS.color : "#FFFFFF", glow: liked },
    comment: { icon: "chatbubble-ellipses-outline", label: "Comment", count: count(engagement.commentCount), on: onComment, color: "#FFFFFF", glow: false },
    share: { icon: "arrow-redo-outline", label: "Share", count: "", on: onShare, color: "#FFFFFF", glow: false },
    save: { icon: engagement.saved ? "bookmark" : "bookmark-outline", label: engagement.saved ? "Saved" : "Save", count: "", on: onSave, color: engagement.saved ? accentColor : "#FFFFFF", glow: false },
    report: { icon: engagement.reported ? "flag" : "flag-outline", label: engagement.reported ? "Reported" : "Report", count: "", on: onReport, color: engagement.reported ? accentColor : "rgba(255,255,255,0.86)", glow: false },
  } as const;
  return (
    <View style={s.actions} pointerEvents="box-none">
      {CHURCH_ROOM_ACTIONS.map((name) => {
        const a = config[name];
        return (
          <View key={name} style={s.actionItem}>
            <Pressable
              onPress={a.on}
              hitSlop={6}
              style={({ pressed }) => [s.actionButton, pressed ? s.actionPressed : null]}
              accessibilityRole="button"
              accessibilityLabel={a.count ? `${a.label}, ${a.count}` : a.label}
            >
              <Ionicons
                name={a.icon as any}
                size={name === "like" ? 25 : 22}
                color={a.color}
                style={
                  a.glow
                    ? { textShadowColor: REVIEW_LIKED_GLASS.glowColor, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12 }
                    : undefined
                }
              />
            </Pressable>
            {a.count ? <Text style={s.actionCount}>{a.count}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

/** Double tap = Like: a short heart (same look as on the TikTok pages). */
function ChurchRoomHeart({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const progress = useRef(new Animated.Value(0)).current;
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: 700, useNativeDriver: false });
    animation.start(({ finished }) => {
      if (finished) onDoneRef.current();
    });
    return () => animation.stop();
  }, [progress]);
  const scale = progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.6, 1.15, 1.25] });
  const opacity = progress.interpolate({ inputRange: [0, 0.2, 0.7, 1], outputRange: [0, 1, 1, 0] });
  return (
    <Animated.View pointerEvents="none" style={[s.heart, { left: x - 45, top: y - 45, opacity, transform: [{ scale }] }]}>
      <Ionicons
        name="heart"
        size={90}
        color={REVIEW_LIKED_GLASS.color}
        style={{ textShadowColor: REVIEW_LIKED_GLASS.glowColor, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 20 }}
      />
    </Animated.View>
  );
}

const TEXT_SHADOW = { textShadowColor: "rgba(0,0,0,0.75)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 };

const s = StyleSheet.create({
  page: { width: "100%", backgroundColor: "#000000", overflow: "hidden" },
  photoDim: { backgroundColor: "rgba(0,0,0,0.35)" },
  dots: { position: "absolute", top: 26.5, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.45)" },
  dotActive: { width: 16 },
  photoFrame: {
    position: "absolute",
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  photoFrameImage: { width: "100%", height: "100%" },
  photoInner: { position: "absolute" },
  zoomDark: { backgroundColor: "#000000" },
  textCard: { flex: 1, justifyContent: "center", paddingLeft: 28, paddingRight: 80, paddingTop: 72 },
  quoteMark: { fontSize: 64, lineHeight: 64, fontWeight: "800", opacity: 0.55, marginBottom: -14, marginLeft: -4 },
  announceIcon: { opacity: 0.85, marginBottom: 14 },
  textTitle: { color: "#FFFFFF", fontSize: 24, lineHeight: 31, fontWeight: "800", letterSpacing: 0.2 },
  textRule: { width: 32, height: 2.5, borderRadius: 2, marginTop: 14, marginBottom: 16, opacity: 0.85 },
  textBody: { color: "rgba(255,255,255,0.88)", fontSize: 17, lineHeight: 26, fontWeight: "500" },
  measure: { position: "absolute", left: 0, right: 0, opacity: 0 },
  readMore: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", marginTop: 12, paddingVertical: 4 },
  readMoreText: { fontSize: 14, fontWeight: "800", letterSpacing: 0.3 },
  kindBadgeQuiet: { opacity: 0.85 },
  kindTextQuiet: { fontSize: 10, letterSpacing: 1.6 },
  kindBadge: {
    position: "absolute",
    top: 16,
    left: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 22,
    paddingHorizontal: 9,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(6,10,20,0.6)",
    overflow: IOS ? "visible" : "hidden",
    // Very soft accent glow (iOS only; Android stays flat and clean).
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
  },
  kindGlass: { borderRadius: 11 },
  /** Simple category mark: a small diamond. */
  kindMark: { width: 5, height: 5, borderRadius: 1, transform: [{ rotate: "45deg" }] },
  kindText: {
    fontSize: 9.5,
    lineHeight: 11,
    fontWeight: "700",
    letterSpacing: 1.5,
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  heart: { position: "absolute", width: 90, height: 90, alignItems: "center", justifyContent: "center" },
  bottomFade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  actions: { position: "absolute", right: 12, bottom: 28, alignItems: "center", gap: 12 },
  actionItem: { alignItems: "center" },
  actionButton: {
    width: ACTION_SIZE,
    height: ACTION_SIZE,
    borderRadius: ACTION_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(12,12,20,0.46)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  actionPressed: { transform: [{ scale: 0.92 }], backgroundColor: "rgba(255,255,255,0.14)" },
  actionCount: { color: "#FFFFFF", fontSize: 11, fontWeight: "700", marginTop: 3, ...TEXT_SHADOW },
  meta: { position: "absolute", left: 16, right: 80, bottom: 26 },
  captionTitle: { color: "#FFFFFF", fontSize: 19, lineHeight: 24, fontWeight: "800", ...TEXT_SHADOW },
  captionBody: { color: "rgba(255,255,255,0.88)", fontSize: 14, lineHeight: 20, marginTop: 4, ...TEXT_SHADOW },
  attribution: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  avatarRing: { borderWidth: 1.5, borderRadius: 999, padding: 2 },
  churchName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700", ...TEXT_SHADOW },
  when: { color: "rgba(255,255,255,0.6)", fontSize: 11.5, marginTop: 1, ...TEXT_SHADOW },
});
