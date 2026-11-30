import type { ScriptMapChoice, ScriptMapScene, ScriptMapScript, ScriptMapSet } from "./scriptMap.ts";
import { analyzeFlowLoops } from "./flowLoops.ts";
import { conditionIdentifiers, parseCondition } from "./conditions.ts";

export type ProjectFlowEdgeKind = "choice" | "sequence" | "jump";

export type ProjectFlowEdge = {
  id: string;
  kind: ProjectFlowEdgeKind;
  from: string;
  to?: string;
  label?: string;
  flag?: string;
  condition?: string;
  unless?: string;
  /** A back-edge discovered by graph analysis, never by scene numbering. */
  loop?: boolean;
  /** Variables written while leaving the source scene or selecting this option. */
  sets?: ScriptMapSet[];
  /** Variables read by this transition and by any contracted path. */
  reads?: string[];
  /** All guards encountered along a contracted path, including dispatch guards. */
  guards?: string[];
  /** Technical/branch scenes represented by this derived edge. */
  collapsedSceneIds?: string[];
  /** Number of original back-edges bundled into this display edge. */
  loopCount?: number;
  loopEdgeIds?: string[];
  targetTitle?: string;
  targetChapter?: string;
  decisionIndex?: number;
  optionIndex?: number;
  /** Zero-based order of this option among all options in the source scene. */
  order?: number;
  missing: boolean;
};

export type ProjectFlowNode = {
  scene: ScriptMapScene;
  choices: ScriptMapChoice[];
  incoming: ProjectFlowEdge[];
  outgoing: ProjectFlowEdge[];
  isStart: boolean;
  reachable: boolean;
  isTerminal: boolean;
  missingTargets: number;
};

export type ProjectFlowChapter = {
  chapter: string;
  label: string;
  nodes: ProjectFlowNode[];
};

export type ProjectFlowDiagnostics = {
  scenes: number;
  decisions: number;
  options: number;
  jumps: number;
  conditions: number;
  loops: number;
  edges: number;
  missingTargets: number;
  unreachable: number;
  terminals: number;
};

export type ProjectFlowMap = {
  startId: string | null;
  nodes: ProjectFlowNode[];
  edges: ProjectFlowEdge[];
  chapters: ProjectFlowChapter[];
  diagnostics: ProjectFlowDiagnostics;
};

export type FlowSceneRef = {
  id: string;
  title?: string;
  chapter?: string;
  flow?: ScriptMapScene["flow"];
  terminal?: boolean;
};

export type ImplicitFlowTransition = {
  from: string;
  to: string;
};

function chapterNumber(value: string | undefined): number {
  const number = Number(String(value ?? "").trim());
  return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
}

function sceneTitle(scene: FlowSceneRef): string {
  return scene.title?.trim() || scene.id;
}

