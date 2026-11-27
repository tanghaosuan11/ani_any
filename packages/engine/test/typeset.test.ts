import { describe, expect, it } from "vitest";
import { mathjaxTypesetter, placeholderTypesetter } from "../src/index";

describe("typeset 占位实现", () => {
  it("latex 转成 assetRef 与 terms", () => {
    const r = placeholderTypesetter.typeset("2x = 7 - 3");
    expect(r.assetRef).toBe("formula:2x = 7 - 3");
    expect(r.terms.length).toBeGreaterThan(2); // 2x / = / 7 / - / 3
  });

  it("terms 有递增 x 的 bbox（可寻址）", () => {
    const r = placeholderTypesetter.typeset("x = 2");
    expect(r.terms[0]!.id).toBe("t0");
    expect(r.terms.every((t) => t.bbox.width > 0 && t.bbox.height > 0)).toBe(true);
  });
});

describe("typeset 压平成 path（跨端只需要几何 + 颜色）", () => {
  it("每个 term 都带可用的 d", () => {
    const r = mathjaxTypesetter.typeset("2x + 3 = 7");
    expect(r.terms.length).toBeGreaterThan(1);
    for (const term of r.terms) {
      expect(term.d, `${term.id} 应可压平`).toBeDefined();
      expect(term.d!.startsWith("M")).toBe(true);
    }
  });

  it("分数线与根号也压平", () => {
    const fraction = mathjaxTypesetter.typeset("\\frac{1}{2}").terms[0]!;
    const root = mathjaxTypesetter.typeset("\\sqrt{x}").terms[0]!;
    expect(fraction.d).toBeDefined();
    expect(fraction.d!).toContain("L"); // 分数线是 rect → 转成 L 段
    expect(root.d).toBeDefined();
  });

  it("CJK 字形 term 退回 image", () => {
    const term = mathjaxTypesetter.typeset("\\text{停}").terms[0]!;
    expect(term.d).toBeUndefined();
    expect(term.assetRef).toContain("<text");
  });
});

describe("typeset 等号对齐锚点", () => {
  it("alignX 对齐第一个等号的左边缘", () => {
    const r = mathjaxTypesetter.typeset("2x + 3 = 7");
    const eq = r.terms.find((t) => t.text === "=");
    expect(r.alignX).toBeDefined();
    expect(eq).toBeDefined();
    expect(r.alignX).toBeCloseTo(eq!.bbox.x);
    expect(r.alignX!).toBeLessThan(r.size!.width);
  });

  it("左边更长的公式，等号更靠右；没有关系符时缺省", () => {
    expect(mathjaxTypesetter.typeset("2x + 3 = 7").alignX!).toBeGreaterThan(mathjaxTypesetter.typeset("x = 2").alignX!);
    expect(mathjaxTypesetter.typeset("2x + 3").alignX).toBeUndefined();
  });

  it("有等号按等号对齐，否则首个关系符", () => {
    // 左边相同、等号后面不同：锚点都在等号处，不受后面的 < 影响。
    expect(mathjaxTypesetter.typeset("y = -1 < 0").alignX).toBeCloseTo(mathjaxTypesetter.typeset("y = -1").alignX!);
    // 等号前有 <：仍按等号（比按 < 更靠右）。
    expect(mathjaxTypesetter.typeset("0 < y = 1").alignX!).toBeGreaterThan(mathjaxTypesetter.typeset("0 < y").alignX!);
    // 没有等号：退到第一个关系符。
    expect(mathjaxTypesetter.typeset("0 < x < 1").alignX).toBeCloseTo(mathjaxTypesetter.typeset("0 < x").alignX!);
  });
});
