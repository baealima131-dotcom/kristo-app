/**
 * Kristo QR shortcuts (Phase 1, in-app only): the QR payload format and its strict parser.
 *
 * A QR carries only a PUBLIC identifier that people already share by hand — a Church ID or a
 * Kristo ID — inside a versioned HTTPS address:
 *   https://kristo-app.vercel.app/qr/v1/c/<ChurchID>
 *   https://kristo-app.vercel.app/qr/v1/u/<KristoID>
 * Never a password, session token, email, phone or any other secret.
 *
 * The scanner never opens what it reads: only this exact host / path / version / type / ID
 * pattern is accepted, anything else is rejected, and the ID is then checked by the backend
 * before the app navigates anywhere.
 */

export const KRISTO_QR_HOST = "kristo-app.vercel.app";
export const KRISTO_QR_VERSION = 1;
/** A real Kristo QR is short; anything longer is rejected before parsing. */
export const KRISTO_QR_MAX_LENGTH = 120;

export type KristoQrKind = "church" | "user";

const TYPE_CODE: Record<KristoQrKind, string> = { church: "c", user: "u" };

/** Church ID like CH7-2C0ADB; Kristo ID like KR7-58644CB. */
const ID_PATTERN: Record<KristoQrKind, RegExp> = {
  church: /^CH\d-[A-Z0-9]{4,12}$/,
  user: /^KR\d-[A-Z0-9]{4,12}$/,
};

export function normalizeKristoQrId(kind: KristoQrKind, raw: unknown): string | null {
  const id = String(raw ?? "").trim().toUpperCase();
  return ID_PATTERN[kind].test(id) ? id : null;
}

/** The QR text for a church / user, or null when the ID is not a valid public ID. */
export function buildKristoQrUrl(kind: KristoQrKind, rawId: unknown): string | null {
  const id = normalizeKristoQrId(kind, rawId);
  if (!id) return null;
  return `https://${KRISTO_QR_HOST}/qr/v${KRISTO_QR_VERSION}/${TYPE_CODE[kind]}/${id}`;
}

export type KristoQrParseResult =
  | { ok: true; kind: KristoQrKind; id: string; version: number }
  | { ok: false; reason: "not_kristo" | "unsupported_version" | "invalid_id" };

const QR_SHAPE = /^https:\/\/kristo-app\.vercel\.app\/qr\/v(\d{1,3})\/([cu])\/([A-Za-z0-9-]{1,40})\/?$/;

/** Strictly parse scanned text. Only the exact Kristo format passes. */
export function parseKristoQr(raw: unknown): KristoQrParseResult {
  if (typeof raw !== "string") return { ok: false, reason: "not_kristo" };
  const value = raw.trim();
  if (!value || value.length > KRISTO_QR_MAX_LENGTH) return { ok: false, reason: "not_kristo" };
  const match = value.match(QR_SHAPE);
  if (!match) return { ok: false, reason: "not_kristo" };
  const version = Number(match[1]);
  if (version !== KRISTO_QR_VERSION) return { ok: false, reason: "unsupported_version" };
  const kind: KristoQrKind = match[2] === "c" ? "church" : "user";
  const id = normalizeKristoQrId(kind, match[3]);
  if (!id) return { ok: false, reason: "invalid_id" };
  return { ok: true, kind, id, version };
}

/** What the viewer is told when a scan cannot be used (never echoes the scanned text). */
export function kristoQrScanError(result: KristoQrParseResult, expected: KristoQrKind): string | null {
  if (!result.ok) {
    if (result.reason === "unsupported_version") {
      return "This Kristo QR needs a newer version of Kristo App.";
    }
    return expected === "church" ? "This is not a Kristo church QR." : "This is not a Kristo user QR.";
  }
  if (result.kind !== expected) {
    return expected === "church"
      ? "This is a Kristo user QR. Use Scan User QR (long-press Me) for people."
      : "This is a Kristo church QR. Use Scan Church QR (long-press Church) for churches.";
  }
  return null;
}
