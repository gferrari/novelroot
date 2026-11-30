import { useCallback, useEffect, useRef, useState } from "react";
import { noteExternalChange } from "../lib/activity";
import { isBackendError } from "../lib/backendError";
import { useBackendErrorFormatter } from "./useBackendError";
import type { AutosaveResult } from "../lib/autosave";
import { valuesSignature } from "../lib/schema/document";
import {
  loadEntity,
  saveEntity,
  type LoadedEntity,
} from "../lib/schema/entity";
import type { EntitySchema, EntityValue, EntityValues } from "../lib/schema/types";
import type { FileDoc } from "../lib/types";
import { useOpenFileWatcher } from "../lib/openFileWatcher";
import type { SaveState } from "./useFileEditor";
import { useAutosave } from "./useAutosave";

export type EntityEditor = {
  loaded: LoadedEntity | null;
  values: EntityValues;
  setValue: (key: string, value: EntityValue) => void;
  dirty: boolean;
  missing: boolean;
  loading: boolean;
  state: SaveState;
  error: string | null;
  backup: string | null;
  save: (force?: boolean, valuesOverride?: EntityValues) => Promise<void>;
  flush: () => Promise<AutosaveResult>;
  reload: () => Promise<void>;
  cancel: () => void;
  discard: () => void;
  wait: () => Promise<AutosaveResult | "skipped">;
};

export type UseEntityOptions = {
  /** A missing file is a valid state (for example, a character without a voice yet). */
  optional?: boolean;
  autosave?: boolean;
  active?: boolean;
  /** Lectura cancels autosave; a hidden panel only becomes inactive. */
  readOnly?: boolean;
  /** Runs after the entity write and before it is marked clean. */
  afterSave?: (values: EntityValues, doc: FileDoc) => Promise<void>;
};

const EMPTY_VALUES: EntityValues = {};

