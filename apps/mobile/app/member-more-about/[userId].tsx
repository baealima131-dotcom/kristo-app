import { Ionicons } from "@expo/vector-icons";
import {
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import React, {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { apiGet, getApiBase } from "@/src/lib/kristoApi";
import { getKristoHeaders } from "@/src/lib/kristoHeaders";
import { openDirectMessageThread } from "@/src/lib/directMessagesApi";
import { getSessionSync } from "@/src/lib/kristoSession";

const GOLD = "#F4D06F";
const BG = "#07111F";
const CARD = "rgba(255,255,255,0.055)";
const BORDER = "rgba(244,208,111,0.18)";
const MUTED = "rgba(255,255,255,0.58)";

type PublicMemberProfile = {
  userId?: string;
  fullName?: string;
  displayName?: string;
  name?: string;
  avatarUrl?: string;

  churchName?: string;
  role?: string;
  churchRole?: string;
  appRole?: string;

  country?: string;
  city?: string;
  gender?: string;
  age?: number | string;
  dob?: string;
  maritalStatus?: string;
  languages?: string[] | string;

  createdAt?: string | number;
  joinedAt?: string | number;
  memberSince?: string | number;

  profileFact?: string;
  bio?: string;

  churchesJoinedCount?: number;
  churchCount?: number;
  churchHistory?: Array<{
    membershipId?: string;
    kristoUserId?: string;
    churchId?: string;
    churchName?: string;
    role?: string;
    status?: string;
    joinedAt?: string | number;
    leftAt?: string | number;
    exitType?: string;
    exitReasonPublic?: string;
  }>;

  journeyIdentity?: {
    userId?: string;
    kristoId?: string;
  };

  publicVisibility?: {
    showGender?: boolean;
    showAge?: boolean;
    showCountry?: boolean;
    showCity?: boolean;
    showMaritalStatus?: boolean;
    showLanguages?: boolean;
    showProfileFact?: boolean;
    showMemberSince?: boolean;
    showChurchHistory?: boolean;
  };
};

function text(value: unknown) {
  return String(value ?? "").trim();
}

function initials(value: string) {
  const parts = text(value)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  return (
    parts.map((part) => part[0]?.toUpperCase())
      .join("") || "K"
  );
}

function formatDate(value: unknown) {
  if (!value) return "";

  const date = new Date(value as any);

  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString(
    undefined,
    {
      month: "long",
      day: "numeric",
      year: "numeric",
    }
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<
    typeof Ionicons
  >["name"];
  label: string;
  value: string;
}) {
  if (!text(value)) return null;

  return (
    <View style={styles.infoRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={styles.infoSeparator} />
      <LinearGradient
        colors={["rgba(244,208,111,0.18)", "rgba(244,208,111,0.05)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.infoIcon}
      >
        <Ionicons
          name={icon}
          size={18}
          color={GOLD}
        />
      </LinearGradient>

      <View style={styles.infoText}>
        <Text style={styles.infoLabel}>
          {label}
        </Text>

        <Text style={styles.infoValue}>
          {value}
        </Text>
      </View>
    </View>
  );
}

export default function MoreAboutMemberScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{
    userId?: string;
    name?: string;
    avatarUrl?: string;
    source?: string;
  }>();

  // Opened from a scanned Kristo user QR: offer Message (the existing DM thread is reused).
  const fromQr = text(params.source) === "qr";
  const [messageBusy, setMessageBusy] = useState(false);
  const [messageError, setMessageError] = useState("");

  const userId = text(params.userId);
  const routeName =
    text(params.name) || "Member";
  const routeAvatar =
    text(params.avatarUrl);

  const [profile, setProfile] =
    useState<PublicMemberProfile | null>(
      null
    );

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  useEffect(() => {
    let alive = true;

    async function load() {
      if (!userId) {
        setError(
          "This member could not be identified."
        );
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");

        const response: any =
          await apiGet(
            `/api/users/${encodeURIComponent(
              userId
            )}/profile`,
            {
              headers:
                getKristoHeaders(),
            },
            {
              screen:
                "MoreAboutMember",
              throttleMs: 0,
              dedupe: false,
            } as any
          );

        if (!alive) return;

        if (
          !response?.ok ||
          !response?.profile
        ) {
          setError(
            "Public member information is unavailable."
          );
          setProfile(null);
          return;
        }

        setProfile(
          response.profile
        );

        console.log(
          "KRISTO_MORE_ABOUT_HYDRATED",
          {
            targetUserId: userId,
            hasProfile: true,
          }
        );
      } catch (loadError: any) {
        if (!alive) return;

        setError(
          text(loadError?.message) ||
            "Could not load member information."
        );
        setProfile(null);
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      alive = false;
    };
  }, [userId]);

  const name = text(
    profile?.fullName ||
      profile?.displayName ||
      profile?.name ||
      routeName
  );

  const rawAvatar = text(
    profile?.avatarUrl ||
      routeAvatar
  );
  // A stored path like /uploads/... is served by the Kristo API host.
  const avatarUrl = rawAvatar.startsWith("/") ? `${getApiBase()}${rawAvatar}` : rawAvatar;
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const role = text(
    profile?.churchRole ||
      profile?.role ||
      profile?.appRole
  );

  const publicAge = useMemo(() => {
    const directAge = Number(
      profile?.age || 0
    );

    if (
      Number.isFinite(directAge) &&
      directAge > 0
    ) {
      return String(
        Math.floor(directAge)
      );
    }

    const dob = text(profile?.dob);

    if (!dob) return "";

    const birthDate = new Date(
      `${dob}T12:00:00`
    );

    if (
      !Number.isFinite(
        birthDate.getTime()
      )
    ) {
      return "";
    }

    const today = new Date();

    let age =
      today.getFullYear() -
      birthDate.getFullYear();

    const birthdayPassed =
      today.getMonth() >
        birthDate.getMonth() ||
      (
        today.getMonth() ===
          birthDate.getMonth() &&
        today.getDate() >=
          birthDate.getDate()
      );

    if (!birthdayPassed) {
      age -= 1;
    }

    return age >= 0
      ? String(age)
      : "";
  }, [
    profile?.age,
    profile?.dob,
  ]);

  const joinedDate = formatDate(
    profile?.memberSince ||
      profile?.joinedAt ||
      profile?.createdAt
  );

  const languages = useMemo(() => {
    const raw = profile?.languages;

    if (Array.isArray(raw)) {
      return raw
        .map(text)
        .filter(Boolean)
        .join(", ");
    }

    return text(raw);
  }, [profile?.languages]);

  const churchCount = Number(
    profile?.churchesJoinedCount ??
      profile?.churchCount ??
      profile?.churchHistory?.length ??
      0
  );

  const publicRows = [
    text(profile?.gender),
    publicAge,
    text(profile?.maritalStatus),
    text(profile?.country),
    text(profile?.city),
    joinedDate,
    text(profile?.churchName),
    role,
    languages,
  ].filter(Boolean);

  return (
    <View style={styles.screen}>
      <View
        style={[
          styles.header,
          {
            paddingTop:
              insets.top + 6,
          },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
        >
          <Ionicons
            name="chevron-back"
            size={24}
            color="#FFFFFF"
          />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>
            More About
          </Text>

          <Text
            style={styles.headerSubtitle}
            numberOfLines={1}
          >
            Public member information
          </Text>
        </View>

        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom:
              insets.bottom + 32,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={["#13213A", "#0B1628", "#0A1322"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.heroCard}
        >
          <LinearGradient
            colors={["#F8E3A0", "#D9AE48", "#F4D06F"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatarRing}
          >
            <View style={styles.avatarShell}>
              {avatarUrl && !avatarFailed ? (
                <Image
                  source={{
                    uri: avatarUrl,
                  }}
                  style={styles.avatar}
                  onError={() => setAvatarFailed(true)}
                  accessibilityLabel={`${name} profile photo`}
                />
              ) : (
                <LinearGradient
                  colors={["#22345A", "#111C33"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.avatarFallback}
                >
                  <Text style={styles.initials} accessibilityLabel={`${name} initials`}>
                    {initials(name)}
                  </Text>
                </LinearGradient>
              )}
            </View>
          </LinearGradient>

          <Text
            style={styles.name}
            numberOfLines={2}
            accessibilityRole="header"
          >
            {name}
          </Text>

          {role ? (
            <View style={styles.rolePill} accessibilityLabel={`Role: ${role}`}>
              <Ionicons
                name="shield-checkmark"
                size={11}
                color={GOLD}
              />

              <Text style={styles.roleText}>
                {role}
              </Text>
            </View>
          ) : null}

          {text(
            profile?.profileFact ||
              profile?.bio
          ) ? (
            <Text style={styles.fact}>
              {
                text(
                  profile?.profileFact ||
                    profile?.bio
                )
              }
            </Text>
          ) : null}

          {fromQr && userId && userId !== text(getSessionSync()?.userId) ? (
            <Pressable
              style={({ pressed }) => [styles.messageButton, (pressed || messageBusy) && { opacity: 0.7 }]}
              disabled={messageBusy}
              accessibilityRole="button"
              accessibilityLabel={`Message ${name}`}
              onPress={async () => {
                setMessageBusy(true);
                setMessageError("");
                try {
                  // Same room for the same two people: an existing thread opens, none is duplicated.
                  const thread = await openDirectMessageThread({ targetUserId: userId });
                  router.push({
                    pathname: "/(tabs)/profile/messages/[id]",
                    params: {
                      id: thread.roomId,
                      title: thread.title || name,
                      sub: thread.subtitle || "Direct message",
                      avatar: thread.avatarUri || avatarUrl || "",
                      roomKind: "direct",
                      peerUserId: thread.peerUserId || userId,
                      churchId: thread.churchId,
                    },
                  } as any);
                } catch (error: any) {
                  const msg = String(error?.message || error || "Could not open conversation.");
                  setMessageError(/blocked/i.test(msg) ? "Messaging is unavailable for this conversation." : msg);
                } finally {
                  setMessageBusy(false);
                }
              }}
            >
              <LinearGradient
                colors={["#F8E08E", "#E9C25A", "#D8AA43"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.messageButtonFill}
              >
                {messageBusy ? (
                  <ActivityIndicator color="#1A1205" size="small" />
                ) : (
                  <Ionicons name="chatbubble-ellipses" size={19} color="#1A1205" />
                )}
                <Text style={styles.messageButtonText}>Message</Text>
              </LinearGradient>
            </Pressable>
          ) : null}

          {fromQr && messageError ? (
            <View style={styles.messageError} accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle-outline" size={16} color="#FFC9C9" />
              <Text style={styles.messageErrorText}>{messageError}</Text>
            </View>
          ) : null}
        </LinearGradient>

        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator
              color={GOLD}
              size="small"
            />

            <Text style={styles.stateText}>
              Loading public information…
            </Text>
          </View>
        ) : error ? (
          <View style={styles.stateCard}>
            <Ionicons
              name="information-circle-outline"
              size={24}
              color={GOLD}
            />

            <Text style={styles.stateText}>
              {error}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionAccent} />
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  Public information
                </Text>
              </View>

              <View style={styles.card}>
                <View style={styles.cardRows}>
                <InfoRow
                  icon="calendar-outline"
                  label="Kristo member since"
                  value={joinedDate}
                />

                <InfoRow
                  icon="business-outline"
                  label="Current church"
                  value={
                    text(
                      profile?.churchName
                    )
                  }
                />

                <InfoRow
                  icon="shield-outline"
                  label="Role"
                  value={role}
                />

                <InfoRow
                  icon="male-female-outline"
                  label="Gender"
                  value={
                    text(profile?.gender)
                  }
                />

                <InfoRow
                  icon="hourglass-outline"
                  label="Age"
                  value={publicAge}
                />

                <InfoRow
                  icon="heart-outline"
                  label="Marital status"
                  value={
                    text(
                      profile?.maritalStatus
                    )
                  }
                />

                <InfoRow
                  icon="earth-outline"
                  label="Country"
                  value={
                    text(profile?.country)
                  }
                />

                <InfoRow
                  icon="location-outline"
                  label="City"
                  value={
                    text(profile?.city)
                  }
                />

                <InfoRow
                  icon="language-outline"
                  label="Languages"
                  value={languages}
                />

                {publicRows.length === 0 ? (
                  <View
                    style={styles.emptyPublicInfo}
                  >
                    <Ionicons
                      name="lock-closed-outline"
                      size={22}
                      color={MUTED}
                    />

                    <Text
                      style={styles.emptyPublicText}
                    >
                      This member has not shared additional public information.
                    </Text>
                  </View>
                ) : null}
                </View>
              </View>
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionAccent} />
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  Church journey
                </Text>
              </View>

              <View style={styles.card}>
                <View style={styles.cardRows}>
                <InfoRow
                  icon="trail-sign-outline"
                  label="Churches joined"
                  value={
                    churchCount > 0
                      ? String(churchCount)
                      : ""
                  }
                />

                {
                  Array.isArray(
                    profile?.churchHistory
                  ) &&
                  profile.churchHistory.length >
                    0
                    ? profile.churchHistory.map(
                        (item, index) => {
                          const churchName =
                            text(
                              item?.churchName
                            ) ||
                            `Church ${
                              index + 1
                            }`;

                          const joined =
                            formatDate(
                              item?.joinedAt
                            );

                          const left =
                            formatDate(
                              item?.leftAt
                            );

                          const role =
                            text(
                              item?.role
                            ) ||
                            "Member";

                          const status =
                            text(
                              item?.status
                            );

                          const exit =
                            text(
                              item?.exitReasonPublic
                            );

                          const period =
                            joined
                              ? (
                                  left
                                    ? `${joined} – ${left}`
                                    : status === "Active"
                                      ? `${joined} – Present`
                                      : joined
                                )
                              : (
                                  status === "Active"
                                    ? "Present"
                                    : ""
                                );

                          const detail = [
                            role,
                            period,
                            exit,
                          ]
                            .filter(Boolean)
                            .join(" • ");

                          return (
                            <View
                              key={
                                text(
                                  item
                                    ?.membershipId
                                ) ||
                                `${
                                  churchName
                                }-${index}`
                              }
                              style={styles.historyItem}
                            >
                              <View
                                style={styles.historyDot}
                              />

                              <View
                                style={styles.historyText}
                              >
                                <Text
                                  style={styles.historyName}
                                >
                                  {churchName}
                                </Text>

                                {detail ? (
                                  <Text
                                    style={styles.historyDetail}
                                  >
                                    {detail}
                                  </Text>
                                ) : null}
                              </View>
                            </View>
                          );
                        }
                      )
                    : (
                      <View
                        style={styles.emptyPublicInfo}
                      >
                        <Ionicons
                          name="lock-closed-outline"
                          size={22}
                          color={MUTED}
                        />

                        <Text
                          style={styles.emptyPublicText}
                        >
                      {
                        profile
                          ?.publicVisibility
                          ?.showChurchHistory ===
                        true
                          ? "No verified church history is available yet."
                          : "Church history is not publicly shared."
                      }
                    </Text>
                      </View>
                    )
                }
                </View>
              </View>
            </View>

            <View style={styles.privacyNote}>
              <Ionicons
                name="shield-checkmark-outline"
                size={18}
                color={GOLD}
              />

              <Text style={styles.privacyText}>
                Only information released by this member’s public profile is shown here.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  messageButton: {
    marginTop: 20,
    alignSelf: "stretch",
    borderRadius: 18,
    shadowColor: "#E9C25A",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  messageButtonFill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    minHeight: 52,
    borderRadius: 18,
    paddingHorizontal: 22,
  },
  avatarRing: {
    padding: 2.5,
    borderRadius: 56,
  },
  avatarFallback: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
    marginLeft: 4,
  },
  sectionAccent: {
    width: 14,
    height: 2,
    borderRadius: 1,
    backgroundColor: "rgba(244,208,111,0.75)",
  },
  cardRows: {
    // Pulls the first row's top separator out of view (the card clips it).
    marginTop: -1,
    paddingBottom: 2,
  },
  infoSeparator: {
    position: "absolute",
    top: 0,
    left: 70,
    right: 16,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  messageError: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    alignSelf: "stretch",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: "rgba(120,20,30,0.35)",
    borderWidth: 1,
    borderColor: "rgba(255,140,140,0.35)",
  },
  messageErrorText: {
    color: "#FFE1E1",
    fontSize: 13,
    flexShrink: 1,
  },
  messageButtonText: {
    color: "#1A1205",
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  screen: {
    flex: 1,
    backgroundColor: BG,
  },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor:
      "rgba(255,255,255,0.07)",
  },

  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor:
      "rgba(255,255,255,0.06)",
  },

  headerText: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 10,
  },

  headerTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "900",
  },

  headerSubtitle: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 2,
  },

  headerSpacer: {
    width: 42,
  },

  content: {
    paddingHorizontal: 16,
    paddingTop: 18,
  },

  heroCard: {
    alignItems: "center",
    paddingTop: 28,
    paddingBottom: 22,
    paddingHorizontal: 22,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(244,208,111,0.20)",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },

  avatarShell: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 3,
    borderColor: "#0B1628",
    backgroundColor: "#111C33",
  },

  avatar: {
    width: "100%",
    height: "100%",
  },

  initials: {
    color: GOLD,
    fontSize: 34,
    fontWeight: "800",
    letterSpacing: 1.5,
  },

  name: {
    color: "#FFFFFF",
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: 0.2,
    textAlign: "center",
    marginTop: 14,
  },

  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 8,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(244,208,111,0.45)",
    backgroundColor: "rgba(244,208,111,0.08)",
  },

  roleText: {
    color: GOLD,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
  },

  fact: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "500",
    textAlign: "center",
    marginTop: 12,
    paddingHorizontal: 6,
  },

  section: {
    marginTop: 26,
  },

  sectionTitle: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },

  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(255,255,255,0.035)",
    overflow: "hidden",
  },

  infoRow: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },

  infoIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(244,208,111,0.30)",
  },

  infoText: {
    flex: 1,
    minWidth: 0,
    marginLeft: 14,
  },

  infoLabel: {
    color: "rgba(255,255,255,0.50)",
    fontSize: 10.5,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.9,
  },

  infoValue: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
    marginTop: 3,
  },

  stateCard: {
    minHeight: 110,
    marginTop: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: CARD,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    gap: 10,
  },

  stateText: {
    color: MUTED,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "700",
    textAlign: "center",
  },

  emptyPublicInfo: {
    minHeight: 105,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    gap: 9,
  },

  emptyPublicText: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700",
    textAlign: "center",
  },

  historyItem: {
    flexDirection: "row",
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.07)",
  },

  historyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 5,
    backgroundColor: GOLD,
  },

  historyText: {
    flex: 1,
    marginLeft: 12,
  },

  historyName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "900",
  },

  historyDetail: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 17,
    fontWeight: "700",
    marginTop: 4,
  },

  privacyNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    marginTop: 18,
    paddingHorizontal: 5,
  },

  privacyText: {
    flex: 1,
    color:
      "rgba(255,255,255,0.48)",
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
  },
});
