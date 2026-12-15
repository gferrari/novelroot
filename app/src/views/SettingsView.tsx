import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Copy,
  Plus,
  Puzzle,
  RefreshCw,
  Save,
  Server,
  Settings2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TtsSettings } from "../components/TtsSettings";
import { TAB_ICONS } from "../components/tabIcons";
import { LanguageSelector } from "../components/LanguageSelector";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import {
  applyContentWidth,
  applyEdgeFadeStrength,
  applyFontScale,
  FONT_SCALE_OPTIONS,
  readContentWidth,
  readEdgeFadeStrength,
  readEditorFontMode,
  readFontScale,
  writeContentWidth,
  writeEdgeFadeStrength,
  writeEditorFontMode,
  writeFontScale,
  type ContentWidth,
  type EdgeFadeStrength,
  type EditorFontMode,
  type FontScale,
} from "../lib/editorPreferences";
import { useTheme } from "../theme/ThemeProvider";
import { THEME_IDS } from "../theme/themes";
import {
  CUSTOM_FIELD_KINDS,
  emptyCustomFieldDrafts,
  loadCustomFieldsDocument,
  saveCustomFieldsDocument,
  validateCustomFields,
  type CustomFieldConfig,
  type CustomFieldDrafts,
  type CustomFieldKind,
  type CustomFieldsDocument,
} from "../lib/schema/customFields";
import { useWorkspaceSchemaRefresh, useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { copyMcpPrompt } from "../lib/mcp";
import { isDesktop } from "../lib/tauri";
import { useMcp } from "../state/mcp";
import { usePlugins } from "../plugins/PluginProvider";
import { SyncConfigPanel } from "../plugins/sync/SyncConfigPanel";
import { localizePlugin } from "../plugins/localizePlugin";
import type { PluginSettingField } from "../plugins/types";

export type SettingsSection = "appearance" | "reading" | "tts" | "mcp" | "fields" | "plugins";

type SettingsViewProps = {
  workspace: string;
  initialSection?: SettingsSection;
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

const FIELD_KIND_ICONS = {
  scene: TAB_ICONS.sceneKind,
  character: TAB_ICONS.characterKind,
  voice: TAB_ICONS.voice,
  location: TAB_ICONS.locations,
  note: TAB_ICONS.notes,
} satisfies Record<CustomFieldKind, LucideIcon>;

function SettingLabel({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="settings-field__label">
      <span>{label}</span>
      <small>{hint}</small>
    </span>
  );
}

function PluginSettingControl({
  pluginId,
  field,
  value,
}: {
  pluginId: string;
  field: PluginSettingField;
  value: unknown;
}) {
  const { setSetting } = usePlugins();
  const copy = (
    <span className="settings-plugin__setting-copy">
      <strong>{field.label}</strong>
      {field.hint && <small>{field.hint}</small>}
    </span>
  );

  if (field.kind === "boolean") {
    const checked = typeof value === "boolean" ? value : field.defaultValue;
    return (
      <div className="settings-plugin__setting">
        {copy}
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={field.label}
          className={`settings-plugin__switch${
            checked ? " settings-plugin__switch--on" : ""
          }`}
          onClick={() => setSetting(pluginId, field.key, !checked)}
        >
          <i />
        </button>
      </div>
    );
  }

  if (field.kind === "number") {
    const numeric = Number(
      typeof value === "string" && value.trim() ? value : field.defaultValue,
    );
    return (
      <label className="settings-plugin__setting">
        {copy}
        <input
          className="input settings-number"
          type="number"
          min={field.min}
          max={field.max}
          value={Number.isFinite(numeric) ? numeric : field.defaultValue}
          onChange={(event) => setSetting(pluginId, field.key, event.target.value)}
        />
      </label>
    );
  }

  const selected =
    typeof value === "string" && field.options.some((option) => option.value === value)
      ? value
      : field.defaultValue;
  return (
    <label className="settings-plugin__setting">
      {copy}
      <select
        className="input settings-select"
        value={selected}
        onChange={(event) => setSetting(pluginId, field.key, event.target.value)}
      >
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SettingsView({
  workspace,
  initialSection = "appearance",
  onBack,
  onDirtyChange,
}: SettingsViewProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const confirm = useConfirm();
  const { statusFor, activate, deactivate } = useMcp();
  const mcp = statusFor(workspace);
  const mcpEnabled = mcp.phase === "ready" || mcp.phase === "preparing";
  const mcpStatusLabel =
    mcp.phase === "ready"
      ? t.settings.mcp.statusReady
      : mcp.phase === "preparing"
        ? t.settings.mcp.activating
        : mcp.phase === "error"
          ? t.settings.mcp.statusError
          : t.settings.mcp.statusIdle;
  const { plugins, isEnabled, settingsFor, togglePlugin } = usePlugins();
  const localizedPlugins = useMemo(() => plugins.map((plugin) => localizePlugin(plugin, t)), [plugins, t]);
  const { choice: themeChoice, setChoice: setThemeChoice } = useTheme();
  const schemas = useWorkspaceSchemas();
  const refreshSchemas = useWorkspaceSchemaRefresh();
  const [section, setSection] = useState<SettingsSection>(initialSection);
  useEffect(() => setSection(initialSection), [initialSection]);
  const [kind, setKind] = useState<CustomFieldKind>("scene");
  const [loaded, setLoaded] = useState<CustomFieldsDocument | null>(null);
  const [drafts, setDrafts] = useState<CustomFieldDrafts>(emptyCustomFieldDrafts);
  const [baseline, setBaseline] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [edgeFade, setEdgeFade] = useState<EdgeFadeStrength>(() =>
    readEdgeFadeStrength(localStorage),
  );
  const [contentWidth, setContentWidth] = useState<ContentWidth>(() =>
    readContentWidth(localStorage),
  );
  const [fontScale, setFontScale] = useState<FontScale>(() =>
    readFontScale(localStorage),
  );
  const [editorFont, setEditorFont] = useState<EditorFontMode>(() =>
    readEditorFontMode(localStorage),
  );
  const desktop = isDesktop();
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpCopied, setMcpCopied] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const mcpWorking = mcpBusy || mcp.phase === "preparing";
  const mcpMessage = mcpError ?? mcp.error;

  useEffect(() => {
    setMcpCopied(false);
    setMcpError(null);
  }, [workspace]);

  const changeEdgeFade = (strength: EdgeFadeStrength) => {
    setEdgeFade(strength);
    writeEdgeFadeStrength(localStorage, strength);
    applyEdgeFadeStrength(strength);
  };

  const changeContentWidth = (width: ContentWidth) => {
    setContentWidth(width);
    writeContentWidth(localStorage, width);
    applyContentWidth(width);
  };

  const changeFontScale = (scale: FontScale) => {
    setFontScale(scale);
    writeFontScale(localStorage, scale);
    applyFontScale(scale);
  };

  const changeEditorFont = (mode: EditorFontMode) => {
    setEditorFont(mode);
    writeEditorFontMode(localStorage, mode);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await loadCustomFieldsDocument(workspace);
      setLoaded(next);
      setDrafts(next.fields);
      setBaseline(JSON.stringify(next.fields));
      setSaved(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = baseline !== JSON.stringify(drafts);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const issues = useMemo(
    () =>
      CUSTOM_FIELD_KINDS.flatMap((entry) =>
        validateCustomFields(entry, drafts[entry]).map((issue) => ({ ...issue, kind: entry })),
      ),
    [drafts],
  );

  const updateField = (index: number, patch: Partial<CustomFieldConfig>) => {
    setSaved(false);
    setDrafts((current) => ({
      ...current,
      [kind]: current[kind].map((field, position) =>
        position === index ? { ...field, ...patch } : field,
      ),
    }));
  };

  const addField = () => {
    setSaved(false);
    setDrafts((current) => ({
      ...current,
      [kind]: [
        ...current[kind],
        { key: "", heading: "", label: "", type: "text", custom: true },
      ],
    }));
  };

  const removeField = (index: number) => {
    setSaved(false);
    setDrafts((current) => ({
      ...current,
      [kind]: current[kind].filter((_, position) => position !== index),
    }));
  };

  const save = async () => {
    if (!loaded || !dirty || busy) return;
    if (issues.length > 0) {
      setKind(issues[0].kind);
      setError(t.settings.validationError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await saveCustomFieldsDocument(workspace, drafts, loaded.doc.mtimeMs);
      if (result.kind === "conflict") {
        setLoaded(result.document);
        setError(t.settings.conflictError);
        return;
      }
      setLoaded(result.document);
      setDrafts(result.document.fields);
      setBaseline(JSON.stringify(result.document.fields));
      await refreshSchemas();
      setSaved(true);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const back = async () => {
    if (dirty) {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.settings.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
    }
    onBack();
  };

  const activateMcp = async () => {
    if (mcpWorking) return;
    setMcpBusy(true);
    setMcpError(null);
    setMcpCopied(false);
    try {
      const prepared = await activate(workspace);
      try {
        await copyMcpPrompt(prepared.prompt);
        setMcpCopied(true);
      } catch {
        setMcpError(t.settings.mcp.copyError);
      }
    } catch {
      // The provider already exposes the activation error next to the MCP state.
    } finally {
      setMcpBusy(false);
    }
  };

  const copyPreparedMcp = async () => {
    if (!mcp.prepared || mcpWorking) return;
    setMcpBusy(true);
    setMcpError(null);
    try {
      await copyMcpPrompt(mcp.prepared.prompt);
      setMcpCopied(true);
    } catch (reason) {
      setMcpCopied(false);
      setMcpError(errorMessage(reason));
    } finally {
      setMcpBusy(false);
    }
  };

  const disableMcp = () => {
    if (mcpWorking) return;
    deactivate(workspace);
    setMcpCopied(false);
    setMcpError(null);
  };

  const revalidateMcp = async () => {
    if (mcpWorking) return;
    setMcpBusy(true);
    setMcpCopied(false);
    setMcpError(null);
    try {
      await activate(workspace);
    } catch {
      // The provider keeps the activation error for the status row.
    } finally {
      setMcpBusy(false);
    }
  };

  const selectedIssues = issues.filter((issue) => issue.kind === kind);
  const anchors = [...new Set([
    ...schemas[kind].sections.map((section) => section.key),
    ...drafts[kind].map((field) => field.key).filter(Boolean),
  ])];

  return (
    <section className="settings-view">
      <header className="settings-view__head">
        <button type="button" className="btn btn--ghost" onClick={() => void back()}>
          <ArrowLeft />
          {t.editor.back}
        </button>
        <div className="settings-view__titles">
          <h1>{t.settings.title}</h1>
          <p>{t.settings.subtitle}</p>
        </div>
        <div className="settings-view__actions">
          <span className={`pill ${dirty ? "pill--dirty" : "pill--saved"}`}>
            {dirty ? t.status.dirty : saved ? t.status.saved : t.settings.ready}
          </span>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!dirty || busy || loading || loaded === null}
            onClick={() => void save()}
          >
            <Save />
            {busy ? t.forms.saving : t.settings.save}
          </button>
        </div>
      </header>

      <div className="settings-view__body">
        <nav className="settings-nav" aria-label={t.settings.title}>
          {(
            [
              ["appearance", t.settings.nav.appearance],
              ["reading", t.settings.nav.reading],
              ["tts", t.settings.nav.tts],
              ["mcp", t.settings.nav.mcp],
              ["fields", t.settings.nav.fields],
              ["plugins", t.settings.nav.plugins],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={section === id ? "settings-nav__item settings-nav__item--active" : "settings-nav__item"}
              aria-current={section === id ? "page" : undefined}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="settings-view__scroll">
          <div className="settings-view__inner">
          {section === "appearance" && (
            <>
              <div className="settings-section-head">
                <h2>{t.settings.appearanceTitle}</h2>
                <p>{t.settings.appearanceHint}</p>
              </div>

              <LanguageSelector />

              <section className="settings-appearance">
                <div>
                  <h2>{t.settings.theme}</h2>
                  <p>{t.settings.themeHint}</p>
                </div>
                <select
                  className="input settings-select"
                  value={themeChoice}
                  aria-label={t.settings.theme}
                  onChange={(event) => setThemeChoice(event.target.value as typeof themeChoice)}
                >
                  {THEME_IDS.map((id) => (
                    <option key={id} value={id}>
                      {t.themes[id]}
                    </option>
                  ))}
                </select>
              </section>

              <section className="settings-appearance">
                <div>
                  <h2>{t.settings.fontScale}</h2>
                  <p>{t.settings.fontScaleHint}</p>
                </div>
                <div className="settings-appearance__stack">
                  <select
                    className="input settings-select"
                    value={fontScale}
                    aria-label={t.settings.fontScale}
                    onChange={(event) => changeFontScale(Number(event.target.value) as FontScale)}
                  >
                    {FONT_SCALE_OPTIONS.map((scale) => (
                      <option key={scale} value={scale}>
                        {scale} %
                      </option>
                    ))}
                  </select>
                  <span className="settings-font-preview">{t.settings.fontScalePreview}</span>
                </div>
              </section>

              <section className="settings-appearance">
                <div>
                  <h2>{t.settings.contentWidth}</h2>
                  <p>{t.settings.contentWidthHint}</p>
                </div>
                <div className="settings-appearance__options" role="group" aria-label={t.settings.contentWidth}>
                  {(["stretch", "full"] as const).map((width) => (
                    <button
                      key={width}
                      type="button"
                      className={contentWidth === width ? "settings-appearance__option settings-appearance__option--active" : "settings-appearance__option"}
                      aria-pressed={contentWidth === width}
                      onClick={() => changeContentWidth(width)}
                    >
                      {t.settings.contentWidthLevels[width]}
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-appearance">
                <div>
                  <h2>{t.settings.edgeFade}</h2>
                  <p>{t.settings.edgeFadeHint}</p>
                </div>
                <div className="settings-appearance__options" role="group" aria-label={t.settings.edgeFade}>
                  {(["faint", "soft", "clear"] as const).map((strength) => (
                    <button
                      key={strength}
                      type="button"
                      className={edgeFade === strength ? "settings-appearance__option settings-appearance__option--active" : "settings-appearance__option"}
                      aria-pressed={edgeFade === strength}
                      onClick={() => changeEdgeFade(strength)}
                    >
                      {t.settings.edgeFadeLevels[strength]}
                    </button>
                  ))}
                </div>
              </section>

              <p className="settings-inline-note">{t.settings.motionHint}</p>
            </>
          )}

          {section === "reading" && (
            <>
              <div className="settings-section-head">
                <h2>{t.settings.readingTitle}</h2>
                <p>{t.settings.readingHint}</p>
              </div>
              <section className="settings-appearance">
                <div>
                  <h2>{t.settings.editorFont}</h2>
                  <p>{t.settings.editorFontHint}</p>
                </div>
                <select
                  className="input settings-select"
                  value={editorFont}
                  aria-label={t.settings.editorFont}
                  onChange={(event) => changeEditorFont(event.target.value as EditorFontMode)}
                >
                  <option value="mono">{t.settings.editorFontMono}</option>
                  <option value="proportional">{t.settings.editorFontProportional}</option>
                </select>
              </section>
            </>
          )}

          {section === "tts" && <TtsSettings workspace={workspace} />}

          {section === "mcp" && (
              <section className="settings-mcp">
            <div className="settings-mcp__head">
              <span className="settings-mcp__icon"><Server size={17} /></span>
              <div className="settings-mcp__copy">
                <h2>{t.settings.mcp.title}</h2>
                <p>{t.settings.mcp.subtitle}</p>
              </div>
              <div className="settings-mcp__switch-row">
                <span>{t.settings.mcp.enable}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={mcpEnabled}
                  aria-label={t.settings.mcp.enable}
                  className={`settings-plugin__switch${
                    mcpEnabled ? " settings-plugin__switch--on" : ""
                  }`}
                  disabled={!desktop || mcpWorking}
                  onClick={() => void (mcpEnabled ? disableMcp() : activateMcp())}
                >
                  <i />
                </button>
              </div>
            </div>

            <div className="settings-mcp__status">
              <span className={`settings-mcp__dot settings-mcp__dot--${mcp.phase}`} />
              <strong>{mcpStatusLabel}</strong>
              <span className="settings-mcp__transport">
                {t.settings.mcp.transportStdio}
              </span>
              {mcp.prepared && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={mcpWorking}
                    onClick={() => void revalidateMcp()}
                  >
                    <RefreshCw />
                    {t.settings.mcp.revalidate}
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={mcpWorking}
                    onClick={() => void copyPreparedMcp()}
                  >
                    <Copy />
                    {mcp.phase === "preparing"
                      ? t.settings.mcp.activating
                      : t.settings.mcp.copyPrompt}
                  </button>
                </>
              )}
            </div>

            <p className="settings-mcp__hint">{t.settings.mcp.hint}</p>
            {!desktop && <p className="settings-mcp__desktop">{t.settings.mcp.desktopOnly}</p>}
            {!mcpEnabled && mcp.phase !== "error" && (
              <p className="settings-mcp__off">{t.settings.mcp.disabledHint}</p>
            )}
            {mcpCopied && (
              <p className="settings-mcp__copied" role="status">{t.settings.mcp.copied}</p>
            )}
            {mcpMessage && (
              <div className="create-form__error" role="alert">
                <strong>{t.settings.mcp.errorTitle}</strong>
                <span>{mcpMessage}</span>
              </div>
            )}
            {mcp.prepared && (
              <div className="settings-mcp__prompt">
                <label htmlFor="settings-mcp-prompt">{t.settings.mcp.promptLabel}</label>
                <textarea
                  id="settings-mcp-prompt"
                  readOnly
                  rows={11}
                  value={mcp.prepared.prompt}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={mcpWorking}
                  onClick={() => void copyPreparedMcp()}
                >
                  <Copy />
                  {t.settings.mcp.copyPrompt}
                </button>
              </div>
            )}
              </section>
          )}

          {section === "fields" && (
            <>
              <div className="settings-section-head">
                <h2>{t.settings.fieldsTitle}</h2>
                <p>{t.settings.fieldsTitleHint}</p>
              </div>
              <div className="settings-view__notice">
                <Settings2 size={16} />
                <p>{t.settings.preservationNotice}</p>
              </div>

          {error && (
            <div className="editor__banner editor__banner--error" role="alert">
              <TriangleAlert size={14} />
              <div className="editor__banner-text">
                <strong>{t.settings.errorTitle}</strong>
                <span>{error}</span>
              </div>
              <button type="button" className="btn" onClick={() => void load()}>
                {t.settings.reload}
              </button>
            </div>
          )}

          <SegmentedTabs
            label={t.settings.fieldsTitle}
            tabs={CUSTOM_FIELD_KINDS.map((entry) => ({
              id: entry,
              label: schemas[entry].singular,
              icon: FIELD_KIND_ICONS[entry],
              active: kind === entry,
              count: drafts[entry].length,
              onSelect: () => setKind(entry),
            }))}
          />

          {loading ? (
            <div className="editor__loading">{t.editor.loading}</div>
          ) : (
            <div className="settings-view__panel" role="tabpanel">
              <div className="settings-view__panel-head">
                <div>
                  <h2>{schemas[kind].singular}</h2>
                  <p>{t.settings.fieldsHint}</p>
                </div>
                <button type="button" className="btn" onClick={addField}>
                  <Plus />
                  {t.settings.addField}
                </button>
              </div>

              {selectedIssues.length > 0 && (
                <div className="create-form__error" role="alert">
                  {t.settings.validationError}
                  <ul>
                    {selectedIssues.map((issue, index) => (
                      <li key={`${issue.index}-${issue.code}-${index}`}>
                        {t.settings.fieldNumber(issue.index + 1)}: {t.settings.errors[issue.code]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {drafts[kind].length === 0 ? (
                <div className="settings-view__empty">{t.settings.empty}</div>
              ) : (
                <div className="settings-view__fields">
                  {drafts[kind].map((field, index) => {
                    const anchor = field.after ?? field.before ?? "";
                    return (
                      <section className="settings-field" key={index}>
                        <div className="settings-field__head">
                          <strong>{t.settings.fieldNumber(index + 1)}</strong>
                          <button
                            type="button"
                            className="icon-btn"
                            title={t.settings.removeField}
                            aria-label={t.settings.removeField}
                            onClick={() => removeField(index)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <div className="form-grid">
                          <label className="field">
                            <SettingLabel label={t.settings.key} hint={t.settings.fieldHints.key} />
                            <input
                              className="input"
                              value={field.key}
                              placeholder="return"
                              onChange={(event) => updateField(index, { key: event.target.value })}
                            />
                          </label>
                          <label className="field">
                            <SettingLabel label={t.settings.label} hint={t.settings.fieldHints.label} />
                            <input
                              className="input"
                              value={field.label}
                              placeholder={t.settings.fieldLabelPlaceholder}
                              onChange={(event) => updateField(index, { label: event.target.value })}
                            />
                          </label>
                          <label className="field">
                            <SettingLabel label={t.settings.heading} hint={t.settings.fieldHints.heading} />
                            <input
                              className="input"
                              value={field.heading}
                              placeholder="Return"
                              onChange={(event) => updateField(index, { heading: event.target.value })}
                            />
                          </label>
                          <label className="field">
                            <SettingLabel label={t.settings.type} hint={t.settings.fieldHints.type} />
                            <select
                              className="input"
                              value={field.type}
                              onChange={(event) =>
                                updateField(index, { type: event.target.value as CustomFieldConfig["type"] })
                              }
                            >
                              <option value="text">{t.settings.types.text}</option>
                              <option value="list">{t.settings.types.list}</option>
                            </select>
                          </label>
                          {field.type === "list" && (
                            <label className="field">
                              <SettingLabel label={t.settings.listStyle} hint={t.settings.fieldHints.listStyle} />
                              <select
                                className="input"
                                value={field.listStyle ?? "unordered"}
                                onChange={(event) =>
                                  updateField(index, {
                                    listStyle: event.target.value as CustomFieldConfig["listStyle"],
                                  })
                                }
                              >
                                <option value="unordered">{t.settings.listStyles.unordered}</option>
                                <option value="ordered">{t.settings.listStyles.ordered}</option>
                              </select>
                            </label>
                          )}
                          {field.type === "text" && (
                            <label className="field">
                              <SettingLabel label={t.settings.rows} hint={t.settings.fieldHints.rows} />
                              <input
                                className="input"
                                type="number"
                                min={1}
                                max={20}
                                value={field.rows ?? ""}
                                onChange={(event) =>
                                  updateField(index, {
                                    rows: event.target.value ? Number(event.target.value) : undefined,
                                  })
                                }
                              />
                            </label>
                          )}
                          <label className="field">
                            <SettingLabel label={t.settings.anchor} hint={t.settings.fieldHints.anchor} />
                            <select
                              className="input"
                              value={anchor}
                              onChange={(event) => {
                                const value = event.target.value;
                                updateField(index, {
                                  after: value || undefined,
                                  before: undefined,
                                });
                              }}
                            >
                              <option value="">{t.settings.atEnd}</option>
                              {anchors
                                .filter((entry) => entry !== field.key)
                                .map((entry) => (
                                  <option key={entry} value={entry}>
                                    {entry}
                                  </option>
                                ))}
                            </select>
                          </label>
                          {anchor && (
                            <label className="field">
                              <SettingLabel label={t.settings.position} hint={t.settings.fieldHints.position} />
                              <select
                                className="input"
                                value={field.before ? "before" : "after"}
                                onChange={(event) =>
                                  updateField(
                                    index,
                                    event.target.value === "before"
                                      ? { after: undefined, before: anchor }
                                      : { after: anchor, before: undefined },
                                  )
                                }
                              >
                                <option value="after">{t.settings.after}</option>
                                <option value="before">{t.settings.before}</option>
                              </select>
                            </label>
                          )}
                          <label className="field field--wide">
                            <SettingLabel label={t.settings.help} hint={t.settings.fieldHints.help} />
                            <input
                              className="input"
                              value={field.help ?? ""}
                              onChange={(event) =>
                                updateField(index, { help: event.target.value || undefined })
                              }
                            />
                          </label>
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          )}
            </>
          )}

          {section === "plugins" && (
            <>
              <div className="settings-section-head">
                <h2>{t.plugins.title}</h2>
                <p>{t.plugins.hint}</p>
              </div>

              <div className="settings-plugins">
                {localizedPlugins.map((plugin) => {
                  const enabled = isEnabled(plugin.id);
                  const values = settingsFor(plugin.id);
                  return (
                    <section className="settings-plugin" key={plugin.id}>
                      <div className="settings-plugin__head">
                        <span className="settings-plugin__icon">
                          <Puzzle size={17} />
                        </span>
                        <div className="settings-plugin__copy">
                          <h2>
                            {plugin.name}
                            <span className="settings-plugin__version">
                              {t.plugins.versionLabel(plugin.version)}
                            </span>
                            <span className="settings-plugin__builtin">
                              {t.plugins.builtIn}
                            </span>
                          </h2>
                          <p>{plugin.description}</p>
                        </div>
                        <div className="settings-plugin__actions">
                          <span
                            className={`settings-plugin__state${
                              enabled ? " settings-plugin__state--on" : ""
                            }`}
                          >
                            {enabled ? t.plugins.enabled : t.plugins.disabled}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={`${
                              enabled ? t.plugins.disable : t.plugins.enable
                            } ${plugin.name}`}
                            className={`settings-plugin__switch${
                              enabled ? " settings-plugin__switch--on" : ""
                            }`}
                            onClick={() => togglePlugin(plugin.id)}
                          >
                            <i />
                          </button>
                        </div>
                      </div>

                      {plugin.settings && plugin.settings.length > 0 ? (
                        <div className="settings-plugin__settings">
                          {plugin.settings.map((field) => (
                            <PluginSettingControl
                              key={field.key}
                              pluginId={plugin.id}
                              field={field}
                              value={values[field.key]}
                            />
                          ))}
                        </div>
                      ) : null}
                      {plugin.id === "sync" ? (
                        <div className="settings-plugin__settings">
                          <SyncConfigPanel workspace={workspace} />
                        </div>
                      ) : !plugin.settings || plugin.settings.length === 0 ? (
                        <p className="settings-plugin__empty">
                          {t.plugins.noSettings}
                        </p>
                      ) : null}
                    </section>
                  );
                })}
              </div>

              <p className="settings-inline-note">{t.plugins.builtInNote}</p>
            </>
          )}
        </div>
      </div>
      </div>
    </section>
  );
}
