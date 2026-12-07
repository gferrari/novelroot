import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Copy,
  Image as ImageIcon,
  LayoutGrid,
  MapPin,
  RefreshCw,
  Save,
  Search,
  TriangleAlert,
  Upload,
  Users,
  Volume2,
} from "lucide-react";
import { type MediaAsset, type MediaKind, type MediaRole } from "../../../core/src/media.ts";
import { EmptyState } from "../components/EmptyState";
import { AssignBackgroundDialog } from "../components/AssignBackgroundDialog";
import { MediaAssetPreview } from "../components/MediaAssetPreview";
import { MediaUsage } from "../components/MediaUsage";
import { MediaImportDialog } from "../components/MediaImportDialog";
import { ImageCropDialog } from "../components/ImageCropDialog";
import { useConfirm } from "../components/ConfirmProvider";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useI18n } from "../i18n/useI18n";
import { filterMediaAssets, type MediaImportSpec } from "../lib/media";
import { copyText } from "../lib/tauri";
import { useStatus } from "../state/status";

type MediaViewProps = {
  workspace: string;
  active: boolean;
  resetSignal: number;
  onOpenPath?: (path: string) => void;
};

type Filter = "all" | "background" | "character" | "audio";
type ImportState = {
  kind: MediaKind;
  role: MediaRole;
  characterId?: string;
  file: File | null;
};

