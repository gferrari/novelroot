import {
  analyzeCondition,
  conditionIdentifiers,
  evaluateCondition,
  evaluateUnless,
  parseCondition,
  type ConditionCatalog,
  type ConditionExpression,
  type ConditionValue,
  type ConditionType,
} from "./conditions.ts";
import {
  buildImplicitTransitions,
  sortFlowScenes,
  type FlowSceneRef,
} from "./scriptFlow.ts";
import {
  parseScript,
  type ScriptBlock,
  type ScriptChoiceBlock,
  type ScriptSetBlock,
} from "./scriptBlocks.ts";

export type RuntimeValue = ConditionValue;
export type RuntimeVariableType = ConditionType;
export type RuntimeCatalog = Record<string, RuntimeVariableType>;
export type RuntimeState = Record<string, RuntimeValue>;

export type RuntimeDerived = {
  type: RuntimeVariableType;
  /** Other derived names referenced by the expression, when known. */
  dependencies?: readonly string[];
  evaluate: (state: RuntimeState, resolve: (name: string) => RuntimeValue) => RuntimeValue;
};

export type RuntimeScriptInput = {
  sceneId: string;
  path?: string;
  content: string;
};

export type RuntimeJump = {
  target?: string;
  condition?: string;
  unless?: string;
};

export type RuntimeOption = {
  text: string;
  target?: string;
  flag?: string;
  condition?: string;
  unless?: string;
};

export type RuntimeChoice = {
  text: string;
  options: RuntimeOption[];
};

export type RuntimeSet = {
  variable: string;
  operator: "set" | "increment" | "decrement";
  value: string;
};

export type RuntimeScript = {
  sceneId: string;
  path: string;
  blocks: ScriptBlock[];
  choices: RuntimeChoice[];
  jumps: RuntimeJump[];
  sets: RuntimeSet[];
};

export type RuntimeIssueCode =
  | "missingTarget"
  | "missingStart"
  | "unknownVariable"
  | "conditionSyntax"
  | "conditionType"
  | "invalidSet"
  | "derivedDependency"
  | "derivedEvaluation"
  | "emptyChoice"
  | "unreachableOption"
  | "unreachableScene"
  | "unconditionalCycle"
  | "constantCondition"
  | "terminalExit"
  | "unreachableEnding";

export type RuntimeIssue = {
  severity: "error" | "warning";
  code: RuntimeIssueCode;
  sceneId?: string;
  path?: string;
  block?: number;
  key?: string;
  value?: string;
  message: string;
};

export type RuntimeCompilation = {
  scripts: RuntimeScript[];
  byScene: Map<string, RuntimeScript>;
  catalog: RuntimeCatalog;
  derived: Record<string, RuntimeDerived>;
  issues: RuntimeIssue[];
};

/** Derived values are project data. The generic core ships with none. */
export const DEFAULT_DERIVED: Record<string, RuntimeDerived> = {};

export type RuntimeDerivedConfig = Record<
  string,
  { type: RuntimeVariableType; expression: string }
>;

export function runtimeDerivedFromConfig(value: unknown): Record<string, RuntimeDerived> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const derived: Record<string, RuntimeDerived> = {};
  for (const [name, definition] of Object.entries(value)) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      throw new Error(`Nombre derivado inválido: ${name}`);
    }
    if (!definition || typeof definition !== "object") {
      throw new Error(`Definición derivada inválida: ${name}`);
    }
    const config = definition as { type?: unknown; expression?: unknown };
    if (config.type !== "boolean" && config.type !== "number" && config.type !== "string") {
      throw new Error(`Tipo derivado inválido: ${name}`);
    }
    if (typeof config.expression !== "string" || !config.expression.trim()) {
      throw new Error(`Expresión derivada inválida: ${name}`);
    }
    const expression = parseCondition(config.expression);
    derived[name] = {
      type: config.type,
      dependencies: conditionIdentifiers(expression),
      evaluate: (_state, resolve) => {
        const result = evaluateCondition(expression, resolve);
        if (config.type === "boolean") return Boolean(result);
        if (config.type === "number") {
          const number = Number(result);
          if (!Number.isFinite(number)) {
            throw new Error(`El derivado ${name} no produce un número finito.`);
          }
          return number;
        }
        return String(result);
      },
    };
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const visit = (name: string): void => {
    if (visiting.has(name)) {
      const start = stack.indexOf(name);
      throw new Error(`Ciclo de derivados: ${[...stack.slice(start), name].join(" -> ")}`);
    }
    if (visited.has(name)) return;
    visiting.add(name);
    stack.push(name);
    for (const dependency of derived[name]?.dependencies ?? []) {
      if (derived[dependency]) visit(dependency);
    }
    stack.pop();
    visiting.delete(name);
    visited.add(name);
  };
  for (const name of Object.keys(derived)) visit(name);
  return derived;
}

