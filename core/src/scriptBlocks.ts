/**
 * Lossless script block model.
 *
 * The Markdown file remains the source of truth. This module only projects the
 * playable part of a script into blocks and serializes it back while keeping
 * the front-matter, the derived H1, unknown sections and unknown lines intact.
 */

export type ScriptEol = "\n" | "\r\n";

export type ScriptChoiceOption = {
  text: string;
  target?: string;
  flag?: string;
  /** `if:` condition. Evaluated by the engine, never by NovelRoot's reading UI. */
  condition?: string;
  /** `unless:` condition. Equivalent to the negation of `condition`. */
  unless?: string;
  /** Unknown metadata is kept verbatim so round trips do not lose it. */
  extra?: string[];
};

type ScriptBlockBase = {
  /** Blank lines before this block, kept so a round trip does not add or drop space. */
  leading: string[];
  /** Exact source lines, reused only while the structured block is unchanged. */
  sourceRaw?: string;
  sourceSignature?: string;
};

export type ScriptDialogueBlock = ScriptBlockBase & {
  type: "dialogue";
  speaker: string;
  text: string;
};

export type ScriptNarrationBlock = ScriptBlockBase & {
  type: "narration";
  text: string;
};

export type ScriptStageBlock = ScriptBlockBase & {
  type: "background" | "sound" | "transition" | "effect";
  value: string;
};

export type ScriptChoiceBlock = ScriptBlockBase & {
  type: "choice";
  text: string;
  options: ScriptChoiceOption[];
};

export type ScriptJumpBlock = ScriptBlockBase & {
  type: "jump";
  target?: string;
  condition?: string;
  unless?: string;
  extra?: string[];
};

export type ScriptSetBlock = ScriptBlockBase & {
  type: "set";
  variable: string;
  operator: "set" | "increment" | "decrement";
  value: string;
  /** Original directive when the line could not be interpreted fully. */
  raw?: string;
};

export type ScriptUnknownBlock = ScriptBlockBase & {
  type: "unknown";
  /** Raw lines joined with `\n`; never reformatted. */
  text: string;
};

export type ScriptBlock =
  | ScriptDialogueBlock
  | ScriptNarrationBlock
  | ScriptStageBlock
  | ScriptChoiceBlock
  | ScriptJumpBlock
  | ScriptSetBlock
  | ScriptUnknownBlock;

export type ScriptBlockType = ScriptBlock["type"];

export type ScriptDocument = {
  eol: ScriptEol;
  /** Opening `---`, front-matter lines and closing `---`, when present. */
  frontMatter: string[];
  /** Leading blank lines and the derived first H1, when present. */
  header: string[];
  blocks: ScriptBlock[];
  /** Blank lines at the end of the file. */
  trailing: string[];
};

/** Marker that hides a speaker's name in the reader while the file keeps the
 * real character. `**Lyra réplica (???):**` reads as "???" but speaks as Lyra. */
export const HIDDEN_SPEAKER_MARKER = "(???)";

/** Splits "Lyra réplica (???)" into the real name and the hidden flag. */
export function splitHiddenSpeaker(speaker: string): { name: string; hidden: boolean } {
  const trimmed = speaker.trim();
  if (!trimmed.toLowerCase().endsWith(HIDDEN_SPEAKER_MARKER)) {
    return { name: trimmed, hidden: false };
  }
  return {
    name: trimmed.slice(0, -HIDDEN_SPEAKER_MARKER.length).trim(),
    hidden: true,
  };
}

/** Writes the marker only when there is a real name to keep. */
export function speakerLabel(name: string, hidden: boolean): string {
  const clean = name.trim();
  return hidden && clean ? `${clean} ${HIDDEN_SPEAKER_MARKER}` : clean;
}

const DIALOGUE_LINE = /^\*\*([^*]+):\*\*\s*(.*)$/;
const TAGGED_LINE = /^>\s*\[([A-Za-z0-9_-]+)\]\s*(.*)$/;
const OPTION_LINE = /^>\s*\[option\]\s*(.*)$/i;
const HEADING_LINE = /^#{1,6}\s+/;

const STAGE_TYPES = new Set(["background", "sound", "transition", "effect"]);

function frontMatterEnd(lines: readonly string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === "---") return index + 1;
  }
  return 0;
}

