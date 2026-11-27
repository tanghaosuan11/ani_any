import { z } from "zod";

/** 坐标类画面的事实合同：只给画什么（区间 / 点 / 系数 / 范围），刻度与坐标由引擎算。 */

export const NumberLineIntervalSchema = z.object({
  /** 左端点；缺省 = 范围左端。 */
  from: z.number().optional(),
  /** 右端点；缺省 = 范围右端。 */
  to: z.number().optional(),
  /** 端点是否闭合（实心）；缺省 false（空心）。 */
  fromClosed: z.boolean().optional(),
  toClosed: z.boolean().optional(),
  label: z.string().optional(),
});
export type NumberLineInterval = z.infer<typeof NumberLineIntervalSchema>;

export const NumberLinePointSchema = z.object({
  value: z.number(),
  /** 实心点（缺省 true）或空心圈。 */
  closed: z.boolean().optional(),
  label: z.string().optional(),
});
export type NumberLinePoint = z.infer<typeof NumberLinePointSchema>;

const PlotFactsBaseSchema = z.object({
  variable: z.string().optional(),
  /** 画面标题（如「x > 2」「y = x²」）；由事实提供，不由组件猜。 */
  label: z.string().optional(),
});

/** 数轴的事实体（不含 id / 绑定）：knowledge 抽取、求解器与测试共用。 */
export const NumberLineFactsSchema = PlotFactsBaseSchema.extend({
  /** 数轴范围；缺省由区间端点与点推导。 */
  min: z.number().optional(),
  max: z.number().optional(),
  /** 刻度间隔；缺省按范围取「好看」的步长。 */
  step: z.number().positive().optional(),
  intervals: z.array(NumberLineIntervalSchema).optional(),
  points: z.array(NumberLinePointSchema).optional(),
});
export type NumberLineFacts = z.infer<typeof NumberLineFactsSchema>;

/** 受限函数表达式：多项式 / 有理式 / 离散点。系数按升幂排列（a0 + a1x + …）。 */
export const PlotCurveSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("polynomial"), coefficients: z.array(z.number()).min(1), label: z.string().optional() }),
  z.object({ kind: z.literal("rational"), numerator: z.array(z.number()).min(1), denominator: z.array(z.number()).min(1), label: z.string().optional() }),
  z.object({ kind: z.literal("points"), points: z.array(z.object({ x: z.number(), y: z.number() })).min(1), label: z.string().optional() }),
  z.object({
    kind: z.literal("trig"),
    fn: z.enum(["sin", "cos", "tan"]),
    amplitude: z.number().optional(),
    frequency: z.number().optional(),
    phase: z.number().optional(),
    offset: z.number().optional(),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("log"),
    base: z.number().positive().optional(),
    coefficient: z.number().optional(),
    offset: z.number().optional(),
    label: z.string().optional(),
  }),
]);
export type PlotCurve = z.infer<typeof PlotCurveSchema>;

/** 参数化坐标事实：参数范围与逐档曲线；有 parameter 时 frames 必须 ≥2（composition 校验）。 */
export const PlotParameterSchema = z.object({
  name: z.string().min(1),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().optional(),
  /** 初始值；缺省取 frames 的第一档。 */
  value: z.number().optional(),
});
export type PlotParameter = z.infer<typeof PlotParameterSchema>;

export const PlotFrameSchema = z.object({
  value: z.number(),
  curves: z.array(PlotCurveSchema).min(1),
});
export type PlotFrame = z.infer<typeof PlotFrameSchema>;

/** 直角坐标系的事实体：曲线 + 可选范围/刻度；参数化时额外给 parameter + frames。 */
export const CartesianFactsSchema = PlotFactsBaseSchema.extend({
  /**
   * 坐标轴缩放：auto（缺省）两个方向各自铺满绘图区；equal 以 x 范围为准，
   * 按绘图区比例推导 y 范围，使 x/y 单位长度相同（圆、隐式方程必须用）。
   */
  aspect: z.enum(["auto", "equal"]).optional(),
  /** equal 时以哪个轴为准（推导另一个轴）；缺省 x。x = f(y) 这类曲线用 y。 */
  aspectAxis: z.enum(["x", "y"]).optional(),
  xMin: z.number().optional(),
  xMax: z.number().optional(),
  yMin: z.number().optional(),
  yMax: z.number().optional(),
  xStep: z.number().positive().optional(),
  yStep: z.number().positive().optional(),
  curves: z.array(PlotCurveSchema).min(1),
  /** 参数名与范围；与 frames 同时出现才构成 slider。 */
  parameter: PlotParameterSchema.optional(),
  /** 逐档曲线；首档 / value 对应档应与顶层 curves 一致。 */
  frames: z.array(PlotFrameSchema).min(2).optional(),
});
export type CartesianFacts = z.infer<typeof CartesianFactsSchema>;

/**
 * knowledge 抽取的坐标事实：不带 stepRef（knowledge 看不到最终步骤 id），
 * 只给一个粗粒度挂载点；content-model 生成步骤后再解析成 PlotFact。
 */
const KnowledgePlotMountSchema = {
  attach: z.enum(["conclusion", "last"]).optional(),
  /** 挂到某个原文片段对应的评判步骤；优先于 attach，找不到时退回 attach。 */
  spanId: z.string().optional(),
};

export const KnowledgePlotSchema = z.discriminatedUnion("kind", [
  NumberLineFactsSchema.extend({ kind: z.literal("numberline"), ...KnowledgePlotMountSchema }),
  CartesianFactsSchema.extend({ kind: z.literal("cartesian"), ...KnowledgePlotMountSchema }),
]);
export type KnowledgePlot = z.infer<typeof KnowledgePlotSchema>;

/** content-model 产出的坐标事实：stepRef 指向最终的内容步骤。 */
export const NumberLinePlotSchema = NumberLineFactsSchema.extend({
  kind: z.literal("numberline"),
  id: z.string(),
  /** 属于哪个内容步骤（ContentModel.steps[].id）。 */
  stepRef: z.string(),
});
export type NumberLinePlot = z.infer<typeof NumberLinePlotSchema>;

export const CartesianPlotSchema = CartesianFactsSchema.extend({
  kind: z.literal("cartesian"),
  id: z.string(),
  stepRef: z.string(),
});
export type CartesianPlot = z.infer<typeof CartesianPlotSchema>;

export const PlotFactSchema = z.discriminatedUnion("kind", [NumberLinePlotSchema, CartesianPlotSchema]);
export type PlotFact = z.infer<typeof PlotFactSchema>;
