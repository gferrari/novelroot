export type QuickCaptureNote = {
  id: string;
  text: string;
  createdAt: string;
  archived: boolean;
};

export const QUICK_CAPTURE_RELATIVE_PATH = "notes/quick-capture.md";
export const QUICK_CAPTURE_MAX_NOTES = 50;

const HEADER = `---
id: quick-capture
type: note
title: Captura rápida
---

# Captura rápida
`;

export function parseQuickCaptureMarkdown(content: string): QuickCaptureNote[] {
  const notes: QuickCaptureNote[] = [];
  const ids = new Set<string>();
  let section: "active" | "archived" | null = null;
  let pending: { id: string; text: string } | null = null;
  const push = (createdAt: string) => {
    if (!pending) return;
    if (!ids.has(pending.id) && Number.isFinite(Date.parse(createdAt))) {
      ids.add(pending.id);
      notes.push({
        id: pending.id,
        text: pending.text,
        createdAt,
        archived: section === "archived",
      });
    }
    pending = null;
  };
  for (const line of content.split(/\r?\n/)) {
    if (line.trim() === "## Activas") {
      push("");
      section = "active";
      continue;
    }
    if (line.trim() === "## Archivadas") {
      push("");
      section = "archived";
      continue;
    }
    if (line.startsWith("## ")) {
      push("");
      section = null;
      continue;
    }
    if (!section) continue;
    const match = line.match(/^- <!-- qc:([A-Za-z0-9_-]+) --> (.*)$/);
    if (match) {
      push("");
      pending = { id: match[1], text: match[2].trim() };
      continue;
    }
    if (pending && /^\s+- Creada:\s*/.test(line)) {
      push(line.replace(/^\s+- Creada:\s*/, "").trim());
    }
  }
  push("");
  return notes.slice(0, QUICK_CAPTURE_MAX_NOTES);
}

export function serializeQuickCaptureMarkdown(notes: readonly QuickCaptureNote[]): string {
  const limited = notes.slice(0, QUICK_CAPTURE_MAX_NOTES);
  const render = (archived: boolean) => limited
    .filter((note) => note.archived === archived)
    .map((note) => `- <!-- qc:${note.id} --> ${note.text.replace(/\r?\n/g, " ")}\n  - Creada: ${note.createdAt}`)
    .join("\n");
  const active = render(false);
  const archived = render(true);
  return `${HEADER}\n## Activas\n\n${active}${active ? "\n" : ""}\n## Archivadas\n\n${archived}${archived ? "\n" : ""}`;
}

export function addQuickCaptureNote(
  notes: readonly QuickCaptureNote[],
  text: string,
  now = new Date(),
): QuickCaptureNote[] {
  const clean = text.trim();
  if (!clean) return [...notes];
  const id = globalThis.crypto?.randomUUID?.() ?? `${now.getTime()}-${Math.random().toString(36).slice(2)}`;
  return [
    { id, text: clean, createdAt: now.toISOString(), archived: false },
    ...notes,
  ].slice(0, QUICK_CAPTURE_MAX_NOTES);
}

export function setQuickCaptureNoteArchived(
  notes: readonly QuickCaptureNote[],
  id: string,
  archived: boolean,
): QuickCaptureNote[] {
  return notes.map((note) => (note.id === id ? { ...note, archived } : note));
}

export function removeArchivedQuickCaptureNotes(
  notes: readonly QuickCaptureNote[],
): QuickCaptureNote[] {
  return notes.filter((note) => !note.archived);
}
