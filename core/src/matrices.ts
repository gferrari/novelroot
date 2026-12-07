/**
 * Derived relational matrices over the existing Markdown.
 *
 * The Markdown files stay the source of truth: this module only projects
 * scenes, script blocks and anchored notes into rows. It never serializes a
 * workspace file, and every input is plain data so the MCP adapter can feed it
 * from its filesystem port and cache script parses by file revision.
 */
import { parseScript, type ScriptBlock, type ScriptDocument } from "./scriptBlocks.ts";
import { parseSetLiteral, type RuntimeValue } from "./runtime.ts";

export type MatrixSpeakerMatch = "exact" | "prefix" | "ambiguous" | "alias" | "none";

/** Explicit speaker label -> character ids, read from novelroot.json. */
export type MatrixSpeakerAliases = Record<string, string[]>;

export type MatrixSceneValues = {
  id: string;
  title: string;
  chapter: string;
  movement?: string;
  location?: string;
  locationDetail?: string;
  time?: string;
  background?: string;
  flow?: string;
  summary?: string;
  wants?: string;
  obstacle?: string;
  changes?: string;
  worse?: string;
  promise?: string;
  learns?: string;
  stillOpen?: string;
  beats?: readonly string[];
};

export type MatrixSceneInput = {
  id: string;
  path: string;
  values: MatrixSceneValues;
  revision?: string;
};

/** Maps entity values to the stable scene projection shared by app and MCP. */
export function matrixSceneValues(
  values: Readonly<Record<string, unknown>>,
  fallbackId: string,
): MatrixSceneValues {
  const text = (key: string) => String(values[key] ?? "");
  return {
    id: String(values.id || fallbackId),
    title: String(values.title || values.id || fallbackId),
    chapter: text("chapter"),
    movement: text("movement"),
    location: text("location"),
    locationDetail: text("locationDetail"),
    time: text("time"),
    background: text("background"),
    flow: text("flow"),
    summary: text("summary"),
    wants: text("wants"),
    obstacle: text("obstacle"),
    changes: text("changes"),
    worse: text("worse"),
    promise: text("promise"),
    learns: text("learns"),
    stillOpen: text("stillOpen"),
    beats: Array.isArray(values.beats) ? values.beats.map(String) : [],
  };
}

export type MatrixScriptInput = {
  sceneId: string;
  path: string;
  content: string;
  revision?: string;
  /** Cached projection for this exact revision; reparsed when absent. */
  parsed?: MatrixScriptParse;
};

export type MatrixCastInput = {
  id: string;
  name: string;
};

export type MatrixNoteInput = {
  id: string;
  title?: string;
  target?: string;
  status?: string;
  anchorLine?: number | string;
  anchorText?: string;
  body?: string;
};

export type MatrixLocationInput = {
  id: string;
  name: string;
};

export type MatrixMediaInput = {
  id: string;
  kind?: string;
};

export type MatrixBlockRef = {
  blockIndex: number;
  type: string;
  speaker?: string;
  text: string;
};

export type MatrixNoteRef = {
  id: string;
  title?: string;
  status: string;
  anchorLine?: number;
  anchorText?: string;
};

export type MatrixDialogueBase = {
  sceneId: string;
  path: string;
  blockIndex: number;
  line: number;
  endLine: number;
  speaker: string;
  text: string;
  previous: MatrixBlockRef | null;
  next: MatrixBlockRef | null;
};

export type MatrixDialogueRow = MatrixDialogueBase & {
  chapter: string;
  characterIds: string[];
  speakerMatch: MatrixSpeakerMatch;
  notes: MatrixNoteRef[];
};

export type MatrixJumpBase = {
  sceneId: string;
  path: string;
  blockIndex: number;
  line: number;
  target?: string;
  condition?: string;
  unless?: string;
};

export type MatrixJumpRow = MatrixJumpBase & { chapter: string };

export type MatrixSetBase = {
  sceneId: string;
  path: string;
  blockIndex: number;
  line: number;
  variable: string;
  operator: "set" | "increment" | "decrement";
  value: string;
  literal: { type: "boolean" | "number" | "string"; value: RuntimeValue } | null;
};

export type MatrixSetRow = MatrixSetBase & { chapter: string };

