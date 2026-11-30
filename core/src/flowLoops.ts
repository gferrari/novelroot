import type { ProjectFlowEdge, ProjectFlowMap } from "./scriptFlow.ts";
import type { ScriptMapSet } from "./scriptMap.ts";

export type FlowLoop = {
  id: string;
  headerId: string;
  nodeIds: string[];
  backEdgeIds: string[];
};

export type FlowLoopAnalysis = {
  loops: FlowLoop[];
  edgeLoops: Map<string, string>;
};

type LoopBody = { nodeIds: Set<string>; backEdgeIds: Set<string> };

function quotedValue(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function selectsScene(set: ScriptMapSet | undefined, sceneId: string): boolean {
  return Boolean(
    set?.operator === "set" && quotedValue(set.value) === sceneId,
  );
}

function finalSelections(
  sets: readonly ScriptMapSet[] | undefined,
  sceneId: string,
): Map<string, string> {
  const lastWrites = new Map<string, ScriptMapSet>();
  for (const set of sets ?? []) {
    if (set.operator === "set") lastWrites.set(set.variable, set);
  }
  const selections = new Map<string, string>();
  for (const [variable, set] of lastWrites) {
    if (selectsScene(set, sceneId)) selections.set(variable, quotedValue(set.value));
  }
  return selections;
}

function selectorOverwritten(
  map: Pick<ProjectFlowMap, "edges">,
  startId: string,
  headerId: string,
  blocked: ReadonlySet<string>,
  selections: ReadonlyMap<string, string>,
): boolean {
  const canReturn = new Set<string>([headerId]);
  const reverseQueue = [headerId];
  while (reverseQueue.length > 0) {
    const current = reverseQueue.shift()!;
    for (const edge of map.edges) {
      if (
        edge.to !== current ||
        !edge.from ||
        blocked.has(edge.from) ||
        canReturn.has(edge.from)
      ) {
        continue;
      }
      canReturn.add(edge.from);
      reverseQueue.push(edge.from);
    }
  }
  const pending = [startId];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const edge of map.edges) {
      if (
        edge.from !== current ||
        !edge.to ||
        edge.to === headerId ||
        blocked.has(edge.to) ||
        !canReturn.has(edge.to)
      ) {
        continue;
      }
      for (const set of edge.sets ?? []) {
        if (
          set.operator === "set" &&
          selections.has(set.variable) &&
          quotedValue(set.value) !== selections.get(set.variable)
        ) {
          return true;
        }
      }
      pending.push(edge.to);
    }
  }
  return false;
}

function adjacency(map: Pick<ProjectFlowMap, "nodes" | "edges">): Map<string, ProjectFlowEdge[]> {
  const result = new Map<string, ProjectFlowEdge[]>();
  for (const node of map.nodes) result.set(node.scene.id, []);
  for (const edge of map.edges) {
    if (!edge.to) continue;
    const list = result.get(edge.from);
    if (list) list.push(edge);
  }
  return result;
}

function shortestPath(
  map: Pick<ProjectFlowMap, "nodes" | "edges">,
  startId: string,
  targetId: string,
  blocked: ReadonlySet<string>,
): { nodeIds: string[]; edgeIds: string[] } | null {
  const outgoing = adjacency(map);
  const queue = [startId];
  const parents = new Map<string, { from: string; edgeId: string }>();
  const visited = new Set([startId]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of outgoing.get(current) ?? []) {
      if (!edge.to || visited.has(edge.to)) continue;
      if (edge.to !== targetId && blocked.has(edge.to)) continue;
      visited.add(edge.to);
      parents.set(edge.to, { from: current, edgeId: edge.id });
      if (edge.to === targetId) {
        const nodeIds = [targetId];
        const edgeIds: string[] = [];
        let cursor = targetId;
        while (cursor !== startId) {
          const parent = parents.get(cursor);
          if (!parent) return null;
          edgeIds.push(parent.edgeId);
          nodeIds.push(parent.from);
          cursor = parent.from;
        }
        return { nodeIds: nodeIds.reverse(), edgeIds: edgeIds.reverse() };
      }
      queue.push(edge.to);
    }
  }
  return null;
}

