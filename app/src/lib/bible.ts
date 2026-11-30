import { buildValues, parseEntity } from "../../../core/src/document.ts";
import { BIBLE_SCHEMA } from "../../../core/src/schema/schemas.ts";
import { readText } from "./tauri";

export const BIBLE_ID = "biblia";

export function biblePath(workspace: string): string {
  return `${workspace}/bible/${BIBLE_ID}.md`;
}

export async function loadBibleSynopsis(workspace: string): Promise<string> {
  try {
    const doc = await readText(biblePath(workspace));
    const values = buildValues(parseEntity(doc.content), BIBLE_SCHEMA, BIBLE_ID);
    return String(values.synopsis ?? "").trim();
  } catch {
    return "";
  }
}
