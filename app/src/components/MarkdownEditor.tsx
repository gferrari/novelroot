import { useEffect, useRef } from "react";
import { Compartment, EditorState, Facet } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { tags } from "@lezer/highlight";
import { useI18n } from "../i18n/useI18n";
import type { EditorFontMode } from "../lib/editorPreferences";
import { speakerColor, speakerLabelAt } from "../lib/speakerLabels";

const novelrootTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--text)",
    backgroundColor: "var(--bg)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "var(--font-mono)",
    lineHeight: "1.75",
  },
  ".cm-content": {
    padding: "28px 0 80px",
    caretColor: "var(--accent)",
  },
  ".cm-line": {
    padding: "0 32px",
  },
  ".cm-gutters": {
    paddingLeft: "8px",
    color: "var(--text-faint)",
    backgroundColor: "var(--bg)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "40px",
    padding: "0 12px 0 8px",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--surface) 55%, transparent)",
  },
  ".cm-activeLineGutter": {
    color: "var(--text-muted)",
    backgroundColor: "transparent",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--accent-soft)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent)",
    borderLeftWidth: "2px",
  },
  ".cm-panels": {
    color: "var(--text)",
    backgroundColor: "var(--bg-elevated)",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--accent-soft)",
    outline: "1px solid var(--accent-line)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--accent-soft)",
  },
  ".cm-tooltip": {
    color: "var(--text)",
    backgroundColor: "var(--bg-elevated)",
    border: "1px solid var(--border)",
  },
});

const novelrootHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: "var(--text)", fontWeight: "700", fontSize: "1.35em" },
  {
    tag: [tags.heading2, tags.heading3, tags.heading4, tags.heading5, tags.heading6],
    color: "var(--text)",
    fontWeight: "650",
  },
  { tag: tags.strong, color: "var(--text)", fontWeight: "700" },
  { tag: tags.emphasis, color: "var(--text)", fontStyle: "italic" },
  { tag: tags.link, color: "var(--accent)", textDecoration: "underline" },
  { tag: tags.url, color: "var(--text-muted)" },
  { tag: tags.monospace, color: "var(--accent)" },
  { tag: tags.quote, color: "var(--text-muted)", fontStyle: "italic" },
  { tag: tags.list, color: "var(--accent)" },
  { tag: tags.meta, color: "var(--text-faint)" },
  { tag: tags.comment, color: "var(--text-faint)" },
  { tag: tags.processingInstruction, color: "var(--text-faint)" },
]);

function frontMatterDecorations(view: EditorView): DecorationSet {
  const { doc } = view.state;
  if (doc.lines < 2 || doc.line(1).text.trim() !== "---") {
    return Decoration.none;
  }

  let end = 0;
  for (let line = 2; line <= doc.lines; line += 1) {
    if (doc.line(line).text.trim() === "---") {
      end = line;
      break;
    }
  }
  if (!end) return Decoration.none;

  const ranges = [];
  for (let line = 1; line <= end; line += 1) {
    ranges.push(Decoration.line({ class: "cm-frontmatter" }).range(doc.line(line).from));
  }
  return Decoration.set(ranges);
}

const frontMatterPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = frontMatterDecorations(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = frontMatterDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const speakerColorsFacet = Facet.define<
  Readonly<Record<string, string>>,
  Readonly<Record<string, string>>
>({
  combine: (values) => Object.assign({}, ...values),
});
const speakerCompartment = new Compartment();

function speakerDecorations(view: EditorView): DecorationSet {
  const colors = view.state.facet(speakerColorsFacet);
  const ranges = [];
  for (let number = 1; number <= view.state.doc.lines; number += 1) {
    const line = view.state.doc.line(number);
    const label = speakerLabelAt(line.text);
    if (!label) continue;
    const color = colors[label.name] ?? speakerColor(label.name);
    ranges.push(
      Decoration.mark({
        class: "cm-speaker cm-speaker--custom",
        attributes: { style: `--speaker-color: ${color}` },
      }).range(line.from + label.from, line.from + label.to),
    );
  }
  return Decoration.set(ranges);
}

const speakerPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = speakerDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.startState.facet(speakerColorsFacet) !== update.state.facet(speakerColorsFacet)
      ) {
        this.decorations = speakerDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

type MarkdownEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onCursor?: (line: number, col: number) => void;
  characterColors?: Readonly<Record<string, string>>;
  fontMode?: EditorFontMode;
  insertRequest?: { nonce: number; text: string } | null;
  revealLine?: number | null;
};

export function MarkdownEditor({
  value,
  onChange,
  onCursor,
  characterColors = {},
  fontMode = "mono",
  insertRequest = null,
  revealLine = null,
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement>(null);
  const accessibilityCompartment = useRef(new Compartment());
  const editorLabel = t.editor.markdownEditorLabel;
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursor);
  const characterColorsRef = useRef(characterColors);
  const handledInsert = useRef(0);
  const handledReveal = useRef<number | null>(null);

  onChangeRef.current = onChange;
  onCursorRef.current = onCursor;
  characterColorsRef.current = characterColors;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        markdown(),
        EditorView.lineWrapping,
        accessibilityCompartment.current.of(
          EditorView.contentAttributes.of({
            "aria-label": editorLabel,
            spellcheck: "true",
          }),
        ),
        frontMatterPlugin,
        speakerCompartment.of([
          speakerColorsFacet.of(characterColorsRef.current),
          speakerPlugin,
        ]),
        novelrootTheme,
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        syntaxHighlighting(novelrootHighlight),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            onCursorRef.current?.(line.number, head - line.from + 1);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    onCursorRef.current?.(1, 1);

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: accessibilityCompartment.current.reconfigure(
        EditorView.contentAttributes.of({
          "aria-label": editorLabel,
          spellcheck: "true",
        }),
      ),
    });
  }, [editorLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !insertRequest || handledInsert.current === insertRequest.nonce) return;
    handledInsert.current = insertRequest.nonce;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: insertRequest.text },
      selection: { anchor: from + insertRequest.text.length },
      scrollIntoView: true,
    });
    view.focus();
  }, [insertRequest]);

  // Reveal a source line once the document has loaded. Re-runs when `value`
  // arrives asynchronously, but never steals the cursor on later edits.
  useEffect(() => {
    if (!revealLine || handledReveal.current === revealLine) return;
    const view = viewRef.current;
    if (!view || view.state.doc.lines < revealLine) return;
    handledReveal.current = revealLine;
    const line = view.state.doc.line(revealLine);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    view.focus();
  }, [revealLine, value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: speakerCompartment.reconfigure([
        speakerColorsFacet.of(characterColors),
        speakerPlugin,
      ]),
    });
  }, [characterColors]);

  return (
    <div
      ref={hostRef}
      className={`markdown-editor markdown-editor--${fontMode}`}
      style={{ height: "100%" }}
    />
  );
}
