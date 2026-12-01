import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

/**
 * Video Playback preferences (Settings → Video Playback), kept on this device only.
 * - autoplayVideos: ON by default.
 * - autoplayWithSound: null until the user answers the first-time question in the TikTok feed
 *   ("Allow videos to autoplay with sound?"); then true (Allow) / false (Not Now).
 * This is an app-level choice, not a system permission (no microphone involved).
 */

export type VideoPlaybackPrefs = {
  autoplayVideos: boolean;
  autoplayWithSound: boolean | null;
};

const KEY = "kristo.videoPlaybackPrefs.v1";
const DEFAULTS: VideoPlaybackPrefs = { autoplayVideos: true, autoplayWithSound: null };

let current: VideoPlaybackPrefs = { ...DEFAULTS };
let loaded = false;
let loading: Promise<VideoPlaybackPrefs> | null = null;
const listeners = new Set<(prefs: VideoPlaybackPrefs) => void>();

function normalize(raw: any): VideoPlaybackPrefs {
  return {
    autoplayVideos: typeof raw?.autoplayVideos === "boolean" ? raw.autoplayVideos : DEFAULTS.autoplayVideos,
    autoplayWithSound: typeof raw?.autoplayWithSound === "boolean" ? raw.autoplayWithSound : null,
  };
}

export function peekVideoPlaybackPrefs(): VideoPlaybackPrefs | null {
  return loaded ? current : null;
}

export function loadVideoPlaybackPrefs(): Promise<VideoPlaybackPrefs> {
  if (loaded) return Promise.resolve(current);
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then((text) => normalize(text ? JSON.parse(text) : null))
      .catch(() => ({ ...DEFAULTS }))
      .then((prefs) => {
        current = prefs;
        loaded = true;
        listeners.forEach((listener) => listener(current));
        return current;
      });
  }
  return loading;
}

export async function setVideoPlaybackPrefs(patch: Partial<VideoPlaybackPrefs>): Promise<VideoPlaybackPrefs> {
  await loadVideoPlaybackPrefs();
  current = normalize({ ...current, ...patch });
  listeners.forEach((listener) => listener(current));
  await AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
  return current;
}

/** Current preferences (null until read from storage) and live updates. */
export function useVideoPlaybackPrefs(): VideoPlaybackPrefs | null {
  const [prefs, setPrefs] = useState<VideoPlaybackPrefs | null>(peekVideoPlaybackPrefs);
  useEffect(() => {
    listeners.add(setPrefs);
    void loadVideoPlaybackPrefs().then(setPrefs);
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);
  return prefs;
}
