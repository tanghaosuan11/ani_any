import { defaultLayoutPolicy } from "@aniany/core";
import type { ContentModel, LayoutPolicy, LayoutKind, LayoutRuleWhen, SceneLayoutRule, ScenePlan } from "@aniany/contracts";

export { defaultLayoutPolicy };

/**
 * 布局策略（composition）：声明式数据，由 composition 解释。
 *
 * 只决定「这一幕怎么铺、画布多宽」，不产生任何坐标/尺寸：实际画布由 compile 按内容 bbox 推导。
 * 换学科只需换 DomainPack 的 layout 策略；无策略时用内置默认。
 */

/** 用户明确要求的结构化版式（请求事实），与导演 / 知识抽取的视觉决策无关。 */
export function requestedLayout(question: string): LayoutKind | undefined {
  if (question.length === 0) return undefined;
  const hints: Array<{ kind: LayoutKind; match: RegExpMatchArray | null }> = [
    { kind: "table", match: question.match(/表格|表格式|做成表|列成表|列表/) },
    { kind: "compare", match: question.match(/对比|对照|双栏|左右分栏/) },
    { kind: "timeline", match: question.match(/时间轴|时间线|年表|时间顺序/) },
  ];
  return hints
    .filter((hint): hint is { kind: LayoutKind; match: RegExpMatchArray } => hint.match !== null)
    .sort((a, b) => (a.match.index ?? 0) - (b.match.index ?? 0))[0]?.kind;
}

function matches(when: LayoutRuleWhen, ctx: LayoutRuleWhen): boolean {
  if (when.role !== undefined && when.role !== ctx.role) return false;
  if (when.contentKind !== undefined && when.contentKind !== ctx.contentKind) return false;
  if (when.intent !== undefined && when.intent !== ctx.intent) return false;
  if (when.hasFormula !== undefined && when.hasFormula !== ctx.hasFormula) return false;
  if (when.hasMaterial !== undefined && when.hasMaterial !== ctx.hasMaterial) return false;
  if (when.hasReference !== undefined && when.hasReference !== ctx.hasReference) return false;
  if (when.layout !== undefined && when.layout !== ctx.layout) return false;
  return true;
}

/** 幕内是否有以讲解材料为画面主体的 beat（direction 的 visual.focus）。 */
export function hasMaterialFocus(scenePlan: ScenePlan): boolean {
  return scenePlan.beats.some((beat) => beat.visual.focus === "material");
}

/** 解析布局规则所需的中立事实；Direction 和 Lesson Script 都可以构造。 */
export type LayoutContext = LayoutRuleWhen;

/** 依据中立事实 + policy 解析布局（有序，首命中；否则 default，不带标题带）。 */
export function resolveLayoutFor(ctx: LayoutContext, policy: LayoutPolicy): { layout: SceneLayoutRule; titleBand: boolean } {
  const rule = (policy.rules ?? []).find((candidate) => matches(candidate.when, ctx));
  return rule ? { layout: rule.layout, titleBand: rule.titleBand === true } : { layout: policy.default, titleBand: false };
}

/** 依据 scene + contentModel + policy 解析该场景命中的规则（有序，首命中；否则 default，不带标题带）。 */
export function resolveSceneRule(scenePlan: ScenePlan, contentModel: ContentModel, policy: LayoutPolicy): { layout: SceneLayoutRule; titleBand: boolean } {
  const ctx: LayoutContext = {
    role: scenePlan.role,
    contentKind: contentModel.kind,
    intent: contentModel.frame.intent,
    hasFormula: scenePlan.beats.some((b) => !!b.formula),
    hasMaterial: hasMaterialFocus(scenePlan),
    hasReference: scenePlan.beats.some((beat) => beat.visual.reference === true),
    ...(contentModel.layout ? { layout: contentModel.layout } : {}),
  };
  return resolveLayoutFor(ctx, policy);
}

/** 该场景的布局意图（写入 scene.layout）。 */
export function resolveSceneLayout(scenePlan: ScenePlan, contentModel: ContentModel, policy: LayoutPolicy): SceneLayoutRule {
  return resolveSceneRule(scenePlan, contentModel, policy).layout;
}
