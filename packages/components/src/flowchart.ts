import { z } from "zod";
import { FLOW_PART_PREFIX as P, FlowChartModeSchema, FlowChartSchema, FlowNodeSchema, type ComponentEditorSpec, type ComponentRecipe, type FlowChart, type FlowChartMode, type FlowEdge, type FlowNode, type KernelNode, type PartSpec, type Rect } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TYPE_SCALE, breakLines, measureText } from "@aniany/core";
import { defineComponent } from "./define-component";
import { flowIconKernel, hasFlowIcon } from "./flow-icons";

/**
 * 解题流程图组件（implements visual.flow）：把整道题的推理画成一条从已知走到答案的主线。
 *
 * - 主线节点按给定顺序自上而下（已知 / 计算 / 判断 / 结论），错误思路挂在来源节点右侧、画出来再打叉；
 * - 箭头旁写「为什么走这一步」；节点文字自动换行；
 * - 每个节点、每条边、每个叉都是可单独出现的子部件（`FLOW_PART_PREFIX`：n- / a- / x-），
 *   边依赖两端节点、叉依赖错误节点，由时间轴按讲解步骤逐步长出来。组件只处理流程图数据。
 */

export type FlowChartProps = FlowChart & { compact?: boolean; mode?: FlowChartMode; orientation?: "column" | "snake" };

// 分步出现：单幕可能只给已出现的节点，不能沿用 plan 阶段的 min(2)。
const flowPropsSchema = FlowChartSchema.extend({
  nodes: FlowNodeSchema.array().min(1),
  compact: z.boolean().optional(),
  mode: FlowChartModeSchema.optional(),
  orientation: z.enum(["column", "snake"]).optional(),
});

const flowEditor: ComponentEditorSpec = {
  version: "1",
  titleKey: "editor.flow.title",
  defaults: {
    nodes: [
      { id: "g", kind: "given", text: "Given", stepRef: "s1" },
      { id: "t", kind: "step", text: "Step", stepRef: "s2" },
      { id: "x", kind: "result", text: "Result", stepRef: "s3" },
    ],
    edges: [
      { id: "e1", from: "g", to: "t" },
      { id: "e2", from: "t", to: "x" },
    ],
  },
  fields: [
    { path: "/nodes", labelKey: "editor.field.nodes", control: "list" },
    { path: "/edges", labelKey: "editor.field.edges", control: "list" },
  ],
};

interface FlowLayoutConfig {
  nodeMin: number;
  nodeMax: number;
  wrongMin: number;
  wrongMax: number;
  gapY: number;
  gapX: number;
  margin: number;
}

const FULL_LAYOUT: FlowLayoutConfig = { nodeMin: 420, nodeMax: 760, wrongMin: 340, wrongMax: 560, gapY: 40, gapX: 80, margin: 28 };
/** 侧栏 / 小画布：缩短横向列宽，换更小的字号与间距，让整图能被放大到可读。 */
const COMPACT_LAYOUT: FlowLayoutConfig = { nodeMin: 260, nodeMax: 440, wrongMin: 240, wrongMax: 320, gapY: 28, gapX: 48, margin: 12 };
/** 错误节点右侧给叉留出的独立区域，避免叉压正文。 */
const CROSS_GUTTER = 30;
const CROSS_SIZE = 16;
const TEXT_SIZE = TYPE_SCALE.body;
const DETAIL_SIZE = TYPE_SCALE.label;
const LABEL_SIZE = TYPE_SCALE.label;
const PAD_X = 20;
const PAD_Y = 14;
const WRONG_GAP = 16;
const LABEL_MAX_W = 220;
const ICON_SIZE = 20;
const ICON_GAP = 8;
const LEGEND_SIZE = TYPE_SCALE.caption;
const LEGEND_H = LEGEND_SIZE * 1.2;
const LEGEND_GAP = 14;
const LEGEND_LABELS: Record<FlowChartMode, Record<FlowNode["kind"], string>> = {
  solve: { given: "已知", step: "计算", decision: "判断", result: "结论", wrong: "易错" },
  procedure: { given: "准备", step: "步骤", decision: "判断", result: "完成", wrong: "易错" },
};
const LEGEND_KINDS: FlowNode["kind"][] = ["given", "step", "decision", "result", "wrong"];
/** 判断节点两侧的尖角宽度。 */
const POINT = 22;
const ARROW = 9;

