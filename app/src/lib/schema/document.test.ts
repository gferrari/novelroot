import { describe, expect, it } from "vitest";
import {
  buildValues,
  createEntityContent,
  parseEntity,
  parseList,
  sceneIdFromTitle,
  serializeEntity,
  slugify,
  uniqueId,
  valuesSignature,
} from "./document";
import { CHARACTER_SCHEMA, SCENE_SCHEMA, VOICE_SCHEMA } from "./schemas";

const SCENE = `---
id: e1_4
type: scene
title: "1.4 El umbral"
chapter: 1
movement: sho
location: "Lugar de prueba"
time: "23:00"
deaths: 0
background: bg_test_room
custom: keep me
---

# 1.4 El umbral

## Summary
old summary

## Wants
old wants

## Beats
1. one
2. two

## Unknown
keep this
`;

const VOICE = `---
id: speaker
type: voice
character: speaker
---

# Speaker

## Tone
old tone
`;

describe("parseEntity", () => {
  it("reads front-matter, preamble and level-2 sections", () => {
    const parsed = parseEntity(SCENE);
    expect(parsed.frontMatter.find((entry) => entry.key === "id")?.value).toBe("e1_4");
    expect(parsed.preamble).toContain("# 1.4 El umbral");
    expect(parsed.sections.map((section) => section.heading)).toEqual([
      "Summary",
      "Wants",
      "Beats",
      "Unknown",
    ]);
  });

  it("parses bullet and numbered lists", () => {
    expect(parseList("- one\n- two")).toEqual(["one", "two"]);
    expect(parseList("1. one\n2. two")).toEqual(["one", "two"]);
  });
});

describe("serializeEntity", () => {
  it("updates only touched fields and preserves unknown content", () => {
    const parsed = parseEntity(SCENE);
    const values = buildValues(parsed, SCENE_SCHEMA, "e1_4");
    values.summary = "new summary";
    values.beats = ["one", "two", "three"];

    const output = serializeEntity(parsed, SCENE_SCHEMA, values);

    expect(output).toContain("custom: keep me");
    expect(output).toContain("## Unknown\nkeep this");
    expect(output).toContain("## Summary\n\nnew summary");
    expect(output).toContain("3. three");
    expect(output).toContain('title: "1.4 El umbral"');
  });

  it("is idempotent on a second save", () => {
    const parsed = parseEntity(SCENE);
    const values = buildValues(parsed, SCENE_SCHEMA, "e1_4");
    values.summary = "new summary";

    const first = serializeEntity(parsed, SCENE_SCHEMA, values);
    const reparsed = parseEntity(first);
    const second = serializeEntity(
      reparsed,
      SCENE_SCHEMA,
      buildValues(reparsed, SCENE_SCHEMA, "e1_4"),
    );

    expect(second).toBe(first);
  });

  it("keeps a removed custom section in existing Markdown", () => {
    const extended = {
      ...SCENE_SCHEMA,
      sections: [
        ...SCENE_SCHEMA.sections,
        { key: "return", heading: "Return", label: "Retorno", type: "text" as const },
      ],
    };
    const values = buildValues(parseEntity(SCENE), extended, "e1_4");
    values.return = "manual custom prose";
    const withCustom = serializeEntity(parseEntity(SCENE), extended, values);

    const baseValues = buildValues(parseEntity(withCustom), SCENE_SCHEMA, "e1_4");
    baseValues.summary = "saved after removing the custom field";
    const afterRemoval = serializeEntity(parseEntity(withCustom), SCENE_SCHEMA, baseValues);

    expect(afterRemoval).toContain("## Return\n\nmanual custom prose");
    expect(afterRemoval).toContain("custom: keep me");
    expect(afterRemoval).toContain("## Unknown\nkeep this");
  });

  it("removes an optional asset key when its field is cleared", () => {
    const parsed = parseEntity(`---
id: casey
type: character
name: Casey
portrait: media/characters/char_casey_portrait.png
---

# Casey
`);
    const values = buildValues(parsed, CHARACTER_SCHEMA, "casey");
    values.portrait = "";

    const output = serializeEntity(parsed, CHARACTER_SCHEMA, values);

    expect(output).not.toContain("portrait:");
    expect(output).toContain("name: Casey");
  });

  it("does not rewrite the voice heading with the foreign-key id", () => {
    const parsed = parseEntity(VOICE);
    const values = buildValues(parsed, VOICE_SCHEMA, "speaker");
    values.tone = "new tone";

    const output = serializeEntity(parsed, VOICE_SCHEMA, values);

    expect(output).toContain("# Speaker");
    expect(output).not.toContain("# speaker");
    expect(output).toContain("character: speaker");
    expect(output).toContain("## Tone\n\nnew tone");
  });
});

describe("createEntityContent", () => {
  it("builds a complete entity from the schema", () => {
    const output = createEntityContent(
      SCENE_SCHEMA,
      {
        title: "1.5 Nueva escena",
        chapter: "1",
        movement: "sho",
        time: "Noche",
        deaths: "0",
      },
      "e1_5",
      "1.5 Nueva escena",
    );

    expect(output).toContain("id: e1_5");
    expect(output).toContain("type: scene");
    expect(output).toContain("# 1.5 Nueva escena");
    expect(output).toContain("## Summary");
    expect(output).toContain("## Beats");
  });
});

describe("ids and signatures", () => {
  it("derives scene ids from the leading number", () => {
    expect(sceneIdFromTitle("1.5 La sala / El teléfono")).toBe("e1_5");
    expect(sceneIdFromTitle("Prólogo")).toBe("e_prologo");
  });

  it("slugifies accents and avoids collisions", () => {
    expect(slugify("Nora réplica")).toBe("nora-replica");
    expect(uniqueId("alex", ["alex", "alex-2"])).toBe("alex-3");
  });

  it("produces a stable value signature regardless of key order", () => {
    expect(valuesSignature({ b: "x", a: "y" })).toBe(
      valuesSignature({ a: "y", b: "x" }),
    );
  });
});
