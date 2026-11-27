import { describe, expect, it } from "vitest";
import { resolveQuote, toBlockAnchor } from "../src/anchor";
import { segmentSource } from "../src/segment";

const spans = segmentSource(
  "关于本案处理，下列选项正确的是? A 若本案有重大社会影响，可由审判员和人民陪审员组成七人合议庭 B 天一市中级法院应另行组成合议庭进行审理",
  { kind: "question" }
);
const codes = (r: ReturnType<typeof resolveQuote>) => r.diagnostics.map((d) => d.code);

describe("引用 → 锚点", () => {
  it("指定片段内精确匹配：返回片段内区间，无诊断", () => {
    const r = resolveQuote(spans, { spanId: "opt-B", quote: "另行组成合议庭" });
    const b = spans.find((s) => s.id === "opt-B")!;
    expect(r.anchor).toMatchObject({ spanId: "opt-B", exact: true });
    expect(b.text.slice(r.anchor!.start, r.anchor!.end)).toBe("另行组成合议庭");
    expect(r.diagnostics).toEqual([]);
  });

  it("空白 / 全半角标点差异：规范化匹配，区间对应原文", () => {
    const r = resolveQuote(spans, { spanId: "opt-A", quote: "重大社会影响,可由审判员" });
    const a = spans.find((s) => s.id === "opt-A")!;
    expect(a.text.slice(r.anchor!.start, r.anchor!.end)).toBe("重大社会影响，可由审判员");
    expect(codes(r)).toEqual(["ANCHOR_FUZZY"]);
  });

  it("片段 id 写错时纠正到正确片段", () => {
    const r = resolveQuote(spans, { spanId: "opt-A", quote: "另行组成合议庭" });
    expect(r.anchor?.spanId).toBe("opt-B");
    expect(codes(r)).toEqual(["ANCHOR_SPAN_CORRECTED"]);
  });

  it("原话找不到时降级为整段", () => {
    const whole = resolveQuote(spans, { spanId: "opt-B", quote: "原文里没有的话" });
    expect(whole.anchor).toMatchObject({ spanId: "opt-B", start: 0, exact: false });
    expect(codes(whole)).toEqual(["ANCHOR_QUOTE_NOT_FOUND"]);
    const none = resolveQuote(spans, { spanId: "opt-Z", quote: "原文里没有的话" });
    expect(none.anchor).toBeUndefined();
    expect(codes(none)).toEqual(["ANCHOR_UNKNOWN_SPAN", "ANCHOR_UNRESOLVED"]);
  });

  it("只给片段 id：锚定整段（精确）", () => {
    expect(resolveQuote(spans, { spanId: "opt-A" }).anchor).toMatchObject({ spanId: "opt-A", start: 0, exact: true });
  });
});

describe("锚点换算到块", () => {
  const text = "甲被判刑。二审维持原判。下列说法正确的是？ A 可以加刑 B 应另行组成合议庭";
  const all = segmentSource(text, { kind: "question" });

  it("分句内的区间换算到题干整段：同一段文字", () => {
    const r = resolveQuote(all, { spanId: "stem-2", quote: "维持原判" });
    const lifted = toBlockAnchor(all, r.anchor!);
    const stem = all.find((s) => s.id === "stem")!;
    expect(lifted).toMatchObject({ spanId: "stem", exact: true });
    expect(stem.text.slice(lifted.start, lifted.end)).toBe("维持原判");
  });

  it("选项 / 题干本身就是块：原样返回", () => {
    const anchor = { spanId: "opt-B", start: 1, end: 3, exact: true };
    expect(toBlockAnchor(all, anchor)).toBe(anchor);
  });
});
