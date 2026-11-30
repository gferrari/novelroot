import { describe, expect, it, vi } from "vitest";
import type { FileDoc, SaveOutcome } from "./types";
import {
  firstHeading,
  guardScriptHeadingChange,
  replaceFirstHeading,
  scenePathForScript,
  syncScriptHeading,
} from "./scriptTitle";

function doc(content: string, mtimeMs = 1): FileDoc {
  return { path: "script/e1_1.md", content, mtimeMs, size: content.length };
}

describe("script title", () => {
  it("maps only script paths to their scene file", () => {
    expect(scenePathForScript("C:/Workspace/script/e1_1.md")).toBe(
      "C:/Workspace/structure/e1_1.md",
    );
    expect(scenePathForScript("C:\\Workspace\\script\\e1_1.md")).toBe(
      "C:\\Workspace\\structure\\e1_1.md",
    );
    expect(scenePathForScript("C:/Workspace/documents/script.md")).toBeNull();
  });

  it("replaces only the first H1 and preserves front-matter and unknown sections", () => {
    const source = `---
custom: keep me
---

# Old title

## Unknown

keep this

# Another heading
`;
    const output = replaceFirstHeading(source, "New title");
    expect(output).toContain("custom: keep me");
    expect(output).toContain("# New title\n\n## Unknown\n\nkeep this");
    expect(output).toContain("# Another heading");
    expect(firstHeading(output)).toBe("New title");
  });

  it("inserts a missing H1 after front-matter without rewriting the body", () => {
    const source = "---\r\ntype: scene\r\n---\r\n\r\nBody text\r\n";
    const output = replaceFirstHeading(source, "Title");
    expect(output).toBe("---\r\ntype: scene\r\n---\r\n# Title\r\n\r\nBody text\r\n");
    expect(output.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("blocks manual H1 changes but allows body edits", () => {
    const current = "# Canonical\n\nBody";
    expect(guardScriptHeadingChange(current, "# Canonical\n\nNew body", "Canonical")).toEqual({
      content: "# Canonical\n\nNew body",
      blocked: false,
    });
    expect(guardScriptHeadingChange(current, "# Manual\n\nNew body", "Canonical")).toEqual({
      content: "# Canonical\n\nNew body",
      blocked: true,
    });
    expect(guardScriptHeadingChange(current, "Body without heading", "Canonical").blocked).toBe(
      true,
    );
  });

  it("re-reads and retries on a race without losing an external body edit", async () => {
    const readText = vi
      .fn<() => Promise<FileDoc>>()
      .mockResolvedValueOnce(doc("# Old\n\nOriginal body", 1))
      .mockResolvedValueOnce(doc("# Old\n\nExternal body", 2));
    const saveText = vi
      .fn<(path: string, content: string, expected: number | null) => Promise<SaveOutcome>>()
      .mockResolvedValueOnce({ kind: "conflict", currentMtimeMs: 2 })
      .mockResolvedValueOnce({ kind: "saved", mtimeMs: 3, backup: null });

    await syncScriptHeading("script/e1_1.md", "Canonical", { readText, saveText });

    expect(readText).toHaveBeenCalledTimes(2);
    expect(saveText).toHaveBeenNthCalledWith(1, "script/e1_1.md", "# Canonical\n\nOriginal body", 1);
    expect(saveText).toHaveBeenNthCalledWith(2, "script/e1_1.md", "# Canonical\n\nExternal body", 2);
  });

  it("does not write when the derived heading already matches", async () => {
    const readText = vi.fn(async () => doc("# Canonical\n\nBody", 4));
    const saveText = vi.fn();
    await syncScriptHeading("script/e1_1.md", "Canonical", { readText, saveText });
    expect(saveText).not.toHaveBeenCalled();
  });

  it("stops after repeated external conflicts instead of overwriting", async () => {
    let mtime = 1;
    const readText = vi.fn(async () => {
      mtime += 1;
      return doc(`# Old\n\nExternal ${mtime}`, mtime);
    });
    const saveText = vi.fn(async () => ({ kind: "conflict" as const, currentMtimeMs: mtime }));

    await expect(syncScriptHeading("script/e1_1.md", "Canonical", { readText, saveText })).rejects.toThrow(
      "volvió a cambiar",
    );
    expect(saveText).toHaveBeenCalledTimes(3);
  });
});
