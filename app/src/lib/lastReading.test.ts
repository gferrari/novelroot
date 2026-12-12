import { describe, expect, it } from "vitest";
import { clearLastReading, readLastReading, saveLastReading } from "./lastReading";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe("last reading memory", () => {
  it("round-trips per workspace", () => {
    const storage = memoryStorage();
    saveLastReading(storage, "D:\\Novelas\\Uno", "D:/Novelas/Uno/script/e1_1.md");
    expect(readLastReading(storage, "D:\\Novelas\\Uno")?.path).toBe(
      "D:/Novelas/Uno/script/e1_1.md",
    );
    expect(readLastReading(storage, "D:\\Novelas\\Dos")).toBeNull();
  });

  it("ignores corrupt entries and survives blocked storage", () => {
    const storage = memoryStorage({ "novelroot.lastReading.v1.a": "not json" });
    expect(readLastReading(storage, "a")).toBeNull();
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readLastReading(blocked, "a")).toBeNull();
    expect(() => saveLastReading(blocked, "a", "x")).not.toThrow();
    expect(() => clearLastReading(blocked, "a")).not.toThrow();
  });

  it("clears the entry", () => {
    const storage = memoryStorage();
    saveLastReading(storage, "ws", "script/e1_1.md");
    clearLastReading(storage, "ws");
    expect(readLastReading(storage, "ws")).toBeNull();
  });
});
