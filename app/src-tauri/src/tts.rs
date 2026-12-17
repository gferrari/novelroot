//! Local text-to-speech for script reading.
//!
//! The heavy lifting stays in the `ptts` runtime (Phonon models); this module
//! keeps the app-side contract: a workspace config, the voice catalog, short
//! previews and one audio file per scene built from per-speaker segments.
//! Parsing the script stays in core/TypeScript: the frontend sends segments.

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const META_DIR: &str = ".novelroot";
const LEGACY_META_DIR: &str = ".novelmark";
const CONFIG_FILE: &str = "tts.json";
const TTS_DIR: &str = "tts";
const INDEX_FILE: &str = "index.json";
const INDEX_VERSION: u32 = 1;
const PAUSE_MS: u32 = 160;
const MAX_TTS_AUDIO: u64 = 60 * 1024 * 1024;

fn default_language() -> String {
    "es".into()
}

fn default_threads() -> u16 {
    8
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TtsConfig {
    #[serde(default)]
    pub ptts_path: String,
    #[serde(default)]
    pub model_dir: String,
    #[serde(default)]
    pub voices_dir: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_threads")]
    pub threads: u16,
    #[serde(default)]
    pub default_voice: String,
    #[serde(default)]
    pub narrator_voice: String,
    /// Character id -> catalog voice name.
    #[serde(default)]
    pub character_voices: BTreeMap<String, String>,
}

impl Default for TtsConfig {
    fn default() -> Self {
        Self {
            ptts_path: String::new(),
            model_dir: String::new(),
            voices_dir: String::new(),
            language: default_language(),
            threads: default_threads(),
            default_voice: String::new(),
            narrator_voice: String::new(),
            character_voices: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TtsVoice {
    pub id: String,
    pub name: String,
    pub language: String,
    pub locale: String,
    pub gender: String,
    pub age: String,
    pub description: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsStatus {
    pub configured: bool,
    pub ptts_ready: bool,
    pub model_ready: bool,
    pub voices_ready: bool,
    pub voice_count: usize,
    pub languages: Vec<String>,
    pub ptts_path: String,
    pub model_dir: String,
    pub voices_dir: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsAudio {
    pub data_base64: String,
    pub mime: &'static str,
    pub size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSegment {
    /// Character id, or empty for narration.
    #[serde(default)]
    pub speaker: String,
    /// Shown in errors when a speaker has no voice yet.
    #[serde(default)]
    pub speaker_name: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSceneResult {
    pub scene_id: String,
    pub file: String,
    pub format: String,
    pub duration_ms: u64,
    pub lines: usize,
    pub cached: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TtsIndexEntry {
    pub hash: String,
    pub file: String,
    pub format: String,
    pub duration_ms: u64,
    pub lines: usize,
    pub generated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct TtsIndex {
    #[serde(default)]
    v: u32,
    #[serde(default)]
    scenes: BTreeMap<String, TtsIndexEntry>,
}

fn meta_dir(workspace: &Path) -> PathBuf {
    if workspace.join(META_DIR).is_dir() || !workspace.join(LEGACY_META_DIR).is_dir() {
        workspace.join(META_DIR)
    } else {
        workspace.join(LEGACY_META_DIR)
    }
}

fn config_path(workspace: &Path) -> PathBuf {
    meta_dir(workspace).join(CONFIG_FILE)
}

fn tts_dir(workspace: &Path) -> PathBuf {
    meta_dir(workspace).join(TTS_DIR)
}

fn index_path(workspace: &Path) -> PathBuf {
    tts_dir(workspace).join(INDEX_FILE)
}

fn read_config(workspace: &Path) -> Result<TtsConfig, String> {
    let path = config_path(workspace);
    if !path.is_file() {
        return Ok(TtsConfig::default());
    }
    let raw = fs::read_to_string(&path).map_err(|error| crate::read_path_error("No se pudo leer", &path, error))?;
    serde_json::from_str(&raw).map_err(|error| {
        crate::app_error_with_cause("ttsConfigInvalid", "La configuración de voz no es JSON válido.", error)
    })
}

/// Models that could read `language`, in preference order. A language model
/// wins over the multilingual one; Spanish keeps its legacy folder name.
fn model_candidates(base: &Path, language: &str) -> Vec<PathBuf> {
    let language = language.trim().to_lowercase();
    let mut candidates = Vec::new();
    if !language.is_empty() {
        candidates.push(base.join(format!("phonon-40m-{language}")));
    }
    candidates.push(base.join("phonon-40m-multilingual"));
    if language == "es" {
        candidates.push(base.join("phonon-40m-es"));
    }
    candidates
}

/// Portable layout: `ptts.exe` and `models/tts/` live next to novelroot.exe.
fn bundled_paths(language: &str) -> (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>) {
    let Some(root) = std::env::current_exe()
        .ok()
        .and_then(|executable| executable.parent().map(Path::to_path_buf))
    else {
        return (None, None, None);
    };
    let ptts = [root.join("ptts.exe"), root.join("bin").join("ptts.exe")]
        .into_iter()
        .find(|candidate| candidate.is_file());
    let model = model_candidates(&root.join("models").join("tts"), language)
        .into_iter()
        .find(|candidate| candidate.is_dir());
    let voices = root.join("models").join("tts").join("phonon-voices");
    (
        ptts,
        model,
        voices.is_dir().then_some(voices),
    )
}

/// Empty settings fall back to the bundled engine; explicit values always win.
fn effective_config(config: TtsConfig) -> TtsConfig {
    let (ptts, model, voices) = bundled_paths(&config.language);
    let or_bundled = |value: &str, bundled: Option<PathBuf>| {
        if value.trim().is_empty() {
            bundled.map(|path| path.to_string_lossy().into_owned()).unwrap_or_default()
        } else {
            value.to_string()
        }
    };
    TtsConfig {
        ptts_path: or_bundled(&config.ptts_path, ptts),
        model_dir: or_bundled(&config.model_dir, model),
        voices_dir: or_bundled(&config.voices_dir, voices),
        ..config
    }
}

fn write_config(workspace: &Path, config: &TtsConfig) -> Result<TtsConfig, String> {
    let dir = meta_dir(workspace);
    fs::create_dir_all(&dir)
        .map_err(|error| crate::path_error("createFailed", "No se pudo crear", &dir, error))?;
    let path = dir.join(CONFIG_FILE);
    let text = serde_json::to_string_pretty(config)
        .map_err(|error| crate::app_error_with_cause("serializationFailed", "No se pudo preparar la configuración.", error))?;
    let temp = dir.join(format!(".{CONFIG_FILE}.tmp-{}", std::process::id()));
    fs::write(&temp, format!("{text}\n"))
        .map_err(|error| crate::path_error("writeFailed", "No se pudo escribir", &temp, error))?;
    fs::rename(&temp, &path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        crate::path_error("writeFailed", "No se pudo guardar", &path, error)
    })?;
    Ok(config.clone())
}

fn read_index(workspace: &Path) -> TtsIndex {
    let path = index_path(workspace);
    let Ok(raw) = fs::read_to_string(&path) else {
        return TtsIndex { v: INDEX_VERSION, scenes: BTreeMap::new() };
    };
    let mut index: TtsIndex = serde_json::from_str(&raw).unwrap_or_default();
    index.v = INDEX_VERSION;
    index
}

fn write_index(workspace: &Path, index: &TtsIndex) -> Result<(), String> {
    let dir = tts_dir(workspace);
    fs::create_dir_all(&dir)
        .map_err(|error| crate::path_error("createFailed", "No se pudo crear", &dir, error))?;
    let path = index_path(workspace);
    let text = serde_json::to_string_pretty(index).map_err(|error| {
        crate::app_error_with_cause("serializationFailed", "No se pudo preparar el índice de voz.", error)
    })?;
    let temp = dir.join(format!(".{INDEX_FILE}.tmp-{}", std::process::id()));
    fs::write(&temp, format!("{text}\n"))
        .map_err(|error| crate::path_error("writeFailed", "No se pudo escribir", &temp, error))?;
    fs::rename(&temp, &path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        crate::path_error("writeFailed", "No se pudo guardar", &path, error)
    })
}

fn read_voice_catalog(dir: &Path) -> Result<Vec<TtsVoice>, String> {
    let file = dir.join("voices.jsonl");
    let raw = fs::read_to_string(&file)
        .map_err(|error| crate::read_path_error("No se pudo leer el catálogo de voces", &file, error))?;
    let mut voices = Vec::new();
    for line in raw.lines().filter(|line| !line.trim().is_empty()) {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        let id = value
            .get("voice_id")
            .or_else(|| value.get("voiceId"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }
        let text = |key: &str| value.get(key).and_then(|v| v.as_str()).unwrap_or("").to_string();
        // The catalog lists voices that may not be downloaded yet: never
        // offer one whose file is missing, or generation fails later.
        let filename = text("filename");
        if !filename.is_empty() && !dir.join(&filename).is_file() {
            continue;
        }
        voices.push(TtsVoice {
            id,
            name: text("name"),
            language: text("language"),
            locale: text("locale"),
            gender: text("gender"),
            age: text("age"),
            description: text("description"),
        });
    }
    voices.sort_by(|a, b| {
        a.language
            .cmp(&b.language)
            .then(a.locale.cmp(&b.locale))
            .then(a.name.cmp(&b.name))
    });
    Ok(voices)
}

fn model_ready(config: &TtsConfig) -> bool {
    let dir = Path::new(config.model_dir.trim());
    if config.model_dir.trim().is_empty() || !dir.is_dir() {
        return false;
    }
    let has_config = dir.join("config.json").is_file() || dir.join("tiny-voca-es.json").is_file();
    let has_weights = fs::read_dir(dir)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            name.ends_with(".gguf") || name.ends_with(".onnx") || name.ends_with(".safetensors")
        });
    has_config && has_weights
}

fn voices_ready(config: &TtsConfig) -> bool {
    !config.voices_dir.trim().is_empty() && Path::new(&config.voices_dir).join("voices.jsonl").is_file()
}

fn ptts_ready(config: &TtsConfig) -> bool {
    !config.ptts_path.trim().is_empty() && Path::new(&config.ptts_path).is_file()
}

/// Stable 64-bit FNV-1a: cache keys only need determinism, not crypto.
fn fnv1a64(parts: &[&str]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for part in parts {
        for byte in part.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn run_ptts(config: &TtsConfig, voice: &str, text: &str, out: &Path) -> Result<(), String> {
    let executable = Path::new(config.ptts_path.trim());
    if !executable.is_file() {
        return Err(crate::app_error(
            "ttsPttsMissing",
            "No se encontró el ejecutable ptts. Indicá su ruta en la configuración de voz.",
        ));
    }
    let mut command = Command::new(executable);
    command
        .arg("-m")
        .arg(config.model_dir.trim())
        .arg("--lang")
        .arg(config.language.trim())
        .arg("--device")
        .arg("cpu")
        .arg("--quant")
        .arg("q8_0")
        .arg("--threads")
        .arg(config.threads.max(1).to_string());
    if voices_ready(config) {
        command.arg("--voice-catalog").arg(config.voices_dir.trim());
    }
    if !voice.trim().is_empty() {
        command.arg("-v").arg(voice.trim());
    }
    command.arg("-o").arg(out).arg(text);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    // Bounded wait: a wedged ptts must not freeze the whole batch forever.
    const TIMEOUT: std::time::Duration = std::time::Duration::from_secs(180);
    command.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| crate::app_error_with_cause("ttsStartFailed", "No se pudo iniciar el motor de voz.", error))?;
    let started = std::time::Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < TIMEOUT => {
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(crate::app_error(
                    "ttsTimeout",
                    "El motor de voz no respondió a tiempo; se canceló esa línea.",
                ));
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(crate::app_error_with_cause(
                    "ttsFailed",
                    "No se pudo esperar al motor de voz.",
                    error,
                ));
            }
        }
    };
    let output = child
        .wait_with_output()
        .map_err(|error| crate::app_error_with_cause("ttsFailed", "No se pudo leer la salida del motor de voz.", error))?;
    if !status.success() || !out.is_file() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(crate::app_error_with_cause(
            "ttsFailed",
            "El motor de voz no generó el audio.",
            if stderr.is_empty() { status.to_string() } else { stderr },
        ));
    }
    Ok(())
}

#[derive(Debug)]
struct PcmWav {
    sample_rate: u32,
    channels: u16,
    bits: u16,
    data: Vec<u8>,
}

impl PcmWav {
    fn frame_bytes(&self) -> usize {
        usize::from(self.channels) * usize::from(self.bits.div_ceil(8))
    }

    fn duration_ms(&self) -> u64 {
        let frames = self.data.len() / self.frame_bytes().max(1);
        (frames as u64 * 1000) / u64::from(self.sample_rate.max(1))
    }

    fn silence(&self, ms: u32) -> Vec<u8> {
        let frames = (u64::from(self.sample_rate) * u64::from(ms) / 1000) as usize;
        vec![0u8; frames * self.frame_bytes()]
    }
}

fn parse_wav(bytes: &[u8]) -> Result<PcmWav, String> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err(crate::app_error("ttsInvalidAudio", "El motor devolvió un WAV inválido."));
    }
    let mut cursor = 12usize;
    let mut sample_rate = 0u32;
    let mut channels = 0u16;
    let mut bits = 0u16;
    let mut data: &[u8] = &[];
    while cursor + 8 <= bytes.len() {
        let id = &bytes[cursor..cursor + 4];
        let size = u32::from_le_bytes(bytes[cursor + 4..cursor + 8].try_into().unwrap()) as usize;
        let start = cursor + 8;
        let end = start.saturating_add(size).min(bytes.len());
        match id {
            b"fmt " if end >= start + 16 => {
                channels = u16::from_le_bytes(bytes[start + 2..start + 4].try_into().unwrap());
                sample_rate = u32::from_le_bytes(bytes[start + 4..start + 8].try_into().unwrap());
                bits = u16::from_le_bytes(bytes[start + 14..start + 16].try_into().unwrap());
            }
            b"data" => {
                data = &bytes[start..end];
                break;
            }
            _ => {}
        }
        cursor = start + size + (size & 1);
    }
    if sample_rate == 0 || channels == 0 || bits == 0 || data.is_empty() {
        return Err(crate::app_error("ttsInvalidAudio", "El motor devolvió un WAV vacío."));
    }
    Ok(PcmWav { sample_rate, channels, bits, data: data.to_vec() })
}

fn write_wav(wav: &PcmWav) -> Vec<u8> {
    let block_align = wav.channels * wav.bits.div_ceil(8);
    let byte_rate = wav.sample_rate * u32::from(block_align);
    let data_len = wav.data.len() as u32;
    let mut out = Vec::with_capacity(44 + wav.data.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&wav.channels.to_le_bytes());
    out.extend_from_slice(&wav.sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&block_align.to_le_bytes());
    out.extend_from_slice(&wav.bits.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    out.extend_from_slice(&wav.data);
    out
}

fn safe_scene_id(id: &str) -> Result<&str, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('.')
        || !trimmed.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err(crate::app_error("ttsInvalidScene", "El id de la escena no es válido."));
    }
    Ok(trimmed)
}

fn voice_for(config: &TtsConfig, segment: &TtsSegment) -> String {
    let speaker = segment.speaker.trim();
    if speaker.is_empty() {
        let narrator = config.narrator_voice.trim();
        return if narrator.is_empty() { config.default_voice.trim().to_string() } else { narrator.to_string() };
    }
    config
        .character_voices
        .get(speaker)
        .map(|voice| voice.trim().to_string())
        .filter(|voice| !voice.is_empty())
        .unwrap_or_else(|| config.default_voice.trim().to_string())
}

/// Resolves each speakable segment to (voice, text); fails naming the speakers
/// that still have no voice.
fn prepare_segments(
    config: &TtsConfig,
    segments: &[TtsSegment],
) -> Result<Vec<(String, String)>, String> {
    let mut prepared: Vec<(String, String)> = Vec::new();
    let mut missing: Vec<String> = Vec::new();
    for segment in segments {
        let text = segment.text.trim();
        if text.is_empty() {
            continue;
        }
        let voice = voice_for(config, segment);
        if voice.is_empty() {
            let label = if segment.speaker_name.trim().is_empty() {
                segment.speaker.trim().to_string()
            } else {
                segment.speaker_name.trim().to_string()
            };
            if !missing.contains(&label) {
                missing.push(label);
            }
            continue;
        }
        prepared.push((voice, text.to_string()));
    }
    if !missing.is_empty() {
        return Err(crate::app_error(
            "ttsMissingVoices",
            format!("Asigná una voz a: {}.", missing.join(", ")),
        ));
    }
    if prepared.is_empty() {
        return Err(crate::app_error("ttsEmptyScene", "La escena no tiene texto para leer."));
    }
    Ok(prepared)
}

/// Cache key: same text, voices, model and language mean the same audio.
fn scene_hash(scene_id: &str, config: &TtsConfig, prepared: &[(String, String)]) -> String {
    fnv1a64(&[
        scene_id,
        config.model_dir.trim(),
        config.language.trim(),
        &prepared
            .iter()
            .map(|(voice, text)| format!("{voice}\u{1f}{text}"))
            .collect::<Vec<_>>()
            .join("\u{1e}"),
    ])
}

fn clear_index_audio_guard(relative: &str) -> Result<PathBuf, String> {
    let normalized = relative.replace('\\', "/");
    let prefix = format!("{META_DIR}/{TTS_DIR}/");
    let legacy = format!("{LEGACY_META_DIR}/{TTS_DIR}/");
    if !(normalized.starts_with(&prefix) || normalized.starts_with(&legacy)) {
        return Err(crate::app_error("ttsPathInvalid", "El audio de voz debe estar dentro de la carpeta de voz del workspace."));
    }
    Ok(PathBuf::from(normalized))
}

// ---------- Commands ----------

#[tauri::command]
pub fn tts_config_load(workspace: String) -> Result<TtsConfig, String> {
    read_config(Path::new(&workspace))
}

#[tauri::command]
pub fn tts_config_save(workspace: String, config: TtsConfig) -> Result<TtsConfig, String> {
    write_config(Path::new(&workspace), &config)
}

#[tauri::command]
pub fn tts_status(workspace: String) -> Result<TtsStatus, String> {
    let config = effective_config(read_config(Path::new(&workspace))?);
    let voices = if voices_ready(&config) {
        read_voice_catalog(Path::new(&config.voices_dir)).unwrap_or_default()
    } else {
        Vec::new()
    };
    let mut languages: Vec<String> = voices.iter().map(|voice| voice.language.clone()).collect();
    languages.sort();
    languages.dedup();
    Ok(TtsStatus {
        configured: ptts_ready(&config) && model_ready(&config),
        ptts_ready: ptts_ready(&config),
        model_ready: model_ready(&config),
        voices_ready: voices_ready(&config),
        voice_count: voices.len(),
        languages,
        ptts_path: config.ptts_path,
        model_dir: config.model_dir,
        voices_dir: config.voices_dir,
    })
}

#[tauri::command]
pub fn tts_voices(workspace: String) -> Result<Vec<TtsVoice>, String> {
    let config = effective_config(read_config(Path::new(&workspace))?);
    if !voices_ready(&config) {
        return Ok(Vec::new());
    }
    read_voice_catalog(Path::new(&config.voices_dir))
}

#[tauri::command]
pub async fn tts_preview(workspace: String, voice: String, text: String) -> Result<TtsAudio, String> {
    tauri::async_runtime::spawn_blocking(move || tts_preview_blocking(workspace, voice, text))
        .await
        .map_err(|error| crate::app_error_with_cause("ttsStartFailed", "Tarea de voz interrumpida.", error))?
}

fn tts_preview_blocking(workspace: String, voice: String, text: String) -> Result<TtsAudio, String> {
    let config = effective_config(read_config(Path::new(&workspace))?);
    if !model_ready(&config) || !ptts_ready(&config) {
        return Err(crate::app_error("ttsNotConfigured", "Configurá el motor de voz, el modelo y el catálogo."));
    }
    let clean = text.trim();
    if clean.is_empty() {
        return Err(crate::app_error("ttsEmptyText", "Escribí un texto para probar la voz."));
    }
    let out = std::env::temp_dir().join(format!(
        "novelroot-tts-preview-{}-{}.wav",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|time| time.as_nanos())
            .unwrap_or(0)
    ));
    let result = run_ptts(&config, &voice, clean, &out);
    let bytes = result.and_then(|()| fs::read(&out).map_err(|error| crate::read_path_error("No se pudo leer el audio", &out, error)));
    let _ = fs::remove_file(&out);
    let bytes = bytes?;
    Ok(TtsAudio {
        size: bytes.len() as u64,
        data_base64: STANDARD.encode(&bytes),
        mime: "audio/wav",
    })
}

#[tauri::command]
pub async fn tts_generate_scene(
    workspace: String,
    scene_id: String,
    segments: Vec<TtsSegment>,
    force: bool,
) -> Result<TtsSceneResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tts_generate_scene_blocking(workspace, scene_id, segments, force)
    })
    .await
    .map_err(|error| crate::app_error_with_cause("ttsStartFailed", "Tarea de voz interrumpida.", error))?
}

