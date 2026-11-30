import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileDoc } from "../types";
import {
  buildCustomFieldsConfig,
  emptyCustomFieldDrafts,
  loadCustomFieldsDocument,
  parseCustomSections,
  saveCustomFieldsDocument,
  validateCustomFields,
  type CustomFieldDrafts,
} from "./customFields";
import { readText, saveText } from "../tauri";

vi.mock("../tauri", () => ({ readText: vi.fn(), saveText: vi.fn() }));

function configDoc(data: unknown, mtimeMs = 1): FileDoc {
  const content = JSON.stringify(data);
  return { path: "example/novelroot.json", content, mtimeMs, size: content.length };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("custom field configuration", () => {
  it("parses valid sections and ignores malformed entries", () => {
    expect(
      parseCustomSections([
        { key: "return", heading: "Return", label: "Retorno", type: "text", rows: 3 },
        { key: "missing-label", heading: "Broken", type: "text" },
        null,
      ]),
    ).toEqual([
      {
        key: "return",
        heading: "Return",
        label: "Retorno",
        type: "text",
        rows: 3,
        custom: true,
      },
    ]);
  });

  it("validates required values, duplicates, system collisions and anchors", () => {
    const drafts: CustomFieldDrafts = {
      ...emptyCustomFieldDrafts(),
      scene: [
        { key: "summary", heading: "Summary", label: "Duplicate", type: "text", custom: true },
        { key: "return", heading: "Return", label: "Retorno", type: "text", custom: true },
        { key: "return", heading: "Return", label: "Otra", type: "text", custom: true },
        { key: "bad key", heading: "", label: "", type: "text", custom: true, after: "gone" },
        { key: "rows", heading: "Rows", label: "Rows", type: "text", rows: 0, custom: true },
      ],
    };
    expect(validateCustomFields("scene", drafts.scene).map((issue) => issue.code)).toEqual([
      "systemKey",
      "duplicateKey",
      "duplicateHeading",
      "keyInvalid",
      "headingRequired",
      "labelRequired",
      "anchorInvalid",
      "rowsInvalid",
    ]);
  });

  it("preserves unknown config keys and entity kinds when fields are removed", () => {
    const drafts = {
      ...emptyCustomFieldDrafts(),
      character: [
        { key: "arc", heading: "Arc", label: "Arco", type: "text" as const, custom: true },
      ],
    };
    const output = buildCustomFieldsConfig(
      {
        name: "Example",
        unknown: { keep: true },
        customFields: { document: [{ key: "legacy", heading: "Legacy", label: "Legacy", type: "text" }] },
      },
      drafts,
    );
    expect(output.name).toBe("Example");
    expect(output.unknown).toEqual({ keep: true });
    expect(output.customFields).toEqual({
      document: [{ key: "legacy", heading: "Legacy", label: "Legacy", type: "text" }],
      character: [{ key: "arc", heading: "Arc", label: "Arco", type: "text", custom: true }],
    });
  });

  it("loads the canonical project config", async () => {
    vi.mocked(readText).mockResolvedValue(
      configDoc({ customFields: { scene: [{ key: "return", heading: "Return", label: "Retorno", type: "text" }] } }),
    );
    const loaded = await loadCustomFieldsDocument("example");
    expect(loaded.fields.scene[0].key).toBe("return");
    expect(loaded.data.customFields).toBeDefined();
  });

  it("refuses to save over an externally changed config", async () => {
    vi.mocked(readText).mockResolvedValue(configDoc({}, 2));
    const result = await saveCustomFieldsDocument("example", emptyCustomFieldDrafts(), 1);
    expect(result.kind).toBe("conflict");
    expect(saveText).not.toHaveBeenCalled();
  });

  it("writes through the existing atomic save boundary", async () => {
    vi.mocked(readText).mockResolvedValue(configDoc({ name: "Example" }, 4));
    vi.mocked(saveText).mockResolvedValue({ kind: "saved", mtimeMs: 5, backup: null });
    const drafts: CustomFieldDrafts = {
      ...emptyCustomFieldDrafts(),
      note: [{ key: "thread", heading: "Thread", label: "Hilo", type: "list", custom: true }],
    };
    const result = await saveCustomFieldsDocument("example", drafts, 4);
    expect(result.kind).toBe("saved");
    expect(saveText).toHaveBeenCalledWith(
      "example/novelroot.json",
      expect.stringContaining('"thread"'),
      4,
    );
  });
});
