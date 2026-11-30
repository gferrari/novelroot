import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { copyMcpPrompt, prepareMcp, writeMcpSession } from "./mcp";
import { isDesktop } from "./tauri";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./tauri", () => ({ isDesktop: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("MCP activation", () => {
  it("is unavailable in the browser preview", async () => {
    vi.mocked(isDesktop).mockReturnValue(false);
    await expect(prepareMcp("D:/Novelas/Example")).rejects.toThrow("app de escritorio");
    await expect(copyMcpPrompt("prompt")).rejects.toThrow("app de escritorio");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("checks the bundled sidecar and builds the client prompt", async () => {
    vi.mocked(isDesktop).mockReturnValue(true);
    vi.mocked(invoke).mockResolvedValue({
      command: "C:\\Program Files\\NovelRoot\\novelroot-mcp.exe",
      workspace: "D:\\Novelas\\Mi novela",
      version: "0.1.0",
    });

    const prepared = await prepareMcp("D:\\Novelas\\Mi novela");
    expect(invoke).toHaveBeenCalledWith("inspect_mcp", { workspace: "D:\\Novelas\\Mi novela" });
    expect(prepared.version).toBe("0.1.0");
    expect(prepared.config.mcpServers.novelroot).toEqual({
      command: "C:\\Program Files\\NovelRoot\\novelroot-mcp.exe",
      args: [],
      env: { NOVELROOT_WORKSPACE: "D:\\Novelas\\Mi novela" },
    });
    expect(prepared.prompt).toContain("NOVELROOT_WORKSPACE");
  });

  it("copies the prompt through the desktop boundary", async () => {
    vi.mocked(isDesktop).mockReturnValue(true);
    vi.mocked(invoke).mockResolvedValue(undefined);
    await copyMcpPrompt("prompt de MCP");
    expect(invoke).toHaveBeenCalledWith("copy_to_clipboard", { text: "prompt de MCP" });
  });

  it("publishes the app lifecycle marker for the sidecar", async () => {
    vi.mocked(isDesktop).mockReturnValue(true);
    vi.mocked(invoke).mockResolvedValue(undefined);
    await writeMcpSession("D:\\Novelas\\Mi novela", true);
    expect(invoke).toHaveBeenCalledWith("write_mcp_session", {
      workspace: "D:\\Novelas\\Mi novela",
      active: true,
    });
  });
});
