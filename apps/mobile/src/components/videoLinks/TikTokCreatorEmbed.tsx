import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import {
  buildTikTokCreatorEmbedHtml,
  TIKTOK_CREATOR_EMBED_BASE_URL as EMBED_BASE_URL,
} from "@/src/lib/tiktokCreatorEmbed";

export { tiktokHandleFromAccountKey } from "@/src/lib/tiktokCreatorEmbed";

/**
 * TikTok's official Creator Profile embed (developers.tiktok.com/doc/embed-creator-profiles):
 * the documented oEmbed blockquote (class "tiktok-embed", data-embed-type "creator") rendered by
 * https://www.tiktok.com/embed.js. TikTok decides what it shows (profile, follower / following /
 * like counts, up to ten recent videos; private or underage accounts show as private).
 * No Login Kit, OAuth, API key or user data: only the public embed. Links open outside Kristo.
 */

function openTikTokOutside(raw: unknown) {
  try {
    const url = new URL(String(raw || ""));
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return;
    if (host !== "tiktok.com" && !host.endsWith(".tiktok.com")) return;
    void Linking.openURL(url.toString()).catch(() => {});
  } catch {}
}

const MIN_HEIGHT = 320;
const MAX_HEIGHT = 1400;

export function TikTokCreatorEmbed({ handle, onUnavailable }: { handle: string; onUnavailable?: () => void }) {
  const html = useMemo(() => buildTikTokCreatorEmbedHtml(handle), [handle]);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const [loaded, setLoaded] = useState(false);

  const onMessage = useCallback((event: { nativeEvent: { data: string } }) => {
    try {
      const message = JSON.parse(String(event?.nativeEvent?.data || ""));
      if (message?.type === "unavailable") {
        onUnavailable?.();
        return;
      }
      if (message?.type !== "height") return;
      const next = Math.round(Number(message.value));
      if (!Number.isFinite(next)) return;
      setHeight((current) => {
        const clamped = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, next));
        return Math.abs(clamped - current) > 4 ? clamped : current;
      });
    } catch {}
  }, [onUnavailable]);

  const allowNavigation = useCallback((request: { url: string; isTopFrame?: boolean }) => {
    if (request.url === "about:blank" || request.url.startsWith(EMBED_BASE_URL)) return true;
    // TikTok's embed runs in its own frame.
    if (request.isTopFrame === false) return true;
    openTikTokOutside(request.url);
    return false;
  }, []);

  if (!html) return null;
  return (
    <View style={[s.wrap, { height }]}>
      <WebView
        source={{ html, baseUrl: EMBED_BASE_URL }}
        style={s.webView}
        containerStyle={s.webView}
        originWhitelist={["https://*", "about:blank"]}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction
        onShouldStartLoadWithRequest={allowNavigation}
        onOpenWindow={(event) => openTikTokOutside(event?.nativeEvent?.targetUrl)}
        onMessage={onMessage}
        onLoadEnd={() => setLoaded(true)}
        onError={() => onUnavailable?.()}
        onHttpError={() => onUnavailable?.()}
        accessibilityLabel={`TikTok profile @${handle}`}
      />
      {!loaded ? (
        <View style={s.loading} pointerEvents="none">
          <ActivityIndicator color="#D9B35F" />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { width: "100%", borderRadius: 20, overflow: "hidden", backgroundColor: "#FFFFFF" },
  webView: { flex: 1, backgroundColor: "transparent" },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
});
