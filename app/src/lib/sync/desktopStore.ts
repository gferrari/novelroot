import type { LocalArchive, LocalFile, LocalStore } from "./types";
import { isBinaryPath, isResolvedNote, isSyncablePath, normalizeRelativePath } from "./paths";
import { base64ToBytes, bytesToBase64, sha256Hex, utf8Encode, utf8Decode } from "./hash";
import {
  archiveFile,
  listDir,
  readBinary,
  readText,
  saveBinary,
  saveText,
  writeNewBinary,
  writeNewText,
} from "../tauri";

function joinWorkspace(workspace: string, relative: string): string {
  const separator = workspace.includes("\\") ? "\\" : "/";
  return `${workspace.replace(/[\\/]+$/, "")}${separator}${relative.replace(/\//g, separator)}`;
}

function relativeFrom(workspace: string, path: string): string | null {
  const normalizedWorkspace = workspace.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedPath = path.replace(/\\/g, "/");
  if (!normalizedPath.startsWith(`${normalizedWorkspace}/`)) return null;
  return normalizedPath.slice(normalizedWorkspace.length + 1);
}

async function walk(workspace: string, directory: string): Promise<string[]> {
  const entries = await listDir(directory);
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDir) {
      const relative = relativeFrom(workspace, entry.path);
      if (!relative) continue;
      const first = relative.split("/")[0]?.toLowerCase();
      const lower = relative.toLowerCase();
      if (
        first === ".novelroot" ||
        first === ".novelmark" ||
        first === "source" ||
        first === "_archivo" ||
        first === "node_modules" ||
        first === ".git"
      ) {
        continue;
      }
      // Only cast portraits from Media travel to the phone.
      if (first === "media" && lower !== "media" && !lower.startsWith("media/characters")) {
        continue;
      }
      files.push(...(await walk(workspace, entry.path)));
    } else {
      files.push(entry.path);
    }
  }
  return files;
}

async function walkFiles(directory: string): Promise<string[]> {
  const entries = await listDir(directory);
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDir) {
      files.push(...(await walkFiles(entry.path)));
    } else {
      files.push(entry.path);
    }
  }
  return files;
}

async function fileMtime(path: string): Promise<number | null> {
  try {
    return (await readText(path)).mtimeMs;
  } catch {
    return null;
  }
}

export function desktopLocalStore(workspace: string): LocalStore {
  return {
    async scan(): Promise<LocalFile[]> {
      const files = (await walk(workspace, workspace))
        .map((path) => relativeFrom(workspace, path))
        .filter((path): path is string => path !== null && isSyncablePath(path));
      const out: LocalFile[] = [];
      for (const relative of files) {
        const absolute = joinWorkspace(workspace, relative);
        try {
          if (isBinaryPath(relative)) {
            const doc = await readBinary(absolute);
            const data = base64ToBytes(doc.dataBase64);
            out.push({
              path: normalizeRelativePath(relative),
              sha256: await sha256Hex(data),
              size: data.length,
              mtimeMs: doc.mtimeMs,
            });
            continue;
          }
          const doc = await readText(absolute);
          if (isResolvedNote(relative, doc.content)) continue;
          const data = utf8Encode(doc.content);
          out.push({
            path: normalizeRelativePath(relative),
            sha256: await sha256Hex(data),
            size: data.length,
            mtimeMs: doc.mtimeMs,
          });
        } catch {
          // A file deleted between listing and reading is simply absent.
        }
      }
      return out;
    },

    async archives(): Promise<LocalArchive[]> {
      const archiveRoot = joinWorkspace(workspace, "_archivo");
      let stamps;
      try {
        stamps = await listDir(archiveRoot);
      } catch {
        return [];
      }
      const out: LocalArchive[] = [];
      for (const stamp of stamps) {
        if (!stamp.isDir) continue;
        for (const absolute of await walkFiles(stamp.path)) {
          const relative = relativeFrom(stamp.path, absolute);
          if (!relative || !isSyncablePath(relative)) continue;
          out.push({
            path: normalizeRelativePath(relative),
            archivedAtMs: stamp.mtimeMs,
          });
        }
      }
      return out;
    },

    async read(path: string): Promise<Uint8Array> {
      const absolute = joinWorkspace(workspace, path);
      if (isBinaryPath(path)) return base64ToBytes((await readBinary(absolute)).dataBase64);
      return utf8Encode((await readText(absolute)).content);
    },

    async write(path: string, data: Uint8Array): Promise<void> {
      const absolute = joinWorkspace(workspace, path);
      if (isBinaryPath(path)) {
        const base64 = bytesToBase64(data);
        const current = await readBinary(absolute)
          .then((doc) => doc.mtimeMs)
          .catch(() => null);
        if (current === null) {
          await writeNewBinary(absolute, base64);
          return;
        }
        const outcome = await saveBinary(absolute, base64, current);
        if (outcome.kind === "conflict") {
          throw new Error("El archivo local cambió durante la sincronización.");
        }
        return;
      }
      const current = await fileMtime(absolute);
      const content = utf8Decode(data);
      if (current === null) {
        await writeNewText(absolute, content);
        return;
      }
      const outcome = await saveText(absolute, content, current);
      if (outcome.kind === "conflict") {
        throw new Error("El archivo local cambió durante la sincronización.");
      }
    },

    async remove(path: string): Promise<void> {
      await archiveFile(joinWorkspace(workspace, path), workspace);
    },

    async writeConflict(path: string, data: Uint8Array): Promise<string> {
      const normalized = normalizeRelativePath(path);
      const relative = `.novelroot/conflicts/${normalized}`;
      if (isBinaryPath(normalized)) {
        await writeNewBinary(joinWorkspace(workspace, relative), bytesToBase64(data));
      } else {
        await writeNewText(joinWorkspace(workspace, relative), utf8Decode(data));
      }
      return relative;
    },
  };
}

export async function writeWorkspaceText(workspace: string, relative: string, content: string): Promise<void> {
  const absolute = joinWorkspace(workspace, relative);
  const current = await fileMtime(absolute);
  if (current === null) {
    await writeNewText(absolute, content);
    return;
  }
  const outcome = await saveText(absolute, content, current);
  if (outcome.kind === "conflict") {
    throw new Error("El archivo cambió mientras se guardaba.");
  }
}

export async function readWorkspaceText(workspace: string, relative: string): Promise<string | null> {
  try {
    return (await readText(joinWorkspace(workspace, relative))).content;
  } catch {
    return null;
  }
}

