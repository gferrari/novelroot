import { useCallback, useEffect, useState } from "react";
import { ChevronRight, FileText, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { EmptyState } from "../components/EmptyState";
import { TextField } from "../components/forms/Field";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
import { useI18n } from "../i18n/useI18n";
import { documentTitle } from "../lib/frontmatter";
import { slugify, uniqueId } from "../lib/schema/document";
import { archiveEntityFile, createDocumentFile } from "../lib/schema/entity";
import { DOCUMENT_SCHEMA } from "../lib/schema/schemas";
import { listDir, readText } from "../lib/tauri";

type DocumentsViewProps = {
  workspace: string;
  onOpenSource: (path: string) => void;
  resetSignal: number;
};

type DocSummary = {
  path: string;
  name: string;
  title: string;
  mtimeMs: number;
};

export function DocumentsView({ workspace, onOpenSource, resetSignal }: DocumentsViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const confirm = useConfirm();

  const [documents, setDocuments] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingDocument, setCreatingDocument] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState("");
  const [docError, setDocError] = useState<string | null>(null);
  const [documentDeleteError, setDocumentDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const entries = await listDir(`${workspace}/documents`).catch(() => []);
      const docs = await Promise.all(
        entries
          .filter((entry) => !entry.isDir && entry.name.endsWith(".md"))
          .map(async (entry) => {
            const fallback = entry.name.replace(/\.md$/i, "");
            try {
              const doc = await readText(entry.path);
              return {
                path: entry.path,
                name: entry.name,
                title: documentTitle(doc.content, fallback),
                mtimeMs: doc.mtimeMs,
              };
            } catch {
              return {
                path: entry.path,
                name: entry.name,
                title: fallback,
                mtimeMs: entry.mtimeMs,
              };
            }
          }),
      );
      setDocuments(docs);
      setError(null);
      return docs;
    } catch (reason) {
      setError(errorMessage(reason));
      return [];
    } finally {
      setLoading(false);
    }
  }, [errorMessage, workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useWorkspaceRefresh(refresh);

  useEffect(() => {
    if (resetSignal === 0) return;
    setCreatingDocument(false);
  }, [resetSignal]);

  const createDocument = async () => {
    const title = newDocTitle.trim();
    if (!title) {
      setDocError(t.documents.createErrorTitle);
      return;
    }
    const id = uniqueId(
      slugify(title),
      documents.map((doc) => doc.name.replace(/\.md$/i, "")),
    );
    const path = `${workspace}/documents/${id}.md`;
    try {
      await createDocumentFile(path, DOCUMENT_SCHEMA, title, id);
      setCreatingDocument(false);
      setNewDocTitle("");
      setDocError(null);
      await refresh();
      onOpenSource(path);
    } catch (reason) {
      setDocError(errorMessage(reason));
    }
  };

  const deleteDocument = async (doc: DocSummary) => {
    const accepted = await confirm({
      title: t.delete.action,
      body: t.delete.confirmDocument,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;
    setDocumentDeleteError(null);
    try {
      await archiveEntityFile(doc.path, workspace);
      await refresh();
    } catch (reason) {
      setDocumentDeleteError(errorMessage(reason));
    }
  };

  return (
    <section className="view" key="documents-overview">
      <div className="view__scroll">
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.documents.title}</h1>
              <p className="view__subtitle">{t.documents.subtitle}</p>
            </div>
            <span className="view__count">
              {documents.length}{" "}
              {documents.length === 1
                ? t.documents.documentSingular
                : t.documents.documentPlural}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setCreatingDocument((value) => !value);
                setNewDocTitle("");
                setDocError(null);
              }}
            >
              <Plus />
              {t.documents.newDocument}
            </button>
          </div>

          <div className="tab-panel">
            {creatingDocument && (
              <div className="create-form create-form--wide">
                <TextField
                  label={t.documents.titleLabel}
                  value={newDocTitle}
                  onChange={setNewDocTitle}
                  placeholder={t.documents.titlePlaceholder}
                  autoFocus
                />
                <div className="create-form__actions">
                  <button type="button" className="btn btn--primary" onClick={() => void createDocument()}>
                    {t.documents.createDocument}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => {
                      setCreatingDocument(false);
                      setDocError(null);
                    }}
                  >
                    {t.common.cancel}
                  </button>
                </div>
                {docError && <div className="create-form__error">{docError}</div>}
              </div>
            )}

            {loading && <div className="split__hint">{t.list.loading}</div>}
            {!loading && error && (
              <EmptyState icon={FileText} title={t.list.errorTitle} body={error} />
            )}
            {!loading && !error && documents.length === 0 && (
              <EmptyState
                icon={FileText}
                title={t.documents.documentEmptyTitle}
                body={t.documents.documentEmptyBody}
              />
            )}

            {documentDeleteError && (
              <div className="editor__banner editor__banner--error" role="alert">
                <TriangleAlert size={14} />
                <div className="editor__banner-text">
                  <strong>{t.delete.errorTitle}</strong>
                  <span>{documentDeleteError}</span>
                </div>
                <button type="button" className="btn" onClick={() => setDocumentDeleteError(null)}>
                  {t.common.close}
                </button>
              </div>
            )}

            {!loading && !error && documents.length > 0 && (
              <div className="file-list">
                {documents.map((doc) => (
                  <div className="document-row" key={doc.path}>
                    <button
                      type="button"
                      className="file-row file-row--document"
                      onClick={() => onOpenSource(doc.path)}
                    >
                      <span className="file-row__id">md</span>
                      <span className="file-row__main">
                        <span className="file-row__title">{doc.title}</span>
                        <span className="file-row__meta">
                          <span>{doc.name}</span>
                          <span>
                            {new Date(doc.mtimeMs).toLocaleDateString(locale, {
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="file-row__chev" size={15} />
                    </button>
                    <button
                      type="button"
                      className="file-row__delete"
                      title={t.delete.action}
                      aria-label={`${t.delete.action}: ${doc.title}`}
                      onClick={() => void deleteDocument(doc)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
