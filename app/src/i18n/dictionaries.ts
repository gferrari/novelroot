import type { Locale } from "./context";
import { en } from "./en";
import { es, type Dictionary } from "./es";
import { zhCN } from "./zh-CN";

export const dictionaries: Record<Locale, Dictionary> = { es, en, "zh-CN": zhCN };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Missing or blank translated leaves fall back to Spanish independently. */
function mergeDictionary(fallback: unknown, translated: unknown): unknown {
  if (typeof translated === "string" && translated.trim().length > 0) return translated;
  if (typeof translated === "function") return translated;
  if (isRecord(fallback) && isRecord(translated)) {
    const merged: Record<string, unknown> = { ...fallback };
    for (const [key, value] of Object.entries(translated)) {
      merged[key] = mergeDictionary(fallback[key], value);
    }
    return merged;
  }
  return fallback;
}

export function resolveDictionary(
  locale: Locale,
  sources: Partial<Record<Locale, unknown>> = dictionaries,
): Dictionary {
  const fallback = sources.es ?? es;
  return mergeDictionary(fallback, sources[locale] ?? fallback) as Dictionary;
}