function blockSignature(block: ScriptBlock): string {
  switch (block.type) {
    case "dialogue": return JSON.stringify([block.speaker, block.text]);
    case "narration": return JSON.stringify(block.text);
    case "background":
    case "sound":
    case "transition":
    case "effect": return JSON.stringify([block.type, block.value]);
    case "choice": return JSON.stringify([block.text, block.options]);
    case "jump": return JSON.stringify([block.target, block.condition, block.unless, block.extra]);
    case "set": return JSON.stringify([block.variable, block.operator, block.value, block.raw]);
    case "unknown": return JSON.stringify(block.text);
  }
}

function withSourceRaw<T extends ScriptBlock>(block: T, sourceRaw: string): T {
  return { ...block, sourceRaw, sourceSignature: blockSignature(block) };
}

/** Split metadata on single pipes only; quoted text and `||` stay intact. */
function splitScriptMetadata(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      current += character;
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (character === "|") {
      if (value[index + 1] === "|") {
        current += "||";
        index += 1;
        continue;
      }
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  parts.push(current.trim());
  return parts;
}

function parseOption(value: string): ScriptChoiceOption {
  const parts = splitScriptMetadata(value);
  const main = parts.shift() ?? "";
  const targetMatch = main.match(/^(.*?)\s+->\s+(\S+)\s*$/);
  const text = targetMatch ? targetMatch[1].trim() : main.trim();
  const target = targetMatch?.[2];
  let flag: string | undefined;
  let condition: string | undefined;
  let unless: string | undefined;
  const extra: string[] = [];

  for (const part of parts) {
    if (!part) continue;
    const flagValue = part.match(/^flag:\s*(.+)$/i)?.[1]?.trim();
    const conditionValue = part.match(/^if:\s*(.+)$/i)?.[1]?.trim();
    const unlessValue = part.match(/^unless:\s*(.+)$/i)?.[1]?.trim();
    if (flagValue && !flag) {
      flag = flagValue;
    } else if (conditionValue && !condition) {
      condition = conditionValue;
    } else if (unlessValue && !unless) {
      unless = unlessValue;
    } else {
      extra.push(part);
    }
  }

  return {
    text,
    target,
    flag,
    ...(condition ? { condition } : {}),
    ...(unless ? { unless } : {}),
    ...(extra.length > 0 ? { extra } : {}),
  };
}

function parseJump(value: string): ScriptJumpBlock {
  const parts = splitScriptMetadata(value);
  const target = parts.shift() || undefined;
  let condition: string | undefined;
  let unless: string | undefined;
  const extra: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    const conditionValue = part.match(/^if:\s*(.+)$/i)?.[1]?.trim();
    const unlessValue = part.match(/^unless:\s*(.+)$/i)?.[1]?.trim();
    if (conditionValue && !condition) condition = conditionValue;
    else if (unlessValue && !unless) unless = unlessValue;
    else extra.push(part);
  }
  return {
    type: "jump",
    leading: [],
    target,
    ...(condition ? { condition } : {}),
    ...(unless ? { unless } : {}),
    ...(extra.length > 0 ? { extra } : {}),
  };
}

function parseSet(value: string): ScriptSetBlock {
  const match = value.match(/^([a-z][a-z0-9_]*)\s*(?:=\s*(.+)|([+-])\s*(.+))$/);
  if (!match) {
    return {
      type: "set",
      leading: [],
      variable: "",
      operator: "set",
      value: "",
      raw: value,
    };
  }
  const [, variable, assigned, sign, amount] = match;
  if (assigned !== undefined) {
    return {
      type: "set",
      leading: [],
      variable,
      operator: "set",
      value: assigned.trim(),
    };
  }
  return {
    type: "set",
    leading: [],
    variable,
    operator: sign === "+" ? "increment" : "decrement",
    value: amount.trim(),
  };
}

function isRecognizedStart(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return Boolean(
    DIALOGUE_LINE.test(trimmed) ||
      TAGGED_LINE.test(trimmed) ||
      HEADING_LINE.test(trimmed),
  );
}

function unknownBlock(lines: string[], leading: string[]): ScriptUnknownBlock {
  return { type: "unknown", text: lines.join("\n"), leading };
}

