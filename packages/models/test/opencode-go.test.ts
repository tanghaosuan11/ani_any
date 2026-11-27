import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createOpenCodeGoChatModel, ProviderConfigError, resolveOpenCodeGo } from "../src/opencode-go";

function authFile(content: unknown): { dir: string; authPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "aniany-auth-"));
  const authPath = join(dir, "auth.json");
  writeFileSync(authPath, JSON.stringify(content), "utf-8");
  return { dir, authPath };
}

describe("OpenCode Go 本地配置", () => {
  it("从 auth.json 读 key 与默认端点", () => {
    const { authPath } = authFile({ "opencode-go": { type: "api", key: "sk-test-secret" } });
    const config = resolveOpenCodeGo({ authPath, env: {}, sessionId: "ses_test" });
    expect(config.apiKey).toBe("sk-test-secret");
    expect(config.baseURL).toBe("https://opencode.ai/zen/go/v1");
    expect(config.model).toBe("deepseek-v4.1-flash");
    expect(config.sessionId).toBe("ses_test");
  });

  it("env 可覆盖 key 等配置", () => {
    const { authPath } = authFile({});
    const config = resolveOpenCodeGo({
      authPath,
      env: {
        OPENCODE_GO_API_KEY: "sk-env",
        OPENCODE_GO_BASE_URL: "https://example.com/v1",
        OPENCODE_GO_MODEL: "glm-5.3-flash",
        OPENCODE_SESSION_ID: "ses_env",
      },
    });
    expect(config).toMatchObject({
      apiKey: "sk-env",
      baseURL: "https://example.com/v1",
      model: "glm-5.3-flash",
      sessionId: "ses_env",
    });
  });

  it("缺 key 报错且不泄露 key", () => {
    const { authPath } = authFile({ deepseek: { type: "api", key: "sk-other" } });
    let message = "";
    try {
      resolveOpenCodeGo({ authPath, env: {} });
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderConfigError);
      message = (err as Error).message;
    }
    expect(message).toContain("opencode-go");
    expect(message).not.toContain("sk-other");
  });

  it("工厂产出 ChatModel，不发请求", () => {
    const { authPath } = authFile({ "opencode-go": { type: "api", key: "sk-test-secret" } });
    const model = createOpenCodeGoChatModel({ authPath, env: {}, sessionId: "ses_test" });
    expect(model.id).toBe("model.chat.ai-sdk");
    expect(model.model).toBe("deepseek-v4.1-flash");
    expect(model.promptVersion).toBe("figure-plan/1");
  });
});
