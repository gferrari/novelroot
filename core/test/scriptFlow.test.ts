import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildProjectFlow,
  bundleProjectFlowLoopEdges,
  compactProjectFlow,
  focusProjectFlowLoop,
  type ProjectFlowEdge,
  type ProjectFlowMap,
  type ProjectFlowNode,
} from "../src/scriptFlow.ts";
import { SCENE_SCHEMA } from "../src/schema/schemas.ts";
import { parseScript } from "../src/scriptBlocks.ts";
import {
  scriptChoicesFromBlocks,
  scriptJumpsFromBlocks,
  scriptSetsFromBlocks,
} from "../src/scriptMap.ts";

function node(id: string, chapter = "1"): ProjectFlowNode {
  return {
    scene: { id, title: id, chapter, hasScript: true },
    choices: [],
    incoming: [],
    outgoing: [],
    isStart: false,
    reachable: false,
    isTerminal: false,
    missingTargets: 0,
  };
}

function edge(id: string, from: string, to: string, kind: ProjectFlowEdge["kind"]): ProjectFlowEdge {
  return { id, from, to, kind, missing: false };
}

function map(nodes: ProjectFlowNode[], edges: ProjectFlowEdge[]): ProjectFlowMap {
  const byId = new Map(nodes.map((item) => [item.scene.id, item]));
  for (const item of edges) {
    byId.get(item.from)?.outgoing.push(item);
    if (item.to) byId.get(item.to)?.incoming.push(item);
  }
  return {
    startId: nodes[0]?.scene.id ?? null,
    nodes,
    edges,
    chapters: [],
    diagnostics: {
      scenes: nodes.length,
      decisions: 0,
      options: 0,
      jumps: edges.filter((item) => item.kind === "jump").length,
      conditions: 0,
      loops: 0,
      edges: edges.length,
      missingTargets: 0,
      unreachable: 0,
      terminals: 0,
    },
  };
}

