import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeFlowLoops } from "../src/flowLoops.ts";
import type { ProjectFlowEdge, ProjectFlowMap, ProjectFlowNode } from "../src/scriptFlow.ts";

function node(id: string, checkpoint = false): ProjectFlowNode {
  return {
    scene: { id, title: id, chapter: "1", hasScript: true, checkpoint },
    choices: [],
    incoming: [],
    outgoing: [],
    isStart: false,
    reachable: false,
    isTerminal: false,
    missingTargets: 0,
  };
}

function edge(id: string, from: string, to: string): ProjectFlowEdge {
  return { id, from, to, kind: "jump", missing: false };
}

function map(ids: string[], edges: ProjectFlowEdge[]): ProjectFlowMap {
  const nodes = ids.map((id) => node(id));
  const byId = new Map(nodes.map((item) => [item.scene.id, item]));
  for (const item of edges) {
    byId.get(item.from)?.outgoing.push(item);
    if (item.to) byId.get(item.to)?.incoming.push(item);
  }
  return {
    startId: ids[0] ?? null,
    nodes,
    edges,
    chapters: [],
    diagnostics: {
      scenes: nodes.length,
      decisions: 0,
      options: 0,
      jumps: edges.length,
      conditions: 0,
      loops: 0,
      edges: edges.length,
      missingTargets: 0,
      unreachable: 0,
      terminals: 0,
    },
  };
}

