import type { ScriptReaderBlock } from "./scriptReader";
import { normalizeSpeakerName } from "./speakerLabels";
import { mockTts } from "./mock";
import { isDesktop } from "./tauri";
import { invokeCommand } from "./tauriInvoke";

/**
 * The browser preview has no Rust side, so it answers with demo voice data;
 * the desktop app always goes through the real TTS commands.
 */
function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return isDesktop() ? invokeCommand<T>(command, args) : mockTts<T>(command, args);
}

export type TtsVoice = {
  id: string;
  name: string;
  language: string;
  locale: string;
  gender: string;
  age: string;
  description: string;
};

export type TtsConfig = {
  pttsPath: string;
  modelDir: string;
  voicesDir: string;
  language: string;
  threads: number;
  defaultVoice: string;
  narratorVoice: string;
  /** Character id -> catalog voice name. */
  characterVoices: Record<string, string>;
  /** Scene id -> speaker label ("???") -> character id. */
  sceneSpeakerAliases: Record<string, Record<string, string>>;
  /** Characters that may also speak as "???". */
  incognitoCharacters: string[];
};

export type TtsStatus = {
  configured: boolean;
  pttsReady: boolean;
  modelReady: boolean;
  voicesReady: boolean;
  voiceCount: number;
  languages: string[];
  pttsPath: string;
  modelDir: string;
  voicesDir: string;
};

export type TtsAudio = {
  dataBase64: string;
  mime: string;
  size: number;
};

export type TtsSegment = {
  /** Character id, or empty for narration. */
  speaker: string;
  speakerName: string;
  text: string;
};

export type TtsSceneResult = {
  sceneId: string;
  file: string;
  format: "wav";
  durationMs: number;
  lines: number;
  cached: boolean;
};

export type TtsIndexEntry = {
  hash: string;
  file: string;
  format: "wav";
  durationMs: number;
  lines: number;
  generatedAt: string;
};

export function emptyTtsConfig(): TtsConfig {
  return {
    pttsPath: "",
    modelDir: "",
    voicesDir: "",
    language: "es",
    threads: 8,
    defaultVoice: "",
    narratorVoice: "",
    characterVoices: {},
    sceneSpeakerAliases: {},
    incognitoCharacters: [],
  };
}

export function ttsConfigLoad(workspace: string): Promise<TtsConfig> {
  return call<TtsConfig>("tts_config_load", { workspace });
}

export function ttsConfigSave(workspace: string, config: TtsConfig): Promise<TtsConfig> {
  return call<TtsConfig>("tts_config_save", { workspace, config });
}

export function ttsStatus(workspace: string): Promise<TtsStatus> {
  return call<TtsStatus>("tts_status", { workspace });
}

export function ttsVoices(workspace: string): Promise<TtsVoice[]> {
  return call<TtsVoice[]>("tts_voices", { workspace });
}

export function ttsPreview(workspace: string, voice: string, text: string): Promise<TtsAudio> {
  return call<TtsAudio>("tts_preview", { workspace, voice, text });
}

export function ttsGenerateScene(
  workspace: string,
  sceneId: string,
  segments: readonly TtsSegment[],
  force = false,
): Promise<TtsSceneResult> {
  return call<TtsSceneResult>("tts_generate_scene", {
    workspace,
    sceneId,
    segments,
    force,
  });
}

export type TtsExportResult = {
  exported: number;
  skipped: number;
  removed: number;
  errors: string[];
};

/** Compresses scene audio to `audio/tts/<scene>.ogg` for syncing to the phone. */
export function ttsExportAudio(
  workspace: string,
  converterPath: string,
): Promise<TtsExportResult> {
  return call<TtsExportResult>("tts_export_audio", { workspace, converterPath });
}

/** True when the stored scene audio matches this text and these voices. */
export function ttsSceneMatches(
  workspace: string,
  sceneId: string,
  segments: readonly TtsSegment[],
): Promise<boolean> {
  return call<boolean>("tts_scene_matches", { workspace, sceneId, segments });
}