const LINE_H = TEXT_SIZE * LINE_HEIGHT_RATIO;
const DETAIL_LINE_H = DETAIL_SIZE * 1.25;
const DETAIL_GAP = 6;
const LABEL_LINE_H = LABEL_SIZE * 1.25;
const round = (n: number) => Math.round(n * 10) / 10;
const widthOf = (text: string, size: number) => measureText(text, { fontSize: size }).width;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function labelLines(content: string, maxWidth = LABEL_MAX_W): string[] {
  return breakLines(content, { fontSize: LABEL_SIZE, maxWidth, keepUnits: true }).map((line) => line.text);
}

function nodeSize(node: FlowNode, config: FlowLayoutConfig): { width: number; height: number; lines: string[]; detailLines: string[] } {
  const inset = node.kind === "decision" ? POINT : 0;
  const gutter = node.kind === "wrong" ? CROSS_GUTTER : 0;
  const minWidth = node.kind === "wrong" ? config.wrongMin : config.nodeMin;
  const maxWidth = node.kind === "wrong" ? config.wrongMax : config.nodeMax;
  const iconInset = hasFlowIcon(node.icon) ? ICON_SIZE + ICON_GAP : 0;
  const natural =
    Math.max(widthOf(node.text, TEXT_SIZE), node.detail ? widthOf(node.detail, DETAIL_SIZE) : 0) +
    PAD_X * 2 +
    inset * 2 +
    gutter +
    iconInset;
  const width = clamp(natural, minWidth, maxWidth);
  const textWidth = Math.max(1, width - PAD_X * 2 - inset * 2 - gutter - iconInset);
  const lines = breakLines(node.text, { fontSize: TEXT_SIZE, maxWidth: textWidth, keepUnits: true }).map((line) => line.text);
  const detailLines = node.detail
    ? breakLines(node.detail, { fontSize: DETAIL_SIZE, maxWidth: textWidth, keepUnits: true }).map((line) => line.text)
    : [];
  const detailHeight = detailLines.length > 0 ? DETAIL_GAP + detailLines.length * DETAIL_LINE_H : 0;
  const height = Math.round(lines.length * LINE_H + detailHeight + PAD_Y * 2);
  return { width: Math.round(width), height, lines, detailLines };
}

interface PlacedNode {
  node: FlowNode;
  box: Rect;
  lines: string[];
  detailLines: string[];
}

interface FlowLayout {
  width: number;
  height: number;
  placed: Map<string, PlacedNode>;
  gapY: number;
}

/** 错误思路挂在哪个主线节点旁：有边从主线指向它就用边的起点，否则用它前面最近的主线节点。 */
function anchorsOf(chart: FlowChart): Map<string, string> {
  const main = new Set(chart.nodes.filter((n) => n.kind !== "wrong").map((n) => n.id));
  const anchors = new Map<string, string>();
  let previous: string | undefined;
  for (const node of chart.nodes) {
    if (node.kind !== "wrong") {
      previous = node.id;
      continue;
    }
    const from = chart.edges.find((edge) => edge.to === node.id && main.has(edge.from))?.from ?? previous;
    if (from) anchors.set(node.id, from);
  }
  return anchors;
}

