import { useState } from "react";
import { Plus, Type } from "lucide-react";
import type { EditorFontMode } from "../lib/editorPreferences";
import { scriptBlockSnippet, type ScriptBlockType } from "../lib/scriptBlocks";
import { useI18n } from "../i18n/useI18n";
import { MarkdownEditor } from "./MarkdownEditor";

type ScriptSourceEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onCursor: (line: number, col: number) => void;
  characterColors: Readonly<Record<string, string>>;
  fontMode: EditorFontMode;
  onToggleFont: () => void;
  revealLine?: number | null;
};

const INSERT_TYPES: ScriptBlockType[] = [
  "dialogue",
  "narration",
  "background",
  "choice",
  "jump",
  "set",
  "sound",
  "transition",
  "effect",
];

export function ScriptSourceEditor({
  value,
  onChange,
  onCursor,
  characterColors,
  fontMode,
  onToggleFont,
  revealLine = null,
}: ScriptSourceEditorProps) {
  const { t } = useI18n();
  const [insertRequest, setInsertRequest] = useState<{ nonce: number; text: string } | null>(
    null,
  );

  const insert = (type: ScriptBlockType) => {
    setInsertRequest({
      nonce: Date.now(),
      text: `\n${scriptBlockSnippet(type)}\n`,
    });
  };

  const label = (type: ScriptBlockType) => {
    switch (type) {
      case "dialogue":
        return t.editor.blocks.dialogue;
      case "narration":
        return t.editor.blocks.narration;
      case "background":
        return t.editor.blocks.background;
      case "choice":
        return t.editor.blocks.choice;
      case "jump":
        return t.editor.blocks.jump;
      case "set":
        return t.editor.blocks.set;
      case "sound":
        return t.editor.blocks.sound;
      case "transition":
        return t.editor.blocks.transition;
      case "effect":
        return t.editor.blocks.effect;
      case "unknown":
        return t.editor.blocks.unknown;
    }
  };

  return (
    <div className="source-editor-view">
      <div className="source-editor-view__toolbar">
        <span>{t.editor.blocks.sourceInsert}</span>
        <button
          type="button"
          className="btn btn--ghost source-editor-view__font-toggle"
          aria-pressed={fontMode === "proportional"}
          title={fontMode === "mono" ? t.editor.useProportional : t.editor.useMono}
          onClick={onToggleFont}
        >
          <Type />
          {fontMode === "mono" ? t.editor.useProportional : t.editor.useMono}
        </button>
        {INSERT_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className="btn btn--ghost"
            onClick={() => insert(type)}
          >
            <Plus size={13} />
            {label(type)}
          </button>
        ))}
      </div>
      <div className="source-editor-view__body">
        <MarkdownEditor
          value={value}
          onChange={onChange}
          onCursor={onCursor}
          characterColors={characterColors}
          fontMode={fontMode}
          insertRequest={insertRequest}
          revealLine={revealLine}
        />
      </div>
      <p className="source-editor-view__hint">{t.editor.blocks.sourceHint}</p>
    </div>
  );
}
