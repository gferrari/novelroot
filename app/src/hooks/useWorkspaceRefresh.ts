import { useEffect } from "react";

/**
 * Re-runs a list loader when the workspace changes on disk outside this view:
 * after a sync, a remote download, or any other writer that announces itself.
 * Views keep their cached list otherwise, which is why they looked stale.
 */
export function useWorkspaceRefresh(refresh: () => void): void {
  useEffect(() => {
    const onChanged = () => refresh();
    window.addEventListener("novelroot:workspace-changed", onChanged);
    return () => window.removeEventListener("novelroot:workspace-changed", onChanged);
  }, [refresh]);
}