/** 两列蛇形主链路：5 个以上主线节点时用，避免竖列在 16:9 画面里只占一条窄带。 */
function layoutSnake(chart: FlowChartProps): FlowLayout {
  const config = FULL_LAYOUT;
  const placed = new Map<string, PlacedNode>();
  const sizes = new Map(chart.nodes.map((node) => [node.id, nodeSize(node, config)] as const));
  const columns = 2;
  const rows = Math.ceil(chart.nodes.length / columns);
  const columnWidth = Math.max(config.nodeMin, ...chart.nodes.map((node) => sizes.get(node.id)!.width));
  const rowHeights = Array.from({ length: rows }, (_, row) =>
    Math.max(...chart.nodes.slice(row * columns, row * columns + columns).map((node) => sizes.get(node.id)!.height))
  );
  const top = config.margin + LEGEND_H + LEGEND_GAP;
  const rowTops: number[] = [];
  let y = top;
  for (const height of rowHeights) {
    rowTops.push(y);
    y += height + config.gapY;
  }
  chart.nodes.forEach((node, index) => {
    const row = Math.floor(index / columns);
    const position = index % columns;
    // 偶数行左→右，奇数行右→左；连续节点在行尾相邻，换行箭头不会横穿整屏。
    const column = row % 2 === 0 ? position : columns - 1 - position;
    const size = sizes.get(node.id)!;
    const centerX = config.margin + column * (columnWidth + config.gapX) + columnWidth / 2;
    const centerY = rowTops[row]! + rowHeights[row]! / 2;
    placed.set(node.id, {
      node,
      box: { x: centerX - size.width / 2, y: centerY - size.height / 2, width: size.width, height: size.height },
      lines: size.lines,
      detailLines: size.detailLines,
    });
  });
  const height = Math.round(y - config.gapY + config.margin);
  const width = Math.round(
    Math.max(
      legendWidth(chart.mode ?? "solve") + config.margin * 2,
      config.margin * 2 + columns * columnWidth + (columns - 1) * config.gapX
    )
  );
  return { width, height, placed, gapY: config.gapY };
}

function layoutFlow(chart: FlowChartProps): FlowLayout {
  // 错误分支目前只支持竖列：有 wrong 节点时宁可窄一点，也不让分支和主链交叉。
  if (chart.orientation === "snake" && !chart.compact && !chart.nodes.some((node) => node.kind === "wrong")) return layoutSnake(chart);
  return layoutColumn(chart);
}

function layoutColumn(chart: FlowChartProps): FlowLayout {
  const config = chart.compact ? COMPACT_LAYOUT : FULL_LAYOUT;
  const placed = new Map<string, PlacedNode>();
  const anchors = anchorsOf(chart);
  const sizes = new Map(chart.nodes.map((node) => [node.id, nodeSize(node, config)] as const));
  const main = chart.nodes.filter((node) => node.kind !== "wrong");
  const wrong = chart.nodes.filter((node) => node.kind === "wrong");
  const mainWidth = Math.max(config.nodeMin, ...main.map((node) => sizes.get(node.id)!.width));
  const wrongWidth = Math.max(config.wrongMin, ...wrong.map((node) => sizes.get(node.id)!.width));
  const mainCenterX = config.margin + mainWidth / 2;
  let y = config.margin + LEGEND_H + LEGEND_GAP;

  for (const node of main) {
    const size = sizes.get(node.id)!;
    placed.set(node.id, {
      node,
      box: { x: mainCenterX - size.width / 2, y, width: size.width, height: size.height },
      lines: size.lines,
      detailLines: size.detailLines,
    });
    let rowBottom = y + size.height;
    let wrongY = y;
    // 同一个主线节点上的错误思路纵向排开，不能共用 top / x 重叠。
    for (const wrongNode of chart.nodes.filter((candidate) => candidate.kind === "wrong" && anchors.get(candidate.id) === node.id)) {
      const wrongSize = sizes.get(wrongNode.id)!;
      placed.set(wrongNode.id, {
        node: wrongNode,
        box: { x: config.margin + mainWidth + config.gapX, y: wrongY, width: wrongSize.width, height: wrongSize.height },
        lines: wrongSize.lines,
        detailLines: wrongSize.detailLines,
      });
      rowBottom = Math.max(rowBottom, wrongY + wrongSize.height);
      wrongY += wrongSize.height + WRONG_GAP;
    }
    y = rowBottom + config.gapY;
  }

  const height = Math.round(Math.max(config.margin * 2 + LEGEND_H + LEGEND_GAP, y - config.gapY + config.margin));
  const width = Math.round(
    Math.max(legendWidth(chart.mode ?? "solve") + config.margin * 2, config.margin * 2 + mainWidth + (wrong.length > 0 ? config.gapX + wrongWidth : 0))
  );
  return { width, height, placed, gapY: config.gapY };
}

