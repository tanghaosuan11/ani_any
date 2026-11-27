import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { comparisonRecipe, type ComparisonProps } from "../src/index";

const ctx = (maxWidth?: number) => ({
  entityId: "s1:compare",
  ref: (localId: string) => (localId === "root" ? "s1:compare" : `s1:compare#${localId}`),
  ...(maxWidth !== undefined ? { maxWidth } : {}),
});

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

const PROPS: ComparisonProps = {
  dimensions: ["能量密度", "成本", "安全性"],
  columns: [
    { id: "li", title: "锂电池", points: ["优势：能量密度高", "短板：成本较高"] },
    { id: "lead", title: "铅酸电池", points: ["优势：成本低", "短板：能量密度低"] },
  ],
  footer: "按应用场景权衡。",
};

describe("对比栏（visual.compare）", () => {
  it("包含维度、对象栏与底注", () => {
    const all = texts(comparisonRecipe().expand(PROPS, ctx()));
    expect(all.join("")).toContain("能量密度  ·  成本  ·  安全性");
    expect(all).toContain("锂电池");
    expect(all.join("")).toContain("短板：成本较高");
    expect(all).toContain("按应用场景权衡。");
  });

  it("每栏显示对象序号", () => {
    const all = texts(comparisonRecipe().expand(PROPS, ctx()));
    expect(all).toContain("对象 1 / 2");
    expect(all).toContain("对象 2 / 2");
  });

  it("维度模式按行列对齐", () => {
    const all = texts(
      comparisonRecipe().expand(
        { ...PROPS, mode: "dimensions", values: [["高", "低"], ["较高", "低"], ["较高", ""]] },
        ctx()
      )
    );
    expect(all).toEqual(expect.arrayContaining(["能量密度", "成本", "安全性", "高", "低", "—"]));
    expect(all).toContain("对象 1 / 2");
    expect(all).toContain("— 表示缺少该维度事实");
    expect(comparisonRecipe().parts!({ ...PROPS, mode: "dimensions", rowFocus: true, values: [["高", "低"], ["较高", "低"], ["较高", ""]] }).map((part) => part.name)).toEqual(
      expect.arrayContaining(["row-label-0", "row-0-li", "row-0-lead", "row-1-li", "row-1-lead"])
    );
  });

  it("matrix 模式保留优势与短板", () => {
    const all = texts(comparisonRecipe().expand({ ...PROPS, mode: "matrix" }, ctx()));
    expect(all).toContain("优势");
    expect(all).toContain("短板");
    expect(all.join("")).toContain("能量密度高");
  });

  it("维度、每栏与底注可寻址", () => {
    expect(comparisonRecipe().parts!(PROPS).map((part) => part.name)).toEqual(["dimensions", "column-li", "column-lead", "footer"]);
  });

  it("底注增加高度", () => {
    const recipe = comparisonRecipe();
    const withFooter = recipe.measure!(PROPS, { maxWidth: 1200 })!.height;
    const without = recipe.measure!({ ...PROPS, footer: undefined }, { maxWidth: 1200 })!.height;
    expect(withFooter).toBeGreaterThan(without);
  });
});
