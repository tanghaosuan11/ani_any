import {
  FigureMaterialBundleSchema,
  FigurePlanBundleSchema,
  type FigureMaterialBundle,
  type FigurePlanBundle,
  type PipelineStage,
} from "@aniany/contracts";
import { z } from "zod";

/** 旧 FigurePlanBundle/1 → FigureMaterial/2：只保留领域结构，移除布局、样式与展示性交互。 */
export function figureMaterialFromBundle(bundle: FigurePlanBundle): FigureMaterialBundle {
  return {
    schemaVersion: "figure-plan-bundle/2",
    id: bundle.id,
    domain: bundle.domain,
    plans: bundle.plans.map((entry) => ({
      ...(entry.beatId ? { beatRef: entry.beatId } : {}),
      domain: entry.domain ?? bundle.domain,
      plan: {
        entities: entry.plan.entities.map(({ style: _style, ...entity }) => entity),
        relations: entry.plan.relations.map(({ style: _style, ...relation }) => relation),
        ...(entry.plan.annotations
          ? { annotations: entry.plan.annotations.map(({ placement: _placement, ...annotation }) => annotation) }
          : {}),
        ...(entry.plan.data ? { data: entry.plan.data } : {}),
      },
    })),
    ...(bundle.diagnostics ? { diagnostics: bundle.diagnostics } : {}),
  };
}

export interface FigureMaterialInput {
  figurePlan: FigurePlanBundle;
}

/** 纯适配 Stage：旧 figure-plan 产物 → FigureMaterial/2。 */
export function defineFigureMaterialStage(): PipelineStage<FigureMaterialInput, FigureMaterialBundle, Record<string, never>> {
  return {
    id: "figure-material",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [{ stageId: "figure-plan", artifactKind: "figure-plan-bundle", schemaVersion: "figure-plan-bundle/1" }],
    input: z.object({ figurePlan: FigurePlanBundleSchema }),
    output: FigureMaterialBundleSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "figure-material",
    artifactSchemaVersion: "figure-plan-bundle/2",
    bind: (ports) => ({ figurePlan: ports.deps["figure-plan"] as FigurePlanBundle }),

    async execute(_ctx, input) {
      return {
        status: "succeeded",
        output: figureMaterialFromBundle(input.figurePlan),
        diagnostics: input.figurePlan.diagnostics ?? [],
      };
    },
  };
}
