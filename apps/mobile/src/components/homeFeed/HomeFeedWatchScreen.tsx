import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  AppState,
  Image,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { allowWatchRotation, restoreAppPortrait } from "@/src/lib/watchOrientation";
import { getOngoingPrivateCallState } from "@/src/lib/privateCallOngoingStore";
import { reassertPrivateCallAudioSession } from "@/src/lib/privateCallAudioRenderer";

/**
 * After Watch media starts, stops or closes during a private call, give the call its audio
 * session back (the video / web player may have switched it to playback-only). Delayed so the
 * player finishes its own session change first.
 */
function restoreCallAudioAfterWatchMedia(source: string) {
  const callId = getOngoingPrivateCallState().call?.callId;
  if (!callId) return;
  setTimeout(() => void reassertPrivateCallAudioSession(callId, source), 400);
}
import { WebView } from "react-native-webview";
import { homeFeedMediaUrl } from "@/src/lib/homeFeedVideoUri";
import {
  buildFacebookSdkPlayerHtml,
  buildYouTubePlayerHtml,
  buildTikTokPlayerHtml,
  parseExternalPlayerMessage,
  tiktokVideoIdFromUrl,
  YOUTUBE_CLIENT_ORIGIN,
  youtubeVideoIdFromUrl,
} from "@/src/lib/externalVideoPlayerHtml";
import { useIsFocused } from "@react-navigation/native";
import { feedVideoEnded } from "@/src/lib/tiktokFeedLoop";
import {
  facebookOpenUrl,
  isFacebookPlayerHost,
  parseFacebookVideoUrl,
  isFacebookVideoLinkItem,
  isVerticalFacebookVideoItem,
  externalCountLabel,
  externalPlatformHiddenCounts,
  resolveExternalPlatformStats,
  facebookCoverWithFallback,
  externalCountDisplay,
  externalPlatformCount,
} from "@/src/lib/facebookVideoLink";
import { recordQualifiedHomeFeedPostView, useHomeFeedPostViewCount } from "@/src/lib/homeFeedPostViews";
import { markHomeFeedPostWatched } from "@/src/lib/homeFeedRotationMemory";
import { WatchCallBar } from "@/src/components/calls/OngoingCallTopBar";
import {
  safePauseVideoPlayer,
  safePlayVideoPlayer,
  safeSeekVideoPlayer,
} from "@/src/lib/expoVideoPlayerSafe";
import { useEventListener } from "expo";
import { useNavigation, useRouter } from "expo-router";
import { openMessagesInbox } from "@/src/lib/openMessagesInbox";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeFeedVideoOpenPayload } from "@/src/lib/homeFeedVideoMode";
import {
  hydrateAndCacheWatchVideo,
  resolveHomeFeedPlaybackUri,
  scheduleWatchNextVideoDiskCache,
} from "@/src/lib/homeFeedVideoDiskCache";
import { hydrateMediaPosterCacheForPlayback, resolveCachedMediaPoster } from "@/src/lib/mediaPosterCache";
import { resolveSavedFeedVideoPosterUri } from "@/src/lib/homeFeedPosterSavedUri";
import { resolveHomeFeedVideoUri } from "@/src/lib/homeFeedVideoStartup";
import { notePosterAspect, peekPosterAspect, peekVideoAspect, rememberVideoAspect } from "@/src/lib/videoAspectMemory";
import {
  notifyWatchPlaybackActive,
  notifyWatchPlaybackPaused,
  notifyWatchScreenClosed,
  notifyWatchScreenOpened,
} from "@/src/lib/homeFeedWatchPlaybackPriority";
import {
  clearHomeFeedVideoProgress,
  peekHomeFeedVideoRestoreSeek,
  saveHomeFeedVideoProgress,
} from "@/src/lib/homeFeedVideoProgressStore";
import { CINZEL_SEMIBOLD_FAMILY } from "@/src/lib/cinzelFont";
import { HEADER_INBOX_ROUTES, HeaderInboxIcons, type HeaderInboxTarget } from "./HeaderInboxIcons";
import {
  YOUTUBE_CARD_H_PADDING,
  resolveWatchPlayerHeight,
} from "@/src/lib/homeFeedYouTubeLayout";
import {
  defaultHomeFeedVideoAspectRatio,
  resolveHomeFeedVideoAspectRatio,
  resolveHomeFeedVideoDisplayType,
  resolveHomeFeedVideoDisplayTypeFromDimensions,
  resolveHomeFeedVideoDisplayTypeHint,
  type HomeFeedVideoDisplayType,
} from "@/src/lib/homeFeedVideoDisplayType";
import { resolveVideoDurationMs } from "@/src/lib/mediaVideoPoster";
import {
  formatFeedTimestamp,
  isChurchRoomMemberFeedPost,
  resolveChurchName,
  resolveFeedPostTypeTitle,
  resolveHomeFeedVideoTitle,
  resolveVideoUri,
} from "./homeFeedUtils";
import { FeedChurchBrandRow } from "./FeedChurchBrandRow";
import { FeedYouTubeCard } from "./FeedYouTubeCard";
import {
  SokoHomeProductCard,
  type SokoHomeProduct,
} from "./SokoHomeProducts";
import { FeedCommentsSheet } from "./FeedCommentsSheet";
import { FeedReportSheet } from "./FeedReportSheet";
import { HomeFeedShareSheet } from "./HomeFeedShareSheet";
import { ShareToChatSheet } from "./ShareToChatSheet";
import { useHomeFeedRowEngagement } from "@/src/lib/homeFeedEngagement";
import type { HomeFeedSharePayload } from "@/src/lib/homeFeedShare";
import { FeedVideoCover, FeedVideoPosterImage } from "./VideoPostFallbackPoster";
import { formatActionCount } from "./homeFeedUtils";
import {
  HOME_FEED_BG,
  HOME_FEED_BORDER,
  HOME_FEED_GOLD,
  HOME_FEED_GOLD_SOFT,
  HOME_FEED_MUTED,
} from "./theme";

const AVATAR_SIZE = 46;
const WATCH_ACTION_ICON_SIZE = 26;
const WATCH_PANEL_BORDER_TOP = "rgba(244, 208, 111, 0.30)";
const WATCH_PANEL_BORDER_BOTTOM = "rgba(168, 85, 247, 0.38)";
const WATCH_DATE_COLOR = "rgba(255,255,255,0.45)";
const AVATAR_RING_SIZE = AVATAR_SIZE + 6;
const WATCH_PANEL_TOP_RADIUS = 38;

type Props = {
  visible: boolean;
  payload: HomeFeedVideoOpenPayload | null;
  relatedItems: any[];
  /** Called when the viewer scrolls near the end of Up Next, to add more videos. */
  onUpNextEndReached?: () => void;
  sokoProducts: SokoHomeProduct[];
  onClose: () => void;
  onSelectRelated: (payload: HomeFeedVideoOpenPayload) => void;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onReport: () => void;
  onItemLike: (item: any) => void;
  onItemComment: (item: any) => void;
  onItemShare: (item: any) => void;
  onItemSave: (item: any) => void;
  onItemReport: (item: any) => void;
  commentsSheetOpen: boolean;
  commentTargetPostId: string;
  commentRailCount: number;
  onCloseComments: () => void;
  onDiscussionCountChange: (postId: string, count: number) => void;
  onDiscussionCountBump: (postId: string, delta: number) => void;
  reportSheetOpen: boolean;
  reportTargetPostId: string;
  reportTargetItem: any;
  onCloseReport: () => void;
  onReported: (postId: string) => void;
  shareSheetOpen: boolean;
  sharePayload: HomeFeedSharePayload | null;
  onCloseShare: () => void;
  onOpenShareToChat: () => void;
  shareToChatOpen: boolean;
  shareSourceItem: any;
  onCloseShareToChat: () => void;
};

