import { createState, parseState, serializeState } from "./state";
import { MANIFEST_PATH, LOCAL_SYNC_DIR } from "./paths";
import { parseManifest } from "./manifest";
import { syncProject, type SyncProgress } from "./engine";
import type { SyncManifest, SyncReport, SyncState } from "./types";
import { desktopLocalStore, readWorkspaceText, writeWorkspaceText } from "./desktopStore";
import { ttsExportAudio } from "../tts";
import { loadWorkspaceName } from "../workspaceInfo";
import { projectNameFromPath } from "../projects";
import {
  DesktopFtpStore,
  ftpClose,
  ftpOpen,
  loadSyncConfig,
  saveSyncConfig,
  type FtpRemoteConfig,
  type SyncConfigFile,
} from "./ftpStore";
import { createProject } from "../tauri";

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
  return loadWorkspaceName(workspace);
}

/**
 * Legacy folders can be missing their root config after an interrupted sync.
 * In that case the folder basename is not the project name; use the copy that
 * lives on the remote instead of publishing "story" as the workspace name.
 */
async function resolvedWorkspaceName(
  workspace: string,
  store: DesktopFtpStore,
): Promise<string> {
  const local = await workspaceName(workspace);
  if (local !== projectNameFromPath(workspace)) return local;
  for (const path of ["novelroot.json", "novelmark.json"]) {
    try {
      if (!(await store.stat(path))) continue;
      const raw = new TextDecoder().decode(await store.read(path));
      const data = JSON.parse(raw) as { name?: unknown };
      if (typeof data.name === "string" && data.name.trim()) return data.name.trim();
    } catch {
      // Keep looking; the sync itself still works without a display name.
    }
  }
  return local;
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

let syncInFlight = false;

/** True while a sync (app button or MCP request) is running. */
export function isSyncInFlight(): boolean {
  return syncInFlight;
}

export async function runDesktopSync(
  workspace: string,
  onProgress?: (progress: SyncProgress) => void,
  dryRun = false,
): Promise<DesktopSyncResult> {
  if (syncInFlight) throw new Error("Ya hay una sincronización en curso.");
  syncInFlight = true;
  try {
  let config = await loadSyncConfig(workspace);
  if (!config.remote.host.trim()) throw new Error("Configurá el servidor FTP.");
  if (!config.remote.root.trim()) throw new Error("Configurá la carpeta remota.");
  if (!config.remote.secretRef.trim()) throw new Error("Falta la referencia de contraseña.");

  // Voice audio is generated as WAV; compress it to OGG before transferring
  // so the phone can download and play it. Skipped silently without a converter.
  if (!dryRun && config.converterPath?.trim()) {
    onProgress?.({ phase: "scan", message: "Comprimiendo el audio de voz" });
    const exported = await ttsExportAudio(workspace, config.converterPath.trim());
    if (exported.errors.length > 0 && exported.exported === 0) {
      throw new Error(`Audio de voz: ${exported.errors[0]}`);
    }
  }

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
      workspaceName: await resolvedWorkspaceName(workspace, store),
      deviceId: desktopDeviceId(),
      // Normal sync uses the manifest it just read (fast). A dry run still
      // lists the remote tree so "Simular" doubles as the full check.
      verifyRemoteSizes: dryRun,
      dryRun,
      onProgress,
    });

    let nextConfig = config;
    // A dry run must not touch the local state or the saved config.
    if (!dryRun) {
      // Persist the base for every operation that actually succeeded, even if
      // another item failed. Otherwise downloaded/uploaded files stay with no
      // base entry and become false conflicts after a local edit.
      await writeWorkspaceText(workspace, `${LOCAL_SYNC_DIR}/state.json`, serializeState(result.state));
      if (result.report.ok) {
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
  } finally {
    syncInFlight = false;
  }
}

export async function probeDesktopSync(
  config: SyncConfigFile,
): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const { ftpProbe } = await import("./ftpStore");
  return ftpProbe(config.remote);
}

export type RemoteManifestStatus = {
  exists: boolean;
  /** Files in the server manifest; null when there is no manifest to count. */
  fileCount: number | null;
  /** Project that owns the remote folder when it is not this workspace. */
  otherProject?: string | null;
};

/**
 * Asks the server for its manifest. The count only ever comes from that
 * manifest — never from the locally saved state — so a missing
 * `manifest.json` reports `{ exists: false, fileCount: null }` ("sin
 * sincronizar") instead of a stale total. Connecting also validates the
 * base folder: a missing absolute root fails here with the clear
 * missing-base message instead of opening the wrong directory.
 */
