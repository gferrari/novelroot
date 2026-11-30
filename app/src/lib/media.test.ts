import { describe, expect, it } from "vitest";
import type { MediaAsset } from "../../../core/src/media.ts";
import {
  buildImportedAsset,
  defaultMediaCategory,
  filterMediaAssets,
  inferMediaImport,
  mediaReferenceValue,
  locationWithMediaBackground,
  normalizeMediaMetadataForSave,
  type PreparedMediaFile,
} from "./media";

const NOW = "2026-11-28T10:00:00Z";

function asset(patch: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: "bg_test_room",
    kind: "background",
    role: "background",
    file: "media/backgrounds/bg_test_room.png",
    thumb: "media/.thumbs/bg_test_room.jpg",
    title: "Room de noche",
    tags: ["room", "noche"],
    category: "Fondos",
    source: "",
    license: "",
    bytes: 10,
    createdAt: NOW,
    updatedAt: NOW,
    ...patch,
  };
}

describe("Media app model", () => {
  it("builds a background import with a derived thumbnail and index metadata", () => {
    const prepared: PreparedMediaFile = {
      dataBase64: "aW1hZ2U=",
      width: 1920,
      height: 1080,
      thumbDataBase64: "dGh1bWI=",
    };
    const imported = buildImportedAsset(
      { name: "test_room.png", size: 123 },
      { kind: "background", role: "background", slug: "test_room", title: "Room de noche" },
      prepared,
      "bg_test_room",
      "media/backgrounds/bg_test_room.png",
      NOW,
    );
    expect(imported).toMatchObject({
      id: "bg_test_room",
      kind: "background",
      role: "background",
      file: "media/backgrounds/bg_test_room.png",
      thumb: "media/.thumbs/bg_test_room.jpg",
      title: "Room de noche",
      category: "Fondos",
      width: 1920,
      height: 1080,
      bytes: 123,
    });
  });

  it("builds a 500×500 portrait import under the character id", () => {
    const imported = buildImportedAsset(
      { name: "alex.png", size: 456 },
      { kind: "character", role: "portrait", characterId: "alex", title: "Alex — retrato" },
      { dataBase64: "aW1hZ2U=", width: 500, height: 500, thumbDataBase64: "dGh1bWI=" },
      "char_alex_portrait",
      "media/characters/char_alex_portrait.png",
      NOW,
    );
    expect(imported.file).toBe("media/characters/char_alex_portrait.png");
    expect(imported.characterId).toBe("alex");
    expect(imported.width).toBe(500);
    expect(imported.height).toBe(500);
    expect(mediaReferenceValue(imported, "portrait")).toBe("media/characters/char_alex_portrait.png");
  });

  it("builds audio metadata without image dimensions or thumbnails", () => {
    const imported = buildImportedAsset(
      { name: "lluvia.ogg", size: 789 },
      { kind: "audio", role: "music", slug: "lluvia" },
      { dataBase64: "YXVkaW8=" },
      "mus_lluvia",
      "media/audio/mus_lluvia.ogg",
      NOW,
    );
    expect(imported.thumb).toBeUndefined();
    expect(imported.width).toBeUndefined();
    expect(defaultMediaCategory(imported.kind)).toBe("Audio");
    expect(mediaReferenceValue(imported, "sound")).toBe("mus_lluvia");
  });

  it("infers a one-step import from conventional file names", () => {
    expect(inferMediaImport("bg_test_room.png", "background", "background")).toMatchObject({
      kind: "background",
      role: "background",
      slug: "test_room",
      title: "Test room",
    });
    expect(inferMediaImport("char_alex_portrait.png", "background", "background")).toMatchObject({
      kind: "character",
      role: "portrait",
      characterId: "alex",
      title: "Alex — retrato",
    });
    expect(inferMediaImport("char_alex_sprite_neutral.png", "background", "background")).toMatchObject({
      kind: "character",
      role: "sprite",
      characterId: "alex",
      variant: "neutral",
    });
    expect(inferMediaImport("mus_lluvia_loop.ogg", "background", "background")).toMatchObject({
      kind: "audio",
      role: "music",
      slug: "lluvia_loop",
    });
    expect(inferMediaImport("sfx_puerta.ogg", "background", "background")).toMatchObject({
      kind: "audio",
      role: "sfx",
      slug: "puerta",
    });
    expect(inferMediaImport("vo_alex_001.ogg", "background", "background")).toMatchObject({
      kind: "audio",
      role: "voice",
      characterId: "alex",
      slug: "001",
    });
  });

  it("filters the library by text, tags, category, kind and role", () => {
    const assets = [
      asset(),
      asset({
        id: "char_alex_portrait",
        kind: "character",
        role: "portrait",
        title: "Alex — retrato",
        tags: ["alex", "retrato"],
        category: "Personajes",
      }),
      asset({
        id: "mus_lluvia",
        kind: "audio",
        role: "music",
        title: "Lluvia",
        tags: ["ambiente"],
        category: "Audio",
      }),
    ];
    expect(filterMediaAssets(assets, { query: "alex" }).map((item) => item.id)).toEqual(["char_alex_portrait"]);
    expect(filterMediaAssets(assets, { tags: ["NOCHE"], kind: "background" }).map((item) => item.id)).toEqual(["bg_test_room"]);
    expect(filterMediaAssets(assets, { category: "audio", role: "music" }).map((item) => item.id)).toEqual(["mus_lluvia"]);
  });

  it("normalizes editable tags without duplicates and updates the timestamp", () => {
    const saved = normalizeMediaMetadataForSave(
      asset({ title: " Room ", tags: [" NOCHE ", "noche", "Room"], category: " Fondos " }),
      "2026-11-28T11:00:00Z",
    );
    expect(saved.title).toBe("Room");
    expect(saved.tags).toEqual(["noche", "room"]);
    expect(saved.category).toBe("Fondos");
    expect(saved.updatedAt).toBe("2026-11-28T11:00:00Z");
  });

  it("assigns a gallery background to a location without losing unknown content", () => {
    const source = `---\nid: room\ntype: location\nname: Room\nkind: interior\ncustom: keep me\n---\n\n# Room\n\n## Description\n\nUna room.\n\n## Unknown\n\nKeep this.\n`;
    const updated = locationWithMediaBackground(source, "room", "bg_test_room");
    expect(updated).toContain("background: bg_test_room");
    expect(updated).toContain("custom: keep me");
    expect(updated).toContain("## Unknown\n\nKeep this.");
  });

  it("scene backgrounds resolve to ids while portraits resolve to relative paths", () => {
    const background = asset();
    expect(mediaReferenceValue(background, "background")).toBe("bg_test_room");
    expect(mediaReferenceValue(background, "sound")).toBe("bg_test_room");
    expect(mediaReferenceValue(asset({ kind: "character", file: "media/characters/char_alex_portrait.png" }), "portrait"))
      .toBe("media/characters/char_alex_portrait.png");
  });
});
