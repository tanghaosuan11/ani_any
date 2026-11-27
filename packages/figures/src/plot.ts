import type { CartesianPlot, NumberLinePlot, PlotCurve } from "@aniany/contracts";

/**
 * 数轴几何引擎：事实（区间 / 点 / 可选范围）→ 确定性几何（范围、刻度、像素位置）。
 *
 * 只做数据与局部坐标，不产生屏幕坐标、不认主题；组件据此展开内核节点。
 */

export const NUMBER_LINE_WIDTH = 640;
export const NUMBER_LINE_HEIGHT = 176;
export const NUMBER_LINE_PADDING_X = 56;
export const NUMBER_LINE_AXIS_Y = 104;

export interface NumberLineTick {
  value: number;
  x: number;
}

export interface NumberLineSegment {
  from: number;
  to: number;
  fromClosed: boolean;
  toClosed: boolean;
  x1: number;
  x2: number;
}

export interface NumberLineMarker {
  value: number;
  x: number;
  closed: boolean;
  label?: string;
}

export interface NumberLineGeometry {
  width: number;
  height: number;
  axisY: number;
  min: number;
  max: number;
  step: number;
  ticks: NumberLineTick[];
  segments: NumberLineSegment[];
  markers: NumberLineMarker[];
  xOf(value: number): number;
}

