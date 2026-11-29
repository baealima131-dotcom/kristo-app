/**
 * Pages that host the platforms' official players inside Watch's WebView, driven only through
 * each platform's public player API (no reaching into the player's iframe):
 * - YouTube: IFrame Player API (playVideo, seekTo, onStateChange).
 * - Facebook: Embedded Video Player API of the Facebook JS SDK (play, seek, unmute, events).
 * - TikTok: Embed Player v1 (https://www.tiktok.com/player/v1/{id}) and its postMessage API.
 * Each page posts small JSON messages to the app: {type: "playing" | "ended" | "error"}.
 * window.kristoReplay() restarts the video from the beginning (used by Watch's end cover);
 * window.kristoPause() pauses it (TikTok: app in the background / Watch not in front).
 */

/** Sent to YouTube as the embedding client's identity (YouTube requires one for app WebViews). */
export const YOUTUBE_CLIENT_ORIGIN = "https://com.princefariji.kristoapp.free";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** YT.PlayerState values sent by onStateChange. */
const YOUTUBE_ENDED = 0;
const YOUTUBE_PLAYING = 1;
const YOUTUBE_PAUSED = 2;

/**
 * "blocked" (TikTok only): autoplay was refused; the player waits for a tap on its play button.
 * "paused" / "muted" (TikTok engine-only page): so Kristo's own overlay can show play / sound state.
 */
export type ExternalPlayerMessage = {
  type: "playing" | "ended" | "error" | "blocked" | "paused" | "muted" | "pos";
  code?: number;
  value?: boolean;
  /** "pos" (TikTok engine page): the playback position in seconds. */
  position?: number;
  /** Standby-capable TikTok page only: whether the page is a prepared (muted, paused) neighbour. */
  standby?: boolean;
};

/** The YouTube video id of a public YouTube link, or null. */
export function youtubeVideoIdFromUrl(raw: unknown): string | null {
  try {
    const parsed = new URL(String(raw || "").trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host)) return null;
    const videoId = host === "youtu.be"
      ? parsed.pathname.split("/").filter(Boolean)[0] || ""
      : parsed.pathname === "/watch"
        ? parsed.searchParams.get("v") || ""
        : parsed.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:\/|$)/)?.[1] || "";
    return YOUTUBE_ID.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

const POST_MESSAGE_JS =
  "function post(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}}";

const PAGE_HEAD =
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
  "<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}" +
  "#player{position:absolute;top:0;left:0;width:100%;height:100%}" +
  ".wrap{position:absolute;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center}" +
  "</style></head>";

/**
 * YouTube IFrame Player API page: starts playing on load, reports playing/ended/error.
 * YouTube's own controls are on (controls=1, fs=1, as in 664d7040): they show on a tap, hide while
 * playing, and include YouTube's fullscreen button (the WebView allows fullscreen video, so the
 * system fullscreen keeps the same playback position). Keyboard controls and annotations stay
 * off (disablekb=1, iv_load_policy=3); related videos are limited to the same channel (rel=0).
 * The post cover is the page background behind the player while it loads; when the video ends
 * Watch replaces the player with the cover (never covering the player).
 */