export type MatrixStageBase = {
  sceneId: string;
  path: string;
  blockIndex: number;
  line: number;
  type: "background" | "sound" | "transition" | "effect";
  value: string;
};

export type MatrixStageRow = MatrixStageBase & { chapter: string };

export type MatrixScriptParse = {
  sceneId: string;
  path: string;
  blockCount: number;
  lineCount: number;
  dialogue: MatrixDialogueBase[];
  jumps: MatrixJumpBase[];
  sets: MatrixSetBase[];
  backgrounds: MatrixStageBase[];
  sounds: MatrixStageBase[];
};

export type MatrixSceneRow = {
  id: string;
  title: string;
  chapter: string;
  movement: string;
  location: string;
  locationDetail: string;
  time: string;
  background: string;
  flow: string;
  summary: string;
  wants: string;
  obstacle: string;
  changes: string;
  worse: string;
  promise: string;
  learns: string;
  stillOpen: string;
  beats: string[];
  path: string;
  scriptPath: string | null;
  blockCount: number;
  dialogueCount: number;
};

export type MatrixStateScene = {
  sceneId: string;
  chapter: string;
  initial: string | null;
  final: string | null;
  known: boolean;
  sets: MatrixSetRow[];
};

export type MatrixStateLedger = {
  variable: string;
  tracked: boolean;
  type: "boolean" | "number" | "string" | "mixed" | "unknown";
  initial: string | null;
  final: string | null;
  scenes: MatrixStateScene[];
  warnings: MatrixCheck[];
  reason?: string;
};

export type MatrixCheckCode =
  | "missingLocation"
  | "missingBackground"
  | "missingSound"
  | "jumpTargetMissing"
  | "missingAliasTarget"
  | "stateTypeConflict"
  | "stateDiscontinuity"
  | "stateUnknownBase"
  | "stateValueUnknown";

export type MatrixCheck = {
  severity: "error" | "warning";
  code: MatrixCheckCode;
  sceneId?: string;
  path?: string;
  block?: number;
  key?: string;
  value?: string;
  message: string;
};

export type MatrixSpeakerSummary = {
  speaker: string;
  count: number;
  characterIds: string[];
  match: MatrixSpeakerMatch;
};

export type MatrixNoteSummary = {
  id: string;
  title?: string;
  status: string;
  target: string;
  sceneId: string | null;
  anchorLine?: number;
  anchorText?: string;
};

export type MatrixIndex = {
  scenes: MatrixSceneRow[];
  dialogue: MatrixDialogueRow[];
  jumps: MatrixJumpRow[];
  sets: MatrixSetRow[];
  backgrounds: MatrixStageRow[];
  sounds: MatrixStageRow[];
  variables: string[];
  ledgers: Record<string, MatrixStateLedger>;
  checks: MatrixCheck[];
  speakers: MatrixSpeakerSummary[];
  notes: MatrixNoteSummary[];
  characters: MatrixCastInput[];
};

export type MatrixBuildInput = {
  scenes: readonly MatrixSceneInput[];
  scripts: readonly MatrixScriptInput[];
  cast?: readonly MatrixCastInput[];
  notes?: readonly MatrixNoteInput[];
  locations?: readonly MatrixLocationInput[];
  media?: readonly MatrixMediaInput[];
  speakerAliases?: MatrixSpeakerAliases;
};

const CHAPTER_INFINITY = Number.POSITIVE_INFINITY;

type KnownState = { type: string; value: RuntimeValue };

function chapterRank(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return CHAPTER_INFINITY;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : CHAPTER_INFINITY;
}

/** Same reading order as `list_workspace` sceneOrder: chapter, title, id. */
export function compareMatrixScenes(
  a: { chapter: string; title: string; id: string },
  b: { chapter: string; title: string; id: string },
): number {
  return (
    chapterRank(a.chapter) - chapterRank(b.chapter) ||
    a.title.localeCompare(b.title, "es", { numeric: true, sensitivity: "base" }) ||
    a.id.localeCompare(b.id)
  );
}

function blockLineCount(block: ScriptBlock): number {
  if (block.sourceRaw !== undefined) return block.sourceRaw.split("\n").length;
  switch (block.type) {
    case "narration":
    case "unknown":
      return block.text.split("\n").length;
    case "choice":
      return 1 + block.options.length;
    default:
      return 1;
  }
}

