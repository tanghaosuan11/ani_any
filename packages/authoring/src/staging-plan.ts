import type {
  ContentModel,
  Diagnostic,
  FigureMaterialBundle,
  FlowMaterial,
  LayoutTemplate,
  LessonBeat,
  LessonScript,
  ScenarioMaterial,
  SceneLayoutRule,
  StagingPolicy,
  VisualEnvironment,
  VisualGrammarId,
} from "@aniany/contracts";
import { defaultLayoutPolicy, resolveLayoutFor } from "./layout-policy";

/**
 * Scene Staging 的纯决策结果。先作为内部结构；需要缓存/审计时再升级为 artifact。
 *
 * 只引用语义 ID（Beat / Step / Material），不引用组件部件。
 */

export interface StagedObject {
  id: string;
  /** 指向 Material 对象；没有物料时为空。 */
  materialRef?: string;
  kind: "equation" | "text" | "flow" | "reference" | "comparison" | "timeline" | "figure" | "scenario";
  scope: "beat" | "scene" | "lesson";
  beatRefs: string[];
  lifecycle: "transient" | "scene" | "lesson";
}

export interface StagedScene {
  id: string;
  beatRefs: string[];
  grammar: VisualGrammarId;
  layout: LayoutTemplate;
  /** 完整布局意图（template / widthBudget / overflow / arrange 等）；layout 是它的 template 快捷值。 */
  layoutRule: SceneLayoutRule;
  titleBand?: boolean;
  objects: StagedObject[];
}

export interface StagingDecision {
  scope: string;
  chosen: {
    grammar: VisualGrammarId;
    layout: LayoutTemplate;
  };
  rejected: Array<{ candidate: VisualGrammarId; reason: string }>;
  constraints: string[];
}

export interface StagingPlan {
  version: 1;
  lessonScriptRef: string;
  contentModelRef: string;
  scenes: StagedScene[];
  decisions: StagingDecision[];
  diagnostics: Diagnostic[];
}

export interface StagingPlanInput {
  lessonScript: LessonScript;
  contentModel: ContentModel;
  environment: VisualEnvironment;
  policy?: StagingPolicy;
  /** 可选：FlowMaterial/2；有可用主线时优先考虑 causal-chain。 */
  flowMaterial?: FlowMaterial;
  /** 可选：ScenarioMaterial/2；覆盖到本幕时加入情景浮层对象。 */
  scenarioMaterial?: ScenarioMaterial;
  /** 可选：FigureMaterial/2；覆盖到本幕时加入领域图对象。 */
  figureMaterial?: FigureMaterialBundle;
}

function stepByRef(contentModel: ContentModel, stepRef: string) {
  return contentModel.steps?.find((candidate) => candidate.id === stepRef);
}

function stepHasFormula(stepId: string, contentModel: ContentModel): boolean {
  const step = stepByRef(contentModel, stepId);
  return Boolean(step?.formula || step?.transform);
}

type VisualFamily =
  | "reference"
  | "comparison"
  | "timeline"
  | "figure"
  | "flow"
  | "geometry"
  | "plot"
  | "material"
  | "formula"
  | "text";

interface BeatWindow {
  beats: LessonBeat[];
  family: VisualFamily;
  hardBoundary: boolean;
}

interface GrammarChoice {
  grammar: VisualEnvironment["grammars"][number] | undefined;
  rejected: Array<{ candidate: VisualGrammarId; reason: string }>;
  constraints: string[];
}

function sceneLayoutFor(beats: readonly LessonBeat[], input: StagingPlanInput) {
  if (beats.length > 0 && beats.every((beat) => beat.teaching.reference === true)) {
    return {
      layout: { template: "board" as const, widthBudget: "viewport" as const },
      titleBand: false,
    };
  }
  return resolveLayoutFor(
    {
      contentKind: input.contentModel.kind,
      intent: input.contentModel.frame.intent,
      hasFormula: beats.some((beat) => stepHasFormula(beat.stepRef, input.contentModel)),
      hasMaterial: Boolean(input.contentModel.material?.length) && beats.some((beat) => stepByRef(input.contentModel, beat.stepRef)?.kind === "given"),
      hasReference: beats.some((beat) => beat.teaching.reference === true),
      ...(input.contentModel.layout ? { layout: input.contentModel.layout } : {}),
    },
    input.policy?.layout ?? defaultLayoutPolicy
  );
}

