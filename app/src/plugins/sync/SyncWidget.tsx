import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Cloud, CloudOff, Loader2, RefreshCw, Settings2, X } from "lucide-react";
import { useI18n } from "../../i18n/useI18n";
import type { PluginWidgetProps } from "../types";
import {
  checkRemoteManifest,
  loadSyncConfig,
  runDesktopSync,
  type RemoteManifestStatus,
  type SyncConfigFile,
} from "../../lib/sync";
import type { SyncProgress } from "../../lib/sync/engine";
import type { SyncReport } from "../../lib/sync/types";
import { notifyWorkspaceChanged } from "../../lib/tauri";
import { SyncConfigPanel } from "./SyncConfigPanel";

type ProgressInfo = {
  done: number;
  total: number;
  phase: string;
  path: string;
};

export function SyncWidget({ workspace }: PluginWidgetProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<SyncConfigFile | null>(null);
  const [busy, setBusy] = useState<"none" | "syncing" | "dry">("none");
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [liveOps, setLiveOps] = useState<string[]>([]);
  const [remoteManifestStatus, setRemoteManifestStatus] = useState<RemoteManifestStatus | null>(null);
  const [report, setReport] = useState<SyncReport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMessage(null);
    setReport(null);
    setRemoteManifestStatus(null);
    void loadSyncConfig(workspace)
      .then((next) => {
        setConfig(next);
        if (next.remote.host.trim()) {
          // Ask the server for its manifest; never derive a file count from
          // the locally saved state.
          void checkRemoteManifest(workspace)
            .then(setRemoteManifestStatus)
            .catch(() => setRemoteManifestStatus(null));
        }
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [open, workspace]);

  const configured = Boolean(config?.remote.host.trim());
  const conflicts = report?.conflicts.length ?? 0;

  async function sync(dryRun: boolean) {
    setBusy(dryRun ? "dry" : "syncing");
    setReport(null);
    setError(null);
    setMessage(null);
    setLiveOps([]);
    setProgress(null);
    try {
      const result = await runDesktopSync(
        workspace,
        (event: SyncProgress) => {
          if ("path" in event) {
            setProgress({
              done: event.done ?? 0,
              total: event.total ?? 0,
              phase: event.phase,
              path: event.path,
            });
            setLiveOps((current) => [...current.slice(-30), `${event.phase}: ${event.path}`]);
          } else {
            setProgress((current) =>
              current
                ? { ...current, phase: event.phase, path: event.message }
                : { done: 0, total: 0, phase: event.phase, path: event.message },
            );
          }
        },
        dryRun,
      );
      setConfig(result.config);
      setReport(result.report);
      // The sync wrote files behind the open views: let them reload.
      notifyWorkspaceChanged();
      setRemoteManifestStatus({
        exists: true,
        fileCount: Object.keys(result.manifest.files).length,
      });
      setMessage(
        result.report.ok
          ? result.report.operations.length === 0
            ? t.plugins.sync.noOperations
            : t.plugins.sync.done
          : t.plugins.sync.doneWithErrors,
      );
      if (!result.report.ok) setError(result.report.errors.join("\n"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("none");
    }
  }

  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : null;

  const title = configured
    ? conflicts > 0
      ? t.plugins.sync.conflict
      : t.plugins.sync.ready
    : t.plugins.sync.notConfigured;

  return (
    <>
      <button
        type="button"
        className={`sync-widget${conflicts > 0 ? " sync-widget--conflict" : ""}`}
        title={title}
        aria-label={t.plugins.sync.name}
        onClick={() => setOpen(true)}
      >
        {conflicts > 0 ? <CloudOff size={15} /> : <Cloud size={15} />}
        <span>Sync</span>
        {conflicts > 0 ? <i>{conflicts}</i> : null}
      </button>

      {open
        ? createPortal(
            <div className="sync-modal" role="dialog" aria-modal="true">
              <div className="sync-modal__box sync-modal__box--compact">
                <div className="sync-modal__head">
                  <div>
                    <h2>{t.plugins.sync.name}</h2>
                    <p>{t.plugins.sync.description}</p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setOpen(false)}
                    aria-label={t.plugins.sync.close}
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="sync-modal__body">
                  <div className="sync-status">
                    <span className={`statusbar__dot statusbar__dot--${configured ? "ok" : "dirty"}`} />
                    <strong>{configured ? t.plugins.sync.connected : t.plugins.sync.notConfigured}</strong>
                    {remoteManifestStatus ? (
                      remoteManifestStatus.otherProject ? (
                        <span>{t.plugins.sync.remoteOtherProject(remoteManifestStatus.otherProject)}</span>
                      ) : remoteManifestStatus.exists && remoteManifestStatus.fileCount !== null ? (
                        <>
                          <span>{t.list.fileCount(remoteManifestStatus.fileCount)}</span>
                          <span>
                            {t.plugins.sync.last}:{" "}
                            {config?.lastSyncAt
                              ? new Intl.DateTimeFormat(undefined, {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                }).format(new Date(config.lastSyncAt))
                              : t.plugins.sync.never}
                          </span>
                        </>
                      ) : (
                        <span>{t.plugins.sync.unsynced}</span>
                      )
                    ) : (
                      <span>
                        {t.plugins.sync.last}:{" "}
                        {config?.lastSyncAt
                          ? new Intl.DateTimeFormat(undefined, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }).format(new Date(config.lastSyncAt))
                          : t.plugins.sync.never}
                      </span>
                    )}
                  </div>

                  <div className="sync-actions sync-actions--main">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => void sync(false)}
                      disabled={busy !== "none"}
                    >
                      {busy === "syncing" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                      {t.plugins.sync.now}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void sync(true)}
                      disabled={busy !== "none"}
                    >
                      {busy === "dry" ? <Loader2 size={14} className="spin" /> : null}
                      {t.plugins.sync.dry}
                    </button>
                  </div>

                  {busy !== "none" ? (
                    <>
                      <div className={`sync-progress${percent !== null ? " sync-progress--determinate" : ""}`}>
                        <div>
                          {percent !== null ? <i style={{ width: `${percent}%` }} /> : null}
                        </div>
                        <small>
                          {progress
                            ? `${progress.total > 0 ? `${progress.done}/${progress.total} · ` : ""}${progress.phase}: ${progress.path}`
                            : t.plugins.sync.progress}
                        </small>
                      </div>
                      {liveOps.length > 0 ? (
                        <div className="sync-live">
                          {liveOps.slice(-8).map((line, index) => (
                            <span key={`${line}-${index}`}>{line}</span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  {message ? <p className="sync-note sync-note--ok">{message}</p> : null}
                  {error ? (
                    <p className="sync-note sync-note--error" style={{ whiteSpace: "pre-wrap" }}>
                      {error}
                    </p>
                  ) : null}

                  {report ? (
                    <div className="sync-report">
                      <div className="sync-report__head">
                        <strong>{report.ok ? t.plugins.sync.done : t.plugins.sync.doneWithErrors}</strong>
                        <span className="muted">
                          {t.plugins.sync.operations}: {report.operations.length} · rev {report.manifestRev}
                        </span>
                      </div>
                      <div className="sync-summary-line">
                        {["upload", "download", "deleteLocal", "deleteRemote", "conflict"].map((action) => {
                          const count = report.operations.filter((operation) => operation.action === action).length;
                          return count > 0 ? (
                            <span key={action}>
                              {action}: {count}
                            </span>
                          ) : null;
                        })}
                      </div>
                      {conflicts > 0 ? (
                        <p className="sync-note sync-note--warn">
                          <AlertTriangle size={14} />
                          {t.plugins.sync.conflictHint}
                        </p>
                      ) : null}
                      {report.operations.length > 0 ? (
                        <div className="sync-ops">
                          {report.operations.slice(0, 160).map((operation, index) => (
                            <div key={`${operation.path}-${index}`} className="sync-op">
                              <span className="mono">{operation.action}</span>
                              <span>{operation.path}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="muted">{t.plugins.sync.noOperations}</p>
                      )}
                    </div>
                  ) : null}

                  <div className="sync-config-toggle">
                    <button
                      type="button"
                      className="btn btn--ghost"
                      aria-expanded={showConfig}
                      onClick={() => setShowConfig((value) => !value)}
                    >
                      <Settings2 size={14} />
                      {t.plugins.sync.settingsHint}
                    </button>
                  </div>

                  {showConfig ? (
                    <div className="sync-config-panel">
                      <SyncConfigPanel workspace={workspace} onSaved={setConfig} />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
