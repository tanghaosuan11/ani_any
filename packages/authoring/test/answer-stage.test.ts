import { describe, expect, it } from "vitest";
import type { KnowledgePack, SourceBundle } from "@aniany/contracts";
import { defineAnswerStage } from "../src/answer";

const knowledge: KnowledgePack = {
  id: "kp-1",
  concepts: [],
  claims: [
    {
      id: "c1",
      text: "价格上涨会降低需求量",
      evidenceRefs: ["doc-1-p2"],
      confidence: "high",
      verification: "verified",
      modality: "text",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: { intent: "summarize", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "价格上涨通常降低需求量。", explanation: ["需求曲线向下倾斜。"], confidence: "medium" },
  modelProvenance: { provider: "p", model: "m", promptVersion: "1" },
};

const source: SourceBundle = {
  id: "src-1",
  request: { document: { id: "doc-1", title: "供需", format: "markdown", text: "# 供需关系\n\n价格上涨时，需求量通常下降。" }, language: "zh" },
  assets: [],
  readings: [],
  spans: [
    {
      id: "doc-1-p2",
      kind: "stem",
      label: "供需关系",
      text: "价格上涨时，需求量通常下降。",
      origin: { kind: "document", documentRef: "doc-1", blockRef: "doc-1-p2" },
      start: 12,
      end: 25,
    },
  ],
  diagnostics: [],
};

describe("answer：文本回答", () => {
  it("把结论、要点和引用整理成 Answer", async () => {
    const out = await defineAnswerStage().execute(undefined as never, { knowledge });
    if (out.status !== "succeeded") throw new Error("answer 失败");
    expect(out.output.blocks).toEqual([
      { type: "paragraph", text: "价格上涨通常降低需求量。" },
      { type: "list", items: ["需求曲线向下倾斜。"] },
    ]);
    expect(out.output.citations).toEqual([{ sourceRef: "doc-1-p2" }]);
    expect(out.output.confidence).toBe("medium");
  });

  it("有 source 时引用带标题与原文", async () => {
    const out = await defineAnswerStage().execute(undefined as never, { knowledge, source });
    if (out.status !== "succeeded") throw new Error("answer 失败");
    expect(out.output.citations).toEqual([
      {
        sourceRef: "doc-1-p2",
        label: "供需关系",
        quote: "价格上涨时，需求量通常下降。",
        documentRef: "doc-1",
        documentTitle: "供需",
        start: 12,
        end: 25,
      },
    ]);
  });

  it("没有结论时退到 claims 列表", async () => {
    const out = await defineAnswerStage().execute(undefined as never, {
      knowledge: { ...knowledge, conclusion: undefined },
    });
    if (out.status !== "succeeded") throw new Error("answer 失败");
    expect(out.output.blocks).toEqual([{ type: "list", items: ["价格上涨会降低需求量"] }]);
  });
});
