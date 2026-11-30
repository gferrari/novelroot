import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseActivityLog } from "../../core/src/activity.ts";

const MCP_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ENTRY = fileURLToPath(new URL("../src/index.ts", import.meta.url));

let root: string;
let client: Client;

function scene(id: string, title: string): string {
  return `---\nid: ${id}\ntype: scene\ntitle: ${title}\n---\n\n# ${title}\n\n## Summary\n\noriginal\n`;
}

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

async function call(name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: args });
}

async function callOk(name: string, args: Record<string, unknown> = {}) {
  const result = await call(name, args);
  expect(result.isError).not.toBe(true);
  return { raw: result, data: payload(result) };
}

async function logEntries() {
  return parseActivityLog(await read(".novelroot/activity.jsonl"));
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-activity-"));
  for (const folder of ["structure", "script", "cast", "style", "locations", "documents", "notes"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await write("novelroot.json", JSON.stringify({ name: "Actividad" }));
  await write("structure/e1_4.md", scene("e1_4", "Escena"));
  await write("script/e1_4.md", "---\nid: e1_4\n---\n\n# Escena\n\n**Alex:** Hola.\n");
  await write("notes/nota.md", "---\nid: nota\ntype: note\ntitle: Nota\n---\n\n## Note\n\nTexto\n");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-activity-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP activity metadata", () => {
  it("save_entity y edit_markdown registran agent y las lecturas exponen activity", async () => {
    const meta = await callOk("read_entity", { type: "scene", id: "e1_4" });
    expect(meta.data).toMatchObject({
      path: "structure/e1_4.md",
      activity: null,
      activityStale: false,
    });
    expect(typeof meta.data.mtime).toBe("number");

    const saved = await callOk("save_entity", {
      type: "scene",
      id: "e1_4",
      values: { summary: "nuevo" },
      ifMatch: meta.data.revision,
    });
    expect(saved.data.kind).toBe("saved");
    const sceneStat = await fs.stat(path.join(root, "structure/e1_4.md"));
    const afterSave = await logEntries();
    expect(afterSave.at(-1)).toMatchObject({
      path: "structure/e1_4.md",
      actor: "agent",
      action: "save",
      mtime: Math.trunc(sceneStat.mtimeMs),
    });

    const reread = await callOk("read_entity", { type: "scene", id: "e1_4" });
    expect(reread.data).toMatchObject({
      activity: {
        actor: "agent",
        action: "save",
        mtime: Math.trunc(sceneStat.mtimeMs),
      },
      activityStale: false,
    });

    const script = await callOk("read_script", { sceneId: "e1_4" });
    expect(script.data).toMatchObject({ activity: null, activityStale: false });
    const edited = await callOk("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "append",
      text: "**Alex:** Nueva línea.",
      ifMatch: script.data.revision,
    });
    expect(edited.data.kind).toBe("saved");
    const afterEdit = await logEntries();
    expect(afterEdit.at(-1)).toMatchObject({
      path: "script/e1_4.md",
      actor: "agent",
      action: "edit",
    });
    const scriptAfter = await callOk("read_script", { sceneId: "e1_4" });
    expect(scriptAfter.data).toMatchObject({
      activity: {
        actor: "agent",
        action: "edit",
      },
      activityStale: false,
    });
  });

  it("get_recent_activity filtra por since, actor y limit sin exponer .novelroot", async () => {
    await write(
      ".novelroot/activity.jsonl",
      [
        JSON.stringify({ v: 1, path: "structure/a.md", at: "2026-11-27T10:00:00Z", actor: "user", action: "save", mtime: 1 }),
        JSON.stringify({ v: 1, path: "structure/b.md", at: "2026-11-27T11:00:00Z", actor: "agent", action: "edit", mtime: 2 }),
        JSON.stringify({ v: 1, path: "structure/c.md", at: "2026-11-27T12:00:00Z", actor: "external", action: "external", mtime: 3 }),
        JSON.stringify({ v: 1, path: ".novelroot/activity.jsonl", at: "2026-11-27T13:00:00Z", actor: "user", action: "save", mtime: 4 }),
        "basura",
      ].join("\n") + "\n",
    );

    const all = await callOk("get_recent_activity");
    expect(all.data.count).toBe(3);
    expect((all.data.entries as { path: string }[]).map((entry) => entry.path)).toEqual([
      "structure/c.md",
      "structure/b.md",
      "structure/a.md",
    ]);
    expect(JSON.stringify(all.data)).not.toContain(".novelroot");

    const byActor = await callOk("get_recent_activity", { actor: "user" });
    expect(byActor.data.entries).toEqual([
      { path: "structure/a.md", at: "2026-11-27T10:00:00Z", actor: "user", action: "save", mtime: 1 },
    ]);

    const since = await callOk("get_recent_activity", { since: "2026-11-27T11:30:00Z" });
    expect((since.data.entries as { path: string }[]).map((entry) => entry.path)).toEqual([
      "structure/c.md",
    ]);

    const limited = await callOk("get_recent_activity", { limit: 2 });
    expect((limited.data.entries as { path: string }[]).map((entry) => entry.path)).toEqual([
      "structure/c.md",
      "structure/b.md",
    ]);
  });

  it("activityStale marca un mtime más nuevo que el último evento", async () => {
    await write(
      ".novelroot/activity.jsonl",
      [
        JSON.stringify({ v: 1, path: "structure/e1_4.md", at: "2026-11-27T10:00:00Z", actor: "user", action: "save", mtime: 1 }),
        JSON.stringify({ v: 1, path: "script/e1_4.md", at: "2026-11-27T10:00:00Z", actor: "agent", action: "edit", mtime: 1 }),
      ].join("\n") + "\n",
    );

    const entity = await callOk("read_entity", { type: "scene", id: "e1_4" });
    expect(entity.data.activityStale).toBe(true);
    const script = await callOk("read_script", { sceneId: "e1_4" });
    expect(script.data.activityStale).toBe(true);
  });

  it("exige ifMatch/expectedMtimeMs y no escribe desde memoria", async () => {
    const before = await read("structure/e1_4.md");
    const missing = await call("save_entity", {
      type: "scene",
      id: "e1_4",
      values: { summary: "sin revisión" },
    });
    expect(missing.isError).toBe(true);
    expect(payload(missing)).toMatchObject({ kind: "error", code: "revisionRequired" });
    expect(await read("structure/e1_4.md")).toBe(before);

    const missingEdit = await call("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "append",
      text: "No debe entrar.",
    });
    expect(missingEdit.isError).toBe(true);
    expect(payload(missingEdit)).toMatchObject({ kind: "error", code: "revisionRequired" });
    expect(await read("script/e1_4.md")).not.toContain("No debe entrar.");

    const old = await callOk("read_entity", { type: "scene", id: "e1_4" });
    await write("structure/e1_4.md", scene("e1_4", "Escena"));
    const conflict = await callOk("save_entity", {
      type: "scene",
      id: "e1_4",
      values: { summary: "local" },
      ifMatch: old.data.revision,
    });
    expect(conflict.data.kind).toBe("conflict");
  });

  it("no lista el log como entidad y un fallo del log no rompe el save", async () => {
    const listed = await callOk("list_workspace");
    expect(JSON.stringify(listed.data)).not.toContain(".novelroot");

    await fs.rm(path.join(root, ".novelroot"), { recursive: true, force: true });
    await fs.mkdir(path.join(root, ".novelroot", "activity.jsonl"), { recursive: true });

    const meta = await callOk("read_entity", { type: "scene", id: "e1_4" });
    const saved = await callOk("save_entity", {
      type: "scene",
      id: "e1_4",
      values: { summary: "guardado sin log" },
      ifMatch: meta.data.revision,
    });
    expect(saved.data.kind).toBe("saved");
    expect(await read("structure/e1_4.md")).toContain("guardado sin log");
  });
});
