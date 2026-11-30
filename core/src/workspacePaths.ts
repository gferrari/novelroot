/** Canonical NovelRoot workspace paths. */
export const WORKSPACE_CONFIG_PATH = "novelroot.json";
export const WORKSPACE_META_DIR = ".novelroot";

/** Compatibility paths kept for workspaces created before the NovelRoot rename. */
export const LEGACY_WORKSPACE_CONFIG_PATH = "novelmark.json";
export const LEGACY_WORKSPACE_META_DIR = ".novelmark";

export const WORKSPACE_CONFIG_PATHS = [
  WORKSPACE_CONFIG_PATH,
  LEGACY_WORKSPACE_CONFIG_PATH,
] as const;

export const WORKSPACE_META_DIRS = [
  WORKSPACE_META_DIR,
  LEGACY_WORKSPACE_META_DIR,
] as const;

export function isWorkspaceMetaSegment(value: string): boolean {
  const normalized = value.replace(/\\/g, "/").split("/")[0]?.toLowerCase();
  return WORKSPACE_META_DIRS.some((directory) => directory.toLowerCase() === normalized);
}