function canvasOfBeat(material: ScenarioMaterial | undefined, beat: LessonBeat): string | undefined {
  return material?.canvases?.find((canvas) =>
    canvas.steps.some((step) => step.beatRef === beat.id || step.stepRef === beat.stepRef)
  )?.id;
}

function figureMatchesBeat(material: FigureMaterialBundle | undefined, beat: LessonBeat): boolean {
  return Boolean(
    material?.plans.some((entry) =>
      entry.beatRef ? entry.beatRef === beat.id : entry.stepRef ? entry.stepRef === beat.stepRef : false
    )
  );
}

function hasWholeFigure(material: FigureMaterialBundle | undefined): boolean {
  return Boolean(material?.plans.some((entry) => !entry.beatRef && !entry.stepRef));
}

function flowMatchesBeat(material: FlowMaterial | undefined, beat: LessonBeat): boolean {
  return Boolean(
    material?.chart?.nodes.some((node) =>
      node.beatRef ? node.beatRef === beat.id : node.stepRef === beat.stepRef
    )
  );
}

function materialFocus(beat: LessonBeat, contentModel: ContentModel): boolean {
  const step = stepByRef(contentModel, beat.stepRef);
  const materialIds = new Set((contentModel.material ?? []).map((block) => block.id));
  return (
    (beat.teaching.annotations?.length ?? 0) > 0 ||
    (beat.teaching.revisit?.length ?? 0) > 0 ||
    (step?.refs ?? []).some((ref) => materialIds.has(ref.spanId)) ||
    (step?.kind === "given" && Boolean(contentModel.material?.length))
  );
}

type WholeVisual = "comparison" | "timeline" | "causal-chain" | "figure";

function wholeVisual(input: StagingPlanInput): WholeVisual | undefined {
  if (input.contentModel.kind === "comparative" && input.environment.capabilities.some((capability) => capability.id === "visual.compare" && capability.available)) {
    return "comparison";
  }
  if (input.contentModel.layout === "timeline" && input.environment.capabilities.some((capability) => capability.id === "visual.timeline" && capability.available)) {
    return "timeline";
  }
  if (input.flowMaterial?.chart && input.flowMaterial.chart.mainPath.length >= 2) return "causal-chain";
  if (hasWholeFigure(input.figureMaterial)) return "figure";
  return undefined;
}

function familyOf(beat: LessonBeat, input: StagingPlanInput, whole: WholeVisual | undefined): VisualFamily {
  if (beat.teaching.reference) return "reference";
  if (whole) return whole === "causal-chain" ? "flow" : whole;
  if (figureMatchesBeat(input.figureMaterial, beat)) return "figure";
  if (flowMatchesBeat(input.flowMaterial, beat)) return "flow";
  const step = stepByRef(input.contentModel, beat.stepRef);
  if ((input.contentModel.geometry ?? []).some((geometry) => geometry.stepRef === step?.id)) return "geometry";
  if ((input.contentModel.plots ?? []).some((plot) => plot.stepRef === step?.id)) return "plot";
  if (materialFocus(beat, input.contentModel)) return "material";
  if (step?.formula || step?.transform) return "formula";
  return "text";
}

