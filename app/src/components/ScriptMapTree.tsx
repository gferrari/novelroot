import { GitBranch } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import type { SceneMap, SceneMapOption } from "../lib/scriptMap";

type ScriptMapTreeProps = {
  map: SceneMap | null;
  variant: "compact" | "full";
  onOpenScript?: (sceneId: string) => void;
  onOpenFull?: () => void;
};

function targetLabel(option: SceneMapOption, missing: string, noTarget: string): string {
  if (!option.target) return noTarget;
  if (!option.targetTitle) return `${option.target} · ${missing}`;
  return `${option.target} · ${option.targetTitle}`;
}

export function ScriptMapTree({
  map,
  variant,
  onOpenScript,
  onOpenFull,
}: ScriptMapTreeProps) {
  const { t } = useI18n();

  if (!map) {
    return <div className="scene-map-tree scene-map-tree--empty">{t.map.noScenes}</div>;
  }

  const decisions = variant === "compact" ? map.decisions.slice(0, 1) : map.decisions;
  const hiddenOptions =
    variant === "compact"
      ? map.decisions.reduce(
          (total, decision, index) =>
            total + (index === 0 ? Math.max(0, decision.options.length - 2) : decision.options.length),
          0,
        )
      : 0;

  return (
    <div className={`scene-map-tree scene-map-tree--${variant}`}>
      <div className="scene-map-node">
        <span>
          {t.map.start} · {map.scene.id}
        </span>
        <strong>{map.scene.title}</strong>
        <small>
          {[
            map.scene.chapter
              ? `${t.map.chapter} ${map.scene.chapter}`
              : t.map.noChapter,
            map.scene.route && map.scene.route !== "Principal"
              ? map.scene.route
              : t.map.defaultRoute,
            map.scene.time,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>

      {decisions.map((decision, decisionIndex) => {
        const options =
          variant === "compact" ? decision.options.slice(0, 2) : decision.options;
        return (
          <div className="scene-map-decision-group" key={decisionIndex}>
            <div className="scene-map-trunk" />
            <div className="scene-map-decision">
              <GitBranch size={16} />
              <div>
                <span>{t.map.decisionNumber(decisionIndex + 1)}</span>
                <strong>{decision.prompt}</strong>
              </div>
            </div>
            {options.length > 0 ? (
              <div className="scene-map-targets">
                {options.map((option, optionIndex) => {
                  const hasTarget = Boolean(option.target && option.targetHasScript);
                  const content = (
                    <>
                      <span className="scene-map-target__route">
                        {option.target
                          ? option.targetRoute || t.map.noRoute
                          : t.map.noTarget}
                      </span>
                      <strong>{targetLabel(option, t.map.missingTarget, t.map.noTarget)}</strong>
                      <small>{option.text}</small>
                      {option.flag && <em>{t.editor.blocks.flag}: {option.flag}</em>}
                    </>
                  );
                  if (!hasTarget || !onOpenScript) {
                    return (
                      <div
                        className={`scene-map-target${hasTarget ? "" : " scene-map-target--missing"}`}
                        key={optionIndex}
                        title={option.target ? t.map.noScript : t.map.noTarget}
                      >
                        {content}
                      </div>
                    );
                  }
                  return (
                    <button
                      type="button"
                      className="scene-map-target"
                      key={optionIndex}
                      onClick={() => onOpenScript(option.target!)}
                      title={t.map.openScript}
                    >
                      {content}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="scene-map-empty">{t.editor.blocks.noOptions}</div>
            )}
            {variant === "compact" && decisionIndex === 0 && hiddenOptions > 0 && (
              <button type="button" className="scene-map-more" onClick={onOpenFull}>
                {t.map.moreBranches(hiddenOptions)}
              </button>
            )}
            {variant === "compact" && map.decisions.length > 1 && (
              <button type="button" className="scene-map-more scene-map-more--quiet" onClick={onOpenFull}>
                {t.map.openFull}
              </button>
            )}
          </div>
        );
      })}

      {map.decisions.length === 0 && (
        <div className="scene-map-empty">{t.map.noDecisions}</div>
      )}
      {variant === "compact" && onOpenFull && map.decisions.length === 0 && (
        <button type="button" className="scene-map-more" onClick={onOpenFull}>
          {t.map.openFull}
        </button>
      )}
    </div>
  );
}
