import { describe, expect, it } from "vitest";
import { normalizeEditorContent } from "./editorContent";

describe("normalizeEditorContent", () => {
  it("normalizes Windows and old-Mac line endings", () => {
    expect(normalizeEditorContent("a\r\nb\rc\n")).toBe("a\nb\nc\n");
  });

  it("leaves an already normalized document unchanged", () => {
    expect(normalizeEditorContent("a\nb\n")).toBe("a\nb\n");
  });
});