function returnTail(
  map: Pick<ProjectFlowMap, "nodes" | "edges">,
  startId: string,
  headerId: string,
  blocked: ReadonlySet<string>,
): LoopBody {
  const outgoing = adjacency(map);
  const forward = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of outgoing.get(current) ?? []) {
      if (!edge.to || edge.to === headerId || blocked.has(edge.to) || forward.has(edge.to)) {
        continue;
      }
      forward.add(edge.to);
      queue.push(edge.to);
    }
  }

  // Keep only the forward region that can actually return to this checkpoint.
  // This excludes unrelated endings/exits reached from the same setter.
  const canReturn = new Set<string>([headerId]);
  const reverseQueue = [headerId];
  while (reverseQueue.length > 0) {
    const current = reverseQueue.shift()!;
    for (const edge of map.edges) {
      if (
        edge.to !== current ||
        !forward.has(edge.from) ||
        blocked.has(edge.from) ||
        canReturn.has(edge.from)
      ) {
        continue;
      }
      canReturn.add(edge.from);
      reverseQueue.push(edge.from);
    }
  }

  const body: LoopBody = {
    nodeIds: new Set([...forward].filter((id) => canReturn.has(id))),
    backEdgeIds: new Set(
      map.edges
        .filter((edge) => edge.to === headerId && canReturn.has(edge.from))
        .map((edge) => edge.id),
    ),
  };
  return body;
}

/**
 * Finds natural loops and checkpoint returns in a reachable control-flow graph.
 *
 * Dominator back-edges cover ordinary loops. Checkpoint returns additionally use
 * real `[set]` effects: when a scene selects a checkpoint ID and an explicit path
 * returns to it, that path is a loop even if several checkpoints share one
 * dispatch/return handler. No scene IDs, chapter numbers or titles are special.
 */
