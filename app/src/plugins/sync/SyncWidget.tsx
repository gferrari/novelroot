import {
  AlertTriangle,
  Check,
  Cloud,
  CloudOff,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Server,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n/useI18n";
import type { PluginWidgetProps } from "../types";
import {
  checkRemoteManifest,
  downloadRemoteProject,
  listRemoteProjects,
  loadSyncConfig,
  probeDesktopSync,
  runDesktopSync,
  secretHas,
  secretSet,
  secretDelete,
  secretImportNetrc,
  saveSyncConfig,
  type ProbeCheck,
  type RemoteManifestStatus,
  type RemoteProject,
  type SyncConfigFile,
} from "../../lib/sync";
import type { SyncProgress } from "../../lib/sync/engine";
import type { SyncReport } from "../../lib/sync/types";
import { notifyWorkspaceChanged, pickWorkspaceFolder } from "../../lib/tauri";
import { loadWorkspaceName } from "../../lib/workspaceInfo";
import { slugify } from "../../../../core/src/document.ts";

export function SyncWidget({ workspace }: PluginWidgetProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<SyncConfigFile | null>(null);
  const [projectName, setProjectName] = useState("");
  const [password, setPassword] = useState("");
  const [hasSecret, setHasSecret] = useState(false);
  const [secretFailed, setSecretFailed] = useState(false);
  const [storeInProject, setStoreInProject] = useState(false);
  const [busy, setBusy] = useState<"none" | "saving" | "testing" | "syncing" | "dry" | "listing" | "downloading">("none");
  const [progress, setProgress] = useState("");
  const [liveOps, setLiveOps] = useState<string[]>([]);
  const [checks, setChecks] = useState<ProbeCheck[] | null>(null);
  const [remoteManifestStatus, setRemoteManifestStatus] = useState<RemoteManifestStatus | null>(null);
  const [remoteProjects, setRemoteProjects] = useState<RemoteProject[] | null>(null);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [report, setReport] = useState<SyncReport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMessage(null);
    setReport(null);
    setChecks(null);
    setRemoteManifestStatus(null);
    void loadWorkspaceName(workspace).then(setProjectName);
    void loadSyncConfig(workspace)
      .then(async (next) => {
        setConfig(next);
        setStoreInProject(Boolean(next.remote.password?.trim()));
        setHasSecret(await secretHas(next.remote.secretRef, next.remote.host).catch(() => false));
        if (next.remote.host.trim()) {
          // Ask the server for its manifest; never derive a file count from
          // the locally saved state. A failed check keeps the local date.
          void checkRemoteManifest(workspace)
            .then(setRemoteManifestStatus)
            .catch(() => setRemoteManifestStatus(null));
        }
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [open, workspace]);

  // Relative to the FTP login home: the native store resolves it from wherever
  // login lands (e.g. public_html/_novelroot/<slug>) and creates it there.
  const automaticRoot =
    config?.remote.root?.trim() ||
    `_novelroot/${slugify(projectName || workspace.split(/[\\/]/).pop() || "proyecto")}`;
  const configured = Boolean(config?.remote.host.trim());
  const conflicts = report?.conflicts.length ?? 0;

  function updateRemote(patch: Partial<SyncConfigFile["remote"]>) {
    setConfig((current) =>
      current ? { ...current, remote: { ...current.remote, ...patch } } : current,
    );
  }

  async function persist(): Promise<SyncConfigFile | null> {
    if (!config) return null;
    const remote = config.remote;
    // The remote folder is optional: the automatic `_novelroot/<slug>` shown
    // in the dialog is used when the saved config has none yet.
    const root = remote.root.trim() || automaticRoot;
    if (!remote.host.trim() || !remote.user.trim()) {
      setError(t.plugins.sync.required);
      return null;
    }
    if (storeInProject ? !password.trim() && !(remote.password ?? "").trim() : !hasSecret && !password.trim()) {
      setError(t.plugins.sync.passwordMissing);
      return null;
    }
    setBusy("saving");
    setError(null);
    try {
      let next = await saveSyncConfig(workspace, {
        ...config,
        remote: {
          ...remote,
          host: remote.host.trim(),
          user: remote.user.trim(),
          root,
          // Only kept when the OS keychain is not an option on this PC.
          password: storeInProject ? password.trim() || (remote.password ?? "") : "",
        },
      });
      if (storeInProject) {
        setPassword("");
        setSecretFailed(false);
        setConfig(next);
        setMessage(t.plugins.sync.passwordInProject);
        return next;
      }
      if (password.trim()) {
        let secretError = "";
        try {
          await secretSet(next.remote.secretRef, password);
        } catch (reason) {
          secretError = reason instanceof Error ? reason.message : String(reason);
        }
        if (!(await secretHas(next.remote.secretRef, next.remote.host))) {
          // The fallbacks only show up after this failure: for a normal
          // user the password simply has to be saved again.
          setSecretFailed(true);
          throw new Error(
            secretError
              ? `${t.plugins.sync.passwordNotStored} ${secretError}`
              : t.plugins.sync.passwordNotStored,
          );
        }
        setPassword("");
        setHasSecret(true);
      }
      setConfig(next);
      setMessage(t.plugins.sync.saved);
      return next;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return null;
    } finally {
      setBusy("none");
    }
  }

  async function test() {
    const next = await persist();
    if (!next) return;
    setBusy("testing");
    setChecks(null);
    try {
      const result = await probeDesktopSync(next);
      setChecks(result);
      setMessage(result.every((check) => check.ok) ? t.plugins.sync.probeOk : t.plugins.sync.probeFail);
      void checkRemoteManifest(workspace)
        .then(setRemoteManifestStatus)
        .catch(() => setRemoteManifestStatus(null));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("none");
    }
  }

  async function sync(dryRun: boolean) {
    const next = await persist();
    if (!next) return;
    setBusy(dryRun ? "dry" : "syncing");
    setReport(null);
    setError(null);
    setProgress(t.plugins.sync.progress);
    setLiveOps([]);
    try {
      const result = await runDesktopSync(
        workspace,
        (event: SyncProgress) => {
          if ("path" in event) {
            setProgress(`${event.phase}: ${event.path}`);
            setLiveOps((current) => [...current.slice(-30), `${event.phase}: ${event.path}`]);
          } else {
            setProgress(event.message);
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
      setProgress("");
    }
  }

  async function searchRemoteProjects() {
    const next = await persist();
    if (!next) return;
    setBusy("listing");
    setError(null);
    setDownloadNote(null);
    setRemoteProjects(null);
    try {
      setRemoteProjects(await listRemoteProjects(next.remote));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("none");
    }
  }

  async function download(project: RemoteProject) {
    if (!config) return;
    const parent = await pickWorkspaceFolder(t.plugins.sync.downloadLocation).catch(() => null);
    if (!parent) return;
    setBusy("downloading");
    setError(null);
    setDownloadNote(null);
    setReport(null);
    setLiveOps([]);
    setProgress(`${t.plugins.sync.downloading} ${project.name}`);
    try {
      const result = await downloadRemoteProject(parent, project, config, (event) => {
        if ("path" in event) {
          setProgress(`${event.phase}: ${event.path}`);
          setLiveOps((current) => [...current.slice(-30), `${event.phase}: ${event.path}`]);
        } else {
          setProgress(event.message);
        }
      });
      setReport(result.report);
      setDownloadNote(t.plugins.sync.downloaded(result.workspace));
      notifyWorkspaceChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy("none");
      setProgress("");
    }
  }

  async function importNetrc() {
    if (!config) return;
    setError(null);
    try {
      const ok = await secretImportNetrc(config.remote.secretRef, config.remote.host);
      if (!ok) {
        setError(t.plugins.sync.netrcNotFound);
        return;
      }
      setHasSecret(true);
      setSecretFailed(false);
      setMessage(t.plugins.sync.netrcOk);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  async function forgetPassword() {
    if (!config) return;
    await secretDelete(config.remote.secretRef);
    if (config.remote.password) {
      const next = await saveSyncConfig(workspace, {
        ...config,
        remote: { ...config.remote, password: "" },
      });
      setConfig(next);
    }
    setHasSecret(false);
    setSecretFailed(false);
    setStoreInProject(false);
    setPassword("");
    setMessage(t.plugins.sync.passwordDeleted);
  }

  const title = configured ? (conflicts > 0 ? t.plugins.sync.conflict : t.plugins.sync.ready) : t.plugins.sync.notConfigured;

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
              <div className="sync-modal__box">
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

                  {!config ? (
                    <p className="muted">…</p>
                  ) : (
                    <>
                      <div className="sync-grid">
                        <label className="sync-field sync-field--wide">
                          <span>{t.plugins.sync.host}</span>
                          <input
                            className="input"
                            value={config.remote.host}
                            placeholder="ftp.example.com"
                            autoCapitalize="none"
                            autoCorrect="off"
                            onChange={(event) => updateRemote({ host: event.target.value })}
                          />
                        </label>
                        <label className="sync-field">
                          <span>{t.plugins.sync.port}</span>
                          <input
                            className="input"
                            value={config.remote.port}
                            inputMode="numeric"
                            onChange={(event) =>
                              updateRemote({
                                port: Number(event.target.value.replace(/\D/g, "")) || 21,
                              })
                            }
                          />
                        </label>
                        <label className="sync-field">
                          <span>{t.plugins.sync.secure}</span>
                          <select
                            className="input"
                            value={config.remote.secure}
                            onChange={(event) =>
                              updateRemote({
                                secure: event.target.value as SyncConfigFile["remote"]["secure"],
                              })
                            }
                          >
                            <option value="none">{t.plugins.sync.ftp}</option>
                            <option value="explicit">{t.plugins.sync.explicit}</option>
                            <option value="implicit">{t.plugins.sync.implicit}</option>
                          </select>
                        </label>
                        <label className="sync-field sync-field--wide">
                          <span>{t.plugins.sync.user}</span>
                          <input
                            className="input"
                            value={config.remote.user}
                            autoCapitalize="none"
                            autoCorrect="off"
                            onChange={(event) => updateRemote({ user: event.target.value })}
                          />
                        </label>
                        <label className="sync-field sync-field--wide">
                          <span>{t.plugins.sync.password}</span>
                          <div className="sync-password">
                            <KeyRound size={14} />
                            <input
                              className="input"
                              type="password"
                              value={password}
                              placeholder={hasSecret || config.remote.password ? "••••••••" : ""}
                              autoCapitalize="none"
                              autoCorrect="off"
                              onChange={(event) => setPassword(event.target.value)}
                            />
                            {hasSecret || config.remote.password ? (
                              <button type="button" className="sync-link" onClick={() => void forgetPassword()}>
                                {t.plugins.sync.forget}
                              </button>
                            ) : secretFailed ? (
                              <button type="button" className="sync-link" onClick={() => void importNetrc()}>
                                {t.plugins.sync.importNetrc}
                              </button>
                            ) : null}
                          </div>
                          <small>
                            {hasSecret
                              ? t.plugins.sync.passwordSaved
                              : config.remote.password
                                ? t.plugins.sync.passwordInProject
                                : secretFailed
                                  ? t.plugins.sync.netrcHint
                                  : t.plugins.sync.passwordMissing}
                          </small>
                        </label>
                        {secretFailed || config.remote.password ? (
                          <label className="sync-remember sync-field--wide">
                            <input
                              type="checkbox"
                              checked={storeInProject}
                              onChange={(event) => setStoreInProject(event.target.checked)}
                            />
                            <span>{t.plugins.sync.storeInProject}</span>
                          </label>
                        ) : null}
                        <label className="sync-field sync-field--wide">
                          <span>{t.plugins.sync.root}</span>
                          <input
                            className="input"
                            value={config.remote.root}
                            placeholder={automaticRoot}
                            autoCapitalize="none"
                            autoCorrect="off"
                            onChange={(event) => updateRemote({ root: event.target.value })}
                          />
                          <small>{t.plugins.sync.folderAuto}</small>
                        </label>
                        <label className="sync-field sync-field--wide">
                          <span>{t.plugins.sync.converter}</span>
                          <input
                            className="input"
                            value={config.converterPath ?? ""}
                            autoCapitalize="none"
                            autoCorrect="off"
                            onChange={(event) => {
                              const converterPath = event.target.value;
                              setConfig((current) =>
                                current ? { ...current, converterPath } : current,
                              );
                            }}
                          />
                          <small>{t.plugins.sync.converterHint}</small>
                        </label>
                      </div>

                      <div className="sync-remote">
                        <div className="sync-remote__head">
                          <strong>{t.plugins.sync.remoteProjects}</strong>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => void searchRemoteProjects()}
                            disabled={busy !== "none"}
                          >
                            {busy === "listing" ? <Loader2 size={13} className="spin" /> : <Cloud size={13} />}
                            {t.plugins.sync.searchRemote}
                          </button>
                        </div>
                        <small>{t.plugins.sync.remoteProjectsHint}</small>
                        {remoteProjects === null ? null : remoteProjects.length === 0 ? (
                          <p className="sync-remote__empty">{t.plugins.sync.noRemoteProjects}</p>
                        ) : (
                          remoteProjects.map((project) => (
                            <div key={project.root} className="sync-remote__row">
                              <div>
                                <strong>{project.name}</strong>
                                <small>
                                  {project.root} · {t.list.fileCount(project.fileCount)}
                                </small>
                              </div>
                              <button
                                type="button"
                                className="btn"
                                onClick={() => void download(project)}
                                disabled={busy !== "none"}
                              >
                                {busy === "downloading" ? (
                                  <Loader2 size={13} className="spin" />
                                ) : (
                                  <Download size={13} />
                                )}
                                {t.plugins.sync.download}
                              </button>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="sync-actions">
                        <button type="button" className="btn" onClick={() => void persist()} disabled={busy !== "none"}>
                          <Save size={14} />
                          {t.plugins.sync.save}
                        </button>
                        <button type="button" className="btn" onClick={() => void test()} disabled={busy !== "none"}>
                          {busy === "testing" ? <Loader2 size={14} className="spin" /> : <Server size={14} />}
                          {t.plugins.sync.test}
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => void sync(false)}
                          disabled={busy !== "none"}
                        >
                          {busy === "syncing" ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                          {t.plugins.sync.now}
                        </button>
                        <button type="button" className="btn" onClick={() => void sync(true)} disabled={busy !== "none"}>
                          {busy === "dry" ? <Loader2 size={14} className="spin" /> : null}
                          {t.plugins.sync.dry}
                        </button>
                      </div>

                      {busy === "syncing" || busy === "dry" || busy === "downloading" ? (
                        <>
                          <div className="sync-progress">
                            <div />
                            <small>{progress}</small>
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
                    </>
                  )}

                  {message ? <p className="sync-note sync-note--ok">{message}</p> : null}
                  {downloadNote ? <p className="sync-note sync-note--ok">{downloadNote}</p> : null}
                  {error ? (
                    <p className="sync-note sync-note--error" style={{ whiteSpace: "pre-wrap" }}>
                      {error}
                    </p>
                  ) : null}

                  {checks ? (
                    <div className="sync-checks">
                      {checks.map((check) => (
                        <div key={check.name} className="sync-check">
                          <span className="mono">{check.name}</span>
                          <span className="muted">{check.detail}</span>
                          <span className={check.ok ? "ok" : "fail"}>
                            {check.ok ? <Check size={13} /> : <X size={13} />}
                          </span>
                        </div>
                      ))}
                    </div>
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
                            <span key={action}>{action}: {count}</span>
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
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}





