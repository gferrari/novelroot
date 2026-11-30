import {
  parseWorkspaceConfig,
  workspaceSchemasFromConfig,
  type WorkspaceSchemas,
} from "../../../../core/src/schema/workspaceSchemas.ts";
import { readWorkspaceConfigDocument, workspaceConfigError } from "./workspaceConfig";

export type { WorkspaceSchemas } from "../../../../core/src/schema/workspaceSchemas.ts";
export {
  extendEntitySchema,
  parseCustomSections,
  type CustomSectionConfig,
} from "../../../../core/src/schema/workspaceSchemas.ts";

export async function loadWorkspaceSchemas(workspace: string): Promise<WorkspaceSchemas> {
  const doc = await readWorkspaceConfigDocument(workspace);
  if (!doc) return workspaceSchemasFromConfig({});
  try {
    return workspaceSchemasFromConfig(parseWorkspaceConfig(doc.content));
  } catch {
    throw workspaceConfigError();
  }
}
