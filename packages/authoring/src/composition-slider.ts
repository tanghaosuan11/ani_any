import type { ContentModel, DirectionPlan, SliderInteraction } from "@aniany/contracts";

/** 参数化坐标事实 → 场景滑块：节点 id 用 composition 的 `n-<beatId>` 约定。 */

type ScenePlan = DirectionPlan["scenes"][number];

export function sceneSliderInteraction(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  nodeIds: ReadonlySet<string>,
  notes: string[]
): SliderInteraction | undefined {
  const beat = scenePlan.beats.find((candidate) =>
    candidate.interactionIntents.some((intent) => intent.purpose === "explore" && intent.learnerAction === "drag")
  );
  const intent = beat?.interactionIntents.find((candidate) => candidate.purpose === "explore" && candidate.learnerAction === "drag");
  if (!beat || !intent) return undefined;

  const plot = contentModel.plots?.find((fact) => fact.stepRef === beat.contentStepRef);
  if (!plot || plot.kind !== "cartesian" || !plot.parameter || !plot.frames || plot.frames.length < 2) {
    notes.push(`${scenePlan.id}：滑块意图缺少参数化坐标事实，跳过`);
    return undefined;
  }
  const nodeId = `n-${beat.id}`;
  if (!nodeIds.has(nodeId)) {
    notes.push(`${scenePlan.id}：滑块目标节点 ${nodeId} 未生成，跳过`);
    return undefined;
  }

  const { parameter, frames, ...base } = plot;
  const initialValue = parameter.value ?? frames[0]!.value;
  const initialFrame = frames.find((frame) => frame.value === initialValue) ?? frames[0]!;
  const baseProps: Record<string, unknown> = { ...base, curves: initialFrame.curves };
  return {
    id: intent.id,
    kind: "slider",
    parameter: parameter.name,
    min: parameter.min,
    max: parameter.max,
    ...(parameter.step !== undefined ? { step: parameter.step } : {}),
    value: initialValue,
    nodeId,
    frames: frames.map((frame) => ({
      value: frame.value,
      props: { ...baseProps, curves: frame.curves },
    })),
  };
}
