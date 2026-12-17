import { BackendError } from "./backendError";
import { invokeCommand } from "./tauriInvoke";
import { open } from "@tauri-apps/plugin-dialog";
import { pathComparisonKey } from "../../../core/src/paths.ts";
import { recordActivity } from "./activity";
import {
  mockArchiveFile,
  mockDefaultWorkspace,
  mockListDir,
  mockReadMediaAsset,
  mockReadText,
  mockSaveText,
  mockWriteNewText,
} from "./mock";
import type { ArchivedMediaAsset, AssetData, DirEntry, FileDoc, ImportedAsset, SaveOutcome } from "./types";
import { enqueueWrite } from "./writeQueue";

export type { DirEntry, FileDoc, SaveOutcome } from "./types";

/**
 * True inside the Tauri webview. In a plain browser (`npm run dev`) the app
 * uses an in-memory fixture so the UI can be reviewed without building Rust.
 */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function notifyWorkspaceChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("novelroot:workspace-changed"));
  }
}

export function readText(path: string): Promise<FileDoc> {
  return isDesktop() ? invokeCommand<FileDoc>("read_text", { path }) : mockReadText(path);
}

export async function projectIdentity(path: string): Promise<string> {
  if (isDesktop()) return invokeCommand<string>("project_identity", { path });
  return pathComparisonKey(path);
}

