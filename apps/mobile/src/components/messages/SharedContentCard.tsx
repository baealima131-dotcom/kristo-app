import React, { memo, useEffect, useState } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { SharedContentPayload } from "@/src/lib/messagesStore";
import { toRenderableImageUri } from "@/src/lib/brandedVideoPoster";
import { homeFeedMediaUrl } from "@/src/lib/homeFeedVideoUri";
import { isTikTokSharedContent, isVerticalFeedSharedContent } from "@/src/lib/sharedContentTarget";

/** Label of the card: where the shared post comes from. */
function sharedCardLabel(shared: SharedContentPayload): {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  color: string;
} {
  if (isTikTokSharedContent(shared)) {
    return { icon: "logo-tiktok", text: "TikTok", color: "#FFFFFF" };
  }
  if (isVerticalFeedSharedContent(shared) && shared.type === "testimony") {
    return { icon: "sparkles", text: "Testimony", color: "#3DA9FF" };
  }
  if (isVerticalFeedSharedContent(shared) && shared.type === "announcement") {
    return { icon: "megaphone", text: "Announcement", color: "#E7C462" };
  }
  return { icon: "home-outline", text: "Shared from Home Feed", color: "#F4D06F" };
}

type Props = {
  shared: SharedContentPayload;
  senderLabel?: string;
  mine?: boolean;
  onOpenPost?: (shared: SharedContentPayload) => void;
};

export const SharedContentCard = memo(function SharedContentCard({
  shared,
  senderLabel,
  mine = false,
  onOpenPost,
}: Props) {
  // Messages saved earlier may hold a kristo: marker instead of a picture: show the fallback.
  // Server paths ("/uploads/...") are joined with the API base; markers never reach <Image>.
  const posterUri = homeFeedMediaUrl(toRenderableImageUri(shared.posterUri) || "");
  // A cover that fails to load (e.g. an expired signed TikTok thumbnail URL) shows the same
  // fallback as a post without a cover.
  const [posterFailed, setPosterFailed] = useState(false);
  useEffect(() => {
    setPosterFailed(false);
  }, [posterUri]);
  const shownPosterUri = posterFailed ? "" : posterUri;
  const label = sharedCardLabel(shared);
  const isTikTok = label.icon === "logo-tiktok";
  const isKristoPost = label.icon === "sparkles" || label.icon === "megaphone";
  const opensVerticalFeed = isVerticalFeedSharedContent(shared);
  // Church Room posts: the post text (caption) is the preview; others keep the title first.
  const title = String(
    (isKristoPost ? shared.caption || shared.title : shared.title || shared.caption) || "Shared post"
  ).trim();
  const churchName = String(shared.churchName || "").trim();
  const authorName = String(shared.authorName || "").trim();
  const creatorName = String(shared.creatorName || "").trim();
  const metaLine = (isTikTok ? [creatorName, churchName] : [churchName, authorName]).filter(Boolean).join(" • ");

  const handleOpenPost = () => {
    onOpenPost?.(shared);
  };

  return (
    <View style={[styles.card, mine ? styles.cardMine : null]}>
      <View style={styles.labelRow}>
        {isTikTok ? (
          <View style={styles.tiktokBadge}>
            <Ionicons name="logo-tiktok" size={12} color="#FFFFFF" />
            <Text style={styles.tiktokBadgeText}>TikTok</Text>
          </View>
        ) : (
          <>
            <Ionicons name={label.icon} size={13} color={label.color} />
            <Text style={[styles.labelText, { color: label.color }]}>{label.text}</Text>
          </>
        )}
      </View>

      {shownPosterUri ? (
        <Image
          source={{ uri: shownPosterUri }}
          style={styles.poster}
          resizeMode="cover"
          onError={() => {
            console.log("KRISTO_SHARED_CARD_COVER_FALLBACK", { postId: String(shared.postId || "") });
            setPosterFailed(true);
          }}
        />
      ) : isKristoPost ? (
        <View style={[styles.textPreview, { borderColor: `${label.color}55` }]}>
          <Ionicons name="chatbox-ellipses-outline" size={16} color={label.color} />
          <Text style={styles.textPreviewBody} numberOfLines={5}>
            {title}
          </Text>
        </View>
      ) : (
        <View style={styles.posterFallback}>
          <Ionicons
            name={isTikTok ? "logo-tiktok" : "play-circle-outline"}
            size={isTikTok ? 30 : 34}
            color="rgba(255,255,255,0.55)"
          />
        </View>
      )}

      {title && !(isKristoPost && !shownPosterUri) ? (
        <Text style={styles.title} numberOfLines={3}>
          {title}
        </Text>
      ) : null}

      {metaLine ? (
        <Text style={styles.meta} numberOfLines={2}>
          {metaLine}
        </Text>
      ) : null}

      {senderLabel ? (
        <Text style={styles.sender} numberOfLines={1}>
          {senderLabel}
        </Text>
      ) : null}

      <Pressable style={styles.openBtn} onPress={handleOpenPost}>
        <Text style={styles.openBtnText}>{opensVerticalFeed && isTikTok ? "Watch in feed" : "Open post"}</Text>
        <Ionicons name="arrow-forward" size={14} color="#0B0F17" />
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    width: 248,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(244,208,111,0.18)",
    padding: 10,
    gap: 8,
  },
  cardMine: {
    alignSelf: "flex-end",
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  labelText: {
    color: "#F4D06F",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  tiktokBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "#000000",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  tiktokBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  textPreview: {
    width: "100%",
    minHeight: 96,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: "#0A1626",
    padding: 12,
    gap: 6,
  },
  textPreviewBody: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  poster: {
    width: "100%",
    height: 132,
    borderRadius: 12,
    backgroundColor: "#111827",
  },
  posterFallback: {
    width: "100%",
    height: 132,
    borderRadius: 12,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: "#FFFFFF",
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "700",
  },
  meta: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12,
    lineHeight: 16,
  },
  sender: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 11,
    lineHeight: 14,
  },
  openBtn: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#F4D06F",
    borderRadius: 999,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  openBtnText: {
    color: "#0B0F17",
    fontSize: 13,
    fontWeight: "800",
  },
});
