import { buildValues, parseEntity } from "./document.ts";
import type { FileDoc } from "./filesystem.ts";
import { normalizePath } from "./paths.ts";
import { validateRuntimeScripts, type RuntimeDerived } from "./runtime.ts";
import { schemaForKind } from "./schema/index.ts";
import type { EntityKind, EntitySchema, EntityValues } from "./schema/types.ts";
import { BIBLE_SCHEMA, DOCUMENT_SCHEMA } from "./schema/schemas.ts";
import type { WorkspaceSchemas } from "./schema/workspaceSchemas.ts";

export type ProjectSchemas = WorkspaceSchemas & { document: EntitySchema; bible: EntitySchema };

export type SearchMatch = {
  path: string;
  line: number;
  text: string;
};

export function searchProject(
  documents: readonly Pick<FileDoc, "path" | "content">[],
  query: string,
  limit = 50,
): SearchMatch[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const matches: SearchMatch[] = [];
  const max = Math.max(1, Math.min(200, Math.trunc(limit) || 50));
  for (const doc of documents) {
    const lines = doc.content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index].toLocaleLowerCase().includes(needle)) continue;
      matches.push({ path: doc.path, line: index + 1, text: lines[index] });
      if (matches.length >= max) return matches;
    }
  }
  return matches;
}

export type ValidationSeverity = "error" | "warning";

export type ProjectValidationIssue = {
  severity: ValidationSeverity;
  code:
    | "required"
    | "invalidType"
    | "invalidNumber"
    | "unknownOption"
    | "unknownKey"
    | "duplicateId"
    | "missingTarget"
    | "missingScene"
    | "missingStart"
    | "unknownVariable"
    | "conditionSyntax"
    | "conditionType"
    | "invalidSet"
    | "derivedDependency"
    | "derivedEvaluation"
    | "emptyChoice"
    | "unreachableOption"
    | "unreachableScene"
    | "unconditionalCycle"
    | "constantCondition"
    | "terminalExit"
    | "unreachableEnding";
  path: string;
  key?: string;
  value?: string;
  /** Zero-based script block index when the issue belongs to a directive. */
  block?: number;
  message: string;
};

function hasValue(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "";
}

export function validateEntityValues(
  schema: EntitySchema,
  values: EntityValues,
  path = "",
): ProjectValidationIssue[] {
  const issues: ProjectValidationIssue[] = [];
  const known = new Set([...schema.fields.map((field) => field.key), ...schema.sections.map((section) => section.key), "id", "type"]);
  for (const key of Object.keys(values)) {
    if (!known.has(key)) {
      issues.push({ severity: "error", code: "unknownKey", path, key, message: `La clave «${key}» no existe en el schema de ${schema.kind}.` });
    }
  }

  if (values.type && values.type !== schema.kind) {
    issues.push({ severity: "error", code: "invalidType", path, key: "type", value: String(values.type), message: `El tipo debe ser ${schema.kind}.` });
  }

  for (const field of schema.fields) {
    const value = values[field.key];
    if (field.required && !hasValue(value)) {
      issues.push({ severity: "error", code: "required", path, key: field.key, message: `Falta el campo obligatorio «${field.key}».` });
      continue;
    }
    if (!hasValue(value) || field.derived) continue;
    if (Array.isArray(value)) {
      issues.push({ severity: "error", code: "invalidType", path, key: field.key, message: `El campo «${field.key}» debe ser texto.` });
      continue;
    }
    if (field.type === "number" && !Number.isFinite(Number(value))) {
      issues.push({ severity: "error", code: "invalidNumber", path, key: field.key, value, message: `El campo «${field.key}» debe ser numérico.` });
    }
    if (field.options && !field.options.some((option) => option.value === value)) {
      issues.push({ severity: "warning", code: "unknownOption", path, key: field.key, value, message: `El valor de «${field.key}» no está en el catálogo del schema.` });
    }
  }

  for (const section of schema.sections) {
    const value = values[section.key];
    if (value === undefined) continue;
    const valid = section.type === "list"
      ? Array.isArray(value) && value.every((item) => typeof item === "string")
      : typeof value === "string";
    if (!valid) {
      issues.push({ severity: "error", code: "invalidType", path, key: section.key, message: `La sección «${section.key}» debe ser ${section.type === "list" ? "una lista" : "texto"}.` });
    }
  }
  return issues;
}

export type ProjectValidationReport = {
  valid: boolean;
  checkedEntities: number;
  checkedScripts: number;
  issues: ProjectValidationIssue[];
};

type LoadedRecord = {
  kind: EntityKind;
  path: string;
  id: string;
  values: EntityValues;
};

