import { TriangleAlert } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CHARACTER_SCHEMA,
  LOCATION_SCHEMA,
  NOTE_SCHEMA,
  SCENE_SCHEMA,
  VOICE_SCHEMA,
} from "./schemas";
import {
  loadWorkspaceSchemas,
  type WorkspaceSchemas,
} from "./workspaceSchemas";
import { useI18n } from "../../i18n/useI18n";
import { useBackendErrorFormatter } from "../../hooks/useBackendError";
import { localizeWorkspaceSchemas } from "./localizeSchema";

const DEFAULT_SCHEMAS: WorkspaceSchemas = {
  scene: SCENE_SCHEMA,
  character: CHARACTER_SCHEMA,
  voice: VOICE_SCHEMA,
  location: LOCATION_SCHEMA,
  note: NOTE_SCHEMA,
};

type WorkspaceSchemaValue = {
  schemas: WorkspaceSchemas;
  refresh: () => Promise<void>;
};

const WorkspaceSchemaContext = createContext<WorkspaceSchemaValue>({
  schemas: DEFAULT_SCHEMAS,
  refresh: async () => undefined,
});

export function WorkspaceSchemaProvider({
  workspace,
  children,
}: {
  workspace: string;
  children: ReactNode;
}) {
  const [schemas, setSchemas] = useState<WorkspaceSchemas>(DEFAULT_SCHEMAS);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const localizedSchemas = useMemo(() => localizeWorkspaceSchemas(schemas, t), [schemas, t]);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setError(null);
    try {
      const next = await loadWorkspaceSchemas(workspace);
      if (id === generation.current) {
        setSchemas(next);
        setReady(true);
      }
    } catch (reason) {
      if (id === generation.current) {
        setSchemas(DEFAULT_SCHEMAS);
        setReady(false);
        setError(errorMessage(reason));
      }
      throw reason;
    }
  }, [errorMessage, workspace]);

  useEffect(() => {
    setSchemas(DEFAULT_SCHEMAS);
    setReady(false);
    setError(null);
    void refresh().catch(() => undefined);
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  if (!ready) {
    return (
      <section className="view">
        {error ? (
          <div className="empty-state">
            <TriangleAlert size={28} />
            <h2>{t.common.configErrorTitle}</h2>
            <p>{t.common.configErrorBody}</p>
            <p>{error}</p>
            <button type="button" className="btn btn--primary" onClick={() => void refresh().catch(() => undefined)}>
              {t.editor.reload}
            </button>
          </div>
        ) : (
          <div className="split__hint">{t.list.loading}</div>
        )}
      </section>
    );
  }

  return (
    <WorkspaceSchemaContext.Provider value={{ schemas: localizedSchemas, refresh }}>
      {children}
    </WorkspaceSchemaContext.Provider>
  );
}

export function useWorkspaceSchemas(): WorkspaceSchemas {
  return useContext(WorkspaceSchemaContext).schemas;
}

export function useWorkspaceSchemaRefresh(): () => Promise<void> {
  return useContext(WorkspaceSchemaContext).refresh;
}
