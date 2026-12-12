import { useEffect, useState } from "react";
import { Loader2, Volume2 } from "lucide-react";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useI18n } from "../i18n/useI18n";
import {
  emptyTtsConfig,
  ttsConfigLoad,
  ttsConfigSave,
  ttsStatus,
  ttsVoices,
  type TtsConfig,
  type TtsStatus,
  type TtsVoice,
} from "../lib/tts";
import { VoicePicker } from "./VoicePicker";

type TtsVoiceFieldProps = {
  workspace: string;
  characterId: string;
  characterName: string;
  /** In its own tab, explain why there is nothing to pick instead of hiding. */
  showHint?: boolean;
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
  showHint = false,
}: TtsVoiceFieldProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const [config, setConfig] = useState<TtsConfig>(emptyTtsConfig);
  const [status, setStatus] = useState<TtsStatus | null>(null);
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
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

  // Outside its own tab, nothing is shown when the engine is missing or
  // failing: the sheet already has a writing-voice section.
  if (loading) return null;
  if (!status?.configured) {
    if (!showHint) return null;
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

  const selected = config.characterVoices[characterId] ?? "";

  const save = async (next: TtsConfig) => {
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

  const choose = async (voice: string) => {
    const characterVoices = { ...config.characterVoices };
    if (voice) characterVoices[characterId] = voice;
    else delete characterVoices[characterId];
    await save({ ...config, characterVoices });
  };

  const incognito = config.incognitoCharacters ?? [];
  const speaksAsMystery = incognito.includes(characterId);
  const toggleMystery = async () => {
    const incognitoCharacters = speaksAsMystery
      ? incognito.filter((id) => id !== characterId)
      : [...incognito, characterId];
    await save({ ...config, incognitoCharacters });
  };

  return (
    <section className="tts-voice">
      <span className="tts-voice__title">
        <Volume2 size={14} />
        {t.tts.castTitle}
        {saving && <Loader2 size={12} className="spin" />}
      </span>
      <p className="tts-voice__hint">{t.tts.castHint}</p>
      <VoicePicker
        workspace={workspace}
        voices={voices}
        language={config.language}
        value={selected}
        onChange={(voice) => void choose(voice)}
        emptyLabel={
          config.defaultVoice
            ? `${t.tts.defaultVoice}: ${config.defaultVoice}`
            : t.tts.noVoice
        }
        sampleFor={() => t.tts.testPhrase(characterName || characterId)}
      />
      <label className="tts-voice__mystery">
        <input
          type="checkbox"
          checked={speaksAsMystery}
          onChange={() => void toggleMystery()}
        />
        <span>{t.tts.incognito}</span>
      </label>
      <p className="tts-voice__hint">{t.tts.incognitoHint}</p>
      {error && <p className="tts-voice__error">{error}</p>}
    </section>
  );
}
