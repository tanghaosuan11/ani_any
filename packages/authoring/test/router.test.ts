import { describe, expect, it } from "vitest";
import type { ChatModel } from "@aniany/models";
import { ScriptedChatModel } from "@aniany/models";
import { classifyQuestionDomain, routeQuestionDomain } from "../src/index";

const domains = [
  { id: "circuit", description: "电路图" },
  { id: "algebra", description: "代数求解" },
  { id: "general", description: "通用文字题" },
];

describe("LLM 领域路由", () => {
  it("返回注册领域 id", async () => {
    const circuit = new ScriptedChatModel("fake", () => ({ domain: "circuit" }));
    const general = new ScriptedChatModel("fake", () => ({ domain: "general" }));
    expect(await classifyQuestionDomain(circuit, "画一个串联电路", domains, "general")).toBe("circuit");
    expect(await classifyQuestionDomain(general, "法律选择题", domains, "circuit")).toBe("general");
  });

  it("显式返回路由来源", async () => {
    const circuit = new ScriptedChatModel("fake", () => ({ domain: "circuit" }));
    expect(await routeQuestionDomain(circuit, "画电路", domains, "general")).toEqual({
      domain: "circuit",
      source: "model",
    });
    const unknown = new ScriptedChatModel("fake", () => ({ domain: "not-registered" }));
    expect(await routeQuestionDomain(unknown, "题目", domains, "general")).toEqual({
      domain: "general",
      source: "fallback",
    });
  });

  it("路由请求用温度 0（同一道题每次分到同一个领域）", async () => {
    let temperature: number | undefined;
    const recorder: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      generate: async (request) => ((temperature = request.temperature), { text: "", parsed: { domain: "general" }, model: "m" }),
    };
    await routeQuestionDomain(recorder, "题目", domains, "general");
    expect(temperature).toBe(0);
  });

  it("越界/失败时回退到调用方 fallback", async () => {
    const unknown = new ScriptedChatModel("fake", () => ({ domain: "not-registered" }));
    expect(await classifyQuestionDomain(unknown, "题目", domains, "general")).toBe("general");

    const broken: ChatModel = {
      id: "broken",
      model: "broken",
      promptVersion: "1",
      generate: async () => {
        throw new Error("model down");
      },
    };
    expect(await classifyQuestionDomain(broken, "画一个串联电路", domains, "circuit")).toBe("circuit");
  });
});
