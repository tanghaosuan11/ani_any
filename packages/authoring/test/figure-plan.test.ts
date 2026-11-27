import { describe, expect, it } from "vitest";
import type { ContentModel, SourceBundle } from "@aniany/contracts";
import { ModelTransientError, ScriptedChatModel, type ChatModel } from "@aniany/models";
import { defineFigurePlanStage } from "../src/index";

const source: SourceBundle = {
  id: "src",
  request: { question: "画一个电池和电阻串联的电路", language: "zh" },
  assets: [],
  readings: [],
  diagnostics: [],
};

const contentModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm",
  kind: "computed",
  frame: {
    intent: "explain",
    domainPackId: "circuit",
    contentKind: "procedural",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: ["visual.diagram.circuit"],
  },
  sourceRefs: ["src"],
  entities: [],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
};

const plan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
  ],
  relations: [{ id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" }],
};

describe("figure-plan 阶段", () => {
  it("注入模型后产出计划", async () => {
    const stage = defineFigurePlanStage({ domain: "circuit", model: new ScriptedChatModel("fake", () => plan) });
    const out = await stage.execute(undefined as never, { source, contentModel });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.domain).toBe("circuit");
    expect(out.output.plans).toHaveLength(1);
    expect(out.output.plans[0]!.plan).toMatchObject({ domain: "circuit" });
  });

  it("未注入模型时退空计划", async () => {
    const stage = defineFigurePlanStage({});
    const out = await stage.execute(undefined as never, { source, contentModel });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.plans).toEqual([]);
    expect(out.output.diagnostics?.some((d) => d.code === "FIGURE_PLAN_SKIPPED")).toBe(true);
  });

  it("瞬时错误（网络等）阶段内重试一次", async () => {
    let calls = 0;
    const flaky: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      async generate(request) {
        calls++;
        if (calls === 1) throw new ModelTransientError("网络超时");
        return new ScriptedChatModel("fake", () => plan).generate(request);
      },
    };
    const out = await defineFigurePlanStage({ domain: "circuit", model: flaky }).execute(undefined as never, { source, contentModel });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.plans).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it("输出非法退空计划，不失败", async () => {
    const invalid = { ...plan, relations: [{ id: "w1", from: { entity: "b1" }, to: { entity: "ghost" }, kind: "wire" }] };
    const stage = defineFigurePlanStage({ domain: "circuit", model: new ScriptedChatModel("fake", () => invalid), maxRepairs: 1 });
    const out = await stage.execute(undefined as never, { source, contentModel });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.plans).toEqual([]);
    expect(out.output.diagnostics?.map((d) => [d.code, d.severity])).toEqual([["FIGURE_PLAN_MODEL_FAILED", "warning"]]);
  });
});
