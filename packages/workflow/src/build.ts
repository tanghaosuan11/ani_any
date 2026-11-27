import type { ArtifactRef, CompiledArtifact, CompileSettings } from "@aniany/contracts";
import { defineCompositionStage, type CompositionCapabilities } from "@aniany/authoring/composition";
import { defineStagingStage, type StagingCapabilities } from "@aniany/authoring/staging";
import { contentHash, defineStage, type ArtifactStore, type BuildInputSnapshot, type PlayableRecord, type WorkflowDefinition } from "@aniany/pipeline";
import { defineCompileStage } from "./compile-stage";
import { defineCoverageStage, defineLessonCoverageStage } from "./horizontal-stages";

export interface BuildWorkflowOptions {
  composition: CompositionCapabilities;
  compile: CompileSettings;
}

/** @deprecated 旧 Build 路径，仅用于 legacy 回滚与旧发布记录；新路径用 `createStagingBuildWorkflow`。 */
export function createBuildWorkflow(options: BuildWorkflowOptions): WorkflowDefinition {
  return {
    id: "build",
    version: "1",
    stages: [
      defineStage(defineCompositionStage(options.composition)),
      defineStage(defineCompileStage({ settings: options.compile })),
      defineStage(defineCoverageStage()),
    ],
  };
}

export interface StagingBuildWorkflowOptions {
  staging: StagingCapabilities;
  compile: CompileSettings;
}

/** 新路径 Build：staging → compile → coverage；Lesson Script 与物料由 seedOutputs 注入。 */
export function createStagingBuildWorkflow(options: StagingBuildWorkflowOptions): WorkflowDefinition {
  return {
    id: "build-scene-staging",
    version: "1",
    stages: [
      defineStage(defineStagingStage(options.staging)),
      defineStage(defineCompileStage({ settings: options.compile, representationStageId: "staging" })),
      defineStage(defineLessonCoverageStage()),
    ],
  };
}

export interface CreateBuildInputSnapshotInput {
  store: ArtifactStore;
  runId: string;
  contentModel: ArtifactRef;
  /** 旧路径：direction-plan/1。 */
  direction?: ArtifactRef;
  /** 新路径：lesson-script/1。 */
  lessonScript?: ArtifactRef;
  materials?: BuildInputSnapshot["materials"];
  stagingMode?: "scene-staging";
  enhancements?: BuildInputSnapshot["enhancements"];
  environment: BuildInputSnapshot["environment"];
  versions: BuildInputSnapshot["versions"];
}

async function assertFromRun(store: ArtifactStore, runId: string, stageId: string, ref: ArtifactRef): Promise<void> {
  const envelope = await store.read(ref);
  if (envelope.producer.runId !== runId) {
    throw new Error(`Build 输入 ${stageId} 来自运行 ${envelope.producer.runId}，不是 ${runId}`);
  }
  if (envelope.producer.stageId !== stageId) {
    throw new Error(`Build 输入 ${stageId} 由阶段 ${envelope.producer.stageId} 产出`);
  }
  if (ref.kind !== envelope.kind || ref.schemaVersion !== envelope.schemaVersion) {
    throw new Error(`Build 输入 ${stageId} 的 ref 合同与产物不一致`);
  }
}

/** 冻结一次 Build 的输入；refs 必须来自同一个 Run，且阶段匹配。 */
export async function createBuildInputSnapshot(input: CreateBuildInputSnapshotInput): Promise<BuildInputSnapshot> {
  await assertFromRun(input.store, input.runId, "content-model", input.contentModel);
  if (input.stagingMode === "scene-staging") {
    if (!input.lessonScript) throw new Error("新路径 Build 输入缺少 lesson-script");
    await assertFromRun(input.store, input.runId, "lesson-script", input.lessonScript);
    const materials = input.materials ?? {};
    if (materials.flowMaterial) await assertFromRun(input.store, input.runId, "flow-material", materials.flowMaterial);
    if (materials.scenarioMaterial) await assertFromRun(input.store, input.runId, "scenario-material", materials.scenarioMaterial);
    if (materials.figureMaterial) await assertFromRun(input.store, input.runId, "figure-material", materials.figureMaterial);
    const body = {
      runId: input.runId,
      contentModel: input.contentModel,
      lessonScript: input.lessonScript,
      stagingMode: input.stagingMode,
      ...(Object.keys(materials).length > 0 ? { materials } : {}),
      environment: input.environment,
      versions: input.versions,
    };
    return {
      buildId: `build-${contentHash(body).slice(0, 12)}`,
      ...body,
    };
  }
  if (!input.direction) throw new Error("旧路径 Build 输入缺少 direction");
  await assertFromRun(input.store, input.runId, "direction", input.direction);
  const enhancements = input.enhancements ?? {};
  if (enhancements.figurePlan) await assertFromRun(input.store, input.runId, "figure-plan", enhancements.figurePlan);
  if (enhancements.scenario) await assertFromRun(input.store, input.runId, "scenario", enhancements.scenario);
  if (enhancements.flowPlan) await assertFromRun(input.store, input.runId, "flow-plan", enhancements.flowPlan);

  const body = {
    runId: input.runId,
    contentModel: input.contentModel,
    direction: input.direction,
    enhancements,
    environment: input.environment,
    versions: input.versions,
  };
  return {
    buildId: `build-${contentHash(body).slice(0, 12)}`,
    ...body,
  };
}

export interface CreatePlayableRecordInput {
  buildId: string;
  runId: string;
  artifact: CompiledArtifact;
  artifactRef: ArtifactRef;
  createdAt?: string;
}

/** 从编译产物生成发布记录；artifactRef 必须是同一合同版本的编译产物。 */
export function createPlayableRecord(input: CreatePlayableRecordInput): PlayableRecord {
  if (input.artifactRef.kind !== "compiled-artifact") {
    throw new Error(`Playable artifactRef 类型 ${input.artifactRef.kind} 不是编译产物`);
  }
  if (input.artifactRef.schemaVersion !== input.artifact.schemaVersion) {
    throw new Error("Playable artifactRef 与产物合同版本不一致");
  }
  return {
    playableId: input.artifact.artifactId,
    buildId: input.buildId,
    runId: input.runId,
    artifactRef: input.artifactRef,
    contentHash: input.artifact.artifactHash,
    schemaVersion: input.artifact.schemaVersion,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}