function compareScenes(a: FlowSceneRef, b: FlowSceneRef): number {
  const chapter = chapterNumber(a.chapter) - chapterNumber(b.chapter);
  if (chapter !== 0) return chapter;
  return sceneTitle(a).localeCompare(sceneTitle(b), "es", {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortFlowScenes(scenes: readonly FlowSceneRef[]): FlowSceneRef[] {
  return scenes.slice().sort(compareScenes);
}

export function sceneChapterKey(scene: FlowSceneRef): string {
  return String(scene.chapter ?? "").trim() || "sin";
}

/**
 * Implicit transitions by structure order. This is shared by the Map and by
 * runtime validation so both agree about linear scenes.
 *
 * A scene with a choice or an unconditional jump is handled by its explicit
 * transitions. Conditional jumps still leave the implicit continuation as a
 * fallback when the condition is false.
 */
export function buildImplicitTransitions(
  scenes: readonly FlowSceneRef[],
  hasPriorityTransition: (sceneId: string) => boolean,
): ImplicitFlowTransition[] {
  const sorted = sortFlowScenes(scenes);
  const chapters = new Map<string, FlowSceneRef[]>();
  for (const scene of sorted) {
    const chapter = sceneChapterKey(scene);
    const list = chapters.get(chapter) ?? [];
    list.push(scene);
    chapters.set(chapter, list);
  }
  const chapterEntries = [...chapters.entries()].sort(
    ([a], [b]) => chapterNumber(a) - chapterNumber(b),
  );
  const transitions: ImplicitFlowTransition[] = [];
  for (let chapterIndex = 0; chapterIndex < chapterEntries.length; chapterIndex += 1) {
    const chapterScenes = chapterEntries[chapterIndex][1];
    for (let index = 0; index < chapterScenes.length; index += 1) {
      const scene = chapterScenes[index];
      if (hasPriorityTransition(scene.id) || scene.terminal) continue;
      const next =
        chapterScenes[index + 1] ?? chapterEntries[chapterIndex + 1]?.[1][0];
      if (next && !next.terminal && next.flow !== "system") {
        transitions.push({ from: scene.id, to: next.id });
      }
    }
  }
  return transitions;
}

export function chapterLabel(chapter: string): string {
  return chapter === "sin" ? "Sin capítulo" : `Capítulo ${chapter}`;
}

function conditionReads(source: string | undefined): string[] {
  if (!source?.trim()) return [];
  try {
    return conditionIdentifiers(parseCondition(source));
  } catch {
    // Invalid expressions are reported by runtime validation, not by the map.
    return [];
  }
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function emptyProjectFlow(): ProjectFlowMap {
  return {
    startId: null,
    nodes: [],
    edges: [],
    chapters: [],
    diagnostics: {
      scenes: 0,
      decisions: 0,
      options: 0,
      jumps: 0,
      conditions: 0,
      loops: 0,
      edges: 0,
      missingTargets: 0,
      unreachable: 0,
      terminals: 0,
    },
  };
}

/**
 * Builds the whole-script graph from the structure order plus explicit choices.
 * A scene with choices is followed by those choices only. A scene without
 * choices continues with the next scene in its chapter, and the last scene of
 * a chapter continues with the first scene of the next chapter. Both edges are
 * derived; no graph positions or extra project state are stored.
 */
export function buildProjectFlow(
  scenes: readonly ScriptMapScene[],
  scripts: readonly ScriptMapScript[],
): ProjectFlowMap {
  const sorted = scenes.slice().sort(compareScenes);
  const sceneById = new Map(sorted.map((scene) => [scene.id, scene]));
  const scriptByScene = new Map(scripts.map((script) => [script.sceneId, script]));

  const nodes: ProjectFlowNode[] = sorted.map((scene) => ({
    scene,
    choices: scriptByScene.get(scene.id)?.choices ?? [],
    incoming: [],
    outgoing: [],
    isStart: false,
    reachable: false,
    isTerminal: false,
    missingTargets: 0,
  }));
  const nodeById = new Map(nodes.map((node) => [node.scene.id, node]));
  const edges: ProjectFlowEdge[] = [];

  for (const node of nodes) {
    const script = scriptByScene.get(node.scene.id);
    const sceneSets = script?.sets ?? [];
    const effectsBefore = (blockIndex: number | undefined): ScriptMapSet[] =>
      sceneSets
        .filter(
          (set) =>
            blockIndex === undefined ||
            set.blockIndex === undefined ||
            set.blockIndex < blockIndex,
        )
        .map((set) => ({ ...set }));
    let optionOrder = 0;
    node.choices.forEach((choice, choiceIndex) => {
      choice.options.forEach((option, optionIndex) => {
        const target = option.target ? sceneById.get(option.target) : undefined;
        const effects = [
          ...effectsBefore(choice.blockIndex),
          ...(option.flag
            ? [{
                variable: option.flag,
                operator: "set" as const,
                value: "true",
                blockIndex: choice.blockIndex,
              }]
            : []),
        ];
        const edge: ProjectFlowEdge = {
          id: `choice:${node.scene.id}:${choiceIndex}:${optionIndex}`,
          kind: "choice",
          from: node.scene.id,
          to: option.target,
          label: option.text,
          flag: option.flag,
          condition: option.condition,
          unless: option.unless,
          reads: uniqueStrings([
            ...conditionReads(option.condition),
            ...conditionReads(option.unless),
          ]),
          targetTitle: target?.title,
          targetChapter: target ? sceneChapterKey(target) : undefined,
          decisionIndex: choiceIndex,
          optionIndex,
          order: optionOrder,
          missing: !target,
          ...(effects.length > 0 ? { sets: effects } : {}),
        };
        optionOrder += 1;
        edges.push(edge);
        node.outgoing.push(edge);
        if (target) nodeById.get(target.id)?.incoming.push(edge);
        if (!target) node.missingTargets += 1;
      });
    });

    const jumps = script?.jumps ?? [];
    jumps.forEach((jump, jumpIndex) => {
      const target = jump.target ? sceneById.get(jump.target) : undefined;
      const effects = effectsBefore(jump.blockIndex);
      const edge: ProjectFlowEdge = {
        id: `jump:${node.scene.id}:${jumpIndex}`,
        kind: "jump",
        from: node.scene.id,
        to: jump.target,
        label: jump.condition
          ? `if ${jump.condition}`
          : jump.unless
            ? `unless ${jump.unless}`
            : undefined,
        condition: jump.condition,
        unless: jump.unless,
        reads: uniqueStrings([
          ...conditionReads(jump.condition),
          ...conditionReads(jump.unless),
        ]),
        targetTitle: target?.title,
        targetChapter: target ? sceneChapterKey(target) : undefined,
        missing: !target,
        ...(effects.length > 0 ? { sets: effects } : {}),
      };
      edges.push(edge);
      node.outgoing.push(edge);
      if (target) nodeById.get(target.id)?.incoming.push(edge);
      if (!target) node.missingTargets += 1;
    });
  }

  const chapters = new Map<string, ProjectFlowNode[]>();
  for (const node of nodes) {
    const key = sceneChapterKey(node.scene);
    const list = chapters.get(key) ?? [];
    list.push(node);
    chapters.set(key, list);
  }
  const chapterEntries = [...chapters.entries()].sort(
    ([a], [b]) => chapterNumber(a) - chapterNumber(b),
  );

  for (const transition of buildImplicitTransitions(
    nodes.map((node) => node.scene),
    (sceneId) => {
      const node = nodeById.get(sceneId);
      const script = scriptByScene.get(sceneId);
      if (!node || !script) return false;
      const hasUnconditionalJump = script.jumps?.some(
        (jump) => !jump.condition && !jump.unless,
      );
      return node.choices.length > 0 || Boolean(hasUnconditionalJump);
    },
  )) {
    const node = nodeById.get(transition.from);
    const next = nodeById.get(transition.to);
    if (!node || !next) continue;
    const effects = (scriptByScene.get(node.scene.id)?.sets ?? []).map((set) => ({ ...set }));
    const edge: ProjectFlowEdge = {
      id: `sequence:${node.scene.id}`,
      kind: "sequence",
      from: node.scene.id,
      to: next.scene.id,
      targetTitle: next.scene.title,
      targetChapter: sceneChapterKey(next.scene),
      missing: false,
      ...(effects.length > 0 ? { sets: effects } : {}),
    };
    edges.push(edge);
    node.outgoing.push(edge);
    next.incoming.push(edge);
  }

  const loopAnalysis = analyzeFlowLoops({
    startId: nodes[0]?.scene.id ?? null,
    nodes,
    edges,
  });
  for (const edge of edges) {
    edge.loop = loopAnalysis.edgeLoops.has(edge.id);
  }

  const start = nodes[0] ?? null;
  if (start) {
    start.isStart = true;
    start.reachable = true;
    const queue: ProjectFlowNode[] = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of current.outgoing) {
        if (!edge.to) continue;
        const target = nodeById.get(edge.to);
        if (target && !target.reachable) {
          target.reachable = true;
          queue.push(target);
        }
      }
    }
  }

  for (const node of nodes) {
    node.isTerminal = node.outgoing.length === 0;
  }

  return {
    startId: start?.scene.id ?? null,
    nodes,
    edges,
    chapters: chapterEntries.map(([chapter, chapterNodes]) => ({
      chapter,
      label: chapterLabel(chapter),
      nodes: chapterNodes,
    })),
    diagnostics: {
      scenes: nodes.length,
      decisions: nodes.reduce((total, node) => total + node.choices.length, 0),
      options: nodes.reduce(
        (total, node) =>
          total + node.choices.reduce((count, choice) => count + choice.options.length, 0),
        0,
      ),
      jumps: edges.filter((edge) => edge.kind === "jump").length,
      conditions: edges.filter((edge) => edge.condition || edge.unless).length,
      loops: edges.filter((edge) => edge.loop).length,
      edges: edges.length,
      missingTargets: nodes.reduce((total, node) => total + node.missingTargets, 0),
      unreachable: nodes.filter((node) => !node.reachable).length,
      terminals: nodes.filter((node) => node.isTerminal).length,
    },
  };
}

/** Returns a derived projection containing only one natural loop. */
export function focusProjectFlowLoop(map: ProjectFlowMap, loopId: string): ProjectFlowMap {
  const analysis = analyzeFlowLoops(map);
  const loop = analysis.loops.find((candidate) => candidate.id === loopId);
  if (!loop) return emptyProjectFlow();
  const nodeIds = new Set(loop.nodeIds);
  const nodes: ProjectFlowNode[] = map.nodes
    .filter((node) => nodeIds.has(node.scene.id))
    .map((node) => ({
      ...node,
      incoming: [],
      outgoing: [],
      isStart: node.scene.id === loop.headerId,
      reachable: node.scene.id === loop.headerId,
      isTerminal: false,
      missingTargets: 0,
    }));
  const nodeById = new Map(nodes.map((node) => [node.scene.id, node]));
  const edges = map.edges
    .filter((edge) => nodeIds.has(edge.from) && edge.to && nodeIds.has(edge.to))
    .map((edge) => ({ ...edge }));
  for (const edge of edges) {
    nodeById.get(edge.from)?.outgoing.push(edge);
    nodeById.get(edge.to!)?.incoming.push(edge);
  }
  const focusedLoops = analyzeFlowLoops({ startId: loop.headerId, nodes, edges });
  for (const edge of edges) edge.loop = focusedLoops.edgeLoops.has(edge.id);
  const queue = nodes.filter((node) => node.scene.id === loop.headerId);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of current.outgoing) {
      const target = edge.to ? nodeById.get(edge.to) : undefined;
      if (target && !target.reachable) {
        target.reachable = true;
        queue.push(target);
      }
    }
  }
  for (const node of nodes) node.isTerminal = node.outgoing.length === 0;
  const chapters = new Map<string, ProjectFlowNode[]>();
  for (const node of nodes) {
    const chapter = sceneChapterKey(node.scene);
    const list = chapters.get(chapter) ?? [];
    list.push(node);
    chapters.set(chapter, list);
  }
  const chapterEntries = [...chapters.entries()].sort(
    ([a], [b]) => chapterNumber(a) - chapterNumber(b),
  );
  return {
    startId: loop.headerId,
    nodes,
    edges,
    chapters: chapterEntries.map(([chapter, chapterNodes]) => ({
      chapter,
      label: chapterLabel(chapter),
      nodes: chapterNodes,
    })),
    diagnostics: {
      scenes: nodes.length,
      decisions: nodes.reduce((total, node) => total + node.choices.length, 0),
      options: nodes.reduce(
        (total, node) =>
          total + node.choices.reduce((count, choice) => count + choice.options.length, 0),
        0,
      ),
      jumps: edges.filter((edge) => edge.kind === "jump").length,
      conditions: edges.filter((edge) => edge.condition || edge.unless).length,
      loops: edges.filter((edge) => edge.loop).length,
      edges: edges.length,
      missingTargets: nodes.reduce((total, node) => total + node.missingTargets, 0),
      unreachable: nodes.filter((node) => !node.reachable).length,
      terminals: nodes.filter((node) => node.isTerminal).length,
    },
  };
}

