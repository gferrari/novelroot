import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  StickyNote,
  Trash2,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { EmptyState } from "../components/EmptyState";
import { SegmentedTabs } from "../components/SegmentedTabs";
import {
  chapterOpenStorageKey,
  readCollapsedChapters,
  toggleCollapsedChapter,
  writeCollapsedChapters,
} from "../lib/chapterOpenState";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm, SelectField, TextField } from "../components/forms/Field";
import { useEntity } from "../hooks/useEntity";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useListScrollMemory } from "../hooks/useListScrollMemory";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
import { useI18n } from "../i18n/useI18n";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import { slugify, uniqueId } from "../lib/schema/document";
import {
  archiveEntityFile,
  createEntityFile,
  listEntities,
  type EntitySummary,
} from "../lib/schema/entity";
import { localizeOptions } from "../lib/schema/localizeSchema";
import { NOTE_STATUS_OPTIONS } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { useStatus } from "../state/status";
import { readText, saveText, writeNewText, type FileDoc } from "../lib/tauri";
import {
  parseQuickCaptureMarkdown,
  QUICK_CAPTURE_RELATIVE_PATH,
  serializeQuickCaptureMarkdown,
  setQuickCaptureNoteArchived,
  type QuickCaptureNote,
} from "../plugins/quickCapture/storage";

type NotesViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
  resetSignal: number;
};

function notePreview(values: EntitySummary["values"]): string {
  const body = String(values.body ?? "").replace(/\s+/g, " ").trim();
  if (body) return body.length > 180 ? `${body.slice(0, 179)}…` : body;
  return "";
}

const PAGE_SIZE = 60;

