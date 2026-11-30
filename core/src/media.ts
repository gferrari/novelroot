import { isSourcePath, parseWorkspaceRelativePath } from "./paths.ts";

export const MEDIA_INDEX_VERSION = 1 as const;
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;

export const MEDIA_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"] as const;
export const MEDIA_AUDIO_EXTENSIONS = ["ogg", "mp3", "wav", "m4a", "aac", "flac", "opus", "webm"] as const;
export const MEDIA_THUMB_EXTENSION = "jpg" as const;

/** Stable code for UI translation; the legacy Spanish message remains for MCP/tests. */
export class MediaError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "MediaError";
    this.code = code;
  }
}

export type MediaKind = "background" | "character" | "audio" | "cg" | "ui" | "font" | "other";
export type MediaRole =
  | "background"
  | "portrait"
  | "sprite"
  | "music"
  | "sfx"
  | "voice"
  | "cg"
  | "ui"
  | "font"
  | "other";

/**
 * Media metadata is deliberately separate from Markdown. Unknown JSON keys are
 * retained so a newer writer does not erase metadata it does not understand.
 */
export type MediaAsset = {
  id: string;
  kind: MediaKind;
  role: MediaRole;
  file: string;
  thumb?: string;
  characterId?: string;
  title: string;
  tags: string[];
  category: string;
  source: string;
  license: string;
  width?: number;
  height?: number;
  bytes: number;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
};

export type MediaIndex = {
  v: typeof MEDIA_INDEX_VERSION;
  assets: MediaAsset[];
  [key: string]: unknown;
};

export type MediaNameInput = {
  kind: MediaKind;
  role: MediaRole;
  slug?: string;
  characterId?: string;
  variant?: string;
};

export type MediaFileEntry = {
  path: string;
  size: number;
  mtimeMs?: number;
};

const MEDIA_KINDS = new Set<MediaKind>([
  "background",
  "character",
  "audio",
  "cg",
  "ui",
  "font",
  "other",
]);

const IMAGE_EXTENSIONS = new Set<string>(MEDIA_IMAGE_EXTENSIONS);
const AUDIO_EXTENSIONS = new Set<string>(MEDIA_AUDIO_EXTENSIONS);
const ALL_EXTENSIONS = new Set<string>([...IMAGE_EXTENSIONS, ...AUDIO_EXTENSIONS]);
const VISIBLE_MEDIA_FOLDERS = new Set(["backgrounds", "characters", "audio"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new MediaError("mediaMetadataInvalid", `Media: ${field} debe ser un texto no vacío.`);
  }
  return value.trim();
}

function optionalString(value: unknown, field: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new MediaError("mediaMetadataInvalid", `Media: ${field} debe ser texto.`);
  return value.trim();
}

function requiredTimestamp(value: unknown, field: string): string {
  const timestamp = requiredString(value, field);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) {
    throw new MediaError("mediaMetadataInvalid", `Media: ${field} debe ser una fecha ISO 8601.`);
  }
  return timestamp;
}

function optionalNonNegativeInteger(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new MediaError("mediaMetadataInvalid", `Media: ${field} debe ser un entero no negativo.`);
  }
  return value as number;
}

/** Lowercase ASCII slug with underscore separators and no accents. */
export function normalizeMediaName(value: string, fallback = "asset"): string {
  const ascii = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  let output = "";
  let separator = false;
  for (const character of ascii) {
    if (character >= "a" && character <= "z" || character >= "0" && character <= "9") {
      if (separator && output) output += "_";
      output += character;
      separator = false;
    } else if (output) {
      separator = true;
    }
  }
  const normalized = output.replace(/_+$/g, "");
  return normalized || normalizeMediaName(fallback, "asset");
}

export function normalizeMediaId(value: string): string {
  return normalizeMediaName(value, "asset");
}

export function normalizeMediaTags(tags: readonly string[] | string): string[] {
  const values = Array.isArray(tags) ? tags : String(tags).split(/[,\n]/);
  const unique = new Set<string>();
  for (const value of values) {
    const normalized = value.trim().replace(/\s+/g, " ").toLowerCase();
    if (normalized) unique.add(normalized);
  }
  return [...unique];
}

export function normalizeMediaRole(value: string): MediaRole {
  const normalized = normalizeMediaName(value, "other");
  return normalized as MediaRole;
}

export function mediaExtension(fileName: string): string {
  if (!fileName || /[\\/:]/.test(fileName)) {
    throw new MediaError("mediaPathInvalid", "Media: el nombre de archivo no es válido.");
  }
  const match = /\.([A-Za-z0-9]+)$/.exec(fileName);
  if (!match) throw new MediaError("mediaPathInvalid", "Media: el archivo no tiene extensión.");
  return match[1].toLowerCase();
}