/** 先按强边界和视觉家族切候选窗口；section 只在 computed 内容里作为小问边界。 */
function segmentBeats(input: StagingPlanInput): BeatWindow[] {
  const whole = wholeVisual(input);
  const windows: BeatWindow[] = [];
  let prevReference: boolean | undefined;
  let prevCanvas: string | undefined;
  let prevSection: string | undefined;
  for (const beat of input.lessonScript.beats) {
    const reference = beat.teaching.reference === true;
    const canvas = canvasOfBeat(input.scenarioMaterial, beat);
    const section = beat.sectionRef;
    const strong =
      prevReference === undefined ||
      reference !== prevReference ||
      (prevCanvas !== undefined && canvas !== undefined && canvas !== prevCanvas) ||
      (input.contentModel.kind === "computed" && !whole && section !== prevSection);
    const family = familyOf(beat, input, whole);
    const current = windows.at(-1);
    if (!current || strong || current.family !== family) {
      windows.push({ beats: [beat], family, hardBoundary: strong });
    } else {
      current.beats.push(beat);
    }
    prevReference = reference;
    prevCanvas = canvas;
    prevSection = section;
  }
  return windows;
}

function grammarChain(ids: readonly VisualGrammarId[], environment: VisualEnvironment): VisualGrammarId[] {
  const byId = new Map(environment.grammars.map((grammar) => [grammar.id, grammar]));
  const output: VisualGrammarId[] = [];
  const visit = (id: VisualGrammarId, depth: number): void => {
    if (depth > 4 || output.includes(id)) return;
    output.push(id);
    for (const fallback of byId.get(id)?.fallbacks ?? []) visit(fallback, depth + 1);
  };
  for (const id of ids) visit(id, 0);
  return output;
}

function grammarFits(
  grammar: VisualEnvironment["grammars"][number],
  beats: readonly LessonBeat[],
  input: StagingPlanInput
): boolean {
  if (grammar.id === "text") return true;
  if (grammar.capacity.maxNodes !== undefined) {
    const estimated =
      grammar.id === "causal-chain"
        ? (input.flowMaterial?.chart?.nodes.length ?? beats.length)
        : grammar.id === "figure"
          ? 1
          : beats.length;
    if (estimated > grammar.capacity.maxNodes) return false;
  }
  if (
    grammar.capacity.maxColumns !== undefined &&
    input.contentModel.comparison &&
    input.contentModel.comparison.columns.length > grammar.capacity.maxColumns
  ) {
    return false;
  }
  return true;
}

function chooseGrammarForWindow(
  beats: readonly LessonBeat[],
  input: StagingPlanInput,
  layout: SceneLayoutRule
): GrammarChoice {
  const { environment, policy } = input;
  const allReference = beats.length > 0 && beats.every((beat) => beat.teaching.reference === true);
  const whole = wholeVisual(input);
  const families = new Set(beats.map((beat) => familyOf(beat, input, whole)));
  const desired: VisualGrammarId[] = [
    ...(policy?.grammars?.preferred ?? []),
    ...(allReference
      ? (["relation-graph"] as VisualGrammarId[])
      : whole
        ? ([whole] as VisualGrammarId[])
        : families.has("figure")
          ? (["figure"] as VisualGrammarId[])
          : []),
    ...(beats.some((beat) => stepHasFormula(beat.stepRef, input.contentModel)) ? (["derivation"] as VisualGrammarId[]) : []),
    "text",
  ].filter((id, index, list) => list.indexOf(id) === index) as VisualGrammarId[];
  const forbidden = new Set(policy?.grammars?.forbidden ?? []);
  const availableSlots = new Set(
    environment.capabilities.filter((capability) => capability.available).map((capability) => capability.slot)
  );
  const grammarById = new Map(environment.grammars.map((grammar) => [grammar.id, grammar]));
  const rejected: Array<{ candidate: VisualGrammarId; reason: string }> = [];
  const chain = grammarChain(desired, environment);
  let chosen: VisualEnvironment["grammars"][number] | undefined;
  for (const [index, id] of chain.entries()) {
    if (forbidden.has(id)) {
      rejected.push({ candidate: id, reason: "forbidden" });
      continue;
    }
    const candidate = grammarById.get(id);
    if (!candidate) {
      rejected.push({ candidate: id, reason: "grammar-not-found" });
      continue;
    }
    if (!candidate.available) {
      rejected.push({ candidate: id, reason: "capability-unavailable" });
      continue;
    }
    if (!candidate.layouts.includes(layout.template)) {
      rejected.push({ candidate: id, reason: "layout-unsupported" });
      continue;
    }
    if (
      environment.capabilities.length > 0 &&
      candidate.slots.length > 0 &&
      !candidate.slots.some((slot) => availableSlots.has(slot))
    ) {
      rejected.push({ candidate: id, reason: "slot-unsupported" });
      continue;
    }
    if (!grammarFits(candidate, beats, input)) {
      rejected.push({ candidate: id, reason: "capacity-exceeded" });
      continue;
    }
    chosen = candidate;
    for (const lower of chain.slice(index + 1)) {
      if (!rejected.some((item) => item.candidate === lower)) rejected.push({ candidate: lower, reason: "lower-priority" });
    }
    break;
  }
  const constraints = [
    allReference ? "reference" : "content",
    ...(beats.some((beat) => stepHasFormula(beat.stepRef, input.contentModel)) ? ["formula-present"] : ["text-only"]),
    ...(whole ? [`whole:${whole}`] : []),
    `layout:${layout.template}`,
    `beats:${beats.length}`,
  ];
  return { grammar: chosen, rejected, constraints };
}

