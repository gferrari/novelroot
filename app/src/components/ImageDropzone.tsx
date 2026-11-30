import { useEffect, useRef, useState, type DragEvent } from "react";
import { ImagePlus, RefreshCw, Trash2, UserRound } from "lucide-react";
import { mediaIdFromInput, resolveMediaReference } from "../../../core/src/media.ts";
import { useI18n } from "../i18n/useI18n";
import { BackendError } from "../lib/backendError";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { isDesktop, readMediaAsset } from "../lib/tauri";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { mediaReferenceValue } from "../lib/media";
import { ImageCropDialog } from "./ImageCropDialog";
import { MediaPicker } from "./MediaPicker";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif";
const EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

function extensionOf(name: string): string {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

function mimeOf(file: File): string {
  if (file.type) return file.type;
  const extension = extensionOf(file.name);
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  return `image/${extension || "png"}`;
}

type ImageDropzoneProps = {
  workspace: string;
  kind: "character" | "location";
  entityId: string;
  name: string;
  value: string;
  disabled?: boolean;
  variant?: "dropzone" | "portrait";
  onChange: (relativePath: string) => Promise<void>;
};

export function ImageDropzone({
  workspace,
  kind,
  entityId,
  name,
  value,
  disabled,
  variant = "dropzone",
  onChange,
}: ImageDropzoneProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const inputRef = useRef<HTMLInputElement>(null);
  const library = useMediaLibrary(workspace);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const desktop = isDesktop();
  const busy = disabled || library.busy;
  const referenceKind = kind === "character" ? "portrait" : "background";
  const resolved = resolveMediaReference(library.assets, value, referenceKind);
  const previewPath = resolved?.file ?? (value.startsWith("media/") ? value : "");

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    if (!previewPath) return;
    void readMediaAsset(workspace, previewPath)
      .then((asset) => {
        if (!cancelled) setPreview(`data:${asset.mime};base64,${asset.dataBase64}`);
      })
      .catch(() => {
        // Missing references keep the placeholder.
      });
    return () => {
      cancelled = true;
    };
  }, [previewPath, workspace]);

  const importFile = async (file: File): Promise<boolean> => {
    setError(null);
    try {
      const spec = kind === "character"
        ? { kind: "character" as const, role: "portrait" as const, characterId: entityId, title: name, category: "Personajes" }
        : { kind: "background" as const, role: "background" as const, slug: entityId, title: name, category: "Fondos" };
      const conventionalId = mediaIdFromInput(spec);
      const existing = library.assets.find((asset) => asset.id === conventionalId);
      if (kind === "character" && existing) {
        const replaced = await library.replaceFile(existing, file);
        if (!replaced) return false;
        setPreview(`data:${mimeOf(file)};base64,${await fileToBase64(file)}`);
        await onChange(mediaReferenceValue(existing, kind === "character" ? "portrait" : "background"));
      } else {
        const asset = await library.importFile(file, spec);
        if (!asset) return false;
        setPreview(`data:${mimeOf(file)};base64,${await fileToBase64(file)}`);
        await onChange(mediaReferenceValue(asset, kind === "character" ? "portrait" : "background"));
      }
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    }
  };

  const handleFile = async (file: File) => {
    const extension = extensionOf(file.name);
    if (!file.type.startsWith("image/") || !EXTENSIONS.has(extension)) {
      setError(t.images.invalidType);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(t.images.tooLarge);
      return;
    }
    if (kind === "character") {
      setCropFile(file);
      return;
    }
    await importFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy || !desktop) return;
    const file = event.dataTransfer.files[0];
    if (file) void handleFile(file);
  };

  const cropDialog = cropFile ? (
    <ImageCropDialog
      file={cropFile}
      busy={busy}
      onCancel={() => {
        if (!busy) setCropFile(null);
      }}
      onConfirm={async (cropped) => {
        const saved = await importFile(cropped);
        if (saved) setCropFile(null);
      }}
    />
  ) : null;

  const picker = pickerOpen ? (
    <MediaPicker
      workspace={workspace}
      allowedKinds={kind === "character" ? ["character"] : ["background", "cg"]}
      allowedRoles={kind === "character" ? ["portrait"] : ["background"]}
      onClose={() => setPickerOpen(false)}
      onSelect={(asset) => {
        void onChange(mediaReferenceValue(asset, kind === "character" ? "portrait" : "background"));
        setPickerOpen(false);
      }}
    />
  ) : null;

  if (variant === "portrait") {
    return (
      <>
        <div
          className={`image-dropzone image-dropzone--portrait image-dropzone--${kind}${
            preview ? " image-dropzone--has-image" : ""
          }${dragging ? " image-dropzone--dragging" : ""}`}
          onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            ref={inputRef}
            className="image-dropzone__input"
            type="file"
            accept={ACCEPT}
            disabled={busy || !desktop}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="image-dropzone__pick image-dropzone__pick--portrait"
            disabled={busy || !desktop}
            onClick={() => inputRef.current?.click()}
            aria-label={preview ? t.images.change : t.images.choose}
            title={preview ? t.images.change : t.images.choose}
          >
            {preview ? <img src={preview} alt={name} /> : (
              <span className="image-dropzone__portrait-placeholder"><UserRound size={30} /></span>
            )}
            <span className="image-dropzone__change"><RefreshCw size={11} />{preview ? t.images.change : t.images.choose}</span>
            {busy && <span className="image-dropzone__busy"><RefreshCw size={16} />{t.images.working}</span>}
          </button>
          <button type="button" className="btn btn--ghost image-dropzone__media" disabled={busy || !desktop} onClick={() => setPickerOpen(true)}>
            {t.media.pickerTitle}
          </button>
          {error && <div className="image-dropzone__error">{error}</div>}
        </div>
        {cropDialog}
        {picker}
      </>
    );
  }

  return (
    <>
      <div
        className={`image-dropzone image-dropzone--${kind}${preview ? " image-dropzone--has-image" : ""}${dragging ? " image-dropzone--dragging" : ""}`}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          className="image-dropzone__input"
          type="file"
          accept={ACCEPT}
          disabled={busy || !desktop}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          className="image-dropzone__pick"
          disabled={busy || !desktop}
          onClick={() => inputRef.current?.click()}
          aria-label={preview ? t.images.change : t.images.choose}
        >
          {preview ? <img src={preview} alt={name} /> : (
            <span className="image-dropzone__placeholder"><ImagePlus size={22} /><strong>{t.images.drop}</strong><span>{t.images.orChoose}</span></span>
          )}
          {busy && <span className="image-dropzone__busy"><RefreshCw size={16} />{t.images.working}</span>}
        </button>
        <div className="image-dropzone__actions">
          <button type="button" className="btn btn--ghost" disabled={busy || !desktop} onClick={() => setPickerOpen(true)}>
            {t.media.pickerTitle}
          </button>
          {value && (
            <button
              type="button"
              className="image-dropzone__remove"
              disabled={busy || !desktop}
              onClick={() => void onChange("")}
              aria-label={t.images.remove}
              title={t.images.remove}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
        {error && <div className="image-dropzone__error">{error}</div>}
      </div>
      {cropDialog}
      {picker}
    </>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new BackendError("readFailed", "No se pudo leer la imagen."));
    reader.readAsDataURL(file);
  });
}

