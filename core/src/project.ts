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

export type ProjectSearchQuery = {
  terms: string[];
  phrases: string[];
  exclude: string[];
  path?: string;
  speaker?: string;
  regex?: { source: string; flags: string };
};

const SEARCH_SPEAKER_LABEL = /^\s*(?:[-*+]\s+)?\*\*([^*]+):\*\*/;

function splitSearchTokens(query: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (const character of query) {
    if (quote) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (/\s/.test(character)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += character;
  }
  if (current) tokens.push(current);
  return tokens;
}

function unquoteSearchToken(value: string): string {
  const text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

/**
 * Obsidian-style operators over the existing line search: `path:`, `speaker:`,
 * quoted phrases, `-exclude` and `/regex/flags`. Unknown `key:value` tokens are
 * searched literally.
 */
export function parseProjectSearch(query: string): ProjectSearchQuery {
  const result: ProjectSearchQuery = { terms: [], phrases: [], exclude: [] };
  for (const token of splitSearchTokens(query)) {
    const negative = token.startsWith("-") && token.length > 1;
    const body = negative ? token.slice(1) : token;
    const operator = body.match(/^([A-Za-z][A-Za-z0-9_-]*):(.*)$/s);
    if (operator) {
      const key = operator[1].toLowerCase();
      const value = unquoteSearchToken(operator[2]);
      if (!value) continue;
      if (key === "path") result.path = value;
      else if (key === "speaker") result.speaker = value;
      else result.terms.push(body);
      continue;
    }
    const regex = negative ? null : body.match(/^\/(.*)\/([a-z]*)$/s);
    if (regex) {
      if (!result.regex) {
        result.regex = { source: regex[1], flags: regex[2].replace(/[gy]/g, "") };
      }
      continue;
    }
    const value = unquoteSearchToken(body);
    if (!value) continue;
    if (negative) result.exclude.push(value);
    else if (/^["']/.test(body)) result.phrases.push(value);
    else result.terms.push(value);
  }
  return result;
}

export function searchProject(
  documents: readonly Pick<FileDoc, "path" | "content">[],
  query: string,
  limit = 50,
): SearchMatch[] {
  const parsed = parseProjectSearch(query);
  const pathFilter = parsed.path ? normalizeSearch(parsed.path) : null;
  const speakerFilter = parsed.speaker ? normalizeSearch(parsed.speaker) : null;
  const contentTerms = [...parsed.terms, ...parsed.phrases].map(normalizeSearch).filter(Boolean);
  const excluded = parsed.exclude.map(normalizeSearch).filter(Boolean);
  const expression = parsed.regex
    ? new RegExp(parsed.regex.source, parsed.regex.flags)
    : null;
  const hasContent =
    contentTerms.length > 0 ||
    excluded.length > 0 ||
    expression !== null ||
    speakerFilter !== null;
  const max = Math.max(1, Math.min(200, Math.trunc(limit) || 50));
  const matches: SearchMatch[] = [];

  for (const doc of documents) {
    if (pathFilter && !normalizeSearch(doc.path).includes(pathFilter)) continue;
    const lines = doc.content.split(/\r?\n/);
    if (!hasContent) {
      matches.push({
        path: doc.path,
        line: 1,
        text: lines.find((line) => line.trim()) ?? "",
      });
      if (matches.length >= max) return matches;
      continue;
    }
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const haystack = normalizeSearch(line);
      if (excluded.some((term) => haystack.includes(term))) continue;
      if (speakerFilter) {
        const label = line.match(SEARCH_SPEAKER_LABEL)?.[1]?.replace(/:$/, "") ?? "";
        if (!normalizeSearch(label).includes(speakerFilter)) continue;
      }
      if (contentTerms.some((term) => !haystack.includes(term))) continue;
      if (expression && !expression.test(line)) continue;
      matches.push({ path: doc.path, line: index + 1, text: line });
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
