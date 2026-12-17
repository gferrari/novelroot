import { describe, expect, it } from "vitest";
import { syncProject } from "./engine.ts";
import { createEmptyManifest, manifestFile } from "./manifest.ts";
import { createState } from "./state.ts";
import { sha256Hex, utf8Decode, utf8Encode } from "./hash.ts";
import type { LocalArchive, LocalFile, LocalStore, RemoteFile, RemoteStore, SyncManifest } from "./types.ts";

const MANIFEST = "_novelroot_sync/manifest.json";

class FakeRemote implements RemoteStore {
  readonly kind = "ftp" as const;
  readonly files = new Map<string, { data: Uint8Array; mtimeMs: number }>();
  readonly failWrites = new Set<string>();
  readonly fileWrites: string[] = [];
  readonly manifestWrites: string[] = [];
  listCalls = 0;
  private clock = 10_000;

  put(path: string, text: string, mtimeMs = 1_000): void {
    this.files.set(path, { data: utf8Encode(text), mtimeMs });
  }

  async read(path: string): Promise<Uint8Array> {
    const entry = this.files.get(path);
    if (!entry) throw new Error(`missing remote ${path}`);
    return entry.data;
  }

  async write(path: string, data: Uint8Array): Promise<RemoteFile> {
    if (this.failWrites.has(path)) throw new Error(`write failed: ${path}`);
    this.clock += 1_000;
    this.files.set(path, { data, mtimeMs: this.clock });
    if (path === MANIFEST) this.manifestWrites.push(path);
    else this.fileWrites.push(path);
    return { path, size: data.length, mtimeMs: this.clock };
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }

  async stat(path: string): Promise<RemoteFile | null> {
    const entry = this.files.get(path);
    return entry ? { path, size: entry.data.length, mtimeMs: entry.mtimeMs } : null;
  }

  async mkdir(_path: string): Promise<void> {}

  async rename(from: string, to: string): Promise<void> {
    const entry = this.files.get(from);
    if (!entry) throw new Error(`missing remote ${from}`);
    this.files.set(to, entry);
    this.files.delete(from);
  }

  async list(directory: string): Promise<RemoteFile[]> {
    this.listCalls += 1;
    const prefix = directory ? `${directory}/` : "";
    const direct = new Map<string, RemoteFile>();
    for (const [path, entry] of this.files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (!rest) continue;
      const slash = rest.indexOf("/");
      if (slash === -1) {
        if (path === MANIFEST) continue;
        direct.set(path, { path, size: entry.data.length, mtimeMs: entry.mtimeMs });
      } else {
        const folder = `${prefix}${rest.slice(0, slash)}/`;
        direct.set(folder, { path: folder, size: 0, mtimeMs: 0 });
      }
    }
    return [...direct.values()];
  }
}

class FakeLocal implements LocalStore {
  readonly files = new Map<string, { data: Uint8Array; mtimeMs: number }>();
  readonly conflicts = new Map<string, Uint8Array>();
  readonly failWrites = new Set<string>();
  private clock = 5_000;

  put(path: string, text: string): void {
    this.files.set(path, { data: utf8Encode(text), mtimeMs: 1_000 });
  }

  async scan(): Promise<LocalFile[]> {
    const out: LocalFile[] = [];
    for (const [path, entry] of this.files) {
      out.push({
        path,
        sha256: await sha256Hex(entry.data),
        size: entry.data.length,
        mtimeMs: entry.mtimeMs,
      });
    }
    return out;
  }

  async archives(): Promise<LocalArchive[]> {
    return [];
  }

  async read(path: string): Promise<Uint8Array> {
    const entry = this.files.get(path);
    if (!entry) throw new Error(`missing local ${path}`);
    return entry.data;
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    if (this.failWrites.has(path)) throw new Error(`local write failed: ${path}`);
    this.clock += 1;
    this.files.set(path, { data, mtimeMs: this.clock });
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }

  async writeConflict(path: string, data: Uint8Array): Promise<string> {
    const relative = `.novelroot/conflicts/${path}`;
    this.conflicts.set(relative, data);
    return relative;
  }
}

async function makeManifest(
  entries: Record<string, { data: string; mtimeMs?: number }>,
): Promise<SyncManifest> {
  const manifest = createEmptyManifest("ws", "Awakewood");
  manifest.rev = 1;
  manifest.updatedAt = "2026-12-16T00:00:00.000Z";
  manifest.updatedBy = "remote";
  for (const [path, entry] of Object.entries(entries)) {
    const data = utf8Encode(entry.data);
    manifest.files[path] = manifestFile(
      await sha256Hex(data),
      data.length,
      entry.mtimeMs ?? 1_000,
      "remote",
      new Date("2026-12-16T00:00:00.000Z"),
      1,
    );
  }
  return manifest;
}

function baseState() {
  return createState("ws", "desktop-test", { kind: "ftp", host: "host", root: "root" });
}

