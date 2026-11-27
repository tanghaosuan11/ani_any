import { describe, expect, it } from "vitest";
import { NUMBER_LINE_PADDING_X, NUMBER_LINE_WIDTH, cartesianGeometry, numberLineGeometry } from "../src/plot";

describe("数轴几何", () => {
  it("刻度落在范围内，端点内缩", () => {
    const geometry = numberLineGeometry({
      kind: "numberline",
      id: "p1",
      stepRef: "s1",
      min: -2,
      max: 4,
      intervals: [{ from: 0, to: 4, fromClosed: false, toClosed: true }],
    });
    expect(geometry.min).toBe(-2);
    expect(geometry.max).toBe(4);
    expect(geometry.step).toBe(1);
    expect(geometry.ticks.map((tick) => tick.value)).toEqual([-2, -1, 0, 1, 2, 3, 4]);
    expect(geometry.xOf(-2)).toBeCloseTo(NUMBER_LINE_PADDING_X);
    expect(geometry.xOf(4)).toBeCloseTo(NUMBER_LINE_WIDTH - NUMBER_LINE_PADDING_X);
    expect(geometry.segments[0]).toMatchObject({ from: 0, to: 4, fromClosed: false, toClosed: true });
  });

  it("缺省范围由事实推导", () => {
    const geometry = numberLineGeometry({
      kind: "numberline",
      id: "p1",
      stepRef: "s1",
      intervals: [{ from: 2, fromClosed: false }],
    });
    expect(geometry.min).toBeLessThan(2);
    expect(geometry.max).toBeGreaterThan(2);
    expect(geometry.ticks.length).toBeGreaterThan(1);
    expect(geometry.segments[0]!.to).toBe(geometry.max);
  });

  it("单点也能得到有限范围，不出现 NaN", () => {
    const geometry = numberLineGeometry({
      kind: "numberline",
      id: "p1",
      stepRef: "s1",
      points: [{ value: 3 }],
    });
    expect(Number.isFinite(geometry.min)).toBe(true);
    expect(Number.isFinite(geometry.max)).toBe(true);
    expect(geometry.markers[0]).toMatchObject({ value: 3, closed: true });
  });
});

describe("直角坐标系几何", () => {
  it("二次函数采样：x/y 范围、刻度与像素映射有限", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      xMin: -3,
      xMax: 3,
      curves: [{ kind: "polynomial", coefficients: [0, 0, 1] }],
    });
    expect(geometry.xRange).toEqual({ min: -3, max: 3 });
    expect(geometry.xTicks.some((tick) => tick.value === 0)).toBe(true);
    expect(geometry.curves[0]!.segments.length).toBe(1);
    expect(geometry.curves[0]!.segments[0]!.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
    expect(geometry.yOf(0)).toBeGreaterThan(geometry.yOf(1));
  });

  it("有理函数在奇点处断成多段，不产生 NaN", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      xMin: -2,
      xMax: 2,
      yMin: -6,
      yMax: 6,
      curves: [{ kind: "rational", numerator: [1], denominator: [0, 1] }],
    });
    expect(geometry.curves[0]!.segments.length).toBeGreaterThanOrEqual(2);
    const points = geometry.curves[0]!.segments.flat();
    expect(points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });

  it("离散点直接映射", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      curves: [{ kind: "points", points: [{ x: 1, y: 2 }, { x: 2, y: 4 }] }],
    });
    expect(geometry.curves[0]!.segments[0]).toHaveLength(2);
    expect(geometry.xRange.min).toBeLessThan(1);
    expect(geometry.xRange.max).toBeGreaterThan(2);
  });
});

describe("直角坐标系：三角 / 对数", () => {
  it("sin：采样有限且 y 范围覆盖 -1～1", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      xMin: -Math.PI,
      xMax: Math.PI,
      curves: [{ kind: "trig", fn: "sin" }],
    });
    expect(geometry.yRange.min).toBeLessThanOrEqual(-1);
    expect(geometry.yRange.max).toBeGreaterThanOrEqual(1);
    expect(geometry.curves[0]!.segments.length).toBe(1);
    expect(geometry.curves[0]!.segments.flat().every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });

  it("log：x <= 0 不产生点，曲线从定义域内开始", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      xMin: -2,
      xMax: 4,
      yMin: -4,
      yMax: 4,
      curves: [{ kind: "log", base: 2 }],
    });
    const points = geometry.curves[0]!.segments.flat();
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((point) => point.x > geometry.xOf(0))).toBe(true);
  });

  it("tan：奇点处断成多段", () => {
    const geometry = cartesianGeometry({
      kind: "cartesian",
      id: "p1",
      stepRef: "s1",
      xMin: -2,
      xMax: 2,
      yMin: -6,
      yMax: 6,
      curves: [{ kind: "trig", fn: "tan" }],
    });
    expect(geometry.curves[0]!.segments.length).toBeGreaterThan(1);
  });
});

describe("坐标轴等比", () => {
  const circle = Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    return { x: Math.cos(t), y: Math.sin(t) };
  });
  const plot = (aspect?: "auto" | "equal", aspectAxis?: "x" | "y") => ({
    kind: "cartesian" as const,
    id: "p1",
    stepRef: "s1",
    xMin: -2,
    xMax: 2,
    yMin: -2,
    yMax: 2,
    ...(aspect ? { aspect } : {}),
    ...(aspectAxis ? { aspectAxis } : {}),
    curves: [{ kind: "points" as const, points: circle }],
  });

  /** 一个数据单位在 x / y 方向各占多少像素。 */
  const unit = (aspect?: "auto" | "equal", aspectAxis?: "x" | "y") => {
    const geometry = cartesianGeometry(plot(aspect, aspectAxis));
    // yOf 屏幕向下，取绝对值再比。
    return { x: Math.abs(geometry.xOf(1) - geometry.xOf(0)), y: Math.abs(geometry.yOf(1) - geometry.yOf(0)) };
  };

  it("equal 以 x 为准时两轴单位长度相同", () => {
    const units = unit("equal");
    expect(units.x).toBeCloseTo(units.y, 6);
  });

  it("equal 以 y 为准时两轴单位长度相同", () => {
    const units = unit("equal", "y");
    expect(units.x).toBeCloseTo(units.y, 6);
  });

  it("auto 时两轴单位长度不同", () => {
    const units = unit();
    expect(units.x / units.y).toBeGreaterThan(1.4);
  });

  it("equal 下圆仍是正圆", () => {
    const points = cartesianGeometry(plot("equal")).curves[0]!.segments[0]!;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    expect((Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))).toBeCloseTo(1, 1);
  });
});
