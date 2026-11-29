import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeFeedSharePayload, SharedContentOptions } from "@/src/lib/homeFeedShare";
import { homeFeedMediaUrl } from "@/src/lib/homeFeedVideoUri";
import {
  loadShareToChatRooms,
  loadShareToDirectThreads,
  sendSharedContentToRoom,
  type ShareToChatRoom,
} from "@/src/lib/homeFeedShareToChat";
import { HOME_FEED_GOLD_SOFT, HOME_FEED_MUTED } from "./theme";

type Props = {
  visible: boolean;
  payload: HomeFeedSharePayload | null;
  sourceItem?: any;
  /** Shared from the vertical feed: the message opens that feed on this exact post. */
  openIn?: SharedContentOptions["openIn"];
  onClose: () => void;
  onSent?: (room: ShareToChatRoom) => void;
};

/**
 * Share inside Kristo, in two clearly separate parts:
 *  - Send to (Messages): the viewer's existing direct-message threads (recent first, searchable).
 *    Sending reuses that thread's room — no new room, no duplicate chat.
 *  - Church & Ministries: Church Live Control and joined ministry rooms (unchanged rules).
 * A sent destination shows "Sent" and cannot be sent to twice from the same sheet.
 */
export const ShareToChatSheet = memo(function ShareToChatSheet({
  visible,
  payload,
  sourceItem,
  openIn,
  onClose,
  onSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingDms, setLoadingDms] = useState(false);
  const [sendingRoomId, setSendingRoomId] = useState("");
  const [sentRoomIds, setSentRoomIds] = useState<Set<string>>(() => new Set());
  const [rooms, setRooms] = useState<ShareToChatRoom[]>([]);
  const [dms, setDms] = useState<ShareToChatRoom[]>([]);
  const [roomsError, setRoomsError] = useState("");
  const [dmsError, setDmsError] = useState("");
  const [sendError, setSendError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!visible) return;
    console.log("KRISTO_SHARE_TO_CHAT_OPEN", {
      postId: payload?.postId || "",
      shareUrl: payload?.shareUrl || "",
      openIn: openIn || "home",
    });
  }, [visible, payload?.postId, payload?.shareUrl, openIn]);

  useEffect(() => {
    if (!visible) {
      setSendingRoomId("");
      setSentRoomIds(new Set());
      setSendError("");
      setQuery("");
      return;
    }

    let alive = true;
    setLoadingRooms(true);
    setLoadingDms(true);
    setRoomsError("");
    setDmsError("");
    setSendError("");

    void loadShareToChatRooms()
      .then((items) => {
        if (!alive) return;
        setRooms(items);
        if (!items.length) setRoomsError("No church or ministry chats available.");
      })
      .catch((e) => {
        if (!alive) return;
        setRoomsError(String((e as any)?.message || e || "Could not load chats"));
        setRooms([]);
      })
      .finally(() => {
        if (alive) setLoadingRooms(false);
      });

    void loadShareToDirectThreads()
      .then((items) => {
        if (alive) setDms(items);
      })
      .catch((e) => {
        if (!alive) return;
        setDmsError(String((e as any)?.message || e || "Could not load conversations"));
        setDms([]);
      })
      .finally(() => {
        if (alive) setLoadingDms(false);
      });

    return () => {
      alive = false;
    };
  }, [visible]);

  const handleSelectRoom = useCallback(
    async (room: ShareToChatRoom) => {
      const roomId = String(room.roomId || "").trim();
      if (!payload || sendingRoomId || !roomId || sentRoomIds.has(roomId)) return;
      if (!room.isMember || !room.canAccess) {
        setSendError("You do not have access to this chat room.");
        return;
      }

      console.log("KRISTO_SHARE_TO_CHAT_ROOM_SELECTED", {
        roomId,
        roomKind: room.roomKind,
        postId: payload.postId,
      });

      setSendingRoomId(roomId);
      setSendError("");

      const result = await sendSharedContentToRoom(room, payload, sourceItem, openIn ? { openIn } : undefined);
      setSendingRoomId("");

      if (!result.ok) {
        setSendError(result.error || "Failed to send shared post");
        return;
      }

      setSentRoomIds((prev) => new Set(prev).add(roomId));
      onSent?.(room);
    },
    [payload, sendingRoomId, sentRoomIds, onSent, sourceItem, openIn]
  );

  const cleanQuery = query.trim().toLowerCase();
  const matches = useCallback(
    (room: ShareToChatRoom) => !cleanQuery || `${room.title} ${room.sub}`.toLowerCase().includes(cleanQuery),
    [cleanQuery]
  );
  const visibleDms = useMemo(() => dms.filter(matches), [dms, matches]);
  const visibleRooms = useMemo(() => rooms.filter(matches), [rooms, matches]);

  if (!payload) return null;

  // Church Room posts: their text and first photo are the preview (the title is a generic header).
  const isKristoVertical = String(sourceItem?.verticalFeedType || "") === "kristo";
  const previewText = String((isKristoVertical ? sourceItem?.text : "") || payload.title || "").trim();
  const previewPoster = homeFeedMediaUrl(
    payload.posterUri || (isKristoVertical && Array.isArray(sourceItem?.verticalImages) ? sourceItem.verticalImages[0] : "")
  );
  const anySent = sentRoomIds.size > 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <Text style={styles.title} accessibilityRole="header">
              Share
            </Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color="rgba(255,255,255,0.8)" />
            </Pressable>
          </View>

          <View style={styles.previewRow}>
            {previewPoster ? (
              <Image source={{ uri: previewPoster }} style={styles.previewThumb} resizeMode="cover" />
            ) : (
              <View style={[styles.previewThumb, styles.previewThumbFallback]}>
                <Ionicons
                  name={String(sourceItem?.videoDisplayType || "") === "tiktok" ? "logo-tiktok" : "document-text-outline"}
                  size={20}
                  color="rgba(255,255,255,0.7)"
                />
              </View>
            )}
            <Text style={styles.previewText} numberOfLines={2}>
              {previewText || "Kristo post"}
            </Text>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color="rgba(255,255,255,0.5)" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search friends and chats"
              placeholderTextColor="rgba(255,255,255,0.4)"
              style={styles.searchInput}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Search friends and chats"
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.5)" />
              </Pressable>
            ) : null}
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.sectionHeader}>
              <Ionicons name="chatbubble-ellipses-outline" size={14} color={HOME_FEED_GOLD_SOFT} />
              <Text style={styles.sectionTitle}>Send to</Text>
              <Text style={styles.sectionHint}>Messages</Text>
            </View>

            {loadingDms ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" />
              </View>
            ) : visibleDms.length ? (
              cleanQuery ? (
                visibleDms.map((room) => (
                  <DestinationRow
                    key={room.roomId}
                    room={room}
                    busy={sendingRoomId === room.roomId}
                    sent={sentRoomIds.has(room.roomId)}
                    disabled={Boolean(sendingRoomId)}
                    onPress={() => void handleSelectRoom(room)}
                  />
                ))
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.friendsRow}
                  keyboardShouldPersistTaps="handled"
                >
                  {visibleDms.map((room) => (
                    <FriendTile
                      key={room.roomId}
                      room={room}
                      busy={sendingRoomId === room.roomId}
                      sent={sentRoomIds.has(room.roomId)}
                      disabled={Boolean(sendingRoomId)}
                      onPress={() => void handleSelectRoom(room)}
                    />
                  ))}
                </ScrollView>
              )
            ) : (
              <Text style={styles.emptyText}>
                {dmsError || (cleanQuery ? "No friends match your search." : "No conversations yet. Start one from Messages.")}
              </Text>
            )}

            <View style={[styles.sectionHeader, styles.sectionHeaderSpaced]}>
              <Ionicons name="business-outline" size={14} color={HOME_FEED_GOLD_SOFT} />
              <Text style={styles.sectionTitle}>Church & Ministries</Text>
            </View>

            {loadingRooms ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" />
              </View>
            ) : visibleRooms.length ? (
              visibleRooms.map((room) => (
                <DestinationRow
                  key={room.roomId}
                  room={room}
                  busy={sendingRoomId === room.roomId}
                  sent={sentRoomIds.has(room.roomId)}
                  disabled={Boolean(sendingRoomId)}
                  onPress={() => void handleSelectRoom(room)}
                />
              ))
            ) : (
              <Text style={styles.emptyText}>
                {cleanQuery && rooms.length ? "No church chats match your search." : roomsError || "No church or ministry chats available."}
              </Text>
            )}
          </ScrollView>

          {sendError ? <Text style={styles.errorText}>{sendError}</Text> : null}

          <Pressable
            style={[styles.doneBtn, anySent ? styles.doneBtnActive : null]}
            onPress={onClose}
            accessibilityRole="button"
          >
            <Text style={[styles.doneBtnText, anySent ? styles.doneBtnTextActive : null]}>{anySent ? "Done" : "Cancel"}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
});

