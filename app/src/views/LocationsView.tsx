import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  MapPin,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { resolveMediaReference } from "../../../core/src/media.ts";
import { useConfirm } from "../components/ConfirmProvider";
import { EmptyState } from "../components/EmptyState";
import { MediaAssetPreview } from "../components/MediaAssetPreview";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TAB_ICONS } from "../components/tabIcons";
import { AssetPreview, ImageDropzone } from "../components/ImageDropzone";
import { EntityReadView } from "../components/forms/EntityReadView";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm, SelectField, TextField } from "../components/forms/Field";
import { useEntity } from "../hooks/useEntity";
import { useListScrollMemory } from "../hooks/useListScrollMemory";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
import { useMediaLibrary } from "../hooks/useMediaLibrary";
import { useI18n } from "../i18n/useI18n";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import { assignEntityMediaReference } from "../lib/entityMediaReference";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { slugify, uniqueId } from "../lib/schema/document";
import {
  archiveEntityFile,
  createEntityFile,
  listEntities,
  type EntitySummary,
} from "../lib/schema/entity";
import { localizeOptions } from "../lib/schema/localizeSchema";
import { LOCATION_KIND_OPTIONS } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { useStatus } from "../state/status";

type LocationsViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
  resetSignal: number;
};

export function LocationsView({
  workspace,
  active,
  onOpenSource,
  resetSignal,
}: LocationsViewProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const kindOptions = localizeOptions(LOCATION_KIND_OPTIONS, t);
  const { location: locationSchema } = useWorkspaceSchemas();
  const confirm = useConfirm();
  const { setStatus, resetStatus } = useStatus();
  const mediaLibrary = useMediaLibrary(workspace);

  const [locations, setLocations] = useState<EntitySummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listScroll = useListScrollMemory(
    `novelroot.locations.scroll.${encodeURIComponent(workspace.toLowerCase())}`,
    selectedId === null,
  );
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState("exterior");
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const locations = await listEntities(`${workspace}/locations`, locationSchema).catch(() => []);
      setLocations(locations);
      setError(null);
      return locations;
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

  const selected = locations.find((location) => location.id === selectedId) ?? null;
  const locationPath = selected ? `${workspace}/locations/${selected.id}.md` : null;
  const location = useEntity(locationPath, locationSchema, {
    autosave: true,
    active,
    readOnly: !editing,
  });
  const backgroundAsset = resolveMediaReference(
    mediaLibrary.assets,
    String(location.values.background || ""),
    "background",
  );

  // The dropzone imports through its own media library, so this view's
  // snapshot must be reloaded too or the new bg_* id cannot resolve here.
  const refreshListAndMedia = useCallback(async () => {
    await Promise.all([refresh(), mediaLibrary.refresh()]);
  }, [mediaLibrary.refresh, refresh]);

  const updateBackground = useCallback(
    async (path: string) => {
      await assignEntityMediaReference(location, "background", path);
      await refreshListAndMedia();
    },
    [location, refreshListAndMedia],
  );

  const toggleEditing = useCallback(async () => {
    if (editing) {
      const wasDirty = location.dirty;
      if (wasDirty) {
        const leave = await confirm({
          title: t.common.unsavedTitle,
          body: t.common.unsavedLeave,
          confirmLabel: t.common.leaveWithoutSaving,
          tone: "danger",
        });
        if (!leave) return;
      }
      location.cancel();
      if (wasDirty) location.discard();
      await location.wait();
      if (wasDirty) await location.reload();
      setEditing(false);
      return;
    }
    setEditing(true);
  }, [confirm, editing, location, t.common]);

  useEffect(() => {
    if (!active) return;
    if (!selected) {
      resetStatus();
      return;
    }
    setStatus({
      filePath: `locations/${selected.id}.md`,
      saveState: location.state,
      dirty: location.dirty,
      unsaved: location.dirty,
      backup: location.backup,
      mtimeMs: location.loaded?.doc.mtimeMs,
    });
  }, [
    active,
    editing,
    selected?.id,
    location.state,
    location.dirty,
    location.backup,
    location.loaded?.doc.mtimeMs,
    setStatus,
    resetStatus,
  ]);

  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedId(null);
    setCreating(false);
  }, [resetSignal]);

  const openCreate = () => {
    setCreating(true);
    setNewName("");
    setNewKind("exterior");
    setCreateError(null);
  };

  const createLocation = async () => {
    const name = newName.trim();
    if (!name) {
      setCreateError(t.locations.createErrorName);
      return;
    }

    const id = uniqueId(
      slugify(name),
      locations.map((location) => location.id),
    );

    try {
      await createEntityFile(
        `${workspace}/locations/${id}.md`,
        locationSchema,
        { name, kind: newKind, background: "" },
        id,
        name,
      );
      setCreating(false);
      setNewName("");
      setCreateError(null);
      await refresh();
      setSelectedId(id);
      setEditing(true);
    } catch (reason) {
      setCreateError(errorMessage(reason));
    }
  };

  const closeDetail = useCallback(async () => {
    const result = await location.flush();
    if (location.dirty && result !== "saved") {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
      location.discard();
      await location.wait();
    }
    await refreshListAndMedia();
    setSelectedId(null);
  }, [confirm, location, refreshListAndMedia, t.common]);

  const deleteLocation = async () => {
    if (!selected || !locationPath) return;
    const message = `${location.dirty ? `${t.delete.dirty}\n\n` : ""}${t.delete.confirmLocation}`;
    const accepted = await confirm({
      title: t.delete.action,
      body: message,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;

    location.cancel();
    await location.wait();
    location.discard();
    setDeleteError(null);
    try {
      await archiveEntityFile(locationPath, workspace);
      setSelectedId(null);
      await refresh();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    }
  };

  if (selected) {
    return (
      <section className="view" key={`location-${selected.id}`}>
        <div className="view__scroll">
          <div className="view__inner">
            <div className="detail-bar">
              <button type="button" className="btn btn--ghost" onClick={closeDetail}>
                <ArrowLeft />
                {t.locations.back}
              </button>
              <span className="detail-bar__spacer" />
              <button
                type="button"
                className="btn btn--ghost detail-danger"
                onClick={() => void deleteLocation()}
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
                  void location.flush();
                }
              }}
            >
              <EntityHeader
                title={String(location.values.name || selected.title)}
                path={`locations/${selected.id}.md`}
                dirty={location.dirty}
                state={location.state}
                saveLabel={t.forms.saveLocation}
                readOnly={!editing}
                onSave={() => void location.save()}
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
                        onSelect: () => locationPath && onOpenSource(locationPath),
                      },
                    ]}
                  />
                }
              />
              <EntityAlerts
                state={location.state}
                error={location.error}
                onReload={() => void location.reload()}
                onOverwrite={() => void location.save(true)}
                onRetry={() => void location.save()}
              />
              <div className="entity-card__body">
                {location.loading ? (
                  <div className="split__hint">{t.editor.loading}</div>
                ) : editing ? (
                  <>
                    <div className="entity-identity entity-identity--location">
                      <ImageDropzone
                        workspace={workspace}
                        kind="location"
                        entityId={selected.id}
                        name={String(location.values.name || selected.title)}
                        value={String(location.values.background || "")}
                        disabled={location.state === "saving"}
                        onChange={updateBackground}
                      />
                      <div className="entity-identity__fields">
                        <TextField
                          label={t.locations.nameLabel}
                          value={location.values.name}
                          onChange={(value) => location.setValue("name", value)}
                          placeholder={t.locations.namePlaceholder}
                        />
                      </div>
                    </div>
                    <EntityForm
                      schema={locationSchema}
                      values={location.values}
                      onChange={location.setValue}
                    />
                  </>
                ) : (
                  <EntityReadView
                    schema={locationSchema}
                    values={location.values}
                    identity={
                      <>
                        {backgroundAsset ? (
                          <MediaAssetPreview workspace={workspace} asset={backgroundAsset} size="large" />
                        ) : (
                          <AssetPreview
                            workspace={workspace}
                            value={String(location.values.background || "")}
                            alt={String(location.values.name || selected.title)}
                          />
                        )}
                        <div className="entity-read__identity-text">
                          <h2>{String(location.values.name || selected.title)}</h2>
                        </div>
                      </>
                    }
                  />
                )}
              </div>
            </section>
          </div>
        </div>
      </section>
    );
  }

  const count = locations.length;
  const countLabel = count === 1 ? t.locations.placeSingular : t.locations.placePlural;

  return (
    <section className="view" key="locations-overview">
      <div className="view__scroll" ref={listScroll.ref} onScroll={listScroll.onScroll}>
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <h1 className="view__title">{t.locations.title}</h1>
              <p className="view__subtitle">{t.locations.subtitle}</p>
            </div>
            <span className="view__count">
              {count} {countLabel}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => (creating ? setCreating(false) : openCreate())}
            >
              <Plus />
              {t.locations.new}
            </button>
          </div>

          <div className="tab-panel">
          {creating && (
                <div className="create-form create-form--wide">
                  <div className="create-form__row">
                    <TextField
                      label={t.locations.nameLabel}
                      value={newName}
                      onChange={setNewName}
                      placeholder={t.locations.namePlaceholder}
                      autoFocus
                    />
                    <SelectField
                      label={t.locations.kindLabel}
                      value={newKind}
                      options={kindOptions}
                      onChange={setNewKind}
                    />
                  </div>
                  <div className="create-form__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => void createLocation()}
                    >
                      {t.locations.create}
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
                  {createError && (
                    <div className="create-form__error">{createError}</div>
                  )}
                </div>
              )}

              {loading && <div className="split__hint">{t.list.loading}</div>}
              {!loading && error && (
                <EmptyState icon={MapPin} title={t.list.errorTitle} body={error} />
              )}
              {!loading && !error && locations.length === 0 && (
                <EmptyState
                  icon={MapPin}
                  title={t.locations.emptyTitle}
                  body={t.locations.emptyBody}
                />
              )}

              {!loading && !error && locations.length > 0 && (
                <div className="location-grid">
                  {locations.map((item) => {
                    const background = resolveMediaReference(
                      mediaLibrary.assets,
                      String(item.values.background || ""),
                      "background",
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="location-card"
                        onClick={() => {
                          setSelectedId(item.id);
                          setEditing(false);
                        }}
                      >
                        <span className="location-card__image">
                          {background ? (
                            <MediaAssetPreview
                              workspace={workspace}
                              asset={background}
                              size="thumb"
                              className="location-card__preview"
                            />
                          ) : (
                            <AssetPreview
                              workspace={workspace}
                              value={String(item.values.background || "")}
                              alt={item.title}
                              className="location-card__preview"
                            />
                          )}
                        </span>
                        <span className="location-card__body">
                          <span className="location-card__name">{item.title}</span>
                          <span className="location-card__meta">
                            {item.values.kind && (
                              <span>
                                {kindOptions.find((option) => option.value === String(item.values.kind))?.label ??
                                  String(item.values.kind)}
                              </span>
                            )}
                            <span>{item.id}</span>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
          </div>
        </div>
      </div>
    </section>
  );
}
