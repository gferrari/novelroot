import assert from "node:assert/strict";
import test from "node:test";
import { simulateScript, type RuntimeScriptInput } from "../src/runtime.ts";
import type { FlowSceneRef } from "../src/scriptFlow.ts";

function script(sceneId: string, content = "Scene.\n"): RuntimeScriptInput {
  return { sceneId, content };
}

test("AUD-011: simulation follows implicit sequence across chapters", () => {
  const result = simulateScript({
    scripts: [script("z_first", "First.\n"), script("a_second", "Second.\n")],
    scenes: [
      { id: "z_first", title: "1. First", chapter: "1" },
      { id: "a_second", title: "2. Second", chapter: "2" },
    ],
  });

  assert.equal(result.status, "completed");
  assert.equal(result.sceneId, "a_second");
  assert.equal(result.trace.some((entry) => entry.kind === "sequence"), true);
});

test("AUD-011: a false conditional jump uses the implicit fallback", () => {
  const scripts = [
    script("a", "> [jump] c | if: ready\n"),
    script("b", "> [set] ready = false\nFallback.\n"),
    script("c", "Explicit.\n"),
  ];
  const scenes: FlowSceneRef[] = [
    { id: "a", title: "A", chapter: "1" },
    { id: "b", title: "B", chapter: "1" },
    { id: "c", title: "C", chapter: "1", terminal: true },
  ];

  assert.equal(simulateScript({ scripts, scenes, startScene: "a" }).sceneId, "b");
  assert.equal(simulateScript({ scripts, scenes, startScene: "a", state: { ready: true } }).sceneId, "c");
});

test("AUD-011: terminal and system scenes do not receive implicit transitions", () => {
  const result = simulateScript({
    scripts: [script("start"), script("system"), script("end")],
    scenes: [
      { id: "start", title: "Start", chapter: "1" },
      { id: "system", title: "System", chapter: "1", flow: "system" },
      { id: "end", title: "End", chapter: "1", terminal: true },
    ],
    startScene: "start",
  });

  assert.equal(result.status, "completed");
  assert.equal(result.sceneId, "start");

  const explicit = simulateScript({
    scripts: [script("start", "> [jump] system\n"), script("system", "> [jump] end\n"), script("end")],
    scenes: [
      { id: "start", title: "Start", chapter: "1" },
      { id: "system", title: "System", chapter: "1", flow: "system" },
      { id: "end", title: "End", chapter: "1", terminal: true },
    ],
    startScene: "start",
  });
  assert.equal(explicit.sceneId, "end");
});
