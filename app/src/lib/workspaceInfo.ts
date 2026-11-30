import { projectNameFromPath } from "./projects";
import { readWorkspaceConfigDocument } from "./schema/workspaceConfig";

export async function loadWorkspaceName(path: string): Promise<string> {
  try {
    const doc = await readWorkspaceConfigDocument(path);
    if (!doc) return projectNameFromPath(path);
    const data = JSON.parse(doc.content) as { name?: unknown };
    if (typeof data.name === "string" && data.name.trim()) return data.name.trim();
  } catch {
    // Fall back to the folder name.
  }
  return projectNameFromPath(path);
}
