import { normalizePath, pathComparisonKey } from "../../../core/src/paths.ts";
import { projectIdentity } from "./tauri";

export type RecentProject = {
  path: string;
  name: string;
  lastOpened: number;
  /** Canonical filesystem identity; resolves junctions and equivalent paths. */
  key?: string;
};

const STORAGE_KEY = "novelroot.recentProjects";
const MAX_RECENT = 8;

function storage(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

function pathKey(path: string): string {
  return pathComparisonKey(path);
}

export function recentProjectKey(project: RecentProject): string {
  return project.key || pathKey(project.path);
}

export function projectNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "Proyecto";
}

export function parentProjectPath(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf("/");
  if (index <= 0) return normalized;
  return normalized.slice(0, index);
}

function uniqueRecent(projects: RecentProject[]): RecentProject[] {
  const seen = new Set<string>();
  return projects
    .slice()
    .sort((a, b) => b.lastOpened - a.lastOpened)
    .filter((project) => {
      const key = recentProjectKey(project);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_RECENT);
}

export function readRecentProjects(): RecentProject[] {
  const store = storage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return uniqueRecent(
      parsed.filter(
        (item): item is RecentProject =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RecentProject).path === "string" &&
          typeof (item as RecentProject).name === "string" &&
          typeof (item as RecentProject).lastOpened === "number" &&
          ((item as RecentProject).key === undefined ||
            typeof (item as RecentProject).key === "string"),
      ),
    );
  } catch {
    return [];
  }
}

function persist(projects: RecentProject[]): void {
  storage()?.setItem(STORAGE_KEY, JSON.stringify(projects));
}

export function rememberProject(
  path: string,
  name?: string,
  identity?: string,
): RecentProject[] {
  const projects = readRecentProjects();
  const key = identity?.trim() || pathKey(path);
  const existing = projects.find((project) => recentProjectKey(project) === key);
  const next: RecentProject = {
    path,
    name: name?.trim() || existing?.name || projectNameFromPath(path),
    lastOpened: Date.now(),
    key,
  };
  const updated = [
    next,
    ...projects.filter((project) => recentProjectKey(project) !== key),
  ].slice(0, MAX_RECENT);
  persist(updated);
  return updated;
}

/** Migrates old entries and collapses junctions/aliases of the same folder. */
export async function reconcileRecentProjects(): Promise<RecentProject[]> {
  const projects = readRecentProjects();
  const resolved = await Promise.all(
    projects.map(async (project) => {
      try {
        return { ...project, key: await projectIdentity(project.path) };
      } catch {
        return { ...project, key: recentProjectKey(project) };
      }
    }),
  );
  const updated = uniqueRecent(resolved);
  persist(updated);
  return updated;
}

export function forgetProject(path: string): RecentProject[] {
  const key = pathKey(path);
  const updated = readRecentProjects().filter((project) => pathKey(project.path) !== key);
  persist(updated);
  return updated;
}
