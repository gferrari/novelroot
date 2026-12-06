/**
 * Persisted chapter folding for the Guion and Estructura lists.
 *
 * Only the collapsed chapters are stored: a chapter that was never folded
 * (including one created after the preference was saved) starts open, which
 * matches the previous always-expanded behaviour on first visit.
 */

export function chapterOpenStorageKey(workspace: string, view: string): string {
  return `novelroot.chapters.v1.${encodeURIComponent(view)}.${encodeURIComponent(workspace)}`;
}

export function readCollapsedChapters(
  storage: Pick<Storage, "getItem"> | null | undefined,
  key: string,
): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

export function writeCollapsedChapters(
  storage: Pick<Storage, "setItem"> | null | undefined,
  key: string,
  collapsed: ReadonlySet<string>,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify([...collapsed].sort()));
  } catch {
    // A full/blocked localStorage must not prevent reading or writing the novel.
  }
}

/** Returns a new set with the chapter folded or unfolded. */
export function toggleCollapsedChapter(
  collapsed: ReadonlySet<string>,
  chapter: string,
): Set<string> {
  const next = new Set(collapsed);
  if (next.has(chapter)) next.delete(chapter);
  else next.add(chapter);
  return next;
}
