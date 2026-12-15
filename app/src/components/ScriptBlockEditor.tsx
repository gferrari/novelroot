import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  GitBranch,
  GripVertical,
  Image,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { useConfirm } from "./ConfirmProvider";
import { MediaPicker } from "./MediaPicker";
import type { ScriptCatalogs } from "../hooks/useScriptCatalogs";
import { useI18n } from "../i18n/useI18n";
import { mediaReferenceValue } from "../lib/media";
import { createUndoHistory, recordUndo, redoStep, undoStep } from "../lib/undoHistory";
import {
  createScriptBlock,
  insertScriptBlock,
  moveScriptBlock,
  parseScript,
  removeScriptBlock,
  serializeScript,
  SCRIPT_DEFAULT_TEXTS,
  speakerLabel,
  splitHiddenSpeaker,
  type ScriptBlock,
  type ScriptBlockType,
  type ScriptChoiceBlock,
  type ScriptChoiceOption,
  type ScriptDialogueBlock,
  type ScriptDocument,
  type ScriptJumpBlock,
  type ScriptNarrationBlock,
  type ScriptSetBlock,
  type ScriptStageBlock,
} from "../lib/scriptBlocks";

type ScriptBlockEditorProps = {
  workspace: string;
  content: string;
  onChange: (value: string) => void;
  characterColors: Readonly<Record<string, string>>;
  catalogs: ScriptCatalogs;
};

const BLOCK_TYPES: ScriptBlockType[] = [
  "dialogue",
  "narration",
  "background",
  "sound",
  "transition",
  "effect",
  "choice",
  "jump",
  "set",
];

function StageIcon({ type }: { type: ScriptStageBlock["type"] }) {
  if (type === "background") return <Image size={13} />;
  if (type === "sound") return <Volume2 size={13} />;
  if (type === "effect") return <Sparkles size={13} />;
  return <ArrowRight size={13} />;
}