export type SetLiteral = {
  type: RuntimeVariableType;
  value: RuntimeValue;
};

export function parseSetLiteral(source: string): SetLiteral | null {
  const value = source.trim();
  if (!value) return null;
  if (value === "true") return { type: "boolean", value: true };
  if (value === "false") return { type: "boolean", value: false };
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    return { type: "number", value: Number(value) };
  }
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return { type: "string", value: value.slice(1, -1) };
  }
  if (/^[a-z][a-z0-9_]*$/.test(value)) {
    return { type: "string", value };
  }
  return null;
}

function blockChoices(block: ScriptChoiceBlock): RuntimeChoice {
  return {
    text: block.text,
    options: block.options.map((option) => ({
      text: option.text,
      target: option.target,
      flag: option.flag,
      condition: option.condition,
      unless: option.unless,
    })),
  };
}

export function parseRuntimeScript(input: RuntimeScriptInput): RuntimeScript {
  const document = parseScript(input.content);
  const choices: RuntimeChoice[] = [];
  const jumps: RuntimeJump[] = [];
  const sets: RuntimeSet[] = [];
  for (const block of document.blocks) {
    if (block.type === "choice") choices.push(blockChoices(block));
    else if (block.type === "jump") {
      jumps.push({
        target: block.target,
        condition: block.condition,
        unless: block.unless,
      });
    } else if (block.type === "set") {
      sets.push({
        variable: block.variable,
        operator: block.operator,
        value: block.value,
      });
    }
  }
  return {
    sceneId: input.sceneId,
    path: input.path ?? `script/${input.sceneId}.md`,
    blocks: document.blocks,
    choices,
    jumps,
    sets,
  };
}

function declare(
  catalog: RuntimeCatalog,
  name: string,
  type: RuntimeVariableType,
  sceneId: string,
  path: string,
  block: number,
  issues: RuntimeIssue[],
): void {
  const current = catalog[name];
  if (current && current !== type) {
    issues.push({
      severity: "error",
      code: "invalidSet",
      sceneId,
      path,
      block,
      key: name,
      message: `La variable «${name}» se declara como ${current} y como ${type}.`,
    });
    return;
  }
  catalog[name] = type;
}

function conditionProblems(
  source: string | undefined,
  catalog: RuntimeCatalog,
  sceneId: string,
  path: string,
  block: number,
  key: "if" | "unless",
  issues: RuntimeIssue[],
): void {
  if (!source?.trim()) return;
  let analysis: ReturnType<typeof analyzeCondition>;
  try {
    analysis = analyzeCondition(source, catalog);
  } catch (error) {
    issues.push({
      severity: "error",
      code: "conditionSyntax",
      sceneId,
      path,
      block,
      key,
      value: source,
      message: `Condición inválida en ${key}: ${error instanceof Error ? error.message : String(error)}`,
    });
    return;
  }
  for (const problem of analysis.problems) {
    issues.push({
      severity: "error",
      code: problem.code,
      sceneId,
      path,
      block,
      key,
      value: source,
      message: problem.message,
    });
  }
}

/**
 * Parses every script, derives the variable catalogue from `flag:` and `[set]`,
 * then validates conditions against that catalogue. No project files are written.
 */
