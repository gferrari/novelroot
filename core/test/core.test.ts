import assert from "node:assert/strict";
import test from "node:test";
import {
  buildValues,
  parseEntity,
  serializeEntity,
  valuesSignature,
} from "../src/document.ts";
import {
  entityFromDocument,
  loadEntity,
  saveEntity,
} from "../src/entity.ts";
import {
  WORKSPACE_BACKUP_ROOT,
  workspaceBackupRelativePath,
  type FileDoc,
  type FileSystemPort,
  type SaveOutcome,
} from "../src/filesystem.ts";
import { isPathWithin, parseWorkspaceRelativePath, pathComparisonKey } from "../src/paths.ts";
import {
  compactActivityLog,
  latestActivityForPath,
  normalizeActivityPath,
  parseActivityEntry,
  parseActivityLine,
  parseActivityLog,
  serializeActivityEntry,
  type ActivityEntry,
} from "../src/activity.ts";
import { buildMcpActivation } from "../src/mcp.ts";
import { parseProjectSearch, searchProject, validateEntityValues, validateProject } from "../src/project.ts";
import {
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "../src/schema/schemas.ts";
import {
  buildCustomFieldsConfig,
  emptyCustomFieldDrafts,
  parseCustomSections,
  validateCustomFields,
} from "../src/schema/customFields.ts";
import { extendEntitySchema, workspaceSchemasFromConfig } from "../src/schema/workspaceSchemas.ts";
import { parseScriptForReading } from "../src/scriptReader.ts";
import {
  createScriptBlock,
  insertScriptBlock,
  moveScriptBlock,
  parseScript,
  removeScriptBlock,
  serializeScript,
  scriptBlockSnippet,
  scriptChoices,
  speakerLabel,
  splitHiddenSpeaker,
} from "../src/scriptBlocks.ts";
import {
  buildRouteLanes,
  buildSceneMap,
  scriptChoicesFromBlocks,
} from "../src/scriptMap.ts";
import { buildProjectFlow } from "../src/scriptFlow.ts";
import {
  analyzeCondition,
  evaluateCondition,
  parseCondition,
  validateCondition,
} from "../src/conditions.ts";
import {
  runtimeDerivedFromConfig,
  simulateScript,
  validateRuntimeScripts,
  type RuntimeScriptInput,
} from "../src/runtime.ts";
import {
  parseMcpSession,
  parseMcpSessionText,
  serializeMcpSession,
} from "../src/mcpSession.ts";
import { buildScriptPrintDocument, type ScriptPrintSourceScene } from "../src/scriptPrint.ts";
import { firstHeading, guardScriptHeadingChange, replaceFirstHeading } from "../src/scriptTitle.ts";
import { enqueueWrite } from "../src/writeQueue.ts";

const TEST_DERIVED = runtimeDerivedFromConfig({
  route_open: { type: "boolean", expression: "loop_count >= 6" },
  route_trust: { type: "boolean", expression: "ally_trust || loop_explained" },
  loop_stage: { type: "number", expression: "loop_count" },
});

const SCENE = `---
id: e1_4
type: scene
title: "1.4 El umbral"
custom: keep me
---

# 1.4 El umbral

## Summary

old summary

## Beats

1. one
2. two

## Unknown

keep this
`;

function doc(content: string, mtimeMs = 1, path = "structure/e1_4.md"): FileDoc {
  return { path, content, mtimeMs, size: content.length };
}

function memoryFs(initial: FileDoc): FileSystemPort & { file: FileDoc } {
  const state = { file: initial };
  return Object.assign(state, {
    async read(path: string) {
      assert.equal(pathComparisonKey(path), pathComparisonKey(initial.path));
      return state.file;
    },
    async list() { return []; },
    async save(_path: string, content: string, expectedMtimeMs: number | null): Promise<SaveOutcome> {
      if (expectedMtimeMs !== null && expectedMtimeMs !== state.file.mtimeMs) {
        return { kind: "conflict", currentMtimeMs: state.file.mtimeMs };
      }
      state.file = doc(content, state.file.mtimeMs + 1, state.file.path);
      return { kind: "saved", mtimeMs: state.file.mtimeMs, backup: null };
    },
    async archive() { return "_archivo/1/structure/e1_4.md"; },
  });
}

test("parser and serializer are idempotent and preserve unknown keys and sections", () => {
  const parsed = parseEntity(SCENE);
  const values = buildValues(parsed, SCENE_SCHEMA, "e1_4");
  values.summary = "new summary";
  values.beats = ["one", "two", "three"];
  const first = serializeEntity(parsed, SCENE_SCHEMA, values);
  assert.match(first, /custom: keep me/);
  assert.match(first, /## Unknown\n\nkeep this/);
  assert.match(first, /3\. three/);
  const reparsed = parseEntity(first);
  const second = serializeEntity(reparsed, SCENE_SCHEMA, buildValues(reparsed, SCENE_SCHEMA, "e1_4"));
  assert.equal(second, first);
});

test("unknown custom sections survive after the custom field leaves the schema", () => {
  const extended = extendEntitySchema(SCENE_SCHEMA, [
    { key: "return", heading: "Return", label: "Retorno", type: "text", custom: true },
  ]);
  const values = buildValues(parseEntity(SCENE), extended, "e1_4");
  values.return = "manual prose";
  const withCustom = serializeEntity(parseEntity(SCENE), extended, values);
  const baseValues = buildValues(parseEntity(withCustom), SCENE_SCHEMA, "e1_4");
  baseValues.summary = "later save";
  const output = serializeEntity(parseEntity(withCustom), SCENE_SCHEMA, baseValues);
  assert.match(output, /## Return\n\nmanual prose/);
  assert.match(output, /custom: keep me/);
});

test("titles are derived and voice headings are not replaced by foreign keys", () => {
  assert.equal(replaceFirstHeading(SCENE, "Nuevo título").includes("# Nuevo título"), true);
  assert.equal(firstHeading(replaceFirstHeading(SCENE, "Nuevo título")), "Nuevo título");
  assert.deepEqual(guardScriptHeadingChange("# Canonical\n\nBody", "# Manual\n\nBody", "Canonical"), {
    content: "# Canonical\n\nBody",
    blocked: true,
  });
  const voice = parseEntity("---\nid: alex\ntype: voice\ncharacter: alex\n---\n\n# Alex\n\n## Tone\n\nold\n");
  const values = buildValues(voice, VOICE_SCHEMA, "alex");
  values.tone = "new";
  assert.match(serializeEntity(voice, VOICE_SCHEMA, values), /# Alex/);
});

test("scriptReader groups choices and preserves unknown blocks", () => {
  assert.deepEqual(parseScriptForReading(`> [choice] ¿Qué hacés?
> [option] Seguir -> e1_4 | flag: saw_light
> [custom] keep me
`), [
    { type: "choice", text: "¿Qué hacés?", options: [{ text: "Seguir", target: "e1_4", flag: "saw_light" }] },
    { type: "unknown", text: "> [custom] keep me" },
  ]);
});

const SCRIPT_SOURCE = `---
id: e1_3
type: scene
title: "1.3 Sala de espera"
route: Ruta A
custom: keep me
---

# 1.3 Sala de espera

## Summary

Resumen que pertenece a la ficha, no al guion.

Una luz se enciende en la sala. Alex revisa una nota.
Una señal parpadea junto a la puerta.

**Alex:** ¿Qué indica la señal?

> [background] bg_test_room
> [sound] rain_loop
> [transition] fade

> [choice] ¿Continuar o volver?
> [option] Seguir la luz -> e1_4 | flag: saw_light
> [option] Volver -> e1_2
> [option] Revisar la nota -> e1_6

> [effect] camera_shake

## Sección desconocida

Este bloque no lo entiende el editor y debe sobrevivir.

> [custom] keep this tag

Las señales cambian de posición. La puerta queda abierta.
`;

test("script block parser and serializer round-trip without losing anything", () => {
  const document = parseScript(SCRIPT_SOURCE);
  assert.equal(serializeScript(document), SCRIPT_SOURCE);
  assert.equal(serializeScript(parseScript(serializeScript(document))), SCRIPT_SOURCE);

  assert.deepEqual(
    document.blocks.filter((block) => block.type !== "unknown").map((block) => block.type),
    ["narration", "narration", "dialogue", "background", "sound", "transition", "choice", "effect", "narration", "narration"],
  );

  const choice = document.blocks.find((block) => block.type === "choice");
  assert.ok(choice && choice.type === "choice");
  assert.equal(choice.options.length, 3);
  assert.deepEqual(choice.options[0], {
    text: "Seguir la luz",
    target: "e1_4",
    flag: "saw_light",
  });

  assert.match(serializeScript(document), /## Sección desconocida/);
  assert.match(serializeScript(document), /> \[custom\] keep this tag/);
  assert.match(serializeScript(document), /custom: keep me/);
});

test("block edits preserve front-matter, unknown sections and trailing whitespace", () => {
  const document = parseScript(SCRIPT_SOURCE);
  const edited = {
    ...document,
    blocks: document.blocks.map((block) =>
      block.type === "narration" && block.text.startsWith("Una luz")
        ? { ...block, text: "La luz de la sala permanece encendida." }
        : block,
    ),
  };
  const output = serializeScript(edited);
  assert.match(output, /custom: keep me/);
  assert.match(output, /## Sección desconocida/);
  assert.match(output, /La luz de la sala permanece encendida\./);
  assert.equal(output.endsWith("\n"), true);

  const reloaded = parseScript(output);
  assert.equal(
    reloaded.blocks.some(
      (block) => block.type === "narration" && block.text === "La luz de la sala permanece encendida.",
    ),
    true,
  );
  assert.equal(serializeScript(reloaded), output);
});

test("block insert, move and remove keep the canonical order and separators", () => {
  const document = parseScript(SCRIPT_SOURCE);
  const inserted = insertScriptBlock(
    document,
    1,
    createScriptBlock("dialogue", { speaker: "Nora", text: "Quedate quieto.", leading: [""] }),
  );
  const dialogue = inserted.blocks[1];
  assert.equal(dialogue.type, "dialogue");
  assert.equal(serializeScript(inserted).includes("**Nora:** Quedate quieto."), true);

  const moved = moveScriptBlock(inserted, 1, 3);
  assert.equal(moved.blocks[3].type, "dialogue");
  const removed = removeScriptBlock(moved, 3);
  assert.equal(removed.blocks.some((block) => block.type === "dialogue" && block.speaker === "Nora"), false);
  assert.equal(serializeScript(parseScript(serializeScript(removed))), serializeScript(removed));
});

test("unknown option metadata survives while flags stay first-class", () => {
  const document = parseScript(`> [choice] ¿Esperar?
> [option] Esperar -> e1_6 | flag: waited | if: saw_light
`);
  const choice = document.blocks[0];
  assert.ok(choice && choice.type === "choice");
  assert.equal(choice.options[0].flag, "waited");
  assert.equal(choice.options[0].condition, "saw_light");
  assert.equal(choice.options[0].extra, undefined);
  const output = serializeScript(document);
  assert.match(output, /\| flag: waited \| if: saw_light/);

  const templates = [
    scriptBlockSnippet("dialogue"),
    scriptBlockSnippet("narration"),
    scriptBlockSnippet("background"),
    scriptBlockSnippet("sound"),
    scriptBlockSnippet("transition"),
    scriptBlockSnippet("effect"),
  ];
  for (const template of templates) {
    assert.equal(template.length > 0, true);
  }
  assert.match(scriptBlockSnippet("choice"), /> \[choice\]/);
});

test("map builders derive decisions, titles, routes and lanes without stored positions", () => {
  const document = parseScript(SCRIPT_SOURCE);
  const choices = scriptChoicesFromBlocks(document.blocks);
  assert.equal(choices.length, 1);
  assert.equal(scriptChoices(document.blocks).length, 1);

  const scenes = [
    { id: "e1_3", title: "Sala de espera", chapter: "1", route: "Ruta A", hasScript: true },
    { id: "e1_4", title: "El umbral", chapter: "1", route: "Ruta A", hasScript: true },
    { id: "e1_2", title: "La sala", chapter: "1", route: "Ruta A", hasScript: true },
    { id: "e1_6", title: "La nota", chapter: "1", route: "Ruta B", hasScript: false },
  ];
  const map = buildSceneMap(scenes[0], choices, scenes);
  assert.equal(map.optionCount, 3);
  assert.equal(map.decisions[0].options[0].targetTitle, "El umbral");
  assert.equal(map.decisions[0].options[2].targetRoute, "Ruta B");
  assert.equal(map.decisions[0].options[2].targetHasScript, false);

  const lanes = buildRouteLanes(scenes, [{ sceneId: "e1_3", choices }], "Ruta A");
  assert.deepEqual(lanes.map((lane) => lane.route), ["Ruta A", "Ruta B"]);
  assert.equal(lanes[0].chapters[0].scenes.length, 3);
  assert.equal(lanes[0].chapters[0].scenes.find((scene) => scene.id === "e1_3")?.crossesRoute, true);
  assert.equal(lanes[1].chapters[0].scenes[0].id, "e1_6");
});

test("project flow connects sequence, choices, convergence and missing targets", () => {
  const flowScenes = [
    { id: "e1_1", title: "1.1 Inicio", chapter: "1", hasScript: true },
    { id: "e1_2", title: "1.2 Decisión", chapter: "1", hasScript: true },
    { id: "e1_3", title: "1.3 Paja", chapter: "1", hasScript: true },
    { id: "e1_4", title: "1.4 Madera", chapter: "1", hasScript: true },
    { id: "e2_1", title: "2.1 Ladrillo", chapter: "2", hasScript: true },
    { id: "e2_2", title: "2.2 Tormenta", chapter: "2", hasScript: true },
  ];
  const flowScripts = [
    {
      sceneId: "e1_2",
      choices: [{
        text: "¿Qué camino?",
        options: [
          { text: "Paja", target: "e1_3", flag: "paja" },
          { text: "Madera", target: "e1_4" },
        ],
      }],
    },
    {
      sceneId: "e1_3",
      choices: [{
        text: "¿Qué hacés?",
        options: [
          { text: "Ladrillo", target: "e2_1" },
          { text: "Tormenta", target: "e2_2" },
        ],
      }],
    },
    {
      sceneId: "e1_4",
      choices: [{
        text: "¿Qué hacés?",
        options: [
          { text: "Ladrillo", target: "e2_1" },
          { text: "Tormenta", target: "e2_2" },
          { text: "Faltante", target: "e9_9" },
        ],
      }],
    },
  ];

  const flow = buildProjectFlow(flowScenes, flowScripts);
  const byId = new Map(flow.nodes.map((node) => [node.scene.id, node]));

  assert.equal(flow.startId, "e1_1");
  assert.equal(byId.get("e1_1")?.outgoing[0]?.kind, "sequence");
  assert.equal(byId.get("e1_1")?.outgoing[0]?.to, "e1_2");
  assert.equal(byId.get("e1_2")?.outgoing.length, 2);
  assert.equal(byId.get("e1_2")?.outgoing[0]?.flag, "paja");
  assert.equal(byId.get("e1_2")?.outgoing[0]?.optionIndex, 0);
  assert.equal(byId.get("e1_2")?.outgoing[0]?.order, 0);
  assert.equal(byId.get("e1_2")?.outgoing[1]?.optionIndex, 1);
  assert.equal(byId.get("e1_2")?.outgoing[1]?.order, 1);
  assert.equal(byId.get("e2_2")?.incoming.length, 3);
  assert.equal(byId.get("e2_2")?.isTerminal, true);
  assert.equal(byId.get("e1_4")?.missingTargets, 1);
  assert.equal(flow.diagnostics.decisions, 3);
  assert.equal(flow.diagnostics.missingTargets, 1);
  assert.equal(flow.diagnostics.unreachable, 0);
  assert.equal(flow.diagnostics.terminals, 1);
  assert.deepEqual(flow.chapters.map((chapter) => chapter.label), [
    "Capítulo 1",
    "Capítulo 2",
  ]);
});

test("print projection turns a script into readable prose", () => {
  const scenes: ScriptPrintSourceScene[] = [
    {
      id: "e1_1",
      title: "1.1 Inicio",
      chapter: "1",
      location: "Claro",
      time: "Alba",
      blocks: [
        { type: "background", value: "bg_claro_alba" },
        { type: "sound", value: "aves_al_alba" },
        { type: "narration", text: "La niebla se levanta." },
        { type: "dialogue", speaker: "Trotón", text: "Vamos." },
        { type: "effect", value: "temblor" },
        { type: "transition", value: "fundido_sendero" },
        {
          type: "choice",
          text: "¿Qué hacés?",
          options: [
            { text: "Entrar", target: "e1_2", flag: "ruta" },
            { text: "Esperar" },
          ],
        },
        { type: "unknown", text: "# Encabezado interno" },
      ],
    },
    {
      id: "e2_1",
      title: "2.1 Ladrillo",
      chapter: "2",
      blocks: [{ type: "narration", text: "Fin." }],
    },
  ];

  const document = buildScriptPrintDocument({
    title: "Example story",
    scenes,
    generatedAt: new Date("2026-11-27T12:00:00Z"),
  });

  assert.deepEqual(document.chapters.map((chapter) => chapter.label), [
    "Capítulo 1",
    "Capítulo 2",
  ]);
  assert.deepEqual(document.chapters[0].scenes[0].paragraphs, [
    { type: "direction", text: "Aves al alba." },
    { type: "narration", text: "La niebla se levanta." },
    { type: "dialogue", speaker: "Trotón", text: "Vamos." },
    { type: "direction", text: "Temblor." },
    { type: "direction", text: "Fundido sendero." },
    { type: "choice", text: "¿Qué hacés?", options: ["Entrar", "Esperar"] },
  ]);
  assert.equal(document.generatedAt, "2026-11-27T12:00:00.000Z");
  const serialized = JSON.stringify(document);
  assert.equal(serialized.includes("bg_claro"), false);
  assert.equal(serialized.includes("flag"), false);
  assert.equal(serialized.includes("Encabezado"), false);
});

test("schemas and customFields validate without losing unknown config", () => {
  const custom = parseCustomSections([{ key: "return", heading: "Return", label: "Retorno", type: "text" }]);
  assert.equal(custom[0].custom, true);
  assert.deepEqual(validateCustomFields("scene", [
    { key: "summary", heading: "Summary", label: "Duplicado", type: "text", custom: true },
  ]).map((issue) => issue.code), ["systemKey"]);
  const drafts = { ...emptyCustomFieldDrafts(), scene: custom };
  const config = buildCustomFieldsConfig({ unknown: true, customFields: { legacy: [] } }, drafts);
  assert.equal(config.unknown, true);
  assert.deepEqual(config.customFields, { legacy: [], scene: custom.map((field) => ({ ...field, custom: true })) });
  assert.equal(workspaceSchemasFromConfig(config).scene.sections.some((section) => section.key === "return"), true);
});

test("entity validation reports required fields and bad structured values", () => {
  const issues = validateEntityValues(SCENE_SCHEMA, { id: "e1_4", type: "scene", title: "", chapter: "x" });
  assert.equal(issues.some((issue) => issue.code === "required" && issue.key === "title"), true);
  assert.equal(issues.some((issue) => issue.code === "invalidNumber" && issue.key === "chapter"), true);
  assert.equal(validateEntityValues(SCENE_SCHEMA, { type: "character" }).some((issue) => issue.code === "invalidType" && issue.key === "type"), true);
});

test("project validation checks script targets without implementing branch runtime", () => {
  const schemas = workspaceSchemasFromConfig({});
  const report = validateProject([
    doc(`---\nid: e1_4\ntype: scene\ntitle: Escena\n---\n\n# Escena\n`, 1),
  ], schemas, [
    doc("> [choice] Elegir\n> [option] Ir -> missing\n", 1, "script/e1_4.md"),
  ]);
  assert.equal(report.valid, false);
  assert.equal(report.issues.some((issue) => issue.code === "missingTarget" && issue.value === "missing"), true);
});

test("search returns stable path, line and text", () => {
  assert.deepEqual(searchProject([doc("uno\nDos\n", 1, "structure/e1_4.md")], "dos"), [
    { path: "structure/e1_4.md", line: 2, text: "Dos" },
  ]);
  assert.equal(valuesSignature({ b: "x", a: "y" }), valuesSignature({ a: "y", b: "x" }));
  assert.equal(pathComparisonKey("C:\\Workspace\\Scene.md"), "c:/workspace/scene.md");
  assert.throws(() => parseWorkspaceRelativePath("../outside.md"), /traversal/);
  assert.throws(() => parseWorkspaceRelativePath("C:/outside.md"), /absolutas/);
  assert.equal(isPathWithin("/", "/scene.md"), true);
});

test("search operators filter path, speaker, phrases, exclusions and regex", () => {
  const documents = [
    doc("**Lyra:** No sé dónde estoy.\nOtra línea.\n", 1, "script/c2_01.md"),
    doc("**Will:** Vamos.\nNo sé dónde estoy.\n", 2, "script/c2_02.md"),
    doc("Lyra camina.\n", 3, "notes/n1.md"),
  ];

  assert.deepEqual(searchProject(documents, "path:script/c2 speaker:Lyra"), [
    { path: "script/c2_01.md", line: 1, text: "**Lyra:** No sé dónde estoy." },
  ]);
  assert.deepEqual(searchProject(documents, '"no sé dónde" -vamos'), [
    { path: "script/c2_01.md", line: 1, text: "**Lyra:** No sé dónde estoy." },
    { path: "script/c2_02.md", line: 2, text: "No sé dónde estoy." },
  ]);
  assert.deepEqual(searchProject(documents, "/^Otra\\s+línea\\.$/"), [
    { path: "script/c2_01.md", line: 2, text: "Otra línea." },
  ]);
  assert.deepEqual(searchProject(documents, "path:notes"), [
    { path: "notes/n1.md", line: 1, text: "Lyra camina." },
  ]);
  assert.deepEqual(parseProjectSearch('path:"script/c2 01" -borrar /Lyra:\\s+/i'), {
    terms: [],
    phrases: [],
    exclude: ["borrar"],
    path: "script/c2 01",
    regex: { source: "Lyra:\\s+", flags: "i" },
  });
  assert.throws(() => searchProject(documents, "/[/"), /Invalid regular expression/);
});

test("workspace backup paths mirror content under the internal backup root", () => {
  assert.equal(
    workspaceBackupRelativePath("structure/e1_4.md", "1795833910581"),
    `${WORKSPACE_BACKUP_ROOT}/structure/e1_4.md.1795833910581.bak`,
  );
  assert.throws(() => workspaceBackupRelativePath("../outside.md", "1"), /traversal/i);
  assert.throws(() => workspaceBackupRelativePath("structure/e1_4.md", "bad"), /timestamp/i);
});

test("WriteQueue serializes a normalized path and recovers after an error", async () => {
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = enqueueWrite("C:\\Workspace\\Scene.md", async () => {
    order.push("first:start");
    await gate;
    order.push("first:end");
  });
  const second = enqueueWrite("c:/workspace/SCENE.md", async () => { order.push("second"); });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["first:start"]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first:start", "first:end", "second"]);

  await assert.rejects(enqueueWrite("same.md", async () => { throw new Error("failed"); }));
  assert.equal(await enqueueWrite("same.md", async () => "next"), "next");
});

test("a hidden speaker keeps the real character", () => {
  assert.deepEqual(splitHiddenSpeaker("Lyra réplica (???)"), {
    name: "Lyra réplica",
    hidden: true,
  });
  assert.deepEqual(splitHiddenSpeaker("???"), { name: "???", hidden: false });
  assert.deepEqual(splitHiddenSpeaker("Will"), { name: "Will", hidden: false });
  assert.equal(speakerLabel("Lyra réplica", true), "Lyra réplica (???)");
  assert.equal(speakerLabel("Lyra réplica", false), "Lyra réplica");
  assert.equal(speakerLabel("", true), "");
});

test("MCP activation generates a portable stdio config and copyable prompt", () => {
  const activation = buildMcpActivation("D:\\Apps\\NovelRoot\\novelroot-mcp.exe", "D:\\Novelas\\Mi novela");
  assert.deepEqual(activation.config, {
    mcpServers: {
      novelroot: {
        command: "D:\\Apps\\NovelRoot\\novelroot-mcp.exe",
        args: [],
        env: { NOVELROOT_WORKSPACE: "D:\\Novelas\\Mi novela" },
      },
    },
  });
  assert.match(activation.prompt, /sceneOrder sorts scenes by chapter and title/);
  assert.match(activation.prompt, /Do not install Node or start HTTP/);
  assert.match(activation.prompt, /locations\/ is the place catalogue/);
  assert.match(activation.prompt, /media\/index\.json/);
  assert.doesNotMatch(activation.prompt, /world\/|production\//);
  assert.match(activation.prompt, /D:\\\\Apps\\\\NovelRoot\\\\novelroot-mcp\.exe/);
  assert.ok(activation.prompt.indexOf("Work incrementally") < activation.prompt.indexOf('"command"'));
  assert.ok(activation.prompt.trimEnd().endsWith("}"));
});

test("entity save reports mtime conflicts and never overwrites implicitly", async () => {
  const fs = memoryFs(doc(SCENE, 1));
  const loaded = await loadEntity(fs, "structure/e1_4.md", SCENE_SCHEMA);
  const values = { ...loaded.values, summary: "local" };
  fs.file = doc(SCENE.replace("old summary", "external"), 2);
  const result = await saveEntity(fs, loaded, SCENE_SCHEMA, values);
  assert.equal(result.outcome.kind, "conflict");
  assert.equal(fs.file.content.includes("external"), true);
  assert.equal(fs.file.content.includes("local"), false);
  const forced = await saveEntity(fs, loaded, SCENE_SCHEMA, values, true);
  assert.equal(forced.outcome.kind, "saved");
  assert.equal(entityFromDocument(fs.file, SCENE_SCHEMA).values.summary, "local");
});

test("activity parses valid lines and ignores malformed entries", () => {
  const log = [
    '{"v":1,"path":"script/e1_3.md","at":"2026-11-27T10:30:00-03:00","actor":"user","action":"save","mtime":1764253800000}',
    'not json',
    '{"v":1,"path":"../outside.md","at":"2026-11-27T10:31:00-03:00","actor":"agent","action":"edit"}',
    '{"v":1,"path":"script/e1_3.md","at":"2026-11-27T10:32:00-03:00","actor":"external","action":"external"}',
    '{"v":2,"path":"script/e1_3.md","at":"2026-11-27T10:33:00-03:00","actor":"user","action":"save"}',
    '',
  ].join("\n");

  const entries = parseActivityLog(log);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    v: 1,
    path: "script/e1_3.md",
    at: "2026-11-27T10:30:00-03:00",
    actor: "user",
    action: "save",
    mtime: 1764253800000,
  });
  assert.equal(entries[1].actor, "external");
  assert.equal(parseActivityLine(""), null);
  assert.equal(parseActivityEntry({ v: 1, path: "script/e1_3.md", at: "ayer", actor: "user", action: "save" }), null);
});

test("activity rejects traversal, absolute paths and its own log", () => {
  assert.equal(normalizeActivityPath("script/e1_3.md"), "script/e1_3.md");
  assert.equal(normalizeActivityPath("script\\e1_3.md"), "script/e1_3.md");
  assert.equal(normalizeActivityPath("../outside.md"), null);
  assert.equal(normalizeActivityPath("C:/outside.md"), null);
  assert.equal(normalizeActivityPath("/outside.md"), null);
  assert.equal(normalizeActivityPath(".novelroot/activity.jsonl"), null);
});

test("activity returns the latest entry per path and compacts without losing it", () => {
  const entries: ActivityEntry[] = [
    { v: 1, path: "script/a.md", at: "2026-11-27T10:00:00Z", actor: "user", action: "save", mtime: 1 },
    { v: 1, path: "script/b.md", at: "2026-11-27T10:01:00Z", actor: "agent", action: "edit", mtime: 2 },
    { v: 1, path: "script/a.md", at: "2026-11-27T10:02:00Z", actor: "external", action: "external", mtime: 3 },
    { v: 1, path: "script/a.md", at: "2026-11-27T10:03:00Z", actor: "user", action: "save", mtime: 4 },
  ];
  assert.equal(latestActivityForPath(entries, "script\\A.md")?.mtime, 4);
  assert.deepEqual(compactActivityLog(entries).map((entry) => [entry.path, entry.at]), [
    ["script/b.md", "2026-11-27T10:01:00Z"],
    ["script/a.md", "2026-11-27T10:03:00Z"],
  ]);
  assert.equal(serializeActivityEntry(entries[3]).includes('"mtime":4'), true);
});

test("condition grammar is safe, typed and side-effect free", () => {
  const catalog = {
    loop_count: "number" as const,
    ally_trust: "boolean" as const,
    loop_explained: "boolean" as const,
    final_route: "string" as const,
    route_open: "boolean" as const,
  };
  assert.deepEqual(validateCondition("loop_count >= 6 && !route_open", catalog), []);
  assert.deepEqual(validateCondition('final_route == "route_a" || final_route == \'route_b\'', catalog), []);
  assert.equal(validateCondition("loop_count = 1", catalog)[0]?.code, "conditionSyntax");
  assert.equal(validateCondition("loop_count()", catalog)[0]?.code, "conditionSyntax");
  assert.equal(validateCondition("loop_count >= true", catalog)[0]?.code, "conditionType");
  assert.equal(validateCondition("missing_flag", catalog)[0]?.code, "unknownVariable");
  assert.equal(analyzeCondition("ally_trust || loop_explained", catalog).type, "boolean");

  const expression = parseCondition("!(loop_count >= 6) && ally_trust");
  assert.equal(
    evaluateCondition(expression, (name) =>
      name === "loop_count" ? 1 : name === "ally_trust" ? true : false,
    ),
    true,
  );
});

test("script parser preserves jumps, sets and option conditions", () => {
  const source = `> [jump] e1_3 | if: ruta_sola
> [set] loop_count +1
> [set] ally_trust = true
> [choice] ¿Qué hacés?
> [option] Ayudar -> e1_4 | flag: ally_helped | if: ally_trust
> [option] Ir -> e1_5 | unless: route_open
`;
  const document = parseScript(source);
  const jump = document.blocks[0];
  const increment = document.blocks[1];
  const assign = document.blocks[2];
  const choice = document.blocks[3];
  assert.ok(jump && jump.type === "jump");
  assert.deepEqual({ target: jump.target, condition: jump.condition }, { target: "e1_3", condition: "ruta_sola" });
  assert.ok(increment && increment.type === "set");
  assert.deepEqual({ variable: increment.variable, operator: increment.operator, value: increment.value }, {
    variable: "loop_count",
    operator: "increment",
    value: "1",
  });
  assert.ok(assign && assign.type === "set");
  assert.equal(assign.value, "true");
  assert.ok(choice && choice.type === "choice");
  assert.equal(choice.options[0].condition, "ally_trust");
  assert.equal(choice.options[1].unless, "route_open");
  assert.equal(serializeScript(document), source);
});

test("runtime keeps booleans, counters, enums and derived values", () => {
  const scripts: RuntimeScriptInput[] = [
    {
      sceneId: "start",
      content: `> [set] loop_count +1
> [set] ally_trust = true
> [set] final_route = route_a
> [jump] done
`,
    },
    { sceneId: "done", content: "Final.\n" },
  ];
  const result = simulateScript({ scripts, startScene: "start", derived: TEST_DERIVED });
  assert.equal(result.status, "completed");
  assert.equal(result.sceneId, "done");
  assert.equal(result.state.loop_count, 1);
  assert.equal(result.state.ally_trust, true);
  assert.equal(result.state.final_route, "route_a");
  assert.equal(result.derived.route_open, false);
  assert.equal(result.derived.route_trust, true);
  assert.equal(result.derived.loop_stage, 1);
});

test("runtime filters choices by conditions and follows conditional jumps", () => {
  const scripts: RuntimeScriptInput[] = [
    { sceneId: "setup", content: "> [set] ally_trust = false\n" },
    {
      sceneId: "a",
      content: `> [choice] ¿Qué hacés?
> [option] Sólo con verdad -> b | if: ally_trust
> [option] Sólo sin verdad -> c | unless: ally_trust
> [option] Siempre -> d
`,
    },
    { sceneId: "b", content: "B.\n" },
    { sceneId: "c", content: "C.\n" },
    { sceneId: "d", content: "D.\n" },
    { sceneId: "jump_yes", content: "> [jump] d | if: ally_trust\n> [jump] b\n" },
  ];
  const waiting = simulateScript({ scripts, startScene: "a" });
  assert.equal(waiting.status, "waiting");
  assert.deepEqual(waiting.visibleOptions?.map((option) => option.text), [
    "Sólo sin verdad",
    "Siempre",
  ]);
  assert.equal(simulateScript({ scripts, startScene: "a", choices: [0] }).sceneId, "c");
  assert.equal(
    simulateScript({ scripts, startScene: "a", state: { ally_trust: true }, choices: [0] }).sceneId,
    "b",
  );
  assert.equal(simulateScript({ scripts, startScene: "jump_yes" }).sceneId, "b");
  assert.equal(
    simulateScript({ scripts, startScene: "jump_yes", state: { ally_trust: true } }).sceneId,
    "d",
  );
});

test("runtime validation reports targets, typing, empty choices, loops and endings", () => {
  const scripts: RuntimeScriptInput[] = [
    {
      sceneId: "a",
      content: `> [set] loop_count = 0
> [set] loop_count = true
> [jump] b | if: loop_count = 1
> [jump] b | if: loop_count == true
> [jump] b | if: true
> [choice] Elegir
> [option] Ir a b -> b
> [option] Roto -> nope | if: missing_flag
`,
    },
    {
      sceneId: "b",
      content: `> [choice] Nunca
> [option] Nunca -> b | if: false
`,
    },
    { sceneId: "c", content: "> [jump] c\n" },
    { sceneId: "d", content: "> [jump] e\n" },
    { sceneId: "e", content: "> [jump] d\n" },
    { sceneId: "final_secret", content: "Final.\n" },
    { sceneId: "bad_terminal", content: "> [jump] a\n" },
    { sceneId: "unreachable", content: "Nadie llega.\n" },
  ];
  const report = validateRuntimeScripts({
    scripts,
    sceneIds: scripts.map((script) => script.sceneId),
    scenes: [
      { id: "final_secret", title: "Final", chapter: "3", terminal: true },
      { id: "bad_terminal", title: "Terminal roto", chapter: "3", terminal: true },
    ],
    startScene: "a",
  });
  const codes = new Set(report.issues.map((issue) => issue.code));
  assert.equal(report.valid, false);
  for (const code of [
    "missingTarget",
    "unknownVariable",
    "conditionSyntax",
    "conditionType",
    "invalidSet",
    "emptyChoice",
    "unreachableOption",
    "unconditionalCycle",
    "constantCondition",
    "terminalExit",
    "unreachableEnding",
    "unreachableScene",
  ]) {
    assert.equal(codes.has(code as never), true, `missing ${code}`);
  }
});

test("derived values come from workspace configuration, not core defaults", () => {
  const derived = runtimeDerivedFromConfig({
    ready: { type: "boolean", expression: "count >= 2 && enabled" },
  });
  const scripts: RuntimeScriptInput[] = [
    { sceneId: "start", content: "> [set] count = 2\n> [set] enabled = true\n" },
  ];
  const result = simulateScript({ scripts, derived });
  assert.equal(result.derived.ready, true);

  const invalid = validateRuntimeScripts({
    scripts: [{ sceneId: "start", content: "> [jump] end | if: ready\n" }, { sceneId: "end", content: "Fin.\n" }],
  });
  assert.equal(invalid.issues.some((issue) => issue.code === "unknownVariable"), true);
});

test("project flow adds jump, condition and loop edges", () => {
  const flow = buildProjectFlow(
    [
      { id: "e1_1", title: "1.1 Uno", chapter: "1" },
      { id: "e1_2", title: "1.2 Dos", chapter: "1" },
      { id: "e1_3", title: "1.3 Tres", chapter: "1" },
    ],
    [
      { sceneId: "e1_1", choices: [] },
      {
        sceneId: "e1_2",
        choices: [],
        jumps: [{ target: "e1_1", condition: "loop_count >= 1" }],
      },
      { sceneId: "e1_3", choices: [] },
    ],
  );
  const jump = flow.edges.find((edge) => edge.kind === "jump");
  assert.ok(jump);
  assert.equal(jump.to, "e1_1");
  assert.equal(jump.condition, "loop_count >= 1");
  assert.equal(jump.loop, true);
  assert.equal(flow.diagnostics.jumps, 1);
  assert.equal(flow.diagnostics.conditions, 1);
  assert.equal(flow.diagnostics.loops, 1);
});

test("MCP session marker round-trips and rejects invalid pids", () => {
  const session = { v: 1 as const, active: true, pid: 1234, at: 1764253800000 };
  assert.deepEqual(parseMcpSessionText(serializeMcpSession(session)), session);
  assert.equal(parseMcpSession({ ...session, pid: 0 }), null);
  assert.equal(parseMcpSession({ ...session, active: "yes" }), null);
  assert.equal(parseMcpSessionText("{bad json"), null);
});

test("project validation follows implicit scene order for reachability", () => {
  const schemas = workspaceSchemasFromConfig({});
  const scene = (id: string, title: string) =>
    doc(
      `---\nid: ${id}\ntype: scene\ntitle: "${title}"\nchapter: 1\n---\n\n# ${title}\n`,
      1,
      `structure/${id}.md`,
    );
  const report = validateProject(
    [
      scene("e1_1", "1.1 Uno"),
      scene("e1_2", "1.2 Dos"),
      scene("e1_3", "1.3 Tres"),
    ],
    schemas,
    [],
  );
  assert.equal(
    report.issues.some((issue) => issue.code === "unreachableScene"),
    false,
  );
});

test("orphan scripts do not become the implicit start scene", () => {
  const scenes = [
    { id: "a", title: "1.1 A", chapter: "1" },
    { id: "b", title: "1.2 B", chapter: "1" },
  ];
  const scripts = [
    { sceneId: "a0_orphan", content: "Huérfano.\n" },
    { sceneId: "a", content: "Hola.\n" },
    { sceneId: "b", content: "Fin.\n" },
  ];
  const report = validateRuntimeScripts({ sceneIds: ["a", "b"], scenes, scripts });
  const unreachable = report.issues
    .filter((issue) => issue.code === "unreachableScene")
    .map((issue) => issue.sceneId);
  // Regression: with the orphan as implicit start, "a" and "b" were both
  // flagged unreachable. Starting at the first real scene leaves none.
  assert.deepEqual(unreachable, []);

  const simulated = simulateScript({ scenes, scripts });
  // Starts at the first real scene; the orphan may still be reached last by
  // the implicit chain, but it must not be the entry point.
  assert.equal(simulated.trace[0]?.sceneId, "a");
});
