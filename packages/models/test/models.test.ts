import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ModelAbortedError,
  ModelContractError,
  ModelTransientError,
  OpenAICompatibleModel,
  ProviderConfigError,
  ScriptedChatModel,
  createOpenRouterVisionModel,
  resolveOpenRouter,
  DEFAULT_OPENROUTER_VISION_MODEL,
  ScriptedVisionModel,
  parseStructured,
} from "../src/index";

const userSchema = z.object({ name: z.string(), age: z.number() });

describe("脚本化模型", () => {
  it("纯文本返回", async () => {
    const m = new ScriptedChatModel("fake", () => "你好");
    const r = await m.generate({ user: "hi" });
    expect(r.text).toBe("你好");
    expect(r.parsed).toBeUndefined();
  });

  it("结构化输出（返回对象）", async () => {
    const m = new ScriptedChatModel("fake", () => ({ name: "x", age: 1 }));
    const r = await m.generate({ user: "hi", schema: userSchema });
    expect(r.parsed).toEqual({ name: "x", age: 1 });
  });

  it("结构化输出（返回 JSON 字符串）", async () => {
    const m = new ScriptedChatModel("fake", () => '{"name":"y","age":2}');
    const r = await m.generate({ user: "hi", schema: userSchema });
    expect(r.parsed).toEqual({ name: "y", age: 2 });
  });

  it("识图脚本化", async () => {
    const v = new ScriptedVisionModel("fake-vision", () => ({ description: "一张图" }));
    const r = await v.read({ image: { url: "http://x/y.png" }, prompt: "读图" });
    expect(r.parsed).toEqual({ description: "一张图" });
  });
});

describe("parseStructured", () => {
  it("非法 JSON 记合同错误", () => {
    expect(() => parseStructured("not json", userSchema)).toThrow(ModelContractError);
  });

  it("不满足 schema 记合同错误", () => {
    expect(() => parseStructured('{"name":1}', userSchema)).toThrow(ModelContractError);
  });

  it("合法输入解析成功", () => {
    expect(parseStructured('{"name":"a","age":1}', userSchema)).toEqual({ name: "a", age: 1 });
  });
});

describe("OpenAI 兼容客户端", () => {
  it("结构化请求组装与解析（注入 fetch）", async () => {
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"name":"z","age":3}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200 }
      )) as typeof fetch;

    const m = new OpenAICompatibleModel({
      baseUrl: "https://api.example.com/v1/",
      apiKey: "sk-test",
      model: "gpt-test",
      promptVersion: "1",
      fetchFn,
    });
    const r = await m.generate({ user: "hi", schema: userSchema });
    expect(r.parsed).toEqual({ name: "z", age: 3 });
    expect(r.usage?.outputTokens).toBe(5);
  });

  it("5xx 抛 ModelTransientError", async () => {
    const fetchFn = (async () => new Response("boom", { status: 500 })) as typeof fetch;
    const m = new OpenAICompatibleModel({
      baseUrl: "https://api.example.com",
      apiKey: "sk-test",
      model: "gpt-test",
      promptVersion: "1",
      fetchFn,
    });
    await expect(m.generate({ user: "hi" })).rejects.toThrow(ModelTransientError);
  });

  it("超时抛 ModelTransientError", async () => {
    const fetchFn = ((_url: string, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      })) as typeof fetch;
    const m = new OpenAICompatibleModel({
      baseUrl: "https://api.example.com",
      apiKey: "sk-test",
      model: "gpt-test",
      promptVersion: "1",
      fetchFn,
      timeoutMs: 20,
    });
    await expect(m.generate({ user: "hi" })).rejects.toThrow(ModelTransientError);
  });

  it("外部取消不算瞬态错误", async () => {
    const fetchFn = ((_url: string, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      })) as typeof fetch;
    const m = new OpenAICompatibleModel({
      baseUrl: "https://api.example.com",
      apiKey: "sk-test",
      model: "gpt-test",
      promptVersion: "1",
      fetchFn,
      timeoutMs: 10_000,
    });
    const controller = new AbortController();
    const pending = m.generate({ user: "hi", signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow(ModelAbortedError);
  });

  it("OpenRouter 识图请求带图片", async () => {
    let body: { model?: string; messages?: Array<{ content?: Array<{ type?: string; image_url?: { url?: string } }> }> } = {};
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"score":4}' } }] }), { status: 200 });
    }) as typeof fetch;
    const m = createOpenRouterVisionModel({ env: { OPENROUTER_API_KEY: "sk-test" } as NodeJS.ProcessEnv, model: "vision-test", fetchFn });
    const r = await m.read({ image: { url: "https://x/y.png" }, prompt: "看图", schema: z.object({ score: z.number() }) });
    expect(body.model).toBe("vision-test");
    expect((body as { max_tokens?: number }).max_tokens).toBe(4000);
    expect(body.messages?.[0]?.content?.[1]?.image_url?.url).toBe("https://x/y.png");
    expect(r.parsed).toEqual({ score: 4 });
  });

  it("OpenRouter 默认用免费识图模型", () => {
    expect(resolveOpenRouter({ env: { OPENROUTER_API_KEY: "sk-test" } as NodeJS.ProcessEnv }).model).toBe(DEFAULT_OPENROUTER_VISION_MODEL);
  });

  it("缺 OpenRouter 凭据报配置错误", () => {
    expect(() => resolveOpenRouter({ env: {} as NodeJS.ProcessEnv, homeDir: "/nonexistent", authPath: "/nonexistent/auth.json" })).toThrow(ProviderConfigError);
  });

  it("401/400 归为不可重试的请求错误", async () => {
    const make = (status: number) =>
      new OpenAICompatibleModel({
        baseUrl: "https://api.example.com",
        apiKey: "sk-test",
        model: "gpt-test",
        promptVersion: "1",
        fetchFn: (async () => new Response("denied", { status })) as typeof fetch,
      });
    await expect(make(401).generate({ user: "hi" })).rejects.toMatchObject({
      name: "ModelRequestError",
      code: "MODEL_AUTH",
      status: 401,
    });
    await expect(make(400).generate({ user: "hi" })).rejects.toMatchObject({
      name: "ModelRequestError",
      code: "MODEL_REQUEST",
      status: 400,
    });
  });
});
