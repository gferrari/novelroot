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

function payload(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = (result as { content?: { type?: string; text?: string }[] }).content;
  const first = content?.[0];
  if (!first || first.type !== "text" || !first.text) throw new Error("Missing text payload");
  return JSON.parse(first.text) as Record<string, unknown>;
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).not.toBe(true);
  return payload(result);
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-read-"));
  for (const folder of ["structure", "script", "cast", "style", "locations", "documents", "notes", "source", "media"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await write("bible/biblia.md", "---\nid: biblia\ntype: bible\ntitle: Biblia\n---\n\n# Biblia\n\n## Synopsis\n\nUna sinopsis.\n\n## Summary\n\nUn resumen.\n");
  await write("novelroot.json", JSON.stringify({
    name: "Temporal",
    customFields: { scene: [{ key: "return", heading: "Return", label: "Retorno", type: "text" }] },
  }));
  await write("structure/e1_4.md", `---
id: e1_4
type: scene
title: Escena
chapter: 1
location: Casa
custom: keep me
---

# Escena

## Summary

Una escena.

## Return

Contexto personalizado.

## Unknown

keep this
`);
  await write("script/e1_4.md", `---
id: e1_4
---

# Escena

Una luz aparece en el pasillo.

**Nora:** ¿Qué indica la señal?

> [choice] ¿Seguir?
> [option] Seguir -> e1_4
`);
  await write("cast/nora.md", "---\nid: nora\ntype: character\nname: Nora\nrole: personaje\n---\n\n# Nora\n");
  await write("style/nora.md", "---\nid: nora\ntype: voice\ncharacter: nora\n---\n\n# Nora\n\n## Tone\n\nclara\n\n## Never\n\n- no repite información\n");
  await write("locations/casa.md", "---\nid: casa\ntype: location\nname: Casa\n---\n\n# Casa\n");
  await write("notes/nota.md", "---\nid: nota\ntype: note\ntitle: Nota\ntarget: e1_4\n---\n\n## Note\n\nTexto\n");
  await write("documents/guia.md", "---\nid: guia\ntype: document\ntitle: Guía\n---\n\n# Guía\n\n## Document\n\nTexto\n");
  await write("source/legacy.md", "material de auditoría\n");
  await write("media/no-es-entidad.md", "El pasillo de Media no aparece en búsqueda ni validación.\n");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP stdio read-only", () => {
  it("completa el handshake, publica instrucciones estables y expone las tools", async () => {
    expect(client.getServerVersion()).toEqual({ name: "novelroot", version: "0.1.0-alpha.1" });
    expect(client.getInstructions()).toContain("ifNoneMatch");
    expect(client.getInstructions()).toContain("sceneOrder");
    expect(client.getInstructions()).toContain("No edites desde memoria");
    expect(client.getInstructions()).toContain("locations/");
    expect(client.getInstructions()).toContain("media/index.json");
    expect(client.getInstructions()).not.toContain("world/");
    expect(client.getInstructions()).not.toContain("production/");
    expect(client.getInstructions()).not.toContain(root);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "archive_entity",
      "create_entity",
      "create_script",
      "edit_markdown",
      "export_context_packet",
      "get_project_context",
      "get_recent_activity",
      "get_scene_matrix",
      "get_state_ledger",
      "get_style_context",
      "list_dialogue_rows",
      "list_workspace",
      "read_entity",
      "read_script",
      "restore_archive",
      "save_entity",
      "search_project",
      "simulate_script",
      "sync_project",
      "sync_result",
      "sync_status",
      "validate_project",
    ]);
  });

  it("lista un índice compacto y determinista", async () => {
    const raw = await client.callTool({ name: "list_workspace", arguments: {} });
    expect(raw).not.toHaveProperty("structuredContent");
    const first = payload(raw);
    const second = await call("list_workspace");
    expect(first.counts).toMatchObject({ scene: 1, character: 1, note: 1, document: 1, scripts: 1 });
    expect(first.folders).toEqual({
      bible: "bible/",
      scene: "structure/",
      script: "script/",
      character: "cast/",
      voice: "style/",
      location: "locations/",
      document: "documents/",
      note: "notes/",
    });
    expect(first.columns).toEqual(["type", "id", "title", "path"]);
    expect(first.items).toEqual([
      ["bible", "biblia", "Biblia", "bible/biblia.md"],
      ["character", "nora", "Nora", "cast/nora.md"],
      ["document", "guia", "Guía", "documents/guia.md"],
      ["location", "casa", "Casa", "locations/casa.md"],
      ["note", "nota", "Nota", "notes/nota.md"],
      ["scene", "e1_4", "Escena", "structure/e1_4.md"],
      ["voice", "nora", "nora", "style/nora.md"],
    ]);
    expect(first.sceneOrder).toEqual(["e1_4"]);
    expect(first.scripts).toEqual(["e1_4"]);
    expect(first).not.toHaveProperty("workspace");
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify(first).length).toBeLessThan(2_200);
  });

  it("lee la Biblia por secciones y usa ifNoneMatch", async () => {
    const bible = await call("get_project_context", { sections: ["synopsis", "canonRules"] });
    expect(bible.sections).toEqual({ synopsis: "Una sinopsis." });
    const conditional = await call("get_project_context", { ifNoneMatch: bible.revision });
    expect(conditional).toEqual({ notModified: true, revision: bible.revision });
  });

  it("usa ifNoneMatch para evitar relecturas y acepta ids", async () => {
    const list = await call("list_workspace");
    const file = path.join(root, "structure/e1_4.md");
    const fileStat = await fs.stat(file);
    const touched = new Date(fileStat.mtimeMs + 5_000);
    await fs.utimes(file, touched, touched);
    const unchangedByTouch = await call("list_workspace", { ifNoneMatch: list.revision });
    expect(unchangedByTouch).toEqual({ notModified: true, revision: list.revision });

    await write("structure/e1_4.md", `${await fs.readFile(file, "utf8")}\n`);
    const changed = await call("list_workspace", { ifNoneMatch: list.revision });
    expect(changed.revision).not.toBe(list.revision);
    const unchanged = await call("list_workspace", { ifNoneMatch: changed.revision });
    expect(unchanged).toEqual({ notModified: true, revision: changed.revision });

    const meta = await call("read_entity", { type: "scene", id: "e1_4" });
    expect(JSON.stringify(meta).length).toBeLessThan(1_000);
    const conditional = await call("read_entity", { type: "scene", id: "e1_4", ifNoneMatch: meta.revision });
    expect(conditional).toEqual({ notModified: true, revision: meta.revision });
  });

  it("lee sólo los campos pedidos y el contenido completo es explícito", async () => {
    const selected = await call("read_entity", {
      type: "scene", id: "e1_4", detail: "fields", fields: ["title", "summary", "return"],
    });
    expect(selected.fields).toEqual({ title: "Escena", summary: "Una escena.", return: "Contexto personalizado." });
    expect(selected).not.toHaveProperty("content");

    const full = await call("read_entity", { type: "scene", path: "structure/e1_4.md", detail: "fields", includeContent: true });
    expect(full.content).toContain("custom: keep me");
    expect(full.content).toContain("## Unknown\n\nkeep this");
  });

  it("lee un guion en outline o rango sin duplicar texto y bloques", async () => {
    const outline = await call("read_script", { sceneId: "e1_4" });
    expect(outline.title).toBe("Escena");
    expect(outline.scene).toMatchObject({ id: "e1_4", title: "Escena" });
    expect(outline.choices).toEqual([{ text: "Seguir", target: "e1_4", block: 2 }]);
    expect(outline).not.toHaveProperty("content");

    const range = await call("read_script", { path: "script/e1_4.md", mode: "range", startLine: 7, endLine: 9 });
    expect(range.content).toContain("Una luz aparece en el pasillo.");
    expect(range.content).toContain("Nora:");
    expect(range).not.toHaveProperty("blocks");
  });

  it("arma contexto de voz sin mandar el guion ni toda la novela", async () => {
    const style = await call("get_style_context", { characterId: "nora", sceneId: "e1_4" });
    expect(style.voice).toMatchObject({ fields: { tone: "clara", never: ["no repite información"] } });
    expect(style.character).toMatchObject({ id: "nora", fields: { name: "Nora", role: "personaje" } });
    expect(style).not.toHaveProperty("script");
    expect(JSON.stringify(style).length).toBeLessThan(2_500);
    const conditional = await call("get_style_context", { characterId: "nora", sceneId: "e1_4", ifNoneMatch: style.revision });
    expect(conditional).toEqual({ notModified: true, revision: style.revision });
  });

  it("busca y valida con salidas compactas", async () => {
    const search = await call("search_project", { query: "pasillo" });
    expect(search.matches).toEqual([{ path: "script/e1_4.md", line: 7, text: "Una luz aparece en el pasillo." }]);
    expect(search.count).toBe(1);
    const validation = await call("validate_project");
    expect(validation.valid).toBe(true);
    expect(validation.checkedEntities).toBe(7);
    expect(validation.checkedScripts).toBe(1);
  });

  it("valida sólo una entidad, una ruta o un capítulo", async () => {
    const scene = await call("validate_project", { type: "scene", id: "e1_4" });
    expect(scene).toMatchObject({ valid: true, checkedEntities: 1, checkedScripts: 1 });

    const character = await call("validate_project", { type: "character" });
    expect(character).toMatchObject({ valid: true, checkedEntities: 1, checkedScripts: 0 });

    const document = await call("validate_project", { type: "document", id: "guia" });
    expect(document).toMatchObject({ valid: true, checkedEntities: 1, checkedScripts: 0 });

    const byPath = await call("validate_project", { path: "structure/e1_4.md" });
    expect(byPath).toMatchObject({ valid: true, checkedEntities: 1, checkedScripts: 1 });

    const chapter = await call("validate_project", { chapter: "1" });
    expect(chapter).toMatchObject({ valid: true, checkedEntities: 1, checkedScripts: 1 });
  });

  it("rechaza traversal y rutas absolutas externas", async () => {
    for (const unsafe of ["../outside.md", "C:/outside.md", "\\\\server\\share\\outside.md"]) {
      const result = await client.callTool({ name: "read_entity", arguments: { type: "scene", path: unsafe } });
      expect(result.isError).toBe(true);
      expect(payload(result)).toMatchObject({ kind: "error" });
    }
  });
});
