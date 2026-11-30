import {
  bundleProjectFlowLoopEdges,
  type ProjectFlowEdge,
  type ProjectFlowMap,
  type ProjectFlowNode,
} from "../../../core/src/scriptFlow.ts";
import { analyzeFlowLoops, type FlowLoop } from "../../../core/src/flowLoops.ts";

export const FLOW_NODE_WIDTH = 236;
export const FLOW_NODE_HEIGHT = 170;
export const FLOW_GAP_X = 40;
export const FLOW_GAP_Y = 96;
export const FLOW_PADDING = 40;

export type FlowLayoutNode = {
  node: ProjectFlowNode;
  x: number;
  y: number;
  layer: number;
  width: number;
  height: number;
};

export type FlowLayoutEdge = {
  edge: ProjectFlowEdge;
  path: string;
  labelX: number;
  labelY: number;
};

export type FlowLayout = {
  width: number;
  height: number;
  layers: number;
  nodes: FlowLayoutNode[];
  edges: FlowLayoutEdge[];
  /** Contracted alternatives intentionally not drawn as long lane exits. */
  contracted?: FlowLayoutEdge[];
  loopLanes?: FlowLoopLane[];
};

export type FlowLoopLane = {
  loopId: string;
  headerId: string;
  nodeIds: string[];
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Contracted system nodes keep their conditions/effects in a short stub next
 * to the source scene. The target is shown in the chip, not by a long arc.
 */
function contractedEdgeGeometry(
  source: Pick<FlowLayoutNode, "x" | "y">,
  nodeWidth: number,
  slot: number,
): { path: string; labelX: number; labelY: number } {
  const x1 = source.x + nodeWidth + 4;
  const y1 = source.y + 30 + slot * 18;
  const x2 = x1 + 32;
  return {
    path: `M ${x1} ${y1} L ${x2} ${y1}`,
    labelX: x2 + 6,
    labelY: y1 - 8,
  };
}

/**
 * Layered, derived layout. The vertical axis is flow depth and the horizontal
 * axis is the set of scenes at that depth. No positions are persisted.
 */
export function layoutProjectFlow(
  map: ProjectFlowMap,
  options: {
    nodeWidth?: number;
    nodeHeight?: number;
    gapX?: number;
    gapY?: number;
    padding?: number;
  } = {},
): FlowLayout {
  const nodeWidth = options.nodeWidth ?? FLOW_NODE_WIDTH;
  const nodeHeight = options.nodeHeight ?? FLOW_NODE_HEIGHT;
  const gapX = options.gapX ?? FLOW_GAP_X;
  const gapY = options.gapY ?? FLOW_GAP_Y;
  const padding = options.padding ?? FLOW_PADDING;

  if (map.nodes.length === 0) {
    return { width: 0, height: 0, layers: 0, nodes: [], edges: [] };
  }

  const layers = new Map<string, number>();
  const start = map.startId ?? map.nodes[0]?.scene.id;
  const nodeById = new Map(map.nodes.map((node) => [node.scene.id, node]));
  const realEdges = map.edges.filter(
    (edge): edge is ProjectFlowEdge & { to: string } => Boolean(edge.to),
  );

  if (start) {
    layers.set(start, 0);
    const queue: string[] = [start];
    while (queue.length > 0) {
      const fromId = queue.shift()!;
      const fromLayer = layers.get(fromId) ?? 0;
      const from = nodeById.get(fromId);
      for (const edge of from?.outgoing ?? []) {
        if (!edge.to || layers.has(edge.to)) continue;
        layers.set(edge.to, fromLayer + 1);
        queue.push(edge.to);
      }
    }
  }

  let maxLayer = 0;
  for (const value of layers.values()) maxLayer = Math.max(maxLayer, value);
  for (const node of map.nodes) {
    if (!layers.has(node.scene.id)) {
      layers.set(node.scene.id, maxLayer + 1);
    }
  }

  const byLayer = new Map<number, ProjectFlowNode[]>();
  for (const node of map.nodes) {
    const layer = layers.get(node.scene.id) ?? 0;
    const list = byLayer.get(layer) ?? [];
    list.push(node);
    byLayer.set(layer, list);
  }

  const orderedLayers = [...byLayer.entries()].sort(([a], [b]) => a - b);
  const maxPerLayer = Math.max(...orderedLayers.map(([, nodes]) => nodes.length));
  const contentWidth =
    maxPerLayer * nodeWidth + Math.max(0, maxPerLayer - 1) * gapX;
  const loopSources = new Map<string, number>();
  for (const edge of realEdges) {
    if (!edge.loop) continue;
    loopSources.set(edge.from, (loopSources.get(edge.from) ?? 0) + 1);
  }
  const maxLoopSlots = Math.max(0, ...loopSources.values());
  const loopGutter = maxLoopSlots > 0 ? 120 + (maxLoopSlots - 1) * 22 : 0;
  const width = padding * 2 + contentWidth + loopGutter;
  const height =
    padding * 2 +
    orderedLayers.length * nodeHeight +
    Math.max(0, orderedLayers.length - 1) * gapY;

  const layoutNodes: FlowLayoutNode[] = [];
  for (let layerIndex = 0; layerIndex < orderedLayers.length; layerIndex += 1) {
    const layerNodes = orderedLayers[layerIndex][1];
    const rowWidth =
      layerNodes.length * nodeWidth + Math.max(0, layerNodes.length - 1) * gapX;
    const startX = padding + (contentWidth - rowWidth) / 2;
    layerNodes.forEach((node, index) => {
      layoutNodes.push({
        node,
        layer: orderedLayers[layerIndex][0],
        x: startX + index * (nodeWidth + gapX),
        y: padding + layerIndex * (nodeHeight + gapY),
        width: nodeWidth,
        height: nodeHeight,
      });
    });
  }

  const byId = new Map(layoutNodes.map((node) => [node.node.scene.id, node]));
  const layoutEdges: FlowLayoutEdge[] = [];
  const labelSlots = new Map<string, number>();
  const loopSlots = new Map<string, number>();
  const choiceSlots = new Map<string, number>();
  const contractedSlots = new Map<string, number>();
  const choiceCounts = new Map<string, number>();
  for (const edge of realEdges) {
    if (edge.kind !== "choice") continue;
    choiceCounts.set(edge.from, (choiceCounts.get(edge.from) ?? 0) + 1);
  }
  for (const edge of realEdges) {
    const source = byId.get(edge.from);
    const target = byId.get(edge.to);
    if (!source || !target) continue;

    if (!edge.loop && (edge.collapsedSceneIds?.length ?? 0) > 0) {
      const slot = contractedSlots.get(edge.from) ?? 0;
      contractedSlots.set(edge.from, slot + 1);
      layoutEdges.push({
        edge,
        ...contractedEdgeGeometry(source, nodeWidth, slot),
      });
      continue;
    }

    const slots = edge.loop ? loopSlots : labelSlots;
    const slot = slots.get(edge.from) ?? 0;
    slots.set(edge.from, slot + 1);
    const choiceSlot = edge.kind === "choice" ? choiceSlots.get(edge.from) ?? 0 : 0;
    if (edge.kind === "choice") choiceSlots.set(edge.from, choiceSlot + 1);
    const choiceOffset =
      edge.kind === "choice"
        ? (choiceSlot - ((choiceCounts.get(edge.from) ?? 1) - 1) / 2) * 18
        : 0;

    const sx = source.x + nodeWidth / 2 + choiceOffset;
    const sy = source.y + nodeHeight;
    const tx = target.x + nodeWidth / 2 + choiceOffset;
    const ty = target.y;
    let path: string;
    let labelX: number;
    let labelY: number;

    if (edge.loop || target.layer < source.layer) {
      const x1 = source.x + nodeWidth;
      const y1 = source.y + nodeHeight / 2;
      const x2 = target.x + nodeWidth;
      const y2 = target.y + nodeHeight / 2;
      const bend = Math.max(x1, x2) + 80 + slot * 22;
      path = `M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2} ${y2}`;
      labelX = bend;
      labelY = (y1 + y2) / 2;
    } else if (target.layer === source.layer) {
      const goingRight = target.x > source.x;
      const x1 = goingRight ? source.x + nodeWidth : source.x;
      const y1 = source.y + nodeHeight / 2 + choiceOffset;
      const x2 = goingRight ? target.x : target.x + nodeWidth;
      const y2 = target.y + nodeHeight / 2 + choiceOffset;
      const midX = (x1 + x2) / 2;
      path = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
      labelX = midX;
      labelY = (y1 + y2) / 2;
    } else if (ty > sy) {
      const c1x = sx;
      const c1y = sy + Math.max(30, (ty - sy) * 0.45);
      const c2x = tx;
      const c2y = ty - Math.max(30, (ty - sy) * 0.45);
      path = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
      labelX = (sx + tx) / 2;
      labelY = (sy + ty) / 2 + choiceSlot * 4;
    } else {
      const offset = nodeWidth * 0.55;
      const c1x = sx + offset;
      const c1y = sy + 34;
      const c2x = tx + offset;
      const c2y = ty - 34;
      path = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
      labelX = sx + (tx - sx) * 0.55;
      labelY = sy + 20 + slot * 18;
    }

    layoutEdges.push({ edge, path, labelX, labelY });
  }

  return {
    width,
    height,
    layers: orderedLayers.length,
    nodes: layoutNodes,
    edges: layoutEdges,
  };
}

export function layoutNarrativeTimeline(
  map: ProjectFlowMap,
  loops: readonly FlowLoop[] = analyzeFlowLoops(map).loops,
  options: {
    nodeWidth?: number;
    nodeHeight?: number;
    gapX?: number;
    gapY?: number;
    padding?: number;
  } = {},
): FlowLayout {
  const nodeWidth = options.nodeWidth ?? FLOW_NODE_WIDTH;
  const nodeHeight = options.nodeHeight ?? FLOW_NODE_HEIGHT;
  const gapX = options.gapX ?? FLOW_GAP_X;
  const gapY = options.gapY ?? FLOW_GAP_Y;
  const padding = options.padding ?? FLOW_PADDING;
  if (map.nodes.length === 0) {
    return { width: 0, height: 0, layers: 0, nodes: [], edges: [] };
  }

  const visibleIds = new Set(map.nodes.map((node) => node.scene.id));
  const nodeById = new Map(map.nodes.map((node) => [node.scene.id, node]));
  const mapOrder = new Map(map.nodes.map((node, index) => [node.scene.id, index]));

  const checkpointIds = new Set(loops.map((loop) => loop.headerId));
  const loopPaths = (startId: string, loop: FlowLoop): { canExit: boolean; canReturn: boolean } => {
    const loopIds = new Set(loop.nodeIds);
    const pending = [startId];
    const visited = new Set<string>();
    let canExit = false;
    let canReturn = false;
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const edge of map.edges) {
        if (edge.from !== current || !edge.to) continue;
        if (edge.to === loop.headerId) {
          canReturn = true;
          continue;
        }
        if (checkpointIds.has(edge.to)) continue;
        if (!loopIds.has(edge.to)) {
          if (visibleIds.has(edge.to)) canExit = true;
          continue;
        }
        pending.push(edge.to);
      }
    }
    return { canExit, canReturn };
  };

  const laneLoops = loops
    .map((loop) => ({
      loop,
      nodes: map.nodes.filter((node) => {
        if (
          node.scene.id === loop.headerId ||
          !loop.nodeIds.includes(node.scene.id)
        ) {
          return false;
        }
        const paths = loopPaths(node.scene.id, loop);
        return paths.canReturn && !paths.canExit;
      }),
    }))
    .filter((lane) => lane.nodes.length > 0);
  const owner = new Map<string, { loopId: string; index: number }>();
  for (const lane of laneLoops) {
    for (const node of lane.nodes) {
      if (!owner.has(node.scene.id)) {
        owner.set(node.scene.id, { loopId: lane.loop.id, index: 0 });
      }
    }
  }

  const narrativeOrder: string[] = [];
  const visitedOrder = new Set<string>();
  const orderQueue = map.startId ? [map.startId] : [];
  while (orderQueue.length > 0) {
    const current = orderQueue.shift()!;
    if (visitedOrder.has(current)) continue;
    visitedOrder.add(current);
    narrativeOrder.push(current);
    // Loop-only scenes are variants/death endpoints. They must not pull later
    // checkpoints into the main timeline through the shared return handler.
    if (owner.has(current)) continue;
    const outgoing = (nodeById.get(current)?.outgoing ?? []).slice().sort((a, b) => {
      const rank = (edge: ProjectFlowEdge) => edge.kind === "jump" ? 0 : edge.kind === "choice" ? 1 : 2;
      return rank(a) - rank(b) || (mapOrder.get(a.to ?? "") ?? 0) - (mapOrder.get(b.to ?? "") ?? 0);
    });
    for (const edge of outgoing) {
      if (!edge.to || edge.loop || visitedOrder.has(edge.to)) continue;
      if (nodeById.has(edge.to)) orderQueue.push(edge.to);
    }
  }
  for (const node of map.nodes) {
    if (!visitedOrder.has(node.scene.id)) narrativeOrder.push(node.scene.id);
  }
  // A short branch/variant with one convergence target belongs immediately
  // before that target. This keeps its numbered option connectors short and
  // avoids drawing long arcs across unrelated story nodes.
  for (const node of map.nodes) {
    if (owner.has(node.scene.id) || node.scene.flow !== "branch") continue;
    const targets = [
      ...new Set(
        (nodeById.get(node.scene.id)?.outgoing ?? [])
          .filter((edge) => !edge.loop && edge.to)
          .map((edge) => edge.to!),
      ),
    ];
    if (targets.length !== 1) continue;
    const targetId = targets[0];
    const currentIndex = narrativeOrder.indexOf(node.scene.id);
    const targetIndex = narrativeOrder.indexOf(targetId);
    if (currentIndex < 0 || targetIndex < 0 || currentIndex === targetIndex - 1) continue;
    narrativeOrder.splice(currentIndex, 1);
    const insertionIndex = narrativeOrder.indexOf(targetId);
    if (insertionIndex >= 0) narrativeOrder.splice(insertionIndex, 0, node.scene.id);
  }
  const orderIndex = new Map(narrativeOrder.map((id, index) => [id, index]));
  const orderedNodes = map.nodes.slice().sort(
    (a, b) => (orderIndex.get(a.scene.id) ?? 0) - (orderIndex.get(b.scene.id) ?? 0),
  );
  for (const lane of laneLoops) {
    const laneOrder: string[] = [];
    const laneVisited = new Set<string>([lane.loop.headerId]);
    const laneQueue = [lane.loop.headerId];
    while (laneQueue.length > 0) {
      const current = laneQueue.shift()!;
      for (const edge of nodeById.get(current)?.outgoing ?? []) {
        if (
          !edge.to ||
          edge.loop ||
          laneVisited.has(edge.to) ||
          checkpointIds.has(edge.to) ||
          owner.get(edge.to)?.loopId !== lane.loop.id
        ) {
          continue;
        }
        laneVisited.add(edge.to);
        laneOrder.push(edge.to);
        laneQueue.push(edge.to);
      }
    }
    const laneIndex = new Map(laneOrder.map((id, index) => [id, index]));
    lane.nodes.sort((a, b) => {
      const aLane = laneIndex.get(a.scene.id);
      const bLane = laneIndex.get(b.scene.id);
      if (aLane !== undefined || bLane !== undefined) {
        return (aLane ?? Number.POSITIVE_INFINITY) - (bLane ?? Number.POSITIVE_INFINITY);
      }
      return (orderIndex.get(a.scene.id) ?? 0) - (orderIndex.get(b.scene.id) ?? 0);
    });
    lane.nodes = lane.nodes.filter(
      (node) => owner.get(node.scene.id)?.loopId === lane.loop.id,
    );
  }
  owner.clear();
  for (const lane of laneLoops) {
    lane.nodes.forEach((node, index) => {
      owner.set(node.scene.id, { loopId: lane.loop.id, index });
    });
  }

  const mainNodes = orderedNodes.filter((node) => !owner.has(node.scene.id));
  const mainIndex = new Map(mainNodes.map((node, index) => [node.scene.id, index]));
  const positions = new Map<string, { x: number; y: number }>();
  const rowGap = nodeHeight + gapY;
  mainNodes.forEach((node, index) => {
    positions.set(node.scene.id, { x: padding, y: padding + index * rowGap });
  });

  const laneX = padding + nodeWidth + gapX * 2;
  let laneBottom = Number.NEGATIVE_INFINITY;
  const placedLanes: Array<{
    loop: FlowLoop;
    nodes: ProjectFlowNode[];
    startY: number;
    endY: number;
  }> = [];
  const orderedLanes = laneLoops
    .filter((lane) => lane.nodes.length > 0)
    .slice()
    .sort((a, b) => {
    const aHeader = positions.get(a.loop.headerId)?.y ?? Number.POSITIVE_INFINITY;
    const bHeader = positions.get(b.loop.headerId)?.y ?? Number.POSITIVE_INFINITY;
    return aHeader - bHeader;
  });
  for (const lane of orderedLanes) {
    const header = positions.get(lane.loop.headerId);
    const startY = Math.max(
      header ? header.y + rowGap : padding,
      laneBottom + gapY,
    );
    lane.nodes.forEach((node, index) => {
      positions.set(node.scene.id, { x: laneX, y: startY + index * rowGap });
    });
    const endY = startY + Math.max(0, lane.nodes.length - 1) * rowGap + nodeHeight;
    laneBottom = endY;
    placedLanes.push({
      loop: lane.loop,
      nodes: lane.nodes,
      startY: header && startY === header.y + rowGap ? header.y : startY,
      endY,
    });
  }

  const layoutNodes: FlowLayoutNode[] = orderedNodes.map((node) => {
    const position = positions.get(node.scene.id)!;
    return {
      node,
      x: position.x,
      y: position.y,
      layer: owner.has(node.scene.id) ? -1 : mainIndex.get(node.scene.id) ?? 0,
      width: nodeWidth,
      height: nodeHeight,
    };
  });
  const maxY = Math.max(...layoutNodes.map((node) => node.y + node.height));
  const returns = bundleProjectFlowLoopEdges(map.edges).filter((edge) => edge.loop);
  const returnHeaders = [...new Set(returns.map((edge) => edge.to!))];
  const maxReturnSlots = returnHeaders.length;
  const width = padding * 2 + nodeWidth * 2 + gapX * 2 + 120 + Math.max(0, maxReturnSlots - 1) * 22;
  const height = padding * 2 + maxY - padding;
  const layoutEdges: FlowLayoutEdge[] = [];
  const contractedSlots = new Map<string, number>();
  const addEdge = (edge: ProjectFlowEdge, path: string, labelX: number, labelY: number) => {
    if (!edge.loop && (edge.collapsedSceneIds?.length ?? 0) > 0) {
      const source = positions.get(edge.from);
      if (source) {
        const slot = contractedSlots.get(edge.from) ?? 0;
        contractedSlots.set(edge.from, slot + 1);
        layoutEdges.push({
          edge,
          ...contractedEdgeGeometry(source, nodeWidth, slot),
        });
        return;
      }
    }
    layoutEdges.push({ edge, path, labelX, labelY });
  };
  const contractedTargets = new Map<string, Set<string>>();
  for (const edge of map.edges) {
    if (!edge.to || (edge.collapsedSceneIds?.length ?? 0) === 0) continue;
    const targets = contractedTargets.get(edge.from) ?? new Set<string>();
    targets.add(edge.to);
    contractedTargets.set(edge.from, targets);
  }
  const convergenceSlots = new Map<string, number>();
  const choiceSlots = new Map<string, number>();
  const choiceCounts = new Map<string, number>();
  const choiceRepresentatives = new Map<string, ProjectFlowEdge>();
  for (const edge of map.edges) {
    if (edge.kind !== "choice") continue;
    const key = `${edge.from}:${edge.decisionIndex ?? ""}:${edge.optionIndex ?? ""}:${edge.order ?? ""}`;
    const current = choiceRepresentatives.get(key);
    if (
      !current ||
      ((current.collapsedSceneIds?.length ?? 0) > 0 && (edge.collapsedSceneIds?.length ?? 0) === 0) ||
      ((current.collapsedSceneIds?.length ?? 0) > 0 &&
        (edge.collapsedSceneIds?.length ?? 0) > 0 &&
        (mapOrder.get(edge.to ?? "") ?? 0) < (mapOrder.get(current.to ?? "") ?? 0))
    ) {
      choiceRepresentatives.set(key, edge);
    }
  }
  const choiceRepresentativeIds = new Set(
    [...choiceRepresentatives.values()].map((edge) => edge.id),
  );
  for (const edge of choiceRepresentatives.values()) {
    choiceCounts.set(edge.from, (choiceCounts.get(edge.from) ?? 0) + 1);
  }

  for (const edge of map.edges) {
    if (edge.loop || !edge.to) continue;
    if (edge.kind === "choice" && !choiceRepresentativeIds.has(edge.id)) continue;
    const source = positions.get(edge.from);
    const target = positions.get(edge.to);
    if (!source || !target) continue;
    const sourceLane = owner.get(edge.from);
    const targetLane = owner.get(edge.to);
    const choiceSlot = edge.kind === "choice" ? choiceSlots.get(edge.from) ?? 0 : 0;
    if (edge.kind === "choice") choiceSlots.set(edge.from, choiceSlot + 1);
    const choiceOffset =
      edge.kind === "choice"
        ? (choiceSlot - ((choiceCounts.get(edge.from) ?? 1) - 1) / 2) * 18
        : 0;
    if (!sourceLane && !targetLane) {
      if (mainIndex.get(edge.to) !== (mainIndex.get(edge.from) ?? -1) + 1) {
        const contracted = contractedTargets.get(edge.from);
        if (
          edge.kind !== "choice" &&
          (contracted?.size ?? 0) > 1 &&
          contracted?.has(edge.to)
        ) continue;
        const branchConvergence =
          nodeById.get(edge.from)?.scene.flow === "branch" ||
          nodeById.get(edge.to)?.scene.flow === "branch";
        if (
          !checkpointIds.has(edge.to) &&
          !branchConvergence &&
          edge.kind !== "choice"
        ) continue;
        const slot = convergenceSlots.get(edge.from) ?? 0;
        convergenceSlots.set(edge.from, slot + 1);
        const x1 = source.x + nodeWidth + 6;
        const y1 = source.y + nodeHeight / 2;
        const x2 = target.x + nodeWidth + 6;
        const y2 = target.y + nodeHeight / 2;
        const bend = x1 + 24 + slot * 18;
        addEdge(edge, `M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2} ${y2}`, bend, (y1 + y2) / 2);
        continue;
      }
      const sx = source.x + nodeWidth / 2 + choiceOffset;
      const sy = source.y + nodeHeight;
      const tx = target.x + nodeWidth / 2 + choiceOffset;
      const ty = target.y - 6;
      addEdge(
        edge,
        `M ${sx} ${sy} C ${sx} ${sy + 30}, ${tx} ${ty - 30}, ${tx} ${ty}`,
        sx + 16,
        (sy + ty) / 2 + choiceSlot * 4,
      );
    } else if (!sourceLane && targetLane) {
      const x1 = source.x + nodeWidth + 6;
      const y1 = source.y + nodeHeight / 2 + choiceOffset;
      const x2 = target.x - 6;
      const y2 = target.y + nodeHeight / 2 + choiceOffset;
      const midX = (x1 + x2) / 2 + choiceSlot * 8;
      addEdge(edge, `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`, midX, (y1 + y2) / 2);
    } else if (sourceLane && !targetLane) {
      // Contracted dispatch paths can point at every checkpoint. They are state
      // alternatives, not visible exits from this lane. Keep only direct exits.
      if (
        edge.kind !== "choice" &&
        checkpointIds.has(edge.to) &&
        (edge.collapsedSceneIds?.length ?? 0) > 0 &&
        (contractedTargets.get(edge.from)?.size ?? 0) > 1
      ) continue;
      const x1 = source.x - 6;
      const y1 = source.y + nodeHeight / 2 + choiceOffset;
      const x2 = target.x + nodeWidth + 6;
      const y2 = target.y + nodeHeight / 2 + choiceOffset;
      const midX = (x1 + x2) / 2 + choiceSlot * 8;
      addEdge(edge, `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`, midX, (y1 + y2) / 2);
    } else if (sourceLane && targetLane && sourceLane.loopId === targetLane.loopId) {
      if (targetLane.index <= sourceLane.index) continue;
      if (targetLane.index === sourceLane.index + 1) {
        const sx = source.x + nodeWidth / 2 + choiceOffset;
        const sy = source.y + nodeHeight;
        const tx = target.x + nodeWidth / 2 + choiceOffset;
        const ty = target.y - 6;
        addEdge(
          edge,
          `M ${sx} ${sy} C ${sx} ${sy + 30}, ${tx} ${ty - 30}, ${tx} ${ty}`,
          sx + 16,
          (sy + ty) / 2 + choiceSlot * 4,
        );
      } else {
        const x1 = source.x + nodeWidth + 6 + choiceOffset;
        const y1 = source.y + nodeHeight / 2;
        const x2 = target.x + nodeWidth + 6 + choiceOffset;
        const y2 = target.y + nodeHeight / 2;
        const bend = x1 + 24 + choiceSlot * 18;
        addEdge(edge, `M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2} ${y2}`, bend, (y1 + y2) / 2);
      }
    }
  }

  for (const edge of returns) {
    const source = positions.get(edge.from);
    const target = positions.get(edge.to!);
    if (!source || !target) continue;
    const headerId = edge.to!;
    const slot = returnHeaders.indexOf(headerId);
    const x1 = source.x + nodeWidth + 6;
    const y1 = source.y + nodeHeight / 2;
    const x2 = target.x + nodeWidth + 6;
    const y2 = target.y + nodeHeight / 2;
    const bend = laneX + nodeWidth + gapX * 2 + slot * 22;
    const direction = y2 >= y1 ? 1 : -1;
    const radius = 12;
    const path =
      Math.abs(y2 - y1) < radius * 2
        ? `M ${x1} ${y1} L ${x2} ${y2}`
        : `M ${x1} ${y1} L ${bend - radius} ${y1} Q ${bend} ${y1} ${bend} ${y1 + direction * radius} L ${bend} ${y2 - direction * radius} Q ${bend} ${y2} ${bend - radius} ${y2} L ${x2} ${y2}`;
    addEdge(edge, path, bend, y2 - 12);
  }

  const drawnIds = new Set(layoutEdges.map((item) => item.edge.id));
  const suppressedContracted: FlowLayoutEdge[] = [];
  for (const edge of map.edges) {
    if (
      edge.loop ||
      !edge.to ||
      (edge.collapsedSceneIds?.length ?? 0) === 0 ||
      drawnIds.has(edge.id)
    ) {
      continue;
    }
    const source = positions.get(edge.from);
    if (!source) continue;
    const slot = contractedSlots.get(edge.from) ?? 0;
    contractedSlots.set(edge.from, slot + 1);
    suppressedContracted.push({
      edge,
      ...contractedEdgeGeometry(source, nodeWidth, slot),
    });
  }

  return {
    width,
    height,
    layers: mainNodes.length,
    nodes: layoutNodes,
    edges: layoutEdges,
    ...(suppressedContracted.length > 0 ? { contracted: suppressedContracted } : {}),
    loopLanes: placedLanes.map((lane) => ({
      loopId: lane.loop.id,
      headerId: lane.loop.headerId,
      nodeIds: lane.nodes.map((node) => node.scene.id),
      x: laneX - 14,
      y: lane.startY - 14,
      width: nodeWidth + 28,
      height: lane.endY - lane.startY + 28,
    })),
  };
}

export function layoutAuthoringFlow(
  map: ProjectFlowMap,
  loops: readonly FlowLoop[] = analyzeFlowLoops(map).loops,
): FlowLayout {
  if (loops.length === 0) return layoutProjectFlow(map);
  return layoutNarrativeTimeline(map, loops, { gapY: 40, gapX: 48 });
}
