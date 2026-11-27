import { describe, expect, it } from "vitest";
import type { SourceBundle } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { defineKnowledgeStage } from "../src/knowledge";
import { segmentSource } from "../src/segment";

const source: SourceBundle = {
  id: "src",
  request: { question: "解不等式 2x + 1 > 5", language: "zh" },
  assets: [],
  readings: [],
  spans: [],
  diagnostics: [],
};

const base = {
  concepts: [],
  claims: [],
  relations: [],
  uncertainties: [],
  frame: { intent: "solve", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "x > 2" },
};

const plot = { kind: "numberline", label: "x > 2", intervals: [{ from: 2, fromClosed: false }] };

describe("knowledge：坐标事实", () => {
  it("保留有区间/点的数轴事实", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [plot] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toEqual([plot]);
    expect(out.diagnostics).toEqual([]);
  });

  it("没有区间也没有点的事实丢弃并记诊断", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [{ kind: "numberline", label: "x > 2", intervals: [], points: [] }] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toBeUndefined();
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_PLOT_EMPTY");
  });

  it("保留挂在题干片段上的数轴", async () => {
    const attached = { ...plot, spanId: "stem-2" };
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [attached] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toEqual([attached]);
  });

  it("最多保留 1 个，避免画面堆叠", async () => {
    const second = { kind: "numberline", label: "x < 5", intervals: [{ from: undefined, to: 5, toClosed: true }] };
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [plot, second] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toHaveLength(1);
    expect(out.output.plots![0]!.label).toBe("x > 2");
  });
});

describe("knowledge：关键条件补抽", () => {
  const question = "汽车以 20 m/s 行驶。刹车后 6 秒内位移是多少？";

  it("数值课没有 key 评判时补出数轴", async () => {
    const brake: SourceBundle = {
      ...source,
      request: { question, language: "zh" },
      spans: segmentSource(question, { kind: "question" }),
    };
    const chat = new ScriptedChatModel("t", (request) =>
      request.system?.includes("关键条件提取器")
        ? {
            assessment: { spanId: "stem-2", verdict: "key", quote: "6 秒", reason: "需要先判断停车时间" },
            plot: { kind: "numberline", label: "停车时间与题给时间", points: [{ value: 5, label: "停车" }, { value: 6, label: "题给" }], min: 0, max: 7, spanId: "stem-2" },
          }
        : base
    );
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: brake });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.assessments).toEqual([
      { spanId: "stem-2", verdict: "key", quote: "6 秒", reason: "需要先判断停车时间" },
    ]);
    expect(out.output.plots?.[0]).toMatchObject({ kind: "numberline", spanId: "stem-2" });
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_KEY_CONDITION_FALLBACK");
  });

  it("补抽结果没有 key 评判时不写入", async () => {
    const brake: SourceBundle = {
      ...source,
      request: { question, language: "zh" },
      spans: segmentSource(question, { kind: "question" }),
    };
    const chat = new ScriptedChatModel("t", (request) =>
      request.system?.includes("关键条件提取器") ? { assessment: null, plot: null } : base
    );
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: brake });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.assessments).toBeUndefined();
    expect(out.output.plots).toBeUndefined();
  });
});

describe("knowledge：结构化版式意图", () => {
  it("layout 由内容模型从问题读取", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, layout: "timeline" }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.layout).toBeUndefined();
  });
});

describe("knowledge：可选项坏数据不拖垮整个抽取", () => {
  it("单条 assessment 结构不合格只丢这一条", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, assessments: [{ spanId: "x" }] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.assessments).toBeUndefined();
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_INVALID_ASSESSMENT");
  });

  it("单条 plot 结构不合格只丢这一条", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [{ kind: "numberline", intervals: "bad" }] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toBeUndefined();
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_INVALID_PLOT");
  });
});

describe("knowledge：直角坐标系事实", () => {
  const cartesian = {
    kind: "cartesian",
    label: "y = x²",
    xMin: -3,
    xMax: 3,
    curves: [{ kind: "polynomial", coefficients: [0, 0, 1] }],
  };

  it("保留函数图像事实", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, plots: [cartesian] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toEqual([cartesian]);
  });
});
