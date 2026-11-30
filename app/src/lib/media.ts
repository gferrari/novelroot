import { buildValues, parseEntity, serializeEntity } from "../../../core/src/document.ts";
import type { Locale } from "../i18n/context";
import {
  MEDIA_MAX_BYTES,
  isAllowedMediaExtension,
  mediaAssetFromFile,
  mediaExtension,
  mediaFileRelativePath,
  mediaIdFromInput,
  mediaThumbRelativePath,
  normalizeMediaName,
  normalizeMediaTags,
  parseMediaIndex,
  searchMediaAssets,
  serializeMediaIndex,
  uniqueMediaId,
  type MediaAsset,
  type MediaFileEntry,
  type MediaIndex,
  type MediaKind,
  type MediaNameInput,
  type MediaRole,
} from "../../../core/src/media.ts";
import { LOCATION_SCHEMA } from "../../../core/src/schema/schemas.ts";
import {
  archiveMediaAsset,
  importMediaAsset,
  listDir,
  mediaAssetMtime,
  notifyWorkspaceChanged,
  readMediaAsset,
  readText,
  saveText,
  writeMediaThumbnail,
  writeNewText,
  type FileDoc,
} from "./tauri";
import { BackendError, isBackendError } from "./backendError";

export type MediaLibrarySnapshot = {
  assets: MediaAsset[];
  index: MediaIndex;
  indexDoc: FileDoc | null;
  rebuilt: boolean;
};

export type MediaImportSpec = MediaNameInput & {
  title?: string;
  tags?: string[];
  category?: string;
  source?: string;
  license?: string;
};

export type PreparedMediaFile = {
  dataBase64: string;
  width?: number;
  height?: number;
  thumbDataBase64?: string;
};

function humanMediaTitle(value: string): string {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Asset";
}

/** Infers the smallest useful import form from a conventional file name. */
export function inferMediaImport(
  fileName: string,
  fallbackKind: MediaKind,
  fallbackRole: MediaRole,
  fallbackCharacterId = "",
): MediaImportSpec {
  const stem = normalizeMediaName(fileName.replace(/\.[^.]+$/, ""));
  if (stem.startsWith("char_")) {
    const match = /^char_(.+?)_(portrait|sprite_(.+))$/.exec(stem);
    const characterId = match?.[1] ?? fallbackCharacterId;
    const role: MediaRole = match?.[2] === "portrait" ? "portrait" : match?.[2]?.startsWith("sprite_") ? "sprite" : fallbackRole;
    const variant = match?.[3] ?? "neutral";
    return {
      kind: "character",
      role,
      characterId,
      variant,
      title: `${humanMediaTitle(characterId)} — ${role === "portrait" ? "retrato" : `sprite ${variant}`}`,
      category: "Personajes",
    };
  }
  if (stem.startsWith("bg_")) {
    const slug = stem.replace(/^bg_/, "");
    return { kind: "background", role: "background", slug, title: humanMediaTitle(slug), category: "Fondos" };
  }
  if (stem.startsWith("mus_")) {
    const slug = stem.replace(/^mus_/, "");
    return { kind: "audio", role: "music", slug, title: humanMediaTitle(slug), category: "Audio" };
  }
  if (stem.startsWith("sfx_")) {
    const slug = stem.replace(/^sfx_/, "");
    return { kind: "audio", role: "sfx", slug, title: humanMediaTitle(slug), category: "Audio" };
  }
  if (stem.startsWith("vo_")) {
    const match = /^vo_(.+?)_(.+)$/.exec(stem);
    const characterId = match?.[1] ?? fallbackCharacterId;
    const slug = match?.[2] ?? stem.replace(/^vo_/, "");
    return { kind: "audio", role: "voice", characterId, slug, title: humanMediaTitle(slug), category: "Audio" };
  }
  return {
    kind: fallbackKind,
    role: fallbackRole,
    slug: fallbackKind === "background" || fallbackKind === "audio" ? stem : undefined,
    characterId: fallbackKind === "character" ? fallbackCharacterId : undefined,
    variant: fallbackKind === "character" && fallbackRole === "sprite" ? "neutral" : undefined,
    title: humanMediaTitle(stem),
    category: defaultMediaCategory(fallbackKind),
  };
}

const INDEX_RELATIVE = "media/index.json";
const SCAN_ROOTS = [
  "media/backgrounds",
  "media/characters",
  "media/audio",
] as const;

export class MediaIndexConflictError extends BackendError {
  currentMtimeMs: number;

