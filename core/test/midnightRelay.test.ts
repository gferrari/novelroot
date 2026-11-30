import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseMediaIndex, resolveMediaReference } from "../src/media.ts";
import { runtimeDerivedFromConfig, simulateScript, type RuntimeScriptInput } from "../src/runtime.ts";

const workspace = fileURLToPath(new URL("../../workspaces/the-midnight-relay/", import.meta.url));
const scriptDirectory = path.join(workspace, "script");
const structureDirectory = path.join(workspace, "structure");
const scripts: RuntimeScriptInput[] = readdirSync(scriptDirectory)
  .filter((name) => name.endsWith(".md"))
  .map((name) => ({
    sceneId: path.basename(name, ".md"),
    content: readFileSync(path.join(scriptDirectory, name), "utf8"),
  }));
const derived = runtimeDerivedFromConfig({});

function run(choices: number[]) {
  return simulateScript({ scripts, derived, startScene: "e1_1", choices });
}

test("The Midnight Relay reaches the intended ending with trust, clue and key", () => {
  const result = run([0, 0, 0, 0]);
  assert.equal(result.status, "completed");
  assert.equal(result.sceneId, "final_right");
  assert.equal(result.state.trusted_lina, true);
  assert.equal(result.state.has_clue, true);
  assert.equal(result.state.brass_key, true);
  assert.equal(result.state.relay_repaired, true);
});

test("The Midnight Relay supports five distinct endings", () => {
  const cases = [
    { choices: [1, 1, 0, 0], sceneId: "final_stationmaster" },
    { choices: [0, 0, 0, 1], sceneId: "final_conductor" },
    { choices: [0, 0, 0, 2], sceneId: "final_empty" },
    { choices: [0, 0, 0, 3], sceneId: "final_open" },
  ] as const;
  for (const entry of cases) {
    const result = run([...entry.choices]);
    assert.equal(result.status, "completed", entry.sceneId);
    assert.equal(result.sceneId, entry.sceneId);
  }
});

test("Leaving the brass key prevents the intended Lina ending", () => {
  const result = run([0, 0, 1, 0]);
  assert.equal(result.status, "completed");
  assert.equal(result.sceneId, "final_empty");
  assert.equal(result.state.brass_key, false);
});

test("The sample has six main scenes and five terminal endings without a loop", () => {
  const structures = readdirSync(structureDirectory)
    .filter((name) => name.endsWith(".md"))
    .map((name) => readFileSync(path.join(structureDirectory, name), "utf8"));
  assert.equal(structures.length, 17);
  assert.equal(structures.filter((content) => /^terminal:\s*true$/m.test(content)).length, 5);
  assert.ok(!structures.some((content) => /^checkpoint:\s*true$/m.test(content)));
  assert.ok(!existsSync(path.join(scriptDirectory, "reset_station.md")));
});

test("Each early decision opens two distinct branch nodes", () => {
  for (const sceneId of ["e1_2", "e1_3", "e2_1"]) {
    const content = readFileSync(path.join(scriptDirectory, `${sceneId}.md`), "utf8");
    const targets = [...content.matchAll(/^> \[option\].*?->\s+(\S+)/gm)].map((match) => match[1]);
    assert.equal(new Set(targets).size, 2, sceneId);
  }
});

test("Each chapter uses Ki, Sho, Ten and Ketsu", () => {
  const movements = new Map<string, Set<string>>();
  for (const name of readdirSync(structureDirectory).filter((entry) => entry.endsWith(".md"))) {
    const content = readFileSync(path.join(structureDirectory, name), "utf8");
    const chapter = content.match(/^chapter:\s*(\d+)/m)?.[1];
    const movement = content.match(/^movement:\s*(\S+)/m)?.[1];
    if (!chapter || !movement) continue;
    const values = movements.get(chapter) ?? new Set<string>();
    values.add(movement);
    movements.set(chapter, values);
  }
  for (const chapter of ["1", "2"]) {
    assert.deepEqual([...(movements.get(chapter) ?? [])].sort(), ["ketsu", "ki", "sho", "ten"], chapter);
  }
});

test("The sample Media index is valid and every referenced file exists", () => {
  const index = parseMediaIndex(readFileSync(path.join(workspace, "media/index.json"), "utf8"));
  assert.equal(index.assets.length, 19);
  for (const asset of index.assets) {
    assert.ok(existsSync(path.join(workspace, asset.file)), asset.file);
    assert.equal(asset.license, "CC0-1.0");
  }
});

test("The sample exposes sound, effect and transition tags with valid Media references", () => {
  const content = scripts.map((script) => script.content).join("\n");
  const index = parseMediaIndex(readFileSync(path.join(workspace, "media/index.json"), "utf8"));
  const audioIds = new Set(index.assets.filter((asset) => asset.kind === "audio").map((asset) => asset.id));
  const soundTags = [...content.matchAll(/^> \[sound\]\s+(\S+)/gm)].map((match) => match[1]);
  const effectTags = [...content.matchAll(/^> \[effect\]\s+\S+/gm)];
  const transitionTags = [...content.matchAll(/^> \[transition\]\s+\S+/gm)];
  assert.ok(soundTags.length >= 10);
  assert.ok(effectTags.length >= 10);
  assert.ok(transitionTags.length >= 3);
  for (const id of soundTags) {
    assert.ok(audioIds.has(id), `Missing audio asset: ${id}`);
    assert.ok(resolveMediaReference(index.assets, id, "audio"), `Unresolved audio reference: ${id}`);
  }
});
