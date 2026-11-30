import { describe, expect, it } from "vitest";
import {
  readSceneContextExpanded,
  sceneContextItems,
  sceneContextStorageKey,
  writeSceneContextExpanded,
} from "./sceneContext";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("scene context", () => {
  it("builds read-only context from scene values and resolves location labels", () => {
    expect(
      sceneContextItems(
        { location: "casa", locationDetail: "la puerta", time: "Noche", summary: "Resumen" },
        { casa: "Lugar de ejemplo" },
      ),
    ).toEqual([
      { key: "location", value: "Lugar de ejemplo" },
      { key: "locationDetail", value: "la puerta" },
      { key: "time", value: "Noche" },
    ]);
  });

  it("keeps unknown location ids instead of dropping them", () => {
    expect(sceneContextItems({ location: "custom-place" })[0].value).toBe("custom-place");
  });

  it("stores collapse state per normalized scene path", () => {
    const storage = memoryStorage();
    const key = sceneContextStorageKey("C:\\Workspace\\structure\\e1_1.md");
    expect(key).toBe(sceneContextStorageKey("c:/workspace/structure/e1_1.md"));
    expect(readSceneContextExpanded(storage, key)).toBe(false);
    writeSceneContextExpanded(storage, key, true);
    expect(readSceneContextExpanded(storage, key)).toBe(true);
    writeSceneContextExpanded(storage, key, false);
    expect(readSceneContextExpanded(storage, key)).toBe(false);
  });

  it("ignores unavailable or corrupt localStorage", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readSceneContextExpanded(blocked, "key")).toBe(false);
    expect(() => writeSceneContextExpanded(blocked, "key", false)).not.toThrow();
  });
});