export async function checkRemoteManifest(workspace: string): Promise<RemoteManifestStatus> {
  const config = await loadSyncConfig(workspace);
  if (!config.remote.host.trim() || !config.remote.root.trim()) {
    return { exists: false, fileCount: null };
  }
  await ftpOpen(config.remote);
  try {
    const store = new DesktopFtpStore(config.remote);
    const entry = await store.stat(MANIFEST_PATH);
    if (!entry) return { exists: false, fileCount: null };
    const manifest = parseManifest(new TextDecoder().decode(await store.read(MANIFEST_PATH)));
    if (manifest.workspaceId !== config.workspaceId) {
      // Still a project, just not this one: tell the dialog which one it is
      // instead of pretending the folder is empty.
      return {
        exists: true,
        fileCount: Object.keys(manifest.files).length,
        otherProject: manifest.workspaceName || manifest.workspaceId,
      };
    }
    return { exists: true, fileCount: Object.keys(manifest.files).length };
  } finally {
    await ftpClose().catch(() => undefined);
  }
}

/** A NovelRoot project found on the FTP server. */
export type RemoteProject = {
  /** Folder relative to the FTP home, e.g. `_novelroot/awakewood`. */
  root: string;
  workspaceId: string;
  name: string;
  fileCount: number;
  updatedAt: string | null;
};

/**
 * Lists the NovelRoot projects under `_novelroot/` on the server. Only folders
 * with a sync manifest count: that manifest is what makes a project
 * downloadable.
 */
export async function listRemoteProjects(remote: FtpRemoteConfig): Promise<RemoteProject[]> {
  const home = { ...remote, root: "" };
  await ftpOpen(home);
  try {
    const store = new DesktopFtpStore(home);
    let entries;
    try {
      entries = await store.list("_novelroot");
    } catch {
      // The account has no projects yet.
      return [];
    }
    const projects: RemoteProject[] = [];
    for (const entry of entries) {
      if (!entry.path.endsWith("/")) continue;
      const root = entry.path.replace(/\/+$/, "");
      const manifestPath = `${root}/${MANIFEST_PATH}`;
      try {
        if (!(await store.stat(manifestPath))) continue;
        const manifest = parseManifest(new TextDecoder().decode(await store.read(manifestPath)));
        projects.push({
          root,
          workspaceId: manifest.workspaceId,
          name: manifest.workspaceName || root.split("/").pop() || root,
          fileCount: Object.keys(manifest.files).length,
          updatedAt: manifest.updatedAt || null,
        });
      } catch {
        // A folder without a readable manifest is not a project.
      }
    }
    return projects.sort((left, right) => left.name.localeCompare(right.name));
  } finally {
    await ftpClose().catch(() => undefined);
  }
}

export type RemoteDownloadResult = {
  workspace: string;
  report: SyncReport;
};

/**
 * Copies a project listed on the server into a new local folder and syncs it
 * once, so the first sync is a pure download. The seed files a new workspace
 * starts with are archived first and restored if the sync fails.
 */
export async function downloadRemoteProject(
  parentDir: string,
  project: RemoteProject,
  template: SyncConfigFile,
  onProgress?: (event: SyncProgress) => void,
): Promise<RemoteDownloadResult> {
  const folder = project.root.split("/").pop() || project.workspaceId;
  const workspace = await createProject(parentDir, folder);
  const config: SyncConfigFile = {
    ...template,
    workspaceId: project.workspaceId,
    remote: { ...template.remote, root: project.root },
    lastSyncAt: null,
  };
  await saveSyncConfig(workspace, config);
  // The seed files would conflict with the remote ones on the first sync.
  const seedFiles = ["novelroot.json", "documents/README.md"];
  const seeds = await Promise.all(seedFiles.map((path) => readWorkspaceText(workspace, path)));
  const local = desktopLocalStore(workspace);
  for (const path of seedFiles) await local.remove(path).catch(() => undefined);
  try {
    const result = await runDesktopSync(workspace, onProgress);
    return { workspace, report: result.report };
  } catch (reason) {
    for (const [index, path] of seedFiles.entries()) {
      const content = seeds[index];
      if (content !== null) await writeWorkspaceText(workspace, path, content).catch(() => undefined);
    }
    throw reason;
  }
}
