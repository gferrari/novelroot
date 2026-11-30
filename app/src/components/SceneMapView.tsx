import { useMemo } from "react";
import { GitBranch, ListTree } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import {
  buildSceneMap,
  type ScriptMapScene,
  type ScriptMapScript,
} from "../lib/scriptMap";
import { EmptyState } from "./EmptyState";
import { ScriptMapTree } from "./ScriptMapTree";

type SceneMapViewProps = {
  scenes: ScriptMapScene[];
  scripts: ScriptMapScript[];
  loading: boolean;
  error: string | null;
  selectedSceneId: string | null;
  onSelectScene: (sceneId: string) => void;
  onOpenScript: (sceneId: string) => void;
  onOpenFlow?: () => void;
  showSceneSelector?: boolean;
};

export function SceneMapView({
  scenes,
  scripts,
  loading,
  error,
  selectedSceneId,
  onSelectScene,
  onOpenScript,
  onOpenFlow,
  showSceneSelector = true,
}: SceneMapViewProps) {
  const { t } = useI18n();
  const scene = scenes.find((candidate) => candidate.id === selectedSceneId) ?? scenes[0] ?? null;
  const map = useMemo(() => {
    if (!scene) return null;
    const choices = scripts.find((script) => script.sceneId === scene.id)?.choices ?? [];
    return buildSceneMap(scene, choices, scenes);
  }, [scene, scenes, scripts]);

  if (loading) {
    return <div className="split__hint">{t.list.loading}</div>;
  }
  if (error) {
    return <EmptyState icon={ListTree} title={t.list.errorTitle} body={error} />;
  }
  if (scenes.length === 0) {
    return <EmptyState icon={ListTree} title={t.map.noScenes} body={t.map.sceneSubtitle} />;
  }

  return (
    <div className="scene-map-view">
      <div className="scene-map-view__bar">
        {showSceneSelector && scene && (
          <label className="scene-map-view__select">
            <span>{t.map.selectScene}</span>
            <select
              value={scene.id}
              onChange={(event) => onSelectScene(event.target.value)}
            >
              {scenes.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.id} · {candidate.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {onOpenFlow && (
          <button type="button" className="btn btn--ghost scene-map-view__flow" onClick={onOpenFlow}>
            <GitBranch size={13} />
            {t.scriptList.viewFullFlow}
          </button>
        )}
      </div>

      <div className="large-tree">
        <ScriptMapTree
          map={map}
          variant="full"
          onOpenScript={onOpenScript}
        />
      </div>
    </div>
  );
}