/** Opens the native folder picker. Returns null when the user cancels. */
export async function pickWorkspaceFolder(title: string): Promise<string | null> {
  if (!isDesktop()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

/** Opens the native file picker (optionally filtered). Null when cancelled. */
export async function pickFile(
  title: string,
  extensions?: readonly string[],
): Promise<string | null> {
  if (!isDesktop()) return null;
  const selected = await open({
    multiple: false,
    title,
    ...(extensions && extensions.length > 0
      ? { filters: [{ name: title, extensions: [...extensions] }] }
      : {}),
  });
  return typeof selected === "string" ? selected : null;
}

export async function saveText(
  path: string,
  content: string,
  expectedMtimeMs: number | null,
): Promise<SaveOutcome> {
  const outcome = await enqueueWrite(path, () =>
    isDesktop()
      ? invokeCommand<SaveOutcome>("save_text", { path, content, expectedMtimeMs })
      : mockSaveText(path, content, expectedMtimeMs),
  );
  if (outcome.kind === "saved") {
    await recordActivity(path, "user", "save", outcome.mtimeMs);
  }
  return outcome;
}

export async function writeNewText(path: string, content: string): Promise<FileDoc> {
  const result = await enqueueWrite(path, () =>
    isDesktop()
      ? invokeCommand<FileDoc>("write_new_text", { path, content })
      : mockWriteNewText(path, content),
  );
  await recordActivity(path, "user", "create", result.mtimeMs);
  notifyWorkspaceChanged();
  return result;
}

export type BinaryDoc = {
  path: string;
  dataBase64: string;
  mtimeMs: number;
  size: number;
};

/** Reads a binary workspace file (voice audio) as base64 with its mtime. */
export function readBinary(path: string): Promise<BinaryDoc> {
  return invokeCommand<BinaryDoc>("read_binary", { path });
}

export async function saveBinary(
  path: string,
  base64: string,
  expectedMtimeMs: number | null,
): Promise<SaveOutcome> {
  return enqueueWrite(path, () =>
    invokeCommand<SaveOutcome>("save_binary", { path, base64, expectedMtimeMs }),
  );
}

export async function writeNewBinary(path: string, base64: string): Promise<BinaryDoc> {
  return enqueueWrite(path, () =>
    invokeCommand<BinaryDoc>("write_new_binary", { path, base64 }),
  );
}

export async function deleteFile(path: string, workspace: string): Promise<void> {
  if (!isDesktop()) {
    throw new BackendError(
      "desktopOnly",
      "Eliminar sin archivo está disponible en la app de escritorio.",
    );
  }
  await enqueueWrite(path, () => invokeCommand<void>("delete_file", { path, workspace }));
}

export async function archiveFile(path: string, workspace: string): Promise<string> {
  const mtimeMs = isDesktop()
    ? await invokeCommand<number>("file_mtime", { path }).catch(() => undefined)
    : undefined;
  const result = await enqueueWrite(path, () =>
    isDesktop()
      ? invokeCommand<string>("archive_file", { path, workspace })
      : mockArchiveFile(path, workspace),
  );
  await recordActivity(path, "user", "archive", mtimeMs);
  notifyWorkspaceChanged();
  return result;
}

export function listDir(path: string): Promise<DirEntry[]> {
  return isDesktop() ? invokeCommand<DirEntry[]>("list_dir", { path }) : mockListDir(path);
}

export function verifyWorkspacePath(workspace: string, relativePath: string): Promise<string> {
  if (!isDesktop()) return Promise.reject(new BackendError("desktopOnly", "Media está disponible en la app de escritorio."));
  return invokeCommand<string>("verify_workspace_path", { workspace, relativePath });
}

export async function importMediaAsset(input: {
  workspace: string;
  relativePath: string;
  dataBase64: string;
  overwrite?: boolean;
  expectedMtimeMs?: number | null;
}): Promise<ImportedAsset> {
  if (!isDesktop()) {
    throw new BackendError("desktopOnly", "Media está disponible en la app de escritorio.");
  }
  const path = `${input.workspace}/${input.relativePath}`;
  const asset = await enqueueWrite(path, () =>
    invokeCommand<ImportedAsset>("import_media_asset", {
      workspace: input.workspace,
      relativePath: input.relativePath,
      dataBase64: input.dataBase64,
      overwrite: input.overwrite ?? false,
      expectedMtimeMs: input.expectedMtimeMs ?? null,
    }),
  );
  await recordActivity(path, "user", "save", asset.mtimeMs);
  notifyWorkspaceChanged();
  return asset;
}

export async function writeMediaThumbnail(input: {
  workspace: string;
  relativePath: string;
  dataBase64: string;
}): Promise<ImportedAsset> {
  if (!isDesktop()) {
    throw new BackendError("desktopOnly", "Media está disponible en la app de escritorio.");
  }
  const path = `${input.workspace}/${input.relativePath}`;
  const asset = await enqueueWrite(path, () =>
    invokeCommand<ImportedAsset>("write_media_thumbnail", {
      workspace: input.workspace,
      relativePath: input.relativePath,
      dataBase64: input.dataBase64,
    }),
  );
  await recordActivity(path, "user", "save", asset.mtimeMs);
  return asset;
}

export function readMediaAsset(workspace: string, relativePath: string): Promise<AssetData> {
  return isDesktop()
    ? invokeCommand<AssetData>("read_media_asset", { workspace, relativePath })
    : mockReadMediaAsset(workspace, relativePath);
}

export async function archiveMediaAsset(input: {
  workspace: string;
  relativePath: string;
  thumbRelative?: string | null;
}): Promise<ArchivedMediaAsset> {
  if (!isDesktop()) {
    throw new BackendError("desktopOnly", "Media está disponible en la app de escritorio.");
  }
  const path = `${input.workspace}/${input.relativePath}`;
  const mtimeMs = await invokeCommand<number>("file_mtime", { path }).catch(() => undefined);
  const result = await enqueueWrite(path, () =>
    invokeCommand<ArchivedMediaAsset>("archive_media_asset", {
      workspace: input.workspace,
      relativePath: input.relativePath,
      thumbRelative: input.thumbRelative ?? null,
    }),
  );
  await recordActivity(path, "user", "archive", mtimeMs);
  notifyWorkspaceChanged();
  return result;
}

export function mediaAssetMtime(workspace: string, relativePath: string): Promise<number> {
  if (!isDesktop()) return Promise.reject(new BackendError("desktopOnly", "Media está disponible en la app de escritorio."));
  return invokeCommand<number>("file_mtime", { path: `${workspace}/${relativePath}` });
}

export async function copyText(text: string): Promise<void> {
  if (isDesktop()) {
    await invokeCommand<void>("copy_to_clipboard", { text });
    return;
  }
  await navigator.clipboard.writeText(text);
}

export function defaultWorkspace(): Promise<string> {
  return isDesktop()
    ? invokeCommand<string>("default_workspace")
    : Promise.resolve(mockDefaultWorkspace);
}

export function openWorkspace(path: string): Promise<string> {
  if (!isDesktop()) {
    return Promise.reject(
      new BackendError("desktopOnly", "Abrir o crear proyectos está disponible en la app de escritorio."),
    );
  }
  return invokeCommand<string>("open_workspace", { path });
}

export function createWorkspace(path: string): Promise<string> {
  if (!isDesktop()) {
    return Promise.reject(
      new BackendError("desktopOnly", "Abrir o crear proyectos está disponible en la app de escritorio."),
    );
  }
  return invokeCommand<string>("create_workspace", { path });
}

export function createProject(parent: string, name: string): Promise<string> {
  if (!isDesktop()) {
    return Promise.reject(
      new BackendError("desktopOnly", "Abrir o crear proyectos está disponible en la app de escritorio."),
    );
  }
  return invokeCommand<string>("create_project", { parent, name });
}