describe("syncProject resilience", () => {
  it("publishes the manifest and keeps the base for successful files after a partial failure", async () => {
    const manifest = await makeManifest({
      "notes/downloaded.md": { data: "remote-new" },
      "notes/uploaded.md": { data: "remote-old" },
      "notes/fail.md": { data: "remote-same" },
    });
    const remote = new FakeRemote();
    remote.put("notes/downloaded.md", "remote-new");
    remote.put("notes/uploaded.md", "remote-old");
    remote.put("notes/fail.md", "remote-same");
    remote.failWrites.add("notes/fail.md");

    const local = new FakeLocal();
    local.put("notes/uploaded.md", "local-new");
    local.put("notes/fail.md", "local-fail");

    const state = baseState();
    state.base["notes/uploaded.md"] = {
      sha256: manifest.files["notes/uploaded.md"].sha256,
      rev: 1,
      syncedAt: "2026-12-16T00:00:00.000Z",
    };
    state.base["notes/fail.md"] = {
      sha256: manifest.files["notes/fail.md"].sha256,
      rev: 1,
      syncedAt: "2026-12-16T00:00:00.000Z",
    };

    const result = await syncProject({
      local,
      remote,
      state,
      manifest,
      workspaceName: "Awakewood",
      deviceId: "desktop-test",
      verifyRemoteSizes: false,
    });

    expect(result.report.ok).toBe(false);
    expect(result.report.errors.some((line) => line.startsWith("notes/fail.md:"))).toBe(true);
    expect(utf8Decode(local.files.get("notes/downloaded.md")!.data)).toBe("remote-new");
    expect(result.state.base["notes/downloaded.md"]?.sha256).toBe(
      manifest.files["notes/downloaded.md"].sha256,
    );
    const uploadedSha = await sha256Hex(utf8Encode("local-new"));
    expect(result.state.base["notes/uploaded.md"]?.sha256).toBe(uploadedSha);
    expect(result.manifest.files["notes/uploaded.md"]?.sha256).toBe(uploadedSha);
    expect(result.state.base["notes/fail.md"]?.sha256).toBe(
      manifest.files["notes/fail.md"].sha256,
    );
    expect(result.manifest.rev).toBe(2);
    expect(result.state.lastManifestRev).toBe(2);
    expect(result.state.lastSyncAt).toBeNull();
  });

  it("keeps the local file on conflict, saves the remote copy and uploads local on the next sync", async () => {
    const remoteText = "status: open\n";
    const localText = "status: done\n";
    const manifest = await makeManifest({ "notes/x.md": { data: remoteText } });
    const remote = new FakeRemote();
    remote.put("notes/x.md", remoteText);
    const local = new FakeLocal();
    local.put("notes/x.md", localText);

    const first = await syncProject({
      local,
      remote,
      state: baseState(),
      manifest,
      workspaceName: "Awakewood",
      deviceId: "desktop-test",
      verifyRemoteSizes: false,
    });

    expect(first.report.ok).toBe(true);
    expect(first.report.conflicts).toHaveLength(1);
    expect(first.report.conflicts[0]).toContain(".novelroot/conflicts/notes/x.md.remote.");
    expect(utf8Decode(local.files.get("notes/x.md")!.data)).toBe(localText);
    expect(utf8Decode(local.conflicts.get(first.report.conflicts[0])!)).toBe(remoteText);
    expect(first.report.operations.find((op) => op.path === "notes/x.md")?.action).toBe(
      "conflict",
    );
    expect(first.state.base["notes/x.md"]?.sha256).toBe(manifest.files["notes/x.md"].sha256);

    const second = await syncProject({
      local,
      remote,
      state: first.state,
      manifest: first.manifest,
      workspaceName: "Awakewood",
      deviceId: "desktop-test",
      verifyRemoteSizes: false,
    });

    expect(second.report.ok).toBe(true);
    expect(utf8Decode(remote.files.get("notes/x.md")!.data)).toBe(localText);
    expect(remote.fileWrites).toEqual(["notes/x.md"]);
  });

  it("detects a same-size remote edit through mtime and does not re-upload it", async () => {
    const openText = "status: open\n";
    const doneText = "status: done\n";
    expect(utf8Encode(openText).length).toBe(utf8Encode(doneText).length);
    const manifest = await makeManifest({ "notes/x.md": { data: openText, mtimeMs: 1_000 } });
    const remote = new FakeRemote();
    remote.put("notes/x.md", doneText, 2_000);
    const local = new FakeLocal();
    local.put("notes/x.md", doneText);
    const state = baseState();
    state.base["notes/x.md"] = {
      sha256: manifest.files["notes/x.md"].sha256,
      rev: 1,
      syncedAt: "2026-12-16T00:00:00.000Z",
    };

    const result = await syncProject({
      local,
      remote,
      state,
      manifest,
      workspaceName: "Awakewood",
      deviceId: "desktop-test",
      verifyRemoteSizes: true,
    });

    expect(result.report.ok).toBe(true);
    expect(remote.fileWrites).toEqual([]);
    const doneSha = await sha256Hex(utf8Encode(doneText));
    expect(result.manifest.files["notes/x.md"]?.sha256).toBe(doneSha);
    expect(result.state.base["notes/x.md"]?.sha256).toBe(doneSha);
    expect(result.manifest.rev).toBe(2);
  });

  it("fast mode uploads new notes without listing the whole remote tree", async () => {
    const manifest = await makeManifest({ "notes/base.md": { data: "base" } });
    const remote = new FakeRemote();
    remote.put("notes/base.md", "base");
    const local = new FakeLocal();
    local.put("notes/base.md", "base");
    local.put("notes/nueva-1.md", "uno");
    local.put("notes/nueva-2.md", "dos");
    const state = baseState();
    state.base["notes/base.md"] = {
      sha256: manifest.files["notes/base.md"].sha256,
      rev: 1,
      syncedAt: "2026-12-16T00:00:00.000Z",
    };

    const result = await syncProject({
      local,
      remote,
      state,
      manifest,
      workspaceName: "Awakewood",
      deviceId: "desktop-test",
      verifyRemoteSizes: false,
    });

    expect(result.report.ok).toBe(true);
    expect(remote.listCalls).toBe(0);
    expect(remote.fileWrites.sort()).toEqual(["notes/nueva-1.md", "notes/nueva-2.md"]);
    expect(result.manifest.files["notes/nueva-1.md"]).toBeTruthy();
    expect(result.manifest.files["notes/nueva-2.md"]).toBeTruthy();
    expect(result.manifest.rev).toBe(2);
  });
});
