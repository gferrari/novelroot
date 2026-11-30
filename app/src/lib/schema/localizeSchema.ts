import type { Dictionary } from "../../i18n/es";
import type {
  EntitySchema,
  FieldSpec,
  SectionSpec,
  SelectOption,
} from "./types";
import type { WorkspaceSchemas } from "./workspaceSchemas";

function valueAt(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => {
    if (typeof current !== "object" || current === null) return undefined;
    return (current as Record<string, unknown>)[key];
  }, root);
}

function schemaText(dictionary: Dictionary, path: string, fallback: string): string {
  const value = valueAt(dictionary, path);
  return typeof value === "string" && value.trim() ? value : fallback;
}

function localizeSchemaField(
  kind: EntitySchema["kind"],
  field: FieldSpec,
  dictionary: Dictionary,
): FieldSpec {
  const path = `schema.${kind}.fields.${field.key}`;
  return {
    ...field,
    label: schemaText(dictionary, `${path}.label`, field.label),
    ...(field.help ? { help: schemaText(dictionary, `${path}.help`, field.help) } : {}),
    ...(field.placeholder
      ? { placeholder: schemaText(dictionary, `${path}.placeholder`, field.placeholder) }
      : {}),
    ...(field.options ? { options: localizeOptions(field.options, dictionary) } : {}),
  };
}

function localizeSchemaSection(
  kind: EntitySchema["kind"],
  section: SectionSpec,
  dictionary: Dictionary,
): SectionSpec {
  // Project-authored labels and help are data, not application UI.
  if (section.custom) return section;
  const path = `schema.${kind}.sections.${section.key}`;
  return {
    ...section,
    label: schemaText(dictionary, `${path}.label`, section.label),
    ...(section.help ? { help: schemaText(dictionary, `${path}.help`, section.help) } : {}),
    ...(section.placeholder
      ? { placeholder: schemaText(dictionary, `${path}.placeholder`, section.placeholder) }
      : {}),
  };
}

/** Returns a presentation copy; persistence keys, headings and option values never change. */
export function localizeSchema(schema: EntitySchema, dictionary: Dictionary): EntitySchema {
  return {
    ...schema,
    label: schemaText(dictionary, `schema.${schema.kind}.label`, schema.label),
    singular: schemaText(dictionary, `schema.${schema.kind}.singular`, schema.singular),
    fields: schema.fields.map((field) => localizeSchemaField(schema.kind, field, dictionary)),
    sections: schema.sections.map((section) =>
      localizeSchemaSection(schema.kind, section, dictionary),
    ),
  };
}

export function localizeOptions(
  options: readonly SelectOption[],
  dictionary: Dictionary,
): SelectOption[] {
  return options.map((option) => ({
    ...option,
    label: schemaText(dictionary, `schema.options.${option.value}.label`, option.label),
    ...(option.description
      ? {
          description: schemaText(
            dictionary,
            `schema.options.${option.value}.description`,
            option.description,
          ),
        }
      : {}),
  }));
}

export function localizeWorkspaceSchemas(
  schemas: WorkspaceSchemas,
  dictionary: Dictionary,
): WorkspaceSchemas {
  return {
    scene: localizeSchema(schemas.scene, dictionary),
    character: localizeSchema(schemas.character, dictionary),
    voice: localizeSchema(schemas.voice, dictionary),
    location: localizeSchema(schemas.location, dictionary),
    note: localizeSchema(schemas.note, dictionary),
  };
}
