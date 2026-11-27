import { describe, expect, it } from "vitest";
import type { SourceBundle } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { defineKnowledgeStage } from "../src/knowledge";
import { segmentSource } from "../src/segment";

const QUESTION = "为什么天空是蓝色的？";

function source(): SourceBundle {
  return {
    id: "src",
    request: { question: QUESTION, language: "zh" },
    assets: [],
    readings: [],
    spans: [],
    diagnostics: [],
  };
}

const extraction = {
  concepts: [],
  claims: [
    { id: "c1", text: "短波散射更强", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
  ],
  relations: [],
  uncertainties: [],
  frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "瑞利散射", explanation: ["短波散射更强"], explanationClaimRefs: [["c1"]] },
};

const units = {
  schemaVersion: "explanation-units/1",
  units: [{ id: "u1", text: "短波散射更强", claimRefs: ["c1"], relationRefs: [] }],
};

describe("knowledge：可选 explanationUnits", () => {
  it("开启后第二次调用生成 units", async () => {
    let calls = 0;
    const chat = new ScriptedChatModel("t", () => (++calls === 1 ? extraction : units));
    const out = await defineKnowledgeStage({ chat, explanationUnits: true }).execute(undefined as never, { source: source() });
    expect(calls).toBe(2);
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.explanationUnits).toEqual(units.units);
    expect(out.output.modelProvenance.explanationUnitsPromptVersion).toBe("a1/4");
  });

  it("units 引用不合格时降级", async () => {
    let calls = 0;
    const bad = { schemaVersion: "explanation-units/1", units: [{ id: "u1", text: "坏引用", claimRefs: ["ghost"], relationRefs: [] }] };
    const chat = new ScriptedChatModel("t", () => (++calls === 1 ? extraction : bad));
    const out = await defineKnowledgeStage({ chat, explanationUnits: true }).execute(undefined as never, { source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.explanationUnits).toBeUndefined();
    expect(out.diagnostics.map((item) => item.code)).toContain("KNOWLEDGE_UNITS_INVALID");
  });

  it("丢失 draft 依据时降级", async () => {
    let calls = 0;
    const dropped = { schemaVersion: "explanation-units/1", units: [{ id: "u1", text: "合并后", claimRefs: [], relationRefs: [] }] };
    const chat = new ScriptedChatModel("t", () => (++calls === 1 ? extraction : dropped));
    const out = await defineKnowledgeStage({ chat, explanationUnits: true }).execute(undefined as never, { source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.explanationUnits).toBeUndefined();
    expect(out.diagnostics.map((item) => item.code)).toContain("KNOWLEDGE_UNITS_DRAFT_REFS_DROPPED");
  });

  it("解释引用未知 claim 被过滤", async () => {
    const bad = {
      ...extraction,
      conclusion: { ...extraction.conclusion, explanationClaimRefs: [["ghost", "c1"]] },
    };
    const chat = new ScriptedChatModel("t", () => bad);
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.conclusion?.explanationClaimRefs).toEqual([["c1"]]);
    expect(out.diagnostics.map((item) => item.code)).toContain("KNOWLEDGE_UNKNOWN_EXPLANATION_CLAIM");
  });

  it("选择题不生成 units", async () => {
    let calls = 0;
    const question = "下列选项正确的是? A 甲 B 乙";
    const chat = new ScriptedChatModel("t", () => (++calls, extraction));
    const out = await defineKnowledgeStage({ chat, explanationUnits: true }).execute(undefined as never, {
      source: {
        ...source(),
        request: { question, language: "zh" },
        spans: segmentSource(question, { kind: "question" }),
      },
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(calls).toBe(1);
    expect(out.output.explanationUnits).toBeUndefined();
  });

  it("关闭时不生成 units", async () => {
    let calls = 0;
    const chat = new ScriptedChatModel("t", () => (++calls === 1 ? extraction : units));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    expect(calls).toBe(1);
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.explanationUnits).toBeUndefined();
  });
});
