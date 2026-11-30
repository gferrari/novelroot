import type { FileDoc } from "../../../../core/src/filesystem.ts";
import { WORKSPACE_CONFIG_PATHS } from "../../../../core/src/workspacePaths.ts";
import { BackendError, isBackendError } from "../backendError";
import { readText } from "../tauri";

/**
 * Reads the canonical NovelRoot config, falling back to the legacy NovelMark
 * filename so existing workspaces keep opening without a migration step.
 */
export async function readWorkspaceConfigDocument(
  workspace: string,
): Promise<FileDoc | null> {
  for (const configPath of WORKSPACE_CONFIG_PATHS) {
    try {
      return await readText(`${workspace}/${configPath}`);
    } catch (reason) {
      if (!isBackendError(reason, "notFound")) throw reason;
    }
  }
  return null;
}

export function workspaceConfigError(): BackendError {
  return new BackendError(
    "configInvalid",
    "La configuración del proyecto debe ser un objeto JSON válido.",
  );
}