export function isAllowedMediaExtension(extension: string, kind: MediaKind = "other"): boolean {
  const normalized = extension.toLowerCase().replace(/^\./, "");
  if (kind === "audio") return AUDIO_EXTENSIONS.has(normalized);
  if (kind === "background" || kind === "character" || kind === "cg" || kind === "ui") {
    return IMAGE_EXTENSIONS.has(normalized);
  }
  return ALL_EXTENSIONS.has(normalized);
}

/** Lexical workspace-relative validation. Adapters still have to check symlinks. */
export function normalizeMediaPath(value: string): string {
  const parsed = parseWorkspaceRelativePath(value);
  if (isSourcePath(parsed.path)) {
    throw new MediaError("mediaPathInvalid", "Media: no se aceptan rutas dentro de source/.");
  }
  return parsed.path;
}

export function validateMediaFilePath(value: string, kind: MediaKind): string {
  const path = normalizeMediaPath(value);
  const extension = mediaExtension(path.slice(path.lastIndexOf("/") + 1));
  if (!isAllowedMediaExtension(extension, kind)) {
    throw new MediaError("mediaFormatUnsupported", `Media: extensión no admitida para ${kind}.`);
  }

  const segments = path.split("/");
  if (segments[0]?.toLowerCase() !== "media" || segments.length < 3) {
    throw new MediaError("mediaPathInvalid", "Media: el archivo debe estar dentro de media/.");
  }

  const folder = segments[1]?.toLowerCase();
  if (!VISIBLE_MEDIA_FOLDERS.has(folder)) {
    throw new MediaError("mediaPathInvalid", "Media: subcarpeta de asset no admitida.");
  }
  const expectedFolder =
    kind === "character" ? "characters" : kind === "audio" ? "audio" : "backgrounds";
  if (folder !== expectedFolder) {
    throw new MediaError("mediaPathInvalid", `Media: ${kind} debe guardarse en media/${expectedFolder}/.`);
  }
  return path;
}

export function validateMediaThumbPath(value: string): string {
  const path = normalizeMediaPath(value);
  if (!path.startsWith("media/.thumbs/") || mediaExtension(path.slice(path.lastIndexOf("/") + 1)) !== MEDIA_THUMB_EXTENSION) {
    throw new MediaError("mediaPathInvalid", "Media: el thumbnail debe estar en media/.thumbs/ y ser JPG.");
  }
  return path;
}

export function mediaIdFromInput(input: MediaNameInput): string {
  const kind = input.kind;
  const role = normalizeMediaRole(input.role);
  if (kind === "background") {
    return `bg_${normalizeMediaName(input.slug ?? "", "fondo").replace(/^bg_/, "")}`;
  }
  if (kind === "character") {
    const characterId = normalizeMediaName(input.characterId ?? "", "personaje");
    if (role === "portrait") return `char_${characterId}_portrait`;
    if (role === "sprite") {
      return `char_${characterId}_sprite_${normalizeMediaName(input.variant ?? "", "neutral")}`;
    }
    return `char_${characterId}_${role}`;
  }
  if (kind === "audio") {
    if (role === "music") return `mus_${normalizeMediaName(input.slug ?? "", "musica").replace(/^mus_/, "")}`;
    if (role === "sfx") return `sfx_${normalizeMediaName(input.slug ?? "", "efecto").replace(/^sfx_/, "")}`;
    if (role === "voice") {
      const characterId = normalizeMediaName(input.characterId ?? "", "personaje");
      const slug = normalizeMediaName(input.slug ?? "", "voz")
        .replace(new RegExp(`^vo_${characterId}_`), "")
        .replace(/^vo_/, "");
      return `vo_${characterId}_${slug}`;
    }
    return `${role}_${normalizeMediaName(input.slug ?? "", "audio")}`;
  }
  return `${kind}_${normalizeMediaName(input.slug ?? input.variant ?? "", "asset")}`;
}

export function uniqueMediaId(base: string, usedIds: Iterable<string>): string {
  const normalized = normalizeMediaId(base);
  const used = new Set([...usedIds].map((id) => id.toLowerCase()));
  if (!used.has(normalized)) return normalized;
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${normalized}_${String(suffix).padStart(2, "0")}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new MediaError("mediaIdUnavailable", "Media: no se pudo encontrar un id libre.");
}

export function mediaFolderForKind(kind: MediaKind): "backgrounds" | "characters" | "audio" {
  if (kind === "character") return "characters";
  if (kind === "audio") return "audio";
  return "backgrounds";
}

export function mediaFileRelativePath(id: string, kind: MediaKind, extension: string): string {
  const normalizedId = normalizeMediaId(id);
  const normalizedExtension = mediaExtension(`asset.${extension.replace(/^\./, "")}`);
  if (!isAllowedMediaExtension(normalizedExtension, kind)) {
    throw new MediaError("mediaFormatUnsupported", `Media: extensión no admitida para ${kind}.`);
  }
  return `media/${mediaFolderForKind(kind)}/${normalizedId}.${normalizedExtension}`;
}