fn tts_generate_scene_blocking(
    workspace: String,
    scene_id: String,
    segments: Vec<TtsSegment>,
    force: bool,
) -> Result<TtsSceneResult, String> {
    let workspace = Path::new(&workspace);
    let scene_id = safe_scene_id(&scene_id)?.to_string();
    let config = effective_config(read_config(workspace)?);
    if !model_ready(&config) || !ptts_ready(&config) {
        return Err(crate::app_error("ttsNotConfigured", "Configurá el motor de voz, el modelo y el catálogo."));
    }

    let prepared = prepare_segments(&config, &segments)?;
    let hash = scene_hash(&scene_id, &config, &prepared);
    let mut index = read_index(workspace);
    if !force {
        if let Some(entry) = index.scenes.get(&scene_id) {
            if entry.hash == hash {
                let file = workspace.join(&entry.file);
                if file.is_file() {
                    return Ok(TtsSceneResult {
                        scene_id,
                        file: entry.file.clone(),
                        format: entry.format.clone(),
                        duration_ms: entry.duration_ms,
                        lines: entry.lines,
                        cached: true,
                    });
                }
            }
        }
    }

    let dir = tts_dir(workspace);
    fs::create_dir_all(&dir)
        .map_err(|error| crate::path_error("createFailed", "No se pudo crear", &dir, error))?;
    let mut combined: Option<PcmWav> = None;
    for (position, (voice, text)) in prepared.iter().enumerate() {
        let part = std::env::temp_dir().join(format!(
            "novelroot-tts-part-{}-{}-{position}.wav",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|time| time.as_nanos())
                .unwrap_or(0)
        ));
        let result = run_ptts(&config, voice, text, &part).and_then(|()| {
            let bytes = fs::read(&part)
                .map_err(|error| crate::read_path_error("No se pudo leer el audio", &part, error))?;
            parse_wav(&bytes)
        });
        let _ = fs::remove_file(&part);
        let wav = result?;
        match &mut combined {
            None => combined = Some(wav),
            Some(total) => {
                if total.sample_rate != wav.sample_rate || total.channels != wav.channels || total.bits != wav.bits {
                    return Err(crate::app_error("ttsInvalidAudio", "Las partes de audio no comparten formato."));
                }
                total.data.extend_from_slice(&wav.silence(PAUSE_MS));
                total.data.extend_from_slice(&wav.data);
            }
        }
    }
    let combined = combined.ok_or_else(|| crate::app_error("ttsEmptyScene", "La escena no tiene texto para leer."))?;
    let duration_ms = combined.duration_ms();
    let wav_path = dir.join(format!("{scene_id}.wav"));
    fs::write(&wav_path, write_wav(&combined))
        .map_err(|error| crate::path_error("writeFailed", "No se pudo escribir", &wav_path, error))?;

    // Phonon already writes a clean WAV: no external encoder to install.
    let final_path = wav_path;
    let format = "wav".to_string();

    let relative = final_path
        .strip_prefix(workspace)
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| final_path.to_string_lossy().replace('\\', "/"));
    let entry = TtsIndexEntry {
        hash,
        file: relative.clone(),
        format: format.clone(),
        duration_ms,
        lines: prepared.len(),
        generated_at: chrono::Utc::now().to_rfc3339(),
    };
    index.scenes.insert(scene_id.clone(), entry);
    write_index(workspace, &index)?;
    Ok(TtsSceneResult {
        scene_id,
        file: relative,
        format,
        duration_ms,
        lines: prepared.len(),
        cached: false,
    })
}