export function NotesView({ workspace, active, onOpenSource, resetSignal }: NotesViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const statusOptions = localizeOptions(NOTE_STATUS_OPTIONS, t);
  const { note: noteSchema, scene: sceneSchema } = useWorkspaceSchemas();
  const confirm = useConfirm();
  const { setStatus, resetStatus } = useStatus();

  const [notes, setNotes] = useState<EntitySummary[]>([]);
  const [quickNotes, setQuickNotes] = useState<QuickCaptureNote[]>([]);
  const [quickDoc, setQuickDoc] = useState<FileDoc | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const [editingQuick, setEditingQuick] = useState<{ id: string; text: string } | null>(null);
  const [scenes, setScenes] = useState<EntitySummary[]>([]);
  const [tab, setTab] = useState<"open" | "done" | "quick">("open");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const groupsStorageKey = chapterOpenStorageKey(workspace, "notes");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() =>
    readCollapsedChapters(localStorage, chapterOpenStorageKey(workspace, "notes")),
  );
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const listScroll = useListScrollMemory(
    `novelroot.notes.scroll.${encodeURIComponent(workspace.toLowerCase())}`,
    selectedNoteId === null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteTarget, setNewNoteTarget] = useState("");
  const [newNoteStatus, setNewNoteStatus] = useState("open");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, sceneList] = await Promise.all([
        listEntities(`${workspace}/notes`, noteSchema),
        listEntities(`${workspace}/structure`, sceneSchema).catch(() => []),
      ]);
      // Quick captures are their own strip: never mix them with working notes.
      setNotes(list.filter((entry) => entry.id !== "quick-capture"));
      setScenes(sceneList);
      const quickDoc = await readText(`${workspace}/${QUICK_CAPTURE_RELATIVE_PATH}`).catch(() => null);
      setQuickDoc(quickDoc);
      setQuickNotes(quickDoc ? parseQuickCaptureMarkdown(quickDoc.content) : []);
      setError(null);
      return list;
    } catch (reason) {
      setError(errorMessage(reason));
      return [];
    } finally {
      setLoading(false);
    }
  }, [errorMessage, noteSchema, sceneSchema, workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useWorkspaceRefresh(refresh);

  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;
  const notePath = selectedNote ? `${workspace}/notes/${selectedNote.id}.md` : null;
  const note = useEntity(notePath, noteSchema, { autosave: true, active });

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
    setCreatingNote(false);
  }, [resetSignal]);

  useEffect(() => {
    setCollapsedGroups(readCollapsedChapters(localStorage, groupsStorageKey));
  }, [groupsStorageKey]);

  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [query, tab]);

  const toggleGroup = (key: string) => {
    const next = toggleCollapsedChapter(collapsedGroups, key);
    writeCollapsedChapters(localStorage, groupsStorageKey, next);
    setCollapsedGroups(next);
  };

  const createNote = async () => {
    const title = newNoteTitle.trim();
    if (!title) {
      setNoteError(t.documents.createErrorTitle);
      return;
    }
    const id = uniqueId(
      slugify(title),
      notes.map((entry) => entry.id),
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

  const commitQuick = async (next: QuickCaptureNote[]) => {
    if (quickBusy) return;
    const previous = quickNotes;
    // Show the change at once; the disk write happens behind it.
    setQuickNotes(next);
    setQuickBusy(true);
    const path = `${workspace}/${QUICK_CAPTURE_RELATIVE_PATH}`;
    const content = serializeQuickCaptureMarkdown(next);
    try {
      if (quickDoc) {
        const outcome = await saveText(path, content, quickDoc.mtimeMs);
        if (outcome.kind === "conflict") {
          setQuickNotes(previous);
          setError(t.plugins.quickCapture.conflict);
          return;
        }
        setQuickDoc({ path, content, mtimeMs: outcome.mtimeMs, size: content.length });
      } else {
        setQuickDoc(await writeNewText(path, content));
      }
    } catch (reason) {
      setQuickNotes(previous);
      setError(errorMessage(reason));
    } finally {
      setQuickBusy(false);
    }
  };

  const saveQuickEdit = async () => {
    if (!editingQuick) return;
    const text = editingQuick.text.trim();
    if (!text) return;
    const next = quickNotes.map((entry) =>
      entry.id === editingQuick.id ? { ...entry, text } : entry,
    );
    setEditingQuick(null);
    await commitQuick(next);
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
    await refresh();
    setSelectedNoteId(null);
  }, [confirm, note, refresh, t.common]);

  const deleteNote = async (summary: EntitySummary) => {
    const message = `${selectedNoteId === summary.id && note.dirty ? `${t.delete.dirty}\n\n` : ""}${t.delete.confirmNote}`;
    const accepted = await confirm({
      title: t.delete.action,
      body: message,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;
    if (selectedNoteId === summary.id) {
      note.cancel();
      await note.wait();
      note.discard();
      setSelectedNoteId(null);
    }
    setDeleteError(null);
    try {
      await archiveEntityFile(`${workspace}/notes/${summary.id}.md`, workspace);
      await refresh();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    }
  };

  const statusLabel = (value: unknown) =>
    statusOptions.find((option) => option.value === String(value))?.label ??
    String(value ?? "");

  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const sceneForTarget = (target: string) => {
    const file = target.replace(/\\/g, "/").split("/").pop() ?? "";
    return sceneById.get(file.replace(/\.md$/i, "")) ?? null;
  };
  const openScene = (sceneId: string) =>
    onOpenSource(`${workspace}/script/${sceneId}.md`);
  const selectedScene = selectedNote
    ? sceneForTarget(String(selectedNote.values.target ?? ""))
    : null;

  if (selectedNote) {
    return (
      <section className="view" key={`note-${selectedNote.id}`}>
        <div className="view__scroll">
          <div className="view__inner">
            <div className="detail-bar">
              <button type="button" className="btn btn--ghost" onClick={() => void closeNote()}>
                <ArrowLeft />
                {t.documents.backToNotes}
              </button>
              <span className="detail-bar__spacer" />
              {selectedScene && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => openScene(selectedScene.id)}
                >
                  <ArrowRight />
                  {t.documents.goToScene}
                </button>
              )}
              <button
                type="button"
                className="btn btn--ghost detail-danger"
                onClick={() => void deleteNote(selectedNote)}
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
                <button type="button" className="btn" onClick={() => setDeleteError(null)}>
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

  const isDone = (item: EntitySummary) => String(item.values.status ?? "open") === "done";
  const openNotes = notes.filter((item) => !isDone(item));
  const doneNotes = notes.filter(isDone);
  const activeQuickNotes = quickNotes.filter((entry) => !entry.archived);
  const archivedQuickNotes = quickNotes.filter((entry) => entry.archived);
  const chapterNumber = (value: string) => {
    const number = Number(value.trim());
    return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
  };
  const matchesQuery = (item: EntitySummary) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const scene = sceneForTarget(String(item.values.target ?? ""));
    return [
      item.title,
      item.id,
      String(item.values.body ?? ""),
      String(item.values.target ?? ""),
      String(item.values.anchorText ?? ""),
      scene?.title ?? "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(q);
  };
  // Both tabs share one board; resolved notes only differ by the stamp.
  const filteredNotes = (tab === "open" ? openNotes : doneNotes)
    .filter(matchesQuery)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  const limitedNotes = filteredNotes.slice(0, limit);
  const groups = new Map<string, EntitySummary[]>();
  for (const item of limitedNotes) {
    const key = sceneForTarget(String(item.values.target ?? ""))?.id ?? "sin";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const orderedGroups = [...groups.entries()].sort(([a], [b]) => {
    if (a === "sin") return 1;
    if (b === "sin") return -1;
    const sceneA = sceneById.get(a);
    const sceneB = sceneById.get(b);
    return (
      chapterNumber(String(sceneA?.values.chapter ?? "")) -
        chapterNumber(String(sceneB?.values.chapter ?? "")) ||
      (sceneA?.title ?? a).localeCompare(sceneB?.title ?? b, locale, {
        numeric: true,
        sensitivity: "base",
      })
    );
  });

  return (
    <section className="view" key="notes-overview">
      <div className="view__scroll" ref={listScroll.ref} onScroll={listScroll.onScroll}>
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.nav.notes}</h1>
              <p className="view__subtitle">{t.viewSubtitles.notes}</p>
            </div>
            <span className="view__count">
              {notes.length}{" "}
              {notes.length === 1 ? t.documents.noteSingular : t.documents.notePlural}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setCreatingNote((value) => !value);
                setNewNoteTitle("");
                setNewNoteTarget("");
                setNewNoteStatus("open");
                setNoteError(null);
              }}
            >
              <Plus />
              {t.documents.newNote}
            </button>
          </div>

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
                <button type="button" className="btn btn--primary" onClick={() => void createNote()}>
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

          <SegmentedTabs
            label={t.nav.notes}
            tabs={[
              {
                id: "open",
                label: t.documents.notesOpen,
                icon: StickyNote,
                active: tab === "open",
                count: openNotes.length,
                onSelect: () => setTab("open"),
              },
              {
                id: "done",
                label: t.documents.notesDone,
                icon: Check,
                active: tab === "done",
                count: doneNotes.length,
                onSelect: () => setTab("done"),
              },
              {
                id: "quick",
                label: t.documents.quickNotes,
                icon: Zap,
                active: tab === "quick",
                count: quickNotes.length,
                onSelect: () => setTab("quick"),
              },
            ]}
          />

          {tab === "quick" ? (
            <section className="quick-notes">
              <div className="quick-notes__head">
                <Zap size={15} />
                <strong>{t.documents.quickNotes}</strong>
                <span className="quick-notes__hint">{t.documents.quickNotesHint}</span>
                {quickBusy ? (
                  <span className="quick-notes__saving">
                    <Loader2 size={12} className="spin" />
                    {t.plugins.quickCapture.saving}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => onOpenSource(`${workspace}/${QUICK_CAPTURE_RELATIVE_PATH}`)}
                >
                  {t.documents.openQuickNotes}
                </button>
              </div>
              {quickNotes.length === 0 ? (
                <p className="quick-notes__empty">{t.documents.quickNotesEmpty}</p>
              ) : null}
              <div className="quick-notes__list">
                {activeQuickNotes.map((entry) => (
                  <div key={entry.id} className="quick-note quick-note--row">
                    {editingQuick?.id === entry.id ? (
                      <>
                        <input
                          className="input"
                          value={editingQuick.text}
                          autoFocus
                          onChange={(event) =>
                            setEditingQuick({ id: entry.id, text: event.target.value })
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void saveQuickEdit();
                            if (event.key === "Escape") setEditingQuick(null);
                          }}
                        />
                        <button
                          type="button"
                          className="block__icon"
                          title={t.common.confirm}
                          aria-label={t.common.confirm}
                          onClick={() => void saveQuickEdit()}
                        >
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className="block__icon"
                          title={t.common.cancel}
                          aria-label={t.common.cancel}
                          onClick={() => setEditingQuick(null)}
                        >
                          <X size={13} />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="quick-note__text">{entry.text}</span>
                        <small>{new Date(entry.createdAt).toLocaleDateString(locale)}</small>
                        <button
                          type="button"
                          className="block__icon"
                          title={t.common.edit}
                          aria-label={t.common.edit}
                          onClick={() => setEditingQuick({ id: entry.id, text: entry.text })}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="block__icon"
                          title={t.plugins.quickCapture.archive}
                          aria-label={t.plugins.quickCapture.archive}
                          onClick={() =>
                            void commitQuick(setQuickCaptureNoteArchived(quickNotes, entry.id, true))
                          }
                        >
                          <Archive size={13} />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
              {archivedQuickNotes.length > 0 ? (
                <>
                  <h3 className="quick-notes__sub">{t.plugins.quickCapture.archived}</h3>
                  <div className="quick-notes__list">
                    {archivedQuickNotes.map((entry) => (
                      <div
                        key={entry.id}
                        className="quick-note quick-note--row quick-note--archived"
                      >
                        <span className="quick-note__text">{entry.text}</span>
                        <small>{new Date(entry.createdAt).toLocaleDateString(locale)}</small>
                        <button
                          type="button"
                          className="block__icon"
                          title={t.plugins.quickCapture.restore}
                          aria-label={t.plugins.quickCapture.restore}
                          onClick={() =>
                            void commitQuick(setQuickCaptureNoteArchived(quickNotes, entry.id, false))
                          }
                        >
                          <RotateCcw size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </section>
          ) : (
            <>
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
          {!loading && !error && notes.length > 0 && !query.trim() && filteredNotes.length === 0 && (
            <EmptyState
              icon={tab === "done" ? Check : StickyNote}
              title={tab === "done" ? t.documents.notesDone : t.documents.notesOpen}
              body={
                tab === "done"
                  ? t.documents.notesDoneEmpty
                  : t.documents.noteEmptyBody
              }
            />
          )}

          {deleteError && (
            <div className="editor__banner editor__banner--error" role="alert">
              <TriangleAlert size={14} />
              <div className="editor__banner-text">
                <strong>{t.delete.errorTitle}</strong>
                <span>{deleteError}</span>
              </div>
              <button type="button" className="btn" onClick={() => setDeleteError(null)}>
                {t.common.close}
              </button>
            </div>
          )}

          <div className="notes-toolbar">
            <label className="notes-search">
              <Search size={13} />
              <input
                className="input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t.documents.notesSearch}
              />
              {query && (
                <button
                  type="button"
                  className="notes-search__clear"
                  aria-label={t.common.close}
                  onClick={() => setQuery("")}
                >
                  <X size={12} />
                </button>
              )}
            </label>
          </div>

          {!loading && !error && query.trim() && filteredNotes.length === 0 && (
            <EmptyState
              icon={Search}
              title={t.documents.notesNoResults}
              body={t.documents.notesSearch}
            />
          )}

          {!loading &&
            !error &&
            orderedGroups.map(([key, list]) => {
              const scene = key === "sin" ? null : sceneById.get(key);
              const open = !collapsedGroups.has(key);
              return (
                <section className="notes-group" key={key}>
                  <button
                    type="button"
                    className="notes-group__head"
                    aria-expanded={open}
                    onClick={() => toggleGroup(key)}
                  >
                    <ChevronDown
                      className={`chapter__chev${open ? " chapter__chev--open" : ""}`}
                      size={14}
                    />
                    <span className="notes-group__title">
                      {scene
                        ? `${scene.values.chapter ? `${t.map.chapter} ${scene.values.chapter} · ` : ""}${scene.title}`
                        : t.documents.notesNoScene}
                    </span>
                    <span className="notes-group__count">{list.length}</span>
                  </button>
                  {open && (
                    <div className="note-board">
                      {list.map((item) => {
                        const target = String(item.values.target ?? "").trim();
                        const anchorLine = String(item.values.anchorLine ?? "").trim();
                        const status = String(item.values.status ?? "open");
                        const done = status === "done";
                        return (
                          <div
                            className={`note-card${done ? " note-card--done" : ""}`}
                            key={item.id}
                          >
                            <span className="note-card__tape" aria-hidden="true" />
                            <button
                              type="button"
                              className="note-card__open"
                              onClick={() => setSelectedNoteId(item.id)}
                            >
                              <span
                                className={`note-card__title${done ? " note-card__title--done" : ""}`}
                              >
                                {item.title}
                              </span>
                              {notePreview(item.values) && (
                                <span className="note-card__body">
                                  {notePreview(item.values)}
                                </span>
                              )}
                            </button>
                            <div className="note-card__footer">
                              {scene ? (
                                <button
                                  type="button"
                                  className="note-card__scene note-card__scene--link"
                                  title={t.documents.goToScene}
                                  onClick={() => openScene(scene.id)}
                                >
                                  <span className="note-card__scene-name">
                                    {scene.values.chapter
                                      ? `${t.map.chapter} ${scene.values.chapter} · `
                                      : ""}
                                    {scene.title}
                                  </span>
                                  {anchorLine && <em>L{anchorLine}</em>}
                                </button>
                              ) : target ? (
                                <span className="note-card__scene">
                                  <span className="note-card__scene-name">{target}</span>
                                  {anchorLine && <em>L{anchorLine}</em>}
                                </span>
                              ) : null}
                              {done ? (
                                <span className="note-card__stamp">
                                  <Check size={10} />
                                  {statusLabel(status)}
                                </span>
                              ) : (
                                <span className="note-card__status">
                                  {statusLabel(status)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="note-card__delete"
                              title={t.delete.action}
                              aria-label={`${t.delete.action}: ${item.title}`}
                              onClick={() => void deleteNote(item)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}

          {!loading && !error && filteredNotes.length > limit && (
            <button
              type="button"
              className="btn notes-more"
              onClick={() => setLimit((current) => current + PAGE_SIZE)}
            >
              {t.documents.notesMore} ({filteredNotes.length - limit})
            </button>
          )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