export function buildYouTubePlayerHtml(videoId: string, coverUri?: string): string | null {
  if (!YOUTUBE_ID.test(videoId)) return null;
  const cover = pageBackgroundCover(coverUri);
  const options = {
    host: "https://www.youtube-nocookie.com",
    width: "100%",
    height: "100%",
    videoId,
    playerVars: {
      playsinline: 1,
      autoplay: 1,
      controls: 1,
      disablekb: 1,
      fs: 1,
      iv_load_policy: 3,
      rel: 0,
      origin: YOUTUBE_CLIENT_ORIGIN,
    },
  };
  return (
    PAGE_HEAD +
    // With a cover, the player fades in once it plays (the cover behind it shows until then); it
    // also shows when paused/ended, on an error, or 4 s after it is ready if autoplay is blocked.
    (cover ? "<style>#player{opacity:0;transition:opacity .25s}</style>" : "") +
    "<body" + (cover ? ' style="' + cover + '"' : "") + '><div id="player"></div><script>' +
    POST_MESSAGE_JS +
    "var player;" +
    // Leaving fullscreen: Android's WebView pauses the video while it moves it back into the page.
    // If it was playing when fullscreen closed (the viewer did not pause it), keep it playing.
    // The pause may arrive just before or just after the fullscreenchange event.
    "var ytState=-1,resumeUntil=0,pausedFromPlayingAt=0;" +
    "function onFsChange(){if(document.fullscreenElement||document.webkitFullscreenElement)return;" +
    "if(ytState===" + YOUTUBE_PLAYING + ")resumeUntil=Date.now()+1500;" +
    "else if(ytState===" + YOUTUBE_PAUSED + "&&Date.now()-pausedFromPlayingAt<1500&&player){pausedFromPlayingAt=0;player.playVideo()}}" +
    "document.addEventListener('fullscreenchange',onFsChange);document.addEventListener('webkitfullscreenchange',onFsChange);" +
    "function show(){var p=document.getElementById('player');if(p)p.style.opacity='1'}" +
    "function onYouTubeIframeAPIReady(){var o=" + JSON.stringify(options) + ";" +
    "o.events={" +
    "onReady:function(e){setTimeout(show,4000);e.target.playVideo()}," +
    "onStateChange:function(e){" +
    "if(e.data===" + YOUTUBE_PAUSED + "&&Date.now()<resumeUntil){resumeUntil=0;e.target.playVideo();return}" +
    "if(e.data===" + YOUTUBE_PAUSED + ")pausedFromPlayingAt=ytState===" + YOUTUBE_PLAYING + "?Date.now():0;" +
    "if(e.data!==3)ytState=e.data;" +
    "if(e.data===" + YOUTUBE_PLAYING + "||e.data===" + YOUTUBE_PAUSED + "||e.data===" + YOUTUBE_ENDED + ")show();" +
    "if(e.data===" + YOUTUBE_PLAYING + ")post({type:'playing'});" +
    "if(e.data===" + YOUTUBE_ENDED + ")post({type:'ended'})}," +
    "onError:function(e){show();post({type:'error',code:e.data})}};" +
    "player=new YT.Player('player',o)}" +
    "window.kristoReplay=function(){if(player){player.seekTo(0,true);player.playVideo()}};" +
    '</script><script src="https://www.youtube.com/iframe_api"></script></body></html>'
  );
}

/**
 * The video's cover as the page's own background, behind YouTube's player: it shows while the
 * player loads (instead of a black frame) and never sits on top of the player. https only.
 */
