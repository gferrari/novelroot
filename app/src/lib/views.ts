import type { FolderId } from "../../../core/src/schema/types.ts";

export type { FolderId } from "../../../core/src/schema/types.ts";

export const VIEW_IDS = ["home", "bible", "structure", "script", "cast", "locations", "documents", "notes", "media"] as const;
export type ViewId = (typeof VIEW_IDS)[number];

/**
 * Seven content views plus Home. A tab owns one or more folders;
 * every folder has exactly one owning tab (S24, amended by Media).
 */
export const VIEW_FOLDERS: Record<Exclude<ViewId, "home">, FolderId[]> = {
  bible: ["bible"],
  structure: ["structure"],
  script: ["script"],
  cast: ["cast", "style"],
  locations: ["locations"],
  documents: ["documents"],
  notes: ["notes"],
  media: ["media"],
};

export function viewForFolder(folder: string): Exclude<ViewId, "home"> | null {
  for (const view of Object.keys(VIEW_FOLDERS) as Exclude<ViewId, "home">[]) {
    if (VIEW_FOLDERS[view].includes(folder as FolderId)) return view;
  }
  return null;
}

export function viewForPath(path: string): Exclude<ViewId, "home"> | null {
  const parts = path.split(/[\\/]/);
  const folder = parts.length >= 2 ? parts[parts.length - 2] : "";
  return viewForFolder(folder);
}
