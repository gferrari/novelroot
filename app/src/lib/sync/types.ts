export type RemoteFile = {
  path: string;
  size: number;
  mtimeMs: number | null;
};

export type RemoteStore = {
  readonly kind: "ftp" | "webdav" | "drive";
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<RemoteFile>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<RemoteFile | null>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  list(path: string): Promise<RemoteFile[]>;
};

export type LocalFile = {
  path: string;
  sha256: string;
  size: number;
  mtimeMs: number;
};

/**
 * A file the user archived on this device. The active path is gone, but the
 * archive copy proves the removal was intentional (not a missing file that
 * should be restored from the remote).
 */
export type LocalArchive = {
  /** Original workspace-relative path before archiving. */
  path: string;
  /** When the archive copy was created; compared against the last sync time. */
  archivedAtMs: number;
};

export type LocalStore = {
  scan(): Promise<LocalFile[]>;
  /** Intentional local archives, used to propagate scene/script deletions. */
  archives?(): Promise<LocalArchive[]>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  /** Writes a conflict copy outside the syncable tree and returns its relative path. */
  writeConflict(path: string, data: Uint8Array, label: string): Promise<string>;
};

export type ManifestFile = {
  sha256: string;
  size: number;
  mtimeMs: number | null;
  rev: number;
  updatedAt: string;
  updatedBy: string;
};

export type Tombstone = {
  deletedAt: string;
  deletedBy: string;
  lastSha256: string;
  rev: number;
};

export type SyncManifest = {
  schema: "novelroot.sync/1";
  workspaceId: string;
  workspaceName: string;
  rev: number;
  previous: string | null;
  updatedAt: string;
  updatedBy: string;
  files: Record<string, ManifestFile>;
  tombstones: Record<string, Tombstone>;
};

export type SyncBaseEntry = {
  sha256: string;
  rev: number;
  syncedAt: string;
};

export type SyncState = {
  schema: "novelroot.sync.state/1";
  workspaceId: string;
  deviceId: string;
  remote: { kind: string; host: string; root: string };
  lastSyncAt: string | null;
  lastManifestRev: number;
  lastManifestSha256: string | null;
  base: Record<string, SyncBaseEntry>;
};

export type SyncAction =
  | "none"
  | "upload"
  | "download"
  | "conflict"
  | "deleteLocal"
  | "deleteRemote"
  | "converged";

export type PlanItem = {
  path: string;
  action: SyncAction;
  local: string | null;
  remote: string | null;
  base: string | null;
};

export type SyncOperation = {
  path: string;
  action: Exclude<SyncAction, "none" | "converged">;
  detail?: string;
};

export type SyncReport = {
  ok: boolean;
  dryRun: boolean;
  manifestRev: number;
  operations: SyncOperation[];
  conflicts: string[];
  errors: string[];
  startedAt: string;
  finishedAt: string;
};
