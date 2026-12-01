/** Sync scope and path rules shared by the desktop plugin and the mobile app. */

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
  if (segments.some((segment) => EXCLUDED_DIRS.has(segment.toLowerCase()))) return false;
  const name = segments[segments.length - 1];
  if (name.startsWith(".")) return false;
  if (EXCLUDED_FILES.has(name) && name !== "novelroot.json") return false;
  if (name === "novelroot.json" || name === "novelmark.json") return segments.length === 1;
  if (/\.(tmp|bak)$/i.test(name) || name.includes(".tmp-") || name.endsWith("~")) return false;
  return /\.md$/i.test(name) || name === "novelroot.json" || name === "novelmark.json";
}

export function sortPaths(paths: Iterable<string>): string[] {
  return [...paths].sort((left, right) => left.localeCompare(right, "en"));
}

