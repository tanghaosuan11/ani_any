import { z } from "zod";
import {
  ContentModelSchema,
  DirectionPlanSchema,
  SceneRepresentationSchema,
  FigurePlanBundleSchema,
  ScenarioBundleSchema,
  FlowPlanBundleSchema,
  type ComponentSnapshot,
  type ContentModel,
  type FigurePlanBundle,
  type DirectionPlan,
  type LayoutPolicy,
  type PatternId,
  type ScenarioBundle,
  type FlowPlanBundle,
  type SceneDocument,
  type SceneRepresentation,
  type ThemeRef,
  type VisualCatalog,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { defaultLayoutPolicy, hasMaterialFocus, resolveSceneRule } from "./layout-policy";
import { boardAnnotationNodes, materialBoardNode, revisitEmphasis } from "./composition-board";
import { sceneChoiceInteraction } from "./composition-choice";
import { sceneFillInteraction } from "./composition-fill";
import { sceneTextInteraction } from "./composition-text";
import { sceneAssignmentInteraction } from "./composition-assignment";
import { sceneSliderInteraction } from "./composition-slider";
import { dropRepeatedVisuals, isObjectScene, isTextCard, titleBandNode, type ComposePropsFn } from "./composition-content";
import { procedureSceneIds, procedureStepComponent, procedureStepNodes } from "./composition-procedure";
import { planTimelineScenes } from "./composition-timeline";
import { planComparisonScenes } from "./composition-compare";
import { resolveBeatVisual, resolveFlowScenes, resolveScenarioOverlays } from "./visual-resolver";
import { materialReviewUi, referenceReviewUi, referenceSceneNodes } from "./composition-reference";
import { factPartReveals, factPartSpotlights, visiblePartSpotlights } from "./composition-parts";
import { scenarioNodeId } from "./composition-scenario";
import { createVisualArtifacts } from "./visual-artifacts";

export { selectComponentType } from "./composition-content";
export { anchorPartId } from "./composition-board";

/** composition 阶段：DirectionPlan + 内容事实 → SceneDocument。纯函数，不 import model / 几何 / DOM。 */

/** 题板上的结构化事实不是旁白复述：可以和题板同屏，补足材料拍缺的可读信息。 */
const MATERIAL_FACT_CAPABILITIES = new Set(["visual.plot", "visual.geometry"]);

export interface CompositionInput {
  directionPlan: DirectionPlan;
  contentModel: ContentModel;
  components: ComponentSnapshot;
  patterns: PatternId[];
  /** figure-plan 阶段的产物；缺省表示没有图计划。 */
  figurePlans?: FigurePlanBundle;
  /** scenario 阶段的产物（按步骤的情景面板）；缺省表示没有情景。 */
  scenarios?: ScenarioBundle;
  /** flow-plan 阶段的产物（整题一张解题流程图）；缺省表示没有流程图。 */
  flowPlan?: FlowPlanBundle;
}

export interface CompositionCapabilities {
  components: ComponentSnapshot;
  patterns?: PatternId[];
  theme?: ThemeRef;
  language?: string;
  /** 布局策略（DomainPack.composition.layout）；缺省用内置 defaultLayoutPolicy。 */
  layoutPolicy?: LayoutPolicy;
  /** 领域 props 构造器（DomainPack.composition.composeProps）：只为已选组件构造 props，不改变组件类型。 */
  composeProps?: ComposePropsFn;
  /** 画面能力目录（槽位 / 来源 / 回退）；缺省不过滤主画面能力（旧装配/测试）。 */
  visualCatalog?: VisualCatalog;
}

/**
 * @deprecated 旧 Composition 路径，仅用于 `stagingMode: "legacy"` 回滚与旧 run 回放；新路径用 `defineStagingStage`。
 */
export function defineCompositionStage(capabilities: CompositionCapabilities): PipelineStage<CompositionInput, SceneRepresentation, CompositionCapabilities> {
  const { components, patterns = [], theme = { id: "classroom" }, language = "zh", layoutPolicy, composeProps, visualCatalog } = capabilities;
  const policy = layoutPolicy ?? defaultLayoutPolicy;

  return {
    id: "composition",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "28",
    dependencies: [
      { stageId: "direction", artifactKind: "direction-plan", schemaVersion: "direction-plan/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "figure-plan", artifactKind: "figure-plan-bundle", schemaVersion: "figure-plan-bundle/1", optional: true },
      { stageId: "scenario", artifactKind: "scenario-bundle", schemaVersion: "scenario-bundle/1", optional: true },
      { stageId: "flow-plan", artifactKind: "flow-plan", schemaVersion: "flow-plan/1", optional: true },
    ],
    input: z.object({
      directionPlan: DirectionPlanSchema,
      contentModel: ContentModelSchema,
      components: z.custom<ComponentSnapshot>(),
      patterns: z.custom<PatternId[]>(),
      figurePlans: FigurePlanBundleSchema.optional(),
      scenarios: ScenarioBundleSchema.optional(),
      flowPlan: FlowPlanBundleSchema.optional(),
    }),
    output: SceneRepresentationSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 组件快照 / 能力目录 / 版式策略都会改变输出，必须进缓存键（否则改了选择仍命中旧产物）。
    cacheExtras: () => ({
      components,
      visualCatalog: visualCatalog ?? null,
      layoutPolicy: layoutPolicy ?? null,
      theme,
      language,
      patterns,
      // composeProps 是函数（不进 hash），用是否有领域构造器标识来源。
      composeProps: composeProps ? "domain" : null,
    }),
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "scene-representation",
    artifactSchemaVersion: "scene-representation/2",
    bind: (ports) => ({
      directionPlan: ports.deps["direction"] as DirectionPlan,
      contentModel: ports.deps["content-model"] as ContentModel,
      components,
      patterns,
      figurePlans: ports.deps["figure-plan"] as FigurePlanBundle | undefined,
      scenarios: ports.deps["scenario"] as ScenarioBundle | undefined,
      flowPlan: ports.deps["flow-plan"] as FlowPlanBundle | undefined,
    }),

    async execute(_ctx, input) {
      const { directionPlan, contentModel, figurePlans, scenarios, flowPlan } = input;
      // 用户明确要求 timeline 时，timeline 是主结构；流程图不再抢主画面。
      const visualFlowPlan = contentModel.layout === "timeline" ? undefined : flowPlan;
      // 三种可选产物先转成统一视图；解析器只按能力/槽位取用，不认各 bundle 的形状。
      const artifacts = createVisualArtifacts({ figurePlans, scenarios, flowPlan: visualFlowPlan }, visualCatalog);
      // 操作流程 + 整题流程图：改走“步骤卡 + 流程图侧栏”，模板用 board 让流程图落到 aside。
      const procedureComponent = procedureStepComponent(components);
      const procedureScenes = procedureSceneIds(directionPlan, contentModel, visualFlowPlan, components);
      // 用户明确要求时间轴：同幕事件收进一张时间轴，逐拍出现。
      const timelineScenes = planTimelineScenes(directionPlan, contentModel, visualFlowPlan, components);
      // 比较课：同幕对象收进一张对比栏，逐栏出现。
      const comparisonScenes = planComparisonScenes(directionPlan, contentModel, visualFlowPlan, components);
      // 解题 / 操作流程图：整题一张。board / derivation 放侧栏，flow 模板放主画面；缺组件时不出。
      const flowResolution = resolveFlowScenes(
        directionPlan,
        components,
        artifacts,
        (scenePlan) =>
          timelineScenes.has(scenePlan.id)
            ? "center"
            : comparisonScenes.has(scenePlan.id)
              ? "center"
              : procedureScenes.has(scenePlan.id)
                ? "board"
                : resolveSceneRule(scenePlan, contentModel, policy).layout.template,
        contentModel.kind === "procedural" ? "procedure" : "solve"
      );
      const flowScenes = flowResolution.scenes;
      const conclusionSteps = new Set((contentModel.steps ?? []).filter((step) => step.kind === "conclusion").map((step) => step.id));

      const capabilityGaps: string[] = [];
      const selectionNotes: string[] = [];
      if (procedureScenes.size > 0) selectionNotes.push(`visual.procedure-step → ${procedureComponent}（${procedureScenes.size} 幕）`);
      const timelineComponentType = [...timelineScenes.values()][0]?.node.componentType;
      if (timelineComponentType) selectionNotes.push(`visual.timeline → ${timelineComponentType}（${timelineScenes.size} 幕）`);
      const comparisonComponentType = [...comparisonScenes.values()][0]?.node.componentType;
      if (comparisonComponentType) selectionNotes.push(`visual.compare → ${comparisonComponentType}（${comparisonScenes.size} 幕）`);
      const scenarioComponent = components.components.find((c) => c.implements.includes("visual.scenario"));
      if (artifacts.scenarioPanels().size > 0) {
        selectionNotes.push(scenarioComponent ? `visual.scenario → ${scenarioComponent.type}` : "没有实现 visual.scenario 的组件，跳过情景浮层");
      }
      if (artifacts.flowChart()) {
        selectionNotes.push(
          flowResolution.componentType ? `visual.flow → ${flowResolution.componentType}（${flowScenes.size} 幕）` : "没有实现 visual.flow 的组件，推导照常用板书"
        );
      }
      // 界面层（屏幕空间、跨幕）：参考内容（知识点）的浮层卡片、入口按钮与回看交互。
      const uiNodes: NonNullable<SceneDocument["ui"]>["nodes"] = [];
      const uiInteractions: NonNullable<NonNullable<SceneDocument["ui"]>["interactions"]> = [];
      let titledScenes = 0;

      const scenes: SceneDocument["scenes"] = directionPlan.scenes.map((scenePlan, sceneIndex) => {
        // 布局意图原样进文档（新增意图无需改 composition）；标题带是给本阶段的组合选项，不进文档。
        const resolved = resolveSceneRule(scenePlan, contentModel, policy);
        const flow = flowScenes.get(scenePlan.id);
        const mainFlow = flow?.placement === "main";
        const procedure = procedureScenes.has(scenePlan.id);
        const timeline = timelineScenes.get(scenePlan.id);
        const comparison = comparisonScenes.get(scenePlan.id);
        const procedureNodes = procedure ? procedureStepNodes(scenePlan, contentModel, flowPlan, procedureComponent) : undefined;
        // flow 模板没有侧栏，流程图就是本幕主画面：单节点居中并放大，避免放在流式列表左侧。
        // 操作流程改用 board：步骤卡在内容带逐拍替换，流程图在 aside 常驻。
        const sceneLayout = timeline
          ? { ...resolved.layout, template: "center" as const, contentFit: "fill" as const }
          : comparison
            ? { ...resolved.layout, template: "center" as const, contentFit: "fill" as const }
            : mainFlow
              ? { ...resolved.layout, template: "center" as const, contentFit: "fill" as const }
              : procedure
                ? { ...resolved.layout, template: "board" as const, widthBudget: "viewport" as const }
                : resolved.layout;
        const titleBand = resolved.titleBand && !mainFlow && !timeline && !comparison;
        if (mainFlow) selectionNotes.push(`${flow.node.id}：流程图作为本幕主画面，不再叠步骤卡 / 情景浮层`);
        if (procedure) selectionNotes.push(`${scenePlan.id}：步骤卡在内容带，流程图在侧栏`);
        if (timeline) selectionNotes.push(`${scenePlan.id}：时间轴作为本幕主画面`);
        if (comparison) selectionNotes.push(`${scenePlan.id}：对比栏作为本幕主画面`);
        // 参考内容（知识点）一幕：关系图常驻、概念逐条出卡；缺组件时走普通画面。
        const reference = referenceSceneNodes(scenePlan, contentModel, components, selectionNotes, directionPlan.lexicon);
        // 情景浮层：步骤的第一个 beat 弹出该步骤的情景面板，讲完收起；主画面已是流程图时不再叠浮层。
        // 操作流程的分层模式把情景收进左下角，保留对象/卡片视觉，同时不压住步骤卡与流程图。
        const sceneHasCanvas = scenePlan.beats.some((beat) =>
          artifacts?.scenarioCanvases().some((canvas) => canvas.steps.some((step) => step.stepRef === beat.contentStepRef))
        );
        const overlays = (scenarioComponent && !mainFlow && !timeline && !comparison && !(procedure && sceneHasCanvas)
          ? resolveScenarioOverlays(scenePlan, components, artifacts, { progress: !procedure }).overlays
          : []
        ).map((overlay) =>
          procedure
            ? {
                ...overlay,
                node: {
                  ...overlay.node,
                  layoutIntent: { ...overlay.node.layoutIntent, overlaySlot: "bottom-left" as const, overlayScale: 0.7, overlayDim: false },
                },
              }
            : overlay
        );
        if (procedure && sceneHasCanvas) selectionNotes.push(`${scenePlan.id}：情景画布作为步骤卡 / 流程图参考，不再叠左下浮层`);
        if (procedure && overlays.length > 0) selectionNotes.push(`${scenePlan.id}：情景浮层 ${overlays.length} 个（左下角）`);
        const overlayBeats = new Set(overlays.map((overlay) => overlay.node.beatId!));
        // 画面已原样写出该拍旁白时，字幕不再重复；旁白文本仍留给语音。
        const subtitleHidden = new Set<string>();
        const rawNodes = mainFlow ? [] : timeline ? [timeline.node] : comparison ? [comparison.node] : scenePlan.beats.map((beat, beatIndex) => {
          const procedureNode = procedureNodes?.get(beat.id);
          if (procedureNode) return procedureNode;
          if (beat.visual.reference && reference) return undefined;
          // 画面主体是讲解材料的 beat：只用题板上的标注 + 旁白表达，不另生成讲解卡（避免与旁白重复）；
          // 结构化事实作为侧栏；关键答案仍要落成卡片，不能只留在字幕里。
          const materialFact =
            beat.visual.focus === "material" &&
            beat.visual.requiredCapabilities.some((capability) => MATERIAL_FACT_CAPABILITIES.has(capability));
          // 题板已经用答案标注表达结论时，不再生成重复的答案卡。
          const boardAnswers = beat.visual.annotations?.some((annotation) => annotation.meaning === "answer") ?? false;
          const keyAnswer = (beat.visual.salience === "key" || conclusionSteps.has(beat.contentStepRef)) && !boardAnswers;
          if (beat.visual.focus === "material" && !materialFact && !keyAnswer) return undefined;
          const node = resolveBeatVisual(beat, {
            components,
            contentModel,
            composeProps,
            artifacts,
            visualCatalog,
            hasFigurePlans: (figurePlans?.plans.length ?? 0) > 0,
            sceneIndex,
            beatIndex,
            capabilityGaps,
            notes: selectionNotes,
          });
          if (node && keyAnswer && isTextCard(node, components) && (node.props as { text?: unknown }).text === beat.narration.text) {
            subtitleHidden.add(beat.id);
          }
          if (node && materialFact) {
            return { ...node, layoutIntent: { ...node.layoutIntent, region: "aside" as const } };
          }
          // 有情景浮层的 beat：浮层是画面主体。复述旁白的文字卡即使承载结论也不生成，结论已由图表达；
          // 非文字的结论 / 关键结果仍保留，答案不能只在字幕里。
          const answer = beat.visual.salience === "key" || conclusionSteps.has(beat.contentStepRef);
          const duplicateText = node !== undefined && overlayBeats.has(beat.id) && isTextCard(node, components);
          if (node && overlayBeats.has(beat.id) && (duplicateText || (!answer && isObjectScene(node, components)))) {
            selectionNotes.push(`${node.id}：本拍以情景浮层为主体，不生成重复文字卡 / 同级兜底画面`);
            return undefined;
          }
          return node;
        }).filter((node): node is NonNullable<typeof node> => node !== undefined);
        const nodes = dropRepeatedVisuals(rawNodes, selectionNotes);
        if (procedure) {
          const cards = nodes.filter((node) => node.componentType === procedureComponent);
          const details = cards.filter((node) => typeof (node.props as { detail?: unknown }).detail === "string").length;
          selectionNotes.push(`${scenePlan.id}：步骤卡 ${cards.length} 张，详情 ${details} 张`);
        }
        if (timeline) {
          const events = (timeline.node.props.events as unknown[] | undefined)?.length ?? 0;
          selectionNotes.push(`${scenePlan.id}：时间轴 ${events} 个事件`);
        }
        if (comparison) {
          const columns = (comparison.node.props.columns as unknown[] | undefined)?.length ?? 0;
          selectionNotes.push(`${scenePlan.id}：对比栏 ${columns} 栏`);
        }
        // 规则声明带标题带：用首个 beat 的标题生成顶部标题节点，内容仍走内容带。
        // 编号按带标题的幕计数（读题幕等不带标题的幕不占号）。
        const titleNode = titleBand ? titleBandNode(scenePlan, components, titledScenes) : undefined;
        if (titleNode) titledScenes++;
        // 幕内有以讲解材料为主体的 beat：生成常驻题板（讲解材料 + 标注锚点子部件）。
        // 知识点一幕的常驻区是关系图。
        const boardNode = mainFlow
          ? undefined
          : hasMaterialFocus(scenePlan)
            ? materialBoardNode(scenePlan, contentModel, components, selectionNotes)
            : reference?.board;
        const choice = boardNode ? sceneChoiceInteraction(scenePlan, contentModel, boardNode.id, selectionNotes) : undefined;
        const annotationNodes = boardNode
          ? boardAnnotationNodes(scenePlan, boardNode.id, contentModel.material ?? [], components, selectionNotes)
          : [];
        const emphasis = revisitEmphasis(scenePlan, new Set(annotationNodes.map((node) => node.id)));
        const partChangesOf = new Map(overlays.map((overlay) => [overlay.node.beatId!, overlay.partChanges]));
        for (const [beatId, changes] of reference?.partChanges ?? []) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...changes]);
        for (const [beatId, changes] of flow?.partChanges ?? []) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...changes]);
        for (const [beatId, changes] of timeline?.partChanges ?? []) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...changes]);
        for (const [beatId, changes] of comparison?.partChanges ?? []) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...changes]);
        // 事实部件：讲到哪个事实，对应部件出现（任何声明了事实部件的节点通用；浮层已有自己的出现顺序，不参与）。
        const factHosts = [...(boardNode ? [boardNode] : []), ...nodes];
        const overlayIds = new Set(overlays.map((o) => o.node.id));
        const revealSkip = new Set([...overlayIds, ...(reference?.board ? [reference.board.id] : [])]);
        const reveals = factPartReveals(scenePlan, factHosts, components, revealSkip);
        for (const [beatId, changes] of reveals) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...changes]);
        for (const overlay of overlays) {
          if (overlay.node.layoutIntent?.overlayDim === false) continue;
          const beatId = overlay.node.beatId!;
          const hidden = [
            ...(reference?.board && reference.parts.length > 0
              ? reference.parts.map((part) => ({ part: `${reference.board!.id}#${part}`, action: "hide" as const, sentence: 0, group: 0 }))
              : []),
            ...nodes.flatMap((host) => {
              if (host.id === overlay.node.id) return [];
              return (components.components.find((component) => component.type === host.componentType)?.parts?.(host.props) ?? []).map((spec) => ({
                part: `${host.id}#${spec.name}`,
                action: "hide" as const,
                sentence: 0,
                group: 0,
              }));
            }),
          ];
          if (hidden.length > 0) partChangesOf.set(beatId, [...(partChangesOf.get(beatId) ?? []), ...hidden]);
        }
        // 聚光灯：强调的事实对应部件突出、同节点其它部件压暗（与重描 emphasis 是两种意图）。
        const spotlights = factPartSpotlights(scenePlan, factHosts, components, overlayIds);
        for (const [beatId, parts] of reference?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
        for (const [beatId, parts] of flow?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
        for (const [beatId, parts] of timeline?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
        for (const [beatId, parts] of comparison?.spotlight ?? []) spotlights.set(beatId, [...(spotlights.get(beatId) ?? []), ...parts]);
        if (reference?.board) {
          const boardId = reference.board.id;
          for (const [beatId, part] of reference.progress) {
            const lit = spotlights.get(beatId);
            if (lit?.some((ref) => ref.startsWith(`${boardId}#`))) spotlights.set(beatId, [...lit, part]);
          }
        }
        const visibleSpotlights = visiblePartSpotlights(scenePlan, partChangesOf, spotlights);
        const beats = scenePlan.beats.map((beat) => ({
          id: beat.id,
          narration: { text: beat.narration.text, sentences: beat.narration.sentences },
          ...(subtitleHidden.has(beat.id) ? { subtitle: false } : {}),
          ...(emphasis.has(beat.id) ? { emphasis: emphasis.get(beat.id)! } : {}),
          ...(partChangesOf.has(beat.id) ? { partChanges: partChangesOf.get(beat.id)! } : {}),
          ...(visibleSpotlights.has(beat.id) ? { spotlight: visibleSpotlights.get(beat.id)! } : {}),
        }));
        const sceneNodes = [
          ...(titleNode ? [titleNode] : []),
          ...(boardNode ? [boardNode] : []),
          ...(flow ? [flow.node] : []),
          ...(mainFlow ? [] : nodes),
          ...(mainFlow ? [] : annotationNodes),
          ...(mainFlow ? [] : overlays.map((o) => o.node)),
        ];
        const slider = sceneSliderInteraction(scenePlan, contentModel, new Set(sceneNodes.map((node) => node.id)), selectionNotes);
        const fill = sceneFillInteraction(scenePlan, contentModel, selectionNotes, language);
        const text = sceneTextInteraction(scenePlan, contentModel, selectionNotes, language);
        const match = sceneAssignmentInteraction(scenePlan, contentModel, selectionNotes, language);
        const interactions = [choice, slider, fill, text, match].filter(
          (interaction): interaction is NonNullable<typeof interaction> => interaction !== undefined
        );
        return {
          id: scenePlan.id,
          // 展开成对象字面量：接口类型不带索引签名，不能直接赋给文档的布局类型。
          layout: { ...sceneLayout },
          // 标注画在题板与讲解之上，浮层再在最上层。
          nodes: sceneNodes,
          beats,
          ...(interactions.length > 0 ? { interactions } : {}),
        };
      });

      // 回看入口（原题 / 知识点）：带回看意图的 beat，入口在下一幕开头出现（那时讲解画面已离开）；
      // 后面没有别的幕时讲解画面一直在，不需要入口。
      directionPlan.scenes.forEach((scenePlan, sceneIndex) => {
        const next = directionPlan.scenes[sceneIndex + 1]?.beats[0];
        if (!next) return;
        for (const beat of scenePlan.beats) {
          const review = beat.visual.reference
            ? referenceReviewUi(beat, next.id, contentModel, components, selectionNotes, directionPlan.lexicon)
            : beat.visual.focus === "material"
              ? materialReviewUi(beat, next.id, contentModel, components, selectionNotes)
              : undefined;
          if (!review) continue;
          uiNodes.push(...review.nodes);
          uiInteractions.push(...review.interactions);
        }
      });

      if (capabilityGaps.length > 0) {
        return {
          status: "failed",
          failure: {
            code: "COMPOSITION_UNSUPPORTED",
            message: `存在未实现的能力：${[...new Set(capabilityGaps)].join(", ")}`,
            retryable: false,
          },
        };
      }

      const createdNodeIds = new Set(scenes.flatMap((scene) => scene.nodes.map((node) => node.id)));
      const nodeBindings = directionPlan.scenes.flatMap((scenePlan) =>
        scenePlan.beats
          .map((beat) => ({
            nodeId: `n-${beat.id}`,
            semanticRef: beat.semanticRefs[0] ?? beat.contentStepRef,
            beatId: beat.id,
          }))
          .filter((binding) => createdNodeIds.has(binding.nodeId))
      );
      // 情景浮层绑定到它讲解的步骤（覆盖追踪：步骤 → beat → 浮层）。
      for (const scenePlan of directionPlan.scenes) {
        for (const beat of scenePlan.beats) {
          const nodeId = scenarioNodeId(beat.id);
          if (createdNodeIds.has(nodeId)) nodeBindings.push({ nodeId, semanticRef: beat.contentStepRef, beatId: beat.id });
        }
      }
      // 流程图绑定到每拍新长出的节点所属的步骤。
      for (const flow of flowScenes.values()) {
        for (const [beatId, stepRef] of flow.revealedSteps) nodeBindings.push({ nodeId: flow.node.id, semanticRef: stepRef, beatId });
      }
      // 时间轴绑定到每拍新出现的事件所属的步骤。
      for (const timeline of timelineScenes.values()) {
        for (const [beatId, stepRef] of timeline.revealedSteps) nodeBindings.push({ nodeId: timeline.node.id, semanticRef: stepRef, beatId });
      }
      // 对比栏绑定到每拍新出现的栏所属的步骤。
      for (const comparison of comparisonScenes.values()) {
        for (const [beatId, stepRef] of comparison.revealedSteps) nodeBindings.push({ nodeId: comparison.node.id, semanticRef: stepRef, beatId });
      }

      const beatBindings = directionPlan.scenes.flatMap((scenePlan) =>
        scenePlan.beats.map((beat) => ({
          beatId: beat.id,
          teachingStepRef: beat.contentStepRef,
        }))
      );

      const document: SceneDocument = {
        schemaVersion: "2.0",
        id: `doc-${contentHash(directionPlan).slice(0, 10)}`,
        language,
        theme,
        assets: [],
        scenes,
        ...(uiNodes.length > 0 ? { ui: { nodes: uiNodes, ...(uiInteractions.length > 0 ? { interactions: uiInteractions } : {}) } } : {}),
      };

      const output: SceneRepresentation = {
        schemaVersion: "scene-representation/2",
        id: `repr-${contentHash(directionPlan).slice(0, 10)}`,
        directionPlanRef: directionPlan.id,
        contentModelRef: contentModel.id,
        document,
        nodeBindings,
        beatBindings,
        interactionBindings: [
          ...uiInteractions.map((interaction) => ({ interactionId: interaction.id })),
          ...scenes.flatMap((scene) => (scene.interactions ?? []).map((interaction) => ({ interactionId: interaction.id }))),
        ],
        compositionReport: { selectionNotes },
      };

      return { status: "succeeded", output, diagnostics: [] };
    },
  };
}
