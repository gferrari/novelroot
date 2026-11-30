import { normalizePath, parseWorkspaceRelativePath } from "./paths.ts";
import { LEGACY_WORKSPACE_META_DIR, WORKSPACE_META_DIR } from "./workspacePaths.ts";

export const WORKSPACE_BACKUP_ROOT = `${WORKSPACE_META_DIR}/backups`;
export const LEGACY_WORKSPACE_BACKUP_ROOT = `${LEGACY_WORKSPACE_META_DIR}/backups`;
export const BACKUP_RETENTION_PER_FILE = 5;

/** Mirrors the original workspace path under the internal backup directory. */
export function workspaceBackupRelativePath(
  relativePath: string,
  timestamp: string,
  root = WORKSPACE_BACKUP_ROOT,
): string {
  const parsed = parseWorkspaceRelativePath(relativePath);
  if (!/^\d+$/.test(timestamp)) throw new Error("El timestamp del backup debe ser numérico.");
  return `${root}/${normalizePath(parsed.path)}.${timestamp}.bak`;
}

export type FileDoc = {
  path: string;
  content: string;
  mtimeMs: number;
  size: number;
};

export type DirEntry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
};

export type SaveOutcome =
  | { kind: "saved"; mtimeMs: number; backup: string | null }
  | { kind: "conflict"; currentMtimeMs: number };

export type SaveResult =
  | SaveOutcome
  | { kind: "error"; message: string };

export type ImportedAsset = {
  path: string;
  mime: string;
  size: number;
  mtimeMs: number;
};

export type AssetData = {
  dataBase64: string;
  mime: string;
  size: number;
};

export type ArchivedMediaAsset = {
  path: string;
  thumb: string | null;
};

/** The only filesystem contract shared by the Tauri and Node adapters. */
export type FileSystemPort = {
  read(path: string): Promise<FileDoc>;
  list(path: string): Promise<DirEntry[]>;
  save(path: string, content: string, expectedMtimeMs: number | null): Promise<SaveOutcome>;
  archive(path: string, workspace: string): Promise<string>;
};
