import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  TriangleAlert,
  Users,
  Volume2,
} from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { CharacterAppearances } from "../components/CharacterAppearances";
import { EmptyState } from "../components/EmptyState";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TtsVoiceField } from "../components/TtsVoiceField";
import { TAB_ICONS } from "../components/tabIcons";
import { ImageDropzone, PortraitThumb } from "../components/ImageDropzone";
import { EntityReadView } from "../components/forms/EntityReadView";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm, SelectField, TextField } from "../components/forms/Field";
import { useEntity } from "../hooks/useEntity";
import { useListScrollMemory } from "../hooks/useListScrollMemory";
import { useWorkspaceRefresh } from "../hooks/useWorkspaceRefresh";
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
import { CHARACTER_STATUS_OPTIONS } from "../lib/schema/schemas";
import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { useStatus } from "../state/status";

type CastViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
  resetSignal: number;
};

type Panel = "sheet" | "voice" | "tts";

function characterStatusRank(value: unknown): number {
  const index = CHARACTER_STATUS_OPTIONS.findIndex(
    (option) => option.value === String(value ?? ""),
  );
  return index < 0 ? 99 : index;
}

function compareCharacters(a: EntitySummary, b: EntitySummary, locale: string): number {
  return (
    characterStatusRank(a.values.status) - characterStatusRank(b.values.status) ||
    a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: "base" })
  );
}