/**
 * Bundles back-edges with the same source and target for display. The original
 * edges remain available for state inspection; this projection only controls
 * drawing and keeps loop counters honest.
 */
export function bundleProjectFlowLoopEdges(
  edges: readonly ProjectFlowEdge[],
): ProjectFlowEdge[] {
  const groups = new Map<string, ProjectFlowEdge[]>();
  for (const edge of edges) {
    if (!edge.loop || !edge.to) continue;
    const key = `${edge.from}\u0000${edge.to}`;
    const group = groups.get(key) ?? [];
    group.push(edge);
    groups.set(key, group);
  }
  const bundledIds = new Set(
    [...groups.values()]
      .filter((group) => group.length > 1)
      .flatMap((group) => group.map((edge) => edge.id)),
  );
  const result: ProjectFlowEdge[] = [];
  const emitted = new Set<string>();
  for (const edge of edges) {
    if (!edge.loop || !edge.to || !bundledIds.has(edge.id)) {
      result.push(edge);
      continue;
    }
    const key = `${edge.from}\u0000${edge.to}`;
    if (emitted.has(key)) continue;
    emitted.add(key);
    const group = groups.get(key)!;
    const sets = new Map<string, ScriptMapSet>();
    for (const item of group) {
      for (const set of item.sets ?? []) {
        const setId = JSON.stringify(set);
        if (!sets.has(setId)) sets.set(setId, set);
      }
    }
    result.push({
      ...edge,
      sets: sets.size > 0 ? [...sets.values()] : undefined,
      reads: uniqueStrings(group.flatMap((item) => item.reads ?? [])),
      guards: uniqueStrings(
        group.flatMap((item) => [
          ...(item.condition ? [`if ${item.condition}`] : []),
          ...(item.unless ? [`unless ${item.unless}`] : []),
          ...(item.guards ?? []),
        ]),
      ),
      collapsedSceneIds: uniqueStrings(group.flatMap((item) => item.collapsedSceneIds ?? [])),
      loopCount: new Set(
        group.map((item) => JSON.stringify(item.collapsedSceneIds ?? [])),
      ).size,
      loopEdgeIds: group.map((item) => item.id),
    });
  }
  return result;
}

