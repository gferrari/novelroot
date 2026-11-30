import { parseScript, type ScriptBlock } from "./scriptBlocks.ts";

export type ScriptReaderBlock =
  | { type: "narration" | "unknown"; text: string }
  | { type: "dialogue"; speaker: string; text: string }
  | { type: "background"; value: string }
  | { type: "sound"; value: string }
  | { type: "transition"; value: string }
  | { type: "effect"; value: string }
  | { type: "jump"; target?: string; condition?: string; unless?: string }
  | { type: "set"; variable: string; operator: "set" | "increment" | "decrement"; value: string }
  | { type: "choice"; text: string; options: ScriptReaderOption[] };

export type ScriptReaderOption = {
  text: string;
  target?: string;
  flag?: string;
  condition?: string;
  unless?: string;
};

function isHeadingContent(block: ScriptBlock): boolean {
  return block.type === "unknown" && block.text.split("\n")[0]?.trimStart().startsWith("#");
}

/** A lossless reading projection: Source keeps the original text untouched. */
export function parseScriptForReading(content: string): ScriptReaderBlock[] {
  const document = parseScript(content);
  return document.blocks.flatMap<ScriptReaderBlock>((block) => {
    switch (block.type) {
      case "dialogue":
        return [{ type: "dialogue", speaker: block.speaker, text: block.text }];
      case "narration":
        return [{ type: "narration", text: block.text }];
      case "background":
      case "sound":
      case "transition":
      case "effect":
        return [{ type: block.type, value: block.value }];
      case "jump":
        return [{
          type: "jump",
          target: block.target,
          condition: block.condition,
          unless: block.unless,
        }];
      case "set":
        return [{
          type: "set",
          variable: block.variable,
          operator: block.operator,
          value: block.value,
        }];
      case "choice":
        return [{
          type: "choice",
          text: block.text,
          options: block.options.map((option) => ({
            text: option.text,
            ...(option.target ? { target: option.target } : {}),
            ...(option.flag ? { flag: option.flag } : {}),
            ...(option.condition ? { condition: option.condition } : {}),
            ...(option.unless ? { unless: option.unless } : {}),
          })),
        }];
      case "unknown":
        // Existing reading behaviour treats internal Markdown headings as prose;
        // the block editor still shows them as preserved, unclassified content.
        return isHeadingContent(block)
          ? [{ type: "narration", text: block.text }]
          : block.text.split("\n").map((line) => ({ type: "unknown", text: line }));
    }
  });
}
