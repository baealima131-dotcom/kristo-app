import React, { memo, useCallback, useMemo } from "react";
import {
  Pressable,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  homeFeedRowChurchId,
  resolveChurchName,
  resolveFeedChurchVerified,
  resolveHomeFeedAvatarCacheContext,
} from "./homeFeedUtils";
import { HOME_FEED_GOLD } from "./theme";
import { openChurchOverviewFromFeedItem } from "@/src/lib/churchProfileNavigation";
import { youtubeChannelPageUrl } from "@/src/lib/externalCreatorPage";
import { isExternalVideoAccountLink } from "@/src/lib/videoAccountKey";
import {
  canOpenVideoAccountOverview,
  openVideoAccountOverviewFromFeedItem,
} from "@/src/lib/videoAccountNavigation";
import { FeedChurchAvatar } from "./FeedChurchAvatar";
import { HomeFeedCachedAvatarImage } from "./HomeFeedCachedAvatarImage";

type Variant = "premium" | "watch";
type Part = "all" | "avatar" | "name";

type Props = {
  item: any;
  variant?: Variant;
  part?: Part;
  style?: StyleProp<ViewStyle>;
  /** Optional extra style for the name (e.g. the TikTok feed's refined overlay name). */
  nameStyle?: StyleProp<TextStyle>;
  source?: string;
  /** When false, only the avatar opens the profile (e.g. member-authored church room posts). */
  nameOpensProfile?: boolean;
  deferAvatarLoad?: boolean;
  avatarDiagnostics?: {
    rowIndex?: number;
    mediaId?: string;
  };
};

// Kept exported from here for existing imports; the logic lives in lib/externalCreatorPage.
export { youtubeChannelPageUrl };

