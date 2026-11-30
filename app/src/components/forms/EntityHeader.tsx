import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileCode, RefreshCw, Save, TriangleAlert } from "lucide-react";
import type { SaveState } from "../../hooks/useFileEditor";
import { useI18n } from "../../i18n/useI18n";

type EntityHeaderProps = {
  title: string;
  path: string;
  dirty: boolean;
  state: SaveState;
  saveLabel: string;
  onSave: () => void;
  onSource?: () => void;
  extra?: ReactNode;
  tabs?: ReactNode;
  readOnly?: boolean;
};

export function EntityHeader({
  title,
  path,
  dirty,
  state,
  saveLabel,
  onSave,
  onSource,
  extra,
  tabs,
  readOnly,
}: EntityHeaderProps) {
  const { t } = useI18n();
  const [savedFlash, setSavedFlash] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (dirty) setSavedFlash(false);
  }, [dirty]);
  useEffect(
    () => () => {
      if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    },
    [],
  );
  const handleSave = () => {
    onSave();
    if (dirty || state === "saving" || state === "conflict" || state === "error") return;
    setSavedFlash(true);
    if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setSavedFlash(false), 1_200);
  };
  const failed = state === "error" || state === "conflict";
  const pillClass = failed ? "pill--error" : dirty ? "pill--dirty" : "pill--saved";
  const pillLabel =
    state === "conflict"
      ? t.status.conflict
      : state === "error"
        ? t.status.error
        : dirty
          ? t.status.dirty
          : t.status.saved;

  return (
    <div className="entity-head">
      <div className="entity-head__titles">
        <div className="entity-head__title">{title}</div>
        <div className="entity-head__path" title={path}>
          {path}
        </div>
      </div>

      <div className="entity-head__actions">
        <span className={`pill ${readOnly ? "pill--saved" : pillClass}`}>
          {readOnly ? t.common.read : pillLabel}
        </span>
        {tabs}

        {(extra || onSource) && (
          <div className="editor__modes entity-head__tools">
            {extra}
            {onSource && (
              <button type="button" className="editor__mode" onClick={onSource}>
                <FileCode size={13} />
                {t.forms.source}
              </button>
            )}
          </div>
        )}

        {!readOnly && (
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleSave}
            disabled={state === "saving" || state === "conflict"}
          >
            <Save />
            {state === "saving"
              ? t.forms.saving
              : savedFlash
                ? t.status.saved
                : saveLabel}
          </button>
        )}
      </div>
    </div>
  );
}

type EntityAlertsProps = {
  state: SaveState;
  error: string | null;
  onReload: () => void;
  onOverwrite: () => void;
  onRetry: () => void;
};

export function EntityAlerts({
  state,
  error,
  onReload,
  onOverwrite,
  onRetry,
}: EntityAlertsProps) {
  const { t } = useI18n();

  if (state === "conflict") {
    return (
      <div className="editor__banner editor__banner--conflict" role="alert">
        <TriangleAlert size={14} />
        <div className="editor__banner-text">
          <strong>{t.editor.conflictTitle}</strong>
          <span>{t.editor.conflictBody}</span>
        </div>
        <button type="button" className="btn" onClick={onReload}>
          <RefreshCw />
          {t.editor.reload}
        </button>
        <button type="button" className="btn" onClick={onOverwrite}>
          {t.editor.overwrite}
        </button>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="editor__banner editor__banner--error" role="alert">
        <TriangleAlert size={14} />
        <div className="editor__banner-text">
          <strong>{t.editor.errorTitle}</strong>
          <span>{error}</span>
        </div>
        <button type="button" className="btn" onClick={onReload}>
          <RefreshCw />
          {t.editor.reload}
        </button>
        <button type="button" className="btn" onClick={onRetry}>
          {t.editor.retry}
        </button>
      </div>
    );
  }

  return null;
}
