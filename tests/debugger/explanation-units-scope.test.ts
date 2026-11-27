import { describe, expect, it } from "vitest";
import { shouldGenerateExplanationUnits } from "../../scripts/lib/explanation-units-scope";

describe("units 生成范围", () => {
  it("求解器与计算题跳过 units", () => {
    const solver = { claims: (question: string) => question.includes("解方程") };
    expect(shouldGenerateExplanationUnits(solver, "解方程 2x + 3 = 7")).toBe(false);
    expect(shouldGenerateExplanationUnits({}, "计算 2 + 2")).toBe(false);
  });

  it("narrative 题保留 units", () => {
    expect(shouldGenerateExplanationUnits({}, "为什么天空是蓝色的？")).toBe(true);
  });
});
