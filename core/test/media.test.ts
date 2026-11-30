import assert from "node:assert/strict";
import test from "node:test";
import {
  MEDIA_INDEX_VERSION,
  isAllowedMediaExtension,
  mediaAssetFromFile,
  mediaFileRelativePath,
  mediaIdFromInput,
  mediaThumbRelativePath,
  normalizeMediaName,
  normalizeMediaPath,
  normalizeMediaTags,
  parseMediaIndex,
  resolveMediaReference,
  searchMediaAssets,
  serializeMediaIndex,
  uniqueMediaId,
  validateMediaFilePath,
  validateMediaThumbPath,
  type MediaAsset,
  type MediaIndex,
} from "../src/media.ts";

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
    source: "bgvault/minikle",
    license: "Uso personal",
    width: 1920,
    height: 1080,
    bytes: 123456,
    createdAt: NOW,
    updatedAt: NOW,
    ...patch,
  };
}

function index(assets: MediaAsset[]): MediaIndex {
  return { v: MEDIA_INDEX_VERSION, assets };
}

test("media index parses, normalizes and serializes idempotently", () => {
  const source = `{
    "v": 1,
    "futureTopLevel": true,
    "assets": [{
      "id": "bg_test_room",
      "kind": "background",
      "role": "background",
      "file": "media\\\\backgrounds\\\\bg_test_room.png",
      "thumb": "media/.thumbs/bg_test_room.jpg",
      "title": " Room de noche ",
      "tags": [" Room ", "NOCHE", "room", ""],
      "category": "Fondos",
      "source": "",
      "license": "",
      "bytes": 10,
      "createdAt": "${NOW}",
      "updatedAt": "${NOW}",
      "futureAssetField": { "keep": true }
    }]
  }`;
  const parsed = parseMediaIndex(source);
  assert.equal(parsed.v, 1);
  assert.equal(parsed.futureTopLevel, true);
  assert.equal(parsed.assets[0].file, "media/backgrounds/bg_test_room.png");
  assert.deepEqual(parsed.assets[0].tags, ["room", "noche"]);
  assert.deepEqual(parsed.assets[0].futureAssetField, { keep: true });

  const serialized = serializeMediaIndex(parsed);
  assert.equal(serializeMediaIndex(parseMediaIndex(serialized)), serialized);
  assert.match(serialized, /"futureTopLevel": true/);
  assert.match(serialized, /"futureAssetField"/);
});

test("media index rejects duplicate ids and malformed entries", () => {
  assert.throws(
    () => parseMediaIndex(JSON.stringify(index([asset(), asset({ title: "Duplicado" })]))),
    /id duplicado/i,
  );
  assert.throws(() => parseMediaIndex("[]"), /v: 1/);
  assert.throws(() => parseMediaIndex('{"v":2,"assets":[]}'), /v: 1/);
  assert.throws(
    () => parseMediaIndex(JSON.stringify(index([asset({ tags: ["ok", 3] as unknown as string[] })]))),
    /tags debe ser una lista/i,
  );
  assert.throws(
    () => parseMediaIndex(JSON.stringify(index([asset({ id: "bg_otro" })]))),
    /no coincide con el nombre/i,
  );
  assert.throws(
    () => parseMediaIndex(JSON.stringify(index([asset({ createdAt: "ayer" })]))),
    /fecha ISO/i,
  );
  assert.throws(
    () => parseMediaIndex(JSON.stringify(index([asset({ bytes: 11 * 1024 * 1024 })]))),
    /máximo de 10 MiB/i,
  );
});

test("media names are lowercase ASCII with underscores", () => {
  assert.equal(normalizeMediaName("  Room — Noche / Lluvia  "), "room_noche_lluvia");
  assert.equal(normalizeMediaName("Árbol, café y té"), "arbol_cafe_y_te");
  assert.equal(normalizeMediaName("!!!"), "asset");
  assert.equal(normalizeMediaName("bg_ Room  02"), "bg_room_02");
  assert.deepEqual(normalizeMediaTags([" NOCHE ", "Room", "noche", "room dos"]), [
    "noche",
    "room",
    "room dos",
  ]);
});