export function mediaThumbRelativePath(id: string): string {
  return `media/.thumbs/${normalizeMediaId(id)}.${MEDIA_THUMB_EXTENSION}`;
}

function thisIsStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((tag) => typeof tag === "string");
}

function normalizeAssetTags(value: unknown, id: string): string[] {
  if (value === undefined || value === null) return [];
  if (!thisIsStringArray(value)) {
    throw new MediaError("mediaMetadataInvalid", `Media: tags debe ser una lista para ${id}.`);
  }
  return normalizeMediaTags(value);
}

function normalizeAsset(value: unknown, position: number): MediaAsset {
  if (!isRecord(value)) throw new MediaError("mediaMetadataInvalid", `Media: asset ${position} no es un objeto.`);
  const id = requiredString(value.id, `assets[${position}].id`);
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
    throw new MediaError("mediaMetadataInvalid", `Media: id inválido (${id}).`);
  }
  if (typeof value.kind !== "string" || !MEDIA_KINDS.has(value.kind as MediaKind)) {
    throw new MediaError("mediaMetadataInvalid", `Media: kind inválido para ${id}.`);
  }
  const kind = value.kind as MediaKind;
  const role = normalizeMediaRole(requiredString(value.role, `assets[${position}].role`));
  const file = validateMediaFilePath(requiredString(value.file, `assets[${position}].file`), kind);
  const fileStem = file.slice(file.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
  if (file.startsWith("media/") && fileStem !== id) {
    throw new MediaError("mediaMetadataInvalid", `Media: el id ${id} no coincide con el nombre de ${file}.`);
  }
  const thumb = value.thumb === undefined || value.thumb === null || value.thumb === ""
    ? undefined
    : validateMediaThumbPath(requiredString(value.thumb, `assets[${position}].thumb`));
  if (thumb && thumb !== `media/.thumbs/${id}.jpg`) {
    throw new MediaError("mediaPathInvalid", `Media: el thumbnail de ${id} debe ser media/.thumbs/${id}.jpg.`);
  }
  const bytes = optionalNonNegativeInteger(value.bytes, `assets[${position}].bytes`);
  if (bytes === undefined) throw new MediaError("mediaMetadataInvalid", `Media: bytes es obligatorio para ${id}.`);
  if (bytes > MEDIA_MAX_BYTES) throw new MediaError("mediaTooLarge", `Media: ${id} supera el máximo de 10 MiB.`);
  const width = optionalNonNegativeInteger(value.width, `assets[${position}].width`);
  const height = optionalNonNegativeInteger(value.height, `assets[${position}].height`);
  const characterId = optionalString(value.characterId, `assets[${position}].characterId`);

  const normalized: MediaAsset = {
    ...value,
    id,
    kind,
    role,
    file,
    title: requiredString(value.title, `assets[${position}].title`),
    tags: normalizeAssetTags(value.tags, id),
    category: optionalString(value.category, `assets[${position}].category`),
    source: optionalString(value.source, `assets[${position}].source`),
    license: optionalString(value.license, `assets[${position}].license`),
    bytes,
    createdAt: requiredTimestamp(value.createdAt, `assets[${position}].createdAt`),
    updatedAt: requiredTimestamp(value.updatedAt, `assets[${position}].updatedAt`),
  };
  if (thumb) normalized.thumb = thumb;
  else delete normalized.thumb;
  if (width !== undefined) normalized.width = width;
  if (height !== undefined) normalized.height = height;
  if (characterId) normalized.characterId = characterId;
  else delete normalized.characterId;
  return normalized;
}

export function parseMediaIndex(text: string): MediaIndex {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new MediaError("mediaIndexInvalid", `Media: index.json no es JSON válido (${String(error)}).`);
  }
  if (!isRecord(parsed) || parsed.v !== MEDIA_INDEX_VERSION || !Array.isArray(parsed.assets)) {
    throw new MediaError("mediaIndexInvalid", "Media: index.json debe tener v: 1 y una lista assets.");
  }
  const assets = parsed.assets.map(normalizeAsset);
  const ids = new Set<string>();
  for (const asset of assets) {
    const key = asset.id.toLowerCase();
    if (ids.has(key)) throw new MediaError("mediaIndexInvalid", `Media: id duplicado (${asset.id}).`);
    ids.add(key);
  }
  return { ...parsed, v: MEDIA_INDEX_VERSION, assets } as MediaIndex;
}

