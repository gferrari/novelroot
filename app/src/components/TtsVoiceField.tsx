import { useEffect, useState } from "react";
import { Loader2, Play, Volume2 } from "lucide-react";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useI18n } from "../i18n/useI18n";
import {
  emptyTtsConfig,
  groupTtsVoices,
  ttsAudioUrl,
  ttsConfigLoad,
  ttsConfigSave,
  ttsPreview,
  ttsStatus,
  ttsVoices,
  type TtsConfig,
  type TtsStatus,
  type TtsVoice,
} from "../lib/tts";

type TtsVoiceFieldProps = {
  workspace: string;
  characterId: string;
  characterName: string;
};

/**
 * Per-character TTS voice, chosen and previewed from the character sheet.
 * The choice lives in the workspace TTS config (`.novelroot/tts.json`), so
 * the MCP and the script reader see the same mapping.
 */
export function TtsVoiceField({
  workspace,
  characterId,
  characterName,
}: TtsVoiceFieldProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const [config, setConfig] = useState<TtsConfig>(emptyTtsConfig);
  const [status, setStatus] = useState<TtsStatus | null>(null);
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPreviewUrl(null);
    setError(null);
    Promise.all([ttsConfigLoad(workspace), ttsStatus(workspace), ttsVoices(workspace)])
      .then(([nextConfig, nextStatus, nextVoices]) => {
        if (cancelled) return;
        setConfig(nextConfig);
        setStatus(nextStatus);
        setVoices(nextVoices);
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
  }, [characterId, errorMessage, workspace]);

  if (loading) return null;
  if (!status?.configured) {
    return (
      <section className="tts-voice">
        <span className="tts-voice__title">
          <Volume2 size={14} />
          {t.tts.castTitle}
        </span>
        <p className="tts-voice__hint">{t.tts.notConfigured}</p>
      </section>
    );
  }

  const groups = groupTtsVoices(voices, config.language);
  const selected = config.characterVoices[characterId] ?? "";
  const effective = selected || config.defaultVoice;

  const choose = async (voice: string) => {
    const characterVoices = { ...config.characterVoices };
    if (voice) characterVoices[characterId] = voice;
    else delete characterVoices[characterId];
    const next = { ...config, characterVoices };
    setConfig(next);
    setSaving(true);
    setError(null);
    try {
      setConfig(await ttsConfigSave(workspace, next));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  };

  const preview = async () => {
    if (!effective || previewing) return;
    setPreviewing(true);
    setError(null);
    try {
      const audio = await ttsPreview(
        workspace,
        effective,
        t.tts.testPhrase(characterName || characterId),
      );
      setPreviewUrl(ttsAudioUrl(audio));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <section className="tts-voice">
      <span className="tts-voice__title">
        <Volume2 size={14} />
        {t.tts.castTitle}
        {saving && <Loader2 size={12} className="spin" />}
      </span>
      <p className="tts-voice__hint">{t.tts.castHint}</p>
      <div className="tts-voice__row">
        <select
          className="input"
          aria-label={t.tts.castTitle}
          value={selected}
          onChange={(event) => void choose(event.target.value)}
        >
          <option value="">
            {config.defaultVoice
              ? `${t.tts.defaultVoice}: ${config.defaultVoice}`
              : t.tts.noVoice}
          </option>
          {groups.map(([locale, list]) => (
            <optgroup key={locale} label={locale}>
              {list.map((voice) => (
                <option key={voice.id} value={voice.name}>
                  {voice.name}
                  {voice.gender ? ` · ${voice.gender}` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          onClick={() => void preview()}
          disabled={!effective || previewing}
        >
          {previewing ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
          {previewing ? t.tts.previewing : t.tts.preview}
        </button>
      </div>
      {previewUrl && <audio className="tts-voice__audio" src={previewUrl} controls autoPlay />}
      {error && <p className="tts-voice__error">{error}</p>}
    </section>
  );
}