function blockLineSpans(document: ScriptDocument): { start: number; end: number }[] {
  let cursor = 1 + document.frontMatter.length + document.header.length;
  return document.blocks.map((block) => {
    cursor += block.leading.length;
    const count = blockLineCount(block);
    const span = { start: cursor, end: cursor + count - 1 };
    cursor += count;
    return span;
  });
}

function blockRef(block: ScriptBlock, blockIndex: number): MatrixBlockRef {
  switch (block.type) {
    case "dialogue":
      return { blockIndex, type: block.type, speaker: block.speaker, text: block.text };
    case "narration":
      return { blockIndex, type: block.type, text: block.text };
    case "background":
    case "sound":
    case "transition":
    case "effect":
      return { blockIndex, type: block.type, text: block.value };
    case "choice":
      return { blockIndex, type: block.type, text: block.text };
    case "jump":
      return { blockIndex, type: block.type, text: block.target ?? "" };
    case "set":
      return {
        blockIndex,
        type: block.type,
        text: `${block.variable} ${block.operator} ${block.value}`.trim(),
      };
    case "unknown":
      return { blockIndex, type: block.type, text: block.text };
  }
}

/** Parses one script into cacheable rows. No workspace-wide data is resolved here. */
export function parseMatrixScript(input: {
  sceneId: string;
  path: string;
  content: string;
}): MatrixScriptParse {
  const document = parseScript(input.content);
  const spans = blockLineSpans(document);
  const dialogue: MatrixDialogueBase[] = [];
  const jumps: MatrixJumpBase[] = [];
  const sets: MatrixSetBase[] = [];
  const backgrounds: MatrixStageBase[] = [];
  const sounds: MatrixStageBase[] = [];

  document.blocks.forEach((block, blockIndex) => {
    const span = spans[blockIndex];
    const base = {
      sceneId: input.sceneId,
      path: input.path,
      blockIndex,
      line: span.start,
    };
    if (block.type === "dialogue") {
      dialogue.push({
        ...base,
        endLine: span.end,
        speaker: block.speaker,
        text: block.text,
        previous: blockIndex > 0 ? blockRef(document.blocks[blockIndex - 1], blockIndex - 1) : null,
        next:
          blockIndex + 1 < document.blocks.length
            ? blockRef(document.blocks[blockIndex + 1], blockIndex + 1)
            : null,
      });
    } else if (block.type === "jump") {
      jumps.push({
        ...base,
        target: block.target,
        condition: block.condition,
        unless: block.unless,
      });
    } else if (block.type === "set") {
      const literal = parseSetLiteral(block.value);
      sets.push({
        ...base,
        variable: block.variable,
        operator: block.operator,
        value: block.value,
        literal: literal
          ? {
              type: literal.type,
              value: literal.value,
            }
          : null,
      });
    } else if (block.type === "background" || block.type === "sound") {
      const stage = { ...base, type: block.type, value: block.value };
      if (block.type === "background") backgrounds.push(stage);
      else sounds.push(stage);
    }
  });

  return {
    sceneId: input.sceneId,
    path: input.path,
    blockCount: document.blocks.length,
    lineCount: input.content.split(/\r?\n/).length,
    dialogue,
    jumps,
    sets,
    backgrounds,
    sounds,
  };
}

function normalizePerson(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reads `speakerAliases` from novelroot.json: explicit label -> character ids.
 * Invalid ids are configuration errors; empty targets are ignored.
 */
export function speakerAliasesFromConfig(value: unknown): MatrixSpeakerAliases {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error('speakerAliases debe ser un objeto {"Hablante": ["id"]}.');
  }
  const aliases: MatrixSpeakerAliases = {};
  for (const [speaker, target] of Object.entries(value as Record<string, unknown>)) {
    const key = normalizePerson(speaker);
    if (!key) continue;
    const entries = (Array.isArray(target) ? target : [target])
      .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
      .filter(Boolean);
    if (entries.length === 0) continue;
    for (const id of entries) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
        throw new Error(`speakerAliases: id inválido «${id}» para «${speaker}».`);
      }
    }
    aliases[key] = [...new Set([...(aliases[key] ?? []), ...entries])].sort();
  }
  return aliases;
}

