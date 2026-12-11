import { useCallback, useEffect, useState } from "react";
import { parseMediaIndex } from "../../../core/src/media.ts";
import { listDir, readText } from "../lib/tauri";

export type WorkspaceCounts = {
  bible: number;
  structure: number;
  script: number;
  cast: number;
  locations: number;
  documents: number;
  notes: number;
  media: number;
};

const EMPTY: WorkspaceCounts = {
  bible: 0,
  structure: 0,
  script: 0,
  cast: 0,
  locations: 0,
  documents: 0,
  notes: 0,
  media: 0,
};

async function count(path: string): Promise<number> {
  try {
    const entries = await listDir(path);
    return entries.filter((entry) => !entry.isDir && entry.name.endsWith(".md")).length;
  } catch {
    return 0;
  }
}

async function countAssetFiles(path: string): Promise<number> {
  try {
    const entries = await listDir(path);
    let total = 0;
    for (const entry of entries) {
      if (!entry.isDir && /\.(?:png|jpe?g|webp|gif|ogg|mp3|wav|m4a|aac|flac|opus|webm)$/i.test(entry.name)) {
        total += 1;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

async function countMedia(workspace: string): Promise<number> {
  try {
    const doc = await readText(`${workspace}/media/index.json`);
    return parseMediaIndex(doc.content).assets.length;
  } catch {
    const [backgrounds, characters, audio] = await Promise.all([
      countAssetFiles(`${workspace}/media/backgrounds`),
      countAssetFiles(`${workspace}/media/characters`),
      countAssetFiles(`${workspace}/media/audio`),
    ]);
    return backgrounds + characters + audio;
  }
}

export function useWorkspaceCounts(workspace: string | null) {
  const [counts, setCounts] = useState<WorkspaceCounts>(EMPTY);

  const refresh = useCallback(async () => {
    if (!workspace) {
      setCounts(EMPTY);
      return;
    }
    const [bible, structure, script, cast, locations, documents, notes, media] = await Promise.all([
      count(`${workspace}/bible`),
      count(`${workspace}/structure`),
      count(`${workspace}/script`),
      count(`${workspace}/cast`),
      count(`${workspace}/locations`),
      count(`${workspace}/documents`),
      count(`${workspace}/notes`),
      countMedia(workspace),
    ]);
    setCounts({ bible, structure, script, cast, locations, documents, notes, media });
  }, [workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onChange = () => void refresh();
    window.addEventListener("novelroot:workspace-changed", onChange);
    return () => window.removeEventListener("novelroot:workspace-changed", onChange);
  }, [refresh]);

  return { counts, refresh };
}
