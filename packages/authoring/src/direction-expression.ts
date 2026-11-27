import {
  type AnnotationIntent,
  type CapabilitySnapshot,
  type ContentModel,
  type Diagnostic,
  type Intent,
  type InteractionIntent,
  type SceneRole,
  type Step,
} from "@aniany/contracts";
import { type ResolvedDirectionPolicy } from "./direction-policy";

/** 导演规划器的一部分：Stage 3：表达（标注 / 交互 / 能力门）（入口与总体说明见 direction-planner.ts）。 */

/* ---- Stage 3：Expression（能力 / 强调 / 标注 / 交互） ---- */

const VERDICT_MEANING: Record<NonNullable<Step["verdict"]>, AnnotationIntent["meaning"]> = {
  correct: "correct",
  incorrect: "error",
  key: "key",
  trap: "trap",
};

/** 步骤 → 标注意图：有结论性质且锚点落在讲解材料上时，在该处标出结论含义。 */
export function annotationsOf(step: Step, contentModel: ContentModel): AnnotationIntent[] {
  if (!step.verdict) return [];
  const blocks = new Set((contentModel.material ?? []).map((block) => block.id));
  const meaning = VERDICT_MEANING[step.verdict];
  return (step.refs ?? []).filter((anchor) => blocks.has(anchor.spanId)).map((anchor) => ({ anchor, meaning }));
}

/** 结论步骤 → 答案标注：判为正确的选项（整块）标为 answer。 */
export function answerAnnotationsOf(step: Step, contentModel: ContentModel): AnnotationIntent[] {
  if (step.kind !== "conclusion") return [];
  const options = new Map((contentModel.material ?? []).filter((block) => block.kind === "option").map((block) => [block.id, block]));
  const correct = (contentModel.steps ?? [])
    .filter((s) => s.verdict === "correct")
    .flatMap((s) => (s.refs ?? []).map((anchor) => anchor.spanId))
    .filter((id) => options.has(id));
  return [...new Set(correct)].map((spanId) => ({
    anchor: { spanId, start: 0, end: options.get(spanId)!.text.length, exact: true },
    meaning: "answer" as const,
  }));
}

/** 复盘回顾的标注含义：与结论相关的（正确、关键条件）；错误项不再强调。 */
export const REVISIT_MEANINGS: ReadonlySet<AnnotationIntent["meaning"]> = new Set(["correct", "key"]);

export function planInteractions(
  role: SceneRole,
  intent: Intent,
  beatId: string,
  contentModel: ContentModel,
  policy: ResolvedDirectionPolicy
): InteractionIntent[] {
  return policy.interactionRules
    .filter((r) => (r.role ? r.role === role : true) && (r.intent ? r.intent === intent : true))
    .map((r, i) => ({
      id: `ii-${beatId}-${i}`,
      beatRef: beatId,
      purpose: r.purpose,
      learnerAction: r.learnerAction,
      targetRefs: contentModel.target ? [contentModel.target.id] : [],
      requiredCapabilities: r.requiredCapabilities,
    }));
}

/**
 * 选择题的作答意图：材料有 ≥2 个带标签选项、且有判为正确的选项时，
 * 挂在题干 beat 上，问在逐个分析选项之前。只在能力快照声明 interaction.choice 时输出。
 */
export function choiceIntent(beatId: string, contentModel: ContentModel, gate: CapabilityGate): InteractionIntent | undefined {
  if (!gate.has("interaction.choice")) return undefined;
  const options = (contentModel.material ?? []).filter((block) => block.kind === "option" && block.label);
  if (options.length < 2) return undefined;
  const optionIds = new Set(options.map((option) => option.id));
  const hasCorrect = (contentModel.steps ?? []).some(
    (step) => step.verdict === "correct" && (step.refs ?? []).some((anchor) => optionIds.has(anchor.spanId))
  );
  if (!hasCorrect) return undefined;
  return {
    id: `ii-${beatId}-choice`,
    beatRef: beatId,
    purpose: "check-understanding",
    learnerAction: "choose",
    targetRefs: [...optionIds],
    requiredCapabilities: ["interaction.choice"],
  };
}

/**
 * 参数化图像的探索意图：该步骤有 parameter + frames 时，给一个滑块；
 * 只在能力快照声明 interaction.slider 时输出。
 */
export function sliderIntent(beatId: string, stepId: string, contentModel: ContentModel, gate: CapabilityGate): InteractionIntent | undefined {
  const plot = contentModel.plots?.find((fact) => fact.stepRef === stepId);
  if (!plot || plot.kind !== "cartesian" || !plot.parameter || !plot.frames || plot.frames.length < 2) return undefined;
  // 只有真的需要滑块时才询问能力，避免给每个步骤记一条「未支持」诊断。
  if (!gate.has("interaction.slider")) return undefined;
  return {
    id: `ii-${beatId}-slider`,
    beatRef: beatId,
    purpose: "explore",
    learnerAction: "drag",
    targetRefs: [plot.id],
    requiredCapabilities: ["interaction.slider"],
  };
}

/**
 * 最终答案填空：计算型题目有短答案时，在结论前一步停一下让学习者填答案。
 * 只在能力快照声明 interaction.fill 时输出。
 */
export function fillIntent(beatId: string, contentModel: ContentModel, gate: CapabilityGate): InteractionIntent | undefined {
  if (contentModel.kind !== "computed") return undefined;
  // 选择题已经用 choice 作答，不再叠一个最终答案填空。
  if (contentModel.material?.some((block) => block.kind === "option")) return undefined;
  const answer = contentModel.answer?.answer?.trim();
  if (!answer || answer.length > 24) return undefined;
  if (!gate.has("interaction.fill")) return undefined;
  return {
    id: `ii-${beatId}-fill`,
    beatRef: beatId,
    purpose: "check-understanding",
    learnerAction: "input",
    targetRefs: contentModel.target ? [contentModel.target.id] : [],
    requiredCapabilities: ["interaction.fill"],
  };
}