/* ---- 内核构件 ---- */

function legendWidth(mode: FlowChartMode = "solve"): number {
  return LEGEND_KINDS.reduce((sum, kind) => sum + 12 + widthOf(LEGEND_LABELS[mode][kind], LEGEND_SIZE) + 18, 0);
}

function legendKernel(margin: number, mode: FlowChartMode = "solve"): KernelNode {
  const children: KernelNode[] = [];
  const labels = LEGEND_LABELS[mode];
  let x = margin;
  for (const kind of LEGEND_KINDS) {
    const label = labels[kind];
    const color = NODE_STYLE[kind].stroke;
    children.push(path(`M${round(x)} ${round(margin + LEGEND_H / 2)} a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0`, { fill: color }));
    children.push(textAt(label, x + 11, margin, LEGEND_SIZE, "text.secondary"));
    x += 12 + widthOf(label, LEGEND_SIZE) + 18;
  }
  return { kind: "group", children };
}

function path(d: string, paint: { fill?: string; stroke?: string; width?: number; dash?: number[] }): KernelNode {
  return {
    kind: "leaf",
    shape: { kind: "path", d },
    paint: [
      ...(paint.fill ? [{ kind: "fill" as const, token: paint.fill }] : []),
      ...(paint.stroke ? [{ kind: "stroke" as const, token: paint.stroke, width: paint.width ?? 2, ...(paint.dash ? { dash: paint.dash } : {}) }] : []),
    ],
  };
}

function textAt(content: string, x: number, y: number, size: number, token: string, weight?: "bold"): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: round(x), f: round(y) },
    child: { kind: "leaf", shape: { kind: "text", runs: [{ text: content }], style: { fontSize: size, lineHeight: LINE_HEIGHT_RATIO, ...(weight ? { weight } : {}) } }, paint: [{ kind: "fill", token }] },
  };
}

function roundedRect(r: Rect, radius: number): string {
  const { x, y, width: w, height: h } = r;
  const k = Math.min(radius, w / 2, h / 2);
  return `M${round(x + k)} ${round(y)} H${round(x + w - k)} Q${round(x + w)} ${round(y)} ${round(x + w)} ${round(y + k)} V${round(y + h - k)} Q${round(x + w)} ${round(y + h)} ${round(x + w - k)} ${round(y + h)} H${round(x + k)} Q${round(x)} ${round(y + h)} ${round(x)} ${round(y + h - k)} V${round(y + k)} Q${round(x)} ${round(y)} ${round(x + k)} ${round(y)} Z`;
}

/** 判断节点：两侧带尖角的六边形（比菱形放得下长文字）。 */
function hexagon(r: Rect): string {
  const { x, y, width: w, height: h } = r;
  return `M${round(x + POINT)} ${round(y)} H${round(x + w - POINT)} L${round(x + w)} ${round(y + h / 2)} L${round(x + w - POINT)} ${round(y + h)} H${round(x + POINT)} L${round(x)} ${round(y + h / 2)} Z`;
}

const NODE_STYLE: Record<FlowNode["kind"], { fill: string; stroke: string; width: number; dash?: number[]; text: string; weight?: "bold" }> = {
  given: { fill: "fill.soft", stroke: "line.primary", width: 2, text: "text.primary" },
  step: { fill: "fill.surface", stroke: "line.strong", width: 2, text: "text.primary" },
  decision: { fill: "fill.surface", stroke: "accent.highlight", width: 2.5, text: "text.primary", weight: "bold" },
  result: { fill: "fill.surface", stroke: "accent.success", width: 3, text: "text.primary", weight: "bold" },
  wrong: { fill: "fill.surface", stroke: "accent.error", width: 2, dash: [8, 6], text: "accent.error" },
};

