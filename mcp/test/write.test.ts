import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildValues, parseEntity } from "../../core/src/document.ts";
import { SCENE_SCHEMA } from "../../core/src/schema/schemas.ts";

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

function backupPattern(relative: string): RegExp {
  const portable = relative.replace(/\\/g, "/");
  return new RegExp(`^\\.novelroot/backups/${portable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.\\d+\\.bak$`);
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

function scene(id: string, title: string, summary = "original"): string {
  return `---\nid: ${id}\ntype: scene\ntitle: ${title}\ncustom: keep me\n---\n\n# ${title}\n\n## Summary\n\n${summary}\n\n## Unknown\n\nkeep this\n`;
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-write-"));
  for (const folder of ["structure", "script", "cast", "style", "locations", "documents", "notes", "source"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await write("novelroot.json", JSON.stringify({ name: "Temporal" }));
  await write("structure/e1_4.md", scene("e1_4", "Escena"));
  await write("structure/conflict.md", scene("conflict", "Conflicto"));
  await write("structure/concurrent.md", scene("concurrent", "Concurrente"));
  await write("script/e1_4.md", "---\nid: e1_4\n---\n\n# Escena\n\n**Alex:** Hola.\n");
  await write("notes/nota.md", "---\nid: nota\ntype: note\ntitle: Nota\n---\n\n## Note\n\nTexto\n");
  await write("source/legacy.md", "auditoría\n");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-write-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP save and archive", () => {
  it("guarda con respuesta compacta, backup y contenido desconocido preservado", async () => {
    const before = await read("structure/e1_4.md");
    const stat = await fs.stat(path.join(root, "structure/e1_4.md"));
    const { raw, data } = await callOk("save_entity", {
      type: "scene",
      path: "structure/e1_4.md",
      values: { summary: "Nuevo resumen" },
      expectedMtimeMs: Math.trunc(stat.mtimeMs),
    });
    expect(data).toMatchObject({
      kind: "saved",
      type: "scene",
      id: "e1_4",
      changed: ["summary"],
      backup: expect.stringMatching(backupPattern("structure/e1_4.md")),
    });
    expect(data).not.toHaveProperty("content");
    expect(data).not.toHaveProperty("values");
    expect(JSON.stringify(data).length).toBeLessThan(500);
    expect((raw as { content?: unknown[] }).content?.[0]).toMatchObject({ type: "text" });
    const saved = await read("structure/e1_4.md");
    expect(saved).toContain("custom: keep me");
    expect(saved).toContain("## Unknown\n\nkeep this");
    expect(saved).toContain("## Summary\n\nNuevo resumen");
    expect(await read(String(data.backup))).toBe(before);
    expect((await fs.readdir(path.join(root, "structure"))).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("acepta revisiones ifMatch y devuelve unchanged sin escribir", async () => {
    const meta = await callOk("read_entity", { type: "scene", id: "e1_4" });
    const saved = await callOk("save_entity", {
      type: "scene", id: "e1_4", values: { summary: "Revisado" }, ifMatch: meta.data.revision,
    });
    expect(saved.data.kind).toBe("saved");
    expect(saved.data.revision).not.toBe(meta.data.revision);

    const unchanged = await callOk("save_entity", {
      type: "scene", id: "e1_4", values: { summary: "Revisado" }, ifMatch: saved.data.revision,
    });
    expect(unchanged.data).toEqual({ kind: "unchanged", revision: saved.data.revision });
  });

  it("exige revisión o mtime y valida valores antes de escribir", async () => {
    const before = await read("structure/e1_4.md");
    const missing = await call("save_entity", {
      type: "scene", path: "structure/e1_4.md", values: { summary: "Sin revisión" },
    });
    expect(missing.isError).toBe(true);
    expect(payload(missing)).toMatchObject({ kind: "error", code: "revisionRequired" });

    const stat = await fs.stat(path.join(root, "structure/e1_4.md"));
    const invalid = await call("save_entity", {
      type: "scene", path: "structure/e1_4.md", values: { chapter: "no-numero" },
      expectedMtimeMs: Math.trunc(stat.mtimeMs),
    });
    expect(invalid.isError).toBe(true);
    expect(payload(invalid)).toMatchObject({ kind: "error", code: "invalidEntity", issues: [{ code: "invalidNumber", key: "chapter" }] });
    expect(await read("structure/e1_4.md")).toBe(before);
  });

  it("devuelve Conflict por revisión y sólo Sobrescribe con overwrite explícito", async () => {
    const initial = await callOk("read_entity", { type: "scene", id: "conflict" });
    await write("structure/conflict.md", scene("conflict", "Conflicto", "external"));

    const conflict = await callOk("save_entity", {
      type: "scene", id: "conflict", values: { summary: "local" }, ifMatch: initial.data.revision,
    });
    expect(conflict.data).toMatchObject({ kind: "conflict", type: "scene", id: "conflict" });
    expect(await read("structure/conflict.md")).toContain("external");

    const overwritten = await callOk("save_entity", {
      type: "scene", id: "conflict", values: { summary: "local" }, overwrite: true,
    });
    expect(overwritten.data).toMatchObject({ kind: "saved", changed: ["summary"] });
    expect(await read("structure/conflict.md")).toContain("local");
    expect(overwritten.data.backup).toEqual(expect.stringMatching(backupPattern("structure/conflict.md")));
    expect(await read(String(overwritten.data.backup))).toContain("external");
  });

  it("crea entidades y una escena con su guion sin sobrescribir", async () => {
    const sceneCreated = await callOk("create_entity", {
      type: "scene",
      values: { title: "1.5 La sala", chapter: "1", movement: "sho" },
    });
    expect(sceneCreated.data).toMatchObject({
      kind: "created",
      type: "scene",
      id: "e1_5",
      path: "structure/e1_5.md",
      script: { path: "script/e1_5.md", created: true },
    });
    expect(await read("structure/e1_5.md")).toContain('title: "1.5 La sala"');
    expect(await read("script/e1_5.md")).toBe("# 1.5 La sala\n\nBorrador.\n");

    const second = await callOk("create_entity", {
      type: "scene",
      values: { title: "1.5 La sala" },
    });
    expect(second.data.id).toBe("e1_5-2");

    const character = await callOk("create_entity", {
      type: "character",
      values: { name: "Nuevo personaje" },
    });
    expect(character.data).toMatchObject({ kind: "created", id: "nuevo-personaje", path: "cast/nuevo-personaje.md" });

    const voice = await callOk("create_entity", {
      type: "voice",
      values: { character: "nuevo-personaje" },
    });
    expect(voice.data).toMatchObject({ kind: "created", path: "style/nuevo-personaje.md" });
    expect(await read("style/nuevo-personaje.md")).toContain("character: nuevo-personaje");

    const document = await callOk("create_entity", {
      type: "document",
      values: { title: "Guía interna", body: "Texto de prueba." },
    });
    expect(document.data).toMatchObject({
      kind: "created",
      type: "document",
      id: "guia-interna",
      path: "documents/guia-interna.md",
    });
    const documentContent = await read("documents/guia-interna.md");
    expect(documentContent).toContain('title: "Guía interna"');
    expect(documentContent).toContain("# Guía interna");
    expect(documentContent).toContain("Texto de prueba.");

    const fields = await callOk("read_entity", {
      type: "document",
      id: "guia-interna",
      detail: "fields",
      fields: ["title", "body"],
    });
    expect(fields.data.fields).toEqual({ title: "Guía interna", body: "Texto de prueba." });
    const validation = await callOk("validate_project", { type: "document", id: "guia-interna" });
    expect(validation.data.valid).toBe(true);
    const saved = await callOk("save_entity", {
      type: "document",
      id: "guia-interna",
      values: { body: "Texto actualizado." },
      ifMatch: fields.data.revision,
    });
    expect(saved.data.kind).toBe("saved");
    const reread = await callOk("read_entity", {
      type: "document",
      id: "guia-interna",
      detail: "fields",
      fields: ["body"],
    });
    expect(reread.data.fields).toEqual({ body: "Texto actualizado." });
  });

  it("edita guiones con parches chicos y mantiene el H1 derivado", async () => {
    const outline = await callOk("read_script", { sceneId: "e1_4" });
    const appended = await callOk("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "append",
      text: "**Alex:** Nueva línea.",
      ifMatch: outline.data.revision,
    });
    expect(appended.data).toMatchObject({ kind: "saved", path: "script/e1_4.md" });
    expect(JSON.stringify(appended.data).length).toBeLessThan(400);
    expect(await read("script/e1_4.md")).toContain("**Alex:** Hola.\n\n**Alex:** Nueva línea.");

    const replaced = await callOk("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "replace_text",
      oldText: "Nueva línea.",
      text: "Línea corregida.",
      ifMatch: appended.data.revision,
    });
    expect(replaced.data.kind).toBe("saved");
    const script = await read("script/e1_4.md");
    expect(script).toContain("# Escena");
    expect(script).toContain("Línea corregida.");
    expect(script).not.toContain("Nueva línea.");

    const stale = await callOk("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "append",
      text: "No debe entrar.",
      ifMatch: outline.data.revision,
    });
    expect(stale.data.kind).toBe("conflict");
    expect(await read("script/e1_4.md")).not.toContain("No debe entrar.");
  });

  it("inserta patrones de reemplazo de JavaScript como texto literal", async () => {
    const outline = await callOk("read_script", { sceneId: "e1_4" });
    const replacement = "$& $1 $` $' $$";
    const patched = await callOk("edit_markdown", {
      kind: "script",
      sceneId: "e1_4",
      op: "replace_text",
      oldText: "**Alex:** Hola.",
      text: replacement,
      ifMatch: outline.data.revision,
    });
    expect(patched.data.kind).toBe("saved");
    const script = await read("script/e1_4.md");
    expect(script).toContain(replacement);
    expect(script).not.toContain("**Alex:** Hola.");
  });

  it("hace dry run sin escribir", async () => {
    const meta = await callOk("read_entity", { type: "scene", id: "e1_4" });
    const before = await read("structure/e1_4.md");
    const preview = await callOk("save_entity", {
      type: "scene", id: "e1_4", values: { summary: "borrador" }, ifMatch: meta.data.revision, dryRun: true,
    });
    expect(preview.data).toMatchObject({ kind: "dryRun", changed: ["summary"] });
    expect(await read("structure/e1_4.md")).toBe(before);
  });

  it("archiva, conserva la ruta relativa y restaura sin sobrescribir", async () => {
    const before = await read("notes/nota.md");
    const { data } = await callOk("archive_entity", { type: "note", path: "notes/nota.md" });
    expect(data.kind).toBe("archived");
    expect(data.to).toMatch(/^_archivo\/\d+(?:-\d+)?\/notes\/nota\.md$/);
    await expect(fs.stat(path.join(root, "notes/nota.md"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await read(String(data.to))).toBe(before);
    const restored = await callOk("restore_archive", { type: "note", archivedPath: data.to });
    expect(restored.data).toEqual({ kind: "restored", type: "note", path: "notes/nota.md" });
    expect(await read("notes/nota.md")).toBe(before);
  });

  it("archivar una escena mueve ficha y guion juntos, y restaurar devuelve los dos", async () => {
    const sceneBefore = await read("structure/e1_4.md");
    const scriptBefore = await read("script/e1_4.md");
    const { data } = await callOk("archive_entity", { type: "scene", id: "e1_4" });
    const script = data.script as { from: string; to: string };
    expect(data.kind).toBe("archived");
    expect(data.to).toMatch(/^_archivo\/\d+(?:-\d+)?\/structure\/e1_4\.md$/);
    expect(script.to).toBe("script/e1_4.md");
    expect(script.from).toMatch(/^_archivo\/\d+(?:-\d+)?\/script\/e1_4\.md$/);
    await expect(fs.stat(path.join(root, "structure/e1_4.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(path.join(root, "script/e1_4.md"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await read(String(data.to))).toBe(sceneBefore);
    expect(await read(script.from)).toBe(scriptBefore);

    const restored = await callOk("restore_archive", { type: "scene", archivedPath: data.to });
    expect(restored.data.kind).toBe("restored");
    expect(restored.data.path).toBe("structure/e1_4.md");
    expect(restored.data.script).toMatchObject({ to: "script/e1_4.md" });
    expect(await read("structure/e1_4.md")).toBe(sceneBefore);
    expect(await read("script/e1_4.md")).toBe(scriptBefore);
  });

  it("rechaza traversal, absolutas externas y escritura en source/", async () => {
    const outside = path.join(root, "..", "novelroot-mcp-outside.md");
    await fs.rm(outside, { force: true }).catch(() => undefined);
    for (const unsafe of ["../novelroot-mcp-outside.md", "C:/outside.md", "source/legacy.md", "_archivo/x.md"]) {
      const result = await call("save_entity", {
        type: "scene", path: unsafe, values: { title: "Inseguro" }, overwrite: true,
      });
      expect(result.isError).toBe(true);
      expect(payload(result)).toMatchObject({ kind: "error" });
      const archived = await call("archive_entity", { type: "scene", path: unsafe });
      expect(archived.isError).toBe(true);
      expect(payload(archived)).toMatchObject({ kind: "error" });
    }
    await expect(fs.stat(outside)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await read("source/legacy.md")).toBe("auditoría\n");
  });

  it("rechaza un symlink que escapa del workspace", async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-outside-"));
    const link = path.join(root, "structure/escape");
    try {
      await fs.symlink(outside, link, process.platform === "win32" ? "junction" : "dir");
      await fs.writeFile(path.join(outside, "evil.md"), scene("outside", "Outside"), "utf8");
      const escapedRead = await call("read_entity", { type: "scene", path: "structure/escape/evil.md" });
      expect(escapedRead.isError).toBe(true);
      const listed = await callOk("list_workspace");
      expect(JSON.stringify(listed.data)).not.toContain("evil");
      const result = await call("save_entity", {
        type: "scene", path: "structure/escape/evil.md", values: { title: "Inseguro" }, overwrite: true,
      });
      expect(result.isError).toBe(true);
      expect(payload(result)).toMatchObject({ kind: "error" });
      expect(await fs.readFile(path.join(outside, "evil.md"), "utf8")).toBe(scene("outside", "Outside"));
    } finally {
      await fs.unlink(link).catch(() => undefined);
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it("serializa escrituras concurrentes al mismo path sin corrupción", async () => {
    const target = path.join(root, "structure/concurrent.md");
    const stat = await fs.stat(target);
    const expectedMtimeMs = Math.trunc(stat.mtimeMs);
    const [first, second] = await Promise.all([
      call("save_entity", { type: "scene", path: "structure/concurrent.md", values: { summary: "primera" }, expectedMtimeMs }),
      call("save_entity", { type: "scene", path: "structure/concurrent.md", values: { summary: "segunda" }, expectedMtimeMs }),
    ]);
    const outcomes = [payload(first), payload(second)].map((data) => data.kind).sort();
    expect(outcomes).toEqual(["conflict", "saved"]);
    const content = await read("structure/concurrent.md");
    const values = buildValues(parseEntity(content), SCENE_SCHEMA, "e1_4");
    expect(["primera", "segunda"]).toContain(values.summary);
    expect(content).toContain("custom: keep me");
    expect(content).toContain("## Unknown\n\nkeep this");
  });

  it("un error en la cola no bloquea la siguiente escritura", async () => {
    const failed = await call("archive_entity", { type: "scene", path: "structure/retry.md" });
    expect(failed.isError).toBe(true);
    await write("structure/retry.md", scene("retry", "Retry"));
    const recovered = await callOk("save_entity", {
      type: "scene", path: "structure/retry.md", values: { summary: "recuperado" }, overwrite: true,
    });
    expect(recovered.data.kind).toBe("saved");
    expect(await read("structure/retry.md")).toContain("recuperado");
  });

  it("delega el sync en la app abierta por el buzón", async () => {
    const inbox = path.join(root, ".novelroot/mcp/inbox");
    const outbox = path.join(root, ".novelroot/mcp/outbox");
    await fs.mkdir(outbox, { recursive: true });
    let handled = 0;
    // Stands in for the open app: answers each inbox command once.
    const timer = setInterval(() => {
      void (async () => {
        const names = await fs.readdir(inbox).catch(() => [] as string[]);
        for (const name of names) {
          if (!name.endsWith(".json")) continue;
          const file = path.join(inbox, name);
          const raw = await fs.readFile(file, "utf8").catch(() => null);
          if (!raw) continue;
          const command = JSON.parse(raw) as { id: string; command: string; state?: string };
          if (command.state) continue;
          handled += 1;
          await fs.writeFile(
            path.join(outbox, `${command.id}.json`),
            JSON.stringify({ id: command.id, state: "done", command: command.command, ok: true }),
            "utf8",
          );
          await fs.writeFile(file, JSON.stringify({ ...command, state: "done" }), "utf8");
        }
      })();
    }, 100);
    try {
      const status = await callOk("sync_status", {});
      expect(status.data).toMatchObject({ state: "done", command: "sync_status", ok: true });
      const result = await callOk("sync_result", { id: status.data.id });
      expect(result.data).toMatchObject({ state: "done" });
      expect(handled).toBeGreaterThan(0);
    } finally {
      clearInterval(timer);
    }
  });
});
