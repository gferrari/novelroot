import { useEffect, useState } from "react";
import type { ActivityEntry } from "../../../core/src/activity.ts";
import { readActivityEntries } from "../lib/activity";
import { latestActivityForPath } from "../../../core/src/activity.ts";

type ActivityState = {
  entry: ActivityEntry | null;
  stale: boolean;
};

export function useActivity(
  workspace: string | null,
  relativePath: string | null,
  mtimeMs?: number,
  enabled = true,
): ActivityState {
  const [state, setState] = useState<ActivityState>({ entry: null, stale: false });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => setVersion((value) => value + 1);
    window.addEventListener("novelroot:activity-changed", refresh);
    return () => window.removeEventListener("novelroot:activity-changed", refresh);
  }, []);

  useEffect(() => {
    if (!enabled || !workspace || !relativePath) {
      setState({ entry: null, stale: false });
      return;
    }
    let cancelled = false;
    void readActivityEntries(workspace).then((entries) => {
      if (cancelled) return;
      const entry = latestActivityForPath(entries, relativePath);
      const stale =
        entry?.mtime !== undefined &&
        mtimeMs !== undefined &&
        mtimeMs > entry.mtime;
      setState({ entry, stale });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, workspace, relativePath, mtimeMs, version]);

  return state;
}
