import type { Schema } from "./schema";
import type { ArtifactRef } from "./envelope";
import type { Diagnostic } from "./diagnostic";

/** 阶段性质：pure 确定性 / model 走模型 / side-effect 有副作用。 */
export type StageKind = "pure" | "model" | "side-effect";

/** 缓存模式：content 内容寻址 / seeded 种子 / never 不缓存。 */
export type CacheMode = "content" | "seeded" | "never";

/** 阶段声明的上游依赖。 */
export interface StageDependency {
  stageId: string;
  artifactKind: string;
  schemaVersion: string;
  /**
   * 可选依赖：装配时可以没有这个阶段（此时视为不存在，阶段的输入端口拿到 undefined）。
   * 装配了就与必选依赖完全一样：它失败时本阶段照样跳过。
   */
  optional?: boolean;
}

/** 阶段执行失败。业务「不合格结果」放进输出合同，不走这里。 */
export interface StageFailure {
  code: string;
  message: string;
  targetRef?: string;
  retryable: boolean;
  repairHint?: string;
  details?: Record<string, unknown>;
}

/** 阶段执行结果。只有「没产出合格结构」才是 failed。 */
export type StageOutcome<T> =
  | { status: "succeeded"; output: T; diagnostics: Diagnostic[] }
  | { status: "failed"; failure: StageFailure };

/**
 * 阶段执行上下文。
 *
 * 能力由装配层注入（能力注入），不存在 root / config / anySchema 这类隐式全局。
 */
export interface StageContext<C> {
  runId: string;
  stageRunId: string;
  capabilities: C;
  /** 读取上游 Artifact，禁止按 storageKey 直读。 */
  readArtifact(ref: ArtifactRef): Promise<unknown>;
  /** 本次运行的取消信号；阶段把它透传给模型/IO，不要自己创建全局取消。 */
  signal?: AbortSignal;
  /**
   * 有界修复：执行器在 MODEL_CONTRACT 失败后重跑本阶段时传入上一次失败。
   * 阶段自己决定怎么用（例如把错误拼进 prompt）；不用也不影响。
   */
  repair?: { failure: StageFailure; attempt: number };
}

/**
 * 阶段定义。
 *
 * 四个独立版本互不合并：
 * - contractVersion：输入输出结构；
 * - implementationVersion：算法 / Prompt 行为；
 * - promptVersion / capabilityVersion 由各阶段在自身能力内维护，不在此处。
 */
export interface StageDefinition<I, O, C> {
  id: string;
  contractVersion: string;
  implementationVersion: string;
  kind: StageKind;
  dependencies: StageDependency[];
  input: Schema<I>;
  output: Schema<O>;
  /** 本阶段需要的类型化能力（由装配层注入，运行时经 ctx.capabilities 传递）。 */
  capabilities: C;
  cache: { mode: CacheMode; keyParts: string[] };
  failure: {
    retryableCodes: string[];
    maxAttempts: number;
    repair?: "none" | "bounded";
  };
  execute(ctx: StageContext<C>, input: I): Promise<StageOutcome<O>>;
}

/* ---- 阶段作者侧端口（pipeline 执行器消费） ---- */

/** 阶段输入端口：由装配层解析上游产物、种子、设置与能力后注入。 */
export interface StageInputPorts {
  /** 本次运行的初始输入（如 RunRequest）。 */
  seed: unknown;
  /** 按 stageId 键控的、已解析的上游 payload。 */
  deps: Record<string, unknown>;
  /** 全局非敏感设置。 */
  settings: Record<string, unknown>;
  /** 本阶段注入的能力。 */
  capabilities: unknown;
}

export type StageBind<I> = (ports: StageInputPorts) => I;

/**
 * 作者侧的阶段定义：在 StageDefinition 之上补充两个产物元信息与端口绑定。
 * 放在 contracts 里，让阶段实现只依赖合同，不依赖执行器。
 */
export interface PipelineStage<I = unknown, O = unknown, C = unknown> extends StageDefinition<I, O, C> {
  /** 本阶段产出的 Artifact kind（如 "knowledge-pack"）。 */
  artifactKind: string;
  /** 本阶段产出的数据合同版本（envelope.schemaVersion）。 */
  artifactSchemaVersion: string;
  bind: StageBind<I>;
  /**
   * 额外的缓存键组成部分：model 阶段返回 provider/model/promptVersion，
   * 测量阶段返回 fontSet/measurementEngine/profile 等。未提供则忽略。
   */
  cacheExtras?: () => Record<string, unknown>;
}
