import { useCallback, useEffect, useRef } from "react";
import {
  AutosaveController,
  registerAutosave,
  type AutosaveResult,
} from "../lib/autosave";

type UseAutosaveOptions = {
  enabled: boolean;
  /** Lectura cancels pending timers and makes every flush a no-op. */
  paused: boolean;
  /** A hidden view/panel flushes but does not start a new debounce. */
  inactive: boolean;
  save: () => Promise<AutosaveResult>;
  dirty: () => boolean;
  revision: () => number;
  blocked: () => boolean;
};

export function useAutosave({
  enabled,
  paused,
  inactive,
  save,
  dirty,
  revision,
  blocked,
}: UseAutosaveOptions) {
  const latest = useRef({ save, dirty, revision, blocked });
  latest.current = { save, dirty, revision, blocked };
  const controllerRef = useRef<AutosaveController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new AutosaveController({
      save: () => latest.current.save(),
      dirty: () => latest.current.dirty(),
      revision: () => latest.current.revision(),
      blocked: () => latest.current.blocked(),
    });
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.configure(enabled, paused, inactive);
  }, [controller, enabled, inactive, paused]);

  useEffect(() => {
    if (!enabled) return;
    const unregister = registerAutosave(
      controller.flush,
      () => latest.current.dirty(),
      controller.discard,
    );
    return () => {
      unregister();
      void controller.dispose();
    };
  }, [controller, enabled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const flush = () => void controller.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [controller, enabled]);

  const schedule = useCallback(() => controller.schedule(), [controller]);
  const cancel = useCallback(() => controller.cancel(), [controller]);
  const discard = useCallback(() => controller.discard(), [controller]);
  const wait = useCallback(() => controller.wait(), [controller]);
  const flush = useCallback(() => controller.flush(), [controller]);
  const saveNow = useCallback(
    (force = false, override?: () => Promise<AutosaveResult>) =>
      controller.save(force, override),
    [controller],
  );

  return { schedule, cancel, discard, wait, flush, save: saveNow };
}
