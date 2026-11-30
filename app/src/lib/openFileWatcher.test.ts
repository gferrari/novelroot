import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OpenFileWatcher,
  WATCH_INTERVAL_MS,
  type ExternalChange,
  type WatchSnapshot,
} from "./openFileWatcher";
import type { FileDoc } from "./types";

function doc(path: string, mtimeMs: number, content = "original"): FileDoc {
  return { path, mtimeMs, content, size: content.length };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("OpenFileWatcher", () => {
  it("reloads a clean file after an external mtime change", async () => {
    vi.useFakeTimers();
    const path = "C:/Workspace/structure/scene.md";
    let disk = doc(path, 10);
    const changes: ExternalChange[] = [];
    const watcher = new OpenFileWatcher({
      read: vi.fn(async () => disk),
      snapshot: () => ({ doc: doc(path, 10), dirty: false, blocked: false }),
      onChange: (_, change) => changes.push(change),
    });

    watcher.start(path);
    disk = doc(path, 11, "external");
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(changes).toEqual(["reload"]);
    watcher.stop();
  });

  it("offers a conflict when an external change meets local edits", async () => {
    vi.useFakeTimers();
    const path = "C:/Workspace/cast/character-a.md";
    let disk = doc(path, 10);
    const changes: ExternalChange[] = [];
    const watcher = new OpenFileWatcher({
      read: vi.fn(async () => disk),
      snapshot: () => ({ doc: doc(path, 10), dirty: true, blocked: false }),
      onChange: (_, change) => changes.push(change),
    });

    watcher.start(path);
    disk = doc(path, 12, "external");
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(changes).toEqual(["conflict"]);
    watcher.stop();
  });

  it("ignores its own write token and then accepts the returned mtime", async () => {
    vi.useFakeTimers();
    const path = "C:\\Workspace\\locations\\casa.md";
    let disk = doc(path, 10);
    let expected = 10;
    const changes: ExternalChange[] = [];
    const watcher = new OpenFileWatcher({
      read: vi.fn(async () => disk),
      snapshot: (): WatchSnapshot => ({
        doc: doc(path, expected),
        dirty: false,
        blocked: false,
      }),
      onChange: (_, change) => changes.push(change),
    });

    watcher.start(path);
    watcher.beginWrite(path);
    disk = doc(path, 11, "own write");
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(changes).toEqual([]);

    expected = 11;
    watcher.finishWrite(path);
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(changes).toEqual([]);

    disk = doc(path, 12, "later external write");
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(changes).toEqual(["reload"]);
    watcher.stop();
  });

  it("shares own-write tokens with another editor watching the same path", async () => {
    vi.useFakeTimers();
    const path = "C:/Workspace/structure/shared.md";
    const writer = new OpenFileWatcher({
      read: vi.fn(async () => doc(path, 11)),
      snapshot: () => ({ doc: doc(path, 10), dirty: false, blocked: false }),
      onChange: vi.fn(),
    });
    const readerChange = vi.fn();
    const reader = new OpenFileWatcher({
      read: vi.fn(async () => doc(path, 11)),
      snapshot: () => ({ doc: doc(path, 10), dirty: false, blocked: false }),
      onChange: readerChange,
    });

    writer.start(path);
    reader.start(path);
    writer.beginWrite(path);
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(readerChange).not.toHaveBeenCalled();
    writer.finishWrite(path);
    writer.stop();
    reader.stop();
  });

  it("ignores a stale read that overlapped an own write", async () => {
    vi.useFakeTimers();
    const path = "C:/Workspace/notes/idea.md";
    const pending = deferred<FileDoc>();
    const onChange = vi.fn();
    const watcher = new OpenFileWatcher({
      read: vi.fn(() => pending.promise),
      snapshot: () => ({ doc: doc(path, 20), dirty: false, blocked: false }),
      onChange,
    });

    watcher.start(path);
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    watcher.beginWrite(path);
    watcher.finishWrite(path);
    pending.resolve(doc(path, 10, "read before write"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).not.toHaveBeenCalled();
    watcher.stop();
  });

  it("does not raise another conflict while the buffer is blocked", async () => {
    vi.useFakeTimers();
    const path = "C:/Workspace/script/scene.md";
    const onChange = vi.fn();
    const watcher = new OpenFileWatcher({
      read: vi.fn(async () => doc(path, 12)),
      snapshot: () => ({ doc: doc(path, 10), dirty: true, blocked: true }),
      onChange,
    });

    watcher.start(path);
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS * 2);
    expect(onChange).not.toHaveBeenCalled();
    watcher.stop();
  });

  it("keeps the buffer on transient read failures", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const watcher = new OpenFileWatcher({
      read: vi.fn(async () => {
        throw new Error("locked");
      }),
      snapshot: () => ({ doc: doc("scene.md", 10), dirty: true, blocked: false }),
      onChange,
    });

    watcher.start("scene.md");
    await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    expect(onChange).not.toHaveBeenCalled();
    watcher.stop();
  });
});
