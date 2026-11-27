import {
  type AnnotationIntent,
  type BeatPlan,
  type CapabilitySnapshot,
  type ContentModel,
  type DirectionPlan,
  type DirectionPolicy,
  type InteractionIntent,
  type ProblemFrame,
  type ScenePlan,
  type SceneRole,
  type Step,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import { messagesFor, type DirectionMessages } from "./direction-messages";
import { splitSentences } from "./text";
import { evaluatePlan } from "./direction-evaluator";
import { type CapabilityGate, REVISIT_MEANINGS, assignmentIntent, capabilityGate, choiceIntent, fillIntent, planInteractions, revealIntent, sliderIntent, textIntent, visualCapabilitiesOf, visualRuleCapabilitiesOf } from "./direction-expression";
import { presentedSteps } from "./direction-narrative";
import { type ResolvedDirectionPolicy, resolvePolicy } from "./direction-policy";
import { hedgeUnverified } from "./direction-wording";
import { teachingDraftOf } from "./teaching-draft";
/**
 * 确定性导演规划器：Narrative（分幕）→ Beat（拆拍）→ Expression（能力 / 强调 / 交互）→ Evaluator（覆盖 / 结构 / 弧线）。
 * 只认 Capability id，不认组件名、坐标、slot、DSL；策略由 DirectionPolicy 注入。
 */

export { evaluatePlan } from "./direction-evaluator";
export { annotationsOf, answerAnnotationsOf, assignmentIntent, capabilityGate, choiceIntent, fillIntent, matchIntent, planInteractions, revealIntent, sliderIntent, textIntent, visualCapabilitiesOf } from "./direction-expression";
export type { CapabilityGate } from "./direction-expression";
export { classifyStep, mentionedEntities, presentedSteps, splitStep } from "./direction-narrative";
export { defaultDirectionPolicy, resolvePolicy } from "./direction-policy";
export type { ResolvedDirectionPolicy } from "./direction-policy";
export { conceptLessons, headingOf, narrationOf, sectionResults } from "./direction-wording";

/* ---- 编排入口 ---- */

export interface DirectorInput {
  contentModel: ContentModel;
  capability: CapabilitySnapshot;
  frame: ProblemFrame;
  policy?: DirectionPolicy;
}

/** 内部实验开关：不进入 DirectionPlan 合同，默认行为不变。 */
export interface DirectionExperiment {
  sceneGrouping?: "default" | "contentFamily";
}

interface DirectedBeat {
  role: SceneRole;
  stepId: string;
  /** 支撑本步的主张（取自内容步骤，可为空）。 */
  claimRefs: string[];
  /** 所属小问：分幕依据。 */
  section?: string;
  heading?: string;
  texts: string[];
  formula?: string;
  /** 每个子 beat 各自的公式（与 texts 一一对应）；缺省时只有第一个子 beat 带 formula。 */
  formulas?: string[];
  /** 每个子 beat 各自强调的对象（与 texts 一一对应）；缺省时都用 emphasisRefs。 */
  emphases?: string[][];
  /** 结论按小问逐问回顾结果。 */
  recap?: boolean;
  /** 结论步骤（给出最终答案）。 */
  conclusion?: boolean;
  transform?: Step["transform"];
  semanticRefs: string[];
  emphasisRefs: string[];
  annotations: AnnotationIntent[];
  /** 复盘回顾的锚点（此前已标注过的）。 */
  revisit: AnnotationIntent["anchor"][];
  /** 参考内容（知识点）：讲完收起、可再调出。 */
  reference: boolean;
  /** 讲的就是讲解材料本身（读题）。 */
  onMaterial?: boolean;
  requiredCapabilities: string[];
}

/**
 * 有结构化坐标事实的步骤优先用坐标图（如数轴 + 区间），不读领域 id；能力不在快照里时保持原策略。
 */
function geometryCapabilityOf(stepId: string, contentModel: ContentModel, gate: CapabilityGate): string | undefined {
  if (!contentModel.geometry?.some((fact) => fact.stepRef === stepId)) return undefined;
  return gate.has("visual.geometry") ? "visual.geometry" : undefined;
}

function plotCapabilityOf(stepId: string, contentModel: ContentModel, gate: CapabilityGate): string | undefined {
  if (!contentModel.plots?.some((plot) => plot.stepRef === stepId)) return undefined;
  return gate.has("visual.plot") ? "visual.plot" : undefined;
}

/** 全课词表：只放本课出现过（两端都在）且措辞表有词的关系类型；一个都没有时不给。 */
function lexiconOf(contentModel: ContentModel, messages: DirectionMessages): DirectionPlan["lexicon"] {
  const relationKinds: NonNullable<NonNullable<DirectionPlan["lexicon"]>["relationKinds"]> = {};
  for (const relation of contentModel.relations) {
    const word = relation.kind && relation.fromRef && relation.toRef ? messages.relationKinds[relation.kind] : undefined;
    if (word) relationKinds[relation.kind!] = word;
  }
  return Object.keys(relationKinds).length > 0 ? { relationKinds } : undefined;
}

export function planDirected(
  input: DirectorInput,
  experiment: DirectionExperiment = {}
): { plan: DirectionPlan; directed: DirectedBeat[] } {
  const { contentModel, frame } = input;
  const policy = resolvePolicy(input.policy);
  const steps = presentedSteps(contentModel.steps ?? [], policy);
  const messages = messagesFor(frame.audience.language);
  // 能力只来自步骤结构 + 领域策略，并以能力快照为准；不读 frame.requiredCapabilities（LLM 填写，常是编造的 id）。
  const gate = capabilityGate(input.capability);


  // 1 + 2：措辞 + 分类 + 拆 beat，得到带角色的子 beat 序列。
  let reasons = 0;
  const directed: DirectedBeat[] = steps.map((step) => {
    const geometryCapability = geometryCapabilityOf(step.id, contentModel, gate);
    const plotCapability = geometryCapability ? undefined : plotCapabilityOf(step.id, contentModel, gate);
    const ruleCapabilities = geometryCapability || plotCapability ? undefined : visualRuleCapabilitiesOf(step, policy, gate);
    const draft = teachingDraftOf(step, contentModel, policy, messages, step.kind === "reason" ? ++reasons : 0);
    const { role, heading, texts, recap, lessons, involved, emphases, annotations, reference, onMaterial } = draft;
    const baseCapabilities = geometryCapability
      ? [geometryCapability]
      : plotCapability
        ? [plotCapability]
        : ruleCapabilities ?? visualCapabilitiesOf(recap[0]?.latex ?? step.formula, policy, gate);
    const canUseObjects =
      policy.objectScenes &&
      gate.has("visual.objects") &&
      (step.kind === "reason" || step.kind === "derivation") &&
      baseCapabilities.every((capability) => capability === "visual.text" || capability === "visual.steps");
    return {
      role,
      stepId: step.id,
      claimRefs: step.claimRefs ?? [],
      ...(step.section ? { section: step.section } : {}),
      ...(heading ? { heading } : {}),
      texts,
      ...(lessons.length > 0 ? { emphases } : {}),
      formula: step.formula,
      ...(recap.length > 0 ? { formulas: recap.map((r) => r.latex), recap: true } : {}),
      ...(step.kind === "conclusion" ? { conclusion: true } : {}),
      transform: step.transform,
      semanticRefs: involved,
      emphasisRefs: involved.length > 0 ? [involved[0]!] : [],
      annotations,
      revisit: [],
      reference,
      ...(onMaterial ? { onMaterial: true } : {}),
      requiredCapabilities: canUseObjects ? ["visual.objects", ...baseCapabilities] : baseCapabilities,
    };
  });
  // 分幕：按小问切分（连续的同一小问一幕，没有小问的步骤各自连成一幕）；没有小问的题整题一幕，
  // 所有 beat 在同一画布依次演进，避免「一直换幕 / 切画面」。
  const groupOf = sceneGroups(directed, experiment.sceneGrouping ?? "default");

  // 复盘：结论步骤回顾同一幕里此前与结论相关的标注（逐问回顾结果时画面主体是公式，不回到原题上）。
  steps.forEach((step, index) => {
    if (step.kind !== "conclusion" || directed[index]!.recap) return;
    directed[index]!.revisit = directed
      .slice(0, index)
      .filter((_, j) => groupOf[j] === groupOf[index])
      .flatMap((b) => b.annotations)
      .filter((a) => REVISIT_MEANINGS.has(a.meaning))
      .map((a) => a.anchor);
  });

  const scenes: ScenePlan[] = [];
  if (directed.length > 0) {
    const groups: DirectedBeat[][] = [];
    directed.forEach((beat, i) => (groups[groupOf[i]!] ??= []).push(beat));
    groups.forEach((group, i) => {
      const sceneRole: SceneRole = group.every((b) => b.role === "summarize") ? "summarize" : "develop";
      scenes.push(buildScene(i, sceneRole, group, contentModel, policy, gate));
    });
  } else {
    // 无步骤（narrative 空内容）时兜底：单幕 summarize + 一个指向 target 的 beat。
    const fallback: DirectedBeat = {
      role: "summarize",
      stepId: contentModel.target?.id ?? "",
      claimRefs: [],
      texts: [messages.summary],
      semanticRefs: contentModel.entities.map((entity) => entity.id),
      emphasisRefs: [],
      annotations: [],
      revisit: [],
      reference: false,
      requiredCapabilities: visualCapabilitiesOf(undefined, policy, gate),
    };
    scenes.push(buildScene(0, "summarize", [fallback], contentModel, policy, gate));
  }

  const lexicon = lexiconOf(contentModel, messages);
  const presented = new Set(steps.map((step) => step.id));
  const omittedSteps = (contentModel.steps ?? [])
    .filter((step) => !presented.has(step.id))
    .map((step) => ({ stepRef: step.id, reason: step.kind === "knowledge" ? "policy.introduceKnowledge" : "policy" }));
  const plan: DirectionPlan = {
    schemaVersion: "direction-plan/1",
    id: `dp-${contentHash(contentModel).slice(0, 10)}`,
    contentModelRef: contentModel.id,
    scenes,
    ...(lexicon ? { lexicon } : {}),
    ...(omittedSteps.length > 0 ? { omittedSteps } : {}),
    diagnostics: [],
  };
  plan.diagnostics = [...evaluatePlan(plan, contentModel, policy), ...gate.diagnostics()];

  return { plan, directed };
}

/** 只读调试 trace：返回每个 Step 的教学角色与所在 Scene，不进入 DirectionPlan 合同。 */
export interface DirectedStepTrace {
  stepId: string;
  role: SceneRole;
  sceneId?: string;
}

export function traceDirection(input: DirectorInput): DirectedStepTrace[] {
  const { plan, directed } = planDirected(input);
  const sceneOf = new Map<string, string>();
  for (const scene of plan.scenes) {
    for (const beat of scene.beats) {
      if (!sceneOf.has(beat.contentStepRef)) sceneOf.set(beat.contentStepRef, scene.id);
    }
  }
  return directed.map((beat) => ({
    stepId: beat.stepId,
    role: beat.role,
    ...(sceneOf.get(beat.stepId) ? { sceneId: sceneOf.get(beat.stepId) } : {}),
  }));
}

export function direct(input: DirectorInput): DirectionPlan {
  return planDirected(input).plan;
}

/**
 * 每个 beat 所属的幕序号：知识点单独一幕（关系图常驻、概念逐条讲），小问（section）变化处换幕；
 * 其余连续的步骤同一幕。
 */
function sceneGroups(directed: DirectedBeat[], strategy: "default" | "contentFamily" = "default"): number[] {
  // 默认：Reference 区独立，section 变化切幕；contentFamily 只作为实验，额外按内容家族切候选边界。
  const keyOf =
    strategy === "contentFamily"
      ? (beat: DirectedBeat) => `${beat.reference ? "#reference" : beat.section ?? ""}|${contentFamilyOf(beat)}`
      : (beat: DirectedBeat) => (beat.reference ? "#knowledge" : beat.section ?? "");
  let group = 0;
  return directed.map((beat, i) => {
    if (i > 0 && keyOf(beat) !== keyOf(directed[i - 1]!)) group++;
    return group;
  });
}

type ContentFamily = "reference" | "material" | "geometry" | "plot" | "formula" | "text";

/** 内容家族：只用于实验分组，不代表 SceneRole / 教学角色。 */
function contentFamilyOf(beat: DirectedBeat): ContentFamily {
  if (beat.reference) return "reference";
  if (beat.onMaterial || beat.annotations.length > 0 || beat.revisit.length > 0) return "material";
  if (beat.requiredCapabilities.includes("visual.geometry")) return "geometry";
  if (beat.requiredCapabilities.includes("visual.plot")) return "plot";
  if (beat.formula || (beat.formulas?.length ?? 0) > 0) return "formula";
  return "text";
}

function buildScene(
  index: number,
  role: SceneRole,
  directed: DirectedBeat[],
  contentModel: ContentModel,
  policy: ResolvedDirectionPolicy,
  gate: CapabilityGate
): ScenePlan {
  const firstStep = contentModel.steps?.find((step) => step.id === directed[0]?.stepId);
  // 只有「讲解从题干开始」的幕才在开头提问：关系图 / 推导幕不挂选择题。
  const onStem = (firstStep?.refs ?? []).some((ref) =>
    (contentModel.material ?? []).some((block) => block.id === ref.spanId && block.kind === "stem")
  );
  let beatIndex = 0;
  const conclusionIndex = directed.findIndex((b) => b.conclusion);
  // 有结论步骤 → 问在结论前；纯推导（求解器）没有 conclusion 步骤 → 问在最后一步之前。
  const fillBeatIndex =
    conclusionIndex > 0 ? conclusionIndex - 1 : conclusionIndex === -1 && directed.length >= 2 ? directed.length - 2 : -1;
  // 开放作答放在结论 / 最后一拍（与填空/配对分离，只有显式开启 text 策略时才加）。
  const textBeatIndex = directed.length >= 2 ? (conclusionIndex >= 0 ? conclusionIndex : directed.length - 1) : -1;
  // 配对复习放在结论 / 最后一拍；没有足够步骤时不加。
  const matchBeatIndex = directed.length >= 2 ? (conclusionIndex >= 0 ? conclusionIndex : directed.length - 1) : -1;
  const beats: BeatPlan[] = directed.flatMap((b, directedIndex) =>
    b.texts.map((raw, i) => {
      const index = beatIndex++;
      const beatId = b.texts.length > 1 ? `beat-${b.stepId}-${i + 1}` : `beat-${b.stepId}`;
      const text = policy.hedgeUnverified ? hedgeUnverified(raw, b.claimRefs, contentModel) : raw;
      return {
        id: beatId,
        contentStepRef: b.stepId,
        formula: b.formulas ? b.formulas[i] : i === 0 ? b.formula : undefined,
        transform: i === 0 ? b.transform : undefined,
        semanticRefs: b.semanticRefs,
        ...(b.heading ? { heading: b.heading } : {}),
        visual: {
          requiredCapabilities: b.requiredCapabilities,
          preferredCapabilities: [],
          emphasisRefs: b.emphases?.[i] ?? b.emphasisRefs,
          // 讲题目本身、或在讲解材料上有标注 / 回顾 → 这一步（含拆出的每个 beat）的画面主体是材料。
          ...(b.onMaterial || b.annotations.length > 0 || b.revisit.length > 0 ? { focus: "material" as const } : {}),
          // 结论（含逐问回顾的结果）是本节课的关键结果。
          ...(b.conclusion ? { salience: "key" as const } : {}),
          // 标注在步骤开讲时出现（拆成多个 beat 时只放第一个）。
          ...(i === 0 && b.annotations.length > 0 ? { annotations: b.annotations } : {}),
          ...(i === 0 && b.revisit.length > 0 ? { revisit: b.revisit } : {}),
          ...(b.reference ? { reference: true } : {}),
        },
        narration: {
          text,
          sentences: splitSentences(text),
          // 支撑这一步的主张（内容模型给出的事实关联）；没有就为空。
          claimRefs: b.claimRefs,
          semanticRefs: b.semanticRefs,
        },
        interactionIntents: [
          ...planInteractions(b.role, contentModel.frame.intent, beatId, contentModel, policy),
          // 选择题：从题干讲起的幕，第一个 beat 上先问一次，再逐项分析。
          ...(index === 0 && onStem ? [choiceIntent(beatId, contentModel, gate)].filter((intent): intent is InteractionIntent => intent !== undefined) : []),
          // 参数化图像：有 parameter + frames 的步骤挂一个滑块（拆句时只挂第一个 beat）。
          ...(i === 0 ? [sliderIntent(beatId, b.stepId, contentModel, gate)].filter((intent): intent is InteractionIntent => intent !== undefined) : []),
          // 最终答案填空：挂在结论前一步，问在公布答案之前。
          ...(i === 0 && directedIndex === fillBeatIndex && policy.practice.fill !== "off"
            ? [fillIntent(beatId, contentModel, gate)].filter((intent): intent is InteractionIntent => intent !== undefined)
            : []),
          // 非计算题的开放作答：挂在结论 / 最后一拍。
          ...(i === 0 && directedIndex === textBeatIndex && policy.practice.text !== "off"
            ? [textIntent(beatId, contentModel, gate)].filter((intent): intent is InteractionIntent => intent !== undefined)
            : []),
          // 知识型课程的课后配对：挂在结论 / 最后一拍。
          ...(i === 0 && directedIndex === matchBeatIndex && policy.practice.assignment !== "off"
            ? [assignmentIntent(beatId, contentModel, gate, policy.practice.assignment)].filter(
                (intent): intent is InteractionIntent => intent !== undefined
              )
            : []),
          // 参考内容（知识点）与题目本身讲完后都可点开回看（只挂在步骤的第一个 beat）。
          ...((b.reference || b.onMaterial) && i === 0 ? [revealIntent(beatId, b.stepId)] : []),
        ].filter((intent) => intent.requiredCapabilities.every((id) => gate.has(id))),
      };
    })
  );

  return {
    id: `scene-${index + 1}`,
    role,
    beats,
  };
}