/** Also used by the TikTok-only feed (app/video-links.tsx). */
export function WatchPanelActions({
  item,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
  layout = "row",
  railActions = ["save", "report"],
  railLikeIconSize,
  railLikedGlass,
}: {
  /** Rail only: which Kristo actions, top to bottom (default Save + Report). */
  railActions?: ReadonlyArray<"like" | "comment" | "share" | "save" | "report">;
  /** Rail only (TikTok review variant): a larger Like icon. */
  railLikeIconSize?: number;
  /** Rail only (TikTok review variant): liked state as a soft translucent heart with a glow. */
  railLikedGlass?: { color: string; glowColor: string; glowRadius: number };
  /**
   * "rail": vertical column over the video (TikTok-only feed) — only Save and Report, since TikTok's
   * player already shows its own like / comment / share; "row": the Watch bar (all actions).
   */
  layout?: "row" | "rail";
  item: any;
  onLike?: () => void;
  onComment?: () => void;
  onShare?: () => void;
  onSave: () => void;
  onReport: () => void;
}) {
  const engagement = useHomeFeedRowEngagement(item);
  const externalVideo = String(item?.source || "").trim() === "system-admin-video-link";
  // Facebook: Graph counts first, then counts a System Admin entered; others unchanged.
  const platformStats = externalVideo ? resolveExternalPlatformStats(item) : {};
  const platformCount = (value: unknown) => {
    const count = Number(value);
    return Number.isFinite(count) && count >= 0 ? count : 0;
  };
  const likeCount = engagement.likeCount + platformCount((platformStats as any).likes ?? (platformStats as any).likeCount);
  const commentCount = engagement.commentCount + platformCount((platformStats as any).comments ?? (platformStats as any).commentCount);
  // YouTube hid likes or turned comments off: say so instead of showing 0.
  const hiddenCounts = externalVideo ? externalPlatformHiddenCounts(item) : { likes: false, comments: false };
  // Video links: platform views (e.g. YouTube) plus Kristo views, in this bar with likes/comments.
  const kristoViewCount = useHomeFeedPostViewCount(String(item?.id || "").trim(), Number(item?.viewCount || 0));
  // Video links: real platform counts plus Kristo's own; "—" when the platform gave none.
  const likeLabel = externalVideo
    ? externalCountDisplay(engagement.likeCount, externalPlatformCount(item, "likes"), hiddenCounts.likes, formatActionCount)
    : externalCountLabel(likeCount, hiddenCounts.likes, formatActionCount);
  const commentLabel = externalVideo
    ? externalCountDisplay(engagement.commentCount, externalPlatformCount(item, "comments"), hiddenCounts.comments, formatActionCount)
    : externalCountLabel(commentCount, hiddenCounts.comments, formatActionCount);
  const rail = layout === "rail";
  const viewLabel = externalCountDisplay(kristoViewCount, externalPlatformCount(item, "views"), false, formatActionCount);

  if (rail) {
    // Icons only (screen readers get the names); Kristo's own counts when > 0. The default rail is
    // Save + Report; the EXPERIMENTAL TikTok review variant asks for Like / Comment / Share / Save.
    const railCount = (count: number) => (count > 0 ? formatActionCount(count) : "");
    const has = (name: "like" | "comment" | "share" | "save" | "report") => railActions.includes(name);
    return (
      <View style={styles.railActions}>
        {has("like") && onLike ? (
          <WatchPanelAction
            icon={engagement.likedByMe || engagement.liked ? "heart" : "heart-outline"}
            label={railCount(engagement.likeCount)}
            accessibilityLabel="Like"
            countLabel
            active={engagement.likedByMe || engagement.liked}
            activeColor={railLikedGlass ? railLikedGlass.color : "#FF6B8A"}
            iconSize={railLikeIconSize}
            activeIconStyle={
              railLikedGlass
                ? {
                    textShadowColor: railLikedGlass.glowColor,
                    textShadowOffset: { width: 0, height: 0 },
                    textShadowRadius: railLikedGlass.glowRadius,
                  }
                : undefined
            }
            onPress={onLike}
            rail
          />
        ) : null}
        {has("comment") && onComment ? (
          <WatchPanelAction
            icon="chatbubble-ellipses-outline"
            label={railCount(engagement.commentCount)}
            accessibilityLabel="Comment"
            countLabel
            onPress={onComment}
            rail
          />
        ) : null}
        {has("share") && onShare ? (
          <WatchPanelAction icon="arrow-redo-outline" label="" accessibilityLabel="Share" onPress={onShare} rail />
        ) : null}
        {has("save") ? (
          <WatchPanelAction
            icon={engagement.saved ? "bookmark" : "bookmark-outline"}
            label=""
            accessibilityLabel={engagement.saved ? "Saved" : "Save"}
            active={engagement.saved}
            onPress={onSave}
            rail
          />
        ) : null}
        {has("report") ? (
          <WatchPanelAction
            icon={engagement.reported ? "flag" : "flag-outline"}
            label=""
            accessibilityLabel={engagement.reported ? "Reported" : "Report"}
            active={engagement.reported}
            onPress={onReport}
            rail
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.watchActionsRow}>
      <WatchPanelAction
        icon={engagement.likedByMe || engagement.liked ? "heart" : "heart-outline"}
        label={likeLabel}
        countLabel
        active={engagement.likedByMe || engagement.liked}
        activeColor="#FF6B8A"
        onPress={onLike || (() => {})}
      />
      <WatchPanelAction
        icon="chatbubble-ellipses-outline"
        label={commentLabel}
        countLabel
        onPress={onComment || (() => {})}
      />
      {externalVideo ? (
        <WatchPanelStat icon="play-circle-outline" label={viewLabel} accessibilityLabel="Views" />
      ) : null}
      <WatchPanelAction
        icon="arrow-redo-outline"
        // Video links: Share shows its icon only, with no number.
        label={externalVideo ? "" : formatActionCount(Number(item?.shareCount || 0))}
        onPress={onShare || (() => {})}
      />
      <WatchPanelAction
        icon={engagement.saved ? "bookmark" : "bookmark-outline"}
        label={engagement.saved ? "Saved" : "Save"}
        active={engagement.saved}
        onPress={onSave}
      />
      <WatchPanelAction
        icon={engagement.reported ? "flag" : "flag-outline"}
        label={engagement.reported ? "Reported" : "Report"}
        active={engagement.reported}
        onPress={onReport}
      />
    </View>
  );
}

function WatchPanelAction({
  icon,
  label,
  onPress,
  active,
  activeColor = HOME_FEED_GOLD_SOFT,
  countLabel,
  rail,
  accessibilityLabel,
  iconSize,
  activeIconStyle,
}: {
  rail?: boolean;
  accessibilityLabel?: string;
  /** Rail only: icon size override (default 30). */
  iconSize?: number;
  /** Rail only: extra icon style while active (e.g. a soft glow). */
  activeIconStyle?: any;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
  activeColor?: string;
  /** Like and comment numbers: larger digits in the same line height. */
  countLabel?: boolean;
}) {
  return (
    <Pressable
      style={rail ? styles.railAction : styles.watchAction}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label || undefined}
    >
      <Ionicons
        name={icon}
        size={rail ? iconSize || 30 : WATCH_ACTION_ICON_SIZE}
        color={active ? activeColor : rail ? "#FFFFFF" : "rgba(255,255,255,0.68)"}
        style={rail ? [styles.railShadow, active && activeIconStyle ? activeIconStyle : null] : undefined}
      />
      {rail && !label ? null : (
        <Text
          style={[
            styles.watchActionLabel,
            countLabel ? styles.watchActionCountLabel : null,
            active ? styles.watchActionLabelActive : null,
            rail ? styles.railLabel : null,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** A count shown in the Watch bar that is not a button (video links: views). */
function WatchPanelStat({
  icon,
  label,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  accessibilityLabel: string;
}) {
  return (
    <View style={styles.watchAction} accessible accessibilityLabel={`${accessibilityLabel}: ${label}`}>
      <Ionicons name={icon} size={WATCH_ACTION_ICON_SIZE} color="rgba(255,255,255,0.68)" />
      <Text style={[styles.watchActionLabel, styles.watchActionCountLabel]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function WatchVideoEngagementActions({
  item,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
}: {
  item: any;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onReport: () => void;
}) {
  return (
    <WatchPanelActions
      item={item}
      onLike={onLike}
      onComment={onComment}
      onShare={onShare}
      onSave={onSave}
      onReport={onReport}
    />
  );
}

function resolveWatchScreenPlaybackUri(payload: HomeFeedVideoOpenPayload): string {
  const fromPayload = String(payload.videoUri || "").trim();
  const remoteUri =
    fromPayload || (payload.item ? resolveHomeFeedVideoUri(payload.item) : "");
  if (!remoteUri) return "";
  return resolveHomeFeedPlaybackUri(remoteUri) || remoteUri;
}

/** Same fast-start settings the Home Feed player uses, without shrinking the forward buffer. */
const WATCH_FAST_START_BUFFER_OPTIONS = {
  waitsToMinimizeStalling: false,
  minBufferForPlayback: 0.5,
  prioritizeTimeOverSizeThreshold: true,
} as const;

function buildWatchVideoPlayerSource(uri: string) {
  const trimmed = String(uri || "").trim();
  if (!trimmed) return null;
  return {
    uri: trimmed,
    contentType: trimmed.startsWith("file://") ? ("auto" as const) : ("progressive" as const),
  };
}

// Fullscreen is landscape; rotating back to portrait exits it. Both platforms skip
// the auto-exit while the system rotation lock is on.
const WATCH_FULLSCREEN_OPTIONS: NonNullable<React.ComponentProps<typeof VideoView>["fullscreenOptions"]> = {
  enable: true,
  orientation: "landscape",
  autoExitOnRotate: true,
};
// A vertical video (4:5, 9:16) opens fullscreen in the phone's own orientation, so it fills the
// portrait screen instead of a small strip of a landscape one (Android; iOS: IosWatchFullscreen).
const WATCH_VERTICAL_FULLSCREEN_OPTIONS: NonNullable<React.ComponentProps<typeof VideoView>["fullscreenOptions"]> = {
  enable: true,
  orientation: "default",
  autoExitOnRotate: false,
};
const WATCH_MODAL_ORIENTATIONS: React.ComponentProps<typeof Modal>["supportedOrientations"] = [
  "portrait",
  "landscape-left",
  "landscape-right",
];
// iOS uses Kristo's own fullscreen (IosWatchFullscreen: clear close button, swipe down to go
// back) instead of the native one, so the native fullscreen button is hidden there.
const IOS_NATIVE_FULLSCREEN_OFF: NonNullable<React.ComponentProps<typeof VideoView>["fullscreenOptions"]> = {
  enable: false,
};
const IOS_FULLSCREEN_SWIPE_CLOSE_DISTANCE = 120;
const IOS_FULLSCREEN_SWIPE_CLOSE_VELOCITY = 1.2;
// Android fullscreen is a separate activity, so the React host reports
// "background" around the same time onFullscreenEnter arrives.
const ANDROID_FULLSCREEN_BACKGROUND_GRACE_MS = 350;

/**
 * iOS fullscreen for the Watch video. It shows the same player, so playback goes on from the same
 * position when it closes. Close with the button or by swiping down.
 */
function IosWatchFullscreen({
  visible,
  player,
  onClose,
}: {
  visible: boolean;
  player: ReturnType<typeof useVideoPlayer>;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const dragY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          gesture.dy > 12 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.5,
        onPanResponderMove: (_event, gesture) => dragY.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_event, gesture) => {
          if (
            gesture.dy > IOS_FULLSCREEN_SWIPE_CLOSE_DISTANCE ||
            gesture.vy > IOS_FULLSCREEN_SWIPE_CLOSE_VELOCITY
          ) {
            onCloseRef.current();
            dragY.setValue(0);
            return;
          }
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () =>
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [dragY]
  );

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      supportedOrientations={WATCH_MODAL_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <View style={styles.iosFullscreenRoot} {...panResponder.panHandlers}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [{ translateY: dragY }],
              opacity: dragY.interpolate({ inputRange: [0, 320], outputRange: [1, 0.45], extrapolate: "clamp" }),
            },
          ]}
        >
          {visible ? (
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              nativeControls
              fullscreenOptions={IOS_NATIVE_FULLSCREEN_OFF}
            />
          ) : null}
        </Animated.View>
        <Pressable
          onPress={onClose}
          hitSlop={12}
          style={[styles.iosFullscreenClose, { top: insets.top + 10, left: insets.left + 14 }]}
          accessibilityRole="button"
          accessibilityLabel="Close fullscreen"
        >
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}

// Watch header buttons match the 42 px back button (Home keeps its smaller ones).
const WATCH_HEADER_SIDE_PADDING = 12;
const WATCH_HEADER_BACK_SIZE = 42;
const WATCH_HEADER_INBOX_SIZE = 42;
const WATCH_HEADER_INBOX_GAP = 10;
const WATCH_HEADER_TITLE_LEFT = WATCH_HEADER_SIDE_PADDING + WATCH_HEADER_BACK_SIZE + 6;
const WATCH_HEADER_TITLE_RIGHT =
  WATCH_HEADER_SIDE_PADDING + WATCH_HEADER_INBOX_SIZE * 2 + WATCH_HEADER_INBOX_GAP + 8;

/** Height (px) of the purple line left under the video when the panel is folded. */
const WATCH_PANEL_FOLDED_LINE = 4;

function WatchVideoSurface({
  payload,
  displayType,
  videoAspect,
  videoAspectKnown = true,
  frameWidth,
  frameHeight,
  onPlaybackStarted,
  onDisplayTypeDetected,
  onPosterAspect,
}: {
  payload: HomeFeedVideoOpenPayload;
  displayType?: HomeFeedVideoDisplayType | null;
  /** Width / height of the video itself (metadata, then the playing track, then the family default). */
  videoAspect: number;
  /** False while videoAspect is only the family default (no saved, played or cover shape yet). */
  videoAspectKnown?: boolean;
  frameWidth: number;
  frameHeight: number;
  onPlaybackStarted?: () => void;
  onDisplayTypeDetected?: (displayType: HomeFeedVideoDisplayType, aspect: number) => void;
  /** The start cover loaded: its width / height (first guess for videos without saved dimensions). */
  onPosterAspect?: (aspect: number) => void;
}) {
  const item = payload.item;
  const postId = String(payload.postId || "").trim();
  // Opened in Watch (3 s): the Home Feed rotates it lower for a few days (homeFeedRotation.ts).
  useEffect(() => {
    if (!postId) return;
    const timer = setTimeout(() => markHomeFeedPostWatched(postId), 3000);
    return () => clearTimeout(timer);
  }, [postId]);
  // Chosen once per opened video: the disk-cached file when it is already there, else the network
  // URL. The disk cache filling in later (index hydrate / download done) must not swap the source
  // mid-start — that replaced the player while it was loading and the video never appeared.
  const pinnedPlaybackRef = useRef<{ key: string; uri: string } | null>(null);
  const pinKey = `${postId}|${String(payload.videoUri || "").trim()}`;
  if (pinnedPlaybackRef.current?.key !== pinKey) {
    pinnedPlaybackRef.current = { key: pinKey, uri: resolveWatchScreenPlaybackUri(payload) };
  }
  const playbackUri = pinnedPlaybackRef.current.uri;
  // Saved cover of the upload (chosen cover, else generated poster, else thumbnail).
  const startPosterUri = useMemo(() => {
    for (const raw of [item?.videoPosterUri, item?.posterUri, item?.thumbnailUri, item?.thumbnailUrl, item?.posterUrl]) {
      const uri = homeFeedMediaUrl(raw);
      if (uri) return uri;
    }
    return "";
  }, [item]);
  // The poster stays over the video until its first frame is drawn (iOS shows a black layer until
  // then). Fallback: hidden 6 s after readyToPlay in case the first-frame event never comes.
  const [firstFrameKey, setFirstFrameKey] = useState<string | null>(null);
  const firstFrameShown = firstFrameKey === pinKey;
  // Shape still unknown (no saved dimensions, not played here, cover not loaded yet): keep the
  // video box hidden over the blurred backdrop for a moment instead of drawing it in a default
  // frame that moves. Shown as soon as the shape is known, the first frame draws, or after 700 ms.
  const [aspectWaitOverKey, setAspectWaitOverKey] = useState<string | null>(null);
  useEffect(() => {
    if (videoAspectKnown) return;
    const timer = setTimeout(() => setAspectWaitOverKey(pinKey), 700);
    return () => clearTimeout(timer);
  }, [pinKey, videoAspectKnown]);
  const holdVideoBox = !videoAspectKnown && aspectWaitOverKey !== pinKey && !firstFrameShown;
  const firstFrameFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (firstFrameFallbackRef.current) clearTimeout(firstFrameFallbackRef.current);
      firstFrameFallbackRef.current = null;
    },
    [pinKey]
  );
  const durationSec = useMemo(() => {
    const ms =
      payload.videoDurationMs ??
      (item ? resolveVideoDurationMs(item) : undefined);
    const sec = Number(ms) / 1000;
    return Number.isFinite(sec) && sec > 0 ? sec : null;
  }, [payload.videoDurationMs, item]);
  const [ended, setEnded] = useState(false);
  const endedRef = useRef(false);
  const userPausedRef = useRef(false);
  const backgroundPausedRef = useRef(false);
  const onPlaybackStartedRef = useRef(onPlaybackStarted);
  onPlaybackStartedRef.current = onPlaybackStarted;
  const onDisplayTypeDetectedRef = useRef(onDisplayTypeDetected);
  onDisplayTypeDetectedRef.current = onDisplayTypeDetected;

  const reportTrackDisplayType = useCallback((track: any) => {
    const width = Number(track?.size?.width || 0);
    const height = Number(track?.size?.height || 0);
    const detected = resolveHomeFeedVideoDisplayTypeFromDimensions(width, height);
    if (detected) onDisplayTypeDetectedRef.current?.(detected, width / height);
  }, []);

  // Portrait videos: the video view gets the exact size of the video inside the frame ("contain"),
  // so the whole picture shows in its own proportions, never cropped and never squeezed. The
  // poster backdrop fills the rest of the frame.
  const containedVideoSize = useMemo(() => {
    const aspect = Number.isFinite(videoAspect) && videoAspect > 0 ? videoAspect : 4 / 5;
    const w = Math.max(1, frameWidth);
    const h = Math.max(1, frameHeight);
    return aspect > w / h
      ? { width: w, height: Math.round(w / aspect) }
      : { width: Math.round(h * aspect), height: h };
  }, [videoAspect, frameWidth, frameHeight]);

  const isTikTokLayout = displayType === "tiktok";

  const videoViewRef = useRef<VideoView | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Fullscreen opens only when the viewer asks for it (never by itself, e.g. on rotating the
  // phone). iOS uses IosWatchFullscreen, Android the native one.
  const fullscreenRef = useRef(false);
  const [iosFullscreenOpen, setIosFullscreenOpen] = useState(false);
  const closeIosFullscreenRef = useRef<() => void>(() => {});

  const isWatchAutoPlayBlocked = useCallback(
    // During a private call the video does not start by itself (its audio would take the
    // call's audio session); the viewer can still press play (from Android 1.0.4 (114)).
    () =>
      userPausedRef.current ||
      backgroundPausedRef.current ||
      Boolean(getOngoingPrivateCallState().call),
    []
  );

  const tryWatchAutoPlay = useCallback(
    (
      target: ReturnType<typeof useVideoPlayer>,
      meta: { source: string; uri: string }
    ) => {
      if (isWatchAutoPlayBlocked()) return;
      safePlayVideoPlayer(target, meta);
    },
    [isWatchAutoPlayBlocked]
  );

  useEffect(() => {
    console.log("KRISTO_WATCH_BACKDROP_DIAG", {
      postId,
      isTikTokLayout,
      playbackUri,
      hasItem: Boolean(item),
      displayType: item ? resolveHomeFeedVideoDisplayType(item) : null,
    });
  }, [postId, isTikTokLayout, playbackUri, item]);


  const player = useVideoPlayer(
    playbackUri ? buildWatchVideoPlayerSource(playbackUri) : null,
    (p) => {
      p.loop = false;
      p.muted = false;
      // Start as soon as a little is buffered (iOS would otherwise wait to "minimize stalling";
      // Android waits for 2 s). The forward buffer size is left at the platform default.
      try {
        p.bufferOptions = { ...WATCH_FAST_START_BUFFER_OPTIONS };
      } catch {}
    }
  );

  // The backdrop is the poster picture (below); a second, never-shown player for the same video
  // only competed with this one for network and decoder while the video was starting.
  const playerRef = useRef(player);
  playerRef.current = player;

  useEventListener(player, "videoTrackChange", (event: any) => {
    reportTrackDisplayType(event?.videoTrack);
  });
  useEventListener(player, "statusChange", (event: any) => {
    reportTrackDisplayType((player as any)?.videoTrack);
    if (event?.status === "readyToPlay" && !firstFrameFallbackRef.current) {
      const keyAtReady = pinKey;
      firstFrameFallbackRef.current = setTimeout(() => {
        firstFrameFallbackRef.current = null;
        setFirstFrameKey((current) => current ?? keyAtReady);
      }, 6000);
    }
  });

  useEffect(() => {
    reportTrackDisplayType((player as any)?.videoTrack);
  }, [player, reportTrackDisplayType]);

  useEffect(() => {
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const pauseForBackground = () => {
      backgroundPausedRef.current = true;
      const uri = playbackUri;
      safePauseVideoPlayer(playerRef.current, { source: "home-feed-watch", uri });
      notifyWatchPlaybackPaused(postId);
    };
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") return;
      if (Platform.OS === "android") {
        if (fullscreenRef.current) return;
        if (graceTimer) clearTimeout(graceTimer);
        graceTimer = setTimeout(() => {
          graceTimer = null;
          if (fullscreenRef.current || AppState.currentState === "active") return;
          pauseForBackground();
        }, ANDROID_FULLSCREEN_BACKGROUND_GRACE_MS);
        return;
      }
      pauseForBackground();
    });
    return () => {
      if (graceTimer) clearTimeout(graceTimer);
      sub.remove();
    };
  }, [playbackUri, postId]);

  useEffect(() => {
    endedRef.current = ended;
  }, [ended]);

  // The video player reconfigures the audio session (iOS: playback only, no microphone).
  useEventListener(player, "playingChange", () => restoreCallAudioAfterWatchMedia("watch-playing-change"));
  useEffect(() => () => restoreCallAudioAfterWatchMedia("watch-video-closed"), []);

  useEventListener(player, "playToEnd", () => {
    if (Platform.OS === "ios") {
      closeIosFullscreenRef.current();
    } else if (fullscreenRef.current) {
      void videoViewRef.current?.exitFullscreen().catch(() => {});
    }
    endedRef.current = true;
    clearHomeFeedVideoProgress(postId);
    setEnded(true);
    notifyWatchPlaybackPaused(postId);
  });

  useEffect(() => {
    if (!playbackUri) return;
    setEnded(false);
    endedRef.current = false;
    userPausedRef.current = false;
    backgroundPausedRef.current = false;

    let cancelled = false;
    const source = buildWatchVideoPlayerSource(playbackUri);
    if (!source) return;

    void (async () => {
      try {
        const activePlayer = playerRef.current;
        if (!activePlayer) return;

        const currentUri = String((activePlayer as any)?.source?.uri || "").trim();
        const needsReplace = Boolean(currentUri && currentUri !== playbackUri);

        if (needsReplace) {
          if (typeof activePlayer.replaceAsync === "function") {
            console.log("KRISTO_WATCH_VIDEO_REPLACE_ASYNC_START", {
              postId,
              playbackUri,
              currentUri,
              at: Date.now(),
            });
            await activePlayer.replaceAsync(source);
            if (cancelled) return;
            console.log("KRISTO_WATCH_VIDEO_REPLACE_ASYNC_END", {
              postId,
              at: Date.now(),
            });
          } else {
            console.log("KRISTO_WATCH_VIDEO_REPLACE_FALLBACK_SYNC", {
              postId,
              playbackUri,
              currentUri,
              at: Date.now(),
            });
            activePlayer.replace(source);
            if (cancelled) return;
          }
        }

        if (cancelled || isWatchAutoPlayBlocked()) {
          safePauseVideoPlayer(activePlayer, { source: "home-feed-watch", uri: playbackUri });
          return;
        }

        tryWatchAutoPlay(activePlayer, { source: "home-feed-watch", uri: playbackUri });
        if (isWatchAutoPlayBlocked()) return;

        notifyWatchPlaybackActive(postId);
        onPlaybackStartedRef.current?.();
      } catch {}
    })();

    return () => {
      cancelled = true;
      safePauseVideoPlayer(playerRef.current, { source: "home-feed-watch", uri: playbackUri });
    };
  }, [playbackUri, postId, displayType, tryWatchAutoPlay, isWatchAutoPlayBlocked]);

  useEffect(() => {
    let lastPlaying: boolean | null = null;
    let stopped = false;

    const poll = setInterval(() => {
      if (stopped || ended) return;

      let playing = false;

      try {
        playing = Boolean((playerRef.current as any)?.playing);
      } catch {
        console.log("KRISTO_HOME_FEED_WATCH_PLAYER_RELEASED", {
          postId,
          reason: "native-shared-object-missing",
        });

        stopped = true;
        clearInterval(poll);
        return;
      }

      if (playing === lastPlaying) return;

      if (!playing && lastPlaying === true) {
        if (!backgroundPausedRef.current) {
          userPausedRef.current = true;
        }
      } else if (playing && lastPlaying === false) {
        if (userPausedRef.current || backgroundPausedRef.current) {
          userPausedRef.current = false;
          backgroundPausedRef.current = false;
        }
      }

      lastPlaying = playing;

      if (playing) {
        notifyWatchPlaybackActive(postId);
      } else {
        notifyWatchPlaybackPaused(postId);
      }
    }, 400);

    return () => {
      stopped = true;
      clearInterval(poll);
    };
  }, [postId, ended]);

  useEffect(() => {
    if (!player || !postId) return;

    let stopped = false;
    let restored = false;

    const restoreSeek = () => {
      if (stopped || restored || endedRef.current) return;
      const seekTo = peekHomeFeedVideoRestoreSeek(postId, durationSec);
      if (seekTo == null || seekTo <= 0.1) return;

      try {
        (player as any).currentTime = seekTo;
        restored = true;
        console.log("KRISTO_WATCH_VIDEO_PROGRESS_RESTORE", { postId, seekTo });
      } catch (error: any) {
        console.log("KRISTO_WATCH_VIDEO_PROGRESS_RESTORE_FAILED", {
          postId,
          error: String(error?.message || error || "unknown"),
        });
      }
    };

    const saveProgress = () => {
      if (stopped || endedRef.current) return;
      try {
        const t = Number((player as any)?.currentTime || 0);
        if (Number.isFinite(t) && t > 0.5) {
          saveHomeFeedVideoProgress(postId, t, durationSec);
        }
      } catch {}
    };

    const restoreTimer = setTimeout(restoreSeek, 250);
    const progressTimer = setInterval(saveProgress, 1000);

    return () => {
      stopped = true;
      clearTimeout(restoreTimer);
      clearInterval(progressTimer);
      if (!endedRef.current) {
        saveProgress();
      }
    };
  }, [player, postId, durationSec]);

  const handleReplay = useCallback(() => {
    clearHomeFeedVideoProgress(postId);
    console.log("KRISTO_WATCH_VIDEO_REPLAY_FROM_START", { postId });
    setEnded(false);
    endedRef.current = false;
    userPausedRef.current = false;
    backgroundPausedRef.current = false;
    safeSeekVideoPlayer(player, 0, { source: "home-feed-watch", uri: playbackUri });
    safePlayVideoPlayer(player, { source: "home-feed-watch", uri: playbackUri });
    notifyWatchPlaybackActive(postId);
  }, [player, postId, playbackUri]);

  const churchName = item ? resolveChurchName(item) : "";
  const churchRoomPost = Boolean(item && isChurchRoomMemberFeedPost(item));
  const title =
    item && churchRoomPost
      ? resolveFeedPostTypeTitle(item)
      : item
        ? resolveHomeFeedVideoTitle(item)
        : payload.title;
  const videoUri = item ? resolveVideoUri(item) || payload.videoUri : payload.videoUri;
  const videoDurationMs = payload.videoDurationMs ?? (item ? resolveVideoDurationMs(item) : undefined);
  const mediaStatus = String(item?.mediaStatus || item?.status || "").trim();
  // Cover shown over the player when the video ends: the saved cover, else the picture the feed
  // card already showed for this video.
  const endCoverUri = ended
    ? String(
        (item ? resolveSavedFeedVideoPosterUri(item, videoUri) : "") ||
          resolveCachedMediaPoster(postId, videoUri || "") ||
          ""
      ).trim()
    : "";

  // Android fullscreen pauses the React host, which stops the 1s progress timer above.
  // timeUpdate is emitted natively by the same player, so it keeps the saved position
  // current while fullscreen.
  useEffect(() => {
    if (!player) return;
    try {
      player.timeUpdateEventInterval = isFullscreen ? 1 : 0;
    } catch {}
  }, [player, isFullscreen]);

  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    if (!fullscreenRef.current || endedRef.current || !postId) return;
    if (Number.isFinite(currentTime) && currentTime > 0.5) {
      const playerDuration = Number((player as any)?.duration || 0);
      saveHomeFeedVideoProgress(
        postId,
        currentTime,
        Number.isFinite(playerDuration) && playerDuration > 0 ? playerDuration : durationSec
      );
    }
  });

  const handleFullscreenEnter = useCallback(() => {
    fullscreenRef.current = true;
    setIsFullscreen(true);
    console.log("KRISTO_WATCH_FULLSCREEN_ENTER", { postId });
  }, [postId]);

  const handleFullscreenExit = useCallback(() => {
    fullscreenRef.current = false;
    setIsFullscreen(false);
    console.log("KRISTO_WATCH_FULLSCREEN_EXIT", { postId });
  }, [postId]);

  const closeIosFullscreen = useCallback(() => {
    if (!fullscreenRef.current) return;
    setIosFullscreenOpen(false);
    handleFullscreenExit();
  }, [handleFullscreenExit]);
  closeIosFullscreenRef.current = closeIosFullscreen;

  const openIosFullscreen = useCallback(() => {
    if (fullscreenRef.current || endedRef.current) return;
    console.log("KRISTO_WATCH_TAP_FULLSCREEN_ENTER", { postId });
    setIosFullscreenOpen(true);
    handleFullscreenEnter();
  }, [postId, handleFullscreenEnter]);

  if (!playbackUri) return null;

  return (
    <View style={styles.playerSurface}>
      {!ended && displayType !== "youtube" ? (
        <>
          <View style={styles.tikTokVideoBackdrop} pointerEvents="none">
            {item ? (
              <FeedVideoPosterImage
                item={item}
                style={StyleSheet.absoluteFillObject}
                resizeMode="cover"
                postId={postId}
                title={title}
                churchName={churchName}
                videoUrl={videoUri}
                mediaStatus={mediaStatus}
                videoDurationMs={videoDurationMs}
                enableVideoFrameFallback={false}
              />
            ) : null}
          </View>
          <View style={styles.tikTokBackdropOverlay} pointerEvents="none" />
        </>
      ) : null}
      {(!ended || isFullscreen) && !iosFullscreenOpen ? (
        <>
        <VideoView
          ref={videoViewRef}
          player={player}
          // Android: render in the normal view tree. The default SurfaceView sits behind the
          // window and does not follow the floating stack's scroll transform, so the picture
          // lagged/jumped while scrolling or stayed hidden behind the poster. iOS ignores it.
          surfaceType="textureView"
          style={[
            displayType === "youtube" ? styles.video : [styles.videoPortrait, containedVideoSize],
            holdVideoBox ? styles.watchHeldHidden : null,
          ]}
          contentFit="contain"
          nativeControls
          fullscreenOptions={
            Platform.OS === "ios"
              ? IOS_NATIVE_FULLSCREEN_OFF
              : isTikTokLayout
                ? WATCH_VERTICAL_FULLSCREEN_OPTIONS
                : WATCH_FULLSCREEN_OPTIONS
          }
          onFullscreenEnter={handleFullscreenEnter}
          onFullscreenExit={handleFullscreenExit}
          onFirstFrameRender={() => {
            if (firstFrameFallbackRef.current) {
              clearTimeout(firstFrameFallbackRef.current);
              firstFrameFallbackRef.current = null;
            }
            setFirstFrameKey(pinKey);
          }}
        />
        {!firstFrameShown && startPosterUri ? (
          // The post's cover over the (still black) video until its first frame; taps pass through.
          // Vertical/portrait uploads: drawn in the VideoView's own box (same frame as the video),
          // so the picture does not move when the first frame replaces it.
          <WatchStartCover
            uri={startPosterUri}
            contain={displayType !== "youtube"}
            frame={displayType === "youtube" ? null : containedVideoSize}
            hidden={holdVideoBox}
            onAspect={onPosterAspect}
          />
        ) : null}
        </>
      ) : null}
      {Platform.OS === "ios" && !ended && !iosFullscreenOpen ? (
        <Pressable
          onPress={openIosFullscreen}
          hitSlop={10}
          style={styles.iosExpandButton}
          accessibilityRole="button"
          accessibilityLabel="Fullscreen"
        >
          <Ionicons name="expand" size={18} color="#FFFFFF" />
        </Pressable>
      ) : null}
      {Platform.OS === "ios" ? (
        <IosWatchFullscreen visible={iosFullscreenOpen} player={player} onClose={closeIosFullscreen} />
      ) : null}
      {ended ? (
        <Pressable style={styles.replayOverlay} onPress={handleReplay} accessibilityLabel="Replay video">
          {endCoverUri ? (
            <FeedVideoCover uri={endCoverUri} dimColor="rgba(18,3,31,0.24)" />
          ) : item ? (
            <FeedVideoPosterImage
              item={item}
              style={StyleSheet.absoluteFillObject}
              resizeMode="cover"
              postId={postId}
              title={title}
              churchName={churchName}
              videoUrl={videoUri}
              mediaStatus={mediaStatus}
              videoDurationMs={videoDurationMs}
              enableVideoFrameFallback
              youtubeMode
            />
          ) : null}
          <View style={styles.replayBadgeWrap} pointerEvents="none">
            <View style={styles.replayBadge}>
              <Ionicons name="play" size={32} color="#FFFFFF" style={styles.replayIcon} />
            </View>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Current-video metadata — avatar, church, title, date. */
const FACEBOOK_EMBED_BASE_URL = "https://kristo-app.vercel.app/watch/facebook-embed";
/** Facebook Reels are vertical (9:16) videos: they get the same Watch frame as uploaded vertical videos. */
const FACEBOOK_REEL_VIDEO_ASPECT = 9 / 16;

/** True for a Facebook Reel / vertical Facebook video link. */
function isFacebookVerticalItem(item: any): boolean {
  return isFacebookVideoLinkItem(item) && isVerticalFacebookVideoItem(item);
}

/** The Reel's cover set by a System Admin, else another picture saved on the post. */
function facebookBackdropImageUri(item: any): string {
  for (const raw of [item?.facebookCoverUrl, item?.thumbnailUrl, item?.thumbnailUri, item?.posterUri, item?.videoPosterUri]) {
    const value = String(raw || "").trim();
    // Local test servers in development builds may serve http; release builds accept https only.
    if (/^https:\/\//i.test(value) || (__DEV__ && /^http:\/\//i.test(value))) return value;
  }
  return "";
}

function openFacebookLink(item: any) {
  const target = facebookOpenUrl(item);
  if (target) void Linking.openURL(target).catch(() => {});
}

/** A picture usable as the video's cover in Watch (https; a local http test server in dev only). */
function usableCoverUri(raw: unknown): string {
  const value = String(raw || "").trim();
  return /^https:\/\//i.test(value) || (__DEV__ && /^http:\/\//i.test(value)) ? value : "";
}

type ExternalCover = { uri: string; contain: boolean };

/**
 * Cover shown over an external player while it opens and after it ends: the admin cover
 * (Facebook) or the video thumbnail; a Facebook link with neither uses its Page's picture, whole.
 */
function externalVideoCover(item: any): ExternalCover {
  for (const raw of [item?.facebookCoverUrl, item?.thumbnailUrl, item?.thumbnailUri, item?.posterUri, item?.videoPosterUri]) {
    const uri = usableCoverUri(raw);
    if (uri) return { uri, contain: false };
  }
  const facebook = facebookCoverWithFallback(item);
  return { uri: facebook.uri, contain: facebook.isPagePicture };
}

/** Longest wait for the player to report "playing" before the opening cover steps aside. */
const EXTERNAL_START_COVER_MAX_MS = 8000;

/**
 * Covers the player while it loads (instead of a black frame) until the video is playing.
 * Touches pass through to the player underneath.
 */
function ExternalVideoStartCover({ cover }: { cover: ExternalCover }) {
  if (!cover.uri) return null;
  return (
    <View style={[StyleSheet.absoluteFillObject, styles.externalEndCover]} pointerEvents="none">
      <FeedVideoCover uri={cover.uri} dimColor="rgba(18,3,31,0.18)" foregroundResizeMode={cover.contain ? "contain" : "cover"} />
    </View>
  );
}

/**
 * Covers the player when the video has ended (instead of the platform's end screen or
 * suggestions). A tap plays the same video again; the next video never starts by itself.
 */
function ExternalVideoEndCover({ cover, onReplay }: { cover: ExternalCover; onReplay: () => void }) {
  return (
    <Pressable
      style={[StyleSheet.absoluteFillObject, styles.externalEndCover]}
      onPress={onReplay}
      accessibilityRole="button"
      accessibilityLabel="Cheza video tena"
    >
      {cover.uri ? (
        <FeedVideoCover
          uri={cover.uri}
          dimColor="rgba(18,3,31,0.24)"
          foregroundResizeMode={cover.contain ? "contain" : "cover"}
        />
      ) : null}
      <View style={styles.externalEndReplayButton}>
        <Ionicons name="play" size={30} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

/** Messages from the player page: playing / ended / error. */
function useExternalPlayerState(resetKey: string) {
  const webViewRef = useRef<WebView>(null);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  // False until the player reports "playing": the opening cover stays over the black player.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    setEnded(false);
    setFailed(false);
    setStarted(false);
    const timer = setTimeout(() => setStarted(true), EXTERNAL_START_COVER_MAX_MS);
    return () => clearTimeout(timer);
  }, [resetKey]);
  // Closing the YouTube / Facebook player during a private call: give the call its audio back.
  useEffect(() => () => restoreCallAudioAfterWatchMedia("watch-external-closed"), []);
  const onMessage = useCallback((event: { nativeEvent: { data: string } }) => {
    const message = parseExternalPlayerMessage(event?.nativeEvent?.data);
    if (!message) return;
    if (message.type === "ended") {
      setEnded(true);
      restoreCallAudioAfterWatchMedia("watch-external-ended");
    }
    if (message.type === "playing") {
      setEnded(false);
      setStarted(true);
      restoreCallAudioAfterWatchMedia("watch-external-playing");
    }
    if (message.type === "error") setFailed(true);
    // TikTok: autoplay refused; the opening cover steps aside for TikTok's play button.
    if (message.type === "blocked") setStarted(true);
  }, []);
  const replay = useCallback(() => {
    setEnded(false);
    webViewRef.current?.injectJavaScript("window.kristoReplay && window.kristoReplay(); true;");
  }, []);
  return { webViewRef, ended, started, failed, setFailed, onMessage, replay };
}

/**
 * Plays a confirmed public Facebook video or Reel with Facebook's official Embedded Video Player
 * (JS SDK): it starts by itself in Watch, Facebook's controls hide while it plays and return on a
 * tap, and when it ends the post's cover covers the player (tap to play again). Reels keep 9:16,
 * centred over the cover blurred at the sides. If the embed cannot load, "Fungua Facebook" opens
 * the original link. Only oEmbed-confirmed public posts reach here.
 */
function WatchFacebookVideoSurface({ item }: { item: any }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const vertical = isFacebookVerticalItem(item);
  const playerSize = size && vertical
    ? { width: Math.min(size.width, Math.round(size.height * FACEBOOK_REEL_VIDEO_ASPECT)), height: size.height }
    : size;
  const href = parseFacebookVideoUrl(item?.videoUrl || item?.url)?.url || "";
  const html = playerSize && href ? buildFacebookSdkPlayerHtml(href, playerSize.width) : null;
  const backdropUri = vertical ? facebookBackdropImageUri(item) : "";
  const cover = externalVideoCover(item);
  const canOpen = Boolean(facebookOpenUrl(item));
  const { webViewRef, ended, started, failed, setFailed, onMessage, replay } = useExternalPlayerState(String(item?.id || ""));

  const allowNavigation = useCallback((request: { url: string; isTopFrame?: boolean }) => {
    if (request.url === "about:blank" || request.url.startsWith(FACEBOOK_EMBED_BASE_URL)) return true;
    try {
      const next = new URL(request.url);
      if (next.protocol !== "https:" || !isFacebookPlayerHost(next.hostname)) return false;
      // The player runs in its own frame; a link that would replace the page (title, page name,
      // "Watch on Facebook") opens in Facebook instead.
      if (request.isTopFrame === false) return true;
      void Linking.openURL(next.toString()).catch(() => {});
    } catch {}
    return false;
  }, []);

  const showPlayer = Boolean(html) && !failed;
  return (
    <View
      style={[styles.externalVideoSurface, vertical ? styles.facebookReelSurface : null]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0 && (!size || Math.abs(size.width - width) > 2 || Math.abs(size.height - height) > 2)) {
          setSize({ width, height });
        }
      }}
    >
      {vertical && showPlayer ? (
        <>
          {backdropUri ? (
            <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
              <FeedVideoCover uri={backdropUri} showForeground={false} dim={false} />
            </View>
          ) : null}
          <View style={styles.tikTokBackdropOverlay} pointerEvents="none" />
        </>
      ) : null}
      {showPlayer ? (
        <View
          style={
            vertical && playerSize
              ? [styles.facebookReelPlayer, { width: playerSize.width, height: playerSize.height }]
              : styles.facebookPlayerColumn
          }
        >
          <WebView
            ref={webViewRef}
            key={html!}
            source={{ html: html!, baseUrl: FACEBOOK_EMBED_BASE_URL }}
            style={styles.externalVideoWebView}
            containerStyle={styles.externalVideoWebViewContainer}
            originWhitelist={["https://*", "about:blank"]}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsFullscreenVideo
            scrollEnabled={false}
            bounces={false}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={allowNavigation}
            onMessage={onMessage}
            onError={() => setFailed(true)}
            onHttpError={() => setFailed(true)}
            accessibilityLabel="Facebook video player"
          />
        </View>
      ) : size && (failed || !html) ? (
        <View style={styles.externalVideoUnavailable}>
          <Ionicons name="logo-facebook" size={28} color="#FFFFFF" />
          <Text style={styles.externalVideoUnavailableText}>Video hii ya Facebook haiwezi kuchezwa hapa.</Text>
          {canOpen ? (
            <Pressable
              onPress={() => openFacebookLink(item)}
              style={styles.facebookOpenButton}
              accessibilityRole="button"
              accessibilityLabel="Fungua Facebook"
            >
              <Ionicons name="open-outline" size={16} color="#FFFFFF" />
              <Text style={styles.facebookOpenButtonText}>Fungua Facebook</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {showPlayer && !started && !ended ? <ExternalVideoStartCover cover={cover} /> : null}
      {showPlayer && ended ? <ExternalVideoEndCover cover={cover} onReplay={replay} /> : null}
    </View>
  );
}

/** Top-frame navigation away from YouTube's player page opens in YouTube instead of Watch. */
function allowYouTubePlayerNavigation(request: { url: string; isTopFrame?: boolean }) {
  if (request.url === "about:blank" || request.url.startsWith(YOUTUBE_CLIENT_ORIGIN)) return true;
  if (request.isTopFrame === false) return true;
  try {
    const next = new URL(request.url);
    const host = next.hostname.toLowerCase().replace(/^www\./, "");
    if (next.protocol === "https:" && ["youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
      void Linking.openURL(next.toString()).catch(() => {});
    }
  } catch {}
  return false;
}

/**
 * Public YouTube links play through YouTube's official IFrame Player API: the video starts by
 * itself in Watch; YouTube's own controls (with its fullscreen button) show on a tap; nothing is drawn over the
 * player (its cover sits behind it while loading and replaces it after the end), and when it ends
 * the cover replaces the player (tap to play again; nothing else starts by itself).
 */
/**
 * Picture shown over a video surface until the video draws its first frame (YouTube: "playing";
 * uploads: VideoView first frame). Same expo-image cache as the Home Feed cards, no fade.
 */
function WatchStartCover({
  uri,
  contain,
  frame,
  hidden,
  onAspect,
}: {
  uri: string;
  contain?: boolean;
  /** The video's own box (width / height) inside the player; the cover fills exactly that box. */
  frame?: { width: number; height: number } | null;
  hidden?: boolean;
  onAspect?: (aspect: number) => void;
}) {
  if (!uri) return null;
  return (
    <View
      style={[
        frame ? [styles.watchStartCoverFramed, frame] : StyleSheet.absoluteFillObject,
        styles.watchStartCover,
        hidden ? styles.watchHeldHidden : null,
      ]}
      pointerEvents="none"
    >
      <FeedVideoCover
        uri={uri}
        dim={false}
        // In the video's own box the picture has the video's shape: "cover" fills it exactly.
        foregroundResizeMode={frame ? "cover" : contain ? "contain" : "cover"}
        onLoad={(event: any) => {
          const size = event?.nativeEvent?.source;
          const w = Number(size?.width || 0);
          const h = Number(size?.height || 0);
          if (onAspect && w > 0 && h > 0) onAspect(w / h);
        }}
      />
    </View>
  );
}

function WatchYouTubeVideoSurface({ item, videoId }: { item: any; videoId: string }) {
  const savedCover = externalVideoCover(item);
  // YouTube's public thumbnail when the link has no saved cover, so the opening is never black.
  const cover = savedCover.uri ? savedCover : { uri: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, contain: false };
  // The cover is the player page's own background (behind YouTube's player), never on top of it.
  const html = buildYouTubePlayerHtml(videoId, cover.uri);
  const { webViewRef, ended, started, failed, onMessage, replay } = useExternalPlayerState(`${item?.id || ""}:${videoId}`);
  // After the video ends the player is removed and the cover takes its place; replay loads a new player.
  const [playRound, setPlayRound] = useState(0);
  const replayFromCover = useCallback(() => {
    replay();
    setPlayRound((round) => round + 1);
  }, [replay]);
  return (
    <View style={styles.externalVideoSurface}>
      {html && !failed && !ended && cover.uri ? (
        // The cover sits behind the transparent WebView until the page and player draw.
        <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
          <FeedVideoCover uri={cover.uri} dim={false} foregroundResizeMode={cover.contain ? "contain" : "cover"} />
        </View>
      ) : null}
      {html && !failed && !ended ? (
        <WebView
          ref={webViewRef}
          key={`${videoId}:${playRound}`}
          source={{ html, baseUrl: YOUTUBE_CLIENT_ORIGIN }}
          style={cover.uri ? styles.externalVideoWebViewClear : styles.externalVideoWebView}
          containerStyle={cover.uri ? styles.externalVideoWebViewClear : styles.externalVideoWebViewContainer}
          originWhitelist={["https://*", "about:blank"]}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          scrollEnabled={false}
          bounces={false}
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={allowYouTubePlayerNavigation}
          onMessage={onMessage}
          accessibilityLabel="YouTube video player"
        />
      ) : html && !failed && ended ? (
        <ExternalVideoEndCover cover={cover} onReplay={replayFromCover} />
      ) : (
        <View style={styles.externalVideoUnavailable}>
          <Ionicons name="alert-circle-outline" size={26} color={HOME_FEED_GOLD} />
          <Text style={styles.externalVideoUnavailableText}>Video hii ya YouTube haiwezi kuchezwa hapa.</Text>
        </View>
      )}
      {html && !failed && !ended && !started ? (
        // YouTube's player paints black until it plays: the cover stays on top until "playing"
        // (or EXTERNAL_START_COVER_MAX_MS). Touches pass through to the player underneath.
        <WatchStartCover uri={cover.uri} contain={cover.contain} />
      ) : null}
    </View>
  );
}

/** Plays public YouTube/TikTok/Facebook links in Kristo's Watch view using the platforms' players. */
/** Also used by the TikTok-only feed (app/video-links.tsx). */
/** TikTok-only feed options: TikTok player as video engine only, driven by Kristo's overlay. */
export type TikTokEngineOptions = {
  /** Hide every TikTok control / caption (Kristo draws its own). */
  engineOnly?: boolean;
  /** Changing this number sends one overlay tap (play / sound on / pause). */
  tapSignal?: number;
  /** Changing this number pauses / plays the video (swipe started / settled on the same post). */
  pauseSignal?: number;
  playSignal?: number;
  /** Start by itself (Settings → Autoplay Videos). Read when the player opens. Default true. */
  autoplay?: boolean;
  /** Autoplay With Sound; a change is sent to the open player (no reload). */
  sound?: boolean;
  /**
   * TikTok-only feed: total plays when the video ends while still in front (e.g. 3 = plays again
   * twice by itself, then the end cover). Unset / 1 = no repeat (Home Watch keeps its behavior).
   */
  maxPlays?: number;
  /**
   * iOS TikTok feed preload: this player may be a prepared neighbour of the post in front.
   * `standby` true = muted, paused at 0, no repeat, no overlay updates; switching it to false
   * activates the same player (seek 0 → play → sound preference) without a new load.
   * Unset (Android / Home Watch): unchanged behavior.
   */
  standbyCapable?: boolean;
  standby?: boolean;
  /** TikTok-only feed: whether the video was playing on screen at the moment of the latest tap. */
  tapWasPlaying?: boolean;
  /** TikTok-only feed: back in focus (its own stack) → continue if it was playing when it lost focus. */
  resumeOnFocus?: boolean;
  /** TikTok-only feed: the playback position (seconds), ~1 s while playing and at every pause. */
  onPosition?: (seconds: number) => void;
  /** TikTok-only feed, back from an author: continue at this second; stay paused if `startPaused`. */
  startAt?: number;
  startPaused?: boolean;
  /**
   * iOS TikTok feed (Autoplay ON): coming back from the background resumes the video in front if
   * it was playing when the app left (a video the viewer paused stays paused). Unset (Android /
   * Home Watch): unchanged behavior (pause on background only).
   */
  resumeOnReturn?: boolean;
  onPlaybackChange?: (state: { playing: boolean; muted: boolean }) => void;
};

export function WatchExternalVideoSurface({ item, tiktok }: { item: any; tiktok?: TikTokEngineOptions }) {
  if (isFacebookVideoLinkItem(item)) {
    return <WatchFacebookVideoSurface item={item} />;
  }
  const youtubeId = youtubeVideoIdFromUrl(item?.videoUrl || item?.url);
  if (youtubeId) {
    return <WatchYouTubeVideoSurface item={item} videoId={youtubeId} />;
  }
  const tiktokId = tiktokVideoIdFromUrl(item?.videoUrl || item?.url);
  if (tiktokId) {
    return <WatchTikTokVideoSurface item={item} videoId={tiktokId} engine={tiktok} />;
  }
  return (
    <View style={styles.externalVideoSurface}>
      <View style={styles.externalVideoUnavailable}>
        <Ionicons name="alert-circle-outline" size={26} color={HOME_FEED_GOLD} />
        <Text style={styles.externalVideoUnavailableText}>Link ya video haiwezi kuchezwa hapa.</Text>
      </View>
    </View>
  );
}

/** Base origin of the local TikTok player page (no request is made to it). */
const TIKTOK_EMBED_BASE_URL = "https://kristo-app.vercel.app/watch/tiktok-embed";

function isTikTokHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "tiktok.com" || host.endsWith(".tiktok.com");
}

/** Opens a TikTok page (author, sound, "Watch on TikTok") outside Kristo: https TikTok links only. */
function openTikTokLinkOutside(raw: unknown): void {
  try {
    const next = new URL(String(raw || ""));
    if (next.protocol !== "https:" || next.username || next.password || !isTikTokHost(next.hostname)) return;
    void Linking.openURL(next.toString()).catch(() => {});
  } catch {}
}

/**
 * Public TikTok links play with TikTok's official Embed Player (player/v1) through its documented
 * postMessage API: the post cover stays over the player until TikTok reports "playing"; when the
 * video ends the cover replaces TikTok's end screen (tap to play again); playback pauses when the
 * app goes to the background or Watch is no longer in front. Links inside the player open in
 * TikTok / the browser, never inside Watch.
 */
/** Runs `action` when `value` changes after mount (not for the value it mounted with). */
function useSignalChange(value: number, action: () => void) {
  const last = useRef(value);
  const actionRef = useRef(action);
  actionRef.current = action;
  useEffect(() => {
    if (value === last.current) return;
    last.current = value;
    actionRef.current();
  }, [value]);
}

function WatchTikTokVideoSurface({ item, videoId, engine }: { item: any; videoId: string; engine?: TikTokEngineOptions }) {
  const engineOnly = Boolean(engine?.engineOnly);
  // Autoplay / first sound choice are read once when this player opens, so the page never reloads.
  const standbyCapable = engineOnly && engine?.standbyCapable === true;
  const resumeOnReturn = engineOnly && engine?.resumeOnReturn === true;
  const openedWith = useRef({
    autoplay: engine?.autoplay !== false,
    sound: engine?.sound === true,
    standby: standbyCapable && engine?.standby === true,
    startAt: engineOnly && Number(engine?.startAt) > 0 ? Number(engine?.startAt) : 0,
    startPaused: engineOnly && engine?.startPaused === true,
  }).current;
  const html = useMemo(
    () =>
      buildTikTokPlayerHtml(videoId, {
        engineOnly,
        autoplay: openedWith.autoplay,
        sound: openedWith.sound,
        ...(standbyCapable ? { standbyCapable: true, standby: openedWith.standby } : {}),
        ...(openedWith.startAt > 0 || openedWith.startPaused
          ? { startAt: openedWith.startAt, startPaused: openedWith.startPaused }
          : {}),
      }),
    [videoId, engineOnly, openedWith, standbyCapable]
  );
  // Standby (iOS feed preload): the app's wish; the page reports its own state in every message.
  const standbyRef = useRef(openedWith.standby);
  standbyRef.current = standbyCapable && engine?.standby === true;
  const cover = externalVideoCover(item);
  const { webViewRef, ended, started, failed, setFailed, onMessage: onPlayerMessage, replay } = useExternalPlayerState(`${item?.id || ""}:${videoId}`);
  const screenFocused = useIsFocused();

  // Engine-only mode: tell the overlay whether the video plays and whether the sound is on.
  const playbackRef = useRef({ playing: false, muted: false });
  const onPositionRef = useRef(engine?.onPosition);
  onPositionRef.current = engine?.onPosition;
  const onPlaybackChange = engine?.onPlaybackChange;
  const soundWantedRef = useRef(engine?.sound === true);
  soundWantedRef.current = engine?.sound === true;
  // Repeat (TikTok-only feed): plays finished by this open player; a new player = a new cycle.
  const maxPlays = engineOnly ? Math.max(1, Math.floor(engine?.maxPlays || 1)) : 1;
  const playsDoneRef = useRef(0);
  // True after a cycle stopped on the end cover; the next playback (always started by the viewer:
  // tap, play after swipe-back) begins a new cycle.
  const loopStoppedRef = useRef(false);
  const focusedRef = useRef(screenFocused);
  focusedRef.current = screenFocused;
  const onMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      const message = engineOnly ? parseExternalPlayerMessage(event?.nativeEvent?.data) : null;
      if (message?.type === "pos") {
        // Playback position for the feed (back from an author continues there); nothing else uses it.
        if (typeof message.position === "number") onPositionRef.current?.(message.position);
        return;
      }
      if (standbyCapable && message && typeof message.standby === "boolean") {
        // A switch sent before the page had loaded is re-sent until the page agrees.
        if (message.standby && !standbyRef.current) {
          webViewRef.current?.injectJavaScript("window.kristoActivate && window.kristoActivate(); true;");
        } else if (!message.standby && standbyRef.current) {
          webViewRef.current?.injectJavaScript("window.kristoStandby && window.kristoStandby(); true;");
        }
        // A prepared neighbour: no repeat, no sound, no overlay state (only the start cover learns
        // the player has drawn a frame).
        if (message.standby || standbyRef.current) {
          if (message.type === "playing") onPlayerMessage(event);
          return;
        }
      }
      if (message?.type === "playing" && loopStoppedRef.current) {
        loopStoppedRef.current = false;
        playsDoneRef.current = 0;
      }
      if (message?.type === "ended" && maxPlays > 1) {
        const decision = feedVideoEnded(playsDoneRef.current, {
          maxPlays,
          // Never by itself in the background / behind another screen.
          canAutoReplay: AppState.currentState === "active" && focusedRef.current,
        });
        playsDoneRef.current = decision.playsDone;
        if (__DEV__) {
          console.log("KRISTO_TIKTOK_FEED_LOOP", {
            postId: String(item?.id || ""),
            playsDone: decision.playsDone,
            maxPlays,
            action: decision.action,
          });
        }
        if (decision.action === "stop") {
          loopStoppedRef.current = true;
          // TikTok-only feed: no empty end cover — the player rests on the video's first frame,
          // paused, with Kristo's play icon; a tap plays again (new cycle).
          if (engineOnly) {
            webViewRef.current?.injectJavaScript("window.kristoRest && window.kristoRest(); true;");
            if (onPlaybackChange) {
              playbackRef.current = { ...playbackRef.current, playing: false };
              onPlaybackChange(playbackRef.current);
            }
            return;
          }
        }
        if (decision.action === "replay") {
          // Plays again at once; the end cover never shows in between.
          webViewRef.current?.injectJavaScript("window.kristoReplay && window.kristoReplay(); true;");
          return;
        }
      }
      onPlayerMessage(event);
      if (!engineOnly) return;
      if (!message) return;
      // A sound choice made while the page was still loading reaches it here.
      if (message.type === "playing") {
        webViewRef.current?.injectJavaScript(
          `window.kristoSetSound && window.kristoSetSound(${soundWantedRef.current ? "true" : "false"}); true;`
        );
      }
      if (!onPlaybackChange) return;
      const next = { ...playbackRef.current };
      if (message.type === "playing") next.playing = true;
      else if (message.type === "paused" || message.type === "ended") next.playing = false;
      else if (message.type === "muted") next.muted = Boolean(message.value);
      else return;
      playbackRef.current = next;
      onPlaybackChange(next);
    },
    [onPlayerMessage, onPlaybackChange, engineOnly, webViewRef, maxPlays, item?.id, standbyCapable]
  );

  const inject = useCallback((js: string) => webViewRef.current?.injectJavaScript(`${js}; true;`), [webViewRef]);
  // Signals act only when they change after this player opened (a new post never inherits one).
  useSignalChange(engine?.tapSignal || 0, () => {
    // A replay the viewer starts from the end cover begins a new cycle of plays.
    if (ended || loopStoppedRef.current) {
      playsDoneRef.current = 0;
      loopStoppedRef.current = false;
    }
    // The viewer's intent as seen when tapping (the feed passes it); TikTok's own state can lag.
    const sawPlaying = typeof engine?.tapWasPlaying === "boolean" ? engine.tapWasPlaying : playbackRef.current.playing;
    inject(`window.kristoTapAs ? window.kristoTapAs(${sawPlaying ? "true" : "false"}) : (window.kristoTap && window.kristoTap())`);
  });
  // iOS feed preload: becoming the post in front / a neighbour again switches this same player.
  const standbyWanted = standbyCapable && engine?.standby === true;
  const standbySent = useRef(openedWith.standby);
  useEffect(() => {
    if (!standbyCapable || standbySent.current === standbyWanted) return;
    standbySent.current = standbyWanted;
    playsDoneRef.current = 0;
    loopStoppedRef.current = false;
    inject(standbyWanted ? "window.kristoStandby && window.kristoStandby()" : "window.kristoActivate && window.kristoActivate()");
  }, [standbyCapable, standbyWanted, inject]);
  useSignalChange(engine?.pauseSignal || 0, () => inject("window.kristoPause && window.kristoPause()"));
  useSignalChange(engine?.playSignal || 0, () => inject("window.kristoPlay && window.kristoPlay()"));
  const soundWanted = engine?.sound === true;
  const soundSent = useRef(openedWith.sound);
  useEffect(() => {
    if (!engineOnly || soundSent.current === soundWanted) return;
    soundSent.current = soundWanted;
    inject(`window.kristoSetSound && window.kristoSetSound(${soundWanted ? "true" : "false"})`);
  }, [engineOnly, soundWanted, inject]);

  const pause = useCallback(() => {
    webViewRef.current?.injectJavaScript("window.kristoPause && window.kristoPause(); true;");
  }, [webViewRef]);

  useEffect(() => {
    // The app really leaves the screen (home button, app switch, lock). A system dialog over the
    // app (permission prompt; iOS "inactive") keeps playing.
    let playingWhenLeft = false;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        playingWhenLeft = playbackRef.current.playing;
        pause();
      } else if (next === "active" && resumeOnReturn) {
        const resume = playingWhenLeft && focusedRef.current && !standbyRef.current;
        playingWhenLeft = false;
        if (resume) inject("window.kristoPlay && window.kristoPlay()");
      }
    });
    return () => sub.remove();
  }, [pause, resumeOnReturn, inject]);

  // Losing focus pauses. TikTok-only feed (resumeOnFocus): its own stack keeps it mounted under an
  // author / Church Overview, so coming back continues the video if it was playing when it left (a
  // video the viewer paused stays paused); a prepared neighbour stays paused.
  const resumeOnFocus = engineOnly && engine?.resumeOnFocus === true;
  const playingWhenBlurredRef = useRef(false);
  useEffect(() => {
    if (!screenFocused) {
      playingWhenBlurredRef.current = playbackRef.current.playing;
      pause();
    } else if (resumeOnFocus && playingWhenBlurredRef.current) {
      playingWhenBlurredRef.current = false;
      if (!standbyRef.current) inject("window.kristoPlay && window.kristoPlay()");
    }
  }, [screenFocused, pause, resumeOnFocus, inject]);

  const allowNavigation = useCallback((request: { url: string; isTopFrame?: boolean }) => {
    if (request.url === "about:blank" || request.url.startsWith(TIKTOK_EMBED_BASE_URL)) return true;
    // The player itself runs in its own frame.
    if (request.isTopFrame === false) return true;
    // Anything that would replace the page opens outside Kristo (TikTok links only).
    openTikTokLinkOutside(request.url);
    return false;
  }, []);

  const showPlayer = Boolean(html) && !failed;
  return (
    <View style={styles.externalVideoSurface}>
      {showPlayer ? (
        <WebView
          ref={webViewRef}
          key={`${videoId}`}
          source={{ html: html!, baseUrl: TIKTOK_EMBED_BASE_URL }}
          style={styles.externalVideoWebView}
          containerStyle={styles.externalVideoWebViewContainer}
          originWhitelist={["https://*", "about:blank"]}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          scrollEnabled={false}
          bounces={false}
          onShouldStartLoadWithRequest={allowNavigation}
          onOpenWindow={(event) => openTikTokLinkOutside(event?.nativeEvent?.targetUrl)}
          onMessage={onMessage}
          onError={() => setFailed(true)}
          accessibilityLabel="TikTok video player"
        />
      ) : (
        <View style={styles.externalVideoUnavailable}>
          <Ionicons name="logo-tiktok" size={26} color="#FFFFFF" />
          <Text style={styles.externalVideoUnavailableText}>Video hii ya TikTok haiwezi kuchezwa hapa.</Text>
          <Pressable
            onPress={() => openTikTokLinkOutside(item?.videoUrl || item?.url)}
            style={styles.facebookOpenButton}
            accessibilityRole="button"
            accessibilityLabel="Fungua TikTok"
          >
            <Ionicons name="open-outline" size={16} color="#FFFFFF" />
            <Text style={styles.facebookOpenButtonText}>Fungua TikTok</Text>
          </Pressable>
        </View>
      )}
      {showPlayer && !started && !ended ? <ExternalVideoStartCover cover={cover} /> : null}
      {showPlayer && ended ? <ExternalVideoEndCover cover={cover} onReplay={replay} /> : null}
    </View>
  );
}

/** Also used by the TikTok-only feed (app/video-links.tsx). */
export function WatchVideoMeta({
  item,
  fallbackTitle = "",
  overlay = false,
  hideGenericTitle = false,
  refined = false,
}: {
  item: any;
  fallbackTitle?: string;
  /** TikTok review variant: refined name / date typography. */
  refined?: boolean;
  /** TikTok review variant: no title line when it is only the generic "Video". */
  hideGenericTitle?: boolean;
  /** Over the video (TikTok-only feed): white text with shadow, caption in two lines, no box. */
  overlay?: boolean;
}) {
  const churchRoomPost = isChurchRoomMemberFeedPost(item);
  const postTitle = resolveHomeFeedVideoTitle(item);
  const rawTitleLine = churchRoomPost ? resolveFeedPostTypeTitle(item) : postTitle || fallbackTitle;
  const titleLine = hideGenericTitle && String(rawTitleLine || "").trim().toLowerCase() === "video" ? "" : rawTitleLine;
  // Video links show the platform's publish date; the embed player reports no playback, so a
  // Kristo view is counted after 3 seconds on screen.
  const externalVideo = String(item?.source || "").trim().toLowerCase() === "system-admin-video-link";
  const whenLabel = externalVideo && item?.publishedAt
    ? new Date(String(item.publishedAt)).toLocaleDateString()
    : formatFeedTimestamp(item?.createdAt);
  const postId = String(item?.id || "").trim();
  const serverViewCount = Number(item?.viewCount || 0);
  // Video links: views show in the Watch bar with likes/comments, not on this date line.

  useEffect(() => {
    if (!externalVideo || !postId) return;
    const timer = setTimeout(() => {
      void recordQualifiedHomeFeedPostView({
        postId,
        serverCount: serverViewCount,
        dwellMs: 3000,
        mediaKind: "video",
      });
    }, 3000);
    return () => clearTimeout(timer);
  }, [externalVideo, postId, serverViewCount]);

  return (
    <View style={overlay ? styles.overlayMetaRow : styles.metaRow}>
      <View style={[styles.avatarRing, overlay ? styles.overlayAvatarRing : null]}>
        <View style={[styles.avatarGlow, overlay ? styles.overlayAvatarGlow : null]}>
          <FeedChurchBrandRow item={item} variant="watch" part="avatar" source={overlay ? "tiktok-feed" : "watch-screen"} />
        </View>
      </View>
      <View style={styles.metaTextCol}>
        <FeedChurchBrandRow
          item={item}
          variant="watch"
          part="name"
          source={overlay ? "tiktok-feed" : "watch-screen"}
          nameStyle={refined ? styles.refinedName : undefined}
        />
        {titleLine ? (
          <Text style={[styles.videoTitle, overlay ? [styles.overlayText, styles.overlayTitle] : null]} numberOfLines={overlay ? 2 : 3}>
            {titleLine}
          </Text>
        ) : null}
        {whenLabel ? (
          <Text
            style={[styles.dateMuted, overlay ? [styles.overlayText, styles.overlayDate] : null, refined ? styles.refinedDate : null]}
            numberOfLines={1}
          >
            {whenLabel}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const HomeFeedWatchScreen = memo(function HomeFeedWatchScreen({
  visible,
  payload,
  relatedItems,
  onUpNextEndReached,
  sokoProducts,
  onClose,
  onSelectRelated,
  onLike,
  onComment,
  onShare,
  onSave,
  onReport,
  onItemLike,
  onItemComment,
  onItemShare,
  onItemSave,
  onItemReport,
  commentsSheetOpen,
  commentTargetPostId,
  commentRailCount,
  onCloseComments,
  onDiscussionCountChange,
  onDiscussionCountBump,
  reportSheetOpen,
  reportTargetPostId,
  reportTargetItem,
  onCloseReport,
  onReported,
  shareSheetOpen,
  sharePayload,
  onCloseShare,
  onOpenShareToChat,
  shareToChatOpen,
  shareSourceItem,
  onCloseShareToChat,
}: Props) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const { width, height: windowHeight } = useWindowDimensions();
  const activePostId = String(payload?.postId || "").trim();
  const displayTypeHint = resolveHomeFeedVideoDisplayTypeHint(payload?.item || payload);
  // Width / height saved at upload. When it exists it decides the layout: the playing track can
  // report its size before rotation (e.g. a portrait phone video as 1920x1080) and would flip the
  // frame mid-play.
  const metadataAspect = resolveHomeFeedVideoAspectRatio(payload?.item || payload);
  const [detectedDisplayType, setDetectedDisplayType] = useState<{
    postId: string;
    type: HomeFeedVideoDisplayType;
    aspect: number;
  } | null>(null);
  // Older uploads saved before dimensions were stored: the shape this device saw the last time the
  // video played, so the frame is right from the start (metadata still wins; links have their own
  // players). Keyed by the post's video URL, not a local cached copy.
  const memoryVideoUrl =
    String(payload?.item?.source || "").trim().toLowerCase() === "system-admin-video-link"
      ? ""
      : (payload?.item ? resolveHomeFeedVideoUri(payload.item) : "") || String(payload?.videoUri || "").trim();
  const rememberedAspect = metadataAspect == null ? peekVideoAspect(memoryVideoUrl) : undefined;
  // No saved or remembered shape: the cover picture's shape (Home has usually loaded it already;
  // otherwise Watch's own cover reports it as soon as it loads). Without it a vertical upload
  // opened in a default 4:5 / 16:9 frame and jumped when the track reported 9:16.
  const [posterAspectState, setPosterAspectState] = useState<{ postId: string; aspect: number } | null>(null);
  const posterAspect =
    metadataAspect == null && !rememberedAspect && memoryVideoUrl
      ? (posterAspectState?.postId === activePostId ? posterAspectState.aspect : undefined) ??
        peekPosterAspect(memoryVideoUrl)
      : undefined;
  const detectedForPost =
    metadataAspect == null && detectedDisplayType?.postId === activePostId ? detectedDisplayType : null;
  const detectedType =
    detectedForPost?.type ??
    (rememberedAspect ? resolveHomeFeedVideoDisplayTypeFromDimensions(rememberedAspect, 1) : null) ??
    (posterAspect ? resolveHomeFeedVideoDisplayTypeFromDimensions(posterAspect, 1) : null);
  const displayType = detectedType || displayTypeHint;
  const isPortraitLayout = displayType !== "youtube";
  const isTikTokLayout = displayType === "tiktok";
  const videoAspect =
    metadataAspect ??
    detectedForPost?.aspect ??
    rememberedAspect ??
    posterAspect ??
    defaultHomeFeedVideoAspectRatio(displayType ?? "portrait45");
  // True once the frame comes from a real shape (saved, played, remembered or the cover's).
  const videoAspectKnown =
    metadataAspect != null || detectedForPost != null || Boolean(rememberedAspect) || Boolean(posterAspect);
  const handlePosterAspect = useCallback(
    (aspect: number) => {
      if (metadataAspect != null || !(aspect > 0)) return;
      if (memoryVideoUrl) notePosterAspect(memoryVideoUrl, aspect, 1);
      setPosterAspectState((current) =>
        current?.postId === activePostId && Math.abs(current.aspect - aspect) < 0.01
          ? current
          : { postId: activePostId, aspect }
      );
    },
    [metadataAspect, memoryVideoUrl, activePostId]
  );
  // Messages and missed calls (build 16 header): Watch closes first, then the inbox opens.
  const handleInboxOpen = useCallback(
    (target: HeaderInboxTarget) => {
      onClose();
      // Messages: return to the inbox already in the stack instead of adding another copy.
      requestAnimationFrame(() =>
        target === "messages" ? openMessagesInbox(navigation as any) : router.push(HEADER_INBOX_ROUTES[target] as any)
      );
    },
    [onClose, router, navigation]
  );
  const facebookReel = isFacebookVerticalItem(payload?.item);
  const playerHeight = useMemo(
    () =>
      // A Reel uses the same short vertical frame as an uploaded vertical video (e.g. 320x568).
      // Facebook's player may show narrow bars beside the video; the frame is not made taller for that.
      resolveWatchPlayerHeight({
        windowWidth: width,
        windowHeight,
        topInset: insets.top,
        isPortraitLayout,
      }),
    [width, windowHeight, insets.top, isPortraitLayout]
  );
  const scrollRef = useRef<ScrollView | null>(null);
  const upNextScrollOffsetRef = useRef(0);
  const upNextContentHeightRef = useRef(0);
  const upNextViewportHeightRef = useRef(0);
  const upNextPanStartOffsetRef = useRef(0);
  const [playbackStarted, setPlaybackStarted] = useState(false);
  // Near the end of Up Next (about two cards left), ask once per list length for more videos.
  const upNextEndReachedRef = useRef(onUpNextEndReached);
  upNextEndReachedRef.current = onUpNextEndReached;
  const upNextLengthRef = useRef(relatedItems.length);
  upNextLengthRef.current = relatedItems.length;
  const upNextRequestedForLengthRef = useRef(-1);
  /*
   * Purple panel under the video: it follows the finger as Up Next scrolls. Scrolling down slides
   * it up under the video's edge until only a thin purple line is left; scrolling back up brings
   * it down again to its place. It moves with a transform on the native driver, so nothing is
   * laid out again while scrolling and the video stays still.
   */
  const [panelHeight, setPanelHeight] = useState(0);
  const upNextScrollY = useRef(new Animated.Value(0)).current;
  const panelFoldMax = Math.max(0, panelHeight - WATCH_PANEL_FOLDED_LINE);
  // Moving on through Up Next folds the panel 1:1, as before. Going back does NOT unfold it in the
  // middle of the list: it stays folded until the list is back at its start (nothing left to go
  // back to) or Up Next has reached its end (nothing left to continue to). Native driver; a new
  // video sets the scroll back to 0, which also unfolds it. Overscroll at the top is ignored.
  const upNextEndOpen = useRef(new Animated.Value(0)).current;
  const upNextAtEndRef = useRef(false);
  const panelFold = useMemo(
    () =>
      Animated.multiply(
        upNextScrollY.interpolate({
          inputRange: [0, Math.max(1, panelFoldMax)],
          outputRange: [0, Math.max(1, panelFoldMax)],
          extrapolate: "clamp",
        }),
        upNextEndOpen.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: "clamp" })
      ),
    [upNextScrollY, upNextEndOpen, panelFoldMax]
  );
  const setUpNextAtEnd = useCallback(
    (atEnd: boolean) => {
      if (upNextAtEndRef.current === atEnd) return;
      upNextAtEndRef.current = atEnd;
      Animated.timing(upNextEndOpen, {
        toValue: atEnd ? 1 : 0,
        duration: atEnd ? 260 : 160,
        useNativeDriver: true,
      }).start();
    },
    [upNextEndOpen]
  );
  const panelTranslateY = useMemo(() => Animated.multiply(panelFold, -1), [panelFold]);
  // The panel's contents fade as it folds, leaving the thin purple line with its gold edge.
  const panelContentOpacity = useMemo(
    () =>
      panelFold.interpolate({
        inputRange: [0, Math.max(1, panelFoldMax * 0.6)],
        outputRange: [1, 0],
        extrapolate: "clamp",
      }),
    [panelFold, panelFoldMax]
  );
  const handlePanelLayout = useCallback((event: any) => {
    const next = Math.round(Number(event?.nativeEvent?.layout?.height || 0));
    if (next > 0) setPanelHeight((prev) => (Math.abs(prev - next) > 1 ? next : prev));
  }, []);
  useEffect(() => {
    if (!visible || !activePostId) return;
    upNextScrollY.setValue(0);
    upNextAtEndRef.current = false;
    upNextEndOpen.setValue(0);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [visible, activePostId, upNextScrollY, upNextEndOpen]);
  const handleUpNextScroll = useCallback((event: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = event?.nativeEvent || {};
    if (!contentSize || !layoutMeasurement) return;
    upNextScrollOffsetRef.current = Math.max(0, Number(contentOffset?.y || 0));
    upNextContentHeightRef.current = Number(contentSize.height || 0);
    upNextViewportHeightRef.current = Number(layoutMeasurement.height || 0);
    const remaining = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    // End of Up Next (no further video to move on to): the panel comes back. Leaving the end
    // (or more videos arriving below) folds it again. Hysteresis keeps it from flickering.
    const scrollable = contentSize.height > layoutMeasurement.height + 1;
    if (scrollable && remaining <= 24) setUpNextAtEnd(true);
    else if (remaining > 160) setUpNextAtEnd(false);
    const length = upNextLengthRef.current;
    if (remaining > 1400 || !length || upNextRequestedForLengthRef.current === length) return;
    upNextRequestedForLengthRef.current = length;
    upNextEndReachedRef.current?.();
  }, [setUpNextAtEnd]);
  const upNextScrollEvent = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: upNextScrollY } } }], {
        useNativeDriver: true,
        listener: handleUpNextScroll,
      }),
    [upNextScrollY, handleUpNextScroll]
  );
  const upNextScrollPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.15,
        onPanResponderGrant: () => {
          upNextPanStartOffsetRef.current = upNextScrollOffsetRef.current;
        },
        onPanResponderMove: (_event, gesture) => {
          const maxOffset = Math.max(
            0,
            upNextContentHeightRef.current - upNextViewportHeightRef.current
          );
          const y = Math.max(
            0,
            Math.min(maxOffset, upNextPanStartOffsetRef.current - gesture.dy)
          );
          scrollRef.current?.scrollTo({ y, animated: false });
        },
        onPanResponderTerminationRequest: () => false,
      }),
    []
  );
  const handlePlaybackStarted = useCallback(() => setPlaybackStarted(true), []);
  const handleDisplayTypeDetected = useCallback(
    (next: HomeFeedVideoDisplayType, aspect: number) => {
      // No saved dimensions: remember the shape the player reported for the next time.
      if (metadataAspect == null) rememberVideoAspect(memoryVideoUrl, aspect);
      setDetectedDisplayType((current) => {
        const currentType = current?.postId === activePostId ? current.type : null;
        if (next === "youtube" && currentType != null && currentType !== "youtube") {
          return current;
        }
        if (
          current?.postId === activePostId &&
          currentType === next &&
          Math.abs(current.aspect - aspect) < 0.01
        ) {
          return current;
        }
        return { postId: activePostId, type: next, aspect };
      });
    },
    [activePostId, metadataAspect, memoryVideoUrl]
  );

  const item = payload?.item;

  const watchUpNextRows = useMemo(() => {
    const rows: Array<{
      kind: "video" | "soko";
      key: string;
      item: any;
    }> = [];

    let productIndex = 0;

    relatedItems.forEach((related, index) => {
      const videoKey = String(
        related?.id ||
        related?.homeFeedRecycleKey ||
        `watch-video-${index}`
      ).trim();

      rows.push({
        kind: "video",
        key: videoKey,
        item: related,
      });

      /*
       * Insert one marketplace product after every three videos.
       * This keeps Watch video-first without hiding SOKO.
       */
      if (
        (index + 1) % 3 === 0 &&
        productIndex < sokoProducts.length
      ) {
        const product = sokoProducts[productIndex];
        const productId = String(
          product?.sokoProductId ||
          product?.id ||
          productIndex
        ).replace(/^soko:/, "");

        rows.push({
          kind: "soko",
          key: `watch-soko-${productId}`,
          item: product,
        });

        productIndex += 1;
      }
    });

    /*
     * Short Up Next lists should still show one product.
     */
    if (
      productIndex === 0 &&
      sokoProducts.length > 0
    ) {
      const product = sokoProducts[0];
      const productId = String(
        product?.sokoProductId ||
        product?.id ||
        "first"
      ).replace(/^soko:/, "");

      rows.push({
        kind: "soko",
        key: `watch-soko-${productId}`,
        item: product,
      });
    }

    return rows;
  }, [relatedItems, sokoProducts]);

  // A new video starts a new Up Next list: allow asking for more again.
  useEffect(() => {
    upNextRequestedForLengthRef.current = -1;
  }, [activePostId]);
  const handleRelatedVideoPress = useCallback(
    (next: HomeFeedVideoOpenPayload) => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      onSelectRelated(next);
    },
    [onSelectRelated]
  );

  // Watch ownership lifecycle: close ONLY when invisible or unmounted.
  // Never tie notifyWatchScreenClosed to payload.postId — video-to-video hops
  // must keep background jobs (poster/thumbnail/disk-cache/feed-polling) paused.
  useEffect(() => {
    if (!visible) {
      setPlaybackStarted(false);
      notifyWatchScreenClosed();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    notifyWatchScreenOpened(String(payload?.postId || "").trim());
  }, [visible, payload?.postId]);

  useEffect(() => {
    return () => notifyWatchScreenClosed();
  }, []);

  // Rotation is allowed only while Watch is open; everything else stays portrait.
  useEffect(() => {
    if (!visible) return;
    void allowWatchRotation();
    return () => {
      void restoreAppPortrait();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !payload) return;
    setPlaybackStarted(false);
    const remoteUri =
      String(payload.videoUri || "").trim() ||
      (payload.item ? resolveHomeFeedVideoUri(payload.item) : "");
    const postId = String(payload.postId || "").trim();
    if (!remoteUri || !postId) return;
    void hydrateMediaPosterCacheForPlayback();
    void hydrateAndCacheWatchVideo({ postId, remoteUrl: remoteUri });
  }, [visible, payload?.postId, payload?.videoUri, payload?.item]);

  useEffect(() => {
    if (!visible || !playbackStarted || !relatedItems.length) return;
    const next = relatedItems[0];
    if (!next) return;
    const nextPostId = String(next?.id || "").trim();
    const nextUrl = resolveHomeFeedVideoUri(next);
    if (!nextPostId || !nextUrl) return;
    scheduleWatchNextVideoDiskCache({ postId: nextPostId, remoteUrl: nextUrl });
  }, [visible, playbackStarted, relatedItems]);

  useEffect(() => {
    if (!payload?.postId) return;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [payload?.postId]);

  if (!payload) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      supportedOrientations={WATCH_MODAL_ORIENTATIONS}
    >
      <View style={styles.screen}>
        <StatusBar barStyle="light-content" />
        {/* Connected call: the same "Simu inaendelea" bar (Watch covers the app); tapping it closes
            Watch and returns to the call. The header below starts under it. */}
        <WatchCallBar onBeforeReturn={onClose} />
        <View style={styles.headerChrome}>
          <LinearGradient
            colors={["#2B003D", "#5A007A"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
          <View style={{ paddingTop: insets.top }}>
            <View style={styles.topBar}>
              {/* Between the back button and the two inbox buttons; shrinks to fit narrow phones. */}
              <View style={styles.topBarTitleRow} pointerEvents="none">
                <Text
                  style={styles.topBarTitleWord}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.55}
                >
                  JESUS IS KING
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Close video"
                style={styles.backButton}
              >
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>
              {/* Messages and missed calls, each with its own count (missed calls open Calls). */}
              <View style={styles.watchHeaderInbox}>
                <HeaderInboxIcons
                  onOpen={handleInboxOpen}
                  size={WATCH_HEADER_INBOX_SIZE}
                  gap={WATCH_HEADER_INBOX_GAP}
                />
              </View>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.playerWrap,
            { height: playerHeight },
            isTikTokLayout ? styles.playerWrapTikTok : null,
          ]}
          {...upNextScrollPanResponder.panHandlers}
        >
          {String(payload.item?.source || "").trim().toLowerCase() === "system-admin-video-link" ? (
            <WatchExternalVideoSurface item={payload.item} />
          ) : (
            <WatchVideoSurface
              payload={payload}
              displayType={displayType}
              videoAspect={videoAspect}
              videoAspectKnown={videoAspectKnown}
              frameWidth={width}
              frameHeight={playerHeight}
              onPlaybackStarted={handlePlaybackStarted}
              onDisplayTypeDetected={handleDisplayTypeDetected}
              onPosterAspect={handlePosterAspect}
            />
          )}
        </View>

        <View style={styles.upNextArea}>
          <Animated.ScrollView
            ref={scrollRef as any}
            style={styles.scroll}
            contentContainerStyle={{ paddingTop: panelHeight, paddingBottom: insets.bottom + 24 }}
            showsVerticalScrollIndicator={false}
            onScroll={upNextScrollEvent}
            scrollEventThrottle={16}
            onContentSizeChange={(_width, height) => {
              upNextContentHeightRef.current = height;
            }}
            onLayout={(event) => {
              upNextViewportHeightRef.current = event.nativeEvent.layout.height;
            }}
          >
            <Text style={styles.upNextLabel}>Up next</Text>
            {watchUpNextRows.map((row) => {
              if (row.kind === "soko") {
                return (
                  <View
                    key={row.key}
                    style={styles.watchSokoPost}
                  >
                    <SokoHomeProductCard product={row.item}/>
                  </View>
                );
              }

              const related = row.item;

              return (
                <FeedYouTubeCard
                  key={row.key}
                  item={related}
                  onLike={() => onItemLike(related)}
                  onComment={() => onItemComment(related)}
                  onShare={() => onItemShare(related)}
                  onSave={() => onItemSave(related)}
                  onReport={() => onItemReport(related)}
                  onVideoPress={handleRelatedVideoPress}
                />
              );
            })}
          </Animated.ScrollView>
          <Animated.View
            {...upNextScrollPanResponder.panHandlers}
            style={[styles.currentVideoPanel, styles.currentVideoPanelFloating, { transform: [{ translateY: panelTranslateY }] }]}
            onLayout={handlePanelLayout}
          >
            <BlurView intensity={22} tint="dark" style={StyleSheet.absoluteFillObject} />
            <LinearGradient
              colors={[
                "rgba(52, 4, 82, 0.76)",
                "rgba(46, 3, 73, 0.72)",
                "rgba(38, 2, 62, 0.74)",
              ]}
              locations={[0, 0.5, 1]}
              style={StyleSheet.absoluteFillObject}
              pointerEvents="none"
            />
            <Animated.View style={[styles.panelContent, { opacity: panelContentOpacity }]}>
              {item ? <WatchVideoMeta item={item} fallbackTitle={payload.title} /> : null}
              {item ? <View style={styles.actionsDivider} /> : null}
              <View style={styles.actionsWrap}>
                {item ? (
                  <WatchVideoEngagementActions
                    item={item}
                    onLike={onLike}
                    onComment={onComment}
                    onShare={onShare}
                    onSave={onSave}
                    onReport={onReport}
                  />
                ) : null}
              </View>
            </Animated.View>
          </Animated.View>
        </View>

        <FeedCommentsSheet
          visible={commentsSheetOpen}
          postId={commentTargetPostId}
          youtubeVideoId={youtubeVideoIdFromUrl(item?.videoUrl || item?.url)}
          railDiscussionCount={commentRailCount}
          onClose={onCloseComments}
          onDiscussionCountChange={onDiscussionCountChange}
          onDiscussionCountBump={onDiscussionCountBump}
        />

        <FeedReportSheet
          visible={reportSheetOpen}
          postId={reportTargetPostId}
          authorUserId={String(
            reportTargetItem?.createdByUserId ||
            reportTargetItem?.createdBy ||
            reportTargetItem?.authorUserId ||
            reportTargetItem?.ownerUserId ||
            reportTargetItem?.userId ||
            ""
          ).trim()}
          targetItem={reportTargetItem}
          onClose={onCloseReport}
          onReported={onReported}
        />

        <HomeFeedShareSheet
          visible={shareSheetOpen}
          payload={sharePayload}
          sourceItem={shareSourceItem}
          onClose={onCloseShare}
          onOpenShareToChat={onOpenShareToChat}
        />

        <ShareToChatSheet
          visible={shareToChatOpen}
          payload={sharePayload}
          sourceItem={shareSourceItem}
          onClose={onCloseShareToChat}
        />
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  externalVideoSurface: {
    flex: 1,
    width: "100%",
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  watchStartCover: { zIndex: 5, elevation: 5 },
  // Same place as the VideoView: centered in the player surface by its alignItems/justifyContent.
  watchStartCoverFramed: { position: "absolute", overflow: "hidden", alignSelf: "center" },
  watchHeldHidden: { opacity: 0 },
  externalVideoWebView: { flex: 1, backgroundColor: "#000000" },
  externalVideoWebViewContainer: { flex: 1, backgroundColor: "#000000" },
  externalVideoWebViewClear: { flex: 1, backgroundColor: "transparent" },
  externalVideoUnavailable: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  externalVideoUnavailableText: { color: "#FFFFFF", textAlign: "center", fontSize: 14, fontWeight: "700" },
  facebookOpenButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#1877F2",
  },
  facebookOpenButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  facebookPlayerColumn: { flex: 1 },
  screen: {
    flex: 1,
    backgroundColor: HOME_FEED_BG,
  },
  headerChrome: {
    width: "100%",
    overflow: "hidden",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(244,208,111,0.22)",
  },
  topBar: {
    height: 52,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  // Equal side insets keep the word row mathematically centered vs the back button.
  topBarTitleRow: {
    position: "absolute",
    left: WATCH_HEADER_TITLE_LEFT,
    right: WATCH_HEADER_TITLE_RIGHT,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 14,
  },
  topBarTitleWord: {
    // Exact registered name from @expo-google-fonts/cinzel — no fontWeight (avoids iOS fallback).
    fontFamily: CINZEL_SEMIBOLD_FAMILY,
    color: "#F4D06F",
    fontSize: 24,
    lineHeight: 31,
    letterSpacing: 4,
    textTransform: "uppercase",
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  backButton: {
    position: "absolute",
    left: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20, 0, 32, 0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#F4D06F",
    shadowColor: "#F4D06F",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  watchHeaderInbox: {
    position: "absolute",
    right: WATCH_HEADER_SIDE_PADDING,
  },
  messageButton: {
    position: "absolute", right: 12, width: 42, height: 42, borderRadius: 21,
    alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(20, 0, 32, 0.55)",
    borderWidth: StyleSheet.hairlineWidth, borderColor: "#F4D06F",
    shadowColor: "#F4D06F", shadowOpacity: 0.28, shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 }, elevation: 6,
  },
  watchHeaderBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 3,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#5A007A",
    backgroundColor: "#F54164",
    alignItems: "center",
    justifyContent: "center",
  },
  watchHeaderBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    lineHeight: 11,
  },
  playerWrap: {
    width: "100%",
    backgroundColor: "#000000",
  },
  playerWrapTikTok: {
    alignItems: "center",
    justifyContent: "center",
  },
  // Cover over an external player whose video has ended: tap to play it again.
  externalEndCover: { zIndex: 5, backgroundColor: "#12031F", alignItems: "center", justifyContent: "center" },
  externalEndReplayButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.9)",
    paddingLeft: 4,
  },
  // Reel frame: Watch's dark purple (not black) shows beside the player when no picture is saved.
  facebookReelSurface: { alignItems: "center", justifyContent: "center", backgroundColor: "#12031F" },
  facebookReelPlayer: { zIndex: 2, backgroundColor: "#000000" },
  playerSurface: {
    flex: 1,
    width: "100%",
    backgroundColor: "#12031F",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  video: {
    flex: 1,
    width: "100%",
    height: "100%",
  },
  iosFullscreenRoot: {
    flex: 1,
    backgroundColor: "#000000",
  },
  iosFullscreenClose: {
    position: "absolute",
    zIndex: 5,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.55)",
  },
  // iOS: opens IosWatchFullscreen (the native fullscreen button is hidden there).
  iosExpandButton: {
    position: "absolute",
    top: 10,
    right: 10,
    zIndex: 4,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  // Sized in code to the video's own proportions inside the frame (see containedVideoSize).
  videoPortrait: {
    alignSelf: "center",
    zIndex: 2,
    backgroundColor: "transparent",
  },
  tikTokVideoBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 0,
  },
  tikTokBackdropOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.12)",
    zIndex: 1,
  },
  replayOverlay: {
    ...StyleSheet.absoluteFillObject,
    // Watch's dark purple, not black, while the cover loads.
    backgroundColor: "#12031F",
  },
  replayBadgeWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  replayBadge: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.92)",
    alignItems: "center",
    justifyContent: "center",
  },
  replayIcon: {
    marginLeft: 3,
  },
  scroll: {
    flex: 1,
  },
  // Clips the panel as it slides up, so it disappears under the video's bottom edge.
  upNextArea: { flex: 1, overflow: "hidden" },
  // Gold edge and shadow under the panel (build 16), so the folded line still reads as the panel.
  currentVideoPanelFloating: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    borderBottomColor: "rgba(244,208,111,0.55)",
    boxShadow: "0 8px 18px rgba(0,0,0,0.65), 0 2px 10px rgba(168,85,247,0.35)",
  },
  currentVideoPanel: {
    borderTopWidth: 1,
    borderTopColor: "rgba(244,208,111,0.28)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(168,85,247,0.30)",
    backgroundColor: "rgba(46,3,73,0.96)",
    shadowColor: "#A855F7",
    shadowOpacity: 0.26,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 9,
  },
  panelContent: {
    position: "relative",
    zIndex: 1,
  },
  // TikTok-only feed overlay (over the video, no panel).
  overlayMetaRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  // TikTok-only feed: thinner, softer gold ring; title a little larger; date quieter.
  overlayAvatarRing: { borderWidth: 2, borderColor: "rgba(244,208,111,0.7)" },
  // The brand row draws a 44 dp photo: the clip circle is the same size and centres it, so the photo
  // sits evenly inside the ring (it used to sit top-left inside a 46 dp clip).
  overlayAvatarGlow: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  // TikTok review variant: name prominent and readable over video, date subtle.
  refinedName: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.35,
    color: "#F3D98A",
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  refinedDate: { fontSize: 11, letterSpacing: 0.3, color: "rgba(255,255,255,0.55)" },
  overlayTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  overlayDate: { color: "rgba(255,255,255,0.62)", marginTop: 0, letterSpacing: 0.2 },
  overlayText: {
    textShadowColor: "rgba(0,0,0,0.75)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  railActions: { alignItems: "center", gap: 26 },
  railAction: { alignItems: "center", justifyContent: "center", minWidth: 56, gap: 3 },
  railShadow: { textShadowColor: "rgba(0,0,0,0.6)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  railLabel: {
    color: "#FFFFFF",
    fontSize: 12,
    textShadowColor: "rgba(0,0,0,0.75)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: YOUTUBE_CARD_H_PADDING,
    paddingTop: 14,
    paddingBottom: 4,
  },
  avatarRing: {
    width: AVATAR_RING_SIZE,
    height: AVATAR_RING_SIZE,
    borderRadius: AVATAR_RING_SIZE / 2,
    borderWidth: 3,
    borderColor: "rgba(244, 208, 111, 0.92)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#9333EA",
    shadowOpacity: 0.48,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 5,
  },
  avatarGlow: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    overflow: "hidden",
    backgroundColor: "rgba(124, 58, 237, 0.16)",
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: "#1A2230",
  },
  avatarFallback: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: "rgba(217,179,95,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    color: HOME_FEED_GOLD_SOFT,
    fontSize: 18,
    fontWeight: "900",
  },
  metaTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  churchNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 0,
  },
  churchName: {
    flexShrink: 1,
    color: HOME_FEED_GOLD,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
    letterSpacing: 0.15,
  },
  verifiedBadge: {
    flexShrink: 0,
    marginTop: 1,
  },
  videoTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    letterSpacing: 0.05,
  },
  dateMuted: {
    color: WATCH_DATE_COLOR,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "500",
    marginTop: 2,
  },
  actionsDivider: {
    height: 1,
    backgroundColor: "rgba(244,208,111,0.18)",
    marginHorizontal: YOUTUBE_CARD_H_PADDING,
    shadowColor: "#F4D06F",
    shadowOpacity: 0.16,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 1 },
  },
  actionsWrap: {
    paddingTop: 11,
    paddingBottom: 9,
    backgroundColor: "rgba(7,1,16,0.18)",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.045)",
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: -3 },
  },
  watchActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  watchAction: {
    flex: 1,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
  },
  watchActionLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "700",
  },
  // Bigger like/comment digits; lineHeight stays 13 (from watchActionLabel) so the row keeps its height.
  watchActionCountLabel: {
    fontSize: 13.5,
  },
  watchActionLabelActive: {
    color: HOME_FEED_GOLD_SOFT,
  },
  watchSokoPost: {
    marginTop: 14,
    marginBottom: 14,
  },
  upNextLabel: {
    color: HOME_FEED_MUTED,
    fontSize: 15,
    fontWeight: "800",
    paddingHorizontal: YOUTUBE_CARD_H_PADDING,
    paddingTop: 12,
    paddingBottom: 4,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
});
