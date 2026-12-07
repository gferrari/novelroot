import {
  buildMatrixIndex,
  matrixSceneValues,
  speakerAliasesFromConfig,
  type MatrixIndex,
  type MatrixScriptInput,
} from "../../../core/src/matrices.ts";
import { parseMediaIndex } from "../../../core/src/media.ts";
import { parseWorkspaceConfig } from "../../../core/src/schema/workspaceSchemas.ts";
import { listEntities } from "./schema/entity";
import { readWorkspaceConfigDocument } from "./schema/workspaceConfig";
import type { WorkspaceSchemas } from "./schema/workspaceSchemas";
import { listDir, readText } from "./tauri";

export type MatrixWorkspaceData = {
  index: MatrixIndex;
  scriptCount: number;
};

function relativePath(workspace: string, path: string): string {
  const relative = path.startsWith(workspace)
    ? path.slice(workspace.length).replace(/^[\\/]/, "")
    : path;
  return relative.replace(/\\/g, "/");
}

function idOf(path: string): string {
  return path.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "";
}

/**
 * Reads the workspace through the app filesystem and derives the same
 * matrices the MCP exposes. No file is written: the index lives in memory.
 */
export async function loadMatrixWorkspaceData(
  workspace: string,
  schemas: WorkspaceSchemas,
): Promise<MatrixWorkspaceData> {
  const scriptFolder = schemas.scene.folder.replace(/structure$/, "script");
  const [scenes, cast, notes, locations, scriptEntries, mediaDoc, configDoc] = await Promise.all([
    listEntities(`${workspace}/${schemas.scene.folder}`, schemas.scene),
    listEntities(`${workspace}/${schemas.character.folder}`, schemas.character).catch(() => []),
    listEntities(`${workspace}/${schemas.note.folder}`, schemas.note).catch(() => []),
    listEntities(`${workspace}/${schemas.location.folder}`, schemas.location).catch(() => []),
    listDir(`${workspace}/${scriptFolder}`).catch(() => []),
    readText(`${workspace}/media/index.json`).catch(() => null),
    readWorkspaceConfigDocument(workspace),
  ]);

  const scriptDocs = await Promise.all(
    scriptEntries
      .filter((entry) => !entry.isDir && entry.name.endsWith(".md"))
      .map(async (entry) => {
        try {
          return { entry, doc: await readText(entry.path) };
        } catch {
          return null;
        }
      }),
  );

  const scripts: MatrixScriptInput[] = [];
  for (const item of scriptDocs) {
    if (!item) continue;
    scripts.push({
      sceneId: idOf(item.entry.name),
      path: relativePath(workspace, item.entry.path),
      content: item.doc.content,
    });
  }

  let media: { id: string; kind: string }[] | undefined;
  if (mediaDoc) {
    try {
      media = parseMediaIndex(mediaDoc.content).assets.map((asset) => ({
        id: asset.id,
        kind: asset.kind,
      }));
    } catch {
      media = undefined;
    }
  }

  const speakerAliases = configDoc
    ? speakerAliasesFromConfig(
        (parseWorkspaceConfig(configDoc.content) as { speakerAliases?: unknown }).speakerAliases,
      )
    : {};

  const index = buildMatrixIndex({
    scenes: scenes.map((scene) => ({
      id: scene.id,
      path: relativePath(workspace, scene.path),
      values: matrixSceneValues(scene.values, scene.id),
    })),
    scripts,
    cast: cast.map((entry) => ({
      id: entry.id,
      name: String(entry.values.name || entry.id),
    })),
    notes: notes.map((entry) => ({
      id: entry.id,
      title: entry.title,
      target: String(entry.values.target ?? ""),
      status: String(entry.values.status ?? "open"),
      anchorLine: entry.values.anchorLine as number | string | undefined,
      anchorText: String(entry.values.anchorText ?? ""),
      body: String(entry.values.body ?? ""),
    })),
    locations: locations.map((entry) => ({
      id: entry.id,
      name: String(entry.values.name || entry.id),
    })),
    media,
    speakerAliases,
  });

  return { index, scriptCount: scripts.length };
}
