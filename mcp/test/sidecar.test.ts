import { existsSync } from "node:fs";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const SIDECAR = fileURLToPath(new URL("../dist/novelroot-mcp.exe", import.meta.url));

describe.skipIf(!existsSync(SIDECAR))("SEA MCP sidecar", () => {
  it("arranca sin Node externo y expone las tools", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-sea-"));
    try {
      await fs.mkdir(path.join(root, "structure"), { recursive: true });
      await fs.writeFile(path.join(root, "novelroot.json"), "{\"name\":\"SEA\"}\n", "utf8");
      const transport = new StdioClientTransport({
        command: SIDECAR,
        env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
        stderr: "pipe",
      });
      const client = new Client({ name: "sea-test", version: "1.0.0" });
      try {
        await client.connect(transport);
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(22);
        expect(tools.map((tool) => tool.name)).toContain("get_recent_activity");
        expect(tools.map((tool) => tool.name)).toContain("create_script");
        expect(tools.map((tool) => tool.name)).toContain("simulate_script");
        expect(tools.map((tool) => tool.name)).toContain("get_scene_matrix");
        expect(tools.map((tool) => tool.name)).toContain("list_dialogue_rows");
        expect(tools.map((tool) => tool.name)).toContain("get_state_ledger");
        expect(tools.map((tool) => tool.name)).toContain("export_context_packet");
        expect(tools.map((tool) => tool.name)).toContain("sync_project");
        const result = await client.callTool({ name: "list_workspace", arguments: {} });
        expect(result.isError).not.toBe(true);
      } finally {
        await client.close();
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 20_000);
});
