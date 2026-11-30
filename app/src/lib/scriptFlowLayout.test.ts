import { describe, expect, it } from "vitest";
import { buildProjectFlow, compactProjectFlow } from "../../../core/src/scriptFlow.ts";
import { layoutAuthoringFlow, layoutNarrativeTimeline, layoutProjectFlow } from "./scriptFlowLayout";

const scenes = [
  { id: "e1_1", title: "1.1 Inicio", chapter: "1", hasScript: true },
  { id: "e1_2", title: "1.2 Decisión", chapter: "1", hasScript: true },
  { id: "e1_3", title: "1.3 Paja", chapter: "1", hasScript: true },
  { id: "e1_4", title: "1.4 Madera", chapter: "1", hasScript: true },
  { id: "e2_1", title: "2.1 Ladrillo", chapter: "2", hasScript: true },
  { id: "e2_2", title: "2.2 Tormenta", chapter: "2", hasScript: true },
];

const scripts = [
  {
    sceneId: "e1_2",
    choices: [{
      text: "¿Qué camino?",
      options: [
        { text: "Paja", target: "e1_3", flag: "paja" },
        { text: "Madera", target: "e1_4" },
      ],
    }],
  },
  {
    sceneId: "e1_3",
    choices: [{
      text: "¿Qué hacés?",
      options: [
        { text: "Ladrillo", target: "e2_1" },
        { text: "Tormenta", target: "e2_2" },
      ],
    }],
  },
  {
    sceneId: "e1_4",
    choices: [{
      text: "¿Qué hacés?",
      options: [
        { text: "Ladrillo", target: "e2_1" },
        { text: "Tormenta", target: "e2_2" },
      ],
    }],
  },
];