export function CastView({
  workspace,
  active,
  onOpenSource,
  resetSignal,
}: CastViewProps) {
  const { t, locale } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const statusOptions = localizeOptions(CHARACTER_STATUS_OPTIONS, t);
  const { character: characterSchema, voice: voiceSchema } = useWorkspaceSchemas();
  const confirm = useConfirm();
  const { setStatus, resetStatus } = useStatus();

  const [characters, setCharacters] = useState<EntitySummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listScroll = useListScrollMemory(
    `novelroot.cast.scroll.${encodeURIComponent(workspace.toLowerCase())}`,
    selectedId === null,
  );
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState<Panel>("sheet");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [voiceCreateError, setVoiceCreateError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = (await listEntities(`${workspace}/cast`, characterSchema))
        .slice()
        .sort((a, b) => compareCharacters(a, b, locale));
      setCharacters(list);
      setError(null);
      return list;
    } catch (reason) {
      setError(errorMessage(reason));
      return [];
    } finally {
      setLoading(false);
    }
  }, [locale, workspace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useWorkspaceRefresh(refresh);

  const selected = characters.find((character) => character.id === selectedId) ?? null;
  const characterPath = selected ? `${workspace}/cast/${selected.id}.md` : null;
  const voicePath = selected ? `${workspace}/style/${selected.id}.md` : null;

  const character = useEntity(characterPath, characterSchema, {
    autosave: true,
    active: active && panel === "sheet",
    readOnly: !editing,
  });
  const voice = useEntity(voicePath, voiceSchema, {
    optional: true,
    autosave: true,
    active: active && panel === "voice",
  });
  const characterName = String(character.values.name || selected?.title || "");
  const unsaved = character.dirty || voice.dirty;

  const updatePortrait = async (path: string) => {
    await assignEntityMediaReference(character, "portrait", path);
    await refresh();
  };

  const toggleEditing = useCallback(async () => {
    if (editing) {
      const wasDirty = character.dirty;
      if (wasDirty) {
        const leave = await confirm({
          title: t.common.unsavedTitle,
          body: t.common.unsavedLeave,
          confirmLabel: t.common.leaveWithoutSaving,
          tone: "danger",
        });
        if (!leave) return;
      }
      character.cancel();
      if (wasDirty) character.discard();
      await character.wait();
      if (wasDirty) await character.reload();
      setEditing(false);
      return;
    }
    setEditing(true);
  }, [confirm, editing, character, t.common]);

  const switchPanel = async (next: Panel) => {
    if (next === panel) return;
    if (panel !== "tts") {
      const outgoing = panel === "voice" ? voice : character;
      const wasDirty = outgoing.dirty;
      const result = await outgoing.flush();
      if (wasDirty && result !== "saved") return;
    }
    setPanel(next);
  };

  useEffect(() => {
    if (!active) return;
    if (!selected) {
      resetStatus();
      return;
    }
    if (panel === "tts") {
      // The voice picker edits workspace settings, not an entity file.
      resetStatus();
      return;
    }
    const focused = panel === "voice" ? voice : character;
    setStatus({
      filePath:
        panel === "voice" ? `style/${selected.id}.md` : `cast/${selected.id}.md`,
      saveState: focused.state === "error" ? "error" : focused.state,
      dirty: focused.dirty,
      unsaved,
      backup: focused.backup,
      mtimeMs: focused.loaded?.doc.mtimeMs,
    });
  }, [
    active,
    panel,
    editing,
    selected?.id,
    character.state,
    character.dirty,
    character.backup,
    character.loaded?.doc.mtimeMs,
    voice.state,
    voice.dirty,
    voice.backup,
    voice.loaded?.doc.mtimeMs,
    unsaved,
    setStatus,
    resetStatus,
  ]);

  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedId(null);
    setCreating(false);
    setPanel("sheet");
  }, [resetSignal]);

  const createCharacter = async () => {
    const name = newName.trim();
    if (!name) {
      setCreateError(t.cast.createErrorName);
      return;
    }

    const id = uniqueId(
      slugify(name),
      characters.map((character) => character.id),
    );

    try {
      await createEntityFile(
        `${workspace}/cast/${id}.md`,
        characterSchema,
        { name, role: "", age: "", status: "principal", design: "" },
        id,
        name,
      );
      setNewName("");
      setCreateError(null);
      setCreating(false);
      setPanel("sheet");
      await refresh();
      setSelectedId(id);
      setEditing(true);
    } catch (reason) {
      setCreateError(errorMessage(reason));
    }
  };

  const createVoice = async () => {
    if (!selected || !voicePath) return;
    setVoiceCreateError(null);
    try {
      await createEntityFile(
        voicePath,
        voiceSchema,
        { character: selected.id },
        selected.id,
        characterName,
      );
      await voice.reload();
    } catch (reason) {
      setVoiceCreateError(errorMessage(reason));
    }
  };

  const closeDetail = useCallback(async () => {
    if (panel === "tts") {
      await refresh();
      setSelectedId(null);
      return;
    }
    const outgoing = panel === "voice" ? voice : character;
    const wasDirty = outgoing.dirty;
    const result = await outgoing.flush();
    if (wasDirty && result !== "saved") {
      const leave = await confirm({
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
      character.discard();
      voice.discard();
      await Promise.all([character.wait(), voice.wait()]);
    }
    await refresh();
    setSelectedId(null);
  }, [character, confirm, panel, refresh, t.common, voice]);

  const deleteCharacter = async () => {
    if (!selected || !characterPath) return;
    const message = `${unsaved ? `${t.delete.dirty}\n\n` : ""}${t.delete.confirmCharacter}`;
    const accepted = await confirm({
      title: t.delete.action,
      body: message,
      confirmLabel: t.delete.action,
      tone: "danger",
    });
    if (!accepted) return;

    character.cancel();
    voice.cancel();
    await Promise.all([character.wait(), voice.wait()]);
    character.discard();
    voice.discard();
    setDeleteError(null);
    try {
      await archiveEntityFile(characterPath, workspace);
      if (voicePath && !voice.missing) {
        try {
          await archiveEntityFile(voicePath, workspace);
        } catch {
          // The character had no voice file; the sheet is still archived.
        }
      }
      setSelectedId(null);
      await refresh();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    }
  };

  const statusLabel = (value: unknown) =>
    statusOptions.find((option) => option.value === String(value))?.label ??
    String(value ?? "");

  if (selected) {
    return (
      <section className="view" key={`character-${selected.id}`}>
        <div className="view__scroll">
          <div className="view__inner">
            <div className="detail-bar">
              <button type="button" className="btn btn--ghost" onClick={closeDetail}>
                <ArrowLeft />
                {t.cast.back}
              </button>
              <span className="detail-bar__spacer" />
              <button
                type="button"
                className="btn btn--ghost detail-danger"
                onClick={() => void deleteCharacter()}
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

            <SegmentedTabs
              label={t.cast.panelLabel}
              tabs={[
                {
                  id: "sheet",
                  label: t.cast.sheetTab,
                  icon: TAB_ICONS.sheet,
                  active: panel === "sheet",
                  onSelect: () => void switchPanel("sheet"),
                },
                {
                  id: "voice",
                  label: t.cast.voiceTab,
                  icon: TAB_ICONS.voice,
                  active: panel === "voice",
                  onSelect: () => void switchPanel("voice"),
                },
                {
                  id: "tts",
                  label: t.cast.ttsTab,
                  icon: Volume2,
                  active: panel === "tts",
                  onSelect: () => void switchPanel("tts"),
                },
              ]}
            />

            {panel === "sheet" ? (
              <section
                className="entity-card"
                key="sheet"
                onBlur={(event) => {
                  if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
                    void character.flush();
                  }
                }}
              >
                <EntityHeader
                  title={String(character.values.name || selected.title)}
                  path={`cast/${selected.id}.md`}
                  dirty={character.dirty}
                  state={character.state}
                  saveLabel={t.forms.saveCharacter}
                  readOnly={!editing}
                  onSave={() => void character.save()}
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
                          onSelect: () => characterPath && onOpenSource(characterPath),
                        },
                      ]}
                    />
                  }
                />
                <EntityAlerts
                  state={character.state}
                  error={character.error}
                  onReload={() => void character.reload()}
                  onOverwrite={() => void character.save(true)}
                  onRetry={() => void character.save()}
                />
                <div className="entity-card__body">
                  {character.loading ? (
                    <div className="split__hint">{t.editor.loading}</div>
                  ) : editing ? (
                    <>
                      <div className="entity-identity entity-identity--character">
                        <ImageDropzone
                          workspace={workspace}
                          kind="character"
                          entityId={selected.id}
                          name={String(character.values.name || selected.title)}
                          value={String(character.values.portrait || "")}
                          disabled={character.state === "saving"}
                          onChange={updatePortrait}
                        />
                        <div className="entity-identity__fields">
                          <TextField
                            label={t.cast.nameLabel}
                            value={character.values.name}
                            onChange={(value) => character.setValue("name", value)}
                            placeholder={t.cast.namePlaceholder}
                          />
                          <div className="form-row form-row--2">
                            <TextField
                              label={t.cast.ageLabel}
                              value={character.values.age}
                              onChange={(value) => character.setValue("age", value)}
                              placeholder={t.cast.agePlaceholder}
                            />
                            <SelectField
                              label={t.cast.statusLabel}
                              value={character.values.status}
                              options={statusOptions}
                              onChange={(value) => character.setValue("status", value)}
                            />
                          </div>
                        </div>
                      </div>
                      <EntityForm
                        schema={characterSchema}
                        values={character.values}
                        onChange={character.setValue}
                      />
                    </>
                  ) : (
                    <>
                      <EntityReadView
                        schema={characterSchema}
                        values={character.values}
                        identity={
                          <>
                            <ImageDropzone
                              workspace={workspace}
                              kind="character"
                              entityId={selected.id}
                              name={String(character.values.name || selected.title)}
                              value={String(character.values.portrait || "")}
                              variant="portrait"
                              disabled={character.state === "saving"}
                              onChange={updatePortrait}
                            />
                            <div className="entity-read__identity-text">
                              <h2>{String(character.values.name || selected.title)}</h2>
                              <div className="entity-read__identity-meta">
                                <span>{String(character.values.age || "—")}</span>
                                <span>{statusLabel(character.values.status)}</span>
                              </div>
                            </div>
                          </>
                        }
                      />
                      <CharacterAppearances
                        workspace={workspace}
                        characterId={selected.id}
                        onOpenScript={onOpenSource}
                      />
                    </>
                  )}
                </div>
              </section>
            ) : panel === "voice" ? (
              <section
                className="entity-card"
                key="voice"
                onBlur={(event) => {
                  if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
                    void voice.flush();
                  }
                }}
              >
                {voice.missing ? (
                  <div className="entity-head">
                    <div className="entity-head__titles">
                      <div className="entity-head__title">
                        {t.cast.voiceTitle} · {characterName}
                      </div>
                      <div className="entity-head__path" title={voicePath ?? undefined}>
                        style/{selected.id}.md
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <EntityHeader
                      title={`${t.cast.voiceTitle} · ${characterName}`}
                      path={`style/${selected.id}.md`}
                      dirty={voice.dirty}
                      state={voice.state}
                      saveLabel={t.forms.saveVoice}
                      onSave={() => void voice.save()}
                      onSource={voicePath ? () => onOpenSource(voicePath) : undefined}
                    />
                    <EntityAlerts
                      state={voice.state}
                      error={voice.error}
                      onReload={() => void voice.reload()}
                      onOverwrite={() => void voice.save(true)}
                      onRetry={() => void voice.save()}
                    />
                  </>
                )}
                <div className="entity-card__body">
                  {voice.loading ? (
                    <div className="split__hint">{t.editor.loading}</div>
                  ) : voice.missing ? (
                    <div className="voice-empty">
                      <p className="voice-empty__title">{t.cast.voiceEmptyTitle}</p>
                      <p className="voice-empty__body">{t.cast.voiceEmptyBody}</p>
                      <button
                        type="button"
                        className="btn btn--primary"
                        onClick={() => void createVoice()}
                      >
                        <Plus />
                        {t.cast.createVoice}
                      </button>
                      {voiceCreateError && (
                        <div className="create-form__error">{voiceCreateError}</div>
                      )}
                    </div>
                  ) : (
                    <EntityForm
                      schema={voiceSchema}
                      values={voice.values}
                      onChange={voice.setValue}
                    />
                  )}
                </div>
              </section>
            ) : (
              <section className="entity-card" key="tts">
                <div className="entity-card__body">
                  <TtsVoiceField
                    workspace={workspace}
                    characterId={selected.id}
                    characterName={characterName}
                    showHint
                  />
                </div>
              </section>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="view" key="cast-overview">
      <div className="view__scroll" ref={listScroll.ref} onScroll={listScroll.onScroll}>
        <div className="view__inner view__inner--wide">
          <div className="view__head">
            <div>
              <p className="view__eyebrow">{t.cast.eyebrow}</p>
              <h1 className="view__title">{t.cast.title}</h1>
              <p className="view__subtitle">{t.cast.subtitle}</p>
            </div>
            <span className="view__count">
              {characters.length}{" "}
              {characters.length === 1
                ? t.cast.personSingular
                : t.cast.personPlural}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setCreating((value) => !value);
                setCreateError(null);
              }}
            >
              <Plus />
              {t.cast.new}
            </button>
          </div>

          {creating && (
            <div className="create-form create-form--wide">
              <TextField
                label={t.cast.nameLabel}
                value={newName}
                onChange={setNewName}
                placeholder={t.cast.namePlaceholder}
                autoFocus
              />
              <div className="create-form__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void createCharacter()}
                >
                  {t.cast.create}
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
            <EmptyState icon={Users} title={t.list.errorTitle} body={error} />
          )}
          {!loading && !error && characters.length === 0 && (
            <EmptyState
              icon={Users}
              title={t.cast.emptyTitle}
              body={t.cast.emptyBody}
            />
          )}

          {!loading && !error && characters.length > 0 && (
            <div className="character-grid">
              {characters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="character-card"
                  onClick={() => {
                    setSelectedId(item.id);
                    setPanel("sheet");
                    setEditing(false);
                  }}
                >
                  <PortraitThumb
                    workspace={workspace}
                    value={String(item.values.portrait || "")}
                    name={item.title}
                  />
                  <span className="character-card__body">
                    <span className="character-card__name">{item.title}</span>
                    <span className="character-card__role">
                      {String(item.values.role || t.cast.noRole)}
                    </span>
                    <span className="character-card__meta">
                      {item.values.age && <span>{String(item.values.age)}</span>}
                      {item.values.status && (
                        <span>{statusLabel(item.values.status)}</span>
                      )}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
