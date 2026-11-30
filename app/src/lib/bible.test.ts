import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadBibleSynopsis } from "./bible";
import { readText } from "./tauri";

vi.mock("./tauri", () => ({ readText: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe("Bible synopsis", () => {
  it("reads only the canonical synopsis section", async () => {
    vi.mocked(readText).mockResolvedValue({
      path: "w/bible/biblia.md",
      content: "---\nid: biblia\ntype: bible\ntitle: Biblia\n---\n\n# Biblia\n\n## Synopsis\n\nUna sinopsis.\n\n## Summary\n\nUn resumen.\n",
      mtimeMs: 1,
      size: 10,
    });
    await expect(loadBibleSynopsis("w")).resolves.toBe("Una sinopsis.");
  });

  it("is empty when the project has no Bible", async () => {
    vi.mocked(readText).mockRejectedValue(new Error("missing"));
    await expect(loadBibleSynopsis("w")).resolves.toBe("");
  });
});
