/**
 * Remembers the last script opened in reading mode, per workspace, so the
 * Guion list can offer "continue reading" instead of making the author
 * remember where they stopped.
 */

export type LastReading = {
  path: string;
  at: number;
};

function storageKey(workspace: string): string {
  return `novelroot.lastReading.v1.${encodeURIComponent(workspace.toLowerCase())}`;
}

export function readLastReading(
  storage: Pick<Storage, "getItem">,
  workspace: string,
): LastReading | null {
  try {
    const raw = storage.getItem(storageKey(workspace));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { path, at } = value as { path?: unknown; at?: unknown };
    if (typeof path !== "string" || !path) return null;
    return { path, at: typeof at === "number" ? at : 0 };
  } catch {
    return null;
  }
}

export function saveLastReading(
  storage: Pick<Storage, "setItem">,
  workspace: string,
  path: string,
): void {
  try {
    storage.setItem(storageKey(workspace), JSON.stringify({ path, at: Date.now() }));
  } catch {
    // A full/blocked localStorage must not block reading.
  }
}

export function clearLastReading(
  storage: Pick<Storage, "removeItem">,
  workspace: string,
): void {
  try {
    storage.removeItem(storageKey(workspace));
  } catch {
    // Ignore unavailable storage.
  }
}
