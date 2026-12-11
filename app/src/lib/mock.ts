import { BackendError } from "./backendError";
import type { AssetData, DirEntry, FileDoc, SaveOutcome } from "./types";
import { PREVIEW_FILES, PREVIEW_MEDIA, PREVIEW_ROOT } from "./preview-data";

/**
 * Browser-only fixture. `tools/build_preview_fixture.py` bundles the real
 * workspace into `preview-data.ts`, so `npm run dev` shows the whole canon
 * without building Rust. Edits live in memory only.
 */
export const mockDefaultWorkspace = PREVIEW_ROOT;

type MockFile = { content: string; mtimeMs: number; size: number };

let tick = Date.now();

const files = new Map<string, MockFile>();
const dirs = new Map<string, string[]>();

for (const [path, content] of Object.entries(PREVIEW_FILES)) {
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i += 1) {
    const dir = parts.slice(0, i).join("/");
    if (!dirs.has(dir)) dirs.set(dir, []);
  }
  const parent = parts.slice(0, -1).join("/");
  const name = parts[parts.length - 1];
  const siblings = dirs.get(parent);
  if (siblings && !siblings.includes(name)) siblings.push(name);
  tick += 1;
  files.set(path, { content, mtimeMs: tick, size: content.length });
}

function trimSlashes(path: string): string {
  return path.replace(/\/+$/, "");
}

function normalizeFixturePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

