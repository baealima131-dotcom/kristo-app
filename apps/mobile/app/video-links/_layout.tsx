import React from "react";
import { Stack } from "expo-router";

/**
 * The TikTok-only feed's own small stack (the app's root navigator stays a Slot). An author's Video
 * Account or a Church Overview opened from the feed is pushed on top of it, so the feed — and its
 * TikTok player — stays mounted underneath (paused): Back shows the same post and frame at once, with
 * no new player to load. Only taps from inside the feed use these routes.
 */
export default function TikTokFeedStackLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
