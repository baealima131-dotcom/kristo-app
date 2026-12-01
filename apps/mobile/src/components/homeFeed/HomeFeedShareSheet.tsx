import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  copyHomeFeedPostShareLink,
  shareHomeFeedPostExternally,
  type HomeFeedSharePayload,
  type SharedContentOptions,
} from "@/src/lib/homeFeedShare";
import {
  loadShareToChatRooms,
  loadShareToDirectThreads,
  sendSharedContentToRoom,
  type ShareToChatRoom,
} from "@/src/lib/homeFeedShareToChat";
import { Avatar, DestinationRow } from "./ShareToChatSheet";
import { HOME_FEED_GOLD_SOFT, HOME_FEED_MUTED } from "./theme";

type Props = {
  visible: boolean;
  payload: HomeFeedSharePayload | null;
  /** The post being shared (keeps its type, TikTok / Testimony / Announcement, in the message). */
  sourceItem?: any;
  /** Shared from the vertical feed: the message opens that feed on this exact post. */
  openIn?: SharedContentOptions["openIn"];
  onClose: () => void;
  /** Older entry to the separate chat sheet; no longer needed (everything is in this sheet). */
  onOpenShareToChat?: () => void;
};

type View_ = "main" | "messages" | "ministries";

const NAVY = "#0A0F1C";
const GOLD_RING = "rgba(217,179,95,0.38)";

/**
 * One short share sheet:
 *  - Send to: recent direct-message friends right away (first name), "More" opens search / full list.
 *    Sending reuses that friend's existing dm: room (no new room, no duplicate chat).
 *  - Destinations: Church (Church Live Control), Ministries (list), Outside Kristo, Copy link.
 * More and Ministries open inside the same sheet. No technical URLs are shown.
 */
