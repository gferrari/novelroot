import assert from "node:assert/strict";
import test from "node:test";
import {
  buildValues,
  createEntityContent,
  parseEntity,
  serializeEntity,
} from "../src/document.ts";
import { SYSTEM_SCHEMAS } from "../src/schema/index.ts";
import type { EntitySchema } from "../src/schema/types.ts";

function roundTrip(schema: EntitySchema, key: string, value: string): string {
  const values = {
    [schema.titleKey]: "Title",
    [key]: value,
  };
  const created = createEntityContent(schema, values, "item");
  const parsed = parseEntity(created);
  const loaded = buildValues(parsed, schema, "item");
  assert.equal(loaded[key], value);
  assert.equal(parsed.frontMatterRaw.some((line) => line.includes("\n") || line.includes("\r")), false);

  const saved = serializeEntity(parsed, schema, loaded);
  const reparsed = parseEntity(saved);
  assert.equal(buildValues(reparsed, schema, "item")[key], value);
  assert.equal(serializeEntity(reparsed, schema, buildValues(reparsed, schema, "item")), saved);
  return created;
}

test("AUD-001: every textarea field keeps CR/LF, quotes, backslashes and tabs in flat front-matter", () => {
  const value = 'First line\nSecond "line" \\path\r\nThird\tend';
  let checked = 0;
  for (const schema of Object.values(SYSTEM_SCHEMAS)) {
    for (const field of schema.fields) {
      if (field.type !== "textarea") continue;
      const content = roundTrip(schema, field.key, value);
      assert.match(content, /\\n/);
      assert.match(content, /\\r/);
      assert.match(content, /\\t/);
      checked += 1;
    }
  }
  assert.ok(checked > 0);
});

test("AUD-001: existing quoted front-matter remains readable", () => {
  const parsed = parseEntity(String.raw`---
id: item
note: "say \"hello\" and keep C:\\tmp"
single: 'keep \n literal'
unknown: "keep \q literal"
---

# Item
`);
  assert.equal(parsed.frontMatter.find((entry) => entry.key === "note")?.value, 'say "hello" and keep C:\\tmp');
  assert.equal(parsed.frontMatter.find((entry) => entry.key === "single")?.value, String.raw`keep \n literal`);
  assert.equal(parsed.frontMatter.find((entry) => entry.key === "unknown")?.value, String.raw`keep \q literal`);
});

test("AUD-001: escaped backslashes do not become control characters and CRLF survives a save", () => {
  const value = `${String.raw`literal \n \r \t \" \\`}\nreal\r\nline`;
  roundTrip(SYSTEM_SCHEMAS.character, "role", value);

  const source = String.raw`---
id: item
type: character
name: Item
role: "First\nSecond"
---

# Item
`.replace(/\n/g, "\r\n");
  const parsed = parseEntity(source);
  const values = buildValues(parsed, SYSTEM_SCHEMAS.character, "item");
  values.role = "First\nSecond\r\nThird\tend";
  const saved = serializeEntity(parsed, SYSTEM_SCHEMAS.character, values);
  assert.equal(saved.includes("\r\n"), true);
  assert.equal(saved.replace(/\r\n/g, "").includes("\n"), false);
  assert.equal(buildValues(parseEntity(saved), SYSTEM_SCHEMAS.character, "item").role, values.role);
});
