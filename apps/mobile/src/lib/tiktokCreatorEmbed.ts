/** Pure helpers for TikTok's Creator Profile embed (see components/videoLinks/TikTokCreatorEmbed.tsx). */

/** TikTok usernames: letters, numbers, underscores and periods, up to 24 characters. */
const TIKTOK_HANDLE = /^[A-Za-z0-9._]{2,24}$/;

/** The "@handle" of a TikTok account key "tiktok:@handle", or "" (name-only keys have none). */
export function tiktokHandleFromAccountKey(key: unknown): string {
  const match = String(key || "").trim().match(/^tiktok:@([^:/?#\s]+)$/i);
  const handle = match?.[1] || "";
  return TIKTOK_HANDLE.test(handle) && !/^\.|\.$/.test(handle) ? handle : "";
}

/** How long TikTok gets to draw the profile before the section is hidden. */
export const TIKTOK_CREATOR_EMBED_TIMEOUT_MS = 20000;

export const TIKTOK_CREATOR_EMBED_BASE_URL = "https://kristo-app.vercel.app/video-account/tiktok-embed";

export function buildTikTokCreatorEmbedHtml(handle: string): string | null {
  if (!TIKTOK_HANDLE.test(handle)) return null;
  // handle is [A-Za-z0-9._] only: safe inside the attributes and link below.
  const profileUrl = `https://www.tiktok.com/@${handle}`;
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
    "<style>html,body{margin:0;padding:0;background:transparent}" +
    "blockquote.tiktok-embed{margin:0 auto!important}</style></head><body>" +
    `<blockquote class="tiktok-embed" cite="${profileUrl}" data-unique-id="${handle}"` +
    ' data-embed-type="creator" style="max-width:720px;min-width:288px;" data-embed-from="oembed">' +
    `<section><a target="_blank" href="${profileUrl}?refer=creator_embed">@${handle}</a></section></blockquote>` +
    "<script>" +
    "function h(){try{window.ReactNativeWebView.postMessage(JSON.stringify({type:'height',value:Math.ceil(document.documentElement.scrollHeight)}))}catch(e){}}" +
    "if(window.ResizeObserver)new ResizeObserver(h).observe(document.body);" +
    "var n=0,t=setInterval(function(){h();if(++n>40)clearInterval(t)},500);" +
    // TikTok's embed replaces the blockquote with its iframe. If no iframe appears (embed script
    // or its library failed to load, account private / unavailable), the app hides this section.
    "setTimeout(function(){if(!document.querySelector('iframe')){try{window.ReactNativeWebView.postMessage(JSON.stringify({type:'unavailable'}))}catch(e){}}}," + TIKTOK_CREATOR_EMBED_TIMEOUT_MS + ");" +
    "</script>" +
    '<script async src="https://www.tiktok.com/embed.js"></script></body></html>'
  );
}
