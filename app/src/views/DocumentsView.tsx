import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Plus,
  StickyNote,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { EmptyState } from "../components/EmptyState";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TAB_ICONS } from "../components/tabIcons";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm, SelectField, TextField } from "../components/forms/Field";
import { useEntity } from "../hooks/useEntity";
import { useI18n } from "../i18n/useI18n";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { documentTitle } from "../lib/frontmatter";
import { slugify, uniqueId } from "../lib/schema/document";
import {
  archiveEntityFile,
  createDocumentFile,
  createEntityFile,
  listEntities,
  type EntitySummary,
} from "../lib/schema/entity";
import { localizeOptions } from "../lib/schema/localizeSchema";
import { DOCUMENT_SCHEMA, NOTE_STATUS_OPTIONS } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { listDir, readText } from "../lib/tauri";
import { useStatus } from "../state/status";

type DocumentsViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
  resetSignal: number;
};

type Panel = "documents" | "notes";

type DocSummary = {
  path: string;
  name: string;
  title: string;
  mtimeMs: number;
};

export function DocumentsView({
  workspace,
  active,
  onOpenSource,
  resetSignal,
}: DocumentsViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const statusOptions = localizeOptions(NOTE_STATUS_OPTIONS, t);
  const { note: noteSchema } = useWorkspaceSchemas();
  const confirm = useConfirm();
  const { setStatus, resetStatus } = useStatus();

  const [panel, setPanel] = useState<Panel>("documents");
  const [documents, setDocuments] = useState<DocSummary[]>([]);
  const [notes, setNotes] = useState<EntitySummary[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [creatingDocument, setCreatingDocument] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState("");
  const [docError, setDocError] = useState<string | null>(null);

  const [creatingNote, setCreatingNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteTarget, setNewNoteTarget] = useState("");
  const [newNoteStatus, setNewNoteStatus] = useState("open");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [documentDeleteError, setDocumentDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [entries, noteList] = await Promise.all([
        listDir(`${workspace}/documents`).catch(() => []),
        listEntities(`${workspace}/notes`, noteSchema).catch(() => []),
      ]);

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
      setNotes(noteList);
      setError(null);
      return { docs, noteList };
    } catch (reason) {
      setError(errorMessage(reason));
      return { docs: [], noteList: [] };
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectedNote =
    notes.find((note) => note.id === selectedNoteId) ?? null;
  const notePath = selectedNote
    ? `${workspace}/notes/${selectedNote.id}.md`
    : null;
  const note = useEntity(notePath, noteSchema, {
    autosave: true,
    active: active && panel === "notes",
  });

  useEffect(() => {
    if (!active) return;
    if (!selectedNote) {
      resetStatus();
      return;
    }
    setStatus({
      filePath: `notes/${selectedNote.id}.md`,
      saveState: note.state,
      dirty: note.dirty,
      unsaved: note.dirty,
      backup: note.backup,
      mtimeMs: note.loaded?.doc.mtimeMs,
    });
  }, [
    active,
    selectedNote?.id,
    note.state,
    note.dirty,
    note.backup,
    note.loaded?.doc.mtimeMs,
    setStatus,
    resetStatus,
  ]);

  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedNoteId(null);
    setCreatingDocument(false);
    setCreatingNote(false);
    setPanel("documents");
  }, [resetSignal]);

  const switchPanel = async (next: Panel) => {
    if (next !== panel && panel === "notes" && note.dirty) {
      const result = await note.flush();
      if (result !== "saved") return;
    }
    setPanel(next);
    setCreatingDocument(false);
    setCreatingNote(false);
    setDocError(null);
    setNoteError(null);
  };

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

  const createNote = async () => {
    const title = newNoteTitle.trim();
    if (!title) {
      setNoteError(t.documents.createErrorTitle);
      return;
    }

    const id = uniqueId(
      slugify(title),
      notes.map((note) => note.id),
    );

    try {
      await createEntityFile(
        `${workspace}/notes/${id}.md`,
        noteSchema,
        {
          title,
          target: newNoteTarget,
          status: newNoteStatus,
          created: new Date().toISOString().slice(0, 10),
        },
        id,
        title,
      );
      setCreatingNote(false);
      setNewNoteTitle("");
      setNewNoteTarget("");
      setNewNoteStatus("open");
      setNoteError(null);
      await refresh();
      setSelectedNoteId(id);
    } catch (reason) {
      setNoteError(errorMessage(reason));
    }
  };

  const closeNote = useCallback(async () => {
    const result = await note.flush();
    if (note.dirty && result !== "saved") {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
      note.discard();
      await note.wait();
    }
    setSelectedNoteId(null);
  }, [confirm, note, t.common]);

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

  const deleteNote = async () => {
    if (!selectedNote || !notePath) return;
    const message = `${note.dirty ? `${t.delete.dirty}\n\n` : ""}${t.delete.confirmNote}`;
    const accepted = await confirm({
      title: t.delete.action,
      body: message,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;

    note.cancel();
    await note.wait();
    note.discard();
    setDeleteError(null);
    try {
      await archiveEntityFile(notePath, workspace);
      setSelectedNoteId(null);
      await refresh();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    }
  };

  const statusLabel = (value: unknown) =>
    statusOptions.find((option) => option.value === String(value))?.label ??
    String(value ?? "");

  if (selectedNote) {
    return (
      <section className="view" key={`note-${selectedNote.id}`}>
        <div className="view__scroll">
          <div className="view__inner">
            <div className="detail-bar">
              <button type="button" className="btn btn--ghost" onClick={closeNote}>
                <ArrowLeft />
                {t.documents.backToNotes}
              </button>
              <span className="detail-bar__spacer" />
              <button
                type="button"
                className="btn btn--ghost detail-danger"
                onClick={() => void deleteNote()}
              >
                <Trash2 />
                {t.delete.action}
              </button>
            </div>

            {deleteError && (
              <div className="editor__banner editor__banner--error" role="alert">
                <TriangleAlert size={14} />
                <div className="editor__banner-text">
                  <strong>{t.delete.errorTitle}</strong>
                  <span>{deleteError}</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDeleteError(null)}
                >
                  {t.common.close}
                </button>
              </div>
            )}

            <section
              className="entity-card"
              onBlur={(event) => {
                if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
                  void note.flush();
                }
              }}
            >
              <EntityHeader
                title={String(note.values.title || selectedNote.title)}
                path={`notes/${selectedNote.id}.md`}
                dirty={note.dirty}
                state={note.state}
                saveLabel={t.forms.saveNote}
                onSave={() => void note.save()}
                onSource={notePath ? () => onOpenSource(notePath) : undefined}
              />
              <EntityAlerts
                state={note.state}
                error={note.error}
                onReload={() => void note.reload()}
                onOverwrite={() => void note.save(true)}
                onRetry={() => void note.save()}
              />
              <div className="entity-card__body">
                {note.loading ? (
                  <div className="split__hint">{t.editor.loading}</div>
                ) : (
                  <EntityForm
                    schema={noteSchema}
                    values={note.values}
                    onChange={note.setValue}
                  />
                )}
              </div>
            </section>
          </div>
        </div>
      </section>
    );
  }

  const count =
    panel === "documents" ? documents.length : notes.length;
  const countLabel =
    panel === "documents"
      ? count === 1
        ? t.documents.documentSingular
        : t.documents.documentPlural
      : count === 1
        ? t.documents.noteSingular
        : t.documents.notePlural;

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
              {count} {countLabel}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                if (panel === "documents") {
                  setCreatingNote(false);
                  setNoteError(null);
                  setCreatingDocument((value) => !value);
                  setNewDocTitle("");
                  setDocError(null);
                } else {
                  setCreatingDocument(false);
                  setDocError(null);
                  setCreatingNote((value) => !value);
                  setNewNoteTitle("");
                  setNewNoteTarget("");
                  setNewNoteStatus("open");
                  setNoteError(null);
                }
              }}
            >
              <Plus />
              {panel === "documents"
                ? t.documents.newDocument
                : t.documents.newNote}
            </button>
          </div>

          <SegmentedTabs
            label={t.documents.panelLabel}
            tabs={[
              {
                id: "documents",
                label: t.documents.documentsTab,
                icon: TAB_ICONS.documents,
                active: panel === "documents",
                onSelect: () => void switchPanel("documents"),
              },
              {
                id: "notes",
                label: t.documents.notesTab,
                icon: TAB_ICONS.notes,
                active: panel === "notes",
                onSelect: () => void switchPanel("notes"),
              },
            ]}
          />

          <div className="tab-panel" key={panel}>
          {panel === "documents" ? (
            <>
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
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => void createDocument()}
                    >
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
            </>
          ) : (
            <>
              {creatingNote && (
                <div className="create-form create-form--wide">
                  <TextField
                    label={t.documents.titleLabel}
                    value={newNoteTitle}
                    onChange={setNewNoteTitle}
                    placeholder={t.documents.titlePlaceholder}
                    autoFocus
                  />
                  <div className="create-form__row create-form__row--note-meta">
                    <TextField
                      label={t.documents.noteTarget}
                      value={newNoteTarget}
                      onChange={setNewNoteTarget}
                      placeholder={t.documents.noteTargetPlaceholder}
                    />
                    <SelectField
                      label={t.documents.noteStatus}
                      value={newNoteStatus}
                      options={statusOptions}
                      onChange={setNewNoteStatus}
                    />
                  </div>
                  <div className="create-form__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => void createNote()}
                    >
                      {t.documents.createNote}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => {
                        setCreatingNote(false);
                        setNoteError(null);
                      }}
                    >
                      {t.common.cancel}
                    </button>
                  </div>
                  {noteError && <div className="create-form__error">{noteError}</div>}
                </div>
              )}

              {loading && <div className="split__hint">{t.list.loading}</div>}
              {!loading && error && (
                <EmptyState icon={StickyNote} title={t.list.errorTitle} body={error} />
              )}
              {!loading && !error && notes.length === 0 && (
                <EmptyState
                  icon={StickyNote}
                  title={t.documents.noteEmptyTitle}
                  body={t.documents.noteEmptyBody}
                />
              )}

              {!loading && !error && notes.length > 0 && (
                <div className="file-list">
                  {notes.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="file-row"
                      onClick={() => setSelectedNoteId(item.id)}
                    >
                      <span className="file-row__id">{item.id}</span>
                      <span className="file-row__main">
                        <span className="file-row__title">{item.title}</span>
                        <span className="file-row__meta">
                          {item.values.target && (
                            <span>{String(item.values.target)}</span>
                          )}
                          {item.values.status && (
                            <span>{statusLabel(item.values.status)}</span>
                          )}
                        </span>
                      </span>
                      <ChevronRight className="file-row__chev" size={15} />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
