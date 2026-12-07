import { describe, expect, it } from "vitest";
import {
  readBookmarks,
  removeBookmark,
  toggleBookmark,
  type BookmarkStorage,
} from "./bookmarks";

function memoryStorage(): BookmarkStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

describe("bookmarks", () => {
  it("toggles, dedupes and removes pins per workspace", () => {
    const storage = memoryStorage();
    expect(readBookmarks("w", storage)).toEqual([]);

    const first = toggleBookmark(
      "w",
      { path: "script/a.md", label: "A", kind: "script" },
      storage,
    );
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ path: "script/a.md", label: "A", kind: "script" });

    expect(
      toggleBookmark("w", { path: "script/b.md", label: "B", kind: "script" }, storage),
    ).toHaveLength(2);

    const removed = toggleBookmark(
      "w",
      { path: "script/a.md", label: "A", kind: "script" },
      storage,
    );
    expect(removed.map((item) => item.path)).toEqual(["script/b.md"]);
    expect(readBookmarks("other", storage)).toEqual([]);
    expect(removeBookmark("w", "script/b.md", storage)).toEqual([]);
  });
});
