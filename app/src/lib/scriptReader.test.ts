import { describe, expect, it } from "vitest";
import { parseScriptForReading } from "./scriptReader";

describe("script reading projection", () => {
  it("separates narration, dialogue and tagged production blocks", () => {
    const blocks = parseScriptForReading(`---
id: e1_3
---

# Sala de espera

Una luz se enciende en el pasillo.

**Alex:** ¿Qué indica la señal?

> [background] bg_test_room
> [sound] rain_loop
> [transition] fade
> [effect] camera_shake
`);
    expect(blocks).toEqual([
      { type: "narration", text: "Una luz se enciende en el pasillo." },
      { type: "dialogue", speaker: "Alex", text: "¿Qué indica la señal?" },
      { type: "background", value: "bg_test_room" },
      { type: "sound", value: "rain_loop" },
      { type: "transition", value: "fade" },
      { type: "effect", value: "camera_shake" },
    ]);
  });

  it("groups options under their choice and keeps target/flag metadata", () => {
    expect(
      parseScriptForReading(`> [choice] ¿Qué hacés?
> [option] Seguir -> e1_4 | flag: saw_light
> [option] Volver -> e1_2
`),
    ).toEqual([
      {
        type: "choice",
        text: "¿Qué hacés?",
        options: [
          { text: "Seguir", target: "e1_4", flag: "saw_light" },
          { text: "Volver", target: "e1_2", flag: undefined },
        ],
      },
    ]);
  });

  it("surfaces unknown tags and blockquotes instead of dropping them", () => {
    expect(parseScriptForReading(`> [custom] keep me
> Una nota cualquiera
`)).toEqual([
      { type: "unknown", text: "> [custom] keep me" },
      { type: "unknown", text: "> Una nota cualquiera" },
    ]);
  });

  it("keeps multi-line narration and ignores only the derived first H1", () => {
    expect(parseScriptForReading(`# Título

Primera línea
segunda línea

# Encabezado interno
`)).toEqual([
      { type: "narration", text: "Primera línea\nsegunda línea" },
      { type: "narration", text: "# Encabezado interno" },
    ]);
  });
});
