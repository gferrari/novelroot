import { describe, expect, it } from "vitest";
import type { ScriptReaderBlock } from "./scriptReader";
import {
  groupTtsVoices,
  ttsAudioUrl,
  ttsSeconds,
  ttsSampleText,
  ttsSegmentsFromBlocks,
  ttsSpeakersWithoutVoice,
  ttsVoiceNames,
  type TtsVoice,
} from "./tts";

const voice = (name: string, language: string, locale: string): TtsVoice => ({
  id: `id-${name}`,
  name,
  language,
  locale,
  gender: "female",
  age: "Adult",
  description: "",
});

const blocks: ScriptReaderBlock[] = [
  { type: "narration", text: "La lluvia golpea la ventana." },
  { type: "background", value: "bg_casa" },
  { type: "dialogue", speaker: "Mara", text: "¿Hay alguien ahí?" },
  { type: "dialogue", speaker: "Ivo", text: "Solo yo." },
  { type: "sound", value: "sfx_lluvia" },
  {
    type: "choice",
    text: "¿Qué hacés?",
    options: [{ text: "Entrar", target: "e1_2" }, { text: "Esperar" }],
  },
  { type: "jump", target: "e1_2" },
];

describe("ttsSegmentsFromBlocks", () => {
  it("keeps only speakable text in order, mapping speakers to character ids", () => {
    const segments = ttsSegmentsFromBlocks(blocks, { mara: "mara", ivo: "ivo" });
    expect(segments.map((segment) => [segment.speaker, segment.text])).toEqual([
      ["", "La lluvia golpea la ventana."],
      ["mara", "¿Hay alguien ahí?"],
      ["ivo", "Solo yo."],
      ["", "¿Qué hacés?"],
      ["", "Entrar"],
      ["", "Esperar"],
    ]);
    expect(segments[1].speakerName).toBe("Mara");
  });

  it("keeps an unknown speaker out of the narration voice", () => {
    const segments = ttsSegmentsFromBlocks(
      [{ type: "dialogue", speaker: "???", text: "No entiendo." }],
      {},
    );
    expect(segments).toEqual([
      { speaker: "name:???", speakerName: "???", text: "No entiendo." },
    ]);
  });

  it("resolves a hidden speaker to the real character", () => {
    const segments = ttsSegmentsFromBlocks(
      [{ type: "dialogue", speaker: "Lyra réplica (???)", text: "Hola." }],
      { "lyra réplica": "lyra-replica" },
    );
    expect(segments).toEqual([
      { speaker: "lyra-replica", speakerName: "Lyra réplica", text: "Hola." },
    ]);
  });

  it("skips empty text", () => {
    expect(
      ttsSegmentsFromBlocks([{ type: "narration", text: "   " }], {}),
    ).toEqual([]);
  });
});

describe("ttsSpeakersWithoutVoice", () => {
  const segments = ttsSegmentsFromBlocks(blocks, { mara: "mara", ivo: "ivo" });

  it("lists speakers and narration that have no voice at all", () => {
    expect(
      ttsSpeakersWithoutVoice(segments, {
        characterVoices: {},
        defaultVoice: "",
        narratorVoice: "",
      }),
    ).toEqual(["Narración", "Mara", "Ivo"]);
  });

  it("accepts a default voice for everyone", () => {
    expect(
      ttsSpeakersWithoutVoice(segments, {
        characterVoices: {},
        defaultVoice: "Noa",
        narratorVoice: "",
      }),
    ).toEqual([]);
  });

  it("accepts per-character and narrator voices", () => {
    expect(
      ttsSpeakersWithoutVoice(segments, {
        characterVoices: { mara: "Candela", ivo: "Marcos" },
        defaultVoice: "",
        narratorVoice: "Noa",
      }),
    ).toEqual([]);
  });
});

describe("voice catalog helpers", () => {
  const voices = [
    voice("Noa", "es", "es-ES"),
    voice("Marcos", "es", "es-ES"),
    voice("Candela", "es", "es-MX"),
    voice("Juniper", "en", "en-US"),
  ];

  it("groups by locale and filters by language", () => {
    const groups = groupTtsVoices(voices, "es");
    expect(groups.map(([locale]) => locale)).toEqual(["es-ES", "es-MX"]);
    expect(groups[0][1].map((entry) => entry.name)).toEqual(["Noa", "Marcos"]);
  });

  it("lists every voice when no language is given", () => {
    expect(ttsVoiceNames(voices.flatMap((entry) => groupTtsVoices([entry], "")[0][1]))).toEqual([
      "Noa",
      "Marcos",
      "Candela",
      "Juniper",
    ]);
  });

  it("picks a sample phrase per language with a Spanish fallback", () => {
    expect(ttsSampleText("en")).toContain("voice test");
    expect(ttsSampleText("es-MX")).toContain("prueba de voz");
    expect(ttsSampleText("ja")).toBe(ttsSampleText("es"));
  });

  it("builds a data URL and a readable duration", () => {
    expect(ttsAudioUrl({ dataBase64: "AAAA", mime: "audio/wav" })).toBe(
      "data:audio/wav;base64,AAAA",
    );
    expect(ttsSeconds(0)).toBe("0:00");
    expect(ttsSeconds(65_000)).toBe("1:05");
    expect(ttsSeconds(3_600_000)).toBe("60:00");
  });
});
