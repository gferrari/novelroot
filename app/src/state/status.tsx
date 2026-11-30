import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { SaveState } from "../hooks/useFileEditor";

export type AppStatus = {
  filePath: string | null;
  saveState: SaveState;
  dirty: boolean;
  /** Any unsaved form in the current view, including a hidden panel. */
  unsaved?: boolean;
  line?: number;
  col?: number;
  backup?: string | null;
  /** Real disk mtime used to detect an unlogged external change. */
  mtimeMs?: number;
};

const EMPTY: AppStatus = {
  filePath: null,
  saveState: "idle",
  dirty: false,
  unsaved: false,
};

type StatusValue = {
  status: AppStatus;
  setStatus: (status: AppStatus) => void;
  resetStatus: () => void;
};

const StatusContext = createContext<StatusValue | null>(null);

export function StatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus>(EMPTY);
  const resetStatus = useCallback(() => setStatus(EMPTY), []);
  const value = useMemo(
    () => ({ status, setStatus, resetStatus }),
    [resetStatus, status],
  );

  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

export function useStatus(): StatusValue {
  const context = useContext(StatusContext);
  if (!context) {
    throw new Error("useStatus must be used inside StatusProvider");
  }
  return context;
}
