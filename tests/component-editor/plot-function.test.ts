import { describe, expect, it } from "vitest";
import type { PlotCurve } from "@aniany/contracts";
import { curveExpression, parsePlotFunction } from "../../apps/component-editor/src/plot-function";

function pointCurves(input: string) {
  const parsed = parsePlotFunction(input, { xMin: -5, xMax: 5 });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.result.curves as Array<Extract<PlotCurve, { kind: "points" }>>;
}

describe("坐标图的函数表达式", () => {
  it("解析二次函数并保留表达式", () => {
    const curves = pointCurves("y = x^2");
    expect(curves[0]?.label).toBe("y = x^2");
    const nearTwo = curves[0]!.points.find((point) => Math.abs(point.x - 2) < 0.02);
    expect(nearTwo?.y).toBeCloseTo(4, 1);
  });

  it("解析一次函数的线性关系", () => {
    const curves = pointCurves("2x + 1");
    const first = curves[0]!.points[0]!;
    expect(first.y).toBeCloseTo(2 * first.x + 1, 8);
  });

  it("反比例函数在零点断开", () => {
    const curves = pointCurves("1/x");
    expect(curves.length).toBeGreaterThan(1);
  });

  it("三角函数可解析", () => {
    const curves = pointCurves("sin(x)");
    const first = curves[0]!.points[0]!;
    expect(first.y).toBeCloseTo(Math.sin(first.x), 8);
  });

  it("支持 x = f(y)", () => {
    const parsed = parsePlotFunction("x = y^2", {});
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.result.title).toBe("x = y^2");
  });

  it("支持隐式方程", () => {
    const parsed = parsePlotFunction("x^2 + y^2 = 1", { xMin: -2, xMax: 2, yMin: -2, yMax: 2 });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.result.curves.length).toBeGreaterThan(0);
  });

  it("非法表达式给出错误", () => {
    expect(parsePlotFunction("x++", {}).ok).toBe(false);
  });

  it("结构化曲线可回填表达式", () => {
    expect(curveExpression([{ kind: "polynomial", coefficients: [0, 0, 1] }])).toBe("x^2");
    expect(curveExpression([{ kind: "log", base: 2 }])).toBe("log2(x)");
  });
});

describe("隐式方程要等比坐标轴", () => {
  it("圆的方程标记 equal", () => {
    const parsed = parsePlotFunction("x^2 + y^2 = 1", {});
    expect(parsed.ok && parsed.result.aspect).toBe("equal");
  });

  it("显式函数不标记", () => {
    const parsed = parsePlotFunction("y = x^2", {});
    expect(parsed.ok && parsed.result.aspect).toBeUndefined();
  });

  it("x = f(y) 以 y 轴为准", () => {
    const parsed = parsePlotFunction("x = y^2", {});
    expect(parsed.ok && parsed.result.aspectAxis).toBe("y");
  });
});
