import { describe, expect, it } from "vitest";
import { buildValues, parseEntity, serializeEntity } from "../../../../core/src/document.ts";
import {
  BIBLE_SCHEMA,
  CHARACTER_SCHEMA,
  DOCUMENT_SCHEMA,
  LOCATION_SCHEMA,
  MOVEMENT_OPTIONS,
  NOTE_SCHEMA,
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "../../../../core/src/schema/schemas.ts";
import type { EntitySchema } from "./types";
import { en } from "../../i18n/en";
import { es } from "../../i18n/es";
import { zhCN } from "../../i18n/zh-CN";
import { localizeOptions, localizeSchema } from "./localizeSchema";

const schemas: EntitySchema[] = [
  SCENE_SCHEMA,
  CHARACTER_SCHEMA,
  VOICE_SCHEMA,
  LOCATION_SCHEMA,
  NOTE_SCHEMA,
  BIBLE_SCHEMA,
  DOCUMENT_SCHEMA,
];

function persistenceShape(schema: EntitySchema) {
  return {
    kind: schema.kind,
    folder: schema.folder,
    titleKey: schema.titleKey,
    syncTitle: schema.syncTitle,
    layout: schema.layout,
    fields: schema.fields.map((field) => ({
      key: field.key,
      type: field.type,
      ref: field.ref,
      required: field.required,
      hidden: field.hidden,
      derived: field.derived,
      removeWhenEmpty: field.removeWhenEmpty,
      options: field.options?.map((option) => ({
        value: option.value,
        tone: option.tone,
      })),
    })),
    sections: schema.sections.map((section) => ({
      key: section.key,
      heading: section.heading,
      type: section.type,
      listStyle: section.listStyle,
      custom: section.custom,
    })),
  };
}

function dictionaryValue(dictionary: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => {
    if (typeof current !== "object" || current === null) return undefined;
    return (current as Record<string, unknown>)[key];
  }, dictionary);
}

describe("schema localization", () => {
  it("translates labels, help, placeholders, singulars and option copy", () => {
    const scene = localizeSchema(SCENE_SCHEMA, en);
    expect(scene.label).toBe("Scenes");
    expect(scene.singular).toBe("Scene");
    expect(scene.fields.find((field) => field.key === "title")?.label).toBe("Title");
    expect(scene.fields.find((field) => field.key === "route")?.help).toContain("Map lane");
    expect(scene.fields.find((field) => field.key === "locationDetail")?.placeholder).toContain("hallway");
    expect(scene.sections.find((section) => section.key === "beats")?.help).toBe("One step per line.");
    expect(localizeOptions(MOVEMENT_OPTIONS, en)[0]).toMatchObject({
      value: "ki",
      label: "Ki",
      description: "introduces the world and what is at stake",
    });
    expect(localizeSchema(SCENE_SCHEMA, zhCN).singular).toBe("场景");
  });

  it("has translated copy for every built-in field, section and option", () => {
    for (const dictionary of [en, zhCN]) {
      for (const schema of schemas) {
        expect(dictionaryValue(dictionary, `schema.${schema.kind}.label`)).toBeTruthy();
        expect(dictionaryValue(dictionary, `schema.${schema.kind}.singular`)).toBeTruthy();
        for (const field of schema.fields) {
          const path = `schema.${schema.kind}.fields.${field.key}`;
          expect(dictionaryValue(dictionary, `${path}.label`), path).toBeTruthy();
          if (field.help) expect(dictionaryValue(dictionary, `${path}.help`), path).toBeTruthy();
          if (field.placeholder) expect(dictionaryValue(dictionary, `${path}.placeholder`), path).toBeTruthy();
          for (const option of field.options ?? []) {
            const optionPath = `schema.options.${option.value}`;
            expect(dictionaryValue(dictionary, `${optionPath}.label`), optionPath).toBeTruthy();
            if (option.description) {
              expect(dictionaryValue(dictionary, `${optionPath}.description`), optionPath).toBeTruthy();
            }
          }
        }
        for (const section of schema.sections) {
          const path = `schema.${schema.kind}.sections.${section.key}`;
          expect(dictionaryValue(dictionary, `${path}.label`), path).toBeTruthy();
          if (section.help) expect(dictionaryValue(dictionary, `${path}.help`), path).toBeTruthy();
          if (section.placeholder) expect(dictionaryValue(dictionary, `${path}.placeholder`), path).toBeTruthy();
        }
      }
    }
  });

  it("never changes persistence keys, headings, folders, values, tones or layout", () => {
    for (const schema of schemas) {
      expect(persistenceShape(localizeSchema(schema, en))).toEqual(persistenceShape(schema));
      expect(persistenceShape(localizeSchema(schema, zhCN))).toEqual(persistenceShape(schema));
    }
    expect(localizeOptions(MOVEMENT_OPTIONS, en).map((option) => option.value)).toEqual(
      MOVEMENT_OPTIONS.map((option) => option.value),
    );
  });

  it("does not mutate the core schema or translate project custom fields", () => {
    const before = JSON.stringify(SCENE_SCHEMA);
    const custom = {
      key: "return",
      heading: "Return",
      label: "Retorno",
      help: "Texto del proyecto",
      type: "text" as const,
      custom: true,
    };
    const schema = { ...SCENE_SCHEMA, sections: [...SCENE_SCHEMA.sections, custom] };
    const localized = localizeSchema(schema, en);
    expect(JSON.stringify(SCENE_SCHEMA)).toBe(before);
    expect(localized.sections[localized.sections.length - 1]).toBe(custom);
    expect(localized.sections[localized.sections.length - 1]?.heading).toBe("Return");
  });

  it("serializes identical Markdown with the base and localized schemas", () => {
    const source = [
      "---",
      "id: e1_4",
      "title: Escena",
      "---",
      "",
      "# Escena",
      "",
      "## Summary",
      "",
      "Resumen existente.",
      "",
      "## Unknown",
      "",
      "Conservar este texto.",
      "",
    ].join("\n");
    const parsed = parseEntity(source);
    const values = buildValues(parsed, SCENE_SCHEMA, "e1_4");
    values.title = "Escena 2";
    expect(serializeEntity(parsed, localizeSchema(SCENE_SCHEMA, en), values)).toBe(
      serializeEntity(parsed, SCENE_SCHEMA, values),
    );
  });

  it("falls back to the Spanish schema copy for a missing translation", () => {
    const dictionary = { ...en, schema: { ...en.schema, scene: { ...en.schema.scene, singular: "" } } };
    expect(localizeSchema(SCENE_SCHEMA, dictionary).singular).toBe(es.schema.scene.singular);
  });
});