test("media naming follows background, character and audio conventions", () => {
  assert.equal(
    mediaIdFromInput({ kind: "background", role: "background", slug: "Room Noche" }),
    "bg_room_noche",
  );
  assert.equal(
    mediaIdFromInput({ kind: "background", role: "background", slug: "bg_test_room" }),
    "bg_test_room",
  );
  assert.equal(
    mediaIdFromInput({ kind: "character", role: "portrait", characterId: "Alex" }),
    "char_alex_portrait",
  );
  assert.equal(
    mediaIdFromInput({ kind: "character", role: "sprite", characterId: "Alex", variant: "Neutral" }),
    "char_alex_sprite_neutral",
  );
  assert.equal(
    mediaIdFromInput({ kind: "audio", role: "music", slug: "Lluvia Loop" }),
    "mus_lluvia_loop",
  );
  assert.equal(
    mediaIdFromInput({ kind: "audio", role: "sfx", slug: "Puerta" }),
    "sfx_puerta",
  );
  assert.equal(
    mediaIdFromInput({ kind: "audio", role: "voice", characterId: "Alex", slug: "001" }),
    "vo_alex_001",
  );
  assert.equal(mediaFileRelativePath("bg_test_room", "background", "PNG"), "media/backgrounds/bg_test_room.png");
  assert.equal(mediaThumbRelativePath("char_alex_portrait"), "media/.thumbs/char_alex_portrait.jpg");
});

test("media id collisions add stable numeric suffixes without overwriting", () => {
  assert.equal(uniqueMediaId("bg_test", []), "bg_test");
  assert.equal(uniqueMediaId("bg_test", ["bg_test"]), "bg_test_02");
  assert.equal(uniqueMediaId("bg_test", ["bg_test", "bg_test_02"]), "bg_test_03");
  assert.equal(uniqueMediaId("bg_test", ["BG_TEST"]), "bg_test_02");
});

test("media paths reject traversal, absolute paths, source and wrong folders", () => {
  for (const invalid of [
    "../outside.png",
    "media/backgrounds/../../outside.png",
    "media\\backgrounds\\..\\outside.png",
    "C:/outside.png",
    "\\\\server\\share\\outside.png",
    "/outside.png",
    "source/secret.png",
    "media/backgrounds//bg_test.png",
  ]) {
    assert.throws(() => normalizeMediaPath(invalid), Error, invalid);
  }
  assert.throws(() => validateMediaFilePath("media/audio/bg_test.png", "background"), /backgrounds/);
  assert.throws(() => validateMediaFilePath("media/backgrounds/bg_test.exe", "background"), /extensión/);
  assert.throws(() => validateMediaThumbPath("media/backgrounds/bg_test.jpg"), /thumbnail/);
  assert.throws(() => validateMediaThumbPath("media/.thumbs/bg_test.png"), /JPG/);
  assert.equal(validateMediaFilePath("media/backgrounds/bg_test.webp", "background"), "media/backgrounds/bg_test.webp");
  assert.throws(() => validateMediaFilePath("production/locations/room/room-background.png", "background"), /dentro de media/);
});

test("media extensions are validated by kind", () => {
  assert.equal(isAllowedMediaExtension("ogg", "audio"), true);
  assert.equal(isAllowedMediaExtension("mp3", "audio"), true);
  assert.equal(isAllowedMediaExtension("png", "audio"), false);
  assert.equal(isAllowedMediaExtension("png", "background"), true);
  assert.equal(isAllowedMediaExtension("gif", "character"), true);
  assert.equal(isAllowedMediaExtension("exe", "other"), false);
});

