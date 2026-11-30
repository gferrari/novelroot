import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { I18nContext, type Locale } from "./context";
import { resolveDictionary } from "./dictionaries";
import { applyDocumentLocale, changeLocale, readLocale } from "./locale";

function browserStorage(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readLocale(browserStorage()));

  const setLocale = useCallback((next: Locale) => {
    const selected = changeLocale(
      browserStorage(),
      typeof document === "undefined" ? null : document,
      next,
    );
    setLocaleState(selected);
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") applyDocumentLocale(document, locale);
  }, [locale]);

  const t = useMemo(() => resolveDictionary(locale), [locale]);
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
