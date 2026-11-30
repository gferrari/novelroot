import { invokeCommand } from "./tauriInvoke";
import {
  latestActivityForPath,
  normalizeActivityPath,
  parseActivityLog,
  type ActivityAction,
  type ActivityActor,
  type ActivityEntry,
} from "../../../core/src/activity.ts";
import { normalizePath } from "../../../core/src/paths.ts";
import { enqueueWrite } from "./writeQueue";

let activeWorkspace: string | null = null;

function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function setActivityWorkspace(workspace: string | null): void {
  activeWorkspace = workspace ? normalizePath(workspace) : null;
}

export function activityWorkspace(): string | null {
  return activeWorkspace;
}

function activityLogPath(workspace: string): string {
  return `${normalizePath(workspace)}/.novelroot/activity.jsonl`;
}

/**
 * Converts an absolute or already-relative path into the workspace-relative
 * form stored in the log. Paths outside the workspace and the log itself are
 * rejected instead of being silently recorded.
 */
export function activityRelativePath(
  path: string,
  workspace = activeWorkspace,
): string | null {
  if (!workspace) return null;
  const root = normalizePath(workspace);
  const normalized = normalizePath(path);
  const relative = normalized.startsWith(`${root}/`)
    ? normalized.slice(root.length + 1)
    : normalized;
  if (relative === normalized && /^[A-Za-z]:/.test(relative)) return null;
  return normalizeActivityPath(relative);
}

function notifyActivityChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("novelroot:activity-changed"));
  }
}

async function appendEntry(
  workspace: string,
  path: string,
  actor: ActivityActor,
  action: ActivityAction,
  mtimeMs?: number,
): Promise<ActivityEntry | null> {
  const entry: ActivityEntry = {
    v: 1,
    path,
    at: new Date().toISOString(),
    actor,
    action,
    ...(mtimeMs !== undefined && Number.isFinite(mtimeMs)
      ? { mtime: Math.trunc(mtimeMs) }
      : {}),
  };
  try {
    await invokeCommand("append_activity", {
      workspace,
      path: entry.path,
      actor: entry.actor,
      action: entry.action,
      at: entry.at,
      mtimeMs: entry.mtime ?? null,
    });
    notifyActivityChanged();
    return entry;
  } catch {
    // Activity is system metadata. It must never break a successful save.
    return null;
  }
}

/**
 * App-side writer. Every call is serialized per activity log, so an external
 * watcher event cannot race a save and create duplicate entries.
 */
export function recordActivity(
  path: string,
  actor: ActivityActor,
  action: ActivityAction,
  mtimeMs?: number,
): Promise<ActivityEntry | null> {
  const workspace = activeWorkspace;
  const relative = activityRelativePath(path, workspace);
  if (!workspace || !relative || !isDesktop()) return Promise.resolve(null);
  return enqueueWrite(activityLogPath(workspace), () =>
    appendEntry(workspace, relative, actor, action, mtimeMs),
  );
}

export async function readActivityEntries(
  workspace = activeWorkspace,
): Promise<ActivityEntry[]> {
  if (!workspace || !isDesktop()) return [];
  try {
    const content = await invokeCommand<string | null>("read_activity", { workspace });
    return content ? parseActivityLog(content) : [];
  } catch {
    return [];
  }
}

export async function latestActivity(
  path: string,
  workspace = activeWorkspace,
): Promise<ActivityEntry | null> {
  const relative = activityRelativePath(path, workspace);
  if (!workspace || !relative) return null;
  const entries = await readActivityEntries(workspace);
  return latestActivityForPath(entries, relative);
}

/**
 * A watcher or a fresh load saw a file mtime that the log does not explain.
 * When `tracked` is true and there is no previous event, the file is simply
 * "sin registro" rather than inventing an actor.
 */
export function noteExternalChange(
  path: string,
  mtimeMs: number,
  tracked = false,
): Promise<ActivityEntry | null> {
  const workspace = activeWorkspace;
  const relative = activityRelativePath(path, workspace);
  if (!workspace || !relative || !isDesktop()) return Promise.resolve(null);
  return enqueueWrite(activityLogPath(workspace), async () => {
    const entries = await readActivityEntries(workspace);
    const latest = latestActivityForPath(entries, relative);
    if (!latest) {
      if (tracked) return null;
      return appendEntry(workspace, relative, "external", "external", mtimeMs);
    }
    if (latest.mtime !== undefined && mtimeMs <= latest.mtime) return null;
    return appendEntry(workspace, relative, "external", "external", mtimeMs);
  });
}
