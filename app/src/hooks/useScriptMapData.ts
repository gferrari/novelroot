import { useCallback, useEffect, useState } from "react";
import { useBackendErrorFormatter } from "./useBackendError";
import type { ScriptMapScene, ScriptMapScript } from "../lib/scriptMap";
import { loadScriptMapData } from "../lib/scriptMapData";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";

export type ScriptMapState = {
  scenes: ScriptMapScene[];
  scripts: ScriptMapScript[];
  loading: boolean;
  error: string | null;
  reload: () => void;
};

export function useScriptMapData(
  workspace: string,
  enabled = true,
  includeScripts = true,
): ScriptMapState {
  const errorMessage = useBackendErrorFormatter();
  const { scene: sceneSchema } = useWorkspaceSchemas();
  const [scenes, setScenes] = useState<ScriptMapScene[]>([]);
  const [scripts, setScripts] = useState<ScriptMapScript[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void loadScriptMapData(workspace, sceneSchema, includeScripts)
      .then((data) => {
        if (cancelled) return;
        setScenes(data.scenes);
        setScripts(data.scripts);
        setError(null);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(errorMessage(reason));
          setScenes([]);
          setScripts([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, errorMessage, includeScripts, revision, sceneSchema, workspace]);

  return { scenes, scripts, loading, error, reload };
}
