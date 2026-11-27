import {
  type ContentModel,
  type SceneRole,
  type Step,
} from "@aniany/contracts";
import { type ResolvedDirectionPolicy } from "./direction-policy";
import { matchText, narrationOf } from "./direction-wording";

/** 导演规划器的一部分：Stage 1–2：步骤分类、讲哪些步骤、拆 beat（入口与总体说明见 direction-planner.ts）。 */

/* ---- Stage 1：Narrative（步骤分类 + 分幕） ---- */

/** 有来源类别的步骤：角色由类别决定，不看措辞。 */
const KIND_ROLE: Partial<Record<NonNullable<Step["kind"]>, SceneRole>> = {
  given: "introduce",
  knowledge: "introduce",
  assessment: "develop",
  reason: "develop",
  conclusion: "summarize",
};

/**
 * 步骤 → 角色：按 kind 映射；领域求解器的推导步骤（derivation）与没有 kind 的旧数据，
 * 按领域策略的角色规则匹配步骤文本（首命中，缺省 develop）。
 */
export function classifyStep(step: Step, policy: ResolvedDirectionPolicy, text = matchText(step, step.title, "")): SceneRole {
  const byKind = step.kind ? KIND_ROLE[step.kind] : undefined;
  if (byKind) return byKind;
  for (const rule of policy.roleRules) {
    if (rule.match && new RegExp(rule.match).test(text)) return rule.role;
  }
  return "develop";
}

/** 返回文本中「提及」的实体 id（label 子串匹配，确定性）。 */
export function mentionedEntities(text: string, entities: ContentModel["entities"]): string[] {
  return entities.filter((e) => e.label && text.includes(e.label)).map((e) => e.id);
}

/** 本次讲解的步骤与顺序：先读题，再按策略讲知识点（或不讲），其余保持内容顺序。 */
export function presentedSteps(steps: Step[], policy: ResolvedDirectionPolicy): Step[] {
  const given = steps.filter((s) => s.kind === "given");
  const knowledge = steps.filter((s) => s.kind === "knowledge");
  const rest = steps.filter((s) => s.kind !== "knowledge" && s.kind !== "given");
  return [...given, ...(policy.introduceKnowledge ? knowledge : []), ...rest];
}

/* ---- Stage 2：Beat（拆 beat，Step ≠ Beat 多对多） ---- */

/** 拆 beat 结果：子旁白序列；无命中规则时原样返回 step 旁白（1 step → 1 beat）。 */
export function splitStep(
  step: Step,
  policy: ResolvedDirectionPolicy,
  spoken = narrationOf(step),
  heading = step.title,
  text = matchText(step, heading, spoken)
): string[] {
  for (const rule of policy.beatSplitRules) {
    if (rule.transformOnly && !step.transform) continue;
    if (rule.match && new RegExp(rule.match).test(text)) {
      if (rule.mode === "clauses") {
        const clauses = spoken
          .split(/[，,；;]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        if (clauses.length > 1) return clauses;
        return [spoken];
      }
      return (rule.titles ?? []).map((t) => t.replaceAll("{title}", heading ?? "").replaceAll("{description}", spoken));
    }
  }
  return [spoken];
}
