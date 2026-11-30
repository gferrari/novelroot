import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { prepareMcp, type PreparedMcp } from "../lib/mcp";
import { useBackendErrorFormatter } from "../hooks/useBackendError";

export type McpPhase = "idle" | "preparing" | "ready" | "error";

export type McpWorkspaceState = {
  phase: McpPhase;
  prepared: PreparedMcp | null;
  error: string | null;
};

const IDLE: McpWorkspaceState = {
  phase: "idle",
  prepared: null,
  error: null,
};

type McpValue = {
  statusFor: (workspace: string) => McpWorkspaceState;
  activate: (workspace: string) => Promise<PreparedMcp>;
  deactivate: (workspace: string) => void;
};

const McpContext = createContext<McpValue | null>(null);

/**
 * Keeps the MCP activation state at app level so closing Settings or changing
 * sections does not forget that the sidecar was already verified. The actual
 * stdio server is started by the agent on demand; this is the app's readiness
 * state, not a persistent child process.
 */
export function McpProvider({ children }: { children: ReactNode }) {
  const errorMessage = useBackendErrorFormatter();
  const [states, setStates] = useState<Record<string, McpWorkspaceState>>({});

  const statusFor = useCallback(
    (workspace: string) => states[workspace] ?? IDLE,
    [states],
  );

  const activate = useCallback(async (workspace: string) => {
    setStates((current) => ({
      ...current,
      [workspace]: {
        phase: "preparing",
        prepared: current[workspace]?.prepared ?? null,
        error: null,
      },
    }));

    try {
      const prepared = await prepareMcp(workspace);
      setStates((current) => ({
        ...current,
        [workspace]: { phase: "ready", prepared, error: null },
      }));
      return prepared;
    } catch (reason) {
      const error = errorMessage(reason);
      setStates((current) => ({
        ...current,
        [workspace]: { phase: "error", prepared: null, error },
      }));
      throw reason;
    }
  }, [errorMessage]);

  const deactivate = useCallback((workspace: string) => {
    setStates((current) => ({ ...current, [workspace]: IDLE }));
  }, []);

  const value = useMemo(
    () => ({ statusFor, activate, deactivate }),
    [activate, deactivate, statusFor],
  );

  return <McpContext.Provider value={value}>{children}</McpContext.Provider>;
}

export function useMcp(): McpValue {
  const context = useContext(McpContext);
  if (!context) {
    throw new Error("useMcp must be used inside McpProvider");
  }
  return context;
}