/**
 * 非计算题的开放作答：用自己的话解释。
 * 计算题已由 fill 覆盖，选择题已由 choice 覆盖；只在能力快照声明 interaction.text 时输出。
 */
export function textIntent(beatId: string, contentModel: ContentModel, gate: CapabilityGate): InteractionIntent | undefined {
  if (contentModel.kind === "computed") return undefined;
  if (contentModel.material?.some((block) => block.kind === "option")) return undefined;
  if (!gate.has("interaction.text")) return undefined;
  return {
    id: `ii-${beatId}-text`,
    beatRef: beatId,
    purpose: "check-understanding",
    learnerAction: "input",
    targetRefs: contentModel.target ? [contentModel.target.id] : [],
    requiredCapabilities: ["interaction.text"],
  };
}

/**
 * 知识型课程的课后配对：概念 ↔ 定义。
 * 只在 narrative、没有选择题材料、至少 3 个概念有定义时输出；能力门在事实之后。
 */
export function assignmentIntent(
  beatId: string,
  contentModel: ContentModel,
  gate: CapabilityGate,
  mode: "match" | "drag"
): InteractionIntent | undefined {
  if (contentModel.kind !== "narrative") return undefined;
  if (contentModel.material?.some((block) => block.kind === "option")) return undefined;
  const concepts = (contentModel.entities ?? []).filter((entity) => entity.label && entity.description);
  if (concepts.length < 3) return undefined;
  if (!gate.has(`interaction.${mode}`)) return undefined;
  return {
    id: `ii-${beatId}-${mode}`,
    beatRef: beatId,
    purpose: "guided-practice",
    learnerAction: mode === "drag" ? "drag" : "choose",
    targetRefs: concepts.map((entity) => entity.id),
    requiredCapabilities: [`interaction.${mode}`],
  };
}

/** match 的便捷入口（默认配对模式）。 */
export function matchIntent(beatId: string, contentModel: ContentModel, gate: CapabilityGate): InteractionIntent | undefined {
  return assignmentIntent(beatId, contentModel, gate, "match");
}

/** 参考内容的回看意图：学习者点按 → 展开该步骤的内容。 */
export function revealIntent(beatId: string, stepId: string): InteractionIntent {
  return {
    id: `ii-${beatId}-reveal`,
    beatRef: beatId,
    purpose: "reveal",
    learnerAction: "tap",
    targetRefs: [stepId],
    requiredCapabilities: ["interaction.reveal"],
  };
}

/* ---- 能力门：只输出能力快照里存在的能力 id ---- */

/** 公式步骤的视觉能力：由步骤结构决定，与领域策略无关。 */
const EQUATION_CAPABILITY = "visual.equation.transform";
/** 兜底视觉能力（快照里没有时由 composition 再记缺口）。 */
const TEXT_CAPABILITY = "visual.text";

export interface CapabilityGate {
  has(id: string): boolean;
  /** 每个被拒的能力 id 汇总一条 DIRECTION_UNSUPPORTED。 */
  diagnostics(): Diagnostic[];
}

export function capabilityGate(snapshot: CapabilitySnapshot): CapabilityGate {
  const known = new Set([...snapshot.visual, ...snapshot.interaction].map((c) => c.id));
  const rejected = new Set<string>();
  return {
    has(id) {
      if (known.has(id)) return true;
      rejected.add(id);
      return false;
    },
    diagnostics: () =>
      [...rejected].map((id) => ({
        code: "DIRECTION_UNSUPPORTED",
        severity: "warning" as const,
        message: `能力快照「${snapshot.id}」中没有 ${id}：视觉意图回退为 ${TEXT_CAPABILITY}，交互意图省略`,
        targetRef: id,
      })),
  };
}

/** beat 的视觉能力：公式 → 方程变换；其余 → 领域策略；都与快照取交集，空了回退文本。 */
export function visualCapabilitiesOf(formula: string | undefined, policy: ResolvedDirectionPolicy, gate: CapabilityGate): string[] {
  const wanted = formula ? [EQUATION_CAPABILITY] : policy.visualCapabilities.length > 0 ? policy.visualCapabilities : [TEXT_CAPABILITY];
  const supported = wanted.filter((id) => gate.has(id));
  return supported.length > 0 ? supported : [TEXT_CAPABILITY];
}

/**
 * 按步骤事实匹配视觉规则（有序首命中）；返回能力快照里存在的那部分。
 * 规则不命中返回 undefined，由公式 / 默认策略接管。
 */
export function visualRuleCapabilitiesOf(step: Step, policy: ResolvedDirectionPolicy, gate: CapabilityGate): string[] | undefined {
  for (const rule of policy.visualRules) {
    if (rule.when.kind !== undefined && step.kind !== rule.when.kind) continue;
    if (rule.when.hasFormula !== undefined && Boolean(step.formula) !== rule.when.hasFormula) continue;
    if (rule.when.hasTransform !== undefined && Boolean(step.transform) !== rule.when.hasTransform) continue;
    if (rule.when.match) {
      const text = `${step.title ?? ""} ${step.description ?? ""}`;
      let matched = false;
      try {
        matched = new RegExp(rule.when.match).test(text);
      } catch {
        matched = false;
      }
      if (!matched) continue;
    }
    const supported = rule.capabilities.filter((id) => gate.has(id));
    if (supported.length > 0) return supported;
  }
  return undefined;
}
