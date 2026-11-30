import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { MapPin, Search, X } from "lucide-react";
import type { MediaAsset } from "../../../core/src/media.ts";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { assignMediaBackgroundToLocation } from "../lib/media";
import { listEntities, type EntitySummary } from "../lib/schema/entity";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { useModalFocus } from "../hooks/useModalFocus";

type AssignBackgroundDialogProps = {
  workspace: string;
  asset: MediaAsset;
  onClose: () => void;
  onAssigned: (location: EntitySummary) => void;
};

export function AssignBackgroundDialog({
  workspace,
  asset,
  onClose,
  onAssigned,
}: AssignBackgroundDialogProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const { location: locationSchema } = useWorkspaceSchemas();
  const [locations, setLocations] = useState<EntitySummary[]>([]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useModalFocus<HTMLDivElement>(() => {
    if (!busy) onClose();
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void listEntities(`${workspace}/locations`, locationSchema)
      .then((items) => {
        if (!cancelled) setLocations(items.slice().sort((a, b) => a.title.localeCompare(b.title, locale)));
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
  }, [locationSchema, locale, t, workspace]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase(locale);
    if (!term) return locations;
    return locations.filter(
      (location) => `${location.title} ${location.id}`.toLocaleLowerCase(locale).includes(term),
    );
  }, [locations, locale, query]);

  const assign = async () => {
    const location = locations.find((item) => item.id === selectedId);
    if (!location) return;
    setBusy(true);
    setError(null);
    try {
      await assignMediaBackgroundToLocation(workspace, asset, location.id);
      onAssigned(location);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <div ref={dialogRef} className="media-dialog" role="dialog" aria-modal="true" aria-label={t.media.assignLocationTitle}>
        <header className="media-dialog__head">
          <div>
            <strong>{t.media.assignLocationTitle}</strong>
            <p>{asset.title} · <code>{asset.id}</code></p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label={t.common.close}>
            <X size={15} />
          </button>
        </header>

        <label className="media-search">
          <Search size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.media.searchLocations} autoFocus />
        </label>

        <div className="media-location-list">
          {loading ? (
            <div className="split__hint">{t.list.loading}</div>
          ) : filtered.length === 0 ? (
            <div className="media-picker__empty">{t.media.noLocations}</div>
          ) : (
            filtered.map((location) => (
              <button
                type="button"
                key={location.id}
                className={`file-row${selectedId === location.id ? " file-row--selected" : ""}`}
                onClick={() => setSelectedId(location.id)}
                disabled={busy}
              >
                <MapPin size={15} />
                <span className="file-row__main">
                  <span className="file-row__title">{location.title}</span>
                  <span className="file-row__meta">
                    <span>{location.id}</span>
                    {location.values.background && <span>{String(location.values.background)}</span>}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        {error && <div className="create-form__error" role="alert">{error}</div>}
        <footer className="media-dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>{t.common.cancel}</button>
          <button type="button" className="btn btn--primary" onClick={() => void assign()} disabled={!selectedId || busy}>
            <MapPin size={14} />
            {busy ? t.media.assigning : t.media.assignAction}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
