import packageJson from "../../package.json";

/** Single visible app version; keep it in sync with package.json. */
export const APP_VERSION = packageJson.version;

/**
 * Where the app looks for updates. The manifest is a small JSON; the exe it
 * points at can live anywhere that sends CORS headers (the app's WebView
 * downloads it with fetch). Override at runtime with
 * `localStorage["novelroot.update.url"]` to test another manifest.
 */
export const UPDATE_MANIFEST_URL = "https://gferrari.dev/novelroot/updates/latest.json";