export function ScriptBlockEditor({
  workspace,
  content,
  onChange,
  characterColors,
  catalogs,
}: ScriptBlockEditorProps) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const document = useMemo(() => parseScript(content), [content]);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [speakerMenu, setSpeakerMenu] = useState<number | null>(null);
  // While typing a speaker we keep the raw text locally: committing an empty
  // value would serialize the default "Personaje" and fight the user.
  const [speakerDraft, setSpeakerDraft] = useState<{ index: number; value: string } | null>(
    null,
  );
  const [insertMenu, setInsertMenu] = useState<number | null>(null);
  const [mediaPicker, setMediaPicker] = useState<{ index: number; type: "background" | "sound" } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; after: boolean } | null>(null);
  const [ghost, setGhost] = useState<{
    type: ScriptBlock["type"];
    label: string;
    text: string;
    x: number;
    y: number;
    width: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Undo history of the serialized script. Consecutive edits inside the same
  // field merge into one step, so Ctrl+Z reverts a whole typed burst or an
  // inserted block, not a single keystroke.
  const history = useRef(createUndoHistory());

  useEffect(() => {
    if (focusIndex === null) return;
    const element = rootRef.current?.querySelector<HTMLElement>(
      `[data-block-index="${focusIndex}"] [data-editable]`,
    );
    element?.focus();
    setFocusIndex(null);
  }, [focusIndex, document.blocks.length]);

  const commit = (next: ScriptDocument, mergeKey?: string) => {
    const value = serializeScript(next);
    if (value === content) return;
    recordUndo(history.current, content, mergeKey);
    onChange(value);
  };

  const undo = () => {
    const previous = undoStep(history.current, content);
    if (previous === null) return;
    setSpeakerDraft(null);
    setSpeakerMenu(null);
    setInsertMenu(null);
    onChange(previous);
  };

  const redo = () => {
    const next = redoStep(history.current, content);
    if (next === null) return;
    setSpeakerDraft(null);
    setSpeakerMenu(null);
    setInsertMenu(null);
    onChange(next);
  };

  const replaceBlock = (index: number, block: ScriptBlock, mergeKey?: string) => {
    commit(
      {
        ...document,
        blocks: document.blocks.map((current, position) => (position === index ? block : current)),
      },
      mergeKey,
    );
  };

  const updateDialogue = (index: number, block: ScriptDialogueBlock, patch: Partial<ScriptDialogueBlock>) => {
    replaceBlock(index, { ...block, ...patch }, `dialogue:${index}:${Object.keys(patch).join("+")}`);
  };

  const updateNarration = (
    index: number,
    block: ScriptNarrationBlock,
    patch: Partial<ScriptNarrationBlock>,
  ) => {
    replaceBlock(index, { ...block, ...patch }, `narration:${index}`);
  };

  const updateStage = (index: number, block: ScriptStageBlock, value: string) => {
    replaceBlock(index, { ...block, value }, `stage:${index}`);
  };

  const updateChoice = (
    index: number,
    block: ScriptChoiceBlock,
    patch: Partial<Pick<ScriptChoiceBlock, "text">>,
  ) => {
    replaceBlock(index, { ...block, ...patch }, `choice:${index}`);
  };

  const updateOption = (
    index: number,
    block: ScriptChoiceBlock,
    optionIndex: number,
    patch: Partial<ScriptChoiceOption>,
  ) => {
    const options = block.options.map((option, current) =>
      current === optionIndex ? { ...option, ...patch } : option,
    );
    replaceBlock(index, { ...block, options }, `option:${index}:${optionIndex}:${Object.keys(patch).join("+")}`);
  };

  const updateJump = (index: number, block: ScriptJumpBlock, patch: Partial<ScriptJumpBlock>) => {
    replaceBlock(index, { ...block, ...patch }, `jump:${index}:${Object.keys(patch).join("+")}`);
  };

  const updateSet = (index: number, block: ScriptSetBlock, patch: Partial<ScriptSetBlock>) => {
    replaceBlock(index, { ...block, ...patch }, `set:${index}:${Object.keys(patch).join("+")}`);
  };

  const addOption = (index: number, block: ScriptChoiceBlock) => {
    replaceBlock(index, {
      ...block,
      options: [...block.options, { text: SCRIPT_DEFAULT_TEXTS.option }],
    });
  };

  const removeOption = (index: number, block: ScriptChoiceBlock, optionIndex: number) => {
    replaceBlock(index, {
      ...block,
      options: block.options.filter((_, current) => current !== optionIndex),
    });
  };

  const insertAt = (index: number, type: ScriptBlockType) => {
    const block = createScriptBlock(type, {
      speaker: catalogs.characters[0]?.value ?? SCRIPT_DEFAULT_TEXTS.speaker,
    });
    commit(insertScriptBlock(document, index, block));
    setInsertMenu(null);
    setFocusIndex(index);
  };

  const deleteBlock = async (index: number, block: ScriptBlock) => {
    const accepted = await confirm({
      title: t.editor.blocks.deleteTitle,
      body: `${blockTypeLabel(block.type)}. ${t.editor.blocks.deleteBody}`,
      confirmLabel: t.editor.blocks.delete,
      tone: "danger",
    });
    if (!accepted) return;
    commit(removeScriptBlock(document, index));
    setInsertMenu(null);
  };

  const blockTypeLabel = (type: ScriptBlock["type"]) => {
    switch (type) {
      case "dialogue":
        return t.editor.blocks.dialogue;
      case "narration":
        return t.editor.blocks.narration;
      case "background":
        return t.editor.blocks.background;
      case "sound":
        return t.editor.blocks.sound;
      case "transition":
        return t.editor.blocks.transition;
      case "effect":
        return t.editor.blocks.effect;
      case "choice":
        return t.editor.blocks.choice;
      case "jump":
        return t.editor.blocks.jump;
      case "set":
        return t.editor.blocks.set;
      case "unknown":
        return t.editor.blocks.unknown;
    }
  };

  const insertMenuFor = (index: number) => (
    <div className="block-insert-menu">
      <span>{t.editor.blocks.insertAfter}</span>
      {BLOCK_TYPES.map((type) => (
        <button
          key={type}
          type="button"
          className="btn btn--ghost"
          onClick={() => insertAt(index + 1, type)}
        >
          {blockTypeLabel(type)}
        </button>
      ))}
    </div>
  );

  const beginPointerDrag = (event: ReactPointerEvent<HTMLElement>, index: number) => {
    if (event.button !== 0) return;
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;
    let currentDrop: { index: number; after: boolean } | null = null;
    const root = globalThis.document;
    const dragged = document.blocks[index];
    const preview = !dragged
      ? ""
      : dragged.type === "dialogue"
        ? `${dragged.speaker}: ${dragged.text}`
        : dragged.type === "jump"
          ? `${dragged.target ?? t.editor.blocks.noTarget}${dragged.condition ? ` · if ${dragged.condition}` : ""}`
          : dragged.type === "set"
            ? `${dragged.variable} ${dragged.operator === "set" ? "=" : dragged.operator} ${dragged.value}`
            : dragged.type === "narration" || dragged.type === "choice" || dragged.type === "unknown"
              ? dragged.text
              : dragged.value;
    const ghostType = dragged?.type ?? "unknown";
    const rowElement = root.querySelector<HTMLElement>(`[data-block-index="${index}"]`);
    const ghostWidth = Math.min(Math.max(rowElement?.getBoundingClientRect().width ?? 360, 280), 460);

    const updateGhost = (clientX: number, clientY: number) => {
      setGhost({
        type: ghostType,
        label: blockTypeLabel(ghostType),
        text: preview,
        x: clientX + 14,
        y: clientY + 12,
        width: ghostWidth,
      });
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (!active) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
        active = true;
        setDragFrom(index);
        root.body.classList.add("block-dragging");
      }
      moveEvent.preventDefault();

      const hit = root.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const row = hit?.closest<HTMLElement>(".block");
      if (!row) {
        currentDrop = null;
        setDropTarget(null);
        updateGhost(moveEvent.clientX, moveEvent.clientY);
        return;
      }
      const targetIndex = Number(row.dataset.blockIndex);
      if (!Number.isFinite(targetIndex)) return;
      const rect = row.getBoundingClientRect();
      const after = moveEvent.clientY > rect.top + rect.height / 2;
      if (
        !currentDrop ||
        currentDrop.index !== targetIndex ||
        currentDrop.after !== after
      ) {
        currentDrop = { index: targetIndex, after };
        setDropTarget(currentDrop);
      }
      updateGhost(moveEvent.clientX, moveEvent.clientY);
    };

    const finish = (apply: boolean) => {
      globalThis.removeEventListener("pointermove", onMove);
      globalThis.removeEventListener("pointerup", onUp);
      globalThis.removeEventListener("pointercancel", onCancel);
      root.body.classList.remove("block-dragging");
      if (apply && active && currentDrop) {
        let target = currentDrop.index + (currentDrop.after ? 1 : 0);
        if (index < target) target -= 1;
        if (target !== index) {
          commit(moveScriptBlock(document, index, target));
        }
      }
      setDragFrom(null);
      setDropTarget(null);
      setGhost(null);
    };

    const onUp = () => finish(true);
    const onCancel = () => finish(false);

    globalThis.addEventListener("pointermove", onMove, { passive: false });
    globalThis.addEventListener("pointerup", onUp);
    globalThis.addEventListener("pointercancel", onCancel);
  };

  return (
    <>
      <div
        className="block-editor"
        ref={rootRef}
        onKeyDown={(event) => {
          if (!(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
          const key = event.key.toLowerCase();
          if (key === "z" && !event.shiftKey) {
            event.preventDefault();
            undo();
          } else if (key === "y" || (key === "z" && event.shiftKey)) {
            event.preventDefault();
            redo();
          }
        }}
      >
      <datalist id="script-speakers">
        {catalogs.characters.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </datalist>
      <datalist id="script-backgrounds">
        {catalogs.backgrounds.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </datalist>
      <datalist id="script-sounds">
        {catalogs.sounds.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </datalist>

      <div className="block-editor__toolbar">
        <span>{t.editor.blocks.insert}</span>
        {BLOCK_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className="btn btn--ghost"
            onClick={() => insertAt(document.blocks.length, type)}
          >
            <Plus size={13} />
            {blockTypeLabel(type)}
          </button>
        ))}
      </div>

      {document.blocks.length === 0 ? (
        <div className="block-editor__empty">
          <strong>{t.editor.blocks.emptyTitle}</strong>
          <p>{t.editor.blocks.emptyBody}</p>
        </div>
      ) : (
        <div className="block-list">
          {document.blocks.map((block, index) => {
            const isDropTarget = dropTarget?.index === index;
            const typeLabel = blockTypeLabel(block.type);
            return (
              <div key={index} className="block-list__item">
                <div
                  className={[
                    "block",
                    `block--${block.type}`,
                    dragFrom === index ? "block--dragging" : "",
                    isDropTarget && dropTarget?.after ? "block--drop-after" : "",
                    isDropTarget && !dropTarget?.after ? "block--drop-before" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-block-index={index}
                  style={
                    block.type === "dialogue"
                      ? ({
                          "--speaker-color":
                            characterColors[block.speaker] ?? "var(--accent)",
                        } as CSSProperties)
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className="block__drag"
                    title={t.editor.blocks.dragBlock}
                    aria-label={t.editor.blocks.dragBlock}
                    onPointerDown={(event) => beginPointerDrag(event, index)}
                  >
                    <GripVertical size={15} />
                  </button>
                  <span className="block__number">{index + 1}</span>
                  <span className="block__type">
                    {block.type === "background" ||
                    block.type === "sound" ||
                    block.type === "transition" ||
                    block.type === "effect" ? (
                      <StageIcon type={block.type} />
                    ) : block.type === "choice" ? (
                      <GitBranch size={13} />
                    ) : block.type === "jump" ? (
                      <ArrowRight size={13} />
                    ) : block.type === "set" ? (
                      <Plus size={13} />
                    ) : null}
                    {typeLabel}
                  </span>

                  <div className="block__body">
                    {block.type === "narration" && (
                      <textarea
                        className="block__text block__text--narration"
                        data-editable
                        value={block.text}
                        rows={Math.min(8, Math.max(2, block.text.split("\n").length))}
                        onChange={(event) =>
                          updateNarration(index, block, { text: event.target.value })
                        }
                      />
                    )}

                    {block.type === "dialogue" && (
                      <div className="block__dialogue">
                        <div
                          className="block__speaker"
                          style={{
                            "--speaker-color":
                              characterColors[block.speaker] ?? "var(--accent)",
                          } as CSSProperties}
                          onBlur={(event) => {
                            if (
                              !event.currentTarget.contains(
                                event.relatedTarget as Node | null,
                              )
                            ) {
                              setSpeakerMenu(null);
                            }
                          }}
                        >
                          <input
                            className="block__speaker-input"
                            data-editable
                            aria-label={t.editor.blocks.speaker}
                            list="script-speakers"
                            value={
                              speakerDraft?.index === index
                                ? speakerDraft.value
                                : splitHiddenSpeaker(block.speaker).name
                            }
                            placeholder={t.editor.blocks.speakerPlaceholder}
                            onFocus={() => setSpeakerMenu(index)}
                            onChange={(event) => {
                              const value = event.target.value;
                              const hidden = splitHiddenSpeaker(block.speaker).hidden;
                              setSpeakerDraft({ index, value });
                              if (value.trim()) {
                                updateDialogue(index, block, {
                                  speaker: speakerLabel(value, hidden),
                                });
                              }
                            }}
                            onBlur={() => {
                              const current = splitHiddenSpeaker(block.speaker);
                              const value =
                                speakerDraft?.index === index
                                  ? speakerDraft.value
                                  : current.name;
                              setSpeakerDraft(null);
                              if (value.trim() && value !== current.name) {
                                updateDialogue(index, block, {
                                  speaker: speakerLabel(value, current.hidden),
                                });
                              }
                            }}
                          />
                          {splitHiddenSpeaker(block.speaker).name &&
                            splitHiddenSpeaker(block.speaker).name !== "???" && (
                              <button
                                type="button"
                                className={`block__speaker-mystery${
                                  splitHiddenSpeaker(block.speaker).hidden ? " is-on" : ""
                                }`}
                                aria-pressed={splitHiddenSpeaker(block.speaker).hidden}
                                title={t.editor.blocks.hideSpeaker}
                                onClick={() => {
                                  const identity = splitHiddenSpeaker(block.speaker);
                                  updateDialogue(index, block, {
                                    speaker: speakerLabel(identity.name, !identity.hidden),
                                  });
                                }}
                              >
                                ???
                              </button>
                            )}
                          <button
                            type="button"
                            className="block__speaker-toggle"
                            aria-label={t.editor.blocks.speaker}
                            aria-expanded={speakerMenu === index}
                            onClick={() =>
                              setSpeakerMenu(speakerMenu === index ? null : index)
                            }
                          >
                            <ChevronDown size={12} />
                          </button>
                          {speakerMenu === index && catalogs.characters.length > 0 && (
                            <div className="block__speaker-menu" role="listbox">
                              {catalogs.characters.map((option) => (
                                <button
                                  key={option.value}
                                  type="button"
                                  role="option"
                                  aria-selected={
                                    splitHiddenSpeaker(block.speaker).name === option.value
                                  }
                                  className={
                                    splitHiddenSpeaker(block.speaker).name === option.value
                                      ? "is-active"
                                      : undefined
                                  }
                                  onClick={() => {
                                    const identity = splitHiddenSpeaker(block.speaker);
                                    // Picking a character for a bare "???" keeps the mystery.
                                    const hidden =
                                      identity.hidden || identity.name === "???";
                                    updateDialogue(index, block, {
                                      speaker: speakerLabel(option.value, hidden),
                                    });
                                    setSpeakerMenu(null);
                                  }}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <input
                          className="block__text"
                          value={block.text}
                          placeholder={t.editor.blocks.newDialogue}
                          onChange={(event) =>
                            updateDialogue(index, block, { text: event.target.value })
                          }
                        />
                      </div>
                    )}

                    {(block.type === "background" ||
                      block.type === "sound" ||
                      block.type === "transition" ||
                      block.type === "effect") && (
                      <div className={block.type === "background" || block.type === "sound" ? "block__media-input" : undefined}>
                        <input
                          className="block__text"
                          data-editable
                          list={
                            block.type === "background"
                              ? "script-backgrounds"
                              : block.type === "sound"
                                ? "script-sounds"
                                : undefined
                          }
                          value={block.value}
                          placeholder={
                            block.type === "background"
                              ? t.editor.blocks.backgroundPlaceholder
                              : block.type === "sound"
                                ? t.editor.blocks.soundPlaceholder
                                : block.type === "transition"
                                  ? t.editor.blocks.transitionPlaceholder
                                  : t.editor.blocks.effectPlaceholder
                          }
                          onChange={(event) => updateStage(index, block, event.target.value)}
                        />
                        {(block.type === "background" || block.type === "sound") && (
                          <button
                            type="button"
                            className="btn btn--ghost block__media-pick"
                            onClick={() => setMediaPicker({ index, type: block.type === "background" ? "background" : "sound" })}
                            title={t.media.pickerTitle}
                          >
                            {block.type === "background" ? <Image size={13} /> : <Volume2 size={13} />}
                            {t.media.pickerTitle}
                          </button>
                        )}
                      </div>
                    )}

                    {block.type === "choice" && (
                      <div className="block__choice">
                        <input
                          className="block__text"
                          data-editable
                          value={block.text}
                          placeholder={t.editor.blocks.newChoice}
                          onChange={(event) =>
                            updateChoice(index, block, { text: event.target.value })
                          }
                        />
                        <div className="block__options">
                          {block.options.map((option, optionIndex) => (
                            <div className="block__option" key={optionIndex}>
                              <GitBranch size={12} />
                              <input
                                className="block__option-text"
                                data-editable
                                value={option.text}
                                placeholder={t.editor.blocks.newOption}
                                onChange={(event) =>
                                  updateOption(index, block, optionIndex, {
                                    text: event.target.value,
                                  })
                                }
                              />
                              <select
                                className="block__option-target"
                                value={option.target ?? ""}
                                aria-label={t.editor.blocks.target}
                                onChange={(event) =>
                                  updateOption(index, block, optionIndex, {
                                    target: event.target.value || undefined,
                                  })
                                }
                              >
                                <option value="">{t.editor.blocks.noTarget}</option>
                                {option.target &&
                                  !catalogs.scenes.some(
                                    (sceneOption) => sceneOption.value === option.target,
                                  ) && (
                                    <option value={option.target}>
                                      {option.target} · {t.map.missingTarget}
                                    </option>
                                  )}
                                {catalogs.scenes.map((sceneOption) => (
                                  <option key={sceneOption.value} value={sceneOption.value}>
                                    {sceneOption.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                className="block__option-flag"
                                value={option.flag ?? ""}
                                placeholder={t.editor.blocks.flagPlaceholder}
                                aria-label={t.editor.blocks.flag}
                                onChange={(event) =>
                                  updateOption(index, block, optionIndex, {
                                    flag: event.target.value || undefined,
                                  })
                                }
                              />
                              <input
                                className="block__option-flag"
                                value={option.condition ?? ""}
                                placeholder={t.editor.blocks.conditionPlaceholder}
                                aria-label={t.editor.blocks.condition}
                                onChange={(event) =>
                                  updateOption(index, block, optionIndex, {
                                    condition: event.target.value || undefined,
                                  })
                                }
                              />
                              <input
                                className="block__option-flag"
                                value={option.unless ?? ""}
                                placeholder={t.editor.blocks.unlessPlaceholder}
                                aria-label={t.editor.blocks.unless}
                                onChange={(event) =>
                                  updateOption(index, block, optionIndex, {
                                    unless: event.target.value || undefined,
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="block__icon"
                                title={t.editor.blocks.removeOption}
                                aria-label={t.editor.blocks.removeOption}
                                onClick={() => removeOption(index, block, optionIndex)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                          {block.options.length === 0 && (
                            <span className="block__option-empty">
                              {t.editor.blocks.noOptions}
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn btn--ghost block__add-option"
                            onClick={() => addOption(index, block)}
                          >
                            <Plus size={12} />
                            {t.editor.blocks.addOption}
                          </button>
                        </div>
                      </div>
                    )}

                    {block.type === "jump" && (
                      <div className="block__jump">
                        <select
                          className="block__option-target"
                          value={block.target ?? ""}
                          aria-label={t.editor.blocks.target}
                          onChange={(event) =>
                            updateJump(index, block, {
                              target: event.target.value || undefined,
                            })
                          }
                        >
                          <option value="">{t.editor.blocks.noTarget}</option>
                          {block.target &&
                            !catalogs.scenes.some(
                              (sceneOption) => sceneOption.value === block.target,
                            ) && (
                              <option value={block.target}>
                                {block.target} · {t.map.missingTarget}
                              </option>
                            )}
                          {catalogs.scenes.map((sceneOption) => (
                            <option key={sceneOption.value} value={sceneOption.value}>
                              {sceneOption.label}
                            </option>
                          ))}
                        </select>
                        <input
                          className="block__option-flag"
                          data-editable
                          value={block.condition ?? ""}
                          placeholder={t.editor.blocks.conditionPlaceholder}
                          aria-label={t.editor.blocks.condition}
                          onChange={(event) =>
                            updateJump(index, block, {
                              condition: event.target.value || undefined,
                            })
                          }
                        />
                        <input
                          className="block__option-flag"
                          value={block.unless ?? ""}
                          placeholder={t.editor.blocks.unlessPlaceholder}
                          aria-label={t.editor.blocks.unless}
                          onChange={(event) =>
                            updateJump(index, block, {
                              unless: event.target.value || undefined,
                            })
                          }
                        />
                      </div>
                    )}

                    {block.type === "set" && (
                      <div className="block__set">
                        <input
                          className="block__option-flag"
                          data-editable
                          value={block.variable}
                          placeholder={t.editor.blocks.variable}
                          aria-label={t.editor.blocks.variable}
                          onChange={(event) =>
                            updateSet(index, block, { variable: event.target.value })
                          }
                        />
                        <select
                          className="block__option-target"
                          value={block.operator}
                          aria-label={t.editor.blocks.operator}
                          onChange={(event) =>
                            updateSet(index, block, {
                              operator: event.target.value as ScriptSetBlock["operator"],
                            })
                          }
                        >
                          <option value="set">{t.editor.blocks.setOperatorSet}</option>
                          <option value="increment">{t.editor.blocks.setOperatorIncrement}</option>
                          <option value="decrement">{t.editor.blocks.setOperatorDecrement}</option>
                        </select>
                        <input
                          className="block__option-flag"
                          value={block.value}
                          placeholder={t.editor.blocks.value}
                          aria-label={t.editor.blocks.value}
                          onChange={(event) =>
                            updateSet(index, block, { value: event.target.value })
                          }
                        />
                      </div>
                    )}

                    {block.type === "unknown" && (
                      <div className="block__unknown">
                        <span>
                          <AlertTriangle size={12} />
                          {t.editor.blocks.unknownHint}
                        </span>
                        <pre>{block.text}</pre>
                      </div>
                    )}
                  </div>

                  <div className="block__actions">
                    <button
                      type="button"
                      className="block__icon"
                      title={t.editor.blocks.insertAfter}
                      aria-label={t.editor.blocks.insertAfter}
                      onClick={() =>
                        setInsertMenu(insertMenu === index ? null : index)
                      }
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      type="button"
                      className="block__icon block__icon--danger"
                      title={t.editor.blocks.delete}
                      aria-label={t.editor.blocks.delete}
                      onClick={() => void deleteBlock(index, block)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {insertMenu === index && insertMenuFor(index)}
              </div>
            );
          })}
        </div>
      )}
      </div>
      {mediaPicker && (
        <MediaPicker
          workspace={workspace}
          allowedKinds={mediaPicker.type === "background" ? ["background", "cg"] : ["audio"]}
          allowedRoles={mediaPicker.type === "background" ? ["background"] : ["music", "sfx", "voice"]}
          onClose={() => setMediaPicker(null)}
          onSelect={(asset) => {
            const block = document.blocks[mediaPicker.index];
            if (block && (block.type === "background" || block.type === "sound")) {
              updateStage(mediaPicker.index, block, mediaReferenceValue(asset, mediaPicker.type));
            }
            setMediaPicker(null);
          }}
        />
      )}
      {ghost &&
        createPortal(
          <div
            className={`block-drag-ghost block-drag-ghost--${ghost.type}`}
            style={{
              left: ghost.x,
              top: ghost.y,
              width: ghost.width,
            }}
          >
            <span>{ghost.label}</span>
            <strong>{ghost.text || "—"}</strong>
          </div>,
          globalThis.document.body,
        )}
    </>
  );
}
