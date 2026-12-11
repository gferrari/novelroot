import { useEffect, useState } from "react";
import { FolderOpen, Loader2, Save, Trash2, Volume2 } from "lucide-react";
import { useConfirm } from "./ConfirmProvider";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useI18n } from "../i18n/useI18n";
import { isDesktop, pickFile, pickWorkspaceFolder } from "../lib/tauri";
import {
  emptyTtsConfig,
  groupTtsVoices,
  ttsClearAudio,
  ttsConfigLoad,
  ttsConfigSave,
  ttsStatus,
  ttsVoices,
  type TtsConfig,
  type TtsStatus,
  type TtsVoice,
} from "../lib/tts";

type TtsSettingsProps = {
  workspace: string;
};

/**
 * Voice settings for writers: the engine ships with the app, so the default
 * screen only offers voices. Paths and threads live under Advanced.
 */
export function TtsSettings({ workspace }: TtsSettingsProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const confirm = useConfirm();
  const [config, setConfig] = useState<TtsConfig>(emptyTtsConfig);
  const [status, setStatus] = useState<TtsStatus | null>(null);
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([ttsConfigLoad(workspace), ttsStatus(workspace), ttsVoices(workspace)])
      .then(([nextConfig, nextStatus, nextVoices]) => {
        if (cancelled) return;
        setConfig(nextConfig);
        setStatus(nextStatus);
        setVoices(nextVoices);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(errorMessage(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [errorMessage, workspace]);

  const update = (patch: Partial<TtsConfig>) => {
    setMessage(null);
    setConfig((current) => ({ ...current, ...patch }));
  };

  const desktop = isDesktop();

  const browseFile = async (title: string) => {
    const selected = await pickFile(title, ["exe"]);
    if (selected) update({ pttsPath: selected });
  };

  const browseFolder = async (key: "modelDir" | "voicesDir", title: string) => {
    const selected = await pickWorkspaceFolder(title);
    if (selected) update({ [key]: selected } as Partial<TtsConfig>);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await ttsConfigSave(workspace, config);
      setConfig(next);
      const [nextStatus, nextVoices] = await Promise.all([
        ttsStatus(workspace),
        ttsVoices(workspace),
      ]);
      setStatus(nextStatus);
      setVoices(nextVoices);
      setMessage(t.tts.saved);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const clearAudios = async () => {
    const accepted = await confirm({
      title: t.tts.clearAudios,
      body: t.tts.clearConfirm,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;
    setError(null);
    setMessage(null);
    try {
      const removed = await ttsClearAudio(workspace);
      setMessage(t.tts.cleared(removed));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  if (loading) return <div className="editor__loading">{t.editor.loading}</div>;

  const groups = groupTtsVoices(voices, config.language);
  const voiceOptions = groups.flatMap(([, list]) => list);

  return (
    <div className="tts-settings">
      <div className="settings-section-head">
        <h2>{t.tts.title}</h2>
        <p>{t.tts.subtitle}</p>
      </div>

      <div className={`tts-settings__status${status?.configured ? " tts-settings__status--ok" : ""}`}>
        <Volume2 size={15} />
        <strong>{status?.configured ? t.tts.ready : t.tts.missing}</strong>
        {status && status.voiceCount > 0 && (
          <span>{t.tts.voiceCount(status.voiceCount)}</span>
        )}
      </div>

      <div className="tts-settings__grid">
        <label className="sync-field">
          <span>{t.tts.defaultVoice}</span>
          <select
            className="input"
            value={config.defaultVoice}
            onChange={(event) => update({ defaultVoice: event.target.value })}
          >
            <option value="">{t.tts.noVoice}</option>
            {voiceOptions.map((voice) => (
              <option key={voice.id} value={voice.name}>
                {voice.name} · {voice.locale}
              </option>
            ))}
          </select>
        </label>
        <label className="sync-field">
          <span>{t.tts.narratorVoice}</span>
          <select
            className="input"
            value={config.narratorVoice}
            onChange={(event) => update({ narratorVoice: event.target.value })}
          >
            <option value="">{t.tts.noVoice}</option>
            {voiceOptions.map((voice) => (
              <option key={voice.id} value={voice.name}>
                {voice.name} · {voice.locale}
              </option>
            ))}
          </select>
        </label>
      </div>

      <details className="tts-advanced">
        <summary>{t.tts.advanced}</summary>
        <p className="settings-inline-note">{t.tts.pathsHint}</p>
        <div className="tts-settings__grid">
          <div className="sync-field sync-field--wide">
            <span>{t.tts.runtime}</span>
            <div className="tts-path">
              <input
                className="input"
                value={config.pttsPath}
                autoCapitalize="none"
                autoCorrect="off"
                onChange={(event) => update({ pttsPath: event.target.value })}
              />
              <button
                type="button"
                className="btn"
                disabled={!desktop}
                onClick={() => void browseFile(t.tts.runtime)}
              >
                <FolderOpen size={13} />
                {t.tts.browse}
              </button>
            </div>
          </div>
          <div className="sync-field sync-field--wide">
            <span>{t.tts.model}</span>
            <div className="tts-path">
              <input
                className="input"
                value={config.modelDir}
                autoCapitalize="none"
                autoCorrect="off"
                onChange={(event) => update({ modelDir: event.target.value })}
              />
              <button
                type="button"
                className="btn"
                disabled={!desktop}
                onClick={() => void browseFolder("modelDir", t.tts.model)}
              >
                <FolderOpen size={13} />
                {t.tts.chooseFolder}
              </button>
            </div>
          </div>
          <div className="sync-field sync-field--wide">
            <span>{t.tts.voices}</span>
            <div className="tts-path">
              <input
                className="input"
                value={config.voicesDir}
                autoCapitalize="none"
                autoCorrect="off"
                onChange={(event) => update({ voicesDir: event.target.value })}
              />
              <button
                type="button"
                className="btn"
                disabled={!desktop}
                onClick={() => void browseFolder("voicesDir", t.tts.voices)}
              >
                <FolderOpen size={13} />
                {t.tts.chooseFolder}
              </button>
            </div>
          </div>
          <label className="sync-field">
            <span>{t.tts.language}</span>
            <select
              className="input"
              value={config.language}
              onChange={(event) => update({ language: event.target.value })}
            >
              <option value="es">Español</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="de">Deutsch</option>
              <option value="pt">Português</option>
            </select>
          </label>
          <label className="sync-field">
            <span>{t.tts.threads}</span>
            <input
              className="input"
              type="number"
              min={1}
              max={64}
              value={config.threads}
              onChange={(event) => update({ threads: Number(event.target.value) || 8 })}
            />
          </label>
        </div>
      </details>

      <div className="tts-settings__actions">
        <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
          {t.tts.save}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => void clearAudios()}>
          <Trash2 size={14} />
          {t.tts.clearAudios}
        </button>
        {message && <span className="tts-settings__message">{message}</span>}
        {error && <span className="create-form__error">{error}</span>}
      </div>
    </div>
  );
}
