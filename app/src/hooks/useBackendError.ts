import { useCallback, useRef } from "react";
import { useI18n } from "../i18n/useI18n";
import { formatBackendError } from "../lib/backendError";

/** Stable formatter that always uses the latest locale without retriggering IO effects. */
export function useBackendErrorFormatter(): (reason: unknown) => string {
  const { t } = useI18n();
  const dictionary = useRef(t);
  dictionary.current = t;
  return useCallback((reason) => formatBackendError(reason, dictionary.current), []);
}
