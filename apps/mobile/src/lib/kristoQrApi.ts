import { apiGet } from "@/src/lib/kristoApi";
import { getKristoHeaders } from "@/src/lib/kristoHeaders";
import { fetchChurchPublicProfile } from "@/src/lib/churchProfileApi";
import { normalizeKristoQrId } from "@/src/lib/kristoQr";

/** Kristo QR shortcuts: backend checks that run before the app navigates anywhere. */

export type KristoQrUser = { userId: string; displayName: string; avatarUrl: string; kristoId: string; isSelf: boolean };
export type KristoQrChurch = { churchId: string; name: string };

/** Signed-in lookup by Kristo ID. Unknown and blocked users both come back as null. */
export async function lookupKristoQrUser(rawKristoId: string): Promise<KristoQrUser | null> {
  const kristoId = normalizeKristoQrId("user", rawKristoId);
  if (!kristoId) return null;
  const res: any = await apiGet(
    `/api/users/by-kristo-id?id=${encodeURIComponent(kristoId)}`,
    { headers: getKristoHeaders() },
    { screen: "KristoQrScan", throttleMs: 0, dedupe: false } as any
  ).catch(() => null);
  const row = res?.ok ? res.data : null;
  const userId = String(row?.userId || "").trim();
  if (!userId) return null;
  return {
    userId,
    displayName: String(row?.displayName || "Kristo member"),
    // Only a full URL is passed on (the profile screen loads its own avatar anyway).
    avatarUrl: /^https?:\/\//i.test(String(row?.avatarUrl || "")) ? String(row.avatarUrl) : "",
    kristoId: String(row?.kristoId || kristoId),
    isSelf: row?.isSelf === true,
  };
}

/** The church behind a Church ID, only when the backend knows exactly that church. */
export async function lookupKristoQrChurch(rawChurchId: string): Promise<KristoQrChurch | null> {
  const churchId = normalizeKristoQrId("church", rawChurchId);
  if (!churchId) return null;
  const profile: any = await fetchChurchPublicProfile(churchId).catch(() => null);
  const foundId = String(profile?.id || profile?.churchId || "").trim().toUpperCase();
  if (!foundId || foundId !== churchId) return null;
  return { churchId, name: String(profile?.name || profile?.churchName || "").trim() };
}
