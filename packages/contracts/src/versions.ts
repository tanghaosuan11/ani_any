/**
 * 合同版本常量（集中管理，避免魔法字符串散落各处）。
 *
 * 说明：schemaVersion 是「数据合同」版本，与 stage 的 contractVersion / implementationVersion
 * （四版本模型）是不同维度的版本，不要混用。
 */

/** 各阶段的数据合同版本（出现在 Artifact 的 schemaVersion 字段）。 */
export const SCHEMA_VERSIONS = {
  sourceReading: "source-reading/1",
  capabilitySnapshot: "capability-snapshot/1",
  contentModel: "content-model/1",
  directionPlan: "direction-plan/1",
  sceneRepresentation: "scene-representation/2",
  sceneDocument: "2.0",
  compiledArtifact: "compiled-artifact/3",
} as const;

export const STAGE_IDS = {
  source: "source",
  knowledge: "knowledge",
  contentModel: "content-model",
  direction: "direction",
  composition: "composition",
  compile: "compile",
  verification: "verification",
  coverage: "coverage",
  renderQa: "render-qa",
} as const;

/** 阶段 ID 类型：既接受内置 ID，也接受扩展阶段（DomainPack 等）的自定义 ID。 */
export type StageId = (typeof STAGE_IDS)[keyof typeof STAGE_IDS] | (string & {});

export const ERROR_CODE_PREFIXES = {
  input: "INPUT",
  contract: "CONTRACT",
  modelTransient: "MODEL_TRANSIENT",
  modelContract: "MODEL_CONTRACT",
  semantic: "SEMANTIC",
  direction: "DIRECTION",
  composition: "COMPOSITION",
  coverage: "COVERAGE",
  compile: "COMPILE",
  renderTransient: "RENDER_TRANSIENT",
  renderAssert: "RENDER_ASSERT",
  cancelled: "CANCELLED",
  internal: "INTERNAL",
} as const;