export function serializeMediaIndex(index: MediaIndex): string {
  if (index.v !== MEDIA_INDEX_VERSION || !Array.isArray(index.assets)) {
    throw new MediaError("mediaIndexInvalid", "Media: índice inválido.");
  }
  const assets = index.assets.map(normalizeAsset);
  const ids = new Set<string>();
  for (const asset of assets) {
    const key = asset.id.toLowerCase();
    if (ids.has(key)) throw new MediaError("mediaIndexInvalid", `Media: id duplicado (${asset.id}).`);
    ids.add(key);
  }
  return `${JSON.stringify({ ...index, v: MEDIA_INDEX_VERSION, assets }, null, 2)}\n`;
}

export type MediaSearchOptions = {
  query?: string;
  tags?: readonly string[];
  category?: string;
};

function foldText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function searchMediaAssets(
  assets: readonly MediaAsset[],
  options: MediaSearchOptions = {},
): MediaAsset[] {
  const query = foldText(options.query?.trim() ?? "");
  const tags = normalizeMediaTags(options.tags ?? []).map(foldText);
  const category = foldText(options.category?.trim() ?? "");
  return assets.filter((asset) => {
    if (category && foldText(asset.category) !== category) return false;
    if (tags.length > 0) {
      const assetTags = new Set(asset.tags.map(foldText));
      if (!tags.every((tag) => assetTags.has(tag))) return false;
    }
    if (!query) return true;
    const haystack = foldText([asset.title, asset.id, ...asset.tags, asset.category].join(" "));
    return haystack.includes(query);
  });
}

export type MediaReferenceKind = "background" | "portrait" | "audio";

export function resolveMediaReference(
  assets: readonly MediaAsset[],
  value: string,
  kind: MediaReferenceKind,
): MediaAsset | null {
  const reference = value.trim().replace(/\\/g, "/");
  if (!reference || reference.toLowerCase().startsWith("production/")) return null;
  const normalized = (() => {
    try {
      return normalizeMediaPath(reference);
    } catch {
      return reference.toLowerCase();
    }
  })();
  const candidates = assets.filter((asset) =>
    kind === "background"
      ? asset.kind === "background" || asset.kind === "cg"
      : kind === "audio"
        ? asset.kind === "audio"
        : asset.kind === "character",
  );
  const exactPath = candidates.find(
    (asset) => asset.file.toLowerCase() === normalized.toLowerCase(),
  );
  if (exactPath) return exactPath;
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
  return candidates.find(
    (asset) =>
      asset.id.toLowerCase() === normalized.toLowerCase() ||
      asset.id.toLowerCase() === basename.toLowerCase(),
  ) ?? null;
}

function inferMediaKindRole(path: string): { kind: MediaKind; role: MediaRole; characterId?: string } {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "").toLowerCase();
  if (name.startsWith("char_")) {
    const characterId = name.match(/^char_(.+?)_(?:portrait|sprite_)/)?.[1] ?? "";
    const role: MediaRole = name.includes("sprite") ? "sprite" : "portrait";
    return { kind: "character", role, characterId: characterId || undefined };
  }
  if (name.startsWith("bg_")) {
    return { kind: "background", role: "background" };
  }
  if (name.startsWith("mus_")) return { kind: "audio", role: "music" };
  if (name.startsWith("sfx_")) return { kind: "audio", role: "sfx" };
  if (name.startsWith("vo_")) return { kind: "audio", role: "voice" };
  if (name.startsWith("cg_")) return { kind: "cg", role: "cg" };
  if (name.startsWith("ui_")) return { kind: "ui", role: "ui" };
  return { kind: "other", role: "other" };
}

/** Partial reconstruction for a missing index. Metadata such as tags/license is not invented. */
export function mediaAssetFromFile(entry: MediaFileEntry, timestamp: string): MediaAsset | null {
  let path: string;
  try {
    path = normalizeMediaPath(entry.path);
  } catch {
    return null;
  }
  if (path === "media/index.json" || path.startsWith("media/.thumbs/")) return null;
  const fileName = path.slice(path.lastIndexOf("/") + 1);
  const stem = fileName.replace(/\.[^.]+$/, "");
  const inferred = inferMediaKindRole(path);
  try {
    validateMediaFilePath(path, inferred.kind);
  } catch {
    return null;
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(stem)) return null;
  const category =
    inferred.kind === "background" || inferred.kind === "cg"
      ? "Fondos"
      : inferred.kind === "character"
        ? "Personajes"
        : inferred.kind === "audio"
          ? "Audio"
          : "Otros";
  const asset: MediaAsset = {
    id: stem,
    kind: inferred.kind,
    role: inferred.role,
    file: path,
    title: stem,
    tags: [],
    category,
    source: "",
    license: "",
    bytes: entry.size,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  if (inferred.characterId) asset.characterId = inferred.characterId;
  if (inferred.kind !== "audio" && inferred.kind !== "font") {
    asset.thumb = mediaThumbRelativePath(stem);
  }
  return asset;
}