/** Pure project validation. Filesystem enumeration belongs to adapters. */
export function validateProject(
  documents: readonly Pick<FileDoc, "path" | "content">[],
  workspaceSchemas: WorkspaceSchemas,
  scripts: readonly Pick<FileDoc, "path" | "content">[] = [],
  derived: Record<string, RuntimeDerived> = {},
): ProjectValidationReport {
  const schemas: ProjectSchemas = { ...workspaceSchemas, document: DOCUMENT_SCHEMA, bible: BIBLE_SCHEMA };
  const issues: ProjectValidationIssue[] = [];
  const records: LoadedRecord[] = [];

  for (const doc of documents) {
    const folder = normalizePath(doc.path).split("/")[0];
    const kind = (Object.keys(schemas) as EntityKind[]).find((candidate) => schemas[candidate].folder === folder);
    if (!kind) continue;
    const schema = schemaForKind(kind, schemas);
    const parsed = parseEntity(doc.content);
    const fallbackId = doc.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
    const id = parsed.frontMatter.find((entry) => entry.key === "id")?.value || fallbackId;
    const values = buildValues(parsed, schema, id);
    records.push({ kind, path: doc.path, id, values });
    issues.push(...validateEntityValues(schema, values, doc.path));
  }

  const byKind = new Map<EntityKind, Map<string, LoadedRecord>>();
  for (const kind of Object.keys(schemas) as EntityKind[]) byKind.set(kind, new Map());
  for (const record of records) {
    const ids = byKind.get(record.kind)!;
    if (ids.has(record.id)) {
      issues.push({ severity: "error", code: "duplicateId", path: record.path, key: "id", value: record.id, message: `El id «${record.id}» está duplicado en ${schemas[record.kind].folder}/.` });
    } else {
      ids.set(record.id, record);
    }
  }

  const allPaths = new Set([...documents, ...scripts].map((doc) => normalizePath(doc.path).toLocaleLowerCase()));
  const allIds = new Set(records.map((record) => record.id));
  for (const record of records) {
    const schema = schemaForKind(record.kind, schemas);
    for (const field of schema.fields) {
      if (!field.ref || field.ref === "media") continue;
      const value = String(record.values[field.key] ?? "").trim();
      if (!value) continue;
      const targetKind = (Object.keys(schemas) as EntityKind[]).find((kind) => schemas[kind].folder === field.ref);
      const targets = targetKind ? [...(byKind.get(targetKind)?.values() ?? [])] : [];
      const found = targets.some((target) =>
        target.id === value || String(target.values[schemas[target.kind].titleKey] ?? "") === value,
      );
      if (!found) {
        issues.push({ severity: "warning", code: "missingTarget", path: record.path, key: field.key, value, message: `El destino de «${field.key}» no está en el catálogo; el valor se conserva.` });
      }
    }
    if (record.kind === "note") {
      const target = String(record.values.target ?? "").trim();
      if (target && !allIds.has(target) && !allPaths.has(normalizePath(target).toLocaleLowerCase())) {
        issues.push({ severity: "warning", code: "missingTarget", path: record.path, key: "target", value: target, message: "El destino de la nota no existe; el valor se conserva." });
      }
    }
    if (record.kind === "scene") {
      const pointer = String(record.values.draftPointer ?? "").trim();
      if (pointer && !allPaths.has(normalizePath(pointer).toLocaleLowerCase())) {
        issues.push({ severity: "warning", code: "missingTarget", path: record.path, key: "draftPointer", value: pointer, message: "El puntero al guion no existe; el valor se conserva." });
      }
    }
  }

  const sceneRecords = [...(byKind.get("scene") ?? new Map<string, LoadedRecord>()).values()];
  const sceneIds = new Set(sceneRecords.map((record) => record.id));
  const runtime = validateRuntimeScripts({
    sceneIds,
    derived,
    scenes: sceneRecords.map((record) => ({
      id: record.id,
      title: String(record.values.title ?? record.id),
      chapter: String(record.values.chapter ?? ""),
      flow: String(record.values.flow ?? "story") as "story" | "branch" | "system",
      terminal: String(record.values.terminal ?? "").toLowerCase() === "true",
    })),
    scripts: scripts.map((script) => ({
      sceneId: script.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "",
      path: script.path,
      content: script.content,
    })),
  });
  for (const issue of runtime.issues) {
    issues.push({
      severity: issue.severity,
      code: issue.code,
      path:
        issue.path ??
        scripts.find(
          (script) =>
            (script.path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "") === issue.sceneId,
        )?.path ??
        "",
      key: issue.key,
      value: issue.value,
      block: issue.block,
      message: issue.message,
    });
  }

  return {
    valid: !issues.some((issue) => issue.severity === "error"),
    checkedEntities: records.length,
    checkedScripts: scripts.length,
    issues,
  };
}
