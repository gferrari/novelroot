import {
  headingText,
  replaceFirstHeading,
} from "../../../core/src/scriptTitle.ts";
import { readText, saveText } from "./tauri";
import { BackendError } from "./backendError";
import { beginOwnWrite, finishOwnWrite } from "./openFileWatcher";

export {
  firstHeading,
  guardScriptHeadingChange,
  headingText,
  replaceFirstHeading,
  scenePathForScript,
} from "../../../core/src/scriptTitle.ts";

type ScriptTitleIO = {
  readText: typeof readText;
  saveText: typeof saveText;
};

const defaultIO: ScriptTitleIO = { readText, saveText };

/**
 * The scene title owns the script H1. On a race, re-read and retry so external
 * body edits survive; never replace the whole script with a stale buffer.
 */
export async function syncScriptHeading(
  scriptPath: string,
  title: string,
  io: ScriptTitleIO = defaultIO,
): Promise<void> {
  const heading = headingText(title);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    beginOwnWrite(scriptPath);
    try {
      const disk = await io.readText(scriptPath);
      const content = replaceFirstHeading(disk.content, heading);
      if (content === disk.content) return;
      const outcome = await io.saveText(scriptPath, content, disk.mtimeMs);
      if (outcome.kind === "saved") return;
    } finally {
      finishOwnWrite(scriptPath);
    }
  }
  throw new BackendError(
    "scriptTitleConflict",
    "No se pudo actualizar el título del guion: volvió a cambiar en disco.",
  );
}
