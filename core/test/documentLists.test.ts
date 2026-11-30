import assert from "node:assert/strict";
import test from "node:test";
import {
  buildValues,
  parseEntity,
  parseList,
  serializeEntity,
} from "../src/document.ts";
import { SCENE_SCHEMA, VOICE_SCHEMA } from "../src/schema/schemas.ts";

function listValues(schema: typeof VOICE_SCHEMA | typeof SCENE_SCHEMA, key: string, body: string): string[] {
  const parsed = parseEntity(`---\nid: item\ntype: ${schema.kind}\ntitle: Item\n---\n\n# Item\n\n## ${key === "never" ? "Never" : "Beats"}\n\n${body}\n`);
  return buildValues(parsed, schema, "item")[key] as string[];
}

test("AUD-003: unordered lists keep continuations, nested bullets and internal blank lines", () => {
  const body = `- first
continuation
  - nested
    indented code

  still the first item
- second`;
  assert.deepEqual(parseList(body), [
    "first\ncontinuation\n  - nested\n    indented code\n\n  still the first item",
    "second",
  ]);
  assert.deepEqual(listValues(VOICE_SCHEMA, "never", body), parseList(body));
});

test("AUD-003: ordered lists preserve multiline items through entity saves", () => {
  const body = `1. first
   continuation

   indented code
2. second
last line`;
  const parsed = parseEntity(`---
id: e1_1
type: scene
title: Scene
---

# Scene

## Beats

${body}
`);
  const values = buildValues(parsed, SCENE_SCHEMA, "e1_1");
  assert.deepEqual(values.beats, [
    "first\n   continuation\n\n   indented code",
    "second\nlast line",
  ]);
  const saved = serializeEntity(parsed, SCENE_SCHEMA, values);
  const reparsed = parseEntity(saved);
  assert.deepEqual(buildValues(reparsed, SCENE_SCHEMA, "e1_1").beats, values.beats);
  assert.equal(
    serializeEntity(reparsed, SCENE_SCHEMA, buildValues(reparsed, SCENE_SCHEMA, "e1_1")),
    saved,
  );
});

test("AUD-003: plain list fallback and list edits keep every item", () => {
  assert.deepEqual(parseList("one\n\ntwo"), ["one", "two"]);
  const parsed = parseEntity(`---
id: alex
type: voice
character: alex
---

# Alex

## Never

- first
continuation
- second
`);
  const values = buildValues(parsed, VOICE_SCHEMA, "alex");
  values.never = ["first\ncontinuation", "second", "third\nmore"];
  const saved = serializeEntity(parsed, VOICE_SCHEMA, values);
  assert.deepEqual(buildValues(parseEntity(saved), VOICE_SCHEMA, "alex").never, values.never);
  assert.match(saved, /- first\ncontinuation\n- second\n- third\nmore/);
});
