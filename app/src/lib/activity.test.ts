import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activityRelativePath,
  latestActivity,
  noteExternalChange,
  recordActivity,
  setActivityWorkspace,
} from "./activity";
import { saveText } from "./tauri";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const WORKSPACE = "D:/Novelas/Mi novela";
const SCENE = "D:\\Novelas\\Mi novela\\script\\e1_3.md";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: {},
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });
  setActivityWorkspace(WORKSPACE);
});

afterEach(() => {
  setActivityWorkspace(null);
  vi.unstubAllGlobals();
});

describe("app activity adapter", () => {
  it("registra un guardado de archivo como user con el mtime real", async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ kind: "saved", mtimeMs: 77, backup: null })
      .mockResolvedValueOnce(undefined);

    await saveText(SCENE, "texto", 1);

    expect(invoke).toHaveBeenNthCalledWith(1, "save_text", {
      path: SCENE,
      content: "texto",
      expectedMtimeMs: 1,
    });
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      "append_activity",
      expect.objectContaining({
        workspace: WORKSPACE,
        path: "script/e1_3.md",
        actor: "user",
        action: "save",
        mtimeMs: 77,
        at: expect.any(String),
      }),
    );
  });

  it("un fallo del log no rompe el guardado principal", async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ kind: "saved", mtimeMs: 88, backup: null })
      .mockRejectedValueOnce(new Error("log bloqueado"));

    await expect(saveText(SCENE, "texto", 1)).resolves.toMatchObject({
      kind: "saved",
      mtimeMs: 88,
    });
  });

  it("registra un cambio externo sólo cuando el mtime es más nuevo", async () => {
    const log = `${JSON.stringify({
      v: 1,
      path: "script/e1_3.md",
      at: "2026-11-27T10:30:00Z",
      actor: "agent",
      action: "edit",
      mtime: 100,
    })}\n`;
    vi.mocked(invoke)
      .mockResolvedValueOnce(log)
      .mockResolvedValueOnce(undefined);

    const entry = await noteExternalChange(SCENE, 200);

    expect(entry).toMatchObject({
      path: "script/e1_3.md",
      actor: "external",
      action: "external",
      mtime: 200,
    });
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      "append_activity",
      expect.objectContaining({
        path: "script/e1_3.md",
        actor: "external",
        action: "external",
        mtimeMs: 200,
      }),
    );
  });

  it("no duplica el evento externo cuando el archivo ya está registrado", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(
      `${JSON.stringify({
        v: 1,
        path: "script/e1_3.md",
        at: "2026-11-27T10:30:00Z",
        actor: "external",
        action: "external",
        mtime: 200,
      })}\n`,
    );

    expect(await noteExternalChange(SCENE, 200)).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("rechaza rutas fuera del workspace y el propio log", async () => {
    expect(activityRelativePath("D:/Otro/script/e1_3.md")).toBeNull();
    expect(activityRelativePath(`${WORKSPACE}/.novelroot/activity.jsonl`)).toBeNull();
    expect(await recordActivity("D:/Otro/script/e1_3.md", "user", "save")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("lee el último evento de un archivo desde el log", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(
      [
        JSON.stringify({
          v: 1,
          path: "script/other.md",
          at: "2026-11-27T10:30:00Z",
          actor: "user",
          action: "save",
          mtime: 10,
        }),
        "línea inválida",
        JSON.stringify({
          v: 1,
          path: "script/e1_3.md",
          at: "2026-11-27T10:31:00Z",
          actor: "user",
          action: "save",
          mtime: 20,
        }),
      ].join("\n"),
    );

    expect(await latestActivity(SCENE)).toMatchObject({
      path: "script/e1_3.md",
      actor: "user",
      action: "save",
      mtime: 20,
    });
  });
});
