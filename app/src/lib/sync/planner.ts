import { isSharedPath } from "./paths.ts";
import type { PlanItem, SyncAction } from "./types.ts";

/**
 * Pure decision table from docs/05-sincronizacion.md §7.1.
 *
 * L = local hash, R = remote hash, B = last synced hash (base).
 * `null` means the file is absent on that side.
 */
export function decide(
  path: string,
  local: string | null,
  remote: string | null,
  base: string | null,
  /** Tombstoned hash from the manifest: this file was deleted on purpose. */
  tombstone: string | null = null,
  /** A recent local archive proves the active local copy was removed on purpose. */
  archivedLocally = false,
): PlanItem {
  let action: SyncAction;

  if (local !== null && remote !== null && local === remote) {
    action = base === local ? "none" : "converged";
  } else if (local !== null && remote === null) {
    if (tombstone !== null) {
      // An explicit deletion exists. Remove only an untouched copy; an
      // edited copy is preserved by uploading it again (deletion vs edit).
      action = local === tombstone ? "deleteLocal" : "upload";
    } else {
      // No tombstone: the remote file may just be missing (failed transfer,
      // rebuilt index). Restore it instead of deleting the local copy.
      action = "upload";
    }
  } else if (local === null && remote !== null) {
    const shared = isSharedPath(path);
    if ((shared || archivedLocally) && base !== null && remote === base) {
      // A shared file deleted locally (a note) or an explicitly archived
      // desktop-owned scene/script propagates to the server; its tombstone
      // then removes it everywhere. Only an untouched remote copy is removed.
      action = "deleteRemote";
    } else {
      // Unknown pair, desktop-owned file or a remote edit after the local
      // delete: restore locally, never delete the remote on a hunch.
      action = "download";
    }
  } else if (local !== null && remote !== null && local !== remote) {
    if (base === null) action = "conflict";
    else if (local === base) action = "download";
    else if (remote === base) action = "upload";
    else action = "conflict";
  } else {
    action = "none";
  }

  return { path, action, local, remote, base };
}

export function planActions(
  local: ReadonlyMap<string, string>,
  remote: ReadonlyMap<string, string>,
  base: ReadonlyMap<string, string>,
  tombstones: ReadonlyMap<string, string> = new Map(),
  archivedLocally: ReadonlySet<string> = new Set(),
): PlanItem[] {
  const paths = new Set([...local.keys(), ...remote.keys(), ...base.keys()]);
  return [...paths]
    .sort((left, right) => left.localeCompare(right, "en"))
    .map((path) =>
      decide(
        path,
        local.get(path) ?? null,
        remote.get(path) ?? null,
        base.get(path) ?? null,
        tombstones.get(path) ?? null,
        archivedLocally.has(path),
      ),
    );
}

export type { PlanItem, SyncAction } from "./types.ts";