/**
 * Collapses technical/branch nodes into direct edges. The source graph stays
 * untouched; the compact projection is derived and never persisted.
 */
export function compactProjectFlow(
  map: ProjectFlowMap,
  isHidden: (scene: ScriptMapScene) => boolean,
): ProjectFlowMap {
  const hidden = new Set(
    map.nodes
      .filter(
        (node) =>
          isHidden(node.scene) &&
          node.scene.id !== map.startId &&
          !node.isTerminal,
      )
      .map((node) => node.scene.id),
  );
  if (hidden.size === 0) return map;

  const originalById = new Map(map.nodes.map((node) => [node.scene.id, node]));
  const order = new Map(map.nodes.map((node, index) => [node.scene.id, index]));
  const nodes: ProjectFlowNode[] = map.nodes
    .filter((node) => !hidden.has(node.scene.id))
    .map((node) => ({
      ...node,
      incoming: [],
      outgoing: [],
      isStart: false,
      reachable: false,
      isTerminal: true,
      missingTargets: 0,
    }));
  const nodeById = new Map(nodes.map((node) => [node.scene.id, node]));
  const edges: ProjectFlowEdge[] = [];
  const edgeKeys = new Set<string>();
  const mergedRoutes = new Map<string, ProjectFlowEdge>();

  const addEdge = (edge: ProjectFlowEdge): void => {
    if (edge.kind !== "choice") {
      const routeKey = `${edge.from}:${edge.to ?? "missing"}:${edge.kind}`;
      const existing = mergedRoutes.get(routeKey);
      if (existing) {
        existing.condition ??= edge.condition;
        existing.unless ??= edge.unless;
        existing.label ??= edge.label;
        existing.reads = uniqueStrings([...(existing.reads ?? []), ...(edge.reads ?? [])]);
        existing.guards = uniqueStrings([...(existing.guards ?? []), ...(edge.guards ?? [])]);
        existing.collapsedSceneIds = uniqueStrings([
          ...(existing.collapsedSceneIds ?? []),
          ...(edge.collapsedSceneIds ?? []),
        ]);
        const sets = new Map<string, ScriptMapSet>();
        for (const set of [...(existing.sets ?? []), ...(edge.sets ?? [])]) {
          sets.set(JSON.stringify(set), set);
        }
        existing.sets = sets.size > 0 ? [...sets.values()] : undefined;
        return;
      }
      mergedRoutes.set(routeKey, edge);
    }
    const key = JSON.stringify([
      edge.from,
      edge.to ?? null,
      edge.kind,
      edge.label ?? "",
      edge.condition ?? "",
      edge.unless ?? "",
      edge.flag ?? "",
      edge.order ?? "",
      edge.guards ?? [],
      edge.sets ?? [],
    ]);
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(edge);
    const source = nodeById.get(edge.from);
    const target = edge.to ? nodeById.get(edge.to) : undefined;
    source?.outgoing.push(edge);
    if (target) target.incoming.push(edge);
    if (!target && source) source.missingTargets += 1;
  };

  type PathState = {
    sets: ScriptMapSet[];
    reads: string[];
    guards: string[];
    collapsedSceneIds: string[];
    pathEdgeIds: string[];
  };

  const initialPath = (edge: ProjectFlowEdge): PathState => ({
    sets: (edge.sets ?? []).map((set) => ({ ...set })),
    reads: [...(edge.reads ?? [])],
    guards: [
      ...(edge.condition ? [`if ${edge.condition}`] : []),
      ...(edge.unless ? [`unless ${edge.unless}`] : []),
      ...(edge.guards ?? []),
    ],
    collapsedSceneIds: [],
    pathEdgeIds: [edge.id],
  });

  const extendPath = (path: PathState, edge: ProjectFlowEdge): PathState => ({
    sets: [...path.sets, ...(edge.sets ?? []).map((set) => ({ ...set }))],
    reads: uniqueStrings([...path.reads, ...(edge.reads ?? [])]),
    guards: uniqueStrings([
      ...path.guards,
      ...(edge.condition ? [`if ${edge.condition}`] : []),
      ...(edge.unless ? [`unless ${edge.unless}`] : []),
      ...(edge.guards ?? []),
    ]),
    collapsedSceneIds: path.collapsedSceneIds,
    pathEdgeIds: [...path.pathEdgeIds, edge.id],
  });

  for (const source of nodes) {
    const original = originalById.get(source.scene.id);
    for (const first of original?.outgoing ?? []) {
      if (!first.to) {
        addEdge({ ...first, id: `compact:${first.id}`, loop: false });
        continue;
      }
      const pending: Array<{ id: string; path: PathState }> = [
        { id: first.to, path: initialPath(first) },
      ];
      while (pending.length > 0) {
        const current = pending.pop()!;
        if (current.path.collapsedSceneIds.includes(current.id)) continue;
        const target = nodeById.get(current.id);
        if (target) {
          const collapsedSceneIds = current.path.collapsedSceneIds.slice().sort(
            (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
          );
          addEdge({
            ...first,
            ...current.path,
            id: `compact:${source.scene.id}:${current.path.pathEdgeIds.join(">")}:${current.id}`,
            to: current.id,
            targetTitle: target.scene.title,
            targetChapter: sceneChapterKey(target.scene),
            missing: false,
            loop: false,
            ...(collapsedSceneIds.length > 0 ? { collapsedSceneIds } : {}),
          });
          continue;
        }
        if (!hidden.has(current.id)) {
          addEdge({
            ...first,
            ...current.path,
            id: `compact:${source.scene.id}:${current.path.pathEdgeIds.join(">")}:${current.id}`,
            to: current.id,
            missing: true,
            loop: false,
          });
          continue;
        }
        const path: PathState = {
          ...current.path,
          collapsedSceneIds: [...current.path.collapsedSceneIds, current.id],
        };
        for (const edge of originalById.get(current.id)?.outgoing ?? []) {
          if (edge.to) {
            pending.push({ id: edge.to, path: extendPath(path, edge) });
          } else {
            const missingPath = extendPath(path, edge);
            addEdge({
              ...first,
              ...missingPath,
              id: `compact:${source.scene.id}:${missingPath.pathEdgeIds.join(">")}:missing`,
              to: undefined,
              targetTitle: undefined,
              targetChapter: undefined,
              missing: true,
              loop: false,
              collapsedSceneIds: missingPath.collapsedSceneIds,
            });
          }
        }
      }
    }
  }

  const originalStart = map.startId ?? map.nodes[0]?.scene.id ?? null;
  const start = originalStart && nodeById.has(originalStart)
    ? originalStart
    : nodes[0]?.scene.id ?? null;
  const compactLoops = analyzeFlowLoops({ startId: start, nodes, edges });
  for (const edge of edges) edge.loop = compactLoops.edgeLoops.has(edge.id);
  if (start) {
    const startNode = nodeById.get(start)!;
    startNode.isStart = true;
    startNode.reachable = true;
    const queue = [startNode];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of current.outgoing) {
        const target = edge.to ? nodeById.get(edge.to) : undefined;
        if (target && !target.reachable) {
          target.reachable = true;
          queue.push(target);
        }
      }
    }
  }
  for (const node of nodes) node.isTerminal = node.outgoing.length === 0;

  const chapters = new Map<string, ProjectFlowNode[]>();
  for (const node of nodes) {
    const chapter = sceneChapterKey(node.scene);
    const list = chapters.get(chapter) ?? [];
    list.push(node);
    chapters.set(chapter, list);
  }
  const chapterEntries = [...chapters.entries()].sort(
    ([a], [b]) => chapterNumber(a) - chapterNumber(b),
  );

  return {
    startId: start,
    nodes,
    edges,
    chapters: chapterEntries.map(([chapter, chapterNodes]) => ({
      chapter,
      label: chapterLabel(chapter),
      nodes: chapterNodes,
    })),
    diagnostics: {
      scenes: nodes.length,
      decisions: nodes.reduce((total, node) => total + node.choices.length, 0),
      options: nodes.reduce(
        (total, node) =>
          total + node.choices.reduce((count, choice) => count + choice.options.length, 0),
        0,
      ),
      jumps: edges.filter((edge) => edge.kind === "jump").length,
      conditions: edges.filter((edge) => edge.condition || edge.unless).length,
      loops: edges.filter((edge) => edge.loop).length,
      edges: edges.length,
      missingTargets: nodes.reduce((total, node) => total + node.missingTargets, 0),
      unreachable: nodes.filter((node) => !node.reachable).length,
      terminals: nodes.filter((node) => node.isTerminal).length,
    },
  };
}