export function parseScript(content: string): ScriptDocument {
  const eol: ScriptEol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const fmEnd = frontMatterEnd(lines);
  const frontMatter = lines.slice(0, fmEnd);
  let index = fmEnd;

  const header: string[] = [];
  while (index < lines.length && lines[index].trim() === "") {
    header.push(lines[index]);
    index += 1;
  }
  if (index < lines.length && /^#\s+/.test(lines[index].trim())) {
    header.push(lines[index]);
    index += 1;
  }

  const blocks: ScriptBlock[] = [];
  let pendingLeading: string[] = [];

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      pendingLeading.push(line);
      index += 1;
      continue;
    }

    const dialogue = trimmed.match(DIALOGUE_LINE);
    if (dialogue) {
      blocks.push(withSourceRaw({
        type: "dialogue",
        speaker: dialogue[1].trim(),
        text: dialogue[2],
        leading: pendingLeading,
      }, line));
      pendingLeading = [];
      index += 1;
      continue;
    }

    const tagged = trimmed.match(TAGGED_LINE);
    if (tagged) {
      const type = tagged[1].toLowerCase();
      const value = tagged[2].trim();

      if (type === "choice") {
        const optionLines: string[] = [line];
        const options: ScriptChoiceOption[] = [];
        let cursor = index + 1;
        while (cursor < lines.length) {
          const option = lines[cursor].trim().match(OPTION_LINE);
          if (!option) break;
          optionLines.push(lines[cursor]);
          options.push(parseOption(option[1]));
          cursor += 1;
        }
        blocks.push(withSourceRaw(
          { type: "choice", text: value, options, leading: pendingLeading },
          optionLines.join("\n"),
        ));
        pendingLeading = [];
        index = cursor;
        continue;
      }

      if (type === "jump") {
        blocks.push(withSourceRaw({ ...parseJump(value), leading: pendingLeading }, line));
        pendingLeading = [];
        index += 1;
        continue;
      }

      if (type === "set") {
        blocks.push(withSourceRaw({ ...parseSet(value), leading: pendingLeading }, line));
        pendingLeading = [];
        index += 1;
        continue;
      }

      if (STAGE_TYPES.has(type)) {
        blocks.push(withSourceRaw({
          type: type as "background" | "sound" | "transition" | "effect",
          value,
          leading: pendingLeading,
        }, line));
        pendingLeading = [];
        index += 1;
        continue;
      }

      const unknown: string[] = [line];
      index += 1;
      while (index < lines.length && lines[index].trim() && !isRecognizedStart(lines[index])) {
        unknown.push(lines[index]);
        index += 1;
      }
      blocks.push(unknownBlock(unknown, pendingLeading));
      pendingLeading = [];
      continue;
    }

    if (trimmed.startsWith(">") || HEADING_LINE.test(trimmed)) {
      const unknown: string[] = [line];
      index += 1;
      while (index < lines.length && lines[index].trim() && !isRecognizedStart(lines[index])) {
        unknown.push(lines[index]);
        index += 1;
      }
      blocks.push(unknownBlock(unknown, pendingLeading));
      pendingLeading = [];
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() && !isRecognizedStart(lines[index])) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push({ type: "narration", text: paragraph.join("\n"), leading: pendingLeading });
    pendingLeading = [];
  }

  return { eol, frontMatter, header, blocks, trailing: pendingLeading };
}

function asSingleLine(value: string): string {
  return value.replace(/\r?\n/g, " ").trim();
}

function formatOption(option: ScriptChoiceOption): string {
  const text = asSingleLine(option.text) || "Opción";
  const target = option.target?.trim();
  let line = target ? `${text} -> ${target}` : text;
  if (option.flag?.trim()) line += ` | flag: ${option.flag.trim()}`;
  if (option.condition?.trim()) line += ` | if: ${option.condition.trim()}`;
  if (option.unless?.trim()) line += ` | unless: ${option.unless.trim()}`;
  for (const extra of option.extra ?? []) {
    if (extra.trim()) line += ` | ${extra.trim()}`;
  }
  return `> [option] ${line}`;
}

function formatJump(block: ScriptJumpBlock): string {
  let line = block.target?.trim() ?? "";
  if (block.condition?.trim()) line += ` | if: ${block.condition.trim()}`;
  if (block.unless?.trim()) line += ` | unless: ${block.unless.trim()}`;
  for (const extra of block.extra ?? []) {
    if (extra.trim()) line += ` | ${extra.trim()}`;
  }
  return `> [jump]${line ? ` ${line}` : ""}`;
}

function formatSet(block: ScriptSetBlock): string {
  if (!block.variable) return `> [set]${block.raw ? ` ${block.raw}` : ""}`;
  if (block.operator === "increment") return `> [set] ${block.variable} +${block.value}`;
  if (block.operator === "decrement") return `> [set] ${block.variable} -${block.value}`;
  return `> [set] ${block.variable} = ${block.value}`;
}

