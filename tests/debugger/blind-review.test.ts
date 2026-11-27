import { describe, expect, it } from "vitest";
import { buildBlindReview } from "../../scripts/lib/blind-review";

describe("A0/A1 盲评", () => {
  it("盲评页隐藏方案来源", () => {
    const { markdown } = buildBlindReview({ runId: "run-x", question: "题", a0: ["基线解释"], a1: ["实验解释"] });
    expect(markdown).not.toContain("方案 A0");
    expect(markdown).not.toContain("方案 A1");
  });

  it("key 记录 X/Y 来源", () => {
    const { pair } = buildBlindReview({ runId: "run-x", question: "题", a0: ["基线解释"], a1: ["实验解释"] });
    expect([pair.x, pair.y].sort()).toEqual(["a0", "a1"]);
  });
});