function findMediaEntry(workspace: string, relativePath: string) {
  const key = `${normalizeFixturePath(workspace)}/${normalizeFixturePath(relativePath).replace(/^\/+/, "")}`;
  const exact = PREVIEW_MEDIA[key];
  if (exact) return exact;
  for (const [candidate, entry] of Object.entries(PREVIEW_MEDIA)) {
    if (key.endsWith(candidate)) return entry;
  }
  return null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function findFile(path: string): [string, MockFile | undefined] {
  const key = trimSlashes(path);
  const exact = files.get(key);
  if (exact) return [key, exact];

  // Accept absolute paths by matching their suffix inside the fixture.
  for (const [candidate, file] of files) {
    if (key.endsWith(candidate)) return [candidate, file];
  }
  return [key, undefined];
}

function ensureDir(path: string): void {
  const key = trimSlashes(path);
  if (!key) return;
  const parts = key.split("/");
  for (let i = 1; i <= parts.length; i += 1) {
    dirs.set(parts.slice(0, i).join("/"), dirs.get(parts.slice(0, i).join("/")) ?? []);
  }
  const parent = parts.slice(0, -1).join("/");
  const name = parts[parts.length - 1];
  if (!parent) return;
  const list = dirs.get(parent) ?? [];
  if (!list.includes(name)) {
    list.push(name);
    dirs.set(parent, list);
  }
}

function removeFromParent(key: string): void {
  const parent = key.split("/").slice(0, -1).join("/");
  const name = key.split("/").pop();
  if (!parent || !name) return;
  dirs.set(parent, (dirs.get(parent) ?? []).filter((entry) => entry !== name));
}

export async function mockReadText(path: string): Promise<FileDoc> {
  const [key, file] = findFile(path);
  if (!file) {
    throw new BackendError("notFound", `No se pudo leer ${path}`, { path });
  }
  return { path: key, content: file.content, mtimeMs: file.mtimeMs, size: file.size };
}

export async function mockReadMediaAsset(
  workspace: string,
  relativePath: string,
): Promise<AssetData> {
  const entry = findMediaEntry(workspace, relativePath);
  if (!entry) {
    throw new BackendError("notFound", `No se pudo leer ${relativePath}`, { path: relativePath });
  }
  try {
    const response = await fetch(entry.url);
    if (!response.ok) {
      throw new BackendError("readFailed", `No se pudo leer ${relativePath}`, { path: relativePath });
    }
    const blob = await response.blob();
    return {
      dataBase64: await blobToBase64(blob),
      mime: blob.type || entry.mime,
      size: blob.size,
    };
  } catch (reason) {
    if (reason instanceof BackendError) throw reason;
    throw new BackendError("readFailed", `No se pudo leer ${relativePath}`, { path: relativePath });
  }
}

export async function mockSaveText(
  path: string,
  content: string,
  expectedMtimeMs: number | null,
): Promise<SaveOutcome> {
  const [key, file] = findFile(path);
  if (expectedMtimeMs !== null && file && file.mtimeMs !== expectedMtimeMs) {
    return { kind: "conflict", currentMtimeMs: file.mtimeMs };
  }
  tick += 1;
  files.set(key, { content, mtimeMs: tick, size: content.length });
  return { kind: "saved", mtimeMs: tick, backup: `${key}.bak-auto` };
}

export async function mockWriteNewText(path: string, content: string): Promise<FileDoc> {
  const key = trimSlashes(path);
  if (files.has(key)) {
    throw new BackendError("alreadyExists", `El archivo ya existe: ${key}`, { path: key });
  }
  const parent = key.split("/").slice(0, -1).join("/");
  const name = key.split("/").pop() ?? key;
  ensureDir(parent);
  const siblings = dirs.get(parent) ?? [];
  if (!siblings.includes(name)) {
    siblings.push(name);
    dirs.set(parent, siblings);
  }
  tick += 1;
  files.set(key, { content, mtimeMs: tick, size: content.length });
  return { path: key, content, mtimeMs: tick, size: content.length };
}

export async function mockArchiveFile(path: string, workspace: string): Promise<string> {
  const [key, file] = findFile(path);
  if (!file) throw new BackendError("notFound", `No existe: ${path}`, { path });

  const root = trimSlashes(workspace);
  const relative = key.startsWith(`${root}/`) ? key.slice(root.length + 1) : key.split("/").pop() || key;
  const destination = `${root}/_archivo/${tick}/${relative}`;
  tick += 1;

  const parent = destination.split("/").slice(0, -1).join("/");
  const name = destination.split("/").pop() ?? destination;
  ensureDir(parent);
  const siblings = dirs.get(parent) ?? [];
  if (!siblings.includes(name)) {
    siblings.push(name);
    dirs.set(parent, siblings);
  }

  files.set(destination, file);
  files.delete(key);
  removeFromParent(key);
  return destination;
}

export async function mockListDir(path: string): Promise<DirEntry[]> {
  const key = trimSlashes(path);
  const children = dirs.get(key);
  if (!children) return [];

  const entries = children.map((name) => {
    const child = `${key}/${name}`;
    const file = files.get(child);
    const isDir = dirs.has(child);
    return {
      name,
      path: child,
      isDir,
      size: file?.size ?? 0,
      mtimeMs: file?.mtimeMs ?? tick,
    };
  });

  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Browser-only TTS fixture so the Voice screens can be reviewed (and
 * screenshotted) without building the Rust side. The desktop app never
 * reaches this: lib/tts.ts only uses it when isDesktop() is false.
 */
const MOCK_TTS_VOICES = [
  ["Noa", "es-ES", "female"],
  ["Marcos", "es-ES", "male"],
  ["Candela", "es-ES", "female"],
  ["Borja", "es-ES", "male"],
  ["Lucía-Sol", "es-MX", "female"],
  ["Iker", "es-MX", "male"],
  ["Zoey", "en-US", "female"],
  ["Juniper", "en-US", "female"],
  ["Miles", "en-US", "male"],
  ["Harper", "en-GB", "female"],
  ["Pippa", "en-GB", "female"],
  ["Élodie", "fr-FR", "female"],
  ["Klara", "de-DE", "female"],
  ["Rafa", "pt-BR", "male"],
].map(([name, locale, gender]) => ({
  id: `demo-${String(name).toLowerCase()}`,
  name: String(name),
  language: String(locale).split("-")[0],
  locale: String(locale),
  gender: String(gender),
  age: "Adult",
  description: "",
}));

const MOCK_TTS_CONFIG = {
  pttsPath: "",
  modelDir: "",
  voicesDir: "",
  language: "es",
  threads: 8,
  defaultVoice: "Noa",
  narratorVoice: "Marcos",
  characterVoices: {} as Record<string, string>,
};

export async function mockTts<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  switch (command) {
    case "tts_config_load":
      return MOCK_TTS_CONFIG as T;
    case "tts_config_save":
      return { ...MOCK_TTS_CONFIG, ...(args.config as object) } as T;
    case "tts_status":
      return {
        configured: true,
        pttsReady: true,
        modelReady: true,
        voicesReady: true,
        voiceCount: MOCK_TTS_VOICES.length,
        languages: ["de", "en", "es", "fr", "pt"],
        pttsPath: "ptts.exe",
        modelDir: "models/tts/phonon-40m-multilingual",
        voicesDir: "models/tts/phonon-voices",
      } as T;
    case "tts_voices":
      return MOCK_TTS_VOICES as T;
    case "tts_scene_index":
      return {} as T;
    case "tts_scene_matches":
      return true as T;
    case "tts_export_audio":
      return { exported: 0, skipped: 0, removed: 0, errors: [] } as T;
    case "tts_read_scene":
      return null as T;
    case "tts_clear_audio":
      return 0 as T;
    case "tts_preview":
      return { dataBase64: "", mime: "audio/wav", size: 0 } as T;
    case "tts_generate_scene":
      return {
        sceneId: String(args.sceneId ?? ""),
        file: "",
        format: "wav",
        durationMs: 0,
        lines: 0,
        cached: false,
      } as T;
    default:
      throw new BackendError("unknown", `Mock sin implementar: ${command}`);
  }
}
