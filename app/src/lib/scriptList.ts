import type { Locale } from "../i18n/context";

export type ScriptListScene = {
  id: string;
  title: string;
  chapter?: string;
};

export type ScriptListScript = {
  id: string;
  path: string;
  title: string;
  mtimeMs: number;
  decisions: number;
  words: number;
};

export type ScriptListRow = ScriptListScript;

export type ScriptListChapter = {
  chapter: string;
  label: string;
  rows: ScriptListRow[];
  missing: number;
};

export type ScriptListData = {
  chapters: ScriptListChapter[];
  drafts: number;
  decisions: number;
  words: number;
  scenes: number;
};

function chapterNumber(value: string | undefined): number {
  const number = Number(String(value ?? "").trim());
  return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
}

function chapterKey(chapter: string | undefined): string {
  return String(chapter ?? "").trim() || "sin";
}

function chapterLabel(chapter: string): string {
  return chapter === "sin" ? "Sin capítulo" : `Capítulo ${chapter}`;
}

/** Approximate prose length; technical tags and front-matter do not count. */
export function countScriptWords(content: string): number {
  const body = content
    .replace(/^---[\s\S]*?---\s*/m, "")
    .replace(/^#.*$/gm, "")
    .replace(/^>\s*\[[^\]]+\].*$/gm, "")
    .replace(/\*\*/g, "")
    .trim();
  return body ? body.split(/\s+/).filter(Boolean).length : 0;
}

/** Groups draft scripts by the chapter of their scene, never by folder. */
export function buildScriptList(
  scenes: readonly ScriptListScene[],
  scripts: readonly ScriptListScript[],
  locale: Locale = "es",
): ScriptListData {
  const sortedScenes = scenes.slice().sort((a, b) => {
    const chapter = chapterNumber(a.chapter) - chapterNumber(b.chapter);
    if (chapter !== 0) return chapter;
    return a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: "base" });
  });
  const scriptById = new Map(scripts.map((script) => [script.id, script]));
  const sceneIds = new Set(sortedScenes.map((scene) => scene.id));
  const groups = new Map<string, ScriptListChapter>();

  const groupFor = (chapter: string): ScriptListChapter => {
    const existing = groups.get(chapter);
    if (existing) return existing;
    const created: ScriptListChapter = {
      chapter,
      label: chapterLabel(chapter),
      rows: [],
      missing: 0,
    };
    groups.set(chapter, created);
    return created;
  };

  for (const scene of sortedScenes) {
    const group = groupFor(chapterKey(scene.chapter));
    const script = scriptById.get(scene.id);
    if (script) {
      group.rows.push({ ...script, title: scene.title.trim() || script.title });
    } else {
      group.missing += 1;
    }
  }

  for (const script of scripts) {
    if (sceneIds.has(script.id)) continue;
    groupFor("sin").rows.push(script);
  }

  const chapters = [...groups.values()]
    .filter((group) => group.rows.length > 0 || group.missing > 0)
    .sort((a, b) => chapterNumber(a.chapter) - chapterNumber(b.chapter));

  const rows = chapters.flatMap((chapter) => chapter.rows);
  return {
    chapters,
    drafts: rows.length,
    decisions: rows.reduce((total, row) => total + row.decisions, 0),
    words: rows.reduce((total, row) => total + row.words, 0),
    scenes: scenes.length,
  };
}

export type ScriptReadingItem = {
  id: string;
  title: string;
};

/**
 * Reading order of the drafts, as listed in Guion: scenes grouped by chapter
 * and sorted by title, followed by orphan scripts. Only existing scripts
 * take part, so Anterior/Siguiente never opens a missing file.
 */
export function scriptReadingOrder(
  scenes: readonly ScriptListScene[],
  scriptIds: readonly string[],
  locale: Locale = "es",
): ScriptReadingItem[] {
  const uniqueIds = [...new Set(scriptIds)].sort((a, b) =>
    a.localeCompare(b, locale, { numeric: true, sensitivity: "base" }),
  );
  const stubs: ScriptListScript[] = uniqueIds.map((id) => ({
    id,
    path: `script/${id}.md`,
    title: id,
    mtimeMs: 0,
    decisions: 0,
    words: 0,
  }));
  return buildScriptList(scenes, stubs, locale).chapters.flatMap((chapter) =>
    chapter.rows.map((row) => ({ id: row.id, title: row.title })),
  );
}

export type ScriptNeighbors = {
  previous: ScriptReadingItem | null;
  next: ScriptReadingItem | null;
  index: number;
  total: number;
};

/** Neighbours of `currentId` in reading order; index is -1 when not listed. */
export function scriptNeighbors(
  order: readonly ScriptReadingItem[],
  currentId: string,
): ScriptNeighbors {
  const index = order.findIndex((item) => item.id === currentId);
  if (index === -1) return { previous: null, next: null, index, total: order.length };
  return {
    previous: order[index - 1] ?? null,
    next: order[index + 1] ?? null,
    index,
    total: order.length,
  };
}
