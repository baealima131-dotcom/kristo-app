import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Stack, router, useNavigation } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { fetchTikTokLinkFeed, peekTikTokLinkFeed, type TikTokLinkFeed } from "@/src/lib/videoAccountApi";
import {
  WatchExternalVideoSurface,
  WatchPanelActions,
  WatchVideoMeta,
} from "@/src/components/homeFeed/HomeFeedWatchScreen";
import { FeedVideoCover } from "@/src/components/homeFeed/VideoPostFallbackPoster";
import { ChurchRoomFeedPage } from "@/src/components/videoLinks/ChurchRoomFeedPage";
import { isChurchRoomVerticalItem } from "@/src/lib/churchRoomVerticalItem";
import { FeedReportSheet } from "@/src/components/homeFeed/FeedReportSheet";
import { FeedCommentsSheet } from "@/src/components/homeFeed/FeedCommentsSheet";
import { HomeFeedShareSheet } from "@/src/components/homeFeed/HomeFeedShareSheet";
import { ShareToChatSheet } from "@/src/components/homeFeed/ShareToChatSheet";
import {
  homeFeedCommentPostId,
  homeFeedScheduleEngagementId,
  resolveBestFeedPosterUri,
} from "@/src/components/homeFeed/homeFeedUtils";
import { syncHomeFeedLike } from "@/src/components/homeFeed/homeFeedApi";
import { feedToggleLike, feedToggleSave } from "@/src/lib/homeFeedStore";
import {
  resolveHomeFeedDiscussionCount,
  resolveHomeFeedLikeState,
  resolveHomeFeedSavedState,
  setHomeFeedDiscussionCountOverride,
  setHomeFeedOptimisticLike,
  setHomeFeedOptimisticSaved,
  setHomeFeedReported,
  syncHomeFeedEngagementFromServerLikes,
} from "@/src/lib/homeFeedEngagement";
import { normalizeCommentPostId, userHasActiveChurchMembership } from "@/src/lib/homeFeedComments";
import { buildHomeFeedSharePayload, type HomeFeedSharePayload } from "@/src/lib/homeFeedShare";
import { getSessionSync } from "@/src/lib/kristoSession";
import { youtubeVideoIdFromUrl } from "@/src/lib/externalVideoPlayerHtml";
import {
  DOUBLE_TAP,
  REVIEW_LIKED_GLASS,
  REVIEW_LIKE,
  REVIEW_LIKE_ACTIONS,
  REVIEW_PANEL_ACTIONS,
  REVIEW_PILL,
  TIKTOK_REVIEW_VARIANT_BUILD,
  doubleTapShouldLike,
  isDoubleTap,
  isTikTokHeaderTap,
  reviewLikeTop,
  reviewPanelHeight,
  tiktokProfileUrlFromVideoUrl,
} from "@/src/lib/tiktokReviewVariant";
import { refreshTikTokPanelSwitch, useTikTokReviewVariant } from "@/src/lib/tiktokPanelSwitch";
import { markPostReportedLocally } from "@/src/lib/homeFeedReport";
import { baseFeedId } from "@/src/lib/scheduleSlotUtils";
import { setVideoPlaybackPrefs, useVideoPlaybackPrefs } from "@/src/lib/videoPlaybackPrefs";
import {
  TIKTOK_FEED_MAX_PLAYS,
  newTikTokFeedSession,
  orderTikTokFeedItems,
  rankVerticalFeedOrder,
  tiktokFeedSessionOrder,
  tiktokFeedStartIndex,
  type TikTokFeedSession,
} from "@/src/lib/tiktokFeedLoop";
import {
  loadVerticalFeedMemory,
  markVerticalFeedPostSeen,
  peekVerticalFeedMemory,
  rememberVerticalFeedSessionFirst,
} from "@/src/lib/verticalFeedMemory";
import { recordQualifiedHomeFeedPostView } from "@/src/lib/homeFeedPostViews";
import { KristoBrandLogo } from "@/src/components/homeFeed/KristoBrandLogo";
import { HEADER_INBOX_ROUTES, HeaderInboxIcons } from "@/src/components/homeFeed/HeaderInboxIcons";
import { PremiumSearchButton } from "@/src/components/homeFeed/HomeFeedTopBar";
import { openMessagesInbox } from "@/src/lib/openMessagesInbox";
import { queueHomeFeedSearchRequest } from "@/src/lib/homeFeedSearchRequest";

// Ask the purple-panel kill switch early (when this route loads), so the first page has the answer.
if (TIKTOK_REVIEW_VARIANT_BUILD) void refreshTikTokPanelSwitch();
// Read the on-device order memory (seen posts, recent first posts) early as well.
void loadVerticalFeedMemory();

/** A post counts as seen after this long in front (its next sessions place it lower). */
const VERTICAL_FEED_SEEN_MS = 2000;

/**
 * TikTok-only video-link feed (Home long-press): one post per screen, full screen, swiped up /
 * down like TikTok / Reels. TikTok's official Embed Player is only the video engine (its playback
 * controls off; its logo, author and public counts stay visible). Kristo adds only what TikTok does
 * not show: Save and Report (no second like / comment / share next to TikTok's), the church /
 * creator (church → Church Overview, creator → Video Account) with a short caption bottom-left, and
 * tap to turn the sound on / play / pause. Only the post in front has a player; the others show
 * their cover, so they never play.
 */

/**
 * Layout around the TikTok Embed Player's own UI, which must stay visible and uncovered (TikTok
 * Developer Terms III.3(n)). Measured on Android (1080×2400, 420 dpi), in parts of the screen height:
 * - TikTok author header (shown at start / when paused): top left, down to ~8 % of the height;
 * - TikTok logo: top right, down to ~7 %;
 * - TikTok like / comment / share counts: right edge, from ~77 % down.
 * Kristo's rail (KRISTO mark + Save + Report) is centred in the free right-hand space between
 * TikTok's logo and TikTok's counts (owner's choice 2026-11-25), never above RAIL_MIN_TOP_RATIO or
 * below RAIL_MAX_BOTTOM_RATIO. Back and the sound chip
 * sit in Kristo's own top bar ABOVE the video (TOP_BAR), so they are high on the screen and still
 * never over TikTok's author header or logo.
 */
/**
 * Kristo's top bar between the status bar and the video. A vertical (9:16) video still gets the full
 * width: e.g. iPhone 15 393 × (852 − 59 − 34 − 40) = 393 × 719, and 9:16 at 393 wide needs 699.
 */