export function ttsSceneIndex(workspace: string): Promise<Record<string, TtsIndexEntry>> {
  return call<Record<string, TtsIndexEntry>>("tts_scene_index", { workspace });
}

export function ttsReadScene(workspace: string, sceneId: string): Promise<TtsAudio | null> {
  return call<TtsAudio | null>("tts_read_scene", { workspace, sceneId });
}

/** Deletes generated speech: one scene, or every scene when sceneId is omitted. */
export function ttsClearAudio(workspace: string, sceneId?: string): Promise<number> {
  return call<number>("tts_clear_audio", {
    workspace,
    sceneId: sceneId ?? null,
  });
}

export function ttsAudioUrl(audio: Pick<TtsAudio, "dataBase64" | "mime">): string {
  return `data:${audio.mime};base64,${audio.dataBase64}`;
}

export function ttsSeconds(durationMs: number): string {
  const total = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Spanish (or any language) voices grouped by locale for a select. */
export function groupTtsVoices(
  voices: readonly TtsVoice[],
  language = "es",
): Array<[string, TtsVoice[]]> {
  const groups = new Map<string, TtsVoice[]>();
  for (const voice of voices) {
    if (language && !voice.language.toLowerCase().startsWith(language.toLowerCase())) continue;
    const key = voice.locale || voice.language || "?";
    const list = groups.get(key) ?? [];
    list.push(voice);
    groups.set(key, list);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function ttsVoiceNames(voices: readonly TtsVoice[]): string[] {
  return voices.map((voice) => voice.name);
}

const SAMPLE_PHRASES: Record<string, string> = {
  es: "Hola, esta es una prueba de voz. La lluvia golpea la ventana.",
  en: "Hello, this is a voice test. The rain hits the window.",
  fr: "Bonjour, ceci est un test de voix. La pluie frappe la fenêtre.",
  de: "Hallo, das ist ein Stimmentest. Der Regen schlägt ans Fenster.",
  pt: "Olá, este é um teste de voz. A chuva bate na janela.",
};

/** Neutral sentence to audition a voice in its own language. */
export function ttsSampleText(language: string): string {
  const key = language.trim().toLowerCase().split("-")[0];
  return SAMPLE_PHRASES[key] ?? SAMPLE_PHRASES.es;
}

/**
 * Reading order of a script as TTS segments: narration and dialogue in order,
 * choice prompts and options read by the narrator. Stage directions
 * (background, sound, jumps, sets) are not spoken.
 */
export function ttsSegmentsFromBlocks(
  blocks: readonly ScriptReaderBlock[],
  characterIdByName: Readonly<Record<string, string>>,
): TtsSegment[] {
  const segments: TtsSegment[] = [];
  const push = (speakerName: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const name = speakerName.trim();
    // A named speaker without a sheet ("???") must not fall back to the
    // narration voice: the pseudo id keeps it as a character-like speaker.
    const speaker = name
      ? characterIdByName[normalizeSpeakerName(name)] ?? `name:${normalizeSpeakerName(name)}`
      : "";
    segments.push({ speaker, speakerName: name, text: clean });
  };
  for (const block of blocks) {
    if (block.type === "narration") push("", block.text);
    else if (block.type === "dialogue") push(block.speaker, block.text);
    else if (block.type === "choice") {
      push("", block.text);
      for (const option of block.options) push("", option.text);
    }
  }
  return segments;
}

/** Distinct speakers of a scene that still have no voice assigned. */
export function ttsSpeakersWithoutVoice(
  segments: readonly TtsSegment[],
  config: Pick<TtsConfig, "characterVoices" | "defaultVoice" | "narratorVoice">,
): string[] {
  const missing = new Set<string>();
  for (const segment of segments) {
    if (segment.speaker) {
      if (!config.characterVoices[segment.speaker] && !config.defaultVoice) {
        missing.add(segment.speakerName || segment.speaker);
      }
    } else if (!config.narratorVoice && !config.defaultVoice) {
      missing.add("Narración");
    }
  }
  return [...missing];
}