function pageBackgroundCover(raw: unknown): string {
  let url: URL;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:") return "";
  const safe = encodeURI(decodeURI(url.toString())).replace(/[()'"\\]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  return "background:#000 url(&quot;" + safe + "&quot;) center/cover no-repeat";
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Facebook Embedded Video Player (JS SDK) page for a confirmed public Facebook video/Reel link.
 * Starts playing with sound through the player API (play, unmute), reports playing/ended/error.
 * Controls are Facebook's own (hidden while playing, shown on a tap).
 */
export function buildFacebookSdkPlayerHtml(href: string, width: number): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch")) {
    return null;
  }
  const playerWidth = Math.max(220, Math.round(width));
  return (
    PAGE_HEAD +
    '<body><div id="fb-root"></div><div class="wrap">' +
    '<div class="fb-video" data-href="' + escapeAttribute(url.toString()) + '" data-width="' + playerWidth + '"' +
    ' data-autoplay="true" data-allowfullscreen="true" data-show-text="false" data-show-captions="false"></div>' +
    "</div><script>" +
    POST_MESSAGE_JS +
    "var player;" +
    "window.fbAsyncInit=function(){FB.init({xfbml:true,version:'v21.0'});" +
    "FB.Event.subscribe('xfbml.ready',function(msg){if(msg.type!=='video')return;player=msg.instance;" +
    "player.subscribe('startedPlaying',function(){post({type:'playing'})});" +
    "player.subscribe('finishedPlaying',function(){post({type:'ended'})});" +
    "player.subscribe('error',function(){post({type:'error'})});" +
    "try{player.unmute()}catch(e){}try{player.play()}catch(e){}})};" +
    "window.kristoReplay=function(){if(player){try{player.seek(0)}catch(e){}player.play()}};" +
    '</script><script async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>' +
    "</body></html>"
  );
}

/** Parses a message from a player page; anything unexpected is ignored. */
export function parseExternalPlayerMessage(data: unknown): ExternalPlayerMessage | null {
  try {
    const value = JSON.parse(String(data || ""));
    if (value && ["playing", "ended", "error", "blocked", "paused", "muted", "pos"].includes(value.type)) {
      return {
        type: value.type,
        code: Number.isFinite(Number(value.code)) ? Number(value.code) : undefined,
        ...(typeof value.value === "boolean" ? { value: value.value } : {}),
        ...(value.type === "pos" && Number.isFinite(Number(value.value)) ? { position: Math.max(0, Number(value.value)) } : {}),
        ...(typeof value.standby === "boolean" ? { standby: value.standby } : {}),
      };
    }
  } catch {}
  return null;
}

const TIKTOK_VIDEO_ID = /^\d{8,24}$/;

/** The TikTok post id of a public TikTok video link (https://www.tiktok.com/@user/video/{id}), or null. */
export function tiktokVideoIdFromUrl(raw: unknown): string | null {
  try {
    const parsed = new URL(String(raw || "").trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "tiktok.com" && host !== "m.tiktok.com") return null;
    const videoId = parsed.pathname.match(/^\/@[A-Za-z0-9._-]+\/video\/(\d+)(?:\/|$)/)?.[1] || "";
    return TIKTOK_VIDEO_ID.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

/**
 * TikTok Embed Player v1 URL. Documented flags only: TikTok's own controls, caption and sound
 * info; autoplay on (Watch opened the video on purpose); no loop (Watch shows its end cover);
 * rel=0 so TikTok suggests the author's own videos rather than unrelated ones.
 */
export type TikTokPlayerOptions = {
  engineOnly?: boolean;
  /** Engine only: start by itself (Settings → Autoplay Videos). Default true. */
  autoplay?: boolean;
  /** Engine only: try to turn the sound on as soon as it plays (Autoplay With Sound). */
  sound?: boolean;
  /**
   * Engine only (iOS TikTok feed preload): the page can be a prepared neighbour ("standby": muted,
   * paused at 0, never unmuted) and is switched with kristoActivate() / kristoStandby(). Its
   * messages then carry `standby` so the app can re-send a switch that arrived before the page
   * loaded. Unset (Android / Watch): the page behaves exactly as before.
   */
  standbyCapable?: boolean;
  /** With standbyCapable: the page starts as a prepared neighbour. */
  standby?: boolean;
  /**
   * Engine only (TikTok-only feed, back from an author / Church Overview): continue from this second
   * once the player is ready, and stay paused (muted until the viewer resumes) when `startPaused`.
   */
  startAt?: number;
  startPaused?: boolean;
};

export function tiktokEmbedPlayerUrl(videoId: string, options?: TikTokPlayerOptions): string | null {
  if (!TIKTOK_VIDEO_ID.test(videoId)) return null;
  if (options?.engineOnly) {
    const autoplay = options.autoplay === false ? "0" : "1";
    // Video engine only (TikTok-only feed): every TikTok control, caption and sound line off;
    // Kristo App draws its own buttons over the video.
    return (
      "https://www.tiktok.com/player/v1/" +
      videoId +
      "?controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0" +
      "&autoplay=" + autoplay + "&loop=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0"
    );
  }
  return (
    "https://www.tiktok.com/player/v1/" +
    videoId +
    "?controls=1&progress_bar=1&play_button=1&volume_control=1&fullscreen_button=1&timestamp=1" +
    "&autoplay=1&loop=0&music_info=1&description=1&rel=0&native_context_menu=0&closed_caption=1"
  );
}

/** iOS feed preload: after activation, a pause the viewer did not ask for is undone (window, tries). */
export const TIKTOK_ACTIVATE_RECOVERY_MS = 1500;
export const TIKTOK_ACTIVATE_RECOVERY_TRIES = 2;

/** TikTok Embed Player onStateChange values (docs: -1 init, 0 ended, 1 playing, 2 paused, 3 buffering). */
export const TIKTOK_STATE = { init: -1, ended: 0, playing: 1, paused: 2, buffering: 3 } as const;
/** onPlayerError codes that mean the video cannot play here (3002 = autoplay blocked: not an error). */
const TIKTOK_FATAL_ERRORS = [1001, 2001, 3001];

/**
 * TikTok Embed Player page: the player in an iframe, driven only through TikTok's documented
 * postMessage API ({type, value, "x-tiktok-player": true}). Reports playing / ended / error to
 * Watch; kristoPause() and kristoReplay() send "pause" and "seekTo 0 + play".
 * Messages are accepted only from the TikTok player frame.
 */
export function buildTikTokPlayerHtml(videoId: string, options?: TikTokPlayerOptions): string | null {
  const engineOnly = Boolean(options?.engineOnly);
  const src = tiktokEmbedPlayerUrl(videoId, { engineOnly, autoplay: options?.autoplay });
  const wantSound = engineOnly && options?.sound === true;
  const standbyCapable = engineOnly && options?.standbyCapable === true;
  const startStandby = standbyCapable && options?.standby === true;
  const startAt = engineOnly && Number.isFinite(Number(options?.startAt)) ? Math.max(0, Number(options?.startAt)) : 0;
  const startPaused = engineOnly && options?.startPaused === true;
  if (!src) return null;
  return (
    PAGE_HEAD +
    // Engine only: the iframe takes no touches (Kristo's overlay handles tap / swipe).
    (engineOnly ? "<style>#player{pointer-events:none}</style>" : "") +
    '<body><iframe id="player" src="' + escapeAttribute(src) + '"' +
    ' allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen' +
    ' frameborder="0" scrolling="no" style="border:0"></iframe><script>' +
    POST_MESSAGE_JS +
    "var frame=document.getElementById('player'),state=-2,endSent=false,progressed=false,fatal=" + JSON.stringify(TIKTOK_FATAL_ERRORS) + ";" +
    "function ended(){if(endSent)return;endSent=true;state=" + TIKTOK_STATE.ended + ";post({type:'ended'})}" +
    "function send(type,value){if(type==='seekTo')posSeek(value);try{frame.contentWindow.postMessage({type:type,value:value,'x-tiktok-player':true},'*')}catch(e){}}" +
    // Playback position: TikTok's own time where it reports one (onCurrentTime; Android), otherwise
    // measured from playing / paused / seek (the iOS player reports no time). Engine pages post it
    // to the app (~1 s while playing, and at every pause) so the feed can come back to it.
    "var posBase=0,posFrom=0,posRun=false,ctNow=-1,ctAt=0;" +
    "function posNow(){var n=Date.now();if(ctNow>=0&&n-ctAt<2000)return ctNow+(state===" + TIKTOK_STATE.playing + "?(n-ctAt)/1000:0);return posBase+(posRun?(n-posFrom)/1000:0)}" +
    "function posSeek(v){posBase=Number(v)||0;posFrom=Date.now();ctNow=-1}" +
    "function posState(s){var n=Date.now();if(s===" + TIKTOK_STATE.playing + "){if(!posRun){posRun=true;posFrom=n}}else if(posRun){posBase+=(n-posFrom)/1000;posRun=false;" +
    (engineOnly ? "post({type:'pos',value:Math.round(posNow()*10)/10})" : "") + "}}" +
    (engineOnly ? "setInterval(function(){if(state===" + TIKTOK_STATE.playing + ")post({type:'pos',value:Math.round(posNow()*10)/10})},1000);" : "") +
    // Back from an author: continue at the saved second; stay paused (muted) if the viewer had paused.
    "var resumeAt=" + String(startAt) + ",resumePaused=" + (startPaused ? "true" : "false") + ",resumePending=resumeAt>0.5||resumePaused;" +
    "window.kristoPause=function(){send('pause',null)};" +
    // A pause the viewer asked for just before a play ended: the automatic replay rests at the start,
    // paused, instead of playing on (the tap must never turn into a restart).
    "var pauseWantedAt=0;" +
    "window.kristoReplay=function(){if(Date.now()-pauseWantedAt<1500){pauseWantedAt=0;endSent=false;progressed=false;send('seekTo',0);send('pause',null);return}send('seekTo',0);send('play',null)};" +
    // TikTok-only feed, end of the 3-play cycle: rest on the video's first frame, paused (the viewer
    // sees the video, not an empty end cover); the next play starts a new cycle.
    "window.kristoRest=function(){endSent=false;progressed=false;send('seekTo',0);send('pause',null)};" +
    // Sound: wanted (Autoplay With Sound) → ask TikTok to unmute when it reports muted, at most
    // 3 times (if the WebView refuses audio without a gesture it stays muted and says so).
    "var muted=false,userSound=false,wantSound=" + (wantSound ? "true" : "false") + ",soundTries=0;" +
    "function trySound(){if(wantSound&&muted&&soundTries<3){soundTries++;send('unMute',null)}}" +
    // Turning the sound on mid-video can make the player pause: carry on if it was playing.
    "window.kristoSetSound=function(on){var was=state===" + TIKTOK_STATE.playing + ";wantSound=Boolean(on);soundTries=0;" +
    "if(wantSound){trySound();if(was)setTimeout(function(){if(state!==" + TIKTOK_STATE.playing + "&&state!==" + TIKTOK_STATE.ended + ")send('play',null)},600)}" +
    // Sound OFF never mutes a video the viewer turned the sound on for.
    "else if(!muted&&!userSound)send('mute',null)};" +
    "window.kristoPlay=function(){if(state===" + TIKTOK_STATE.ended + ")send('seekTo',0);send('play',null);trySound()};" +
    // Kristo's overlay tap: stopped → play; playing muted → sound on; playing with sound → pause.
    "window.kristoTap=function(){if(state!==" + TIKTOK_STATE.playing + "){window.kristoPlay();return}" +
    "if(muted){userSound=true;send('unMute',null);return}send('pause',null)};" +
    // TikTok-only feed: the tap carries the viewer's intent as seen on screen when tapping (playing or
    // not). Playing → pause only (or sound on if muted), never a seek; not playing → resume from the
    // current position (from 0 only after a real end). TikTok's own state can lag (buffering, an end
    // reached while the tap was on its way), so it no longer decides what a tap means.
    "window.kristoTapAs=function(viewerSawPlaying){if(!viewerSawPlaying){pauseWantedAt=0;window.kristoPlay();return}" +
    "if(muted){userSound=true;send('unMute',null);return}pauseWantedAt=Date.now();send('pause',null)};" +
    (standbyCapable
      ? // Standby (prepared neighbour): never audible. Messages carry the standby state.
        "var standby=" + (startStandby ? "true" : "false") + ",standbyPrimed=false;" +
        // Activation recovery: right after activation, turning the sound on can make TikTok's
        // player pause by itself (seen on iOS). A pause inside this short window that the viewer
        // did not ask for is undone with play (at most twice) and not reported, so no play icon.
        "var recoverUntil=0,recoverTries=0;" +
        "var rawPause=window.kristoPause;window.kristoPause=function(){recoverUntil=0;rawPause()};" +
        "var rawTap=window.kristoTap;window.kristoTap=function(){recoverUntil=0;rawTap()};" +
        "var rawTapAs=window.kristoTapAs;window.kristoTapAs=function(p){recoverUntil=0;rawTapAs(p)};" +
        // A prepared neighbour stays muted + paused: sound / play requests only take effect once active.
        "var rawSetSound=window.kristoSetSound;window.kristoSetSound=function(on){if(standby){wantSound=Boolean(on);soundTries=0;return}rawSetSound(on)};" +
        "var rawPlay=window.kristoPlay;window.kristoPlay=function(){if(!standby)rawPlay()};" +
        "var rawPost=post;post=function(m){m.standby=standby;rawPost(m)};" +
        "var rawTrySound=trySound;trySound=function(){if(!standby)rawTrySound()};" +
        "window.kristoStandby=function(){standby=true;standbyPrimed=true;userSound=false;recoverUntil=0;send('pause',null);send('mute',null)};" +
        // Already active → nothing (a repeated activation must never seek a playing video to 0).
        "window.kristoActivate=function(){if(!standby)return;standby=false;endSent=false;progressed=false;userSound=false;" +
        "soundTries=0;recoverTries=0;recoverUntil=Date.now()+" + TIKTOK_ACTIVATE_RECOVERY_MS + ";" +
        "send('seekTo',0);send('play',null);if(wantSound)trySound();else if(!muted)send('mute',null)};"
      : "") +
    "window.addEventListener('message',function(e){" +

    "if(e.source!==frame.contentWindow)return;" +
    "var d=e.data;if(typeof d==='string'){try{d=JSON.parse(d)}catch(x){return}}" +
    "if(!d||d['x-tiktok-player']!==true)return;" +
    // TikTok may send the payload flat or nested under value; read both.
    "var t=d.type,v=d.value;" +
    (standbyCapable ? "if(t==='onPlayerReady'&&standby){send('mute',null)}" : "") +
    (engineOnly
      ? "if(t==='onPlayerReady'&&resumePending){if(resumeAt>0.5)send('seekTo',resumeAt);if(resumePaused){send('mute',null);send('pause',null)}}"
      : "") +
    "if(t==='onStateChange'){var s=Number(typeof v==='object'&&v?v.state:v);posState(s);" +
    (engineOnly
      ? "if(resumePending&&s===" + TIKTOK_STATE.playing + "){resumePending=false;if(resumeAt>0.5&&posNow()<resumeAt-1.5)send('seekTo',resumeAt);if(resumePaused){soundTries=0;send('pause',null)}}"
      : "") +
    (standbyCapable
      ? // A prepared neighbour that starts playing (autoplay) is stopped at 0, muted.
        "if(standby&&s===" + TIKTOK_STATE.playing + "){send('mute',null);send('pause',null);if(!standbyPrimed){standbyPrimed=true;send('seekTo',0)}}" +
        "if(standby&&s===" + TIKTOK_STATE.ended + "){state=s;return}" +
        "if(!standby&&s===" + TIKTOK_STATE.paused + "&&recoverUntil>Date.now()){" +
        "if(recoverTries<" + TIKTOK_ACTIVATE_RECOVERY_TRIES + "){recoverTries++;state=s;send('play',null);return}recoverUntil=0}"
      : "") +
    "if(s===" + TIKTOK_STATE.ended + "){ended();return}" +
    "if(s===state)return;state=s;" +
    "if(s===" + TIKTOK_STATE.playing + "){endSent=false;progressed=false;post({type:'playing'});trySound();if(!wantSound&&!userSound&&!muted&&" + (engineOnly ? "true" : "false") + ")send('mute',null)}" +
    "else if(s===" + TIKTOK_STATE.paused + ")post({type:'paused'});return}" +
    "if(t==='onMute'){muted=Boolean(v);post({type:'muted',value:muted});trySound();return}" +
    // Seen on Android: at the end TikTok reports "buffering" with currentTime === duration instead
    // of "ended"; the documented onCurrentTime reaching the end counts as ended.
    "if(t==='onCurrentTime'&&v&&typeof v==='object'){var d=Number(v.duration),c=Number(v.currentTime);if(c>=0){ctNow=c;ctAt=Date.now()}" +
    // Only after the video was seen playing before its end (a reopened video may first report
    // its old end position).
    "if(d>0&&c<d-0.5)progressed=true;else if(d>0&&c>=d-0.3&&progressed)ended();return}" +
    "if(t==='onPlayerError'){var c=Number(v&&typeof v==='object'?v.errorCode:d.errorCode);" +
    "if(fatal.indexOf(c)>=0)post({type:'error',code:c});" +
    // Autoplay blocked: the cover steps aside so TikTok's own play button can be tapped.
    "else if(c===3002)post({type:'blocked',code:c})}" +
    "});" +
    "</script></body></html>"
  );
}
