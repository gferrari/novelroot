import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
  Map as MapIcon,
  Plus,
  Table2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { EmptyState } from "../components/EmptyState";
import { MediaPicker } from "../components/MediaPicker";
import { SceneMapView } from "../components/SceneMapView";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TAB_ICONS } from "../components/tabIcons";
import { MatricesView } from "./MatricesView";
import { EntityReadView } from "../components/forms/EntityReadView";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm, SelectField, TextField } from "../components/forms/Field";
import { useEntity } from "../hooks/useEntity";
import { useListScrollMemory } from "../hooks/useListScrollMemory";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
import { useScriptMapData } from "../hooks/useScriptMapData";
import { useI18n } from "../i18n/useI18n";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import { isBackendError } from "../lib/backendError";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import {
  chapterOpenStorageKey,
  readCollapsedChapters,
  toggleCollapsedChapter,
  writeCollapsedChapters,
} from "../lib/chapterOpenState";
import { sceneIdFromTitle, uniqueId } from "../lib/schema/document";
import {
  archiveEntityFile,
  createEntityFile,
  listEntities,
  type EntitySummary,
} from "../lib/schema/entity";
import { localizeOptions } from "../lib/schema/localizeSchema";
import { MOVEMENT_OPTIONS } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import type { RefOptions, SelectOption } from "../lib/schema/types";
import { syncScriptHeading } from "../lib/scriptTitle";
import { mediaReferenceValue } from "../lib/media";
import { listDir, writeNewText } from "../lib/tauri";
import { useStatus } from "../state/status";

type StructureViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
  onOpenScript: (path: string, line?: number) => void;
  resetSignal: number;
};

type MovementGroup = {
  id: string;
  label: string;
  description?: string;
  scenes: EntitySummary[];
};

type ChapterGroup = {
  chapter: string;
  movements: MovementGroup[];
};

