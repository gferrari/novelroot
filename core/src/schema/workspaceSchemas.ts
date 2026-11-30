import {
  customFieldsFromConfig,
  type CustomFieldConfig,
} from "./customFields.ts";
import {
  CHARACTER_SCHEMA,
  LOCATION_SCHEMA,
  NOTE_SCHEMA,
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "./schemas.ts";
import type { EntitySchema } from "./types.ts";

export type { CustomFieldConfig as CustomSectionConfig } from "./customFields.ts";
export { parseCustomSections } from "./customFields.ts";

export type WorkspaceSchemas = {
  scene: EntitySchema;
  character: EntitySchema;
  voice: EntitySchema;
  location: EntitySchema;
  note: EntitySchema;
};

export function extendEntitySchema(
  schema: EntitySchema,
  customSections: CustomFieldConfig[],
): EntitySchema {
  if (customSections.length === 0) return schema;
  const sections = [...schema.sections];
  const layout = [...(schema.layout ?? [])];

  for (const config of customSections) {
    const { after, before, ...section } = config;
    const anchor = after ?? before;
    const sectionIndex = anchor
      ? sections.findIndex((entry) => entry.key === anchor)
      : -1;
    if (sectionIndex >= 0) {
      sections.splice(sectionIndex + (after ? 1 : 0), 0, section);
    } else {
      sections.push(section);
    }

    const item = { type: "section" as const, key: section.key };
    const layoutIndex = anchor
      ? layout.findIndex(
          (entry) =>
            (entry.type === "section" || entry.type === "field") &&
            entry.key === anchor,
        )
      : -1;
    if (layoutIndex >= 0) {
      layout.splice(layoutIndex + (after ? 1 : 0), 0, item);
    } else {
      layout.push(item);
    }
  }

  return { ...schema, sections, layout };
}

export function parseWorkspaceConfig(content: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("La configuración del proyecto no es JSON válido.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("La configuración del proyecto debe contener un objeto JSON.");
  }
  return parsed;
}

export function workspaceSchemasFromConfig(value: unknown): WorkspaceSchemas {
  const fields = customFieldsFromConfig(value);
  return {
    scene: extendEntitySchema(SCENE_SCHEMA, fields.scene),
    character: extendEntitySchema(CHARACTER_SCHEMA, fields.character),
    voice: extendEntitySchema(VOICE_SCHEMA, fields.voice),
    location: extendEntitySchema(LOCATION_SCHEMA, fields.location),
    note: extendEntitySchema(NOTE_SCHEMA, fields.note),
  };
}
