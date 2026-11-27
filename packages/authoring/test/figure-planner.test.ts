import { describe, expect, it } from "vitest";
import { RecordingChatModel, ReplayChatModel, ScriptedChatModel, type ChatRequest } from "@aniany/models";
import { buildFigurePlanPrompt, planFigure } from "../src/index";

const validPlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
  ],
  relations: [{ id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" }],
};

const invalidPlan = {
  ...validPlan,
  relations: [{ id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "ghost", port: "a" }, kind: "wire" }],
};

const request = { question: "画一个电池和电阻串联", domain: "circuit" };

describe("planFigure（LLM 规划）", () => {
  it("合法输出记一次尝试", async () => {
    const model = new ScriptedChatModel("fake", () => validPlan);
    const result = await planFigure(model, request);
    expect(result.diagnostics).toEqual([]);
    expect(result.attempts).toBe(1);
    expect(result.plan).toMatchObject({ domain: "circuit" });
    expect(result.graph?.nodes).toHaveLength(2);
    expect(result.graph?.edges).toHaveLength(1);
  });

  it("首轮引用错误触发 repair", async () => {
    let calls = 0;
    const model = new ScriptedChatModel("fake", () => (++calls === 1 ? invalidPlan : validPlan));
    const result = await planFigure(model, request);
    expect(result.attempts).toBe(2);
    expect(result.diagnostics).toEqual([]);
    expect(result.graph?.edges).toHaveLength(1);
  });

  it("repair 用尽后返回 error", async () => {
    const model = new ScriptedChatModel("fake", () => invalidPlan);
    const result = await planFigure(model, { ...request, maxRepairs: 1 });
    expect(result.attempts).toBe(2);
    expect(result.diagnostics.some((d) => d.code === "FIGURE_UNKNOWN_ENTITY" && d.severity === "error")).toBe(true);
  });

  it("非法 port 触发 repair", async () => {
    let calls = 0;
    const badPort = {
      ...validPlan,
      relations: [{ id: "w1", from: { entity: "b1", port: "nope" }, to: { entity: "r1", port: "a" }, kind: "wire" }],
    };
    const model = new ScriptedChatModel("fake", () => (++calls === 1 ? badPort : validPlan));
    const result = await planFigure(model, {
      ...request,
      portResolver: (symbol) => (symbol === "battery" || symbol === "resistor" ? ["a", "b"] : undefined),
    });
    expect(result.attempts).toBe(2);
    expect(result.diagnostics).toEqual([]);
  });

  it("录制/回放：同输入同结果", async () => {
    const scripted = new ScriptedChatModel("fake", () => validPlan);
    const recorder = new RecordingChatModel(scripted);
    const first = await planFigure(recorder, request);
    const replay = new ReplayChatModel(recorder.calls);
    const second = await planFigure(replay, request);
    expect(second.plan).toEqual(first.plan);
    expect(second.graph).toEqual(first.graph);
  });

  it("prompt 明确禁止坐标", () => {
    const prompt = buildFigurePlanPrompt(request);
    expect(prompt.system).toContain("Do NOT output coordinates");
    expect(prompt.user).toContain("画一个电池和电阻串联");
    expect(prompt.user).toContain("Domain: circuit");
  });

  it("JSON 解析失败触发 repair", async () => {
    let calls = 0;
    const model = new ScriptedChatModel("fake", (_req: ChatRequest) => (++calls === 1 ? "not-json" : validPlan));
    const result = await planFigure(model, request);
    expect(result.attempts).toBe(2);
    expect(result.diagnostics).toEqual([]);
  });
});
