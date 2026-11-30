import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { revealProject } from "./projectExplorer";
import { isDesktop } from "./tauri";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./tauri", () => ({ isDesktop: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("revealProject", () => {
  it("does nothing in the browser preview", async () => {
    vi.mocked(isDesktop).mockReturnValue(false);
    await expect(revealProject("example")).resolves.toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("opens a validated project folder through the Rust command", async () => {
    vi.mocked(isDesktop).mockReturnValue(true);
    vi.mocked(invoke).mockResolvedValue(undefined);
    await expect(revealProject("D:/Novelas/Example")).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("open_project_folder", { path: "D:/Novelas/Example" });
  });

  it("surfaces native opener failures", async () => {
    vi.mocked(isDesktop).mockReturnValue(true);
    vi.mocked(invoke).mockRejectedValue(new Error("Explorer unavailable"));
    await expect(revealProject("D:/Novelas/Example")).rejects.toThrow("Explorer unavailable");
  });
});
