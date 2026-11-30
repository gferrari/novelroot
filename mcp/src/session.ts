import { promises as fs } from "node:fs";
import path from "node:path";
import {
  LEGACY_MCP_SESSION_PATH,
  MCP_SESSION_PATH,
  parseMcpSessionText,
  type McpSession,
} from "../../core/src/mcpSession.ts";

export type SessionExitReason = "inactive" | "dead" | "gone";

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Decides whether a previously observed app session still permits the MCP
 * process to stay alive. Missing files are ignored until one has been seen, so
 * headless use before the app ever opens is still possible.
 */
export function sessionExitReason(
  session: McpSession | null,
  seen: boolean,
  processAlive = (pid: number) => isProcessAlive(pid),
): SessionExitReason | null {
  if (!session) return seen ? "gone" : null;
  if (!session.active) return "inactive";
  if (!processAlive(session.pid)) return "dead";
  return null;
}

export function startMcpSessionMonitor(
  root: string,
  onExit: (reason: SessionExitReason) => void,
  intervalMs = 2_000,
): () => void {
  let seen = false;
  let stopped = false;
  const files = [MCP_SESSION_PATH, LEGACY_MCP_SESSION_PATH]
    .map((relative) => path.join(root, ...relative.split("/")));

  const check = async (): Promise<void> => {
    if (stopped) return;
    let text: string | null = null;
    for (const file of files) {
      try {
        text = await fs.readFile(file, "utf8");
        break;
      } catch {
        // Try the compatibility path before deciding the session is gone.
      }
    }
    if (text === null) {
      if (seen && !stopped) {
        stopped = true;
        onExit("gone");
      }
      return;
    }
    const session = parseMcpSessionText(text);
    if (!session) return;
    seen = true;
    const reason = sessionExitReason(session, seen);
    if (reason && !stopped) {
      stopped = true;
      onExit(reason);
    }
  };

  void check();
  const timer = setInterval(() => void check(), intervalMs);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
