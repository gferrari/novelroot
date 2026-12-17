/** Sync scope and path rules shared by the desktop plugin and the mobile app. */
import { parseFrontMatter } from "../../../../core/src/frontmatter.ts";

/** Files under this folder are edited on both devices, so deletes propagate. */
export const SHARED_PREFIX = "notes/";
/** Generated voice audio, transferred as binary and read-only on the phone. */
export const AUDIO_PREFIX = "audio/";
/** Cast portraits: the only Media the phone gets. */
export const CAST_MEDIA_PREFIX = "media/characters/";

/** True for the generated voice audio, which needs binary file IO. */
export function isAudioPath(path: string): boolean {
  return normalizeRelativePath(path).split("/")[0]?.toLowerCase() === "audio";
}

/** Binary project files (voice audio and cast portraits) need byte IO. */
export function isBinaryPath(path: string): boolean {
  const normalized = normalizeRelativePath(path).toLowerCase();
  return normalized.startsWith(AUDIO_PREFIX) || normalized.startsWith(CAST_MEDIA_PREFIX);
}

/** Paths whose deletions are explicit and may propagate from the desktop. */
export function isSharedPath(path: string): boolean {
  const normalized = normalizeRelativePath(path);
  return (
    normalized.startsWith(SHARED_PREFIX) ||
    normalized.startsWith(AUDIO_PREFIX) ||
    normalized.startsWith(CAST_MEDIA_PREFIX)
  );
}

export const SYNC_META_DIR = "_novelroot_sync";
export const MANIFEST_PATH = `${SYNC_META_DIR}/manifest.json`;
export const LOCAL_META_DIR = ".novelroot";
export const LOCAL_SYNC_DIR = `${LOCAL_META_DIR}/sync`;
export const LOCAL_CONFLICT_DIR = `${LOCAL_META_DIR}/conflicts`;

const EXCLUDED_DIRS = new Set([
  ".novelroot",
  ".novelmark",
  ".git",
  "node_modules",
  "media",
  "_archivo",
  "source",
  SYNC_META_DIR,
]);

const EXCLUDED_FILES = new Set([".htaccess"]);

/** Shown when the configured FTP base folder cannot be entered. */
export const BASE_FOLDER_MISSING_MESSAGE =
  "La carpeta base no existe en el servidor. Revisá la ruta.";

export type FtpRootTarget =
  | { kind: "home" }
  | { kind: "relative"; path: string }
  | { kind: "absolute"; path: string };

/**
 * Resolves a configured FTP root the same way the native store does: after
 * login the session stands in the account home, so a path without a leading
 * slash (`_novelroot/x`) is relative to that home and a leading slash is
 * absolute from the server root.
 */
export function resolveFtpRoot(root: string): FtpRootTarget {
  const value = root.trim().replace(/\\/g, "/");
  const absolute = value.startsWith("/");
  const segments: string[] = [];
  for (const segment of value.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      const last = segments[segments.length - 1];
      if (last !== undefined && last !== "..") segments.pop();
      else if (!absolute) segments.push("..");
      continue;
    }
    segments.push(segment);
  }
  if (segments.length === 0) return { kind: "home" };
  const path = segments.join("/");
  return absolute ? { kind: "absolute", path: `/${path}` } : { kind: "relative", path };
}

export function normalizeRelativePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "");
}

export function isSyncablePath(path: string): boolean {
  const normalized = normalizeRelativePath(path);
  if (!normalized) return false;
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === ".." || segment === "")) return false;
  // Only cast portraits travel from Media, never the whole library.
  if (segments[0].toLowerCase() === "media") {
    return (
      segments.length === 3 &&
      segments[1].toLowerCase() === "characters" &&
      /\.(png|jpe?g|webp|gif)$/i.test(segments[2])
    );
  }
  if (segments.some((segment) => EXCLUDED_DIRS.has(segment.toLowerCase()))) return false;
  const name = segments[segments.length - 1];
  if (name.startsWith(".")) return false;
  if (EXCLUDED_FILES.has(name) && name !== "novelroot.json") return false;
  if (name === "novelroot.json" || name === "novelmark.json") return segments.length === 1;
  if (/\.(tmp|bak)$/i.test(name) || name.includes(".tmp-") || name.endsWith("~")) return false;
  // audio/ carries only compressed voice audio, never Markdown.
  if (segments[0].toLowerCase() === "audio") return /\.(ogg|opus)$/i.test(name);
  return /\.md$/i.test(name) || name === "novelroot.json" || name === "novelmark.json";
}

/**
 * Resolved reading notes stay local on the desktop: the sync ignores them so
 * the next sync removes any stale remote copy without uploading `done` notes.
 */
export function isResolvedNote(path: string, content: string): boolean {
  const normalized = normalizeRelativePath(path);
  if (!normalized.startsWith(SHARED_PREFIX) || !/\.md$/i.test(normalized)) return false;
  return parseFrontMatter(content).data.status?.trim().toLowerCase() === "done";
}

export function sortPaths(paths: Iterable<string>): string[] {
  return [...paths].sort((left, right) => left.localeCompare(right, "en"));
}

