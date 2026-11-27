import { DEFAULT_LABEL_FONT_SIZE } from "@aniany/core";
import type { Diagnostic, FigureGraph } from "@aniany/contracts";
import type { TextMetrics } from "@aniany/core";
import { DEFAULT_LABEL_GAP, DEFAULT_NODE, type FigureLabelPlacement, type FigureLayoutContext, type FigureNodePlacement, approximateTextMeasurer, error, warn } from "./layout-core";

interface LabelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function intersects(a: LabelRect, b: LabelRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** 线段与矩形相交（Liang–Barsky）：label 压到导线上时整块文字都不可读。 */
function crosses(segment: { from: { x: number; y: number }; to: { x: number; y: number } }, rect: LabelRect): boolean {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  const p = [-dx, dx, -dy, dy];
  const q = [
    segment.from.x - rect.x,
    rect.x + rect.width - segment.from.x,
    segment.from.y - rect.y,
    rect.y + rect.height - segment.from.y,
  ];
  let enter = 0;
  let exit = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i]! < 0) return false;
      continue;
    }
    const t = q[i]! / p[i]!;
    if (p[i]! < 0) enter = Math.max(enter, t);
    else exit = Math.min(exit, t);
    if (enter > exit) return false;
  }
  return true;
}

/** 连线取两端节点中心的直线段：够用来判断标注是否压在导线上，不复制具体路由。 */
function edgeSegments(
  graph: FigureGraph,
  placements: FigureNodePlacement[]
): Array<{ from: { x: number; y: number }; to: { x: number; y: number } }> {
  const at = new Map(placements.map((placement) => [placement.id, placement.at]));
  return (graph.edges ?? []).flatMap((edge) => {
    const from = at.get(edge.from.node);
    const to = at.get(edge.to.node);
    return from && to ? [{ from, to }] : [];
  });
}

function candidatesFor(node: LabelRect, size: TextMetrics, placement: "above" | "below" | "left" | "right" | undefined, gap: number): LabelRect[] {
  const above: LabelRect = { x: node.x + node.width / 2 - size.width / 2, y: node.y - gap - size.height, ...size };
  const below: LabelRect = { x: node.x + node.width / 2 - size.width / 2, y: node.y + node.height + gap, ...size };
  const left: LabelRect = { x: node.x - gap - size.width, y: node.y + node.height / 2 - size.height / 2, ...size };
  const right: LabelRect = { x: node.x + node.width + gap, y: node.y + node.height / 2 - size.height / 2, ...size };
  const byName = { above, below, left, right };
  const order: Array<"above" | "below" | "left" | "right"> = ["above", "below", "right", "left"];
  const preferred = placement ?? "above";
  return [byName[preferred], ...order.filter((p) => p !== preferred).map((p) => byName[p])];
}

/** 统一放置 label：优先注解 placement，其次上/下/右/左；避让节点、已放置 label 和连线。 */
export function placeLabels(
  graph: FigureGraph,
  placements: FigureNodePlacement[],
  ctx: FigureLayoutContext
): { labels: FigureLabelPlacement[]; diagnostics: Diagnostic[] } {
  const measure = ctx.measureText ?? approximateTextMeasurer;
  const fontSize = ctx.labelFontSize ?? DEFAULT_LABEL_FONT_SIZE;
  const gap = ctx.labelGap ?? DEFAULT_LABEL_GAP;
  const nodeById = new Map((graph.nodes ?? []).map((n) => [n.id, n]));
  const nodeRects = new Map<string, LabelRect>();

  for (const placement of placements) {
    const node = nodeById.get(placement.id);
    const metrics = node?.symbol ? ctx.symbols?.(node.symbol) : undefined;
    const bounds = metrics?.bounds ?? { x: -DEFAULT_NODE.width / 2, y: -DEFAULT_NODE.height / 2, ...DEFAULT_NODE };
    nodeRects.set(placement.id, {
      x: placement.at.x + bounds.x,
      y: placement.at.y + bounds.y,
      width: bounds.width,
      height: bounds.height,
    });
  }

  const labels: FigureLabelPlacement[] = [];
  const diagnostics: Diagnostic[] = [];
  const occupied: LabelRect[] = [...nodeRects.values()];
  const segments = edgeSegments(graph, placements);

  for (const annotation of graph.annotations ?? []) {
    const target = annotation.target ? nodeRects.get(annotation.target.node) : undefined;
    if (!target) continue;
    const size = measure(annotation.text, { fontSize });
    const candidates = candidatesFor(target, size, annotation.placement, gap);
    const free = candidates.find((candidate) => {
      if (candidate.x < 0 || candidate.y < 0) return false;
      if (occupied.some((rect) => intersects(candidate, rect))) return false;
      const padded = { ...candidate, x: candidate.x - 2, y: candidate.y - 2, width: candidate.width + 4, height: candidate.height + 4 };
      return !segments.some((segment) => crosses(segment, padded));
    });
    if (!free) {
      if (ctx.dropOverlappingLabels) {
        diagnostics.push(warn("FIGURE_LABEL_SKIPPED", `label ${annotation.id} 没有无重叠位置，已跳过`));
        continue;
      }
      diagnostics.push(
        error("FIGURE_LABEL_OVERLAP", `label ${annotation.id} 没有无重叠位置（质量门：拒绝重叠标注）`)
      );
    }
    const chosen = free ?? candidates[0]!;
    const at = { x: Math.max(0, chosen.x), y: Math.max(0, chosen.y) };
    const placed: FigureLabelPlacement = { id: annotation.id, at, width: chosen.width, height: chosen.height };
    labels.push(placed);
    occupied.push({ ...placed, x: placed.at.x, y: placed.at.y });
  }

  return { labels, diagnostics };
}