export function resolveMatrixSpeaker(
  speaker: string,
  cast: readonly MatrixCastInput[],
  aliases: MatrixSpeakerAliases = {},
): { characterIds: string[]; match: MatrixSpeakerMatch } {
  const needle = normalizePerson(speaker);
  if (!needle) return { characterIds: [], match: "none" };

  const aliased = aliases[needle];
  if (aliased?.length) {
    return { characterIds: [...aliased].sort(), match: "alias" };
  }

  const exact = cast
    .filter(
      (entry) =>
        normalizePerson(entry.id) === needle || normalizePerson(entry.name) === needle,
    )
    .map((entry) => entry.id);
  if (exact.length > 0) {
    return { characterIds: [...new Set(exact)].sort(), match: "exact" };
  }

  const prefixed = cast
    .filter((entry) => {
      const name = normalizePerson(entry.name);
      const id = normalizePerson(entry.id);
      return (
        name.startsWith(`${needle} `) ||
        needle.startsWith(`${name} `) ||
        id.startsWith(`${needle}-`) ||
        needle.startsWith(`${id}-`)
      );
    })
    .map((entry) => entry.id);
  const unique = [...new Set(prefixed)].sort();
  if (unique.length === 1) return { characterIds: unique, match: "prefix" };
  if (unique.length > 1) return { characterIds: unique, match: "ambiguous" };
  return { characterIds: [], match: "none" };
}