/** 1 / 2 / 5 × 10^k 步长，使刻度数落在 5～10 个左右。 */
function niceStep(span: number): number {
  const raw = span / 8;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function roundLabel(value: number): number {
  return Math.round(value * 1e10) / 1e10;
}

export function numberLineGeometry(plot: NumberLinePlot): NumberLineGeometry {
  const values: number[] = [
    ...(plot.intervals ?? []).flatMap((interval) => [interval.from, interval.to].filter((v): v is number => v !== undefined)),
    ...(plot.points ?? []).map((point) => point.value),
  ];

  let min = plot.min;
  let max = plot.max;
  if (min === undefined || max === undefined) {
    if (values.length > 0) {
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      const pad = Math.max(1, (hi - lo) * 0.5);
      min ??= Math.floor(lo - pad);
      max ??= Math.ceil(hi + pad);
    } else {
      min ??= -5;
      max ??= 5;
    }
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  if (min > max) [min, max] = [max, min];

  const span = max - min;
  const step = plot.step ?? niceStep(span);
  const inner = NUMBER_LINE_WIDTH - NUMBER_LINE_PADDING_X * 2;
  const xOf = (value: number) => NUMBER_LINE_PADDING_X + ((value - min) / span) * inner;

  const ticks: NumberLineTick[] = [];
  const epsilon = step * 1e-6;
  for (let value = Math.ceil(min / step) * step; value <= max + epsilon; value += step) {
    const rounded = roundLabel(value);
    if (rounded < min - epsilon || rounded > max + epsilon) continue;
    ticks.push({ value: rounded, x: xOf(rounded) });
  }

  const segments: NumberLineSegment[] = (plot.intervals ?? []).map((interval) => {
    const from = interval.from ?? min;
    const to = interval.to ?? max;
    return {
      from,
      to,
      fromClosed: interval.fromClosed ?? false,
      toClosed: interval.toClosed ?? false,
      x1: xOf(from),
      x2: xOf(to),
    };
  });

  const markers: NumberLineMarker[] = (plot.points ?? []).map((point) => ({
    value: point.value,
    x: xOf(point.value),
    closed: point.closed ?? true,
    ...(point.label ? { label: point.label } : {}),
  }));

  return {
    width: NUMBER_LINE_WIDTH,
    height: NUMBER_LINE_HEIGHT,
    axisY: NUMBER_LINE_AXIS_Y,
    min,
    max,
    step,
    ticks,
    segments,
    markers,
    xOf,
  };
}

/* ---- 直角坐标系 ---- */

export const CARTESIAN_WIDTH = 640;
export const CARTESIAN_HEIGHT = 440;
const CARTESIAN_PAD_LEFT = 64;
const CARTESIAN_PAD_RIGHT = 28;
const CARTESIAN_PAD_TOP = 28;
const CARTESIAN_PAD_BOTTOM = 46;
const SAMPLE_COUNT = 480;

export interface CartesianTick {
  value: number;
  pos: number;
}

export interface CartesianCurveGeometry {
  label?: string;
  segments: Array<Array<{ x: number; y: number }>>;
}

export interface CartesianGeometry {
  width: number;
  height: number;
  plot: { x: number; y: number; width: number; height: number };
  xRange: { min: number; max: number };
  yRange: { min: number; max: number };
  xTicks: CartesianTick[];
  yTicks: CartesianTick[];
  curves: CartesianCurveGeometry[];
  xOf(value: number): number;
  yOf(value: number): number;
}

function evaluatePolynomial(coefficients: number[], x: number): number {
  let value = 0;
  for (let i = coefficients.length - 1; i >= 0; i--) value = value * x + coefficients[i]!;
  return value;
}

function evaluateCurve(curve: PlotCurve, x: number): number | undefined {
  if (curve.kind === "polynomial") return evaluatePolynomial(curve.coefficients, x);
  if (curve.kind === "rational") return evaluatePolynomial(curve.numerator, x) / evaluatePolynomial(curve.denominator, x);
  if (curve.kind === "trig") {
    const fn = curve.fn === "sin" ? Math.sin : curve.fn === "cos" ? Math.cos : Math.tan;
    return (curve.offset ?? 0) + (curve.amplitude ?? 1) * fn((curve.frequency ?? 1) * x + (curve.phase ?? 0));
  }
  if (curve.kind === "log") {
    const base = curve.base ?? 10;
    if (base <= 0 || base === 1 || x <= 0) return undefined;
    return (curve.offset ?? 0) + (curve.coefficient ?? 1) * (Math.log(x) / Math.log(base));
  }
  return undefined;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const index = (sorted.length - 1) * q;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (index - lo);
}

function ticksInRange(min: number, max: number, step: number): CartesianTick[] {
  const ticks: CartesianTick[] = [];
  const epsilon = step * 1e-6;
  for (let value = Math.ceil(min / step) * step; value <= max + epsilon; value += step) {
    const rounded = roundLabel(value);
    if (rounded < min - epsilon || rounded > max + epsilon) continue;
    ticks.push({ value: rounded, pos: rounded });
  }
  return ticks;
}

export function cartesianGeometry(plot: CartesianPlot): CartesianGeometry {
  const pointXs = (plot.curves ?? []).flatMap((curve) => (curve.kind === "points" ? curve.points.map((point) => point.x) : []));
  const pointOnly = pointXs.length > 0 && plot.curves.every((curve) => curve.kind === "points");
  let xMin = plot.xMin ?? (pointOnly ? Math.min(...pointXs) - 1 : -5);
  let xMax = plot.xMax ?? (pointOnly ? Math.max(...pointXs) + 1 : 5);
  if (xMin === xMax) {
    xMin -= 1;
    xMax += 1;
  }
  if (xMin > xMax) [xMin, xMax] = [xMax, xMin];

  // 先按 x 范围采样，得到有限 y；没有显式 y 范围时用 2%～98% 分位，避开渐近线的极端值。
  const sampled: Array<Array<{ x: number; y: number }>> = [];
  const sampledYs: number[] = [];
  for (const curve of plot.curves ?? []) {
    if (curve.kind === "points") {
      sampled.push([...curve.points]);
      for (const point of curve.points) if (Number.isFinite(point.y)) sampledYs.push(point.y);
      continue;
    }
    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= SAMPLE_COUNT; i++) {
      const x = xMin + ((xMax - xMin) * i) / SAMPLE_COUNT;
      const y = evaluateCurve(curve, x);
      // 非有限值保留为断点（如 1/x 在 x=0 处）；丢掉会把两侧连成一条线。
      points.push({ x, y: y ?? Number.NaN });
      if (y !== undefined && Number.isFinite(y)) sampledYs.push(y);
    }
    sampled.push(points);
  }

  let yMin = plot.yMin;
  let yMax = plot.yMax;
  if (yMin === undefined || yMax === undefined) {
    if (sampledYs.length > 0) {
      const sorted = [...sampledYs].sort((a, b) => a - b);
      const lo = quantile(sorted, 0.02);
      const hi = quantile(sorted, 0.98);
      const pad = Math.max(0.5, (hi - lo) * 0.1);
      yMin ??= lo - pad;
      yMax ??= hi + pad;
    } else {
      yMin ??= -5;
      yMax ??= 5;
    }
  }
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  if (yMin > yMax) [yMin, yMax] = [yMax, yMin];

  const plotRect = {
    x: CARTESIAN_PAD_LEFT,
    y: CARTESIAN_PAD_TOP,
    width: CARTESIAN_WIDTH - CARTESIAN_PAD_LEFT - CARTESIAN_PAD_RIGHT,
    height: CARTESIAN_HEIGHT - CARTESIAN_PAD_TOP - CARTESIAN_PAD_BOTTOM,
  };
  // 等比：以 aspectAxis 为准，另一个轴按绘图区比例推导（显式范围只保留中心）。
  if (plot.aspect === "equal") {
    if ((plot.aspectAxis ?? "x") === "y") {
      const center = (xMin + xMax) / 2;
      const span = ((yMax - yMin) * plotRect.width) / plotRect.height;
      xMin = center - span / 2;
      xMax = center + span / 2;
    } else {
      const center = (yMin + yMax) / 2;
      const span = ((xMax - xMin) * plotRect.height) / plotRect.width;
      yMin = center - span / 2;
      yMax = center + span / 2;
    }
  }
  const xOf = (value: number) => plotRect.x + ((value - xMin) / (xMax - xMin)) * plotRect.width;
  const yOf = (value: number) => plotRect.y + plotRect.height - ((value - yMin) / (yMax - yMin)) * plotRect.height;

  const xStep = plot.xStep ?? niceStep(xMax - xMin);
  const yStep = plot.yStep ?? niceStep(yMax - yMin);
  const xTicks = ticksInRange(xMin, xMax, xStep).map((tick) => ({ ...tick, pos: xOf(tick.value) }));
  const yTicks = ticksInRange(yMin, yMax, yStep).map((tick) => ({ ...tick, pos: yOf(tick.value) }));

  const jumpLimit = Math.max(1, yMax - yMin) * 4;
  const curves: CartesianCurveGeometry[] = plot.curves.map((curve, index) => {
    const points = sampled[index]!;
    if (curve.kind === "points") {
      return {
        ...(curve.label ? { label: curve.label } : {}),
        segments: points.length > 0 ? [points.map((point) => ({ x: xOf(point.x), y: yOf(point.y) }))] : [],
      };
    }
    const segments: Array<Array<{ x: number; y: number }>> = [];
    let current: Array<{ x: number; y: number }> = [];
    let previousY: number | undefined;
    for (const point of points) {
      const finite = Number.isFinite(point.y) && Math.abs(point.y) <= jumpLimit;
      const jumped = previousY !== undefined && Math.abs(point.y - previousY) > jumpLimit;
      if (!finite || jumped) {
        if (current.length > 1) segments.push(current);
        current = [];
        previousY = undefined;
        continue;
      }
      current.push({ x: xOf(point.x), y: yOf(point.y) });
      previousY = point.y;
    }
    if (current.length > 1) segments.push(current);
    return { ...(curve.label ? { label: curve.label } : {}), segments };
  });

  return {
    width: CARTESIAN_WIDTH,
    height: CARTESIAN_HEIGHT,
    plot: plotRect,
    xRange: { min: xMin, max: xMax },
    yRange: { min: yMin, max: yMax },
    xTicks,
    yTicks,
    curves,
    xOf,
    yOf,
  };
}
