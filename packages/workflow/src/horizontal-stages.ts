import { z } from "zod";
import {
  ContentModelSchema,
  CoverageReportSchema,
  DirectionPlanSchema,
  KnowledgePackSchema,
  LessonScriptSchema,
  SceneRepresentationSchema,
  VerificationReportSchema,
  type ContentModel,
  type CoverageReport,
  type DirectionPlan,
  type KnowledgePack,
  type LessonScript,
  type SceneRepresentation,
  type VerificationReport,
} from "@aniany/contracts";
import { evaluateCoverage, evaluateLessonCoverage, verify, verifyLessonScript } from "@aniany/horizontal";
import type { PipelineStage } from "@aniany/contracts";

/**
 * 横向能力阶段：coverage / verification 作为只报告的纯阶段接入 DAG。
 *
 * - 只读上游产物、产出报告，不改动被检查的产物；
 * - 没有任何阶段依赖它们，所以不影响编译结果，也不会因报告不通过而阻断；
 * - 是否因报告拒绝发布由发布方（如播放器生成）按设置决定。
 */

type NoCapabilities = Record<string, never>;

export function defineCoverageStage(): PipelineStage<
  { directionPlan: DirectionPlan; representation: SceneRepresentation; contentModel: ContentModel },
  CoverageReport,
  NoCapabilities
> {
  return {
    id: "coverage",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "direction", artifactKind: "direction-plan", schemaVersion: "direction-plan/1" },
      { stageId: "composition", artifactKind: "scene-representation", schemaVersion: "scene-representation/2" },
    ],
    input: z.object({ directionPlan: DirectionPlanSchema, representation: SceneRepresentationSchema, contentModel: ContentModelSchema }),
    output: CoverageReportSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "coverage-report",
    artifactSchemaVersion: "coverage/1",
    bind: (ports) => ({
      directionPlan: ports.deps["direction"] as DirectionPlan,
      representation: ports.deps["composition"] as SceneRepresentation,
      contentModel: ports.deps["content-model"] as ContentModel,
    }),
    async execute(_ctx, input) {
      const report = evaluateCoverage(input.directionPlan, input.representation, input.contentModel);
      return { status: "succeeded", output: report, diagnostics: report.diagnostics };
    },
  };
}

export function defineVerificationStage(): PipelineStage<
  { knowledge: KnowledgePack; contentModel: ContentModel; directionPlan: DirectionPlan },
  VerificationReport,
  NoCapabilities
> {
  return {
    id: "verification",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "2",
    dependencies: [
      { stageId: "knowledge", artifactKind: "knowledge-pack", schemaVersion: "knowledge-pack/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "direction", artifactKind: "direction-plan", schemaVersion: "direction-plan/1" },
    ],
    input: z.object({ knowledge: KnowledgePackSchema, contentModel: ContentModelSchema, directionPlan: DirectionPlanSchema }),
    output: VerificationReportSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "verification-report",
    artifactSchemaVersion: "verification/2",
    bind: (ports) => ({
      knowledge: ports.deps["knowledge"] as KnowledgePack,
      contentModel: ports.deps["content-model"] as ContentModel,
      directionPlan: ports.deps["direction"] as DirectionPlan,
    }),
    async execute(_ctx, input) {
      const report = verify(input.knowledge, input.contentModel, input.directionPlan);
      return { status: "succeeded", output: report, diagnostics: report.diagnostics };
    },
  };
}

export function defineLessonCoverageStage(): PipelineStage<
  { lessonScript: LessonScript; representation: SceneRepresentation; contentModel: ContentModel },
  CoverageReport,
  NoCapabilities
> {
  return {
    id: "coverage",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1" },
      { stageId: "staging", artifactKind: "scene-representation", schemaVersion: "scene-representation/2" },
    ],
    input: z.object({ lessonScript: LessonScriptSchema, representation: SceneRepresentationSchema, contentModel: ContentModelSchema }),
    output: CoverageReportSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "coverage-report",
    artifactSchemaVersion: "coverage/1",
    bind: (ports) => ({
      lessonScript: ports.deps["lesson-script"] as LessonScript,
      representation: ports.deps["staging"] as SceneRepresentation,
      contentModel: ports.deps["content-model"] as ContentModel,
    }),
    async execute(_ctx, input) {
      const report = evaluateLessonCoverage(input.lessonScript, input.representation, input.contentModel);
      return { status: "succeeded", output: report, diagnostics: report.diagnostics };
    },
  };
}

export function defineLessonVerificationStage(): PipelineStage<
  { knowledge: KnowledgePack; contentModel: ContentModel; lessonScript: LessonScript },
  VerificationReport,
  NoCapabilities
> {
  return {
    id: "verification",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "knowledge", artifactKind: "knowledge-pack", schemaVersion: "knowledge-pack/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1" },
    ],
    input: z.object({ knowledge: KnowledgePackSchema, contentModel: ContentModelSchema, lessonScript: LessonScriptSchema }),
    output: VerificationReportSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "verification-report",
    artifactSchemaVersion: "verification/2",
    bind: (ports) => ({
      knowledge: ports.deps["knowledge"] as KnowledgePack,
      contentModel: ports.deps["content-model"] as ContentModel,
      lessonScript: ports.deps["lesson-script"] as LessonScript,
    }),
    async execute(_ctx, input) {
      const report = verifyLessonScript(input.knowledge, input.contentModel, input.lessonScript);
      return { status: "succeeded", output: report, diagnostics: report.diagnostics };
    },
  };
}
