import { useMemo } from "react";
import { MapPin } from "lucide-react";
import { useMatrixData } from "../hooks/useMatrixData";
import { useI18n } from "../i18n/useI18n";

type CharacterAppearancesProps = {
  workspace: string;
  characterId: string;
  onOpenScript: (path: string) => void;
};

/**
 * Read-only list of scenes where the character speaks, derived from the same
 * Markdown matrices as the MCP. Nothing is written back to the workspace.
 */
export function CharacterAppearances({
  workspace,
  characterId,
  onOpenScript,
}: CharacterAppearancesProps) {
  const { t } = useI18n();
  const { data, loading, error } = useMatrixData(workspace, true);

  const rows = useMemo(() => {
    if (!data) return [];
    const byScene = new Map<string, {
      sceneId: string;
      chapter: string;
      title: string;
      count: number;
      pendingNotes: number;
    }>();
    for (const row of data.index.dialogue) {
      if (!row.characterIds.includes(characterId)) continue;
      const scene = data.index.scenes.find((entry) => entry.id === row.sceneId);
      const current = byScene.get(row.sceneId) ?? {
        sceneId: row.sceneId,
        chapter: row.chapter,
        title: scene?.title ?? row.sceneId,
        count: 0,
        pendingNotes: 0,
      };
      current.count += 1;
      if (row.notes.some((note) => note.status !== "done")) current.pendingNotes += 1;
      byScene.set(row.sceneId, current);
    }
    return [...byScene.values()];
  }, [characterId, data]);

  return (
    <section className="entity-read__section character-appearances">
      <div className="entity-read__section-head">
        <h3>{t.cast.appearances}</h3>
        {rows.length > 0 && <span className="form-section__badge">{rows.length}</span>}
      </div>
      {loading && !data ? (
        <p className="split__hint">{t.matrices.loading}</p>
      ) : error && !data ? (
        <p className="split__hint">{error}</p>
      ) : rows.length === 0 ? (
        <p className="split__hint">{t.cast.appearancesEmpty}</p>
      ) : (
        <ul className="character-appearances__list">
          {rows.map((row) => (
            <li key={row.sceneId}>
              <button
                type="button"
                className="character-appearances__row"
                onClick={() => onOpenScript(`${workspace}/script/${row.sceneId}.md`)}
              >
                <MapPin size={12} />
                <span className="character-appearances__chapter">
                  {row.chapter ? t.list.chapterShort(row.chapter) : row.sceneId}
                </span>
                <span className="character-appearances__title">{row.title}</span>
                <span className="character-appearances__count">{row.count}</span>
                {row.pendingNotes > 0 && (
                  <span className="matrix-note matrix-note--pending">
                    {t.matrices.noteStatus.pending} {row.pendingNotes}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
