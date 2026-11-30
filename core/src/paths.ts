export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  const collapsed = slashed.replace(/\/{2,}/g, "/");
  if (collapsed === "/") return collapsed;
  return collapsed.replace(/\/+$/, "");
}

export function pathComparisonKey(path: string): string {
  return normalizePath(path).toLowerCase();
}

export function pathsEqual(first: string, second: string): boolean {
  return pathComparisonKey(first) === pathComparisonKey(second);
}

export function isPathWithin(root: string, candidate: string): boolean {
  const normalizedRoot = pathComparisonKey(root);
  const normalizedCandidate = pathComparisonKey(candidate);
  const prefix = normalizedRoot.endsWith("/") ? normalizedRoot : `${normalizedRoot}/`;
  return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(prefix);
}

export type WorkspaceRelativePath = {
  path: string;
  segments: string[];
};

/** Portable lexical validation. Adapters must still resolve symlinks. */
export function parseWorkspaceRelativePath(input: string): WorkspaceRelativePath {
  if (!input || input.trim() !== input || /[\0-\x1f\x7f]/.test(input)) {
    throw new Error("La ruta debe ser relativa, estar limpia y no contener caracteres de control.");
  }
  const portable = input.replace(/\\/g, "/");
  if (
    portable.startsWith("/") ||
    /^[A-Za-z]:/.test(portable) ||
    portable.includes(":")
  ) {
    throw new Error("No se aceptan rutas absolutas ni rutas con unidad.");
  }
  const rawSegments = portable.split("/");
  if (rawSegments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("No se aceptan path traversal ni segmentos vacíos.");
  }
  return { path: rawSegments.join("/"), segments: rawSegments };
}

export function isSourcePath(relativePath: string): boolean {
  return parseWorkspaceRelativePath(relativePath).segments[0]?.toLowerCase() === "source";
}
