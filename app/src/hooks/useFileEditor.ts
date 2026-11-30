import { useCallback, useEffect, useRef, useState } from "react";
import { noteExternalChange } from "../lib/activity";
import { useBackendErrorFormatter } from "./useBackendError";
import type { AutosaveResult } from "../lib/autosave";
import { normalizeEditorContent } from "../lib/editorContent";
import { useOpenFileWatcher } from "../lib/openFileWatcher";
import { readText, saveText } from "../lib/tauri";
import type { FileDoc } from "../lib/types";
import { useAutosave } from "./useAutosave";

export type SaveState = "idle" | "saving" | "saved" | "conflict" | "error";

export type FileEditor = {
  doc: FileDoc | null;
  content: string;
  setContent: (value: string) => void;
  dirty: boolean;
  state: SaveState;
  error: string | null;
  backup: string | null;
  loading: boolean;
  save: (force?: boolean) => Promise<void>;
  flush: () => Promise<AutosaveResult>;
  reload: () => Promise<void>;
  cancel: () => void;
  discard: () => void;
  wait: () => Promise<AutosaveResult | "skipped">;
};

export type UseFileEditorOptions = {
  autosave?: boolean;
  /** Reading cancels the debounce and disables automatic flushes. */
  paused?: boolean;
};

export function useFileEditor(
  path: string | null,
  options: UseFileEditorOptions = {},
): FileEditor {
  const errorMessage = useBackendErrorFormatter();
  const [doc, setDoc] = useState<FileDoc | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const loadId = useRef(0);
  const revision = useRef(0);
  const docRef = useRef(doc);
  const contentRef = useRef(content);
  const savedContentRef = useRef(savedContent);
  const dirtyRef = useRef(false);
  const stateRef = useRef(state);
  const loadingRef = useRef(loading);
  const cancelAutosave = useRef<() => void>(() => undefined);
  const flushAutosave = useRef<() => Promise<AutosaveResult>>(async () => "skipped");

  const updateState = useCallback((next: SaveState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const load = useCallback(
    async (target: string) => {
      cancelAutosave.current();
      const id = ++loadId.current;
      revision.current += 1;
      loadingRef.current = true;
      dirtyRef.current = false;
      docRef.current = null;
      contentRef.current = "";
      savedContentRef.current = "";
      setLoading(true);
      setError(null);
      setBackup(null);
      updateState("idle");
      setDoc(null);
      setContent("");
      setSavedContent("");

      try {
        const next = await readText(target);
        if (id !== loadId.current) return;
        const normalized = normalizeEditorContent(next.content);
        docRef.current = next;
        contentRef.current = normalized;
        savedContentRef.current = normalized;
        dirtyRef.current = false;
        setDoc(next);
        setContent(normalized);
        setSavedContent(normalized);
        void noteExternalChange(next.path, next.mtimeMs, true);
      } catch (reason) {
        if (id !== loadId.current) return;
        setError(errorMessage(reason));
        updateState("error");
      } finally {
        if (id === loadId.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    },
    [errorMessage, updateState],
  );

  useEffect(() => {
    if (!path) {
      loadId.current += 1;
      revision.current += 1;
      cancelAutosave.current();
      docRef.current = null;
      contentRef.current = "";
      savedContentRef.current = "";
      dirtyRef.current = false;
      loadingRef.current = false;
      setDoc(null);
      setContent("");
      setSavedContent("");
      setLoading(false);
      setError(null);
      setBackup(null);
      updateState("idle");
      return;
    }
    void load(path);
    return () => {
      cancelAutosave.current();
      void flushAutosave.current();
    };
  }, [load, path, updateState]);

  const watcher = useOpenFileWatcher({
    path,
    snapshot: () => ({
      doc: docRef.current,
      dirty: dirtyRef.current,
      blocked:
        loadingRef.current ||
        stateRef.current === "saving" ||
        stateRef.current === "conflict",
    }),
    onChange: (disk, change) => {
      void noteExternalChange(disk.path, disk.mtimeMs);
      if (change === "conflict") {
        cancelAutosave.current();
        updateState("conflict");
      } else {
        const current = docRef.current;
        if (current) void load(current.path);
      }
    },
  });

  const performSave = useCallback(
    async (force = false): Promise<AutosaveResult> => {
      const current = docRef.current;
      if (!current) return "skipped";
      const id = loadId.current;
      const snapshot = contentRef.current;
      updateState("saving");
      setError(null);
      watcher.beginWrite(current.path);

      try {
        const outcome = await saveText(current.path, snapshot, force ? null : current.mtimeMs);
        if (id !== loadId.current) return outcome.kind === "conflict" ? "conflict" : "saved";
        if (outcome.kind === "conflict") {
          cancelAutosave.current();
          updateState("conflict");
          return "conflict";
        }

        const nextDoc: FileDoc = {
          ...current,
          content: snapshot,
          mtimeMs: outcome.mtimeMs,
          size: snapshot.length,
        };
        docRef.current = nextDoc;
        savedContentRef.current = snapshot;
        dirtyRef.current = contentRef.current !== snapshot;
        setDoc(nextDoc);
        setSavedContent(snapshot);
        setBackup(outcome.backup);
        updateState("saved");
        return "saved";
      } catch (reason) {
        if (id === loadId.current) {
          setError(errorMessage(reason));
          updateState("error");
        }
        return "error";
      } finally {
        watcher.finishWrite(current.path);
      }
    },
    [errorMessage, updateState, watcher],
  );

  const autosave = useAutosave({
    enabled: options.autosave ?? false,
    paused: options.paused ?? false,
    inactive: false,
    save: performSave,
    dirty: () => dirtyRef.current,
    revision: () => revision.current,
    blocked: () => stateRef.current === "conflict",
  });
  cancelAutosave.current = autosave.cancel;
  flushAutosave.current = autosave.flush;

  const setEditorContent = useCallback(
    (value: string) => {
      revision.current += 1;
      contentRef.current = value;
      dirtyRef.current = docRef.current !== null && value !== savedContentRef.current;
      setContent(value);
      if (stateRef.current !== "saving" && stateRef.current !== "conflict") {
        setError(null);
        updateState("idle");
      }
      autosave.schedule();
    },
    [autosave, updateState],
  );

  const save = useCallback(async (force = false) => {
    await autosave.save(force);
  }, [autosave]);

  const reload = useCallback(async () => {
    autosave.cancel();
    await autosave.wait();
    const target = docRef.current?.path ?? path;
    if (target) await load(target);
  }, [autosave, load, path]);

  const dirty = doc !== null && content !== savedContent;

  return {
    doc,
    content,
    setContent: setEditorContent,
    dirty,
    state,
    error,
    backup,
    loading,
    save,
    flush: autosave.flush,
    reload,
    cancel: autosave.cancel,
    discard: autosave.discard,
    wait: autosave.wait,
  };
}
