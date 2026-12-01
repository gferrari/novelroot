import { sha256Hex, utf8Encode } from "./hash.ts";
import type { ManifestFile, SyncManifest, Tombstone } from "./types.ts";

export const MANIFEST_SCHEMA = "novelroot.sync/1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class ManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestError";
  }
}

function parseFile(value: unknown): ManifestFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(value.sha256)) return null;
  if (typeof value.size !== "number" || !Number.isFinite(value.size)) return null;
  return {
    sha256: value.sha256.toLowerCase(),
    size: value.size,
    mtimeMs: typeof value.mtimeMs === "number" ? value.mtimeMs : null,
    rev: typeof value.rev === "number" ? value.rev : 0,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date(0).toISOString(),
    updatedBy: typeof value.updatedBy === "string" ? value.updatedBy : "unknown",
  };
}

function parseTombstone(value: unknown): Tombstone | null {
  if (!isRecord(value)) return null;
  if (typeof value.lastSha256 !== "string") return null;
  return {
    deletedAt: typeof value.deletedAt === "string" ? value.deletedAt : new Date(0).toISOString(),
    deletedBy: typeof value.deletedBy === "string" ? value.deletedBy : "unknown",
    lastSha256: value.lastSha256,
    rev: typeof value.rev === "number" ? value.rev : 0,
  };
}

export function parseManifest(raw: string): SyncManifest {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ManifestError("El manifiesto remoto no es JSON válido.");
  }
  if (!isRecord(value)) throw new ManifestError("El manifiesto remoto debe ser un objeto.");
  if (value.schema !== MANIFEST_SCHEMA) {
    throw new ManifestError(
      `Versión de manifiesto desconocida (${String(value.schema)}). Actualizá la app.`,
    );
  }
  if (typeof value.workspaceId !== "string" || !value.workspaceId) {
    throw new ManifestError("El manifiesto remoto no tiene workspaceId.");
  }
  return {
    schema: MANIFEST_SCHEMA,
    workspaceId: value.workspaceId,
    workspaceName: typeof value.workspaceName === "string" ? value.workspaceName : "",
    rev: typeof value.rev === "number" ? value.rev : 0,
    previous: typeof value.previous === "string" ? value.previous : null,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date(0).toISOString(),
    updatedBy: typeof value.updatedBy === "string" ? value.updatedBy : "unknown",
    files: isRecord(value.files)
      ? Object.fromEntries(
          Object.entries(value.files).flatMap(([path, entry]) => {
            const parsed = parseFile(entry);
            return parsed ? [[path, parsed]] : [];
          }),
        )
      : {},
    tombstones: isRecord(value.tombstones)
      ? Object.fromEntries(
          Object.entries(value.tombstones).flatMap(([path, entry]) => {
            const parsed = parseTombstone(entry);
            return parsed ? [[path, parsed]] : [];
          }),
        )
      : {},
  };
}

export function serializeManifest(manifest: SyncManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function createEmptyManifest(
  workspaceId: string,
  workspaceName: string,
): SyncManifest {
  return {
    schema: MANIFEST_SCHEMA,
    workspaceId,
    workspaceName,
    rev: 0,
    previous: null,
    updatedAt: new Date(0).toISOString(),
    updatedBy: "unknown",
    files: {},
    tombstones: {},
  };
}

export async function manifestSha256(manifest: SyncManifest): Promise<string> {
  return sha256Hex(utf8Encode(serializeManifest(manifest)));
}

export function manifestFile(
  sha256: string,
  size: number,
  mtimeMs: number | null,
  by: string,
  now = new Date(),
  rev = 1,
): ManifestFile {
  return {
    sha256,
    size,
    mtimeMs,
    rev,
    updatedAt: now.toISOString(),
    updatedBy: by,
  };
}
