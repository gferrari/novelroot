import { pathComparisonKey, parseWorkspaceRelativePath } from "./paths.ts";
import { isWorkspaceMetaSegment, WORKSPACE_META_DIR } from "./workspacePaths.ts";

/**
 * System activity metadata lives outside the narrative Markdown. It never
 * changes front-matter, sections or the mtime contract: the file's real mtime
 * remains the source of truth for "when"; this log only explains "who".
 */
export const ACTIVITY_LOG_PATH = `${WORKSPACE_META_DIR}/activity.jsonl`;
export const LEGACY_ACTIVITY_LOG_PATH = ".novelmark/activity.jsonl";
export const ACTIVITY_VERSION = 1;
export const ACTIVITY_COMPACT_THRESHOLD = 2000;

export type ActivityActor = "user" | "agent" | "external";
export type ActivityAction = "save" | "create" | "edit" | "archive" | "external";

export type ActivityEntry = {
  v: 1;
  path: string;
  at: string;
  actor: ActivityActor;
  action: ActivityAction;
  /** Real file mtime in milliseconds, when the writer knows it. */
  mtime?: number;
};

const ACTORS: readonly ActivityActor[] = ["user", "agent", "external"];
const ACTIONS: readonly ActivityAction[] = ["save", "create", "edit", "archive", "external"];
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export function isActivityActor(value: unknown): value is ActivityActor {
  return typeof value === "string" && (ACTORS as readonly string[]).includes(value);
}

export function isActivityAction(value: unknown): value is ActivityAction {
  return typeof value === "string" && (ACTIONS as readonly string[]).includes(value);
}

export function isActivityTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ISO_WITH_ZONE.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

/**
 * Portable workspace-relative path validation. Activity entries may describe
 * assets or configuration, but never the activity log itself.
 */
export function normalizeActivityPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = parseWorkspaceRelativePath(value);
    if (isWorkspaceMetaSegment(parsed.path)) return null;
    return parsed.path;
  } catch {
    return null;
  }
}

export function parseActivityEntry(value: unknown): ActivityEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== ACTIVITY_VERSION) return null;
  const path = normalizeActivityPath(record.path);
  if (!path) return null;
  if (!isActivityTimestamp(record.at)) return null;
  if (!isActivityActor(record.actor)) return null;
  if (!isActivityAction(record.action)) return null;

  const entry: ActivityEntry = {
    v: ACTIVITY_VERSION,
    path,
    at: record.at,
    actor: record.actor,
    action: record.action,
  };
  if (record.mtime !== undefined) {
    if (
      typeof record.mtime !== "number" ||
      !Number.isFinite(record.mtime) ||
      record.mtime < 0
    ) {
      return null;
    }
    entry.mtime = Math.trunc(record.mtime);
  }
  return entry;
}

export function parseActivityLine(line: string): ActivityEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    return parseActivityEntry(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

/** Malformed lines, unknown versions and out-of-workspace paths are ignored. */
export function parseActivityLog(content: string): ActivityEntry[] {
  return content
    .split(/\r?\n/)
    .map(parseActivityLine)
    .filter((entry): entry is ActivityEntry => entry !== null);
}

export function serializeActivityEntry(entry: ActivityEntry): string {
  const normalized = parseActivityEntry(entry);
  if (!normalized) throw new Error("Entrada de actividad inválida.");
  return JSON.stringify(normalized);
}

export function serializeActivityLog(entries: readonly ActivityEntry[]): string {
  return entries.map((entry) => `${serializeActivityEntry(entry)}\n`).join("");
}

/** The last line for a path wins: the log is append-only and chronological. */
export function latestActivityForPath(
  entries: readonly ActivityEntry[],
  path: string,
): ActivityEntry | null {
  const target = pathComparisonKey(path);
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (pathComparisonKey(entries[index].path) === target) return entries[index];
  }
  return null;
}

export function latestActivityByPath(
  entries: readonly ActivityEntry[],
): Map<string, ActivityEntry> {
  const latest = new Map<string, ActivityEntry>();
  for (const entry of entries) latest.set(pathComparisonKey(entry.path), entry);
  return latest;
}

/**
 * One entry per path, keeping the last event for each file. The order of those
 * last events is preserved, so the compacted log still reads chronologically.
 */
export function compactActivityLog(entries: readonly ActivityEntry[]): ActivityEntry[] {
  const latest = latestActivityByPath(entries);
  return entries.filter(
    (entry) => latest.get(pathComparisonKey(entry.path)) === entry,
  );
}
