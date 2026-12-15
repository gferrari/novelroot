import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Check,
  Copy,
  Loader2,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useConfirm } from "../../components/ConfirmProvider";
import { useI18n, type Locale } from "../../i18n/useI18n";
import { copyText, readText, saveText, writeNewText, type FileDoc } from "../../lib/tauri";
import { isBackendError } from "../../lib/backendError";
import { useBackendErrorFormatter } from "../../hooks/useBackendError";
import { useWorkspaceRefresh } from "../../hooks/useWorkspaceRefresh";
import {
  QUICK_CAPTURE_RELATIVE_PATH,
  addQuickCaptureNote,
  parseQuickCaptureMarkdown,
  removeArchivedQuickCaptureNotes,
  serializeQuickCaptureMarkdown,
  setQuickCaptureNoteArchived,
  type QuickCaptureNote,
} from "./storage";
import type { PluginWidgetProps } from "../types";

function formatNoteTime(value: string, locale: Locale): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function QuickCaptureWidget({ workspace, settings }: PluginWidgetProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const confirm = useConfirm();
  const [notes, setNotes] = useState<QuickCaptureNote[]>([]);
  const [doc, setDoc] = useState<FileDoc | null>(null);
  const [draft, setDraft] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `${workspace}/${QUICK_CAPTURE_RELATIVE_PATH}`;
  const draftRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the text up to a few lines, so a longer capture stays readable.
  useEffect(() => {
    const element = draftRef.current;
    if (!element) return;
    element.style.height = "auto";
    const next = Math.min(element.scrollHeight, 120);
    element.style.height = `${next}px`;
    // Only scroll once the text no longer fits in the capped box.
    element.style.overflowY = element.scrollHeight > 120 ? "auto" : "hidden";
  }, [draft]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await readText(path);
      setDoc(loaded);
      setNotes(parseQuickCaptureMarkdown(loaded.content));
    } catch (reason) {
      if (isBackendError(reason, "notFound")) {
        setDoc(null);
        setNotes([]);
      } else {
        setError(errorMessage(reason));
      }
    } finally {
      setLoading(false);
    }
  }, [errorMessage, path]);

  useEffect(() => {
    setDraft("");
    setShowArchived(false);
    void reload();
  }, [reload]);

  // A sync can bring quick notes from another device: reload then too.
  useWorkspaceRefresh(reload);

  const commit = useCallback(async (next: QuickCaptureNote[]): Promise<boolean> => {
    if (busy || loading) return false;
    const previous = notes;
    // Show the change at once; the disk write happens behind it.
    setNotes(next);
    setBusy(true);
    setError(null);
    try {
      const content = serializeQuickCaptureMarkdown(next);
      let nextDoc: FileDoc;
      if (doc) {
        const outcome = await saveText(path, content, doc.mtimeMs);
        if (outcome.kind === "conflict") {
          setError(t.plugins.quickCapture.conflict);
          return false;
        }
        nextDoc = { path, content, mtimeMs: outcome.mtimeMs, size: content.length };
      } else {
        nextDoc = await writeNewText(path, content);
      }
      setNotes(next);
      setDoc(nextDoc);
      return true;
    } catch (reason) {
      setNotes(previous);
      setError(errorMessage(reason));
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, doc, errorMessage, loading, notes, path, t]);

  const active = useMemo(() => notes.filter((note) => !note.archived), [notes]);
  const archived = useMemo(() => notes.filter((note) => note.archived), [notes]);
  // The sidebar shows a few; the rest stay in the file and in the Notes tab.
  const sidebarLimit = Math.min(10, Math.max(1, Number(settings.sidebarLimit) || 5));
  const visible = showArchived ? archived : active.slice(0, sidebarLimit);
  const hiddenCount = showArchived ? 0 : active.length - visible.length;

  // Leaving the archived view empty would hide the way back.
  useEffect(() => {
    if (showArchived && archived.length === 0) setShowArchived(false);
  }, [archived.length, showArchived]);

  const add = () => {
    const text = draft.trim();
    if (!text || busy || loading) return;
    const next = addQuickCaptureNote(notes, text);
    setDraft("");
    void commit(next);
  };

  const copy = async (id: string, text: string) => {
    try {
      await copyText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => current === id ? null : current), 1200);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const clearArchived = async () => {
    if (archived.length === 0) return;
    const accepted = await confirm({
      title: t.plugins.quickCapture.clearTitle,
      body: t.plugins.quickCapture.clearBody(archived.length),
      confirmLabel: t.plugins.quickCapture.clear,
      tone: "danger",
    });
    if (!accepted) return;
    void commit(removeArchivedQuickCaptureNotes(notes));
  };

  return (
    <section className="quick-capture-widget" aria-label={t.plugins.quickCapture.aria}>
      <header className="quick-capture-widget__head">
        <span><StickyNote size={13} />{t.plugins.quickCapture.name}</span>
        {(archived.length > 0 || showArchived) && (
          <button
            type="button"
            className={showArchived ? "active" : ""}
            onClick={() => setShowArchived((current) => !current)}
            title={showArchived ? t.plugins.quickCapture.showActive : t.plugins.quickCapture.showArchived(archived.length)}
          >
            {showArchived ? t.plugins.quickCapture.active : `${t.plugins.quickCapture.archived} ${archived.length}`}
          </button>
        )}
      </header>

      <div className="quick-capture-widget__add">
        <textarea
          ref={draftRef}
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter adds; Shift+Enter keeps a line break.
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            add();
          }}
          placeholder={t.plugins.quickCapture.placeholder}
          aria-label={t.plugins.quickCapture.placeholder}
          disabled={busy || loading}
        />
        <button type="button" className={`quick-capture-widget__send${draft.trim() ? " is-visible" : ""}`} onClick={add} disabled={!draft.trim() || busy || loading} title={t.plugins.quickCapture.add} aria-label={t.plugins.quickCapture.add}>
          <Plus size={14} />
        </button>
      </div>

      {error && (
        <div className="quick-capture-widget__error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void reload()}>{t.plugins.quickCapture.reload}</button>
        </div>
      )}

      <div className="quick-capture-widget__list">
        {loading ? (
          <p className="quick-capture-widget__empty">{t.plugins.quickCapture.loading}</p>
        ) : visible.length === 0 ? (
          <p className="quick-capture-widget__empty">
            {showArchived ? t.plugins.quickCapture.emptyArchived : t.plugins.quickCapture.empty}
          </p>
        ) : (
          visible.map((note) => (
            <article className="quick-capture-note" key={note.id}>
              <p>{note.text}</p>
              <footer>
                <time dateTime={note.createdAt}>{formatNoteTime(note.createdAt, locale)}</time>
                <span>
                  <button type="button" className="icon-btn" onClick={() => void copy(note.id, note.text)} title={copiedId === note.id ? t.plugins.quickCapture.copied : t.plugins.quickCapture.copy} aria-label={t.plugins.quickCapture.copy}>
                    {copiedId === note.id ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || loading}
                    onClick={() => void commit(setQuickCaptureNoteArchived(notes, note.id, !note.archived))}
                    title={note.archived ? t.plugins.quickCapture.restore : t.plugins.quickCapture.archive}
                    aria-label={note.archived ? t.plugins.quickCapture.restore : t.plugins.quickCapture.archive}
                  >
                    {note.archived ? <RotateCcw size={12} /> : <Archive size={12} />}
                  </button>
                </span>
              </footer>
            </article>
          ))
        )}
      </div>

      {busy && (
        <span className="quick-capture-widget__saving">
          <Loader2 size={11} className="spin" />
          {t.plugins.quickCapture.saving}
        </span>
      )}

      {hiddenCount > 0 && (
        <span className="quick-capture-widget__more">{t.plugins.quickCapture.more(hiddenCount)}</span>
      )}

      {showArchived && archived.length > 0 && (
        <button type="button" className="quick-capture-widget__clear" onClick={() => void clearArchived()} disabled={busy || loading}>
          <Trash2 size={12} />
          {t.plugins.quickCapture.clear}
        </button>
      )}
      <span className="quick-capture-widget__path" title={QUICK_CAPTURE_RELATIVE_PATH}>
        {QUICK_CAPTURE_RELATIVE_PATH}
      </span>
    </section>
  );
}
