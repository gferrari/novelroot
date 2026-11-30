import {
  CHARACTER_SCHEMA,
  LOCATION_SCHEMA,
  NOTE_SCHEMA,
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "./schemas.ts";
import type { EntitySchema, SectionSpec, SectionType } from "./types.ts";

export const CUSTOM_FIELD_KINDS = ["scene", "character", "voice", "location", "note"] as const;
export type CustomFieldKind = (typeof CUSTOM_FIELD_KINDS)[number];

export type CustomFieldConfig = SectionSpec & {
  after?: string;
  before?: string;
};

export type CustomFieldValidationCode =
  | "keyRequired"
  | "keyInvalid"
  | "headingRequired"
  | "labelRequired"
  | "typeInvalid"
  | "duplicateKey"
  | "systemKey"
  | "duplicateHeading"
  | "rowsInvalid"
  | "anchorInvalid";

export type CustomFieldValidationIssue = {
  index: number;
  code: CustomFieldValidationCode;
};

const SYSTEM_SCHEMAS: Record<CustomFieldKind, EntitySchema> = {
  scene: SCENE_SCHEMA,
  character: CHARACTER_SCHEMA,
  voice: VOICE_SCHEMA,
  location: LOCATION_SCHEMA,
  note: NOTE_SCHEMA,
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSectionType(value: unknown): value is SectionType {
  return value === "text" || value === "list";
}

export function parseCustomSections(value: unknown): CustomFieldConfig[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    if (
      typeof item.key !== "string" ||
      typeof item.heading !== "string" ||
      typeof item.label !== "string" ||
      !isSectionType(item.type)
    ) {
      return [];
    }
    return [
      {
        key: item.key,
        heading: item.heading,
        label: item.label,
        type: item.type,
        listStyle:
          item.listStyle === "ordered" || item.listStyle === "unordered"
            ? item.listStyle
            : undefined,
        help: typeof item.help === "string" ? item.help : undefined,
        placeholder: typeof item.placeholder === "string" ? item.placeholder : undefined,
        rows: typeof item.rows === "number" ? item.rows : undefined,
        custom: true,
        after: typeof item.after === "string" ? item.after : undefined,
        before: typeof item.before === "string" ? item.before : undefined,
      },
    ];
  });
}

export function validateCustomFields(
  kind: CustomFieldKind,
  fields: readonly CustomFieldConfig[],
): CustomFieldValidationIssue[] {
  const issues: CustomFieldValidationIssue[] = [];
  const keys = new Set<string>();
  const headings = new Set<string>();
  const systemKeys = new Set(SYSTEM_SCHEMAS[kind].sections.map((section) => section.key));

  fields.forEach((field, index) => {
    const key = field.key.trim();
    const heading = field.heading.trim();
    if (!key) issues.push({ index, code: "keyRequired" });
    else if (!/^[a-z][a-z0-9_-]*$/i.test(key)) issues.push({ index, code: "keyInvalid" });
    else if (systemKeys.has(key)) issues.push({ index, code: "systemKey" });
    else if (keys.has(key)) issues.push({ index, code: "duplicateKey" });
    keys.add(key);

    if (!heading) issues.push({ index, code: "headingRequired" });
    else if (headings.has(heading)) issues.push({ index, code: "duplicateHeading" });
    headings.add(heading);

    if (!field.label.trim()) issues.push({ index, code: "labelRequired" });
    if (!isSectionType(field.type)) issues.push({ index, code: "typeInvalid" });
    if (
      field.rows !== undefined &&
      (!Number.isInteger(field.rows) || field.rows < 1 || field.rows > 20)
    ) {
      issues.push({ index, code: "rowsInvalid" });
    }
    const anchor = field.after ?? field.before;
    if (anchor && !systemKeys.has(anchor) && !fields.some((entry) => entry.key === anchor)) {
      issues.push({ index, code: "anchorInvalid" });
    }
  });
  return issues;
}

export type CustomFieldDrafts = Record<CustomFieldKind, CustomFieldConfig[]>;

export function emptyCustomFieldDrafts(): CustomFieldDrafts {
  return { scene: [], character: [], voice: [], location: [], note: [] };
}

export function customFieldsFromConfig(value: unknown): CustomFieldDrafts {
  const rawFields = isRecord(value) && isRecord(value.customFields) ? value.customFields : {};
  return {
    scene: parseCustomSections(rawFields.scene),
    character: parseCustomSections(rawFields.character),
    voice: parseCustomSections(rawFields.voice),
    location: parseCustomSections(rawFields.location),
    note: parseCustomSections(rawFields.note),
  };
}

/** Preserves unknown top-level config and unknown entity kinds. */
export function buildCustomFieldsConfig(
  data: Record<string, unknown>,
  drafts: CustomFieldDrafts,
): Record<string, unknown> {
  const existing = isRecord(data.customFields) ? data.customFields : {};
  const customFields: Record<string, unknown> = { ...existing };
  for (const kind of CUSTOM_FIELD_KINDS) {
    if (drafts[kind].length === 0) delete customFields[kind];
    else customFields[kind] = drafts[kind].map((field) => ({ ...field, custom: true }));
  }
  return { ...data, customFields };
}