interface MergedWindow {
  beats: LessonBeat[];
  layout: ReturnType<typeof sceneLayoutFor>;
  choice: GrammarChoice;
  hardBoundary: boolean;
}

function mergeWindows(windows: readonly BeatWindow[], input: StagingPlanInput): MergedWindow[] {
  const merged: MergedWindow[] = [];
  for (const window of windows) {
    const layout = sceneLayoutFor(window.beats, input);
    const choice = chooseGrammarForWindow(window.beats, input, layout.layout);
    const previous = merged.at(-1);
    if (
      previous &&
      !window.hardBoundary &&
      previous.choice.grammar &&
      choice.grammar &&
      previous.choice.grammar.id === choice.grammar.id &&
      previous.layout.layout.template === layout.layout.template
    ) {
      const beats = [...previous.beats, ...window.beats];
      const combinedLayout = sceneLayoutFor(beats, input);
      const combinedChoice = chooseGrammarForWindow(beats, input, combinedLayout.layout);
      if (combinedChoice.grammar?.id === previous.choice.grammar.id && combinedLayout.layout.template === previous.layout.layout.template) {
        previous.beats = beats;
        previous.layout = combinedLayout;
        previous.choice = combinedChoice;
        continue;
      }
    }
    merged.push({ beats: window.beats, layout, choice, hardBoundary: window.hardBoundary });
  }
  return merged;
}

function scenarioTouchesBeats(material: ScenarioMaterial, beats: readonly LessonBeat[]): boolean {
  const beatIds = new Set(beats.map((beat) => beat.id));
  const stepRefs = new Set(beats.map((beat) => beat.stepRef));
  const steps = [
    ...(material.canvases?.flatMap((canvas) => canvas.steps) ?? []),
    ...material.panels.map((panel) => ({ stepRef: panel.stepRef, beatRef: panel.beatRef })),
  ];
  return steps.some((step) => (step.beatRef ? beatIds.has(step.beatRef) : Boolean(step.stepRef && stepRefs.has(step.stepRef))));
}

export function figureEntryForScene(
  material: FigureMaterialBundle | undefined,
  beats: readonly LessonBeat[],
  sceneIndex: number,
  wholeFigureSceneIndex = 0
): FigureMaterialBundle["plans"][number] | undefined {
  if (!material) return undefined;
  const beatIds = new Set(beats.map((beat) => beat.id));
  const stepRefs = new Set(beats.map((beat) => beat.stepRef));
  return material.plans.find((entry) =>
    entry.beatRef
      ? beatIds.has(entry.beatRef)
      : entry.stepRef
        ? stepRefs.has(entry.stepRef)
        : sceneIndex === wholeFigureSceneIndex
  );
}

