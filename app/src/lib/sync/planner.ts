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
): PlanItem {
  let action: SyncAction;

  if (local !== null && remote !== null && local === remote) {
    action = base === local ? "none" : "converged";
  } else if (local !== null && remote === null) {
    // Never propagate a missing remote file as a local deletion. A missing
    // upload can be a failed transfer, a rebuilt index or a partial remote
    // restore; the safe response is always to restore the remote copy.
    action = "upload";
  } else if (local === null && remote !== null) {
    // Never propagate a missing local file as a remote deletion. On mobile a
    // file can be missing after an interrupted download or a reinstall; the
    // safe response is always to restore the local copy.
    action = "download";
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
): PlanItem[] {
  const paths = new Set([...local.keys(), ...remote.keys(), ...base.keys()]);
  return [...paths]
    .sort((left, right) => left.localeCompare(right, "en"))
    .map((path) => decide(path, local.get(path) ?? null, remote.get(path) ?? null, base.get(path) ?? null));
}

export type { PlanItem, SyncAction } from "./types.ts";

