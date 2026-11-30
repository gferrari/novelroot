import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Search, Upload, X } from "lucide-react";
import type { MediaAsset, MediaKind, MediaRole } from "../../../core/src/media.ts";
import { MediaAssetPreview } from "./MediaAssetPreview";
import { MediaImportDialog } from "./MediaImportDialog";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useI18n } from "../i18n/useI18n";
import { filterMediaAssets, type MediaImportSpec } from "../lib/media";
import { copyText } from "../lib/tauri";
import { useModalFocus } from "../hooks/useModalFocus";

type MediaPickerProps = {
  workspace: string;
  allowedKinds?: MediaKind[];
  allowedRoles?: MediaRole[];
  onSelect: (asset: MediaAsset) => void;
  onClose: () => void;
};

const ALL_KINDS: MediaKind[] = ["background", "character", "audio"];
const ALL_ROLES: MediaRole[] = ["background", "portrait", "sprite", "music", "sfx", "voice"];

export function MediaPicker({
  workspace,
  allowedKinds = ALL_KINDS,
  allowedRoles = ALL_ROLES,
  onSelect,
  onClose,
}: MediaPickerProps) {
  const { t } = useI18n();
  const library = useMediaLibrary(workspace);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<MediaKind | "">(allowedKinds.length === 1 ? allowedKinds[0] : "");
  const [role, setRole] = useState<MediaRole | "">(allowedRoles.length === 1 ? allowedRoles[0] : "");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const dialogRef = useModalFocus<HTMLDivElement>(() => {
    if (!library.busy) onClose();
  });

  const assets = useMemo(
    () => filterMediaAssets(library.assets, { query, kind: kind || undefined, role: role || undefined }).filter(
      (asset) => allowedKinds.includes(asset.kind) && allowedRoles.includes(asset.role),
    ),
    [allowedKinds, allowedRoles, kind, library.assets, query, role],
  );
  const selected = assets.find((asset) => asset.id === selectedId) ?? null;

  const importFile = async (file: File, spec: MediaImportSpec) => {
    const asset = await library.importFile(file, spec);
    if (asset) {
      setSelectedId(asset.id);
      setKind(asset.kind);
      setRole(asset.role);
      setImporting(false);
    }
  };

  return createPortal(
    <>
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !library.busy) onClose();
      }}>
        <div ref={dialogRef} className="media-picker" role="dialog" aria-modal="true" aria-label={t.media.pickerTitle}>
          <header className="media-dialog__head">
            <div>
              <strong>{t.media.pickerTitle}</strong>
              <p>{t.media.pickerHint}</p>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} disabled={library.busy} aria-label={t.common.close}>
              <X size={15} />
            </button>
          </header>

          <div className="media-picker__filters">
            <label className="media-search">
              <Search size={14} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.media.search} autoFocus />
            </label>
            <select value={kind} onChange={(event) => setKind(event.target.value as MediaKind | "")} aria-label={t.media.kind}>
              <option value="">{t.media.pickerKind}</option>
              {allowedKinds.map((item) => <option key={item} value={item}>{t.media.kinds[item]}</option>)}
            </select>
            <select value={role} onChange={(event) => setRole(event.target.value as MediaRole | "")} aria-label={t.media.role}>
              <option value="">{t.media.pickerRole}</option>
              {allowedRoles.map((item) => <option key={item} value={item}>{t.media.roles[item]}</option>)}
            </select>
          </div>

          {library.error && <div className="create-form__error" role="alert">{library.error}</div>}
          <div className="media-picker__body">
            <div className="media-picker__grid">
              {library.loading ? (
                <div className="split__hint">{t.media.loading}</div>
              ) : assets.length === 0 ? (
                <div className="media-picker__empty">{t.media.pickerEmpty}</div>
              ) : (
                assets.map((asset) => (
                  <button
                    type="button"
                    key={asset.id}
                    className={`media-card${selectedId === asset.id ? " media-card--selected" : ""}`}
                    onClick={() => setSelectedId(asset.id)}
                  >
                    <MediaAssetPreview workspace={workspace} asset={asset} />
                    <span className="media-card__body">
                      <strong>{asset.title}</strong>
                      <span>{asset.id}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
            {selected && (
              <aside className="media-picker__preview">
                <MediaAssetPreview workspace={workspace} asset={selected} size="large" />
                <strong>{selected.title}</strong>
                <div className="media-copy-id">
                  <code>{selected.kind === "background" || selected.kind === "audio" ? selected.id : selected.file}</code>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void copyText(selected.id).then(() => setCopied(true)).catch(() => setCopied(false))}
                    title={copied ? t.media.copied : t.media.copyId}
                    aria-label={copied ? t.media.copied : t.media.copyId}
                  >
                    <Copy size={12} />
                  </button>
                </div>
                <span>{selected.category}</span>
              </aside>
            )}
          </div>

          <footer className="media-dialog__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setImporting(true)} disabled={library.busy}>
              <Upload size={14} />
              {t.media.pickerImport}
            </button>
            <span className="media-dialog__spacer" />
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={library.busy}>{t.common.cancel}</button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!selected || library.busy}
              onClick={() => selected && onSelect(selected)}
            >
              {t.media.pickerUse}
            </button>
          </footer>
        </div>
      </div>
      {importing && (
        <MediaImportDialog
          initialKind={kind || allowedKinds[0] || "background"}
          initialRole={role || allowedRoles[0] || "background"}
          busy={library.busy}
          onCancel={() => setImporting(false)}
          onImport={importFile}
        />
      )}
    </>,
    document.body,
  );
}