  constructor(currentMtimeMs: number) {
    super("mediaIndexConflict", "El índice de Media cambió externamente. Recargá la biblioteca antes de guardar.");
    this.name = "MediaIndexConflictError";
    this.currentMtimeMs = currentMtimeMs;
  }
}

function emptyIndex(): MediaIndex {
  return { v: 1, assets: [] };
}

function relativeToWorkspace(workspace: string, path: string): string {
  const root = workspace.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const normalized = path.replace(/\\/g, "/");
  return normalized.toLowerCase().startsWith(`${root}/`)
    ? normalized.slice(root.length + 1)
    : normalized;
}

async function scanDirectory(
  workspace: string,
  absolute: string,
  relative: string,
  depth: number,
  output: MediaFileEntry[],
): Promise<void> {
  let entries;
  try {
    entries = await listDir(absolute);
  } catch {
    return;
  }
  for (const entry of entries) {
    const childRelative = `${relative}/${entry.name}`;
    if (entry.isDir) {
      if (depth < 2) {
        await scanDirectory(workspace, entry.path, childRelative, depth + 1, output);
      }
      continue;
    }
    try {
      mediaExtension(entry.name);
    } catch {
      continue;
    }
    output.push({
      path: relativeToWorkspace(workspace, entry.path),
      size: entry.size,
      mtimeMs: entry.mtimeMs,
    });
  }
}

export async function listWorkspaceMediaFiles(workspace: string): Promise<MediaFileEntry[]> {
  const files: MediaFileEntry[] = [];
  for (const root of SCAN_ROOTS) {
    await scanDirectory(workspace, `${workspace}/${root}`, root, 0, files);
  }
  return files;
}

export async function loadMediaLibrary(workspace: string, locale: Locale = "es"): Promise<MediaLibrarySnapshot> {
  let index = emptyIndex();
  let indexDoc: FileDoc | null = null;
  let rebuilt = false;
  let missing = false;
  try {
    indexDoc = await readText(`${workspace}/${INDEX_RELATIVE}`);
    index = parseMediaIndex(indexDoc.content);
  } catch (reason) {
    if (!isBackendError(reason, "notFound")) throw reason;
    missing = true;
    rebuilt = true;
  }

  const files = await listWorkspaceMediaFiles(workspace);
  const known = new Set(index.assets.map((asset) => asset.file.toLowerCase()));
  const knownIds = new Set(index.assets.map((asset) => asset.id.toLowerCase()));
  const assets = [...index.assets];
  for (const file of files) {
    if (known.has(file.path.toLowerCase())) continue;
    const timestamp = new Date(file.mtimeMs ?? Date.now()).toISOString();
    const asset = mediaAssetFromFile(file, timestamp);
    // A committed replacement may leave the previous same-id file behind if
    // archival failed. It is an orphan, not a second library entry.
    if (!asset || knownIds.has(asset.id.toLowerCase())) continue;
    assets.push(asset);
    known.add(asset.file.toLowerCase());
    knownIds.add(asset.id.toLowerCase());
  }
  assets.sort((a, b) => a.title.localeCompare(b.title, locale, { sensitivity: "base" }));
  if (missing && assets.length > 0) rebuilt = true;
  return { assets, index, indexDoc, rebuilt };
}

export async function persistMediaIndex(
  workspace: string,
  current: MediaLibrarySnapshot,
  assets: MediaAsset[],
): Promise<MediaLibrarySnapshot> {
  const index = { ...current.index, assets };
  const content = serializeMediaIndex(index);
  const path = `${workspace}/${INDEX_RELATIVE}`;
  let indexDoc: FileDoc;
  if (current.indexDoc) {
    const outcome = await saveText(path, content, current.indexDoc.mtimeMs);
    if (outcome.kind === "conflict") throw new MediaIndexConflictError(outcome.currentMtimeMs);
    indexDoc = { path, content, mtimeMs: outcome.mtimeMs, size: content.length };
  } else {
    indexDoc = await writeNewText(path, content);
  }
  notifyWorkspaceChanged();
  return { assets, index, indexDoc, rebuilt: false };
}

export function readBase64File(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new BackendError("readFailed", "No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new BackendError("readFailed", "No se pudo abrir la imagen."));
    };
    image.src = url;
  });
}

