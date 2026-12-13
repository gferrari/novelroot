import { useEffect } from "react";
import { isSyncInFlight, runDesktopSync } from "../lib/sync";
import type { SyncReport } from "../lib/sync/types";
import { listDir, notifyWorkspaceChanged, readText, saveText, writeNewText } from "../lib/tauri";

/**
 * The MCP and the app are separate processes: this mailbox is their channel.
 * The agent writes a command file, the app runs the real sync and writes the
 * result back, so the MCP never touches FTP or the keychain itself.
 */
const INBOX = ".novelroot/mcp/inbox";
const OUTBOX = ".novelroot/mcp/outbox";
const POLL_MS = 1200;

type Command = {
  id?: string;
  command?: string;
  state?: string;
  args?: Record<string, unknown>;
};

function compactReport(report: SyncReport) {
  const counts: Record<string, number> = {};
  for (const operation of report.operations) {
    counts[operation.action] = (counts[operation.action] ?? 0) + 1;
  }
  return {
    ok: report.ok,
    dryRun: report.dryRun,
    manifestRev: report.manifestRev,
    counts,
    operations: report.operations.slice(0, 120),
    operationsTruncated: report.operations.length > 120,
    conflicts: report.conflicts.slice(0, 20),
    errors: report.errors.slice(0, 20),
  };
}

export function useMcpCommandBridge(workspace: string | null): void {
  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    let busy = false;

    const handle = async (command: Command, path: string, mtimeMs: number) => {
      if (!command.id || !command.command || command.state) return;
      const base = {
        id: command.id,
        command: command.command,
        at: new Date().toISOString(),
      };
      let result: Record<string, unknown>;
      try {
        if (isSyncInFlight()) throw new Error("Ya hay una sincronización en curso.");
        const dryRun = command.command === "sync_status";
        if (!dryRun && command.command !== "sync_project") {
          throw new Error(`Comando desconocido: ${command.command}`);
        }
        const run = await runDesktopSync(workspace, undefined, dryRun);
        result = { ...base, state: "done", ...compactReport(run.report) };
        if (!dryRun) notifyWorkspaceChanged();
      } catch (reason) {
        result = {
          ...base,
          state: "error",
          message: reason instanceof Error ? reason.message : String(reason),
        };
      }
      await writeNewText(
        `${workspace}/${OUTBOX}/${command.id}.json`,
        `${JSON.stringify(result, null, 2)}\n`,
      ).catch(() => undefined);
      // Mark it on disk so a restart never runs the same command twice.
      await saveText(
        path,
        `${JSON.stringify({ ...command, state: result.state, at: base.at }, null, 2)}\n`,
        mtimeMs,
      ).catch(() => undefined);
    };

    const poll = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const entries = await listDir(`${workspace}/${INBOX}`).catch(() => []);
        for (const entry of entries) {
          if (cancelled) return;
          if (entry.isDir || !entry.name.endsWith(".json")) continue;
          try {
            const doc = await readText(entry.path);
            const command = JSON.parse(doc.content) as Command;
            await handle(command, entry.path, doc.mtimeMs);
          } catch {
            // A half-written or malformed command is skipped; the agent can retry.
          }
        }
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(() => void poll(), POLL_MS);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [workspace]);
}