function nodeKernel(placed: PlacedNode, ref: (id: string) => string): KernelNode {
  const { node, box, lines, detailLines } = placed;
  const style = NODE_STYLE[node.kind];
  const outline = node.kind === "decision" ? hexagon(box) : roundedRect(box, node.kind === "given" ? box.height / 2 : 10);
  const children: KernelNode[] = [path(outline, { fill: style.fill, stroke: style.stroke, width: style.width, ...(style.dash ? { dash: style.dash } : {}) })];
  const inset = node.kind === "decision" ? POINT : 0;
  const gutter = node.kind === "wrong" ? CROSS_GUTTER : 0;
  const contentX = box.x + PAD_X + inset;
  const iconInset = hasFlowIcon(node.icon) ? ICON_SIZE + ICON_GAP : 0;
  const icon = node.icon ? flowIconKernel(node.icon, contentX, box.y + (box.height - ICON_SIZE) / 2, ICON_SIZE, style.text) : undefined;
  if (icon) children.push(icon);
  const textX = contentX + iconInset;
  const textWidth = box.width - PAD_X * 2 - inset * 2 - gutter - iconInset;
  lines.forEach((line, i) => {
    const x = textX + (textWidth - widthOf(line, TEXT_SIZE)) / 2;
    children.push(textAt(line, x, box.y + PAD_Y + i * LINE_H, TEXT_SIZE, style.text, style.weight));
  });
  const detailTop = box.y + PAD_Y + lines.length * LINE_H + DETAIL_GAP;
  detailLines.forEach((line, i) => {
    const x = textX + (textWidth - widthOf(line, DETAIL_SIZE)) / 2;
    children.push(textAt(line, x, detailTop + i * DETAIL_LINE_H, DETAIL_SIZE, "text.secondary"));
  });
  return { kind: "group", id: ref(`${P.node}${node.id}`), children };
}

function crossKernel(placed: PlacedNode, ref: (id: string) => string): KernelNode {
  const { box } = placed;
  const cx = box.x + box.width - PAD_X - CROSS_GUTTER / 2;
  const cy = box.y + box.height / 2;
  const r = CROSS_SIZE / 2;
  const d = `M${round(cx - r)} ${round(cy - r)} L${round(cx + r)} ${round(cy + r)} M${round(cx + r)} ${round(cy - r)} L${round(cx - r)} ${round(cy + r)}`;
  return { kind: "group", id: ref(`${P.cross}${placed.node.id}`), children: [path(d, { stroke: "accent.error", width: 3 })] };
}

/** 边标签：浅底 + 描边，避免直接压在箭头上；超过 220px 自动折行。 */
function labelBlock(content: string, x: number, y: number, color: string): KernelNode {
  const lines = labelLines(content);
  const width = Math.max(...lines.map((line) => widthOf(line, LABEL_SIZE)));
  const height = lines.length * LABEL_LINE_H;
  const pad = 5;
  const children: KernelNode[] = [
    path(roundedRect({ x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2 }, 6), {
      fill: "fill.surface",
      stroke: "line.primary",
      width: 1,
    }),
  ];
  lines.forEach((line, index) => {
    children.push(textAt(line, x + (width - widthOf(line, LABEL_SIZE)) / 2, y + index * LABEL_LINE_H, LABEL_SIZE, color));
  });
  return { kind: "group", children };
}

