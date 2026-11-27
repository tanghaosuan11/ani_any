import type { ContentModel, LessonScript, Step } from "@aniany/contracts";

/**
 * 按 Lesson Script 的 Beat 顺序排列内容步骤。
 *
 * 只用于生成需要教学顺序的物料（Flow / Scenario）；没有 Lesson Script 时保持 ContentModel 原顺序。
 * 同一 Step 的多个 Beat 只保留第一次出现。
 */
export function stepsInLessonOrder(contentModel: ContentModel, lessonScript?: LessonScript): Step[] {
  const steps = contentModel.steps ?? [];
  if (!lessonScript) return steps;
  const byId = new Map(steps.map((step) => [step.id, step]));
  const ordered: Step[] = [];
  const seen = new Set<string>();
  for (const beat of lessonScript.beats) {
    if (seen.has(beat.stepRef)) continue;
    const step = byId.get(beat.stepRef);
    if (!step) continue;
    seen.add(beat.stepRef);
    ordered.push(step);
  }
  for (const step of steps) if (!seen.has(step.id)) ordered.push(step);
  return ordered;
}