#[tauri::command]
pub fn tts_scene_index(workspace: String) -> Result<BTreeMap<String, TtsIndexEntry>, String> {
    Ok(read_index(Path::new(&workspace)).scenes)
}

#[tauri::command]
pub fn tts_read_scene(workspace: String, scene_id: String) -> Result<Option<TtsAudio>, String> {
    let workspace = Path::new(&workspace);
    let entry = read_index(workspace).scenes.get(&scene_id).cloned();
    let Some(entry) = entry else { return Ok(None) };
    let _guard = clear_index_audio_guard(&entry.file)?;
    let path = workspace.join(&entry.file);
    let metadata = match fs::metadata(&path) {
        Ok(metadata) => metadata,
        Err(_) => return Ok(None),
    };
    if metadata.len() > MAX_TTS_AUDIO {
        return Err(crate::app_error("ttsAudioTooLarge", "El audio de la escena es demasiado grande para reproducirlo."));
    }
    let bytes = fs::read(&path).map_err(|error| crate::read_path_error("No se pudo leer el audio", &path, error))?;
    Ok(Some(TtsAudio {
        size: bytes.len() as u64,
        data_base64: STANDARD.encode(&bytes),
        mime: if entry.format == "mp3" { "audio/mpeg" } else { "audio/wav" },
    }))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsExportResult {
    pub exported: usize,
    pub skipped: usize,
    pub removed: usize,
    pub errors: Vec<String>,
}

/// Compresses generated scene audio into `audio/tts/<scene>.ogg` with the
/// configured converter, so the phone can download and play it. Removes OGG
/// files whose scene audio no longer exists. Nothing is deleted on failure.
#[tauri::command]
pub fn tts_export_audio(
    workspace: String,
    converter_path: String,
) -> Result<TtsExportResult, String> {
    let workspace = Path::new(&workspace);
    let converter = Path::new(converter_path.trim());
    if !converter.is_file() {
        return Err(crate::app_error(
            "ttsConverterMissing",
            "Configurá el conversor de audio en Sincronización.",
        ));
    }
    let index = read_index(workspace);
    let output_dir = workspace.join("audio").join("tts");
    fs::create_dir_all(&output_dir)
        .map_err(|error| crate::path_error("createFailed", "No se pudo crear", &output_dir, error))?;
    let mut result = TtsExportResult {
        exported: 0,
        skipped: 0,
        removed: 0,
        errors: Vec::new(),
    };
    let mut keep = std::collections::BTreeSet::new();
    for (scene_id, entry) in &index.scenes {
        let source = workspace.join(&entry.file);
        if !source.is_file() {
            continue;
        }
        let target = output_dir.join(format!("{scene_id}.ogg"));
        keep.insert(target.clone());
        if target.is_file() {
            let source_time = fs::metadata(&source).and_then(|meta| meta.modified()).ok();
            let target_time = fs::metadata(&target).and_then(|meta| meta.modified()).ok();
            if let (Some(source_time), Some(target_time)) = (source_time, target_time) {
                if target_time >= source_time {
                    result.skipped += 1;
                    continue;
                }
            }
        }
        let temporary = output_dir.join(format!(".{scene_id}.ogg.tmp-{}", std::process::id()));
        let mut command = Command::new(converter);
        command
            .arg("-y")
            .arg("-hide_banner")
            .arg("-loglevel")
            .arg("error")
            .arg("-i")
            .arg(&source)
            .arg("-c:a")
            .arg("libvorbis")
            .arg("-q:a")
            .arg("4")
            // The temp file has no .ogg extension, so name the muxer.
            .arg("-f")
            .arg("ogg")
            .arg(&temporary);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        match command.output() {
            Ok(output) if output.status.success() && temporary.is_file() => {
                fs::rename(&temporary, &target).map_err(|error| {
                    let _ = fs::remove_file(&temporary);
                    crate::path_error("writeFailed", "No se pudo guardar", &target, error)
                })?;
                result.exported += 1;
            }
            Ok(output) => {
                let _ = fs::remove_file(&temporary);
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                result.errors.push(format!(
                    "{scene_id}: {}",
                    if stderr.is_empty() { output.status.to_string() } else { stderr }
                ));
            }
            Err(error) => {
                let _ = fs::remove_file(&temporary);
                result.errors.push(format!("{scene_id}: {error}"));
            }
        }
    }
    if let Ok(entries) = fs::read_dir(&output_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let is_ogg = path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("ogg"));
            if is_ogg && !keep.contains(&path) && fs::remove_file(&path).is_ok() {
                result.removed += 1;
            }
        }
    }
    Ok(result)
}

