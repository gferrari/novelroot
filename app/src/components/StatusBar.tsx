import { Folder } from "lucide-react";
import { useEffect, useState } from "react";
import { useActivity } from "../hooks/useActivity";
import { useI18n, type Locale } from "../i18n/useI18n";
import { projectNameFromPath } from "../lib/projects";
import { loadWorkspaceName } from "../lib/workspaceInfo";
import { useStatus } from "../state/status";

type StatusBarProps = {
  workspace: string | null;
};

function formatActivityDate(value: string | number, locale: Locale): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(/[.,]/g, "");
}

export function StatusBar({ workspace }: StatusBarProps) {
  const { t, locale } = useI18n();
  const { status } = useStatus();
  const { filePath, saveState, dirty, line, col, backup, mtimeMs } = status;
  const activityState = useActivity(workspace, filePath, mtimeMs);
  const [projectName, setProjectName] = useState(
    workspace ? projectNameFromPath(workspace) : "—",
  );

  useEffect(() => {
    let cancelled = false;
    if (!workspace) {
      setProjectName("—");
      return;
    }
    setProjectName(projectNameFromPath(workspace));
    void loadWorkspaceName(workspace).then((name) => {
      if (!cancelled) setProjectName(name);
    });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  const label =
    saveState === "saving"
      ? t.status.saving
      : saveState === "conflict"
        ? t.status.conflict
        : saveState === "error"
          ? t.status.error
          : dirty
            ? t.status.dirty
            : t.status.saved;

  const dotClass =
    saveState === "error" || saveState === "conflict"
      ? "statusbar__dot--error"
      : dirty
        ? "statusbar__dot--dirty"
        : "statusbar__dot--ok";

  const activityEntry = activityState.entry;
  const activityLabel = activityState.stale
    ? t.status.activityStale
    : !activityEntry
      ? t.status.activityNone
      : activityEntry.actor === "user"
        ? t.status.activityUser
        : activityEntry.actor === "agent"
          ? t.status.activityAgent
          : t.status.activityExternal;
  const activityDate = activityState.stale
    ? (mtimeMs ?? activityEntry?.mtime ?? activityEntry?.at)
    : (activityEntry?.mtime ?? activityEntry?.at ?? mtimeMs);
  const activityDetail =
    activityDate !== undefined ? ` · ${formatActivityDate(activityDate, locale)}` : "";

  return (
    <footer className="statusbar">
      <div className="statusbar__project" title={workspace ?? undefined}>
        <Folder size={12} />
        <span>{projectName}</span>
      </div>

      {filePath && (
        <span className="statusbar__item statusbar__file" title={filePath}>
          {filePath}
        </span>
      )}

      <span className="statusbar__spacer" />

      {filePath && (
        <span
          className="statusbar__item"
          title={activityEntry
            ? `${activityEntry.at} · ${t.status.activityActions[activityEntry.action]}`
            : undefined}
        >
          {activityLabel}
          {activityDetail}
        </span>
      )}

      {backup && <span className="statusbar__item">{t.status.backup}: {backup.split(/[\\/]/).pop()}</span>}

      {filePath && (
        <span className="statusbar__item">
          <span className={`statusbar__dot ${dotClass}`} />
          {label}
        </span>
      )}

      {filePath && line !== undefined && col !== undefined && (
        <span className="statusbar__item">
          {t.status.line} {line} · {t.status.col} {col}
        </span>
      )}

      <span className="statusbar__item">{t.status.markdown}</span>
      <span className="statusbar__item">{t.status.utf8}</span>
    </footer>
  );
}
