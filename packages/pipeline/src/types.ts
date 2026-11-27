import type {
  ArtifactEnvelope,
  ArtifactRef,
  Schema,
  StageBind,
  StageContext,
  StageDependency,
  StageFailure,
  StageOutcome,
  PipelineStage,
  StageInputPorts,
} from "@aniany/contracts";
import type { UsageMeter } from "./usage";

export type { PipelineStage, StageBind, StageInputPorts } from "@aniany/contracts";

/**
 * 类型擦除后的阶段节点，供执行器以同质数组处理；作者通过 defineStage 保留类型安全。
 */
export interface StageNode {
  id: string;
  kind: "pure" | "model" | "side-effect";
  contractVersion: string;
  implementationVersion: string;
  dependencies: StageDependency[];
  cache: { mode: "content" | "seeded" | "never"; keyParts: string[] };
  failure: { retryableCodes: string[]; maxAttempts: number; repair?: "none" | "bounded" };
  capabilities: unknown;
  input: Schema<unknown>;
  output: Schema<unknown>;
  artifactKind: string;
  artifactSchemaVersion: string;
  bind: StageBind<unknown>;
  cacheExtras?: () => Record<string, unknown>;
  execute(ctx: StageContext<unknown>, input: unknown): Promise<StageOutcome<unknown>>;
}

/* ---- 存储 ---- */

/** Artifact 写读接口（应用层必须走 ArtifactReader，不能按 storageKey 直读）。 */
export interface ArtifactStore {
  put(envelope: ArtifactEnvelope<unknown>): Promise<ArtifactRef>;
  read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>>;
  /** 可选：GC 用；删除失败按不存在处理。 */
  remove?(ref: ArtifactRef): Promise<void>;
}

/** 缓存条目：某个缓存键对应的已产出 Artifact 与来源 stage run。 */
export interface CacheEntry {
  ref: ArtifactRef;
  stageRunId: string;
}

/** 跨 run 的缓存索引（确定性半区强缓存）。 */
export interface CacheStore {
  get(key: string): Promise<CacheEntry | undefined>;
  set(key: string, entry: CacheEntry): Promise<void>;
}

/* ---- 运行状态 ---- */

export type StageRunStatus = "pending" | "running" | "succeeded" | "failed" | "skipped";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
}

export interface RunBudget {
  /** 整个 run 最多消耗的 token（输入 + 输出 + 推理）。 */
  maxTokens?: number;
  /** 单个阶段最多消耗的 token。 */
  maxStageTokens?: Record<string, number>;
}

export interface StageRunRecord {
  stageId: string;
  stageRunId: string;
  status: StageRunStatus;
  /** 本阶段运行时使用的合同版本（用于 resume 校验）。 */
  contractVersion: string;
  /** 产出该产物的实现版本（resume 时不一致则重跑；旧记录可能缺省）。 */
  implementationVersion?: string;
  inputRefs: ArtifactRef[];
  outputRef?: ArtifactRef;
  cacheKey?: string;
  /** skipped 时保留原 stage run 的 id（不覆盖原记录）。 */
  skippedSourceStageRunId?: string;
  skipReason?: "cache" | "upstream-failure" | "resume" | "seed";
  attempts: number;
  repairs: number;
  failure?: StageFailure;
  /** 本阶段模型调用累计用量。 */
  usage?: TokenUsage;
  startedAt: string;
  completedAt?: string;
}

/** 一次 Build 的固定输入；Build 只读它，不读运行中的 Run Manifest。 */
export interface BuildInputSnapshot {
  buildId: string;
  runId: string;
  contentModel: ArtifactRef;
  /** 旧路径的 Direction 输入；新路径为 undefined。 */
  direction?: ArtifactRef;
  /** 新路径的 Lesson Script 输入；旧路径为 undefined。 */
  lessonScript?: ArtifactRef;
  /** 新路径的物料产物；缺省表示没有对应物料。 */
  materials?: {
    flowMaterial?: ArtifactRef;
    scenarioMaterial?: ArtifactRef;
    figureMaterial?: ArtifactRef;
  };
  stagingMode?: "scene-staging";
  enhancements?: {
    figurePlan?: ArtifactRef;
    scenario?: ArtifactRef;
    flowPlan?: ArtifactRef;
  };
  environment: {
    componentSnapshotId: string;
    componentFingerprint: string;
    domainPackId: string;
    domainPackVersion: string;
    capabilitySnapshotId?: string;
    /** compile settings 内容/版本指纹。 */
    compileSettingsId?: string;
  };
  versions: {
    workflow: string;
    contract: string;
    implementation: string;
    componentSnapshot: string;
    domainPack: string;
  };
}