describe("analyzeFlowLoops", () => {
  it("finds a natural loop and its back-edge", () => {
    const analysis = analyzeFlowLoops(
      map(["a", "b", "c", "d"], [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("cb", "c", "b"), edge("bd", "b", "d")]),
    );

    assert.equal(analysis.loops.length, 1);
    assert.equal(analysis.loops[0].headerId, "b");
    assert.deepEqual(analysis.loops[0].nodeIds, ["b", "c"]);
    assert.deepEqual(analysis.loops[0].backEdgeIds, ["cb"]);
    assert.equal(analysis.edgeLoops.get("cb"), "loop:b");
  });

  it("keeps the natural header when a checkpoint is only inside the loop", () => {
    const original = map(["a", "b", "c"], [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("cb", "c", "b")]);
    original.nodes[2].scene.checkpoint = true;

    const analysis = analyzeFlowLoops(original);

    assert.equal(analysis.loops[0].headerId, "b");
    assert.deepEqual(analysis.loops[0].backEdgeIds, ["cb"]);
  });

  it("uses a checkpoint when the back-edge returns to it", () => {
    const original = map(["a", "b"], [edge("ab", "a", "b"), edge("ba", "b", "a")]);
    original.nodes[0].scene.checkpoint = true;

    const analysis = analyzeFlowLoops(original);

    assert.equal(analysis.loops[0].headerId, "a");
    assert.deepEqual(analysis.loops[0].backEdgeIds, ["ba"]);
  });

  it("keeps nested loops separate by header", () => {
    const analysis = analyzeFlowLoops(
      map(["a", "b", "c", "d"], [
        edge("ab", "a", "b"),
        edge("bc", "b", "c"),
        edge("cd", "c", "d"),
        edge("dc", "d", "c"),
        edge("db", "d", "b"),
      ]),
    );

    assert.equal(analysis.loops.length, 2);
    assert.deepEqual(analysis.loops.map((loop) => loop.headerId), ["b", "c"]);
    assert.equal(analysis.edgeLoops.get("dc"), "loop:c");
    assert.equal(analysis.edgeLoops.get("db"), "loop:b");
  });

  it("keeps a checkpoint inside a nested loop without corrupting either header", () => {
    const original = map(["a", "b", "c", "d"], [
      edge("ab", "a", "b"),
      edge("bc", "b", "c"),
      edge("cd", "c", "d"),
      edge("dc", "d", "c"),
      edge("db", "d", "b"),
    ]);
    original.nodes[2].scene.checkpoint = true;

    const analysis = analyzeFlowLoops(original);

    assert.deepEqual(analysis.loops.map((loop) => loop.headerId), ["b", "c"]);
    assert.deepEqual(analysis.loops.find((loop) => loop.headerId === "c")?.backEdgeIds, ["dc"]);
    assert.deepEqual(analysis.loops.find((loop) => loop.headerId === "b")?.backEdgeIds, ["db"]);
  });

  it("separates checkpoint returns that share a dispatch handler", () => {
    const original = map(
      ["a", "b", "death_a", "death_b", "handler", "phrase", "retorno", "ending"],
      [
        edge("a-death", "a", "death_a"),
        edge("b-death", "b", "death_b"),
        edge("death-a-handler", "death_a", "handler"),
        edge("death-b-handler", "death_b", "handler"),
        edge("handler-phrase", "handler", "phrase"),
        edge("phrase-retorno", "phrase", "retorno"),
        edge("back-a", "retorno", "a"),
        edge("back-b", "retorno", "b"),
        edge("death-a-ending", "death_a", "ending"),
      ],
    );
    original.nodes[0].scene.checkpoint = true;
    original.nodes[1].scene.checkpoint = true;
    original.nodes[4].scene.flow = "system";
    original.edges.find((item) => item.id === "death-a-handler")!.kind = "sequence";
    original.edges.find((item) => item.id === "death-a-handler")!.sets = [
      { variable: "return_to", operator: "set", value: '"a"' },
    ];
    original.edges.find((item) => item.id === "death-b-handler")!.sets = [
      { variable: "return_to", operator: "set", value: '"b"' },
    ];

    const analysis = analyzeFlowLoops(original);
    const loopA = analysis.loops.find((loop) => loop.headerId === "a");
    const loopB = analysis.loops.find((loop) => loop.headerId === "b");

    assert.deepEqual(analysis.loops.map((loop) => loop.headerId), ["a", "b"]);
    assert.ok(loopA?.nodeIds.includes("death_a"));
    assert.ok(loopA?.nodeIds.includes("handler"));
    assert.ok(!loopA?.nodeIds.includes("death_b"));
    assert.ok(!loopA?.nodeIds.includes("ending"));
    assert.ok(loopB?.nodeIds.includes("death_b"));
    assert.ok(!loopB?.nodeIds.includes("death_a"));
    assert.equal(analysis.edgeLoops.get("back-a"), "loop:a");
    assert.equal(analysis.edgeLoops.get("back-b"), "loop:b");
  });

  it("detects a natural loop closed by a sequence edge", () => {
    const back = edge("hc", "h", "c");
    back.kind = "sequence";
    const analysis = analyzeFlowLoops(
      map(["a", "c", "h"], [edge("ac", "a", "c"), edge("ch", "c", "h"), back]),
    );

    assert.equal(analysis.loops[0].headerId, "c");
    assert.deepEqual(analysis.loops[0].backEdgeIds, ["hc"]);
  });

  it("keeps parallel paths when the natural header is a checkpoint", () => {
    const original = map(
      ["h", "a", "b", "x"],
      [
        edge("ha", "h", "a"),
        edge("ax", "a", "x"),
        edge("hb", "h", "b"),
        edge("bx", "b", "x"),
        edge("xh", "x", "h"),
      ],
    );
    original.nodes[0].scene.checkpoint = true;

    const analysis = analyzeFlowLoops(original);

    assert.deepEqual(analysis.loops[0].nodeIds, ["h", "a", "b", "x"]);
    assert.deepEqual(analysis.loops[0].backEdgeIds, ["xh"]);
  });

  it("ignores a checkpoint selector overwritten later on the same route", () => {
    const original = map(
      ["entry", "a", "b", "s1", "s2", "handler", "retorno"],
      [
        edge("entry-a", "entry", "a"),
        edge("a-s1", "a", "s1"),
        edge("b-s2", "b", "s2"),
        edge("s1-s2", "s1", "s2"),
        edge("s2-handler", "s2", "handler"),
        edge("handler-retorno", "handler", "retorno"),
        edge("back-b", "retorno", "b"),
      ],
    );
    original.nodes[1].scene.checkpoint = true;
    original.nodes[2].scene.checkpoint = true;
    original.nodes[4].scene.flow = "system";
    original.edges.find((item) => item.id === "s1-s2")!.sets = [
      { variable: "return_to", operator: "set", value: '"a"' },
    ];
    original.edges.find((item) => item.id === "s2-handler")!.sets = [
      { variable: "return_to", operator: "set", value: '"b"' },
    ];

    const analysis = analyzeFlowLoops(original);

    assert.deepEqual(analysis.loops.map((loop) => loop.headerId), ["b"]);
  });

  it("keeps a valid selector when an unrelated exit overwrites it", () => {
    const original = map(
      ["a", "h", "da", "dh", "handler", "retorno", "ending"],
      [
        edge("a-da", "a", "da"),
        edge("h-dh", "h", "dh"),
        edge("da-handler", "da", "handler"),
        edge("dh-handler", "dh", "handler"),
        edge("dh-ending", "dh", "ending"),
        edge("handler-retorno", "handler", "retorno"),
        edge("back-a", "retorno", "a"),
        edge("back-h", "retorno", "h"),
      ],
    );
    original.nodes[0].scene.checkpoint = true;
    original.nodes[1].scene.checkpoint = true;
    original.nodes[4].scene.flow = "system";
    original.edges.find((item) => item.id === "da-handler")!.sets = [
      { variable: "return_to", operator: "set", value: '"a"' },
    ];
    original.edges.find((item) => item.id === "dh-handler")!.sets = [
      { variable: "return_to", operator: "set", value: '"h"' },
    ];
    original.edges.find((item) => item.id === "dh-ending")!.sets = [
      { variable: "return_to", operator: "set", value: '"other"' },
    ];

    const analysis = analyzeFlowLoops(original);

    assert.deepEqual(analysis.loops.map((loop) => loop.headerId), ["a", "h"]);
  });

  it("ignores unreachable checkpoint cycles", () => {
    const original = map(["start", "c", "s"], [edge("cs", "c", "s"), edge("sc", "s", "c")]);
    original.nodes[1].scene.checkpoint = true;
    original.edges.find((item) => item.id === "sc")!.sets = [
      { variable: "return_to", operator: "set", value: '"c"' },
    ];

    const analysis = analyzeFlowLoops(original);

    assert.deepEqual(analysis.loops, []);
  });
});
