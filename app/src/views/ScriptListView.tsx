import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileDown,
  FileText,
  GitBranch,
  Loader2,
  Volume2,
  X,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
import {
  chapterOpenStorageKey,
  readCollapsedChapters,
  toggleCollapsedChapter,
  writeCollapsedChapters,
} from "../lib/chapterOpenState";
import { documentTitle } from "../lib/frontmatter";
import { clearLastReading, readLastReading } from "../lib/lastReading";
import { parseScript } from "../lib/scriptBlocks";
import { parseScriptForReading } from "../lib/scriptReader";
import {
  buildScriptList,
  countScriptWords,
  type ScriptListData,
  type ScriptListRow,
} from "../lib/scriptList";
import { scriptChoicesFromBlocks } from "../lib/scriptMap";
import { normalizeSpeakerName } from "../lib/speakerLabels";
import { listEntities } from "../lib/schema/entity";
import { SCENE_SCHEMA } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { listDir, readText } from "../lib/tauri";
import {
  ttsGenerateScene,
  ttsSceneMatches,
  ttsSegmentsFromBlocks,
  ttsStatus,
  type TtsSegment,
} from "../lib/tts";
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
  const { character: characterSchema } = useWorkspaceSchemas();
  const { resetStatus } = useStatus();
  const [data, setData] = useState<ScriptListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useWorkspaceRefresh(useCallback(() => setRevision((value) => value + 1), []));
  const [lastReading, setLastReading] = useState(() =>
    readLastReading(localStorage, workspace),
  );

  useEffect(() => {
    setLastReading(readLastReading(localStorage, workspace));
  }, [workspace]);

  // Where the author stopped reading, resolved against the current drafts.
  const resume = useMemo(() => {
    if (!data || !lastReading) return null;
    const key = (value: string) => value.replace(/\\/g, "/").toLowerCase();
    for (const chapter of data.chapters) {
      const row = chapter.rows.find((entry) => key(entry.path) === key(lastReading.path));
      if (row) return { row, chapter: chapter.chapter };
    }
    return null;
  }, [data, lastReading]);
  const storageKey = chapterOpenStorageKey(workspace, "script");
  const [collapsedChapters, setCollapsedChapters] = useState<Set<string>>(() =>
    readCollapsedChapters(localStorage, chapterOpenStorageKey(workspace, "script")),
  );
  const [ttsReady, setTtsReady] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<{
    done: number;
    total: number;
    current: string;
  } | null>(null);
  const [ttsPreparing, setTtsPreparing] = useState(false);
  const [ttsDone, setTtsDone] = useState<string | null>(null);
  const [ttsFailures, setTtsFailures] = useState<string[]>([]);
  const ttsCancelRef = useRef(false);
  const ttsBusyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void ttsStatus(workspace)
      .then((status) => {
        if (!cancelled) setTtsReady(status.configured);
      })
      .catch(() => {
        if (!cancelled) setTtsReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  const generateAllTts = async () => {
    if (!data || ttsBusyRef.current) return;
    const rows = data.chapters.flatMap((chapter) => chapter.rows);
    if (rows.length === 0) return;
    ttsBusyRef.current = true;
    ttsCancelRef.current = false;
    setTtsPreparing(true);
    setTtsDone(null);
    setTtsFailures([]);
    setTtsProgress(null);
    try {
      let characterIdByName: Record<string, string> = {};
      try {
        const characters = await listEntities(`${workspace}/cast`, characterSchema);
        characterIdByName = Object.fromEntries(
          characters.map((entry) => [normalizeSpeakerName(entry.title), entry.id]),
        );
      } catch {
        // Without cast the notes still read: unknown speakers use the default voice.
      }
      const failures: string[] = [];
      const pending: Array<{ row: ScriptListRow; segments: TtsSegment[] }> = [];
      let upToDate = 0;
      // Check the same cache key used by generation before showing progress:
      // unchanged scenes are skipped instead of being listed as regenerated.
      for (const row of rows) {
        let segments: TtsSegment[];
        try {
          const doc = await readText(row.path);
          segments = ttsSegmentsFromBlocks(
            parseScriptForReading(doc.content),
            characterIdByName,
          );
        } catch (reason) {
          failures.push(`${row.title}: ${errorMessage(reason)}`);
          continue;
        }
        let matches = false;
        try {
          matches = await ttsSceneMatches(workspace, row.id, segments);
        } catch {
          // Missing voices or an empty scene will be reported when generating.
          matches = false;
        }
        if (matches) upToDate += 1;
        else pending.push({ row, segments });
      }
      if (pending.length === 0) {
        setTtsFailures(failures);
        if (failures.length === 0) setTtsDone(t.tts.batchUpToDate);
        return;
      }
      setTtsPreparing(false);
      setTtsProgress({ done: 0, total: pending.length, current: "" });
      let done = 0;
      for (const { row, segments } of pending) {
        if (ttsCancelRef.current) break;
        setTtsProgress({ done, total: pending.length, current: row.title });
        try {
          await ttsGenerateScene(workspace, row.id, segments, false);
        } catch (reason) {
          failures.push(`${row.title}: ${errorMessage(reason)}`);
        }
        done += 1;
        setTtsProgress({ done, total: pending.length, current: row.title });
      }
      setTtsFailures(failures);
      setTtsDone(t.tts.batchDone(done, failures.length, upToDate));
    } finally {
      setTtsPreparing(false);
      ttsBusyRef.current = false;
      setTtsProgress(null);
    }
  };

  useEffect(() => {
    setCollapsedChapters(readCollapsedChapters(localStorage, storageKey));
  }, [storageKey]);

  const toggleChapter = useCallback(
    (chapter: string) => {
      const next = toggleCollapsedChapter(collapsedChapters, chapter);
      writeCollapsedChapters(localStorage, storageKey, next);
      setCollapsedChapters(next);
    },
    [collapsedChapters, storageKey],
  );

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
  }, [locale, revision, t, workspace]);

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
              {ttsReady && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void generateAllTts()}
                  title={t.tts.generate}
                  disabled={
                    ttsPreparing || Boolean(ttsProgress) || Boolean(data && data.drafts === 0)
                  }
                >
                  {ttsPreparing || ttsProgress ? (
                    <Loader2 className="spin" />
                  ) : (
                    <Volume2 />
                  )}
                  {ttsPreparing || ttsProgress ? t.tts.generating : t.tts.generate}
                </button>
              )}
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

          {resume && (
            <div className="reading-resume">
              <button
                type="button"
                className="reading-resume__open"
                onClick={() => onOpen(resume.row.path)}
              >
                <BookOpen size={16} />
                <span className="reading-resume__text">
                  <small>
                    {t.scriptList.continueReading}
                    {resume.chapter !== "sin" ? ` · ${t.map.chapter} ${resume.chapter}` : ""}
                  </small>
                  <strong>{resume.row.title}</strong>
                </span>
                <ChevronRight size={15} />
              </button>
              <button
                type="button"
                className="reading-resume__dismiss"
                aria-label={t.common.close}
                onClick={() => {
                  clearLastReading(localStorage, workspace);
                  setLastReading(null);
                }}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {ttsProgress && (
            <div className="tts-batch" role="status">
              <div className="tts-batch__bar">
                <div
                  style={{
                    width: `${ttsProgress.total ? Math.round((ttsProgress.done / ttsProgress.total) * 100) : 0}%`,
                  }}
                />
              </div>
              <span className="tts-batch__label">
                {t.tts.batchProgress(ttsProgress.done, ttsProgress.total)}
                {ttsProgress.current ? ` · ${ttsProgress.current}` : ""}
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  ttsCancelRef.current = true;
                }}
              >
                {t.common.cancel}
              </button>
            </div>
          )}
          {ttsDone && !ttsProgress && <p className="tts-batch__done">{ttsDone}</p>}
          {ttsFailures.length > 0 && !ttsProgress && (
            <div className="tts-batch__errors" role="alert">
              {ttsFailures.map((failure, index) => (
                <span key={index}>{failure}</span>
              ))}
            </div>
          )}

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
              const open = !collapsedChapters.has(chapter.chapter);
              return (
                <section className="list-section script-list__chapter" key={chapter.chapter}>
                  <div className="list-section__head">
                    <button
                      type="button"
                      className="script-list__chapter-toggle"
                      aria-expanded={open}
                      onClick={() => toggleChapter(chapter.chapter)}
                    >
                      <ChevronDown
                        className={`chapter__chev${open ? " chapter__chev--open" : ""}`}
                        size={14}
                      />
                      <span className="list-section__title">
                        {chapter.chapter === "sin"
                          ? t.map.noChapter
                          : `${t.map.chapter} ${chapter.chapter}`}
                      </span>
                      <span className="list-section__count">
                        {t.scriptList.chapterSummary(chapter.rows.length, chapterDecisions)}
                      </span>
                    </button>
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

                  {open &&
                    (chapter.rows.length === 0 ? (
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
                    ))}
                </section>
              );
            })}
        </div>
      </div>
    </section>
  );
}
