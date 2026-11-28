import {
  ContentModelSchema,
  FigureMaterialBundleSchema,
  FlowMaterialSchema,
  LessonScriptSchema,
  ScenarioMaterialSchema,
  SceneRepresentationSchema,
  type BeatPlan,
  type ContentModel,
  type Diagnostic,
  type DomainComposer,
  type FigureMaterialBundle,
  type FigurePlan,
  type FlowMaterial,
  type LessonBeat,
  type LessonScript,
  type ScenarioMaterial,
  type SceneDocument,
  type SceneRepresentation,
  type StagingPolicy,
  type ThemeRef,
  type VisualEnvironment,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import type { ComponentSnapshot, PipelineStage } from "@aniany/contracts";
import { z } from "zod";
import { figureEntryForScene, planStaging, type StagingPlan } from "./staging-plan";
import { figureArchetypeOf } from "./figure-archetype";
import { boardAnnotationNodes, materialBoardNode } from "./composition-board";
import { sceneAssignmentInteraction } from "./composition-assignment";
import { sceneChoiceInteraction } from "./composition-choice";
import { planComparisonScenes } from "./composition-compare";
import { sceneFillInteraction } from "./composition-fill";
import { buildObjectScene } from "./composition-objects";
import { referenceReviewUi, materialReviewUi, referenceSceneNodes } from "./composition-reference";
import { sceneSliderInteraction } from "./composition-slider";
import { sceneTextInteraction } from "./composition-text";
import { planTimelineScenes } from "./composition-timeline";
import { planFlowChoreography } from "./staging-flow";
import { planScenarioChoreography } from "./staging-scenario";
import { figureSpotlightForBeats } from "./composition-figure";

/**
 * Scene Staging 的绑定层：把 StagingPlan 落成 SceneDocument。
 *
 * 这里复用旧 Composition 的纯函数作为物料绑定器；Scene / Grammar / 对象选择已由 StagingPlan 决定。
 */

export interface StagingBindingInput {
  plan: StagingPlan;
  lessonScript: LessonScript;
  contentModel: ContentModel;
  components: ComponentSnapshot;
  /** 已解析的交互能力；缺省时退回组件快照（单元测试）。 */
  environment?: VisualEnvironment;
  flowMaterial?: FlowMaterial;
  scenarioMaterial?: ScenarioMaterial;
  figureMaterial?: FigureMaterialBundle;
  composeProps?: DomainComposer["composeProps"];
  figureAliases?: DomainComposer["figureAliases"];
  theme?: ThemeRef;
  language?: string;
}

export interface StagingBindingResult {
  output: SceneRepresentation;
  diagnostics: Diagnostic[];
}

function componentTypeOf(components: ComponentSnapshot, capability: string, fallback: string): string {
  return components.components.find((component) => component.implements.includes(capability))?.type ?? fallback;
}

function stepOf(contentModel: ContentModel, stepRef: string) {
  return contentModel.steps?.find((step) => step.id === stepRef);
}

export function bindStagingPlan(input: StagingBindingInput): StagingBindingResult {
  const { plan, lessonScript, contentModel, components } = input;
  const beatById = new Map(lessonScript.beats.map((beat) => [beat.id, beat]));
  const equationType = componentTypeOf(components, "visual.equation.transform", "text");
  const textType = componentTypeOf(components, "visual.text", "text");
  const flowType = componentTypeOf(components, "visual.flow", "");
  const scenarioType = componentTypeOf(components, "visual.scenario", "");
  const stepsType = componentTypeOf(components, "visual.steps", "");
  const plotType = componentTypeOf(components, "visual.plot", "");
  const geometryType = componentTypeOf(components, "visual.geometry", "");
  const objectsType = componentTypeOf(components, "visual.objects", "");
  const hasCapability = (id: string) =>
    input.environment
      ? input.environment.interactions.some((interaction) => interaction.capabilities.includes(id))
      : components.components.some((component) => component.implements.includes(id));
  const hasVisual = (id: string) =>
    input.environment
      ? input.environment.capabilities.some((capability) => capability.id === id && capability.available)
      : components.components.some((component) => component.implements.includes(id));
  const fillAvailable = hasCapability("interaction.fill");
  const textAvailable = hasCapability("interaction.text");
  const choiceAvailable = hasCapability("interaction.choice");
  const matchAvailable = hasCapability("interaction.match");
  const dragAvailable = hasCapability("interaction.drag");
  const sliderAvailable = hasCapability("interaction.slider");
  const notes: string[] = [];
  const diagnostics: Diagnostic[] = [];
  const uiNodes: NonNullable<SceneDocument["ui"]>["nodes"] = [];
  const uiInteractions: NonNullable<NonNullable<SceneDocument["ui"]>["interactions"]> = [];
  const reviewedIntentIds = new Set<string>();
  const visualFallbackNoted = new Set<string>();

  const wholeFigureSceneIndex = plan.scenes.findIndex((scene) =>
    scene.beatRefs.some((beatId) => beatById.get(beatId)?.teaching.reference !== true)
  );
  const scenes: SceneDocument["scenes"] = plan.scenes.map((staged, sceneIndex) => {
    const beats = staged.beatRefs.map((beatId) => beatById.get(beatId)).filter((beat): beat is LessonBeat => beat !== undefined);
    notes.push(`${staged.id}：${staged.grammar} / ${staged.layout}`);
    const titleNode = staged.titleBand && beats[0]?.heading
      ? {
          id: `title-${staged.id}`,
          beatId: beats[0].id,
          componentType: textType,
          props: {
            text: `${String(sceneIndex + 1).padStart(2, "0")} · ${beats[0].heading}`,
            textRole: "scene-heading",
          },
          layoutIntent: { region: "title" as const },
        }
      : undefined;
    const flowObject = staged.objects.find((object) => object.kind === "flow");
    const flowChart = flowObject && input.flowMaterial?.chart ? input.flowMaterial.chart : undefined;
    if (flowObject && !flowChart) {
      notes.push(`${staged.id}：有 Flow 对象但没有可用 chart，退回文字`);
      diagnostics.push({
        code: "STAGING_FLOW_FALLBACK",
        severity: "warning",
        message: "StagingPlan 声明了 Flow 对象，但没有可用 FlowMaterial chart",
        targetRef: staged.id,
      });
    }
    if (flowChart && !flowType) {
      notes.push(`${staged.id}：visual.flow 不可用，退回文字`);
      diagnostics.push({
        code: "STAGING_FLOW_FALLBACK",
        severity: "warning",
        message: "视觉语法选择了 causal-chain，但没有实现 visual.flow 的组件",
        targetRef: staged.id,
      });
    }

    const material = contentModel.material ?? [];
    const materialBlocks = new Set(material.map((block) => block.id));
    const materialFocusBeats = new Set(
      beats
        .filter((beat) => {
          const step = stepOf(contentModel, beat.stepRef);
          const referencesMaterial = (step?.refs ?? []).some((ref) => materialBlocks.has(ref.spanId));
          return referencesMaterial || (beat.teaching.annotations?.length ?? 0) > 0 || (beat.teaching.revisit?.length ?? 0) > 0;
        })
        .map((beat) => beat.id)
    );
    const hasOptions = material.some((block) => block.kind === "option");
    const answerText = contentModel.answer?.answer?.trim();
    const fillEligible = contentModel.kind === "computed" && !hasOptions && Boolean(answerText) && (answerText?.length ?? 0) <= 24;
    const capabilityOfIntent = (intent: LessonBeat["interactionIntents"][number]): string[] => {
      if (intent.purpose === "guided-practice" && (intent.learnerAction === "choose" || intent.learnerAction === "drag")) {
        if (intent.learnerAction === "drag" && dragAvailable) return ["interaction.drag"];
        return matchAvailable ? ["interaction.match"] : [];
      }
      if (intent.purpose === "check-understanding" && intent.learnerAction === "input") {
        if (fillEligible) return fillAvailable ? ["interaction.fill"] : [];
        return textAvailable ? ["interaction.text"] : [];
      }
      if (intent.purpose === "check-understanding" && intent.learnerAction === "choose") {
        return choiceAvailable ? ["interaction.choice"] : [];
      }
      if (intent.purpose === "explore" && intent.learnerAction === "drag") {
        return sliderAvailable ? ["interaction.slider"] : [];
      }
      return [];
    };
    const scenePlan = {
      id: staged.id,
      role: "develop" as const,
      beats: beats.map((beat) => ({
        id: beat.id,
        contentStepRef: beat.stepRef,
        ...(beat.heading ? { heading: beat.heading } : {}),
        semanticRefs: beat.narration.semanticRefs,
        visual: {
          requiredCapabilities: [],
          preferredCapabilities: [],
          emphasisRefs: beat.teaching.emphasisRefs,
          ...(beat.teaching.annotations ? { annotations: beat.teaching.annotations } : {}),
          ...(beat.teaching.revisit ? { revisit: beat.teaching.revisit } : {}),
          ...(beat.teaching.reference ? { reference: true } : {}),
          ...(beat.teaching.salience ? { salience: beat.teaching.salience } : {}),
          ...(materialFocusBeats.has(beat.id) ? { focus: "material" as const } : {}),
        },
        narration: {
          text: beat.narration.text,
          sentences: beat.narration.sentences,
          claimRefs: beat.narration.claimRefs,
          semanticRefs: beat.narration.semanticRefs,
        },
        interactionIntents: beat.interactionIntents.map((intent) => {
          const requiredCapabilities = capabilityOfIntent(intent);
          const learnerAction =
            intent.learnerAction === "drag" && requiredCapabilities.includes("interaction.match")
              ? ("choose" as const)
              : intent.learnerAction;
          return { ...intent, learnerAction, beatRef: beat.id, requiredCapabilities };
        }),
      })),
    };

    const nodesById = new Map<string, SceneDocument["scenes"][number]["nodes"][number]>();
    const addNode = (node: SceneDocument["scenes"][number]["nodes"][number]) => {
      if (!nodesById.has(node.id)) nodesById.set(node.id, node);
    };
    const wantsReference = staged.objects.some((object) => object.kind === "reference");
    const reference = wantsReference
      ? referenceSceneNodes(scenePlan, contentModel, components, notes, lessonScript.lexicon)
      : undefined;
    if (wantsReference && !reference) {
      diagnostics.push({
        code: "STAGING_REFERENCE_FALLBACK",
        severity: "warning",
        message: "没有可用的 visual.reference 组件，知识点退回普通文字",
        targetRef: staged.id,
      });
    }
    const wantsComparison = staged.objects.some((object) => object.kind === "comparison");
    const comparison = wantsComparison
      ? planComparisonScenes({ scenes: [scenePlan] }, contentModel, undefined, components).get(staged.id)
      : undefined;
    if (wantsComparison && !comparison) {
      diagnostics.push({
        code: "STAGING_COMPARISON_FALLBACK",
        severity: "warning",
        message: "对比栏无法绑定（缺组件 / 列不足 / 需要宿主交互），退回文字",
        targetRef: staged.id,
      });
    }
    const wantsTimeline = staged.objects.some((object) => object.kind === "timeline");
    const timeline = wantsTimeline
      ? planTimelineScenes({ scenes: [scenePlan] }, contentModel, undefined, components).get(staged.id)
      : undefined;
    if (wantsTimeline && !timeline) {
      diagnostics.push({
        code: "STAGING_TIMELINE_FALLBACK",
        severity: "warning",
        message: "时间轴无法绑定（缺组件 / 事件不足 / 需要专用画面），退回文字",
        targetRef: staged.id,
      });
    }
    // 专用画面绑定失败时退回纯文字，不再叠 objects / steps，避免同一幕出现重复卡片和文字墙。
    const plainFallback =
      (wantsComparison && !comparison) ||
      (wantsTimeline && !timeline) ||
      (wantsReference && !reference?.board);
    if (comparison) addNode(comparison.node);
    if (timeline) addNode(timeline.node);
    if (reference?.board) addNode(reference.board);
    const canUseMaterialBoard =
      !reference && !flowObject && !staged.objects.some((object) => object.kind === "figure") && materialFocusBeats.size > 0;
    const boardNode = canUseMaterialBoard ? materialBoardNode(scenePlan, contentModel, components, notes) : undefined;
    if (canUseMaterialBoard && !boardNode) {
      diagnostics.push({
        code: "STAGING_BOARD_FALLBACK",
        severity: "warning",
        message: "没有可用的 visual.board 组件，讲解材料退回文字",
        targetRef: staged.id,
      });
    }
    if (boardNode) addNode(boardNode);
    const hasBoardAnswer = (beat: LessonBeat) => beat.teaching.annotations?.some((annotation) => annotation.meaning === "answer") ?? false;
    /** 卡片 / 段落的条目按旁白分句逐条出现。 */
    const sentenceChanges = new Map<string, NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>>();
    const addFactVisual = (beatId: string): boolean => {
      if (plainFallback) return false;
      const sceneBeat = scenePlan.beats.find((candidate) => candidate.id === beatId);
      if (!sceneBeat) return false;
      const beatIndex = beats.findIndex((candidate) => candidate.id === beatId);
      const step = stepOf(contentModel, sceneBeat.contentStepRef);
      const tryCapability = (capability: string, componentType: string): boolean => {
        if (!componentType || !hasVisual(capability) || !input.composeProps) return false;
        const props = input.composeProps(sceneBeat as BeatPlan, componentType, undefined, { contentModel, sceneIndex, beatIndex });
        if (!props) return false;
        const nodeProps = componentType === stepsType ? { ...props, panel: true } : props;
        addNode({
          id: `n-${beatId}`,
          beatId,
          componentType,
          props: nodeProps,
          layoutIntent: { template: staged.layout },
        });
        const items = Array.isArray((nodeProps as { items?: unknown }).items) ? (nodeProps as { items: unknown[] }).items : [];
        if (componentType === stepsType && items.length > 0) {
          sentenceChanges.set(
            beatId,
            items.map((_, index) => ({ part: `n-${beatId}#item-${index}`, action: "show" as const, sentence: index }))
          );
        }
        return true;
      };
      if (contentModel.plots?.some((plot) => plot.stepRef === sceneBeat.contentStepRef)) {
        if (tryCapability("visual.plot", plotType)) return true;
        if (!visualFallbackNoted.has("plot")) {
          visualFallbackNoted.add("plot");
          diagnostics.push({
            code: "STAGING_VISUAL_FALLBACK",
            severity: "warning",
            message: "坐标图无法绑定（缺组件或 props），按文字呈现",
            targetRef: staged.id,
          });
        }
      }
      if (contentModel.geometry?.some((geometry) => geometry.stepRef === sceneBeat.contentStepRef)) {
        if (tryCapability("visual.geometry", geometryType)) return true;
        if (!visualFallbackNoted.has("geometry")) {
          visualFallbackNoted.add("geometry");
          diagnostics.push({
            code: "STAGING_VISUAL_FALLBACK",
            severity: "warning",
            message: "几何图无法绑定（缺组件或 props），按文字呈现",
            targetRef: staged.id,
          });
        }
      }
      if (!step?.formula && (step?.kind === "reason" || step?.kind === "derivation") && objectsType && hasVisual("visual.objects")) {
        const props = buildObjectScene(sceneBeat as BeatPlan, contentModel);
        if (props) {
          addNode({
            id: `n-${beatId}`,
            beatId,
            componentType: objectsType,
            props: props as unknown as Record<string, unknown>,
            layoutIntent: { template: staged.layout },
          });
          return true;
        }
      }
      if (!step?.formula && tryCapability("visual.steps", stepsType)) return true;
      return false;
    };
    const addTextForBeat = (beatId: string, panel = false) => {
      const beat = beatById.get(beatId);
      if (!beat) return;
      if (reference?.board && beat.teaching.reference) return;
      // 题板已经承载材料与标注时，材料拍的旁白不再另出文字卡；关键结论没有答案标注时仍保留。
      if (boardNode && materialFocusBeats.has(beat.id) && !(beat.teaching.salience === "key" && !hasBoardAnswer(beat))) return;
      if (addFactVisual(beatId)) return;
      const props = {
        text: beat.narration.text,
        ...(panel ? { panel: true } : {}),
        ...(beat.narration.sentences && beat.narration.sentences.length > 1 ? { sentences: beat.narration.sentences } : {}),
      };
      addNode({
        id: `n-${beat.id}`,
        beatId: beat.id,
        componentType: textType,
        props,
        layoutIntent: { template: staged.layout },
      });
      const declared = components.components.find((component) => component.type === textType)?.parts?.(props) ?? [];
      const sentenceParts = declared.map((part) => part.name).filter((name) => name.startsWith("sent-"));
      if (sentenceParts.length >= 2) {
        sentenceChanges.set(
          beat.id,
          sentenceParts.map((part, index) => ({ part: `n-${beat.id}#${part}`, action: "show" as const, sentence: index }))
        );
      }
    };
    const addEquationForBeat = (beatId: string) => {
      const beat = beatById.get(beatId);
      if (!beat) return;
      if (addFactVisual(beatId)) return;
      const step = stepOf(contentModel, beat.stepRef);
      if (!step?.formula || equationType === "text") {
        if (step?.formula && equationType === "text") {
          notes.push(`${beat.id}：visual.equation.transform 不可用，退回文字`);
          diagnostics.push({
            code: "STAGING_EQUATION_FALLBACK",
            severity: "warning",
            message: `方程能力不可用，Beat ${beat.id} 退回文字`,
            targetRef: beat.id,
          });
        }
        addTextForBeat(beatId);
        return;
      }
      addNode({
        id: `n-${beat.id}`,
        beatId: beat.id,
        componentType: equationType,
        props: { latex: step.formula, ...(step.transform ? { transform: step.transform } : {}) },
        layoutIntent: { template: staged.layout },
      });
    };

    for (const object of staged.objects) {
      if (object.kind === "equation") {
        for (const beatId of object.beatRefs) addEquationForBeat(beatId);
      } else if (object.kind === "text") {
        for (const beatId of object.beatRefs) addTextForBeat(beatId, true);
      } else if (object.kind === "flow" && flowChart && flowType) {
        const compact = staged.layout !== "flow" && staged.layout !== "center";
        // 主画面的长流程用两列蛇形；侧栏 / 带错误分支的流程保持竖列。
        const snake = !compact && flowChart.nodes.filter((node) => node.kind !== "wrong").length >= 5 && !flowChart.nodes.some((node) => node.kind === "wrong");
        addNode({
          id: `flow-${staged.id}`,
          ...(beats[0] ? { beatId: beats[0].id } : {}),
          componentType: flowType,
          props: { ...flowChart, compact, ...(snake ? { orientation: "snake" } : {}) },
          layoutIntent: { region: staged.layout === "flow" || staged.layout === "center" ? ("content" as const) : ("aside" as const) },
        });
      }
    }
    const figureEntry = staged.objects.some((object) => object.kind === "figure")
      ? figureEntryForScene(input.figureMaterial, beats, sceneIndex, wholeFigureSceneIndex)
      : undefined;
    const figureSpotlights = new Map<string, string[]>();
    if (figureEntry) {
      const domain = figureEntry.domain ?? input.figureMaterial?.domain ?? "generic";
      const capability = [`visual.diagram.${domain}`, "visual.geometry", "visual.plot"].find((id) =>
        components.components.some((component) => component.implements.includes(id))
      );
      const figureType = capability ? componentTypeOf(components, capability, "") : "";
      const figurePlan: FigurePlan = {
        schemaVersion: "figure-plan/1",
        domain,
        archetype: figureArchetypeOf(domain, figureEntry.plan),
        entities: figureEntry.plan.entities,
        relations: figureEntry.plan.relations,
        ...(figureEntry.plan.annotations ? { annotations: figureEntry.plan.annotations } : {}),
        ...(figureEntry.plan.data ? { data: figureEntry.plan.data } : {}),
      };
      const beat =
        (figureEntry.beatRef ? beats.find((candidate) => candidate.id === figureEntry.beatRef) : undefined) ??
        (figureEntry.stepRef ? beats.find((candidate) => candidate.stepRef === figureEntry.stepRef) : undefined) ??
        beats[0];
      const syntheticBeat: BeatPlan | undefined = beat
        ? {
            id: beat.id,
            contentStepRef: beat.stepRef,
            semanticRefs: beat.narration.semanticRefs,
            visual: {
              requiredCapabilities: capability ? [capability] : [],
              preferredCapabilities: [],
              emphasisRefs: [],
            },
            narration: {
              text: beat.narration.text,
              sentences: beat.narration.sentences,
              claimRefs: beat.narration.claimRefs,
              semanticRefs: beat.narration.semanticRefs,
            },
            interactionIntents: [],
          }
        : undefined;
      const props = figureType && syntheticBeat
        ? input.composeProps?.(syntheticBeat, figureType, figurePlan, {
            contentModel,
            sceneIndex,
            beatIndex: 0,
          })
        : undefined;
      if (figureType && beat && props) {
        addNode({
          id: `figure-${staged.id}`,
          beatId: beat.id,
          componentType: figureType,
          props,
          layoutIntent: { template: staged.layout },
        });
        for (const [beatId, parts] of figureSpotlightForBeats(figureEntry.plan, beats, contentModel, `figure-${staged.id}`, input.figureAliases)) {
          figureSpotlights.set(beatId, parts);
        }
      } else {
        notes.push(`${staged.id}：FigureMaterial 无法绑定，跳过领域图`);
        diagnostics.push({
          code: "STAGING_FIGURE_FALLBACK",
          severity: "warning",
          message: "FigureMaterial 没有可用的领域图组件或 props",
          targetRef: staged.id,
        });
      }
    }
    const wantsScenario = staged.objects.some((object) => object.kind === "scenario");
    if (nodesById.size === 0 && !wantsScenario) {
      for (const beat of beats) addTextForBeat(beat.id, true);
    }
    const baseNodes = [...nodesById.values()];
    const scenarioChoreo = wantsScenario && input.scenarioMaterial
      ? planScenarioChoreography(input.scenarioMaterial, beats, `scenario-${staged.id}`)
      : undefined;
    if (scenarioChoreo && !scenarioType) {
      notes.push(`${staged.id}：visual.scenario 不可用，跳过情景浮层`);
      diagnostics.push({
        code: "STAGING_SCENARIO_FALLBACK",
        severity: "warning",
        message: "有情景物料，但没有实现 visual.scenario 的组件",
        targetRef: staged.id,
      });
    }
    const scenarioNode = scenarioChoreo && scenarioType
      ? {
          id: scenarioChoreo.nodeId,
          beatId: scenarioChoreo.nodeBeatId,
          componentType: scenarioType,
          props: scenarioChoreo.props,
          layoutIntent: { region: "overlay" as const },
        }
      : undefined;
    if (scenarioChoreo) diagnostics.push(...scenarioChoreo.diagnostics);
    const onlyFlow = baseNodes.length === 1 && baseNodes[0]!.id === `flow-${staged.id}`;
    if (onlyFlow) {
      baseNodes[0]!.layoutIntent = { region: "content" };
      notes.push(`${staged.id}：Flow 是唯一主画面，改为 content`);
    }
    const annotationNodes = boardNode ? boardAnnotationNodes(scenePlan, boardNode.id, material, components, notes) : [];
    const nodes = [
      ...(titleNode ? [titleNode] : []),
      ...baseNodes,
      ...annotationNodes,
      ...(scenarioNode ? [scenarioNode] : []),
    ];
    const sceneLayout = onlyFlow
      ? { ...staged.layoutRule, template: "center" as const, contentFit: "fill" as const }
      : plainFallback
        ? { ...staged.layoutRule, template: "lecture" as const, contentFit: "fill" as const }
        : comparison || timeline
        ? { ...staged.layoutRule, template: "center" as const, contentFit: "fill" as const }
        : boardNode
          ? { ...staged.layoutRule, template: "board" as const, widthBudget: "viewport" as const }
          : { ...staged.layoutRule, ...(staged.grammar === "text" ? { replace: true } : {}) };
    const flowNode = nodesById.get(`flow-${staged.id}`);
    const choreography = flowNode && flowChart ? planFlowChoreography(flowChart, beats, flowNode.id) : undefined;
    if (choreography) diagnostics.push(...choreography.diagnostics);
    const sceneNodeIds = new Set(nodes.map((node) => node.id));
    const choice = boardNode ? sceneChoiceInteraction(scenePlan, contentModel, boardNode.id, notes) : undefined;
    const slider = sliderAvailable ? sceneSliderInteraction(scenePlan, contentModel, sceneNodeIds, notes) : undefined;
    const fill = fillAvailable ? sceneFillInteraction(scenePlan, contentModel, notes, input.language) : undefined;
    const text = textAvailable ? sceneTextInteraction(scenePlan, contentModel, notes, input.language) : undefined;
    const match = matchAvailable || dragAvailable ? sceneAssignmentInteraction(scenePlan, contentModel, notes, input.language) : undefined;
    const interactions = [choice, slider, fill, text, match].filter(
      (interaction): interaction is NonNullable<typeof interaction> => interaction !== undefined
    );
    const nextBeatId = plan.scenes[sceneIndex + 1]?.beatRefs[0];
    if (nextBeatId) {
      for (const beat of scenePlan.beats) {
        const review = reference?.board && beat.visual.reference
          ? referenceReviewUi(beat, nextBeatId, contentModel, components, notes, lessonScript.lexicon)
          : boardNode && beat.visual.focus === "material"
            ? materialReviewUi(beat, nextBeatId, contentModel, components, notes)
            : undefined;
        if (!review) continue;
        uiNodes.push(...review.nodes);
        uiInteractions.push(...review.interactions);
        for (const interaction of review.interactions) reviewedIntentIds.add(interaction.id);
      }
    }
    const boundInteractionIds = new Set([...interactions.map((interaction) => interaction.id), ...reviewedIntentIds]);
    const unbound = beats.flatMap((beat) =>
      beat.interactionIntents
        .filter((intent) => !boundInteractionIds.has(intent.id))
        .map((intent) => ({ beat, intent }))
    );
    if (unbound.length > 0) {
      notes.push(`${staged.id}：${unbound.length} 个交互意图未绑定`);
      for (const { beat, intent } of unbound) {
        diagnostics.push({
          code: "STAGING_INTERACTION_UNBOUND",
          severity: "info",
          message: `交互意图 ${intent.id} 没有可用实现`,
          targetRef: beat.id,
        });
      }
    }
    const changesFor = (beatId: string) => [
      ...(choreography?.partChanges.get(beatId) ?? []),
      ...(scenarioChoreo?.partChanges.get(beatId) ?? []),
      ...(reference?.partChanges.get(beatId) ?? []),
      ...(comparison?.partChanges.get(beatId) ?? []),
      ...(timeline?.partChanges.get(beatId) ?? []),
      ...(sentenceChanges.get(beatId) ?? []),
    ];
    const spotlights = new Map<string, string[]>();
    for (const [beatId, parts] of choreography?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
    for (const [beatId, parts] of reference?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
    for (const [beatId, parts] of comparison?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
    for (const [beatId, parts] of timeline?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
    for (const [beatId, parts] of figureSpotlights) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
    for (const [beatId, part] of reference?.progress ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), part]);
    return {
      id: staged.id,
      layout: sceneLayout,
      nodes,
      beats: beats.map((beat) => {
        const partChanges = changesFor(beat.id);
        const spotlight = spotlights.get(beat.id);
        return {
          id: beat.id,
          narration: { text: beat.narration.text, sentences: beat.narration.sentences },
          ...(partChanges.length > 0 ? { partChanges } : {}),
          ...(spotlight ? { spotlight } : {}),
        };
      }),
      ...(interactions.length > 0 ? { interactions } : {}),
    };
  });

  const document: SceneDocument = {
    schemaVersion: "2.0",
    id: `doc-${contentHash(plan).slice(0, 10)}`,
    language: input.language ?? contentModel.frame.audience.language ?? "zh",
    theme: input.theme ?? { id: "classroom" },
    assets: [],
    scenes,
    ...(uiNodes.length > 0
      ? { ui: { nodes: uiNodes, ...(uiInteractions.length > 0 ? { interactions: uiInteractions } : {}) } }
      : {}),
  };

  const nodeBindings = scenes.flatMap((scene) =>
    scene.nodes.map((node) => {
      const beat = node.beatId ? beatById.get(node.beatId) : undefined;
      return {
        nodeId: node.id,
        semanticRef: beat?.stepRef ?? node.id,
        ...(node.beatId ? { beatId: node.beatId } : {}),
      };
    })
  );
  const beatBindings = scenes.flatMap((scene) =>
    scene.beats.map((beat) => {
      const scriptBeat = beatById.get(beat.id);
      return { beatId: beat.id, ...(scriptBeat ? { teachingStepRef: scriptBeat.stepRef } : {}) };
    })
  );

  return {
    output: {
      schemaVersion: "scene-representation/2",
      id: `repr-${contentHash(plan).slice(0, 10)}`,
      directionPlanRef: lessonScript.id,
      contentModelRef: contentModel.id,
      document,
      nodeBindings,
      beatBindings,
      interactionBindings: scenes.flatMap((scene) => (scene.interactions ?? []).map((interaction) => ({ interactionId: interaction.id }))),
      compositionReport: { selectionNotes: notes },
      stagingReport: {
        version: 1,
        decisions: plan.decisions,
        diagnostics: [...plan.diagnostics, ...diagnostics],
      },
    },
    diagnostics,
  };
}

export interface StagingCapabilities {
  environment: VisualEnvironment;
  components: ComponentSnapshot;
  policy?: StagingPolicy;
  composeProps?: DomainComposer["composeProps"];
  figureAliases?: DomainComposer["figureAliases"];
  theme?: ThemeRef;
  language?: string;
  /** 固定物料：Build 重跑时直接注入，避免要求物料适配 Stage 也出现在当前 DAG。 */
  materials?: {
    flowMaterial?: FlowMaterial;
    scenarioMaterial?: ScenarioMaterial;
    figureMaterial?: FigureMaterialBundle;
  };
}

export interface StagingInput {
  lessonScript: LessonScript;
  contentModel: ContentModel;
  flowMaterial?: FlowMaterial;
  scenarioMaterial?: ScenarioMaterial;
  figureMaterial?: FigureMaterialBundle;
}

export function defineStagingStage(capabilities: StagingCapabilities): PipelineStage<StagingInput, SceneRepresentation, StagingCapabilities> {
  const { environment, components, policy, composeProps, figureAliases, theme, language, materials } = capabilities;
  const fixed = materials ?? {};

  return {
    id: "staging",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      ...(fixed.flowMaterial
        ? []
        : [{ stageId: "flow-material", artifactKind: "flow-material", schemaVersion: "flow-plan/2", optional: true } as const]),
      ...(fixed.scenarioMaterial
        ? []
        : [{ stageId: "scenario-material", artifactKind: "scenario-material", schemaVersion: "scenario-bundle/2", optional: true } as const]),
      ...(fixed.figureMaterial
        ? []
        : [{ stageId: "figure-material", artifactKind: "figure-material", schemaVersion: "figure-plan-bundle/2", optional: true } as const]),
    ],
    input: z.object({
      lessonScript: LessonScriptSchema,
      contentModel: ContentModelSchema,
      flowMaterial: FlowMaterialSchema.optional(),
      scenarioMaterial: ScenarioMaterialSchema.optional(),
      figureMaterial: FigureMaterialBundleSchema.optional(),
    }),
    output: SceneRepresentationSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    cacheExtras: () => ({
      environment,
      components,
      policy: policy ?? null,
      theme: theme ?? null,
      language: language ?? null,
      materials: fixed,
    }),
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "scene-representation",
    artifactSchemaVersion: "scene-representation/2",
    bind: (ports) => ({
      lessonScript: ports.deps["lesson-script"] as LessonScript,
      contentModel: ports.deps["content-model"] as ContentModel,
      flowMaterial: fixed.flowMaterial ?? (ports.deps["flow-material"] as FlowMaterial | undefined),
      scenarioMaterial: fixed.scenarioMaterial ?? (ports.deps["scenario-material"] as ScenarioMaterial | undefined),
      figureMaterial: fixed.figureMaterial ?? (ports.deps["figure-material"] as FigureMaterialBundle | undefined),
    }),

    async execute(_ctx, input) {
      const plan = planStaging({ ...input, environment, ...(policy ? { policy } : {}) });
      const binding = bindStagingPlan({
        plan,
        lessonScript: input.lessonScript,
        contentModel: input.contentModel,
        components,
        environment,
        ...(input.flowMaterial ? { flowMaterial: input.flowMaterial } : {}),
        ...(input.scenarioMaterial ? { scenarioMaterial: input.scenarioMaterial } : {}),
        ...(input.figureMaterial ? { figureMaterial: input.figureMaterial } : {}),
        ...(composeProps ? { composeProps } : {}),
        ...(figureAliases ? { figureAliases } : {}),
        ...(theme ? { theme } : {}),
        ...(language ? { language } : {}),
      });
      return {
        status: "succeeded",
        output: binding.output,
        diagnostics: [...plan.diagnostics, ...binding.diagnostics],
      };
    },
  };
}
