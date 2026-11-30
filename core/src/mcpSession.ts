/**
 * Small cooperative session marker shared by the app and the MCP sidecar.
 *
 * The MCP client owns the stdio process, so NovelRoot cannot kill it directly.
 * While the app is open it writes an active session with its PID. The sidecar
 * watches this file and exits when the app marks it inactive or the PID is
 * gone. This keeps the lifecycle explicit without process-name killing.
 */
import { LEGACY_WORKSPACE_META_DIR, WORKSPACE_META_DIR } from "./workspacePaths.ts";

export const MCP_SESSION_VERSION = 1;
export const MCP_SESSION_PATH = `${WORKSPACE_META_DIR}/mcp-session.json`;
export const LEGACY_MCP_SESSION_PATH = `${LEGACY_WORKSPACE_META_DIR}/mcp-session.json`;

export type McpSession = {
  v: 1;
  active: boolean;
  pid: number;
  /** Epoch milliseconds. */
  at: number;
};

export function parseMcpSession(value: unknown): McpSession | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== MCP_SESSION_VERSION) return null;
  if (typeof record.active !== "boolean") return null;
  if (typeof record.pid !== "number" || !Number.isInteger(record.pid) || record.pid <= 0) return null;
  if (typeof record.at !== "number" || !Number.isFinite(record.at) || record.at < 0) return null;
  return {
    v: MCP_SESSION_VERSION,
    active: record.active,
    pid: Math.trunc(record.pid),
    at: Math.trunc(record.at),
  };
}

export function parseMcpSessionText(text: string): McpSession | null {
  try {
    return parseMcpSession(JSON.parse(text));
  } catch {
    return null;
  }
}

export function serializeMcpSession(session: McpSession): string {
  const normalized = parseMcpSession(session);
  if (!normalized) throw new Error("Sesión MCP inválida.");
  return `${JSON.stringify(normalized)}\n`;
}
