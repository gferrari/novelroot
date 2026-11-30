import { BackendError } from "./backendError";
import { invokeCommand } from "./tauriInvoke";
import {
  buildMcpActivation,
  type McpActivation,
} from "../../../core/src/mcp.ts";
import { isDesktop } from "./tauri";

type McpRuntime = {
  command: string;
  workspace: string;
  version: string;
};

export type PreparedMcp = McpActivation & {
  version: string;
};

/** Validates the bundled sidecar and builds the prompt copied to the agent. */
export async function prepareMcp(workspace: string): Promise<PreparedMcp> {
  if (!isDesktop()) {
    throw new BackendError("desktopOnly", "La activación de MCP está disponible en la app de escritorio.");
  }
  const runtime = await invokeCommand<McpRuntime>("inspect_mcp", { workspace });
  return {
    ...buildMcpActivation(runtime.command, runtime.workspace),
    version: runtime.version,
  };
}

/**
 * Publishes the app lifecycle for the MCP sidecar. The MCP client owns the
 * process, so the app cannot kill it; the sidecar watches this marker and
 * exits when the app closes or its PID is gone.
 */
export async function writeMcpSession(workspace: string, active: boolean): Promise<void> {
  if (!isDesktop()) return;
  try {
    await invokeCommand("write_mcp_session", { workspace, active });
  } catch {
    // A missing marker must never block app startup or shutdown.
  }
}

export async function copyMcpPrompt(prompt: string): Promise<void> {
  if (!isDesktop()) {
    throw new BackendError("desktopOnly", "Copiar el prompt está disponible en la app de escritorio.");
  }
  await invokeCommand("copy_to_clipboard", { text: prompt });
}
