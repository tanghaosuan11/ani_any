import { ModelAbortedError, ModelRequestError, ModelTransientError, parseStructured, type ChatModel, type ChatRequest, type ChatResult, type VisionModel, type VisionRequest, type VisionResult } from "./types";

/**
 * OpenAI 兼容 HTTP 客户端（chat completions）。
 * Node 24 自带全局 fetch。可注入自定义 fetch 以便测试。
 */

export interface OpenAICompatibleOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  promptVersion: string;
  fetchFn?: typeof fetch;
  /** 单次调用超时（ms），默认 120s；请求里的 timeoutMs 优先。 */
  timeoutMs?: number;
  /** 输出 token 上限；缺省由 provider 决定。 */
  maxTokens?: number;
}

const DEFAULT_TIMEOUT_MS = 120_000;

function toDataUrl(image: VisionRequest["image"]): string {
  if ("url" in image) return image.url;
  const base64 = Buffer.from(image.data).toString("base64");
  return `data:${image.mime};base64,${base64}`;
}

export class OpenAICompatibleModel implements ChatModel, VisionModel {
  readonly id = "model.openai-compatible";
  readonly model: string;
  readonly promptVersion: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxTokens?: number;

  constructor(opts: OpenAICompatibleOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.apiKey = opts.apiKey;
    this.model = opts.model;
    this.promptVersion = opts.promptVersion;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxTokens = opts.maxTokens;
  }

  async generate(request: ChatRequest): Promise<ChatResult> {
    return this.request({
      messages: [
        ...(request.system ? [{ role: "system", content: request.system }] : []),
        { role: "user", content: request.user },
      ],
      schema: request.schema,
      seed: request.seed,
      temperature: request.temperature,
      signal: request.signal,
      timeoutMs: request.timeoutMs,
    });
  }

  async read(request: VisionRequest): Promise<VisionResult> {
    const result = await this.request({
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: request.prompt },
            { type: "image_url", image_url: { url: toDataUrl(request.image) } },
          ],
        },
      ],
      schema: request.schema,
      signal: request.signal,
      timeoutMs: request.timeoutMs,
    });
    return result;
  }

  private async request(args: {
    messages: unknown[];
    schema?: ChatRequest["schema"];
    seed?: number;
    temperature?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<ChatResult> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: args.messages,
    };
    if (args.seed !== undefined) body.seed = args.seed;
    if (args.temperature !== undefined) body.temperature = args.temperature;
    if (this.maxTokens !== undefined) body.max_tokens = this.maxTokens;
    if (args.schema) body.response_format = { type: "json_object" };

    let res: Response;
    const controller = new AbortController();
    const external = args.signal;
    if (external?.aborted) throw new ModelAbortedError();
    const onAbort = (): void => controller.abort();
    external?.addEventListener("abort", onAbort, { once: true });
    const timeoutMs = args.timeoutMs ?? this.timeoutMs;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            controller.abort();
          }, timeoutMs)
        : undefined;
    try {
      res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (external?.aborted) throw new ModelAbortedError();
      if (controller.signal.aborted) throw new ModelTransientError(`模型请求超时（${timeoutMs}ms）`);
      throw new ModelTransientError(`请求模型失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    }

    if (!res.ok) {
      const text = await res.text();
      if (res.status >= 500 || res.status === 408 || res.status === 429) {
        throw new ModelTransientError(`模型服务 ${res.status}：${text}`);
      }
      throw new ModelRequestError(`模型请求被拒绝 ${res.status}：${text}`, res.status);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? "";

    let parsed: unknown;
    if (args.schema) {
      parsed = parseStructured(text, args.schema);
    }
    return {
      text,
      parsed,
      usage: {
        inputTokens: json.usage?.prompt_tokens,
        outputTokens: json.usage?.completion_tokens,
      },
      model: this.model,
    };
  }
}
