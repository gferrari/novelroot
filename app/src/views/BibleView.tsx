import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useConfirm } from "../components/ConfirmProvider";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { TAB_ICONS } from "../components/tabIcons";
import { EntityAlerts, EntityHeader } from "../components/forms/EntityHeader";
import { EntityForm } from "../components/forms/Field";
import { EntityReadView } from "../components/forms/EntityReadView";
import { useEntity } from "../hooks/useEntity";
import { useI18n } from "../i18n/useI18n";
import { BIBLE_ID, biblePath } from "../lib/bible";
import { shouldFlushEditorBlur } from "../lib/editorBlur";
import { leaveEditableMode } from "../lib/editorMode";
import { useBackendErrorFormatter } from "../hooks/useBackendError";
import { projectNameFromPath } from "../lib/projects";
import { createEntityFile } from "../lib/schema/entity";
import { localizeSchema } from "../lib/schema/localizeSchema";
import { BIBLE_SCHEMA } from "../lib/schema/schemas";
import { useStatus } from "../state/status";

type BibleViewProps = {
  workspace: string;
  active: boolean;
  onOpenSource: (path: string) => void;
};

export function BibleView({ workspace, active, onOpenSource }: BibleViewProps) {
  const { t } = useI18n();
  const errorMessage = useBackendErrorFormatter();
  const displaySchema = localizeSchema(BIBLE_SCHEMA, t);
  const { setStatus, resetStatus } = useStatus();
  const confirm = useConfirm();
  const path = biblePath(workspace);
  const [mode, setMode] = useState<"read" | "edit">("read");
  const bible = useEntity(path, BIBLE_SCHEMA, {
    optional: true,
    autosave: true,
    active,
    readOnly: mode === "read",
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    if (bible.missing) {
      resetStatus();
      return;
    }
    setStatus({
      filePath: `bible/${BIBLE_ID}.md`,
      saveState: bible.state,
      dirty: bible.dirty,
      unsaved: bible.dirty,
      backup: bible.backup,
      mtimeMs: bible.loaded?.doc.mtimeMs,
    });
  }, [
    active,
    mode,
    bible.missing,
    bible.state,
    bible.dirty,
    bible.backup,
    bible.loaded?.doc.mtimeMs,
    setStatus,
    resetStatus,
  ]);

  const createBible = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      await createEntityFile(
        path,
        BIBLE_SCHEMA,
        { title: projectNameFromPath(workspace) },
        BIBLE_ID,
        projectNameFromPath(workspace),
      );
      await bible.reload();
      setMode("edit");
    } catch (reason) {
      setCreateError(errorMessage(reason));
    } finally {
      setCreating(false);
    }
  };

  const title = String(bible.values.title || projectNameFromPath(workspace));

  const changeMode = async (next: "read" | "edit") => {
    if (next === mode) return;
    if (next === "read" && mode === "edit") {
      const leave = await leaveEditableMode(bible, confirm, {
        title: t.common.unsavedTitle,
        body: t.common.unsavedLeave,
        confirmLabel: t.common.leaveWithoutSaving,
        tone: "danger",
      });
      if (!leave) return;
    }
    setMode(next);
  };

  return (
    <section className="view">
      <div className="view__scroll">
        <div className="view__inner">
          <h1 className="view__title">{t.bible.title}</h1>
          <p className="view__subtitle">{t.bible.subtitle}</p>

          {bible.missing ? (
            <div className="empty-state">
              <TAB_ICONS.read size={28} />
              <h2>{t.bible.emptyTitle}</h2>
              <p>{t.bible.emptyBody}</p>
              <button type="button" className="btn btn--primary" disabled={creating} onClick={() => void createBible()}>
                <Plus />
                {creating ? t.bible.creating : t.bible.create}
              </button>
              {createError && <p className="create-form__error">{createError}</p>}
            </div>
          ) : (
            <section
              className="entity-card"
              onBlur={(event) => {
                if (shouldFlushEditorBlur(event.currentTarget, event.relatedTarget)) {
                  void bible.flush();
                }
              }}
            >
              <EntityHeader
                title={title}
                path={`bible/${BIBLE_ID}.md`}
                dirty={bible.dirty}
                state={bible.state}
                saveLabel={t.bible.save}
                readOnly={mode === "read"}
                onSave={() => void bible.save()}
                tabs={
                  <SegmentedTabs
                    label={t.bible.modeLabel}
                    tabs={[
                      {
                        id: "read",
                        label: t.common.read,
                        icon: TAB_ICONS.read,
                        active: mode === "read",
                        onSelect: () => void changeMode("read"),
                      },
                      {
                        id: "edit",
                        label: t.common.edit,
                        icon: TAB_ICONS.edit,
                        active: mode === "edit",
                        onSelect: () => void changeMode("edit"),
                      },
                      {
                        id: "source",
                        label: t.forms.source,
                        icon: TAB_ICONS.source,
                        onSelect: () => onOpenSource(path),
                      },
                    ]}
                  />
                }
              />
              <EntityAlerts
                state={bible.state}
                error={bible.error}
                onReload={() => void bible.reload()}
                onOverwrite={() => void bible.save(true)}
                onRetry={() => void bible.save()}
              />
              <div className="entity-card__body">
                {bible.loading ? (
                  <div className="split__hint">{t.editor.loading}</div>
                ) : mode === "read" ? (
                  <EntityReadView
                    schema={displaySchema}
                    values={bible.values}
                    variant="longform"
                  />
                ) : (
                  <EntityForm schema={displaySchema} values={bible.values} onChange={bible.setValue} />
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
