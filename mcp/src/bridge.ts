import { randomUUID } from "node:crypto";
import { isNotFound, NodeWorkspaceFileSystem } from "./filesystem.ts";

/**
 * The MCP and the NovelRoot app are separate processes. This mailbox is their
 * channel: the MCP writes a command under `.novelroot/mcp/inbox`, the open app
 * runs its real sync (FTP, keychain, audio converter) and writes the result to
 * `.novelroot/mcp/outbox`. The MCP never touches FTP or secrets itself.
 */
const INBOX = ".novelroot/mcp/inbox";
const OUTBOX = ".novelroot/mcp/outbox";
const POLL_MS = 700;
const SAFE_ID = /^[a-z0-9]{8,32}$/i;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class AppCommandBridge {
  private readonly fs: NodeWorkspaceFileSystem;

  constructor(fs: NodeWorkspaceFileSystem) {
    this.fs = fs;
  }

  /** Asks the open app to run a command and waits for its result. */
  async request(command: string, timeoutMs = 60_000): Promise<Record<string, unknown>> {
    const id = randomUUID().replace(/-/g, "").slice(0, 16);
    const created = await this.fs.create(
      await this.fs.resolve(`${INBOX}/${id}.json`),
      `${JSON.stringify({ id, command, at: new Date().toISOString() }, null, 2)}\n`,
    );
    if (created.kind !== "created") {
      throw new Error("No se pudo crear el pedido de sincronización.");
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await sleep(POLL_MS);
      const result = await this.result(id);
      if (result.state !== "pending") return result;
    }
    return {
      id,
      state: "pending",
      message:
        "La app todavía no respondió (la sincronización sigue). Consultá con sync_result.",
    };
  }

  /** Reads the result of a previous request, if the app already wrote it. */
  async result(id: string): Promise<Record<string, unknown>> {
    if (!SAFE_ID.test(id)) throw new Error("Id de sincronización inválido.");
    try {
      const doc = await this.fs.read(await this.fs.resolve(`${OUTBOX}/${id}.json`));
      return JSON.parse(doc.content) as Record<string, unknown>;
    } catch (error) {
      if (isNotFound(error)) return { id, state: "pending" };
      throw error;
    }
  }
}
