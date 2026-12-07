import { useCallback, useEffect, useState } from "react";
import {
  BOOKMARKS_CHANGED_EVENT,
  readBookmarks,
  removeBookmark,
  toggleBookmark,
  type Bookmark,
} from "../lib/bookmarks";

/** Workspace-scoped pins kept in localStorage; the vault is never touched. */
export function useBookmarks(workspace: string | null) {
  const [items, setItems] = useState<Bookmark[]>(() =>
    workspace ? readBookmarks(workspace, localStorage) : [],
  );

  useEffect(() => {
    setItems(workspace ? readBookmarks(workspace, localStorage) : []);
  }, [workspace]);

  useEffect(() => {
    const onChange = () =>
      setItems(workspace ? readBookmarks(workspace, localStorage) : []);
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(BOOKMARKS_CHANGED_EVENT, onChange);
  }, [workspace]);

  const toggle = useCallback(
    (bookmark: Omit<Bookmark, "addedAt">) => {
      if (!workspace) return;
      setItems(toggleBookmark(workspace, bookmark, localStorage));
      window.dispatchEvent(new Event(BOOKMARKS_CHANGED_EVENT));
    },
    [workspace],
  );

  const remove = useCallback(
    (path: string) => {
      if (!workspace) return;
      setItems(removeBookmark(workspace, path, localStorage));
      window.dispatchEvent(new Event(BOOKMARKS_CHANGED_EVENT));
    },
    [workspace],
  );

  const has = useCallback(
    (path: string) => items.some((item) => item.path === path),
    [items],
  );

  return { items, toggle, remove, has };
}
