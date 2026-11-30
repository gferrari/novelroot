import { useEffect, useState } from "react";
import { ChevronRight, FileText } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useI18n } from "../i18n/useI18n";
import type { Dictionary } from "../i18n/es";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { localizeOptions } from "../lib/schema/localizeSchema";
import { CHARACTER_STATUS_OPTIONS, NOTE_STATUS_OPTIONS } from "../lib/schema/schemas";
import { firstHeading, parseFrontMatter } from "../lib/frontmatter";
import { listDir, readText } from "../lib/tauri";
import { VIEW_FOLDERS, type FolderId, type ViewId } from "../lib/views";
import { useStatus } from "../state/status";

type FileSummary = {
  path: string;
  id: string;
  title: string;
  meta: string[];
  mtimeMs: number;
};

type Section = {
  folder: FolderId;
  files: FileSummary[];
};

type FileListViewProps = {
  workspace: string;
  active: boolean;
  view: Exclude<ViewId, "home">;
  onOpen: (path: string) => void;
};

async function summarize(
  workspace: string,
  folder: FolderId,
  t: Dictionary,
): Promise<FileSummary[]> {
  let entries;
  try {
    entries = await listDir(`${workspace}/${folder}`);
  } catch {
    return [];
  }

  const markdown = entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md"));

  return Promise.all(
    markdown.map(async (entry) => {
      const fallback = entry.name.replace(/\.md$/i, "");
      try {
        const doc = await readText(entry.path);
        const { data, body } = parseFrontMatter(doc.content);
        const statusOptions = localizeOptions(
          folder === "cast" ? CHARACTER_STATUS_OPTIONS : folder === "notes" ? NOTE_STATUS_OPTIONS : [],
          t,
        );
        const status = statusOptions.find((option) => option.value === String(data.status))?.label;
        const meta = [
          data.chapter ? t.list.chapterShort(data.chapter) : null,
          data.location,
          data.role,
          status,
          data.time,
        ].filter((value): value is string => Boolean(value));

        return {
          path: entry.path,
          id: data.id || fallback,
          title: data.title || firstHeading(body) || fallback,
          meta,
          mtimeMs: doc.mtimeMs,
        };
      } catch {
        return {
          path: entry.path,
          id: fallback,
          title: fallback,
          meta: [],
          mtimeMs: entry.mtimeMs,
        };
      }
    }),
  );
}

export function FileListView({
  workspace,
  active,
  view,
  onOpen,
}: FileListViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const { resetStatus } = useStatus();
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (active) resetStatus();
  }, [active, resetStatus]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const folders = VIEW_FOLDERS[view];
    Promise.all(
      folders.map(async (folder) => ({ folder, files: await summarize(workspace, folder, t) })),
    )
      .then((result) => {
        if (cancelled) return;
        setSections(result);
        setLoading(false);
      })
      .catch((reason) => {
        if (cancelled) return;
        setError(errorMessage(reason));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [t, workspace, view]);

  const total = sections.reduce((sum, section) => sum + section.files.length, 0);

  return (
    <section className="view">
      <div className="view__scroll">
        <div className="view__inner">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.nav[view]}</h1>
              <p className="view__subtitle">{t.viewSubtitles[view]}</p>
            </div>
            {!loading && !error && (
              <span className="view__count">
                {t.list.fileCount(total)}
              </span>
            )}
          </div>

          {loading && <div className="editor__loading">{t.list.loading}</div>}

          {!loading && error && (
            <EmptyState icon={FileText} title={t.list.errorTitle} body={error} />
          )}

          {!loading && !error && total === 0 && (
            <EmptyState
              icon={FileText}
              title={t.list.emptyTitle}
              body={`${t.list.emptyBody} (${VIEW_FOLDERS[view].join(", ")})`}
            />
          )}

          {!loading &&
            !error &&
            total > 0 &&
            sections.map(({ folder, files }) => (
              <div className="list-section" key={folder}>
                <div className="list-section__head">
                  <h2 className="list-section__title">{t.sections[folder]}</h2>
                  <span className="list-section__count">{files.length}</span>
                </div>

                {files.length === 0 ? (
                  <div className="list-section__empty">{t.list.emptyBody}</div>
                ) : (
                  <div className="file-list">
                    {files.map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        className="file-row"
                        title={file.path}
                        onClick={() => onOpen(file.path)}
                      >
                        <span className="file-row__id">{file.id}</span>
                        <span className="file-row__main">
                          <span className="file-row__title">{file.title}</span>
                          <span className="file-row__meta">
                            {file.meta.map((value, index) => (
                              <span key={`${value}-${index}`}>{value}</span>
                            ))}
                            <span>
                              {new Date(file.mtimeMs).toLocaleDateString(locale, {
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
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}
