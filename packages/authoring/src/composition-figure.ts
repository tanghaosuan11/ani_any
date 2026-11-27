import type { ContentModel, FigureMaterialEntry, LessonBeat } from "@aniany/contracts";

/**
 * 图元 spotlight：旁白 / 步骤描述里点名哪个元件，就突出它的符号、名称和相关标注。
 * 只按实体 label 做确定性匹配；匹配不到不突出，避免整个图无故变暗。
 */
export function figureSpotlightForBeats(
  plan: FigureMaterialEntry["plan"],
  beats: readonly LessonBeat[],
  contentModel: ContentModel,
  nodeId: string,
  aliases: Readonly<Record<string, string[]>> = {}
): Map<string, string[]> {
  const stepById = new Map((contentModel.steps ?? []).map((step) => [step.id, step]));
  const entities = plan.entities ?? [];
  const annotations = plan.annotations ?? [];
  const result = new Map<string, string[]>();
  for (const beat of beats) {
    const step = stepById.get(beat.stepRef);
    const text = [beat.narration.text, step?.title ?? "", step?.description ?? ""].join("\n");
    const lit = new Set<string>();
    for (const entity of entities) {
      const words = [entity.label, ...(entity.role ? (aliases[entity.role] ?? []) : [])].filter(
        (word): word is string => typeof word === "string" && word.length >= 2
      );
      if (!words.some((word) => text.includes(word))) continue;
      lit.add(`${nodeId}#${entity.id}`);
      // 电路图用 label-<entity>，力学图用 <entity>-label；两种约定都带上，不存在的 id 不会生效。
      lit.add(`${nodeId}#label-${entity.id}`);
      lit.add(`${nodeId}#${entity.id}-label`);
      for (const annotation of annotations) {
        if (annotation.target?.entity === entity.id) lit.add(`${nodeId}#${annotation.id}`);
      }
    }
    if (lit.size > 0) result.set(beat.id, [...lit]);
  }
  return result;
}
