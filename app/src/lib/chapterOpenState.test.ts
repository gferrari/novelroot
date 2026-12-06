import { describe, expect, it } from "vitest";
import {
  chapterOpenStorageKey,
  readCollapsedChapters,
  toggleCollapsedChapter,
  writeCollapsedChapters,
} from "./chapterOpenState";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("chapter folding persistence", () => {
  it("round-trips the collapsed chapters for a workspace and view", () => {
    const storage = memoryStorage();
    const structureKey = chapterOpenStorageKey("D:\\Novelas\\Mi saga", "structure");
    const scriptKey = chapterOpenStorageKey("D:\\Novelas\\Mi saga", "script");
    expect(structureKey).not.toBe(scriptKey);

    writeCollapsedChapters(storage, structureKey, new Set(["2", "sin"]));
    expect(readCollapsedChapters(storage, structureKey)).toEqual(new Set(["2", "sin"]));
    expect(readCollapsedChapters(storage, scriptKey)).toEqual(new Set());
  });

  it("defaults to nothing collapsed when storage is empty, corrupt or blocked", () => {
    const key = chapterOpenStorageKey("ws", "script");
    expect(readCollapsedChapters(memoryStorage(), key)).toEqual(new Set());
    expect(readCollapsedChapters(memoryStorage({ [key]: "not json" }), key)).toEqual(new Set());
    expect(readCollapsedChapters(memoryStorage({ [key]: '{"1":true}' }), key)).toEqual(new Set());
    expect(readCollapsedChapters(memoryStorage({ [key]: '["1", 2, null]' }), key)).toEqual(
      new Set(["1"]),
    );
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readCollapsedChapters(blocked, key)).toEqual(new Set());
    expect(readCollapsedChapters(null, key)).toEqual(new Set());
    expect(() => writeCollapsedChapters(blocked, key, new Set(["1"]))).not.toThrow();
    expect(() => writeCollapsedChapters(null, key, new Set(["1"]))).not.toThrow();
  });

  it("toggles a chapter without mutating the previous set", () => {
    const collapsed = new Set(["1"]);
    expect(toggleCollapsedChapter(collapsed, "2")).toEqual(new Set(["1", "2"]));
    expect(toggleCollapsedChapter(collapsed, "1")).toEqual(new Set());
    expect(collapsed).toEqual(new Set(["1"]));
  });
});
