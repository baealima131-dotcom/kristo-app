const { withAndroidManifest } = require("@expo/config-plugins");

/**
 * Private calls on Android keep running in the background through notifee's foreground service
 * (src/lib/push/kristoCallNotifications.ts starts it with FOREGROUND_SERVICE_TYPE_MICROPHONE).
 * Android 14+ only allows that when the manifest declares both:
 * - the permission android.permission.FOREGROUND_SERVICE_MICROPHONE, and
 * - notifee's service (app.notifee.core.ForegroundService) with foregroundServiceType="microphone".
 * EAS builds generate the manifest (android/ is not uploaded), so this plugin adds them; without it
 * the call's foreground service fails to start and a backgrounded call loses its microphone.
 * Android only; iOS is not affected.
 */
const MIC_FGS_PERMISSION = "android.permission.FOREGROUND_SERVICE_MICROPHONE";
const FGS_PERMISSION = "android.permission.FOREGROUND_SERVICE";
const NOTIFEE_SERVICE = "app.notifee.core.ForegroundService";
const TOOLS_NS = "http://schemas.android.com/tools";

/** Pure: adds the permission(s) and the microphone service type to a parsed AndroidManifest. */
function applyCallForegroundService(androidManifest) {
  const manifest = androidManifest.manifest;
  manifest.$ = manifest.$ || {};
  if (!manifest.$["xmlns:tools"]) manifest.$["xmlns:tools"] = TOOLS_NS;

  const permissions = Array.isArray(manifest["uses-permission"]) ? manifest["uses-permission"] : [];
  for (const name of [FGS_PERMISSION, MIC_FGS_PERMISSION]) {
    if (!permissions.some((p) => p?.$?.["android:name"] === name)) {
      permissions.push({ $: { "android:name": name } });
    }
  }
  manifest["uses-permission"] = permissions;

  const application = Array.isArray(manifest.application) && manifest.application[0] ? manifest.application[0] : null;
  if (!application) return androidManifest;
  const services = Array.isArray(application.service) ? application.service : [];
  let service = services.find((s) => s?.$?.["android:name"] === NOTIFEE_SERVICE);
  if (!service) {
    service = { $: { "android:name": NOTIFEE_SERVICE, "android:exported": "false" } };
    services.push(service);
  }
  service.$["android:foregroundServiceType"] = "microphone";
  // notifee's library manifest declares its own type; ours must win when the manifests merge.
  const replace = String(service.$["tools:replace"] || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!replace.includes("android:foregroundServiceType")) replace.push("android:foregroundServiceType");
  service.$["tools:replace"] = replace.join(",");
  application.service = services;
  return androidManifest;
}

function withAndroidCallForegroundService(config) {
  return withAndroidManifest(config, (configMod) => {
    applyCallForegroundService(configMod.modResults);
    return configMod;
  });
}

module.exports = withAndroidCallForegroundService;
module.exports.applyCallForegroundService = applyCallForegroundService;
module.exports.MIC_FGS_PERMISSION = MIC_FGS_PERMISSION;
module.exports.NOTIFEE_SERVICE = NOTIFEE_SERVICE;
