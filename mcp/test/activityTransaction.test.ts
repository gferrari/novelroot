import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compactActivityLog,
  parseActivityLog,
  serializeActivityEntry,
  serializeActivityLog,
  type ActivityEntry,
} from "../../core/src/activity.ts";
import { recordActivity } from "../src/activity.ts";
import { NodeWorkspaceFileSystem } from "../src/filesystem.ts";

let root: string;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function adapter(): Promise<NodeWorkspaceFileSystem> {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "novelroot-activity-transaction-"));
  await fs.mkdir(path.join(root, ".novelroot"), { recursive: true });
  return NodeWorkspaceFileSystem.open(root);
}

function entry(relativePath: string, minute: number): ActivityEntry {
  return {
    v: 1,
    path: relativePath,
    at: `2026-11-29T10:${String(minute).padStart(2, "0")}:00Z`,
    actor: "agent",
    action: "save",
  };
}

describe("AUD-019 activity append/compaction transaction", () => {
  it("serializes compact callbacks with concurrent appends", async () => {
    const filesystem = await adapter();
    const target = path.join(root, ".novelroot/activity.jsonl");
    await fs.writeFile(target, serializeActivityLog([entry("structure/a.md", 0), entry("structure/a.md", 1)]), "utf8");
    let active = 0;
    let maxActive = 0;
    const compact = async (content: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active -= 1;
      return serializeActivityLog(compactActivityLog(parseActivityLog(content)));
    };

    await Promise.all([
      filesystem.appendActivityLine(serializeActivityEntry(entry("structure/b.md", 2)), compact),
      filesystem.appendActivityLine(serializeActivityEntry(entry("structure/c.md", 3)), compact),
    ]);

    const entries = parseActivityLog(await fs.readFile(target, "utf8"));
    expect(maxActive).toBe(1);
    expect(entries.map((item) => item.path).sort()).toEqual(["structure/a.md", "structure/b.md", "structure/c.md"]);
    expect(entries[0].at).toBe(entry("structure/a.md", 1).at);
  });

  it("keeps every concurrent recordActivity entry when compaction is triggered", async () => {
    const filesystem = await adapter();
    const target = path.join(root, ".novelroot/activity.jsonl");
    await fs.writeFile(target, serializeActivityLog(Array.from({ length: 2000 }, () => entry("structure/a.md", 0))), "utf8");

    await Promise.all(Array.from({ length: 12 }, (_, index) =>
      recordActivity(filesystem, `structure/${index}.md`, "agent", "save", index + 1),
    ));

    const entries = parseActivityLog(await fs.readFile(target, "utf8"));
    expect(entries).toHaveLength(13);
    expect(new Set(entries.map((item) => item.path))).toEqual(new Set([
      "structure/a.md",
      ...Array.from({ length: 12 }, (_, index) => `structure/${index}.md`),
    ]));
  });
});
