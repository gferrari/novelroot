import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { NodeWorkspaceFileSystem } from "./filesystem.ts";
import { createMcpServer } from "./server.ts";
import { startMcpSessionMonitor } from "./session.ts";

async function main(): Promise<void> {
  const workspace = process.env.NOVELROOT_WORKSPACE ?? process.env.NOVELMARK_WORKSPACE;
  if (!workspace) throw new Error("Definí NOVELROOT_WORKSPACE con la carpeta del proyecto.");
  const fs = await NodeWorkspaceFileSystem.open(workspace);
  if (process.argv.includes("--check")) {
    createMcpServer(fs);
    console.log(JSON.stringify({
      ready: true,
      name: "novelroot",
      version: "0.1.0-alpha.1",
      workspace: fs.root,
    }));
    return;
  }
  const server = createMcpServer(fs);
  await server.connect(new StdioServerTransport());
  let stopMonitor = (): void => undefined;
  stopMonitor = startMcpSessionMonitor(fs.root, () => {
    stopMonitor();
    void server.close().finally(() => process.exit(0));
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