export function MediaView({ workspace, active, resetSignal, onOpenPath }: MediaViewProps) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const { resetStatus } = useStatus();
  const library = useMediaLibrary(workspace);
  const replaceInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MediaAsset | null>(null);
  const [importState, setImportState] = useState<ImportState | null>(null);
  const [replaceCandidate, setReplaceCandidate] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<MediaAsset | null>(null);
  const [assignmentNote, setAssignmentNote] = useState<string | null>(null);

  const selected = library.assets.find((asset) => asset.id === selectedId) ?? null;
  const tags = useMemo(
    () => [...new Set(library.assets.flatMap((asset) => asset.tags))].sort((a, b) => a.localeCompare(b, locale)),
    [library.assets, locale],
  );
  const categories = useMemo(
    () => [...new Set(library.assets.map((asset) => asset.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale)),
    [library.assets, locale],
  );
  const filtered = useMemo(
    () => filterMediaAssets(library.assets, {
      query,
      tags: tag ? [tag] : [],
      category,
      kind: filter === "all" ? undefined : filter,
    }),
    [category, filter, library.assets, query, tag],
  );

  useEffect(() => {
    setDraft(selected ? { ...selected, tags: [...selected.tags] } : null);
  }, [selected]);

  useEffect(() => {
    if (active) resetStatus();
  }, [active, resetStatus]);

  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedId(null);
    setFilter("all");
    setQuery("");
    setTag("");
    setCategory("");
  }, [resetSignal]);

  const openImport = useCallback((file: File | null = null) => {
    const kind: MediaKind = filter === "all"
      ? file?.type.startsWith("audio/") ? "audio" : "background"
      : filter;
    const role: MediaRole = kind === "audio" ? "music" : kind === "character" ? "portrait" : "background";
    setImportState({ kind, role, file });
  }, [filter]);

  useEffect(() => {
    if (!active) return;
    const hasFiles = (event: globalThis.DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const onDragEnter = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
    };
    const onDragLeave = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const onDrop = (event: globalThis.DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (library.busy || importState) return;
      const file = event.dataTransfer?.files[0];
      if (file) openImport(file);
    };
    const onPaste = (event: ClipboardEvent) => {
      if (library.busy || importState) return;
      const file = event.clipboardData?.files[0];
      if (!file) return;
      event.preventDefault();
      openImport(file);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || target?.matches("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      searchInput.current?.focus();
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
    };
  }, [active, importState, library.busy, openImport]);

  const importFile = async (file: File, spec: MediaImportSpec) => {
    const asset = await library.importFile(file, spec);
    if (asset) {
      setSelectedId(asset.id);
      setImportState(null);
    }
  };

  const copyId = async (id: string) => {
    try {
      await copyText(id);
      setCopiedId(id);
    } catch {
      setCopiedId(null);
    }
  };

  useEffect(() => {
    if (!selectedId) return;
    const card = document.querySelector<HTMLElement>(`[data-media-id="${selectedId}"]`);
    card?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const saveDraft = async () => {
    if (!draft) return;
    await library.updateMetadata(draft);
  };

  const replace = async (file: File) => {
    if (!selected) return;
    if (await library.replaceFile(selected, file)) setReplaceCandidate(null);
  };

  const archive = async () => {
    if (!selected) return;
    const accepted = await confirm({
      title: t.media.archive,
      body: t.media.archiveConfirm,
      confirmLabel: t.media.archive,
      tone: "danger",
    });
    if (!accepted) return;
    if (await library.archive(selected)) setSelectedId(null);
  };

  const cropDialog = replaceCandidate && selected?.kind === "character" && selected.role === "portrait" ? (
    <ImageCropDialog
      file={replaceCandidate}
      busy={library.busy}
      onCancel={() => setReplaceCandidate(null)}
      onConfirm={(file) => void replace(file)}
    />
  ) : null;

  return (
    <section className="view" key="media">
      <div className="view__scroll">
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.media.title}</h1>
              <p className="view__subtitle">{t.media.subtitle}</p>
            </div>
            <span className="view__count">{t.media.count(library.assets.length)}</span>
            <button type="button" className="btn btn--primary" onClick={() => openImport()} disabled={library.busy}>
              <Upload size={14} />
              {t.media.import}
            </button>
          </div>

          {library.rebuilt && (
            <div className="editor__banner" role="status">
              <TriangleAlert size={14} />
              <div className="editor__banner-text">
                <strong>{t.media.rebuiltTitle}</strong>
                <span>{t.media.rebuiltBody}</span>
              </div>
            </div>
          )}
          {library.error && (
            <div className="editor__banner editor__banner--error" role="alert">
              <TriangleAlert size={14} />
              <div className="editor__banner-text">
                <strong>{library.conflict ? t.media.conflictTitle : t.list.errorTitle}</strong>
                <span>{library.error}</span>
              </div>
              <button type="button" className="btn" onClick={() => void library.refresh()}>{t.media.reload}</button>
            </div>
          )}
          {assignmentNote && (
            <div className="editor__banner" role="status">
              <MapPin size={14} />
              <div className="editor__banner-text">
                <strong>{t.media.assignedTitle}</strong>
                <span>{assignmentNote}</span>
              </div>
              <button type="button" className="btn" onClick={() => setAssignmentNote(null)}>{t.common.close}</button>
            </div>
          )}
          <div className="media-toolbar">
            <div className="media-tabs" role="tablist" aria-label={t.media.title}>
              {([
                ["all", t.media.all, LayoutGrid],
                ["background", t.media.background, ImageIcon],
                ["character", t.media.character, Users],
                ["audio", t.media.audio, Volume2],
              ] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={filter === id ? "active" : ""}
                  onClick={() => setFilter(id)}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>
            <label className="media-search">
              <Search size={14} />
              <input ref={searchInput} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.media.search} />
            </label>
            <select value={tag} onChange={(event) => setTag(event.target.value)} aria-label={t.media.tagFilter}>
              <option value="">{t.media.allTags}</option>
              {tags.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label={t.media.categoryFilter}>
              <option value="">{t.media.allCategories}</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </div>

          <div className="media-layout">
            <div className="media-grid-wrap">
              {library.loading ? (
                <div className="split__hint">{t.media.loading}</div>
              ) : filtered.length === 0 ? (
                <EmptyState
                  icon={ImageIcon}
                  title={library.assets.length === 0 ? t.media.emptyTitle : t.media.noResults}
                  body={library.assets.length === 0 ? t.media.emptyBody : t.media.search}
                />
              ) : (
                <div className="media-grid">
                  {filtered.map((asset) => (
                    <button
                      type="button"
                      key={asset.id}
                      data-media-id={asset.id}
                      className={`media-card${selectedId === asset.id ? " media-card--selected" : ""}`}
                      onClick={() => setSelectedId(asset.id)}
                    >
                      <MediaAssetPreview workspace={workspace} asset={asset} />
                      <span className="media-card__body">
                        <strong>{asset.title}</strong>
                        <span>{asset.id}</span>
                        <span className="media-card__meta">
                          {asset.category && <span>{asset.category}</span>}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selected && draft ? (
              <aside className="media-detail">
                <div className="media-detail__head">
                  <strong>{t.media.detail}</strong>
                  <div className="media-copy-id">
                    <code>{draft.id}</code>
                    <button type="button" className="icon-btn" onClick={() => void copyId(draft.id)} title={copiedId === draft.id ? t.media.copied : t.media.copyId} aria-label={copiedId === draft.id ? t.media.copied : t.media.copyId}>
                      <Copy size={12} />
                    </button>
                  </div>
                </div>
                <MediaAssetPreview workspace={workspace} asset={selected} size="large" />
                <label className="field">
                  <span>{t.media.titleField}</span>
                  <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
                </label>
                <label className="field">
                  <span>{t.media.tags}</span>
                  <input value={draft.tags.join(", ")} onChange={(event) => setDraft({ ...draft, tags: event.target.value.split(",") })} />
                  <small>{t.media.tagsHint}</small>
                </label>
                <label className="field">
                  <span>{t.media.category}</span>
                  <input value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} />
                </label>
                <label className="field">
                  <span>{t.media.source}</span>
                  <input value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} />
                </label>
                <label className="field">
                  <span>{t.media.license}</span>
                  <input value={draft.license} onChange={(event) => setDraft({ ...draft, license: event.target.value })} />
                </label>
                <dl className="media-detail__meta">
                  <div><dt>{t.media.id}</dt><dd><code>{draft.id}</code></dd></div>
                  <div><dt>{t.media.file}</dt><dd><code>{draft.file}</code></dd></div>
                  {draft.width && draft.height && <div><dt>{t.media.dimensions}</dt><dd>{draft.width} × {draft.height}</dd></div>}
                  <div><dt>{t.media.updated}</dt><dd>{new Date(draft.updatedAt).toLocaleString(locale)}</dd></div>
                </dl>
                <MediaUsage
                  workspace={workspace}
                  assetId={selected.id}
                  kind={selected.kind}
                  onOpenPath={onOpenPath}
                />
                <input
                  ref={replaceInput}
                  type="file"
                  className="image-dropzone__input"
                  accept={selected.kind === "audio" ? "audio/*,.ogg,.mp3,.wav,.m4a,.aac,.flac,.opus,.webm" : "image/*,.png,.jpg,.jpeg,.webp,.gif"}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      if (selected.kind === "character" && selected.role === "portrait") setReplaceCandidate(file);
                      else void replace(file);
                    }
                    event.target.value = "";
                  }}
                />
                <div className="media-detail__actions">
                  <button type="button" className="btn btn--primary" onClick={() => void saveDraft()} disabled={library.busy}>
                    <Save size={14} />
                    {library.busy ? t.media.saving : t.media.save}
                  </button>
                  {(selected.kind === "background" || selected.kind === "cg") && (
                    <button type="button" className="btn btn--ghost" onClick={() => setAssignTarget(selected)} disabled={library.busy}>
                      <MapPin size={14} />
                      {t.media.assignLocation}
                    </button>
                  )}
                  <button type="button" className="btn btn--ghost" onClick={() => replaceInput.current?.click()} disabled={library.busy}>
                    <RefreshCw size={14} />
                    {t.media.replace}
                  </button>
                  <button type="button" className="btn btn--ghost detail-danger" onClick={() => void archive()} disabled={library.busy}>
                    <Archive size={14} />
                    {t.media.archive}
                  </button>
                </div>
              </aside>
            ) : (
              <aside className="media-detail media-detail--empty">
                <div className="media-detail__empty">
                  <span className="media-detail__empty-icon"><ImageIcon size={30} /></span>
                  <strong>{t.media.selectAssetTitle}</strong>
                  <span>{t.media.selectAssetBody}</span>
                </div>
              </aside>
            )}
          </div>
        </div>
      </div>

      {dragging && createPortal(
        <div className="media-drop-overlay">
          <div className="media-drop-overlay__card">
            <Upload size={34} />
            <strong>{t.media.dropToImport}</strong>
            <span>{t.media.dropFile}</span>
          </div>
        </div>,
        document.body,
      )}

      {importState && (
        <MediaImportDialog
          initialKind={importState.kind}
          initialRole={importState.role}
          initialCharacterId={importState.characterId}
          initialFile={importState.file}
          busy={library.busy}
          onCancel={() => setImportState(null)}
          onImport={importFile}
        />
      )}
      {assignTarget && (
        <AssignBackgroundDialog
          workspace={workspace}
          asset={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={(location) => {
            setAssignTarget(null);
            setAssignmentNote(location.title);
          }}
        />
      )}
      {cropDialog}
    </section>
  );
}
