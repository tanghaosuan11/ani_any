import { describe, expect, it } from "vitest";
import type { SourceBundle } from "@aniany/contracts";
import { ScriptedChatModel, type ChatRequest } from "@aniany/models";
import { defineKnowledgeStage } from "../src/knowledge";
import { segmentSource } from "../src/segment";

const QUESTION = "下列选项正确的是? A 甲说法 B 乙说法";

function source(): SourceBundle {
  return {
    id: "src",
    request: { question: QUESTION, language: "zh" },
    assets: [],
    readings: [],
    spans: segmentSource(QUESTION, { kind: "question" }),
    diagnostics: [],
  };
}

const extraction = {
  concepts: [],
  claims: [{ id: "c1", text: "B 正确", evidenceRefs: ["opt-B"], confidence: "high", verification: "verified", modality: "text" }],
  relations: [],
  uncertainties: [],
  frame: { intent: "solve", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "B" },
  assessments: [
    { spanId: "opt-A", verdict: "incorrect", quote: "甲说法", reason: "不符合规定" },
    { spanId: "opt-B", verdict: "correct", quote: "乙说法", reason: "符合规定" },
    { spanId: "opt-Z", verdict: "incorrect", reason: "编造的片段" },
  ],
};

describe("knowledge：原文片段与逐项评判", () => {
  it("prompt 带上原文片段", async () => {
    let seen: ChatRequest | undefined;
    const chat = new ScriptedChatModel("t", (req) => ((seen = req), extraction));
    await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    const input = JSON.parse(seen!.user) as { spans: Array<{ id: string; label?: string }> };
    expect(input.spans.map((s) => s.id)).toEqual(["stem", "stem-1", "opt-A", "opt-B"]);
    expect(input.spans.find((s) => s.id === "opt-B")?.label).toBe("B");
  });

  it("prompt 要求实时问题说明限制", async () => {
    let seen: ChatRequest | undefined;
    const chat = new ScriptedChatModel("t", (req) => ((seen = req), extraction));
    await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    expect(seen!.system).toContain("无法获取实时数据");
  });

  it("warning 不确定项压低高置信", async () => {
    const chat = new ScriptedChatModel("t", () => ({
      ...extraction,
      conclusion: { ...extraction.conclusion, confidence: "high" as const },
      uncertainties: [{ id: "u1", note: "版本差异未确认", severity: "warning" as const }],
    }));
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    if (out.status !== "succeeded") throw new Error("knowledge 失败");
    expect(out.output.conclusion?.confidence).toBe("medium");
    expect(out.diagnostics.some((d) => d.code === "KNOWLEDGE_CONFIDENCE_CAPPED")).toBe(true);
  });

  it("选择题切换到快模型", async () => {
    let normal = 0;
    let fast = 0;
    const chat = new ScriptedChatModel("normal", () => (normal++, extraction));
    const fastChat = new ScriptedChatModel("fast", () => (fast++, extraction));
    await defineKnowledgeStage({ chat, fastChat }).execute(undefined as never, { source: source() });
    expect(fast).toBe(1);
    expect(normal).toBe(0);
  });

  it("评判指向不存在的片段时丢弃并记诊断，其余原样保留", async () => {
    const chat = new ScriptedChatModel("t", () => extraction);
    const out = await defineKnowledgeStage({ chat }).execute(undefined as never, { source: source() });
    if (out.status !== "succeeded") throw new Error("knowledge 失败");
    expect(out.output.assessments?.map((a) => a.spanId)).toEqual(["opt-A", "opt-B"]);
    expect(out.diagnostics.map((d) => d.code)).toEqual(["KNOWLEDGE_UNKNOWN_SPAN"]);
  });

  it("没有原文片段时 prompt 输入不含 spans", async () => {
    let seen: ChatRequest | undefined;
    const chat = new ScriptedChatModel("t", (req) => ((seen = req), { ...extraction, assessments: undefined }));
    await defineKnowledgeStage({ chat }).execute(undefined as never, { source: { ...source(), spans: undefined } });
    expect(JSON.parse(seen!.user)).not.toHaveProperty("spans");
  });
});
