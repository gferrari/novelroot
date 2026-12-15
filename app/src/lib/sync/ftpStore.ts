import { invokeCommand } from "../tauriInvoke";
import type { RemoteFile, RemoteStore } from "./types";
import { base64ToBytes, bytesToBase64 } from "./hash";

export type FtpRemoteConfig = {
  kind: string;
  host: string;
  port: number;
  user: string;
  root: string;
  secure: "none" | "explicit" | "implicit";
  secretRef: string;
  /** Plain-text password kept in the project when the OS keychain fails. */
  password?: string;
  timeoutMs: number;
};

export type SyncConfigFile = {
  v: number;
  workspaceId: string;
  enabled: boolean;
  remote: FtpRemoteConfig;
  lastSyncAt: string | null;
  /** Optional ffmpeg path for compressing voice audio before sync. */
  converterPath?: string;
};

export type RemoteEntry = {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  mtimeMs: number | null;
};

export type ProbeCheck = { name: string; ok: boolean; detail: string };

export async function loadSyncConfig(workspace: string): Promise<SyncConfigFile> {
  return invokeCommand<SyncConfigFile>("sync_config_load", { workspace });
}

export async function saveSyncConfig(
  workspace: string,
  config: SyncConfigFile,
): Promise<SyncConfigFile> {
  return invokeCommand<SyncConfigFile>("sync_config_save", { workspace, config });
}

export async function secretSet(key: string, value: string): Promise<void> {
  await invokeCommand<void>("sync_secret_set", { key, value });
}

export async function secretHas(key: string, host?: string): Promise<boolean> {
  return invokeCommand<boolean>("sync_secret_has", { key, host: host ?? null });
}

export async function secretDelete(key: string): Promise<void> {
  await invokeCommand<void>("sync_secret_delete", { key });
}

export async function secretImportNetrc(key: string, host: string): Promise<boolean> {
  return invokeCommand<boolean>("sync_secret_import_netrc", { key, host });
}

export async function ftpOpen(config: FtpRemoteConfig): Promise<void> {
  await invokeCommand<void>("sync_ftp_open", { config });
}

export async function ftpClose(): Promise<void> {
  await invokeCommand<void>("sync_ftp_close");
}

export async function ftpProbe(config: FtpRemoteConfig): Promise<ProbeCheck[]> {
  return invokeCommand<ProbeCheck[]>("sync_ftp_probe", { config });
}

function toRemote(entry: RemoteEntry): RemoteFile {
  return { path: entry.path, size: entry.size, mtimeMs: entry.mtimeMs };
}

export class DesktopFtpStore implements RemoteStore {
  readonly kind = "ftp" as const;
  constructor(private readonly config: FtpRemoteConfig) {}

  async read(path: string): Promise<Uint8Array> {
    const base64 = await invokeCommand<string>("sync_ftp_read", { config: this.config, path });
    return base64ToBytes(base64);
  }

  async write(path: string, data: Uint8Array): Promise<RemoteFile> {
    const entry = await invokeCommand<RemoteEntry>("sync_ftp_write", {
      config: this.config,
      path,
      base64: bytesToBase64(data),
    });
    return toRemote(entry);
  }

  async remove(path: string): Promise<void> {
    await invokeCommand<void>("sync_ftp_remove", { config: this.config, path });
  }

  async stat(path: string): Promise<RemoteFile | null> {
    const entry = await invokeCommand<RemoteEntry | null>("sync_ftp_stat", {
      config: this.config,
      path,
    });
    return entry ? toRemote(entry) : null;
  }

  async mkdir(path: string): Promise<void> {
    await invokeCommand<void>("sync_ftp_mkdir", { config: this.config, path });
  }

  async rename(from: string, to: string): Promise<void> {
    await invokeCommand<void>("sync_ftp_rename", { config: this.config, from, to });
  }

  async list(path: string): Promise<RemoteFile[]> {
    const entries = await invokeCommand<RemoteEntry[]>("sync_ftp_list", {
      config: this.config,
      path,
    });
    return entries.map((entry) =>
      entry.isDir
        ? { path: `${entry.path.replace(/\/+$/, "")}/`, size: 0, mtimeMs: entry.mtimeMs }
        : toRemote(entry),
    );
  }
}


