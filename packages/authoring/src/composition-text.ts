import type { ContentModel, DirectionPlan, TextInteraction } from "@aniany/contracts";

/** 开放作答意图 → 场景自由文字；问在结论 / 最后一拍。 */

type ScenePlan = DirectionPlan["scenes"][number];

function promptOf(intent: ContentModel["frame"]["intent"], english: boolean): { label: string; placeholder: string } {
  const labels: Record<ContentModel["frame"]["intent"], [string, string]> = {
    explain: ["用自己的话解释原因", "Explain the reason in your own words"],
    why: ["用自己的话解释原因", "Explain the reason in your own words"],
    summarize: ["用自己的话概括", "Summarize in your own words"],
    compare: ["用自己的话说明区别", "Explain the differences in your own words"],
    "how-to": ["用自己的话说明步骤", "Explain the steps in your own words"],
    critique: ["用自己的话评价", "Give your own evaluation"],
    solve: ["用自己的话说明思路", "Explain your approach in your own words"],
  };
  const [zh, en] = labels[intent] ?? ["用自己的话解释", "Explain in your own words"];
  return {
    label: english ? en : zh,
    placeholder: english ? "Write your understanding…" : "写下你的理解……",
  };
}

export function sceneTextInteraction(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  notes: string[],
  language = "zh"
): TextInteraction | undefined {
  const beat = scenePlan.beats.find((candidate) =>
    candidate.interactionIntents.some(
      (intent) =>
        intent.learnerAction === "input" &&
        intent.purpose === "check-understanding" &&
        intent.requiredCapabilities.includes("interaction.text")
    )
  );
  const intent = beat?.interactionIntents.find(
    (candidate) =>
      candidate.learnerAction === "input" &&
      candidate.purpose === "check-understanding" &&
      candidate.requiredCapabilities.includes("interaction.text")
  );
  if (!beat || !intent) return undefined;
  notes.push(`${scenePlan.id}：开放作答 → text`);
  const prompt = promptOf(contentModel.frame.intent, language.toLowerCase().startsWith("en"));
  return {
    id: intent.id,
    kind: "text",
    label: prompt.label,
    placeholder: prompt.placeholder,
    multiline: true,
    minLength: 5,
    pauseBeat: beat.id,
  };
}