function normalizeTarget(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

/** Scene key for a note target such as `script/c1_07.md` or `c1_07`. */
export function matrixNoteSceneKey(target: string): string | null {
  const normalized = normalizeTarget(target);
  if (!normalized) return null;
  if (normalized.startsWith("script/")) {
    return normalized.slice("script/".length).replace(/\.md$/i, "");
  }
  if (!normalized.includes("/")) return normalized.replace(/\.md$/i, "");
  return null;
}

function normalizeExcerpt(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function excerptInText(text: string, excerpt: string): boolean {
  const haystack = normalizeExcerpt(text);
  const needle = normalizeExcerpt(excerpt);
  if (!needle) return false;
  if (haystack.includes(needle)) return true;
  return haystack.toLocaleLowerCase("es").includes(needle.toLocaleLowerCase("es"));
}

function noteCrossesDialogue(
  note: MatrixNoteInput,
  row: MatrixDialogueBase,
): boolean {
  const line = Number(note.anchorLine);
  if (Number.isFinite(line) && line >= row.line && line <= row.endLine) return true;
  const anchor = note.anchorText?.trim();
  if (!anchor) return false;
  if (excerptInText(row.text, anchor)) return true;
  return excerptInText(`**${row.speaker}:** ${row.text}`, anchor);
}

function noteRef(note: MatrixNoteInput): MatrixNoteRef {
  const line = Number(note.anchorLine);
  return {
    id: note.id,
    ...(note.title ? { title: note.title } : {}),
    status: note.status?.trim() || "open",
    ...(Number.isFinite(line) && line > 0 ? { anchorLine: line } : {}),
    ...(note.anchorText ? { anchorText: note.anchorText } : {}),
  };
}

function literalDisplay(literal: { type: string; value: RuntimeValue }): string {
  return typeof literal.value === "string" ? literal.value : String(literal.value);
}

function buildLedgers(
  sets: readonly MatrixSetRow[],
  sceneOrder: readonly { id: string; chapter: string }[],
): { ledgers: Record<string, MatrixStateLedger>; warnings: MatrixCheck[] } {
  const variables = [...new Set(sets.map((entry) => entry.variable).filter(Boolean))].sort();
  const ledgers: Record<string, MatrixStateLedger> = {};
  const warnings: MatrixCheck[] = [];

  for (const variable of variables) {
    const variableSets = sets.filter((entry) => entry.variable === variable);
    const types = new Set(
      variableSets.flatMap((entry) => (entry.literal ? [entry.literal.type] : [])),
    );
    const type: MatrixStateLedger["type"] =
      types.size === 0 ? "unknown" : types.size === 1 ? ([...types][0] as "boolean" | "number" | "string") : "mixed";
    const scenes: MatrixStateScene[] = [];
    let current: KnownState | null = null;
    let initial: string | null = null;
    let firstScene = true;

    for (const scene of sceneOrder) {
      const entries = variableSets.filter((entry) => entry.sceneId === scene.id);
      if (entries.length === 0) continue;
      const start = current as KnownState | null;
      const startType = start?.type ?? null;
      const startDisplay = start ? literalDisplay(start) : null;
      for (const entry of entries) {
        if (entry.operator === "set") {
          if (!entry.literal) {
            warnings.push({
              severity: "warning",
              code: "stateValueUnknown",
              sceneId: entry.sceneId,
              path: entry.path,
              block: entry.blockIndex,
              key: variable,
              value: entry.value,
              message: `El [set] de «${variable}» no tiene un valor literal interpretable; el estado queda desconocido.`,
            });
            current = null;
            continue;
          }
          if (startType && startType !== entry.literal.type) {
            warnings.push({
              severity: "warning",
              code: "stateDiscontinuity",
              sceneId: entry.sceneId,
              path: entry.path,
              block: entry.blockIndex,
              key: variable,
              value: entry.value,
              message: `«${variable}» venía como ${startType} y esta escena lo asigna como ${entry.literal.type}.`,
            });
          }
          current = { type: entry.literal.type, value: entry.literal.value };
        } else {
          const amount = Number(entry.value);
          const previous = current as KnownState | null;
          if (!previous || previous.type !== "number" || !Number.isFinite(amount)) {
            warnings.push({
              severity: "warning",
              code: "stateUnknownBase",
              sceneId: entry.sceneId,
              path: entry.path,
              block: entry.blockIndex,
              key: variable,
              value: entry.value,
              message: `«${variable}» se modifica con ${entry.operator} sin un valor numérico previo conocido.`,
            });
            current = null;
            continue;
          }
          const base = Number(previous.value);
          current = {
            type: "number",
            value: entry.operator === "increment" ? base + amount : base - amount,
          };
        }
      }
      const final = current as KnownState | null;
      if (firstScene) {
        initial = startDisplay;
        firstScene = false;
      }
      scenes.push({
        sceneId: scene.id,
        chapter: scene.chapter,
        initial: startDisplay,
        final: final ? literalDisplay(final) : null,
        known: final !== null,
        sets: entries,
      });
    }

    if (type === "mixed") {
      warnings.push({
        severity: "warning",
        code: "stateTypeConflict",
        key: variable,
        message: `«${variable}» se asigna con tipos distintos (${[...types].join(", ")}); no hay un estado consistente que derivar.`,
      });
    }

    const tracked = variableSets.length > 0 && type !== "mixed";
    ledgers[variable] = {
      variable,
      tracked,
      type,
      initial,
      final: current ? literalDisplay(current) : null,
      scenes,
      warnings: warnings.filter((warning) => warning.key === variable),
      ...(tracked ? {} : { reason: type === "mixed" ? "Tipos inconsistentes entre [set]." : "Sin valores literales interpretables." }),
    };
  }

  return { ledgers, warnings };
}

function buildChecks(
  scenes: readonly MatrixSceneRow[],
  jumps: readonly MatrixJumpRow[],
  backgrounds: readonly MatrixStageRow[],
  sounds: readonly MatrixStageRow[],
  locations: readonly MatrixLocationInput[] | undefined,
  media: readonly MatrixMediaInput[] | undefined,
  scriptIds: ReadonlySet<string>,
  cast: readonly MatrixCastInput[],
  speakerAliases: MatrixSpeakerAliases,
  ledgerWarnings: readonly MatrixCheck[],
): MatrixCheck[] {
  const checks: MatrixCheck[] = [];
  const locationKeys = new Set(
    (locations ?? []).flatMap((entry) => [
      normalizePerson(entry.id),
      normalizePerson(entry.name),
    ]),
  );
  if (locations) {
    for (const scene of scenes) {
      const location = scene.location.trim();
      if (!location) continue;
      if (!locationKeys.has(normalizePerson(location))) {
        checks.push({
          severity: "warning",
          code: "missingLocation",
          sceneId: scene.id,
          path: scene.path,
          key: "location",
          value: location,
          message: `La locación «${location}» no está en locations/.`,
        });
      }
    }
  }

  const mediaIds = media ? new Set(media.map((entry) => entry.id)) : null;
  if (mediaIds) {
    for (const scene of scenes) {
      const background = scene.background.trim();
      if (background.startsWith("bg_") && !mediaIds.has(background)) {
        checks.push({
          severity: "warning",
          code: "missingBackground",
          sceneId: scene.id,
          path: scene.path,
          key: "background",
          value: background,
          message: `El fondo «${background}» no está en el catálogo de Media.`,
        });
      }
    }
    for (const stage of backgrounds) {
      if (stage.value.startsWith("bg_") && !mediaIds.has(stage.value)) {
        checks.push({
          severity: "warning",
          code: "missingBackground",
          sceneId: stage.sceneId,
          path: stage.path,
          block: stage.blockIndex,
          key: "background",
          value: stage.value,
          message: `El fondo «${stage.value}» no está en el catálogo de Media.`,
        });
      }
    }
    for (const stage of sounds) {
      if (stage.value && !mediaIds.has(stage.value)) {
        checks.push({
          severity: "warning",
          code: "missingSound",
          sceneId: stage.sceneId,
          path: stage.path,
          block: stage.blockIndex,
          key: "sound",
          value: stage.value,
          message: `El sonido «${stage.value}» no está en el catálogo de Media.`,
        });
      }
    }
  }

  const sceneIds = new Set(scenes.map((scene) => scene.id));
  if (cast.length > 0) {
    const characterIds = new Set(cast.map((entry) => entry.id));
    for (const [speaker, targets] of Object.entries(speakerAliases)) {
      for (const target of targets) {
        if (characterIds.has(target)) continue;
        checks.push({
          severity: "warning",
          code: "missingAliasTarget",
          key: speaker,
          value: target,
          message: `El alias de «${speaker}» apunta a «${target}», que no está en cast/.`,
        });
      }
    }
  }
  for (const jump of jumps) {
    const target = jump.target?.trim();
    if (!target || sceneIds.has(target) || scriptIds.has(target)) continue;
    checks.push({
      severity: "warning",
      code: "jumpTargetMissing",
      sceneId: jump.sceneId,
      path: jump.path,
      block: jump.blockIndex,
      key: "jump",
      value: target,
      message: `El [jump] apunta a «${target}», que no es una escena ni un guion existente.`,
    });
  }

  checks.push(...ledgerWarnings);
  return checks;
}

export function buildMatrixIndex(input: MatrixBuildInput): MatrixIndex {
  const cast = input.cast ?? [];
  const speakerAliases = input.speakerAliases ?? {};
  const scenes = [...input.scenes].sort((a, b) =>
    compareMatrixScenes(
      { chapter: String(a.values.chapter ?? ""), title: a.values.title || a.id, id: a.id },
      { chapter: String(b.values.chapter ?? ""), title: b.values.title || b.id, id: b.id },
    ),
  );
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const scripts = [...input.scripts].sort((a, b) => {
    const left = sceneById.get(a.sceneId);
    const right = sceneById.get(b.sceneId);
    if (left && right) return scenes.indexOf(left) - scenes.indexOf(right);
    if (left) return -1;
    if (right) return 1;
    return a.sceneId.localeCompare(b.sceneId);
  });
  const scriptIds = new Set(scripts.map((script) => script.sceneId));

  const sceneRows: MatrixSceneRow[] = scenes.map((scene) => ({
    id: scene.id,
    title: scene.values.title || scene.id,
    chapter: String(scene.values.chapter ?? "").trim(),
    movement: String(scene.values.movement ?? ""),
    location: String(scene.values.location ?? ""),
    locationDetail: String(scene.values.locationDetail ?? ""),
    time: String(scene.values.time ?? ""),
    background: String(scene.values.background ?? ""),
    flow: String(scene.values.flow ?? ""),
    summary: String(scene.values.summary ?? ""),
    wants: String(scene.values.wants ?? ""),
    obstacle: String(scene.values.obstacle ?? ""),
    changes: String(scene.values.changes ?? ""),
    worse: String(scene.values.worse ?? ""),
    promise: String(scene.values.promise ?? ""),
    learns: String(scene.values.learns ?? ""),
    stillOpen: String(scene.values.stillOpen ?? ""),
    beats: [...(scene.values.beats ?? [])],
    path: scene.path,
    scriptPath: null,
    blockCount: 0,
    dialogueCount: 0,
  }));
  const rowByScene = new Map(sceneRows.map((row) => [row.id, row]));

  const dialogue: MatrixDialogueRow[] = [];
  const jumps: MatrixJumpRow[] = [];
  const sets: MatrixSetRow[] = [];
  const backgrounds: MatrixStageRow[] = [];
  const sounds: MatrixStageRow[] = [];

  for (const script of scripts) {
    const scene = sceneById.get(script.sceneId);
    const chapter = String(scene?.values.chapter ?? "").trim();
    const row = rowByScene.get(script.sceneId);
    if (row) row.scriptPath = script.path;
    const parsed = script.parsed ?? parseMatrixScript(script);
    if (row) {
      row.blockCount = parsed.blockCount;
      row.dialogueCount = parsed.dialogue.length;
    }
    for (const entry of parsed.dialogue) {
      const resolution = resolveMatrixSpeaker(entry.speaker, cast, speakerAliases);
      dialogue.push({
        ...entry,
        chapter,
        characterIds: resolution.characterIds,
        speakerMatch: resolution.match,
        notes: [],
      });
    }
    for (const entry of parsed.jumps) jumps.push({ ...entry, chapter });
    for (const entry of parsed.sets) sets.push({ ...entry, chapter });
    for (const entry of parsed.backgrounds) backgrounds.push({ ...entry, chapter });
    for (const entry of parsed.sounds) sounds.push({ ...entry, chapter });
  }

  const notesByScene = new Map<string, MatrixNoteInput[]>();
  const noteSummaries: MatrixNoteSummary[] = [];
  for (const note of input.notes ?? []) {
    const key = matrixNoteSceneKey(note.target ?? "");
    const line = Number(note.anchorLine);
    noteSummaries.push({
      id: note.id,
      ...(note.title ? { title: note.title } : {}),
      status: note.status?.trim() || "open",
      target: note.target ?? "",
      sceneId: key,
      ...(Number.isFinite(line) && line > 0 ? { anchorLine: line } : {}),
      ...(note.anchorText ? { anchorText: note.anchorText } : {}),
    });
    if (!key) continue;
    const list = notesByScene.get(key) ?? [];
    list.push(note);
    notesByScene.set(key, list);
  }
  for (const row of dialogue) {
    const notes = notesByScene.get(row.sceneId);
    if (!notes) continue;
    row.notes = notes
      .filter((note) => noteCrossesDialogue(note, row))
      .map(noteRef)
      .sort((a, b) => (a.anchorLine ?? 0) - (b.anchorLine ?? 0) || a.id.localeCompare(b.id));
  }

  const sceneOrder = sceneRows.map((scene) => ({ id: scene.id, chapter: scene.chapter }));
  const { ledgers, warnings } = buildLedgers(sets, sceneOrder);

  const checks = buildChecks(
    sceneRows,
    jumps,
    backgrounds,
    sounds,
    input.locations,
    input.media,
    scriptIds,
    cast,
    speakerAliases,
    warnings,
  );

  const speakerMap = new Map<string, MatrixSpeakerSummary>();
  for (const row of dialogue) {
    const summary = speakerMap.get(row.speaker) ?? {
      speaker: row.speaker,
      count: 0,
      characterIds: row.characterIds,
      match: row.speakerMatch,
    };
    summary.count += 1;
    speakerMap.set(row.speaker, summary);
  }
  const speakers = [...speakerMap.values()].sort((a, b) => b.count - a.count || a.speaker.localeCompare(b.speaker));

  return {
    scenes: sceneRows,
    dialogue,
    jumps,
    sets,
    backgrounds,
    sounds,
    variables: [...new Set(sets.map((entry) => entry.variable).filter(Boolean))].sort(),
    ledgers,
    checks,
    speakers,
    notes: noteSummaries,
    characters: [...cast].sort((a, b) =>
      a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" })),
  };
}

export type MatrixSceneFilters = {
  chapter?: string;
  location?: string;
  character?: string;
};

export function filterMatrixScenes(
  index: MatrixIndex,
  filters: MatrixSceneFilters,
): MatrixSceneRow[] {
  const chapter = filters.chapter?.trim();
  const location = filters.location?.trim();
  const character = filters.character?.trim();
  const characterScenes = character
    ? new Set(
        index.dialogue
          .filter((row) => row.characterIds.includes(character))
          .map((row) => row.sceneId),
      )
    : null;
  return index.scenes.filter((scene) => {
    if (chapter && scene.chapter !== chapter) return false;
    if (location && normalizePerson(scene.location) !== normalizePerson(location)) return false;
    if (characterScenes && !characterScenes.has(scene.id)) return false;
    return true;
  });
}

export type MatrixDialogueFilters = {
  characterId: string;
  chapter?: string;
  sceneId?: string;
};

export function filterMatrixDialogue(
  index: MatrixIndex,
  filters: MatrixDialogueFilters,
): MatrixDialogueRow[] {
  const characterId = filters.characterId.trim();
  const chapter = filters.chapter?.trim();
  const sceneId = filters.sceneId?.trim();
  return index.dialogue.filter((row) => {
    if (!row.characterIds.includes(characterId)) return false;
    if (chapter && row.chapter !== chapter) return false;
    if (sceneId && row.sceneId !== sceneId) return false;
    return true;
  });
}

/** Compact Markdown packet for auditing in a large-context model. Read-only by design. */
export function contextPacketMarkdown(
  index: MatrixIndex,
  options: {
    chapters?: readonly string[];
    documents?: readonly { id: string; title: string; body: string }[];
    voices?: readonly { characterId: string; title: string; sections: Record<string, string> }[];
    bibleSections?: Record<string, string>;
  } = {},
): string {
  const chapters = new Set((options.chapters ?? []).map((chapter) => chapter.trim()).filter(Boolean));
  const inScope = (chapter: string): boolean => chapters.size === 0 || chapters.has(chapter);
  const scenes = index.scenes.filter((scene) => inScope(scene.chapter));
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const dialogue = index.dialogue.filter((row) => sceneIds.has(row.sceneId));
  const lines: string[] = ["# Context packet", ""];

  if (options.bibleSections) {
    lines.push("## Bible", "");
    for (const [key, value] of Object.entries(options.bibleSections)) {
      if (!value.trim()) continue;
      lines.push(`### ${key}`, "", value.trim(), "");
    }
  }

  if (options.voices?.length) {
    lines.push("## Voices", "");
    for (const voice of options.voices) {
      lines.push(`### ${voice.title || voice.characterId}`, "");
      for (const [key, value] of Object.entries(voice.sections)) {
        if (!value.trim()) continue;
        lines.push(`- ${key}: ${value.trim()}`);
      }
      lines.push("");
    }
  }

  if (options.documents?.length) {
    lines.push("## Documents", "");
    for (const document of options.documents) {
      lines.push(`### ${document.title || document.id}`, "", document.body.trim(), "");
    }
  }

  lines.push("## Scene matrix", "");
  lines.push("| # | Id | Chapter | Title | Location | Dialogue | Blocks |");
  lines.push("|---:|---|---|---|---|---:|---:|");
  scenes.forEach((scene, index) => {
    lines.push(
      `| ${index + 1} | ${scene.id} | ${scene.chapter} | ${scene.title.replace(/\|/g, "\\|")} | ${scene.location.replace(/\|/g, "\\|")} | ${scene.dialogueCount} | ${scene.blockCount} |`,
    );
  });
  lines.push("");

  lines.push("## Dialogue rows", "");
  lines.push("| Scene | Block | Line | Speaker | Characters | Text | Notes |");
  lines.push("|---|---:|---:|---|---|---|---|");
  for (const row of dialogue) {
    const notes = row.notes.map((note) => `${note.id} (${note.status})`).join(", ");
    lines.push(
      `| ${row.sceneId} | ${row.blockIndex} | ${row.line} | ${row.speaker.replace(/\|/g, "\\|")} | ${row.characterIds.join(", ")} | ${row.text.replace(/\|/g, "\\|")} | ${notes.replace(/\|/g, "\\|")} |`,
    );
  }
  lines.push("");

  lines.push("## Checks", "");
  const checks = index.checks.filter(
    (check) => !check.sceneId || sceneIds.has(check.sceneId),
  );
  if (checks.length === 0) lines.push("Sin observaciones.");
  for (const check of checks) {
    lines.push(
      `- ${check.severity} ${check.code}${check.sceneId ? ` (${check.sceneId})` : ""}${check.block !== undefined ? ` bloque ${check.block}` : ""}: ${check.message}`,
    );
  }
  lines.push("");
  return lines.join("\n");
}
