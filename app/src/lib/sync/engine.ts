import { sha256Hex } from "./hash.ts";
import { MANIFEST_PATH, SYNC_META_DIR, isSyncablePath, normalizeRelativePath, sortPaths } from "./paths.ts";
import { planActions, decide, type PlanItem } from "./planner.ts";
import {
  ManifestError,
  createEmptyManifest,
  manifestFile,
  manifestSha256,
  parseManifest,
  serializeManifest,
} from "./manifest.ts";
import type {
  LocalArchive,
  LocalFile,
  LocalStore,
  RemoteFile,
  RemoteStore,
  SyncManifest,
  SyncReport,
  SyncState,
} from "./types.ts";

export type SyncProgress =
  | { phase: "scan"; message: string }
  | {
      phase: "download" | "upload" | "delete" | "conflict";
      path: string;
      /** Files already started, and the size of the whole plan. */
      done?: number;
      total?: number;
    }
  | { phase: "manifest"; message: string };

export type SyncOptions = {
  local: LocalStore;
  remote: RemoteStore;
  state: SyncState;
  manifest: SyncManifest | null;
  workspaceName: string;
  deviceId: string;
  /** Compares remote SIZE against the manifest before planning. */
  verifyRemoteSizes?: boolean;
  dryRun?: boolean;
  now?: () => Date;
  onProgress?: (progress: SyncProgress) => void;
};

export type SyncResult = {
  report: SyncReport;
  state: SyncState;
  manifest: SyncManifest;
};

function isMetaPath(path: string): boolean {
  const normalized = normalizeRelativePath(path);
  return normalized === SYNC_META_DIR || normalized.startsWith(`${SYNC_META_DIR}/`);
}

async function collectRemoteIndex(remote: RemoteStore): Promise<Map<string, RemoteFile>> {
  const found = new Map<string, RemoteFile>();
  const queue = [""];
  while (queue.length > 0) {
    const directory = queue.shift()!;
    let entries: RemoteFile[];
    try {
      entries = await remote.list(directory);
    } catch {
      if (directory === "") throw new Error("No se pudo listar la carpeta remota.");
      continue;
    }
    for (const entry of entries) {
      if (isMetaPath(entry.path)) continue;
      if (entry.path.endsWith("/")) {
        queue.push(entry.path.replace(/\/+$/, ""));
      } else if (isSyncablePath(entry.path)) {
        found.set(normalizeRelativePath(entry.path), entry);
      }
    }
  }
  return found;
}

async function reconstructManifest(options: SyncOptions): Promise<SyncManifest> {
  const manifest = createEmptyManifest(options.state.workspaceId, options.workspaceName);
  const remoteIndex = await collectRemoteIndex(options.remote);
  for (const [path, entry] of remoteIndex) {
    const data = await options.remote.read(path);
    const sha = await sha256Hex(data);
    manifest.files[path] = manifestFile(sha, data.length, entry.mtimeMs, options.deviceId);
  }
  return manifest;
}

async function readManifest(
  options: SyncOptions,
  report: SyncReport,
): Promise<{ manifest: SyncManifest; missing: boolean }> {
  const remoteEntry = await options.remote.stat(MANIFEST_PATH);
  if (!remoteEntry) {
    report.operations.push({
      path: MANIFEST_PATH,
      action: "upload",
      detail: "bootstrap: se reconstruye el índice remoto",
    });
    return { manifest: await reconstructManifest(options), missing: true };
  }
  const raw = new TextDecoder().decode(await options.remote.read(MANIFEST_PATH));
  const manifest = parseManifest(raw);
  if (manifest.workspaceId !== options.state.workspaceId) {
    throw new ManifestError(
      "La carpeta remota pertenece a otro proyecto. Revisá el workspaceId.",
    );
  }
  return { manifest, missing: false };
}

/** Returns true when the manifest was corrected and must be republished. */
async function refreshManifestWithRemoteSizes(
  options: SyncOptions,
  manifest: SyncManifest,
): Promise<boolean> {
  // One recursive listing beats a SIZE round trip per manifest entry.
  const remoteIndex = await collectRemoteIndex(options.remote);
  const total = Object.keys(manifest.files).length;
  let missing = 0;
  let corrected = false;
  for (const [path, entry] of Object.entries(manifest.files)) {
    const stat = remoteIndex.get(path);
    if (!stat) {
      missing += 1;
      corrected = true;
      delete manifest.files[path];
      continue;
    }
    const mtimeChanged =
      entry.mtimeMs !== null && stat.mtimeMs !== null && stat.mtimeMs !== entry.mtimeMs;
    if (stat.size === entry.size && !mtimeChanged) continue;
    const data = await options.remote.read(path);
    const sha = await sha256Hex(data);
    manifest.files[path] = {
      ...entry,
      sha256: sha,
      size: data.length,
      mtimeMs: stat.mtimeMs,
    };
    corrected = true;
  }
  // If most of the indexed remote files suddenly "disappear", it is far more
  // likely a broken listing/stat than a real deletion. Abort instead of
  // re-uploading local copies over remote edits.
  if (total >= 5 && missing >= 5 && missing * 4 >= total) {
    throw new Error(
      `El servidor no respondió por ${missing} de ${total} archivos. Se detiene la sincronización para no sobrescribir el remoto.`,
    );
  }
  // A file created outside the manifest is invisible until the next bootstrap.
  // Normal mode only reconciles known paths; that is deliberate (no listing).
  return corrected;
}

