import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import {
  BACKUP_RETENTION_PER_FILE,
  LEGACY_WORKSPACE_BACKUP_ROOT,
  WORKSPACE_BACKUP_ROOT,
  workspaceBackupRelativePath,
  type DirEntry,
  type FileDoc,
  type FileSystemPort,
  type SaveOutcome,
} from "../../core/src/filesystem.ts";
import { parseWorkspaceRelativePath } from "../../core/src/paths.ts";
import {
  LEGACY_WORKSPACE_META_DIR,
  WORKSPACE_META_DIR,
  WORKSPACE_META_DIRS,
} from "../../core/src/workspacePaths.ts";
import { enqueueWrite } from "../../core/src/writeQueue.ts";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isExisting(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST";
}

function mtimeMs(value: number | bigint): number {
  return Math.trunc(Number(value));
}

async function contentHash(target: string): Promise<string> {
  const hash = createHash("sha256");
  const handle = await fs.open(target, "r");
  try {
    const buffer = Buffer.alloc(64 * 1024);
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

async function sameContent(left: string, right: string): Promise<boolean> {
  return (await contentHash(left)) === (await contentHash(right));
}

export class NodeWorkspaceFileSystem implements FileSystemPort {
  readonly root: string;

  private constructor(root: string) {
    this.root = root;
  }

  static async open(workspace: string): Promise<NodeWorkspaceFileSystem> {
    if (!workspace.trim()) throw new Error("NOVELROOT_WORKSPACE está vacío.");
    const root = await fs.realpath(path.resolve(workspace));
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) throw new Error("NOVELROOT_WORKSPACE debe ser una carpeta.");
    return new NodeWorkspaceFileSystem(root);
  }

  relative(absolutePath: string): string {
    this.assertInside(absolutePath);
    return path.relative(this.root, absolutePath).replace(/\\/g, "/");
  }

  /** Resolves user input and rejects traversal, external absolutes and escaping symlinks. */
  async resolve(relativePath: string): Promise<string> {
    const parsed = parseWorkspaceRelativePath(relativePath);
    const target = path.join(this.root, ...parsed.segments);
    this.assertInside(target);
    await this.assertNoSymlinkEscape(target);
    return target;
  }

  async metadata(absolutePath: string): Promise<{ mtimeMs: number; size: number }> {
    await this.verifyAbsolute(absolutePath);
    const stat = await fs.stat(absolutePath);
    return { mtimeMs: mtimeMs(stat.mtimeMs), size: stat.size };
  }

  async read(absolutePath: string): Promise<FileDoc> {
    await this.verifyAbsolute(absolutePath);
    const handle = await fs.open(absolutePath, "r");
    try {
      const content = await handle.readFile("utf8");
      const stat = await handle.stat();
      return {
        path: absolutePath,
        content,
        mtimeMs: mtimeMs(stat.mtimeMs),
        size: stat.size,
      };
    } finally {
      await handle.close();
    }
  }

  async list(absolutePath: string): Promise<DirEntry[]> {
    await this.verifyAbsolute(absolutePath);
    const entries = await fs.readdir(absolutePath, { withFileTypes: true });
    const output: DirEntry[] = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const name = entry.name;
      if (
        name.endsWith(".bak-auto")
        || name.includes(".tmp-")
        || WORKSPACE_META_DIRS.some((directory) => directory.toLowerCase() === name.toLowerCase())
      ) continue;
      const child = path.join(absolutePath, name);
      const stat = await fs.lstat(child);
      output.push({
        name,
        path: child,
        isDir: stat.isDirectory(),
        size: stat.size,
        mtimeMs: mtimeMs(stat.mtimeMs),
      });
    }
    return output.sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" }));
  }

  async create(
    absolutePath: string,
    content: string,
  ): Promise<{ kind: "created"; mtimeMs: number } | { kind: "exists" }> {
    return enqueueWrite(absolutePath, async () => {
      await this.verifyAbsolute(absolutePath);
      await this.assertMutable(absolutePath);
      if (await this.lstatIfExists(absolutePath)) return { kind: "exists" };
      const parent = path.dirname(absolutePath);
      await fs.mkdir(parent, { recursive: true });
      await this.verifyAbsolute(parent);
      const temporary = path.join(parent, `.${path.basename(absolutePath)}.tmp-${process.pid}-${randomUUID()}`);
      try {
        const handle = await fs.open(temporary, "wx");
        try {
          await handle.writeFile(content, "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        try {
          await fs.link(temporary, absolutePath);
        } catch (error) {
          if (isExisting(error)) return { kind: "exists" };
          throw error;
        }
      } finally {
        await fs.unlink(temporary).catch(() => undefined);
      }
      const stat = await fs.stat(absolutePath);
      return { kind: "created", mtimeMs: mtimeMs(stat.mtimeMs) };
    });
  }

  private async metaDirectory(create = false): Promise<string> {
    const current = path.join(this.root, WORKSPACE_META_DIR);
    const legacy = path.join(this.root, LEGACY_WORKSPACE_META_DIR);
    const currentStat = await this.lstatIfExists(current);
    const legacyStat = await this.lstatIfExists(legacy);
    const directory = legacyStat?.isDirectory() && !currentStat ? legacy : current;
    if (create) await fs.mkdir(directory, { recursive: true });
    await this.assertNoSymlinkEscape(directory);
    return directory;
  }

  private async createBackup(absolutePath: string): Promise<string> {
    const relative = this.relative(absolutePath);
    const originalName = path.basename(absolutePath);
    const metaDirectory = await this.metaDirectory();
    const backupRoot = path.basename(metaDirectory) === LEGACY_WORKSPACE_META_DIR
      ? LEGACY_WORKSPACE_BACKUP_ROOT
      : WORKSPACE_BACKUP_ROOT;
    let timestamp = Date.now();
    let backupRelative = workspaceBackupRelativePath(relative, String(timestamp), backupRoot);
    let backup = await this.resolve(backupRelative);
    while (await this.lstatIfExists(backup)) {
      timestamp += 1;
      backupRelative = workspaceBackupRelativePath(relative, String(timestamp), backupRoot);
      backup = await this.resolve(backupRelative);
    }
    const parent = path.dirname(backup);
    await fs.mkdir(parent, { recursive: true });
    await this.verifyAbsolute(parent);
    await this.assertNoSymlinkEscape(backup);
    const backupStat = await this.lstatIfExists(backup);
    if (backupStat?.isSymbolicLink()) throw new Error("El backup no puede ser un symlink.");
    await fs.copyFile(absolutePath, backup);

    const prefix = `${originalName}.`;
    const names = (await fs.readdir(parent))
      .filter((name) => name.startsWith(prefix) && name.endsWith(".bak"))
      .sort();
    while (names.length > BACKUP_RETENTION_PER_FILE) {
      const oldest = names.shift();
      if (!oldest) break;
      await fs.unlink(path.join(parent, oldest));
    }
    return backupRelative;
  }

  async save(absolutePath: string, content: string, expectedMtimeMs: number | null): Promise<SaveOutcome> {
    return enqueueWrite(absolutePath, async () => {
      await this.verifyAbsolute(absolutePath);
      await this.assertMutable(absolutePath);
      const existing = await this.lstatIfExists(absolutePath);
      if (existing?.isSymbolicLink()) throw new Error("No se permite escribir a través de symlinks.");
      if (existing && !existing.isFile()) throw new Error("La ruta de guardado no es un archivo.");

      if (expectedMtimeMs !== null) {
        if (!existing) return { kind: "conflict", currentMtimeMs: 0 };
        const currentMtimeMs = mtimeMs(existing.mtimeMs);
        if (currentMtimeMs !== expectedMtimeMs) {
          return { kind: "conflict", currentMtimeMs };
        }
      }

      let backup: string | null = null;
      let backupAbsolute: string | null = null;
      if (existing) {
        backup = await this.createBackup(absolutePath);
        backupAbsolute = await this.resolve(backup);
      }

      const parent = path.dirname(absolutePath);
      await fs.mkdir(parent, { recursive: true });
      await this.verifyAbsolute(parent);
      await this.verifyAbsolute(absolutePath);

      const temporary = path.join(parent, `.${path.basename(absolutePath)}.tmp-${process.pid}-${randomUUID()}`);
      try {
        const handle = await fs.open(temporary, "wx");
        try {
          await handle.writeFile(content, "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        await this.verifyAbsolute(absolutePath);
        const latest = await this.lstatIfExists(absolutePath);
        if (latest?.isSymbolicLink()) throw new Error("No se permite escribir a través de symlinks.");
        if (expectedMtimeMs !== null) {
          if (!latest) return { kind: "conflict", currentMtimeMs: 0 };
          const currentMtimeMs = mtimeMs(latest.mtimeMs);
          if (currentMtimeMs !== expectedMtimeMs) {
            return { kind: "conflict", currentMtimeMs };
          }
          if (backupAbsolute && !(await sameContent(absolutePath, backupAbsolute))) {
            return { kind: "conflict", currentMtimeMs };
          }
        }
        await fs.rename(temporary, absolutePath);
      } finally {
        await fs.unlink(temporary).catch(() => undefined);
      }

      const stat = await fs.stat(absolutePath);
      return { kind: "saved", mtimeMs: mtimeMs(stat.mtimeMs), backup };
    });
  }

  async restore(archivedPath: string, targetPath: string): Promise<{ kind: "restored" } | { kind: "exists" }> {
    return enqueueWrite(targetPath, async () => {
      await this.verifyAbsolute(archivedPath);
      await this.verifyAbsolute(targetPath);
      await this.assertMutable(targetPath);
      const source = await this.lstatIfExists(archivedPath);
      if (!source?.isFile()) throw new Error("El archivo archivado no existe.");
      if (await this.lstatIfExists(targetPath)) return { kind: "exists" };
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await this.verifyAbsolute(path.dirname(targetPath));
      try {
        await fs.link(archivedPath, targetPath);
      } catch (error) {
        if (isExisting(error)) return { kind: "exists" };
        throw error;
      }
      // The exclusive link is the commit point. If removing the archive link
      // fails, both copies remain available rather than risking the restored file.
      await fs.unlink(archivedPath);
      return { kind: "restored" };
    });
  }

  async archive(absolutePath: string, workspace: string): Promise<string> {
    return enqueueWrite(absolutePath, async () => {
      await this.verifyAbsolute(absolutePath);
      await this.assertMutable(absolutePath);
      if (path.resolve(workspace) !== path.resolve(this.root)) {
        throw new Error("El archive debe permanecer dentro del workspace configurado.");
      }
      const stat = await this.lstatIfExists(absolutePath);
      if (!stat) throw new Error(`No existe: ${this.relative(absolutePath)}`);
      if (stat.isSymbolicLink()) throw new Error("No se permite archivar symlinks.");
      if (!stat.isFile()) throw new Error("Sólo se pueden archivar archivos.");

      const relative = this.relative(absolutePath);
      const stamp = Date.now().toString();
      let destination = path.join(this.root, "_archivo", stamp, ...relative.split("/"));
      for (let suffix = 2; await this.lstatIfExists(destination); suffix += 1) {
        destination = path.join(this.root, "_archivo", `${stamp}-${suffix}`, ...relative.split("/"));
      }
      await this.assertNoSymlinkEscape(destination);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await this.assertNoSymlinkEscape(destination);
      await this.verifyAbsolute(absolutePath);
      await fs.rename(absolutePath, destination);
      return destination;
    });
  }

  async appendActivityLine(
    line: string,
    compact?: (content: string) => string | Promise<string>,
  ): Promise<void> {
    const directory = await this.metaDirectory(true);
    const target = path.join(directory, "activity.jsonl");
    await enqueueWrite(target, async () => {
      await this.assertNoSymlinkEscape(directory);
      const existing = await this.lstatIfExists(target);
      if (existing?.isSymbolicLink()) throw new Error("El log de actividad no puede ser un symlink.");
      const handle = await fs.open(target, "a");
      try {
        await handle.writeFile(line.endsWith("\n") ? line : `${line}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (!compact) return;
      const content = await fs.readFile(target, "utf8");
      const next = await compact(content);
      if (next === content) return;
      const temporary = path.join(
        directory,
        `.activity.jsonl.tmp-${process.pid}-${randomUUID()}`,
      );
      try {
        const output = await fs.open(temporary, "wx");
        try {
          await output.writeFile(next, "utf8");
          await output.sync();
        } finally {
          await output.close();
        }
        await fs.rename(temporary, target);
      } finally {
        await fs.unlink(temporary).catch(() => undefined);
      }
    });
  }

  async readActivityLog(): Promise<string | null> {
    const directory = await this.metaDirectory();
    const target = path.join(directory, "activity.jsonl");
    const existing = await this.lstatIfExists(target);
    if (!existing) return null;
    if (existing.isSymbolicLink()) throw new Error("El log de actividad no puede ser un symlink.");
    await this.assertNoSymlinkEscape(directory);
    return fs.readFile(target, "utf8");
  }

  private async lstatIfExists(target: string): Promise<Awaited<ReturnType<typeof fs.lstat>> | null> {
    try {
      return await fs.lstat(target);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async assertMutable(absolutePath: string): Promise<void> {
    const lexicalFirst = this.relative(absolutePath).split("/")[0]?.toLowerCase();
    const resolved = await this.assertNoSymlinkEscape(absolutePath);
    const resolvedFirst = path.relative(this.root, resolved).split(path.sep)[0]?.toLowerCase();
    if (lexicalFirst === "source" || lexicalFirst === "_archivo" || resolvedFirst === "source" || resolvedFirst === "_archivo") {
      throw new Error("El MCP no permite mutar source/ ni _archivo/.");
    }
  }

  private assertInside(candidate: string): void {
    if (!path.isAbsolute(candidate)) throw new Error("El adapter requiere una ruta absoluta dentro del workspace.");
    const relative = path.relative(this.root, candidate);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("La ruta escapa del workspace.");
    }
  }

  private async verifyAbsolute(absolutePath: string): Promise<void> {
    this.assertInside(absolutePath);
    await this.assertNoSymlinkEscape(absolutePath);
  }

  private async assertNoSymlinkEscape(target: string): Promise<string> {
    let existing = target;
    while (true) {
      try {
        const resolved = await fs.realpath(existing);
        this.assertInside(resolved);
        return resolved;
      } catch (error) {
        if (!isMissing(error)) throw new Error(`No se pudo verificar la ruta: ${messageOf(error)}`);
        const parent = path.dirname(existing);
        if (parent === existing) throw new Error("No se pudo verificar la ruta dentro del workspace.");
        existing = parent;
      }
    }
  }
}

export function isNotFound(error: unknown): boolean {
  return isMissing(error);
}