type AssetPreviewProps = {
  workspace: string;
  value: string;
  alt: string;
  className?: string;
};

export function AssetPreview({ workspace, value, alt, className = "" }: AssetPreviewProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const assetValue = value.startsWith("media/") ? value : "";

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    if (!assetValue) return;
    void readMediaAsset(workspace, assetValue)
      .then((asset) => {
        if (!cancelled) setPreview(`data:${asset.mime};base64,${asset.dataBase64}`);
      })
      .catch(() => {
        // Missing asset: keep the placeholder.
      });
    return () => { cancelled = true; };
  }, [assetValue, workspace]);

  return <span className={`asset-preview ${className}`}>{preview ? <img src={preview} alt={alt} /> : <ImagePlus size={22} />}</span>;
}

type PortraitThumbProps = {
  workspace: string;
  value: string;
  name: string;
};

export function PortraitThumb({ workspace, value, name }: PortraitThumbProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const assetValue = value.startsWith("media/") ? value : "";

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    if (!assetValue) return;
    void readMediaAsset(workspace, assetValue)
      .then((asset) => {
        if (!cancelled) setPreview(`data:${asset.mime};base64,${asset.dataBase64}`);
      })
      .catch(() => {
        // Missing portrait: keep the silhouette.
      });
    return () => { cancelled = true; };
  }, [assetValue, workspace]);

  return <span className="character-portrait">{preview ? <img src={preview} alt={name} /> : <UserRound />}</span>;
}
