import { describe, expect, it } from "vitest";
import { enqueueWrite } from "./writeQueue";

function deferred() {
  let resolve!: () => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("enqueueWrite", () => {
  it("serializes mutations to the same file", async () => {
    const gate = deferred();
    const order: string[] = [];

    const first = enqueueWrite("C:\\Workspace\\scene.md", async () => {
      order.push("first:start");
      await gate.promise;
      order.push("first:end");
    });
    const second = enqueueWrite("c:/workspace/SCENE.md", async () => {
      order.push("second");
    });

    await tick();
    expect(order).toEqual(["first:start"]);
    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(["first:start", "first:end", "second"]);
  });

  it("lets different files proceed independently", async () => {
    const gate = deferred();
    const order: string[] = [];

    const first = enqueueWrite("a.md", async () => {
      order.push("a:start");
      await gate.promise;
      order.push("a:end");
    });
    const second = enqueueWrite("b.md", async () => {
      order.push("b");
    });

    await tick();
    expect(order).toEqual(["a:start", "b"]);
    gate.resolve();
    await Promise.all([first, second]);
  });

  it("does not let a rejected write block the next one", async () => {
    const order: string[] = [];
    const first = enqueueWrite("a.md", async () => {
      order.push("first");
      throw new Error("failed");
    });
    const second = enqueueWrite("a.md", async () => {
      order.push("second");
    });

    await expect(first).rejects.toThrow("failed");
    await second;
    expect(order).toEqual(["first", "second"]);
  });
});
