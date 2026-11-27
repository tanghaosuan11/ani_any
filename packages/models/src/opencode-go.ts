import { randomUUID } from "node:crypto";
import { createOpenAICompatibleChatModel, type OpenAICompatibleChatModelOptions } from "./ai-sdk";
import { ProviderConfigError, readProviderKey } from "./auth";
import type { ChatModel } from "./types";

/**
 * 本地 provider 配置解析（OpenCode Go）。
 *
 * 边界：
 * - 只有这个包读本地 auth/config；
 * - 只产出 `ChatModel`（AI SDK 适配），不依赖 engine/authoring；
 * - 绝不打印或记录 apiKey；错误信息只描述缺失项。
 *
 * 默认读取 OpenCode 的 auth.json：
 * - `~/.local/share/opencode/auth.json`
 * - `~/.config/opencode/auth.json`
 * 结构：`{ "opencode-go": { "type": "api", "key": "..." } }`
 */

export { ProviderConfigError } from "./auth";

export interface OpenCodeGoOptions {
  authPath?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  baseURL?: string;
  model?: string;
  sessionId?: string;
  promptVersion?: string;
  temperature?: number;
  maxRetries?: number;
  /** 是否让模型思考（DeepSeek thinking）；缺省按模型默认（开）。 */
  thinking?: "enabled" | "disabled";
}

export interface ResolvedOpenCodeGo {
  provider: "opencode-go";
  baseURL: string;
  model: string;
  apiKey: string;
  sessionId: string;
}

const DEFAULT_BASE_URL = "https://opencode.ai/zen/go/v1";
const DEFAULT_MODEL = "deepseek-v4.1-flash";

/** 解析 OpenCode Go 配置：env 优先，其次本地 auth.json，最后默认值。 */
export function resolveOpenCodeGo(options: OpenCodeGoOptions = {}): ResolvedOpenCodeGo {
  const env = options.env ?? process.env;
  const apiKey = env.OPENCODE_GO_API_KEY ?? readProviderKey("opencode-go", options);
  if (!apiKey) {
    throw new ProviderConfigError(
      "未找到 opencode-go 的 key；请先 `opencode /connect` 连接 OpenCode Go，或设置 OPENCODE_GO_API_KEY。"
    );
  }
  return {
    provider: "opencode-go",
    baseURL: env.OPENCODE_GO_BASE_URL ?? options.baseURL ?? DEFAULT_BASE_URL,
    model: env.OPENCODE_GO_MODEL ?? options.model ?? DEFAULT_MODEL,
    apiKey,
    sessionId: env.OPENCODE_SESSION_ID ?? options.sessionId ?? `ses_${randomUUID()}`,
  };
}

/** 创建 OpenCode Go 的 ChatModel（AI SDK + OpenAI-compatible）。 */
export function createOpenCodeGoChatModel(options: OpenCodeGoOptions = {}): ChatModel {
  const config = resolveOpenCodeGo(options);
  const modelOptions: OpenAICompatibleChatModelOptions = {
    name: "opencode-go",
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    model: config.model,
    promptVersion: options.promptVersion ?? "figure-plan/1",
    headers: { "x-opencode-session": config.sessionId },
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
    ...(options.thinking ? { extraBody: { thinking: { type: options.thinking } } } : {}),
  };
  return createOpenAICompatibleChatModel(modelOptions);
}
