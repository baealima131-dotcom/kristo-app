/**
 * Pure rules for the persistent ongoing-call bar (OngoingCallTopBar). Dependency-free for tests.
 */

type OngoingStateLike = {
  call: { callId: string } | null;
  focusedCallId: string;
};

/** The bar shows while a call is connected and its call screen is not the screen in front. */
export function shouldShowOngoingCallBar(state: OngoingStateLike | null | undefined): boolean {
  const callId = String(state?.call?.callId || "");
  return Boolean(callId) && state?.focusedCallId !== callId;
}

/** Where the bar returns: the existing call screen for this call (same params the call screen uses). */
export function ongoingCallReturnHref(call: { callId: string; returnTo?: string }) {
  return {
    pathname: "/(tabs)/more/private-call/[callId]",
    params: call.returnTo ? { callId: call.callId, returnTo: call.returnTo } : { callId: call.callId },
  };
}

/**
 * Singular id for expo-router's `dangerouslySingular`: a stack that already holds the call screen for
 * this call reuses it (no second call screen). Other routes are not affected.
 */
export function ongoingCallSingularId(name: string, params: Record<string, any> | undefined): string | undefined {
  if (!String(name || "").includes("private-call")) return undefined;
  const callId = String(params?.callId || "").trim();
  return callId ? `private-call:${callId}` : undefined;
}
