import assert from "node:assert/strict";
import test from "node:test";
import { buildValues, parseEntity, serializeEntity } from "../src/document.ts";
import { SCENE_SCHEMA } from "../src/schema/schemas.ts";
import { parseScript, serializeScript, type ScriptDialogueBlock } from "../src/scriptBlocks.ts";

test("AUD-016: unedited script blocks preserve exact spelling, spacing, CRLF and trailing newline state", () => {
  const source = [
    "---",
    "id: e1_1",
    "---",
    "",
    "# Scene",
    "",
    "**Mara:**  hello   ",
    "",
    "> [SOUND]  sfx_door  ",
    "> [choice]  Decide  ",
    "> [option]  Go -> end  |  flag:  chosen  |  if:  ready || trusted ",
    "> [jump]  end  |  unless:  blocked ",
    "> [set]  counter  +1  ",
    "",
  ].join("\r\n");
  assert.equal(serializeScript(parseScript(source)), source);

  const withoutFinalEol = source.replace(/\r\n$/, "");
  assert.equal(serializeScript(parseScript(withoutFinalEol)), withoutFinalEol);
});

test("AUD-016: editing one script block does not normalize unedited blocks", () => {
  const source = [
    "**Mara:**  hello   ",
    "> [SOUND]  sfx_door  ",
    "> [jump]  end  |  if:  ready || trusted ",
    "",
  ].join("\n");
  const document = parseScript(source);
  const dialogue = document.blocks[0] as ScriptDialogueBlock;
  dialogue.text = "changed";
  const output = serializeScript(document);
  assert.equal(output, [
    "**Mara:** changed",
    "> [SOUND]  sfx_door  ",
    "> [jump]  end  |  if:  ready || trusted ",
    "",
  ].join("\n"));
});

test("AUD-016: entity round trip preserves empty front-matter and exact bytes", () => {
  const source = "---\n---\n\n# Scene\n";
  const parsed = parseEntity(source);
  assert.equal(parsed.hasFrontMatter, true);
  assert.equal(serializeEntity(parsed, SCENE_SCHEMA, buildValues(parsed, SCENE_SCHEMA, "e1_1")), source);
});

test("AUD-016: partial entity saves preserve untouched raw sections and EOL", () => {
  const source = [
    "---",
    "id: e1_1",
    "type: scene",
    "title: Scene",
    "custom:  keep  ",
    "---",
    "",
    "# Scene",
    "",
    "## Summary",
    "",
    "old summary",
    "",
    "## Unknown",
    "",
    "  keep this  ",
    "",
    "",
  ].join("\r\n");
  const parsed = parseEntity(source);
  const values = buildValues(parsed, SCENE_SCHEMA, "e1_1");
  values.summary = "new summary";
  const output = serializeEntity(parsed, SCENE_SCHEMA, values);
  assert.equal(output.includes("custom:  keep  "), true);
  assert.equal(output.includes("## Unknown\r\n\r\n  keep this  "), true);
  assert.equal(output.includes("## Summary\r\n\r\nnew summary"), true);
  assert.equal(output.replace(/\r\n/g, "").includes("\n"), false);
});
