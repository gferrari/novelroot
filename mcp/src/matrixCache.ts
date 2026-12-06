import { promises as fs } from "node:fs";
import path from "node:path";
import type { MatrixScriptParse } from "../../core/src/matrices.ts";
import {
  LEGACY_WORKSPACE_META_DIR,
  WORKSPACE_META_DIR,
} from "../../core/src/workspacePaths.ts";

export type MatrixCacheEntry = {
  revision: string;
  mtimeMs: number;
  size: number;
  parse: MatrixScriptParse;
};

type MatrixCachePayload = {
  version: 2;
  updatedAt: string;
  scripts: Record<string, MatrixCacheEntry>;
};

const CACHE_VERSION = 2 as const; // bump when MatrixScriptParse semantics change

async function metaDirectory(root: string): Promise<string> {
  for (const name of [WORKSPACE_META_DIR, LEGACY_WORKSPACE_META_DIR]) {
    const candidate = path.join(root, name);
    try {
      if ((await fs.stat(candidate)).isDirectory()) return candidate;
    } catch {
      // Try the compatibility directory before creating a new one.
    }
  }
  return path.join(root, WORKSPACE_META_DIR);
}

/**
 * Disposable per-file cache for parsed scripts.
 *
 * Entries are keyed by workspace-relative path and validated by content
 * revision, so a touched mtime alone never reuses a stale parse. The cache is
 * written under the workspace metadata directory and every failure is
 * ignored: Markdown remains the only source of truth.
 */
export class MatrixCache {
  private readonly target: string;
  private readonly root: string;
  private readonly persist: boolean;
  private payload: MatrixCachePayload;
  private saved: string;
  private dirty = false;

  private constructor(
    root: string,
    target: string,
    payload: MatrixCachePayload,
    persist: boolean,
  ) {
    this.root = root;
    this.target = target;
    this.payload = payload;
    this.persist = persist;
    this.saved = JSON.stringify(payload);
  }

  static async open(root: string, options: { persist?: boolean } = {}): Promise<MatrixCache> {
    const directory = await metaDirectory(root);
    const target = path.join(directory, "matrices", "index.json");
    let payload: MatrixCachePayload = { version: CACHE_VERSION, updatedAt: "", scripts: {} };
    try {
      const text = await fs.readFile(target, "utf8");
      const parsed = JSON.parse(text) as Partial<MatrixCachePayload>;
      if (parsed.version === CACHE_VERSION && parsed.scripts && typeof parsed.scripts === "object") {
        payload = {
          version: CACHE_VERSION,
          updatedAt: String(parsed.updatedAt ?? ""),
          scripts: parsed.scripts as Record<string, MatrixCacheEntry>,
        };
      }
    } catch {
      // Missing or corrupt cache: rebuild from Markdown.
    }
    return new MatrixCache(root, target, payload, options.persist ?? true);
  }

  get(relativePath: string, revision: string): MatrixScriptParse | null {
    const entry = this.payload.scripts[relativePath];
    if (!entry || entry.revision !== revision) return null;
    return entry.parse;
  }

  set(relativePath: string, entry: MatrixCacheEntry): void {
    const previous = this.payload.scripts[relativePath];
    if (
      previous?.revision === entry.revision &&
      previous.mtimeMs === entry.mtimeMs &&
      previous.size === entry.size
    ) {
      return;
    }
    this.payload.scripts[relativePath] = entry;
    this.dirty = true;
  }

  prune(seen: ReadonlySet<string>): void {
    for (const key of Object.keys(this.payload.scripts)) {
      if (seen.has(key)) continue;
      delete this.payload.scripts[key];
      this.dirty = true;
    }
  }

  /** Writes atomically when allowed. Returns the relative cache path or null. */
  async flush(now = new Date()): Promise<string | null> {
    if (!this.persist || !this.dirty) return null;
    this.payload.updatedAt = now.toISOString();
    const serialized = JSON.stringify(this.payload);
    if (serialized === this.saved) {
      this.dirty = false;
      return null;
    }
    const relative = path.relative(this.root, this.target).replace(/\\/g, "/");
    try {
      await fs.mkdir(path.dirname(this.target), { recursive: true });
      const temporary = path.join(
        path.dirname(this.target),
        `.index.json.tmp-${process.pid}-${Date.now()}`,
      );
      await fs.writeFile(temporary, serialized, "utf8");
      await fs.rename(temporary, this.target);
      this.saved = serialized;
      this.dirty = false;
      return relative;
    } catch {
      // A read-only workspace or a locked file must not break read tools.
      return null;
    }
  }
}
