import { useMemo, useState, type KeyboardEvent } from "react";
import {
  MessagesSquare,
  Rows3,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import {
  filterMatrixDialogue,
  filterMatrixScenes,
  type MatrixDialogueRow,
} from "../../../core/src/matrices.ts";
import { EmptyState } from "../components/EmptyState";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { useMatrixData } from "../hooks/useMatrixData";
import { useI18n } from "../i18n/useI18n";

type MatrixTab = "scenes" | "voices" | "state";
type NoteFilter = "all" | "none" | "pending" | "done";

type MatricesViewProps = {
  workspace: string;
  active: boolean;
  onOpenScriptAt: (sceneId: string, line: number) => void;
};

function noteState(row: MatrixDialogueRow): Exclude<NoteFilter, "all"> {
  if (row.notes.length === 0) return "none";
  return row.notes.every((note) => note.status === "done") ? "done" : "pending";
}

function chapterRank(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) && value.trim() !== "" ? number : Number.POSITIVE_INFINITY;
}

export function MatricesView({ workspace, active, onOpenScriptAt }: MatricesViewProps) {
  const { t } = useI18n();
  const { data, loading, error } = useMatrixData(workspace, active);
  const [tab, setTab] = useState<MatrixTab>("scenes");
  const [chapter, setChapter] = useState("");
  const [character, setCharacter] = useState("");
  const [location, setLocation] = useState("");
  const [variable, setVariable] = useState("");
  const [noteFilter, setNoteFilter] = useState<NoteFilter>("all");

  const index = data?.index;
  const chapters = useMemo(
    () =>
      [...new Set((index?.scenes ?? []).map((scene) => scene.chapter).filter(Boolean))]
        .sort((a, b) => chapterRank(a) - chapterRank(b) || a.localeCompare(b)),
    [index],
  );
  const locations = useMemo(
    () =>
      [...new Set((index?.scenes ?? []).map((scene) => scene.location).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" })),
    [index],
  );
  const characters = index?.characters ?? [];
  const variables = index?.variables ?? [];

  const scenes = useMemo(
    () =>
      index
        ? filterMatrixScenes(index, {
            chapter: chapter || undefined,
            location: location || undefined,
            character: character || undefined,
          })
        : [],
    [chapter, character, index, location],
  );

  const voices = useMemo(() => {
    if (!index) return [];
    const rows = character
      ? filterMatrixDialogue(index, { characterId: character, chapter: chapter || undefined })
      : index.dialogue.filter((row) => !chapter || row.chapter === chapter);
    return rows.filter((row) => noteFilter === "all" || noteState(row) === noteFilter);
  }, [chapter, character, index, noteFilter]);

  const stateRows = useMemo(() => {
    if (!index) return [];
    return variables
      .filter((name) => !variable || name === variable)
      .map((name) => {
        const ledger = index.ledgers[name];
        const sets = index.sets.filter((entry) => entry.variable === name);
        return { name, ledger, sets };
      });
  }, [index, variable, variables]);

  const openRow = (sceneId: string, line: number) => {
    if (!index?.scenes.find((scene) => scene.id === sceneId)?.scriptPath) return;
    onOpenScriptAt(sceneId, line);
  };

  const rowAction = (action: () => void, className = "matrix-row") => ({
    className,
    tabIndex: 0,
    onClick: action,
    onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      action();
    },
  });

  const tabs = (
    <SegmentedTabs
      label={t.matrices.title}
      tabs={[
        {
          id: "scenes",
          label: t.matrices.tabs.scenes,
          icon: Rows3,
          active: tab === "scenes",
          onSelect: () => setTab("scenes"),
        },
        {
          id: "voices",
          label: t.matrices.tabs.voices,
          icon: MessagesSquare,
          active: tab === "voices",
          onSelect: () => setTab("voices"),
        },
        {
          id: "state",
          label: t.matrices.tabs.state,
          icon: SlidersHorizontal,
          active: tab === "state",
          onSelect: () => setTab("state"),
        },
      ]}
    />
  );

  const select = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    options: { value: string; label: string }[],
    allLabel = t.matrices.filters.all,
  ) => (
    <label className="matrix-filter">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  if (loading && !index) {
    return (
      <div className="matrix-panel">
        <div className="split__hint">{t.matrices.loading}</div>
      </div>
    );
  }

  if (error && !index) {
    return (
      <div className="matrix-panel">
        <EmptyState icon={TriangleAlert} title={t.matrices.errorTitle} body={error} />
      </div>
    );
  }

  return (
    <div className="matrix-panel">
      <div className="matrix-panel__head">
        <div>
          <h2 className="matrix-panel__title">{t.matrices.title}</h2>
          <p className="matrix-panel__hint">{t.matrices.subtitle}</p>
        </div>
        {tabs}
      </div>

      <div className="matrix-filters">
        {tab !== "state" &&
          select(
            t.matrices.filters.chapter,
            chapter,
            setChapter,
            chapters.map((value) => ({ value, label: value })),
          )}
        {tab === "scenes" &&
          select(
            t.matrices.filters.location,
            location,
            setLocation,
            locations.map((value) => ({ value, label: value })),
          )}
        {tab !== "state" &&
          select(
            t.matrices.filters.character,
            character,
            setCharacter,
            characters.map((entry) => ({ value: entry.id, label: entry.name })),
          )}
        {tab === "voices" &&
          select(
            t.matrices.filters.note,
            noteFilter,
            (next) => setNoteFilter(next as NoteFilter),
            [
              { value: "none", label: t.matrices.noteStatus.none },
              { value: "pending", label: t.matrices.noteStatus.pending },
              { value: "done", label: t.matrices.noteStatus.done },
            ],
            t.matrices.filters.all,
          )}
        {tab === "state" &&
          select(
            t.matrices.filters.variable,
            variable,
            setVariable,
            variables.map((value) => ({ value, label: value })),
          )}
      </div>

      {tab === "scenes" && (
        <table className="matrix-table">
          <thead>
            <tr>
              <th>{t.matrices.columns.scene}</th>
              <th>{t.matrices.columns.chapter}</th>
              <th>{t.matrices.columns.title}</th>
              <th>{t.matrices.columns.location}</th>
              <th>{t.matrices.columns.movement}</th>
              <th>{t.matrices.columns.dialogue}</th>
              <th>{t.matrices.columns.blocks}</th>
            </tr>
          </thead>
          <tbody>
            {scenes.map((scene) => (
              <tr
                key={scene.id}
                {...rowAction(
                  () => openRow(scene.id, 1),
                  scene.scriptPath ? "matrix-row" : "matrix-row matrix-row--muted",
                )}
              >
                <td className="matrix-id">{scene.id}</td>
                <td>{scene.chapter}</td>
                <td>{scene.title}</td>
                <td>{scene.location || "—"}</td>
                <td>{scene.movement || "—"}</td>
                <td className="matrix-number">{scene.dialogueCount}</td>
                <td className="matrix-number">{scene.blockCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {tab === "voices" && (
        <>
          <table className="matrix-table">
            <thead>
              <tr>
                <th>{t.matrices.columns.scene}</th>
                <th>{t.matrices.columns.line}</th>
                <th>{t.matrices.columns.speaker}</th>
                <th>{t.matrices.columns.text}</th>
                <th>{t.matrices.columns.previous}</th>
                <th>{t.matrices.columns.next}</th>
                <th>{t.matrices.columns.note}</th>
              </tr>
            </thead>
            <tbody>
              {voices.map((row) => {
                const state = noteState(row);
                return (
                  <tr
                    key={`${row.sceneId}-${row.blockIndex}`}
                    {...rowAction(() => openRow(row.sceneId, row.line))}
                  >
                    <td className="matrix-id">{row.sceneId}</td>
                    <td className="matrix-number">{row.line}</td>
                    <td>
                      {row.speaker}
                      {row.speakerMatch === "ambiguous" && (
                        <span className="matrix-tag" title={row.characterIds.join(", ")}>
                          {t.matrices.ambiguous}
                        </span>
                      )}
                      {row.speakerMatch === "alias" && (
                        <span className="matrix-tag" title={row.characterIds.join(", ")}>
                          → {row.characterIds.join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="matrix-text">{row.text}</td>
                    <td className="matrix-text matrix-text--context">{row.previous?.text ?? "—"}</td>
                    <td className="matrix-text matrix-text--context">{row.next?.text ?? "—"}</td>
                    <td>
                      <span className={`matrix-note matrix-note--${state}`}>
                        {t.matrices.noteStatus[state]}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {voices.length === 0 && <div className="matrix-empty">{t.matrices.empty}</div>}
        </>
      )}

      {tab === "state" && (
        <>
          {stateRows.length === 0 ? (
            <div className="matrix-empty">
              {variables.length === 0 ? t.matrices.noVariables : t.matrices.empty}
            </div>
          ) : (
            <table className="matrix-table">
              <thead>
                <tr>
                  <th>{t.matrices.columns.variable}</th>
                  <th>{t.matrices.columns.type}</th>
                  <th>{t.matrices.columns.tracked}</th>
                  <th>{t.matrices.columns.initial}</th>
                  <th>{t.matrices.columns.final}</th>
                  <th>{t.matrices.columns.sets}</th>
                  <th>{t.matrices.columns.warnings}</th>
                </tr>
              </thead>
              <tbody>
                {stateRows.map(({ name, ledger, sets }) => (
                  <tr
                    key={name}
                    {...rowAction(() => {
                      const first = sets[0];
                      if (first) openRow(first.sceneId, first.line);
                    })}
                  >
                    <td className="matrix-id">{name}</td>
                    <td>{ledger?.type ?? "unknown"}</td>
                    <td>{ledger?.tracked ? "✓" : "—"}</td>
                    <td>{ledger?.initial ?? "∅"}</td>
                    <td>{ledger?.final ?? "∅"}</td>
                    <td className="matrix-number">{sets.length}</td>
                    <td className="matrix-number">{ledger?.warnings.length ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {index && index.checks.length > 0 && (
        <details className="matrix-checks">
          <summary>
            {index.checks.length} {t.matrices.checkCount}
          </summary>
          <ul>
            {index.checks.map((check, position) => (
              <li key={`${check.code}-${check.sceneId ?? ""}-${check.block ?? ""}-${position}`}>
                <strong>{check.code}</strong>
                {check.sceneId ? ` · ${check.sceneId}` : ""}
                {check.block !== undefined ? ` · #${check.block}` : ""}: {check.message}
              </li>
            ))}
          </ul>
        </details>
      )}

      {index && scenes.length === 0 && tab === "scenes" && (
        <div className="matrix-empty">{t.matrices.empty}</div>
      )}
    </div>
  );
}
