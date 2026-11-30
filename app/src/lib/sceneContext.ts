import { normalizePath } from "../../../core/src/paths.ts";
import type { EntityValues } from "./schema/types";

export type SceneContextItem = {
  key: "location" | "locationDetail" | "time";
  value: string;
};

export function sceneContextItems(
  values: EntityValues,
  locationLabels: Readonly<Record<string, string>> = {},
): SceneContextItem[] {
  const location = String(values.location || "").trim();
  return [
    {
      key: "location",
      value: locationLabels[location] || location,
    },
    {
      key: "locationDetail",
      value: String(values.locationDetail || "").trim(),
    },
    {
      key: "time",
      value: String(values.time || "").trim(),
    },
  ];
}

export function sceneContextStorageKey(scenePath: string): string {
  return `novelroot.scene-context.v2.${encodeURIComponent(normalizePath(scenePath).toLowerCase())}`;
}

export function readSceneContextExpanded(
  storage: Pick<Storage, "getItem">,
  key: string,
): boolean {
  try {
    return storage.getItem(key) === "expanded";
  } catch {
    return false;
  }
}

export function writeSceneContextExpanded(
  storage: Pick<Storage, "setItem">,
  key: string,
  expanded: boolean,
): void {
  try {
    storage.setItem(key, expanded ? "expanded" : "collapsed");
  } catch {
    // A full/blocked localStorage must not prevent writing the novel.
  }
}
