import { useCallback, useLayoutEffect, useRef, type UIEvent } from "react";

/**
 * Keeps a list's scroll position while a detail view replaces it and across
 * reopenings of the section. `active` is false while the detail is open.
 * Presentation memory only: storage failures never break the view.
 */
export function useListScrollMemory(key: string, active: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const saved = useRef(0);
  const keyRef = useRef<string | null>(null);

  // Reload when the workspace (key) changes; null makes the first render load.
  if (keyRef.current !== key) {
    keyRef.current = key;
    try {
      saved.current = Number(localStorage.getItem(key)) || 0;
    } catch {
      saved.current = 0;
    }
  }

  useLayoutEffect(() => {
    if (!active || !ref.current) return;
    ref.current.scrollTop = saved.current;
  }, [active]);

  const persist = useCallback(() => {
    try {
      localStorage.setItem(key, String(Math.trunc(saved.current)));
    } catch {
      // Presentation memory only.
    }
  }, [key]);

  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    saved.current = event.currentTarget.scrollTop;
  }, []);

  // The list unmounts when the detail opens: persist right then.
  useLayoutEffect(() => {
    if (!active) persist();
  }, [active, persist]);

  return { ref, onScroll };
}
