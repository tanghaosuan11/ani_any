import type { Diagnostic, FigureGraph } from "@aniany/contracts";
import { validateFigureGraph } from "./normalize";
import { type FigureLayoutContext, type FigureLayoutResult, type FigureLayoutStrategy, warn } from "./layout-core";
import { gridLayout } from "./layout-grid";
import { placeLabels } from "./layout-labels";
import { rankLayout } from "./layout-rank";
/**
 * FigureGraph → LayoutResult（示意级、确定性布局）。
 *
 * 不依赖 components/engine：
 * - 符号尺寸/引脚通过 `SymbolMetricsResolver` 注入；
 * - 领域布局通过 `FigureLayoutStrategy` 注入；
 * - 只算节点位置与必要的途经点（如跨层长边），具体路径仍由 diagramRecipe 路由。

 */

export { approximateTextMeasurer, centeredNodeAt, figureNodeSize } from "./layout-core";
export type { FigureEdgeRoute, FigureLabelPlacement, FigureLayoutContext, FigureLayoutResult, FigureLayoutStrategy, FigureNodePlacement, FigureSymbolMetrics, SymbolMetricsResolver, TextMeasure } from "./layout-core";
export { gridLayout } from "./layout-grid";
export { rankLayout } from "./layout-rank";
export type { TextMetrics } from "@aniany/core";

export interface LayoutFigureOptions extends FigureLayoutContext {
  mode?: "grid" | "rank" | "rail" | "free" | "auto";
  strategy?: FigureLayoutStrategy;
}

/** 图校验 + 选择布局策略。有 error 时不产出节点。 */
export function layoutFigure(graph: FigureGraph, options: LayoutFigureOptions = {}): FigureLayoutResult {
  const validation = validateFigureGraph(graph);
  if (validation.some((d) => d.severity === "error" || d.severity === "blocking")) {
    return {
      nodes: [],
      canvas: { width: options.width ?? 0, height: options.height ?? 0 },
      diagnostics: validation,
    };
  }

  const mode = options.mode ?? graph.layoutHints?.mode ?? "auto";
  let strategy = options.strategy;
  const diagnostics: Diagnostic[] = [...validation];

  if (!strategy) {
    if (mode === "rank") strategy = rankLayout;
    else if (mode === "grid") strategy = gridLayout;
    else if (mode === "auto") strategy = (graph.edges ?? []).length > 0 ? rankLayout : gridLayout;
    else {
      diagnostics.push(warn("FIGURE_LAYOUT_UNSUPPORTED", `布局模式 ${mode} 需要领域策略，回退到 grid`));
      strategy = gridLayout;
    }
  }

  const result = strategy.layout(graph, options);
  const labelResult = placeLabels(graph, result.nodes, options);
  const labelRight = labelResult.labels.reduce((max, label) => Math.max(max, label.at.x + label.width), 0);
  const labelBottom = labelResult.labels.reduce((max, label) => Math.max(max, label.at.y + label.height), 0);
  const canvas =
    labelResult.labels.length > 0
      ? {
          width: Math.max(result.canvas.width, Math.ceil(labelRight + 8)),
          height: Math.max(result.canvas.height, Math.ceil(labelBottom + 8)),
        }
      : result.canvas;

  return {
    ...result,
    ...(labelResult.labels.length > 0 ? { labels: labelResult.labels } : {}),
    canvas,
    diagnostics: [...diagnostics, ...result.diagnostics, ...labelResult.diagnostics],
  };
}
