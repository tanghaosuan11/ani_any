import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ProviderConfigError } from "../src/auth";
import {
  DEFAULT_OPENROUTER_CHAT_MODEL,
  createOpenRouterChatModel,
  resolveOpenRouterChat,
} from "../src/openrouter";

function authFile(content: unknown): { authPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "aniany-openrouter-"));
  const authPath = join(dir, "auth.json");
  writeFileSync(authPath, JSON.stringify(content), "utf-8");
  return { authPath };
}

describe("OpenRouter 文本配置", () => {
  it("从 auth.json 读 key 与默认模型", () => {
    const { authPath } = authFile({ openrouter: { type: "api", key: "sk-or-test" } });
    const config = resolveOpenRouterChat({ authPath, env: {} });
    expect(config).toMatchObject({
      apiKey: "sk-or-test",
      baseURL: "https://openrouter.ai/api/v1",
      model: DEFAULT_OPENROUTER_CHAT_MODEL,
    });
  });

  it("env 可覆盖 key 与模型", () => {
    const { authPath } = authFile({});
    const config = resolveOpenRouterChat({
      authPath,
      env: {
        OPENROUTER_API_KEY: "sk-env",
        OPENROUTER_BASE_URL: "https://example.com/v1",
        OPENROUTER_MODEL: "deepseek/deepseek-v4-pro",
      },
    });
    expect(config).toMatchObject({
      apiKey: "sk-env",
      baseURL: "https://example.com/v1",
      model: "deepseek/deepseek-v4-pro",
    });
  });

  it("缺 key 报错且不泄露其他 key", () => {
    const { authPath } = authFile({ deepseek: { type: "api", key: "sk-other" } });
    let message = "";
    try {
      resolveOpenRouterChat({ authPath, env: {} });
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderConfigError);
      message = (err as Error).message;
    }
    expect(message).toContain("openrouter");
    expect(message).not.toContain("sk-other");
  });

  it("工厂产出 ChatModel，不发请求", () => {
    const { authPath } = authFile({ openrouter: { type: "api", key: "sk-or-test" } });
    const model = createOpenRouterChatModel({ authPath, env: {}, promptVersion: "1" });
    expect(model.id).toBe("model.chat.ai-sdk");
    expect(model.model).toBe(DEFAULT_OPENROUTER_CHAT_MODEL);
    expect(model.promptVersion).toBe("1");
  });
});