export function StructureView({
  workspace,
  active,
  onOpenSource,
  onOpenScript,
  resetSignal,
}: StructureViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const movementOptions = useMemo(() => localizeOptions(MOVEMENT_OPTIONS, t), [t]);
  const { scene: sceneSchema, location: locationSchema } = useWorkspaceSchemas();
  const confirm = useConfirm();
  const { setStatus, resetStatus } = useStatus();

  const [scenes, setScenes] = useState<EntitySummary[]>([]);
  const [scriptIds, setScriptIds] = useState<Set<string>>(new Set());
  const [locationsOptions, setLocationsOptions] = useState<SelectOption[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newChapter, setNewChapter] = useState("1");
  const [newMovement, setNewMovement] = useState("sho");
  const [createError, setCreateError] = useState<string | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [backgroundPicker, setBackgroundPicker] = useState(false);
  const chaptersStorageKey = chapterOpenStorageKey(workspace, "structure");
  const [collapsedChapters, setCollapsedChapters] = useState<Set<string>>(() =>
    readCollapsedChapters(localStorage, chapterOpenStorageKey(workspace, "structure")),
  );
  const [viewMode, setViewMode] = useState<"scenes" | "map" | "matrices">("scenes");

  const [mapSceneId, setMapSceneId] = useState<string | null>(null);
  const mapData = useScriptMapData(workspace, viewMode === "map", true);
  const listScroll = useListScrollMemory(
    `novelroot.structure.scroll.${encodeURIComponent(workspace.toLowerCase())}`,
    selectedId === null,
  );

  useEffect(() => {
    setCollapsedChapters(readCollapsedChapters(localStorage, chaptersStorageKey));
  }, [chaptersStorageKey]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [structure, scripts, locationss] = await Promise.all([
        listEntities(`${workspace}/structure`, sceneSchema),
        listDir(`${workspace}/script`).catch(() => []),
        listEntities(`${workspace}/locations`, locationSchema).catch(() => []),
      ]);
      setScenes(structure);
      setScriptIds(
        new Set(
          scripts
            .filter((entry) => !entry.isDir && entry.name.endsWith(".md"))
            .map((entry) => entry.name.replace(/\.md$/i, "")),
        ),
      );
      setLocationsOptions(
        locationss.map((item) => ({
          value: String(item.values.name || item.id),
          label: String(item.values.name || item.id),
        })),
      );
      setError(null);
      return structure;
    } catch (reason) {
      setError(errorMessage(reason));
      return [];
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useWorkspaceRefresh(refresh);

  const selected = scenes.find((scene) => scene.id === selectedId) ?? null;
  const scenePath = selected ? `${workspace}/structure/${selected.id}.md` : null;
  const scriptPath = selected ? `${workspace}/script/${selected.id}.md` : null;
  const scene = useEntity(scenePath, sceneSchema, {
    autosave: true,
    active,
    readOnly: !editing,
    afterSave: async (values) => {
      const id = String(values.id || selected?.id || "");
      if (!scriptPath || !scriptIds.has(id)) return;
      const title = String(values.title || values.id || id);
      await syncScriptHeading(scriptPath, title);
    },
  });

  const toggleEditing = useCallback(async () => {
    if (editing) {
      const wasDirty = scene.dirty;
      if (wasDirty) {
        const leave = await confirm({
          title: t.common.unsavedTitle,
          body: t.common.unsavedLeave,
          confirmLabel: t.common.leaveWithoutSaving,
          tone: "danger",
        });
        if (!leave) return;
      }
      scene.cancel();
      if (wasDirty) scene.discard();
      await scene.wait();
      if (wasDirty) await scene.reload();
      setEditing(false);
      return;
    }
    setEditing(true);
  }, [confirm, editing, scene, t.common]);

  const refOptions: RefOptions = useMemo(
    () => ({ locations: locationsOptions }),
    [locationsOptions],
  );

  const openCreate = useCallback(
    (chapter?: string, movement?: string) => {
      setCreating(true);
      setNewTitle("");
      setNewChapter(chapter ?? "1");
      setNewMovement(movement ?? "sho");
      setCreateError(null);
    },
    [],
  );

  useEffect(() => {
    if (!active) return;
    if (!selected) {
      resetStatus();
      return;
    }
    setStatus({
      filePath: `structure/${selected.id}.md`,
      saveState: scene.state,
      dirty: scene.dirty,
      unsaved: scene.dirty,
      backup: scene.backup,
      mtimeMs: scene.loaded?.doc.mtimeMs,
    });
  }, [
    active,
    editing,
    selected?.id,
    scene.state,
    scene.dirty,
    scene.backup,
    scene.loaded?.doc.mtimeMs,
    setStatus,
    resetStatus,
  ]);

  // Clicking the active sidebar tab returns to the section home.
  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedId(null);
    setCreating(false);
    setViewMode("scenes");
    setMapSceneId(null);
  }, [resetSignal]);

  const createScene = async () => {
    const title = newTitle.trim();
    if (!title) {
      setCreateError(t.structure.createErrorTitle);
      return;
    }

    const id = uniqueId(
      sceneIdFromTitle(title),
      scenes.map((scene) => scene.id),
    );
    const structurePath = `${workspace}/structure/${id}.md`;
    const nextScriptPath = `${workspace}/script/${id}.md`;

    try {
      await createEntityFile(
        structurePath,
        sceneSchema,
        {
          title,
          chapter: newChapter,
          movement: newMovement,
          time: "Noche",
          deaths: "0",
          location: "",
          background: "",
        },
        id,
        title,
      );

      if (!scriptIds.has(id)) {
        try {
          await writeNewText(nextScriptPath, `# ${title}\n\nBorrador.\n`);
        } catch (reason) {
          if (!isBackendError(reason, "alreadyExists")) throw reason;
        }
      }

      setCreating(false);
      setNewTitle("");
      setCreateError(null);
      const nextCollapsed = new Set(collapsedChapters);
      nextCollapsed.delete(newChapter || "sin");
      writeCollapsedChapters(localStorage, chaptersStorageKey, nextCollapsed);
      setCollapsedChapters(nextCollapsed);
      await refresh();
      setSelectedId(id);
      setEditing(true);
    } catch (reason) {
      setCreateError(errorMessage(reason));
    }
  };

  const createScript = async () => {
    if (!selected || !scriptPath) return;
    setScriptError(null);
    const title = String(scene.values.title || selected.title);
    try {
      await writeNewText(scriptPath, `# ${title}\n\nBorrador.\n`);
      setScriptIds((previous) => new Set(previous).add(selected.id));
      onOpenScript(scriptPath);
    } catch (reason) {
      setScriptError(errorMessage(reason));
    }
  };

  const closeDetail = useCallback(async () => {
    const result = await scene.flush();
    if (scene.dirty && result !== "saved") {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
      scene.discard();
      await scene.wait();
    }
    await refresh();
    setSelectedId(null);
  }, [confirm, refresh, scene, t.common]);

  const deleteScene = async () => {
    if (!selected || !scenePath) return;
    const message = `${scene.dirty ? `${t.delete.dirty}\n\n` : ""}${t.delete.confirmScene}`;
    const accepted = await confirm({
      title: t.delete.action,
      body: message,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;

    scene.cancel();
    await scene.wait();
    scene.discard();
    setDeleteError(null);
    try {
      await archiveEntityFile(scenePath, workspace);
      if (scriptPath && scriptIds.has(selected.id)) {
        try {
          await archiveEntityFile(scriptPath, workspace);
        } catch {
          // The scene had no script on disk; the scene is still archived.
        }
      }
      setSelectedId(null);
      await refresh();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    }
  };

  const grouped = useMemo<ChapterGroup[]>(() => {
    const byChapter = new Map<string, Map<string, EntitySummary[]>>();

    for (const item of scenes) {
      const chapter = String(item.values.chapter || "sin");
      const movement = String(item.values.movement || "sin");
      if (!byChapter.has(chapter)) byChapter.set(chapter, new Map());
      const movements = byChapter.get(chapter)!;
      if (!movements.has(movement)) movements.set(movement, []);
      movements.get(movement)!.push(item);
    }

    return [...byChapter.entries()]
      .sort((a, b) => {
        const first = Number(a[0]);
        const second = Number(b[0]);
        return (Number.isNaN(first) ? 9999 : first) - (Number.isNaN(second) ? 9999 : second);
      })
      .map(([chapter, movements]) => ({
        chapter,
        movements: movementOptions.filter(
          (option) =>
            option.value !== "sin" || (movements.get("sin")?.length ?? 0) > 0,
        ).map((option) => ({
          id: option.value,
          label: option.label,
          description: option.description,
          scenes: (movements.get(option.value) ?? [])
            .slice()
            .sort((a, b) =>
              a.title.localeCompare(b.title, locale, {
                numeric: true,
                sensitivity: "base",
              }),
            ),
        })),
      }));
  }, [locale, scenes, movementOptions]);

  const toggleChapter = useCallback(
    (chapter: string) => {
      const next = toggleCollapsedChapter(collapsedChapters, chapter);
      writeCollapsedChapters(localStorage, chaptersStorageKey, next);
      setCollapsedChapters(next);
    },
    [chaptersStorageKey, collapsedChapters],
  );

  const allOpen =
    grouped.length > 0 && grouped.every((group) => !collapsedChapters.has(group.chapter));

  const toggleAll = useCallback(() => {
    const next = allOpen ? new Set(grouped.map((group) => group.chapter)) : new Set<string>();
    writeCollapsedChapters(localStorage, chaptersStorageKey, next);
    setCollapsedChapters(next);
  }, [allOpen, chaptersStorageKey, grouped]);

  const chapterLabel = (chapter: string) =>
    chapter === "sin"
      ? t.structure.noChapter
      : `${t.structure.chapterLabel} ${chapter}`;

  const hasScript = selected ? scriptIds.has(selected.id) : false;

  if (selected) {
    return (
      <section className="view" key={`scene-${selected.id}`}>
        <div className="view__scroll">
          <div className="view__inner">
            <div className="detail-bar">
              <button type="button" className="btn btn--ghost" onClick={closeDetail}>
                <ArrowLeft />
                {t.structure.backToOverview}
              </button>
              <span className="detail-bar__spacer" />
              <button
                type="button"
                className="btn btn--ghost detail-danger"
                onClick={() => void deleteScene()}
              >
                <Trash2 />
                {t.delete.action}
              </button>
            </div>

            {deleteError && (
              <div className="editor__banner editor__banner--error" role="alert">
                <TriangleAlert size={14} />
                <div className="editor__banner-text">
                  <strong>{t.delete.errorTitle}</strong>
                  <span>{deleteError}</span>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDeleteError(null)}
                >
                  {t.common.close}
                </button>
              </div>
            )}

            <section
              className="entity-card"
              onBlur={(event) => {
                if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
                  void scene.flush();
                }
              }}
            >
              <EntityHeader
                title={String(scene.values.title || selected.title)}
                path={`structure/${selected.id}.md`}
                dirty={scene.dirty}
                state={scene.state}
                saveLabel={t.forms.saveScene}
                readOnly={!editing}
                onSave={() => void scene.save()}
                tabs={
                  <SegmentedTabs
                    label={t.forms.modeLabel}
                    tabs={[
                      {
                        id: "read",
                        label: t.common.read,
                        icon: TAB_ICONS.read,
                        active: !editing,
                        onSelect: () => {
                          if (editing) void toggleEditing();
                        },
                      },
                      {
                        id: "edit",
                        label: t.common.edit,
                        icon: TAB_ICONS.edit,
                        active: editing,
                        onSelect: () => setEditing(true),
                      },
                      {
                        id: "source",
                        label: t.forms.source,
                        icon: TAB_ICONS.source,
                        onSelect: () => scenePath && onOpenSource(scenePath),
                      },
                    ]}
                  />
                }
                extra={
                  scriptPath && hasScript ? (
                    <button
                      type="button"
                      className="editor__mode"
                      onClick={() => onOpenScript(scriptPath)}
                    >
                      <BookOpen size={13} />
                      {t.structure.openScript}
                    </button>
                  ) : null
                }
              />
              <EntityAlerts
                state={scene.state}
                error={scene.error}
                onReload={() => void scene.reload()}
                onOverwrite={() => void scene.save(true)}
                onRetry={() => void scene.save()}
              />
              {scriptError && (
                <div className="editor__banner editor__banner--error" role="alert">
                  <TriangleAlert size={14} />
                  <div className="editor__banner-text">
                    <strong>{t.editor.errorTitle}</strong>
                    <span>{scriptError}</span>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setScriptError(null)}
                  >
                    {t.common.close}
                  </button>
                </div>
              )}
              {!hasScript && (
                <div className="script-callout">
                  <div className="script-callout__text">
                    <strong>{t.structure.noScriptTitle}</strong>
                    <span>{t.structure.noScriptBody}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void createScript()}
                  >
                    <Plus />
                    {t.structure.createScript}
                  </button>
                </div>
              )}

              <div className="entity-card__body">
                {scene.loading ? (
                  <div className="split__hint">{t.editor.loading}</div>
                ) : editing ? (
                  <>
                    <div className="entity-media-action">
                      <button type="button" className="btn btn--ghost" onClick={() => setBackgroundPicker(true)}>
                        {t.media.pickerTitle}
                      </button>
                      <span>{String(scene.values.background || "—")}</span>
                    </div>
                    <EntityForm
                      schema={sceneSchema}
                      values={scene.values}
                      onChange={scene.setValue}
                      refOptions={refOptions}
                    />
                  </>
                ) : (
                  <EntityReadView schema={sceneSchema} values={scene.values} />
                )}
              </div>
            </section>
            {backgroundPicker && (
              <MediaPicker
                workspace={workspace}
                allowedKinds={["background", "cg"]}
                allowedRoles={["background"]}
                onClose={() => setBackgroundPicker(false)}
                onSelect={(asset) => {
                  scene.setValue("background", mediaReferenceValue(asset, "background"));
                  setBackgroundPicker(false);
                }}
              />
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="view" key="structure-overview">
      <div className="view__scroll" ref={listScroll.ref} onScroll={listScroll.onScroll}>
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <p className="view__eyebrow">{t.structure.eyebrow}</p>
              <h1 className="view__title">{t.structure.title}</h1>
              <p className="view__subtitle">
                {viewMode === "map"
                  ? t.map.subtitle
                  : viewMode === "matrices"
                    ? t.matrices.subtitle
                    : t.structure.subtitle}
              </p>
            </div>
            <SegmentedTabs
              label={t.map.title}
              tabs={[
                {
                  id: "scenes",
                  label: t.structure.scenesTab,
                  icon: ListTree,
                  active: viewMode === "scenes",
                  onSelect: () => setViewMode("scenes"),
                },
                {
                  id: "map",
                  label: t.map.title,
                  icon: MapIcon,
                  active: viewMode === "map",
                  onSelect: () => {
                    setViewMode("map");
                    setMapSceneId((current) => current ?? scenes[0]?.id ?? null);
                  },
                },
                {
                  id: "matrices",
                  label: t.matrices.title,
                  icon: Table2,
                  active: viewMode === "matrices",
                  onSelect: () => setViewMode("matrices"),
                },
              ]}
            />
          </div>

          {viewMode === "scenes" && (
            <div className="structure-toolbar">
              <span className="view__count">
                {scenes.length}{" "}
                {scenes.length === 1 ? t.structure.sceneSingular : t.structure.scenePlural}
              </span>
              <div className="structure-toolbar__actions">
                {grouped.length > 0 && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={toggleAll}
                    title={allOpen ? t.structure.collapseAll : t.structure.expandAll}
                  >
                    {allOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
                    {allOpen ? t.structure.collapseAll : t.structure.expandAll}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => (creating ? setCreating(false) : openCreate())}
                >
                  <Plus />
                  {t.structure.new}
                </button>
              </div>
            </div>
          )}

          {viewMode === "map" ? (
            <SceneMapView
              scenes={mapData.scenes}
              scripts={mapData.scripts}
              loading={mapData.loading}
              error={mapData.error}
              selectedSceneId={mapSceneId}
              onSelectScene={setMapSceneId}
              onOpenScript={(sceneId) => onOpenScript(`${workspace}/script/${sceneId}.md`)}
            />
          ) : viewMode === "matrices" ? (
            <MatricesView
              workspace={workspace}
              active={active}
              onOpenScriptAt={(sceneId, line) =>
                onOpenScript(`${workspace}/script/${sceneId}.md`, line)}
            />
          ) : (
            <>
          {creating && (
            <div className="create-form create-form--wide">
              <div className="create-form__row create-form__row--scene">
                <TextField
                  label={t.structure.sceneTitle}
                  value={newTitle}
                  onChange={setNewTitle}
                  placeholder={t.structure.titlePlaceholder}
                  autoFocus
                />
                <TextField
                  label={t.structure.chapter}
                  value={newChapter}
                  onChange={setNewChapter}
                  type="number"
                />
                <SelectField
                  label={t.structure.movement}
                  value={newMovement}
                  options={movementOptions}
                  onChange={setNewMovement}
                />
              </div>
              <div className="create-form__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void createScene()}
                >
                  {t.structure.create}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setCreating(false);
                    setCreateError(null);
                  }}
                >
                  {t.common.cancel}
                </button>
              </div>
              {createError && <div className="create-form__error">{createError}</div>}
            </div>
          )}

          {loading && <div className="split__hint">{t.list.loading}</div>}
          {!loading && error && (
            <EmptyState icon={ListTree} title={t.list.errorTitle} body={error} />
          )}
          {!loading && !error && scenes.length === 0 && (
            <EmptyState
              icon={ListTree}
              title={t.structure.emptyTitle}
              body={t.structure.emptyBody}
            />
          )}

          {!loading &&
            !error &&
            grouped.map((group) => {
              const open = !collapsedChapters.has(group.chapter);
              const total = group.movements.reduce(
                (sum, movement) => sum + movement.scenes.length,
                0,
              );

              return (
                <section className="chapter" key={group.chapter}>
                  <button
                    type="button"
                    className="chapter__head"
                    aria-expanded={open}
                    onClick={() => toggleChapter(group.chapter)}
                  >
                    <ChevronDown
                      className={`chapter__chev${open ? " chapter__chev--open" : ""}`}
                      size={14}
                    />
                    <span className="chapter__title">
                      {chapterLabel(group.chapter)}
                    </span>
                    <span className="chapter__count">
                      {total}{" "}
                      {total === 1
                        ? t.structure.sceneSingular
                        : t.structure.scenePlural}
                    </span>
                  </button>

                  {open && (
                    <div className="chapter__body">
                      {group.movements.map((movement) => (
                        <div
                          className={`movement-row movement-row--${movement.id}`}
                          key={movement.id}
                        >
                          <div className="movement-row__head">
                            <span className={`movement movement--${movement.id}`}>
                              <i className={`dot dot--${movement.id}`} />
                              {movement.label}
                            </span>
                            {movement.description && (
                              <span className="movement-row__desc">
                                {movement.description}
                              </span>
                            )}
                            <span className="movement-row__count">
                              {movement.scenes.length}{" "}
                              {movement.scenes.length === 1
                                ? t.structure.sceneSingular
                                : t.structure.scenePlural}
                            </span>
                            <button
                              type="button"
                              className="movement-row__add"
                              onClick={() =>
                                openCreate(
                                  group.chapter === "sin" ? "1" : group.chapter,
                                  movement.id,
                                )
                              }
                            >
                              <Plus size={11} />
                              {t.structure.new}
                            </button>
                          </div>

                          <div className="movement-row__scenes">
                            {movement.scenes.map((item) => {
                              const deaths = Number(item.values.deaths || 0);
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  className="scene-card"
                                  onClick={() => {
                                    setSelectedId(item.id);
                                    setEditing(false);
                                  }}
                                >
                                  <span className="scene-card__id">{item.id}</span>
                                  <span className="scene-card__main">
                                    <span className="scene-card__title">{item.title}</span>
                                    {!scriptIds.has(item.id) && (
                                      <span className="scene-card__warn">
                                        {t.structure.noScript}
                                      </span>
                                    )}
                                  </span>
                                  <span className="scene-card__meta">
                                    {item.values.location && (
                                      <span>{String(item.values.location)}</span>
                                    )}
                                    {item.values.time && (
                                      <span>{String(item.values.time)}</span>
                                    )}
                                    {deaths > 0 && (
                                      <span>
                                        {deaths}{" "}
                                        {deaths === 1
                                          ? t.structure.deathSingular
                                          : t.structure.deathPlural}
                                      </span>
                                    )}
                                  </span>
                                  <ChevronRight className="scene-card__chev" size={14} />
                                </button>
                              );
                            })}
                            {movement.scenes.length === 0 && (
                              <div className="movement-row__empty">—</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
