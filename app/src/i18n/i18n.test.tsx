import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageSelector } from "../components/LanguageSelector";
import { I18nProvider } from "./I18nProvider";
import { resolveDictionary } from "./dictionaries";
import { en } from "./en";
import { es } from "./es";
import { changeLocale, LOCALE_STORAGE_KEY, readLocale, writeLocale } from "./locale";
import { useI18n } from "./useI18n";
import { zhCN } from "./zh-CN";
import { createScriptBlock, SCRIPT_DEFAULT_TEXTS } from "../lib/scriptBlocks";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function leaves(value: unknown, path = "", result = new Map<string, string>()): Map<string, string> {
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      leaves(child, path ? `${path}.${key}` : key, result);
    }
  } else {
    result.set(path, typeof value);
  }
  return result;
}

function LocaleProbe() {
  const { locale, t } = useI18n();
  return <span>{`${locale}:${t.nav.home}`}</span>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("i18n dictionaries", () => {
  it("keeps exactly the same keys and value types in every locale", () => {
    const spanish = leaves(es);
    expect(leaves(en)).toEqual(spanish);
    expect(leaves(zhCN)).toEqual(spanish);
  });

  it("uses writing terminology in Chinese", () => {
    expect(zhCN.nav.bible).toBe("设定集");
    expect(zhCN.schema.bible.label).toBe("设定集");
    expect(zhCN.schema.bible.sections.canonRules.label).toBe("核心设定");
    expect(zhCN.cast.voiceTab).toBe("写作文风");
    expect(zhCN.schema.voice.label).toBe("文风");
    expect(zhCN.schema.character.fields.portrait.label).toBe("立绘");
    expect(zhCN.schema.scene.fields.movement.label).toBe("叙事阶段");
    expect(zhCN.media.title).toBe("素材库");
  });

  it("has no blank translated strings", () => {
    const dictionaries = { es, en, "zh-CN": zhCN };
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      for (const [path, type] of leaves(dictionary)) {
        if (type !== "string") continue;
        const value = path.split(".").reduce<unknown>((current, key) => {
          if (typeof current !== "object" || current === null) return undefined;
          return (current as Record<string, unknown>)[key];
        }, dictionary);
        expect(String(value).trim(), `${locale}:${path}`).not.toBe("");
      }
    }
  });

  it("formats plurals and interpolation in English and Chinese", () => {
    expect(en.scriptList.drafts(1)).toBe("1 draft");
    expect(en.scriptList.drafts(2)).toBe("2 drafts");
    expect(en.map.moreBranches(1)).toBe("+1 more branch · View map");
    expect(en.map.moreBranches(3)).toBe("+3 more branches · View map");
    expect(en.plugins.quickCapture.showArchived(1)).toBe("Show 1 archived note");
    expect(en.plugins.quickCapture.showArchived(2)).toBe("Show 2 archived notes");
    expect(zhCN.scriptList.drafts(2)).toBe("2 份草稿");
    expect(zhCN.map.flowContinues("e1_4")).toBe("在e1_4继续");
    expect(en.home.sceneLabel(1)).toBe("scene");
    expect(en.home.sceneLabel(2)).toBe("scenes");
    expect(en.list.fileCount(1)).toBe("1 file");
    expect(en.map.flowSummary(1, 1, 1)).toBe("1 scene · 1 choice · 1 missing target");
  });

  it("keeps canonical starter content independent from the UI locale", () => {
    const choice = createScriptBlock("choice");
    expect(choice).toMatchObject({
      type: "choice",
      text: SCRIPT_DEFAULT_TEXTS.choice,
      options: [
        { text: SCRIPT_DEFAULT_TEXTS.firstOption },
        { text: SCRIPT_DEFAULT_TEXTS.secondOption },
      ],
    });
    expect(createScriptBlock("dialogue")).toMatchObject({
      speaker: SCRIPT_DEFAULT_TEXTS.speaker,
      text: SCRIPT_DEFAULT_TEXTS.dialogue,
    });
  });

  it("falls back to Spanish for missing or blank leaves without exposing keys", () => {
    const dictionary = resolveDictionary("en", {
      es,
      en: { app: { name: "" }, menu: { file: "File" } },
    });
    expect(dictionary.app.name).toBe(es.app.name);
    expect(dictionary.app.loadError).toBe(es.app.loadError);
    expect(dictionary.menu.file).toBe("File");
    expect(dictionary.menu.aboutBody).toBe(es.menu.aboutBody);
    expect(dictionary.scriptList.drafts(2)).toBe(es.scriptList.drafts(2));
  });
});

describe("locale preference", () => {
  it("defaults to Spanish and accepts only supported locales", () => {
    expect(readLocale(null)).toBe("es");
    expect(readLocale(memoryStorage())).toBe("es");
    expect(readLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: "fr" }))).toBe("es");
    expect(readLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: "en" }))).toBe("en");
    expect(readLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: "zh-CN" }))).toBe("zh-CN");
  });

  it("persists the choice even when storage is unavailable or blocked", () => {
    const storage = memoryStorage();
    writeLocale(storage, "en");
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(() => writeLocale(null, "zh-CN")).not.toThrow();
    const blocked = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(readLocale(blocked)).toBe("es");
    expect(() => writeLocale(blocked, "en")).not.toThrow();
  });

  it("updates storage and document.lang immediately", () => {
    const storage = memoryStorage();
    const documentRef = { documentElement: { lang: "es" } } as Document;
    expect(changeLocale(storage, documentRef, "en")).toBe("en");
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(documentRef.documentElement.lang).toBe("en");
    changeLocale(storage, documentRef, "zh-CN");
    expect(documentRef.documentElement.lang).toBe("zh-CN");
  });

  it("renders the language selector with the persisted choice", () => {
    vi.stubGlobal("localStorage", memoryStorage({ [LOCALE_STORAGE_KEY]: "en" }));
    const markup = renderToStaticMarkup(
      <I18nProvider>
        <LanguageSelector />
      </I18nProvider>,
    );
    expect(markup).toContain('aria-label="Language"');
    expect(markup).toContain('<option value="en" selected="">English</option>');
    expect(markup).toContain('<option value="es">Español</option>');
    expect(markup).toContain('<option value="zh-CN">简体中文</option>');
  });

  it("uses Spanish by default and translates provider consumers immediately", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    expect(renderToStaticMarkup(<I18nProvider><LocaleProbe /></I18nProvider>)).toContain("es:Inicio");
    vi.stubGlobal("localStorage", memoryStorage({ [LOCALE_STORAGE_KEY]: "en" }));
    expect(renderToStaticMarkup(<I18nProvider><LocaleProbe /></I18nProvider>)).toContain("en:Home");
    vi.stubGlobal("localStorage", memoryStorage({ [LOCALE_STORAGE_KEY]: "zh-CN" }));
    expect(renderToStaticMarkup(<I18nProvider><LocaleProbe /></I18nProvider>)).toContain("zh-CN:首页");
  });
});
