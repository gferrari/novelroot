import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaAsset } from "../../../core/src/media.ts";
import { BackendError } from "./backendError";
import {
  MediaIndexConflictError,
  archiveAsset,
  importMediaFile,
  importPreparedMediaFile,
  replaceMediaFile,
  replacePreparedMediaFile,
  type MediaLibrarySnapshot,
} from "./media";

const io = vi.hoisted(() => ({
  archiveMediaAsset: vi.fn(),
  importMediaAsset: vi.fn(),
  listDir: vi.fn(),
  mediaAssetMtime: vi.fn(),
  notifyWorkspaceChanged: vi.fn(),
  readMediaAsset: vi.fn(),
  readText: vi.fn(),
  saveText: vi.fn(),
  writeMediaThumbnail: vi.fn(),
  writeNewText: vi.fn(),
}));

vi.mock("./tauri", () => io);

class TestFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  readAsDataURL(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${btoa(String.fromCharCode(...new Uint8Array(buffer)))}`;
      this.onload?.();
    });
  }
}

const NOW = "2026-11-29T10:00:00Z";

function audioAsset(): MediaAsset {
  return {
    id: "mus_lluvia",
    kind: "audio",
    role: "music",
    file: "media/audio/mus_lluvia.ogg",
    title: "Lluvia",
    tags: [],
    category: "Audio",
    source: "",
    license: "",
    bytes: 7,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function backgroundAsset(): MediaAsset {
  return {
    id: "bg_casa",
    kind: "background",
    role: "background",
    file: "media/backgrounds/bg_casa.png",
    thumb: "media/.thumbs/bg_casa.jpg",
    title: "Casa",
    tags: [],
    category: "Fondos",
    source: "",
    license: "",
    bytes: 7,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function snapshot(asset?: MediaAsset): MediaLibrarySnapshot {
  const assets = asset ? [asset] : [];
  const content = `${JSON.stringify({ v: 1, assets }, null, 2)}\n`;
  return {
    assets,
    index: { v: 1, assets },
    indexDoc: { path: "workspace/media/index.json", content, mtimeMs: 1, size: content.length },
    rebuilt: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("FileReader", TestFileReader);
  io.readText.mockResolvedValue(snapshot().indexDoc);
  io.importMediaAsset.mockResolvedValue({ path: "media/audio/mus_lluvia.ogg", mime: "audio/ogg", size: 7, mtimeMs: 2 });
  io.mediaAssetMtime.mockResolvedValue(1);
  io.readMediaAsset.mockResolvedValue({ dataBase64: btoa("original"), mime: "audio/ogg", size: 8 });
  io.saveText.mockResolvedValue({ kind: "conflict", currentMtimeMs: 9 });
  io.archiveMediaAsset.mockResolvedValue({ path: "archived", thumb: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AUD-008 Media transaction rollback", () => {
  it("archives a newly imported binary when the index conflicts", async () => {
    const current = snapshot();
    const file = new File(["new-audio"], "lluvia.ogg", { type: "audio/ogg" });

    await expect(importMediaFile("workspace", current, file, {
      kind: "audio",
      role: "music",
      slug: "lluvia",
    })).rejects.toBeInstanceOf(MediaIndexConflictError);

    expect(io.archiveMediaAsset).toHaveBeenCalledWith({
      workspace: "workspace",
      relativePath: "media/audio/mus_lluvia.ogg",
      thumbRelative: undefined,
    });
  });

  it("restores the original binary when a same-path replacement loses the index conflict", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    const file = new File(["replacement"], "lluvia.ogg", { type: "audio/ogg" });

    await expect(replaceMediaFile("workspace", current, audioAsset(), file))
      .rejects.toBeInstanceOf(MediaIndexConflictError);

    expect(io.importMediaAsset).toHaveBeenCalledTimes(2);
    expect(io.importMediaAsset).toHaveBeenLastCalledWith({
      workspace: "workspace",
      relativePath: "media/audio/mus_lluvia.ogg",
      dataBase64: btoa("original"),
      overwrite: true,
      expectedMtimeMs: 2,
    });
  });

  it("archives both new files when thumbnail generation fails", async () => {
    const current = snapshot();
    io.writeMediaThumbnail.mockRejectedValueOnce(new Error("thumbnail failed"));

    await expect(importPreparedMediaFile("workspace", current, { name: "casa.png", size: 7 }, {
      kind: "background",
      role: "background",
      slug: "casa",
    }, {
      dataBase64: btoa("image"),
      width: 100,
      height: 100,
      thumbDataBase64: btoa("thumb"),
    })).rejects.toThrow("thumbnail failed");

    expect(io.saveText).not.toHaveBeenCalled();
    expect(io.archiveMediaAsset).toHaveBeenCalledWith({
      workspace: "workspace",
      relativePath: "media/backgrounds/bg_casa.png",
      thumbRelative: "media/.thumbs/bg_casa.jpg",
    });
  });

  it("restores the original thumbnail after a same-path replacement failure", async () => {
    const current = snapshot(backgroundAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    io.writeMediaThumbnail.mockRejectedValueOnce(new Error("thumbnail failed"));

    await expect(replacePreparedMediaFile("workspace", current, backgroundAsset(), { name: "casa.png", size: 7 }, {
      dataBase64: btoa("replacement"),
      width: 100,
      height: 100,
      thumbDataBase64: btoa("new-thumb"),
    })).rejects.toThrow("thumbnail failed");

    expect(io.importMediaAsset).toHaveBeenCalledTimes(2);
    expect(io.writeMediaThumbnail).toHaveBeenCalledTimes(2);
    expect(io.writeMediaThumbnail).toHaveBeenLastCalledWith({
      workspace: "workspace",
      relativePath: "media/.thumbs/bg_casa.jpg",
      dataBase64: btoa("original"),
    });
  });

  it("cleans a different-path replacement without moving the old asset when the index conflicts", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);

    await expect(replacePreparedMediaFile("workspace", current, audioAsset(), { name: "lluvia.mp3", size: 7 }, {
      dataBase64: btoa("replacement"),
    })).rejects.toBeInstanceOf(MediaIndexConflictError);

    expect(io.archiveMediaAsset).toHaveBeenCalledTimes(1);
    expect(io.archiveMediaAsset).toHaveBeenCalledWith({
      workspace: "workspace",
      relativePath: "media/audio/mus_lluvia.mp3",
      thumbRelative: undefined,
    });
  });

  it("rolls the index back when archiving the previous different-path asset fails", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    io.saveText.mockResolvedValue({ kind: "saved", mtimeMs: 3, backup: null });
    io.archiveMediaAsset.mockRejectedValueOnce(new Error("archive failed"));

    await expect(replacePreparedMediaFile("workspace", current, audioAsset(), { name: "lluvia.mp3", size: 7 }, {
      dataBase64: btoa("replacement"),
    })).rejects.toThrow("archive failed");

    expect(io.saveText).toHaveBeenCalledTimes(2);
    expect(io.saveText.mock.calls[0][1]).toContain('"file": "media/audio/mus_lluvia.mp3"');
    expect(io.saveText.mock.calls[1][1]).toContain('"file": "media/audio/mus_lluvia.ogg"');
    expect(io.archiveMediaAsset).toHaveBeenCalledTimes(2);
  });

  it("removes the index entry before moving an archived asset", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);

    await expect(archiveAsset("workspace", current, audioAsset()))
      .rejects.toBeInstanceOf(MediaIndexConflictError);

    expect(io.saveText).toHaveBeenCalledTimes(1);
    expect(io.archiveMediaAsset).not.toHaveBeenCalled();
  });

  it("restores the index entry when the archive move fails", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    io.saveText.mockResolvedValue({ kind: "saved", mtimeMs: 3, backup: null });
    io.archiveMediaAsset.mockRejectedValueOnce(new Error("archive failed"));

    await expect(archiveAsset("workspace", current, audioAsset())).rejects.toThrow("archive failed");

    expect(io.saveText).toHaveBeenCalledTimes(2);
    expect(io.saveText.mock.calls[0][1]).not.toContain('"id": "mus_lluvia"');
    expect(io.saveText.mock.calls[1][1]).toContain('"id": "mus_lluvia"');
  });

  it("does not re-add a missing asset when Rust rollback also failed", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    io.saveText.mockResolvedValue({ kind: "saved", mtimeMs: 3, backup: null });
    io.archiveMediaAsset.mockRejectedValueOnce(new BackendError("mediaRollbackFailed", "rollback failed"));

    await expect(archiveAsset("workspace", current, audioAsset()))
      .rejects.toMatchObject({ code: "mediaRollbackFailed" });

    expect(io.saveText).toHaveBeenCalledTimes(1);
  });

  it("keeps the valid replacement reference when old-file rollback failed", async () => {
    const current = snapshot(audioAsset());
    io.readText.mockResolvedValue(current.indexDoc);
    io.saveText.mockResolvedValue({ kind: "saved", mtimeMs: 3, backup: null });
    io.archiveMediaAsset.mockRejectedValueOnce(new BackendError("mediaRollbackFailed", "rollback failed"));

    await expect(replacePreparedMediaFile("workspace", current, audioAsset(), { name: "lluvia.mp3", size: 7 }, {
      dataBase64: btoa("replacement"),
    })).rejects.toMatchObject({ code: "mediaRollbackFailed" });

    expect(io.saveText).toHaveBeenCalledTimes(1);
    expect(io.archiveMediaAsset).toHaveBeenCalledTimes(1);
  });
});