export async function imageThumbnailBase64(blob: Blob): Promise<string> {
  const image = await loadImage(blob);
  const max = 360;
  const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new BackendError("mediaThumbnailFailed", "No se pudo generar el thumbnail.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const thumbnail = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.82),
  );
  if (!thumbnail) throw new BackendError("mediaThumbnailFailed", "No se pudo generar el thumbnail.");
  return readBase64File(thumbnail);
}

export async function prepareMediaFile(file: File, kind: MediaKind): Promise<PreparedMediaFile> {
  const extension = mediaExtension(file.name);
  if (!isAllowedMediaExtension(extension, kind)) {
    throw new BackendError("mediaFormatUnsupported", "El formato no es compatible con este tipo de asset.");
  }
  if (file.size > MEDIA_MAX_BYTES) {
    throw new BackendError("mediaTooLarge", "El archivo supera el máximo de 10 MiB.");
  }
  const dataBase64 = await readBase64File(file);
  if (kind === "audio") return { dataBase64 };
  const image = await loadImage(file);
  return {
    dataBase64,
    width: image.naturalWidth,
    height: image.naturalHeight,
    thumbDataBase64: await imageThumbnailBase64(file),
  };
}

export function defaultMediaCategory(kind: MediaKind): string {
  if (kind === "background" || kind === "cg") return "Fondos";
  if (kind === "character") return "Personajes";
  if (kind === "audio") return "Audio";
  return "Otros";
}

export function defaultMediaTitle(file: { name: string }, spec: MediaImportSpec): string {
  if (spec.title?.trim()) return spec.title.trim();
  const stem = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : spec.slug ?? "Asset";
}

