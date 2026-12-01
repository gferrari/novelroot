import { createEmptyManifest } from "./manifest.ts";
import type { SyncState } from "./types.ts";

export const STATE_SCHEMA = "novelroot.sync.state/1";

export function createState(
  workspaceId: string,
  deviceId: string,
  remote: SyncState["remote"],
): SyncState {
  return {
    schema: STATE_SCHEMA,
    workspaceId,
    deviceId,
    remote,
    lastSyncAt: null,
    lastManifestRev: 0,
    lastManifestSha256: null,
    base: {},
  };
}

export function parseState(raw: string | null, fallback: SyncState): SyncState {
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as Partial<SyncState>;
    if (value.schema !== STATE_SCHEMA || typeof value.workspaceId !== "string") return fallback;
    if (value.workspaceId !== fallback.workspaceId) return fallback;
    return {
      ...fallback,
      lastSyncAt: typeof value.lastSyncAt === "string" ? value.lastSyncAt : null,
      lastManifestRev: typeof value.lastManifestRev === "number" ? value.lastManifestRev : 0,
      lastManifestSha256:
        typeof value.lastManifestSha256 === "string" ? value.lastManifestSha256 : null,
      base:
        value.base && typeof value.base === "object" && !Array.isArray(value.base)
          ? value.base
          : {},
    };
  } catch {
    return fallback;
  }
}

export function serializeState(state: SyncState): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

export function emptyManifestFor(state: SyncState) {
  return createEmptyManifest(state.workspaceId, "");
}
