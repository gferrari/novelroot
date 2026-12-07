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

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).not.toBe(true);
  return payload(result);
}

const SCRIPT_A = `# Uno

**Lyra:** No sé dónde estoy.

Will se gira.

> [jump] b | if: flag

> [set] flag = true

> [set] debt = 1

> [background] bg_room

> [sound] missing_sfx
`;

const SCRIPT_B = `# Dos

**Will:** Vamos.

> [set] debt +2

> [jump] nowhere
`;

const MEDIA = JSON.stringify({
  v: 1,
  assets: [{
    id: "bg_room",
    kind: "background",
    role: "background",
    file: "media/backgrounds/bg_room.png",
    title: "Room",
    tags: [],
    category: "",
    source: "",
    license: "",
    bytes: 10,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }],
});

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-mcp-matrices-"));
  for (const folder of ["structure", "script", "cast", "style", "locations", "documents", "notes", "media"]) {
    await fs.mkdir(path.join(root, folder), { recursive: true });
  }
  await write("novelroot.json", JSON.stringify({
    name: "Matrices",
    speakerAliases: {
      Lyra: ["lyra-replica"],
      "La de abajo": ["lyra-original"],
    },
  }));
  await write("structure/a.md", "---\nid: a\ntype: scene\ntitle: \"1. Uno\"\nchapter: 1\nlocation: Casa\nbackground: bg_room\n---\n\n# 1. Uno\n\n## Summary\n\nPrimera.\n");
  await write("structure/b.md", "---\nid: b\ntype: scene\ntitle: \"2. Dos\"\nchapter: 2\nlocation: Faro\nbackground: bg_missing\n---\n\n# 2. Dos\n");
  await write("script/a.md", SCRIPT_A);
  await write("script/b.md", SCRIPT_B);
  await write("cast/lyra-replica.md", "---\nid: lyra-replica\ntype: character\nname: \"Lyra réplica\"\n---\n\n# Lyra réplica\n");
  await write("cast/lyra-original.md", "---\nid: lyra-original\ntype: character\nname: \"Lyra original\"\n---\n\n# Lyra original\n");
  await write("cast/will.md", "---\nid: will\ntype: character\nname: Will\n---\n\n# Will\n");
  await write("locations/casa.md", "---\nid: casa\ntype: location\nname: Casa\n---\n\n# Casa\n");
  await write("notes/note-a.md", "---\nid: note-a\ntype: note\ntitle: Confusión\ntarget: script/a.md\nstatus: open\nanchorLine: 3\nanchorText: \"No sé dónde estoy.\"\n---\n\n# Confusión\n\n## Note\n\nRevisar la voz.\n");
  await write("documents/dialogo.md", `---\nid: dialogo\ntype: document\ntitle: "Diálogo"\n---\n\n# Diálogo\n\n## Document\n\nFórmula de voz. ${"relleno ".repeat(300)}\n`);
  await write("media/index.json", MEDIA);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    cwd: MCP_ROOT,
    env: { ...getDefaultEnvironment(), NOVELROOT_WORKSPACE: root },
    stderr: "pipe",
  });
  client = new Client({ name: "novelroot-matrices-test", version: "1.0.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await client?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("MCP matrix tools", () => {
  it("get_scene_matrix returns scenes in reading order with sheet fields and checks", async () => {
    const matrix = await call("get_scene_matrix");
    expect(matrix.count).toBe(2);
    const scenes = matrix.scenes as Record<string, unknown>[];
    expect(scenes.map((scene) => scene.id)).toEqual(["a", "b"]);
    expect(scenes[0]).toMatchObject({
      title: "1. Uno",
      chapter: "1",
      location: "Casa",
      summary: "Primera.",
      scriptPath: "script/a.md",
      blockCount: 7,
      dialogueCount: 1,
    });
    const codes = (matrix.checks as { code: string }[]).map((check) => check.code);
    expect(codes).toContain("missingLocation");
    expect(codes).toContain("missingBackground");
    expect(codes).toContain("missingSound");
    expect(codes).toContain("jumpTargetMissing");

    const chapterTwo = await call("get_scene_matrix", { chapter: "2" });
    expect((chapterTwo.scenes as { id: string }[]).map((scene) => scene.id)).toEqual(["b"]);

    const projected = await call("get_scene_matrix", { fields: ["title", "location", "nope"] });
    expect(projected.scenes).toEqual([
      { id: "a", title: "1. Uno", location: "Casa" },
      { id: "b", title: "2. Dos", location: "Faro" },
    ]);
    expect(projected.unknownFields).toEqual(["nope"]);
  });

  it("list_dialogue_rows resolves speakers without inventing ids and crosses anchored notes", async () => {
    const rows = await call("list_dialogue_rows", { characterId: "lyra-replica" });
    expect(rows.count).toBe(1);
    const row = (rows.rows as Record<string, unknown>[])[0];
    expect(row).toMatchObject({
      sceneId: "a",
      chapter: "1",
      blockIndex: 0,
      line: 3,
      speaker: "Lyra",
      text: "No sé dónde estoy.",
      speakerMatch: "alias",
      characterIds: ["lyra-replica"],
    });
    expect(row.previous).toBeNull();
    expect((row.next as Record<string, unknown>).type).toBe("narration");
    expect(row.notes).toEqual([
      expect.objectContaining({ id: "note-a", status: "open", anchorLine: 3 }),
    ]);
    expect(rows.ambiguousSpeakers).toEqual([]);
    expect(rows.speakers).toEqual([
      expect.objectContaining({ speaker: "Lyra", match: "alias", characterIds: ["lyra-replica"] }),
    ]);

    const will = await call("list_dialogue_rows", { characterId: "will" });
    expect(will.count).toBe(1);
    expect((will.rows as { speaker: string }[])[0].speaker).toBe("Will");

    const wrongChapter = await call("list_dialogue_rows", { characterId: "lyra-replica", chapter: "2" });
    expect(wrongChapter.count).toBe(0);

    const trimmed = await call("list_dialogue_rows", { characterId: "lyra-replica", contextChars: 5 });
    const trimmedRow = (trimmed.rows as { next: { text: string } }[])[0];
    expect(trimmedRow.next.text.length).toBeLessThanOrEqual(5);

    const noContext = await call("list_dialogue_rows", { characterId: "lyra-replica", contextChars: 0 });
    expect((noContext.rows as { next: { text: string } }[])[0].next.text).toBe("");

    const page = await call("list_dialogue_rows", { characterId: "lyra-replica", limit: 1, offset: 1 });
    expect(page).toMatchObject({ count: 0, total: 1, offset: 1, limit: 1, truncated: false });
  });

  it("get_state_ledger follows real [set] values and reports untracked variables", async () => {
    const debt = await call("get_state_ledger", { variable: "debt" });
    expect(debt).toMatchObject({ tracked: true, type: "number", initial: null, final: "3" });
    expect((debt.scenes as Record<string, unknown>[]).map((scene) => [
      scene.sceneId,
      scene.initial,
      scene.final,
    ])).toEqual([
      ["a", null, "1"],
      ["b", "1", "3"],
    ]);

    const flag = await call("get_state_ledger", { variable: "flag" });
    expect(flag).toMatchObject({ tracked: true, type: "boolean", final: "true" });

    const missing = await call("get_state_ledger", { variable: "never_set" });
    expect(missing.tracked).toBe(false);
    expect(String(missing.reason)).toContain("never_set");
    expect(missing.availableVariables).toEqual(["debt", "flag"]);
  });

  it("export_context_packet builds one Markdown packet without writing the vault", async () => {
    const before = await fs.readFile(path.join(root, "structure/a.md"), "utf8");
    const packet = await call("export_context_packet", { chapters: ["1"] });
    expect(packet.format).toBe("markdown");
    const markdown = String(packet.markdown);
    expect(markdown).toContain("# Context packet");
    expect(markdown).toContain("## Scene matrix");
    expect(markdown).toContain("## Dialogue rows");
    expect(markdown).toContain("No sé dónde estoy.");
    expect(markdown).not.toContain("Vamos.");
    expect(markdown).toContain("Fórmula de voz.");
    expect(await fs.readFile(path.join(root, "structure/a.md"), "utf8")).toBe(before);

    const capped = await call("export_context_packet", { chapters: ["1"], maxChars: 1_000 });
    expect(capped.truncated).toBe(true);
    expect(String(capped.markdown).length).toBeLessThanOrEqual(1_000);
  });

  it("persists only the disposable script cache under .novelroot", async () => {
    await call("get_scene_matrix");
    const cachePath = path.join(root, ".novelroot", "matrices", "index.json");
    const cache = JSON.parse(await fs.readFile(cachePath, "utf8")) as {
      scripts: Record<string, { revision: string }>;
    };
    expect(Object.keys(cache.scripts).sort()).toEqual(["script/a.md", "script/b.md"]);
    expect(cache.scripts["script/a.md"].revision).toMatch(/^[a-f0-9]{12}$/);
  });
});