function updateBase(
  state: SyncState,
  path: string,
  sha256: string | null,
  rev: number,
  now: Date,
): void {
  if (sha256 === null) delete state.base[path];
  else state.base[path] = { sha256, rev, syncedAt: now.toISOString() };
}

/**
 * Local archive copies that prove an active file was intentionally archived
 * after its last sync. Older archive copies are ignored so a later scene with
 * the same path can still be restored from the remote.
 */
export function archivedPathsForSync(
  archives: readonly LocalArchive[],
  localPaths: ReadonlySet<string>,
  base: SyncState["base"],
): Set<string> {
  const latest = new Map<string, number>();
  for (const archive of archives) {
    const path = normalizeRelativePath(archive.path);
    if (localPaths.has(path)) continue;
    const previous = latest.get(path);
    if (previous === undefined || archive.archivedAtMs > previous) {
      latest.set(path, archive.archivedAtMs);
    }
  }
  const archived = new Set<string>();
  for (const [path, archivedAtMs] of latest) {
    const entry = base[path];
    if (!entry) continue;
    const syncedAtMs = Date.parse(entry.syncedAt);
    if (Number.isFinite(syncedAtMs) && archivedAtMs >= syncedAtMs) archived.add(path);
  }
  return archived;
}

function conflictName(path: string, label: string, now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .replace("Z", "");
  return `${path}.${label}.${stamp}`;
}

/** Independent per-file transfers overlap up to this many at a time. */
const TRANSFER_CONCURRENCY = 4;

/** Runs independent per-file work with a small fixed concurrency. */
async function runPool<T>(
  items: readonly T[],
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(TRANSFER_CONCURRENCY, items.length) },
    async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        await worker(items[index]);
      }
    },
  );
  await Promise.all(runners);
}

