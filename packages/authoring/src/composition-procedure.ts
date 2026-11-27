import type { ComponentSnapshot, ContentModel, DirectionPlan, FlowNode, FlowPlanBundle, Step } from "@aniany/contracts";
import { PROCEDURE_STEP_CAPABILITY, type DocumentNode } from "./composition-content";

/**
 * 流程课分层组装：只在“操作流程 + 有整题流程图”时生效，不改 direction / flow-plan 合同。
 * 步骤卡承担当前步骤，完整流程图由 composition 放到侧栏。
 */

type ScenePlan = DirectionPlan["scenes"][number];

export function procedureStepComponent(components: ComponentSnapshot): string | undefined {
  return components.components.find((component) => component.implements.includes(PROCEDURE_STEP_CAPABILITY))?.type;
}

/** 该步骤是否已有专用画面（公式 / 坐标 / 几何），有则保持原路径。 */
function specializedStep(stepId: string, contentModel: ContentModel): boolean {
  const step = contentModel.steps?.find((item) => item.id === stepId);
  return Boolean(
    step?.formula ||
      contentModel.plots?.some((plot) => plot.stepRef === stepId) ||
      contentModel.geometry?.some((geometry) => geometry.stepRef === stepId)
  );
}

/**
 * 哪些幕走“步骤卡 + 流程图侧栏”。
 *
 * 条件保守：操作流程、有流程图、组件存在、幕内没有参考 / 材料 / 专用画面 / 需要宿主的交互。
 * 任何一条不满足都保持现有行为。
 */
export function procedureSceneIds(
  directionPlan: DirectionPlan,
  contentModel: ContentModel,
  flowPlan: FlowPlanBundle | undefined,
  components: ComponentSnapshot
): Set<string> {
  if (contentModel.kind !== "procedural" || contentModel.layout === "timeline" || !flowPlan?.chart || !procedureStepComponent(components)) return new Set();
  const chart = flowPlan.chart;
  const needsHost = (intent: ScenePlan["beats"][number]["interactionIntents"][number]): boolean =>
    intent.requiredCapabilities.includes("interaction.choice") || intent.requiredCapabilities.includes("interaction.slider");
  const ids = directionPlan.scenes
    .filter((scene) => {
      if (scene.beats.some((beat) => beat.visual.reference || beat.visual.focus === "material")) return false;
      if (scene.beats.some((beat) => beat.interactionIntents.some(needsHost))) return false;
      if (scene.beats.some((beat) => specializedStep(beat.contentStepRef, contentModel))) return false;
      return scene.beats.some((beat) => chart.nodes.some((node) => node.stepRef === beat.contentStepRef));
    })
    .map((scene) => scene.id);
  return new Set(ids);
}

function titleOf(node: FlowNode, step: Step | undefined): string {
  return node.text.trim() || step?.title?.trim() || step?.description?.trim() || "";
}

function fallbackTitle(step: Step): string {
  const description = step.description?.trim();
  return step.title?.trim() || description?.split(/[：:。；;]/)[0]?.trim() || step.id;
}

function fallbackDetail(step: Step): string | undefined {
  const description = step.description?.trim();
  if (!description) return undefined;
  const title = fallbackTitle(step);
  const rest = description.startsWith(title) ? description.slice(title.length).replace(/^[：:，,\s]+/, "") : description;
  const terms = rest
    .split(/[；;。]/)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0)
    .map((clause) => clause.split(/(?:使|让|改变|指定|失去|摸|相当于|并|把|将)/)[0]?.trim() ?? clause)
    .filter((term) => term.length > 0);
  const unique = [...new Set(terms)];
  if (unique.length === 0) return undefined;
  return unique.length > 5 ? `${unique.slice(0, 5).join(" / ")} 等` : unique.join(" / ");
}

/** 每个 beat 的步骤卡；没有对应流程节点或已有专用画面的 beat 不生成，由调用方回退。 */
export function procedureStepNodes(
  scenePlan: ScenePlan,
  contentModel: ContentModel,
  flowPlan: FlowPlanBundle | undefined,
  componentType: string | undefined
): Map<string, DocumentNode> {
  const nodes = new Map<string, DocumentNode>();
  if (!componentType || !flowPlan?.chart) return nodes;
  const main = flowPlan.chart.nodes.filter((node) => node.kind !== "wrong");
  const byStep = new Map<string, (typeof main)[number]>();
  for (const node of main) if (!byStep.has(node.stepRef)) byStep.set(node.stepRef, node);
  const stepIds = [...new Set(scenePlan.beats.map((beat) => beat.contentStepRef))].filter((stepId) => {
    const step = contentModel.steps?.find((item) => item.id === stepId);
    if (!step || step.kind === "knowledge" || specializedStep(stepId, contentModel)) return false;
    return byStep.has(stepId) || step.kind !== "conclusion";
  });

  for (const beat of scenePlan.beats) {
    if (beat.visual.reference || beat.visual.focus === "material") continue;
    if (specializedStep(beat.contentStepRef, contentModel)) continue;
    const step = contentModel.steps?.find((item) => item.id === beat.contentStepRef);
    if (!step || step.kind === "knowledge") continue;
    const node = byStep.get(beat.contentStepRef);
    if (!node && step.kind === "conclusion") continue;
    const title = node ? titleOf(node, step) || beat.contentStepRef : fallbackTitle(step);
    const detail = node ? node.detail?.trim() || step.description?.trim() : fallbackDetail(step);
    const narration = beat.narration?.text?.trim();
    const index = stepIds.indexOf(step.id) + 1;
    nodes.set(beat.id, {
      id: `n-${beat.id}`,
      beatId: beat.id,
      componentType,
      props: {
        title,
        ...(detail && detail !== title && (node ? detail !== narration : true) ? { detail } : {}),
        kind: node?.kind ?? "step",
        mode: contentModel.kind === "procedural" ? "procedure" : "solve",
        ...(index > 0 ? { index, total: stepIds.length } : {}),
      },
    });
  }
  return nodes;
}
