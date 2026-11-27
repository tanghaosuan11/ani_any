import {
  type ContentModel,
  type Diagnostic,
  type DirectionPlan,
} from "@aniany/contracts";
import { presentedSteps } from "./direction-narrative";
import { type ResolvedDirectionPolicy } from "./direction-policy";

/** 导演规划器的一部分：Stage 4：评估（硬约束 + 软评分）（入口与总体说明见 direction-planner.ts）。 */

/* ---- Stage 4：Evaluator（硬约束 + 软评分） ---- */

export function evaluatePlan(
  plan: DirectionPlan,
  contentModel: ContentModel,
  policy: ResolvedDirectionPolicy
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const coveredSteps = new Set<string>();
  for (const scene of plan.scenes) {
    for (const beat of scene.beats) coveredSteps.add(beat.contentStepRef);
  }

  // 硬约束：策略要讲的每个 step 必须被至少一个 beat 覆盖（DIRECTION_COVERAGE）。
  for (const step of presentedSteps(contentModel.steps ?? [], policy)) {
    if (!coveredSteps.has(step.id)) {
      diagnostics.push({
        code: "DIRECTION_COVERAGE",
        severity: "warning",
        message: `内容步骤 ${step.id} 没有任何 beat 覆盖`,
        targetRef: step.id,
      });
    }
  }

  // 硬约束：每幕 beat 数不超上限（DIRECTION_STRUCTURE）。
  for (const scene of plan.scenes) {
    if (scene.beats.length > policy.limits.maxBeatsPerScene) {
      diagnostics.push({
        code: "DIRECTION_STRUCTURE",
        severity: "warning",
        message: `场景 ${scene.id}（${scene.role}）有 ${scene.beats.length} 个 beat，超过上限 ${policy.limits.maxBeatsPerScene}`,
        targetRef: scene.id,
      });
    }
  }
  if (plan.scenes.length > policy.limits.maxScenes) {
    diagnostics.push({
      code: "DIRECTION_STRUCTURE",
      severity: "warning",
      message: `共 ${plan.scenes.length} 个场景，超过上限 ${policy.limits.maxScenes}`,
    });
  }

  return diagnostics;
}
