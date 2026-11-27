import { describe, expect, it } from "vitest";
import type { KernelNode, NumberLinePlot, RecipeContext } from "@aniany/contracts";
import { plotRecipe } from "../src/plot";

const ctx: RecipeContext = {
  entityId: "s1:n",
  ref: (localId, part) => (localId === "root" ? "s1:n" : `s1:n#${localId}${part ? `#${part}` : ""}`),
};

const plot: NumberLinePlot = {
  kind: "numberline",
  id: "p1",
  stepRef: "s1",
  variable: "x",
  label: "x > 2",
  min: -1,
  max: 5,
  intervals: [{ from: 2, to: 5, fromClosed: false, toClosed: true }],
  points: [{ value: 4, label: "4", closed: true }],
};

function walk(node: KernelNode, visit: (node: KernelNode) => void): void {
  visit(node);
  if (node.kind === "group") node.children.forEach((child) => walk(child, visit));
  else if (node.kind === "transform") walk(node.child, visit);
}

describe("plot 组件（数轴）", () => {
  it("声明 plot 能力并给出画布尺寸", () => {
    const recipe = plotRecipe();
    expect(recipe.implements).toContain("visual.plot");
    expect(recipe.semanticCategory).toBe("plot");
    expect(recipe.measure!(plot)).toEqual({ width: 640, height: 176 });
  });

  it("坐标轴、刻度、端点与点都展开", () => {
    const tree = plotRecipe().expand(plot, ctx);
    const ids: string[] = [];
    const texts: string[] = [];
    const paths: string[] = [];
    walk(tree, (node) => {
      if ((node.kind === "leaf" || node.kind === "group") && node.id) ids.push(node.id);
      if (node.kind === "leaf" && node.shape.kind === "text") texts.push(node.shape.runs.map((run) => run.text).join(""));
      if (node.kind === "leaf" && node.shape.kind === "path") paths.push(node.shape.d);
    });
    expect(ids).toEqual(expect.arrayContaining(["s1:n#tick-0", "s1:n#segment-0", "s1:n#point-0"]));
    expect(texts).toEqual(expect.arrayContaining(["x > 2", "x", "4"]));
    expect(paths.some((d) => d.includes("NaN"))).toBe(false);
  });

  it("开区间端点用背景色填充 + 描边，闭区间端点实心", () => {
    const tree = plotRecipe().expand(plot, ctx);
    const endpoints: KernelNode[] = [];
    walk(tree, (node) => {
      if (node.kind === "leaf" && node.shape.kind === "path" && node.shape.d.includes("A7 7")) endpoints.push(node);
    });
    // 区间两个端点 + 一个点。
    expect(endpoints).toHaveLength(3);
    const paints = endpoints.map((node) => (node.kind === "leaf" ? node.paint : []));
    expect(paints.some((paint) => paint.some((item) => item.kind === "fill" && item.token === "canvas.background"))).toBe(true);
    expect(paints.some((paint) => paint.some((item) => item.kind === "fill" && item.token === "accent.primary"))).toBe(true);
  });
});

describe("plot 组件（直角坐标系）", () => {
  const cartesian = {
    kind: "cartesian" as const,
    id: "p2",
    stepRef: "s1",
    variable: "x",
    label: "y = x²",
    xMin: -3,
    xMax: 3,
    curves: [{ kind: "polynomial" as const, coefficients: [0, 0, 1] }],
  };

  it("measure 给出坐标系画布尺寸", () => {
    expect(plotRecipe().measure!(cartesian)).toEqual({ width: 640, height: 440 });
  });

  it("展开坐标轴、刻度与曲线，路径没有 NaN", () => {
    const tree = plotRecipe().expand(cartesian, ctx);
    const ids: string[] = [];
    const texts: string[] = [];
    const paths: string[] = [];
    walk(tree, (node) => {
      if ((node.kind === "leaf" || node.kind === "group") && node.id) ids.push(node.id);
      if (node.kind === "leaf" && node.shape.kind === "text") texts.push(node.shape.runs.map((run) => run.text).join(""));
      if (node.kind === "leaf" && node.shape.kind === "path") paths.push(node.shape.d);
    });
    expect(ids).toEqual(expect.arrayContaining(["s1:n#curve-0-0", "s1:n#xtick-1", "s1:n#ytick-1"]));
    expect(texts).toEqual(expect.arrayContaining(["y = x²", "x", "y"]));
    expect(paths.some((d) => d.includes("NaN"))).toBe(false);
  });

  it("有理函数在奇点处出现多条曲线段", () => {
    const tree = plotRecipe().expand(
      { ...cartesian, label: "y = 1/x", yMin: -6, yMax: 6, curves: [{ kind: "rational", numerator: [1], denominator: [0, 1] }] },
      ctx
    );
    const curveIds: string[] = [];
    walk(tree, (node) => {
      if (node.kind === "group" && node.id?.includes("curve-0-")) curveIds.push(node.id);
    });
    expect(curveIds.length).toBeGreaterThanOrEqual(2);
  });
});
