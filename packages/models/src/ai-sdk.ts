import { generateText, type LanguageModel } from "ai";
import { z } from "zod";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { ModelAbortedError, ModelContractError, ModelRequestError, ModelTransientError, parseStructured, type ChatModel, type ChatRequest, type ChatResult } from "./types";

/**
 * Vercel AI SDK 适配器。
 *
 * - `AiSdkChatModel` 接收任意 AI SDK `LanguageModel`（OpenAI/Anthropic/Google/OpenAI-compatible…）；
 * - `createOpenAICompatibleChatModel` 覆盖 DeepSeek / GLM / OpenCode Go 等 OpenAI 兼容端点；
 * - 结构化输出用项目自己的 Schema.parse，保持 contracts 的 Schema 抽象。
 */

function zodSchemaOf(schema: { parse(input: unknown): unknown } | undefined): z.ZodTypeAny | undefined {
  if (!schema) return undefined;
  const candidate = schema as unknown as { safeParse?: unknown };
  return typeof candidate.safeParse === "function" ? (schema as unknown as z.ZodTypeAny) : undefined;
}

export interface AiSdkChatModelOptions {
  model: LanguageModel;
  /** 用于日志/诊断的模型名，可与 provider 的 model id 不同。 */
  modelId: string;
  promptVersion: string;
  temperature?: number;
  seed?: number;
  maxRetries?: number;
  /** 单次调用超时（ms），默认 120s；请求里的 timeoutMs 优先。 */
  timeoutMs?: number;
  /** 透传给 provider 的额外请求参数（AI SDK providerOptions，按 provider 名归属；如 DeepSeek 的 thinking）。 */
  providerOptions?: Record<string, Record<string, unknown>>;
}

const DEFAULT_TIMEOUT_MS = 120_000;

export class AiSdkChatModel implements ChatModel {
  readonly id = "model.chat.ai-sdk";
  readonly model: string;
  readonly promptVersion: string;
  private readonly languageModel: LanguageModel;
  private readonly temperature?: number;
  private readonly seed?: number;
  private readonly maxRetries?: number;
  private readonly timeoutMs: number;
  private readonly providerOptions?: Record<string, Record<string, unknown>>;

  constructor(options: AiSdkChatModelOptions) {
    this.languageModel = options.model;
    this.model = options.modelId;
    this.promptVersion = options.promptVersion;
    this.temperature = options.temperature;
    this.seed = options.seed;
    this.maxRetries = options.maxRetries;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.providerOptions = options.providerOptions;
  }

  async generate(request: ChatRequest): Promise<ChatResult> {
    const temperature = request.temperature ?? this.temperature;
    const seed = request.seed ?? this.seed;
    const zodSchema = zodSchemaOf(request.schema);
    const schemaHint = zodSchema
      ? `\nReturn JSON matching this JSON Schema exactly:\n${JSON.stringify(z.toJSONSchema(zodSchema))}`
      : "";
    const system = request.system ? `${request.system}${schemaHint}` : schemaHint.trim();
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const signal =
      request.signal && timeoutSignal
        ? AbortSignal.any([request.signal, timeoutSignal])
        : (request.signal ?? timeoutSignal);

    let result: Awaited<ReturnType<typeof generateText>>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hardTimeout =
      timeoutMs > 0
        ? new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new ModelTransientError(`AI SDK 请求超时（${timeoutMs}ms）`)), timeoutMs);
          })
        : undefined;
    try {
      const pending = generateText({
        model: this.languageModel,
        ...(system ? { system } : {}),
        prompt: request.user,
        ...(temperature !== undefined ? { temperature } : {}),
        ...(seed !== undefined ? { seed } : {}),
        ...(this.maxRetries !== undefined ? { maxRetries: this.maxRetries } : {}),
        ...(this.providerOptions ? { providerOptions: this.providerOptions as never } : {}),
        ...(signal ? { abortSignal: signal } : {}),
      });
      result = await (hardTimeout ? Promise.race([pending, hardTimeout]) : pending);
    } catch (err) {
      if (request.signal?.aborted) throw new ModelAbortedError();
      if (signal?.aborted) throw new ModelTransientError(`AI SDK 请求超时（${timeoutMs}ms）`);
      const status =
        (err as { statusCode?: unknown }).statusCode ?? (err as { status?: unknown }).status;
      if (typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        throw new ModelRequestError(`AI SDK 请求被拒绝 ${status}：${err instanceof Error ? err.message : String(err)}`, status);
      }
      throw new ModelTransientError(`AI SDK 请求失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (timer) clearTimeout(timer);
    }

    const text = result.text;
    const parsed = request.schema ? parseStructured(text, request.schema) : undefined;
    return {
      text,
      ...(parsed !== undefined ? { parsed } : {}),
      usage: {
        inputTokens: result.usage?.inputTokens,
        outputTokens: result.usage?.outputTokens,
        ...(result.usage?.outputTokenDetails?.reasoningTokens !== undefined
          ? { reasoningTokens: result.usage.outputTokenDetails.reasoningTokens }
          : {}),
      },
      model: this.model,
    };
  }
}

export interface OpenAICompatibleChatModelOptions {
  /** provider 名称，默认 "openai-compatible"。 */
  name?: string;
  baseURL: string;
  apiKey: string;
  model: string;
  promptVersion: string;
  temperature?: number;
  seed?: number;
  maxRetries?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  /** 单次调用超时（ms），默认 120s。 */
  timeoutMs?: number;
  /** 额外请求体参数（按 provider 名透传），如 `{ thinking: { type: "disabled" } }`。 */
  extraBody?: Record<string, unknown>;
}

/**
 * 便捷工厂：任意 OpenAI 兼容端点（DeepSeek / GLM / OpenCode Go / 自建网关）。
 * GPT 也可用同一工厂（baseURL = https://api.openai.com/v1）；
 * Anthropic/Gemini 可自行用对应 AI SDK provider 构造 model 后传给 AiSdkChatModel。
 */
export function createOpenAICompatibleChatModel(options: OpenAICompatibleChatModelOptions): ChatModel {
  const provider = createOpenAICompatible({
    name: options.name ?? "openai-compatible",
    baseURL: options.baseURL,
    apiKey: options.apiKey,
    ...(options.headers ? { headers: options.headers } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  const name = options.name ?? "openai-compatible";
  return new AiSdkChatModel({
    model: provider.chatModel(options.model),
    ...(options.extraBody ? { providerOptions: { [name]: options.extraBody } } : {}),
    modelId: options.model,
    promptVersion: options.promptVersion,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
}
