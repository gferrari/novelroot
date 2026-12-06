import { useCallback, useEffect, useState } from "react";
import { useBackendErrorFormatter } from "./useBackendError";
import { loadMatrixWorkspaceData, type MatrixWorkspaceData } from "../lib/matrixData";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";

/**
 * Derived matrix data for the read-only Matrices view. Recomputes on demand
 * and after workspace writes; it never persists its index.
 */
export function useMatrixData(workspace: string, enabled: boolean) {
  const schemas = useWorkspaceSchemas();
  const errorMessage = useBackendErrorFormatter();
  const [data, setData] = useState<MatrixWorkspaceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await loadMatrixWorkspaceData(workspace, schemas);
      setData(next);
      setError(null);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, [errorMessage, schemas, workspace]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const onChange = () => void refresh();
    window.addEventListener("novelroot:workspace-changed", onChange);
    return () => window.removeEventListener("novelroot:workspace-changed", onChange);
  }, [enabled, refresh]);

  return { data, loading, error, refresh };
}
