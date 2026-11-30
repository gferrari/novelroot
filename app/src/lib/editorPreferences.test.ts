import { describe, expect, it } from "vitest";
import {
  readContentWidth,
  readEdgeFadeStrength,
  readEditorFontMode,
  readFontScale,
  writeContentWidth,
  writeEdgeFadeStrength,
  writeEditorFontMode,
  writeFontScale,
} from "./editorPreferences";

describe("editor font preference", () => {
  it("defaults to mono and persists proportional mode", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(readEditorFontMode(storage)).toBe("mono");
    writeEditorFontMode(storage, "proportional");
    expect(readEditorFontMode(storage)).toBe("proportional");
    writeEditorFontMode(storage, "mono");
    expect(readEditorFontMode(storage)).toBe("mono");
  });

  it("persists the three edge fade strengths", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(readEdgeFadeStrength(storage)).toBe("faint");
    writeEdgeFadeStrength(storage, "clear");
    expect(readEdgeFadeStrength(storage)).toBe("clear");
    writeEdgeFadeStrength(storage, "soft");
    expect(readEdgeFadeStrength(storage)).toBe("soft");
    writeEdgeFadeStrength(storage, "faint");
    expect(readEdgeFadeStrength(storage)).toBe("faint");
  });

  it("persists content width and defaults to stretch", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(readContentWidth(storage)).toBe("stretch");
    writeContentWidth(storage, "full");
    expect(readContentWidth(storage)).toBe("full");
    writeContentWidth(storage, "stretch");
    expect(readContentWidth(storage)).toBe("stretch");
  });

  it("accepts only supported font scale steps", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(readFontScale(storage)).toBe(100);
    writeFontScale(storage, 125);
    expect(readFontScale(storage)).toBe(125);
    values.set("novelroot.font-scale", "133");
    expect(readFontScale(storage)).toBe(100);
    values.set("novelroot.font-scale", "no");
    expect(readFontScale(storage)).toBe(100);
  });

  it("ignores unavailable storage", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readEditorFontMode(storage)).toBe("mono");
    expect(() => writeEditorFontMode(storage, "proportional")).not.toThrow();
    expect(readEdgeFadeStrength(storage)).toBe("faint");
    expect(() => writeEdgeFadeStrength(storage, "faint")).not.toThrow();
    expect(readContentWidth(storage)).toBe("stretch");
    expect(() => writeContentWidth(storage, "full")).not.toThrow();
    expect(readFontScale(storage)).toBe(100);
    expect(() => writeFontScale(storage, 110)).not.toThrow();
  });
});
