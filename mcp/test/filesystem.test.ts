import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeWorkspaceFileSystem } from "../src/filesystem.ts";
import { WorkspaceService } from "../src/workspace.ts";

let root: string;

afterEach(async () => {
  vi.restoreAllMocks();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function workspaceFileSystem(): Promise<NodeWorkspaceFileSystem> {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-filesystem-"));
  await fs.writeFile(path.join(root, "novelroot.json"), "{}\n", "utf8");
  return NodeWorkspaceFileSystem.open(root);
}

describe("AUD-007 exclusive create and restore", () => {
  it("keeps one winner when creators race for the same path", async () => {
    const adapter = await workspaceFileSystem();
    const target = path.join(root, "notes/note.md");
    const results = await Promise.all([
      adapter.create(target, "first"),
      adapter.create(target, "second"),
    ]);

    expect(results.map((result) => result.kind).sort()).toEqual(["created", "exists"]);
    expect(["first", "second"]).toContain(await fs.readFile(target, "utf8"));
  });

  it("does not overwrite a restore target created after the initial check", async () => {
    const adapter = await workspaceFileSystem();
    const source = path.join(root, "_archivo/1/notes/note.md");
    const target = path.join(root, "notes/note.md");
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, "archived", "utf8");
    const realpath = fs.realpath;
    vi.spyOn(fs, "realpath").mockImplementation(async (candidate) => {
      if (path.resolve(String(candidate)) === path.dirname(target)) {
        await fs.writeFile(target, "external", "utf8");
      }
      return realpath(candidate);
    });

    const result = await adapter.restore(source, target);

    expect(result).toEqual({ kind: "exists" });
    expect(await fs.readFile(target, "utf8")).toBe("external");
    expect(await fs.readFile(source, "utf8")).toBe("archived");
  });
});

describe("AUD-006 filesystem conflict guards", () => {
  it("does not recreate a file deleted after it was read", async () => {
    const adapter = await workspaceFileSystem();
    const target = path.join(root, "structure/scene.md");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, "original", "utf8");
    const loaded = await adapter.read(target);
    await fs.unlink(target);

    const outcome = await adapter.save(target, "must not recreate", loaded.mtimeMs);

    expect(outcome).toEqual({ kind: "conflict", currentMtimeMs: 0 });
    await expect(fs.stat(target)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("does not recreate a file deleted during backup", async () => {
    const adapter = await workspaceFileSystem();
    const target = path.join(root, "structure/scene.md");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, "original", "utf8");
    const loaded = await adapter.read(target);
    const copyFile = fs.copyFile;
    vi.spyOn(fs, "copyFile").mockImplementation(async (source, destination, mode) => {
      await copyFile(source, destination, mode);
      await fs.unlink(target);
    });

    const outcome = await adapter.save(target, "must not recreate", loaded.mtimeMs);

    expect(outcome).toEqual({ kind: "conflict", currentMtimeMs: 0 });
    await expect(fs.stat(target)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("detects a same-size change during backup even when mtime is restored", async () => {
    const adapter = await workspaceFileSystem();
    const target = path.join(root, "structure/scene.md");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, "original", "utf8");
    const loaded = await adapter.read(target);
    const copyFile = fs.copyFile;
    vi.spyOn(fs, "copyFile").mockImplementation(async (source, destination, mode) => {
      await copyFile(source, destination, mode);
      await fs.writeFile(target, "external", "utf8");
      const stat = await fs.stat(target);
      await fs.utimes(target, stat.atime, new Date(loaded.mtimeMs));
    });

    const outcome = await adapter.save(target, "local", loaded.mtimeMs);

    expect(outcome.kind).toBe("conflict");
    expect(await fs.readFile(target, "utf8")).toBe("external");
  });

  it("invalidates cached content when mtime and size stay unchanged", async () => {
    const adapter = await workspaceFileSystem();
    const target = path.join(root, "structure/scene.md");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, "---\nid: scene\ntype: scene\ntitle: Scene\n---\n\n# Scene\n\n## Summary\n\nOriginal text.\n", "utf8");
    const service = new WorkspaceService(adapter);
    const first = await service.readEntity({ type: "scene", path: "structure/scene.md" }, { detail: "fields", fields: ["summary"] });
    const stat = await fs.stat(target);
    const changed = (await fs.readFile(target, "utf8")).replace("Original text.", "External text.");
    expect(Buffer.byteLength(changed)).toBe(stat.size);
    await fs.writeFile(target, changed, "utf8");
    await fs.utimes(target, stat.atime, stat.mtime);

    const second = await service.readEntity({ type: "scene", path: "structure/scene.md" }, { detail: "fields", fields: ["summary"] });

    expect(second.revision).not.toBe(first.revision);
    expect(second.fields).toEqual({ summary: "External text." });
  });
});
