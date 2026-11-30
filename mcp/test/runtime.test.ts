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

async function write(relative: string, content: string): Promise<void> {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, "utf8");
}

async function read(relative: string): Promise<string> {
  return fs.readFile(path.join(root, relative), "utf8");
}

function payload(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = (result as { content?: { type?: string; text?: string }[] }).content;
  const first = content?.[0];
  if (!first || first.type !== "text" || !first.text) throw new Error("Missing text payload");
  return JSON.parse(first.text) as Record<string, unknown>;
}

async function callOk(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).not.toBe(true);
  return payload(result);
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-runtime-"));
  for (const folder of ["structure", "script", "cast", "style", "locations", "documents", "notes"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await write("novelroot.json", JSON.stringify({ name: "Runtime" }));
  await write("structure/e1_1.md", "---\nid: e1_1\ntype: scene\ntitle: Uno\nchapter: 1\n---\n\n# Uno\n");
  await write("structure/e1_2.md", "---\nid: e1_2\ntype: scene\ntitle: Dos\nchapter: 1\nterminal: true\n---\n\n# Dos\n");
  await write("structure/e1_3.md", "---\nid: e1_3\ntype: scene\ntitle: Tres\nchapter: 1\n---\n\n# Tres\n");
  await write("structure/linear_z.md", "---\nid: linear_z\ntype: scene\ntitle: 4. Linear A\nchapter: 4\n---\n\n# Linear A\n");
  await write("structure/linear_a.md", "---\nid: linear_a\ntype: scene\ntitle: 5. Linear B\nchapter: 4\n---\n\n# Linear B\n");
  await write(
    "script/e1_1.md",
    `# Uno

> [set] loop_count +1
> [jump] e1_2 | if: loop_count >= 1
> [jump] e1_3
`,
  );
  await write("script/e1_2.md", "# Dos\n\nFinal.\n");
  await write("script/e1_3.md", "# Tres\n\nOtro final.\n");
  await write("script/linear_z.md", "# Linear A\n\nSeguir.\n");
  await write("script/linear_a.md", "# Linear B\n\nFin lineal.\n");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-runtime-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP runtime tools", () => {
  it("read_script outline expone jumps y sets", async () => {
    const outline = await callOk("read_script", { sceneId: "e1_1" });
    expect(outline.blockCounts).toMatchObject({ jump: 2, set: 1 });
    expect(outline.jumps).toEqual([
      { target: "e1_2", condition: "loop_count >= 1", block: 1 },
      { target: "e1_3", block: 2 },
    ]);
    expect(outline.sets).toEqual([
      { variable: "loop_count", operator: "increment", value: "1", block: 0 },
    ]);
  });

  it("validate_project acepta condiciones y targets del runtime", async () => {
    const validation = await callOk("validate_project");
    expect(validation.valid).toBe(true);
    expect(validation.checkedScripts).toBe(5);
  });

  it("simulate_script es determinista y no escribe el workspace", async () => {
    const before = await read("script/e1_1.md");
    const stat = await fs.stat(path.join(root, "script/e1_1.md"));
    const result = await callOk("simulate_script", { startScene: "e1_1" });
    expect(result.status).toBe("completed");
    expect(result.sceneId).toBe("e1_2");
    expect(result.state).toMatchObject({ loop_count: 1 });
    expect(result.trace).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "set", sceneId: "e1_1" }),
        expect.objectContaining({ kind: "jump", sceneId: "e1_1" }),
      ]),
    );
    expect(await read("script/e1_1.md")).toBe(before);
    expect((await fs.stat(path.join(root, "script/e1_1.md"))).mtimeMs).toBe(stat.mtimeMs);
  });

  it("simulate_script sigue la secuencia implícita de la estructura", async () => {
    const result = await callOk("simulate_script", { startScene: "linear_z" });
    expect(result.status).toBe("completed");
    expect(result.sceneId).toBe("linear_a");
    expect(result.trace).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "sequence", sceneId: "linear_z" }),
    ]));
  });

  it("simulate_script permite elegir por índice visible", async () => {
    await write(
      "script/e1_3.md",
      `# Tres

> [choice] Elegir
> [option] Dos -> e1_2
> [option] Uno -> e1_1
`,
    );
    const waiting = await callOk("simulate_script", { startScene: "e1_3" });
    expect(waiting.status).toBe("waiting");
    expect(waiting.visibleOptions).toHaveLength(2);
    const chosen = await callOk("simulate_script", { startScene: "e1_3", choices: [1] });
    expect(chosen.sceneId).toBe("e1_2");
    expect(chosen.state).toMatchObject({ loop_count: 1 });
  });
});
