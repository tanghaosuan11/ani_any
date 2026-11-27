import { DEFAULT_LABEL_FONT_SIZE, measureText as measureTextShared } from "@aniany/core";
import type { Diagnostic, FigureGraph, FigureNode, Rect, Vec2 } from "@aniany/contracts";
import type { TextMetrics } from "@aniany/core";

/** 示意图布局的一部分：共用类型、缺省尺寸与节点尺寸工具（入口与总体说明见 layout.ts）。 */

export interface FigureSymbolMetrics {
  bounds: Rect;
  pins: Record<string, Vec2>;
  pivot?: Vec2;
}

export type SymbolMetricsResolver = (symbolId: string) => FigureSymbolMetrics | undefined;

export type { TextMetrics } from "@aniany/core";
export type TextMeasure = (text: string, options?: { fontSize?: number }) => TextMetrics;

/** 确定性近似文本测量；实现与 engine 共用 contracts/text-metrics。 */
export const approximateTextMeasurer: TextMeasure = (text, options = {}) =>
  measureTextShared(text, { fontSize: options.fontSize ?? DEFAULT_LABEL_FONT_SIZE });

export interface FigureLayoutContext {
  /** 画布下限（最终取内容与下限的较大值）。 */
  width?: number;
  height?: number;
  gap?: number;
  /** 分层布局里相邻两层之间的间距（缺省同 gap）；层内叠放仍用 gap。 */
  mainGap?: number;
  padding?: number;
  symbols?: SymbolMetricsResolver;
  /** label 文本测量（缺省 approximateTextMeasurer）。 */
  measureText?: TextMeasure;
  /** label 字号（缺省 18，和 theme text.label 对齐）。 */
  labelFontSize?: number;
  /** symbol 与 label 间距（缺省 8）。 */
  labelGap?: number;
  /** 没有无重叠位置时跳过 label（warning），而不是报错让整张图失败。 */
  dropOverlappingLabels?: boolean;
}

export interface FigureNodePlacement {
  id: string;
  at: Vec2;
  rotate?: number;
  scale?: number;
}

export interface FigureLabelPlacement {
  id: string;
  /** label 左上角（局部坐标）。 */
  at: Vec2;
  width: number;
  height: number;
}

export interface FigureEdgeRoute {
  id: string;
  /** 连线的途经点（不含两端引脚），按起点 → 终点排列。 */
  via: Vec2[];
}

export interface FigureLayoutResult {
  nodes: FigureNodePlacement[];
  /** 需要绕行的连线途经点（如分层布局里跨层的长边）；没有的连线按两端直接路由。 */
  edges?: FigureEdgeRoute[];
  /** label 布局（由 layoutFigure 统一计算；策略本身不用关心）。 */
  labels?: FigureLabelPlacement[];
  canvas: { width: number; height: number };
  diagnostics: Diagnostic[];
}

export interface FigureLayoutStrategy {
  id: string;
  layout(graph: FigureGraph, ctx: FigureLayoutContext): FigureLayoutResult;
}

export const DEFAULT_GAP = 48;
export const DEFAULT_PADDING = 32;
export const DEFAULT_NODE: { width: number; height: number } = { width: 80, height: 60 };
export const DEFAULT_LABEL_GAP = 8;

export function error(code: string, message: string): Diagnostic {
  return { code, severity: "error", message };
}

export function warn(code: string, message: string): Diagnostic {
  return { code, severity: "warning", message };
}

export function figureNodeSize(node: FigureNode, ctx: FigureLayoutContext): { width: number; height: number } {
  const metrics = node.symbol ? ctx.symbols?.(node.symbol) : undefined;
  if (!metrics) return DEFAULT_NODE;
  return {
    width: Math.max(1, metrics.bounds.width),
    height: Math.max(1, metrics.bounds.height),
  };
}

/** 让符号的 bounds 居中放进 cell；返回 at（符号局部原点）。 */
export function centeredNodeAt(node: FigureNode, cellCenter: Vec2, ctx: FigureLayoutContext): Vec2 {
  const metrics = node.symbol ? ctx.symbols?.(node.symbol) : undefined;
  if (!metrics) return { x: cellCenter.x, y: cellCenter.y };
  return {
    x: cellCenter.x - (metrics.bounds.x + metrics.bounds.width / 2),
    y: cellCenter.y - (metrics.bounds.y + metrics.bounds.height / 2),
  };
}

export function canvasOf(contentWidth: number, contentHeight: number, ctx: FigureLayoutContext): { width: number; height: number } {
  return {
    width: Math.max(ctx.width ?? 0, Math.ceil(contentWidth)),
    height: Math.max(ctx.height ?? 0, Math.ceil(contentHeight)),
  };
}
