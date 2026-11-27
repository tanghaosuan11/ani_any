import type { ContentModel, DirectionPlan, DragInteraction, MatchInteraction } from "@aniany/contracts";

/** 概念 ↔ 定义的配对题：条目来自内容模型实体，目标顺序打散避免一一对齐。 */

type ScenePlan = DirectionPlan["scenes"][number];

const MAX_PAIRS = 4;

export function sceneAssignmentInteraction(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  notes: string[],
  language = "zh"
): MatchInteraction | DragInteraction | undefined {
  const beat = scenePlan.beats.find((candidate) =>
    candidate.interactionIntents.some(
      (intent) =>
        intent.purpose === "guided-practice" && (intent.learnerAction === "choose" || intent.learnerAction === "drag")
    )
  );
  const intent = beat?.interactionIntents.find(
    (candidate) =>
      candidate.purpose === "guided-practice" && (candidate.learnerAction === "choose" || candidate.learnerAction === "drag")
  );
  if (!beat || !intent) return undefined;
  const mode = intent.learnerAction === "drag" ? "drag" : "match";

  const seenLabels = new Set<string>();
  const seenDefinitions = new Set<string>();
  const concepts = (contentModel.entities ?? []).filter((entity) => {
    if (!entity.label || !entity.description) return false;
    if (seenLabels.has(entity.label) || seenDefinitions.has(entity.description)) return false;
    seenLabels.add(entity.label);
    seenDefinitions.add(entity.description);
    return true;
  });
  if (concepts.length < 3) {
    notes.push(`${scenePlan.id}：可配对的概念不足 3 个，跳过配对题`);
    return undefined;
  }
  const selected = concepts.slice(0, MAX_PAIRS);
  const targets = selected
    .map((entity) => ({ id: `${entity.id}-definition`, label: entity.description! }))
    .reverse();
  const english = language.toLowerCase().startsWith("en");
  return {
    id: intent.id,
    kind: mode,
    items: selected.map((entity) => ({ id: entity.id, label: entity.label! })),
    targets,
    correct: Object.fromEntries(selected.map((entity) => [entity.id, `${entity.id}-definition`])),
    label: english
      ? mode === "drag"
        ? "Drag concepts to definitions"
        : "Match concepts and definitions"
      : mode === "drag"
        ? "拖动概念到定义"
        : "配对概念与定义",
    pauseBeat: beat.id,
  };
}