function blockLines(block: ScriptBlock): string[] {
  if (block.sourceRaw !== undefined && block.sourceSignature === blockSignature(block)) {
    return block.sourceRaw.split("\n");
  }
  switch (block.type) {
    case "dialogue":
      return [`**${asSingleLine(block.speaker) || SCRIPT_DEFAULT_TEXTS.speaker}:** ${asSingleLine(block.text)}`];
    case "narration":
      return block.text.split(/\r?\n/);
    case "background":
    case "sound":
    case "transition":
    case "effect":
      return [`> [${block.type}]${block.value.trim() ? ` ${block.value.trim()}` : ""}`];
    case "choice":
      return [
        `> [choice] ${asSingleLine(block.text)}`,
        ...block.options.map(formatOption),
      ];
    case "jump":
      return [formatJump(block)];
    case "set":
      return [formatSet(block)];
    case "unknown":
      return block.text.split(/\r?\n/);
  }
}

export function serializeScript(document: ScriptDocument): string {
  const lines: string[] = [
    ...document.frontMatter,
    ...document.header,
  ];

  for (const block of document.blocks) {
    lines.push(...block.leading, ...blockLines(block));
  }
  lines.push(...document.trailing);

  return lines.join(document.eol);
}

/** Canonical starter prose. UI translation never changes authored Markdown. */
export const SCRIPT_DEFAULT_TEXTS = {
  speaker: "Personaje",
  dialogue: "Nuevo diálogo.",
  narration: "Nueva narración.",
  choice: "¿Nueva decisión?",
  option: "Nueva opción",
  firstOption: "Primera opción",
  secondOption: "Segunda opción",
} as const;

export function createScriptBlock(
  type: ScriptBlockType,
  options: {
    leading?: string[];
    speaker?: string;
    text?: string;
    value?: string;
    optionText?: string;
  } = {},
): ScriptBlock {
  const leading = options.leading ?? [""];
  switch (type) {
    case "dialogue":
      return {
        type,
        speaker: options.speaker ?? SCRIPT_DEFAULT_TEXTS.speaker,
        text: options.text ?? SCRIPT_DEFAULT_TEXTS.dialogue,
        leading,
      };
    case "narration":
      return { type, text: options.text ?? SCRIPT_DEFAULT_TEXTS.narration, leading };
    case "background":
    case "sound":
    case "transition":
    case "effect":
      return {
        type,
        value: options.value ?? {
          background: "bg_fondo",
          sound: "sonido",
          transition: "fade",
          effect: "efecto",
        }[type],
        leading,
      };
    case "choice":
      return {
        type,
        text: options.text ?? SCRIPT_DEFAULT_TEXTS.choice,
        options: [
          { text: options.optionText ?? SCRIPT_DEFAULT_TEXTS.firstOption },
          { text: SCRIPT_DEFAULT_TEXTS.secondOption },
        ],
        leading,
      };
    case "jump":
      return {
        type,
        target: options.value ?? "e1_1",
        leading,
      };
    case "set":
      return {
        type,
        variable: "variable",
        operator: "set",
        value: "true",
        leading,
      };
    case "unknown":
      return { type, text: options.text ?? "", leading };
  }
}

export function insertScriptBlock(
  document: ScriptDocument,
  index: number,
  block: ScriptBlock,
): ScriptDocument {
  const blocks = [...document.blocks];
  const position = Math.max(0, Math.min(index, blocks.length));
  const needsSeparator = position > 0 || document.header.length > 0;
  blocks.splice(position, 0, {
    ...block,
    leading: block.leading.length > 0 ? block.leading : needsSeparator ? [""] : [],
  });
  return { ...document, blocks };
}

export function removeScriptBlock(document: ScriptDocument, index: number): ScriptDocument {
  return { ...document, blocks: document.blocks.filter((_, current) => current !== index) };
}

export function moveScriptBlock(
  document: ScriptDocument,
  from: number,
  to: number,
): ScriptDocument {
  if (from === to || from < 0 || from >= document.blocks.length) return document;
  const blocks = [...document.blocks];
  const [block] = blocks.splice(from, 1);
  const position = Math.max(0, Math.min(to, blocks.length));
  blocks.splice(position, 0, block);
  return { ...document, blocks };
}

/** Complete block text for the Source toolbar. Surrounding blank lines stay in the UI. */
export function scriptBlockSnippet(type: ScriptBlockType): string {
  const block = createScriptBlock(type, { leading: [] });
  return blockLines(block).join("\n");
}

export function scriptChoices(blocks: readonly ScriptBlock[]): Array<{
  text: string;
  options: ScriptChoiceOption[];
}> {
  return blocks
    .filter((block): block is ScriptChoiceBlock => block.type === "choice")
    .map((block) => ({ text: block.text, options: block.options }));
}
