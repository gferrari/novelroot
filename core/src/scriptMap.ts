import type { ScriptBlock, ScriptChoiceOption } from "./scriptBlocks.ts";

export type SceneFlow = "story" | "branch" | "system";

export type ScriptMapScene = {
  id: string;
  title: string;
  chapter?: string;
  route?: string;
  flow?: SceneFlow;
  checkpoint?: boolean;
  terminal?: boolean;
  cluster?: string;
  location?: string;
  time?: string;
  hasScript?: boolean;
};

export type ScriptMapChoice = {
  text: string;
  options: ScriptChoiceOption[];
  /** Position in the lossless block list; used to order state effects. */
  blockIndex?: number;
};

export type ScriptMapJump = {
  target?: string;
  condition?: string;
  unless?: string;
  blockIndex?: number;
};

export type ScriptMapSet = {
  variable: string;
  operator: "set" | "increment" | "decrement";
  value: string;
  blockIndex?: number;
};

export type ScriptMapScript = {
  sceneId: string;
  choices: ScriptMapChoice[];
  jumps?: ScriptMapJump[];
  sets?: ScriptMapSet[];
};

export type SceneMapOption = {
  text: string;
  target?: string;
  targetTitle?: string;
  targetRoute?: string;
  targetChapter?: string;
  targetHasScript?: boolean;
  flag?: string;
  condition?: string;
  unless?: string;
};

export type SceneMapDecision = {
  prompt: string;
  options: SceneMapOption[];
};

export type SceneMap = {
  scene: ScriptMapScene;
  decisions: SceneMapDecision[];
  optionCount: number;
};

export type RouteLaneScene = ScriptMapScene & {
  choiceCount: number;
  targets: string[];
  crossesRoute: boolean;
};

export type RouteLaneChapter = {
  chapter: string;
  scenes: RouteLaneScene[];
};

export type RouteLane = {
  route: string;
  chapters: RouteLaneChapter[];
};

function chapterNumber(value: string | undefined): number {
  const number = Number(String(value ?? "").trim());
  return Number.isFinite(number) ? number : Number.POSITIVE_INFINITY;
}

function compareScenes(a: ScriptMapScene, b: ScriptMapScene): number {
  const chapter = chapterNumber(a.chapter) - chapterNumber(b.chapter);
  if (chapter !== 0) return chapter;
  return a.title.localeCompare(b.title, "es", { numeric: true, sensitivity: "base" });
}

export function buildSceneMap(
  scene: ScriptMapScene,
  choices: readonly ScriptMapChoice[],
  scenes: readonly ScriptMapScene[],
): SceneMap {
  const byId = new Map(scenes.map((candidate) => [candidate.id, candidate]));
  const decisions = choices.map<SceneMapDecision>((choice) => ({
    prompt: choice.text,
    options: choice.options.map((option) => {
      const target = option.target ? byId.get(option.target) : undefined;
      return {
        text: option.text,
        target: option.target,
        targetTitle: target?.title,
        targetRoute: target?.route,
        targetChapter: target?.chapter,
        targetHasScript: target?.hasScript,
        flag: option.flag,
        condition: option.condition,
        unless: option.unless,
      };
    }),
  }));

  return {
    scene,
    decisions,
    optionCount: decisions.reduce((total, decision) => total + decision.options.length, 0),
  };
}

export function buildRouteLanes(
  scenes: readonly ScriptMapScene[],
  scripts: readonly ScriptMapScript[],
  defaultRoute = "Principal",
): RouteLane[] {
  const byScene = new Map(scripts.map((script) => [script.sceneId, script]));
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const lanes = new Map<string, RouteLaneScene[]>();

  for (const scene of scenes) {
    const route = scene.route?.trim() || defaultRoute;
    const script = byScene.get(scene.id);
    const choices = script?.choices ?? [];
    const targets = [
      ...choices.flatMap((choice) =>
        choice.options.map((option) => option.target),
      ),
      ...(script?.jumps ?? []).map((jump) => jump.target),
    ].filter((target): target is string => Boolean(target));
    const crossesRoute = targets.some((target) => {
      const targetScene = byId.get(target);
      return Boolean(targetScene) && (targetScene!.route?.trim() || defaultRoute) !== route;
    });
    const lane = lanes.get(route) ?? [];
    lane.push({ ...scene, choiceCount: choices.length, targets, crossesRoute });
    lanes.set(route, lane);
  }

  return [...lanes.entries()]
    .sort(([a], [b]) => {
      if (a === defaultRoute) return -1;
      if (b === defaultRoute) return 1;
      return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
    })
    .map(([route, laneScenes]) => {
      const chapters = new Map<string, RouteLaneScene[]>();
      for (const scene of laneScenes.slice().sort(compareScenes)) {
        const chapter = String(scene.chapter ?? "").trim() || "sin";
        const list = chapters.get(chapter) ?? [];
        list.push(scene);
        chapters.set(chapter, list);
      }
      return {
        route,
        chapters: [...chapters.entries()]
          .sort(([a], [b]) => chapterNumber(a) - chapterNumber(b))
          .map(([chapter, chapterScenes]) => ({ chapter, scenes: chapterScenes })),
      };
    });
}

export function scriptChoicesFromBlocks(
  blocks: readonly ScriptBlock[],
): ScriptMapChoice[] {
  return blocks.flatMap((block, blockIndex) =>
    block.type === "choice"
      ? [{ text: block.text, options: block.options, blockIndex }]
      : [],
  );
}

export function scriptJumpsFromBlocks(
  blocks: readonly ScriptBlock[],
): ScriptMapJump[] {
  return blocks.flatMap((block, blockIndex) =>
    block.type === "jump"
      ? [{
          target: block.target,
          condition: block.condition,
          unless: block.unless,
          blockIndex,
        }]
      : [],
  );
}

export function scriptSetsFromBlocks(
  blocks: readonly ScriptBlock[],
): ScriptMapSet[] {
  return blocks.flatMap((block, blockIndex) =>
    block.type === "set"
      ? [{
          variable: block.variable,
          operator: block.operator,
          value: block.value,
          blockIndex,
        }]
      : [],
  );
}