/// Whether the stored scene audio still matches this text and these voices,
/// using the same cache key as generation (no synthesis).
#[tauri::command]
pub fn tts_scene_matches(
    workspace: String,
    scene_id: String,
    segments: Vec<TtsSegment>,
) -> Result<bool, String> {
    let workspace = Path::new(&workspace);
    let scene_id = safe_scene_id(&scene_id)?;
    let config = effective_config(read_config(workspace)?);
    let prepared = prepare_segments(&config, &segments)?;
    let hash = scene_hash(scene_id, &config, &prepared);
    Ok(read_index(workspace)
        .scenes
        .get(scene_id)
        .is_some_and(|entry| entry.hash == hash && workspace.join(&entry.file).is_file()))
}

/// Removes generated speech files: one scene, or every scene of the project.
#[tauri::command]
pub fn tts_clear_audio(workspace: String, scene_id: Option<String>) -> Result<usize, String> {
    let workspace = Path::new(&workspace);
    let dir = tts_dir(workspace);
    let mut index = read_index(workspace);
    let mut removed = 0usize;
    match scene_id {
        Some(id) => {
            let id = safe_scene_id(&id)?;
            if let Some(entry) = index.scenes.remove(id) {
                let relative = clear_index_audio_guard(&entry.file)?;
                if fs::remove_file(workspace.join(relative)).is_ok() {
                    removed += 1;
                }
                write_index(workspace, &index)?;
            }
        }
        None => {
            if dir.is_dir() {
                for entry in fs::read_dir(&dir)
                    .map_err(|error| crate::path_error("readFailed", "No se pudo leer", &dir, error))?
                {
                    let entry = entry
                        .map_err(|error| crate::path_error("readFailed", "No se pudo leer", &dir, error))?;
                    let path = entry.path();
                    if path.is_file() && fs::remove_file(&path).is_ok() {
                        removed += 1;
                    }
                }
            }
            index.scenes.clear();
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_wav(data: &[u8]) -> Vec<u8> {
        let wav = PcmWav {
            sample_rate: 24_000,
            channels: 1,
            bits: 16,
            data: data.to_vec(),
        };
        write_wav(&wav)
    }

    #[test]
    fn wav_round_trip_keeps_pcm_and_reports_duration() {
        let bytes = sample_wav(&[1, 0, 2, 0, 3, 0, 4, 0]);
        let parsed = parse_wav(&bytes).expect("valid wav");
        assert_eq!(parsed.sample_rate, 24_000);
        assert_eq!(parsed.channels, 1);
        assert_eq!(parsed.bits, 16);
        assert_eq!(parsed.data, vec![1, 0, 2, 0, 3, 0, 4, 0]);
        assert_eq!(parsed.duration_ms(), 0); // 4 frames at 24 kHz is under 1 ms
        assert_eq!(parsed.silence(100).len(), 2_400 * 2);
    }

    #[test]
    fn wav_parser_rejects_non_audio() {
        assert_eq!(parse_wav(b"not a wav file at all").unwrap_err().contains("ttsInvalidAudio"), true);
        assert_eq!(parse_wav(b"").is_err(), true);
    }

    #[test]
    fn cache_hash_is_stable_and_sensitive_to_text_and_voice() {
        assert_eq!(fnv1a64(&["a", "b"]), fnv1a64(&["a", "b"]));
        assert_ne!(fnv1a64(&["a", "b"]), fnv1a64(&["a", "c"]));
        assert_ne!(fnv1a64(&["a", "b"]), fnv1a64(&["b", "a"]));
        assert_eq!(fnv1a64(&["a", "b"]).len(), 16);
    }

    #[test]
    fn scene_ids_reject_paths_and_dotfiles() {
        assert_eq!(safe_scene_id("e1_4"), Ok("e1_4"));
        assert!(safe_scene_id("../x").is_err());
        assert!(safe_scene_id(".hidden").is_err());
        assert!(safe_scene_id("a/b").is_err());
        assert!(safe_scene_id("").is_err());
    }

    #[test]
    fn model_candidates_follow_the_language() {
        let base = Path::new("models/tts");
        let es = model_candidates(base, "es");
        assert_eq!(es[0], base.join("phonon-40m-es"));
        assert_eq!(es[1], base.join("phonon-40m-multilingual"));
        // The legacy Spanish folder is never offered for another language.
        let en = model_candidates(base, "en");
        assert_eq!(en[0], base.join("phonon-40m-en"));
        assert_eq!(en[1], base.join("phonon-40m-multilingual"));
        assert!(!en.iter().any(|candidate| candidate.ends_with("phonon-40m-es")));
        assert_eq!(model_candidates(base, " ES ")[0], base.join("phonon-40m-es"));
    }

    #[test]
    fn voice_resolution_prefers_character_then_narrator_then_default() {
        let mut config = TtsConfig {
            default_voice: "Noa".into(),
            narrator_voice: "Marcos".into(),
            ..TtsConfig::default()
        };
        config.character_voices.insert("mara".into(), "Candela".into());
        let speech = |speaker: &str| TtsSegment {
            speaker: speaker.into(),
            speaker_name: String::new(),
            text: "hola".into(),
        };
        assert_eq!(voice_for(&config, &speech("mara")), "Candela");
        assert_eq!(voice_for(&config, &speech("ivo")), "Noa");
        assert_eq!(voice_for(&config, &speech("")), "Marcos");
        config.narrator_voice.clear();
        assert_eq!(voice_for(&config, &speech("")), "Noa");
    }

    #[test]
    fn scene_matches_requires_the_audio_file_to_exist() {
        let root = std::env::temp_dir().join(format!(
            "novelroot-tts-match-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(meta_dir(&root)).unwrap();
        let mut config = TtsConfig::default();
        config.narrator_voice = "Noa".into();
        config.model_dir = "model".into();
        write_config(&root, &config).unwrap();
        let segments = || {
            vec![TtsSegment {
                speaker: String::new(),
                speaker_name: String::new(),
                text: "Hola".into(),
            }]
        };
        let effective = effective_config(read_config(&root).unwrap());
        let prepared = prepare_segments(&effective, &segments()).unwrap();
        let hash = scene_hash("c1_01", &effective, &prepared);
        let relative = ".novelroot/tts/c1_01.wav".to_string();
        fs::create_dir_all(root.join(".novelroot/tts")).unwrap();
        let mut index = read_index(&root);
        index.scenes.insert(
            "c1_01".into(),
            TtsIndexEntry {
                hash,
                file: relative.clone(),
                format: "wav".into(),
                duration_ms: 0,
                lines: prepared.len(),
                generated_at: String::new(),
            },
        );
        write_index(&root, &index).unwrap();

        let workspace = root.to_string_lossy().into_owned();
        assert!(!tts_scene_matches(workspace.clone(), "c1_01".into(), segments()).unwrap());
        fs::write(root.join(&relative), b"RIFF").unwrap();
        assert!(tts_scene_matches(workspace, "c1_01".into(), segments()).unwrap());
        let _ = fs::remove_dir_all(&root);
    }
}
