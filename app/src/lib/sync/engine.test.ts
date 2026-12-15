import { describe, expect, it } from "vitest";
import { archivedPathsForSync } from "./engine.ts";
import type { SyncState } from "./types.ts";

function baseEntry(iso: string) {
  return { sha256: "B", rev: 1, syncedAt: iso };
}

describe("archivedPathsForSync", () => {
  const syncedAt = "2026-12-15T12:00:00.000Z";

  it("marks a recent archive of a missing file as an intentional deletion", () => {
    const found = archivedPathsForSync(
      [{ path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T12:05:00.000Z") }],
      new Set(),
      { "script/c1_12.md": baseEntry(syncedAt) } as SyncState["base"],
    );
    expect([...found]).toEqual(["script/c1_12.md"]);
  });

  it("ignores archive copies older than the last sync", () => {
    const found = archivedPathsForSync(
      [{ path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T11:55:00.000Z") }],
      new Set(),
      { "script/c1_12.md": baseEntry(syncedAt) } as SyncState["base"],
    );
    expect(found.size).toBe(0);
  });

  it("ignores archived paths that still exist locally", () => {
    const found = archivedPathsForSync(
      [{ path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T12:05:00.000Z") }],
      new Set(["script/c1_12.md"]),
      { "script/c1_12.md": baseEntry(syncedAt) } as SyncState["base"],
    );
    expect(found.size).toBe(0);
  });

  it("requires a synced base entry before treating an archive as deletion", () => {
    const found = archivedPathsForSync(
      [{ path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T12:05:00.000Z") }],
      new Set(),
      {},
    );
    expect(found.size).toBe(0);
  });

  it("uses the newest archive copy when a path was archived more than once", () => {
    const found = archivedPathsForSync(
      [
        { path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T11:55:00.000Z") },
        { path: "script/c1_12.md", archivedAtMs: Date.parse("2026-12-15T12:05:00.000Z") },
      ],
      new Set(),
      { "script/c1_12.md": baseEntry(syncedAt) } as SyncState["base"],
    );
    expect([...found]).toEqual(["script/c1_12.md"]);
  });
});
