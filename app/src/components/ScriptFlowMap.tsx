import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Expand, GitBranch, Maximize2, Minus, Plus, Shrink } from "lucide-react";
import { buildProjectFlow, compactProjectFlow } from "../../../core/src/scriptFlow.ts";
import { analyzeFlowLoops } from "../../../core/src/flowLoops.ts";
import { useI18n } from "../i18n/useI18n";
import type { SceneFlow, ScriptMapScene, ScriptMapScript, ScriptMapSet } from "../lib/scriptMap";
import { layoutAuthoringFlow } from "../lib/scriptFlowLayout";

type ScriptFlowMapProps = {
  scenes: readonly ScriptMapScene[];
  scripts: readonly ScriptMapScript[];
  selectedSceneId: string | null;
  onOpenScript: (sceneId: string) => void;
};

function nodeClassNames(
  reachable: boolean,
  isStart: boolean,
  isCurrent: boolean,
  isTerminal: boolean,
  hasMissing: boolean,
  hasScript: boolean,
  hasDecision: boolean,
  flow: SceneFlow,
  checkpoint: boolean,
): string {
  return [
    "flow-node",
    reachable ? "" : "flow-node--unreachable",
    isStart ? "flow-node--start" : "",
    isCurrent ? "flow-node--current" : "",
    isTerminal ? "flow-node--terminal" : "",
    hasMissing ? "flow-node--missing" : "",
    hasScript ? "" : "flow-node--disabled",
    hasDecision ? "flow-node--decision" : "",
    flow !== "story" ? `flow-node--${flow}` : "",
    checkpoint ? "flow-node--checkpoint" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function setKey(set: ScriptMapSet): string {
  return `${set.variable}\u0000${set.operator}\u0000${set.value}`;
}

function formatSet(set: ScriptMapSet): string {
  const operator = set.operator === "increment" ? "+" : set.operator === "decrement" ? "-" : "=";
  return `${set.variable} ${operator} ${set.value}`;
}

function edgeGuards(edge: {
  condition?: string;
  unless?: string;
  guards?: string[];
}): string[] {
  return [
    ...new Set([
      ...(edge.guards ?? []),
      ...(edge.condition ? [`if ${edge.condition}`] : []),
      ...(edge.unless ? [`unless ${edge.unless}`] : []),
    ]),
  ];
}

export function ScriptFlowMap({
  scenes,
  scripts,
  selectedSceneId,
  onOpenScript,
}: ScriptFlowMapProps) {
  const { t, locale } = useI18n();
  const chapterLabel = (chapter: string) =>
    chapter === "sin" ? t.map.noChapter : `${t.map.chapter} ${chapter}`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);

  const flow = useMemo(() => buildProjectFlow(scenes, scripts), [scenes, scripts]);
  const loopAnalysis = useMemo(() => analyzeFlowLoops(flow), [flow]);
  const visibleFlow = useMemo(
    () => compactProjectFlow(flow, (scene) => scene.flow === "system"),
    [flow],
  );
  const layout = useMemo(
    () => layoutAuthoringFlow(visibleFlow, loopAnalysis.loops),
    [visibleFlow, loopAnalysis.loops],
  );
  const loopCounts = useMemo(() => {
    const analysis = analyzeFlowLoops(visibleFlow);
    const counts = new Map<string, number>();
    const targets = new Map<string, Set<string>>();
    const checkpoints = new Map<string, number>();
    const counted = new Set<string>();
    for (const edge of visibleFlow.edges) {
      if (!edge.loop || !edge.to) continue;
      const loopId = analysis.edgeLoops.get(edge.id) ?? `loop:${edge.to}`;
      const countKey = `${edge.from}\u0000${loopId}`;
      if (!counted.has(countKey)) {
        counted.add(countKey);
        counts.set(edge.from, (counts.get(edge.from) ?? 0) + 1);
      }
      const list = targets.get(edge.from) ?? new Set<string>();
      list.add(edge.targetTitle ?? edge.to);
      targets.set(edge.from, list);
    }
    for (const loop of analysis.loops) {
      checkpoints.set(loop.headerId, (checkpoints.get(loop.headerId) ?? 0) + 1);
    }
    return { counts, targets, checkpoints };
  }, [visibleFlow]);
  const loopLabelIds = useMemo(() => {
    const seen = new Set<string>();
    const ids = new Set<string>();
    for (const { edge } of layout.edges) {
      if (!edge.loop || !edge.to || seen.has(edge.to)) continue;
      seen.add(edge.to);
      ids.add(edge.id);
    }
    return ids;
  }, [layout]);
  const scriptByScene = useMemo(
    () => new Map(scripts.map((script) => [script.sceneId, script])),
    [scripts],
  );
  const sceneById = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene])),
    [scenes],
  );
  const legend = useMemo(
    () => ({
      choice: visibleFlow.edges.some((edge) => edge.kind === "choice"),
      sequence: visibleFlow.edges.some((edge) => edge.kind === "sequence"),
      jump: visibleFlow.edges.some((edge) => edge.kind === "jump"),
      loop: visibleFlow.edges.some((edge) => edge.loop),
      terminal: visibleFlow.nodes.some((node) => node.isTerminal),
      missing: visibleFlow.diagnostics.missingTargets > 0,
    }),
    [visibleFlow],
  );
  const chapterMarkers = useMemo(() => {
    const chapters = new Map<string, { chapter: string; count: number; y: number }>();
    for (const { node, y } of layout.nodes) {
      const chapter = node.scene.chapter?.trim() || "sin";
      const current = chapters.get(chapter);
      if (current) {
        current.count += 1;
        current.y = Math.min(current.y, y);
      } else {
        chapters.set(chapter, { chapter, count: 1, y });
      }
    }
    return [...chapters.values()].sort(
      (a, b) => a.y - b.y || a.chapter.localeCompare(b.chapter, locale, { numeric: true }),
    );
  }, [layout, locale]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || layout.width === 0) return;
    const available = container.clientWidth - 24;
    setZoom(Math.min(1, Math.max(0.55, available / layout.width)));
  }, [fullscreen, layout.width]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  useEffect(() => {
    if (!selectedSceneId) return;
    const target = scrollRef.current?.querySelector<HTMLElement>(
      `[data-scene-id="${selectedSceneId}"]`,
    );
    target?.scrollIntoView({ block: "center", inline: "center" });
  }, [layout, selectedSceneId]);

  const changeZoom = (next: number) => {
    setZoom(Math.min(1.3, Math.max(0.45, next)));
  };

  const fit = () => {
    const container = scrollRef.current;
    if (!container || layout.width === 0) return;
    const ratio = Math.min(
      (container.clientWidth - 24) / layout.width,
      (container.clientHeight - 24) / layout.height,
      1,
    );
    setZoom(Math.min(1, Math.max(0.35, ratio)));
  };

  const content = (
    <div
      className={`flow-map${fullscreen ? " flow-map--fullscreen" : ""}`}
      role={fullscreen ? "dialog" : undefined}
      aria-modal={fullscreen ? true : undefined}
      aria-label={fullscreen ? t.map.flowTitle : undefined}
    >
      <div className="flow-map__bar">
        <div className="flow-map__summary">
          <strong>{t.map.flowTitle}</strong>
          <span>
            {t.map.flowSummary(
              visibleFlow.diagnostics.scenes,
              visibleFlow.diagnostics.decisions,
              visibleFlow.diagnostics.missingTargets,
            )}
          </span>
          {visibleFlow.diagnostics.unreachable > 0 && (
            <span className="flow-map__alert">
              {t.map.flowUnreachableCount(visibleFlow.diagnostics.unreachable)}
            </span>
          )}
        </div>

        <div className="flow-map__legend" aria-label={t.map.flowLegend}>
          {legend.choice && (
            <span className="flow-legend">
              <i className="flow-legend__line flow-legend__line--choice" />
              {t.map.flowDecision}
            </span>
          )}
          {legend.sequence && (
            <span className="flow-legend">
              <i className="flow-legend__line flow-legend__line--sequence" />
              {t.map.flowSequence}
            </span>
          )}
          {legend.jump && (
            <span className="flow-legend">
              <i className="flow-legend__line flow-legend__line--jump" />
              {t.map.flowJump}
            </span>
          )}
          {legend.loop && (
            <span className="flow-legend">
              <i className="flow-legend__line flow-legend__line--loop" />
              {t.map.flowLoop}
            </span>
          )}
          {legend.terminal && (
            <span className="flow-legend">
              <i className="flow-legend__dot flow-legend__dot--end" />
              {t.map.flowTerminal}
            </span>
          )}
          {legend.missing && (
            <span className="flow-legend">
              <i className="flow-legend__dot flow-legend__dot--danger" />
              {t.map.flowMissing}
            </span>
          )}
        </div>

        <div className="flow-map__zoom">
          <button
            type="button"
            className="icon-btn"
            title={t.map.flowZoomOut}
            aria-label={t.map.flowZoomOut}
            onClick={() => changeZoom(zoom - 0.1)}
          >
            <Minus size={14} />
          </button>
          <span className="flow-map__zoom-value">{Math.round(zoom * 100)} %</span>
          <button
            type="button"
            className="icon-btn"
            title={t.map.flowZoomIn}
            aria-label={t.map.flowZoomIn}
            onClick={() => changeZoom(zoom + 0.1)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t.map.flowFit}
            aria-label={t.map.flowFit}
            onClick={fit}
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={fullscreen ? t.map.flowExitFullscreen : t.map.flowFullscreen}
            aria-label={fullscreen ? t.map.flowExitFullscreen : t.map.flowFullscreen}
            onClick={() => setFullscreen((value) => !value)}
          >
            {fullscreen ? <Shrink size={14} /> : <Expand size={14} />}
          </button>
        </div>
      </div>

      <div className="flow-map__scroll" ref={scrollRef}>
        <div
          className={`flow-map__canvas${layout.nodes.length === 0 ? " flow-map__canvas--empty" : ""}`}
          style={{ width: layout.width * zoom, height: layout.height * zoom }}
        >
          <div
            className="flow-map__scene"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${zoom})`,
            }}
          >
            {layout.loopLanes?.map((lane) => (
              <div
                key={lane.loopId}
                className="flow-map__loop-lane"
                style={{ left: lane.x, top: lane.y, width: lane.width, height: lane.height }}
              >
                <span>
                  {t.map.flowLoop} · {sceneById.get(lane.headerId)?.title ?? lane.headerId}
                </span>
              </div>
            ))}

            <svg
              className="flow-map__edges"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              <defs>
                <marker id="flow-arrow-choice" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path className="flow-arrow flow-arrow--choice" d="M 0 0 L 8 4 L 0 8 z" />
                </marker>
                <marker id="flow-arrow-sequence" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path className="flow-arrow flow-arrow--sequence" d="M 0 0 L 8 4 L 0 8 z" />
                </marker>
                <marker id="flow-arrow-jump" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path className="flow-arrow flow-arrow--jump" d="M 0 0 L 8 4 L 0 8 z" />
                </marker>
                <marker id="flow-arrow-loop" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path className="flow-arrow flow-arrow--loop" d="M 0 0 L 8 4 L 0 8 z" />
                </marker>
                <marker id="flow-arrow-contracted" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path className="flow-arrow flow-arrow--contracted" d="M 0 0 L 8 4 L 0 8 z" />
                </marker>
              </defs>
              {layout.edges.map(({ edge, path }) => {
                const contracted =
                  !edge.loop && (edge.collapsedSceneIds?.length ?? 0) > 0;
                const edgeClass = edge.loop ? "loop" : contracted ? "contracted" : edge.kind;
                return (
                  <path
                    key={edge.id}
                    d={path}
                    className={`flow-edge flow-edge--${edgeClass}`}
                    markerEnd={`url(#flow-arrow-${edgeClass})`}
                  />
                );
              })}
              {layout.contracted?.map(({ edge, path }) => (
                <path
                  key={`contracted:${edge.id}`}
                  d={path}
                  className="flow-edge flow-edge--contracted"
                  markerEnd="url(#flow-arrow-contracted)"
                />
              ))}
            </svg>

            {chapterMarkers.map((marker) => (
              <div
                key={`chapter:${marker.chapter}`}
                className="flow-map__chapter-divider"
                style={{ top: Math.max(8, marker.y - 34) }}
              >
                <span>{chapterLabel(marker.chapter)}</span>
                <small>{t.map.flowChapterCount(marker.count)}</small>
              </div>
            ))}

            {layout.nodes.map(({ node, x, y, width, height }) => {
              const chapter = node.scene.chapter?.trim() || "sin";
              const route = node.scene.route?.trim();
              const meta = [node.scene.location, node.scene.time]
                .filter((value): value is string => Boolean(value?.trim()))
                .join(" · ");
              const decision = node.choices[0]?.text;
              const optionEdges = node.choices.flatMap((choice, decisionIndex) =>
                choice.options.flatMap((_option, optionIndex) => {
                  const edge = node.outgoing.find(
                    (candidate) =>
                      candidate.kind === "choice" &&
                      candidate.decisionIndex === decisionIndex &&
                      candidate.optionIndex === optionIndex,
                  );
                  return edge ? [edge] : [];
                }),
              );
              const jumpEdge = node.outgoing.find((edge) => edge.kind === "jump");
              const sequenceEdge = node.outgoing.find((edge) => edge.kind === "sequence");
              const extraOptions = Math.max(0, optionEdges.length - 2);
              const loopCount = loopCounts.counts.get(node.scene.id) ?? 0;
              const checkpointCount = loopCounts.checkpoints.get(node.scene.id) ?? 0;
              const nodeEffects = scriptByScene.get(node.scene.id)?.sets ?? [];
              const contractedRoutes = [
                ...new Set(
                  visibleFlow.edges
                    .filter(
                      (edge) =>
                        edge.from === node.scene.id &&
                        !edge.loop &&
                        (edge.collapsedSceneIds?.length ?? 0) > 0,
                    )
                    .map((edge) => edge.targetTitle ?? edge.to ?? t.map.noTarget),
                ),
              ];
              const hasStateVariant =
                nodeEffects.length > 0 ||
                node.outgoing.some(
                  (edge) =>
                    Boolean(edge.condition || edge.unless) ||
                    (edge.guards?.length ?? 0) > 0 ||
                    (edge.reads?.length ?? 0) > 0 ||
                    (edge.sets?.length ?? 0) > 0,
                );
              const className = nodeClassNames(
                node.reachable,
                node.isStart,
                node.scene.id === selectedSceneId,
                node.isTerminal,
                node.missingTargets > 0,
                node.scene.hasScript !== false,
                Boolean(decision),
                node.scene.flow ?? "story",
                Boolean(node.scene.checkpoint),
              );

              return (
                <button
                  key={node.scene.id}
                  type="button"
                  data-scene-id={node.scene.id}
                  className={className}
                  style={{ left: x, top: y, width, height }}
                  disabled={node.scene.hasScript === false}
                  title={`${node.scene.title}${
                    node.missingTargets > 0 ? ` · ${t.map.flowMissing}` : ""
                  }`}
                  onClick={() => onOpenScript(node.scene.id)}
                >
                  <span className="flow-node__top">
                    <span className="flow-node__chapter">{chapterLabel(chapter)}</span>
                    <span className="flow-node__badges">
                      {node.scene.flow && node.scene.flow !== "story" && (
                        <span className={`flow-node__route flow-node__route--${node.scene.flow}`}>
                          {node.scene.flow === "branch" ? t.map.flowBranch : t.map.flowSystem}
                        </span>
                      )}
                      {hasStateVariant && (
                        <span
                          className="flow-node__route flow-node__route--state"
                          title={t.map.stateVariant}
                        >
                          {t.map.stateVariantShort}
                        </span>
                      )}
                      {node.scene.checkpoint && (
                        <span
                          className="flow-node__route flow-node__route--checkpoint"
                          title={t.map.checkpointBadge}
                        >
                          ↩
                        </span>
                      )}
                      {node.scene.cluster && (
                        <span className="flow-node__route" title={t.map.clusterBadge}>
                          {node.scene.cluster}
                        </span>
                      )}
                      {node.isStart && (
                        <span className="flow-node__badge">{t.map.start}</span>
                      )}
                      {route && route !== "Principal" && (
                        <span className="flow-node__route">{route}</span>
                      )}
                      {node.isTerminal && (
                        <span className="flow-node__badge flow-node__badge--end">
                          {t.map.flowTerminal}
                        </span>
                      )}
                      {!node.reachable && (
                        <span className="flow-node__badge flow-node__badge--danger">
                          {t.map.flowUnreachable}
                        </span>
                      )}
                      {node.missingTargets > 0 && (
                        <span className="flow-node__badge flow-node__badge--danger">
                          {t.map.flowMissing}
                        </span>
                      )}
                    </span>
                  </span>
                  <strong>{node.scene.title}</strong>
                  {meta && <small>{meta}</small>}
                  {decision ? (
                    <>
                      <span className="flow-node__decision">
                        <GitBranch size={11} />
                        <span>{decision}</span>
                        {node.choices.length > 1 && (
                          <em>{t.map.choiceCount(node.choices.length)}</em>
                        )}
                      </span>
                      <span className="flow-node__options">
                        {optionEdges.slice(0, 2).map((edge) => (
                          <span
                            className={`flow-node__option${
                              edge.missing ? " flow-node__option--missing" : ""
                            }`}
                            key={edge.id}
                            title={`${edge.label ?? ""}${
                              edge.condition
                                ? ` · if ${edge.condition}`
                                : edge.unless
                                  ? ` · unless ${edge.unless}`
                                  : ""
                            }${
                              edge.to ? ` → ${edge.targetTitle ?? edge.to}` : t.map.noTarget
                            }`}
                          >
                            <b>{(edge.order ?? edge.optionIndex ?? 0) + 1}</b>
                            <span>{edge.label}</span>
                            {(edge.condition || edge.unless) && (
                              <em className="flow-node__condition">
                                {edge.condition
                                  ? `if ${edge.condition}`
                                  : `unless ${edge.unless}`}
                              </em>
                            )}
                          </span>
                        ))}
                        {extraOptions > 0 && (
                          <span className="flow-node__option flow-node__option--more">
                            {t.map.moreOptions(extraOptions)}
                          </span>
                        )}
                      </span>
                    </>
                  ) : (
                    <span
                      className="flow-node__quiet"
                      title={contractedRoutes.length > 1 ? contractedRoutes.join(" · ") : undefined}
                    >
                      {loopCount > 0
                        ? t.map.flowReturnToCheckpoint
                        : contractedRoutes.length > 1
                          ? t.map.flowMultipleRoutes(contractedRoutes.length)
                          : jumpEdge?.to
                            ? t.map.flowJumpsTo(jumpEdge.targetTitle ?? jumpEdge.to)
                            : sequenceEdge?.targetTitle
                              ? t.map.flowContinues(sequenceEdge.targetTitle)
                              : t.map.flowEnd}
                    </span>
                  )}
                  {nodeEffects.length > 0 && (
                    <span className="flow-node__effects">
                      {nodeEffects.slice(0, 2).map((set, index) => (
                        <em key={`${setKey(set)}:${index}`} title={formatSet(set)}>
                          {formatSet(set)}
                        </em>
                      ))}
                    </span>
                  )}
                  {(loopCount > 0 || checkpointCount > 0) && (
                    <span className="flow-node__state">
                      {loopCount > 0 && <em title={t.map.flowLoopState(loopCount)}>↺ {loopCount}</em>}
                      {checkpointCount > 0 && (
                        <em>{t.map.flowCheckpointState(checkpointCount)}</em>
                      )}
                    </span>
                  )}
                  {node.scene.hasScript === false && (
                    <span className="flow-node__badge flow-node__badge--danger">
                      {t.map.noScript}
                    </span>
                  )}
                </button>
              );
            })}

            {[...layout.edges, ...(layout.contracted ?? [])].map(({ edge, labelX, labelY }) => {
              if (!edge.loop && (edge.collapsedSceneIds?.length ?? 0) > 0) {
                const guards = edgeGuards(edge);
                const effects = edge.sets ?? [];
                const target = edge.targetTitle ?? edge.to ?? t.map.noTarget;
                const prefix =
                  edge.kind === "choice"
                    ? `${(edge.order ?? edge.optionIndex ?? 0) + 1}. `
                    : "";
                return (
                  <span
                    key={`contracted:${edge.id}`}
                    className="flow-map__contracted"
                    style={{ left: labelX, top: labelY }}
                    title={[
                      `${prefix}${target}`,
                      ...guards,
                      ...effects.map(formatSet),
                    ].join(" · ")}
                  >
                    <b>
                      {prefix}→ {target}
                    </b>
                    {guards.length > 0 && <em>{guards.join(" · ")}</em>}
                    {effects.length > 0 && (
                      <em>{effects.map(formatSet).join(" · ")}</em>
                    )}
                  </span>
                );
              }
              if (edge.loop) {
                if (!loopLabelIds.has(edge.id)) return null;
                return (
                  <span
                    key={`loop:${edge.id}`}
                    className="flow-map__loop-count"
                    style={{ left: labelX, top: labelY }}
                    title={t.map.flowLoopCountTitle(
                      loopCounts.counts.get(edge.from) ?? 1,
                      edge.from,
                      [...(loopCounts.targets.get(edge.from) ?? [])].join(", "),
                    )}
                  >
                    ↺
                  </span>
                );
              }
              if (edge.kind === "choice" && edge.optionIndex !== undefined) {
                return (
                  <span
                    key={`label:${edge.id}`}
                    className="flow-map__edge-index"
                    style={{ left: labelX, top: labelY }}
                    title={`${(edge.order ?? edge.optionIndex) + 1} · ${edge.label ?? ""}`}
                  >
                    {(edge.order ?? edge.optionIndex ?? 0) + 1}
                  </span>
                );
              }
              return null;
            })}

            {layout.nodes.length === 0 && (
              <div className="flow-map__empty">
                <GitBranch size={22} />
                <strong>{t.map.noScenes}</strong>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return fullscreen ? createPortal(content, document.body) : content;
}
