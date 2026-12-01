import { createState, parseState, serializeState } from "./state";
import { MANIFEST_PATH, LOCAL_SYNC_DIR } from "./paths";
import { parseManifest } from "./manifest";
import { syncProject, type SyncProgress } from "./engine";
import type { SyncManifest, SyncReport, SyncState } from "./types";
import { desktopLocalStore, readWorkspaceText, writeWorkspaceText } from "./desktopStore";
import {
  DesktopFtpStore,
  ftpClose,
  ftpOpen,
  loadSyncConfig,
  saveSyncConfig,
  type SyncConfigFile,
} from "./ftpStore";

const DEVICE_KEY = "novelroot.sync.deviceId";

export function desktopDeviceId(): string {
  let value = localStorage.getItem(DEVICE_KEY);
  if (!value) {
    value = `desktop-${crypto.randomUUID().slice(0, 8)}`;
    localStorage.setItem(DEVICE_KEY, value);
  }
  return value;
}

async function workspaceName(workspace: string): Promise<string> {
  const raw = await readWorkspaceText(workspace, "novelroot.json");
  if (!raw) return workspace.split(/[\\/]/).pop() ?? "NovelRoot";
  try {
    const value = JSON.parse(raw) as { name?: unknown };
    return typeof value.name === "string" ? value.name : "NovelRoot";
  } catch {
    return "NovelRoot";
  }
}

async function loadState(workspace: string, config: SyncConfigFile, workspaceId: string): Promise<SyncState> {
  const fallback = createState(workspaceId, desktopDeviceId(), {
    kind: config.remote.kind,
    host: config.remote.host,
    root: config.remote.root,
  });
  const raw = await readWorkspaceText(workspace, `${LOCAL_SYNC_DIR}/state.json`);
  return parseState(raw, fallback);
}

export type DesktopSyncResult = {
  report: SyncReport;
  config: SyncConfigFile;
  state: SyncState;
  manifest: SyncManifest;
};

export async function runDesktopSync(
  workspace: string,
  onProgress?: (progress: SyncProgress) => void,
  dryRun = false,
): Promise<DesktopSyncResult> {
  let config = await loadSyncConfig(workspace);
  if (!config.remote.host.trim()) throw new Error("Configurá el servidor FTP.");
  if (!config.remote.root.trim()) throw new Error("Configurá la carpeta remota.");
  if (!config.remote.secretRef.trim()) throw new Error("Falta la referencia de contraseña.");

  await ftpOpen(config.remote);
  try {
    const store = new DesktopFtpStore(config.remote);
    const remoteEntry = await store.stat(MANIFEST_PATH);
    const remoteManifest = remoteEntry
      ? parseManifest(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
      : null;

    const workspaceId = remoteManifest?.workspaceId || config.workspaceId;
    const state = await loadState(workspace, config, workspaceId);
    if (
      remoteManifest &&
      Object.keys(state.base).length > 0 &&
      state.workspaceId !== remoteManifest.workspaceId
    ) {
      throw new Error("La carpeta remota pertenece a otro proyecto (workspaceId distinto).");
    }
    state.workspaceId = workspaceId;

    const result = await syncProject({
      local: desktopLocalStore(workspace),
      remote: store,
      state,
      manifest: remoteManifest,
      workspaceName: await workspaceName(workspace),
      deviceId: desktopDeviceId(),
      verifyRemoteSizes: true,
      dryRun,
      onProgress,
    });

    let nextConfig = config;
    if (result.report.ok) {
      await writeWorkspaceText(workspace, `${LOCAL_SYNC_DIR}/state.json`, serializeState(result.state));
      config = {
        ...config,
        workspaceId: result.manifest.workspaceId,
        remote: {
          ...config.remote,
          secretRef: config.remote.secretRef || `sync:${result.manifest.workspaceId}`,
        },
        lastSyncAt: result.report.finishedAt,
      };
      nextConfig = await saveSyncConfig(workspace, config);
    }

    return {
      report: result.report,
      config: nextConfig,
      state: result.state,
      manifest: result.manifest,
    };
  } finally {
    await ftpClose().catch(() => undefined);
  }
}

export async function probeDesktopSync(
  config: SyncConfigFile,
): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const { ftpProbe } = await import("./ftpStore");
  return ftpProbe(config.remote);
}
