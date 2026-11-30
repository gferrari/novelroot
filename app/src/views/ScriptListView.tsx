import { useEffect, useState } from "react";
import { ChevronRight, FileDown, FileText, GitBranch } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { documentTitle } from "../lib/frontmatter";
import { parseScript } from "../lib/scriptBlocks";
import { buildScriptList, countScriptWords, type ScriptListData } from "../lib/scriptList";
import { scriptChoicesFromBlocks } from "../lib/scriptMap";
import { listEntities } from "../lib/schema/entity";
import { SCENE_SCHEMA } from "../lib/schema/schemas";
import { listDir, readText } from "../lib/tauri";
import { useStatus } from "../state/status";

type ScriptListViewProps = {
  workspace: string;
  active: boolean;
  onOpen: (path: string) => void;
  onOpenFlow: () => void;
  onExport: () => void;
  exporting?: boolean;
  onOpenStructure: () => void;
};

export function ScriptListView({
  workspace,
  active,
  onOpen,
  onOpenFlow,
  onExport,
  exporting = false,
  onOpenStructure,
}: ScriptListViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const { resetStatus } = useStatus();
  const [data, setData] = useState<ScriptListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (active) resetStatus();
  }, [active, resetStatus]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      listEntities(`${workspace}/structure`, SCENE_SCHEMA),
      listDir(`${workspace}/script`).catch(() => []),
    ])
      .then(async ([scenes, entries]) => {
        const files = entries.filter(
          (entry) => !entry.isDir && entry.name.endsWith(".md"),
        );
        const scripts = await Promise.all(
          files.map(async (entry) => {
            const id = entry.name.replace(/\.md$/i, "");
            try {
              const doc = await readText(entry.path);
              const blocks = parseScript(doc.content).blocks;
              return {
                id,
                path: entry.path,
                title: documentTitle(doc.content, id),
                mtimeMs: doc.mtimeMs,
                decisions: scriptChoicesFromBlocks(blocks).length,
                words: countScriptWords(doc.content),
              };
            } catch {
              return {
                id,
                path: entry.path,
                title: id,
                mtimeMs: entry.mtimeMs,
                decisions: 0,
                words: 0,
              };
            }
          }),
        );

        const next = buildScriptList(
          scenes.map((scene) => ({
            id: scene.id,
            title: scene.title,
            chapter: String(scene.values.chapter ?? ""),
          })),
          scripts,
          locale,
        );
        if (!cancelled) setData(next);
      })
      .catch((reason) => {
        if (!cancelled) setError(errorMessage(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [locale, t, workspace]);

  return (
    <section className="view">
      <div className="view__scroll">
        <div className="view__inner">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.nav.script}</h1>
              <p className="view__subtitle">{t.viewSubtitles.script}</p>
            </div>
            <div className="script-list__head-actions">
              {!loading && !error && data && (
                <span className="view__count">{t.scriptList.drafts(data.drafts)}</span>
              )}
              <button
                type="button"
                className="btn"
                onClick={onOpenFlow}
                title={t.scriptList.mapHint}
                disabled={Boolean(data && data.scenes === 0)}
              >
                <GitBranch />
                {t.scriptList.map}
              </button>
              <button
                type="button"
                className="btn"
                onClick={onExport}
                title={t.scriptList.exportHint}
                disabled={exporting || Boolean(data && data.drafts === 0)}
              >
                <FileDown />
                {exporting ? t.scriptPrint.preparing : t.scriptList.export}
              </button>
            </div>
          </div>

          <p className="script-list__hint">{t.scriptList.hint}</p>

          {loading && <div className="editor__loading">{t.list.loading}</div>}

          {!loading && error && (
            <EmptyState icon={FileText} title={t.list.errorTitle} body={error} />
          )}

          {!loading && !error && data && data.chapters.length === 0 && (
            <EmptyState
              icon={FileText}
              title={t.scriptList.noDrafts}
              body={t.scriptList.noDraftsBody}
            />
          )}

          {!loading &&
            !error &&
            data?.chapters.map((chapter) => {
              const chapterDecisions = chapter.rows.reduce(
                (total, row) => total + row.decisions,
                0,
              );
              return (
                <section className="list-section script-list__chapter" key={chapter.chapter}>
                  <div className="list-section__head">
                    <h2 className="list-section__title">
                      {chapter.chapter === "sin"
                        ? t.map.noChapter
                        : `${t.map.chapter} ${chapter.chapter}`}
                    </h2>
                    <span className="list-section__count">
                      {t.scriptList.chapterSummary(chapter.rows.length, chapterDecisions)}
                    </span>
                    {chapter.missing > 0 && (
                      <button
                        type="button"
                        className="script-list__missing"
                        onClick={onOpenStructure}
                        title={t.scriptList.missingHint}
                      >
                        {t.scriptList.missing(chapter.missing)}
                      </button>
                    )}
                  </div>

                  {chapter.rows.length === 0 ? (
                    <div className="list-section__empty">{t.scriptList.emptyChapter}</div>
                  ) : (
                    <div className="file-list">
                      {chapter.rows.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          className="file-row"
                          title={row.path}
                          onClick={() => onOpen(row.path)}
                        >
                          <span className="file-row__id">{row.id}</span>
                          <span className="file-row__main">
                            <span className="file-row__title">{row.title}</span>
                            <span className="file-row__meta">
                              <span>{t.scriptList.decisions(row.decisions)}</span>
                              <span>{t.scriptList.words(row.words)}</span>
                              <span>
                                {new Date(row.mtimeMs).toLocaleDateString(locale, {
                                  day: "2-digit",
                                  month: "short",
                                })}
                              </span>
                            </span>
                          </span>
                          <ChevronRight className="file-row__chev" size={15} />
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
        </div>
      </div>
    </section>
  );
}