export function compileRuntimeScripts(
  inputs: readonly RuntimeScriptInput[],
  derived: Record<string, RuntimeDerived> = DEFAULT_DERIVED,
): RuntimeCompilation {
  const scripts = inputs.map(parseRuntimeScript);
  const issues: RuntimeIssue[] = [];
  const catalog: RuntimeCatalog = {};

  for (const script of scripts) {
    script.blocks.forEach((block, blockIndex) => {
      if (block.type === "set") {
        if (!block.variable) {
          issues.push({
            severity: "error",
            code: "invalidSet",
            sceneId: script.sceneId,
            path: script.path,
            block: blockIndex,
            message: "La directiva [set] no tiene una variable válida.",
          });
          return;
        }
        if (block.operator === "increment" || block.operator === "decrement") {
          declare(catalog, block.variable, "number", script.sceneId, script.path, blockIndex, issues);
          if (!/^-?\d+(?:\.\d+)?$/.test(block.value.trim())) {
            issues.push({
              severity: "error",
              code: "invalidSet",
              sceneId: script.sceneId,
              path: script.path,
              block: blockIndex,
              key: block.variable,
              value: block.value,
              message: `La variable «${block.variable}» sólo puede incrementarse con un número.`,
            });
          }
        } else {
          const literal = parseSetLiteral(block.value);
          if (!literal) {
            issues.push({
              severity: "error",
              code: "invalidSet",
              sceneId: script.sceneId,
              path: script.path,
              block: blockIndex,
              key: block.variable,
              value: block.value,
              message: `El valor «${block.value}» no es booleano, numérico ni enum.`,
            });
          } else {
            declare(catalog, block.variable, literal.type, script.sceneId, script.path, blockIndex, issues);
          }
        }
      } else if (block.type === "choice") {
        block.options.forEach((option) => {
          if (option.flag) {
            declare(catalog, option.flag, "boolean", script.sceneId, script.path, blockIndex, issues);
          }
        });
      }
    });
  }

  const derivedValues: Record<string, RuntimeDerived> = { ...derived };
  const analysisCatalog: RuntimeCatalog = { ...catalog };
  for (const [name, value] of Object.entries(derivedValues)) {
    if (!analysisCatalog[name]) analysisCatalog[name] = value.type;
  }
  for (const [name, definition] of Object.entries(derivedValues)) {
    for (const dependency of definition.dependencies ?? []) {
      if (analysisCatalog[dependency]) continue;
      issues.push({
        severity: "error",
        code: "derivedDependency",
        key: name,
        value: dependency,
        message: `El derivado «${name}» depende de la variable desconocida «${dependency}».`,
      });
    }
  }

  for (const script of scripts) {
    script.blocks.forEach((block, blockIndex) => {
      if (block.type === "jump") {
        conditionProblems(block.condition, analysisCatalog, script.sceneId, script.path, blockIndex, "if", issues);
        conditionProblems(block.unless, analysisCatalog, script.sceneId, script.path, blockIndex, "unless", issues);
      } else if (block.type === "choice") {
        for (const option of block.options) {
          conditionProblems(option.condition, analysisCatalog, script.sceneId, script.path, blockIndex, "if", issues);
          conditionProblems(option.unless, analysisCatalog, script.sceneId, script.path, blockIndex, "unless", issues);
        }
      }
    });
  }

  return {
    scripts,
    byScene: new Map(scripts.map((script) => [script.sceneId, script])),
    catalog,
    derived: derivedValues,
    issues,
  };
}

export function initialRuntimeState(catalog: RuntimeCatalog): RuntimeState {
  const state: RuntimeState = {};
  for (const [name, type] of Object.entries(catalog)) {
    if (type === "boolean") state[name] = false;
    else if (type === "number") state[name] = 0;
    else state[name] = "";
  }
  return state;
}

function createDerivedResolver(
  state: RuntimeState,
  derived: Record<string, RuntimeDerived>,
  values: Record<string, RuntimeValue> = {},
  visiting = new Set<string>(),
): (name: string) => RuntimeValue {
  const resolve = (name: string): RuntimeValue => {
    if (Object.prototype.hasOwnProperty.call(state, name)) return state[name];
    if (Object.prototype.hasOwnProperty.call(values, name)) return values[name];
    if (visiting.has(name)) throw new Error(`Ciclo de derivados en «${name}».`);
    const definition = derived[name];
    if (!definition) throw new Error(`La variable derivada «${name}» no está declarada.`);
    visiting.add(name);
    try {
      const value = definition.evaluate(state, resolve);
      values[name] = value;
      return value;
    } finally {
      visiting.delete(name);
    }
  };
  return resolve;
}

