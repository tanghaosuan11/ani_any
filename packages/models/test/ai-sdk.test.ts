import { describe, expect, it } from "vitest";
import { MockLanguageModelV3 } from "ai/test";
import type { LanguageModelV3GenerateResult } from "@ai-sdk/provider";
import { AiSdkChatModel, createOpenAICompatibleChatModel } from "../src/index";
import { ModelContractError, ModelTransientError } from "../src/types";

function mockModel(text: string, reasoning = 0): MockLanguageModelV3 {
  const generated: LanguageModelV3GenerateResult = {
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2 + reasoning, text: 2, reasoning },
    },
    warnings: [],
  };
  return new MockLanguageModelV3({ provider: "mock", modelId: "mock-1", doGenerate: generated });
}

describe("AI SDK 适配器（不自己实现 provider 客户端）", () => {
  it("generate 返回文本与 usage", async () => {
    const model = new AiSdkChatModel({ model: mockModel("hello"), modelId: "mock-1", promptVersion: "1" });
    const result = await model.generate({ user: "hi" });
    expect(result.text).toBe("hello");
    expect(result.model).toBe("mock-1");
    expect(result.usage).toEqual({ inputTokens: 1, outputTokens: 2, reasoningTokens: 0 });
  });

  it("usage 输出含推理 token", async () => {
    const model = new AiSdkChatModel({ model: mockModel("hello", 5), modelId: "mock-1", promptVersion: "1" });
    const result = await model.generate({ user: "hi" });
    expect(result.usage).toEqual({ inputTokens: 1, outputTokens: 7, reasoningTokens: 5 });
  });

  it("容忍 Markdown 代码围栏", async () => {
    const schema = { parse: (input: unknown) => input };
    const model = new AiSdkChatModel({
      model: mockModel('```json\n{"a":1}\n```'),
      modelId: "mock-1",
      promptVersion: "1",
    });
    const parsed = await model.generate({ user: "hi", schema });
    expect(parsed.parsed).toEqual({ a: 1 });
  });

  it("结构化输出失败记合同错误", async () => {
    const schema = { parse: (input: unknown) => input };
    const ok = new AiSdkChatModel({
      model: mockModel(JSON.stringify({ a: 1 })),
      modelId: "mock-1",
      promptVersion: "1",
    });
    const parsed = await ok.generate({ user: "hi", schema });
    expect(parsed.parsed).toEqual({ a: 1 });

    const bad = new AiSdkChatModel({ model: mockModel("not-json"), modelId: "mock-1", promptVersion: "1" });
    await expect(bad.generate({ user: "hi", schema })).rejects.toBeInstanceOf(ModelContractError);
  });

  it("provider 不响应时硬超时", async () => {
    const never = new MockLanguageModelV3({ provider: "mock", modelId: "mock-1", doGenerate: () => new Promise(() => undefined) });
    const model = new AiSdkChatModel({ model: never, modelId: "mock-1", promptVersion: "1", timeoutMs: 20 });
    await expect(model.generate({ user: "hi" })).rejects.toBeInstanceOf(ModelTransientError);
  });

  it("OpenAI 兼容工厂覆盖常见端点", () => {
    const model = createOpenAICompatibleChatModel({
      baseURL: "https://example.com/v1",
      apiKey: "x",
      model: "deepseek-chat",
      promptVersion: "1",
    });
    expect(model.id).toBe("model.chat.ai-sdk");
    expect(model.model).toBe("deepseek-chat");
    expect(model.promptVersion).toBe("1");
  });
});

describe("OpenAI 兼容端点：额外请求体参数", () => {
  const completion = () =>
    new Response(
      JSON.stringify({ id: "c1", object: "chat.completion", created: 0, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }),
      { status: 200, headers: { "content-type": "application/json" } }
    );

  it("extraBody 进入请求体", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return completion();
    }) as typeof fetch;
    const base = { name: "opencode-go", baseURL: "https://example.test/v1", apiKey: "k", model: "m", promptVersion: "1", fetch: fetchFn };
    await createOpenAICompatibleChatModel({ ...base, extraBody: { thinking: { type: "disabled" } } }).generate({ user: "hi" });
    await createOpenAICompatibleChatModel(base).generate({ user: "hi" });
    expect(bodies[0]!.thinking).toEqual({ type: "disabled" });
    expect(bodies[1]!.thinking).toBeUndefined();
  });
});
