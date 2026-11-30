import { ArrowLeft, ListTree } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ScriptFlowMap } from "../components/ScriptFlowMap";
import { useScriptMapData } from "../hooks/useScriptMapData";
import { useI18n } from "../i18n/useI18n";

type ScriptFlowViewProps = {
  workspace: string;
  onBack: () => void;
  onOpenScript: (sceneId: string) => void;
};

export function ScriptFlowView({ workspace, onBack, onOpenScript }: ScriptFlowViewProps) {
  const { t } = useI18n();
  const mapData = useScriptMapData(workspace, true, true);

  return (
    <section className="script-flow-view">
      <header className="script-flow-view__head">
        <button type="button" className="btn btn--ghost" onClick={onBack}>
          <ArrowLeft />
          {t.editor.back}
        </button>
        <span className="script-flow-view__crumb">
          {t.nav.script} / {t.scriptList.map}
        </span>
      </header>

      <div className="script-flow-view__body">
        {mapData.loading ? (
          <div className="editor__loading">{t.list.loading}</div>
        ) : mapData.error ? (
          <EmptyState icon={ListTree} title={t.list.errorTitle} body={mapData.error} />
        ) : (
          <ScriptFlowMap
            scenes={mapData.scenes}
            scripts={mapData.scripts}
            selectedSceneId={null}
            onOpenScript={onOpenScript}
          />
        )}
      </div>
    </section>
  );
}
