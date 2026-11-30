import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { Upload, X } from "lucide-react";
import type { MediaKind, MediaRole } from "../../../core/src/media.ts";
import { useI18n } from "../i18n/useI18n";
import { defaultMediaCategory, inferMediaImport, type MediaImportSpec } from "../lib/media";
import { ImageCropDialog } from "./ImageCropDialog";
import { useModalFocus } from "../hooks/useModalFocus";

type MediaImportDialogProps = {
  initialKind?: MediaKind;
  initialRole?: MediaRole;
  initialCharacterId?: string;
  initialFile?: File | null;
  busy?: boolean;
  onCancel: () => void;
  onImport: (file: File, spec: MediaImportSpec) => Promise<void>;
};

const KIND_OPTIONS: { value: MediaKind; labelKey: "background" | "character" | "audio" }[] = [
  { value: "background", labelKey: "background" },
  { value: "character", labelKey: "character" },
  { value: "audio", labelKey: "audio" },
];

const ROLE_OPTIONS: Record<MediaKind, MediaRole[]> = {
  background: ["background"],
  character: ["portrait", "sprite"],
  audio: ["music", "sfx", "voice"],
  cg: ["cg"],
  ui: ["ui"],
  font: ["font"],
  other: ["other"],
};

export function MediaImportDialog({
  initialKind = "background",
  initialRole = "background",
  initialCharacterId = "",
  initialFile = null,
  busy = false,
  onCancel,
  onImport,
}: MediaImportDialogProps) {
  const { t } = useI18n();
  const dialogRef = useModalFocus<HTMLDivElement>(() => {
    if (!busy) onCancel();
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const initialInference = initialFile
    ? inferMediaImport(initialFile.name, initialKind, initialRole, initialCharacterId)
    : null;
  const [kind, setKind] = useState<MediaKind>(initialInference?.kind ?? initialKind);
  const [role, setRole] = useState<MediaRole>(initialInference?.role ?? initialRole);
  const [slug, setSlug] = useState(initialInference?.slug ?? "");
  const [characterId, setCharacterId] = useState(initialInference?.characterId ?? initialCharacterId);
  const [variant, setVariant] = useState(initialInference?.variant ?? "neutral");
  const [title, setTitle] = useState(initialInference?.title ?? "");
  const [category, setCategory] = useState(initialInference?.category ?? defaultMediaCategory(initialKind));
  const [file, setFile] = useState<File | null>(
    initialInference?.kind === "character" && initialInference.role === "portrait" ? null : initialFile,
  );
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialFile) return;
    const inferred = inferMediaImport(initialFile.name, initialKind, initialRole, initialCharacterId);
    setKind(inferred.kind);
    setRole(inferred.role);
    setSlug(inferred.slug ?? "");
    setCharacterId(inferred.characterId ?? "");
    setVariant(inferred.variant ?? "neutral");
    setTitle(inferred.title ?? "");
    setCategory(inferred.category ?? defaultMediaCategory(inferred.kind));
    if (inferred.kind === "character" && inferred.role === "portrait") setCropFile(initialFile);
    else setFile(initialFile);
  }, [initialFile]);

  const changeKind = (next: MediaKind) => {
    setKind(next);
    setRole(ROLE_OPTIONS[next][0]);
    setCategory(defaultMediaCategory(next));
    setError(null);
  };

  const acceptFile = (next: File | undefined) => {
    if (!next) return;
    const inferred = inferMediaImport(next.name, kind, role, characterId);
    setError(null);
    setKind(inferred.kind);
    setRole(inferred.role);
    setSlug(inferred.slug ?? "");
    setCharacterId(inferred.characterId ?? "");
    setVariant(inferred.variant ?? "neutral");
    setTitle(inferred.title ?? "");
    setCategory(inferred.category ?? defaultMediaCategory(inferred.kind));
    if (inferred.kind === "character" && inferred.role === "portrait") setCropFile(next);
    else setFile(next);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!busy) acceptFile(event.dataTransfer.files[0]);
  };

  const submit = async () => {
    if (!file) {
      setError(t.media.importFileRequired);
      return;
    }
    if ((kind === "background" || kind === "audio") && !slug.trim()) {
      setError(t.media.importSlugRequired);
      return;
    }
    if (kind === "character" && !characterId.trim()) {
      setError(t.media.importCharacterRequired);
      return;
    }
    setError(null);
    await onImport(file, {
      kind,
      role,
      slug: slug.trim(),
      characterId: characterId.trim() || undefined,
      variant: variant.trim() || undefined,
      title: title.trim() || undefined,
      category,
    });
  };

  const cropDialog = cropFile ? (
    <ImageCropDialog
      file={cropFile}
      busy={busy}
      onCancel={() => setCropFile(null)}
      onConfirm={(cropped) => {
        setFile(cropped);
        setCropFile(null);
      }}
    />
  ) : null;

  return createPortal(
    <>
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}>
        <div ref={dialogRef} className="media-dialog" role="dialog" aria-modal="true" aria-label={t.media.importTitle}>
          <header className="media-dialog__head">
            <div>
              <strong>{t.media.importTitle}</strong>
              <p>{t.media.importHint}</p>
            </div>
            <button type="button" className="icon-btn" onClick={onCancel} disabled={busy} aria-label={t.common.close}>
              <X size={15} />
            </button>
          </header>

          <div
            className={`media-import-drop${dragging ? " media-import-drop--active" : ""}`}
            onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <input
              ref={inputRef}
              type="file"
              className="image-dropzone__input"
              accept={kind === "audio" ? "audio/*,.ogg,.mp3,.wav,.m4a,.aac,.flac,.opus,.webm" : "image/*,.png,.jpg,.jpeg,.webp,.gif"}
              disabled={busy}
              onChange={(event) => { acceptFile(event.target.files?.[0]); event.target.value = ""; }}
            />
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Upload size={14} />
              {t.media.chooseFile}
            </button>
            <span>{file ? file.name : t.media.dropFile}</span>
          </div>

          <div className="media-dialog__grid">
            <label className="field">
              <span>{t.media.kind}</span>
              <select value={kind} disabled={busy} onChange={(event) => changeKind(event.target.value as MediaKind)}>
                {KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{t.media[option.labelKey]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.media.role}</span>
              <select value={role} disabled={busy} onChange={(event) => setRole(event.target.value as MediaRole)}>
                {ROLE_OPTIONS[kind].map((option) => (
                  <option key={option} value={option}>{t.media.roles[option]}</option>
                ))}
              </select>
            </label>
            {(kind === "background" || kind === "audio") && (
              <label className="field">
                <span>{t.media.slug}</span>
                <input value={slug} disabled={busy} onChange={(event) => setSlug(event.target.value)} placeholder={t.media.slugPlaceholder} />
              </label>
            )}
            {kind === "character" && (
              <label className="field">
                <span>{t.media.characterId}</span>
                <input value={characterId} disabled={busy} onChange={(event) => setCharacterId(event.target.value)} placeholder={t.media.characterIdPlaceholder} />
              </label>
            )}
            {kind === "character" && role === "sprite" && (
              <label className="field">
                <span>{t.media.variant}</span>
                <input value={variant} disabled={busy} onChange={(event) => setVariant(event.target.value)} placeholder={t.media.variantPlaceholder} />
              </label>
            )}
            <details className="media-import-advanced">
              <summary>{t.media.moreOptions}</summary>
              <div className="media-dialog__grid">
                <label className="field">
                  <span>{t.media.titleField}</span>
                  <input value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label className="field">
                  <span>{t.media.category}</span>
                  <input value={category} disabled={busy} onChange={(event) => setCategory(event.target.value)} />
                </label>
              </div>
            </details>
          </div>

          {error && <div className="create-form__error" role="alert">{error}</div>}
          <footer className="media-dialog__actions">
            <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>{t.common.cancel}</button>
            <button type="button" className="btn btn--primary" onClick={() => void submit()} disabled={busy || !file}>
              <Upload size={14} />
              {busy ? t.media.importing : t.media.importAction}
            </button>
          </footer>
        </div>
      </div>
      {cropDialog}
    </>,
    document.body,
  );
}
