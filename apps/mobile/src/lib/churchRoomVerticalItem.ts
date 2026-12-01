/**
 * My Church Room posts (Testimony / Announcement of the viewer's own church) inside the full-screen
 * vertical feed, mixed with TikTok posts. The server marks them (verticalFeedType "kristo"); they
 * are shown by Kristo's own page (photo or text), never by TikTok's player.
 */

export type ChurchRoomVerticalKind = "testimony" | "announcement";

export function isChurchRoomVerticalItem(item: unknown): boolean {
  return String((item as any)?.verticalFeedType || "") === "kristo";
}

export function churchRoomVerticalKindOf(item: unknown): ChurchRoomVerticalKind {
  return String((item as any)?.churchRoomKind || "") === "announcement" ? "announcement" : "testimony";
}

/** Photo page when the post has photos, else the full-screen text card. */
export function churchRoomVerticalLayout(images: ReadonlyArray<string>): "photo" | "text" {
  return images.length > 0 ? "photo" : "text";
}

/**
 * Kristo pages: Kristo's own standalone glass action buttons, top to bottom (no purple TikTok review
 * panel — that one exists only to cover TikTok's native buttons on TikTok pages).
 */
export const CHURCH_ROOM_ACTIONS = ["like", "comment", "share", "save", "report"] as const;

/** Accent per kind: Testimony blue, Announcement gold. */
export const CHURCH_ROOM_ACCENT: Record<ChurchRoomVerticalKind, { color: string; label: string; icon: string }> = {
  testimony: { color: "#3DA9FF", label: "TESTIMONY", icon: "sparkles" },
  announcement: { color: "#E7C462", label: "ANNOUNCEMENT", icon: "megaphone" },
};