export function buildImportedAsset(
  file: { name: string; size: number },
  spec: MediaImportSpec,
  prepared: PreparedMediaFile,
  id: string,
  relativePath: string,
  timestamp: string,
): MediaAsset {
  const asset: MediaAsset = {
    id,
    kind: spec.kind,
    role: spec.role,
    file: relativePath,
    title: defaultMediaTitle(file, spec),
    tags: normalizeMediaTags(spec.tags ?? []),
    category: spec.category?.trim() || defaultMediaCategory(spec.kind),
    source: spec.source?.trim() ?? "",
    license: spec.license?.trim() ?? "",
    bytes: file.size,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  if (spec.characterId) asset.characterId = spec.characterId;
  if (prepared.width) asset.width = prepared.width;
  if (prepared.height) asset.height = prepared.height;
  if (spec.kind !== "audio" && spec.kind !== "font") {
    asset.thumb = mediaThumbRelativePath(id);
  }
  return asset;
}

async function writeThumbnail(
  workspace: string,
  asset: MediaAsset,
  prepared: PreparedMediaFile,
): Promise<void> {
  if (!asset.thumb || !prepared.thumbDataBase64) return;
  await writeMediaThumbnail({
    workspace,
    relativePath: asset.thumb,
    dataBase64: prepared.thumbDataBase64,
  });
}

async function assertMediaIndexUnchanged(
  workspace: string,
  current: MediaLibrarySnapshot,
): Promise<void> {
  const path = `${workspace}/${INDEX_RELATIVE}`;
  let doc: FileDoc;
  try {
    doc = await readText(path);
  } catch (reason) {
    if (isBackendError(reason, "notFound")) {
      if (current.indexDoc) throw new MediaIndexConflictError(0);
      return;
    }
    throw reason;
  }
  if (
    !current.indexDoc ||
    doc.mtimeMs !== current.indexDoc.mtimeMs ||
    doc.content !== current.indexDoc.content
  ) {
    throw new MediaIndexConflictError(doc.mtimeMs);
  }
}

async function cleanupNewMedia(
  workspace: string,
  asset: MediaAsset,
): Promise<void> {
  try {
    await archiveMediaAsset({
      workspace,
      relativePath: asset.file,
      thumbRelative: asset.thumb,
    });
  } catch {
    // An orphan is recoverable and must never turn into a hard delete. The
    // index still points only at the previous, valid assets.
  }
}

async function readOptionalMediaData(workspace: string, relativePath: string) {
  try {
    return await readMediaAsset(workspace, relativePath);
  } catch (reason) {
    if (isBackendError(reason, "notFound")) return null;
    throw reason;
  }
}

export async function importPreparedMediaFile(
  workspace: string,
  current: MediaLibrarySnapshot,
  file: { name: string; size: number },
  spec: MediaImportSpec,
  prepared: PreparedMediaFile,
): Promise<{ snapshot: MediaLibrarySnapshot; asset: MediaAsset }> {
  await assertMediaIndexUnchanged(workspace, current);
  const baseId = mediaIdFromInput(spec);
  const id = uniqueMediaId(baseId, current.assets.map((asset) => asset.id));
  const extension = mediaExtension(file.name);
  const relativePath = mediaFileRelativePath(id, spec.kind, extension);
  const imported = await importMediaAsset({
    workspace,
    relativePath,
    dataBase64: prepared.dataBase64,
  });
  const timestamp = new Date().toISOString();
  const asset = buildImportedAsset(file, spec, prepared, id, relativePath, timestamp);
  asset.bytes = imported.size;
  try {
    await writeThumbnail(workspace, asset, prepared);
    const snapshot = await persistMediaIndex(workspace, current, [...current.assets, asset]);
    return { snapshot, asset };
  } catch (error) {
    await cleanupNewMedia(workspace, asset);
    throw error;
  }
}

export async function importMediaFile(
  workspace: string,
  current: MediaLibrarySnapshot,
  file: File,
  spec: MediaImportSpec,
): Promise<{ snapshot: MediaLibrarySnapshot; asset: MediaAsset }> {
  const prepared = await prepareMediaFile(file, spec.kind);
  return importPreparedMediaFile(workspace, current, file, spec, prepared);
}

export async function replacePreparedMediaFile(
  workspace: string,
  current: MediaLibrarySnapshot,
  asset: MediaAsset,
  file: { name: string; size: number },
  prepared: PreparedMediaFile,
): Promise<MediaLibrarySnapshot> {
  await assertMediaIndexUnchanged(workspace, current);
  const extension = mediaExtension(file.name);
  const nextPath = mediaFileRelativePath(asset.id, asset.kind, extension);
  const samePath = nextPath === asset.file;
  const original = samePath ? await readMediaAsset(workspace, asset.file) : null;
  const originalThumb = samePath && asset.thumb
    ? await readOptionalMediaData(workspace, asset.thumb)
    : null;
  const imported = samePath
    ? await (async () => {
        const mtimeMs = await mediaAssetMtime(workspace, asset.file);
        return importMediaAsset({
          workspace,
          relativePath: nextPath,
          dataBase64: prepared.dataBase64,
          overwrite: true,
          expectedMtimeMs: mtimeMs,
        });
      })()
    : await importMediaAsset({
        workspace,
        relativePath: nextPath,
        dataBase64: prepared.dataBase64,
      });

  const nextAsset: MediaAsset = {
    ...asset,
    file: nextPath,
    bytes: file.size,
    updatedAt: new Date().toISOString(),
  };
  if (prepared.width) nextAsset.width = prepared.width;
  else delete nextAsset.width;
  if (prepared.height) nextAsset.height = prepared.height;
  else delete nextAsset.height;
  if (asset.kind !== "audio" && asset.kind !== "font") {
    nextAsset.thumb = mediaThumbRelativePath(asset.id);
  }

  if (samePath) {
    try {
      await writeThumbnail(workspace, nextAsset, prepared);
      return await persistMediaIndex(
        workspace,
        current,
        current.assets.map((item) => (item.id === asset.id ? nextAsset : item)),
      );
    } catch (error) {
      try {
        if (!original) throw new Error("No hay binario original para restaurar.");
        await importMediaAsset({
          workspace,
          relativePath: asset.file,
          dataBase64: original.dataBase64,
          overwrite: true,
          expectedMtimeMs: imported.mtimeMs,
        });
        if (originalThumb && asset.thumb) {
          await writeMediaThumbnail({
            workspace,
            relativePath: asset.thumb,
            dataBase64: originalThumb.dataBase64,
          });
        }
      } catch {
        throw new BackendError("mediaRollbackFailed", "No se pudo restaurar el Media original después de un conflicto.");
      }
      throw error;
    }
  }

  let nextSnapshot: MediaLibrarySnapshot;
  try {
    await writeThumbnail(workspace, nextAsset, prepared);
    nextSnapshot = await persistMediaIndex(
      workspace,
      current,
      current.assets.map((item) => (item.id === asset.id ? nextAsset : item)),
    );
  } catch (error) {
    await cleanupNewMedia(workspace, nextAsset);
    throw error;
  }

  try {
    await archiveMediaAsset({
      workspace,
      relativePath: asset.file,
      thumbRelative: asset.thumb,
    });
  } catch (error) {
    // The new index already points at the fully written replacement. If Rust
    // could not roll back the old file, keep that valid new reference intact.
    if (isBackendError(error, "mediaRollbackFailed")) throw error;
    try {
      await persistMediaIndex(workspace, nextSnapshot, current.assets);
      await cleanupNewMedia(workspace, nextAsset);
    } catch {
      throw new BackendError("mediaRollbackFailed", "No se pudo revertir el índice después de archivar el Media anterior.");
    }
    throw error;
  }
  return nextSnapshot;
}

export async function replaceMediaFile(
  workspace: string,
  current: MediaLibrarySnapshot,
  asset: MediaAsset,
  file: File,
): Promise<MediaLibrarySnapshot> {
  const prepared = await prepareMediaFile(file, asset.kind);
  return replacePreparedMediaFile(workspace, current, asset, file, prepared);
}

export function normalizeMediaMetadataForSave(asset: MediaAsset, timestamp: string): MediaAsset {
  return {
    ...asset,
    title: asset.title.trim(),
    tags: normalizeMediaTags(asset.tags),
    category: asset.category.trim(),
    source: asset.source.trim(),
    license: asset.license.trim(),
    updatedAt: timestamp,
  };
}

export async function saveMediaMetadata(
  workspace: string,
  current: MediaLibrarySnapshot,
  asset: MediaAsset,
): Promise<MediaLibrarySnapshot> {
  const nextAsset = normalizeMediaMetadataForSave(asset, new Date().toISOString());
  return persistMediaIndex(
    workspace,
    current,
    current.assets.map((item) => (item.id === asset.id ? nextAsset : item)),
  );
}

export async function archiveAsset(
  workspace: string,
  current: MediaLibrarySnapshot,
  asset: MediaAsset,
): Promise<MediaLibrarySnapshot> {
  await assertMediaIndexUnchanged(workspace, current);
  const next = await persistMediaIndex(
    workspace,
    current,
    current.assets.filter((item) => item.id !== asset.id),
  );
  try {
    await archiveMediaAsset({
      workspace,
      relativePath: asset.file,
      thumbRelative: asset.thumb,
    });
  } catch (error) {
    // The entry is already removed. Never re-add a reference if Rust reports
    // that the primary file could not be restored after a thumbnail failure.
    if (isBackendError(error, "mediaRollbackFailed")) throw error;
    try {
      await persistMediaIndex(workspace, next, current.assets);
    } catch {
      throw new BackendError("mediaRollbackFailed", "No se pudo revertir el índice después de archivar Media.");
    }
    throw error;
  }
  return next;
}

export async function thumbnailForMediaData(dataBase64: string, mime: string): Promise<string> {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return imageThumbnailBase64(new Blob([bytes], { type: mime }));
}

export async function readMediaDataUrl(workspace: string, asset: MediaAsset): Promise<string> {
  const data = await readMediaAsset(workspace, asset.file);
  return `data:${data.mime};base64,${data.dataBase64}`;
}

export type MediaReferenceTarget = "background" | "portrait" | "sound";

export function mediaReferenceValue(asset: MediaAsset, target: MediaReferenceTarget): string {
  return target === "portrait" ? asset.file : asset.id;
}

export function locationWithMediaBackground(content: string, locationId: string, assetId: string): string {
  const parsed = parseEntity(content);
  const values = buildValues(parsed, LOCATION_SCHEMA, locationId);
  values.background = assetId;
  return serializeEntity(parsed, LOCATION_SCHEMA, values);
}

export async function assignMediaBackgroundToLocation(
  workspace: string,
  asset: MediaAsset,
  locationId: string,
): Promise<void> {
  if (asset.kind !== "background" && asset.kind !== "cg") {
    throw new BackendError("mediaAssignmentInvalid", "Sólo un fondo puede asignarse a una locación.");
  }
  const path = `${workspace}/locations/${locationId}.md`;
  const doc = await readText(path);
  const content = locationWithMediaBackground(doc.content, locationId, asset.id);
  const outcome = await saveText(path, content, doc.mtimeMs);
  if (outcome.kind === "conflict") {
    throw new BackendError("mediaMtimeConflict", "La locación cambió externamente. Volvé a abrirla antes de asignar el fondo.");
  }
  notifyWorkspaceChanged();
}

export function filterMediaAssets(
  assets: readonly MediaAsset[],
  options: Parameters<typeof searchMediaAssets>[1] & { kind?: MediaKind; role?: MediaRole },
): MediaAsset[] {
  return searchMediaAssets(assets, options).filter(
    (asset) => (!options.kind || asset.kind === options.kind) && (!options.role || asset.role === options.role),
  );
}
