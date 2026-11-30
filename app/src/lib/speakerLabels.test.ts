import { describe, expect, it } from "vitest";
import {
  buildSpeakerColors,
  normalizeCharacterColor,
  normalizeSpeakerName,
  speakerColor,
  speakerHue,
  speakerLabelAt,
} from "./speakerLabels";

describe("speaker labels", () => {
  it("finds bold character labels and their exact ranges", () => {
    expect(speakerLabelAt("**Alex:** Hola.")).toEqual({ name: "alex", from: 2, to: 7 });
    expect(speakerLabelAt("  - **Nora réplica:** No.")).toEqual({
      name: "nora réplica",
      from: 6,
      to: 19,
    });
    expect(speakerLabelAt("Alex: Hola.")).toBeNull();
    expect(speakerLabelAt("## **Alex:**")).toBeNull();
  });

  it("normalizes accents/case consistently for stable colours", () => {
    expect(normalizeSpeakerName(" **Casey:** ")).toBe("casey");
    const first = speakerHue("Nora réplica");
    expect(speakerHue("nora RÉPLICA")).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(360);
    expect(speakerColor("Nora réplica")).toContain(`hsl(${first}`);
  });

  it("assigns a distinct stable colour to every known character", () => {
    const entries = ["alex", "nora", "milo", "casey", "robin", "jade", "remy", "owen"].map(
      (name) => ({ key: name, name }),
    );
    const colors = buildSpeakerColors(entries);
    expect(new Set(Object.values(colors)).size).toBe(entries.length);
    expect(buildSpeakerColors(entries.slice().reverse())).toEqual(colors);
  });

  it("lets an explicit safe character colour win", () => {
    const colors = buildSpeakerColors([{ key: "casey", name: "Casey", color: "#ff8800" }]);
    expect(colors.casey).toBe("#ff8800");
  });

  it("accepts only safe hex colours from character front-matter", () => {
    expect(normalizeCharacterColor("#5eead4")).toBe("#5eead4");
    expect(normalizeCharacterColor(" #abc ")).toBe("#abc");
    expect(normalizeCharacterColor("#12345678")).toBe("#12345678");
    expect(normalizeCharacterColor("red; background: url(x)")).toBeNull();
    expect(normalizeCharacterColor(42)).toBeNull();
  });
});