export function useEntity(
  path: string | null,
  schema: EntitySchema,
  options: UseEntityOptions = {},
): EntityEditor {
  const errorMessage = useBackendErrorFormatter();
  const optional = options.optional ?? false;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [loaded, setLoaded] = useState<LoadedEntity | null>(null);
  const [values, setValues] = useState<EntityValues>(EMPTY_VALUES);
  const [original, setOriginal] = useState("");
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<string | null>(null);
  const loadId = useRef(0);
  const revision = useRef(0);
  const valuesRef = useRef(values);
  const loadedRef = useRef(loaded);
  const originalRef = useRef(original);
  const dirtyRef = useRef(false);
  const stateRef = useRef(state);
  const loadingRef = useRef(loading);
  const schemaRef = useRef(schema);
  schemaRef.current = schema;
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
      loadedRef.current = null;
      valuesRef.current = EMPTY_VALUES;
      originalRef.current = "";
      setLoading(true);
      setError(null);
      setBackup(null);
      setMissing(false);
      updateState("idle");
      setLoaded(null);
      setValues(EMPTY_VALUES);
      setOriginal("");

      try {
        const next = await loadEntity(target, schemaRef.current);
        if (id !== loadId.current) return;
        const signature = valuesSignature(next.values);
        loadedRef.current = next;
        valuesRef.current = next.values;
        originalRef.current = signature;
        dirtyRef.current = false;
        setLoaded(next);
        setValues(next.values);
        setOriginal(signature);
        void noteExternalChange(next.doc.path, next.doc.mtimeMs, true);
      } catch (reason) {
        if (id !== loadId.current) return;
        if (optional && isBackendError(reason, "notFound")) {
          setMissing(true);
        } else {
          setError(errorMessage(reason));
          updateState("error");
        }
      } finally {
        if (id === loadId.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    },
    [errorMessage, optional, updateState],
  );

  useEffect(() => {
    if (!path) {
      loadId.current += 1;
      revision.current += 1;
      cancelAutosave.current();
      loadedRef.current = null;
      valuesRef.current = EMPTY_VALUES;
      originalRef.current = "";
      dirtyRef.current = false;
      loadingRef.current = false;
      setLoaded(null);
      setValues(EMPTY_VALUES);
      setOriginal("");
      setMissing(false);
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

  // Project schemas arrive asynchronously. Reparse a clean entity, but never
  // replace an author's in-progress values merely because the schema refreshed.
  useEffect(() => {
    if (!path || !loadedRef.current || dirtyRef.current || loadingRef.current) return;
    void load(path);
  }, [load, path, schema]);

  const watcher = useOpenFileWatcher({
    path,
    snapshot: () => ({
      doc: loadedRef.current?.doc ?? null,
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
      } else if (path) {
        void load(path);
      }
    },
  });

  const performSave = useCallback(
    async (force = false, valuesOverride?: EntityValues): Promise<AutosaveResult> => {
      const current = loadedRef.current;
      if (!current) return "skipped";
      const id = loadId.current;
      const savedRevision = revision.current;
      const snapshot = valuesOverride ?? valuesRef.current;
      updateState("saving");
      setError(null);
      watcher.beginWrite(current.doc.path);

      try {
        const result = await saveEntity(
          current,
          schemaRef.current,
          snapshot,
          force,
        );
        if (id !== loadId.current) {
          return result.outcome.kind === "conflict" ? "conflict" : "saved";
        }
        if (result.outcome.kind === "conflict") {
          cancelAutosave.current();
          updateState("conflict");
          return "conflict";
        }

        const signature = valuesSignature(result.values);
        const nextLoaded: LoadedEntity = {
          doc: {
            ...current.doc,
            content: result.content,
            mtimeMs: result.outcome.mtimeMs,
            size: result.content.length,
          },
          values: result.values,
          signature,
        };
        // Keep the entity dirty until companion writes (for example a script
        // title) succeed. Its new mtime still makes a retry conflict-free.
        loadedRef.current = nextLoaded;
        setLoaded(nextLoaded);
        await optionsRef.current.afterSave?.(result.values, nextLoaded.doc);
        if (id !== loadId.current) return "saved";

        originalRef.current = signature;
        dirtyRef.current = valuesSignature(valuesRef.current) !== signature;
        setOriginal(signature);
        if (revision.current === savedRevision) {
          valuesRef.current = result.values;
          setValues(result.values);
        }
        setBackup(result.outcome.backup);
        updateState("saved");
        return "saved";
      } catch (reason) {
        if (id === loadId.current) {
          setError(errorMessage(reason));
          updateState("error");
        }
        return "error";
      } finally {
        watcher.finishWrite(current.doc.path);
      }
    },
    [errorMessage, updateState, watcher],
  );

  const autosave = useAutosave({
    enabled: options.autosave ?? false,
    paused: options.readOnly ?? false,
    inactive: !(options.active ?? true),
    save: () => performSave(),
    dirty: () => dirtyRef.current,
    revision: () => revision.current,
    blocked: () => stateRef.current === "conflict",
  });
  cancelAutosave.current = autosave.cancel;
  flushAutosave.current = autosave.flush;

  const setValue = useCallback(
    (key: string, value: EntityValue) => {
      const next = { ...valuesRef.current, [key]: value };
      revision.current += 1;
      valuesRef.current = next;
      dirtyRef.current = loadedRef.current !== null && valuesSignature(next) !== originalRef.current;
      setValues(next);
      if (stateRef.current !== "saving" && stateRef.current !== "conflict") {
        setError(null);
        updateState("idle");
      }
      if (dirtyRef.current) autosave.schedule();
      else autosave.cancel();
    },
    [autosave, updateState],
  );

  const save = useCallback(
    async (force = false, valuesOverride?: EntityValues) => {
      await autosave.save(
        force,
        valuesOverride ? () => performSave(force, valuesOverride) : undefined,
      );
    },
    [autosave, performSave],
  );

  const reload = useCallback(async () => {
    autosave.cancel();
    await autosave.wait();
    if (path) await load(path);
  }, [autosave, load, path]);

  const dirty = loaded !== null && valuesSignature(values) !== original;

  return {
    loaded,
    values,
    setValue,
    dirty,
    missing,
    loading,
    state,
    error,
    backup,
    save,
    flush: autosave.flush,
    reload,
    cancel: autosave.cancel,
    discard: autosave.discard,
    wait: autosave.wait,
  };
}
