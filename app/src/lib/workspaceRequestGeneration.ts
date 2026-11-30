export type WorkspaceRequestGeneration = {
  readonly workspace: string;
  setWorkspace: (workspace: string) => boolean;
  begin: () => number;
  isCurrent: (workspace: string, generation: number) => boolean;
};

/** Invalidates every in-flight read or mutation when its workspace changes. */
export function createWorkspaceRequestGeneration(initialWorkspace: string): WorkspaceRequestGeneration {
  let workspace = initialWorkspace;
  let generation = 0;
  return {
    get workspace() {
      return workspace;
    },
    setWorkspace(nextWorkspace) {
      if (workspace === nextWorkspace) return false;
      workspace = nextWorkspace;
      generation += 1;
      return true;
    },
    begin() {
      generation += 1;
      return generation;
    },
    isCurrent(targetWorkspace, targetGeneration) {
      return workspace === targetWorkspace && generation === targetGeneration;
    },
  };
}
