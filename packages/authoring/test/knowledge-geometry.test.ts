import { describe, expect, it } from "vitest";
import type { SourceBundle } from "@aniany/contracts";
import type { ChatModel } from "@aniany/models";
import { ScriptedChatModel } from "@aniany/models";
import { attachGeometry } from "../src/content-model-assessments";
import { defineKnowledgeStage } from "../src/knowledge";

const source: SourceBundle = {
  id: "src",
  request: { question: "直角三角形两直角边为 3 和 4，求斜边", language: "zh" },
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
  frame: { intent: "solve", contentKind: "computed", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "5" },
};

const geometry = {
  viewBox: { width: 400, height: 300 },
  points: [
    { id: "A", x: 40, y: 40, label: "A" },
    { id: "B", x: 340, y: 40, label: "B" },
    { id: "C", x: 40, y: 240, label: "C" },
  ],
  segments: [
    { from: "A", to: "B", label: "3" },
    { from: "C", to: "A", label: "4" },
    { from: "C", to: "B", label: "5" },
  ],
};

describe("knowledge：几何事实", () => {
  it("保留可画的几何事实", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, geometry: [geometry] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry).toEqual([geometry]);
    expect(out.diagnostics).toEqual([]);
  });

  it("结构不合格只丢这一条", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, geometry: [{ points: "bad" }] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry).toBeUndefined();
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_INVALID_GEOMETRY");
  });

  it("没有可画内容时丢弃", async () => {
    const chat = new ScriptedChatModel("t", () => ({ ...base, geometry: [{ points: geometry.points }] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry).toBeUndefined();
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_GEOMETRY_EMPTY");
  });

  it("主抽取漏掉几何时补抽一次", async () => {
    let calls = 0;
    const chat: ChatModel = {
      id: "m",
      model: "m",
      promptVersion: "1",
      generate: async () => {
        calls++;
        const output = calls === 1 ? base : { geometry };
        return { text: JSON.stringify(output), parsed: output, model: "m" };
      },
    };
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(calls).toBe(2);
    expect(out.output.geometry).toEqual([geometry]);
    expect(out.diagnostics.map((d) => d.code)).toContain("KNOWLEDGE_GEOMETRY_FALLBACK");
  });

  it("最多保留 1 个", async () => {
    const second = { ...geometry, points: [{ id: "A", x: 0, y: 0 }], segments: [{ from: "A", to: "A" }] };
    const chat = new ScriptedChatModel("t", () => ({ ...base, geometry: [geometry, second] }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry).toHaveLength(1);
  });
});

describe("content-model：绑定几何事实", () => {
  it("挂到结论步骤并补 id / stepRef", () => {
    const steps = [{ id: "step-1", kind: "given" as const }, { id: "step-2", kind: "conclusion" as const }];
    expect(attachGeometry([{ ...geometry, attach: "conclusion" }], steps)).toEqual([{ ...geometry, id: "geometry-1", stepRef: "step-2" }]);
  });
});
