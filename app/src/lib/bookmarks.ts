export type Bookmark = {
  /** Workspace-relative path. */
  path: string;
  label: string;
  kind: "script" | "file";
  addedAt: number;
};

export type BookmarkStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

export const BOOKMARKS_CHANGED_EVENT = "novelroot:bookmarks-changed";

const KEY_PREFIX = "novelroot.bookmarks:";

export function bookmarksKey(workspace: string): string {
  return `${KEY_PREFIX}${workspace}`;
}

export function readBookmarks(workspace: string, storage: BookmarkStorage): Bookmark[] {
  if (!workspace) return [];
  try {
    const raw = storage.getItem(bookmarksKey(workspace));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Bookmark => {
      if (!entry || typeof entry !== "object") return false;
      const candidate = entry as Partial<Bookmark>;
      return (
        typeof candidate.path === "string" &&
        typeof candidate.label === "string" &&
        typeof candidate.addedAt === "number" &&
        (candidate.kind === "script" || candidate.kind === "file")
      );
    });
  } catch {
    return [];
  }
}

export function writeBookmarks(
  workspace: string,
  items: readonly Bookmark[],
  storage: BookmarkStorage,
): Bookmark[] {
  const unique = [...new Map(items.map((item) => [item.path, item])).values()];
  storage.setItem(bookmarksKey(workspace), JSON.stringify(unique));
  return unique;
}

export function toggleBookmark(
  workspace: string,
  bookmark: Omit<Bookmark, "addedAt">,
  storage: BookmarkStorage,
): Bookmark[] {
  const current = readBookmarks(workspace, storage);
  const exists = current.some((item) => item.path === bookmark.path);
  const next = exists
    ? current.filter((item) => item.path !== bookmark.path)
    : [{ ...bookmark, addedAt: Date.now() }, ...current];
  return writeBookmarks(workspace, next, storage);
}

export function removeBookmark(
  workspace: string,
  path: string,
  storage: BookmarkStorage,
): Bookmark[] {
  const next = readBookmarks(workspace, storage).filter((item) => item.path !== path);
  return writeBookmarks(workspace, next, storage);
}