function initialsOf(name: string): string {
  const parts = String(name || "").replace(/^@/, "").trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || "?").toUpperCase() + (parts[1]?.[0] || "").toUpperCase();
}

export function Avatar({ room, size }: { room: ShareToChatRoom; size: number }) {
  const uri = homeFeedMediaUrl(room.avatarUri);
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return <Image source={{ uri }} style={[styles.avatar, style]} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[styles.avatar, styles.avatarFallback, style]}>
      <Text style={[styles.avatarInitials, { fontSize: Math.round(size * 0.34) }]}>{initialsOf(room.title)}</Text>
    </View>
  );
}

function SentBadge({ busy, sent }: { busy: boolean; sent: boolean }) {
  if (busy) return <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" />;
  if (sent) {
    return (
      <View style={styles.sentPill}>
        <Ionicons name="checkmark" size={13} color="#0B0F17" />
        <Text style={styles.sentPillText}>Sent</Text>
      </View>
    );
  }
  return (
    <View style={styles.sendPill}>
      <Text style={styles.sendPillText}>Send</Text>
    </View>
  );
}

function FriendTile({
  room,
  busy,
  sent,
  disabled,
  onPress,
}: {
  room: ShareToChatRoom;
  busy: boolean;
  sent: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.friendTile, pressed && !sent ? { opacity: 0.8 } : null]}
      disabled={disabled || sent}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sent ? `Sent to ${room.title}` : `Send to ${room.title}`}
    >
      <View>
        <Avatar room={room} size={58} />
        {busy || sent ? (
          <View style={styles.friendOverlay}>
            {busy ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Ionicons name="checkmark-circle" size={26} color={HOME_FEED_GOLD_SOFT} />
            )}
          </View>
        ) : null}
      </View>
      <Text style={styles.friendName} numberOfLines={1}>
        {sent ? "Sent" : room.title}
      </Text>
    </Pressable>
  );
}