const TOP_BAR = 40;
/** Room kept free on each side of the centred logo: padding + Back (34) + gap + Search (36) + margin. */
const HEADER_SIDE_INSET = 10 + 34 + 10 + 36 + 8;
/** Free right-hand space: below TikTok's logo (ends ~7 %) and above TikTok's counts (start ~77 %). */
const RAIL_MIN_TOP_RATIO = 0.1;
const RAIL_MAX_BOTTOM_RATIO = 0.72;
/** The middle of that space (between the logo's end at 7 % and the counts' start at 77 %). */
const RAIL_CENTER_RATIO = 0.42;
/** Height of the Kristo rail (KRISTO mark + Save + Report) until it has been measured. */
const RAIL_EST_HEIGHT = 120;

function railTop(pageHeight: number, railHeight: number = RAIL_EST_HEIGHT): number {
  const centred = Math.round(pageHeight * RAIL_CENTER_RATIO - railHeight / 2);
  const minTop = Math.round(pageHeight * RAIL_MIN_TOP_RATIO);
  const maxTop = Math.round(pageHeight * RAIL_MAX_BOTTOM_RATIO) - railHeight;
  return Math.max(minTop, Math.min(centred, maxTop));
}
/** A touch that moves less than this (px) and ends within TAP_MAX_MS is a tap, not a swipe. */
const TAP_SLOP = 12;
const TAP_MAX_MS = 350;
/** Vertical move (px) that counts as a swipe to the next / previous post. */
const SWIPE_MIN = 60;
/** Part of the screen a drag must cover to move to the next / previous post (Android). */
const DRAG_PAGE_RATIO = 0.15;
/**
 * iOS only (approved and verified on iPhone 15, 2026-11-24): the native paging is the single
 * source of navigation (no JS swipe fallback, no pause on drag), and the neighbours of the post in
 * front (±1) get a prepared player (muted, paused) so a swipe starts the next / previous video at
 * once; activation recovers an automatic pause; background → return resumes a playing video.
 * Android keeps its verified behavior (plain paging, one player).
 */
const IOS_FEED_TUNING = Platform.OS === "ios";
const GOLD = "#D9B35F";
/** Kristo header purple and gold rule (same as the Home header, homeFeedPremiumStyles.headerSolid). */
const KRISTO_PURPLE = "#241038";
const GOLD_RULE = "rgba(245,215,120,0.38)";
const GOLD_SOFT = "#F6E5B5";

/**
 * The root navigator is a Slot: opening the author (Video Account) or a Church Overview replaces this
 * screen, and Back re-creates it. The post in front is remembered here when the screen goes away, and
 * the re-created feed starts on it (by post id). A fresh open from the Home long-press clears it, so
 * that always starts on the first post.
 */
let returnPostId: string | null = null;
/** Where that post's video was (seconds) and whether it was playing, as seen before leaving. */
let returnPlayback: { postId: string; time: number; playing: boolean } | null = null;

/**
 * The feed session's order: created on a fresh open, kept for the whole session (Back from an author /
 * Church Overview, background / return, swipes), replaced by the next fresh open from Home.
 */
let feedSession: TikTokFeedSession | null = null;
/** The previous session's first post (a new session avoids starting with it again). */
let lastSessionFirst: string | null = null;
/** When the current session started (the time its weighted order is computed for). */
let feedSessionStartedAt = 0;

/**
 * The current session's order for these posts. Fresh open: weighted order (seen memory, small
 * freshness bonus, per-open jitter, author spread, recent first posts avoided). After that the
 * session's order is kept (new posts at the end, removed ones drop out).
 */
function feedSessionOrderFor(rawItems: any[] | undefined): string[] {
  const ids = (rawItems || []).map((row: any) => String(row?.id || ""));
  if (!feedSession) return ids;
  if (!feedSession.order && rawItems?.length) {
    return rankVerticalFeedOrder(rawItems, { seed: feedSession.seed, nowMs: feedSessionStartedAt, memory: peekVerticalFeedMemory() });
  }
  return tiktokFeedSessionOrder(ids, feedSession);
}

/** Home long-press (fresh open): forget the remembered post, and start a new feed session (new order). */
export function clearTikTokFeedReturnPost() {
  returnPostId = null;
  returnPlayback = null;
  feedSession = null;
  sharedOpenPostId = null;
}

/** A shared post opened from a chat: the feed starts on it, and says so if it is not available. */
let sharedOpenPostId: string | null = null;

/**
 * Open a shared post (from a chat message) in this feed, on that exact post: a new feed session
 * starts on it by id (the same start-by-id as Back from an author). Nothing else changes — the order,
 * the swipes, author / church / Back all behave as in any session.
 */
export function openTikTokFeedAtPost(postId: string) {
  const id = String(postId || "").trim();
  returnPostId = id || null;
  returnPlayback = null;
  feedSession = null;
  sharedOpenPostId = id || null;
}

