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

async function service(): Promise<{ service: WorkspaceService; adapter: NodeWorkspaceFileSystem }> {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-config-"));
  const adapter = await NodeWorkspaceFileSystem.open(root);
  return { service: new WorkspaceService(adapter), adapter };
}

describe("AUD-014 MCP workspace configuration", () => {
  it("uses defaults only for a missing config file", async () => {
    const { service: workspace } = await service();
    await expect(workspace.config()).resolves.toEqual({});
    expect((await workspace.schemas()).scene.kind).toBe("scene");
  });

  it("rejects invalid JSON and non-object configuration", async () => {
    const { service: workspace } = await service();
    for (const content of ["{", "[]", "null"]) {
      await fs.writeFile(path.join(root, "novelroot.json"), content, "utf8");
      await expect(workspace.schemas()).rejects.toThrow(/configuración del proyecto/);
    }
  });

  it("propagates read errors instead of returning empty config", async () => {
    const { service: workspace, adapter } = await service();
    vi.spyOn(adapter, "read").mockRejectedValue(new Error("permission denied"));
    await expect(workspace.config()).rejects.toThrow("permission denied");
  });

  it("loads custom sections from valid configuration", async () => {
    const { service: workspace } = await service();
    await fs.writeFile(path.join(root, "novelroot.json"), JSON.stringify({
      customFields: { scene: [{ key: "return", heading: "Return", label: "Return", type: "text" }] },
    }), "utf8");
    expect((await workspace.schemas()).scene.sections.some((section) => section.key === "return")).toBe(true);
  });

  it("loads legacy novelmark.json when the canonical config is absent", async () => {
    const { service: workspace } = await service();
    await fs.writeFile(path.join(root, "novelmark.json"), JSON.stringify({
      customFields: { scene: [{ key: "legacy", heading: "Legacy", label: "Legacy", type: "text" }] },
    }), "utf8");
    expect((await workspace.schemas()).scene.sections.some((section) => section.key === "legacy")).toBe(true);
  });
});
