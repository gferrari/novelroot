import { afterEach, describe, expect, it, vi } from "vitest";
import { AutosaveController } from "./autosave";
import {
  buildValues,
  parseEntity,
  valuesSignature,
} from "./schema/document";
import { saveEntity, type LoadedEntity } from "./schema/entity";
import { SCENE_SCHEMA } from "./schema/schemas";
import { readText } from "./tauri";
import { enqueueWrite } from "./writeQueue";

vi.mock("./writeQueue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./writeQueue")>();
  return { ...actual, enqueueWrite: vi.fn(actual.enqueueWrite) };
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("entity autosave persistence", () => {
  it("uses the write queue and preserves unknown content across repeated autosaves", async () => {
    vi.useFakeTimers();
    const path = "C:/NovelRoot-test/structure/autosave-scene.md";
    const source = `---
id: autosave-scene
type: scene
title: Original
chapter: 1
movement: sho
custom: keep me
---

# Original

## Summary

old summary

## Unknown

keep this
`;
    const values = buildValues(parseEntity(source), SCENE_SCHEMA, "autosave-scene");
    values.summary = "first autosave";
    let current: LoadedEntity = {
      doc: { path, content: source, mtimeMs: 1, size: source.length },
      values,
      signature: valuesSignature(values),
    };
    let dirty = true;
    let revision = 0;
    const controller = new AutosaveController({
      save: async () => {
        const result = await saveEntity(current, SCENE_SCHEMA, values);
        if (result.outcome.kind === "conflict") return "conflict";
        current = {
          doc: {
            ...current.doc,
            content: result.content,
            mtimeMs: result.outcome.mtimeMs,
            size: result.content.length,
          },
          values: result.values,
          signature: valuesSignature(result.values),
        };
        dirty = false;
        return "saved";
      },
      dirty: () => dirty,
      revision: () => revision,
      blocked: () => false,
    });

    controller.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enqueueWrite).toHaveBeenCalledTimes(1);
    expect(enqueueWrite).toHaveBeenCalledWith(path, expect.any(Function));

    values.summary = "second autosave";
    dirty = true;
    revision += 1;
    controller.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enqueueWrite).toHaveBeenCalledTimes(2);

    const disk = await readText(path);
    expect(disk.content).toContain("custom: keep me");
    expect(disk.content).toContain("## Unknown\n\nkeep this");
    expect(disk.content).toContain("## Summary\n\nsecond autosave");
    expect(disk.content.match(/custom: keep me/g)).toHaveLength(1);
    expect(disk.content.match(/## Unknown/g)).toHaveLength(1);
  });
});
