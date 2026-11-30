import { LOCALE_OPTIONS, useI18n } from "../i18n/useI18n";

export function LanguageSelector() {
  const { locale, setLocale, t } = useI18n();
  return (
    <section className="settings-appearance">
      <div>
        <h2>{t.settings.language}</h2>
        <p>{t.settings.languageHint}</p>
      </div>
      <select
        className="input settings-select"
        value={locale}
        aria-label={t.settings.language}
        onChange={(event) => setLocale(event.target.value as typeof locale)}
      >
        {LOCALE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </section>
  );
}