describe("project flow layout", () => {
  it("uses parallel layers for ordinary branching stories without loops", () => {
    const map = buildProjectFlow(scenes, scripts);
    const layout = layoutAuthoringFlow(map);
    const byId = new Map(layout.nodes.map((node) => [node.node.scene.id, node]));

    expect(byId.get("e1_3")!.y).toBe(byId.get("e1_4")!.y);
    expect(byId.get("e1_3")!.x).not.toBe(byId.get("e1_4")!.x);
  });

  it("places later flow layers below earlier ones", () => {
    const map = buildProjectFlow(scenes, scripts);
    const layout = layoutProjectFlow(map);
    const byId = new Map(layout.nodes.map((node) => [node.node.scene.id, node]));

    expect(layout.nodes).toHaveLength(scenes.length);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
    expect(byId.get("e1_1")!.y).toBeLessThan(byId.get("e1_2")!.y);
    expect(byId.get("e1_2")!.y).toBeLessThan(byId.get("e1_3")!.y);
    expect(byId.get("e1_3")!.y).toBe(byId.get("e1_4")!.y);
  });

  it("creates one path per real edge and skips missing targets", () => {
    const map = buildProjectFlow(scenes, scripts);
    const layout = layoutProjectFlow(map);
    const realEdges = map.edges.filter((edge) => edge.to);

    expect(layout.edges).toHaveLength(realEdges.length);
    expect(layout.edges.every((edge) => edge.path.startsWith("M "))).toBe(true);
    expect(layout.edges.every((edge) => Number.isFinite(edge.labelX))).toBe(true);
    expect(layout.edges.every((edge) => Number.isFinite(edge.labelY))).toBe(true);
  });

  it("routes loop labels through the outer gutter", () => {
    const map = buildProjectFlow(
      [
        { id: "start", title: "1 Start", chapter: "1", checkpoint: true, hasScript: true },
        { id: "death", title: "2 Death", chapter: "1", hasScript: true },
        { id: "handler", title: "Handler", chapter: "99", flow: "system", hasScript: true },
      ],
      [
        { sceneId: "death", choices: [], jumps: [{ target: "handler" }] },
        { sceneId: "handler", choices: [], jumps: [{ target: "start" }] },
      ],
    );
    const layout = layoutProjectFlow(map);
    const loop = layout.edges.find((item) => item.edge.loop);
    const rightmostNode = Math.max(...layout.nodes.map((item) => item.x + item.width));

    expect(loop).toBeDefined();
    expect(loop!.labelX).toBeGreaterThan(rightmostNode);
    expect(loop!.labelX).toBeLessThan(layout.width);
  });

  it("keeps one timeline and places only loop-only scenes in the side lane", () => {
    const map = buildProjectFlow(
      [
        { id: "start", title: "1 Start", chapter: "1", checkpoint: true, hasScript: true },
        { id: "shared", title: "2 Shared", chapter: "1", hasScript: true },
        { id: "safe", title: "3 Safe", chapter: "1", flow: "branch", hasScript: true },
        { id: "middle", title: "4 Middle", chapter: "1", flow: "branch", hasScript: true },
        { id: "death", title: "5 Death", chapter: "1", flow: "branch", hasScript: true },
        { id: "next", title: "6 Next", chapter: "1", hasScript: true },
      ],
      [
        {
          sceneId: "shared",
          choices: [{
            text: "¿Qué hacés?",
            options: [
              { text: "Seguir", target: "safe" },
              { text: "Entrar al loop", target: "middle" },
            ],
          }],
        },
        { sceneId: "safe", choices: [], jumps: [{ target: "next" }] },
        { sceneId: "middle", choices: [], jumps: [{ target: "death" }] },
        { sceneId: "death", choices: [], jumps: [{ target: "start" }] },
      ],
    );
    const layout = layoutNarrativeTimeline(map);
    const byId = new Map(layout.nodes.map((item) => [item.node.scene.id, item]));

    expect(byId.get("start")!.x).toBe(byId.get("shared")!.x);
    expect(byId.get("shared")!.x).toBe(byId.get("safe")!.x);
    expect(byId.get("middle")!.x).toBeGreaterThan(byId.get("shared")!.x);
    expect(byId.get("death")!.x).toBeGreaterThan(byId.get("shared")!.x);
    expect(layout.loopLanes).toHaveLength(1);
    expect(layout.loopLanes![0].nodeIds).toEqual(["middle", "death"]);
    const backEdge = layout.edges.find((item) => item.edge.loop);
    expect(backEdge).toBeDefined();
    expect(backEdge!.labelX).toBeGreaterThan(byId.get("death")!.x + byId.get("death")!.width);
  });

  it("orders a long loop lane by flow instead of scene title order", () => {
    const map = buildProjectFlow(
      [
        { id: "h", title: "1 Header", chapter: "1", checkpoint: true, hasScript: true },
        { id: "c", title: "2 C", chapter: "1", flow: "branch", hasScript: true },
        { id: "b", title: "3 B", chapter: "1", flow: "branch", hasScript: true },
        { id: "a", title: "4 A", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        { sceneId: "h", choices: [], jumps: [{ target: "a" }] },
        { sceneId: "a", choices: [], jumps: [{ target: "b" }] },
        { sceneId: "b", choices: [], jumps: [{ target: "c" }] },
        { sceneId: "c", choices: [], jumps: [{ target: "h" }] },
      ],
    );

    const layout = layoutNarrativeTimeline(map);

    expect(layout.loopLanes?.[0].nodeIds).toEqual(["a", "b", "c"]);
  });

  it("keeps a transition to another checkpoint visible", () => {
    const map = buildProjectFlow(
      [
        { id: "h1", title: "1 H1", chapter: "1", checkpoint: true, hasScript: true },
        { id: "x", title: "2 X", chapter: "1", hasScript: true },
        { id: "h2", title: "3 H2", chapter: "1", checkpoint: true, hasScript: true },
        { id: "y", title: "4 Y", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        { sceneId: "h1", choices: [], jumps: [{ target: "x" }] },
        { sceneId: "x", choices: [], jumps: [{ target: "h1" }, { target: "h2" }] },
        { sceneId: "h2", choices: [], jumps: [{ target: "y" }] },
        { sceneId: "y", choices: [], jumps: [{ target: "h2" }] },
      ],
    );

    const layout = layoutNarrativeTimeline(map);

    expect(layout.edges.some((item) => item.edge.from === "x" && item.edge.to === "h2")).toBe(true);
  });

  it("assigns a scene shared by two loops to only one lane", () => {
    const map = buildProjectFlow(
      [
        { id: "h1", title: "1 H1", chapter: "1", checkpoint: true, hasScript: true },
        { id: "h2", title: "2 H2", chapter: "1", checkpoint: true, hasScript: true },
        { id: "shared", title: "3 Shared", chapter: "1", flow: "branch", hasScript: true },
        { id: "d1", title: "4 D1", chapter: "1", flow: "branch", hasScript: true },
        { id: "d2", title: "5 D2", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        { sceneId: "h1", choices: [], jumps: [{ target: "shared" }] },
        { sceneId: "h2", choices: [], jumps: [{ target: "shared" }] },
        {
          sceneId: "shared",
          choices: [{ text: "Elegir", options: [{ text: "D1", target: "d1" }, { text: "D2", target: "d2" }] }],
        },
        { sceneId: "d1", choices: [], jumps: [{ target: "h1" }] },
        { sceneId: "d2", choices: [], jumps: [{ target: "h2" }] },
      ],
    );

    map.edges.find((edge) => edge.from === "d1")!.loop = true;
    map.edges.find((edge) => edge.from === "d2")!.loop = true;
    const layout = layoutNarrativeTimeline(map, [
      { id: "loop:h1", headerId: "h1", nodeIds: ["h1", "shared", "d1", "d2"], backEdgeIds: ["jump:d1:0"] },
      { id: "loop:h2", headerId: "h2", nodeIds: ["h2", "shared", "d1", "d2"], backEdgeIds: ["jump:d2:0"] },
    ]);
    const laneIds = (layout.loopLanes ?? []).flatMap((lane) => lane.nodeIds);

    expect(layout.loopLanes).toHaveLength(2);
    expect(new Set(laneIds).size).toBe(laneIds.length);
    expect(laneIds.filter((id) => id === "shared")).toHaveLength(1);
  });

  it("keeps a state-return variant adjacent to its decision and convergence", () => {
    const map = buildProjectFlow(
      [
        { id: "start", title: "1 Start", chapter: "1", hasScript: true },
        { id: "decision", title: "2 Decision", chapter: "1", hasScript: true },
        { id: "variant", title: "3 Variant", chapter: "1", flow: "branch", hasScript: true },
        { id: "safe", title: "4 Safe", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        { sceneId: "start", choices: [], jumps: [{ target: "decision" }] },
        {
          sceneId: "decision",
          choices: [{ text: "Elegir", options: [{ text: "Seguro", target: "safe" }] }],
          jumps: [{ target: "variant", condition: "returned" }],
        },
        {
          sceneId: "variant",
          choices: [{ text: "Contar", options: [{ text: "Sí", target: "safe" }] }],
        },
      ],
    );

    const layout = layoutNarrativeTimeline(map);
    const order = layout.nodes.slice().sort((a, b) => a.y - b.y).map((item) => item.node.scene.id);

    expect(order.indexOf("variant")).toBe(order.indexOf("decision") + 1);
    expect(order.indexOf("safe")).toBe(order.indexOf("variant") + 1);
    expect(layout.edges.some((item) => item.edge.from === "decision" && item.edge.to === "variant")).toBe(true);
    expect(layout.edges.some((item) => item.edge.from === "variant" && item.edge.to === "safe")).toBe(true);
  });

  it("does not draw shared dispatch alternatives as lane exits", () => {
    const flow = buildProjectFlow(
      [
        { id: "h1", title: "1 H1", chapter: "1", checkpoint: true, hasScript: true },
        { id: "h2", title: "2 H2", chapter: "1", checkpoint: true, hasScript: true },
        { id: "d1", title: "3 D1", chapter: "1", flow: "branch", hasScript: true },
        { id: "d2", title: "4 D2", chapter: "1", flow: "branch", hasScript: true },
        { id: "handler", title: "Handler", chapter: "99", flow: "system", hasScript: true },
        { id: "retorno", title: "Retorno", chapter: "99", flow: "system", hasScript: true },
      ],
      [
        { sceneId: "h1", choices: [], jumps: [{ target: "d1" }] },
        { sceneId: "h2", choices: [], jumps: [{ target: "d2" }] },
        {
          sceneId: "d1",
          choices: [],
          jumps: [{ target: "handler" }],
          sets: [{ variable: "return_to", operator: "set", value: '"h1"' }],
        },
        {
          sceneId: "d2",
          choices: [],
          jumps: [{ target: "handler" }],
          sets: [{ variable: "return_to", operator: "set", value: '"h2"' }],
        },
        { sceneId: "handler", choices: [], jumps: [{ target: "retorno" }] },
        {
          sceneId: "retorno",
          choices: [],
          jumps: [
            { target: "h1", condition: 'return_to == "h1"' },
            { target: "h2", condition: 'return_to == "h2"' },
          ],
        },
      ],
    );
    const visible = compactProjectFlow(flow, (scene) => scene.flow === "system");

    const layout = layoutNarrativeTimeline(visible);

    expect(layout.edges.some((item) => item.edge.from === "d1" && item.edge.to === "h2")).toBe(false);
    expect(layout.edges.some((item) => item.edge.from === "d2" && item.edge.to === "h1")).toBe(false);
  });

  it("summarizes multi-target dispatch instead of drawing long alternative arcs", () => {
    const flow = buildProjectFlow(
      [
        { id: "source", title: "1 Source", chapter: "1", flow: "branch", hasScript: true },
        { id: "next", title: "2 Next", chapter: "1", hasScript: true },
        { id: "end1", title: "3 End 1", chapter: "1", terminal: true, hasScript: true },
        { id: "end2", title: "4 End 2", chapter: "1", terminal: true, hasScript: true },
        { id: "dispatch", title: "Dispatch", chapter: "99", flow: "system", hasScript: true },
      ],
      [
        {
          sceneId: "source",
          choices: [{
            text: "Elegir",
            options: [
              { text: "Seguir", target: "next" },
              { text: "Despachar", target: "dispatch" },
            ],
          }],
        },
        {
          sceneId: "dispatch",
          choices: [],
          jumps: [{ target: "end1" }, { target: "end2" }],
        },
      ],
    );
    const visible = compactProjectFlow(flow, (scene) => scene.flow === "system");

    const layout = layoutNarrativeTimeline(visible, []);
    const connectors = layout.edges.filter(
      (item) => item.edge.from === "source" && item.edge.kind === "choice",
    );

    expect(connectors).toHaveLength(2);
    expect(connectors.some((item) => item.edge.to === "next")).toBe(true);
    expect(connectors.some((item) => item.edge.to === "end1")).toBe(true);
    expect(connectors.some((item) => item.edge.to === "end2")).toBe(false);
  });

  it("keeps a legitimate contracted exit to another checkpoint", () => {
    const flow = buildProjectFlow(
      [
        { id: "h1", title: "1 H1", chapter: "1", checkpoint: true, hasScript: true },
        { id: "x", title: "2 X", chapter: "1", flow: "branch", hasScript: true },
        { id: "h2", title: "3 H2", chapter: "1", checkpoint: true, hasScript: true },
        { id: "bridge", title: "Bridge", chapter: "99", flow: "system", hasScript: true },
      ],
      [
        { sceneId: "h1", choices: [], jumps: [{ target: "x" }] },
        { sceneId: "x", choices: [], jumps: [{ target: "h1" }, { target: "bridge" }] },
        { sceneId: "bridge", choices: [], jumps: [{ target: "h2" }] },
      ],
    );
    const visible = compactProjectFlow(flow, (scene) => scene.flow === "system");

    const layout = layoutNarrativeTimeline(visible);

    expect(layout.edges.some((item) => item.edge.from === "x" && item.edge.to === "h2")).toBe(true);
  });

  it("keeps both branches of a lane diamond connected to convergence", () => {
    const map = buildProjectFlow(
      [
        { id: "h", title: "1 H", chapter: "1", checkpoint: true, hasScript: true },
        { id: "a", title: "2 A", chapter: "1", flow: "branch", hasScript: true },
        { id: "b", title: "3 B", chapter: "1", flow: "branch", hasScript: true },
        { id: "c", title: "4 C", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        {
          sceneId: "h",
          choices: [{ text: "Elegir", options: [{ text: "A", target: "a" }, { text: "B", target: "b" }] }],
        },
        { sceneId: "a", choices: [], jumps: [{ target: "c" }] },
        { sceneId: "b", choices: [], jumps: [{ target: "c" }] },
        { sceneId: "c", choices: [], jumps: [{ target: "h" }] },
      ],
    );

    const layout = layoutNarrativeTimeline(map);

    expect(layout.edges.some((item) => item.edge.from === "a" && item.edge.to === "c")).toBe(true);
    expect(layout.edges.some((item) => item.edge.from === "b" && item.edge.to === "c")).toBe(true);
  });

  it("draws a branch convergence that skips an intervening story node", () => {
    const map = buildProjectFlow(
      [
        { id: "decision", title: "1 Decision", chapter: "1", hasScript: true },
        { id: "variant", title: "2 Variant", chapter: "1", flow: "branch", hasScript: true },
        { id: "question", title: "3 Question", chapter: "1", hasScript: true },
        { id: "safe", title: "4 Safe", chapter: "1", flow: "branch", hasScript: true },
      ],
      [
        {
          sceneId: "decision",
          choices: [{ text: "Elegir", options: [{ text: "Pregunta", target: "question" }] }],
          jumps: [{ target: "variant", condition: "returned" }],
        },
        {
          sceneId: "variant",
          choices: [{ text: "Seguir", options: [{ text: "Seguro", target: "safe" }] }],
        },
      ],
    );

    const layout = layoutAuthoringFlow(map, [
      { id: "loop:decision", headerId: "decision", nodeIds: ["decision", "variant"], backEdgeIds: [] },
    ]);

    expect(layout.edges.some((item) => item.edge.from === "variant" && item.edge.to === "safe")).toBe(true);
  });

  it("draws one distinct visible connector for every choice option", () => {
    const map = buildProjectFlow(
      [
        { id: "h", title: "1 H", chapter: "1", checkpoint: true, hasScript: true },
        { id: "a", title: "2 A", chapter: "1", flow: "branch", hasScript: true },
        { id: "b", title: "3 B", chapter: "1", flow: "branch", hasScript: true },
      ],
      [{
        sceneId: "h",
        choices: [{
          text: "Elegir",
          options: [
            { text: "Uno", target: "a" },
            { text: "Dos", target: "a" },
            { text: "Tres", target: "b" },
          ],
        }],
      }],
    );

    const layout = layoutNarrativeTimeline(map, [
      { id: "loop:h", headerId: "h", nodeIds: ["h"], backEdgeIds: [] },
    ]);
    const connectors = layout.edges.filter((item) => item.edge.from === "h" && item.edge.kind === "choice");

    expect(connectors).toHaveLength(3);
    expect(new Set(connectors.map((item) => item.path)).size).toBe(3);
    const source = layout.nodes.find((item) => item.node.scene.id === "h")!;
    for (const connector of connectors) {
      const target = layout.nodes.find((item) => item.node.scene.id === connector.edge.to)!;
      expect(connector.labelY).toBeGreaterThan(source.y + source.height);
      expect(connector.labelY).toBeLessThan(target.y);
    }
  });

  it("separates parallel connectors when two options share a target", () => {
    const map = buildProjectFlow(
      [
        { id: "source", title: "1 Source", chapter: "1", hasScript: true },
        { id: "target", title: "2 Target", chapter: "1", hasScript: true },
      ],
      [{
        sceneId: "source",
        choices: [{
          text: "Elegir",
          options: [
            { text: "Uno", target: "target" },
            { text: "Dos", target: "target" },
          ],
        }],
      }],
    );
    const layout = layoutProjectFlow(map);
    const connectors = layout.edges.filter((item) => item.edge.kind === "choice");

    expect(connectors).toHaveLength(2);
    expect(new Set(connectors.map((item) => item.path)).size).toBe(2);
  });

  it("returns an empty layout for an empty map", () => {
    const layout = layoutProjectFlow(buildProjectFlow([], []));
    expect(layout).toEqual({
      width: 0,
      height: 0,
      layers: 0,
      nodes: [],
      edges: [],
    });
  });
});

describe("contracted system transitions", () => {
  const contractedFlow = () =>
    buildProjectFlow(
      [
        { id: "source", title: "1 Source", chapter: "1", hasScript: true },
        { id: "system", title: "System", chapter: "99", flow: "system", hasScript: true },
        { id: "target", title: "2 Target", chapter: "1", hasScript: true },
      ],
      [
        { sceneId: "source", choices: [], jumps: [{ target: "system" }] },
        {
          sceneId: "system",
          choices: [],
          jumps: [{ target: "target", condition: 'final_route == "ciclo"' }],
          sets: [{ variable: "visited", operator: "set", value: "true" }],
        },
      ],
    );

  it("keeps guards and effects on the compacted edge", () => {
    const visible = compactProjectFlow(contractedFlow(), (scene) => scene.flow === "system");
    const edge = visible.edges.find((candidate) => candidate.from === "source" && candidate.to === "target");
    expect(edge).toBeDefined();
    expect(edge?.collapsedSceneIds).toEqual(["system"]);
    expect(edge?.guards).toContain('if final_route == "ciclo"');
    expect(edge?.sets).toEqual([
      { variable: "visited", operator: "set", value: "true" },
    ]);
  });

  it("draws a short stub near the source instead of a long arc", () => {
    const visible = compactProjectFlow(contractedFlow(), (scene) => scene.flow === "system");
    const layout = layoutProjectFlow(visible);
    const source = layout.nodes.find((node) => node.node.scene.id === "source")!;
    const connector = layout.edges.find(
      (item) => item.edge.from === "source" && item.edge.to === "target",
    );
    expect(connector).toBeDefined();
    expect(connector!.labelX).toBeGreaterThan(source.x + source.width);
    expect(connector!.labelX - (source.x + source.width)).toBeLessThan(60);
  });
});

  it("keeps suppressed dispatch alternatives as source-side chips", () => {
    const flow = buildProjectFlow(
      [
        { id: "source", title: "1 Source", chapter: "1", flow: "branch", hasScript: true },
        { id: "next", title: "2 Next", chapter: "1", hasScript: true },
        { id: "a", title: "3 A", chapter: "1", terminal: true, hasScript: true },
        { id: "b", title: "4 B", chapter: "1", terminal: true, hasScript: true },
        { id: "dispatch", title: "Dispatch", chapter: "99", flow: "system", hasScript: true },
      ],
      [
        {
          sceneId: "source",
          choices: [{
            text: "Elegir",
            options: [
              { text: "Seguir", target: "next" },
              { text: "Despachar", target: "dispatch" },
            ],
          }],
        },
        {
          sceneId: "dispatch",
          choices: [],
          jumps: [
            { target: "a", condition: 'flag == "a"' },
            { target: "b", condition: 'flag == "b"' },
          ],
          sets: [{ variable: "flag", operator: "set", value: '"a"' }],
        },
      ],
    );
    const visible = compactProjectFlow(flow, (scene) => scene.flow === "system");
    const layout = layoutNarrativeTimeline(visible, []);
    const source = layout.nodes.find((node) => node.node.scene.id === "source")!;
    const chip = layout.contracted?.find(
      (item) => item.edge.from === "source" && item.edge.to === "b",
    );
    expect(chip).toBeDefined();
    expect(chip!.edge.collapsedSceneIds).toContain("dispatch");
    expect(chip!.edge.guards?.length).toBeGreaterThan(0);
    expect(chip!.edge.sets?.length).toBeGreaterThan(0);
    expect(chip!.labelX - (source.x + source.width)).toBeLessThan(60);
  });