describe("compactProjectFlow", () => {
  it("exposes generic flow metadata in the scene schema", () => {
    const keys = SCENE_SCHEMA.fields.map((field) => field.key);
    assert.ok(keys.includes("flow"));
    assert.ok(keys.includes("checkpoint"));
    assert.ok(keys.includes("terminal"));
    assert.ok(keys.includes("cluster"));
  });

  it("collapses a hidden branch into a direct choice edge", () => {
    const source = node("e1_1");
    const hidden = node("e1_1_system");
    const target = node("e1_2");
    hidden.scene.flow = "system";
    const choiceEdge = edge("choice", "e1_1", "e1_1_system", "choice");
    choiceEdge.flag = "saw_death";
    const original = map(
      [source, hidden, target],
      [choiceEdge, edge("jump", "e1_1_system", "e1_2", "jump")],
    );

    const compact = compactProjectFlow(original, (scene) => scene.flow === "system");

    assert.deepEqual(compact.nodes.map((item) => item.scene.id), ["e1_1", "e1_2"]);
    assert.equal(compact.edges.length, 1);
    assert.equal(compact.edges[0].from, "e1_1");
    assert.equal(compact.edges[0].to, "e1_2");
    assert.equal(compact.edges[0].kind, "choice");
    assert.equal(compact.edges[0].flag, "saw_death");
  });

  it("does not create implicit transitions into or out of terminal/system scenes", () => {
    const flow = buildProjectFlow(
      [
        { id: "start", title: "1 Start", chapter: "1", hasScript: true },
        { id: "ending", title: "2 Ending", chapter: "1", terminal: true, hasScript: true },
        { id: "system", title: "System", chapter: "99", flow: "system", hasScript: true },
      ],
      [],
    );

    assert.deepEqual(flow.edges, []);
    assert.equal(flow.nodes.find((node) => node.scene.id === "ending")?.isTerminal, true);
  });

  it("keeps the implicit fallback for a conditional jump", () => {
    const flow = buildProjectFlow(
      [
        { id: "source", title: "1 Source", chapter: "1", hasScript: true },
        { id: "target", title: "2 Target", chapter: "1", hasScript: true },
      ],
      [{ sceneId: "source", choices: [], jumps: [{ target: "target", condition: "ready" }] }],
    );

    assert.equal(flow.edges.length, 2);
    assert.equal(flow.edges.find((edge) => edge.kind === "jump")?.condition, "ready");
    assert.equal(flow.edges.find((edge) => edge.kind === "sequence")?.to, "target");
  });

  it("attaches only effects executed before a transition and reads real condition variables", () => {
    const document = parseScript(`# Source

> [set] before = true
> [choice] ¿Qué hacés?
> [option] Ir -> target | flag: chosen | if: before && ready
> [set] after = true
`);
    const flow = buildProjectFlow(
      [
        { id: "source", title: "Source", chapter: "1", hasScript: true },
        { id: "target", title: "Target", chapter: "1", hasScript: true },
      ],
      [{
        sceneId: "source",
        choices: scriptChoicesFromBlocks(document.blocks),
        jumps: scriptJumpsFromBlocks(document.blocks),
        sets: scriptSetsFromBlocks(document.blocks),
      }],
    );
    const edge = flow.edges.find((item) => item.kind === "choice");

    assert.deepEqual(edge?.sets?.map((set) => set.variable), ["before", "chosen"]);
    assert.deepEqual(edge?.reads, ["before", "ready"]);
  });

  it("preserves both guarded paths through a hidden diamond", () => {
    const source = node("source");
    const hidden = node("hidden");
    const left = node("left");
    const right = node("right");
    const target = node("target");
    for (const item of [hidden, left, right]) item.scene.flow = "system";
    const toHidden = edge("to-hidden", "source", "hidden", "choice");
    const toLeft = edge("to-left", "hidden", "left", "jump");
    toLeft.condition = "p";
    toLeft.reads = ["p"];
    toLeft.sets = [{ variable: "left_effect", operator: "set", value: "true" }];
    const toRight = edge("to-right", "hidden", "right", "jump");
    toRight.condition = "q";
    toRight.reads = ["q"];
    toRight.sets = [{ variable: "right_effect", operator: "set", value: "true" }];
    const original = map(
      [source, hidden, left, right, target],
      [toHidden, toLeft, toRight, edge("left-target", "left", "target", "jump"), edge("right-target", "right", "target", "jump")],
    );

    const compact = compactProjectFlow(original, (scene) => scene.flow === "system");
    const contracted = compact.edges.filter((item) => item.to === "target");

    assert.equal(contracted.length, 2);
    assert.deepEqual(contracted.map((item) => item.guards?.[0]).sort(), ["if p", "if q"]);
    assert.deepEqual(contracted.map((item) => item.sets?.[0].variable).sort(), ["left_effect", "right_effect"]);
    assert.equal(new Set(contracted.map((item) => item.id)).size, 2);
  });

  it("merges non-choice dispatch paths that reach the same target", () => {
    const source = node("source");
    const hidden = node("hidden");
    const target = node("target");
    hidden.scene.flow = "system";
    const toHidden = edge("to-hidden", "source", "hidden", "jump");
    const left = edge("left", "hidden", "target", "jump");
    left.condition = "p";
    const right = edge("right", "hidden", "target", "jump");
    right.condition = "q";
    const original = map([source, hidden, target], [toHidden, left, right]);

    const compact = compactProjectFlow(original, (scene) => scene.flow === "system");

    assert.equal(compact.edges.length, 1);
    assert.deepEqual(compact.edges[0].guards?.slice().sort(), ["if p", "if q"]);
  });

  it("keeps a missing target inside a hidden path", () => {
    const source = node("source");
    const hidden = node("hidden");
    hidden.scene.flow = "system";
    const missing = { ...edge("missing", "hidden", "target", "choice"), to: undefined, missing: true };
    const original = map(
      [source, hidden],
      [edge("to-hidden", "source", "hidden", "choice"), missing],
    );

    const compact = compactProjectFlow(original, (scene) => scene.flow === "system");

    assert.equal(compact.edges.length, 1);
    assert.equal(compact.edges[0].to, undefined);
    assert.equal(compact.edges[0].missing, true);
    assert.equal(compact.diagnostics.missingTargets, 1);
  });

  it("keeps hidden entry and terminal boundaries connected", () => {
    const source = node("source");
    const terminal = node("terminal");
    source.scene.flow = "system";
    terminal.scene.flow = "system";
    terminal.isTerminal = true;
    const original = map(
      [source, terminal],
      [edge("source-terminal", "source", "terminal", "sequence")],
    );

    const compact = compactProjectFlow(original, (scene) => scene.flow === "system");

    assert.deepEqual(compact.nodes.map((item) => item.scene.id), ["source", "terminal"]);
    assert.equal(compact.edges.length, 1);
  });

  it("bundles loop edges only for display and retains their identities", () => {
    const first = { ...edge("first", "death", "checkpoint", "jump"), loop: true };
    const second = { ...edge("second", "death", "checkpoint", "jump"), loop: true };
    first.guards = ["if a"];
    second.guards = ["if b"];
    second.condition = "c";
    first.collapsedSceneIds = ["path_a"];
    second.collapsedSceneIds = ["path_b"];

    const bundled = bundleProjectFlowLoopEdges([first, second]);

    assert.equal(bundled.length, 1);
    assert.equal(bundled[0].loopCount, 2);
    assert.deepEqual(bundled[0].loopEdgeIds, ["first", "second"]);
    assert.deepEqual(bundled[0].guards?.slice().sort(), ["if a", "if b", "if c"]);
  });

  it("returns an empty projection for an unknown loop", () => {
    const focused = focusProjectFlowLoop(map([node("a")], []), "loop:missing");
    assert.equal(focused.nodes.length, 0);
    assert.equal(focused.edges.length, 0);
  });

  it("focuses a single loop with its checkpoint and back-edge", () => {
    const source = node("e1_3");
    const handler = node("state_handler", "99");
    source.scene.checkpoint = true;
    const original = map(
      [source, handler],
      [edge("to-handler", "e1_3", "state_handler", "jump"), edge("back", "state_handler", "e1_3", "jump")],
    );

    const focused = focusProjectFlowLoop(original, "loop:e1_3");

    assert.deepEqual(focused.nodes.map((item) => item.scene.id), ["e1_3", "state_handler"]);
    assert.equal(focused.startId, "e1_3");
    assert.equal(focused.edges.find((item) => item.id === "back")?.loop, true);
  });

  it("keeps a loop visible when the hidden path returns to its source", () => {
    const source = node("e1_1");
    const hidden = node("frase_1", "99");
    const original = map(
      [source, hidden],
      [edge("jump", "e1_1", "frase_1", "jump"), edge("return", "frase_1", "e1_1", "jump")],
    );

    const compact = compactProjectFlow(original, (scene) => scene.chapter === "99");

    assert.equal(compact.nodes.length, 1);
    assert.equal(compact.edges.length, 1);
    assert.equal(compact.edges[0].from, "e1_1");
    assert.equal(compact.edges[0].to, "e1_1");
    assert.equal(compact.edges[0].loop, true);
  });
});
