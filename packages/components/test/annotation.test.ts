import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { annotationRecipe, type AnnotationShape } from "../src/index";

const ctx = (targets?: Array<{ x: number; y: number; width: number; height: number }>) => ({
  entityId: "s1:mark",
  ref: (localId: string) => (localId === "root" ? "s1:mark" : `s1:mark#${localId}`),
  ...(targets ? { targets } : {}),
});

const ONE_LINE = [{ x: 0, y: 0, width: 200, height: 40 }];
const TWO_LINES = [
  { x: 120, y: 0, width: 300, height: 40 },
  { x: 0, y: 56, width: 80, height: 40 },
];

function strokes(node: KernelNode) {
  if (node.kind !== "group") throw new Error("应为 group");
  return node.children.map((child) => {
    if (child.kind !== "leaf" || child.shape.kind !== "path") throw new Error("应为路径叶子");
    const stroke = child.paint.find((p) => p.kind === "stroke");
    if (!stroke || stroke.kind !== "stroke") throw new Error("应有描边");
    return { d: child.shape.d, stroke };
  });
}

describe("标注组件（visual.annotation）", () => {
  it("每个位置框一条路径", () => {
    const recipe = annotationRecipe();
    const size = recipe.measure!({ shape: "underline" }, { targets: TWO_LINES })!;
    expect(size).toEqual({ width: 420, height: 96, strokeLength: 300 });
    expect(strokes(recipe.expand({ shape: "underline" }, ctx(TWO_LINES)))).toHaveLength(2);
  });

  it("虚线周期等于测得的描边长度", () => {
    const recipe = annotationRecipe();
    for (const shape of ["box", "underline", "strike", "wave", "circle", "tick", "cross"] as AnnotationShape[]) {
      const length = recipe.measure!({ shape }, { targets: ONE_LINE })!.strokeLength!;
      expect(length).toBeGreaterThan(0);
      for (const s of strokes(recipe.expand({ shape }, ctx(ONE_LINE)))) expect(s.stroke.dash).toEqual([length, length]);
    }
  });

  it("框比位置框大一圈", () => {
    const recipe = annotationRecipe();
    const box = strokes(recipe.expand({ shape: "box" }, ctx(ONE_LINE)))[0]!.d;
    expect(box.startsWith("M")).toBe(true);
    expect(recipe.measure!({ shape: "box" }, { targets: ONE_LINE })!.strokeLength!).toBeGreaterThan(2 * (200 + 40));
    expect(strokes(recipe.expand({ shape: "underline" }, ctx(ONE_LINE)))[0]!.d).toBe("M0 44 H200");
    expect(strokes(recipe.expand({ shape: "strike" }, ctx(ONE_LINE)))[0]!.d).toBe("M0 22 H200");
  });

  it("圈从顶部起笔，长度不小于周长", () => {
    const recipe = annotationRecipe();
    const letter = [{ x: 10, y: 0, width: 40, height: 40 }];
    expect(strokes(recipe.expand({ shape: "circle" }, ctx(letter)))[0]!.d).toBe("M30 -10 A30 30 0 1 1 30 50 A30 30 0 1 1 30 -10 Z");
    expect(recipe.measure!({ shape: "circle" }, { targets: letter })!.strokeLength!).toBeGreaterThanOrEqual(Math.ceil(2 * Math.PI * 30));
  });

  it("勾叉画在首框左侧，叉为一条路径", () => {
    const recipe = annotationRecipe();
    const label = [{ x: 100, y: 0, width: 20, height: 40 }, { x: 0, y: 56, width: 20, height: 40 }];
    const tick = strokes(recipe.expand({ shape: "tick" }, ctx(label)));
    expect(tick).toHaveLength(1);
    expect(tick[0]!.d).toBe("M54 22 L66 34 L88 6");
    const cross = strokes(recipe.expand({ shape: "cross" }, ctx(label)));
    expect(cross).toHaveLength(1);
    expect(cross[0]!.d.match(/M/g)).toHaveLength(2);
  });

  it("线宽按字面框高取比例", () => {
    const s = strokes(annotationRecipe().expand({ shape: "underline", colorToken: "accent.error" }, ctx(ONE_LINE)))[0]!;
    expect(s.stroke).toMatchObject({ token: "accent.error", width: 3.2 });
  });

  it("没有位置框：尺寸为 0、不报描边长度、不画任何东西", () => {
    const recipe = annotationRecipe();
    expect(recipe.measure!({ shape: "box" }, {})).toEqual({ width: 0, height: 0 });
    expect(strokes(recipe.expand({ shape: "box" }, ctx()))).toEqual([]);
  });
});

describe("浅底块（marker）", () => {
  const fills = (node: KernelNode) => {
    if (node.kind !== "group") throw new Error("应为 group");
    return node.children.map((child) => {
      if (child.kind !== "leaf" || child.shape.kind !== "path") throw new Error("应为路径叶子");
      return { d: child.shape.d, fill: child.paint.find((p) => p.kind === "fill") };
    });
  };

  it("是填充而不是描边", () => {
    const [first] = fills(annotationRecipe().expand({ shape: "marker", colorToken: "accent.errorSoft" }, ctx(ONE_LINE)));
    expect(first!.fill).toEqual({ kind: "fill", token: "accent.errorSoft" });
  });

  it("报描边长度（供 compile 排出现动画）", () => {
    expect(annotationRecipe().measure!({ shape: "marker" }, { targets: ONE_LINE })).toEqual({ width: 200, height: 40, strokeLength: 200 });
  });

  it("外扩一圈（按框高 12%）", () => {
    const [first] = fills(annotationRecipe().expand({ shape: "marker" }, ctx(ONE_LINE)));
    expect(first!.d).toContain("-4.8");
  });

  it("路径闭合", () => {
    const [first] = fills(annotationRecipe().expand({ shape: "marker" }, ctx(ONE_LINE)));
    expect(first!.d.endsWith("Z")).toBe(true);
  });

  it("每个位置框一块", () => {
    expect(fills(annotationRecipe().expand({ shape: "marker" }, ctx(TWO_LINES)))).toHaveLength(2);
  });
});
