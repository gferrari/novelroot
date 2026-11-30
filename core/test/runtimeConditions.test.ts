import assert from "node:assert/strict";
import test from "node:test";
import { validateRuntimeScripts } from "../src/runtime.ts";

function unreachableOptions(body: string): string[] {
  const report = validateRuntimeScripts({
    scripts: [{ sceneId: "start", content: `> [choice] Elegir\n${body}\n` }],
    startScene: "start",
  });
  return report.issues
    .filter((issue) => issue.code === "unreachableOption")
    .map((issue) => issue.value ?? "");
}

test("AUD-013: unless constants use negated visibility", () => {
  assert.deepEqual(unreachableOptions(
    "> [option] Visible -> end | unless: false\n> [option] Oculta -> end | unless: true",
  ), ["Oculta"]);
});

test("AUD-013: if and unless combine without inversion errors", () => {
  assert.deepEqual(unreachableOptions(`> [option] Visible -> end | if: true | unless: false
> [option] Contradictoria -> end | if: true | unless: true
> [option] Bloqueada por if -> end | if: false | unless: false
> [option] Bloqueada por unless -> end | if: false | unless: true`), [
    "Contradictoria",
    "Bloqueada por if",
    "Bloqueada por unless",
  ]);
});