function arrowHead(tip: { x: number; y: number }, direction: "down" | "right" | "left"): KernelNode {
  const d =
    direction === "down"
      ? `M${round(tip.x - ARROW)} ${round(tip.y - ARROW * 1.4)} L${round(tip.x)} ${round(tip.y)} L${round(tip.x + ARROW)} ${round(tip.y - ARROW * 1.4)}`
      : direction === "right"
        ? `M${round(tip.x - ARROW * 1.4)} ${round(tip.y - ARROW)} L${round(tip.x)} ${round(tip.y)} L${round(tip.x - ARROW * 1.4)} ${round(tip.y + ARROW)}`
        : `M${round(tip.x + ARROW * 1.4)} ${round(tip.y - ARROW)} L${round(tip.x)} ${round(tip.y)} L${round(tip.x + ARROW * 1.4)} ${round(tip.y + ARROW)}`;
  return path(d, { stroke: "line.strong", width: 2.5 });
}

/** 边：主线上的竖直箭头（字写在右侧）；指向右侧错误思路的水平箭头（字写在上方）；其余从左侧绕行。 */
function edgeKernel(
  edge: FlowEdge,
  from: PlacedNode,
  to: PlacedNode,
  ref: (id: string) => string,
  placed: readonly PlacedNode[],
  gapY: number,
  compact: boolean
): KernelNode {
  const children: KernelNode[] = [];
  const label = edge.label?.trim();
  const toWrong = to.node.kind === "wrong";
  const stroke = toWrong ? "accent.error" : "line.strong";
  const fromCenterY = from.box.y + from.box.height / 2;
  const toCenterY = to.box.y + to.box.height / 2;
  // 蛇形布局的同行边：箭头水平，标签放在线上方，不压节点正文。
  if (!toWrong && Math.abs(fromCenterY - toCenterY) < 2) {
    const rightward = to.box.x > from.box.x;
    const startX = rightward ? from.box.x + from.box.width : from.box.x;
    const endX = rightward ? to.box.x : to.box.x + to.box.width;
    children.push(path(`M${round(startX)} ${round(fromCenterY)} H${round(endX)}`, { stroke, width: 2.5 }), arrowHead({ x: endX, y: fromCenterY }, rightward ? "right" : "left"));
    if (label) {
      const lines = labelLines(label);
      const width = Math.max(...lines.map((line) => widthOf(line, LABEL_SIZE)));
      const height = lines.length * LABEL_LINE_H;
      // 同行边的标签只有放得进两节点之间才画，否则会压住相邻节点。
      if (endX - startX >= width + 16) {
        children.push(labelBlock(label, startX + (endX - startX - width) / 2, fromCenterY - height - 10, "text.secondary"));
      }
    }
    return { kind: "group", id: ref(`${P.edge}${edge.id}`), children };
  }
  if (toWrong) {
    const y = from.box.y + Math.min(from.box.height, to.box.height) / 2;
    const start = { x: from.box.x + from.box.width, y };
    const end = { x: to.box.x, y };
    children.push(path(`M${round(start.x)} ${round(y)} H${round(end.x)}`, { stroke, width: 2.5, dash: [8, 6] }), arrowHead(end, "right"));
    if (label) {
      const lines = labelLines(label);
      const width = Math.max(...lines.map((line) => widthOf(line, LABEL_SIZE)));
      const height = lines.length * LABEL_LINE_H;
      // compact 版式横向间距小：放不下就把错因留给错误节点正文，不把标签压在节点上。
      if (!compact || end.x - start.x >= width + 8) {
        children.push(labelBlock(label, start.x + (end.x - start.x - width) / 2, y - height - 10, "accent.error"));
      }
    }
  } else if (to.box.y > from.box.y) {
    const x = from.box.x + from.box.width / 2;
    const targetX = to.box.x + to.box.width / 2;
    const start = { x, y: from.box.y + from.box.height };
    const end = { x, y: to.box.y };
    const sameColumn = Math.abs(x - targetX) < 1;
    const blocked = sameColumn && placed.some((candidate) => {
      if (candidate.node.id === from.node.id || candidate.node.id === to.node.id) return false;
      const left = candidate.box.x;
      const right = candidate.box.x + candidate.box.width;
      const top = candidate.box.y;
      const bottom = candidate.box.y + candidate.box.height;
      return x > left && x < right && bottom > start.y && top < end.y;
    });
    const direct = (sameColumn && !blocked) || to.box.y - (from.box.y + from.box.height) <= gapY + 1;
    if (direct) {
      children.push(path(`M${round(x)} ${round(start.y)} V${round(end.y)}`, { stroke, width: 2.5 }), arrowHead(end, "down"));
      if (label) {
        const lines = labelLines(label);
        const height = lines.length * LABEL_LINE_H;
        children.push(labelBlock(label, x + 14, (start.y + end.y) / 2 - height / 2, "text.secondary"));
      }
    } else {
      // 跨过中间节点：从左侧绕下去。
      const left = from.box.x - 16;
      const fromY = from.box.y + from.box.height / 2;
      const toY = to.box.y + to.box.height / 2;
      children.push(path(`M${round(from.box.x)} ${round(fromY)} H${round(left)} V${round(toY)} H${round(to.box.x)}`, { stroke, width: 2 }), arrowHead({ x: to.box.x, y: toY }, "right"));
      if (label) {
        const lines = labelLines(label);
        const height = lines.length * LABEL_LINE_H;
        children.push(labelBlock(label, left + 8, (fromY + toY) / 2 - height / 2, "text.secondary"));
      }
    }
  }
  return { kind: "group", id: ref(`${P.edge}${edge.id}`), children };
}

