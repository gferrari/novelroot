import { useEffect, useRef } from "react";
import { pathComparisonKey } from "../../../core/src/paths.ts";
import { isDesktop, readText } from "./tauri";
import type { FileDoc } from "./types";

export const WATCH_INTERVAL_MS = 2500;

export type ExternalChange = "reload" | "conflict";

export type WatchSnapshot = {
  doc: FileDoc | null;
  dirty: boolean;
  blocked: boolean;
};

type WatcherOptions = {
  read: (path: string) => Promise<FileDoc>;
  snapshot: () => WatchSnapshot;
  onChange: (disk: FileDoc, change: ExternalChange) => void;
};

function pathKey(path: string): string {
  return pathComparisonKey(path);
}

// Shared by every open editor in this webview. A structured form and its Source
// overlay can watch the same path; an own write must be ignored by both.
const ownWriteCounts = new Map<string, number>();
const ownWriteVersions = new Map<string, number>();

export function beginOwnWrite(path: string): void {
  const key = pathKey(path);
  ownWriteCounts.set(key, (ownWriteCounts.get(key) ?? 0) + 1);
  ownWriteVersions.set(key, (ownWriteVersions.get(key) ?? 0) + 1);
}

export function finishOwnWrite(path: string): void {
  const key = pathKey(path);
  const count = ownWriteCounts.get(key) ?? 1;
  if (count <= 1) ownWriteCounts.delete(key);
  else ownWriteCounts.set(key, count - 1);
  ownWriteVersions.set(key, (ownWriteVersions.get(key) ?? 0) + 1);
}

/**
 * The existing 2.5-second open-file watcher, with an explicit own-write token
 * and read generation. A read that overlaps a write can never raise a conflict.
 */
export class OpenFileWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private activePath: string | null = null;
  private generation = 0;
  private polling = false;

  constructor(private readonly options: WatcherOptions) {}

  start(path: string | null): void {
    this.stop();
    if (!path) return;
    this.activePath = path;
    this.generation += 1;
    this.polling = false;
    this.timer = setInterval(() => void this.poll(), WATCH_INTERVAL_MS);
  }

  stop = (): void => {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.activePath = null;
    this.generation += 1;
    this.polling = false;
  };

  beginWrite(path: string): void {
    beginOwnWrite(path);
  }

  finishWrite(path: string): void {
    finishOwnWrite(path);
  }

  private async poll(): Promise<void> {
    const path = this.activePath;
    const generation = this.generation;
    if (!path || this.polling) return;
    const writeVersion = ownWriteVersions.get(pathKey(path)) ?? 0;
    this.polling = true;

    try {
      const disk = await this.options.read(path);
      if (
        generation !== this.generation ||
        this.activePath !== path ||
        writeVersion !== (ownWriteVersions.get(pathKey(path)) ?? 0) ||
        (ownWriteCounts.get(pathKey(path)) ?? 0) > 0
      ) {
        return;
      }

      const snapshot = this.options.snapshot();
      if (
        !snapshot.doc ||
        snapshot.blocked ||
        pathKey(snapshot.doc.path) !== pathKey(disk.path) ||
        disk.mtimeMs === snapshot.doc.mtimeMs
      ) {
        return;
      }
      this.options.onChange(disk, snapshot.dirty ? "conflict" : "reload");
    } catch {
      // A transient read failure must not erase the author's current buffer.
    } finally {
      if (generation === this.generation) this.polling = false;
    }
  }
}

type UseOpenFileWatcherOptions = {
  path: string | null;
  snapshot: () => WatchSnapshot;
  onChange: (disk: FileDoc, change: ExternalChange) => void;
};

export function useOpenFileWatcher({
  path,
  snapshot,
  onChange,
}: UseOpenFileWatcherOptions): OpenFileWatcher {
  const latest = useRef({ snapshot, onChange });
  latest.current = { snapshot, onChange };
  const watcherRef = useRef<OpenFileWatcher | null>(null);
  if (!watcherRef.current) {
    watcherRef.current = new OpenFileWatcher({
      read: readText,
      snapshot: () => latest.current.snapshot(),
      onChange: (disk, change) => latest.current.onChange(disk, change),
    });
  }
  const watcher = watcherRef.current;

  useEffect(() => {
    if (path && isDesktop()) watcher.start(path);
    else watcher.stop();
    return watcher.stop;
  }, [path, watcher]);

  return watcher;
}
