import { describe, expect, it } from "vitest";
import { defineSourceStage } from "../src/source";
import { segmentDocument } from "../src/segment-document";

const text = "# 供需关系\n\n价格上涨时，需求量通常下降。\n\n供给量通常上升。";

describe("source：文档输入", () => {
  it("按空行切段并保留文档来源", async () => {
    const stage = defineSourceStage();
    const result = await stage.execute(undefined as never, {
      document: { id: "doc-1", title: "经济学", text, format: "markdown" },
      language: "zh",
    });
    if (result.status !== "succeeded") throw new Error("source 失败");
    expect(result.output.spans?.map((span) => span.text)).toEqual([
      "# 供需关系",
      "价格上涨时，需求量通常下降。",
      "供给量通常上升。",
    ]);
    expect(result.output.spans?.[0]?.origin).toMatchObject({ kind: "document", documentRef: "doc-1" });
    expect(result.output.spans?.[0]?.label).toBe("供需关系");
  });

  it("问题和文档都为空时失败", async () => {
    const result = await defineSourceStage().execute(undefined as never, { language: "zh" });
    expect(result.status).toBe("failed");
    if (result.status === "failed") expect(result.failure.code).toBe("INPUT_INVALID");
  });

  it("切段保留原文偏移", () => {
    const spans = segmentDocument(text, "doc-2");
    expect(spans[0]?.start).toBe(0);
    expect(text.slice(spans[1]!.start, spans[1]!.end)).toBe(spans[1]!.text);
  });

  it("Markdown 标题写入章节引用", () => {
    const doc = "# 供需\n\n总述。\n\n## 需求\n\n价格上涨时，需求量下降。\n\n### 例外\n\n吉芬商品可能例外。";
    const spans = segmentDocument(doc, "doc-3");
    expect(spans.map((span) => [span.id, span.label, span.origin.chapterRef, span.origin.sectionRef])).toEqual([
      ["doc-3-p1", "供需", "doc-3-h1", undefined],
      ["doc-3-p2", "供需", "doc-3-h1", undefined],
      ["doc-3-p3", "需求", "doc-3-h1", "doc-3-h2"],
      ["doc-3-p4", "需求", "doc-3-h1", "doc-3-h2"],
      ["doc-3-p5", "例外", "doc-3-h1", "doc-3-h3"],
      ["doc-3-p6", "例外", "doc-3-h1", "doc-3-h3"],
    ]);
  });
});
