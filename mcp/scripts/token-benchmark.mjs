import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = process.argv[2] ?? process.env.NOVELROOT_WORKSPACE;
if (!workspace) {
  console.error("Uso: npm run benchmark:tokens -- <workspace>");
  process.exit(1);
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "src/index.ts")],
  cwd: root,
  env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: path.resolve(workspace) },
  stderr: "pipe",
});
const client = new Client({ name: "novelroot-token-benchmark", version: "1.0.0" });
await client.connect(transport);

async function measure(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.find((item) => item.type === "text")?.text ?? "";
  return {
    name,
    chars: text.length,
    approxTokens: Math.ceil(text.length / 4),
    error: result.isError === true,
  };
}

const sceneId = process.argv[3] ?? "e1_4";
const characterId = process.argv[4] ?? "will";
const measurements = [
  await measure("list_workspace"),
  await measure("read_entity", { type: "scene", id: sceneId }),
  await measure("read_entity", { type: "scene", id: sceneId, detail: "fields", fields: ["title", "summary", "location", "time"] }),
  await measure("read_script", { sceneId }),
  await measure("read_script", { sceneId, mode: "range", startLine: 1, endLine: 40 }),
  await measure("get_style_context", { characterId, sceneId }),
];

console.log(JSON.stringify({ workspace, sceneId, characterId, measurements }, null, 2));
await client.close();
