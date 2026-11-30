import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AutosaveController,
  flushAllAutosaves,
  registerAutosave,
  type AutosaveResult,
} from "./autosave";

function deferred() {
  let resolve!: (value: AutosaveResult) => void;
  const promise = new Promise<AutosaveResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("AutosaveController", () => {
  it("debounces for one second after the last edit", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.schedule();
    await vi.advanceTimersByTimeAsync(600);
    controller.schedule();
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flushes immediately and cancels the pending debounce", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.schedule();
    await expect(controller.flush()).resolves.toBe("saved");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("never schedules or flushes while paused in Lectura", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.configure(true, true, false);
    controller.schedule();
    await expect(controller.flush()).resolves.toBe("skipped");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it("blocks manual and forced saves while paused in Lectura", async () => {
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.configure(true, true, false);
    await expect(controller.save()).resolves.toBe("skipped");
    await expect(controller.save(true)).resolves.toBe("skipped");
    expect(save).not.toHaveBeenCalled();
  });

  it("flushes when a view or panel becomes inactive", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.schedule();
    controller.configure(true, false, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not flush an inactive editor on ambient events, but does on dispose", async () => {
    vi.useFakeTimers();
    let dirty = false;
    const save = vi.fn(async () => {
      dirty = false;
      return "saved" as const;
    });
    const controller = new AutosaveController({
      save,
      dirty: () => dirty,
      revision: () => 0,
      blocked: () => false,
    });

    dirty = true;
    controller.configure(true, false, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);

    dirty = true;
    await expect(controller.flush()).resolves.toBe("skipped");
    expect(save).toHaveBeenCalledTimes(1);
    await expect(controller.dispose()).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("keeps an explicit discard closed until the author edits again", async () => {
    vi.useFakeTimers();
    let revision = 0;
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => revision,
      blocked: () => false,
    });

    controller.schedule();
    controller.discard();
    await expect(controller.dispose()).resolves.toBe("skipped");
    expect(save).not.toHaveBeenCalled();

    revision += 1;
    controller.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flushes on dispose so closing an editor cannot drop a pending edit", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.schedule();
    await expect(controller.dispose()).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("surfaces a rejected save without retrying in a tight loop", async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => {
      throw new Error("disk full");
    });
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => false,
    });

    controller.schedule();
    await expect(controller.flush()).resolves.toBe("error");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("pauses on conflict until an explicit forced overwrite", async () => {
    vi.useFakeTimers();
    let blocked = false;
    const save = vi.fn(async () => "saved" as const);
    const controller = new AutosaveController({
      save,
      dirty: () => true,
      revision: () => 0,
      blocked: () => blocked,
    });

    blocked = true;
    controller.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
    await expect(controller.flush()).resolves.toBe("conflict");
    expect(save).not.toHaveBeenCalled();

    await expect(controller.save(true)).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("coalesces a manual save with an automatic flush", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let dirty = true;
    const save = vi.fn(async () => {
      const result = await gate.promise;
      dirty = false;
      return result;
    });
    const controller = new AutosaveController({
      save,
      dirty: () => dirty,
      revision: () => 0,
      blocked: () => false,
    });

    const manual = controller.save();
    const flush = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    gate.resolve("saved");
    await expect(manual).resolves.toBe("saved");
    await expect(flush).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("serializes multiple manual waiters without a duplicate write", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let dirty = true;
    const save = vi.fn(async () => {
      const result = await gate.promise;
      dirty = false;
      return result;
    });
    const controller = new AutosaveController({
      save,
      dirty: () => dirty,
      revision: () => 0,
      blocked: () => false,
    });

    const first = controller.save();
    const second = controller.save();
    const third = controller.save();
    await vi.advanceTimersByTimeAsync(0);
    gate.resolve("saved");
    await expect(Promise.all([first, second, third])).resolves.toEqual([
      "saved",
      "saved",
      "saved",
    ]);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("reports the post-flush dirty state without waiting for a React render", async () => {
    let dirty = true;
    const unregister = registerAutosave(
      async () => {
        dirty = false;
        return "saved";
      },
      () => dirty,
      () => {
        dirty = false;
      },
    );

    await expect(flushAllAutosaves()).resolves.toEqual({
      results: ["saved"],
      dirty: false,
    });
    unregister();
  });

  it("writes the newest edits if typing continues during an in-flight save", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let dirty = true;
    let revision = 0;
    const save = vi
      .fn<() => Promise<AutosaveResult>>()
      .mockImplementationOnce(() => gate.promise)
      .mockImplementationOnce(async () => {
        dirty = false;
        return "saved";
      });
    const controller = new AutosaveController({
      save,
      dirty: () => dirty,
      revision: () => revision,
      blocked: () => false,
    });

    const flush = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    dirty = true;
    revision += 1;
    gate.resolve("saved");
    await expect(flush).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(2);

    dirty = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