export function derivedSnapshot(
  state: RuntimeState,
  derived: Record<string, RuntimeDerived> = DEFAULT_DERIVED,
  issues: RuntimeIssue[] = [],
): Record<string, RuntimeValue> {
  const values: Record<string, RuntimeValue> = {};
  const resolve = createDerivedResolver(state, derived, values);
  const reported = new Set<string>();
  for (const name of Object.keys(derived)) {
    try {
      resolve(name);
    } catch (error) {
      if (reported.has(name)) continue;
      reported.add(name);
      issues.push({
        severity: "error",
        code: "derivedEvaluation",
        key: name,
        message: `No se pudo evaluar el derivado «${name}»: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  return values;
}

function resolveValue(
  name: string,
  state: RuntimeState,
  derived: Record<string, RuntimeDerived>,
): RuntimeValue {
  return createDerivedResolver(state, derived)(name);
}

function evaluateExpression(
  source: string | undefined,
  state: RuntimeState,
  derived: Record<string, RuntimeDerived>,
): boolean {
  if (!source?.trim()) return true;
  const expression: ConditionExpression = parseCondition(source);
  return Boolean(evaluateCondition(expression, (name) => resolveValue(name, state, derived)));
}

function evaluateUnlessExpression(
  source: string | undefined,
  state: RuntimeState,
  derived: Record<string, RuntimeDerived>,
): boolean {
  if (!source?.trim()) return true;
  const expression: ConditionExpression = parseCondition(source);
  return evaluateUnless(expression, (name) => resolveValue(name, state, derived));
}

function optionVisible(
  option: RuntimeOption,
  state: RuntimeState,
  derived: Record<string, RuntimeDerived>,
): boolean {
  return (
    evaluateExpression(option.condition, state, derived) &&
    evaluateUnlessExpression(option.unless, state, derived)
  );
}

function applySet(
  block: ScriptSetBlock,
  state: RuntimeState,
  catalog: RuntimeCatalog,
): RuntimeIssue | null {
  if (!block.variable) {
    return {
      severity: "error",
      code: "invalidSet",
      message: "La directiva [set] no tiene una variable válida.",
    };
  }
  const expected = catalog[block.variable];
  if (block.operator === "increment" || block.operator === "decrement") {
    if (expected && expected !== "number") {
      return {
        severity: "error",
        code: "invalidSet",
        key: block.variable,
        message: `La variable «${block.variable}» no es numérica.`,
      };
    }
    const amount = Number(block.value);
    if (!Number.isFinite(amount)) {
      return {
        severity: "error",
        code: "invalidSet",
        key: block.variable,
        value: block.value,
        message: `El incremento de «${block.variable}» no es numérico.`,
      };
    }
    const current = typeof state[block.variable] === "number" ? state[block.variable] as number : 0;
    state[block.variable] = current + (block.operator === "increment" ? amount : -amount);
    return null;
  }
  const literal = parseSetLiteral(block.value);
  if (!literal) {
    return {
      severity: "error",
      code: "invalidSet",
      key: block.variable,
      value: block.value,
      message: `El valor «${block.value}» no es válido.`,
    };
  }
  if (expected && expected !== literal.type) {
    return {
      severity: "error",
      code: "invalidSet",
      key: block.variable,
      value: block.value,
      message: `La variable «${block.variable}» es ${expected}, no ${literal.type}.`,
    };
  }
  state[block.variable] = literal.value;
  return null;
}

export type SimulationVisibleOption = {
  index: number;
  text: string;
  target?: string;
  condition?: string;
  unless?: string;
};

export type SimulationTraceEntry = {
  step: number;
  sceneId: string;
  blockIndex: number;
  kind: "enter" | "set" | "jump" | "jump-skipped" | "sequence" | "choice" | "end";
  detail: string;
};

export type SimulationResult = {
  status: "completed" | "waiting" | "error" | "maxSteps";
  sceneId: string;
  blockIndex: number;
  state: RuntimeState;
  derived: Record<string, RuntimeValue>;
  visibleOptions?: SimulationVisibleOption[];
  trace: SimulationTraceEntry[];
  issues: RuntimeIssue[];
  error?: string;
};

export type SimulateScriptOptions = {
  scripts: readonly RuntimeScriptInput[];
  /** Structure metadata shared with Map and validation ordering. */
  scenes?: readonly FlowSceneRef[];
  startScene?: string;
  choices?: readonly (number | string)[];
  state?: RuntimeState;
  derived?: Record<string, RuntimeDerived>;
  maxSteps?: number;
};

function naturalSceneSort(a: string, b: string): number {
  return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
}

function firstScene(scripts: readonly RuntimeScript[]): string | null {
  return scripts.map((script) => script.sceneId).sort(naturalSceneSort)[0] ?? null;
}

export function simulateScript(options: SimulateScriptOptions): SimulationResult {
  const sceneRefs = new Map<string, FlowSceneRef>();
  for (const scene of options.scenes ?? []) sceneRefs.set(scene.id, scene);
  for (const script of options.scripts) {
    if (!sceneRefs.has(script.sceneId)) {
      sceneRefs.set(script.sceneId, { id: script.sceneId, title: script.sceneId, chapter: "" });
    }
  }
  const orderedScenes = sortFlowScenes([...sceneRefs.values()]);
  const compilation = compileRuntimeScripts(options.scripts, options.derived);
  const hasPriorityTransition = (sceneId: string): boolean => {
    const script = compilation.byScene.get(sceneId);
    if (!script) return false;
    return script.choices.length > 0 || script.jumps.some((jump) => !jump.condition && !jump.unless);
  };
  const implicitByScene = new Map(
    options.scenes
      ? buildImplicitTransitions(orderedScenes, hasPriorityTransition).map((transition) => [transition.from, transition.to])
      : [],
  );
  const trace: SimulationTraceEntry[] = [];
  // Orphan scripts (no scene sheet) get synthetic refs that sort first
  // (empty chapter); never let one become the implicit start while real
  // scenes with scripts exist.
  const knownSceneIds = new Set((options.scenes ?? []).map((scene) => scene.id));
  const start =
    options.startScene?.trim() ||
    (options.scenes
      ? orderedScenes.find(
          (scene) => knownSceneIds.has(scene.id) && compilation.byScene.has(scene.id),
        )?.id
      : undefined) ||
    (options.scenes
      ? orderedScenes.find((scene) => compilation.byScene.has(scene.id))?.id
      : undefined) ||
    firstScene(compilation.scripts);
  if (!start) {
    return {
      status: "error",
      sceneId: "",
      blockIndex: 0,
      state: {},
      derived: {},
      trace,
      issues: compilation.issues,
      error: "No hay escenas para simular.",
    };
  }
  if (!compilation.byScene.has(start)) {
    return {
      status: "error",
      sceneId: start,
      blockIndex: 0,
      state: {},
      derived: {},
      trace,
      issues: compilation.issues,
      error: `La escena inicial «${start}» no existe.`,
    };
  }

  let state = initialRuntimeState(compilation.catalog);
  for (const [name, value] of Object.entries(options.state ?? {})) {
    const expected = compilation.catalog[name];
    const actual = typeof value;
    if (!expected) {
      return {
        status: "error",
        sceneId: start,
        blockIndex: 0,
        state,
        derived: derivedSnapshot(state, compilation.derived, compilation.issues),
        trace,
        issues: compilation.issues,
        error: `La variable inicial «${name}» no está declarada.`,
      };
    }
    if (
      (expected === "boolean" && actual !== "boolean") ||
      (expected === "number" && actual !== "number") ||
      (expected === "string" && actual !== "string")
    ) {
      return {
        status: "error",
        sceneId: start,
        blockIndex: 0,
        state,
        derived: derivedSnapshot(state, compilation.derived, compilation.issues),
        trace,
        issues: compilation.issues,
        error: `El valor inicial de «${name}» no es ${expected}.`,
      };
    }
    state[name] = value;
  }

  const choices = options.choices ?? [];
  const maxSteps = Math.max(1, Math.min(10_000, Math.trunc(options.maxSteps ?? 500)));
  let sceneId = start;
  let blockIndex = 0;
  let choiceIndex = 0;
  let step = 0;
  trace.push({ step: 0, sceneId, blockIndex: 0, kind: "enter", detail: "Inicio" });

  while (step < maxSteps) {
    const script = compilation.byScene.get(sceneId);
    if (!script) {
      return {
        status: "error",
        sceneId,
        blockIndex,
        state,
        derived: derivedSnapshot(state, compilation.derived, compilation.issues),
        trace,
        issues: compilation.issues,
        error: `La escena «${sceneId}» no existe.`,
      };
    }

    let transitioned = false;
    while (blockIndex < script.blocks.length) {
      const block = script.blocks[blockIndex];
      step += 1;
      if (step > maxSteps) {
        return {
          status: "maxSteps",
          sceneId,
          blockIndex,
          state,
          derived: derivedSnapshot(state, compilation.derived, compilation.issues),
          trace,
          issues: compilation.issues,
        };
      }

      if (block.type === "set") {
        const issue = applySet(block, state, compilation.catalog);
        if (issue) {
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: issue.message,
          };
        }
        trace.push({
          step,
          sceneId,
          blockIndex,
          kind: "set",
          detail: `${block.variable} ${block.operator === "set" ? "=" : block.operator} ${block.value}`,
        });
        blockIndex += 1;
        continue;
      }

      if (block.type === "jump") {
        let jump = false;
        try {
          jump =
            evaluateExpression(block.condition, state, compilation.derived) &&
            evaluateUnlessExpression(block.unless, state, compilation.derived);
        } catch (error) {
          compilation.issues.push({
            severity: "error",
            code: "derivedEvaluation",
            block: blockIndex,
            message: error instanceof Error ? error.message : String(error),
          });
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: error instanceof Error ? error.message : String(error),
          };
        }
        if (!jump) {
          trace.push({ step, sceneId, blockIndex, kind: "jump-skipped", detail: block.target ?? "" });
          blockIndex += 1;
          continue;
        }
        if (!block.target) {
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: "El [jump] no tiene destino.",
          };
        }
        trace.push({ step, sceneId, blockIndex, kind: "jump", detail: block.target });
        sceneId = block.target;
        blockIndex = 0;
        transitioned = true;
        trace.push({ step, sceneId, blockIndex, kind: "enter", detail: "Jump" });
        break;
      }

      if (block.type === "choice") {
        const visible = block.options
          .map((option, index) => ({ option, index }))
          .filter(({ option }) => {
            try {
              return optionVisible(option, state, compilation.derived);
            } catch {
              return false;
            }
          });
        if (visible.length === 0) {
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: `La decisión «${block.text}» no tiene opciones visibles.`,
          };
        }
        if (choiceIndex >= choices.length) {
          return {
            status: "waiting",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            visibleOptions: visible.map(({ option, index }) => ({
              index,
              text: option.text,
              target: option.target,
              condition: option.condition,
              unless: option.unless,
            })),
            trace,
            issues: compilation.issues,
          };
        }
        const requested = choices[choiceIndex];
        choiceIndex += 1;
        const selected =
          typeof requested === "number"
            ? visible[requested]
            : visible.find(({ option }) => option.text.trim() === requested.trim());
        if (!selected) {
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: `La decisión «${block.text}» no tiene la opción ${String(requested)}.`,
          };
        }
        if (selected.option.flag) state[selected.option.flag] = true;
        if (!selected.option.target) {
          return {
            status: "error",
            sceneId,
            blockIndex,
            state,
            derived: derivedSnapshot(state, compilation.derived, compilation.issues),
            trace,
            issues: compilation.issues,
            error: `La opción «${selected.option.text}» no tiene destino.`,
          };
        }
        trace.push({
          step,
          sceneId,
          blockIndex,
          kind: "choice",
          detail: selected.option.text,
        });
        sceneId = selected.option.target;
        blockIndex = 0;
        transitioned = true;
        trace.push({ step, sceneId, blockIndex, kind: "enter", detail: "Choice" });
        break;
      }

      blockIndex += 1;
    }

    if (!transitioned) {
      const next = implicitByScene.get(sceneId);
      if (next) {
        step += 1;
        trace.push({ step, sceneId, blockIndex, kind: "sequence", detail: next });
        sceneId = next;
        blockIndex = 0;
        trace.push({ step, sceneId, blockIndex, kind: "enter", detail: "Sequence" });
        continue;
      }
      trace.push({
        step: step + 1,
        sceneId,
        blockIndex,
        kind: "end",
        detail: "Fin de escena",
      });
      return {
        status: "completed",
        sceneId,
        blockIndex,
        state,
        derived: derivedSnapshot(state, compilation.derived, compilation.issues),
        trace,
        issues: compilation.issues,
      };
    }
  }

  return {
    status: "maxSteps",
    sceneId,
    blockIndex,
    state,
    derived: derivedSnapshot(state, compilation.derived, compilation.issues),
    trace,
    issues: compilation.issues,
  };
}

export type { ConditionCatalog };

export type ValidateRuntimeOptions = {
  scripts: readonly RuntimeScriptInput[];
  sceneIds?: Iterable<string>;
  /** Structure order metadata. Missing entries fall back to the scene id. */
  scenes?: readonly FlowSceneRef[];
  derived?: Record<string, RuntimeDerived>;
  startScene?: string;
};

export type RuntimeValidationReport = {
  valid: boolean;
  issues: RuntimeIssue[];
  catalog: RuntimeCatalog;
  checkedScripts: number;
  checkedScenes: number;
};

type ConditionConstant = {
  constant: boolean;
  value?: boolean;
};

function conditionConstantValue(
  source: string,
  catalog: RuntimeCatalog,
  derived: Record<string, RuntimeDerived>,
): ConditionConstant {
  let expression: ConditionExpression;
  try {
    const analysis = analyzeCondition(source, catalog);
    if (analysis.problems.length > 0) return { constant: false };
    expression = analysis.expression;
  } catch {
    return { constant: false };
  }

  const names = conditionIdentifiers(expression);
  // Derived values depend on other state; do not claim a condition is constant
  // without exploring that dependency graph.
  if (names.some((name) => derived[name])) return { constant: false };
  const domains = new Map<string, ConditionValue[]>();
  for (const name of names) {
    const type = catalog[name];
    // Counters and enums can take values outside any small probe; claiming a
    // numeric or string comparison is constant would be unsound.
    if (type !== "boolean") return { constant: false };
    domains.set(name, [false, true]);
  }
  const variables = [...domains.entries()];
  if (variables.length > 10) return { constant: false };

  let combinations = 1;
  for (const [, values] of variables) combinations *= values.length;
  if (combinations > 4096) return { constant: false };

  let sawTrue = false;
  let sawFalse = false;
  const evaluateAt = (index: number): boolean => {
    const state: RuntimeState = {};
    let cursor = index;
    for (const [name, values] of variables) {
      state[name] = values[cursor % values.length];
      cursor = Math.floor(cursor / values.length);
    }
    return Boolean(
      evaluateCondition(expression, (name) => resolveValue(name, state, derived)),
    );
  };

  for (let index = 0; index < combinations; index += 1) {
    if (evaluateAt(index)) sawTrue = true;
    else sawFalse = true;
    if (sawTrue && sawFalse) return { constant: false };
  }
  return { constant: true, value: sawTrue };
}

function cycleNodes(edges: ReadonlyMap<string, ReadonlySet<string>>): Set<string> {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const cycles = new Set<string>();
  const visit = (node: string): void => {
    visiting.add(node);
    stack.push(node);
    for (const target of edges.get(node) ?? []) {
      if (visiting.has(target)) {
        const start = stack.indexOf(target);
        for (const item of stack.slice(start)) cycles.add(item);
      } else if (!visited.has(target)) {
        visit(target);
      }
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  };
  for (const node of edges.keys()) if (!visited.has(node)) visit(node);
  return cycles;
}

/**
 * Static validation for jumps, choices, conditions and reachability. It never
 * executes project scripts and never writes state.
 */
export function validateRuntimeScripts(
  options: ValidateRuntimeOptions,
): RuntimeValidationReport {
  const compilation = compileRuntimeScripts(options.scripts, options.derived);
  const issues = [...compilation.issues];
  const sceneIds = new Set<string>(options.sceneIds ?? []);
  for (const scene of options.scenes ?? []) sceneIds.add(scene.id);
  for (const script of compilation.scripts) sceneIds.add(script.sceneId);
  // Scenes that actually exist (sheet or explicit id list). Orphan scripts
  // are added to sceneIds above for target checks, but they must not become
  // the implicit start: their synthetic refs sort first (empty chapter).
  const knownSceneIds = new Set<string>([
    ...(options.sceneIds ?? []),
    ...(options.scenes ?? []).map((scene) => scene.id),
  ]);
  const sceneRefs = new Map<string, FlowSceneRef>();
  for (const scene of options.scenes ?? []) sceneRefs.set(scene.id, scene);
  for (const sceneId of sceneIds) {
    if (!sceneRefs.has(sceneId)) {
      sceneRefs.set(sceneId, { id: sceneId, title: sceneId, chapter: "" });
    }
  }
  const orderedScenes = sortFlowScenes([...sceneRefs.values()]);
  const start =
    options.startScene?.trim() ||
    orderedScenes.find(
      (scene) => knownSceneIds.has(scene.id) && compilation.byScene.has(scene.id),
    )?.id ||
    orderedScenes.find((scene) => knownSceneIds.has(scene.id))?.id ||
    firstScene(compilation.scripts) ||
    "";
  if (start && !sceneIds.has(start)) {
    issues.push({
      severity: "error",
      code: "missingStart",
      value: start,
      message: `La escena inicial «${start}» no existe.`,
    });
  }

  const missingTarget = (
    sceneId: string,
    path: string,
    block: number,
    target: string | undefined,
    label: string,
  ): void => {
    if (target && !sceneIds.has(target)) {
      issues.push({
        severity: "error",
        code: "missingTarget",
        sceneId,
        path,
        block,
        key: "target",
        value: target,
        message: `${label} apunta a la escena inexistente «${target}».`,
      });
    }
  };

  const adjacency = new Map<string, Set<string>>();
  const unconditional = new Map<string, Set<string>>();
  const addEdge = (map: Map<string, Set<string>>, from: string, to: string): void => {
    const targets = map.get(from) ?? new Set<string>();
    targets.add(to);
    map.set(from, targets);
  };

  for (const script of compilation.scripts) {
    adjacency.set(script.sceneId, new Set());
    unconditional.set(script.sceneId, new Set());
    script.blocks.forEach((block, blockIndex) => {
      if (block.type === "choice") {
        let visibleStatic = 0;
        for (const option of block.options) {
          missingTarget(script.sceneId, script.path, blockIndex, option.target, "La opción");
          if (option.target) addEdge(adjacency, script.sceneId, option.target);
          const conditions = [
            { key: "if" as const, source: option.condition },
            { key: "unless" as const, source: option.unless },
          ].filter((entry): entry is { key: "if" | "unless"; source: string } => Boolean(entry.source));
          let impossible = false;
          for (const { key, source } of conditions) {
            const constant = conditionConstantValue(source, compilation.catalog, compilation.derived);
            if (constant.constant) {
              issues.push({
                severity: "warning",
                code: "constantCondition",
                sceneId: script.sceneId,
                path: script.path,
                block: blockIndex,
                key,
                value: source,
                message: `La condición «${source}» es siempre ${constant.value ? "verdadera" : "falsa"}.`,
              });
              // Visibility is (if) && !(unless); only these constants block it.
              if ((key === "if" && constant.value === false) || (key === "unless" && constant.value === true)) {
                impossible = true;
              }
            }
          }
          if (impossible) {
            issues.push({
              severity: "warning",
              code: "unreachableOption",
              sceneId: script.sceneId,
              path: script.path,
              block: blockIndex,
              value: option.text,
              message: `La opción «${option.text}» nunca puede elegirse por su condición.`,
            });
          } else {
            visibleStatic += 1;
          }
        }
        if (visibleStatic === 0) {
          issues.push({
            severity: "error",
            code: "emptyChoice",
            sceneId: script.sceneId,
            path: script.path,
            block: blockIndex,
            message: "La decisión no tiene opciones alcanzables.",
          });
        }
      } else if (block.type === "jump") {
        missingTarget(script.sceneId, script.path, blockIndex, block.target, "El [jump]");
        if (block.target) {
          addEdge(adjacency, script.sceneId, block.target);
          if (!block.condition && !block.unless) addEdge(unconditional, script.sceneId, block.target);
        }
        for (const [key, condition] of [
          ["if", block.condition],
          ["unless", block.unless],
        ] as const) {
          if (!condition) continue;
          const constant = conditionConstantValue(condition, compilation.catalog, compilation.derived);
          if (constant.constant) {
            issues.push({
              severity: "warning",
              code: "constantCondition",
              sceneId: script.sceneId,
              path: script.path,
              block: blockIndex,
              key,
              value: condition,
              message: `La condición «${condition}» es siempre ${constant.value ? "verdadera" : "falsa"}.`,
            });
          }
        }
      }
    });
  }

  const hasPriorityTransition = (sceneId: string): boolean => {
    const script = compilation.byScene.get(sceneId);
    if (!script) return false;
    const hasUnconditionalJump = script.jumps.some(
      (jump) => !jump.condition && !jump.unless,
    );
    return script.choices.length > 0 || hasUnconditionalJump;
  };
  for (const transition of buildImplicitTransitions(
    orderedScenes,
    hasPriorityTransition,
  )) {
    addEdge(adjacency, transition.from, transition.to);
  }

  const reachable = new Set<string>();
  if (start) {
    const queue = [start];
    reachable.add(start);
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const target of adjacency.get(current) ?? []) {
        if (sceneIds.has(target) && !reachable.has(target)) {
          reachable.add(target);
          queue.push(target);
        }
      }
    }
  }
  for (const sceneId of sceneIds) {
    if (start && !reachable.has(sceneId)) {
      issues.push({
        severity: "warning",
        code: "unreachableScene",
        sceneId,
        message: `La escena «${sceneId}» no es alcanzable desde «${start}».`,
      });
    }
  }

  const cycles = cycleNodes(unconditional);
  for (const sceneId of cycles) {
    const script = compilation.byScene.get(sceneId);
    if (!script) continue;
    const progresses = script.blocks.some(
      (block) =>
        block.type === "set" ||
        block.type === "choice" ||
        (block.type === "jump" && (block.condition || block.unless)),
    );
    if (!progresses) {
      issues.push({
        severity: "error",
        code: "unconditionalCycle",
        sceneId,
        path: script.path,
        message: `La escena «${sceneId}» participa en un ciclo incondicional sin progreso.`,
      });
    }
  }

  for (const sceneId of sceneIds) {
    const scene = sceneRefs.get(sceneId);
    if (!scene?.terminal) continue;
    const targets = adjacency.get(sceneId) ?? new Set<string>();
    if (targets.size > 0) {
      issues.push({
        severity: "error",
        code: "terminalExit",
        sceneId,
        path: compilation.byScene.get(sceneId)?.path,
        message: `La escena terminal «${sceneId}» no puede tener salidas.`,
      });
    }
  }

  for (const sceneId of sceneIds) {
    if (!sceneRefs.get(sceneId)?.terminal) continue;
    if (!reachable.has(sceneId)) {
      issues.push({
        severity: "warning",
        code: "unreachableEnding",
        sceneId,
        message: `El final «${sceneId}» no es alcanzable desde «${start}».`,
      });
    }
  }

  return {
    valid: !issues.some((issue) => issue.severity === "error"),
    issues,
    catalog: compilation.catalog,
    checkedScripts: compilation.scripts.length,
    checkedScenes: sceneIds.size,
  };
}
