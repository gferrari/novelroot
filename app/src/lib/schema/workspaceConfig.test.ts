import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError } from "../backendError";
import { SCENE_SCHEMA } from "./schemas";
import { loadWorkspaceSchemas } from "./workspaceSchemas";

const io = vi.hoisted(() => ({ readText: vi.fn() }));
vi.mock("../tauri", () => io);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AUD-014 workspace configuration loading", () => {
  it("uses defaults only when novelroot.json is absent", async () => {
    io.readText.mockRejectedValue(new BackendError("notFound", "missing"));
    const schemas = await loadWorkspaceSchemas("workspace");
    expect(schemas.scene).toBe(SCENE_SCHEMA);
  });

  it("loads legacy novelmark.json when the canonical config is absent", async () => {
    io.readText
      .mockRejectedValueOnce(new BackendError("notFound", "missing canonical"))
      .mockResolvedValueOnce({
        path: "workspace/novelmark.json",
        content: JSON.stringify({ customFields: { scene: [{ key: "legacy", heading: "Legacy", label: "Legacy", type: "text" }] } }),
        mtimeMs: 1,
        size: 10,
      });
    const schemas = await loadWorkspaceSchemas("workspace");
    expect(schemas.scene.sections.some((section) => section.key === "legacy")).toBe(true);
  });

  it("rejects invalid JSON instead of silently using defaults", async () => {
    io.readText.mockResolvedValue({ path: "workspace/novelroot.json", content: "{", mtimeMs: 1, size: 1 });
    await expect(loadWorkspaceSchemas("workspace")).rejects.toMatchObject({ code: "configInvalid" });
  });

  it("rejects valid JSON that is not an object", async () => {
    io.readText.mockResolvedValue({ path: "workspace/novelroot.json", content: "[]", mtimeMs: 1, size: 2 });
    await expect(loadWorkspaceSchemas("workspace")).rejects.toMatchObject({ code: "configInvalid" });
  });

  it("propagates read failures without replacing them with defaults", async () => {
    const failure = new BackendError("readFailed", "denied");
    io.readText.mockRejectedValue(failure);
    await expect(loadWorkspaceSchemas("workspace")).rejects.toBe(failure);
  });

  it("loads custom sections from a valid object", async () => {
    io.readText.mockResolvedValue({
      path: "workspace/novelroot.json",
      content: JSON.stringify({ customFields: { scene: [{ key: "return", heading: "Return", label: "Return", type: "text" }] } }),
      mtimeMs: 1,
      size: 10,
    });
    const schemas = await loadWorkspaceSchemas("workspace");
    expect(schemas.scene.sections.some((section) => section.key === "return")).toBe(true);
  });
});