export async function syncProject(options: SyncOptions): Promise<SyncResult> {
  const now = options.now ?? (() => new Date());
  const started = now();
  const report: SyncReport = {
    ok: true,
    dryRun: options.dryRun === true,
    manifestRev: 0,
    operations: [],
    conflicts: [],
    errors: [],
    startedAt: started.toISOString(),
    finishedAt: started.toISOString(),
  };

  options.onProgress?.({ phase: "scan", message: "Leyendo el proyecto local" });
  const localFiles = (await options.local.scan()).filter((file) => isSyncablePath(file.path));
  const localIndex = new Map(localFiles.map((file) => [normalizeRelativePath(file.path), file]));

  const loadedManifest = options.manifest
    ? { manifest: options.manifest, missing: false }
    : await readManifest(options, report);
  let manifest = loadedManifest.manifest;
  const state: SyncState = {
    ...options.state,
    base: { ...options.state.base },
    remote: { ...options.state.remote },
  };
  if (localFiles.length === 0 && Object.keys(state.base).length > 0) {
    throw new Error(
      "No se encontraron archivos locales del proyecto. Se detiene la sincronización para no borrar el remoto.",
    );
  }
  if (loadedManifest.missing && Object.keys(state.base).length > 0) {
    // The remote index is gone. Never interpret a missing manifest as "all
    // remote files were deleted": forget the base and converge safely,
    // uploading local files and preserving anything that still exists.
    state.base = {};
    report.operations.push({
      path: MANIFEST_PATH,
      action: "conflict",
      detail: "manifiesto perdido: se reconstruye sin borrar archivos locales",
    });
  }
  report.manifestRev = manifest.rev;
  let manifestDirty = false;
  // A reconstructed manifest already comes from the real remote listing.
  if (!loadedManifest.missing && options.verifyRemoteSizes !== false) {
    options.onProgress?.({ phase: "scan", message: "Revisando el estado remoto" });
    manifestDirty = await refreshManifestWithRemoteSizes(options, manifest);
  }

  const remoteIndex = new Map(
    Object.entries(manifest.files).map(([path, file]) => [path, file.sha256]),
  );
  const baseIndex = new Map(Object.entries(state.base).map(([path, file]) => [path, file.sha256]));

  const localHashes = new Map<string, string>();
  for (const [path, file] of localIndex) localHashes.set(path, file.sha256);

  const tombstoneIndex = new Map(
    Object.entries(manifest.tombstones).map(([path, entry]) => [path, entry.lastSha256]),
  );
  const archivedLocally = archivedPathsForSync(
    options.local.archives ? await options.local.archives() : [],
    new Set(localIndex.keys()),
    state.base,
  );
  const plan = planActions(
    localHashes,
    remoteIndex,
    baseIndex,
    tombstoneIndex,
    archivedLocally,
  ).filter((item) => item.action !== "none");
  const downloads = plan.filter((item) => item.action === "download");
  const uploads = plan.filter((item) => item.action === "upload");
  const conflicts = plan.filter((item) => item.action === "conflict");
  const deletesLocal = plan.filter((item) => item.action === "deleteLocal");
  const deletesRemote = plan.filter((item) => item.action === "deleteRemote");
  const converged = plan.filter((item) => item.action === "converged");

  // Count the files as they start, so the dialog can show "N of M".
  const totalActions = plan.length;
  let doneActions = 0;
  const progress = (event: SyncProgress) => {
    if (!options.onProgress) return;
    if ("path" in event) {
      doneActions += 1;
      options.onProgress({ ...event, done: doneActions, total: totalActions });
    } else {
      options.onProgress(event);
    }
  };

  const nextManifest: SyncManifest = {
    ...manifest,
    files: { ...manifest.files },
    tombstones: { ...manifest.tombstones },
  };
  let remoteMutated = false;

  const fail = (item: PlanItem, error: unknown) => {
    report.ok = false;
    report.errors.push(`${item.path}: ${error instanceof Error ? error.message : String(error)}`);
  };

  const readRemoteFile = async (item: PlanItem) => {
    const entry = nextManifest.files[item.path];
    if (!entry) throw new Error("El manifiesto no tiene el archivo remoto.");
    const data = await options.remote.read(item.path);
    const actual = await sha256Hex(data);
    if (actual !== entry.sha256) {
      throw new Error("El archivo remoto cambió mientras se descargaba.");
    }
    return { data, actual, entry };
  };

  const applyDownload = async (item: PlanItem) => {
    progress({ phase: "download", path: item.path });
    const { data, actual, entry } = await readRemoteFile(item);
    if (options.dryRun !== true) {
      await options.local.write(item.path, data);
      updateBase(state, item.path, actual, entry.rev, now());
    }
    report.operations.push({ path: item.path, action: "download" });
  };

  const applyConflict = async (item: PlanItem) => {
    progress({ phase: "conflict", path: item.path });
    const { data, actual, entry } = await readRemoteFile(item);
    if (options.dryRun !== true) {
      const path = await options.local.writeConflict(
        conflictName(item.path, "remote", now()),
        data,
        "remote",
      );
      report.conflicts.push(path);
      // Never overwrite local work on a conflict. Preserve the remote copy in
      // .novelroot/conflicts and record its hash as the base so the next sync
      // uploads the local version instead of treating it as unknown forever.
      updateBase(state, item.path, actual, entry.rev, now());
    }
    report.operations.push({
      path: item.path,
      action: "conflict",
      detail: "se conservó la copia remota; el archivo local quedó intacto",
    });
  };

  const applyUpload = async (item: PlanItem) => {
    progress({ phase: "upload", path: item.path });
    const local = localIndex.get(item.path);
    if (!local) throw new Error("El archivo local desapareció.");
    const data = await options.local.read(item.path);
    const actual = await sha256Hex(data);
    if (actual !== local.sha256) throw new Error("El archivo local cambió mientras se subía.");
    if (options.dryRun !== true) {
      const written = await options.remote.write(item.path, data);
      if (written.size !== data.length) throw new Error("La verificación de tamaño remoto falló.");
      delete nextManifest.tombstones[item.path];
      const rev = (nextManifest.files[item.path]?.rev ?? 0) + 1;
      nextManifest.files[item.path] = manifestFile(
        actual,
        data.length,
        written.mtimeMs,
        options.deviceId,
        now(),
        rev,
      );
      updateBase(state, item.path, actual, rev, now());
      remoteMutated = true;
    }
    report.operations.push({ path: item.path, action: "upload" });
  };

  await runPool(downloads, async (item) => {
    try {
      await applyDownload(item);
    } catch (error) {
      fail(item, error);
    }
  });
  await runPool(conflicts, async (item) => {
    try {
      await applyConflict(item);
    } catch (error) {
      fail(item, error);
    }
  });
  await runPool(uploads, async (item) => {
    try {
      await applyUpload(item);
    } catch (error) {
      fail(item, error);
    }
  });
  await runPool(deletesLocal, async (item) => {
    try {
      progress({ phase: "delete", path: item.path });
      if (options.dryRun !== true) {
        await options.local.remove(item.path);
        updateBase(state, item.path, null, 0, now());
      }
      report.operations.push({ path: item.path, action: "deleteLocal" });
    } catch (error) {
      fail(item, error);
    }
  });
  await runPool(deletesRemote, async (item) => {
    try {
      progress({ phase: "delete", path: item.path });
      if (options.dryRun !== true) {
        const previous = nextManifest.files[item.path];
        await options.remote.remove(item.path);
        delete nextManifest.files[item.path];
        nextManifest.tombstones[item.path] = {
          deletedAt: now().toISOString(),
          deletedBy: options.deviceId,
          lastSha256: previous?.sha256 ?? item.base ?? "",
          rev: (previous?.rev ?? 0) + 1,
        };
        updateBase(state, item.path, null, 0, now());
        remoteMutated = true;
      }
      report.operations.push({ path: item.path, action: "deleteRemote" });
    } catch (error) {
      fail(item, error);
    }
  });
  for (const item of converged) {
    if (options.dryRun !== true) {
      updateBase(state, item.path, item.local, nextManifest.files[item.path]?.rev ?? 0, now());
    }
  }

  // Parallel transfers finish out of order: keep the report deterministic.
  report.operations.sort((left, right) => left.path.localeCompare(right.path, "en"));
  let manifestWriteOk = true;

  if (options.dryRun !== true) {
    const nameChanged = nextManifest.workspaceName !== options.workspaceName;
    // Publish the index whenever a remote mutation or manifest correction
    // happened — even if some item failed. Successful operations must be
    // indexed now, or the next sync will misread those remote files.
    const shouldPublishManifest =
      remoteMutated || manifestDirty || manifest.rev === 0 || nameChanged;
    if (shouldPublishManifest) {
      const previous = await manifestSha256(manifest);
      const candidate: SyncManifest = {
        ...nextManifest,
        rev: manifest.rev + 1,
        previous,
        updatedAt: now().toISOString(),
        updatedBy: options.deviceId,
        workspaceName: options.workspaceName,
      };
      options.onProgress?.({ phase: "manifest", message: "Publicando el manifiesto" });
      try {
        // Compare-and-swap: never overwrite a manifest that another device
        // published while this sync was running.
        const latestEntry = await options.remote.stat(MANIFEST_PATH);
        if (latestEntry && manifest.rev !== 0) {
          const latest = parseManifest(
            new TextDecoder().decode(await options.remote.read(MANIFEST_PATH)),
          );
          if (latest.rev !== manifest.rev) {
            throw new Error(
              `el manifiesto cambió en el servidor (rev ${latest.rev}, se esperaba ${manifest.rev})`,
            );
          }
        }
        await options.remote.write(
          MANIFEST_PATH,
          new TextEncoder().encode(serializeManifest(candidate)),
        );
        nextManifest.rev = candidate.rev;
        nextManifest.previous = candidate.previous;
        nextManifest.updatedAt = candidate.updatedAt;
        nextManifest.updatedBy = candidate.updatedBy;
        nextManifest.workspaceName = candidate.workspaceName;
      } catch (error) {
        report.ok = false;
        report.errors.push(`manifest: ${error instanceof Error ? error.message : String(error)}`);
        manifestWriteOk = false;
      }
    }
    if (manifestWriteOk) {
      state.lastManifestRev = nextManifest.rev;
      state.lastManifestSha256 = await manifestSha256(nextManifest);
      state.workspaceId = nextManifest.workspaceId;
    }
    // A failed sync may still have applied some operations; service saves the
    // partial base state but only a fully successful sync updates lastSyncAt.
    if (report.ok) state.lastSyncAt = now().toISOString();
  }

  report.manifestRev = nextManifest.rev;
  report.finishedAt = now().toISOString();
  return { report, state, manifest: nextManifest };
}

/** Utility used by the UI to show pending work without touching the network. */
export function planFromIndexes(
  local: ReadonlyMap<string, string>,
  manifest: SyncManifest,
  state: SyncState,
  archivedLocally: ReadonlySet<string> = new Set(),
): PlanItem[] {
  return planActions(
    local,
    new Map(Object.entries(manifest.files).map(([path, file]) => [path, file.sha256])),
    new Map(Object.entries(state.base).map(([path, file]) => [path, file.sha256])),
    new Map(Object.entries(manifest.tombstones).map(([path, entry]) => [path, entry.lastSha256])),
    archivedLocally,
  ).filter((item) => item.action !== "none");
}

export { decide };
export type { LocalFile, PlanItem, RemoteFile, SyncManifest, SyncState };
export { sortPaths };


