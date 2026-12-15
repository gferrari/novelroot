import { beforeEach, describe, expect, it, vi } from "vitest";

const listDir = vi.hoisted(() => vi.fn());

vi.mock("../tauri", () => ({
  archiveFile: vi.fn(),
  listDir,
  readBinary: vi.fn(),
  readText: vi.fn(),
  saveBinary: vi.fn(),
  saveText: vi.fn(),
  writeNewBinary: vi.fn(),
  writeNewText: vi.fn(),
}));

import { desktopLocalStore } from "./desktopStore";

describe("desktopLocalStore.archives", () => {
  beforeEach(() => {
    listDir.mockReset();
  });

  it("maps archived copies back to their active workspace paths", async () => {
    const workspace = "C:\\ws";
    const stamp = "C:\\ws\\_archivo\\1797339134041";
    listDir.mockImplementation(async (directory: string) => {
      if (directory === "C:\\ws\\_archivo") {
        return [{ name: "1797339134041", path: stamp, isDir: true, size: 0, mtimeMs: 1797339135000 }];
      }
      if (directory === stamp) {
        return [{ name: "script", path: `${stamp}\\script`, isDir: true, size: 0, mtimeMs: 1 }];
      }
      if (directory === `${stamp}\\script`) {
        return [{ name: "c1_12.md", path: `${stamp}\\script\\c1_12.md`, isDir: false, size: 10, mtimeMs: 1 }];
      }
      return [];
    });
    const archives = await desktopLocalStore(workspace).archives?.();
    expect(archives).toEqual([{ path: "script/c1_12.md", archivedAtMs: 1797339135000 }]);
  });

  it("ignores archived files that are not syncable", async () => {
    const workspace = "C:\\ws";
    const stamp = "C:\\ws\\_archivo\\1797339134041";
    listDir.mockImplementation(async (directory: string) => {
      if (directory === "C:\\ws\\_archivo") {
        return [{ name: "1797339134041", path: stamp, isDir: true, size: 0, mtimeMs: 1797339135000 }];
      }
      if (directory === stamp) {
        return [{ name: "source", path: `${stamp}\\source`, isDir: true, size: 0, mtimeMs: 1 }];
      }
      if (directory === `${stamp}\\source`) {
        return [{ name: "old.md", path: `${stamp}\\source\\old.md`, isDir: false, size: 10, mtimeMs: 1 }];
      }
      return [];
    });
    const archives = await desktopLocalStore(workspace).archives?.();
    expect(archives).toEqual([]);
  });

  it("returns no archives when _archivo does not exist", async () => {
    listDir.mockRejectedValue(new Error("not found"));
    const archives = await desktopLocalStore("C:\\ws").archives?.();
    expect(archives).toEqual([]);
  });
});