export function analyzeFlowLoops(
  map: Pick<ProjectFlowMap, "startId" | "nodes" | "edges">,
): FlowLoopAnalysis {
  const start = map.startId;
  if (!start) return { loops: [], edgeLoops: new Map() };

  const nodeIds = new Set(map.nodes.map((node) => node.scene.id));
  const outgoing = adjacency(map);
  const reachable = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (reachable.has(current)) continue;
    reachable.add(current);
    for (const edge of outgoing.get(current) ?? []) {
      if (edge.to && nodeIds.has(edge.to)) pending.push(edge.to);
    }
  }

  const predecessors = new Map<string, Set<string>>();
  for (const id of reachable) predecessors.set(id, new Set());
  for (const edge of map.edges) {
    if (edge.to && reachable.has(edge.from) && reachable.has(edge.to)) {
      predecessors.get(edge.to)!.add(edge.from);
    }
  }

  const dominators = new Map<string, Set<string>>();
  for (const id of reachable) {
    dominators.set(id, id === start ? new Set([id]) : new Set(reachable));
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of reachable) {
      if (id === start) continue;
      const preds = [...(predecessors.get(id) ?? [])];
      if (preds.length === 0) continue;
      const next = new Set<string>([id]);
      const first = dominators.get(preds[0]) ?? new Set<string>();
      for (const candidate of first) next.add(candidate);
      for (const pred of preds.slice(1)) {
        const predDom = dominators.get(pred) ?? new Set<string>();
        for (const candidate of [...next]) {
          if (candidate !== id && !predDom.has(candidate)) next.delete(candidate);
        }
      }
      const current = dominators.get(id)!;
      if (next.size !== current.size || [...next].some((item) => !current.has(item))) {
        dominators.set(id, next);
        changed = true;
      }
    }
  }

  const naturalByHeader = new Map<string, LoopBody>();
  for (const edge of map.edges) {
    if (!edge.to || !reachable.has(edge.from) || !reachable.has(edge.to)) {
      continue;
    }
    const sourceDom = dominators.get(edge.from)!;
    if (!sourceDom.has(edge.to)) continue;

    const header = edge.to;
    const loop = naturalByHeader.get(header) ?? {
      nodeIds: new Set([header]),
      backEdgeIds: new Set(),
    };
    loop.backEdgeIds.add(edge.id);
    const stack = [edge.from];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === header || visited.has(current)) continue;
      visited.add(current);
      loop.nodeIds.add(current);
      for (const pred of predecessors.get(current) ?? []) stack.push(pred);
    }
    naturalByHeader.set(header, loop);
  }

  const order = new Map(map.nodes.map((node, index) => [node.scene.id, index]));
  const nodeById = new Map(map.nodes.map((node) => [node.scene.id, node]));
  const checkpoints = map.nodes
    .filter((node) => node.scene.checkpoint && reachable.has(node.scene.id))
    .sort((a, b) => (order.get(a.scene.id) ?? 0) - (order.get(b.scene.id) ?? 0));
  const checkpointIds = new Set(checkpoints.map((node) => node.scene.id));
  const merged = new Map<string, LoopBody>();

  const merge = (headerId: string, body: LoopBody): void => {
    const target = merged.get(headerId) ?? {
      nodeIds: new Set<string>(),
      backEdgeIds: new Set<string>(),
    };
    for (const id of body.nodeIds) target.nodeIds.add(id);
    for (const id of body.backEdgeIds) target.backEdgeIds.add(id);
    merged.set(headerId, target);
  };

  for (const [headerId, body] of naturalByHeader) {
    if (!checkpointIds.has(headerId)) {
      merge(headerId, body);
      continue;
    }
    const crossesCheckpoint = [...body.nodeIds].some(
      (id) => checkpointIds.has(id) && id !== headerId,
    );
    if (!crossesCheckpoint) {
      merge(headerId, body);
      continue;
    }
    const blocked = new Set([...checkpointIds].filter((id) => id !== headerId));
    const edgeById = new Map(map.edges.map((edge) => [edge.id, edge]));
    const pathNodeIds = new Set<string>([headerId]);
    const pathBackEdgeIds = new Set<string>();
    let reconstructed = false;
    for (const edgeId of body.backEdgeIds) {
      const edge = edgeById.get(edgeId);
      if (!edge?.from) continue;
      if (edge.from === headerId) {
        reconstructed = true;
        pathBackEdgeIds.add(edgeId);
        continue;
      }
      const entry = shortestPath(map, headerId, edge.from, blocked);
      if (!entry) continue;
      reconstructed = true;
      for (const id of entry.nodeIds) pathNodeIds.add(id);
      pathBackEdgeIds.add(edgeId);
    }
    merge(
      headerId,
      reconstructed
        ? { nodeIds: pathNodeIds, backEdgeIds: pathBackEdgeIds }
        : body,
    );
  }

  // State-selected returns can share one handler, so dominance alone cannot see
  // each cycle. Follow the real writes and reads instead of duplicating scenes.
  const naturalHeaders = new Set(merged.keys());
  const stateHeaders = new Set<string>();
  for (const header of checkpoints) {
    const headerId = header.scene.id;
    const blocked = new Set([...checkpointIds].filter((id) => id !== headerId));
    const setters = map.nodes.filter(
      (node) => node.scene.id !== headerId && reachable.has(node.scene.id),
    );
    for (const setter of setters) {
      const validSelection = (outgoing.get(setter.scene.id) ?? []).some((edge) => {
        if (!edge.to) return false;
        const selections = finalSelections(edge.sets, headerId);
        return (
          selections.size > 0 &&
          !selectorOverwritten(map, edge.to, headerId, blocked, selections)
        );
      });
      if (!validSelection) continue;
      const entry = shortestPath(map, headerId, setter.scene.id, blocked);
      if (!entry) continue;
      const tail = returnTail(map, setter.scene.id, headerId, blocked);
      if (tail.backEdgeIds.size === 0) continue;
      stateHeaders.add(headerId);
      merge(headerId, {
        nodeIds: new Set([...entry.nodeIds, ...tail.nodeIds, headerId]),
        backEdgeIds: tail.backEdgeIds,
      });
    }
  }

  // A technical dispatch header can look like an extra natural loop when many
  // checkpoints share it. The state-selected checkpoint loops are the useful
  // narrative units; ordinary story/nested headers remain untouched.
  for (const headerId of naturalHeaders) {
    if (checkpointIds.has(headerId) || nodeById.get(headerId)?.scene.flow !== "system") {
      continue;
    }
    const body = merged.get(headerId);
    if (body && [...body.nodeIds].some((id) => stateHeaders.has(id))) merged.delete(headerId);
  }

  const loops = [...merged.entries()]
    .sort(([a], [b]) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    .map(([headerId, body]) => ({
      id: `loop:${headerId}`,
      headerId,
      nodeIds: [...body.nodeIds]
        .filter((id) => nodeIds.has(id))
        .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
      backEdgeIds: [...body.backEdgeIds],
    }))
    .filter((loop) => loop.nodeIds.length > 0 && loop.backEdgeIds.length > 0);
  const edgeLoops = new Map<string, string>();
  for (const loop of loops) {
    for (const edgeId of loop.backEdgeIds) edgeLoops.set(edgeId, loop.id);
  }
  return { loops, edgeLoops };
}
