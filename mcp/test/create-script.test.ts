import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MCP_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ENTRY = fileURLToPath(new URL("../src/index.ts", import.meta.url));

let root: string;
let client: Client;

function payload(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = (result as { content?: { type?: string; text?: string }[] }).content;
  const first = content?.[0];
  if (!first || first.type !== "text" || !first.text) throw new Error("Missing text payload");
  return JSON.parse(first.text) as Record<string, unknown>;
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-create-script-"));
  for (const folder of ["structure", "script"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await fs.writeFile(path.join(root, "novelroot.json"), JSON.stringify({ name: "Create script" }), "utf8");
  await fs.writeFile(
    path.join(root, "structure/e1_1.md"),
    "---\nid: e1_1\ntype: scene\ntitle: Uno\nchapter: 1\n---\n\n# Uno\n",
    "utf8",
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-create-script-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP create_script", () => {
  it("crea sólo el guion de una escena existente y no sobrescribe", async () => {
    const structureBefore = await fs.readFile(path.join(root, "structure/e1_1.md"), "utf8");
    const created = await client.callTool({ name: "create_script", arguments: { sceneId: "e1_1" } });
    expect(created.isError).not.toBe(true);
    expect(payload(created)).toMatchObject({
      kind: "created",
      sceneId: "e1_1",
      path: "script/e1_1.md",
    });
    expect(await fs.readFile(path.join(root, "script/e1_1.md"), "utf8")).toBe("# Uno\n\nBorrador.\n");
    expect(await fs.readFile(path.join(root, "structure/e1_1.md"), "utf8")).toBe(structureBefore);

    const duplicate = await client.callTool({ name: "create_script", arguments: { sceneId: "e1_1" } });
    expect(duplicate.isError).toBe(true);
    expect(payload(duplicate)).toMatchObject({ kind: "error", code: "alreadyExists" });
  });

  it("rechaza una escena inexistente", async () => {
    const missing = await client.callTool({ name: "create_script", arguments: { sceneId: "no-existe" } });
    expect(missing.isError).toBe(true);
  });
});
