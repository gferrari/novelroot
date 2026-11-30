import { describe, expect, it } from "vitest";
import { SCENE_SCHEMA } from "./schemas";
import { extendEntitySchema } from "./workspaceSchemas";

describe("workspace custom sections", () => {
  it("adds project sections after their anchors without mutating the base schema", () => {
    const extended = extendEntitySchema(SCENE_SCHEMA, [
      {
        key: "return",
        heading: "Return",
        label: "Retorno",
        type: "text",
        rows: 3,
        custom: true,
        after: "promise",
      },
      {
        key: "afterReturn",
        heading: "After the return",
        label: "Después del retorno",
        type: "text",
        rows: 3,
        custom: true,
        after: "return",
      },
    ]);

    expect(SCENE_SCHEMA.sections.some((section) => section.key === "return")).toBe(false);
    expect(extended.sections.some((section) => section.key === "return")).toBe(true);
    const keys = extended.layout?.map((item) => ("key" in item ? item.key : ""));
    expect(keys?.indexOf("return")).toBe((keys?.indexOf("promise") ?? -1) + 1);
    expect(keys?.indexOf("afterReturn")).toBe((keys?.indexOf("return") ?? -1) + 1);
  });

  it("returns the original schema when there are no custom sections", () => {
    expect(extendEntitySchema(SCENE_SCHEMA, [])).toBe(SCENE_SCHEMA);
  });
});
