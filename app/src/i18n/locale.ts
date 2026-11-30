import type { Locale } from "./context";

export const LOCALE_STORAGE_KEY = "novelroot.locale";
export const DEFAULT_LOCALE: Locale = "es";

export function isLocale(value: unknown): value is Locale {
  return value === "es" || value === "en" || value === "zh-CN";
}

export function readLocale(storage: Pick<Storage, "getItem"> | null): Locale {
  try {
    const stored = storage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function writeLocale(storage: Pick<Storage, "setItem"> | null, locale: Locale): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // A presentation preference must never block switching languages.
  }
}

export function applyDocumentLocale(documentRef: Document, locale: Locale): void {
  documentRef.documentElement.lang = locale;
}

/** Shared by the provider and tests: persistence and lang update happen together. */
export function changeLocale(
  storage: Pick<Storage, "setItem"> | null,
  documentRef: Document | null,
  locale: Locale,
): Locale {
  writeLocale(storage, locale);
  if (documentRef) applyDocumentLocale(documentRef, locale);
  return locale;
}

export function intlLocale(locale: Locale): string {
  return locale;
}
