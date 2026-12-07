import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMatrixIndex,
  contextPacketMarkdown,
  filterMatrixDialogue,
  filterMatrixScenes,
  matrixNoteSceneKey,
  parseMatrixScript,
  resolveMatrixSpeaker,
  speakerAliasesFromConfig,
} from "../src/matrices.ts";

const SCRIPT = `# Escena

Lluvia en la ventana.

**Lyra:** No sé dónde estoy.

Will se gira.

> [jump] next_scene | if: door_open

> [set] door_open = true

> [background] bg_room

> [sound] rain_loop
`;

test("parseMatrixScript projects rows by block with line spans and neighbours", () => {
  const parsed = parseMatrixScript({ sceneId: "a", path: "script/a.md", content: SCRIPT });
  assert.equal(parsed.blockCount, 7);
  assert.equal(parsed.dialogue.length, 1);
  const row = parsed.dialogue[0];
  assert.equal(row.speaker, "Lyra");
  assert.equal(row.text, "No sé dónde estoy.");
  assert.equal(row.line, 5);
  assert.equal(row.previous?.type, "narration");
  assert.match(row.previous?.text ?? "", /Lluvia/);
  assert.equal(row.next?.type, "narration");
  assert.match(row.next?.text ?? "", /Will se gira/);

  assert.deepEqual(parsed.jumps.map((entry) => ({
    target: entry.target,
    condition: entry.condition,
    line: entry.line,
  })), [{ target: "next_scene", condition: "door_open", line: 9 }]);
  assert.deepEqual(parsed.sets.map((entry) => ({
    variable: entry.variable,
    operator: entry.operator,
    value: entry.value,
    literal: entry.literal,
    line: entry.line,
  })), [{
    variable: "door_open",
    operator: "set",
    value: "true",
    literal: { type: "boolean", value: true },
    line: 11,
  }]);
  assert.deepEqual(parsed.backgrounds.map((entry) => entry.value), ["bg_room"]);
  assert.deepEqual(parsed.sounds.map((entry) => entry.value), ["rain_loop"]);
});

test("resolveMatrixSpeaker is exact, unique-prefix or explicitly ambiguous", () => {
  const cast = [
    { id: "lyra-replica", name: "Lyra réplica" },
    { id: "lyra-original", name: "Lyra original" },
    { id: "will", name: "Will" },
  ];
  assert.deepEqual(resolveMatrixSpeaker("Will", cast), {
    characterIds: ["will"],
    match: "exact",
  });
  assert.deepEqual(resolveMatrixSpeaker("Lyra", cast), {
    characterIds: ["lyra-original", "lyra-replica"],
    match: "ambiguous",
  });
  assert.deepEqual(resolveMatrixSpeaker("Lyra réplica", cast), {
    characterIds: ["lyra-replica"],
    match: "exact",
  });
  assert.deepEqual(resolveMatrixSpeaker("???", cast), {
    characterIds: [],
    match: "none",
  });
});

test("speaker aliases are explicit config and resolve before prefix matching", () => {
  const cast = [
    { id: "lyra-replica", name: "Lyra réplica" },
    { id: "lyra-original", name: "Lyra original" },
  ];
  const aliases = speakerAliasesFromConfig({
    Lyra: ["lyra-replica"],
    "La de abajo": "lyra-original",
    Nadie: [],
  });
  assert.deepEqual(aliases, {
    lyra: ["lyra-replica"],
    "la de abajo": ["lyra-original"],
  });
  assert.deepEqual(resolveMatrixSpeaker("Lyra", cast, aliases), {
    characterIds: ["lyra-replica"],
    match: "alias",
  });
  assert.deepEqual(resolveMatrixSpeaker("Lyra", cast), {
    characterIds: ["lyra-original", "lyra-replica"],
    match: "ambiguous",
  });
  assert.throws(() => speakerAliasesFromConfig(["nope"]), /speakerAliases/);
  assert.throws(() => speakerAliasesFromConfig({ Lyra: ["../escape"] }), /id inválido/);
});

test("alias targets missing from cast are reported without inventing characters", () => {
  const index = buildMatrixIndex({
    scenes: [{ id: "a", path: "structure/a.md", values: { id: "a", title: "A", chapter: "1" } }],
    scripts: [{ sceneId: "a", path: "script/a.md", content: "# A\n\n**Lyra:** Hola.\n" }],
    cast: [{ id: "lyra-replica", name: "Lyra réplica" }],
    speakerAliases: speakerAliasesFromConfig({
      Lyra: ["lyra-replica", "lyra-fantasma"],
    }),
  });
  assert.deepEqual(index.dialogue[0].characterIds, ["lyra-fantasma", "lyra-replica"]);
  assert.equal(index.dialogue[0].speakerMatch, "alias");
  assert.equal(
    index.checks.some((check) => check.code === "missingAliasTarget" && check.value === "lyra-fantasma"),
    true,
  );
});

test("matrixNoteSceneKey accepts script paths and bare scene ids", () => {
  assert.equal(matrixNoteSceneKey("script/c1_07.md"), "c1_07");
  assert.equal(matrixNoteSceneKey("c1_07"), "c1_07");
  assert.equal(matrixNoteSceneKey("documents/dialogo.md"), null);
});

