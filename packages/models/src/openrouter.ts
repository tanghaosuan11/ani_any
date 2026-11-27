import { createOpenAICompatibleChatModel } from "./ai-sdk";
import { OpenAICompatibleModel } from "./openai-compatible";
import { ProviderConfigError, readProviderKey, type AuthOptions } from "./auth";
import type { ChatModel, VisionModel } from "./types";

export const DEFAULT_OPENROUTER_VISION_MODEL = "nvidia/nemotron-3.5-super-vl:free";
export const DEFAULT_OPENROUTER_CHAT_MODEL = "deepseek/deepseek-v4.1-flash";
const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

export interface OpenRouterOptions extends AuthOptions {
  baseURL?: string;
  model?: string;
  promptVersion?: string;
  timeoutMs?: number;
  maxTokens?: number;
  fetchFn?: typeof fetch;
}

export interface ResolvedOpenRouter {
  baseURL: string;
  model: string;
  apiKey: string;
}

export function resolveOpenRouter(options: OpenRouterOptions = {}): ResolvedOpenRouter {
  const env = options.env ?? process.env;
  const apiKey = env.OPENROUTER_API_KEY ?? readProviderKey("openrouter", options);
  if (!apiKey) throw new ProviderConfigError("未找到 openrouter 的 key；请先 `opencode /connect` 连接 OpenRouter，或设置 OPENROUTER_API_KEY。");
  return {
    baseURL: env.OPENROUTER_BASE_URL ?? options.baseURL ?? DEFAULT_BASE_URL,
    model: env.OPENROUTER_VISION_MODEL ?? env.ANIANY_VISION_MODEL ?? options.model ?? DEFAULT_OPENROUTER_VISION_MODEL,
    apiKey,
  };
}

export interface OpenRouterChatOptions extends AuthOptions {
  baseURL?: string;
  model?: string;
  promptVersion?: string;
  temperature?: number;
  maxRetries?: number;
}

export interface ResolvedOpenRouterChat {
  baseURL: string;
  model: string;
  apiKey: string;
}

/** OpenRouter 文本模型：与识图分开解析，避免默认落到识图模型。 */
export function resolveOpenRouterChat(options: OpenRouterChatOptions = {}): ResolvedOpenRouterChat {
  const env = options.env ?? process.env;
  const apiKey = env.OPENROUTER_API_KEY ?? readProviderKey("openrouter", options);
  if (!apiKey) throw new ProviderConfigError("未找到 openrouter 的 key；请先 `opencode /connect` 连接 OpenRouter，或设置 OPENROUTER_API_KEY。");
  return {
    baseURL: env.OPENROUTER_BASE_URL ?? options.baseURL ?? DEFAULT_BASE_URL,
    model: env.OPENROUTER_MODEL ?? options.model ?? DEFAULT_OPENROUTER_CHAT_MODEL,
    apiKey,
  };
}

export function createOpenRouterChatModel(options: OpenRouterChatOptions = {}): ChatModel {
  const config = resolveOpenRouterChat(options);
  return createOpenAICompatibleChatModel({
    name: "openrouter",
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    model: config.model,
    promptVersion: options.promptVersion ?? "1",
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
  });
}

/** OpenRouter 识图模型：只实现 read；调用方按能力注入，不进入文本生成链路。 */
export function createOpenRouterVisionModel(options: OpenRouterOptions = {}): VisionModel {
  const config = resolveOpenRouter(options);
  return new OpenAICompatibleModel({
    baseUrl: config.baseURL,
    apiKey: config.apiKey,
    model: config.model,
    promptVersion: options.promptVersion ?? "1",
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    maxTokens: options.maxTokens ?? 4000,
  });
}
