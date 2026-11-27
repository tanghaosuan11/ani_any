import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { procedureStepRecipe, type ProcedureStepProps } from "../src/index";

const ctx = (maxWidth?: number) => ({
  entityId: "s1:step",
  ref: (localId: string) => (localId === "root" ? "s1:step" : `s1:step#${localId}`),
  ...(maxWidth !== undefined ? { maxWidth } : {}),
});

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

function dotFills(node: KernelNode): string[] {
  if (node.kind === "leaf") {
    if (!node.id?.includes("#dot-") || node.shape.kind !== "rect") return [];
    return node.paint.flatMap((paint) => (paint.kind === "fill" ? [paint.token] : []));
  }
  if (node.kind === "transform") return dotFills(node.child);
  return node.children.flatMap(dotFills);
}

const PROPS: ProcedureStepProps = {
  title: "打出同色或同数字的牌",
  detail: "没有可出的牌就摸一张，摸到能出立即打",
  kind: "step",
  index: 2,
  total: 5,
};

describe("当前步骤卡（visual.procedure-step）", () => {
  it("包含角标、种类、标题与详情", () => {
    const all = texts(procedureStepRecipe().expand(PROPS, ctx()));
    expect(all).toContain("第 2 / 5 步");
    expect(all).toContain("步骤");
    expect(all).toContain("打出同色或同数字的牌");
    expect(all).toContain("没有可出的牌就摸一张，摸到能出立即打");
  });

  it("compact 只显示标题", () => {
    const all = texts(procedureStepRecipe().expand({ ...PROPS, compact: true }, ctx()));
    expect(all).toContain("打出同色或同数字的牌");
    expect(all).not.toContain("没有可出的牌就摸一张，摸到能出立即打");
  });

  it("解题模式使用已知与结论措辞", () => {
    expect(texts(procedureStepRecipe().expand({ ...PROPS, mode: "solve", kind: "given" }, ctx()))).toContain("已知");
    expect(texts(procedureStepRecipe().expand({ ...PROPS, mode: "solve", kind: "result" }, ctx()))).toContain("结论");
  });

  it("进度点按当前步着色", () => {
    const fills = dotFills(procedureStepRecipe().expand({ ...PROPS, index: 3, total: 5 }, ctx()));
    expect(fills).toEqual(["accent.primary", "accent.primary", "accent.highlight", "fill.soft", "fill.soft"]);
  });

  it("没有 index/total 时不画进度点", () => {
    const without = procedureStepRecipe().expand({ title: "摸牌", kind: "step" }, ctx());
    expect(dotFills(without)).toEqual([]);
  });

  it("测量与展开的底板尺寸一致", () => {
    const recipe = procedureStepRecipe();
    const size = recipe.measure!(PROPS, {})!;
    const root = recipe.expand(PROPS, ctx());
    if (root.kind !== "group") throw new Error("应为 group");
    const panel = root.children[0]!;
    if (panel.kind !== "leaf" || panel.shape.kind !== "rect") throw new Error("首个子节点应为底板");
    expect(panel.shape.size).toEqual({ width: size.width, height: size.height });
  });
});