/** 一份不可变可播放产物的发布记录。 */
export interface PlayableRecord {
  playableId: string;
  buildId: string;
  runId: string;
  artifactRef: ArtifactRef;
  contentHash: string;
  schemaVersion: string;
  createdAt: string;
  publishedAt?: string;
}

export type RunStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface PipelineRunManifest {
  runId: string;
  workflowId: string;
  workflowVersion: string;
  status: RunStatus;
  seedHash: string;
  stageRuns: StageRunRecord[];
  createdAt: string;
  updatedAt: string;
  outputs: Record<string, ArtifactRef>;
  /** 整个 run 的模型用量；没有模型调用时缺省。 */
  usage?: TokenUsage;
  /** run 级失败（如预算耗尽），区别于某个阶段失败。 */
  failure?: StageFailure;
}

export interface RunStore {
  save(manifest: PipelineRunManifest): Promise<void>;
  load(runId: string): Promise<PipelineRunManifest | undefined>;
  /** 可选：按 run 列出每次阶段执行，保留历史。 */
  listStageRuns?(runId: string): Promise<StageRunRecord[]>;
}

/** Build 输入快照存储；快照不可变，按 buildId 读取。 */
export interface BuildSnapshotStore {
  save(snapshot: BuildInputSnapshot): Promise<void>;
  get(buildId: string): Promise<BuildInputSnapshot | undefined>;
  remove?(buildId: string): Promise<void>;
}

/** Playable 发布记录存储；按 playableId 读取。 */
export interface PlayableStore {
  save(record: PlayableRecord): Promise<void>;
  get(playableId: string): Promise<PlayableRecord | undefined>;
  remove?(playableId: string): Promise<void>;
}

/** 某次 Run 当前发布的 Playable；历史按发布时间保留。 */
export interface PublicationRecord {
  runId: string;
  playableId: string;
  buildId: string;
  publishedAt: string;
}

export interface PublicationStore {
  publish(record: PublicationRecord): Promise<void>;
  current(runId: string): Promise<PublicationRecord | undefined>;
  history(runId: string): Promise<PublicationRecord[]>;
  /** 可选：删除某个 playable 的发布历史；当前版本不应被删除。 */
  remove?(runId: string, playableId: string): Promise<void>;
}

/* ---- 运行选项与结果 ---- */

export interface RunOptions {
  runId?: string;
  seed: unknown;
  settings?: Record<string, unknown>;
  /** 模型 token 预算；在阶段结束后检查，超限停止后续阶段。 */
  budget?: RunBudget;
  /** 跨多趟运行共享的用量表；缺省每次运行新建。 */
  usage?: UsageMeter;
  /** 运行中状态写什么；先播后补第二趟用 completed，避免状态回退。 */
  runningStatus?: RunStatus;
  /** 先播后补第二趟不写初始 running，避免覆盖已完成投影。 */
  skipInitialPersist?: boolean;
  /** 阶段失败时 run 写什么状态；先播后补第二趟用 completed，保留首个可播版本。 */
  failureStatus?: RunStatus;
  /**
   * 预置的上游产物（按 stageId 键控）。Build 用它注入固定的 ContentModel / Direction /
   * Enhancement refs，不重新执行这些阶段。
   */
  seedOutputs?: Record<string, ArtifactRef>;
  rerunStageIds?: string[];
  rerunFrom?: string;
  resumeRunId?: string;
  /**
   * 恢复时允许 model 阶段复用上次产物（视为录音）：即使其实现版本已变化（如 prompt 升级），
   * 或上游确定性阶段按新代码现算后输入不同，仍照样复用（被 rerunStageIds / rerunFrom 点名的除外）。
   * 用于「只重跑确定性阶段、不再调用模型」；缺省 false（输入或版本变化即重跑）。
   */
  reuseModelOutputs?: boolean;
  /**
   * 强制重跑全部确定性（非 model）阶段；model 阶段仍按复用规则（配合 reuseModelOutputs 只复用、不调用）。
   * 用于「按当前代码现算」：不依赖实现版本是否已升。
   */
  rerunPureStages?: boolean;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface RunResult {
  manifest: PipelineRunManifest;
  outputs: Record<string, ArtifactRef>;
}

/** 执行器装配的运行时依赖（store / 缓存 / 运行记录）。 */
export interface PipelineRuntime {
  store: ArtifactStore;
  runStore: RunStore;
  cacheStore: CacheStore;
  now?: () => Date;
}

/** 流程级错误：装配 / 恢复 / 契约问题，区别于阶段失败。 */
export class PipelineError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "PipelineError";
  }
}

/** 工作流定义：阶段 DAG 的装配入口。 */
export interface WorkflowDefinition {
  id: string;
  version: string;
  stages: StageNode[];
}
