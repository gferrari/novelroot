import { describe, expect, it, vi } from "vitest";
import { assignEntityMediaReference } from "./entityMediaReference";

describe("AUD-005 Media reference assignment", () => {
  it.each(["portrait", "background"])("keeps the loaded mtime guard for %s", async (key) => {
    const values = { id: "item", name: "Item", [key]: "media/old.png", unrelated: "keep" };
    const setValue = vi.fn();
    const save = vi.fn(async (_force?: boolean, _values?: unknown) => undefined);
    const editor = { values, setValue, save };

    await assignEntityMediaReference(editor, key, "media/new.png");

    expect(setValue).toHaveBeenCalledWith(key, "media/new.png");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(false, {
      ...values,
      [key]: "media/new.png",
    });
    expect(save.mock.calls[0][0]).not.toBe(true);
  });

  it("does not retry with force when the guarded save reports a conflict", async () => {
    let state: "idle" | "conflict" = "idle";
    const save = vi.fn(async () => {
      state = "conflict";
    });
    const editor = {
      values: { id: "item", portrait: "media/old.png" },
      setValue: vi.fn(),
      save,
    };

    await assignEntityMediaReference(editor, "portrait", "media/new.png");

    expect(state).toBe("conflict");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(false, {
      id: "item",
      portrait: "media/new.png",
    });
  });
});