test("buildMatrixIndex orders scenes, crosses anchored notes and filters by character", () => {
  const index = buildMatrixIndex({
    scenes: [
      {
        id: "b",
        path: "structure/b.md",
        values: { id: "b", title: "2. Después", chapter: "2", location: "Bosque" },
      },
      {
        id: "a",
        path: "structure/a.md",
        values: { id: "a", title: "1. Antes", chapter: "1", location: "Casa" },
      },
    ],
    scripts: [
      {
        sceneId: "a",
        path: "script/a.md",
        content: "# A\n\n**Lyra:** No sé dónde estoy.\n\n> [set] fear = 1\n",
      },
      {
        sceneId: "b",
        path: "script/b.md",
        content: "# B\n\n**Will:** Vamos.\n\n> [set] fear +1\n",
      },
    ],
    cast: [
      { id: "lyra-replica", name: "Lyra réplica" },
      { id: "lyra-original", name: "Lyra original" },
      { id: "will", name: "Will" },
    ],
    notes: [{
      id: "note-1",
      title: "Confusión",
      target: "script/a.md",
      status: "open",
      anchorLine: 3,
      anchorText: "No sé dónde estoy.",
    }],
  });

  assert.deepEqual(index.scenes.map((scene) => scene.id), ["a", "b"]);
  assert.equal(index.scenes[0].scriptPath, "script/a.md");
  assert.equal(index.scenes[0].dialogueCount, 1);

  const lyra = index.dialogue.find((row) => row.speaker === "Lyra");
  assert.deepEqual(lyra?.characterIds, ["lyra-original", "lyra-replica"]);
  assert.equal(lyra?.speakerMatch, "ambiguous");
  assert.deepEqual(lyra?.notes.map((note) => [note.id, note.status]), [["note-1", "open"]]);

  assert.equal(filterMatrixDialogue(index, { characterId: "lyra-replica" }).length, 1);
  assert.equal(filterMatrixDialogue(index, { characterId: "lyra-replica", chapter: "2" }).length, 0);
  assert.deepEqual(filterMatrixScenes(index, { chapter: "2" }).map((scene) => scene.id), ["b"]);
  assert.deepEqual(filterMatrixScenes(index, { character: "will" }).map((scene) => scene.id), ["b"]);
});

test("state ledger follows [set] values in scene order without inventing state", () => {
  const index = buildMatrixIndex({
    scenes: [
      { id: "a", path: "structure/a.md", values: { id: "a", title: "A", chapter: "1" } },
      { id: "b", path: "structure/b.md", values: { id: "b", title: "B", chapter: "2" } },
      { id: "c", path: "structure/c.md", values: { id: "c", title: "C", chapter: "3" } },
    ],
    scripts: [
      { sceneId: "a", path: "script/a.md", content: "# A\n\n> [set] trust = 1\n" },
      { sceneId: "b", path: "script/b.md", content: "# B\n\n> [set] trust +2\n" },
      { sceneId: "c", path: "script/c.md", content: "# C\n\n> [set] trust = true\n" },
    ],
  });

  const trust = index.ledgers.trust;
  assert.equal(trust.type, "mixed");
  assert.equal(trust.tracked, false);
  assert.deepEqual(trust.scenes.map((scene) => [scene.sceneId, scene.initial, scene.final]), [
    ["a", null, "1"],
    ["b", "1", "3"],
    ["c", "3", "true"],
  ]);
  assert.equal(trust.warnings.some((warning) => warning.code === "stateTypeConflict"), true);
  assert.equal(trust.warnings.some((warning) => warning.code === "stateDiscontinuity"), true);
});

test("checks only report data the index knows: location, media ids and jump targets", () => {
  const index = buildMatrixIndex({
    scenes: [{
      id: "a",
      path: "structure/a.md",
      values: {
        id: "a",
        title: "A",
        chapter: "1",
        location: "Faro ausente",
        background: "bg_missing",
      },
    }],
    scripts: [{
      sceneId: "a",
      path: "script/a.md",
      content: "# A\n\n> [jump] nowhere\n\n> [background] bg_absent\n\n> [sound] missing_sfx\n",
    }],
    locations: [{ id: "casa", name: "Casa" }],
    media: [{ id: "bg_present", kind: "background" }],
  });
  const codes = index.checks.map((check) => check.code);
  assert.equal(codes.includes("missingLocation"), true);
  assert.equal(codes.filter((code) => code === "missingBackground").length, 2);
  assert.equal(codes.includes("missingSound"), true);
  assert.equal(codes.includes("jumpTargetMissing"), true);
});

test("context packet is a read-only Markdown proposal with matrices and checks", () => {
  const index = buildMatrixIndex({
    scenes: [{ id: "a", path: "structure/a.md", values: { id: "a", title: "A", chapter: "1" } }],
    scripts: [{ sceneId: "a", path: "script/a.md", content: "# A\n\n**Will:** Hola.\n" }],
    cast: [{ id: "will", name: "Will" }],
  });
  const markdown = contextPacketMarkdown(index, {
    chapters: ["1"],
    bibleSections: { synopsis: "Una sinopsis." },
  });
  assert.match(markdown, /# Context packet/);
  assert.match(markdown, /## Bible/);
  assert.match(markdown, /\| 1 \| a \| 1 \| A \|/);
  assert.match(markdown, /\| a \| 0 \| 3 \| Will \| will \| Hola\./);
  assert.match(markdown, /## Checks/);
});
