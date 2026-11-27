import { describe, expect, it } from "vitest";
import { segmentSource } from "../src/segment";

const Q = { kind: "question" as const };
const LAW =
  "天一市中级法院二审裁定驳回高某上诉，维持原判。此后，天一市中院决定对高某诈骗案再审，关于本案处理，下列选项正确的是? " +
  "A 若本案有重大社会影响，天一市中级法院重审时可由审判员和人民陪审员组成七人合议庭 B 天一市中级法院应另行组成合议庭进行审理 " +
  "C 只有检察院一并提起再审抗诉的，天一市中级法院重审后才能对高某判决十年以上有期徒刑 D 本案再审可由天一市中级法院院长决定启动";

describe("原文切分", () => {
  it("选择题片段与原文下标一致", () => {
    const spans = segmentSource(LAW, Q);
    const options = spans.filter((s) => s.kind === "option");
    expect(options.map((s) => s.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[1]!.text).toBe("天一市中级法院应另行组成合议庭进行审理");
    expect(spans.find((s) => s.id === "stem")!.text.endsWith("下列选项正确的是?")).toBe(true);
    expect(spans.filter((s) => s.kind === "sentence").map((s) => s.text)).toEqual(["天一市中级法院二审裁定驳回高某上诉，维持原判。", "此后，天一市中院决定对高某诈骗案再审，关于本案处理，下列选项正确的是?"]);
    for (const s of spans) expect(LAW.slice(s.start, s.end)).toBe(s.text);
  });

  it("正文里的「A错误」「C项」不被当成选项标记", () => {
    const spans = segmentSource("本题A错误，C项也不对。", Q);
    expect(spans.some((s) => s.kind === "option")).toBe(false);
  });

  it("支持「A.」「（B）」等标记写法", () => {
    const spans = segmentSource("下列说法正确的是：A. 甲 （B）乙 C、丙", Q);
    expect(spans.filter((s) => s.kind === "option").map((s) => [s.label, s.text])).toEqual([
      ["A", "甲"],
      ["B", "乙"],
      ["C", "丙"],
    ]);
  });

  it("非选择题：只有题干与分句", () => {
    const spans = segmentSource("解方程 2x + 3 = 7", Q);
    expect(spans.map((s) => s.kind)).toEqual(["stem", "sentence"]);
  });

  it("同输入同结果，prefix 区分来源", () => {
    expect(segmentSource(LAW, Q)).toEqual(segmentSource(LAW, Q));
    expect(segmentSource("甲。乙。", { kind: "reading", readingRef: "r1", blockIndex: 0 }, "r1-0-")[0]!.id).toBe("r1-0-stem");
  });
});
