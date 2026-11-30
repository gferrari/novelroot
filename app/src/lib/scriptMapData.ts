import type { EntitySchema } from "./schema/types";
import { listEntities } from "./schema/entity";
import { listDir, readText } from "./tauri";
import { parseScript } from "./scriptBlocks";
import {
  scriptChoicesFromBlocks,
  scriptJumpsFromBlocks,
  scriptSetsFromBlocks,
  type SceneFlow,
  type ScriptMapScene,
  type ScriptMapScript,
} from "./scriptMap";

export type ScriptMapData = {
  scenes: ScriptMapScene[];
  scripts: ScriptMapScript[];
};

export async function loadScriptMapData(
  workspace: string,
  sceneSchema: EntitySchema,
  includeScripts = true,
): Promise<ScriptMapData> {
  const [sceneEntities, scriptEntries] = await Promise.all([
    listEntities(`${workspace}/structure`, sceneSchema),
    listDir(`${workspace}/script`).catch(() => []),
  ]);

  const scriptIds = new Set(
    scriptEntries
      .filter((entry) => !entry.isDir && entry.name.endsWith(".md"))
      .map((entry) => entry.name.replace(/\.md$/i, "")),
  );

  const scenes: ScriptMapScene[] = sceneEntities.map((scene) => {
    const flowValue = String(scene.values.flow ?? "").trim();
    const flow: SceneFlow =
      flowValue === "branch" || flowValue === "system" ? flowValue : "story";
    return {
      id: scene.id,
      title: scene.title,
      chapter: String(scene.values.chapter ?? ""),
      route: String(scene.values.route ?? ""),
      flow,
      checkpoint: String(scene.values.checkpoint ?? "").trim().toLowerCase() === "true",
      terminal: String(scene.values.terminal ?? "").trim().toLowerCase() === "true",
      cluster: String(scene.values.cluster ?? "").trim() || undefined,
      location: String(scene.values.location ?? ""),
      time: String(scene.values.time ?? ""),
      hasScript: scriptIds.has(scene.id),
    };
  });

  if (!includeScripts) return { scenes, scripts: [] };

  const scripts: ScriptMapScript[] = [];
  await Promise.all(
    [...scriptIds].map(async (sceneId) => {
      try {
        const doc = await readText(`${workspace}/script/${sceneId}.md`);
        const blocks = parseScript(doc.content).blocks;
        scripts.push({
          sceneId,
          choices: scriptChoicesFromBlocks(blocks),
          jumps: scriptJumpsFromBlocks(blocks),
          sets: scriptSetsFromBlocks(blocks),
        });
      } catch {
        // A map must still render when one script cannot be read.
        scripts.push({ sceneId, choices: [], jumps: [], sets: [] });
      }
    }),
  );

  return { scenes, scripts };
}
