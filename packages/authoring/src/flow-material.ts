import {
  ContentModelSchema,
  FlowMaterialSchema,
  FlowPlanBundleSchema,
  LessonScriptSchema,
  type ContentModel,
  type FlowChartMode,
  type FlowMaterial,
  type FlowPlanBundle,
  type LessonScript,
  type PipelineStage,
} from "@aniany/contracts";
import { z } from "zod";
import { flowKind } from "./flow-plan";

/** 主线顺序来自 Lesson Script 的 Beat / Step 顺序；nodes 数组只作为同 Step 内的稳定次序。 */
function mainPathOf(chart: NonNullable<FlowPlanBundle["chart"]>, lessonScript?: LessonScript): string[] {
  const main = chart.nodes.filter((node) => node.kind !== "wrong");
  if (!lessonScript) return main.map((node) => node.id);
  const stepOrder = new Map<string, number>();
  for (const [index, beat] of lessonScript.beats.entries()) {
    const current = stepOrder.get(beat.stepRef);
    if (current === undefined || index < current) stepOrder.set(beat.stepRef, index);
  }
  return main
    .map((node, index) => ({ node, index, order: stepOrder.get(node.stepRef) }))
    .sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || a.index - b.index)
    .map(({ node }) => node.id);
}

/**
 * 旧 FlowPlanBundle/1 → FlowMaterial/2 的只读转换。
 *
 * 节点顺序不再承载语义：主线由 Lesson Script 顺序表达；wrong 节点不进入主线。
 */
export function flowMaterialFromPlan(plan: FlowPlanBundle, mode: FlowChartMode, lessonScript?: LessonScript): FlowMaterial {
  const chart = plan.chart;
  return {
    schemaVersion: "flow-plan/2",
    id: plan.id,
    ...(chart
      ? {
          chart: {
            mode,
            nodes: chart.nodes.map((node) => ({ ...node })),
            edges: chart.edges.map((edge) => ({ ...edge })),
            mainPath: mainPathOf(chart, lessonScript),
          },
        }
      : {}),
    ...(plan.diagnostics ? { diagnostics: plan.diagnostics } : {}),
  };
}

/** 只在 Step 恰好一个 Beat 时补 beatRef；多 Beat 由 Staging 决定落点。 */
export function attachFlowBeatRefs(material: FlowMaterial, lessonScript: LessonScript): FlowMaterial {
  if (!material.chart) return material;
  const beatsByStep = new Map<string, string[]>();
  for (const beat of lessonScript.beats) {
    const beats = beatsByStep.get(beat.stepRef) ?? [];
    beats.push(beat.id);
    beatsByStep.set(beat.stepRef, beats);
  }
  return {
    ...material,
    chart: {
      ...material.chart,
      nodes: material.chart.nodes.map((node) => {
        if (node.beatRef) return node;
        const beats = beatsByStep.get(node.stepRef) ?? [];
        return beats.length === 1 ? { ...node, beatRef: beats[0] } : node;
      }),
    },
  };
}

export interface FlowMaterialInput {
  flowPlan: FlowPlanBundle;
  lessonScript: LessonScript;
  contentModel: ContentModel;
}

/** 纯适配 Stage：旧 flow-plan 产物 + Lesson Script → FlowMaterial/2。 */
export function defineFlowMaterialStage(): PipelineStage<FlowMaterialInput, FlowMaterial, Record<string, never>> {
  return {
    id: "flow-material",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "flow-plan", artifactKind: "flow-plan", schemaVersion: "flow-plan/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
    ],
    input: z.object({ flowPlan: FlowPlanBundleSchema, lessonScript: LessonScriptSchema, contentModel: ContentModelSchema }),
    output: FlowMaterialSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "flow-material",
    artifactSchemaVersion: "flow-plan/2",
    bind: (ports) => ({
      flowPlan: ports.deps["flow-plan"] as FlowPlanBundle,
      lessonScript: ports.deps["lesson-script"] as LessonScript,
      contentModel: ports.deps["content-model"] as ContentModel,
    }),

    async execute(_ctx, input) {
      const mode = flowKind(input.contentModel) ?? "solve";
      const material = attachFlowBeatRefs(flowMaterialFromPlan(input.flowPlan, mode, input.lessonScript), input.lessonScript);
      return { status: "succeeded", output: material, diagnostics: material.diagnostics ?? [] };
    },
  };
}
