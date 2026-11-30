import {
  ACTIVITY_COMPACT_THRESHOLD,
  compactActivityLog,
  latestActivityForPath,
  parseActivityLog,
  serializeActivityEntry,
  serializeActivityLog,
  type ActivityAction,
  type ActivityActor,
  type ActivityEntry,
} from "../../core/src/activity.ts";
import type { NodeWorkspaceFileSystem } from "./filesystem.ts";

function now(): string {
  return new Date().toISOString();
}

export async function readActivity(
  fs: NodeWorkspaceFileSystem,
): Promise<ActivityEntry[]> {
  try {
    const content = await fs.readActivityLog();
    return content ? parseActivityLog(content) : [];
  } catch {
    return [];
  }
}

export async function latestActivityForFile(
  fs: NodeWorkspaceFileSystem,
  relativePath: string,
): Promise<ActivityEntry | null> {
  return latestActivityForPath(await readActivity(fs), relativePath);
}

/**
 * Writes one metadata line and compacts when the log grows past the threshold.
 * Activity is an observer: a log failure must never fail the primary write.
 */
export async function recordActivity(
  fs: NodeWorkspaceFileSystem,
  path: string,
  actor: ActivityActor,
  action: ActivityAction,
  mtimeMs?: number,
): Promise<void> {
  const entry: ActivityEntry = {
    v: 1,
    path,
    at: now(),
    actor,
    action,
    ...(mtimeMs !== undefined && Number.isFinite(mtimeMs)
      ? { mtime: Math.trunc(mtimeMs) }
      : {}),
  };
  try {
    await fs.appendActivityLine(serializeActivityEntry(entry), (content) => {
      const entries = parseActivityLog(content);
      if (entries.length <= ACTIVITY_COMPACT_THRESHOLD) return content;
      return serializeActivityLog(compactActivityLog(entries));
    });
  } catch {
    // Keep the save successful even when metadata cannot be written.
  }
}
