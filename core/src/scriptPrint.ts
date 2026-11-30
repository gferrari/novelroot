import type { ScriptReaderBlock } from "./scriptReader.ts";

export type ScriptPrintParagraph =
  | { type: "narration"; text: string }
  | { type: "dialogue"; speaker: string; text: string }
  | { type: "direction"; text: string }
  | { type: "choice"; text: string; options: string[] };

export type ScriptPrintScene = {
  id: string;
  title: string;
  chapter: string;
  location: string;
  time: string;
  paragraphs: ScriptPrintParagraph[];
};

export type ScriptPrintChapter = {
  chapter: string;
  label: string;
  scenes: ScriptPrintScene[];
};

export type ScriptPrintDocument = {
  title: string;
  generatedAt: string;
  chapters: ScriptPrintChapter[];
};

export type ScriptPrintSourceScene = {
  id: string;
  title: string;
  chapter?: string;
  location?: string;
  time?: string;
  blocks: readonly ScriptReaderBlock[];
};

function chapterNumber(value: string | undefined): number {
  const number = Number(String(value ?? "").trim());
  return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
}

function chapterKey(chapter: string | undefined): string {
  return String(chapter ?? "").trim() || "sin";
}

export function printChapterLabel(chapter: string): string {
  return chapter === "sin" ? "Sin capítulo" : `Capítulo ${chapter}`;
}

function humanizeStageValue(value: string): string {
  const words = value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.。]+$/, "");
  if (!words) return "";
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

function stageDirection(value: string): string | null {
  const words = humanizeStageValue(value);
  return words || null;
}

function readableParagraphs(blocks: readonly ScriptReaderBlock[]): ScriptPrintParagraph[] {
  const paragraphs: ScriptPrintParagraph[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case "narration": {
        const text = block.text.trim();
        if (text) paragraphs.push({ type: "narration", text });
        break;
      }
      case "dialogue": {
        const text = block.text.trim();
        const speaker = block.speaker.trim();
        if (speaker || text) paragraphs.push({ type: "dialogue", speaker, text });
        break;
      }
      case "choice": {
        const text = block.text.trim();
        const options = block.options.map((option) => option.text.trim()).filter(Boolean);
        if (text || options.length > 0) {
          paragraphs.push({ type: "choice", text, options });
        }
        break;
      }
      case "sound":
      case "effect":
      case "transition": {
        const direction = stageDirection(block.value);
        if (direction) paragraphs.push({ type: "direction", text: direction });
        break;
      }
      case "background":
        // The scene header already gives the place and time; a background id
        // would be technical noise for a reader.
        break;
      case "jump":
      case "set":
        // Control flow and state metadata are not part of the reader-facing manuscript.
        break;
      case "unknown": {
        const text = block.text.trim();
        if (!text || text.startsWith("#")) break;
        paragraphs.push({ type: "narration", text });
        break;
      }
    }
  }

  return paragraphs;
}

/**
 * Projects the full script into a reader-friendly document: no front-matter,
 * ids, flags, targets or production tags. Decisions remain as readable options.
 */
export function buildScriptPrintDocument(input: {
  title: string;
  scenes: readonly ScriptPrintSourceScene[];
  generatedAt?: Date;
  locale?: string;
  fallbackTitle?: string;
}): ScriptPrintDocument {
  const locale = input.locale ?? "es";
  const sorted = input.scenes.slice().sort((a, b) => {
    const chapter = chapterNumber(a.chapter) - chapterNumber(b.chapter);
    if (chapter !== 0) return chapter;
    return a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: "base" });
  });

  const groups = new Map<string, ScriptPrintScene[]>();
  for (const scene of sorted) {
    const chapter = chapterKey(scene.chapter);
    const chapterScenes = groups.get(chapter) ?? [];
    chapterScenes.push({
      id: scene.id,
      title: scene.title.trim() || scene.id,
      chapter,
      location: String(scene.location ?? "").trim(),
      time: String(scene.time ?? "").trim(),
      paragraphs: readableParagraphs(scene.blocks),
    });
    groups.set(chapter, chapterScenes);
  }

  return {
    title: input.title.trim() || input.fallbackTitle || "Guion",
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    chapters: [...groups.entries()]
      .sort(([a], [b]) => chapterNumber(a) - chapterNumber(b))
      .map(([chapter, scenes]) => ({
        chapter,
        label: printChapterLabel(chapter),
        scenes,
      })),
  };
}