export function DestinationRow({
  room,
  busy,
  sent,
  disabled,
  onPress,
}: {
  room: ShareToChatRoom;
  busy: boolean;
  sent: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.roomRow, pressed && !sent ? { opacity: 0.85 } : null]}
      disabled={disabled || sent}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sent ? `Sent to ${room.title}` : `Send to ${room.title}`}
    >
      {room.kind === "direct" ? (
        <Avatar room={room} size={40} />
      ) : (
        <View style={styles.roomIconWrap}>
          <Ionicons
            name={room.kind === "church" ? "business-outline" : "people-outline"}
            size={18}
            color={HOME_FEED_GOLD_SOFT}
          />
        </View>
      )}
      <View style={styles.roomTextCol}>
        <Text style={styles.roomTitle} numberOfLines={1}>
          {room.title}
        </Text>
        {room.sub ? (
          <Text style={styles.roomSub} numberOfLines={1}>
            {room.sub}
          </Text>
        ) : null}
      </View>
      <SentBadge busy={busy} sent={sent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: "#0B0F17",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    maxHeight: "86%",
  },
  handle: {
    alignSelf: "center",
    width: 44,
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.18)",
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "900",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.045)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
    marginBottom: 12,
  },
  previewThumb: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: "#111827",
  },
  previewThumbFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  previewText: {
    flex: 1,
    color: "rgba(255,255,255,0.86)",
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.07)",
    marginBottom: 6,
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 15,
    paddingVertical: 0,
  },
  body: {
    maxHeight: 420,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    marginBottom: 8,
  },
  sectionHeaderSpaced: {
    marginTop: 18,
  },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  sectionHint: {
    color: HOME_FEED_MUTED,
    fontSize: 12,
    marginLeft: 2,
  },
  friendsRow: {
    gap: 14,
    paddingVertical: 4,
    paddingRight: 8,
  },
  friendTile: {
    width: 68,
    alignItems: "center",
    gap: 6,
  },
  friendOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  friendName: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
    maxWidth: 68,
  },
  avatar: {
    backgroundColor: "#1C2333",
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(217,179,95,0.16)",
    borderWidth: 1,
    borderColor: "rgba(217,179,95,0.32)",
  },
  avatarInitials: {
    color: HOME_FEED_GOLD_SOFT,
    fontWeight: "800",
  },
  loadingRow: {
    paddingVertical: 16,
    alignItems: "center",
  },
  emptyText: {
    color: HOME_FEED_MUTED,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 8,
  },
  roomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.08)",
  },
  roomIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(217,179,95,0.12)",
  },
  roomTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  roomTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  roomSub: {
    color: HOME_FEED_MUTED,
    fontSize: 12,
    lineHeight: 16,
  },
  sendPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(217,179,95,0.16)",
    borderWidth: 1,
    borderColor: "rgba(217,179,95,0.36)",
  },
  sendPillText: {
    color: HOME_FEED_GOLD_SOFT,
    fontSize: 13,
    fontWeight: "800",
  },
  sentPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: HOME_FEED_GOLD_SOFT,
  },
  sentPillText: {
    color: "#0B0F17",
    fontSize: 13,
    fontWeight: "800",
  },
  errorText: {
    color: "#FF8FA3",
    fontSize: 13,
    lineHeight: 18,
    paddingTop: 8,
  },
  doneBtn: {
    alignItems: "center",
    justifyContent: "center",
    height: 48,
    borderRadius: 14,
    marginTop: 12,
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  doneBtnActive: {
    backgroundColor: HOME_FEED_GOLD_SOFT,
  },
  doneBtnText: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 16,
    fontWeight: "800",
  },
  doneBtnTextActive: {
    color: "#0B0F17",
  },
});
