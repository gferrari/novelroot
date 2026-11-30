import {
  buildScriptPrintDocument,
  type ScriptPrintDocument,
  type ScriptPrintSourceScene,
} from "../../../core/src/scriptPrint.ts";
import type { Locale } from "../i18n/context";
import { parseScriptForReading } from "./scriptReader";
import { listEntities } from "./schema/entity";
import { SCENE_SCHEMA } from "./schema/schemas";
import { readText } from "./tauri";
import { loadWorkspaceName } from "./workspaceInfo";

/** Builds the full reader-facing manuscript from the current files on disk. */
export async function loadScriptPrintDocument(
  workspace: string,
  options: { locale?: Locale; fallbackTitle?: string } = {},
): Promise<ScriptPrintDocument> {
  const [scenes, title] = await Promise.all([
    listEntities(`${workspace}/structure`, SCENE_SCHEMA),
    loadWorkspaceName(workspace),
  ]);

  const scripted = (
    await Promise.all(
      scenes.map(async (scene): Promise<ScriptPrintSourceScene | null> => {
        try {
          const doc = await readText(`${workspace}/script/${scene.id}.md`);
          return {
            id: scene.id,
            title: scene.title,
            chapter: String(scene.values.chapter ?? ""),
            location: String(scene.values.location ?? ""),
            time: String(scene.values.time ?? ""),
            blocks: parseScriptForReading(doc.content),
          };
        } catch {
          return null;
        }
      }),
    )
  ).filter((scene): scene is ScriptPrintSourceScene => scene !== null);

  return buildScriptPrintDocument({
    title,
    scenes: scripted,
    locale: options.locale,
    fallbackTitle: options.fallbackTitle,
  });
}