test("media search matches title, id and tags and combines filters", () => {
  const assets = [
    asset(),
    asset({
      id: "char_alex_portrait",
      kind: "character",
      role: "portrait",
      file: "media/characters/char_alex_portrait.png",
      thumb: "media/.thumbs/char_alex_portrait.jpg",
      title: "Alex — retrato",
      tags: ["alex", "retrato", "principal"],
      category: "Personajes",
    }),
    asset({
      id: "mus_lluvia_loop",
      kind: "audio",
      role: "music",
      file: "media/audio/mus_lluvia_loop.ogg",
      thumb: undefined,
      title: "Lluvia en bucle",
      tags: ["lluvia", "ambiente"],
      category: "Audio",
      width: undefined,
      height: undefined,
    }),
  ];
  assert.deepEqual(searchMediaAssets(assets, { query: "ROOM" }).map((item) => item.id), ["bg_test_room"]);
  assert.deepEqual(searchMediaAssets(assets, { query: "alex" }).map((item) => item.id), ["char_alex_portrait"]);
  assert.deepEqual(searchMediaAssets(assets, { tags: ["NOCHE"] }).map((item) => item.id), ["bg_test_room"]);
  assert.deepEqual(searchMediaAssets(assets, { tags: ["room", "noche"] }).map((item) => item.id), ["bg_test_room"]);
  assert.deepEqual(searchMediaAssets(assets, { category: "audio" }).map((item) => item.id), ["mus_lluvia_loop"]);
  assert.deepEqual(searchMediaAssets(assets, { query: "alex", tags: ["room"] }), []);
});

test("background and portrait references resolve to stable media assets", () => {
  const background = asset();
  const portrait = asset({
    id: "char_alex_portrait",
    kind: "character",
    role: "portrait",
    characterId: "alex",
    file: "media/characters/char_alex_portrait.png",
    thumb: "media/.thumbs/char_alex_portrait.jpg",
    title: "Alex — retrato",
    tags: [],
    category: "Personajes",
  });
  const assets = [background, portrait];
  assert.equal(resolveMediaReference(assets, "bg_test_room", "background")?.id, "bg_test_room");
  assert.equal(resolveMediaReference(assets, "media/backgrounds/bg_test_room.png", "background")?.id, "bg_test_room");
  assert.equal(resolveMediaReference(assets, "media/characters/char_alex_portrait.png", "portrait")?.id, "char_alex_portrait");
  assert.equal(resolveMediaReference(assets, "char_alex_portrait", "portrait")?.id, "char_alex_portrait");
  assert.equal(resolveMediaReference(assets, "C:/outside.png", "background"), null);
  assert.equal(resolveMediaReference(assets, "production/characters/alex/alex-profile.png", "portrait"), null);
});

test("a missing index can be partially reconstructed without inventing metadata", () => {
  const rebuilt = mediaAssetFromFile(
    { path: "media/characters/char_alex_portrait.png", size: 45678, mtimeMs: 1 },
    NOW,
  );
  assert.ok(rebuilt);
  assert.equal(rebuilt.id, "char_alex_portrait");
  assert.equal(rebuilt.kind, "character");
  assert.equal(rebuilt.role, "portrait");
  assert.equal(rebuilt.characterId, "alex");
  assert.equal(rebuilt.thumb, "media/.thumbs/char_alex_portrait.jpg");
  assert.deepEqual(rebuilt.tags, []);
  assert.equal(rebuilt.source, "");
  assert.equal(rebuilt.license, "");
  assert.equal(mediaAssetFromFile({ path: "media/index.json", size: 10 }, NOW), null);
  assert.equal(mediaAssetFromFile({ path: "media/.thumbs/bg_test.jpg", size: 10 }, NOW), null);
  assert.equal(mediaAssetFromFile({ path: "source/secret.png", size: 10 }, NOW), null);
  assert.equal(mediaAssetFromFile({ path: "production/locations/room/room-background.png", size: 10 }, NOW), null);
});
