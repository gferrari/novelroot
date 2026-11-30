import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/useI18n";
import { useBackendErrorFormatter } from "./useBackendError";
import { createWorkspaceRequestGeneration } from "../lib/workspaceRequestGeneration";
import type { MediaAsset } from "../../../core/src/media.ts";
import {
  MediaIndexConflictError,
  archiveAsset,
  importMediaFile,
  loadMediaLibrary,
  replaceMediaFile,
  saveMediaMetadata,
  type MediaImportSpec,
  type MediaLibrarySnapshot,
} from "../lib/media";

const EMPTY: MediaLibrarySnapshot = {
  assets: [],
  index: { v: 1, assets: [] },
  indexDoc: null,
  rebuilt: false,
};

export function useMediaLibrary(workspace: string) {
  const { locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [snapshot, setSnapshot] = useState<MediaLibrarySnapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const requestsRef = useRef(createWorkspaceRequestGeneration(workspace));
  if (requestsRef.current.workspace !== workspace) {
    requestsRef.current.setWorkspace(workspace);
  }

  const refresh = useCallback(async () => {
    const targetWorkspace = workspace;
    const generation = requestsRef.current.begin();
    const isCurrent = () => requestsRef.current.isCurrent(targetWorkspace, generation);
    setLoading(true);
    setBusy(false);
    setError(null);
    setConflict(false);
    try {
      const next = await loadMediaLibrary(targetWorkspace, localeRef.current);
      if (isCurrent()) setSnapshot(next);
    } catch (reason) {
      if (isCurrent()) setError(errorMessage(reason));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [errorMessage, workspace]);

  useEffect(() => {
    setSnapshot(EMPTY);
    void refresh();
  }, [refresh]);

  const run = useCallback(async <T,>(
    workspace: string,
    operation: (isCurrent: () => boolean) => Promise<T>,
  ): Promise<T | null> => {
    const targetWorkspace = workspace;
    const generation = requestsRef.current.begin();
    const isCurrent = () => requestsRef.current.isCurrent(targetWorkspace, generation);
    if (!isCurrent()) return null;
    setLoading(false);
    setBusy(true);
    setError(null);
    setConflict(false);
    try {
      const result = await operation(isCurrent);
      return isCurrent() ? result : null;
    } catch (reason) {
      if (isCurrent()) {
        setError(errorMessage(reason));
        setConflict(reason instanceof MediaIndexConflictError);
      }
      return null;
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }, [errorMessage]);

  const importFile = useCallback(
    (file: File, spec: MediaImportSpec) =>
      run(workspace, async (isCurrent) => {
        const result = await importMediaFile(workspace, snapshot, file, spec);
        if (isCurrent()) setSnapshot(result.snapshot);
        return result.asset;
      }),
    [run, snapshot, workspace],
  );

  const replaceFile = useCallback(
    (asset: MediaAsset, file: File) =>
      run(workspace, async (isCurrent) => {
        const next = await replaceMediaFile(workspace, snapshot, asset, file);
        if (isCurrent()) setSnapshot(next);
        return true;
      }),
    [run, snapshot, workspace],
  );

  const updateMetadata = useCallback(
    (asset: MediaAsset) =>
      run(workspace, async (isCurrent) => {
        const next = await saveMediaMetadata(workspace, snapshot, asset);
        if (isCurrent()) setSnapshot(next);
        return true;
      }),
    [run, snapshot, workspace],
  );

  const archive = useCallback(
    (asset: MediaAsset) =>
      run(workspace, async (isCurrent) => {
        const next = await archiveAsset(workspace, snapshot, asset);
        if (isCurrent()) setSnapshot(next);
        return true;
      }),
    [run, snapshot, workspace],
  );

  return {
    assets: snapshot.assets,
    index: snapshot.index,
    indexDoc: snapshot.indexDoc,
    rebuilt: snapshot.rebuilt,
    loading,
    busy,
    error,
    conflict,
    refresh,
    importFile,
    replaceFile,
    updateMetadata,
    archive,
  };
}
