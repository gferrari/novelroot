import { describe, expect, it, vi } from "vitest";
import { buildValues, parseEntity, serializeEntity } from "../../../../core/src/document.ts";
import { DOCUMENT_SCHEMA } from "../../../../core/src/schema/schemas.ts";
import { validateEntityValues } from "../../../../core/src/project.ts";
import { createDocumentFile } from "./entity";

const io = vi.hoisted(() => ({
  writeNewText: vi.fn(),
  readText: vi.fn(),
  saveText: vi.fn(),
  listDir: vi.fn(),
  archiveFile: vi.fn(),
}));

vi.mock("../tauri", () => io);

describe("AUD-004 app document creation", () => {
  it("creates a schema-valid document with front-matter and a Document section", async () => {
    io.writeNewText.mockResolvedValue({
      path: "workspace/documents/guia.md",
      content: "",
      mtimeMs: 1,
      size: 0,
    });

    await createDocumentFile(
      "workspace/documents/guia.md",
      DOCUMENT_SCHEMA,
      'Guía "interna"',
      "guia-interna",
    );

    expect(io.writeNewText).toHaveBeenCalledTimes(1);
    const [path, content] = io.writeNewText.mock.calls[0] as [string, string];
    expect(path).toBe("workspace/documents/guia.md");
    expect(content).toContain("id: guia-interna");
    expect(content).toContain("type: document");
    expect(content).toContain('title: "Guía \\"interna\\""');
    expect(content).toContain("## Document");

    const parsed = parseEntity(content);
    const values = buildValues(parsed, DOCUMENT_SCHEMA, "guia-interna");
    expect(values).toMatchObject({ id: "guia-interna", title: 'Guía "interna"', body: "" });
    expect(validateEntityValues(DOCUMENT_SCHEMA, values, "documents/guia-interna.md")).toEqual([]);

    values.body = "Texto guardado después.";
    const saved = serializeEntity(parsed, DOCUMENT_SCHEMA, values);
    expect(buildValues(parseEntity(saved), DOCUMENT_SCHEMA, "guia-interna").body).toBe("Texto guardado después.");
  });
});