export function flowChartRecipe(type = "flowchart"): ComponentRecipe {
  return defineComponent({
    type,
    version: "1",
    props: flowPropsSchema,
    editor: flowEditor,
    styleNamespaces: ["ui"],
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "path", "text", "group", "transform", "stroke.dash"],
    semanticCategory: "diagram",
    implements: ["visual.flow"],

    measure(props) {
      const layout = layoutFlow(props as FlowChartProps);
      return { width: layout.width, height: layout.height };
    },

    /** 部件声明顺序 = 阅读顺序：节点按给定顺序；边依赖两端、叉依赖错误节点（两端都出现后才画出来）。 */
    parts(props) {
      const chart = props as FlowChartProps;
      const ids = new Set(chart.nodes.map((n) => n.id));
      const placed = layoutFlow(chart).placed;
      const specs: PartSpec[] = [];
      for (const node of chart.nodes) {
        const box = placed.get(node.id)?.box;
        specs.push({ name: `${P.node}${node.id}`, enter: "pop", ...(box ? { origin: { x: box.x + box.width / 2, y: box.y + box.height / 2 } } : {}) });
        if (node.kind === "wrong") specs.push({ name: `${P.cross}${node.id}`, dependsOn: [`${P.node}${node.id}`], enter: "draw" });
      }
      for (const edge of chart.edges) {
        if (ids.has(edge.from) && ids.has(edge.to)) specs.push({ name: `${P.edge}${edge.id}`, dependsOn: [`${P.node}${edge.from}`, `${P.node}${edge.to}`], enter: "draw" });
      }
      return specs;
    },

    expand(props, ctx) {
      const chart = props as FlowChartProps;
      const layout = layoutFlow(chart);
      const ref = (id: string) => ctx.ref(id);
      const children: KernelNode[] = [legendKernel(chart.compact ? COMPACT_LAYOUT.margin : FULL_LAYOUT.margin, chart.mode ?? "solve")];
      // 边画在节点下面（箭头从框边出发，不被盖住）；叉画在错误节点之上。
      const placedNodes = [...layout.placed.values()];
      for (const edge of chart.edges) {
        const from = layout.placed.get(edge.from);
        const to = layout.placed.get(edge.to);
        if (from && to) children.push(edgeKernel(edge, from, to, ref, placedNodes, layout.gapY, Boolean(chart.compact)));
      }
      for (const placed of layout.placed.values()) children.push(nodeKernel(placed, ref));
      for (const placed of layout.placed.values()) if (placed.node.kind === "wrong") children.push(crossKernel(placed, ref));
      return { kind: "group", id: ref("root"), children };
    },
  });
}
