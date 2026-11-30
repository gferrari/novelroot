import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, MapPin } from "lucide-react";
import type { EntityEditor } from "../hooks/useEntity";
import { useI18n } from "../i18n/useI18n";
import {
  readSceneContextExpanded,
  sceneContextItems,
  sceneContextStorageKey,
  writeSceneContextExpanded,
} from "../lib/sceneContext";
import { listEntities } from "../lib/schema/entity";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";

type SceneContextStripProps = {
  workspace: string;
  scenePath: string;
  scene: EntityEditor;
};

export function SceneContextStrip({ workspace, scenePath, scene }: SceneContextStripProps) {
  const { t } = useI18n();
  const { location: locationSchema } = useWorkspaceSchemas();
  const storageKey = sceneContextStorageKey(scenePath);
  const [expanded, setExpanded] = useState(() =>
    readSceneContextExpanded(localStorage, storageKey),
  );
  const [locationLabels, setLocationLabels] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    let cancelled = false;
    void listEntities(`${workspace}/locations`, locationSchema)
      .then((locations) => {
        if (cancelled) return;
        setLocationLabels(
          Object.fromEntries(locations.map((location) => [location.id, location.title])),
        );
      })
      .catch(() => {
        // The scene still shows its stored location id if the catalogue is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [locationSchema, scene.values.location, workspace]);

  const items = sceneContextItems(scene.values, locationLabels);
  const summary = String(scene.values.summary || "").trim();
  const labelFor = (key: (typeof items)[number]["key"]) => {
    if (key === "location") return t.editor.contextLocation;
    if (key === "locationDetail") return t.editor.contextDetail;
    return t.editor.contextTime;
  };

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    writeSceneContextExpanded(localStorage, storageKey, next);
  };

  return (
    <section className={`scene-context${expanded ? " scene-context--open" : ""}`}>
      <button
        type="button"
        className="scene-context__toggle"
        aria-expanded={expanded}
        aria-controls="scene-context-body"
        onClick={toggle}
      >
        <MapPin size={14} />
        <span className="scene-context__title">{t.editor.contextTitle}</span>
        <span className="scene-context__preview">
          {items.map((item) => item.value).filter(Boolean).join(" · ") ||
            (summary ? summary.replace(/\s+/g, " ").slice(0, 90) : t.editor.contextEmpty)}
        </span>
        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {expanded && (
        <div className="scene-context__body" id="scene-context-body">
          {scene.loading ? (
            <div className="scene-context__loading">{t.editor.contextLoading}</div>
          ) : (
            <>
              <dl className="scene-context__meta">
                {items.map((item) => (
                  <div key={item.key}>
                    <dt>{labelFor(item.key)}</dt>
                    <dd>{item.value || "—"}</dd>
                  </div>
                ))}
              </dl>
              <div className="scene-context__summary">
                <span className="scene-context__label">{t.editor.contextSummary}</span>
                <p>{summary || t.editor.contextNoSummary}</p>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
