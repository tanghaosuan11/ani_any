import type { ChoiceInteraction, ContentModel, DirectionPlan } from "@aniany/contracts";

/** composition 的选择题绑定：选项来自讲解材料的 option 块，正确项来自答案/正确标注。 */

type ScenePlan = DirectionPlan["scenes"][number];

export function sceneChoiceInteraction(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  boardNodeId: string,
  notes: string[]
): ChoiceInteraction | undefined {
  const beat = scenePlan.beats.find((candidate) =>
    candidate.interactionIntents.some((intent) => intent.purpose === "check-understanding" && intent.learnerAction === "choose")
  );
  const intent = beat?.interactionIntents.find((candidate) => candidate.purpose === "check-understanding" && candidate.learnerAction === "choose");
  if (!beat || !intent) return undefined;

  const options = (contentModel.material ?? []).filter((block) => block.kind === "option" && block.label);
  if (options.length < 2) {
    notes.push(`${scenePlan.id}：选择题不足两个选项，跳过作答交互`);
    return undefined;
  }
  const optionIds = new Set(options.map((option) => option.id));
  const correct = new Set<string>();
  for (const sceneBeat of scenePlan.beats) {
    for (const annotation of sceneBeat.visual.annotations ?? []) {
      if (annotation.meaning !== "answer" && annotation.meaning !== "correct") continue;
      if (optionIds.has(annotation.anchor.spanId)) correct.add(annotation.anchor.spanId);
    }
  }
  if (correct.size === 0) {
    notes.push(`${scenePlan.id}：选择题没有正确选项标注，跳过作答交互`);
    return undefined;
  }
  return {
    id: intent.id,
    kind: "choice",
    options: options.map((option) => ({ id: option.id, nodeId: boardNodeId, part: option.id })),
    correct: [...correct],
    multiple: correct.size > 1,
    pauseBeat: beat.id,
  };
}
