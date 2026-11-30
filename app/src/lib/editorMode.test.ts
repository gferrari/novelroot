import { describe, expect, it, vi } from "vitest";
import { leaveEditableMode, type UnsavedLeavePrompt } from "./editorMode";

const prompt: UnsavedLeavePrompt = {
  title: "Unsaved",
  body: "Leave without saving?",
  confirmLabel: "Leave",
  tone: "danger",
};

function editor(dirty: boolean) {
  return {
    dirty,
    cancel: vi.fn(),
    discard: vi.fn(),
    wait: vi.fn(async () => "skipped"),
    reload: vi.fn(async () => undefined),
  };
}

describe("AUD-010 leaving edit mode for Lectura", () => {
  it("asks before discarding and reloads the disk version after confirmation", async () => {
    const target = editor(true);
    const confirm = vi.fn(async () => true);

    await expect(leaveEditableMode(target, confirm, prompt)).resolves.toBe(true);

    expect(confirm).toHaveBeenCalledWith(prompt);
    expect(target.discard).toHaveBeenCalledTimes(1);
    expect(target.reload).toHaveBeenCalledTimes(1);
  });

  it("keeps the dirty buffer when the author cancels", async () => {
    const target = editor(true);
    const confirm = vi.fn(async () => false);

    await expect(leaveEditableMode(target, confirm, prompt)).resolves.toBe(false);

    expect(target.discard).not.toHaveBeenCalled();
    expect(target.reload).not.toHaveBeenCalled();
  });

  it("cancels pending autosave without reloading a clean buffer", async () => {
    const target = editor(false);
    const confirm = vi.fn(async () => true);

    await expect(leaveEditableMode(target, confirm, prompt)).resolves.toBe(true);

    expect(confirm).not.toHaveBeenCalled();
    expect(target.discard).toHaveBeenCalledTimes(1);
    expect(target.reload).not.toHaveBeenCalled();
  });
});
