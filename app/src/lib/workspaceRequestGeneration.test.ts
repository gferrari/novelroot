import { describe, expect, it } from "vitest";
import { createWorkspaceRequestGeneration } from "./workspaceRequestGeneration";

describe("AUD-009 workspace request generation", () => {
  it("invalidates an A load as soon as the workspace changes to B", () => {
    const requests = createWorkspaceRequestGeneration("A");
    const loadA = requests.begin();

    requests.setWorkspace("B");

    expect(requests.isCurrent("A", loadA)).toBe(false);
    expect(requests.workspace).toBe("B");
    const loadB = requests.begin();
    expect(requests.isCurrent("B", loadB)).toBe(true);
    expect(requests.isCurrent("A", loadA)).toBe(false);
  });

  it("keeps only the latest refresh for the same workspace", () => {
    const requests = createWorkspaceRequestGeneration("A");
    const first = requests.begin();
    const second = requests.begin();

    expect(requests.isCurrent("A", first)).toBe(false);
    expect(requests.isCurrent("A", second)).toBe(true);
  });

  it("lets a mutation invalidate an older load without accepting stale results", () => {
    const requests = createWorkspaceRequestGeneration("A");
    const load = requests.begin();
    const mutation = requests.begin();

    expect(requests.isCurrent("A", load)).toBe(false);
    expect(requests.isCurrent("A", mutation)).toBe(true);
    expect(requests.setWorkspace("A")).toBe(false);
    expect(requests.isCurrent("A", mutation)).toBe(true);
  });
});
