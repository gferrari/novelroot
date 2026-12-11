import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Loader2, Play, Volume2 } from "lucide-react";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { useI18n } from "../i18n/useI18n";
import {
  groupTtsVoices,
  ttsAudioUrl,
  ttsPreview,
  ttsSampleText,
  type TtsVoice,
} from "../lib/tts";

type VoicePickerProps = {
  workspace: string;
  voices: readonly TtsVoice[];
  language: string;
  value: string;
  onChange: (voice: string) => void;
  emptyLabel: string;
  /** Sentence used to audition a voice; defaults to a neutral one. */
  sampleFor?: (voice: TtsVoice) => string;
};

/**
 * Voice list with a play button per voice: writers audition the options
 * before choosing instead of picking blind from a native select.
 */
export function VoicePicker({
  workspace,
  voices,
  language,
  value,
  onChange,
  emptyLabel,
  sampleFor,
}: VoicePickerProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      audioRef.current = null;
    },
    [],
  );

  const groups = groupTtsVoices(voices, language);
  const current = voices.find((voice) => voice.name === value)?.name ?? value;

  const play = async (voice: TtsVoice) => {
    if (previewing) return;
    setPreviewing(voice.name);
    setError(null);
    try {
      const audio = await ttsPreview(
        workspace,
        voice.name,
        sampleFor?.(voice) ?? ttsSampleText(voice.language || language),
      );
      audioRef.current?.pause();
      const player = new Audio(ttsAudioUrl(audio));
      audioRef.current = player;
      await player.play();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPreviewing(null);
    }
  };

  const choose = (voice: string) => {
    onChange(voice);
    setOpen(false);
  };

  // The list floats over the page: entity cards clip their content, so an
  // absolutely positioned list would be cut off.
  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPlacement({
        top: rect.bottom + 4,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(160, window.innerHeight - rect.bottom - 16),
      });
    }
    setOpen(true);
  };

  return (
    <div className="voice-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="input voice-picker__current"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={toggle}
      >
        <Volume2 size={13} />
        <span>{current || emptyLabel}</span>
        <ChevronDown size={13} />
      </button>
      {open && placement &&
        createPortal(
          <div
            ref={listRef}
            className="voice-picker__list voice-picker__list--floating"
            role="listbox"
            aria-label={t.tts.castTitle}
            style={{
              top: placement.top,
              left: placement.left,
              width: placement.width,
              maxHeight: placement.maxHeight,
            }}
          >
          <button
            type="button"
            className={`voice-picker__choose voice-picker__none${value ? "" : " voice-picker__row--active"}`}
            onClick={() => choose("")}
          >
            {emptyLabel}
          </button>
          {groups.map(([locale, list]) => (
            <div className="voice-picker__group" key={locale}>
              <span className="voice-picker__group-label">{locale}</span>
              {list.map((voice) => (
                <div
                  className={`voice-picker__row${voice.name === value ? " voice-picker__row--active" : ""}`}
                  key={voice.id}
                >
                  <button
                    type="button"
                    className="voice-picker__choose"
                    onClick={() => choose(voice.name)}
                  >
                    {voice.name}
                    {voice.gender ? <small>{voice.gender}</small> : null}
                  </button>
                  <button
                    type="button"
                    className="voice-picker__play"
                    title={t.tts.preview}
                    aria-label={`${t.tts.preview}: ${voice.name}`}
                    disabled={previewing !== null}
                    onClick={() => void play(voice)}
                  >
                    {previewing === voice.name ? (
                      <Loader2 size={12} className="spin" />
                    ) : (
                      <Play size={12} />
                    )}
                  </button>
                </div>
              ))}
            </div>
          ))}
          </div>,
          document.body,
        )}
      {error && <p className="voice-picker__error">{error}</p>}
    </div>
  );
}