function TikTokFeedPage({
  item,
  active,
  autoplay,
  sound,
  pauseSignal,
  playSignal,
  height,
  bottomInset,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
  onSwipe,
  onActiveMutedChange,
  onDoubleTapLike,
  resume,
  onActiveSnapshot,
  nearActive,
}: {
  /** The list did not take the swipe (its native scroll was blocked): move one post up / down. */
  onSwipe: (direction: 1 | -1) => void;
  /** The post in front reports whether it plays muted (the "tap for sound" chip is in the top bar). */
  onActiveMutedChange: (muted: boolean) => void;
  /** EXPERIMENTAL review variant only: a double tap on the video likes the post (never unlikes). */
  onDoubleTapLike?: (item: any) => void;
  /** Back from an author / Church Overview: continue this post's video there (playing or paused). */
  resume?: { time: number; playing: boolean };
  /** The post in front reports its playback position and whether it plays (saved when leaving). */
  onActiveSnapshot: (postId: string, time: number, playing: boolean) => void;
  /** iOS preload: this post is the one in front or its direct neighbour (±1). */
  nearActive: boolean;
  item: any;
  active: boolean;
  /** Settings → Autoplay Videos. */
  autoplay: boolean;
  /** Settings → Autoplay With Sound. */
  sound: boolean;
  pauseSignal: number;
  playSignal: number;
  height: number;
  bottomInset: number;
  /** EXPERIMENTAL review variant only (TIKTOK_REVIEW_VARIANT): Kristo's own like / comment / share. */
  onLike?: (item: any) => void;
  onComment?: (item: any) => void;
  onShare?: (item: any) => void;
  onSave: (item: any) => void;
  onReport: (item: any) => void;
}) {
  // Purple panel: this build has it AND the server kill switch is ON (else the compliant layout).
  const TIKTOK_REVIEW_VARIANT = useTikTokReviewVariant();
  const cover = resolveBestFeedPosterUri(item, String(item?.id || ""));
  const { width: pageWidth } = useWindowDimensions();
  const [tapSignal, setTapSignal] = useState(0);
  // What the viewer saw at the moment of the tap (playing or not): the tap's meaning, fixed then.
  const [tapWasPlaying, setTapWasPlaying] = useState(false);
  const touchRef = useRef<{ x: number; y: number; lx: number; ly: number; at: number } | null>(null);
  const [playback, setPlayback] = useState({ playing: false, muted: false });
  // A post restored as paused (back from an author) shows its play icon right away.
  const [seenPlaying, setSeenPlaying] = useState(() => Boolean(resume && !resume.playing));
  const [railHeight, setRailHeight] = useState(RAIL_EST_HEIGHT);
  // Review variant: double tap = Like. The first tap waits DOUBLE_TAP.maxMs before acting as a single tap.
  const lastTapRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [heartBurst, setHeartBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const clearHeartBurst = useCallback(() => setHeartBurst(null), []);
  useEffect(
    () => () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    },
    []
  );
  // Autoplay Videos OFF: the player opens only when the viewer taps play (then it starts at once).
  const [userStarted, setUserStarted] = useState(false);
  // iOS (Autoplay ON): the neighbours (±1) keep a prepared, muted, paused player; only the post in
  // front is active. Android / Autoplay OFF: one player, opened for the post in front only.
  const preloadNeighbour = IOS_FEED_TUNING && autoplay && nearActive && !active;
  const playerOpen = (active && (autoplay || userStarted)) || preloadNeighbour;
  useEffect(() => {
    if (!active) {
      setPlayback({ playing: false, muted: false });
      setSeenPlaying(false);
      setUserStarted(false);
    }
  }, [active]);
  const onPlaybackChange = useCallback((next: { playing: boolean; muted: boolean }) => {
    setPlayback(next);
    if (next.playing) setSeenPlaying(true);
  }, []);
  useEffect(() => {
    if (active) onActiveMutedChange(playback.muted);
  }, [active, playback.muted, onActiveMutedChange]);
  // Playback position of the post in front (from the player page), for coming back to it.
  const positionRef = useRef(resume?.time || 0);
  const postIdForSnapshot = String(item?.id || "");
  const handlePosition = useCallback(
    (seconds: number) => {
      positionRef.current = seconds;
      onActiveSnapshot(postIdForSnapshot, seconds, playbackPlayingRef.current);
    },
    [onActiveSnapshot, postIdForSnapshot]
  );
  const playbackPlayingRef = useRef(false);
  useEffect(() => {
    playbackPlayingRef.current = playback.playing;
    if (active) onActiveSnapshot(postIdForSnapshot, positionRef.current, playback.playing);
  }, [active, playback.playing, onActiveSnapshot, postIdForSnapshot]);

  return (
    <View style={[s.page, { height }]}>
      {/* The video is the screen: TikTok's player as video engine only. It takes no touches
          (pointerEvents none), so a swipe starting anywhere on the video moves the pager and a
          tap reaches Kristo's overlay below. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {playerOpen ? (
          <WatchExternalVideoSurface
            item={item}
            tiktok={{
              engineOnly: true,
              autoplay: true,
              sound,
              tapSignal,
              tapWasPlaying,
              pauseSignal,
              playSignal,
              onPlaybackChange,
              // Ends while still in front: plays again by itself, 3 plays in total, then end cover.
              maxPlays: TIKTOK_FEED_MAX_PLAYS,
              // Back from an author / Church Overview (the feed's own stack): continue if it was playing.
              resumeOnFocus: true,
              ...(active ? { onPosition: handlePosition } : {}),
              // Back from an author: continue where it was (stays paused if the viewer had paused).
              ...(resume ? { startAt: resume.time, startPaused: !resume.playing } : {}),
              ...(IOS_FEED_TUNING && autoplay ? { standbyCapable: true, standby: !active, resumeOnReturn: true } : {}),
            }}
          />
        ) : (
          <View style={s.inactive}>{cover ? <FeedVideoCover uri={cover} dim={false} /> : null}</View>
        )}
      </View>

      {/* Tap anywhere on the video: play / sound on / pause. Raw touch events, not a Pressable:
          a Pressable takes the JS responder and blocks the list's native swipe while the JS thread
          is busy (e.g. while TikTok's player loads), so swipes were lost. */}
      <View
        style={StyleSheet.absoluteFill}
        onTouchStart={(e) => {
          touchRef.current = {
            x: e.nativeEvent.pageX,
            y: e.nativeEvent.pageY,
            lx: e.nativeEvent.locationX,
            ly: e.nativeEvent.locationY,
            at: Date.now(),
          };
        }}
        onTouchEnd={(e) => {
          const start = touchRef.current;
          touchRef.current = null;
          if (!start || !active) return;
          const dx = e.nativeEvent.pageX - start.x;
          const dy = e.nativeEvent.pageY - start.y;
          // Android: a swipe reaching here means the list's native scroll did not take it (it sends
          // a cancel when it does): move to the next / previous post ourselves.
          // iOS: the overlay gets touchEnd even when the list took the swipe, so this would fight the
          // native paging; the native list is the only navigator there (taps only here).
          if (Math.abs(dy) > SWIPE_MIN && Math.abs(dy) > Math.abs(dx)) {
            if (!IOS_FEED_TUNING) onSwipe(dy < 0 ? 1 : -1);
            return;
          }
          if (Math.abs(dx) + Math.abs(dy) > TAP_SLOP || Date.now() - start.at > TAP_MAX_MS) return;
          // Fixed now, at the touch (the single tap may only act DOUBLE_TAP.maxMs later).
          const sawPlaying = playback.playing;
          const singleTap = () => {
            // EXPERIMENTAL review variant: while paused, TikTok's player shows its author header (top
            // left); a tap on it opens that creator on TikTok (the player itself takes no touches here).
            if (
              TIKTOK_REVIEW_VARIANT &&
              playerOpen &&
              seenPlaying &&
              !playback.playing &&
              isTikTokHeaderTap(start.lx, start.ly, pageWidth, height)
            ) {
              const profileUrl = tiktokProfileUrlFromVideoUrl(item?.videoUrl || item?.url);
              if (profileUrl) {
                void Linking.openURL(profileUrl).catch(() => {});
                return;
              }
            }
            if (!playerOpen) setUserStarted(true);
            else {
              setTapWasPlaying(sawPlaying);
              setTapSignal((n) => n + 1);
            }
          };
          if (TIKTOK_REVIEW_VARIANT && onDoubleTapLike) {
            // Review variant: a second tap within DOUBLE_TAP.maxMs = Like (and no play / pause); a lone
            // tap acts as the usual single tap once that time has passed.
            const tap = { at: Date.now(), x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
            if (isDoubleTap(lastTapRef.current, tap)) {
              lastTapRef.current = null;
              if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
              onDoubleTapLike(item);
              setHeartBurst({ key: tap.at, x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
              return;
            }
            lastTapRef.current = tap;
            if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = setTimeout(() => {
              singleTapTimerRef.current = null;
              lastTapRef.current = null;
              singleTap();
            }, DOUBLE_TAP.maxMs);
            return;
          }
          singleTap();
        }}
        onTouchCancel={() => {
          touchRef.current = null;
        }}
        accessible
        accessibilityRole="button"
        accessibilityLabel={playback.playing ? "Simamisha video" : "Cheza video"}
        onAccessibilityTap={() => {
          if (!active) return;
          if (!playerOpen) setUserStarted(true);
          else {
            setTapWasPlaying(playback.playing);
            setTapSignal((n) => n + 1);
          }
        }}
      />

      {heartBurst ? <HeartBurst key={heartBurst.key} x={heartBurst.x} y={heartBurst.y} onDone={clearHeartBurst} /> : null}

      {/* Play icon only when the video waits for the viewer (paused, or Autoplay Videos OFF). */}
      {active && !playback.playing && (seenPlaying || !autoplay) ? (
        <View style={s.centerIcon} pointerEvents="none">
          <Ionicons name="play" size={54} color="rgba(255,255,255,0.85)" />
        </View>
      ) : null}

      {/* Soft fade behind Kristo's bottom-left text. Diagonal (from the bottom-left corner), so it has
          no straight edge on the video, and it is fully transparent before the right edge, so it never
          dims TikTok's own counts there. */}
      <LinearGradient
        colors={["rgba(0,0,0,0.6)", "rgba(0,0,0,0.22)", "transparent"]}
        locations={[0, 0.5, 0.85]}
        start={{ x: 0, y: 1 }}
        end={{ x: 0.45, y: 0.55 }}
        style={[s.bottomFade, { height: 260 + bottomInset }]}
        pointerEvents="none"
      />

      {/* Right: Kristo App's own buttons. Placed between TikTok's logo (top right) and TikTok's own
          like / comment / share counts (bottom right) so it never covers TikTok branding or
          attribution; the "KRISTO" label and gold frame keep its counts apart from TikTok's. */}
      {TIKTOK_REVIEW_VARIANT ? (
        // EXPERIMENTAL review-only variant (see src/lib/tiktokReviewVariant.ts): one vertical Kristo
        // action column — Like on top, then an opaque Kristo panel holding Comment, Share and Save that
        // covers TikTok's native interaction area (like / comment / share + counts, paused gear).
        // TikTok's logo and author header stay visible.
        // EXPERIMENTAL review-only variant: one vertical Kristo column — Like (standalone, larger, soft
        // "glass" liked state), a small gap, then an opaque Kristo panel holding Comment, Share and Save
        // that covers TikTok's native interaction area (like / comment / share + counts, paused gear).
        // TikTok's logo and author header stay visible.
        <>
          {/* Like: standalone, at the play / pause icon's level. */}
          <View style={[s.reviewLike, { top: reviewLikeTop(height) }]} pointerEvents="box-none">
            <WatchPanelActions
              item={item}
              layout="rail"
              railActions={REVIEW_LIKE_ACTIONS}
              railLikeIconSize={REVIEW_LIKE.iconSize}
              railLikedGlass={REVIEW_LIKED_GLASS}
              onLike={onLike ? () => onLike(item) : undefined}
              onSave={() => onSave(item)}
              onReport={() => onReport(item)}
            />
          </View>
          {/* The opaque panel over TikTok's native interaction column: Comment, Share, Save. */}
          <View style={[s.reviewPill, { minHeight: reviewPanelHeight(height) }]}>
            <WatchPanelActions
              item={item}
              layout="rail"
              railActions={REVIEW_PANEL_ACTIONS}
              onComment={onComment ? () => onComment(item) : undefined}
              onShare={onShare ? () => onShare(item) : undefined}
              onSave={() => onSave(item)}
              onReport={() => onReport(item)}
            />
          </View>
        </>
      ) : (
        <View
          style={[s.rail, { top: railTop(height, railHeight) }]}
          onLayout={(event) => {
            const h = Math.round(event.nativeEvent.layout.height);
            if (h > 0 && h !== railHeight) setRailHeight(h);
          }}
        >
          <Text style={s.railLabel}>KRISTO</Text>
          <WatchPanelActions
            item={item}
            layout="rail"
            onSave={() => onSave(item)}
            onReport={() => onReport(item)}
          />
        </View>
      )}

      {/* Bottom left: church / creator (opens Church Overview / Video Account) and a short caption.
          Review variant: same presentation, a little higher, without the generic "Video" line. */}
      {TIKTOK_REVIEW_VARIANT ? (
        <View style={[s.meta, { bottom: bottomInset + 34 }]} pointerEvents="box-none">
          <WatchVideoMeta item={item} fallbackTitle="" overlay hideGenericTitle refined />
        </View>
      ) : (
        <View style={[s.meta, { bottom: bottomInset + 18 }]} pointerEvents="box-none">
          <WatchVideoMeta item={item} fallbackTitle="" overlay />
        </View>
      )}
    </View>
  );
}

/** Review variant: a short heart at the double-tap point (grows, then fades; ~0.7 s). */
function HeartBurst({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const progress = useRef(new Animated.Value(0)).current;
  // Runs once per burst (the parent re-renders while the like is saved; that must not restart it).
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  useEffect(() => {
    // JS-driven: with the native driver the heart stayed invisible on Android (dev build).
    const animation = Animated.timing(progress, { toValue: 1, duration: 700, useNativeDriver: false });
    animation.start(({ finished }) => {
      if (finished) onDoneRef.current();
    });
    return () => animation.stop();
  }, [progress]);
  const scale = progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.6, 1.15, 1.25] });
  const opacity = progress.interpolate({ inputRange: [0, 0.2, 0.7, 1], outputRange: [0, 1, 1, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      style={[s.heartBurst, { left: x - 45, top: y - 45, opacity, transform: [{ scale }] }]}
    >
      <Ionicons
        name="heart"
        size={90}
        color={REVIEW_LIKED_GLASS.color}
        style={{ textShadowColor: REVIEW_LIKED_GLASS.glowColor, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 20 }}
      />
    </Animated.View>
  );
}

export default function TikTokVideoLinksScreen() {
  // Purple panel: this build has it AND the server kill switch is ON (else the compliant layout).
  const TIKTOK_REVIEW_VARIANT = useTikTokReviewVariant();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<TikTokLinkFeed | null>(() => peekTikTokLinkFeed());
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState("");
  const [pageHeight, setPageHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const [pauseSignal, setPauseSignal] = useState(0);
  const [playSignal, setPlaySignal] = useState(0);
  const [activeMuted, setActiveMuted] = useState(false);
  const prefs = useVideoPlaybackPrefs();
  const askedRef = useRef(false);

  // First time in the feed: the app-level question (not a system / microphone permission).
  useEffect(() => {
    if (!prefs || prefs.autoplayWithSound !== null || askedRef.current) return;
    askedRef.current = true;
    Alert.alert(
      "Allow videos to autoplay with sound?",
      "Videos in this feed start by themselves. You can change this any time in Settings → Video Playback.",
      [
        { text: "Not Now", style: "cancel", onPress: () => void setVideoPlaybackPrefs({ autoplayWithSound: false }) },
        { text: "Allow", onPress: () => void setVideoPlaybackPrefs({ autoplayWithSound: true }) },
      ],
      { cancelable: false }
    );
  }, [prefs]);

  // Report sheet (same component and behavior as the Home Feed).
  const [reportItem, setReportItem] = useState<any>(null);
  // EXPERIMENTAL review variant only: Kristo's own like / comment / share (same as the Home Feed).
  const [sharePayload, setSharePayload] = useState<HomeFeedSharePayload | null>(null);
  const [shareSourceItem, setShareSourceItem] = useState<any>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareToChatOpen, setShareToChatOpen] = useState(false);
  const [commentItem, setCommentItem] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchTikTokLinkFeed());
    } catch (e: any) {
      setError(String(e?.message || "Video za TikTok hazikupatikana."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // This session's order (fresh open → new seeded order; otherwise the session's order is kept).
  useState(() => {
    if (!feedSession) {
      feedSession = newTikTokFeedSession(Date.now(), lastSessionFirst);
      feedSessionStartedAt = Date.now();
    }
    return null;
  });
  const rawItems = data?.items;
  const sessionOrder = useMemo(() => feedSessionOrderFor(rawItems), [rawItems]);
  const items = useMemo(() => orderTikTokFeedItems(rawItems || [], sessionOrder), [rawItems, sessionOrder]);
  useEffect(() => {
    if (!sessionOrder.length || !feedSession) return;
    // Remember it: a reload keeps these positions (new posts at the end, removed ones drop out).
    feedSession = { ...feedSession, order: sessionOrder };
    lastSessionFirst = sessionOrder[0];
  }, [sessionOrder]);

  // Back from the author / Church Overview: start on the post that was in front (by id; gone → 0).
  // Resolved in the same render the posts first exist, before the list (and any player) mounts, so
  // the first post never becomes active on the way.
  const [resumePostId] = useState(() => {
    const id = returnPostId;
    returnPostId = null;
    return id;
  });
  const [sharedPostId] = useState(() => {
    const id = sharedOpenPostId;
    sharedOpenPostId = null;
    return id;
  });
  const [resumePlayback] = useState(() => {
    const saved = returnPlayback;
    returnPlayback = null;
    return saved;
  });
  // The restored post gets its position only until the viewer moves to another post.
  const [resumeActive, setResumeActive] = useState(true);
  const [startIndex, setStartIndex] = useState<number | null>(null);
  // A new session (fresh open or shared post), not Back into the same session.
  const [freshSession] = useState(() => !feedSession?.order);
  if (startIndex === null && items.length) {
    const start = tiktokFeedStartIndex(items, resumePostId);
    setStartIndex(start);
    setActiveIndex(start);
    // Remembered across restarts: the next sessions avoid starting with the same posts.
    if (freshSession) rememberVerticalFeedSessionFirst(String(items[start]?.id || ""));
  }

  // Seen memory + server view history: a post in front for ~2 s is remembered on this device (the
  // next sessions place it lower), and a qualified view goes to the existing record_view (video 3 s,
  // Church Room post 2 s — the server's own minimums).
  const activeItem = items[activeIndex];
  const activeItemId = String(activeItem?.id || "");
  const activeIsKristo = isChurchRoomVerticalItem(activeItem);
  const activeHasImages = Array.isArray(activeItem?.verticalImages) && activeItem.verticalImages.length > 0;
  useEffect(() => {
    if (!activeItemId || startIndex === null) return;
    const seenTimer = setTimeout(() => markVerticalFeedPostSeen(activeItemId), VERTICAL_FEED_SEEN_MS);
    const viewMs = activeIsKristo ? 2000 : 3000;
    const viewTimer = setTimeout(() => {
      void recordQualifiedHomeFeedPostView({
        postId: activeItemId,
        dwellMs: viewMs,
        mediaKind: activeIsKristo ? (activeHasImages ? "image" : "text") : "video",
      });
    }, viewMs);
    return () => {
      clearTimeout(seenTimer);
      clearTimeout(viewTimer);
    };
  }, [activeItemId, activeIsKristo, activeHasImages, startIndex]);
  // A shared post that is not in this viewer's feed (removed, hidden, or another church's post):
  // say so honestly instead of silently showing a different post as if it were the shared one.
  const [sharedMissing, setSharedMissing] = useState(false);
  const sharedCheckedRef = useRef(false);
  useEffect(() => {
    // Checked once, when the feed first has its posts.
    if (!sharedPostId || startIndex === null || sharedCheckedRef.current) return;
    sharedCheckedRef.current = true;
    const found = items.some((row: any) => String(row?.id || "") === sharedPostId);
    console.log("KRISTO_SHARED_POST_OPEN_VERTICAL", { postId: sharedPostId, found, startIndex });
    if (!found) setSharedMissing(true);
  }, [sharedPostId, startIndex, items]);
  useEffect(() => {
    if (!sharedMissing) return;
    const timer = setTimeout(() => setSharedMissing(false), 3500);
    return () => clearTimeout(timer);
  }, [sharedMissing]);
  useLayoutEffect(() => {
    if (startIndex !== null) activeIndexRef.current = startIndex;
  }, [startIndex]);
  if (resumeActive && startIndex !== null && activeIndex !== startIndex) setResumeActive(false);
  // Snapshot of the post in front (position, playing), frozen once the screen loses focus (the pause
  // that follows leaving must not overwrite "it was playing").
  const screenFocused = useIsFocused();
  const screenFocusedRef = useRef(screenFocused);
  useEffect(() => {
    screenFocusedRef.current = screenFocused;
  }, [screenFocused]);
  const snapshotRef = useRef<{ postId: string; time: number; playing: boolean } | null>(null);
  const handleActiveSnapshot = useCallback((postId: string, time: number, playing: boolean) => {
    if (!screenFocusedRef.current || !postId) return;
    snapshotRef.current = { postId, time, playing };
  }, []);
  // Leaving the screen (another root route replaces it): remember the post in front.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(
    () => () => {
      const item = itemsRef.current[activeIndexRef.current];
      returnPostId = item ? String(item.id || "") || null : null;
      const snap = snapshotRef.current;
      returnPlayback = snap && returnPostId && snap.postId === returnPostId ? snap : null;
    },
    []
  );

  const listRef = useRef<FlatList<any>>(null);
  /** A Church Room photo is zoomed in (local view state only): the feed does not move meanwhile. */
  const [photoZooming, setPhotoZooming] = useState(false);
  // iOS: true while the list itself is being dragged / settling, so nothing navigates on top of
  // the native paging (no double navigation).
  const listMovingRef = useRef(false);
  const goToPost = useCallback(
    (direction: 1 | -1) => {
      if (IOS_FEED_TUNING && listMovingRef.current) return;
      const next = Math.max(0, Math.min(items.length - 1, activeIndexRef.current + direction));
      if (next === activeIndexRef.current) return;
      listRef.current?.scrollToIndex({ index: next, animated: true });
      activeIndexRef.current = next;
      setActiveIndex(next);
    },
    [items.length]
  );

  const onScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!pageHeight) return;
      listMovingRef.current = false;
      const next = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.y / pageHeight)));
      if (next !== activeIndexRef.current) {
        // The old post loses its player (stops at once); the new one opens and starts by itself.
        activeIndexRef.current = next;
        setActiveIndex(next);
      } else if (!IOS_FEED_TUNING && prefs?.autoplayVideos !== false) {
        // Swipe let go on the same post: carry on playing (Android paused it at drag start;
        // iOS never pauses on drag, so a video the viewer paused stays paused).
        setPlaySignal((n) => n + 1);
      }
    },
    [pageHeight, items.length, prefs?.autoplayVideos]
  );

  const handleSave = useCallback((item: any) => {
    const postId = String(item?.id || "").trim();
    if (!postId) return;
    setHomeFeedOptimisticSaved(postId, !resolveHomeFeedSavedState(item, postId));
    feedToggleSave(postId);
  }, []);

  const handleLike = useCallback((item: any) => {
    const postId = homeFeedScheduleEngagementId(item);
    if (!postId) return;
    const current = resolveHomeFeedLikeState(item, postId);
    const liked = !current.likedByMe;
    const likeCount = Math.max(0, current.likeCount + (liked ? 1 : -1));
    setHomeFeedOptimisticLike(postId, { likedByMe: liked, liked, likeCount });
    // The shared like cache (filled by the Home Feed poll, which does not run while this feed is
    // in front) may still say "liked" and would win over the unlike: record the new state there.
    syncHomeFeedEngagementFromServerLikes([item], { [postId]: { likedByMe: liked, likeCount } });
    // This feed keeps its own copy of the rows (the Home Feed store updates its own): a stale
    // likedByMe: true on the row would otherwise keep the heart filled after an unlike.
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((row: any) =>
              homeFeedScheduleEngagementId(row) === postId ? { ...row, likedByMe: liked, liked, likeCount } : row
            ),
          }
        : prev
    );
    feedToggleLike(postId);
    syncHomeFeedLike(postId, liked);
  }, []);

  // EXPERIMENTAL review variant: double tap = Like; an already-liked post stays liked.
  const handleDoubleTapLike = useCallback(
    (item: any) => {
      const postId = homeFeedScheduleEngagementId(item);
      if (!postId) return;
      if (!doubleTapShouldLike(Boolean(resolveHomeFeedLikeState(item, postId).likedByMe))) return;
      handleLike(item);
    },
    [handleLike]
  );

  const handleComment = useCallback((item: any) => {
    if (!homeFeedCommentPostId(item)) return;
    if (!userHasActiveChurchMembership(getSessionSync())) {
      Alert.alert("Join a church", "Join a church to comment on posts.");
      return;
    }
    setCommentItem(item);
  }, []);

  const handleShare = useCallback((item: any) => {
    const payload = buildHomeFeedSharePayload(item);
    if (!payload) return;
    setShareSourceItem(item);
    setSharePayload(payload);
    setShareOpen(true);
  }, []);

  const handleReport = useCallback((item: any) => {
    if (!normalizeCommentPostId(String(item?.id || "").trim())) return;
    setReportItem(item);
  }, []);

  const commentPostId = commentItem ? homeFeedCommentPostId(commentItem) : "";
  // Kristo pages (My Church Room posts) always have Kristo's Comment / Share sheets.
  const hasChurchRoomPosts = useMemo(() => items.some(isChurchRoomVerticalItem), [items]);
  const reportPostId = reportItem ? normalizeCommentPostId(String(reportItem?.id || "").trim()) : "";

  return (
    <View style={s.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      {loading && !data ? (
        <View style={s.center}>
          <ActivityIndicator color={GOLD} />
        </View>
      ) : error && !data ? (
        <View style={s.center}>
          <Text style={s.mutedText}>{error}</Text>
          <Pressable onPress={() => void load()} style={s.retryBtn}>
            <Text style={s.retryText}>Jaribu tena</Text>
          </Pressable>
        </View>
      ) : !items.length ? (
        <View style={s.center}>
          <Ionicons name="logo-tiktok" size={28} color={GOLD} />
          <Text style={s.mutedText}>Hakuna video za TikTok kwa sasa.</Text>
        </View>
      ) : (
        <View
          // The video sits between Kristo's top bar and the navigation bar, so no system bar (and no
          // Kristo control) is drawn over TikTok's logo, author header or counts.
          style={[s.pager, { marginTop: insets.top + TOP_BAR, marginBottom: insets.bottom }]}
          onLayout={(event) => {
            // Exact height (not rounded): pages must be exactly one screen tall, or each page drifts
            // a little and a thin line of the next / previous video shows at the edge.
            const h = event.nativeEvent.layout.height;
            if (h > 0 && h !== pageHeight) setPageHeight(h);
          }}
        >
          {pageHeight && prefs && startIndex !== null ? (
            <FlatList
              ref={listRef}
              data={items}
              initialScrollIndex={startIndex}
              keyExtractor={(item) => String(item?.id || "")}
              renderItem={({ item, index }) =>
                // My Church Room posts (Testimony / Announcement of the viewer's church): Kristo's own
                // page, no TikTok player. TikTok posts keep their page exactly as before.
                isChurchRoomVerticalItem(item) ? (
                  <ChurchRoomFeedPage
                    item={item}
                    active={index === activeIndex}
                    height={pageHeight}
                    onLike={handleLike}
                    onComment={handleComment}
                    onShare={handleShare}
                    onSave={handleSave}
                    onReport={handleReport}
                    onDoubleTapLike={handleDoubleTapLike}
                    onSwipe={goToPost}
                    onZoomChange={setPhotoZooming}
                    nearActive={Math.abs(index - activeIndex) <= 1}
                  />
                ) : (
                <TikTokFeedPage
                  item={item}
                  active={index === activeIndex}
                  autoplay={prefs?.autoplayVideos !== false}
                  sound={prefs?.autoplayWithSound === true}
                  pauseSignal={index === activeIndex ? pauseSignal : 0}
                  playSignal={index === activeIndex ? playSignal : 0}
                  height={pageHeight}
                  bottomInset={0}
                  {...(TIKTOK_REVIEW_VARIANT
                    ? { onLike: handleLike, onComment: handleComment, onShare: handleShare, onDoubleTapLike: handleDoubleTapLike }
                    : {})}
                  onSave={handleSave}
                  onReport={handleReport}
                  onSwipe={goToPost}
                  onActiveMutedChange={setActiveMuted}
                  onActiveSnapshot={handleActiveSnapshot}
                  resume={
                    resumeActive && index === startIndex && resumePlayback && String(item?.id || "") === resumePlayback.postId
                      ? { time: resumePlayback.time, playing: resumePlayback.playing }
                      : undefined
                  }
                  nearActive={Math.abs(index - activeIndex) <= 1}
                />
                )
              }
              // One post per page with plain native paging (snapToInterval / disableIntervalMomentum on
              // top of it blocked swiping back on Android). On iOS the native paging already picks the
              // right page for short flicks in both directions; it is the only navigator there.
              pagingEnabled
              // A photo of a Church Room post is zoomed: the feed stays on it.
              scrollEnabled={!photoZooming}
              showsVerticalScrollIndicator={false}
              getItemLayout={(_, index) => ({ length: pageHeight, offset: pageHeight * index, index })}
              onMomentumScrollEnd={onScrollEnd}
              // A swipe starts. Android: the video in front pauses right away (one video plays at a
              // time). iOS: it keeps playing under the finger and stops only once the active post
              // changes (standby), so playback never adds work during the gesture.
              onScrollBeginDrag={() => {
                listMovingRef.current = true;
                if (!IOS_FEED_TUNING) setPauseSignal((n) => n + 1);
              }}
              // Like TikTok / Reels: a drag of more than DRAG_PAGE_RATIO of the screen moves one post
              // (plain paging would snap back below half a page).
              onScrollEndDrag={(event) => {
                if (!pageHeight) return;
                const dragged = event.nativeEvent.contentOffset.y - activeIndexRef.current * pageHeight;
                // iOS: the native paging decides (velocity-based); nothing navigates here. A release
                // with no momentum (already on a page) settles at once.
                if (IOS_FEED_TUNING) {
                  const target = (event.nativeEvent as any).targetContentOffset?.y;
                  if (typeof target === "number" && Math.abs(target - event.nativeEvent.contentOffset.y) < 1) onScrollEnd(event);
                  return;
                }
                if (Math.abs(dragged) > pageHeight * DRAG_PAGE_RATIO) goToPost(dragged > 0 ? 1 : -1);
              }}
              windowSize={3}
              initialNumToRender={2}
              maxToRenderPerBatch={2}
              // iOS keeps the prepared neighbours attached (a detached player would stop loading).
              removeClippedSubviews={!IOS_FEED_TUNING}
            />
          ) : null}
        </View>
      )}

      {/* Kristo's top bar (above the video, Kristo purple like the Home header, thin gold rule), with
          Home's own pieces: Back, Search (opens Home's search), the KRISTO logo, Messages and Call.
          Covers the status bar area too. The "tap for sound" chip sits just below the bar. */}
      <View style={[s.topBarBg, { height: insets.top + TOP_BAR }]} pointerEvents="none" />
      <View style={[s.topBar, { top: insets.top }]} pointerEvents="box-none">
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          style={({ pressed }) => [s.backBtn, pressed ? s.backBtnPressed : null]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color={GOLD_SOFT} style={s.backIcon} />
        </Pressable>
        <PremiumSearchButton
          onPress={() => {
            // Home's existing search sheet: go to Home, which opens it once.
            queueHomeFeedSearchRequest("vertical-feed");
            router.navigate("/(tabs)" as any);
          }}
        />
        <View style={s.brandCenter} pointerEvents="none">
          <KristoBrandLogo />
        </View>
        <View style={s.headerInbox}>
          <HeaderInboxIcons
            onOpen={(target) =>
              // Same as Home: Messages returns to the inbox already in the stack; Call opens Calls.
              target === "messages" ? openMessagesInbox(navigation as any) : router.push(HEADER_INBOX_ROUTES[target] as any)
            }
          />
        </View>
      </View>
      <View style={[s.belowBar, { top: insets.top + TOP_BAR + 8 }]} pointerEvents="none">
        {sharedMissing ? (
          <View style={s.soundChip} pointerEvents="none" accessibilityLiveRegion="polite">
            <Ionicons name="information-circle" size={14} color={GOLD_SOFT} />
            <Text style={s.soundChipText}>This shared post is no longer available</Text>
          </View>
        ) : items.length && activeMuted && !isChurchRoomVerticalItem(items[activeIndex]) ? (
          <View style={s.soundChip} pointerEvents="none">
            <Ionicons name="volume-mute" size={14} color={GOLD_SOFT} />
            <Text style={s.soundChipText}>Gusa kuwasha sauti</Text>
          </View>
        ) : null}
      </View>

      {TIKTOK_REVIEW_VARIANT || hasChurchRoomPosts ? (
        <>
          <HomeFeedShareSheet
            visible={shareOpen}
            payload={sharePayload}
            sourceItem={shareSourceItem}
            openIn="vertical-feed"
            onClose={() => setShareOpen(false)}
            onOpenShareToChat={() => setShareToChatOpen(true)}
          />
          <ShareToChatSheet
            visible={shareToChatOpen}
            payload={sharePayload}
            sourceItem={shareSourceItem}
            openIn="vertical-feed"
            onClose={() => setShareToChatOpen(false)}
          />
          <FeedCommentsSheet
            visible={Boolean(commentItem)}
            postId={commentPostId}
            youtubeVideoId={youtubeVideoIdFromUrl(commentItem?.videoUrl || commentItem?.url)}
            railDiscussionCount={commentItem ? resolveHomeFeedDiscussionCount(commentItem, commentPostId) : 0}
            onClose={() => setCommentItem(null)}
            onDiscussionCountChange={(postId: string, count: number) => {
              const cleanId = normalizeCommentPostId(postId);
              if (cleanId && Number.isFinite(count)) setHomeFeedDiscussionCountOverride(cleanId, Math.max(0, count));
            }}
            onDiscussionCountBump={(postId: string, delta: number) => {
              const cleanId = normalizeCommentPostId(postId);
              if (!cleanId || !Number.isFinite(delta) || !delta) return;
              const row = items.find((x: any) => homeFeedCommentPostId(x) === cleanId) || {};
              setHomeFeedDiscussionCountOverride(cleanId, Math.max(0, resolveHomeFeedDiscussionCount(row, cleanId) + delta));
            }}
          />
        </>
      ) : null}
      <FeedReportSheet
        visible={Boolean(reportItem)}
        postId={reportPostId}
        authorUserId={String(reportItem?.createdBy || reportItem?.authorUserId || "").trim()}
        targetItem={reportItem}
        onClose={() => setReportItem(null)}
        onReported={(postId: string) => {
          const cleanId = baseFeedId(postId);
          if (!cleanId) return;
          void markPostReportedLocally(cleanId);
          setHomeFeedReported(cleanId);
        }}
        onBlocked={() => {}}
      />
    </View>
  );
}

const s = StyleSheet.create({
  // Pure black like the video, so there is no seam between the top bar and the video.
  safe: { flex: 1, backgroundColor: "#000000" },
  pager: { flex: 1 },
  page: { width: "100%", backgroundColor: "#000000", overflow: "hidden" },
  inactive: { flex: 1, backgroundColor: "#000000" },
  centerIcon: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  soundChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,215,120,0.25)",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  soundChipText: { color: GOLD_SOFT, fontSize: 12, fontWeight: "700" },
  bottomFade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  // Light: icons with a soft shadow, no box. The small gold "KRISTO" mark keeps Kristo's buttons
  // apart from TikTok's own counts lower on the right.
  rail: {
    position: "absolute",
    right: 6,
    alignItems: "center",
  },
  railLabel: {
    color: "#D9B35F",
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.4,
    marginBottom: 8,
    opacity: 0.9,
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // Clear of TikTok's counts on the right edge.
  meta: { position: "absolute", left: 12, right: 100 },
  // EXPERIMENTAL review variant: Like at the play / pause level; the opaque Kristo panel over TikTok's native area.
  reviewLike: {
    position: "absolute",
    right: REVIEW_PILL.right,
    width: REVIEW_PILL.width,
    alignItems: "center",
  },
  heartBurst: { position: "absolute", width: 90, height: 90, alignItems: "center", justifyContent: "center" },
  reviewPill: {
    position: "absolute",
    right: REVIEW_PILL.right,
    bottom: REVIEW_PILL.bottom,
    width: REVIEW_PILL.width,
    paddingVertical: 12,
    borderRadius: REVIEW_PILL.radius,
    alignItems: "center",
    justifyContent: "center",
    // Fully opaque: TikTok's native counts underneath must not show through.
    backgroundColor: KRISTO_PURPLE,
    borderWidth: 1,
    borderColor: "rgba(245,215,120,0.32)",
  },
  topBarBg: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: KRISTO_PURPLE,
    borderBottomWidth: 1,
    borderBottomColor: GOLD_RULE,
  },
  topBar: {
    position: "absolute",
    left: 0,
    right: 0,
    height: TOP_BAR,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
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
  backBtnPressed: { backgroundColor: "rgba(245,215,120,0.16)" },
  // KRISTO logo centred between Back + Search (left) and Messages + Call (right), as on Home.
  brandCenter: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: HEADER_SIDE_INSET,
    right: HEADER_SIDE_INSET,
    alignItems: "center",
    justifyContent: "center",
  },
  headerInbox: { marginLeft: "auto" },
  // The "tap for sound" / "shared post unavailable" chip, just below the bar.
  belowBar: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  // The chevron's visual centre sits right of its box: nudge it so it looks centred in the ring.
  backIcon: { marginLeft: -2 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  mutedText: { color: "rgba(255,255,255,0.72)", fontSize: 14, textAlign: "center" },
  retryBtn: { borderWidth: 1, borderColor: GOLD, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 8 },
  retryText: { color: GOLD, fontWeight: "800" },
});
