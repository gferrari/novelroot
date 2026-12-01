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
    // The remote copy disappeared. Propagate the deletion only if the local
    // file is untouched; otherwise keep the local text and restore the remote.
    action = base === null || base !== local ? "upload" : "deleteLocal";
  } else if (local === null && remote !== null) {
    // The local copy disappeared. Propagate the deletion only if the remote
    // copy is untouched; otherwise restore the local file from the remote.
    action = base === null || base !== remote ? "download" : "deleteRemote";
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