export function planStaging(input: StagingPlanInput): StagingPlan {
  const { lessonScript, contentModel } = input;
  const diagnostics: Diagnostic[] = [];
  const windows = mergeWindows(segmentBeats(input), input);
  if (windows.length === 0) {
    diagnostics.push({ code: "STAGING_NO_GRAMMAR", severity: "error", message: "没有可用的视觉语法" });
    return { version: 1, lessonScriptRef: lessonScript.id, contentModelRef: contentModel.id, scenes: [], decisions: [], diagnostics };
  }

  const wholeFigureSceneIndex = windows.findIndex((candidate) => candidate.beats.some((beat) => beat.teaching.reference !== true));
  const scenes: StagedScene[] = windows.map((window, index) => {
    const beats = window.beats;
    const id = `scene-${index + 1}`;
    const resolvedLayout = window.layout;
    const choice = window.choice;
    const sceneGrammar = choice.grammar?.id ?? "text";
    if (!choice.grammar) {
      diagnostics.push({
        code: "STAGING_NO_GRAMMAR",
        severity: "error",
        message: `场景 ${id} 没有可用的视觉语法`,
        targetRef: id,
      });
    }
    const referenceScene = sceneGrammar === "relation-graph";
    const layoutRule = referenceScene ? { ...resolvedLayout.layout, template: "board" as const } : resolvedLayout.layout;
    let objects: StagedObject[] = [];
    const figureEntry = sceneGrammar === "figure" ? figureEntryForScene(input.figureMaterial, beats, index, wholeFigureSceneIndex) : undefined;
    if (referenceScene) {
      objects.push({ id: `reference-${id}`, kind: "reference", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    } else if (sceneGrammar === "comparison") {
      objects.push({ id: `comparison-${id}`, kind: "comparison", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    } else if (sceneGrammar === "timeline") {
      objects.push({ id: `timeline-${id}`, kind: "timeline", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    } else if (sceneGrammar === "causal-chain" && input.flowMaterial?.chart) {
      objects.push({ id: `flow-${id}`, materialRef: input.flowMaterial.id, kind: "flow", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    } else if (sceneGrammar === "derivation") {
      const formulaBeats = beats.filter((beat) => stepHasFormula(beat.stepRef, contentModel)).map((beat) => beat.id);
      if (formulaBeats.length > 0) {
        objects.push({ id: `equation-${id}`, kind: "equation", scope: "scene", beatRefs: formulaBeats, lifecycle: "scene" });
      }
      for (const beat of beats) {
        if (stepHasFormula(beat.stepRef, contentModel)) continue;
        objects.push({ id: `text-${beat.id}`, kind: "text", scope: "beat", beatRefs: [beat.id], lifecycle: "transient" });
      }
    } else if (sceneGrammar === "figure" && figureEntry) {
      objects.push({ id: `figure-${id}`, materialRef: input.figureMaterial!.id, kind: "figure", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
      if (!figureEntry.beatRef && !figureEntry.stepRef) objects = objects.filter((object) => object.kind === "figure" || object.kind === "scenario");
    } else {
      objects.push({ id: `text-${id}`, kind: "text", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    }
    if (input.scenarioMaterial && scenarioTouchesBeats(input.scenarioMaterial, beats)) {
      objects.push({ id: `scenario-${id}`, materialRef: input.scenarioMaterial.id, kind: "scenario", scope: "scene", beatRefs: beats.map((beat) => beat.id), lifecycle: "scene" });
    }
    return {
      id,
      beatRefs: beats.map((beat) => beat.id),
      grammar: sceneGrammar,
      layout: layoutRule.template,
      layoutRule,
      ...(resolvedLayout.titleBand ? { titleBand: true } : {}),
      objects,
    };
  });

  const decisions: StagingDecision[] = scenes.map((scene, index) => ({
    scope: scene.id,
    chosen: { grammar: scene.grammar, layout: scene.layout },
    rejected: windows[index]!.choice.rejected.map((item) => ({ candidate: item.candidate, reason: item.reason })),
    constraints: windows[index]!.choice.constraints,
  }));

  return { version: 1, lessonScriptRef: lessonScript.id, contentModelRef: contentModel.id, scenes, decisions, diagnostics };
}
