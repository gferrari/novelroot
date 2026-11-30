import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetProject,
  parentProjectPath,
  projectNameFromPath,
  readRecentProjects,
  reconcileRecentProjects,
  rememberProject,
} from "./projects";
import { projectIdentity } from "./tauri";

vi.mock("./tauri", () => ({ projectIdentity: vi.fn() }));

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.mocked(projectIdentity).mockImplementation(async (path) =>
    path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(),
  );
});

describe("recent projects", () => {
  it("moves an existing project to the top without duplicating it", () => {
    rememberProject("C:\\Stories\\Example", "Example");
    rememberProject("C:\\Stories\\Other", "Other");
    const updated = rememberProject("c:/stories/example", "Example actualizado");

    expect(updated).toHaveLength(2);
    expect(updated[0]).toMatchObject({
      path: "c:/stories/example",
      name: "Example actualizado",
    });
    expect(readRecentProjects()[0].name).toBe("Example actualizado");
  });

  it("deduplicates junction aliases by canonical identity", async () => {
    rememberProject("D:\\Projects\\novelroot\\workspaces\\example", "Example", "d:/projects/novelroot-alias/workspaces/example");
    rememberProject("D:\\Projects\\novelroot-alias\\workspaces\\example", "Example", "d:/projects/novelroot-alias/workspaces/example");

    expect(readRecentProjects()).toHaveLength(1);
    vi.mocked(projectIdentity).mockResolvedValue("d:/projects/novelroot-alias/workspaces/example");
    localStorage.setItem(
      "novelroot.recentProjects",
      JSON.stringify([
        { path: "D:\\Projects\\novelroot\\workspaces\\example", name: "Example", lastOpened: 2 },
        { path: "D:\\Projects\\novelroot-alias\\workspaces\\example", name: "Example", lastOpened: 1 },
      ]),
    );

    const reconciled = await reconcileRecentProjects();
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0].path).toContain("novelroot");
  });

  it("keeps only the eight most recent projects", () => {
    for (let index = 0; index < 12; index += 1) {
      rememberProject(`C:\\Stories\\Project-${index}`);
    }
    expect(readRecentProjects()).toHaveLength(8);
    expect(readRecentProjects()[0].name).toBe("Project-11");
  });

  it("forgets a project without touching any other entry", () => {
    rememberProject("C:\\Stories\\Example");
    rememberProject("C:\\Stories\\Other");
    const updated = forgetProject("C:\\Stories\\Example");

    expect(updated).toHaveLength(1);
    expect(updated[0].name).toBe("Other");
    expect(readRecentProjects()).toHaveLength(1);
  });

  it("derives names and parent paths on Windows and POSIX", () => {
    expect(projectNameFromPath("C:\\Stories\\Example")).toBe("Example");
    expect(projectNameFromPath("/home/ana/Stories/Other")).toBe("Other");
    expect(parentProjectPath("C:\\Stories\\Example")).toBe("C:/Stories");
    expect(parentProjectPath("/home/ana/Stories/Other")).toBe("/home/ana/Stories");
  });
});
