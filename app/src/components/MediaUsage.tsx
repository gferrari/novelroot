import { useMemo } from "react";
import { MapPin } from "lucide-react";
import { useMatrixData } from "../hooks/useMatrixData";
import { useI18n } from "../i18n/useI18n";

type MediaUsageProps = {
  workspace: string;
  assetId: string;
  kind: string;
  onOpenPath?: (path: string) => void;
};

/**
 * Read-only "used in" panel for background and audio assets. It reads scene
 * sheets and script stage tags; it never edits Media or the scripts.
 */
export function MediaUsage({ workspace, assetId, kind, onOpenPath }: MediaUsageProps) {
  const { t } = useI18n();
  const isBackground = kind === "background" || kind === "cg";
  const isAudio = kind === "audio";
  const supported = isBackground || isAudio;
  const { data, loading, error } = useMatrixData(workspace, supported);

  const rows = useMemo(() => {
    if (!data || !supported) return [];
    const byScene = new Map<string, {
      sceneId: string;
      chapter: string;
      title: string;
      count: number;
    }>();
    const add = (sceneId: string, count: number) => {
      const scene = data.index.scenes.find((entry) => entry.id === sceneId);
      const current = byScene.get(sceneId) ?? {
        sceneId,
        chapter: scene?.chapter ?? "",
        title: scene?.title ?? sceneId,
        count: 0,
      };
      current.count += count;
      byScene.set(sceneId, current);
    };
    if (isBackground) {
      for (const scene of data.index.scenes) {
        if (scene.background === assetId) add(scene.id, 1);
      }
      for (const stage of data.index.backgrounds) {
        if (stage.value === assetId) add(stage.sceneId, 1);
      }
    } else {
      for (const stage of data.index.sounds) {
        if (stage.value === assetId) add(stage.sceneId, 1);
      }
    }
    return [...byScene.values()];
  }, [assetId, data, isBackground, supported]);

  if (!supported) return null;

  return (
    <section className="media-usage">
      <h3>{t.media.usageTitle}</h3>
      {loading && !data ? (
        <p className="split__hint">{t.matrices.loading}</p>
      ) : error && !data ? (
        <p className="split__hint">{error}</p>
      ) : rows.length === 0 ? (
        <p className="split__hint">{t.media.usageEmpty}</p>
      ) : (
        <ul className="media-usage__list">
          {rows.map((row) => (
            <li key={row.sceneId}>
              <button
                type="button"
                className="media-usage__row"
                disabled={!onOpenPath}
                onClick={() => onOpenPath?.(`${workspace}/script/${row.sceneId}.md`)}
              >
                <MapPin size={12} />
                <span>{row.chapter ? t.list.chapterShort(row.chapter) : row.sceneId}</span>
                <span className="media-usage__title">{row.title}</span>
                <span>{row.count}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
