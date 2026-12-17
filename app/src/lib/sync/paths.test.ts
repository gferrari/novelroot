import { describe, expect, it } from "vitest";
import {
  BASE_FOLDER_MISSING_MESSAGE,
  isAudioPath,
  isBinaryPath,
  isResolvedNote,
  isSharedPath,
  isSyncablePath,
  resolveFtpRoot,
} from "./paths";

describe("resolveFtpRoot", () => {
  it("treats an empty root as the FTP login home", () => {
    expect(resolveFtpRoot("")).toEqual({ kind: "home" });
    expect(resolveFtpRoot("  /  ")).toEqual({ kind: "home" });
  });

  it("keeps paths without a leading slash relative to the login home", () => {
    expect(resolveFtpRoot("_novelroot")).toEqual({
      kind: "relative",
      path: "_novelroot",
    });
    expect(resolveFtpRoot("_novelroot/mi-proyecto/")).toEqual({
      kind: "relative",
      path: "_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("./_novelroot//mi-proyecto")).toEqual({
      kind: "relative",
      path: "_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("public_html\\_novelroot\\mi-proyecto")).toEqual({
      kind: "relative",
      path: "public_html/_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("../_novelroot")).toEqual({
      kind: "relative",
      path: "../_novelroot",
    });
  });

  it("keeps a leading slash absolute from the server root", () => {
    expect(resolveFtpRoot("/_novelroot")).toEqual({
      kind: "absolute",
      path: "/_novelroot",
    });
    expect(resolveFtpRoot("/public_html/_novelroot/mi-proyecto/")).toEqual({
      kind: "absolute",
      path: "/public_html/_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("/public_html/../_novelroot")).toEqual({
      kind: "absolute",
      path: "/_novelroot",
    });
  });

  it("syncs compressed voice audio and treats it as binary", () => {
    expect(isSyncablePath("audio/tts/e1_1.ogg")).toBe(true);
    expect(isSyncablePath("audio/tts/e1_1.opus")).toBe(true);
    expect(isSyncablePath("audio/tts/e1_1.wav")).toBe(false);
    expect(isSyncablePath("audio/e1_1.md")).toBe(false);
    expect(isAudioPath("audio/tts/e1_1.ogg")).toBe(true);
    expect(isAudioPath("script/e1_1.md")).toBe(false);
    expect(isSharedPath("audio/tts/e1_1.ogg")).toBe(true);
    expect(isSharedPath("notes/idea.md")).toBe(true);
    expect(isSharedPath("structure/e1_1.md")).toBe(false);
  });

  it("syncs cast portraits only from Media, as binary", () => {
    expect(isSyncablePath("media/characters/nora.png")).toBe(true);
    expect(isSyncablePath("media/characters/nora.jpg")).toBe(true);
    expect(isSyncablePath("media/backgrounds/station.png")).toBe(false);
    expect(isSyncablePath("media/audio/theme.ogg")).toBe(false);
    expect(isSyncablePath("media/characters/nora.txt")).toBe(false);
    expect(isBinaryPath("media/characters/nora.png")).toBe(true);
    expect(isBinaryPath("audio/tts/e1_1.ogg")).toBe(true);
    expect(isBinaryPath("script/e1_1.md")).toBe(false);
    expect(isSharedPath("media/characters/nora.png")).toBe(true);
  });

  it("keeps resolved reading notes local and out of sync", () => {
    expect(isResolvedNote("notes/a.md", "---\nstatus: done\n---\n\n# A\n")).toBe(true);
    expect(isResolvedNote("notes/a.md", "---\nstatus: \"done\"\n---\n\n# A\n")).toBe(true);
    expect(isResolvedNote("notes/a.md", "---\nstatus: open\n---\n\n# A\n")).toBe(false);
    expect(isResolvedNote("notes/quick-capture.md", "# Quick capture\n")).toBe(false);
    expect(isResolvedNote("script/c1_01.md", "---\nstatus: done\n---\n")).toBe(false);
  });

  it("keeps the clear missing-base message", () => {
    expect(BASE_FOLDER_MISSING_MESSAGE).toBe(
      "La carpeta base no existe en el servidor. Revisá la ruta.",
    );
  });
});