export const HomeFeedShareSheet = memo(function HomeFeedShareSheet({
  visible,
  payload,
  sourceItem,
  openIn,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>("main");
  const [dms, setDms] = useState<ShareToChatRoom[]>([]);
  const [rooms, setRooms] = useState<ShareToChatRoom[]>([]);
  const [loadingDms, setLoadingDms] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [sendingRoomId, setSendingRoomId] = useState("");
  const [sentRoomIds, setSentRoomIds] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    console.log("KRISTO_SHARE_SHEET_VISIBLE", {
      visible,
      postId: payload?.postId || "",
      openIn: openIn || "home",
    });
  }, [visible, payload?.postId, openIn]);

  useEffect(() => {
    if (!visible) {
      setView("main");
      setSendingRoomId("");
      setSentRoomIds(new Set());
      setCopied(false);
      setError("");
      setQuery("");
      return;
    }
    let alive = true;
    setLoadingDms(true);
    setLoadingRooms(true);
    void loadShareToDirectThreads()
      .then((items) => alive && setDms(items))
      .catch(() => alive && setDms([]))
      .finally(() => alive && setLoadingDms(false));
    void loadShareToChatRooms()
      .then((items) => alive && setRooms(items))
      .catch(() => alive && setRooms([]))
      .finally(() => alive && setLoadingRooms(false));
    return () => {
      alive = false;
    };
  }, [visible]);

  const churchRoom = useMemo(() => rooms.find((room) => room.kind === "church") || null, [rooms]);
  const ministryRooms = useMemo(() => rooms.filter((room) => room.kind === "ministry"), [rooms]);

  const send = useCallback(
    async (room: ShareToChatRoom) => {
      const roomId = String(room.roomId || "").trim();
      if (!payload || sendingRoomId || !roomId || sentRoomIds.has(roomId)) return;
      if (!room.isMember || !room.canAccess) {
        setError("You do not have access to this chat.");
        return;
      }
      console.log("KRISTO_SHARE_TO_CHAT_ROOM_SELECTED", { roomId, roomKind: room.roomKind, postId: payload.postId });
      setSendingRoomId(roomId);
      setError("");
      const result = await sendSharedContentToRoom(room, payload, sourceItem, openIn ? { openIn } : undefined);
      setSendingRoomId("");
      if (!result.ok) {
        setError(result.error || "Could not send. Try again.");
        return;
      }
      setSentRoomIds((prev) => new Set(prev).add(roomId));
    },
    [payload, sendingRoomId, sentRoomIds, sourceItem, openIn]
  );

  const handleExternalShare = useCallback(async () => {
    if (!payload) return;
    onClose();
    try {
      await new Promise((resolve) => setTimeout(resolve, 450));
      await shareHomeFeedPostExternally(payload);
    } catch {
      // User dismissed the system share sheet.
    }
  }, [payload, onClose]);

  const handleCopyLink = useCallback(async () => {
    if (!payload) return;
    try {
      setCopied(await copyHomeFeedPostShareLink(payload));
    } catch {
      setError("Could not copy the link.");
    }
  }, [payload]);

  const cleanQuery = query.trim().toLowerCase();
  const filteredDms = useMemo(
    () => dms.filter((room) => !cleanQuery || `${room.title} ${room.sub}`.toLowerCase().includes(cleanQuery)),
    [dms, cleanQuery]
  );

  if (!payload) return null;

  const isKristoVertical = String(sourceItem?.verticalFeedType || "") === "kristo";
  const previewLine = String((isKristoVertical ? sourceItem?.text : "") || payload.title || "").trim();
  const churchSent = churchRoom ? sentRoomIds.has(churchRoom.roomId) : false;
  const churchBusy = churchRoom ? sendingRoomId === churchRoom.roomId : false;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={view === "main" ? onClose : () => setView("main")}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 10 }]} onPress={(e) => e.stopPropagation()}>
          {/* Soft gold light along the top edge (decorative only). */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(217,179,95,0.075)", "rgba(217,179,95,0.02)", "rgba(217,179,95,0)"]}
            locations={[0, 0.45, 1]}
            style={styles.topGlow}
          />
          <View style={styles.handle} />

          {view === "main" ? (
            <>
              <View style={styles.headerRow}>
                <View style={styles.headerText}>
                  <Text style={styles.title} accessibilityRole="header">
                    Share
                  </Text>
                  {previewLine ? (
                    <Text style={styles.preview} numberOfLines={1}>
                      {previewLine}
                    </Text>
                  ) : null}
                </View>
                <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
              </View>

              <Text style={styles.sectionLabel}>Send to</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.friendsRow}
                keyboardShouldPersistTaps="handled"
              >
                <Pressable
                  style={styles.friendTile}
                  onPress={() => setView("messages")}
                  accessibilityRole="button"
                  accessibilityLabel="More friends and search"
                >
                  <View style={[styles.circle, styles.moreCircle, styles.glow]}>
                    <Ionicons name="search" size={20} color={HOME_FEED_GOLD_SOFT} />
                  </View>
                  <Text style={styles.friendName}>More</Text>
                </Pressable>
                {loadingDms ? (
                  <View style={styles.friendsLoading}>
                    <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" />
                  </View>
                ) : (
                  dms.map((room) => {
                    const sent = sentRoomIds.has(room.roomId);
                    const busy = sendingRoomId === room.roomId;
                    return (
                      <Pressable
                        key={room.roomId}
                        style={styles.friendTile}
                        disabled={sent || Boolean(sendingRoomId)}
                        onPress={() => void send(room)}
                        accessibilityRole="button"
                        accessibilityLabel={sent ? `Sent to ${room.title}` : `Send to ${room.title}`}
                      >
                        <View>
                          <Avatar room={room} size={54} />
                          {busy || sent ? (
                            <View style={styles.friendOverlay}>
                              {busy ? (
                                <ActivityIndicator color="#FFFFFF" size="small" />
                              ) : (
                                <Ionicons name="checkmark" size={22} color={HOME_FEED_GOLD_SOFT} />
                              )}
                            </View>
                          ) : null}
                        </View>
                        <Text style={[styles.friendName, sent ? styles.friendSent : null]} numberOfLines={1}>
                          {sent ? "Sent" : firstName(room.title)}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>

              <View style={styles.divider} />

              <View style={styles.destRow}>
                <DestinationButton
                  church
                  icon={churchSent ? "checkmark" : "business-outline"}
                  label={churchSent ? "Sent" : "Church"}
                  busy={churchBusy}
                  disabled={!churchRoom || churchSent || Boolean(sendingRoomId) || loadingRooms}
                  onPress={() => churchRoom && void send(churchRoom)}
                  a11y="Send to Church Live Control"
                />
                <DestinationButton
                  icon="people-outline"
                  label="Ministries"
                  disabled={!ministryRooms.length}
                  onPress={() => setView("ministries")}
                  a11y="Send to a ministry"
                />
                <DestinationButton
                  icon="share-outline"
                  label="Outside"
                  onPress={() => void handleExternalShare()}
                  a11y="Share outside Kristo"
                />
                <DestinationButton
                  icon={copied ? "checkmark" : "link-outline"}
                  label={copied ? "Copied" : "Copy link"}
                  onPress={() => void handleCopyLink()}
                  a11y="Copy link"
                />
              </View>
            </>
          ) : (
            <>
              <View style={styles.headerRow}>
                <Pressable
                  onPress={() => {
                    setView("main");
                    setQuery("");
                  }}
                  hitSlop={10}
                  style={styles.backBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                >
                  <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
                </Pressable>
                <Text style={[styles.title, styles.innerTitle]} accessibilityRole="header">
                  {view === "messages" ? "Send to" : "Ministries"}
                </Text>
                <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
                  <Text style={styles.cancelText}>Done</Text>
                </Pressable>
              </View>

              {view === "messages" ? (
                <View style={styles.searchBox}>
                  <Ionicons name="search" size={15} color="rgba(255,255,255,0.5)" />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search"
                    placeholderTextColor="rgba(255,255,255,0.4)"
                    style={styles.searchInput}
                    autoCorrect={false}
                    autoCapitalize="none"
                    returnKeyType="search"
                    accessibilityLabel="Search friends"
                  />
                </View>
              ) : null}

              <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {(view === "messages" ? filteredDms : ministryRooms).map((room) => (
                  <DestinationRow
                    key={room.roomId}
                    room={room}
                    busy={sendingRoomId === room.roomId}
                    sent={sentRoomIds.has(room.roomId)}
                    disabled={Boolean(sendingRoomId)}
                    onPress={() => void send(room)}
                  />
                ))}
                {view === "messages" && !loadingDms && !filteredDms.length ? (
                  <Text style={styles.emptyText}>{cleanQuery ? "No match" : "No chats yet"}</Text>
                ) : null}
              </ScrollView>
            </>
          )}

          {error ? (
            <Text style={styles.errorText} numberOfLines={2}>
              {error}
            </Text>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
});

function firstName(name: string): string {
  const clean = String(name || "").trim();
  if (clean.includes("@") && !clean.startsWith("@")) return clean.split("@")[0];
  return clean.split(/\s+/)[0] || "Friend";
}

/**
 * Church mark: gold gradient ring, deep warm inner gradient, a soft top highlight and the church
 * glyph in gold — the same circle size as the other destinations.
 */
function ChurchMark({ busy, sent }: { busy: boolean; sent: boolean }) {
  return (
    <View style={[styles.glow, styles.churchGlow]}>
      <LinearGradient
        colors={["#F6E2A0", "#C9A04A", "#8C6A28", "#E9CB7A"]}
        locations={[0, 0.35, 0.7, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={styles.churchRing}
      >
        <LinearGradient
          colors={["#2B2112", "#171109", "#0D0A06"]}
          start={{ x: 0.3, y: 0 }}
          end={{ x: 0.7, y: 1 }}
          style={styles.churchInner}
        >
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(255,236,180,0.20)", "rgba(255,236,180,0)"]}
            style={styles.churchHighlight}
          />
          {busy ? (
            <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" />
          ) : sent ? (
            <Ionicons name="checkmark" size={22} color="#F3D98B" />
          ) : (
            <MaterialCommunityIcons name="church" size={24} color="#F3D98B" />
          )}
        </LinearGradient>
      </LinearGradient>
    </View>
  );
}

function DestinationButton({
  icon,
  label,
  onPress,
  disabled = false,
  busy = false,
  church = false,
  a11y,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  church?: boolean;
  a11y: string;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.destTile, disabled && !busy ? styles.destDisabled : null, pressed ? { opacity: 0.75 } : null]}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
    >
      {church ? (
        <ChurchMark busy={busy} sent={icon === "checkmark"} />
      ) : (
        <View style={[styles.circle, styles.destCircle, disabled && !busy ? styles.noGlow : styles.glow]}>
          {busy ? <ActivityIndicator color={HOME_FEED_GOLD_SOFT} size="small" /> : <Ionicons name={icon} size={20} color={HOME_FEED_GOLD_SOFT} />}
        </View>
      )}
      <Text style={styles.destLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  sheet: {
    backgroundColor: NAVY,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: "rgba(217,179,95,0.24)",
    maxHeight: "72%",
    // Soft warm halo around the sheet.
    shadowColor: "#D9B35F",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 24,
  },
  topGlow: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 96,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.18)",
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
  },
  innerTitle: {
    flex: 1,
  },
  preview: {
    color: HOME_FEED_MUTED,
    fontSize: 12,
    marginTop: 2,
  },
  cancelText: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 14,
    fontWeight: "600",
  },
  sectionLabel: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 10,
  },
  friendsRow: {
    gap: 14,
    paddingRight: 8,
  },
  friendsLoading: {
    height: 54,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  friendTile: {
    width: 60,
    alignItems: "center",
    gap: 6,
  },
  circle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  moreCircle: {
    backgroundColor: "#141824",
    borderWidth: 1,
    borderColor: GOLD_RING,
  },
  friendOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(5,8,16,0.62)",
  },
  friendName: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 12,
    fontWeight: "600",
    maxWidth: 60,
    textAlign: "center",
  },
  friendSent: {
    color: HOME_FEED_GOLD_SOFT,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.08)",
    marginVertical: 16,
  },
  destRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  destTile: {
    width: 72,
    alignItems: "center",
    gap: 6,
  },
  destDisabled: {
    opacity: 0.4,
  },
  /** Subtle gold glow under the icon circles. */
  glow: {
    shadowColor: "#D9B35F",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.32,
    shadowRadius: 9,
    elevation: Platform.OS === "android" ? 5 : 0,
  },
  /** Unavailable destination: no glow (an Android shadow under a faded circle looks broken). */
  noGlow: {
    shadowOpacity: 0,
    elevation: 0,
  },
  churchGlow: {
    width: 50,
    height: 50,
    borderRadius: 25,
    shadowOpacity: 0.45,
    shadowRadius: 12,
  },
  churchRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    padding: 1.5,
  },
  churchInner: {
    flex: 1,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  churchHighlight: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 22,
  },
  destCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    // Solid fill so the glow sits around the circle, not through it.
    backgroundColor: "#16140F",
    borderWidth: 1,
    borderColor: GOLD_RING,
  },
  destLabel: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 12,
    fontWeight: "600",
  },
  backBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.07)",
    marginBottom: 4,
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    paddingVertical: 0,
  },
  list: {
    maxHeight: 360,
  },
  emptyText: {
    color: HOME_FEED_MUTED,
    fontSize: 13,
    paddingVertical: 12,
    textAlign: "center",
  },
  errorText: {
    color: "#FF8FA3",
    fontSize: 12,
    paddingTop: 8,
  },
});
