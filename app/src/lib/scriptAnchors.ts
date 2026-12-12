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
    // A resolved note stops marking the script; it stays in the Notes board.
    if (String(values.status || "open") === "done") continue;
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

/** Every occurrence of `excerpt`, exact first, then whitespace-normalized. */
function excerptRanges(text: string, excerpt: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  let from = 0;
  while (true) {
    const at = text.indexOf(excerpt, from);
    if (at < 0) break;
    ranges.push({ start: at, end: at + excerpt.length });
    from = at + 1;
  }
  if (ranges.length > 0) return ranges;
  const { norm, map } = normalizeWithMap(text);
  const needle = excerpt.replace(/\s+/g, " ").trim();
  if (!needle) return [];
  from = 0;
  while (true) {
    const at = norm.indexOf(needle, from);
    if (at < 0) break;
    ranges.push({ start: map[at], end: map[at + needle.length - 1] + 1 });
    from = at + 1;
  }
  return ranges;
}

/**
 * Assigns each note to the rendered item(s) containing its excerpt. Items are
 * matched over the concatenated reading stream, so a selection that spans two
 * paragraphs (or a dialogue and the next narration) still anchors; each item
 * receives the part of the range that falls inside it. Longer excerpts claim
 * first, and a note that only overlaps already-claimed text tries the next
 * occurrence instead of nesting marks.
 */
export function findAnchorMatches(
  items: readonly AnchorItem[],
  notes: readonly ReadingNote[],
): Map<string, AnchorMatch[]> {
  const stream = items.map((item) => item.text).join("\n\n");
  const spans: Array<{ key: string; start: number; end: number }> = [];
  let offset = 0;
  items.forEach((item, index) => {
    if (index > 0) offset += 2; // the "\n\n" separator
    spans.push({ key: item.key, start: offset, end: offset + item.text.length });
    offset += item.text.length;
  });

  const result = new Map<string, AnchorMatch[]>();
  const ordered = [...notes].sort(
    (a, b) => b.anchorText.length - a.anchorText.length || a.id.localeCompare(b.id),
  );
  for (const note of ordered) {
    for (const range of excerptRanges(stream, note.anchorText)) {
      const pieces = spans.flatMap((span) => {
        const start = Math.max(range.start, span.start);
        const end = Math.min(range.end, span.end);
        return end > start
          ? [{ key: span.key, start: start - span.start, end: end - span.start }]
          : [];
      });
      if (pieces.length === 0) continue;
      const overlaps = pieces.some((piece) =>
        (result.get(piece.key) ?? []).some(
          (match) => piece.start < match.end && piece.end > match.start,
        ),
      );
      if (overlaps) continue;
      for (const piece of pieces) {
        const existing = result.get(piece.key) ?? [];
        existing.push({ start: piece.start, end: piece.end, note });
        existing.sort((a, b) => a.start - b.start);
        result.set(piece.key, existing);
      }
      break;
    }
  }
  return result;
}

const BLOCK_TAGS = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "PRE",
  "SECTION", "ARTICLE", "BR",
]);

/** textContent joins paragraphs without separators; keep block line breaks. */
function blockAwareText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const inner = [...element.childNodes].map(blockAwareText).join("");
  return BLOCK_TAGS.has(element.tagName) ? `${inner}\n` : inner;
}

/**
 * Text of a selection without speaker labels (`<strong>`), so a whole
 * dialogue line anchors to the spoken text rather than "Name: text".
 */
export function selectionTextWithoutSpeakers(range: Range, fallback: string): string {
  try {
    const fragment = range.cloneContents();
    const container = document.createElement("div");
    container.appendChild(fragment);
    for (const strong of container.querySelectorAll("strong")) strong.remove();
    const text = blockAwareText(container).trim();
    return text ? text : fallback;
  } catch {
    return fallback;
  }
}
