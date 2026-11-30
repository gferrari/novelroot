import {
  buildCustomFieldsConfig,
  customFieldsFromConfig,
  type CustomFieldDrafts,
} from "../../../../core/src/schema/customFields.ts";
import type { FileDoc } from "../../../../core/src/filesystem.ts";
import { parseWorkspaceConfig } from "../../../../core/src/schema/workspaceSchemas.ts";
import { saveText } from "../tauri";
import { BackendError } from "../backendError";
import { readWorkspaceConfigDocument, workspaceConfigError } from "./workspaceConfig";

export {
  CUSTOM_FIELD_KINDS,
  buildCustomFieldsConfig,
  customFieldsFromConfig,
  emptyCustomFieldDrafts,
  parseCustomSections,
  validateCustomFields,
  type CustomFieldConfig,
  type CustomFieldDrafts,
  type CustomFieldKind,
  type CustomFieldValidationCode,
  type CustomFieldValidationIssue,
} from "../../../../core/src/schema/customFields.ts";

export type CustomFieldsDocument = {
  path: string;
  doc: FileDoc;
  data: Record<string, unknown>;
  fields: CustomFieldDrafts;
};

function parseConfig(doc: FileDoc): Record<string, unknown> {
  try {
    return parseWorkspaceConfig(doc.content) as Record<string, unknown>;
  } catch {
    throw workspaceConfigError();
  }
}

export async function loadCustomFieldsDocument(workspace: string): Promise<CustomFieldsDocument> {
  const doc = await readWorkspaceConfigDocument(workspace);
  if (!doc) throw new BackendError("notFound", "No se encontró la configuración del proyecto.");
  const data = parseConfig(doc);
  return {
    path: doc.path,
    doc,
    data,
    fields: customFieldsFromConfig(data),
  };
}

export type SaveCustomFieldsResult =
  | { kind: "saved"; document: CustomFieldsDocument }
  | { kind: "conflict"; document: CustomFieldsDocument };

export async function saveCustomFieldsDocument(
  workspace: string,
  drafts: CustomFieldDrafts,
  expectedMtimeMs: number,
): Promise<SaveCustomFieldsResult> {
  const latest = await loadCustomFieldsDocument(workspace);
  if (latest.doc.mtimeMs !== expectedMtimeMs) return { kind: "conflict", document: latest };
  const data = buildCustomFieldsConfig(latest.data, drafts);
  const outcome = await saveText(
    latest.path,
    `${JSON.stringify(data, null, 2)}\n`,
    latest.doc.mtimeMs,
  );
  if (outcome.kind === "conflict") {
    const conflicted = await loadCustomFieldsDocument(workspace);
    return { kind: "conflict", document: conflicted };
  }
  const doc: FileDoc = {
    ...latest.doc,
    content: `${JSON.stringify(data, null, 2)}\n`,
    mtimeMs: outcome.mtimeMs,
  };
  return {
    kind: "saved",
    document: {
      ...latest,
      doc,
      data,
      fields: customFieldsFromConfig(data),
    },
  };
}
