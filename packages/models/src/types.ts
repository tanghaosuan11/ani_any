import type { Schema } from "@aniany/contracts";

/**
 * 模型能力（model 能力注入）。
 *
 * 接口按能力划分，不按阶段划分：source 注入 vision，knowledge/content-model/direction 注入 chat。
 * 阶段只依赖这些接口，不依赖具体 provider（openai / 脚本化 / 回放）。
 */

export interface ChatUsage {
  inputTokens?: number;
  /** 输出 token 总数（含推理）。 */
  outputTokens?: number;
  /** 其中的推理（思考）token；provider 不提供时缺省。 */
  reasoningTokens?: number;
}

export interface ChatRequest {
  system?: string;
  user: string;
  seed?: number;
  temperature?: number;
  /** 提供则请求 JSON 结构化输出，并据此校验解析结果。 */
  schema?: Schema<unknown>;
  /** 取消信号：stage 把 StageContext.signal 透传到这里。 */
  signal?: AbortSignal;
  /** 本次调用超时（ms）；缺省用 provider 的 timeoutMs。 */
  timeoutMs?: number;
}

export interface ChatResult {
  text: string;
  /** schema 提供且解析成功时的结构化对象。 */
  parsed?: unknown;
  usage?: ChatUsage;
  model: string;
}

/** 文本模型能力。 */
export interface ChatModel {
  readonly id: string;
  readonly model: string;
  readonly promptVersion: string;
  generate(request: ChatRequest): Promise<ChatResult>;
}

export type VisionImage = { data: Uint8Array; mime: string } | { url: string };

export interface VisionRequest {
  image: VisionImage;
  prompt: string;
  schema?: Schema<unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface VisionResult {
  text: string;
  parsed?: unknown;
  usage?: ChatUsage;
  model: string;
}

/** 识图模型能力。 */
export interface VisionModel {
  readonly id: string;
  readonly model: string;
  readonly promptVersion: string;
  read(request: VisionRequest): Promise<VisionResult>;
}

/** 装配层注入给各阶段的模型能力集合。 */
export interface ModelCapabilities {
  chat: ChatModel;
  vision?: VisionModel;
}

/**
 * 结构化输出不满足 schema 时抛出（对应阶段失败码 MODEL_CONTRACT，触发有界 repair）。
 */
export class ModelContractError extends Error {
  readonly code = "MODEL_CONTRACT";
  constructor(message: string) {
    super(message);
    this.name = "ModelContractError";
  }
}

/**
 * 模型瞬态错误（网络 / 5xx / 超时，对应 MODEL_TRANSIENT，可重试）。
 */
export class ModelTransientError extends Error {
  readonly code = "MODEL_TRANSIENT";
  constructor(message: string) {
    super(message);
    this.name = "ModelTransientError";
  }
}

/** 调用被外部取消（StageContext.signal 或运行取消），不可重试。 */
export class ModelAbortedError extends Error {
  readonly code = "CANCELLED";
  constructor(message = "模型请求已取消") {
    super(message);
    this.name = "ModelAbortedError";
  }
}

/**
 * 请求被 provider 拒绝（4xx，非 408/429）：参数 / 鉴权 / 模型不存在等，重试无用。
 * 401/403 的 code 是 MODEL_AUTH，其余是 MODEL_REQUEST。
 */
export class ModelRequestError extends Error {
  readonly code: string;
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = "ModelRequestError";
    this.code = status === 401 || status === 403 ? "MODEL_AUTH" : "MODEL_REQUEST";
  }
}

/** 把模型异常统一成阶段失败：唯一的分类入口，避免各阶段各写一套 err.name 判断。 */
export function modelFailure(err: unknown): { code: string; message: string; retryable: boolean } {
  if (err instanceof ModelAbortedError) return { code: "CANCELLED", message: err.message, retryable: false };
  if (err instanceof ModelTransientError) return { code: "MODEL_TRANSIENT", message: err.message, retryable: true };
  if (err instanceof ModelRequestError) return { code: err.code, message: err.message, retryable: false };
  if (err instanceof ModelContractError) return { code: "MODEL_CONTRACT", message: err.message, retryable: false };
  return { code: "INTERNAL", message: err instanceof Error ? err.message : String(err), retryable: false };
}

/** 去掉模型偶尔包裹的 Markdown 代码围栏。 */
function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

/** 解析结构化文本：JSON.parse → schema.parse，失败抛 ModelContractError。 */
export function parseStructured(text: string, schema: Schema<unknown>): unknown {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonFence(text));
  } catch (err) {
    throw new ModelContractError(`模型输出不是合法 JSON：${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return schema.parse(raw);
  } catch (err) {
    throw new ModelContractError(`模型输出不满足 schema：${err instanceof Error ? err.message : String(err)}`);
  }
}
