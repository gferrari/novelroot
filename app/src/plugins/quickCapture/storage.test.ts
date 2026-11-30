import { describe, expect, it } from "vitest";
import {
  QUICK_CAPTURE_MAX_NOTES,
  addQuickCaptureNote,
  parseQuickCaptureMarkdown,
  removeArchivedQuickCaptureNotes,
  serializeQuickCaptureMarkdown,
  setQuickCaptureNoteArchived,
} from "./storage";

const NOW = new Date("2026-11-28T10:00:00Z");

describe("Quick Capture project storage", () => {
  it("round-trips active and archived notes as portable Markdown", () => {
    const added = addQuickCaptureNote([], "Primera idea", NOW);
    const id = added[0].id;
    const notes = [
      ...setQuickCaptureNoteArchived(added, id, true),
      { id: "second", text: "Otra idea", createdAt: NOW.toISOString(), archived: false },
    ];
    const markdown = serializeQuickCaptureMarkdown(notes);
    expect(markdown).toContain("id: quick-capture");
    expect(markdown).toContain("## Activas");
    expect(markdown).toContain("## Archivadas");
    expect(parseQuickCaptureMarkdown(markdown)).toEqual([notes[1], notes[0]]);
  });

  it("ignores malformed notes and duplicate ids", () => {
    const markdown = `## Activas\n\n- <!-- qc:one --> Primera idea\n  - Creada: ${NOW.toISOString()}\n- <!-- qc:one --> Duplicada\n  - Creada: ${NOW.toISOString()}\n- <!-- qc:bad --> Sin fecha\n`;
    const notes = parseQuickCaptureMarkdown(markdown);
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toBe("Primera idea");
  });

  it("adds, archives, restores and removes archived notes", () => {
    const added = addQuickCaptureNote([], "Una idea", NOW);
    const id = added[0].id;
    const archived = setQuickCaptureNoteArchived(added, id, true);
    expect(archived[0].archived).toBe(true);
    const restored = setQuickCaptureNoteArchived(archived, id, false);
    expect(restored[0].archived).toBe(false);
    expect(removeArchivedQuickCaptureNotes(archived)).toEqual([]);
  });

  it("caps the project list", () => {
    let notes = parseQuickCaptureMarkdown("");
    for (let index = 0; index <= QUICK_CAPTURE_MAX_NOTES; index += 1) {
      notes = addQuickCaptureNote(notes, `Nota ${index}`, NOW);
    }
    expect(notes).toHaveLength(QUICK_CAPTURE_MAX_NOTES);
    expect(notes[0].text).toBe(`Nota ${QUICK_CAPTURE_MAX_NOTES}`);
  });
});
