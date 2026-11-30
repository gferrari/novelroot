import { createContext } from "react";
import type { Dictionary } from "./es";

export type Locale = "es" | "en" | "zh-CN";

/** Language names are always shown in their own language. */
export const LOCALE_OPTIONS: readonly { value: Locale; label: string }[] = [
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "zh-CN", label: "简体中文" },
];

export type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
};

/** Kept in its own module so editing the provider does not invalidate consumers. */
export const I18nContext = createContext<I18nValue | null>(null);
