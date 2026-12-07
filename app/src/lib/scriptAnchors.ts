import type { EntitySummary } from "./schema/entity";

/**
 * Reading-mode notes anchored to a script excerpt (Kindle-style).
 *
 * A note is an ordinary `notes/` entity: `target` is `script/<scene>.md`,
 * `anchorLine` the 1-based source line at creation time and `anchorText`
 * the exact selected excerpt. Anchors are resolved back to rendered blocks
 * by text, so they survive lines being inserted above them; the line is
 * kept as the human/agent reference (`script/e1_1.md`, línea 12).
 */
export type ReadingNote = {
  id: string;
  title: string;
  body: string;
  target: string;
  status: string;
  anchorLine: number;
  anchorText: string;
};

export type AnchorItem = {
  key: string;
  text: string;
};

export type AnchorMatch = {
  start: number;
  end: number;
  note: ReadingNote;
};

function sceneIdOf(scriptRelativePath: string): string {
  return (
    scriptRelativePath
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.md$/i, "") ?? ""
  );
}

export function readingNotesForScript(
  summaries: readonly EntitySummary[],
  scriptRelativePath: string,
): ReadingNote[] {
  const wanted = scriptRelativePath.replace(/\\/g, "/").replace(/^\.?\//, "").toLowerCase();
  const sceneId = sceneIdOf(scriptRelativePath).toLowerCase();
  const notes: ReadingNote[] = [];
  for (const summary of summaries) {
    const values = summary.values;
    const target = String(values.target ?? "").trim().replace(/\\/g, "/").replace(/^\.?\//, "");
    if (!target) continue;
    const normalized = target.toLowerCase();
    if (normalized !== wanted && normalized !== sceneId) continue;
    const anchorText = String(values.anchorText ?? "").trim();
    if (!anchorText) continue;
    const anchorLine = Number.parseInt(String(values.anchorLine ?? ""), 10) || 0;
    notes.push({
      id: summary.id,
      title: String(values.title || summary.title || summary.id),
      body: String(values.body ?? "").trim(),
      target,
      status: String(values.status || "open"),
      anchorLine,
      anchorText,
    });
  }
  return notes.sort(
    (a, b) => a.anchorLine - b.anchorLine || a.id.localeCompare(b.id),
  );
}

/** The excerpt stored in the note: verbatim selection, capped for tidy files. */
export function capAnchoredExcerpt(text: string, max = 600): string {
  const trimmed = text.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

export function noteTitleFromBody(body: string): string {
  const firstLine =
    body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const collapsed = firstLine.replace(/\s+/g, " ");
  if (!collapsed) return "Nota";
  return collapsed.length > 80 ? `${collapsed.slice(0, 79)}…` : collapsed;
}

type NormalizedText = {
  norm: string;
  /** norm index -> original index of that character. */
  map: number[];
};

function normalizeWithMap(text: string): NormalizedText {
  let norm = "";
  const map: number[] = [];
  let pendingSpaceAt = -1;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (/\s/.test(char)) {
      if (norm.length > 0 && pendingSpaceAt === -1) pendingSpaceAt = index;
      continue;
    }
    if (pendingSpaceAt >= 0) {
      norm += " ";
      map.push(pendingSpaceAt);
      pendingSpaceAt = -1;
    }
    norm += char;
    map.push(index);
  }
  return { norm, map };
}

/**
 * Locates `excerpt` in `text`: exact substring first, then a
 * whitespace-normalized search (rendered selections may collapse line
 * breaks). Returns original-text offsets.
 */
export function excerptRangeInText(
  text: string,
  excerpt: string,
): { start: number; end: number } | null {
  const needle = excerpt;
  if (!needle) return null;
  const exact = text.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length };
  const { norm, map } = normalizeWithMap(text);
  const collapsedNeedle = needle.replace(/\s+/g, " ").trim();
  if (!collapsedNeedle) return null;
  const at = norm.indexOf(collapsedNeedle);
  if (at < 0) return null;
  const start = map[at];
  const end = map[at + collapsedNeedle.length - 1] + 1;
  return { start, end };
}

/**
 * 1-based source line of the first occurrence of `excerpt` in the playable
 * body of a script (front-matter and the derived H1 are skipped when
 * possible). Returns 1 when the excerpt cannot be found.
 */
export function anchorLineForExcerpt(content: string, excerpt: string): number {
  const heading = content.match(/^#\s+/m);
  let bodyStart = 0;
  if (heading?.index !== undefined) {
    const lineEnd = content.indexOf("\n", heading.index);
    bodyStart = lineEnd >= 0 ? lineEnd + 1 : content.length;
  }
  const inBody = excerptRangeInText(content.slice(bodyStart), excerpt);
  const range = inBody
    ? { start: bodyStart + inBody.start }
    : excerptRangeInText(content, excerpt);
  if (!range) return 1;
  return content.slice(0, range.start).split(/\r?\n/).length;
}

/**
 * Assigns each note to the first rendered item containing its excerpt.
 * Longer excerpts claim their range first; a note whose range overlaps an
 * already-claimed one tries the next item instead of nesting marks.
 */
export function findAnchorMatches(
  items: readonly AnchorItem[],
  notes: readonly ReadingNote[],
): Map<string, AnchorMatch[]> {
  const result = new Map<string, AnchorMatch[]>();
  const ordered = [...notes].sort(
    (a, b) => b.anchorText.length - a.anchorText.length || a.id.localeCompare(b.id),
  );
  for (const note of ordered) {
    for (const item of items) {
      const range = excerptRangeInText(item.text, note.anchorText);
      if (!range) continue;
      const existing = result.get(item.key) ?? [];
      if (existing.some((match) => range.start < match.end && range.end > match.start)) {
        continue;
      }
      existing.push({ start: range.start, end: range.end, note });
      existing.sort((a, b) => a.start - b.start);
      result.set(item.key, existing);
      break;
    }
  }
  return result;
}
