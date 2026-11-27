import { z } from "zod";
import {
  CapabilitySnapshotSchema,
  ContentModelSchema,
  DirectionPlanSchema,
  ProblemFrameSchema,
  type CapabilitySnapshot,
  type ContentModel,
  type DirectionPlan,
  type DirectionPolicy,
  type ProblemFrame,
} from "@aniany/contracts";
import type { PipelineStage } from "@aniany/contracts";
import { direct, type DirectorInput } from "./direction-planner";

/**
 * direction 阶段：讲解顺序 + 视觉意图 + 交互意图。
 *
 * 薄 stage 包装：确定性导演的规划逻辑在 direction-planner.ts（四阶段纯函数 + evaluator）。
 * 策略由 DirectionPolicy 注入，换学科只需换 policy。
 * 只认 Capability id，不认组件名、坐标、slot、DSL。
 */

export interface DirectionInput {
  contentModel: ContentModel;
  capability: CapabilitySnapshot;
  frame: ProblemFrame;
  policy?: DirectionPolicy;
}

export interface DirectionCapabilities {
  capabilitySnapshot: CapabilitySnapshot;
  directionPolicy?: DirectionPolicy;
}

/**
 * @deprecated 旧 Direction 路径，仅用于 `stagingMode: "legacy"` 回滚与旧 run 回放；新路径用 `defineLessonScriptStage`。
 */
export function defineDirectionStage(capabilities: DirectionCapabilities): PipelineStage<DirectionInput, DirectionPlan, DirectionCapabilities> {
  const { capabilitySnapshot, directionPolicy } = capabilities;

  return {
    id: "direction",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "19",
    dependencies: [
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
    ],
    input: z.object({
      contentModel: ContentModelSchema,
      capability: CapabilitySnapshotSchema,
      frame: ProblemFrameSchema,
      policy: z.custom<DirectionPolicy>().optional(),
    }),
    output: DirectionPlanSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 能力快照与导演策略都会改变输出（公式/领域能力、拆拍规则），必须进缓存键。
    cacheExtras: () => ({ capability: capabilitySnapshot, policy: directionPolicy ?? null }),
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "direction-plan",
    artifactSchemaVersion: "direction-plan/1",
    bind: (ports) => {
      const contentModel = ports.deps["content-model"] as ContentModel;
      return {
        contentModel,
        capability: capabilitySnapshot,
        frame: contentModel.frame,
        policy: directionPolicy,
      };
    },

    async execute(_ctx, input) {
      const directorInput: DirectorInput = {
        contentModel: input.contentModel,
        capability: input.capability,
        frame: input.frame,
        policy: input.policy,
      };
      const output = direct(directorInput);
      return { status: "succeeded", output, diagnostics: output.diagnostics };
    },
  };
}
