import assert from "node:assert/strict";
import test from "node:test";
import { runtimeDerivedFromConfig, simulateScript } from "../src/runtime.ts";

test("AUD-017: chained derived values resolve in dependency order", () => {
  const derived = runtimeDerivedFromConfig({
    next: { type: "boolean", expression: "base && enabled" },
    base: { type: "boolean", expression: "count >= 2" },
  });
  const result = simulateScript({
    scripts: [{ sceneId: "start", content: "> [set] count = 2\n> [set] enabled = true\n" }],
    derived,
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(result.derived, { next: true, base: true });
});

test("AUD-017: derived cycles are rejected while loading configuration", () => {
  assert.throws(() => runtimeDerivedFromConfig({
    a: { type: "boolean", expression: "b" },
    b: { type: "boolean", expression: "a" },
  }), /Ciclo de derivados/);
});

test("AUD-017: unknown dependencies become structured issues instead of exceptions", () => {
  const derived = runtimeDerivedFromConfig({
    next: { type: "boolean", expression: "missing" },
  });
  let result!: ReturnType<typeof simulateScript>;
  assert.doesNotThrow(() => {
    result = simulateScript({
      scripts: [{ sceneId: "start", content: "Scene.\n" }],
      derived,
    });
  });
  assert.equal(result.issues.some((issue) => issue.code === "derivedDependency"), true);
  assert.equal(result.issues.some((issue) => issue.code === "derivedEvaluation"), true);
});

test("AUD-017: evaluation failures are reported without escaping the simulator", () => {
  const result = simulateScript({
    scripts: [{ sceneId: "start", content: "Scene.\n" }],
    derived: {
      broken: {
        type: "number",
        evaluate: () => {
          throw new Error("boom");
        },
      },
    },
  });

  assert.equal(result.status, "completed");
  assert.equal(result.issues.some((issue) => issue.code === "derivedEvaluation" && issue.message.includes("boom")), true);
});