export const FeedChurchBrandRow = memo(function FeedChurchBrandRow({
  item,
  variant = "premium",
  part = "all",
  style,
  nameStyle,
  source,
  nameOpensProfile = true,
  deferAvatarLoad = false,
  avatarDiagnostics,
}: Props) {
  const churchId = useMemo(() => homeFeedRowChurchId(item), [item]);
  const churchName = useMemo(() => resolveChurchName(item), [item]);
  const churchVerified = useMemo(() => resolveFeedChurchVerified(item), [item]);
  const { cacheKey, remoteUris, initial, avatarUpdatedAt } = useMemo(
    () => resolveHomeFeedAvatarCacheContext(item),
    [item]
  );
  // Video links belong to an external YouTube/TikTok/Facebook account, not a Kristo church.
  // Church Video Links (linkOwnerType "church") are the church's own: they open the Church Overview.
  const externalVideoAccount = isExternalVideoAccountLink(item);
  // Video links: avatar and name open the in-app Video Account Overview (app/video-account.tsx),
  // never the external page. A link without account id / profile URL / name is not clickable.
  const videoAccountOpenable = useMemo(
    () => (externalVideoAccount ? canOpenVideoAccountOverview(item) : false),
    [externalVideoAccount, item]
  );
  const canOpen = externalVideoAccount ? videoAccountOpenable : Boolean(churchId);
  const openVideoAccount = useCallback(
    (from?: string) => {
      openVideoAccountOverviewFromFeedItem(item, { source: from });
    },
    [item]
  );

  // Kristo/church posts: avatar and church name open the Church Overview (church-overview/[churchId]).
  const openProfile = useCallback(() => {
    if (!canOpen) return;
    if (externalVideoAccount) openVideoAccount(source);
    else openChurchOverviewFromFeedItem(item, { source });
  }, [canOpen, externalVideoAccount, item, openVideoAccount, source]);

  const openAvatarTarget = useCallback(() => {
    if (!canOpen) return;
    if (externalVideoAccount) openVideoAccount(source ? `${source}-avatar` : undefined);
    else openChurchOverviewFromFeedItem(item, { source: source ? `${source}-avatar` : undefined });
  }, [canOpen, externalVideoAccount, item, openVideoAccount, source]);

  const isWatch = variant === "watch";
  const postId = String(item?.id || "").trim();
  const avatarSize = isWatch ? 44 : 40;
  const avatarShellSize = isWatch ? avatarSize : avatarSize + 8;
  const avatarStyle = isWatch ? watchStyles.avatar : premiumStyles.avatar;
  const avatarFallbackStyle = isWatch ? watchStyles.avatarFallback : premiumStyles.avatarFallback;
  const avatarInitialStyle = isWatch ? watchStyles.avatarInitial : premiumStyles.avatarInitial;
  const churchNameStyle = isWatch ? watchStyles.churchName : premiumStyles.churchName;
  const verifiedSize = isWatch ? 15 : 14;

  const avatarNode = isWatch ? (
    <HomeFeedCachedAvatarImage
      cacheKey={cacheKey}
      remoteUris={remoteUris}
      sourceUpdatedAt={avatarUpdatedAt}
      size={avatarSize}
      initial={initial}
      deferLoad={deferAvatarLoad}
      imageStyle={avatarStyle}
      fallbackStyle={avatarFallbackStyle}
      initialStyle={avatarInitialStyle}
      diagnostics={{
        churchId,
        mediaId: avatarDiagnostics?.mediaId,
        rowIndex: avatarDiagnostics?.rowIndex,
      }}
    />
  ) : (
    <FeedChurchAvatar
      postId={postId}
      size={avatarSize}
      shellSize={avatarShellSize}
      cacheKey={cacheKey}
      remoteUris={remoteUris}
      avatarUpdatedAt={avatarUpdatedAt}
      initial={initial}
      deferLoad={deferAvatarLoad}
      diagnostics={{
        churchId,
        mediaId: avatarDiagnostics?.mediaId,
        rowIndex: avatarDiagnostics?.rowIndex,
      }}
    />
  );

  const nameNode = churchName ? (
    <View style={styles.churchNameRow}>
      <Text style={nameStyle ? [churchNameStyle, nameStyle] : churchNameStyle} numberOfLines={1}>
        {churchName}
      </Text>
      {churchVerified ? (
        <Ionicons
          name="checkmark-circle"
          size={verifiedSize}
          color={HOME_FEED_GOLD}
          style={styles.verifiedBadge}
        />
      ) : null}
    </View>
  ) : null;

  if (!canOpen) {
    if (part === "name") return nameNode;
    if (part === "avatar") return avatarNode;
    return (
      <View style={[styles.row, style]}>
        {avatarNode}
        {nameNode ? <View style={styles.nameCol}>{nameNode}</View> : null}
      </View>
    );
  }

  const avatarPressable = (
    <Pressable
      onPress={openAvatarTarget}
      accessibilityRole="button"
      accessibilityLabel={churchName ? `Open ${churchName} profile` : "Open church profile"}
      hitSlop={8}
    >
      {avatarNode}
    </Pressable>
  );

  const namePressable =
    nameNode && nameOpensProfile ? (
      <Pressable
        onPress={openProfile}
        style={part === "all" ? styles.nameCol : undefined}
        accessibilityRole="button"
        accessibilityLabel={churchName ? `Open ${churchName} profile` : "Open church profile"}
        hitSlop={4}
      >
        {nameNode}
      </Pressable>
    ) : nameNode ? (
      <View style={part === "all" ? styles.nameCol : undefined}>{nameNode}</View>
    ) : null;

  if (part === "avatar") return avatarPressable;
  if (part === "name") return namePressable;

  return (
    <View style={[styles.row, style]}>
      {avatarPressable}
      {namePressable}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },
  nameCol: {
    flex: 1,
    minWidth: 0,
  },
  churchNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 0,
  },
  verifiedBadge: {
    flexShrink: 0,
  },
});

const premiumStyles = StyleSheet.create({
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(217,179,95,0.14)",
  },
  avatarInitial: {
    color: "rgba(244,201,93,0.95)",
    fontSize: 16,
    fontWeight: "900",
  },
  churchName: {
    flexShrink: 1,
    color: "rgba(244,201,93,0.98)",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});

const watchStyles = StyleSheet.create({
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(217,179,95,0.14)",
  },
  avatarInitial: {
    color: "rgba(244,201,93,0.95)",
    fontSize: 18,
    fontWeight: "900",
  },
  churchName: {
    flexShrink: 1,
    color: "rgba(244,201,93,0.98)",
    fontFamily: Platform.select({
      ios: "AvenirNext-DemiBold",
      android: "sans-serif-medium",
      default: undefined,
    }),
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
});
