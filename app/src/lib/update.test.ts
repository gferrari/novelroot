import { describe, expect, it } from "vitest";
import { compareVersions, isNewerVersion } from "./update";

describe("update versions", () => {
  it("orders releases by their numbers", () => {
    expect(compareVersions("0.1.0", "0.1.0")).toBe(0);
    expect(compareVersions("0.2.0", "0.1.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("v0.1.1", "0.1.0")).toBeGreaterThan(0);
  });

  it("treats a prerelease as older than its release", () => {
    expect(compareVersions("0.1.0", "0.1.0-alpha.2")).toBeGreaterThan(0);
    expect(compareVersions("0.1.0-alpha.2", "0.1.0")).toBeLessThan(0);
  });

  it("orders prereleases by their trailing number", () => {
    expect(isNewerVersion("0.1.0-alpha.3", "0.1.0-alpha.2")).toBe(true);
    expect(isNewerVersion("0.1.0-alpha.2", "0.1.0-alpha.2")).toBe(false);
    expect(isNewerVersion("0.1.0-alpha.1", "0.1.0-alpha.2")).toBe(false);
  });
});
